/**
 * 강조된 항목이 스크롤 밖에 있으면 보이는 곳으로 데려온다.
 * 가장 가까운 스크롤 영역만 움직이고, 페이지 전체는 건드리지 않는다.
 */
const scroller = (el: Element): HTMLElement | null => {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const cs = getComputedStyle(p);
    const y = /(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1;
    const x = /(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1;
    if (x || y) return p;
  }
  return null;
};

type Opts = { margin?: number; lead?: Element | null; top?: boolean; smooth?: boolean };

/** 스크롤 영역이 여럿이면(비교 화면의 좌우 트리 등) 영역마다 따로 맞춘다 */
export function reveal(els: Element[], opts: Opts & { leads?: Element[] } = {}) {
  const groups = new Map<HTMLElement, Element[]>();
  for (const e of els) {
    const box = scroller(e);
    if (box) groups.set(box, [...(groups.get(box) ?? []), e]);
  }
  for (const [box, group] of groups) revealIn(box, group, { ...opts, lead: opts.leads?.find((e) => group.includes(e)) ?? opts.lead });
}

function revealIn(box: HTMLElement, els: Element[], opts: Opts) {
  const m = opts.margin ?? 24;
  const view = box.getBoundingClientRect();
  // 스크롤 영역 위쪽에 붙어 있는 머리글(표 머리글 등)에 가리지 않게 한다
  const head = box.querySelector(':scope > table > thead, :scope > .sticky-head');
  const topPad = (head ? head.getBoundingClientRect().height : 0) + m;
  const rects = els.map((e) => e.getBoundingClientRect());
  let l = Math.min(...rects.map((r) => r.left));
  let t = Math.min(...rects.map((r) => r.top));
  let r = Math.max(...rects.map((q) => q.right));
  let b = Math.max(...rects.map((q) => q.bottom));
  const fitsW = r - l <= box.clientWidth - m * 2;
  const fitsH = b - t <= box.clientHeight - topPad - m;
  // 한 화면에 다 들어가지 않으면, 기준 항목을 포함하면서 강조된 것이 가장 많이 보이는 자리를 고른다
  if (!fitsW || !fitsH) {
    const lead = (opts.lead && els.includes(opts.lead) ? opts.lead : els[0]).getBoundingClientRect();
    const W = box.clientWidth - m * 2;
    const H = box.clientHeight - topPad - m;
    let best = { n: -1, lead: false, x: lead.left, y: lead.top };
    for (const cx of fitsW ? [l] : [...new Set(rects.map((q) => q.left))]) {
      for (const cy of fitsH ? [t] : [...new Set(rects.map((q) => q.top))]) {
        const inside = (q: DOMRect) => q.left >= cx - 1 && q.right <= cx + W + 1 && q.top >= cy - 1 && q.bottom <= cy + H + 1;
        const n = rects.filter(inside).length;
        const hasLead = inside(lead);
        // 기준 항목(선택된 것)이 보이는 자리를 먼저, 그 안에서 가장 많이 보이는 자리를 고른다
        if ((hasLead && !best.lead) || (hasLead === best.lead && n > best.n)) best = { n, lead: hasLead, x: cx, y: cy };
      }
    }
    const kept = rects.filter((q) => q.left >= best.x - 1 && q.right <= best.x + W + 1 && q.top >= best.y - 1 && q.bottom <= best.y + H + 1);
    const use = kept.length ? kept : [lead];
    l = Math.min(...use.map((q) => q.left));
    t = Math.min(...use.map((q) => q.top));
    r = Math.max(...use.map((q) => q.right));
    b = Math.max(...use.map((q) => q.bottom));
  }
  let dx = 0;
  let dy = 0;
  if (l < view.left + m) dx = l - (view.left + m);
  else if (r > view.left + box.clientWidth - m) dx = Math.min(r - (view.left + box.clientWidth - m), l - (view.left + m));
  if (opts.top) dy = t - (view.top + topPad);
  else if (t < view.top + topPad) dy = t - (view.top + topPad);
  else if (b > view.top + box.clientHeight - m) dy = Math.min(b - (view.top + box.clientHeight - m), t - (view.top + topPad));
  if (opts.top) dy = Math.min(dy, box.scrollHeight - box.clientHeight - box.scrollTop);
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  box.scrollBy({ left: dx, top: dy, behavior: opts.smooth ? 'smooth' : 'auto' });
}

/** 가운데 화면과 하단 표에서 지금 강조·선택된 것을 찾아 보이게 한다 */
export function revealEmphasis(root: ParentNode = document) {
  const view = root.querySelector('.stage .view');
  if (view) {
    const all = (sel: string) => [...view.querySelectorAll(sel)];
    const nodes = all('.node, .lot-node, .sysnode');
    const lit = nodes.some((n) => n.classList.contains('dim')) ? nodes.filter((n) => !n.classList.contains('dim')) : [];
    const sel = all('.sel');
    const leads = [...sel.filter((e) => !e.classList.contains('dim')), ...sel];
    // 강조 묶음이 있으면 그 묶음을, 없으면 선택된 것을 보여 준다
    if (lit.length) reveal(lit, { leads });
    else if (sel.length) reveal(sel, { leads });
  }
  const ledger = root.querySelector('.ledger');
  if (ledger) {
    const rows = [...ledger.querySelectorAll('tr.sel')];
    const lead = rows.find((r) => !r.classList.contains('dim')) ?? rows[0];
    if (lead) reveal([lead], { margin: 6 });
  }
}
