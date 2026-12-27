/**
 * 云函数入口（部署前由 tools/build-cloud.mjs 打包成 CommonJS）
 *
 * 微信云开发函数签名：exports.main = async (event, context) => ({ code, message, data })
 * 本地单测可直接 import 这个 main 调用，行为与线上一致。
 */

import { main as handler } from '../../src/handlers/login.js';
import { cloudMain } from '../../src/cloudContext.js';

export const main = cloudMain(handler);
