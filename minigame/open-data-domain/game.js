/**
 * 开放数据域入口（微信要求子域必须有独立 game.js）
 *
 * 逻辑全部在 index.js：
 *   - 监听主域 postMessage（friendBoard / report）
 *   - friendBoard：wx.getFriendCloudStorage 读 score（内含 daily）→ 排序 → postMessage 回传
 *   - report：wx.setUserCloudStorage 上报自己的成绩
 * 子域不引用主域模块、不访问 DOM/Canvas，只通过消息与主域通信。
 */
'use strict';

require('./index.js');
