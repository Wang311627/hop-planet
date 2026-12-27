/**
 * 计分与金币（技术方案 v2.5 §4.4，策划 v0.4 §2.6 / §2.7）
 *
 *  分数 = 层数×10 + Σ(10×倍率，仅 Perfect) + Σ平台类型加分
 *  金币 = min(层数×2 + Perfect次数×10 + Σ平台类型金币, 400)
 *
 * 倍率与奖励分全部查 tb_combo / tb_score，不硬编码。
 * 稳 / 险 / 吸附对连击"不涨不断"，只有落空清零（§1.5）。
 */

export class ScoreSystem {
  /** @param {import('./types.js').TablesLike} tables */
  constructor(tables) {
    this.tables = tables;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.perfects = 0;
    this.layers = 0;
    this.coin = 0;
    this.coinToday = 0;
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.perfects = 0;
    this.layers = 0;
    this.coin = 0;
  }

  onLand(tier, platformType) {
    if (tier === 'MISS') {
      this.combo = 0;
      return;
    }
    this.layers += 1;
    this.score += this.tables.rule('SCORE_PER_LAYER');
    this.coin += this.tables.rule('COIN_PER_LAYER');

    const info = this.tables.platformType(platformType);
    this.score += info.scoreBonus;
    this.coin += info.coinBonus;

    if (tier === 'PERFECT') {
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.perfects += 1;
      const tierIndex = Math.min(this.combo, this.tables.combo.length);
      this.score += this.tables.combo[tierIndex - 1].perfectScore;
      this.coin += this.tables.rule('COIN_PER_PERFECT');
    }
    // SAFE / RISKY / SNAPPED：连击不涨不断
  }

  /** 当前倍率（毫，1000 = 1.0），HUD 用 */
  multiplierMilli() {
    const tier = Math.max(1, Math.min(this.combo, this.tables.combo.length));
    return this.tables.combo[tier - 1].multiplierMilli;
  }

  /** 复活：分数保留，连击归 1 */
  onRevive() {
    this.combo = 1;
  }

  /** 本局应发金币（单局 400 封顶，再扣每日剩余额度；真正入账以服务端为准） */
  finalize() {
    let coin = Math.min(this.coin, this.tables.rule('COIN_PER_GAME_CAP'));
    const left = Math.max(0, this.tables.rule('COIN_DAILY_CAP') - this.coinToday);
    coin = Math.min(coin, left);
    return coin;
  }
}
