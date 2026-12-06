import { ApiError } from '@/api/client';
import type { Me } from '@/features/me/useMe';

type Worker = NonNullable<Me['worker']>;
export type MeArea = Worker['areas'][number];

export const sameSet = (a: number[], b: number[]) => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((v) => y.has(v));
};

/** Neighborhoods grouped by municipality, in the order the API sends them. */
export function groupByMunicipality(areas: MeArea[]) {
  const groups: { id: number; name: string; areas: MeArea[] }[] = [];
  for (const a of areas) {
    const parentId = Number(a.parentId);
    let g = groups.find((x) => x.id === parentId);
    if (!g) groups.push((g = { id: parentId, name: a.parentName, areas: [] }));
    g.areas.push(a);
  }
  return groups;
}

/** Server field errors (400 validation_failed `errors`) for the given fields; empty when it is not that kind of error. */
export function serverFieldErrors<F extends string>(error: unknown, fields: readonly F[]): F[] {
  if (!(error instanceof ApiError) || error.status !== 400 || !error.fields) return [];
  return fields.filter((f) => f in error.fields!);
}
