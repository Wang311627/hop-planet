/**
 * save（云函数：cloudfunctions/save）
 *
 * op:
 *   merge（默认）  双设备合并，bestScore/bestLayers/bestCombo 取最大，集合取并集
 *   fetch          拉取权威存档
 *   deviceFetch    按 deviceId 拉取；该设备从未同步过 → 2002
 *   spend          扣金币；不足 → 2004
 *
 * 金币、coinToday 永远以服务端为准，客户端上报值忽略。
 */

import { checkVersion, requireUser } from '../auth.js';
import { defaultContext } from '../context.js';
import { fail, ok } from '../errors.js';

export async function main(event = {}, ctx = defaultContext) {
  const versionError = checkVersion(event);
  if (versionError) return versionError;

  const auth = requireUser(ctx, event);
  if (auth.error) return auth.error;
  const { uid } = auth;

  if (!ctx.store.rateOk(uid, 30)) return fail(5002);

  const payload = event.payload ?? {};
  const op = String(payload.op ?? 'merge');
  const deviceId = String(payload.deviceId ?? 'web').slice(0, 64);
  const save = ctx.store.getSave(uid);

  if (op === 'fetch') {
    return ok({ save: { ...save }, deviceRev: ctx.store.device(uid, deviceId).rev });
  }

  if (op === 'deviceFetch') {
    const key = `${uid}|${deviceId}`;
    const dev = ctx.store.devices.get(key);
    if (!dev) return fail(2002, { deviceId });
    return ok({ save: { ...save }, deviceRev: dev.rev });
  }

  if (op === 'spend') {
    const amount = Number(payload.amount);
    if (!Number.isFinite(amount) || amount <= 0) return fail(1001, { field: 'amount' });
    if (!ctx.store.spend(uid, amount)) {
      return fail(2004, { coin: ctx.store.getSave(uid).coin, amount });
    }
    return ok({ save: { ...ctx.store.getSave(uid) }, spent: Math.round(amount) });
  }

  if (op !== 'merge') return fail(1001, { field: 'op' });

  const merged = ctx.store.mergeSave(uid, payload.patch ?? {}, deviceId, payload.baseRev);
  if (merged.conflict) {
    return fail(2003, { deviceRev: merged.deviceRev, save: { ...merged.save } });
  }

  return ok({
    save: { ...merged.save },
    deviceRev: merged.deviceRev,
    serverAuthoritative: {
      bestScore: merged.save.bestScore,
      bestLayers: merged.save.bestLayers,
      coin: merged.save.coin,
      coinToday: merged.save.coinToday,
    },
  });
}
