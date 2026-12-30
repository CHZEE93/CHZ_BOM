import { type Ctx, type ExNode, explode, makeCtx } from '../domain/bom';
import { type Rollup, rollup } from '../domain/cost';
import { type MrpOpts, type MrpResult, runMrp } from '../domain/mrp';
import { type SimResult, type SimSettings, runSim } from '../domain/sim';
import type { OrderMode, Scenario } from '../domain/types';

/** 인자가 같으면(참조 동일) 이전 결과를 돌려주는 작은 캐시 */
function memo<A extends unknown[], R>(fn: (...args: A) => R, size = 6): (...args: A) => R {
  const cache: { args: A; value: R }[] = [];
  return (...args: A) => {
    const hit = cache.find((c) => c.args.length === args.length && c.args.every((a, i) => Object.is(a, args[i])));
    if (hit) return hit.value;
    const value = fn(...args);
    cache.unshift({ args, value });
    if (cache.length > size) cache.pop();
    return value;
  };
}

type Opt = Record<string, string>;

export const getCtx = memo((work: Scenario, options: Opt, subs: Opt, orderMode?: OrderMode): Ctx => makeCtx(work, { options, subs, orderMode }));

/** 표준원가: 시나리오의 기준 생산 수량에서 계산한다 */
export const getStd = memo((work: Scenario, options: Opt, subs: Opt): Rollup => rollup(getCtx(work, options, subs), work.root, work.defaultQty));

export const getRollup = memo((work: Scenario, options: Opt, subs: Opt, qty: number): Rollup => rollup(getCtx(work, options, subs), work.root, qty));

export const getExplosion = memo(
  (ctx: Ctx, root: string, qty: number, scrap: boolean, useYield: boolean, all: boolean): ExNode => explode(ctx, root, qty, { scrap, yield: useYield, all }),
  12,
);

export const getMrp = memo((ctx: Ctx, qty: number, opts: MrpOpts): MrpResult => runMrp(ctx, ctx.root, qty, opts));

export const getSim = memo(
  (
    work: Scenario, options: Opt, subs: Opt, qty: number, orderMode: OrderMode, issue: SimSettings['issue'],
    usageVar: number, timeVar: number, defects: number, priceVar: number, mrp: MrpOpts,
  ): SimResult =>
    runSim(
      getCtx(work, options, subs, orderMode),
      { qty, orderMode, issue, usageVar, timeVar, defects, priceVar, mrp },
      getStd(work, options, subs).unit,
    ),
);
