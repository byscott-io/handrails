// While a tour is running, every same-origin request the app makes carries a
// header naming the run, so the server can mark what the tour created (the
// tour_records table). It is done here, at XMLHttpRequest and fetch, rather
// than in any one API client, so every client an app uses (axios, fetch
// wrappers, its own) is tagged with no per-app code.
//
// The same hook reports finished requests, which is what a step's
// `doneWhen: { request: { method: 'POST', path: '/api/goals' } }` waits on.

import { tourHost } from './host';

// The header's name is the host's (tourHost().header), matched by the engine.
export const tourHeader = () => tourHost().header;

let active = null; // { runId, mode, tourKey }
const listeners = new Set();
let installed = false;

export function setActiveRun(run) {
  active = run ? { runId: run.runId, mode: run.mode, tourKey: run.tourKey } : null;
}

export function headerValue(run = active) {
  if (!run) return null;
  return `${run.runId}; mode=${run.mode}; tour=${run.tourKey}`;
}

export function onRequestFinished(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function sameOrigin(url) {
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function pathOf(url) {
  try {
    return new URL(url, window.location.href).pathname;
  } catch {
    return String(url);
  }
}

// A write's JSON response is kept with it, so a step can take what the
// server made from it (saveFrom: the new record's id). Never a GET's: those
// can be whole lists, and nothing needs them.
function wantsBody(method, contentType) {
  return method !== 'GET' && method !== 'HEAD' && /json/i.test(contentType || '');
}

function xhrBody(xhr, method) {
  try {
    if (!wantsBody(method, xhr.getResponseHeader('content-type'))) return undefined;
    return xhr.responseType === 'json' ? xhr.response : JSON.parse(xhr.responseText);
  } catch {
    return undefined;
  }
}

function emit(entry) {
  listeners.forEach((fn) => {
    try { fn(entry); } catch { /* a listener's error is not the request's */ }
  });
}

export function installRequestHooks(win = typeof window !== 'undefined' ? window : null) {
  if (installed || !win) return;
  installed = true;

  const XHR = win.XMLHttpRequest;
  if (XHR) {
    const open = XHR.prototype.open;
    const send = XHR.prototype.send;
    XHR.prototype.open = function patchedOpen(method, url, ...rest) {
      this.__cbsTour = { method: String(method).toUpperCase(), url: String(url) };
      return open.call(this, method, url, ...rest);
    };
    XHR.prototype.send = function patchedSend(body) {
      const info = this.__cbsTour;
      if (info && sameOrigin(info.url)) {
        const value = headerValue();
        if (value) {
          try { this.setRequestHeader(tourHeader(), value); } catch { /* already sent */ }
        }
        this.addEventListener('loadend', () => emit({
          method: info.method, path: pathOf(info.url), status: this.status, body: xhrBody(this, info.method),
        }));
      }
      return send.call(this, body);
    };
  }

  const origFetch = win.fetch;
  if (origFetch) {
    win.fetch = function patchedFetch(input, init = {}) {
      const url = typeof input === 'string' ? input : input?.url;
      const method = String(init.method || input?.method || 'GET').toUpperCase();
      if (!url || !sameOrigin(url)) return origFetch.call(this, input, init);
      const value = headerValue();
      let nextInit = init;
      if (value) {
        const headers = new win.Headers(init.headers || (typeof input !== 'string' ? input.headers : undefined) || {});
        headers.set(tourHeader(), value);
        nextInit = { ...init, headers };
      }
      return origFetch.call(this, input, nextInit).then((res) => {
        const entry = { method, path: pathOf(url), status: res.status };
        if (wantsBody(method, res.headers?.get?.('content-type'))) {
          res.clone().json().then((body) => emit({ ...entry, body }), () => emit(entry));
        } else {
          emit(entry);
        }
        return res;
      });
    };
  }
}
