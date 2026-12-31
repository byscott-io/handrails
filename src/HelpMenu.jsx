// The "?" in the app's top bar: one dropdown for help. Typing searches the
// tours and the help articles together; with nothing typed it is the tour
// menu, a paused tour first. Render <HelpMenu /> inside a TourProvider,
// wherever the app's header wants it.
// docs/TOURS.md, "The help menu".
import React, { useEffect, useRef, useState } from 'react';
import { tourHost, useTourTerm } from './host';
import { useOptionalTours } from './TourContext';
import { label, status } from './TourMenu';

const SMALL = 'rounded border border-line px-2 py-0.5 text-xs text-fg hover:bg-surface-alt';
const SMALL_PRIMARY = 'rounded bg-accent px-2 py-0.5 text-xs text-on-accent hover:bg-accent-hover';
const HEADING = 'px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-fg-muted';

// Docs search, debounced. null while nothing is asked; { loading } while
// waiting; [] when the search failed or found nothing.
function useDocSearch(query, enabled) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    const q = query.trim();
    if (!enabled || q.length < 2) { setResult(null); return undefined; }
    setResult({ loading: true });
    let live = true;
    const timer = setTimeout(() => {
      tourHost().searchHelp(q)
        .then((matches) => live && setResult(matches || []))
        .catch(() => live && setResult([]));
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [query, enabled]);
  return result;
}

function matchesTour(t, item, q) {
  const text = `${label(t, item.title)} ${label(t, item.description)}`.toLowerCase();
  return text.includes(q.toLowerCase());
}

function TourRow({ item, onStart }) {
  const t = useTourTerm();
  const { resume, restart, start } = onStart.tours;
  const go = (fn) => () => { onStart.close(); fn(); };
  const begin = (mode) => (item.progress ? restart(item.key, { mode }) : start(item.key, { mode }));
  return (
    <li className="px-3 py-2" data-help-menu-tour={item.key}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-sm text-fg">{label(t, item.title)}</span>
        <span className="shrink-0 text-xs text-fg-muted">{status(t, item)}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {item.resumable && (
          <button type="button" className={SMALL_PRIMARY} onClick={go(() => resume(item.key))}>
            {t('handrails.tours.continue')}
          </button>
        )}
        {item.modes.includes('hands_on') && (
          <button type="button" className={item.resumable ? SMALL : SMALL_PRIMARY} onClick={go(() => begin('hands_on'))}>
            {t('handrails.help_menu.try_it')}
          </button>
        )}
        {item.modes.includes('demo') && (
          <button type="button" className={SMALL} onClick={go(() => begin('demo'))}>
            {t('handrails.help_menu.watch')}
          </button>
        )}
      </div>
    </li>
  );
}

function Panel({ close, docs, helpHref }) {
  const t = useTourTerm();
  const tours = useOptionalTours();
  const [query, setQuery] = useState('');
  const input = useRef(null);
  const found = useDocSearch(query, docs);
  useEffect(() => { input.current?.focus(); }, []);

  const q = query.trim();
  const all = tours?.tours || [];
  // Unfinished tours first, the one paused most recently at the top.
  const ordered = [...all].sort((a, b) => {
    const rank = (x) => (x.resumable ? 0 : 1);
    return rank(a) - rank(b) || (b.progress?.updatedAt || '').localeCompare(a.progress?.updatedAt || '');
  });
  const shownTours = q ? ordered.filter((item) => matchesTour(t, item, q)) : ordered;
  const docList = Array.isArray(found) ? found : [];
  // Say so once every search has answered: tours at once, articles when back.
  const nothing = q && !shownTours.length && !docList.length && (!docs || Array.isArray(found));
  const ctx = { tours, close };

  return (
    <div data-handrails className="max-h-[70vh] overflow-y-auto" data-help-menu>
      <div className="px-3 pb-2 pt-1">
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
          placeholder={t('handrails.help_menu.search_placeholder')}
          aria-label={t('handrails.help_menu.search_placeholder')}
          className="w-full rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg placeholder:text-fg-muted"
        />
      </div>

      {shownTours.length > 0 && (
        <section>
          <h3 className={HEADING}>{t('handrails.help_menu.tours_heading')}</h3>
          <ul className="divide-y divide-line">
            {shownTours.map((item) => <TourRow key={item.key} item={item} onStart={ctx} />)}
          </ul>
        </section>
      )}

      {q && found?.loading && <p className="px-3 py-2 text-xs text-fg-muted">{t('handrails.help_menu.searching')}</p>}
      {docList.length > 0 && (
        <section>
          <h3 className={HEADING}>{t('handrails.help_menu.docs_heading')}</h3>
          <ul>
            {docList.map((doc) => (
              <li key={doc.path}>
                <a href={doc.href} onClick={close} className="block px-3 py-1.5 hover:bg-surface-alt" data-help-menu-doc={doc.path}>
                  <span className="block text-sm text-link">{doc.name}</span>
                  {(doc.snippet || doc.summary) && (
                    <span className="block truncate text-xs text-fg-muted">{doc.snippet || doc.summary}</span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {nothing && <p className="px-3 py-2 text-sm text-fg-muted">{t('handrails.help_menu.no_matches', { q })}</p>}

      {helpHref && (
        <div className="mt-1 border-t border-line px-3 pt-2">
          <a href={helpHref} onClick={close} className="text-sm text-link hover:underline">
            {t('handrails.help_menu.all_help')}
          </a>
        </div>
      )}
    </div>
  );
}

// docs: search the help articles too (needs the host's searchHelp).
// helpHref: where "All help" goes; null hides it.
export function HelpMenu({ docs = true, helpHref = '/help', align = 'right' }) {
  const t = useTourTerm();
  const { Dropdown } = tourHost();
  return (
    <Dropdown
      align={align}
      width="w-80"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-label={t('handrails.help_menu.button')}
          aria-expanded={open}
          title={t('handrails.help_menu.button')}
          data-tour="help-menu"
          data-handrails
          className="flex h-8 w-8 items-center justify-center rounded-full text-fg-soft hover:bg-surface-alt hover:text-fg"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5" />
            <path strokeLinecap="round" d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.2-2.5 3.9" />
            <circle cx="12" cy="17" r="0.6" fill="currentColor" />
          </svg>
        </button>
      )}
    >
      {({ close }) => <Panel close={close} docs={docs && typeof tourHost().searchHelp === 'function'} helpHref={helpHref} />}
    </Dropdown>
  );
}
