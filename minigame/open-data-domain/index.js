/**
 * 开放数据域（好友榜）—— 微信小游戏子域代码（W6）
 *
 * 主域不能直接读好友关系数据，只能 postMessage；子域算完榜后回传（或自绘）。
 * 数据格式与主域 client/src/platform/openData.ts 一致：
 *   score key 的 value = {
 *     wxgame: { score, update_time },   // 微信排序字段
 *     daily:  { score, dateKey }        // 我们的每日挑战扩展字段
 *   }
 */

const KEY = 'score';

/** 解析一条 KVData；非法/缺失一律当 0，避免整榜渲染失败 */
function parseScoreValue(raw) {
  const text = typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? String(raw.value || '') : '';
  if (!text) return { score: 0, updateTime: 0, daily: null };
  try {
    const obj = JSON.parse(text);
    const score = Number(obj && obj.wxgame && obj.wxgame.score);
    const updateTime = Number(obj && obj.wxgame && obj.wxgame.update_time);
    const ds = Number(obj && obj.daily && obj.daily.score);
    const dk = obj && obj.daily && obj.daily.dateKey;
    return {
      score: Number.isFinite(score) ? Math.max(0, Math.round(score)) : 0,
      updateTime: Number.isFinite(updateTime) ? updateTime : 0,
      daily: Number.isFinite(ds) && typeof dk === 'string' && /^\d{8}$/.test(dk) ? { score: Math.round(ds), dateKey: dk } : null,
    };
  } catch (e) {
    return { score: 0, updateTime: 0, daily: null };
  }
}

/** 排序：分数降序 → 先达成在前 → openid 稳定兜底 */
function sortBoard(list) {
  return list.slice().sort((a, b) => b.score - a.score || a.updateTime - b.updateTime || String(a.openid).localeCompare(String(b.openid)));
}

function fetchFriendBoard(callback) {
  wx.getFriendCloudStorage({
    keyList: [KEY],
    success(res) {
      const list = (res.data || []).map((u, i) => {
        const kv = (u.KVDataList || []).find((d) => d && d.key === KEY);
        const parsed = parseScoreValue(kv && kv.value);
        return {
          openid: u.openid || 'anon_' + i,
          nickname: u.nickname || '玩家',
          avatarUrl: u.avatarUrl || '',
          score: parsed.score,
          updateTime: parsed.updateTime,
          daily: parsed.daily,
        };
      });
      callback(null, sortBoard(list));
    },
    fail(err) {
      callback(err);
    },
  });
}

function reportMyScore(score, dailyScore, dateKey, callback) {
  wx.setUserCloudStorage({
    KVDataList: [
      {
        key: KEY,
        value: JSON.stringify({
          wxgame: { score: Math.max(0, Math.round(score)), update_time: Date.now() },
          daily: { score: Math.max(0, Math.round(dailyScore)), dateKey },
        }),
      },
    ],
    success: () => callback && callback(null),
    fail: (err) => callback && callback(err),
  });
}

// 主域请求协议：{ type: 'friendBoard' } / { type: 'report', score, dailyScore, dateKey }
if (typeof wx !== 'undefined' && wx.onMessage) {
  wx.onMessage((msg) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'friendBoard') {
      fetchFriendBoard((err, list) => {
        if (err) {
          wx.postMessage({ type: 'friendBoard', ok: false });
          return;
        }
        wx.postMessage({ type: 'friendBoard', ok: true, list });
      });
    } else if (msg.type === 'report') {
      reportMyScore(msg.score, msg.dailyScore, msg.dateKey, (err) => {
        wx.postMessage({ type: 'report', ok: !err });
      });
    }
  });
}

module.exports = { parseScoreValue, sortBoard, fetchFriendBoard, reportMyScore };
