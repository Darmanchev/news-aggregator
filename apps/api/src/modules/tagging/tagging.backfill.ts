import { Article } from '../articles/articles.model.js';
import { sources } from '../sources/sources.config.js';
import type { TagClassifier } from './tagging.client.js';
import { cachedClassification, classifyArticleTags } from './tagging.classification.js';

export async function backfillTags(classifier: TagClassifier, limit: number, signal?: AbortSignal) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error('Use a limit from 1 to 1000.');
  signal?.throwIfAborted();
  const report = { checked: 0, attempted: 0, updated: 0, failed: 0 };
  const cursor = Article.find({ sourceId: { $in: sources.map((source) => source.id) } }).sort({ _id: 1 }).lean().cursor();
  try {
    for await (const article of cursor) {
      signal?.throwIfAborted();
      if (report.attempted >= limit) break;
      report.checked++;
      const cached = cachedClassification(article, article.classification, classifier.version);
      if (!cached) report.attempted++;
      const previous = article.classification ?? null;
      const previousTags = article.tags;
      try {
        await classifyArticleTags(article, classifier, cached, signal);
        signal?.throwIfAborted();
        if (cached && previousTags.length === article.tags.length && article.tags.every((id) => previousTags.includes(id))) continue;
        const result = await Article.updateOne({ _id: article._id, title: article.title, rssExcerpt: article.rssExcerpt ?? null, preview: article.preview ?? null, classification: previous, tags: previousTags }, {
          $set: { tags: article.tags, classification: article.classification },
        }, { runValidators: true });
        report.updated += result.modifiedCount;
      } catch {
        signal?.throwIfAborted();
        report.failed++;
        break;
      }
    }
  } finally { await cursor.close(); }
  return report;
}
