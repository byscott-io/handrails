// What a tour created or changed, and what to do with it. Created records:
// Keep or Delete. Records that were there before and the tour changed: Keep
// the change or Put back the values from before. Demo work defaults to being
// undone (Delete, Put back); hands-on work to Keep, since it is usually real
// by now. Anything edited since the tour is flagged and defaults to Keep
// whatever the mode. Opens by itself at the end of a tour when TourProvider has
// reviewRecords; or render it yourself, with or without a runId.
import React, { useEffect, useState } from 'react';
import { tourHost, useTourTerm } from './host';
import { useOptionalTours } from './TourContext';

const BTN = 'rounded-md border border-line px-3 py-1 text-sm text-fg hover:bg-surface-alt';
const PRIMARY = 'rounded-md bg-accent px-3 py-1 text-sm text-on-accent hover:bg-accent-hover disabled:opacity-50';

// What undoing means for this record: a created one is deleted, a changed
// one is put back. A record that was there before is never deleted.
const undo = (r) => (r.kind === 'updated' ? 'revert' : 'delete');

function defaults(runs) {
  const choice = {};
  runs.forEach((run) => run.records.forEach((r) => {
    choice[r.id] = run.mode === 'demo' && !r.changed_since ? undo(r) : 'keep';
  }));
  return choice;
}

function tourTitle(t, tours, key) {
  const title = tours?.find((x) => x.key === key)?.title;
  if (!title) return key;
  if (typeof title === 'function') return title(t);
  return /^[\w-]+(\.[\w-]+)+$/.test(title) ? t(title) : title;
}

export function TourRecordsReview({ runId, open = true, onClose, onResolved, api = tourHost().records }) {
  const t = useTourTerm();
  const { Modal } = tourHost();
  const tours = useOptionalTours()?.tours;
  const [runs, setRuns] = useState(null);
  const [choice, setChoice] = useState({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState([]);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    api.list(runId).then((data) => {
      if (!live) return;
      const found = (data?.runs || []).filter((r) => r.records.length);
      if (!found.length) { onClose?.(); return; }
      setRuns(found);
      setChoice(defaults(found));
    }).catch(() => live && onClose?.());
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, runId]);

  if (!open || !runs) return null;

  const set = (id, value) => setChoice((c) => ({ ...c, [id]: value }));
  const all = runs.flatMap((run) => run.records);
  // Keep all / Undo all act at once, for every row; the per-row choices
  // and the main button are for a mix.
  const everything = (value) => Object.fromEntries(all.map((r) => [r.id, value === 'undo' ? undo(r) : 'keep']));

  const apply = async (chosen = choice) => {
    setChoice(chosen);
    setBusy(true);
    const ids = Object.keys(chosen).map(Number);
    const flagged = new Set(all.filter((r) => r.changed_since).map((r) => r.id));
    try {
      const result = await api.resolve({
        remove: ids.filter((id) => chosen[id] === 'delete'),
        revert: ids.filter((id) => chosen[id] === 'revert'),
        keep: ids.filter((id) => chosen[id] === 'keep'),
        // Shown flagged "changed since the tour" and undone anyway: the
        // server undoes such a record only when told the person chose it.
        confirmed: ids.filter((id) => flagged.has(id) && chosen[id] !== 'keep'),
      });
      onResolved?.(result);
      if (result.failed?.length) setFailed(result.failed);
      else onClose?.();
    } finally {
      setBusy(false);
    }
  };

  const errorFor = (id) => failed.find((f) => f.id === id)?.error;
  const undoing = Object.values(choice).filter((v) => v === 'delete' || v === 'revert').length;

  return (
    <Modal
      open
      onClose={onClose}
      title={t('handrails.tours.records_title')}
      subheader={t('handrails.tours.records_intro')}
      footer={(
        <div data-handrails className="flex items-center justify-between gap-2">
          <div className="flex gap-2">
            <button type="button" className={BTN} disabled={busy} onClick={() => apply(everything('keep'))} data-tour-records-keep-all>
              {t('handrails.tours.records_keep_all')}
            </button>
            <button type="button" className={BTN} disabled={busy} onClick={() => apply(everything('undo'))} data-tour-records-undo-all>
              {t('handrails.tours.records_undo_all')}
            </button>
          </div>
          <div className="flex gap-2">
            <button type="button" className={BTN} onClick={onClose}>{t('handrails.tours.records_later')}</button>
            <button type="button" className={PRIMARY} disabled={busy} onClick={() => apply()} data-tour-records-apply>
              {undoing
                ? t('handrails.tours.records_apply_undo', { n: undoing })
                : t('handrails.tours.records_apply_keep')}
            </button>
          </div>
        </div>
      )}
    >
      <div data-handrails className="space-y-4">
        {runs.map((run) => (
          <section key={run.run_id} className="space-y-2">
            <h3 className="text-sm font-semibold text-fg">
              {t(run.mode === 'demo' ? 'handrails.tours.mode_demo' : 'handrails.tours.mode_hands_on')}
              {' · '}
              {tourTitle(t, tours, run.tour_key)}
            </h3>
            <ul className="divide-y divide-line rounded-md border border-line">
              {run.records.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 p-2" data-tour-record={r.id}>
                  <div className="min-w-0">
                    <div className="truncate text-sm text-fg">{r.label || r.type_label}</div>
                    <div className="text-xs text-fg-muted">
                      {r.type_label}
                      {r.changed_since && <span className="ml-2 text-warning">{t('handrails.tours.records_changed')}</span>}
                      {!r.exists && <span className="ml-2">{t('handrails.tours.records_gone')}</span>}
                    </div>
                    {r.kind === 'updated' && r.changes?.map((c) => (
                      <div key={c.field} className="text-xs text-fg-soft" data-tour-record-change>
                        {t('handrails.tours.records_change', { field: c.field, before: c.before ?? '—', now: c.now ?? '—' })}
                      </div>
                    ))}
                    {errorFor(r.id) && <div className="text-xs text-danger">{errorFor(r.id)}</div>}
                  </div>
                  <select
                    className="rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg"
                    value={choice[r.id]}
                    onChange={(e) => set(r.id, e.target.value)}
                    aria-label={t(
                      r.kind === 'updated' ? 'handrails.tours.records_choice_change' : 'handrails.tours.records_choice',
                      { name: r.label || r.type_label },
                    )}
                  >
                    {r.kind === 'updated' ? (
                      <>
                        <option value="keep">{t('handrails.tours.records_keep_change')}</option>
                        <option value="revert">{t('handrails.tours.records_put_back')}</option>
                      </>
                    ) : (
                      <>
                        <option value="keep">{t('handrails.tours.records_keep')}</option>
                        <option value="delete">{t('handrails.tours.records_delete')}</option>
                      </>
                    )}
                  </select>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
