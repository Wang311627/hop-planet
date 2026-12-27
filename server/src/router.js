/**
 * 路由表：5 个接口一一对应 5 个云函数目录（server/cloudfunctions/<name>）。
 */

import * as login from './handlers/login.js';
import * as config from './handlers/config.js';
import * as save from './handlers/save.js';
import * as adVerify from './handlers/adVerify.js';
import * as scoreSubmit from './handlers/scoreSubmit.js';

export const HANDLERS = { login, config, save, adVerify, scoreSubmit };

export const ACTIONS = Object.keys(HANDLERS);

export async function dispatch(action, event, ctx) {
  const h = HANDLERS[action];
  if (!h) return { code: 1001, message: '未知接口', data: { action } };
  return h.main(event, ctx);
}
