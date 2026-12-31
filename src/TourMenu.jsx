// The list of tours with where each stands, and the ways to run one:
// continue where it was left, or restart, as hands-on training or as a demo.
// Drop it on a help page or in a menu; or build your own from useTours().
import React from 'react';
import { useTourTerm } from './host';
import { useTours } from './TourContext';

export function label(t, value, vars) {
  if (!value) return '';
  if (typeof value === 'function') return value(t);
  return /^[\w-]+(\.[\w-]+)+$/.test(value) ? t(value, vars) : value;
}

export function status(t, item) {
  const p = item.progress;
  if (!p) return t('handrails.tours.status_new');
  if (p.status === 'completed') return t('handrails.tours.status_done');
  return t('handrails.tours.status_at', { n: (p.stepIndex || 0) + 1, total: item.stepCount });
}

const BTN = 'rounded-md border border-line px-3 py-1 text-sm text-fg hover:bg-surface-alt';
const PRIMARY = 'rounded-md bg-accent px-3 py-1 text-sm text-on-accent hover:bg-accent-hover';

export function TourMenu({ only, onStarted, className = '' }) {
  const t = useTourTerm();
  const { tours, resume, restart, start } = useTours();
  const items = only ? tours.filter((x) => only.includes(x.key)) : tours;

  const run = (fn) => (...args) => { fn(...args); onStarted?.(); };

  return (
    <ul data-handrails className={`divide-y divide-line rounded-lg border border-line bg-surface ${className}`}>
      {items.map((item) => (
        <li key={item.key} className="p-4 space-y-2" data-tour-menu-item={item.key}>
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-semibold text-fg">{label(t, item.title)}</h3>
            <span className="text-xs text-fg-muted">{status(t, item)}</span>
          </div>
          {item.description && <p className="text-sm text-fg-soft">{label(t, item.description)}</p>}
          <div className="flex flex-wrap gap-2">
            {item.resumable && (
              <button type="button" className={PRIMARY} onClick={run(() => resume(item.key))}>
                {t('handrails.tours.continue')}
              </button>
            )}
            {item.modes.includes('hands_on') && (
              <button type="button" className={item.resumable ? BTN : PRIMARY} onClick={run(() => (item.progress ? restart(item.key, { mode: 'hands_on' }) : start(item.key, { mode: 'hands_on' })))}>
                {item.progress ? t('handrails.tours.restart_hands_on') : t('handrails.tours.start_hands_on')}
              </button>
            )}
            {item.modes.includes('demo') && (
              <button type="button" className={BTN} onClick={run(() => (item.progress ? restart(item.key, { mode: 'demo' }) : start(item.key, { mode: 'demo' })))}>
                {item.progress ? t('handrails.tours.restart_demo') : t('handrails.tours.start_demo')}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

// A small floating card offering to continue a paused tour. Mount it once,
// anywhere inside TourProvider; it shows only when a tour was paused.
export function TourResumeChip({ position = 'bottom-right' }) {
  const t = useTourTerm();
  const { tours, active, resume, restart, dismiss } = useTours();
  if (active) return null;
  const paused = tours
    .filter((x) => x.resumable && x.progress?.status === 'paused')
    .sort((a, b) => (b.progress.updatedAt || '').localeCompare(a.progress.updatedAt || ''))[0];
  if (!paused) return null;

  const place = {
    'bottom-right': { bottom: 16, right: 16 },
    'bottom-left': { bottom: 16, left: 16 },
  }[position] || { bottom: 16, right: 16 };

  return (
    <div
      data-handrails
      data-tour-resume
      role="status"
      className="rounded-lg border border-line bg-surface text-fg shadow-lg p-3 space-y-2 w-72"
      style={{ position: 'fixed', zIndex: 2147482000, ...place }}
    >
      <p className="text-sm">
        {t('handrails.tours.paused', { title: label(t, paused.title) })}
      </p>
      <div className="flex gap-2">
        <button type="button" className={PRIMARY} onClick={() => resume(paused.key)}>
          {t('handrails.tours.continue')}
        </button>
        <button type="button" className={BTN} onClick={() => restart(paused.key)}>
          {t('handrails.tours.restart')}
        </button>
        <button type="button" className="text-xs text-fg-muted hover:underline" onClick={() => dismiss(paused.key)}>
          {t('handrails.tours.dismiss')}
        </button>
      </div>
    </div>
  );
}
