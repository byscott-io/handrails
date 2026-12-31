// Demo mode: the tour operates the app's real controls itself.
//
// React keeps its own copy of an input's value, so assigning el.value does not
// reach the component's state. The native setter followed by an input event is
// what React listens for; that is how a typed value lands in the app exactly
// as if a person had typed it.
import { locate, controlOf, fill } from './locate';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function nativeSetter(el, prop) {
  let proto = Object.getPrototypeOf(el);
  while (proto) {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (desc && desc.set) return desc.set;
    proto = Object.getPrototypeOf(proto);
  }
  return null;
}

// A rich editor (CodeMirror, ProseMirror) keeps its own document and redraws
// the DOM from it, so replacing its text would be undone or break it. Typing
// through the browser's editing command is what such editors handle, exactly
// as a keystroke. Where that command is missing (jsdom), fall back to text.
function editableInsert(el, text, { replace }) {
  const doc = el.ownerDocument;
  el.focus?.();
  const sel = doc.getSelection?.();
  // Typing on: leave the caret where the editor put it. Re-selecting the DOM
  // between keystrokes races the editor's own redraw and drops characters.
  const caretInside = !replace && sel?.rangeCount && el.contains(sel.anchorNode);
  if (sel && doc.createRange && !caretInside) {
    const range = doc.createRange();
    range.selectNodeContents(el);
    if (!replace) range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  const done = typeof doc.execCommand === 'function'
    && (text ? doc.execCommand('insertText', false, text) : doc.execCommand('delete', false));
  if (done) return;
  el.textContent = replace ? text : (el.textContent + text);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
}

export function setValue(el, value) {
  if (el.isContentEditable) {
    editableInsert(el, value, { replace: true });
    return;
  }
  const setter = nativeSetter(el, 'value');
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export async function typeInto(el, text, { speed = 35, signal } = {}) {
  el.focus?.();
  el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  if (!speed) {
    setValue(el, text);
  } else {
    setValue(el, '');
    for (let i = 1; i <= text.length; i += 1) {
      if (signal?.aborted) return;
      // A rich editor takes one character at a time, like keystrokes.
      if (el.isContentEditable) editableInsert(el, text[i - 1], { replace: false });
      else setValue(el, text.slice(0, i));
      await sleep(speed);
    }
  }
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function selectOption(el, value) {
  if (el.tagName === 'SELECT') {
    const options = Array.from(el.options);
    const match = options.find((o) => o.value === String(value))
      || options.find((o) => (o.textContent || '').trim().toLowerCase() === String(value).trim().toLowerCase());
    const setter = nativeSetter(el, 'value');
    const v = match ? match.value : String(value);
    if (setter) setter.call(el, v);
    else el.value = v;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  // A custom control (a listbox, a menu): clicking it is the closest honest
  // equivalent. Richer widgets are driven with a `sequence` of clicks.
  el.click();
}

export function setChecked(el, checked) {
  if (el.checked !== checked) el.click();
}

export function press(el) {
  el.focus?.();
  el.click();
}

/**
 * Perform a step's action (or a sub-action of a sequence) in demo mode.
 * `targets` are the step's resolved elements; an action may name its own target.
 */
// An action's value: a function of the run, { term: 'key' } for the current
// wording of a term (so a tour stored as data can type translated text), or
// a string with {{var}} placeholders.
export function actionValue(value, ctx) {
  if (typeof value === 'function') return value(ctx);
  if (value && typeof value === 'object' && value.term) return ctx.t(value.term);
  return fill(String(value ?? ''), ctx.vars);
}

export async function perform(action, { targets = [], ctx, signal, speed } = {}) {
  if (!action || action.type === 'none') return;
  const el = action.target ? locate(action.target, ctx) : targets[0];

  switch (action.type) {
    case 'type': {
      if (!el) return;
      const value = actionValue(action.value, ctx);
      await typeInto(controlOf(el), value, { speed: action.speed ?? speed, signal });
      break;
    }
    case 'select':
      if (el) selectOption(controlOf(el), actionValue(action.value, ctx));
      break;
    case 'toggle':
      if (el) setChecked(controlOf(el), action.value !== false);
      break;
    case 'click':
      if (el) press(el);
      break;
    case 'sequence':
      for (const sub of action.steps || []) {
        if (signal?.aborted) return;
        await perform(sub, { targets, ctx, signal, speed });
        await sleep(sub.pause ?? 250);
      }
      break;
    case 'custom':
      if (action.run) await action.run({ ...ctx, targets, el });
      break;
    default:
      break;
  }
}

// What a step counts as done when it does not say, by its action.
// A field the person fills in: typing, picking or ticking.
export function isFill(action) {
  if (!action) return false;
  if (action.type === 'sequence') return false;
  return action.type === 'type' || action.type === 'select' || action.type === 'toggle';
}

// When a step is done unless it says otherwise. A field is done when the
// person presses Next: typing or picking never moves the tour on by itself,
// since they may not be finished, and a value already right (a default
// priority) changes nothing to notice. A click step is done when the person
// clicks, or presses Next, which clicks for them.
export function defaultDoneWhen(action) {
  switch (action?.type) {
    case 'type':
    case 'select':
    case 'toggle': return 'next';
    case 'click': return { event: 'click' };
    case 'sequence': return defaultDoneWhen(action.steps?.[action.steps.length - 1]);
    default: return 'next';
  }
}

// In demo mode a click action waits for Next, which presses the real button;
// filling actions run as soon as the step appears. Any action can say
// otherwise with onNext: true / false.
export function performsOnNext(action) {
  if (!action) return false;
  if (action.onNext != null) return action.onNext;
  return action.type === 'click';
}
