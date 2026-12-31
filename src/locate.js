// Finding the element(s) a tour step points at, with as little instrumentation
// of the app's own components as possible.
//
// A locator is one of:
//   'goal-name'                  a data-tour marker; failing that, a form
//                                field's name attribute, then an element id
//   { tour: 'goal-row' }         data-tour marker (several may match)
//   { role: 'button', name: 'Save' }   role plus accessible name, the way a
//                                person reads the screen (name: string or RegExp)
//   { label: 'Goal name' }       the form control a <label> names
//   { term: 'goals.add', role? } the element showing that term's CURRENT
//                                wording, so an account's renamed label still
//                                matches
//   { text: 'Add goal' }         an element whose own text is this
//   { field: 'title' }           form field by name attribute
//   { placeholder: '…' }, { testId: '…' }, { css: '…' }
//   (ctx) => Element | Element[] anything else
//
// Narrowing, combinable with any of the above:
//   within: <locator>            search inside the first match of another locator
//   id: 42                       match data-tour-id (for rows rendered in a loop)
//   hasText: 'Grow revenue'      keep matches that contain this text
//   has: <locator>               keep matches containing a match of another locator
//   nth: 2 | -1                  pick one match by position (negative counts from the end)
//
// Strings in a locator may use {{var}} placeholders, filled from the run's
// variables (a step's saveAs keeps what was typed), so a later step can find
// "the row for the goal you just created" in either mode.

const TEXTBOX_TYPES = new Set(['', 'text', 'email', 'search', 'tel', 'url', 'number', 'password', 'date', 'time', 'datetime-local', 'month', 'week']);

export function fill(value, vars = {}) {
  if (typeof value !== 'string') return value;
  return value.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, k) => (vars[k] ?? ''));
}

function norm(s) {
  return (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function matchesText(actual, expected) {
  if (expected instanceof RegExp) return expected.test(actual || '');
  return norm(actual) === norm(expected);
}

function containsText(actual, expected) {
  if (expected instanceof RegExp) return expected.test(actual || '');
  return norm(actual).includes(norm(expected));
}

export function isVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.closest('[hidden]')) return false;
  const view = el.ownerDocument.defaultView;
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    const style = view.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

export function implicitRole(el) {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit.split(/\s+/)[0];
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (tag === 'button') return 'button';
  if (tag === 'a' && el.hasAttribute('href')) return 'link';
  if (tag === 'select') return el.multiple ? 'listbox' : 'combobox';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'input') {
    if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'range') return 'slider';
    if (TEXTBOX_TYPES.has(type)) return 'textbox';
  }
  if (/^h[1-6]$/.test(tag)) return 'heading';
  if (tag === 'option') return 'option';
  if (tag === 'tr') return 'row';
  if (tag === 'li') return 'listitem';
  if (tag === 'dialog') return 'dialog';
  if (el.isContentEditable) return 'textbox';
  return null;
}

function labelText(el) {
  const doc = el.ownerDocument;
  const parts = [];
  if (el.id) {
    doc.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`).forEach((l) => parts.push(l.textContent));
  }
  const wrapping = el.closest('label');
  if (wrapping) parts.push(wrapping.textContent);
  return parts.join(' ');
}

export function accessibleName(el) {
  const doc = el.ownerDocument;
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    return labelledBy.split(/\s+/).map((id) => doc.getElementById(id)?.textContent || '').join(' ').trim();
  }
  const aria = el.getAttribute('aria-label');
  if (aria) return aria.trim();
  const tag = el.tagName.toLowerCase();
  if (['input', 'select', 'textarea'].includes(tag)) {
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'input' && ['button', 'submit', 'reset'].includes(type)) return (el.value || '').trim();
    const label = labelText(el);
    if (label.trim()) return label.trim();
    return (el.getAttribute('placeholder') || el.getAttribute('title') || '').trim();
  }
  if (tag === 'img') return (el.getAttribute('alt') || '').trim();
  const text = (el.textContent || '').trim();
  return text || (el.getAttribute('title') || '').trim();
}

const CONTROL_SELECTOR = 'input:not([type="hidden"]),select,textarea,[contenteditable=""],[contenteditable="true"]';

function all(root, selector) {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return [];
  }
}

// The tags that can carry each role implicitly (see implicitRole), so a role
// query reads those and [role] elements, not the whole document.
const ROLE_TAGS = {
  button: 'button,input', link: 'a[href]', combobox: 'select', listbox: 'select', textbox: 'input,textarea,[contenteditable]',
  checkbox: 'input', radio: 'input', slider: 'input', heading: 'h1,h2,h3,h4,h5,h6', option: 'option', row: 'tr',
  listitem: 'li', dialog: 'dialog',
};

function byRole(root, role, name, vars) {
  const wanted = fill(name, vars);
  const selector = ROLE_TAGS[role] ? `[role],${ROLE_TAGS[role]}` : '[role]';
  return all(root, selector).filter((el) => implicitRole(el) === role && (wanted == null || matchesText(accessibleName(el), wanted)));
}

function byLabel(root, label, vars) {
  const wanted = fill(label, vars);
  return all(root, CONTROL_SELECTOR).filter((el) => matchesText(accessibleName(el), wanted));
}

function byText(root, text) {
  // The innermost elements whose text matches, so a match is the label itself
  // rather than every ancestor that also contains it.
  const hits = all(root, '*').filter((el) => matchesText(el.textContent, text));
  return hits.filter((el) => !hits.some((other) => other !== el && el.contains(other)));
}

function fromString(root, s) {
  const marker = all(root, `[data-tour="${CSS.escape(s)}"]`);
  if (marker.length) return marker;
  const field = all(root, `[name="${CSS.escape(s)}"]`);
  if (field.length) return field;
  const doc = root.ownerDocument || root;
  const byId = doc.getElementById ? doc.getElementById(s) : null;
  return byId && (root === doc || root.contains(byId)) ? [byId] : [];
}

function base(root, loc, ctx) {
  const vars = ctx.vars || {};
  if (loc.tour != null) return all(root, `[data-tour="${CSS.escape(fill(String(loc.tour), vars))}"]`);
  if (loc.term != null) {
    const wording = ctx.t ? ctx.t(loc.term) : loc.term;
    return loc.role ? byRole(root, loc.role, wording, vars) : byText(root, wording);
  }
  if (loc.role != null) return byRole(root, loc.role, loc.name, vars);
  if (loc.label != null) return byLabel(root, loc.label, vars);
  if (loc.text != null) return byText(root, fill(loc.text, vars));
  if (loc.field != null) return all(root, `[name="${CSS.escape(fill(loc.field, vars))}"]`);
  if (loc.placeholder != null) return all(root, `[placeholder="${CSS.escape(fill(loc.placeholder, vars))}"]`);
  if (loc.testId != null) return all(root, `[data-testid="${CSS.escape(fill(loc.testId, vars))}"]`);
  if (loc.css != null) return all(root, fill(loc.css, vars));
  if (loc.id != null) return all(root, '[data-tour-id]');
  return [];
}

/**
 * Every visible element the locator matches, in document order.
 * `ctx` carries { vars, t, root }.
 */
export function locateAll(locator, ctx = {}) {
  const doc = ctx.root || (typeof document !== 'undefined' ? document : null);
  if (!doc || locator == null) return [];

  if (typeof locator === 'function') {
    const got = locator(ctx);
    return (Array.isArray(got) ? got : [got]).filter(Boolean);
  }
  if (Array.isArray(locator)) return locator.flatMap((l) => locateAll(l, ctx));
  if (locator instanceof Element) return [locator];

  let root = doc;
  if (typeof locator === 'object' && locator.within) {
    const scope = locateAll(locator.within, ctx)[0];
    if (!scope) return [];
    root = scope;
  }

  let found = typeof locator === 'string'
    ? fromString(root, fill(locator, ctx.vars || {}))
    : base(root, locator, ctx);

  // Never the tour's own card or overlay: the card's Next can carry the same
  // label as the app's button it presses.
  found = found.filter((el) => isVisible(el) && !el.closest?.('[data-tour-ui], [data-tour-overlay]'));
  if (typeof locator !== 'object') return found;

  const vars = ctx.vars || {};
  if (locator.id != null) {
    const id = String(typeof locator.id === 'function' ? locator.id(ctx) : fill(String(locator.id), vars));
    found = found.filter((el) => el.getAttribute('data-tour-id') === id);
  }
  if (locator.hasText != null) {
    const text = locator.hasText instanceof RegExp ? locator.hasText : fill(locator.hasText, vars);
    found = found.filter((el) => containsText(el.textContent, text));
  }
  if (locator.has != null) {
    found = found.filter((el) => locateAll(locator.has, { ...ctx, root: el }).length > 0);
  }
  if (locator.nth != null) {
    const i = locator.nth < 0 ? found.length + locator.nth : locator.nth;
    found = found[i] ? [found[i]] : [];
  }
  return found;
}

export function locate(locator, ctx) {
  return locateAll(locator, ctx)[0] || null;
}

/** The control inside a target: the target itself when it is one. */
export function controlOf(el) {
  if (!el) return null;
  if (el.matches(CONTROL_SELECTOR)) return el;
  return el.querySelector(CONTROL_SELECTOR) || el;
}
