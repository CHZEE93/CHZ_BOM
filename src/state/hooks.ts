import { useEffect } from 'react';
import type { Ctx, ExNode } from '../domain/bom';
import { itemOf } from '../domain/bom';
import type { Rollup } from '../domain/cost';
import type { MrpResult } from '../domain/mrp';
import type { SimEvent, SimResult, SimState } from '../domain/sim';
import type { Item, OrderMode } from '../domain/types';
import { getCtx, getExplosion, getMrp, getRollup, getSim, getStd } from './compute';
import { useStore } from './store';

export function useCtx(orderMode?: OrderMode): Ctx {
  const work = useStore((s) => s.work);
  const options = useStore((s) => s.options);
  const subs = useStore((s) => s.subs);
  return getCtx(work, options, subs, orderMode);
}

/** 현재 생산 수량으로 정전개한 결과 */
export function useExplosion(all = false): ExNode {
  const ctx = useCtx();
  const qty = useStore((s) => s.qty);
  const scrap = useStore((s) => s.exScrap);
  const y = useStore((s) => s.exYield);
  return getExplosion(ctx, ctx.root, qty, scrap, y, all);
}

export function useMrp(): MrpResult {
  const orderMode = useStore((s) => s.orderMode);
  const ctx = useCtx(orderMode);
  const qty = useStore((s) => s.qty);
  const opts = useStore((s) => s.mrp);
  return getMrp(ctx, qty, opts);
}

/** 표준원가 (시나리오 기준 수량) */
export function useStd(): Rollup {
  const work = useStore((s) => s.work);
  const options = useStore((s) => s.options);
  const subs = useStore((s) => s.subs);
  return getStd(work, options, subs);
}

/** 현재 생산 수량 기준 원가 전개 */
export function useRollup(): Rollup {
  const work = useStore((s) => s.work);
  const options = useStore((s) => s.options);
  const subs = useStore((s) => s.subs);
  const qty = useStore((s) => s.qty);
  return getRollup(work, options, subs, qty);
}

export interface SimView {
  sim: SimResult;
  cursor: number;
  state: SimState;
  prev: SimState;
  /** 방금 일어난 이벤트 */
  event?: SimEvent;
}

export function useSim(): SimView {
  const s = useStore();
  const sim = getSim(s.work, s.options, s.subs, s.qty, s.orderMode, s.issue, s.usageVar, s.timeVar, s.defects, s.priceVar, s.mrp);
  const cursor = Math.min(s.cursor, sim.events.length);
  return { sim, cursor, state: sim.states[cursor], prev: sim.states[Math.max(0, cursor - 1)], event: cursor > 0 ? sim.events[cursor - 1] : undefined };
}

export function useItem(id?: string): Item | undefined {
  const ctx = useCtx();
  return id ? itemOf(ctx, id) : undefined;
}

/** 재생 중이면 일정 간격으로 한 단계씩 진행 */
export function usePlayback(max: number): void {
  const playing = useStore((s) => s.playing);
  const speed = useStore((s) => s.speed);
  const tab = useStore((s) => s.tab);
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const s = useStore.getState();
      if (s.tab === 'systems') {
        if ((s.flowStep ?? 0) >= 13) s.set({ playing: false });
        else s.stepCursor(1);
      } else if (s.cursor >= max) s.set({ playing: false });
      else s.stepCursor(1);
    }, 1100 / speed);
    return () => window.clearInterval(id);
  }, [playing, speed, max, tab]);
}
