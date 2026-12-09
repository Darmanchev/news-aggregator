import type { Item } from 'rss-parser';
import type { Source } from '../sources/sources.config.js';
import { saveArticle } from '../articles/articles.service.js';
import { normalizeArticle } from './article.normalizer.js';
import type { TagClassifier } from '../tagging/tagging.client.js';
import { Article } from '../articles/articles.model.js';
import { cachedClassification, classifyArticleTags } from '../tagging/tagging.classification.js';
import { fetchFeed } from './rss.client.js';
import { recordCollectionAttempt, recordCollectionFailure, recordCollectionSuccess } from '../sources/sources.service.js';

interface CollectionOptions {
  loadFeed?: (url: string, signal?: AbortSignal) => Promise<{ items: Item[] }>;
  now?: Date;
  signal?: AbortSignal;
  classifier?: TagClassifier;
}

export async function collectSources(sources: Source[], options: CollectionOptions = {}) {
  const report = { processed: 0, skipped: 0, failed: [] as { sourceId: string; message: string }[] };
  const tagging = { available: true };
  for (const source of sources) {
    if (options.signal?.aborted) break;
    const result = await collectSource(source, options, tagging);
    report.processed += result.processed;
    report.skipped += result.skipped;
    if (result.error !== null) report.failed.push({ sourceId: source.id, message: result.error });
  }
  return report;
}

async function collectSource(source: Source, {
  loadFeed = (url, signal) => fetchFeed(url, fetch, signal),
  now: fixedTime, signal, classifier,
}: CollectionOptions, tagging: { available: boolean }) {
  const now = fixedTime ?? new Date();
  const result = { processed: 0, skipped: 0, error: null as string | null };
  try {
    await recordCollectionAttempt(source.id, now);
    signal?.throwIfAborted();
    const feed = await loadFeed(source.feedUrl, signal);
    let failedCount = 0;
    let firstError: string | undefined;
    for (const item of feed.items) {
      signal?.throwIfAborted();
      try {
        const article = normalizeArticle(item, source.id, now);
        if (!article) { result.skipped++; continue; }
        if (classifier) {
          try {
            const stored = await Article.findOne({ sourceId: article.sourceId, externalId: article.externalId }).select('classification').lean();
            const cached = cachedClassification(article, stored?.classification, classifier.version);
            if (cached || tagging.available) await classifyArticleTags(article, classifier, cached, signal);
          }
          catch {
            signal?.throwIfAborted();
            tagging.available = false;
            console.error('AI tagging unavailable; using keyword rules for the rest of this collection.');
          }
        }
        signal?.throwIfAborted();
        await saveArticle(article, now);
        result.processed++;
      } catch (error) {
        signal?.throwIfAborted();
        failedCount++;
        firstError ??= error instanceof Error ? error.message : 'Unknown article failure';
      }
    }
    signal?.throwIfAborted();
    if (failedCount) throw new Error(`${failedCount} article(s) failed; first error: ${firstError}`);
    await recordCollectionSuccess(source.id, fixedTime ?? new Date());
  } catch (error) {
    if (signal?.aborted) return result;
    try { await recordCollectionFailure(source.id, now); }
    catch { /* Keep collecting other sources when status storage fails. */ }
    result.error = error instanceof Error ? error.message : 'Unknown collection failure';
  }
  return result;
}
