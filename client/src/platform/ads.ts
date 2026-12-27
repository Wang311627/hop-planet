/**
 * 激励视频广告适配层（W5：广告留接口、默认不接）
 *
 * 真实调用点（保留，容器内不会执行）：
 *   const ad = wx.createRewardedVideoAd({ adUnitId })
 *   ad.onClose(res => res.isEnded ? 发奖 : 不发奖)
 *   ad.show()
 *
 * 开关由服务端下发（login/config 的 features.adEnabled，默认 false）：
 *   - false：`show()` 直接返回 { ok:false, reason:'disabled' }，业务层改走免费/金币兜底；
 *   - true ：走真实 wx 广告；浏览器没有 wx → Mock 模拟"完整观看"。
 */

export interface AdUnit {
  scene: string;
  /** 微信后台申请的广告位 id（打开开关后填入） */
  adUnitId: string;
}

/** 广告位 id 占位：正式接广告时替换为微信后台真实 id */
export const AD_UNITS: Record<string, AdUnit> = {
  revive: { scene: 'revive', adUnitId: 'adunit-hop-revive' },
  double: { scene: 'double', adUnitId: 'adunit-hop-double' },
  dailyRetry: { scene: 'dailyRetry', adUnitId: 'adunit-hop-retry' },
  coinChest: { scene: 'coinChest', adUnitId: 'adunit-hop-chest' },
};

export interface AdShowResult {
  ok: boolean;
  /** disabled = 开关关闭；unavailable = 无广告实例；cancelled = 用户中途关闭 */
  reason?: 'disabled' | 'unavailable' | 'cancelled' | 'error' | 'mock';
  mock?: boolean;
}

interface RewardedAdLike {
  onClose(cb: (res: { isEnded?: boolean }) => void): void;
  offClose?(cb: (res: { isEnded?: boolean }) => void): void;
  onError?(cb: (err: unknown) => void): void;
  load?(): Promise<void>;
  show(): Promise<void>;
}

interface WxAdsLike {
  createRewardedVideoAd?(opts: { adUnitId: string }): RewardedAdLike;
}

export class RewardedAdService {
  private enabled = false;
  private readonly cache = new Map<string, RewardedAdLike>();

  get adEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(on: boolean): void {
    this.enabled = !!on;
  }

  /** 微信侧先创建实例并缓存，避免首次 show 拉取超时 */
  private instance(scene: string): RewardedAdLike | null {
    const unit = AD_UNITS[scene];
    const wx = (globalThis as { wx?: WxAdsLike }).wx;
    if (!unit || !wx?.createRewardedVideoAd) return null;
    let ad = this.cache.get(scene);
    if (!ad) {
      ad = wx.createRewardedVideoAd({ adUnitId: unit.adUnitId });
      this.cache.set(scene, ad);
    }
    return ad ?? null;
  }

  /**
   * 拉起激励视频。只有完整观看（isEnded=true）才返回 ok，业务层再调 adVerify 校验。
   */
  async show(scene: string): Promise<AdShowResult> {
    if (!this.enabled) return { ok: false, reason: 'disabled' };

    const ad = this.instance(scene);
    if (!ad) {
      // 打开开关但当前容器没有微信广告 SDK：Mock 一次完整观看，方便验收链路
      await new Promise((r) => setTimeout(r, 120));
      return { ok: true, mock: true, reason: 'mock' };
    }

    return new Promise<AdShowResult>((resolve) => {
      let settled = false;
      const done = (r: AdShowResult): void => {
        if (settled) return;
        settled = true;
        ad.offClose?.(onClose);
        resolve(r);
      };
      const onClose = (res: { isEnded?: boolean }): void => {
        done(res?.isEnded ? { ok: true } : { ok: false, reason: 'cancelled' });
      };
      ad.onClose(onClose);
      ad.onError?.(() => done({ ok: false, reason: 'error' }));
      Promise.resolve(ad.show()).catch(() => {
        // 首次拉取失败时重试一次（微信常见坑）
        Promise.resolve(ad.load?.())
          .then(() => ad.show())
          .catch(() => done({ ok: false, reason: 'unavailable' }));
      });
    });
  }
}
