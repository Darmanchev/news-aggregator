import { readConfig } from '../config.js';
import { connectDatabase, disconnectDatabase } from '../infrastructure/database.js';
import { Article } from '../modules/articles/articles.model.js';
import { normalizeArticle } from '../modules/ingestion/article.normalizer.js';
import { fetchFeed } from '../modules/ingestion/rss.client.js';
import { sources } from '../modules/sources/sources.config.js';

try {
  await connectDatabase(readConfig().mongoUri);
  for (const source of sources.filter((source) => source.imageHosts?.length)) {
    try {
      const feed = await fetchFeed(source.feedUrl);
      let updated = 0;
      for (const item of feed.items) {
        const article = normalizeArticle(item, source.id, new Date());
        if (!article?.preview) continue;
        const result = await Article.updateOne({
          sourceId: source.id, externalId: article.externalId, title: article.title,
          'preview.origin': { $ne: 'rss' },
        }, { $set: { preview: article.preview } }, { runValidators: true });
        updated += result.modifiedCount;
      }
      console.log(JSON.stringify({ sourceId: source.id, updated }));
    } catch (error) {
      console.error(source.id, error instanceof Error ? error.message : 'Photo update failed');
      process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Photo update failed');
  process.exitCode = 1;
} finally { await disconnectDatabase(); }
