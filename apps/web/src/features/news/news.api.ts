import { filterParams, type Filters } from "./news.filters";

export interface Option {
  id: string;
  name: string;
  parentId?: string;
}
export interface Article {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  sourceId: string;
  sourceName: string;
  imageLabel?: string | null;
  tags: string[];
  preview?: { imageUrl: string; author: string; excerpt: string } | null;
}
export interface ArticlePage {
  items: Article[];
  nextCursor: string | null;
}
async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json() as Promise<T>;
}

export function fetchArticles(
  filters: Filters,
  signal: AbortSignal,
  cursor?: string,
): Promise<ArticlePage> {
  const query = filterParams(filters);
  query.set("limit", "20");
  if (cursor) query.set("cursor", cursor);
  return getJson(`/api/articles?${query}`, signal);
}

export async function fetchOptions(signal: AbortSignal) {
  const [sources, tags] = await Promise.all([
    getJson<{ items: Option[] }>("/api/sources", signal),
    getJson<{ items: Option[] }>("/api/tags", signal),
  ]);
  return { sources: sources.items, tags: tags.items };
}

export function recordArticleOpen(id: string) {
  void fetch(`/api/articles/${encodeURIComponent(id)}/open`, {
    method: "POST",
    keepalive: true,
  }).catch(() => {});
}

export async function fetchLastCollectionAt(signal: AbortSignal) {
  const { items } = await getJson<{
    items: { lastSuccessAt: string | null }[];
  }>("/api/sources/status", signal);
  return items.reduce<string | null>(
    (latest, { lastSuccessAt }) =>
      lastSuccessAt && (!latest || lastSuccessAt > latest)
        ? lastSuccessAt
        : latest,
    null,
  );
}
