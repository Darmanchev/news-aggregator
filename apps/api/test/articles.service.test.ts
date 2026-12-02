import { expect, it } from 'vitest';
import { publicPreview } from '../src/modules/articles/articles.service.js';

const article = { sourceId: 'offnews', title: 'Title', externalId: '1', publishedAt: new Date(), tags: [], url: 'https://offnews.bg/story' };
const preview = { imageUrl: 'https://i2.offnews.bg/story.jpg', author: 'Автор', excerpt: 'Анонс.' };

it('exposes attributed RSS photos and hides unverified old photos', () => {
  expect(publicPreview({ ...article, preview })).toBeNull();
  expect(publicPreview({ ...article, preview: { ...preview, origin: 'rss' } })).toEqual(preview);
  expect(publicPreview({ ...article, preview: { ...preview, origin: 'rss', author: '' } })).toBeNull();
  expect(publicPreview({ ...article, preview: { ...preview, origin: 'rss', imageUrl: 'https://example.com/a' } })).toBeNull();
  const actualno = { ...preview, imageUrl: 'https://cdn.actualno.eu/story.jpg', excerpt: 'а'.repeat(250) };
  expect(publicPreview({ ...article, sourceId: 'actualno', preview: actualno })?.excerpt).toHaveLength(200);
});
