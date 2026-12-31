// When is a step done? A step's doneWhen is one of:
//   'next'                          only the Next button finishes it
//   { event: 'click' | 'input' | 'change' | 'submit', target? }
//                                   the user (or the demo) did that on the target
//   { value: 'filled' | 'Exact text' | /regex/ | (v) => bool, target?, commit? }
//                                   the control's value; commit 'blur' waits until
//                                   the person leaves the field. Fields default to
//                                   'next' instead (actions.js defaultDoneWhen).
//   { checked: true | false, target? }
//   { route: '/goals' | /regex/ | (pathname) => bool }
//   { appears: <locator> }  { disappears: <locator> }
//   { request: { method: 'POST', path: '/api/goals' | /regex/ }, status? }
//                                   a matching request finished (2xx by default);
//                                   the step's saveFrom reads its JSON response
//   (state) => bool                 anything else
//   { all: [...] } / { any: [...] } / [ ... ] (an array means all)
//
// Never a timer: the runner re-checks on every DOM change, route change, event
// and request, so "after Save, wait until the new row exists" is exact.
import { locate, locateAll, controlOf, fill } from './locate';

function within(targets, el) {
  return targets.some((t) => t === el || t.contains(el));
}

function targetsFor(cond, state) {
  if (cond.target) return locateAll(cond.target, state.ctx);
  return state.targets;
}

function valueOf(el) {
  if (!el) return '';
  const c = controlOf(el);
  if (c.isContentEditable) return c.textContent || '';
  return c.value ?? '';
}

function pathMatches(expected, actual, ctx) {
  if (typeof expected === 'function') return !!expected(actual, ctx);
  if (expected instanceof RegExp) return expected.test(actual);
  const want = fill(String(expected), ctx?.vars || {});
  return actual === want || actual.replace(/\/$/, '') === want.replace(/\/$/, '');
}

function requestMatches(cond, r, ctx) {
  const { method, path } = cond.request;
  const okStatus = cond.status ?? ((s) => s >= 200 && s < 300);
  return (!method || r.method === method.toUpperCase())
    && (!path || pathMatches(path, r.path, ctx))
    && (typeof okStatus === 'function' ? okStatus(r.status) : r.status === okStatus);
}

/** The latest finished request a doneWhen's request condition matches, or null. */
export function matchedRequest(cond, requests, ctx) {
  if (!cond || typeof cond !== 'object') return null;
  const children = Array.isArray(cond) ? cond : (cond.all || cond.any);
  if (children) {
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const found = matchedRequest(children[i], requests, ctx);
      if (found) return found;
    }
    return null;
  }
  if (!cond.request) return null;
  for (let i = requests.length - 1; i >= 0; i -= 1) {
    if (requestMatches(cond, requests[i], ctx)) return requests[i];
  }
  return null;
}

// saveFrom: { issueId: 'issue.id' | (body) => value } -> vars, read from the
// response a step's doneWhen request matched. Missing values are left out.
export function varsFromResponse(saveFrom, body) {
  if (!saveFrom || body == null) return {};
  return Object.entries(saveFrom).reduce((out, [name, from]) => {
    let value;
    try {
      value = typeof from === 'function' ? from(body) : String(from).split('.').reduce((v, k) => (v == null ? v : v[k]), body);
    } catch {
      value = undefined;
    }
    if (value != null) out[name] = value;
    return out;
  }, {});
}

export function evaluate(cond, state) {
  if (cond == null || cond === 'next') return false;
  if (typeof cond === 'function') return !!cond(state);
  if (Array.isArray(cond)) return cond.length > 0 && cond.every((c) => evaluate(c, state));
  if (cond.all) return cond.all.every((c) => evaluate(c, state));
  if (cond.any) return cond.any.some((c) => evaluate(c, state));

  if (cond.event) {
    const targets = targetsFor(cond, state);
    return state.events.some((e) => e.type === cond.event && within(targets, e.el));
  }

  if (cond.value != null) {
    const el = targetsFor(cond, state)[0];
    if (!el) return false;
    const v = valueOf(el);
    const ok = cond.value === 'filled'
      ? v.trim().length > 0
      : typeof cond.value === 'function'
        ? !!cond.value(v, state)
        : cond.value instanceof RegExp
          ? cond.value.test(v)
          : v.trim() === fill(String(cond.value), state.ctx?.vars || {}).trim();
    if (!ok) return false;
    if ((cond.commit || 'immediate') === 'immediate') return true;
    return state.committed === true;
  }

  if (cond.checked != null) {
    const el = targetsFor(cond, state)[0];
    return !!el && controlOf(el).checked === cond.checked;
  }

  if (cond.route != null) return pathMatches(cond.route, state.pathname, state.ctx);

  if (cond.appears != null) return !!locate(cond.appears, state.ctx);
  if (cond.disappears != null) return !locate(cond.disappears, state.ctx);

  if (cond.request) return state.requests.some((r) => requestMatches(cond, r, state.ctx));

  return false;
}

/** True when the condition can only be met by pressing Next. */
export function manualOnly(cond) {
  return cond == null || cond === 'next';
}

/** True when the condition involves typing that should wait for blur. */
export function needsCommit(cond) {
  if (!cond || typeof cond !== 'object') return false;
  if (Array.isArray(cond)) return cond.some(needsCommit);
  if (cond.all) return cond.all.some(needsCommit);
  if (cond.any) return cond.any.some(needsCommit);
  return cond.value != null && cond.commit === 'blur';
}
