// What the person had entered in a tour's fields, so a paused or interrupted
// run can be continued with the form filled in as it was.
//
// Kept in the browser only, never in user settings: these are whatever was
// typed into a form, not tour progress. Continuing on another device reopens
// the form empty. Keyed by run, dropped when the run finishes or restarts.
//
//   { [runId]: { [stepId]: value } }
import { controlOf } from './locate';
import { isFill } from './actions';
import { tourHost } from './host';

const key = () => `${tourHost().storagePrefix}_tour_fields`;

function readAll() {
  try {
    return JSON.parse(window.localStorage.getItem(key()) || '{}') || {};
  } catch {
    return {};
  }
}

function writeAll(all) {
  try { window.localStorage.setItem(key(), JSON.stringify(all)); } catch { /* full or blocked */ }
}

export function loadFields(runId) {
  if (!runId) return {};
  return readAll()[runId] || {};
}

export function saveFields(runId, values) {
  if (!runId) return;
  const all = readAll();
  all[runId] = { ...(all[runId] || {}), ...values };
  writeAll(all);
}

export function dropFields(runId) {
  if (!runId) return;
  const all = readAll();
  if (!(runId in all)) return;
  delete all[runId];
  writeAll(all);
}

// The current value of a field step's control, or undefined when the step
// is not a field.
export function readField(action, el) {
  if (!isFill(action) || !el) return undefined;
  const c = controlOf(el);
  if (action.type === 'toggle') return !!c.checked;
  if (c.isContentEditable) return c.textContent || '';
  return c.value ?? '';
}

// The step's own action, filling in the value the person had entered rather
// than the demo's.
export function withValue(action, value) {
  if (action.type === 'toggle') return { ...action, value: !!value };
  return { ...action, value: () => value };
}
