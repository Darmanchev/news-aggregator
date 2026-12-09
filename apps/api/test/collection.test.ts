import { afterEach, expect, it, vi } from 'vitest';
import { Query } from 'mongoose';
import { Article } from '../src/modules/articles/articles.model.js';
import { SourceStatus } from '../src/modules/sources/sources.model.js';
import { collectSources } from '../src/modules/ingestion/ingestion.service.js';

const source = { id: 'offnews', name: 'OFFNews', feedUrl: 'https://feed.offnews.bg/rss/all' };
const now = new Date('2026-10-23T10:00:00Z');
const item = {
  guid: 'broken', title: 'Новини от София', link: 'https://offnews.bg/story.html',
  enclosure: { url: 'https://i2.offnews.bg/story.jpg', type: 'image/jpeg' },
};
const updated = { acknowledged: true, matchedCount: 1, modifiedCount: 1, upsertedCount: 0, upsertedId: null };

afterEach(() => { vi.restoreAllMocks(); });

it('does not start a collection after cancellation', async () => {
  const status = vi.spyOn(SourceStatus, 'updateOne').mockResolvedValue(updated);
  const controller = new AbortController();
  controller.abort();
  const loadFeed = vi.fn(async () => ({ items: [] }));
  const report = await collectSources([source], { signal: controller.signal, loadFeed });
  expect(report).toEqual({ processed: 0, skipped: 0, failed: [] });
  expect(status).not.toHaveBeenCalled();
  expect(loadFeed).not.toHaveBeenCalled();
});

it('does not mark an empty feed successful after cancellation', async () => {
  const status = vi.spyOn(SourceStatus, 'updateOne').mockResolvedValue(updated);
  const controller = new AbortController();
  const report = await collectSources([source], {
    now, signal: controller.signal,
    loadFeed: async () => { controller.abort(); return { items: [] }; },
  });
  expect(report).toEqual({ processed: 0, skipped: 0, failed: [] });
  expect(status).toHaveBeenCalledExactlyOnceWith({ _id: 'offnews' }, { $set: { lastAttemptAt: now } },
    { upsert: true, runValidators: true });
});

it('keeps the count of saved articles when cancellation follows a write', async () => {
  const controller = new AbortController();
  const save = vi.spyOn(Article, 'updateOne').mockResolvedValue(updated);
  vi.spyOn(SourceStatus, 'updateOne').mockResolvedValue(updated);
  vi.spyOn(Query.prototype, 'exec').mockResolvedValue(null);
  const report = await collectSources([source], {
    now, signal: controller.signal,
    loadFeed: async () => ({ items: [item, { ...item, title: 'Cancelled' }] }),
    classifier: { version: 'v1', classify: async (title) => {
      if (title === 'Cancelled') controller.abort();
      return [];
    } },
  });
  expect(report).toEqual({ processed: 1, skipped: 0, failed: [] });
  expect(save).toHaveBeenCalledExactlyOnceWith({ sourceId: 'offnews', externalId: 'broken' },
    expect.anything(), expect.anything());
});

it('saves later articles after one persistence failure without marking the source successful', async () => {
  const save = vi.spyOn(Article, 'updateOne').mockResolvedValue(updated)
    .mockImplementationOnce(() => { throw new Error('Write failed'); });
  const status = vi.spyOn(SourceStatus, 'updateOne').mockResolvedValue(updated);
  const report = await collectSources([source], {
    now, loadFeed: async () => ({ items: [item, { ...item, guid: 'surviving' }] }),
  });

  expect(report.processed).toBe(1);
  expect(report.failed).toHaveLength(1);
  expect(report.failed[0]).toMatchObject({ sourceId: 'offnews', message: expect.stringContaining('Write failed') });
  expect(save).toHaveBeenCalledWith({ sourceId: 'offnews', externalId: 'surviving' }, expect.anything(), expect.anything());
  expect(status).toHaveBeenLastCalledWith({ _id: 'offnews', firstFailureAt: null },
    { $set: { firstFailureAt: now } }, { runValidators: true });
  expect(status.mock.calls.some(([, update]) => update && '$set' in update && update.$set?.lastSuccessAt)).toBe(false);
});

it('reports multiple failed articles once for their source and still processes valid entries', async () => {
  vi.spyOn(Article, 'updateOne').mockResolvedValue(updated)
    .mockImplementationOnce(() => { throw new Error('First write failed'); })
    .mockImplementationOnce(() => { throw new Error('Second write failed'); });
  vi.spyOn(SourceStatus, 'updateOne').mockResolvedValue(updated);
  const report = await collectSources([source], {
    now, loadFeed: async () => ({ items: [item, { ...item, guid: 'broken-2' }, { ...item, guid: 'surviving' }] }),
  });

  expect(report.processed).toBe(1);
  expect(report.failed).toHaveLength(1);
  expect(report.failed[0]?.message).toContain('2 article(s) failed');
  expect(report.failed[0]?.message).toContain('First write failed');
});

it('saves headlines when RSS supplies no preview', async () => {
  vi.spyOn(Query.prototype, 'exec').mockResolvedValue(null);
  const save = vi.spyOn(Article, 'updateOne').mockResolvedValue(updated);
  vi.spyOn(SourceStatus, 'updateOne').mockResolvedValue(updated);
  const report = await collectSources([source], {
    now, loadFeed: async () => ({ items: [{ ...item, enclosure: undefined, contentSnippet: 'Кратък текст.' }] }),
  });
  expect(report).toEqual({ processed: 1, skipped: 0, failed: [] });
  expect(save).toHaveBeenCalledWith({ sourceId: 'offnews', externalId: 'broken' },
    expect.objectContaining({ $set: expect.objectContaining({ title: item.title, rssExcerpt: 'Кратък текст.', preview: null }) }), expect.anything());
});

it('reuses an unchanged classification after another article fails inference', async () => {
  const { taggingInputHash } = await import('../src/modules/tagging/tagging.classification.js');
  const classification = { version: 'v1', inputHash: taggingInputHash(item.title, ''), tags: ['medtop:15000000'] };
  vi.spyOn(Query.prototype, 'exec').mockResolvedValueOnce(null).mockResolvedValueOnce({ classification });
  const save = vi.spyOn(Article, 'updateOne').mockResolvedValue(updated);
  vi.spyOn(SourceStatus, 'updateOne').mockResolvedValue(updated);
  const classify = vi.fn().mockRejectedValue(new Error('offline'));
  await collectSources([source], { loadFeed: async () => ({ items: [item, { ...item, guid: 'cached' }] }),
    classifier: { version: 'v1', classify } });
  expect(classify).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenLastCalledWith({ sourceId: source.id, externalId: 'cached' },
    expect.objectContaining({ $set: expect.objectContaining({ tags: expect.arrayContaining(classification.tags) }) }), expect.anything());
});

it('records completion after the RSS fetch finishes', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(now);
    const finished = new Date(now.getTime() + 15000);
    const status = vi.spyOn(SourceStatus, 'updateOne').mockResolvedValue(updated);
    await collectSources([source], { loadFeed: async () => { vi.setSystemTime(finished); return { items: [] }; } });
    expect(status).toHaveBeenLastCalledWith({ _id: source.id },
      { $set: { lastSuccessAt: finished, firstFailureAt: null, lastAlertAt: null } }, { runValidators: true });
  } finally { vi.useRealTimers(); }
});
