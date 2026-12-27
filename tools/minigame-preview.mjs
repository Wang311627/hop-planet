/**
 * 小游戏 UI 浏览器预览（W7 开发/验收用，不属于小游戏包体）
 *
 * 容器里没有微信开发者工具，这里用最小 wx shim 在 Chrome 里跑同一份
 * minigame/js/main.js：canvas / 触摸 / 存储 / request / 震动全部按 wx API 形状提供。
 * 目的：验证 Canvas UI 能画、能点、能滚动，并生成截图。
 *
 * 用法：node tools/minigame-preview.mjs [port]
 *   - 页面：http://127.0.0.1:8788/
 *   - /api/* 反代到本地服务端 127.0.0.1:8787（服务端没起时自动走离线 Mock）
 */

import { createServer, request as httpRequest } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] ?? 8788);
const API_TARGET = process.env.API_TARGET ?? '127.0.0.1:8787';

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover" />
<title>跳跳星球 · 小游戏 Canvas UI 预览</title>
<style>
  html,body{margin:0;padding:0;background:#080b16;overflow:hidden;height:100%;}
  canvas{display:block;}
</style>
</head>
<body>
<script>
(function(){
  // —— 最小 wx shim：只覆盖 minigame 用到的那几个 API ——
  var handlers = { start: [], move: [], end: [], cancel: [] };
  var lifecycle = { hide: [], show: [] };
  var canvasCount = 0;
  // 音频 shim 计数（浏览器里真实播放 assets/audio/*.wav，便于验收 InnerAudio 路径）
  var audioStats = { contexts: 0, plays: 0, errors: 0 };
  // 可选：?safeTop=44&safeBottom=34 模拟刘海屏安全区（默认 0）
  var query = new URLSearchParams(location.search);
  var safeTop = Number(query.get('safeTop') || 0);
  var safeBottom = Number(query.get('safeBottom') || 0);
  function pt(e){ return { clientX: e.clientX, clientY: e.clientY }; }
  function emit(type, e){
    var t = pt(e);
    handlers[type].forEach(function(cb){ cb(type === 'cancel' ? {} : { touches: [t], changedTouches: [t] }); });
  }
  window.wx = {
    getStorageSync: function(k){ try { return localStorage.getItem(k) || ''; } catch(e) { return ''; } },
    setStorageSync: function(k,v){ try { localStorage.setItem(k, String(v)); } catch(e) {} },
    getSystemInfoSync: function(){
      return {
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        safeArea: { top: safeTop, bottom: window.innerHeight - safeBottom, left: 0, right: window.innerWidth },
      };
    },
    createCanvas: function(){
      var c = document.createElement('canvas');
      if (canvasCount++ === 0) {
        document.body.appendChild(c);
        c.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;display:block;';
      }
      return c;
    },
    onTouchStart: function(cb){ handlers.start.push(cb); },
    onTouchMove: function(cb){ handlers.move.push(cb); },
    onTouchEnd: function(cb){ handlers.end.push(cb); },
    onTouchCancel: function(cb){ handlers.cancel.push(cb); },
    onHide: function(cb){ lifecycle.hide.push(cb); },
    onShow: function(cb){ lifecycle.show.push(cb); },
    /** 自动化验收钩子：模拟切后台 / 回前台 */
    __hide: function(){ lifecycle.hide.forEach(function(cb){ cb(); }); },
    __show: function(){ lifecycle.show.forEach(function(cb){ cb(); }); },
    onAudioInterruptionBegin: function(){},
    onAudioInterruptionEnd: function(){},
    createInnerAudioContext: function(){
      var el = new Audio();
      el.preload = 'auto';
      var api = {
        volume: 1,
        loop: false,
        playbackRate: 1,
        _src: '',
        play: function(){
          audioStats.plays++;
          try {
            el.currentTime = 0;
            var p = el.play();
            if (p && p.catch) p.catch(function(){ audioStats.errors++; });
          } catch (e) { audioStats.errors++; }
        },
        stop: function(){ try { el.pause(); el.currentTime = 0; } catch (e) {} },
        pause: function(){ try { el.pause(); } catch (e) {} },
        destroy: function(){ try { el.pause(); el.removeAttribute('src'); } catch (e) {} },
        onEnded: function(cb){ el.addEventListener('ended', cb); },
        onError: function(cb){ el.addEventListener('error', function(){ audioStats.errors++; cb(); }); },
      };
      Object.defineProperty(api, 'src', {
        get: function(){ return api._src; },
        set: function(v){ api._src = v; el.src = v; },
      });
      audioStats.contexts++;
      return api;
    },
    request: function(o){
      var url = String(o.url || '').replace(/^https?:\\/\\/[^/]+/, '');
      fetch(url, { method: o.method || 'GET', headers: o.header || {}, body: o.data })
        .then(function(r){ return r.json().then(function(data){ o.success && o.success({ statusCode: r.status, data: data }); }); })
        .catch(function(err){ o.fail && o.fail(err); });
    },
    vibrateShort: function(){},
    shareAppMessage: function(){},
    canvasToTempFilePath: function(o){
      try { o.success && o.success({ tempFilePath: o.canvas.toDataURL('image/png') }); }
      catch (e) { o.fail && o.fail(e); }
    },
    saveImageToPhotosAlbum: function(o){ o.success && o.success(); },
  };
  window.wx.__audioStats = audioStats;
  window.addEventListener('pointerdown', function(e){ emit('start', e); });
  window.addEventListener('pointermove', function(e){ if (e.buttons) emit('move', e); });
  window.addEventListener('pointerup', function(e){ emit('end', e); });
  window.addEventListener('pointercancel', function(){ handlers.cancel.forEach(function(cb){ cb(); }); });
})();
</script>
<script src="/minigame/js/main.js"></script>
</body>
</html>`;

const server = createServer((req, res) => {
  const url = req.url ?? '/';
  const pathname = url.split('?')[0];
  if (pathname === '/' || pathname.startsWith('/index.html')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  if (pathname === '/favicon.ico') {
    res.writeHead(204).end();
    return;
  }
  if (pathname.startsWith('/minigame/js/main.js')) {
    const file = join(ROOT, 'minigame', 'js', 'main.js');
    if (!existsSync(file)) {
      res.writeHead(404).end('先执行 node tools/build-minigame.mjs');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
    res.end(readFileSync(file));
    return;
  }
  if (pathname.startsWith('/assets/')) {
    // 音频 shim 用相对路径 assets/audio/*.wav 播放，浏览器里映射到 minigame/assets
    const assetRoot = resolve(ROOT, 'minigame', 'assets');
    const file = resolve(assetRoot, decodeURIComponent(pathname.slice('/assets/'.length)));
    if (!file.startsWith(assetRoot + '/') || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end('asset not found');
      return;
    }
    const mime = file.endsWith('.wav')
      ? 'audio/wav'
      : file.endsWith('.json')
        ? 'application/json; charset=utf-8'
        : 'application/octet-stream';
    res.writeHead(200, { 'content-type': mime, 'cache-control': 'no-cache' });
    res.end(readFileSync(file));
    return;
  }
  if (pathname.startsWith('/api/')) {
    const [host, port] = API_TARGET.split(':');
    const proxied = httpRequest(
      { host, port: Number(port), path: url, method: req.method, headers: { ...req.headers, host: API_TARGET } },
      (upstream) => {
        res.writeHead(upstream.statusCode ?? 502, upstream.headers);
        upstream.pipe(res);
      },
    );
    proxied.on('error', () => {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end('{"code":-1,"message":"upstream down"}');
    });
    req.pipe(proxied);
    return;
  }
  res.writeHead(404).end('not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[minigame-preview] http://127.0.0.1:${PORT}/  （wx shim + Canvas UI）`);
  console.log(`[minigame-preview] /api → http://${API_TARGET}`);
});
