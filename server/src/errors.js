/**
 * 统一错误码（技术方案 v2.5 §7.3：v2 的 19 个 + 新增 4005–4009 = 24 个）
 *
 * 接口永远返回 HTTP 200，业务结果看 code：
 *   code = 0   成功
 *   code > 0   可预期业务错误（客户端按表处理）
 */

export const ERROR_CODES = {
  1001: '参数缺失或非法',
  1002: '未登录或登录态失效',
  1003: '登录签名校验失败',
  1004: '客户端版本过低，请更新',

  2001: '配置版本不存在或不支持',
  2002: '存档不存在',
  2003: '存档版本冲突，请先拉取',
  2004: '金币或道具不足',

  3001: '广告凭证校验失败',
  3002: '广告 nonce 重复',
  3003: '广告次数已达上限',
  3004: '广告场景非法',
  3005: '操作过于频繁（最小间隔未到或额度不足）',

  4001: '每日挑战次数已用尽',
  4002: '分数与层数/时长不匹配',
  4003: 'runId 重复提交',
  4004: 'seed 缺失或非法',
  4005: '复活门槛未达标',
  4006: 'trace 缺失或长度与 layers 不符',
  4007: '回放结果与申报分数不符',
  4008: 'seed 与当日不匹配',
  4009: '每日挑战加次数已用尽',

  5001: '服务内部错误',
  5002: '请求过于频繁，请稍后再试',
};

export function ok(data = {}) {
  return { code: 0, message: 'ok', data };
}

export function fail(code, extra = {}) {
  return {
    code,
    message: ERROR_CODES[code] ?? '未知错误',
    data: extra,
  };
}

/** 码表自检：24 个（W4 验收口径） */
export const ERROR_CODE_LIST = Object.keys(ERROR_CODES).map(Number);
export const ERROR_CODE_COUNT = ERROR_CODE_LIST.length;
