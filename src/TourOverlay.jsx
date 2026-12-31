// The spotlight. Everything is dimmed and unclickable except the step's
// element(s), which show through holes in the overlay's clip path; pointer
// events follow the clip, so the holes are the only usable part of the page.
// Keyboard focus is held inside the holes and the tooltip, so Tab cannot reach
// the rest of the app either. dimFor (ms) dims only briefly, to draw the
// eye, then clears so the page can be read; the ring stays and the page
// stays unclickable.
import React, { useEffect, useState } from 'react';
import { locateAll } from './locate';
import {
  holesPath, padRect, sameRects, scrollParent,
} from './geometry';

const Z = 2147483000; // above the app's modals

function rectsOf(elements, pad) {
  return elements.map((el) => {
    const r = el.getBoundingClientRect();
    return padRect({ top: r.top, left: r.left, width: r.width, height: r.height }, pad);
  });
}

export default function TourOverlay({
  targets, highlight, ctx, blocking = true, lockTargets = false, padding = 6, dimFor = null, stepKey,
  leaving = false,
}) {
  const [rects, setRects] = useState([]);
  // Dimmed when a step opens; with dimFor, it clears after that long.
  const [dim, setDim] = useState(dimFor !== 0);
  useEffect(() => {
    setDim(dimFor !== 0);
    if (dimFor == null || dimFor === 0) return undefined;
    const timer = window.setTimeout(() => setDim(false), dimFor);
    return () => window.clearTimeout(timer);
  }, [stepKey, dimFor]);
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });

  // Follow the targets as the page scrolls, resizes or re-renders.
  useEffect(() => {
    let raf;
    // null, not []: a step with nothing to light must still clear the last
    // step's ring, and [] would compare equal to it and change nothing.
    let last = null;
    const loop = () => {
      const extra = highlight ? locateAll(highlight, ctx) : [];
      const next = rectsOf([...targets, ...extra], padding);
      if (!last || !sameRects(next, last)) {
        last = next;
        setRects(next);
      }
      if (window.innerWidth !== viewport.width || window.innerHeight !== viewport.height) {
        setViewport({ width: window.innerWidth, height: window.innerHeight });
      }
      raf = window.requestAnimationFrame(loop);
    };
    loop();
    return () => window.cancelAnimationFrame(raf);
  }, [targets, highlight, ctx, padding, viewport.width, viewport.height]);

  // Hold focus inside the spotlight and the tooltip.
  useEffect(() => {
    if (!blocking) return undefined;
    const allowed = (el) => (
      el?.closest?.('[data-tour-ui]')
      || (!lockTargets && targets.some((t) => t === el || t.contains(el)))
    );
    const onFocus = (e) => {
      if (allowed(e.target)) return;
      const ui = document.querySelector('[data-tour-ui] [data-tour-primary]') || document.querySelector('[data-tour-ui] button');
      ui?.focus();
    };
    document.addEventListener('focusin', onFocus, true);
    return () => document.removeEventListener('focusin', onFocus, true);
  }, [blocking, lockTargets, targets]);

  // The overlay swallows the wheel; scroll what the target sits in instead,
  // so a long page or modal can still be moved.
  const onWheel = (e) => {
    const box = scrollParent(targets[0]);
    if (box) box.scrollBy({ top: e.deltaY, left: e.deltaX });
    else window.scrollBy({ top: e.deltaY, left: e.deltaX });
  };

  const clip = rects.length ? `path(evenodd, "${holesPath(rects, viewport.width, viewport.height)}")` : undefined;

  return (
    <div data-handrails data-tour-overlay aria-hidden="true">
      <div
        data-tour-scrim={dim ? 'dim' : 'clear'}
        className="hr-dim transition-opacity duration-700"
        onWheel={onWheel}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: Z,
          clipPath: clip,
          opacity: dim ? 1 : 0,
          pointerEvents: blocking ? 'auto' : 'none',
        }}
      />
      {rects.map((r, i) => (
        <div
          // Keyed by step, so each step's ring animates in afresh.
          key={`${stepKey}-${i}`}
          data-tour-ring
          // Moving on (the timer ran out, or Next): the ring fades now, not
          // when the next step draws its own.
          data-tour-leaving={leaving ? 'true' : undefined}
          className="hr-tour-ring"
          style={{
            position: 'fixed',
            top: r.top,
            left: r.left,
            width: r.width,
            height: r.height,
            zIndex: Z + 1,
            // A locked spotlight (demo) catches clicks so the person watches
            // rather than operates; otherwise clicks pass through to the app.
            pointerEvents: lockTargets ? 'auto' : 'none',
          }}
        />
      ))}
    </div>
  );
}
