import { useEffect, useState } from "react";
import { NewsCard } from "./NewsCard";
import { NewsFilters } from "./NewsFilters";
import { TopicPanel } from "./TopicPanel";
import { fetchLastCollectionAt, fetchOptions, filterParams, readFilters, type Filters, type Option } from "./news.api";
import { useNewsFeed } from "./useNewsFeed";

export function NewsPage() {
  const [filters, setFilters] = useState(readFilters);
  const [lastCollectionAt, setLastCollectionAt] = useState<string | null>(null);
  const [options, setOptions] = useState<{ sources: Option[]; tags: Option[] }>(
    { sources: [], tags: [] },
  );
  const [optionsError, setOptionsError] = useState(false);
  const [optionsRetryKey, setOptionsRetryKey] = useState(0);
  const [newsRefreshKey, setNewsRefreshKey] = useState(0);
  const { articles, nextCursor, loading, loadingMore, error, loadMore } =
    useNewsFeed(filters, newsRefreshKey);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError(false);
    void fetchOptions(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setOptions(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setOptionsError(true);
      });
    return () => controller.abort();
  }, [optionsRetryKey]);

  useEffect(() => {
    const restore = () => setFilters(readFilters());
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchLastCollectionAt(controller.signal)
      .then((value) => { if (!controller.signal.aborted) setLastCollectionAt(value); })
      .catch(() => { if (!controller.signal.aborted) setLastCollectionAt(null); });
    return () => controller.abort();
  }, [newsRefreshKey]);

  function changeFilters(next: Filters) {
    const url = new URL(window.location.href);
    const params = filterParams(next);
    for (const key of ["source", "tag", "q", "period", "sort"]) {
      const value = params.get(key);
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
    setFilters(next);
  }
  const selectTag = (tag: string) => changeFilters({ ...filters, tag: filters.tag === tag ? "" : tag });
  const refresh = () => setNewsRefreshKey((value) => value + 1);
  const retryOptions = () => setOptionsRetryKey((value) => value + 1);

  return (
    <>
      <a className="skip-link" href="#stories">
        Skip to news
      </a>
      <div className="page-shell">
        <header className="masthead">
          <a className="brand" href="/" aria-label="The Bulgarian Brief home">
            <span className="brand-mark" aria-hidden="true">
              Б.
            </span>
            <span>
              THE BULGARIAN
              <br />
              BRIEF
            </span>
          </a>
          <div className="edition">
            <span className="edition-dot" aria-hidden="true" />
            Independent sources. One reading list.
            <span className="edition-small">BULGARIA / RSS EDITION</span>
          </div>
        </header>
        <main>
          <section className="introduction" aria-labelledby="page-title">
            <h1 id="page-title">
              Your window
              <br />
              into <em>Bulgaria.</em>
            </h1>
            <p className="intro-copy">
              The latest headlines from Bulgarian publishers,
              <br className="desktop-break" /> gathered in one place. Go
              straight to the source.
            </p>
          </section>
          <div className="content-layout">
            <TopicPanel
              tags={options.tags}
              selected={filters.tag}
              onSelect={selectTag}
            />
            <section
              className="feed"
              id="stories"
              aria-labelledby="feed-title"
              tabIndex={-1}
            >
              <div className="section-heading">
                <h2 id="feed-title">The latest</h2>
                <button
                  className="text-button refresh"
                  onClick={refresh}
                  disabled={loading}
                >
                  Refresh news <span aria-hidden="true">↻</span>
                </button>
              </div>
              <NewsFilters
                filters={filters}
                sources={options.sources}
                onChange={changeFilters}
              />
              {optionsError && (
                <div role="alert" className="notice">
                  Could not load the filters.{" "}
                  <button onClick={retryOptions} className="text-button">
                    Retry filters
                  </button>
                </div>
              )}
              <div aria-busy={loading || loadingMore}>
                {loading && (
                  <p role="status" className="feed-status">
                    Gathering the headlines…
                  </p>
                )}
                <div className="news-grid">
                  {articles.map((article) => (
                    <NewsCard
                      key={article.id}
                      article={article}
                      tags={options.tags}
                      onTag={selectTag}
                    />
                  ))}
                </div>
                {error && (
                  <div role="alert" className="notice">
                    Could not load the news. Please try again.{" "}
                    <button
                      className="retry-button"
                      onClick={
                        articles.length ? () => void loadMore() : refresh
                      }
                    >
                      Try again
                    </button>
                  </div>
                )}
                {!loading && !error && articles.length === 0 && (
                  <div className="feed-status">
                    <span className="empty-mark" aria-hidden="true">
                      —
                    </span>
                    <p>
                      {filters.sort === "popular"
                        ? "No link openings in the last 7 days match these filters."
                        : "No stories match these filters."}
                    </p>
                    <p className="muted">
                      Try another topic or source. New stories appear after the
                      next collection.
                    </p>
                  </div>
                )}
              </div>
              {nextCursor && !error && (
                <div className="pagination">
                  <button
                    className="load-more"
                    disabled={loadingMore}
                    onClick={() => void loadMore()}
                  >
                    {loadingMore ? "Loading…" : "Load more stories"}{" "}
                    <span aria-hidden="true">↓</span>
                  </button>
                </div>
              )}
              {!loading && !error && articles.length > 0 && !nextCursor && (
                <p className="end-note">
                  End of results.
                </p>
              )}
            </section>
            {lastCollectionAt && (
              <p className="last-updated">
                Last updated ·{" "}
                <time dateTime={lastCollectionAt}>
                  {new Date(lastCollectionAt).toLocaleString("en-GB", {
                    dateStyle: "short", timeStyle: "short", timeZone: "Europe/Sofia",
                  })}
                </time>{" "}· Sofia time
              </p>
            )}
          </div>
        </main>
        <footer className="footer">
          <span>THE BULGARIAN BRIEF</span>
        </footer>
      </div>
    </>
  );
}
