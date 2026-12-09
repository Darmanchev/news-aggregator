import type { Item } from 'rss-parser';
import { decodeHTML } from 'entities';
import type { ArticleInput } from '../articles/articles.model.js';
import { assignTags } from '../tagging/tagging.service.js';
import { sources, isSourceImageUrl } from '../sources/sources.config.js';

function plainText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return decodeHTML(value.slice(0, 20_000).replace(/<[^>]*>/g, ' ')).replace(/\s+/gu, ' ').trim();
}

export function articleExcerpt(item: Item, sourceId: string): string {
  const limit = sources.find((source) => source.id === sourceId)?.previewPolicy?.maxExcerptLength ?? 500;
  return plainText(item.contentSnippet ?? item.content).slice(0, limit);
}

function embeddedImageUrl(content: string = ''): string | undefined {
  // shortcut: scan the first RSS image tag, use an HTML parser if full-document extraction becomes necessary.
  const tag = content.slice(0, 20_000).match(/<img\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/i)?.[0];
  if (!tag) return undefined;
  for (const attribute of tag.matchAll(/\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    if (attribute[1]?.toLowerCase() === 'src') return attribute[2] ?? attribute[3] ?? attribute[4];
  }
  return undefined;
}

export function normalizePreview(item: Item, sourceId: string, excerpt = articleExcerpt(item, sourceId)): ArticleInput['preview'] {
  const source = sources.find(({ id }) => id === sourceId);
  if (!source?.imageHosts) return null;
  const enclosure = item.enclosure;
  const enclosurePhoto = enclosure && ['image/jpg', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(enclosure.type ?? '')
    && isSourceImageUrl(enclosure.url, sourceId);
  const imageUrl = enclosurePhoto ? enclosure.url : decodeHTML(embeddedImageUrl(item.content) ?? '');
  const author = plainText(item.creator);
  if (!author || !excerpt) return null;
  if (author.length > 200 || typeof imageUrl !== 'string' || imageUrl.length > 2048) return null;
  try {
    const image = new URL(imageUrl);
    if (!isSourceImageUrl(image.href, sourceId)) return null;
    return { origin: 'rss', imageUrl: image.href, author, excerpt };
  } catch { return null; }
}

export function normalizeArticle(item: Item, sourceId: string, now: Date): ArticleInput | null {
  const title = plainText(item.title);
  if (!title || title.length > 500 || typeof item.link !== 'string' || item.link.length > 2048) return null;

  let url: URL;
  try { url = new URL(item.link); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key);
  }
  if (url.href.length > 2048) return null;
  const externalId = typeof item.guid === 'string' && item.guid.trim() ? item.guid.trim() : url.href;
  if (externalId.length > 2048) return null;
  // Do not inherit the server's timezone for publisher dates without an offset.
  const unzoned = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(item.pubDate ?? '');
  const date = new Date(unzoned ? '' : item.isoDate ?? item.pubDate ?? '');
  const rssExcerpt = articleExcerpt(item, sourceId);
  const preview = normalizePreview(item, sourceId, rssExcerpt);

  return {
    sourceId, externalId, title, url: url.href, rssExcerpt,
    publishedAt: Number.isFinite(date.getTime()) && date <= now ? date : now,
    tags: assignTags(`${title} ${rssExcerpt}`, Array.isArray(item.categories) ? item.categories.filter((value) => typeof value === 'string').slice(0, 50) : []),
    ...(preview ? { preview } : {}),
  };
}
