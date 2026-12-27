/**
 * 微信登录（W7e）：code2Session + 本地回退
 *
 * 三种来源，优先级从高到低：
 *   1) 云函数上下文里的 openid（wxContext，微信平台注入，最可信）
 *   2) 配置了 WX_APPID / WX_SECRET 时，用客户端 wx.login 的 code 调
 *      https://api.weixin.qq.com/sns/jscode2session 换 openid
 *   3) 无配置时回退现有 loginCode / deviceId 派生 uid（本地与单测）
 *
 * 安全约定：
 *   - WX_SECRET 只存在云函数环境变量，绝不返回客户端；
 *   - code2Session 失败不回退本地派生（否则任意 code 都能登录）；
 *   - 错误信息只带微信 errcode，不带请求 URL（URL 里有 secret）。
 */

import { request as httpsRequest } from 'node:https';

export const CODE2SESSION_URL = 'https://api.weixin.qq.com/sns/jscode2session';
export const WX_LOGIN_TIMEOUT_MS = 5000;

export function parseWxLoginEnv(env = process.env) {
  const appid = typeof env?.WX_APPID === 'string' ? env.WX_APPID.trim() : '';
  const secret = typeof env?.WX_SECRET === 'string' ? env.WX_SECRET.trim() : '';
  return { appid, secret, enabled: Boolean(appid && secret) };
}

/** 轻量 HTTPS JSON GET；测试可注入替换，避免真的访问微信 */
export function requestJson(url, { timeoutMs = WX_LOGIN_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { method: 'GET', timeout: timeoutMs }, (res) => {
      let body = '';
      let size = 0;
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > 32 * 1024) {
          req.destroy(Object.assign(new Error('response_too_large'), { reason: 'response_too_large' }));
          return;
        }
        body += chunk;
      });
      res.on('end', () => {
        try {
          resolve({ statusCode: res.statusCode ?? 0, data: JSON.parse(body) });
        } catch {
          reject(Object.assign(new Error('bad_json'), { reason: 'bad_json' }));
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(Object.assign(new Error('timeout'), { reason: 'timeout' }));
    });
    req.on('error', reject);
    req.end();
  });
}

/** 微信 errcode → 现有错误码（不新增码表，保持 24 个） */
export function mapWxLoginErrcode(errcode) {
  const code = Number(errcode);
  // 40029 code 无效 / 40163 code 已使用 / 41008 缺少 code：都按登录态失效处理
  if (code === 40029 || code === 40163 || code === 41008) return 1002;
  // 45011 频率限制
  if (code === 45011) return 5002;
  return 5001;
}

export async function code2Session(code, config, { request = requestJson } = {}) {
  if (!config?.enabled) {
    return { ok: false, code: 1001, data: { source: 'code2Session', reason: 'no_config' } };
  }
  if (typeof code !== 'string' || code.length === 0) {
    return { ok: false, code: 1001, data: { source: 'code2Session', reason: 'missing_code' } };
  }

  const url =
    `${CODE2SESSION_URL}?appid=${encodeURIComponent(config.appid)}` +
    `&secret=${encodeURIComponent(config.secret)}` +
    `&js_code=${encodeURIComponent(code)}&grant_type=authorization_code`;

  try {
    const res = await request(url);
    if (!res || res.statusCode < 200 || res.statusCode >= 300) {
      return {
        ok: false,
        code: 5001,
        data: { source: 'code2Session', reason: 'http_status', status: res?.statusCode ?? 0 },
      };
    }
    const data = res.data ?? {};
    if (data.errcode) {
      return {
        ok: false,
        code: mapWxLoginErrcode(data.errcode),
        data: {
          source: 'code2Session',
          reason: 'wechat_error',
          wechatErrcode: String(data.errcode),
        },
      };
    }
    if (!data.openid) {
      return { ok: false, code: 1002, data: { source: 'code2Session', reason: 'no_openid' } };
    }
    return { ok: true, openid: String(data.openid), unionid: data.unionid ? String(data.unionid) : '' };
  } catch (err) {
    return {
      ok: false,
      code: 5001,
      data: { source: 'code2Session', reason: err?.reason === 'timeout' ? 'timeout' : 'network' },
    };
  }
}

/**
 * 决定本次登录用的 loginKey（最终仍走 uidFromLoginKey 派生 uid）。
 * 返回 { ok, loginKey, source } 或 { ok:false, code, data }。
 */
export async function resolveLoginIdentity(payload = {}, options = {}) {
  const env = options.env ?? process.env;
  const trustedOpenid = typeof options.openid === 'string' ? options.openid.trim() : '';
  const code = typeof payload?.loginCode === 'string' ? payload.loginCode.trim() : '';
  const deviceId = typeof payload?.deviceId === 'string' ? payload.deviceId.trim() : '';

  // 云函数平台注入的 openid：无需 secret，也不接受客户端伪造（由 cloudContext 取 event.userInfo）
  if (trustedOpenid) {
    return { ok: true, loginKey: trustedOpenid, source: 'wxContext' };
  }

  const config = parseWxLoginEnv(env);
  if (config.enabled && code) {
    const res = await code2Session(code, config, { request: options.request });
    if (!res.ok) return { ok: false, code: res.code, data: res.data };
    return { ok: true, loginKey: res.openid, source: 'code2Session' };
  }

  if (!code && !deviceId) {
    return { ok: false, code: 1001, data: { field: 'loginCode|deviceId' } };
  }
  // 无配置（或 wx.login 失败）时保持 W4 的稳定派生：loginCode 优先，其次 deviceId
  return { ok: true, loginKey: code || deviceId, source: config.enabled ? 'deviceId' : 'local' };
}
