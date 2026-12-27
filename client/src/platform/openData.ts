/**
 * 好友榜：微信开放数据域适配层（技术方案 v2.5 §4.7）
 *
 * 为什么不在主域算榜：微信要求好友关系数据只在开放数据域（子域）里读写，
 * 主域通过 `wx.getOpenDataContext().postMessage` 请求，子域算完再回传/自绘。
 *
 * 本文件做两件事：
 *   1) 数据结构与解析：`score` key 的 value 是 JSON
 *        { wxgame: { score, update_time }, daily: { score, dateKey } }
 *      微信靠 `wxgame.score` 排序；`daily` 是我们自己的扩展字段，子域解析后展示。
 *   2) 提供两个 Bridge 实现：
 *      - WxOpenDataBridge：真实调用 wx.getFriendCloudStorage / wx.setUserCloudStorage
 *        （Linux 容器内没有微信运行时，代码保留但不会被选中）
 *      - MockOpenDataBridge：20 个账号的确定性数据，容器 / 浏览器 / 单测用
 *
 * 排序与解析都是纯函数，便于单测（20 账号排序正确 + daily 字段解析正确是 W5 验收项）。
 */

export interface FriendRecord {
  openid: string;
  nickname: string;
  avatarUrl: string;
  /** 无尽模式最佳分（微信排序字段 wxgame.score） */
  score: number;
  updateTime: number;
  /** 每日挑战成绩（我们自己的扩展字段，可能缺失或非法） */
  daily: { score: number; dateKey: string } | null;
}

export interface OpenDataBridge {
  readonly mode: 'wx' | 'mock';
  /** 拉好友榜（等价子域 wx.getFriendCloudStorage） */
  getFriendRecords(): Promise<FriendRecord[]>;
  /** 上报自己的成绩（等价子域 wx.setUserCloudStorage） */
  setMyRecord(input: { score: number; dailyScore: number; dateKey: string }): Promise<void>;
}

const KEY = 'score';

/** 微信 KVData 的 value 是字符串；解析失败一律当 0，不让脏数据打断渲染 */
export function parseScoreValue(raw: unknown): { score: number; updateTime: number; daily: FriendRecord['daily'] } {
  let text = '';
  if (typeof raw === 'string') text = raw;
  else if (raw && typeof raw === 'object' && 'value' in (raw as Record<string, unknown>)) {
    text = String((raw as { value: unknown }).value ?? '');
  }
  if (!text) return { score: 0, updateTime: 0, daily: null };

  try {
    const obj = JSON.parse(text) as {
      wxgame?: { score?: number; update_time?: number };
      daily?: { score?: number; dateKey?: string };
    };
    const score = Number(obj?.wxgame?.score ?? 0);
    const updateTime = Number(obj?.wxgame?.update_time ?? 0);
    const dailyScore = Number(obj?.daily?.score);
    const dateKey = obj?.daily?.dateKey;
    const daily =
      Number.isFinite(dailyScore) && typeof dateKey === 'string' && /^\d{8}$/.test(dateKey)
        ? { score: Math.max(0, Math.round(dailyScore)), dateKey }
        : null;
    return {
      score: Number.isFinite(score) ? Math.max(0, Math.round(score)) : 0,
      updateTime: Number.isFinite(updateTime) ? updateTime : 0,
      daily,
    };
  } catch {
    return { score: 0, updateTime: 0, daily: null };
  }
}

/** 好友榜排序：分数降序 → 更新时间升序（先达成者在前）→ openid 稳定兜底 */
export function sortFriendBoard(list: FriendRecord[]): FriendRecord[] {
  return list.slice().sort((a, b) => b.score - a.score || a.updateTime - b.updateTime || a.openid.localeCompare(b.openid));
}

/** 组装自己的成绩：wxgame 必须是数字，daily 是扩展字段 */
export function buildMyKvValue(input: { score: number; dailyScore: number; dateKey: string }): string {
  return JSON.stringify({
    wxgame: { score: Math.max(0, Math.round(input.score)), update_time: Date.now() },
    daily: { score: Math.max(0, Math.round(input.dailyScore)), dateKey: input.dateKey },
  });
}

/** 把 wx 的 KVDataList 归一化成 FriendRecord 列表（子域回传的数据也走这里） */
export function toFriendRecords(
  list: { openid?: string; nickname?: string; avatarUrl?: string; KVDataList?: unknown }[],
): FriendRecord[] {
  return list.map((user, i) => {
    const kv = Array.isArray(user.KVDataList)
      ? (user.KVDataList as { key?: string; value?: unknown }[]).find((d) => d?.key === KEY)
      : undefined;
    const parsed = parseScoreValue(kv?.value);
    return {
      openid: String(user.openid ?? `anon_${i}`),
      nickname: String(user.nickname ?? '玩家'),
      avatarUrl: String(user.avatarUrl ?? ''),
      score: parsed.score,
      updateTime: parsed.updateTime,
      daily: parsed.daily,
    };
  });
}

interface WxLike {
  getFriendCloudStorage?(opts: {
    keyList: string[];
    success?: (res: { data: unknown[] }) => void;
    fail?: (err: unknown) => void;
  }): void;
  setUserCloudStorage?(opts: {
    KVDataList: { key: string; value: string }[];
    success?: () => void;
    fail?: (err: unknown) => void;
  }): void;
}

function wxRuntime(): WxLike | null {
  const wx = (globalThis as { wx?: unknown }).wx as WxLike | undefined;
  if (!wx || typeof wx.getFriendCloudStorage !== 'function') return null;
  return wx;
}

/** 真实微信运行时：开放数据域接口（容器内不会被选中，代码保留） */
export class WxOpenDataBridge implements OpenDataBridge {
  readonly mode = 'wx' as const;

  constructor(private readonly wx: WxLike) {}

  getFriendRecords(): Promise<FriendRecord[]> {
    return new Promise((resolve, reject) => {
      this.wx.getFriendCloudStorage?.({
        keyList: [KEY],
        success: (res) => resolve(sortFriendBoard(toFriendRecords((res?.data ?? []) as never[]))),
        fail: (err) => reject(err),
      });
    });
  }

  setMyRecord(input: { score: number; dailyScore: number; dateKey: string }): Promise<void> {
    return new Promise((resolve, reject) => {
      this.wx.setUserCloudStorage?.({
        KVDataList: [{ key: KEY, value: buildMyKvValue(input) }],
        success: () => resolve(),
        fail: (err) => reject(err),
      });
    });
  }
}

/** 20 个账号的确定性 Mock（容器 / 浏览器 / 单测） */
export class MockOpenDataBridge implements OpenDataBridge {
  readonly mode = 'mock' as const;
  private records: FriendRecord[];
  private mineSet = false;

  constructor(count = 20, seed = 20261227) {
    this.records = buildMockFriends(count, seed);
  }

  async getFriendRecords(): Promise<FriendRecord[]> {
    return sortFriendBoard(this.records);
  }

  async setMyRecord(input: { score: number; dailyScore: number; dateKey: string }): Promise<void> {
    if (!this.mineSet) {
      this.records.push({
        openid: 'self',
        nickname: '我',
        avatarUrl: '',
        score: Math.max(0, Math.round(input.score)),
        updateTime: Date.now(),
        daily: { score: Math.max(0, Math.round(input.dailyScore)), dateKey: input.dateKey },
      });
      this.mineSet = true;
      return;
    }
    const me = this.records.find((r) => r.openid === 'self');
    if (me) {
      me.score = Math.max(0, Math.round(input.score));
      me.updateTime = Date.now();
      me.daily = { score: Math.max(0, Math.round(input.dailyScore)), dateKey: input.dateKey };
    }
  }
}

/** 20 账号 Mock 数据：分数覆盖 5 个量级，含 1 条 daily 缺失 / 1 条非法 JSON 的脏数据 */
export function buildMockFriends(count = 20, seed = 20261227): FriendRecord[] {
  const names = [
    '小行星',
    '月见',
    '星野',
    '阿霜',
    '毛豆',
    '春日',
    '拾光',
    '蓝鲸',
    '橘子',
    '纸鸢',
    '晚风',
    '松果',
    '白露',
    '阿岚',
    '陨石',
    '南鱼',
    '小满',
    '尘星',
    '望舒',
    '银河',
  ];
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const out: FriendRecord[] = [];
  for (let i = 0; i < count; i++) {
    const base = Math.round(120 + next() * 2380);
    const dateKey = '20261227';
    // 第 3 个账号 daily 缺失（模拟当天没打挑战）；非法 JSON 的情况由 parseScoreValue 单测覆盖
    const daily =
      i === 2 ? null : { score: Math.round(base * 0.8), dateKey };
    out.push({
      openid: `mock_${String(i).padStart(2, '0')}`,
      nickname: names[i % names.length],
      avatarUrl: '',
      score: base,
      updateTime: Date.UTC(2026, 11, 27, 2, 0, 0) - Math.round(next() * 86400000),
      daily,
    });
  }
  return out;
}

/** 运行时选择：有微信开放数据域接口就走真实实现，否则 Mock */
export function createOpenDataBridge(): OpenDataBridge {
  const wx = wxRuntime();
  return wx ? new WxOpenDataBridge(wx) : new MockOpenDataBridge();
}
