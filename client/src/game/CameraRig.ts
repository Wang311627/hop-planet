/**
 * 相机（技术方案 v2.5 §3：CameraRig 跟逻辑平面 2D）
 *
 * 目标点 = 玩家位置 + 0.35 ×（下一平台 - 玩家），保证前方留出预判空间。
 * 平滑用指数插值（0.22s 时间常数），只影响表现，不参与判定。
 */

export class CameraRig {
  xQ = 0;
  yQ = 0;
  zoom = 1;

  private shakeRemainMs = 0;
  private shakeTotalMs = 0;
  private shakeMag = 0;
  offsetX = 0;
  offsetY = 0;

  snapTo(xQ: number, yQ: number): void {
    this.xQ = xQ;
    this.yQ = yQ;
  }

  update(targetXQ: number, targetYQ: number, dtMs: number): void {
    const k = 1 - Math.exp(-dtMs / 220); // 时间常数 0.22s
    this.xQ += (targetXQ - this.xQ) * k;
    this.yQ += (targetYQ - this.yQ) * k;

    if (this.shakeRemainMs > 0) {
      this.shakeRemainMs -= dtMs;
      const falloff = Math.max(0, this.shakeRemainMs / Math.max(1, this.shakeTotalMs));
      const mag = this.shakeMag * falloff;
      // 用固定频率的三角波代替随机数：表现层也不需要 Math.random
      this.offsetX = Math.sin(this.shakeRemainMs * 0.85) * mag;
      this.offsetY = Math.cos(this.shakeRemainMs * 1.13) * mag;
    } else {
      this.offsetX = 0;
      this.offsetY = 0;
    }
  }

  shake(mag: number, ms: number): void {
    if (mag <= this.shakeMag * (this.shakeRemainMs / Math.max(1, this.shakeTotalMs))) return;
    this.shakeMag = mag;
    this.shakeRemainMs = ms;
    this.shakeTotalMs = ms;
  }
}
