/**
 * 开放数据域入口（微信要求子域有独立 game.js）
 * 逻辑在 index.js：监听主域 postMessage，读取 wx.getFriendCloudStorage 并回传排序结果。
 */
require('./index.js');
