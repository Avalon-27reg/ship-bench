// List pagination. Specification: README.md, section paginate.

export const PAGE_SIZES = [20, 50, 100] as const;

export type Page<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  pages: number;
};

export function paginate<T>(items: T[], page: number, pageSize: number): Page<T> {
  void items;
  void page;
  void pageSize;
  throw new Error("Benchmark task: implement paginate per README.md");
}
