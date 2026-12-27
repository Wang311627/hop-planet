/**
 * save（云函数：cloudfunctions/save）
 *
 * op:
 *   merge（默认）  双设备合并，bestScore/bestLayers/bestCombo 取最大，集合取并集；
 *                  合并后立刻做一次成就判发（幂等，重复提交同一 bestLayers 不重复发币）
 *   fetch          拉取权威存档（顺带补判成就）
 *   deviceFetch    按 deviceId 拉取；该设备从未同步过 → 2002
 *   spend          扣金币；不足 → 2004
 *   buyRole        金币购买角色（11_shop_config）：持久化到 ownedRoles，重复购买不重复扣费
 *   equipRole      穿戴已拥有角色
 *
 * 金币、coinToday 永远以服务端为准，客户端上报值忽略。
 */

import { checkVersion, requireUser } from '../auth.js';
import { defaultContext } from '../context.js';
import { fail, ok } from '../errors.js';
import { achievementBoard, applyAchievements, roleItem } from '../achievements.js';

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
    applyAchievements(ctx.store, uid, { bestLayers: save.bestLayers });
    return ok({ save: { ...ctx.store.getSave(uid) }, deviceRev: ctx.store.device(uid, deviceId).rev });
  }

  if (op === 'deviceFetch') {
    const key = `${uid}|${deviceId}`;
    const dev = ctx.store.devices.get(key);
    if (!dev) return fail(2002, { deviceId });
    applyAchievements(ctx.store, uid, { bestLayers: save.bestLayers });
    return ok({ save: { ...ctx.store.getSave(uid) }, deviceRev: dev.rev });
  }

  if (op === 'spend') {
    const amount = Number(payload.amount);
    if (!Number.isFinite(amount) || amount <= 0) return fail(1001, { field: 'amount' });
    if (!ctx.store.spend(uid, amount)) {
      return fail(2004, { coin: ctx.store.getSave(uid).coin, amount });
    }
    return ok({ save: { ...ctx.store.getSave(uid) }, spent: Math.round(amount) });
  }

  // 角色商店：金币购买，服务端定价与扣费，重复购买幂等（不重复扣币）
  if (op === 'buyRole') {
    const item = roleItem(payload.roleId);
    if (!item || item.unlockType !== 'coin') return fail(1001, { field: 'roleId' });
    const cur = ctx.store.getSave(uid);
    if (cur.ownedRoles.includes(item.id)) {
      return ok({ save: { ...cur }, item, alreadyOwned: true, spent: 0 });
    }
    if (!ctx.store.spend(uid, item.price)) {
      return fail(2004, { coin: cur.coin, amount: item.price, roleId: item.id });
    }
    cur.ownedRoles.push(item.id);
    cur.role = item.id;
    cur.rev += 1;
    cur.updatedAt = ctx.now();
    return ok({ save: { ...cur }, item, alreadyOwned: false, spent: item.price });
  }

  if (op === 'equipRole') {
    const item = roleItem(payload.roleId);
    const cur = ctx.store.getSave(uid);
    if (!item) return fail(1001, { field: 'roleId' });
    if (!cur.ownedRoles.includes(item.id)) return fail(2004, { reason: 'not_owned', roleId: item.id });
    cur.role = item.id;
    cur.rev += 1;
    cur.updatedAt = ctx.now();
    return ok({ save: { ...cur }, role: item.id });
  }

  if (op !== 'merge') return fail(1001, { field: 'op' });

  const merged = ctx.store.mergeSave(uid, payload.patch ?? {}, deviceId, payload.baseRev);
  if (merged.conflict) {
    return fail(2003, { deviceRev: merged.deviceRev, save: { ...merged.save } });
  }

  // 合并后判发成就（幂等）：bestLayers 提升到位即发币/解锁主题
  const ach = applyAchievements(ctx.store, uid, { bestLayers: merged.save.bestLayers });

  return ok({
    save: { ...ctx.store.getSave(uid) },
    deviceRev: merged.deviceRev,
    serverAuthoritative: {
      bestScore: merged.save.bestScore,
      bestLayers: merged.save.bestLayers,
      coin: ctx.store.getSave(uid).coin,
      coinToday: ctx.store.getSave(uid).coinToday,
    },
    achievements: achievementBoard(ctx.store.getSave(uid)),
    claimed: ach.claimed,
    coinGranted: ach.coinGranted,
  });
}
