import type { EntityType } from '../db/schema';

// Day 3 placeholder: routes already call collect/merge/dispatch; Day 4 (EXP-9) fills in the real work
export type RevalTarget = { siteIds: string[]; paths: string[] };

export const Revalidation = {
  async collect(_type: EntityType, _id: string): Promise<RevalTarget> {
    return { siteIds: [], paths: [] };
  },
  merge(...targets: RevalTarget[]): RevalTarget {
    return { siteIds: targets.flatMap((t) => t.siteIds), paths: targets.flatMap((t) => t.paths) };
  },
  dispatch(_target: RevalTarget, _reason: string) {},
};
