// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NewsPage } from '../src/features/news/NewsPage';

const article = (id: string, title: string) => ({ id, title, url: `https://example.com/${id}`, sourceId: 'mediapool', sourceName: 'Mediapool', publishedAt: '2026-10-20T12:00:00Z', tags: ['sofia'] });
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

function mockApi(articles: (url: URL) => Response | Promise<Response>) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/sources/status')) return json({ items: [
      { sourceId: 'mediapool', lastSuccessAt: '2026-10-20T12:00:00.000Z' },
      { sourceId: 'telegraph', lastSuccessAt: '2026-10-20T12:05:00.000Z' },
      { sourceId: 'offnews', lastSuccessAt: '2026-10-20T11:55:00.000Z' },
      { sourceId: 'dnevnik', lastSuccessAt: null },
    ] });
    if (url.pathname.endsWith('/sources')) return json({ items: [{ id: 'mediapool', name: 'Mediapool' }] });
    if (url.pathname.endsWith('/tags')) return json({ items: [{ id: 'sofia', name: 'София' }] });
    return articles(url);
  });
}

afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); vi.restoreAllMocks(); });

describe('news feed', () => {
  it('retries filters without losing loaded pages and refreshes news without reloading options', async () => {
    let optionsFailed = true;
    let optionRequests = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/sources' || url.pathname === '/api/tags') {
        optionRequests++;
        return optionsFailed ? new Response('', { status: 503 }) : json({ items: [] });
      }
      return url.searchParams.has('cursor')
        ? json({ items: [article('2', 'Second story')], nextCursor: null })
        : json({ items: [article('1', 'First story')], nextCursor: 'next' });
    });
    render(<NewsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Load more stories' }));
    expect(await screen.findByRole('link', { name: 'Second story' })).toBeInTheDocument();
    optionsFailed = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry filters' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Second story' })).toBeInTheDocument();
    const requestsAfterRetry = optionRequests;
    await userEvent.click(screen.getByRole('button', { name: /Refresh news/ }));
    expect(await screen.findByRole('link', { name: 'First story' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Second story' })).not.toBeInTheDocument();
    expect(optionRequests).toBe(requestsAfterRetry);
  });
  it('renders the publisher article as a usable external link', async () => {
    mockApi(() => json({ items: [article('1', 'Новини от София')], nextCursor: null }));
    render(<NewsPage />);
    expect(await screen.findByRole('link', { name: 'Новини от София' })).toHaveAttribute('href', 'https://example.com/1');
    expect(screen.getByText('20 Oct 2026', { exact: false })).toBeInTheDocument();
    const updatedAt = await screen.findByText('20/10/2026, 15:05');
    expect(updatedAt).toHaveAttribute('datetime', '2026-10-20T12:05:00.000Z');
    expect(updatedAt.parentElement).toHaveTextContent('Latest successful collection');
    expect(screen.queryByRole('heading', { name: 'Sources' })).not.toBeInTheDocument();
  });

  it('moves focus from a story topic to Headlines and announces the filtered result', async () => {
    mockApi((url) => json({ items: [article('1', url.searchParams.has('tag') ? 'Filtered story' : 'First story')], nextCursor: null }));
    render(<NewsPage />);
    const topic = await screen.findByRole('button', { name: '#София' });
    topic.focus();
    await userEvent.keyboard('{Enter}');
    await screen.findByRole('link', { name: 'Filtered story' });
    expect(screen.getByRole('heading', { name: 'Headlines' })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('1 headline shown');
    const sort = screen.getByLabelText('Sort by');
    await userEvent.selectOptions(sort, 'oldest');
    expect(sort).toHaveFocus();
  });

  it('recovers from a failed request when the reader retries', async () => {
    let failed = true;
    mockApi(() => failed ? new Response('', { status: 503 }) : json({ items: [], nextCursor: null }));
    render(<NewsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load');
    failed = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No stories match these filters.')).toBeInTheDocument();
  });

  it('ignores a late response after a filter has changed', async () => {
    let finishOld!: (response: Response) => void;
    const oldResponse = new Promise<Response>((resolve) => { finishOld = resolve; });
    mockApi((url) => url.searchParams.has('tag') ? json({ items: [article('2', 'Filtered story')], nextCursor: null }) : oldResponse);
    render(<NewsPage />);
    await screen.findByRole('button', { name: 'София' });
    await userEvent.click(await screen.findByRole('button', { name: 'София' }));
    expect(await screen.findByRole('link', { name: 'Filtered story' })).toBeInTheDocument();
    await act(async () => { finishOld(json({ items: [article('1', 'Old story')], nextCursor: null })); });
    expect(screen.queryByRole('link', { name: 'Old story' })).not.toBeInTheDocument();
  });

  it('appends another page and resets the feed on filter changes', async () => {
    mockApi((url) => {
      if (url.searchParams.has('tag')) return json({ items: [article('3', 'Filtered story')], nextCursor: null });
      if (url.searchParams.has('cursor')) return json({ items: [article('2', 'Second story')], nextCursor: null });
      return json({ items: [article('1', 'First story')], nextCursor: 'next' });
    });
    render(<NewsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Load more stories' }));
    expect(await screen.findByRole('link', { name: 'Second story' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'First story' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'София' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'First story' })).not.toBeInTheDocument());
    expect(await screen.findByRole('link', { name: 'Filtered story' })).toBeInTheDocument();
  });

  it('submits a headline search, retains it on pagination, and clears it with filters', async () => {
    mockApi((url) => {
      if (url.searchParams.get('q') === 'София') {
        return url.searchParams.has('cursor')
          ? json({ items: [article('3', 'Втора новина за София')], nextCursor: null })
          : json({ items: [article('2', 'Новина за София')], nextCursor: 'searched-next' });
      }
      return json({ items: [article('1', 'All headlines')], nextCursor: null });
    });
    render(<NewsPage />);
    await screen.findByRole('link', { name: 'All headlines' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search headlines' }), 'София');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('link', { name: 'Новина за София' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'All headlines' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more stories' }));
    expect(await screen.findByRole('link', { name: 'Втора новина за София' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Clear filters/ }));
    expect(await screen.findByRole('link', { name: 'All headlines' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search headlines' })).toHaveValue('');
  });

  it('clears an unsubmitted search when resetting other filters', async () => {
    window.history.replaceState(null, '', '/?period=week');
    mockApi(() => json({ items: [], nextCursor: null }));
    render(<NewsPage />);
    const user = userEvent.setup();
    const search = screen.getByRole('searchbox', { name: 'Search headlines' });
    await user.type(search, 'София');
    await user.click(screen.getByRole('button', { name: /Clear filters/ }));
    expect(search).toHaveValue('');
    expect(location.search).toBe('');
    await screen.findByText('No stories match these filters.');
  });

  it.each([
    ['filter', false], ['filter', true], ['refresh', false], ['refresh', true],
  ])('ignores a late pagination response after %s (failed: %s)', async (action, failed) => {
    let finishPage!: (response: Response) => void;
    let pageSignal: AbortSignal | undefined;
    const pendingPage = new Promise<Response>((resolve) => { finishPage = resolve; });
    let firstPages = 0;
    mockApi((url) => {
      if (url.searchParams.has('cursor')) return pendingPage;
      firstPages++;
      return json({ items: [article(String(firstPages), `Page ${firstPages}`)], nextCursor: 'next' });
    });
    const fetchMock = vi.mocked(fetch);
    render(<NewsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Load more stories' }));
    pageSignal = fetchMock.mock.calls.find(([url]) => String(url).includes('cursor='))?.[1]?.signal ?? undefined;
    if (action === 'filter') await userEvent.click(await screen.findByRole('button', { name: 'София' }));
    else await userEvent.click(screen.getByRole('button', { name: /Refresh news/ }));
    expect(await screen.findByRole('link', { name: 'Page 2' })).toBeInTheDocument();
    expect(pageSignal?.aborted).toBe(true);
    await act(async () => {
      finishPage(failed ? new Response('', { status: 503 }) : json({ items: [article('old', 'Stale story')], nextCursor: null }));
    });
    expect(screen.queryByRole('link', { name: 'Stale story' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load more stories' })).toBeEnabled();
  });

  it('aborts pending pagination when the page unmounts', async () => {
    mockApi((url) => url.searchParams.has('cursor') ? new Promise(() => {})
      : json({ items: [article('1', 'First story')], nextCursor: 'next' }));
    const view = render(<NewsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Load more stories' }));
    const signal = vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes('cursor='))?.[1]?.signal;
    view.unmount();
    expect(signal?.aborted).toBe(true);
  });
});

it('restores a shared search and follows browser history', async () => {
  window.history.replaceState(null, '', '/?q=София&period=week&ref=shared#stories');
  mockApi(() => json({ items: [], nextCursor: null }));
  render(<NewsPage />);
  expect(screen.getByRole('searchbox', { name: 'Search headlines' })).toHaveValue('София');
  await screen.findByText('No stories match these filters.');
  expect(vi.mocked(fetch).mock.calls.some(([url]) => new URL(String(url), location.href).searchParams.get('q') === 'София')).toBe(true);
  await userEvent.click(screen.getByRole('button', { name: /Clear filters/ }));
  expect(location.search).toBe('?ref=shared');
  expect(location.hash).toBe('#stories');
  await act(async () => { window.history.back(); await new Promise(resolve => window.addEventListener('popstate', resolve, { once: true })); });
  expect(screen.getByRole('searchbox', { name: 'Search headlines' })).toHaveValue('София');
  expect(screen.getByLabelText('Published')).toHaveValue('week');
});
