// Rectangle helpers for the spotlight and tooltip placement. Plain viewport
// coordinates (getBoundingClientRect), since the overlay is position: fixed.

export function padRect(r, pad = 6) {
  return { top: r.top - pad, left: r.left - pad, width: r.width + pad * 2, height: r.height + pad * 2 };
}

export function unionRect(rects) {
  if (!rects.length) return null;
  const top = Math.min(...rects.map((r) => r.top));
  const left = Math.min(...rects.map((r) => r.left));
  const bottom = Math.max(...rects.map((r) => r.top + r.height));
  const right = Math.max(...rects.map((r) => r.left + r.width));
  return { top, left, width: right - left, height: bottom - top };
}

export function sameRects(a, b) {
  if (a.length !== b.length) return false;
  return a.every((r, i) => Math.abs(r.top - b[i].top) < 0.5 && Math.abs(r.left - b[i].left) < 0.5
    && Math.abs(r.width - b[i].width) < 0.5 && Math.abs(r.height - b[i].height) < 0.5);
}

// The overlay's clip path: the whole viewport, with a hole per highlighted
// rect. evenodd makes each inner rectangle a hole, and pointer events follow
// the clip, so the holes are clickable and everything else is not.
export function holesPath(rects, vw, vh, radius = 6) {
  const outer = `M0 0 H${vw} V${vh} H0 Z`;
  const holes = rects.map((r) => {
    const x = Math.max(0, r.left);
    const y = Math.max(0, r.top);
    const w = Math.max(0, Math.min(vw, r.left + r.width) - x);
    const h = Math.max(0, Math.min(vh, r.top + r.height) - y);
    const k = Math.min(radius, w / 2, h / 2);
    return `M${x + k} ${y} H${x + w - k} Q${x + w} ${y} ${x + w} ${y + k} V${y + h - k} Q${x + w} ${y + h} ${x + w - k} ${y + h} H${x + k} Q${x} ${y + h} ${x} ${y + h - k} V${y + k} Q${x} ${y} ${x + k} ${y} Z`;
  });
  return [outer, ...holes].join(' ');
}

const GAP = 12;
const MARGIN = 8;

// Where the tooltip goes: the preferred side if it fits, else the side with
// the most room, clamped to the viewport. 'center' (or no target) centers it.
export function placeTooltip(target, size, viewport, preferred = 'auto') {
  const { width: vw, height: vh } = viewport;
  const { width: tw, height: th } = size;
  if (!target || preferred === 'center') {
    return { top: Math.max(MARGIN, (vh - th) / 2), left: Math.max(MARGIN, (vw - tw) / 2), placement: 'center' };
  }

  const room = {
    bottom: vh - (target.top + target.height),
    top: target.top,
    right: vw - (target.left + target.width),
    left: target.left,
  };
  const fits = {
    bottom: room.bottom >= th + GAP,
    top: room.top >= th + GAP,
    right: room.right >= tw + GAP,
    left: room.left >= tw + GAP,
  };
  let side = preferred;
  if (side === 'auto' || !fits[side]) {
    side = ['bottom', 'top', 'right', 'left'].find((s) => fits[s])
      || Object.entries(room).sort((a, b) => b[1] - a[1])[0][0];
  }

  let top;
  let left;
  if (side === 'bottom' || side === 'top') {
    top = side === 'bottom' ? target.top + target.height + GAP : target.top - th - GAP;
    left = target.left + target.width / 2 - tw / 2;
  } else {
    left = side === 'right' ? target.left + target.width + GAP : target.left - tw - GAP;
    top = target.top + target.height / 2 - th / 2;
  }
  left = Math.min(Math.max(MARGIN, left), Math.max(MARGIN, vw - tw - MARGIN));
  top = Math.min(Math.max(MARGIN, top), Math.max(MARGIN, vh - th - MARGIN));
  return { top, left, placement: side };
}

// The card's home: the top right of the page body (dock), just below the
// menu bar, kept inside the window when the page has scrolled. null when it
// would cover the target, so the card goes beside the target instead.
export function placeDocked(dock, size, viewport, target) {
  if (!dock) return null;
  const { width: vw, height: vh } = viewport;
  const { width: tw, height: th } = size;
  const top = Math.min(Math.max(MARGIN, dock.top + GAP), Math.max(MARGIN, vh - th - MARGIN));
  const left = Math.min(Math.max(MARGIN, Math.min(dock.left + dock.width, vw) - tw - GAP), Math.max(MARGIN, vw - tw - MARGIN));
  if (target) {
    const t = padRect(target, GAP);
    const apart = left + tw <= t.left || t.left + t.width <= left || top + th <= t.top || t.top + t.height <= top;
    if (!apart) return null;
  }
  return { top, left, placement: 'dock' };
}

export function scrollParent(el) {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    const style = window.getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}
