// The step's card: what to do, and the controls to move on, step back, pause
// (to do real work and come back) or end the tour.
import React, {
  useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import { placeDocked, placeTooltip, unionRect } from './geometry';
import { locateAll } from './locate';

const Z = 2147483002;

function text(value, ctx) {
  if (value == null) return null;
  if (typeof value === 'function') return value(ctx);
  // A term key when it has a dot and no spaces; otherwise shown as given,
  // which a step should only do for text that is itself a term() result.
  return /^[\w-]+(\.[\w-]+)+$/.test(value) ? ctx.t(value, ctx.vars) : value;
}

// A demo's countdown: a bar filling the Next button over the wait, after
// which the tour presses Next itself. Starts empty, then grows on the next
// frame so the width transition runs.
function CountdownFill({ seconds, from = 0, held = false }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (held) return undefined;
    const raf = window.requestAnimationFrame(() => setFull(true));
    return () => window.cancelAnimationFrame(raf);
  }, [held]);
  // from: how much has already run (after a pause). Held, it stays there.
  const width = !held && full ? 100 : from * 100;
  return (
    <span
      aria-hidden="true"
      data-tour-countdown-fill
      data-tour-held={held ? 'true' : undefined}
      className="pointer-events-none absolute inset-y-0 left-0 bg-on-accent/25"
      style={{ width: `${width}%`, transition: held ? 'none' : `width ${seconds}s linear` }}
    />
  );
}

function HoldIcon({ held }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
      {held ? <path d="M8 5v14l11-7z" /> : <path d="M7 5h4v14H7zM13 5h4v14h-4z" />}
    </svg>
  );
}

function GripIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor">
      {[6, 12, 18].map((y) => [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />))}
    </svg>
  );
}

function SoundIcon({ on }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 5 6 9H2v6h4l5 4V5z" />
      {on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /> : <path d="m22 9-6 6M16 9l6 6" />}
    </svg>
  );
}

export default function TourTooltip({
  step, stepIndex, stepCount, mode, phase, targets, ctx, notice,
  doable, fillStep, pressesOnNext, nextWaits, countdown, narrated, soundOn, onToggleSound,
  held = false, onToggleHold,
  pinned, onPin, dockSelector = 'main',
  onNext, onBack, onSkip, onPause, onExit, onRetry,
}) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ top: -9999, left: -9999 });
  const { t } = ctx;
  // Dragged by its top row out of the way of the page: it then stays there
  // (pinned, kept by the provider for the run) instead of following steps.
  const drag = useRef(null);
  const [live, setLive] = useState(null);
  const clamp = (p) => {
    const el = ref.current;
    const w = el?.offsetWidth || 320;
    const h = el?.offsetHeight || 160;
    return {
      top: Math.min(Math.max(p.top, 4), window.innerHeight - h - 4),
      left: Math.min(Math.max(p.left, 4), window.innerWidth - w - 4),
    };
  };
  const at = live || pinned || pos;
  // The card glides between spots, but not on its first placement (it would
  // fly in from off screen): gliding starts the frame after it is placed.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (settled || pos.top < -9000) return undefined;
    const raf = window.requestAnimationFrame(() => setSettled(true));
    return () => window.cancelAnimationFrame(raf);
  }, [pos.top, settled]);
  const onGrab = (e) => {
    if (e.button != null && e.button !== 0) return;
    if (e.target?.closest?.('button, a, input, select, textarea')) return;
    drag.current = { x: e.clientX, y: e.clientY, from: at };
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* no capture: the drag still works */ }
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    setLive(clamp({ top: d.from.top + e.clientY - d.y, left: d.from.left + e.clientX - d.x }));
  };
  const onDrop = (e) => {
    if (!drag.current) return;
    drag.current = null;
    try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* not captured */ }
    if (live) onPin?.(live);
    setLive(null);
  };

  useLayoutEffect(() => {
    let raf;
    const place = () => {
      const el = ref.current;
      if (el) {
        // Clear of everything lit, not just the target: a step that opens a
        // menu and lights it too must not cover that menu with the card.
        const lit = step.highlight ? [...targets, ...locateAll(step.highlight, ctx)] : targets;
        const rects = lit.map((x) => x.getBoundingClientRect());
        const target = unionRect(rects.map((r) => ({ top: r.top, left: r.left, width: r.width, height: r.height })));
        const size = { width: el.offsetWidth, height: el.offsetHeight };
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        // Home is the top right of the page body, below the menu bar; a step
        // that names a placement, or whose target is under home, goes beside
        // its target instead.
        const placement = step.placement || 'auto';
        const dock = placement === 'auto' && document.querySelector(dockSelector)?.getBoundingClientRect();
        const next = (dock && placeDocked(dock, size, viewport, rects.length ? target : null))
          || placeTooltip(target, size, viewport, placement);
        if (!pinned) setPos((p) => (Math.abs(p.top - next.top) > 0.5 || Math.abs(p.left - next.left) > 0.5 ? next : p));
      }
      raf = window.requestAnimationFrame(place);
    };
    place();
    return () => window.cancelAnimationFrame(raf);
  }, [targets, step, ctx, pinned, dockSelector]);

  // Move focus to the card when a step opens, so a keyboard user lands on it.
  // Hands-on, a field step puts the cursor in its field instead.
  useLayoutEffect(() => {
    if (mode === 'hands_on' && fillStep) return;
    const primary = ref.current?.querySelector('[data-tour-primary]');
    if (primary) primary.focus({ preventScroll: true });
  }, [stepIndex, mode, fillStep, phase]);

  const missing = phase === 'missing';
  const busy = phase === 'performing' || phase === 'waiting';
  const title = missing ? t('handrails.tours.missing_title') : text(step.title, ctx);
  const body = missing ? t('handrails.tours.missing_body') : text(step.body, ctx);

  let hint = null;
  if (!missing && nextWaits) hint = t('handrails.tours.hint_app');
  else if (!missing && mode === 'hands_on' && fillStep) hint = t('handrails.tours.hint_fill');
  else if (!missing && mode === 'hands_on' && doable) hint = t('handrails.tours.hint_do');
  if (!missing && phase === 'waiting') hint = t('handrails.tours.hint_waiting');

  const nextLabel = stepIndex === stepCount - 1 ? t('handrails.tours.finish') : t('handrails.tours.next');

  return (
    <div
      // Keyed by step, so the card animates in on each one.
      key={stepIndex}
      ref={ref}
      data-tour-ui
      data-handrails
      data-tour-dragging={live ? 'true' : undefined}
      data-tour-settled={settled ? 'true' : undefined}
      data-tour-phase={phase}
      role="dialog"
      aria-live="polite"
      aria-label={title || t('handrails.tours.label')}
      className="hr-tour-card w-80 max-w-[calc(100vw-1rem)] rounded-lg border bg-surface text-fg"
      data-tour-pinned={pinned ? 'true' : undefined}
      style={{ position: 'fixed', top: at.top, left: at.left, zIndex: Z }}
    >
      <div className="p-4 space-y-2">
        <div
          data-tour-drag
          className="flex cursor-move touch-none select-none items-center justify-between text-xs text-fg-muted"
          title={t('handrails.tours.move')}
          onPointerDown={onGrab}
          onPointerMove={onMove}
          onPointerUp={onDrop}
          onPointerCancel={onDrop}
          onDoubleClick={() => onPin?.(null)}
        >
          <span className="flex items-center gap-1">
            <GripIcon />
            {t('handrails.tours.step_of', { n: stepIndex + 1, total: stepCount })}
          </span>
          <span>{mode === 'demo' ? t('handrails.tours.mode_demo') : t('handrails.tours.mode_hands_on')}</span>
        </div>
        {title && <h2 className="text-base font-semibold text-fg">{title}</h2>}
        {!missing && notice === 'changed' && (
          <p className="text-sm text-warning" data-tour-notice>{t('handrails.tours.changed_since')}</p>
        )}
        {body && <p className="text-sm text-fg-soft">{body}</p>}
        {hint && <p className="text-xs text-fg-muted">{hint}</p>}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
        <div className="flex gap-3 text-xs">
          <button type="button" className="text-link hover:underline" onClick={onPause}>
            {t('handrails.tours.pause')}
          </button>
          <button type="button" className="text-fg-muted hover:underline" onClick={onExit}>
            {t('handrails.tours.end')}
          </button>
          {narrated && (
            <button
              type="button"
              data-tour-sound={soundOn ? 'on' : 'off'}
              className="text-fg-muted hover:text-fg"
              onClick={onToggleSound}
              aria-label={t(soundOn ? 'handrails.tours.sound_off' : 'handrails.tours.sound_on')}
              title={t(soundOn ? 'handrails.tours.sound_off' : 'handrails.tours.sound_on')}
            >
              <SoundIcon on={soundOn} />
            </button>
          )}
        </div>
        <div className="flex gap-2">
          {stepIndex > 0 && step.allowBack !== false && !missing && (
            <button type="button" className="rounded-md border border-line px-3 py-1 text-sm text-fg hover:bg-surface-alt" onClick={onBack} disabled={busy}>
              {t('handrails.tours.back')}
            </button>
          )}
          {missing && (
            <>
              <button type="button" className="rounded-md border border-line px-3 py-1 text-sm text-fg hover:bg-surface-alt" onClick={onSkip}>
                {t('handrails.tours.skip')}
              </button>
              <button type="button" data-tour-primary className="rounded-md bg-accent px-3 py-1 text-sm text-on-accent hover:bg-accent-hover" onClick={onRetry}>
                {t('handrails.tours.retry')}
              </button>
            </>
          )}
          {/* Only where there is something to hold: held, the countdown stays
              (frozen); a step with no auto-advance (the last) has none. */}
          {!missing && mode === 'demo' && countdown && (
            // Hold the auto-advance (and a recording) to read; play carries on.
            <button
              type="button"
              data-tour-hold={held ? 'held' : 'running'}
              className="rounded-md border border-line px-2 py-1 text-fg-soft hover:bg-surface-alt"
              aria-label={held ? t('handrails.tours.hold_off') : t('handrails.tours.hold_on')}
              title={held ? t('handrails.tours.hold_off') : t('handrails.tours.hold_on')}
              aria-pressed={held}
              onClick={onToggleHold}
            >
              <HoldIcon held={held} />
            </button>
          )}
          {!missing && (
            <button
              type="button"
              data-tour-primary
              data-tour-countdown={countdown ? countdown.seconds : undefined}
              className="relative overflow-hidden rounded-md bg-accent px-3 py-1 text-sm text-on-accent hover:bg-accent-hover disabled:opacity-50"
              onClick={onNext}
              disabled={busy || nextWaits}
            >
              {countdown && <CountdownFill key={countdown.key} seconds={countdown.seconds} from={countdown.from} held={countdown.held} />}
              <span className="relative">
                {pressesOnNext ? (text(step.demo?.nextLabel, ctx) || nextLabel) : nextLabel}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
