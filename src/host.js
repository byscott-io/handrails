import DEFAULTS from './defaults';
import ES from './defaults.es';
import FR from './defaults.fr';
import { Modal, Dropdown } from './widgets';

// The tour code's one door into the app around it. Nothing else under src/
// reaches app code: wording, who is signed in, server calls, where progress
// is kept, the help search, error reporting and the two widgets all come
// through here, and host.test.jsx fails if another file imports from outside.
//
// The defaults below make handrails work on its own against its Rails engine
// (mounted at /handrails). An app replaces any part, once, before the first
// render:
//
//   configureTourHost({ useTerm: () => myT, useIdentity: () => ({ userId: me.id }) })

// Fill %{name} placeholders.
export function interpolate(text, vars) {
  if (!vars) return text;
  return String(text).replace(/%\{(\w+)\}/g, (match, name) => (
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
  ));
}

// handrails' own wording, by language. English is complete; another language
// falls back to English for any key it lacks.
export const TRANSLATIONS = { es: ES, fr: FR };

// The page's language: the host's locale setting, else <html lang>, else
// English. "es-MX" reads the es wording.
export function currentLocale() {
  const configured = host?.locale;
  const fromPage = typeof document !== 'undefined' ? document.documentElement.lang : '';
  return String(configured || fromPage || 'en').toLowerCase().split(/[-_]/)[0];
}

// handrails' own wording for a key in the page's language, or the key itself
// when it has none.
export function defaultTerm(key, vars) {
  const own = TRANSLATIONS[currentLocale()];
  let text = key;
  if (own && Object.prototype.hasOwnProperty.call(own, key)) text = own[key];
  else if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) text = DEFAULTS[key];
  return interpolate(text, vars);
}

function csrfToken() {
  if (typeof document === 'undefined') return null;
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || null;
}

async function request(method, path, { params, body } = {}) {
  const query = params ? `?${new URLSearchParams(params)}` : '';
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = method === 'GET' ? null : csrfToken();
  if (token) headers['X-CSRF-Token'] = token;
  const res = await fetch(`${host.basePath}${path}${query}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const error = new Error(`handrails: ${method} ${path} answered ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return res.status === 204 ? null : res.json();
}

const defaultHost = {
  // Where the Rails engine is mounted.
  basePath: '/handrails',
  // The request header that marks what a running tour created. The engine
  // reads the same name (Handrails.config.header).
  header: 'X-Handrails-Tour',
  // Prefix for the browser's localStorage keys (progress, the sound switch).
  storagePrefix: 'handrails',
  // Wording: a hook returning t(key, vars).
  useTerm: () => defaultTerm,
  // Whether a wording key is one the host knows without the app defining it
  // (tour checks accept those).
  isHostTerm: (key) => Object.prototype.hasOwnProperty.call(DEFAULTS, key),
  // Who is signed in, and in which account: a hook. Tours stored on the server,
  // and progress kept there, need a user; with none, tours given to the
  // provider still run.
  useIdentity: () => ({ userId: null, containerId: null }),
  // Tours stored on the server.
  loadTours: async () => (await request('GET', '/tours'))?.tours || [],
  // What a tour created or changed (keep, delete or put back).
  records: {
    list: (runId) => request('GET', '/tour_records', { params: runId ? { run_id: runId } : undefined }),
    resolve: ({ remove = [], revert = [], keep = [], confirmed = [] }) => (
      request('POST', '/tour_records/resolve', { body: { delete: remove, revert, keep, confirmed } })
    ),
  },
  // Sandboxes (docs/SANDBOXES.md): throwaway demo accounts for marketing
  // tours, on the engine's endpoints.
  sandbox: {
    claim: (body) => request('POST', '/sandboxes', { body }),
    show: () => request('GET', '/sandbox'),
    keep: (keepUntil) => request('PATCH', '/sandbox', { body: { keep_until: keepUntil } }),
    emailLink: (email) => request('POST', '/sandbox/email_link', { body: { email } }),
  },
  // Whether the visitor is signed into a sandbox now: a hook. SandboxLaunch
  // then reuses that sandbox rather than claiming another.
  useInSandbox: () => false,
  // Where a visitor lands, signed in, once they have claimed a sandbox.
  sandboxHome: '/',
  // The sign-up page the sandbox banner links to.
  signupHref: '/signup',
  // The browser's demo.* events (demo.step, demo.finished,
  // demo.signup_clicked), for the app's analytics: (name, props). props carry
  // sandbox_id and demo, never a user or account id.
  onDemoEvent: () => {},
  // The language for handrails' own wording ("es", "fr"). null follows the
  // page's <html lang>.
  locale: null,
  // A person's progress, kept server-side as well as in the browser. The
  // default keeps it in the browser only.
  loadSetting: async () => null,
  saveSetting: async () => {},
  // The help menu's article search: async (query) => [{ name, href, path, snippet }].
  // null leaves the search out of the help menu.
  searchHelp: null,
  // The app's error reporter: (error, context). A missing step reports here.
  reportError: () => {},
  Modal,
  Dropdown,
};

let host = defaultHost;

export function configureTourHost(overrides = {}) {
  host = { ...host, ...overrides };
}

export function resetTourHost() {
  host = defaultHost;
}

export function tourHost() {
  return host;
}

// Hooks: call these, not host.useTerm directly, so a configured host's hooks
// are the ones used.
export function useTourTerm() {
  return host.useTerm();
}

export function useTourIdentity() {
  return host.useIdentity();
}

export function useTourInSandbox() {
  return tourHost().useInSandbox();
}
