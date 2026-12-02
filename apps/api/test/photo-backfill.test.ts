import { expect, it, vi } from 'vitest';
import { Article } from '../src/modules/articles/articles.model.js';
import { SourceStatus } from '../src/modules/sources/sources.model.js';
import { fetchFeed } from '../src/modules/ingestion/rss.client.js';

vi.mock('../src/config.js', () => ({ readConfig: () => ({ mongoUri: 'test' }) }));
vi.mock('../src/infrastructure/database.js', () => ({ connectDatabase: vi.fn(), disconnectDatabase: vi.fn() }));
vi.mock('../src/modules/ingestion/rss.client.js', () => ({ fetchFeed: vi.fn() }));

it('only updates an existing RSS photo candidate, leaving tags and collection status alone', async () => {
  vi.mocked(fetchFeed).mockImplementation(async (url) => ({
    items: url.includes('offnews') ? [{ guid: 'story', title: 'Story', link: 'https://offnews.bg/story',
      creator: 'Reporter', contentSnippet: 'Excerpt', enclosure: { type: 'image/jpeg', url: 'https://i2.offnews.bg/img.jpg' } }] : [],
  }));
  const update = vi.spyOn(Article, 'updateOne').mockResolvedValue({
    acknowledged: true, matchedCount: 1, modifiedCount: 1, upsertedCount: 0, upsertedId: null,
  });
  const status = vi.spyOn(SourceStatus, 'updateOne');
  try {
    await import('../src/jobs/backfill-photos.js');
    expect(update).toHaveBeenCalledExactlyOnceWith({ sourceId: 'offnews', externalId: 'story', title: 'Story',
      'preview.origin': { $ne: 'rss' } }, { $set: { preview: { origin: 'rss', imageUrl: 'https://i2.offnews.bg/img.jpg',
      author: 'Reporter', excerpt: 'Excerpt' } } }, { runValidators: true });
    expect(status).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); }
});
