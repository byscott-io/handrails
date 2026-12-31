// Where each tour stands for this person, so a tour or demo can be continued
// where it was left, or restarted.
//
// Kept in two places: localStorage, read at once so a refresh resumes without
// a round trip, and the signed-in user's settings (key `tours`), so progress
// follows the person to another browser. On load the newer copy of each tour
// wins. When the server is unavailable (signed out, or a failure) the local
// copy is all there is, and nothing is lost.
//
// Per tour: { status, mode, stepIndex, stepId, runId, startedAt, updatedAt,
//             completedAt, vars }
//   status: 'active' | 'paused' | 'exited' | 'completed'
import { tourHost } from './host';

export const SETTINGS_KEY = 'tours';
const localKey = () => `${tourHost().storagePrefix}_tours`;

function readLocal() {
  try {
    return JSON.parse(window.localStorage.getItem(localKey()) || '{}') || {};
  } catch {
    return {};
  }
}

function writeLocal(all) {
  try { window.localStorage.setItem(localKey(), JSON.stringify(all)); } catch { /* full or blocked */ }
}

export function merge(a = {}, b = {}) {
  const out = { ...a };
  Object.entries(b || {}).forEach(([key, entry]) => {
    if (!out[key] || (entry?.updatedAt || '') > (out[key]?.updatedAt || '')) out[key] = entry;
  });
  return out;
}

// The default store. An app may pass its own { load, save } to TourProvider.
// load() is called only once someone is signed in (and again when the person
// changes); save's remote flag says whether there is anyone to save for, so a
// signed-out visitor never sends a request that can only fail.
export const defaultStore = {
  loadLocal: readLocal,
  async load() {
    const local = readLocal();
    try {
      const data = await tourHost().loadSetting(SETTINGS_KEY);
      return merge(local, data || {});
    } catch {
      return local;
    }
  },
  async save(all, { remote = true } = {}) {
    writeLocal(all);
    if (!remote) return;
    try {
      await tourHost().saveSetting({ [SETTINGS_KEY]: all });
    } catch {
      // Signed out or offline: the local copy carries it.
    }
  },
};

export function newRunId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'run-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
