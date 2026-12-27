/**
 * 本地 HTTP 适配层（模拟 wx.cloud.callFunction）
 *
 *   POST /api/login
 *   POST /api/config
 *   POST /api/save
 *   POST /api/adVerify
 *   POST /api/scoreSubmit
 *
 * body = { uid?, token?, version?, payload? }，与云函数 event 结构一致；
 * 返回 { code, message, data }，HTTP 状态恒为 200（业务错误看 code）。
 */

import { createServer } from 'node:http';
import { defaultContext } from './context.js';
import { fail } from './errors.js';
import { ACTIONS, dispatch } from './router.js';

const MAX_BODY = 512 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type,x-uid,x-token,x-client-version',
    'access-control-allow-methods': 'POST,GET,OPTIONS',
  });
  res.end(text);
}

export function createApp(ctx = defaultContext) {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'OPTIONS') {
      send(res, 204, {});
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/health') {
      send(res, 200, { ok: true, actions: ACTIONS, time: ctx.now() });
      return;
    }
    const m = url.pathname.match(/^\/api\/([A-Za-z]+)$/);
    if (req.method !== 'POST' || !m) {
      send(res, 404, fail(1001, { path: url.pathname }));
      return;
    }

    const action = m[1];
    let body = {};
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : {};
    } catch {
      send(res, 200, fail(1001, { reason: 'bad_json' }));
      return;
    }

    const event = {
      ...body,
      uid: body.uid ?? req.headers['x-uid'],
      token: body.token ?? req.headers['x-token'],
      version: body.version ?? req.headers['x-client-version'],
    };

    try {
      const result = await dispatch(action, event, ctx);
      send(res, 200, result);
    } catch (err) {
      console.error('[api] handler error', action, err);
      send(res, 200, fail(5001, { action }));
    }
  });
}
