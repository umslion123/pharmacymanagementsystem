import { api } from '../api.js';
import { PAGE_SIZE } from '../config.js';
import { mountShell } from '../layout.js';
import { readPage, writeQuery } from '../nav.js';
import { badge, dataTable, el, errorBlock, fmtDateTime, humanize, loadingBlock, pager, render } from '../ui.js';

const main = mountShell({ role: 'ADMIN', active: 'activity', title: 'Activity log' });
if (main) start(main);

function start(main) {
  const list = el('div', {}, loadingBlock());
  main.append(el('p', { class: 'page-intro', text: 'Everything that changed in the system, newest first.' }), el('section', { class: 'card' }, list));

  let ticket = 0;

  // The page number lives in the address bar, so Back (or a reload) returns to the same page.
  async function load(page = readPage()) {
    const mine = ++ticket;
    list.classList.add('is-loading');
    try {
      const data = await api.get('/api/admin/activity', { page, size: PAGE_SIZE });
      if (mine !== ticket) return;
      if (!data.content.length && data.page > 0) return load(Math.max(data.totalPages - 1, 0)); // that page no longer exists
      writeQuery({ page: data.page });
      render(
        list,
        dataTable({
          caption: 'Activity log',
          rows: data.content,
          empty: 'No activity yet.',
          columns: [
            { header: 'When', render: (a) => fmtDateTime(a.createdAt), className: 'nowrap' },
            { header: 'User', render: (a) => a.userName ?? 'System' },
            { header: 'Action', render: (a) => badge(humanize(a.action), 'neutral') },
            { header: 'Details', render: (a) => a.description ?? '' },
          ],
        }),
        pager(data, load),
      );
    } catch (error) {
      if (mine === ticket && !error.redirecting) render(list, errorBlock(error, () => load(page)));
    } finally {
      if (mine === ticket) list.classList.remove('is-loading');
    }
  }

  load();
}
