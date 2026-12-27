/**
 * 开放数据域（好友榜）—— 微信小游戏子域代码（W6 / W7d 协议版）
 *
 * 主域不能直接读好友关系数据，只能 postMessage；子域读完后排序回传。
 * 数据格式与主域 client/src/platform/openData.ts 一致：
 *   score key 的 value = {
 *     wxgame: { score, update_time },   // 微信排序字段
 *     daily:  { score, dateKey }        // 我们的每日挑战扩展字段
 *   }
 *
 * 协议（与 client/src/platform/openDataProtocol.ts 保持一致）：
 *   请求：{ v:1, type:'req', id, method:'friendBoard'|'report', payload?, ts }
 *   成功：{ v:1, type:'res', id, ok:true,  data:{...}, ts }
 *   失败：{ v:1, type:'res', id, ok:false, error:{ code, message }, ts }
 *
 * 边界：
 *   - 子域只接触 wx 开放数据域 API，不引用主域 DOM / Canvas / 业务模块；
 *   - 非法 JSON、缺 id、版本不符的消息静默丢弃，不抛异常；
 *   - 好友接口失败要明确回错误码，主域据此展示错误态而不是空榜。
 */

var PROTOCOL_VERSION = 1;
var KEY = 'score';

function errorText(err) {
  if (!err) return '未知错误';
  if (typeof err === 'string') return err;
  if (err.errMsg) return String(err.errMsg);
  if (err.message) return String(err.message);
  return '未知错误';
}

/** 解析主域消息；非法 JSON / 结构不符返回 null（静默丢弃） */
function parseMessage(raw) {
  var value = raw;
  if (typeof raw === 'string') {
    var text = raw.trim();
    if (!text) return null;
    try {
      value = JSON.parse(text);
    } catch (e) {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (value.v !== PROTOCOL_VERSION) return null;
  if (value.type !== 'req' && value.type !== 'res') return null;
  if (typeof value.id !== 'string' || value.id.length === 0 || value.id.length > 64) return null;
  if (value.type === 'req' && (typeof value.method !== 'string' || value.method.length === 0)) return null;
  return value;
}

/** 解析一条 KVData；非法/缺失一律当 0，避免整榜渲染失败 */
function parseScoreValue(raw) {
  var text = typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? String(raw.value || '') : '';
  if (!text) return { score: 0, updateTime: 0, daily: null };
  try {
    var obj = JSON.parse(text);
    var score = Number(obj && obj.wxgame && obj.wxgame.score);
    var updateTime = Number(obj && obj.wxgame && obj.wxgame.update_time);
    var ds = Number(obj && obj.daily && obj.daily.score);
    var dk = obj && obj.daily && obj.daily.dateKey;
    return {
      score: isFinite(score) ? Math.max(0, Math.round(score)) : 0,
      updateTime: isFinite(updateTime) ? updateTime : 0,
      daily:
        isFinite(ds) && typeof dk === 'string' && /^\d{8}$/.test(dk)
          ? { score: Math.max(0, Math.round(ds)), dateKey: dk }
          : null,
    };
  } catch (e) {
    return { score: 0, updateTime: 0, daily: null };
  }
}

/** 排序：分数降序 → 先达成在前 → openid 稳定兜底（与主域 sortFriendBoard 同口径） */
function sortBoard(list) {
  return list
    .slice()
    .sort(function (a, b) {
      return (
        b.score - a.score ||
        a.updateTime - b.updateTime ||
        String(a.openid).localeCompare(String(b.openid))
      );
    });
}

/** 把 wx 的 KVDataList 转成一项记录 */
function recordFromKv(kvDataList, fallback) {
  var kv = null;
  for (var i = 0; i < (kvDataList || []).length; i++) {
    if (kvDataList[i] && kvDataList[i].key === KEY) {
      kv = kvDataList[i];
      break;
    }
  }
  var parsed = parseScoreValue(kv && kv.value);
  return {
    openid: String((fallback && fallback.openid) || 'anon'),
    nickname: String((fallback && fallback.nickname) || '玩家'),
    avatarUrl: String((fallback && fallback.avatarUrl) || ''),
    score: parsed.score,
    updateTime: parsed.updateTime,
    daily: parsed.daily,
    self: !!(fallback && fallback.self),
  };
}

/** Promise 化 wx 回调 API（子域里只允许调开放数据域接口） */
function callWx(wxApi, method, options) {
  return new Promise(function (resolve, reject) {
    if (!wxApi || typeof wxApi[method] !== 'function') {
      reject(new Error('缺少 wx.' + method));
      return;
    }
    var opts = {};
    for (var k in options) {
      if (Object.prototype.hasOwnProperty.call(options, k)) opts[k] = options[k];
    }
    opts.success = resolve;
    opts.fail = reject;
    try {
      wxApi[method](opts);
    } catch (e) {
      reject(e);
    }
  });
}

function selfInfoOf(res) {
  if (!res) return null;
  var info = (res.data && res.data[0]) || res.userInfo || null;
  if (!info) return null;
  return {
    openid: String(info.openId || info.openid || ''),
    nickname: String(info.nickName || info.nickname || '我'),
    avatarUrl: String(info.avatarUrl || ''),
  };
}

/**
 * 读好友榜：getFriendCloudStorage 是硬依赖（失败回错误），
 * getUserCloudStorage / getUserInfo 是「标记自己」的增强，失败降级不报错。
 */
function fetchFriendBoard(wxApi) {
  return Promise.all([
    callWx(wxApi, 'getFriendCloudStorage', { keyList: [KEY] }),
    callWx(wxApi, 'getUserCloudStorage', { keyList: [KEY] }).catch(function () {
      return null;
    }),
    callWx(wxApi, 'getUserInfo', { openIdList: ['selfOpenId'] }).catch(function () {
      return null;
    }),
  ]).then(function (results) {
    var friendRes = results[0] || {};
    var selfKvRes = results[1];
    var selfInfo = selfInfoOf(results[2]);
    var selfOpenid = selfInfo ? selfInfo.openid : '';
    var users = Array.isArray(friendRes.data) ? friendRes.data : [];
    var list = [];
    var hasSelf = false;

    for (var i = 0; i < users.length; i++) {
      var u = users[i] || {};
      var openid = String(u.openid || 'anon_' + i);
      var isSelf = !!selfOpenid && openid === selfOpenid;
      if (isSelf) hasSelf = true;
      var rec = recordFromKv(u.KVDataList, {
        openid: openid,
        nickname: u.nickname || (isSelf && selfInfo ? selfInfo.nickname : '玩家'),
        avatarUrl: u.avatarUrl || (isSelf && selfInfo ? selfInfo.avatarUrl : ''),
        self: isSelf,
      });
      list.push(rec);
    }

    // 好友列表通常不含自己：用 getUserCloudStorage 的自己成绩补一条并高亮
    if (selfKvRes && selfKvRes.KVDataList && selfKvRes.KVDataList.length > 0 && !hasSelf) {
      var selfRec = recordFromKv(selfKvRes.KVDataList, {
        openid: selfOpenid || 'self',
        nickname: selfInfo ? selfInfo.nickname : '我',
        avatarUrl: selfInfo ? selfInfo.avatarUrl : '',
        self: true,
      });
      list.push(selfRec);
    }

    return { list: sortBoard(list), selfOpenid: selfOpenid };
  });
}

/** 校验主域上报数据；非法返回 null */
function normalizeReport(payload) {
  if (!payload || typeof payload !== 'object') return null;
  var score = Number(payload.score);
  var dailyScore = Number(payload.dailyScore);
  var dateKey = payload.dateKey;
  if (!isFinite(score) || score < 0) return null;
  if (!isFinite(dailyScore) || dailyScore < 0) dailyScore = 0;
  if (typeof dateKey !== 'string' || !/^\d{8}$/.test(dateKey)) return null;
  return {
    score: Math.max(0, Math.round(score)),
    dailyScore: Math.max(0, Math.round(dailyScore)),
    dateKey: dateKey,
  };
}

function reportMyScore(wxApi, payload) {
  var report = normalizeReport(payload);
  if (!report) return Promise.reject(new Error('INVALID_PAYLOAD'));
  var value = JSON.stringify({
    wxgame: { score: report.score, update_time: Date.now() },
    daily: { score: report.dailyScore, dateKey: report.dateKey },
  });
  return callWx(wxApi, 'setUserCloudStorage', { KVDataList: [{ key: KEY, value: value }] }).then(function () {
    return report;
  });
}

/**
 * 处理一条主域请求并回包。
 * 返回 Promise 便于单测等待；post 注入以便 Node 模拟环境直接收集消息。
 */
function handleMessage(wxApi, raw, post) {
  var msg = parseMessage(raw);
  // 非法 JSON / 结构不符 / 子域发来的 res：丢弃，不回包（避免主域串号）
  if (!msg || msg.type !== 'req') return Promise.resolve(null);

  function reply(ok, data, error) {
    try {
      post({
        v: PROTOCOL_VERSION,
        type: 'res',
        id: msg.id,
        ok: ok,
        data: ok ? data : null,
        error: ok ? null : error || { code: 'SUB_DOMAIN_ERROR', message: '未知错误' },
        ts: Date.now(),
      });
    } catch (e) {
      // 主域/子域已销毁：回包失败不影响子域继续提供数据
    }
  }

  if (msg.method === 'friendBoard') {
    return fetchFriendBoard(wxApi)
      .then(function (board) {
        reply(true, { list: board.list, selfOpenid: board.selfOpenid, at: Date.now() });
        return board;
      })
      .catch(function (err) {
        reply(false, null, { code: 'FRIEND_API_FAIL', message: errorText(err) });
        return null;
      });
  }

  if (msg.method === 'report') {
    return reportMyScore(wxApi, msg.payload)
      .then(function (report) {
        reply(true, { updated: true, score: report.score, dateKey: report.dateKey });
        return report;
      })
      .catch(function (err) {
        var code = errorText(err) === 'INVALID_PAYLOAD' ? 'INVALID_PAYLOAD' : 'REPORT_FAILED';
        reply(false, null, { code: code, message: errorText(err) });
        return null;
      });
  }

  reply(false, null, { code: 'UNSUPPORTED_METHOD', message: '未知方法 ' + msg.method });
  return Promise.resolve(null);
}

/** 注册到真实微信子域运行时；测试环境可传入假 wx */
function register(wxApi) {
  if (!wxApi || typeof wxApi.onMessage !== 'function' || typeof wxApi.postMessage !== 'function') {
    return false;
  }
  wxApi.onMessage(function (raw) {
    handleMessage(wxApi, raw, function (res) {
      try {
        wxApi.postMessage(res);
      } catch (e) {
        // 主域已销毁
      }
    });
  });
  return true;
}

if (typeof wx !== 'undefined' && wx) {
  register(wx);
}

module.exports = {
  PROTOCOL_VERSION: PROTOCOL_VERSION,
  KEY: KEY,
  parseMessage: parseMessage,
  parseScoreValue: parseScoreValue,
  sortBoard: sortBoard,
  fetchFriendBoard: fetchFriendBoard,
  normalizeReport: normalizeReport,
  reportMyScore: reportMyScore,
  handleMessage: handleMessage,
  register: register,
};
