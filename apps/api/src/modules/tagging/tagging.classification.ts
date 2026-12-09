import { createHash } from 'node:crypto';
import type { ArticleInput, TagClassification } from '../articles/articles.model.js';
import type { TagClassifier } from './tagging.client.js';
import { expandTags, localTags } from './tagging.service.js';

export function taggingInputHash(title: string, excerpt: string): string {
  return createHash('sha256').update(JSON.stringify([title.slice(0, 500), excerpt.slice(0, 500)])).digest('hex');
}

export function cachedClassification(article: ArticleInput, stored: TagClassification | undefined, version: string) {
  const excerpt = article.rssExcerpt ?? article.preview?.excerpt;
  // Older articles without a preview may have been classified with RSS text we no longer have.
  if (stored?.version === version && (excerpt == null || stored.inputHash === taggingInputHash(article.title, excerpt))) return stored;
}

export async function classifyArticleTags(article: ArticleInput, classifier: TagClassifier, cached?: TagClassification, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const excerpt = article.rssExcerpt ?? article.preview?.excerpt ?? '';
  const classification = cached ?? {
    version: classifier.version, inputHash: taggingInputHash(article.title, excerpt),
    tags: await classifier.classify(article.title, excerpt, signal),
  };
  signal?.throwIfAborted();
  article.tags = expandTags([...article.tags.filter((id) => localTags.some((tag) => tag.id === id)), ...classification.tags]);
  article.classification = classification;
}
