// Fast lookups over the center's records. A big center has thousands of
// students and tens of thousands of payments, installments and attendance
// marks, so screens must not scan whole lists inside loops.
//
// Each index is built once per list and cached against that list. The store
// never changes a list in place (mutate() makes new lists for whatever
// changed), so a cached index is always up to date; lists being edited inside
// mutate() are drafts and are always searched directly.

import { isDraft } from "immer";

const cache = new WeakMap<object, Map<string, unknown>>();

function memo<V>(list: object, key: string, build: () => V): V {
  let m = cache.get(list);
  if (!m) cache.set(list, (m = new Map()));
  if (!m.has(key)) m.set(key, build());
  return m.get(key) as V;
}

/** The item with this id, if any. */
export function byId<T extends { id: string }>(list: readonly T[], id: string | null | undefined): T | undefined {
  if (id == null) return undefined;
  if (list.length < 24 || isDraft(list)) return list.find((x) => x.id === id);
  return memo(list, "id", () => new Map(list.map((x) => [x.id, x]))).get(id);
}

const EMPTY: readonly never[] = Object.freeze([]);

/** The items whose `field` equals `value`, in list order. */
export function where<T, K extends keyof T & string>(list: readonly T[], field: K, value: T[K] | null | undefined): readonly T[] {
  if (value == null) return EMPTY;
  if (list.length < 24 || isDraft(list)) return list.filter((x) => x[field] === value);
  const groups = memo(list, "by:" + field, () => {
    const out = new Map<unknown, T[]>();
    for (const x of list) {
      const k = x[field];
      const arr = out.get(k);
      if (arr) arr.push(x);
      else out.set(k, [x]);
    }
    return out;
  });
  return groups.get(value) ?? EMPTY;
}

/** Any value derived from a list, cached until the list changes. */
export function derived<V>(list: object, key: string, build: () => V): V {
  if (isDraft(list)) return build();
  return memo(list, "d:" + key, build);
}
