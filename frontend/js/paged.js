// A list that loads one page at a time from the backend: handles the loading dim,
// errors with a retry button, answers that arrive late, and a page that no longer
// exists (for example after deleting the last row of the last page).
import { errorBlock, pager, render } from './ui.js';

/**
 * fetchPage(pageNumber) -> PageResponse from the backend
 * renderPage(pageResponse) -> the table (a Node)
 * initialPage: the page to open first (restored from the address bar)
 * onPage(pageNumber): called once a page has loaded, so the caller can remember where we are
 */
export function pagedList(container, { fetchPage, renderPage, initialPage = 0, onPage }) {
  let ticket = 0;
  let page = initialPage;

  async function load() {
    const mine = ++ticket; // an answer from an older request is ignored
    container.classList.add('is-loading');
    try {
      const data = await fetchPage(page);
      if (mine !== ticket) return;
      if (!data.content.length && data.page > 0) {
        page = Math.max(data.totalPages - 1, 0);
        return load();
      }
      render(container, renderPage(data), pager(data, (p) => ((page = p), load())));
      onPage?.(page);
    } catch (error) {
      if (mine === ticket && !error.redirecting) render(container, errorBlock(error, load));
    } finally {
      if (mine === ticket) container.classList.remove('is-loading');
    }
  }

  return {
    /** Reload the page we are on. */
    load,
    /** Go back to page 1 (after a filter changed) and load. */
    reset() {
      page = 0;
      return load();
    },
  };
}
