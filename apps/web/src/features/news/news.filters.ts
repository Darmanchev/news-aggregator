export interface Filters {
  source: string;
  tag: string;
  q: string;
  period?: "day" | "week" | "month" | "year";
  sort?: "newest" | "oldest" | "popular";
}

export function readFilters(): Filters {
  const params = new URLSearchParams(window.location.search);
  const period = params.get("period");
  const sort = params.get("sort");
  return {
    source: params.get("source") ?? "",
    tag: params.get("tag") ?? "",
    q: (params.get("q") ?? "").slice(0, 100),
    period:
      period === "day" || period === "week" || period === "month"
        ? period
        : undefined,
    sort: sort === "oldest" || sort === "popular" ? sort : undefined,
  };
}

export function filterParams(filters: Filters, params = new URLSearchParams()) {
  const values = {
    source: filters.source,
    tag: filters.tag,
    q: filters.q,
    period: filters.period === "year" ? undefined : filters.period,
    sort: filters.sort === "newest" ? undefined : filters.sort,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  return params;
}

export function writeFilters(next: Filters) {
  const url = new URL(window.location.href);
  filterParams(next, url.searchParams);
  if (url.href !== window.location.href)
    window.history.pushState(null, "", url);
}
