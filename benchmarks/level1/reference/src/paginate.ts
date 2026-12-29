// Reference solution for benchmark selftest. Not exposed to evaluated agents.

export const PAGE_SIZES = [20, 50, 100] as const;

export type Page<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  pages: number;
};

export function paginate<T>(items: T[], page: number, pageSize: number): Page<T> {
  if (!(PAGE_SIZES as readonly number[]).includes(pageSize)) throw new RangeError("pageSize must be 20, 50 or 100");
  if (!Number.isInteger(page) || page < 1) throw new RangeError("page must be an integer >= 1");
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const p = Math.min(page, pages);
  return { items: items.slice((p - 1) * pageSize, p * pageSize), page: p, pageSize, total, pages };
}
