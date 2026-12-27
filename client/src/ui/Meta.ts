/**
 * W5 面板：商店（角色 / 主题 / 成就）与排行榜（好友榜 + 每日 Top100）
 *
 * 与 Hud 分开，避免把对局 HUD 逻辑撑大；DOM 节点在 index.html 里，
 * 迁移 Cocos 时这两个面板对应 UIManager 的两个全屏页。
 */

import type { AchievementItem } from '../core/catalog';
import type { RankEntry } from '../platform/IPlatform';

export interface ShopRoleView {
  id: string;
  name: string;
  price: number;
  desc: string;
  owned: boolean;
  equipped: boolean;
}

export interface ShopThemeView {
  id: string;
  name: string;
  needLayers: number;
  desc: string;
  unlocked: boolean;
  active: boolean;
  color: string;
}

export interface ShopAchievementView extends AchievementItem {
  claimed: boolean;
  reached: boolean;
  rewardText: string;
}

export interface ShopView {
  coin: number;
  roles: ShopRoleView[];
  themes: ShopThemeView[];
  achievements: ShopAchievementView[];
  subText: string;
}

export interface MetaCallbacks {
  onBuyRole: (roleId: string) => void;
  onEquipRole: (roleId: string) => void;
  onPickTheme: (themeId: string) => void;
  onCloseShop: () => void;
  onTab: (tab: 'friend' | 'daily') => void;
  onCloseRank: () => void;
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少 DOM 节点 #${id}`);
  return node as T;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export class MetaUI {
  private shopOverlay = el('overlay-shop');
  private rankOverlay = el('overlay-rank');
  private roleList = el('shop-roles');
  private themeList = el('shop-themes');
  private achList = el('shop-ach');
  private rankList = el('rank-list');
  private rankNote = el('rank-note');
  private tabFriend = el('tab-friend');
  private tabDaily = el('tab-daily');

  constructor(private readonly cb: MetaCallbacks) {
    el('btn-shop-close').addEventListener('click', () => this.cb.onCloseShop());
    el('btn-rank-close').addEventListener('click', () => this.cb.onCloseRank());
    this.tabFriend.addEventListener('click', () => this.cb.onTab('friend'));
    this.tabDaily.addEventListener('click', () => this.cb.onTab('daily'));

    // 事件委托：卡片由 innerHTML 渲染，避免逐卡绑定
    this.roleList.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button[data-role]') as HTMLButtonElement | null;
      if (!btn) return;
      const id = btn.dataset.role;
      if (!id) return;
      if (btn.dataset.act === 'buy') this.cb.onBuyRole(id);
      else this.cb.onEquipRole(id);
    });
    this.themeList.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button[data-theme]') as HTMLButtonElement | null;
      if (btn?.dataset.theme) this.cb.onPickTheme(btn.dataset.theme);
    });
  }

  showShop(): void {
    this.shopOverlay.classList.remove('hidden');
  }

  hideShop(): void {
    this.shopOverlay.classList.add('hidden');
  }

  get shopOpen(): boolean {
    return !this.shopOverlay.classList.contains('hidden');
  }

  renderShop(view: ShopView): void {
    el('shop-coin').textContent = `◈ ${view.coin}`;
    el('shop-sub').textContent = view.subText;

    this.roleList.innerHTML = view.roles
      .map((r) => {
        const action = r.equipped
          ? '<span class="tag on">使用中</span>'
          : r.owned
            ? `<button class="ghost" data-role="${esc(r.id)}" data-act="equip">使用</button>`
            : `<button class="primary" data-role="${esc(r.id)}" data-act="buy">◈ ${r.price} 购买</button>`;
        return `<div class="card${r.equipped ? ' active' : ''}">
          <div class="card-name">${esc(r.name)}</div>
          <div class="card-desc">${esc(r.desc)}</div>
          <div class="card-foot">${action}</div>
        </div>`;
      })
      .join('');

    this.themeList.innerHTML = view.themes
      .map((t) => {
        const action = t.active
          ? '<span class="tag on">使用中</span>'
          : t.unlocked
            ? `<button class="ghost" data-theme="${esc(t.id)}">使用</button>`
            : `<span class="tag">${t.needLayers} 层解锁</span>`;
        return `<div class="card${t.unlocked ? '' : ' locked'}">
          <div class="card-name"><span class="swatch" style="background:${esc(t.color)}"></span>${esc(t.name)}</div>
          <div class="card-desc">${esc(t.desc)}</div>
          <div class="card-foot">${action}</div>
        </div>`;
      })
      .join('');

    this.achList.innerHTML = view.achievements
      .map(
        (a) => `<div class="ach-row${a.claimed ? ' done' : ''}">
          <span class="ach-name">${esc(a.name)}</span>
          <span class="ach-cond">${a.threshold} 层</span>
          <span class="ach-reward">${esc(a.rewardText)}</span>
          <span class="ach-state">${a.claimed ? '已领取' : a.reached ? '可领取' : '未达成'}</span>
        </div>`,
      )
      .join('');
  }

  showRank(): void {
    this.rankOverlay.classList.remove('hidden');
  }

  hideRank(): void {
    this.rankOverlay.classList.add('hidden');
  }

  get rankOpen(): boolean {
    return !this.rankOverlay.classList.contains('hidden');
  }

  setTab(tab: 'friend' | 'daily'): void {
    this.tabFriend.classList.toggle('on', tab === 'friend');
    this.tabDaily.classList.toggle('on', tab === 'daily');
  }

  renderRank(tab: 'friend' | 'daily', entries: RankEntry[], verText: string, note: string): void {
    el('rank-ver').textContent = verText;
    this.rankNote.textContent = note;
    if (entries.length === 0) {
      // 三种零行状态要能区分：加载中 / 加载失败 / 真·空榜
      const loading = verText === '加载中…';
      const failed = !loading && verText.includes('失败');
      const state = loading ? 'loading' : failed ? 'error' : 'empty';
      const text = loading
        ? '正在读取好友榜…'
        : failed
          ? '好友榜加载失败，关闭后可重试'
          : tab === 'friend'
            ? '还没有好友成绩，先跑一局吧'
            : '还没有成绩，先跑一局吧';
      this.rankList.innerHTML = `<div class="rank-empty rank-${state}">${text}</div>`;
      return;
    }
    this.rankList.innerHTML = entries
      .map(
        (e) => `<div class="rank-row${e.self ? ' self' : ''}">
          <span class="rank-no">${e.rank}</span>
          <span class="rank-name">${esc(e.nickname)}${e.self && e.nickname !== '我' ? '（我）' : ''}</span>
          <span class="rank-layers">${e.layers > 0 ? `${e.layers} 层` : ''}</span>
          <span class="rank-score">${e.score}</span>
        </div>`,
      )
      .join('');
  }
}
