import type { Bom, BomLine, Item, ItemType, WorkCenter } from '../../domain/types';

type Extra = Partial<Omit<Item, 'id' | 'name' | 'type' | 'procurement' | 'uom'>>;

export const make = (id: string, name: string, type: ItemType, uom: string, extra: Extra = {}): Item => ({
  id, name, type, procurement: 'MAKE', uom, leadTime: 1, ...extra,
});

export const buy = (id: string, name: string, type: ItemType, uom: string, price: number, extra: Extra = {}): Item => ({
  id, name, type, procurement: 'BUY', uom, price, leadTime: 7, ...extra,
});

export const phantom = (id: string, name: string, uom: string, note?: string): Item => ({
  id, name, type: 'PHANTOM', procurement: 'NONE', uom, leadTime: 0, note,
});

export const wc = (id: string, name: string, laborRate: number, overheadRate: number, capacity = 480): WorkCenter => ({
  id, name, laborRate, overheadRate, capacity,
});

export const bom = (parent: string, baseQty: number, lines: BomLine[], extra: Partial<Bom> = {}): Bom => ({
  parent, baseQty, revision: 'A', effectiveFrom: '2024-01-01', lines, ...extra,
});
