/**
 * 云函数入口（部署前由 tools/build-cloud.mjs 打包成 CommonJS）
 */

import { main as handler } from '../../src/handlers/scoreSubmit.js';

export const main = (event, context) => handler(event, context);
