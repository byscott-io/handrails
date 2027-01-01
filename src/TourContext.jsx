// Guided tours: one definition, run as hands-on training (the person does each
// step in the real app and the tour notices) or as a demo (the tour does the
// steps itself, and Next presses the app's real buttons). Read
// docs/TOURS.md before writing a tour.
//
//   <TourProvider tours={[newUserTour, goalsTour]}>…</TourProvider>
//   const { start, resume, restart, pause } = useTours();
//
// A tour can be paused at any point (to do real work), then continued from
// that step or restarted, in either mode. Progress is saved per person.
import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useInRouterContext, useLocation, useNavigate } from 'react-router-dom';
import { locateAll, controlOf } from './locate';
import {
  evaluate, manualOnly, matchedRequest, varsFromResponse,
} from './conditions';
import { perform, defaultDoneWhen, performsOnNext, isFill } from './actions';
import { defaultStore, merge, newRunId } from './progress';
import {
  loadFields, saveFields, dropFields, readField, withValue,
} from './fields';
import { installRequestHooks, onRequestFinished, setActiveRun } from './requests';
import TourOverlay from './TourOverlay';
import TourTooltip from './TourTooltip';
import { TourRecordsReview } from './TourRecordsReview';
import { tourHost, useTourTerm, useTourIdentity } from './host';

const TourContext = createContext(null);
const soundKey = () => `${tourHost().storagePrefix}_tour_sound`;

export const MODES = ['hands_on', 'demo'];
const now = () => new Date().toISOString();

// A step's routeMatch: RegExp, function, '/app/*' (that page or anything
// under it), or an exact path.
function routeMatches(match, path) {
  if (match instanceof RegExp) return match.test(path);
  if (typeof match === 'function') return !!match(path);
  const s = String(match);
  if (s.endsWith('/*')) return path === s.slice(0, -2) || path.startsWith(s.slice(0, -1));
  return path === s;
}

function loadRemoteTours() {
  return tourHost().loadTours();
}

function normalizeTours(tours) {
  const list = Array.isArray(tours) ? tours : Object.entries(tours || {}).map(([key, t]) => ({ key, ...t }));
  const map = {};
  list.forEach((t) => { if (t && t.key) map[t.key] = t; });
  return map;
}

// Inside a Router: report the location and hand over navigate. Rendered only
// when there is a router, so the hooks are never called outside one.
function RouterBridge({ onLocation, navigateRef }) {
  const location = useLocation();
  const navigate = useNavigate();
  navigateRef.current = navigate;
  useEffect(() => { onLocation(location.pathname); }, [location.pathname, onLocation]);
  return null;
}

function useWindowPathname(enabled, onLocation) {
  useEffect(() => {
    if (!enabled) return undefined;
    let last = window.location.pathname;
    onLocation(last);
    let raf;
    const loop = () => {
      if (window.location.pathname !== last) {
        last = window.location.pathname;
        onLocation(last);
      }
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [enabled, onLocation]);
}

function stepKey(step, i) {
  return step?.id || `step-${i}`;
}

// A step that cannot find its element is a tour that drifted from the screen
// (a renamed button, a moved field). It shows on screen, and it goes to the
// app's error reporter (config.onError), so it is noticed without anyone
// having to report it. A reporter that throws never breaks the tour.
function reportMissing(run, step) {
  const id = stepKey(step, run.stepIndex);
  const error = new Error(`Guided tour step not found: ${run.tourKey} / ${id}`);
  error.name = 'TourStepMissing';
  try {
    tourHost().reportError(error, { tourKey: run.tourKey, stepId: id, mode: run.mode, path: window.location.pathname });
  } catch {
    // The reporter is the app's; its failure is not the tour's.
  }
}

// How long the ring fades as a step moves on (tailwind.css hr-tour-ring-out).
const RING_FADE_MS = 180;
// The action a step takes in this mode: a demo may give its own (demo.action),
// which hands-on never uses.
const actionFor = (step, mode) => (mode === 'demo' && step?.demo?.action) || step?.action;
const runStepKey = (r) => (r ? `${r.runId}:${r.stepIndex}:${r.nonce || 0}` : null);

// Hands-on, a step whose own doneWhen waits on the app, and which Next can't
// do for the person (it isn't a click): Next is held until it happens.
function waitsOnApp(mode, action, doneWhen) {
  return mode === 'hands_on' && !manualOnly(doneWhen) && !performsOnNext(action);
}

// Listeners outside the provider's own onEvent, such as the sandbox banner
// reporting a demo's progress. Returns the unsubscribe.
const tourListeners = new Set();
export function subscribeTourEvents(listener) {
  tourListeners.add(listener);
  return () => { tourListeners.delete(listener); };
}

export function TourProvider({
  tours,
  children,
  store = defaultStore,
  navigate: navigateProp,
  onEvent,
  speed = 35, // demo typing, ms per character
  advanceDelay = 350, // pause after a step is done, so the person sees it land
  demoDelay = 600, // demo: pause before a fill action and, with autoplay, before advancing
  autoplay = false, // demo: advance without waiting for Next
  // Demo: seconds Next counts down, a bar filling the button, before it moves
  // on by itself; 0 waits for the person. A step's demo.advanceAfter
  // overrides it. The last step always waits.
  demoAdvance = 5,
  // Offer hands-on training ("Try it": the person does each step). Off by
  // default, so tours are demos only; a tour asked for hands-on plays as a
  // demo instead.
  handsOn = false,
  // Demo: dim the rest of the page this many seconds as each step opens,
  // then clear it. 0 (the default) never dims: the ring marks the element.
  // Infinity keeps it dim. Hands-on always dims.
  demoDim = 0,
  // Where the card sits by default: the top right of this element (the
  // page body, below the menu bar).
  tourDock = 'main',
  waitTimeout = 10000, // how long to look for a step's element before saying so
  // Offer to keep or delete what a finished tour created (needs the
  // tour_records table; docs/TOURS.md).
  reviewRecords = false,
  // Whose progress this is. Defaults to the signed-in user; an app with its
  // own auth (or a test) passes it.
  userId: userIdProp,
  // Load the tours stored as data (the engine's GET /tours, already filtered to the
  // person's roles) and add them to the tours prop; a tour in the prop wins
  // on the same key. Only while signed in.
  remote = true,
  loadTours = loadRemoteTours,
}) {
  const t = useTourTerm();
  const identity = useTourIdentity();
  const userId = userIdProp ?? identity.userId ?? null;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const containerId = identity.containerId ?? null;
  const [remoteTours, setRemoteTours] = useState([]);
  useEffect(() => {
    if (!remote || userId == null) { setRemoteTours([]); return undefined; }
    let live = true;
    loadTours().then((list) => { if (live) setRemoteTours(Array.isArray(list) ? list : []); })
      .catch(() => { if (live) setRemoteTours([]); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote, userId, containerId]);
  const registry = useMemo(() => ({ ...normalizeTours(remoteTours), ...normalizeTours(tours) }), [remoteTours, tours]);
  const inRouter = useInRouterContext();
  const navigateRef = useRef(null);
  const [pathname, setPathname] = useState(typeof window !== 'undefined' ? window.location.pathname : '/');
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const onLocation = useCallback((p) => { pathnameRef.current = p; setPathname(p); }, []);
  useWindowPathname(!inRouter, onLocation);

  const [progress, setProgress] = useState(() => (store.loadLocal ? store.loadLocal() : {}));
  const progressRef = useRef(progress);
  const [run, setRun] = useState(null); // { tourKey, mode, stepIndex, runId, vars }
  const runRef = useRef(null);
  runRef.current = run;

  // Per-step runtime, reset on each step.
  const [phase, setPhase] = useState('idle'); // idle | locating | ready | performing | waiting | missing
  const [targets, setTargets] = useState([]);
  // Which step phase and targets belong to. Moving from one ready step to the
  // next can batch locating and ready into one render, so phase alone stays
  // ready and the demo would act on the previous step's element.
  const [readyKey, setReadyKeyState] = useState(null);
  const readyKeyRef = useRef(null);
  const setReadyKey = useCallback((k) => { readyKeyRef.current = k; setReadyKeyState(k); }, []);
  const stepState = useRef({ events: [], requests: [], committed: false, done: false });
  const abortRef = useRef(null);
  // Bumped by every start, pause and end, so an async start can tell it was
  // overtaken.
  const startSeq = useRef(0);
  const nextRef = useRef(null);

  const emit = useCallback((type, extra = {}) => {
    const r = runRef.current;
    const event = { type, tourKey: extra.tourKey || r?.tourKey, mode: extra.mode || r?.mode, ...extra };
    onEvent?.(event);
    tourListeners.forEach((listener) => {
      try { listener(event); } catch { /* a listener's failure is not the tour's */ }
    });
  }, [onEvent]);

  // Load the saved progress (server copy merged with the local one), once
  // someone is signed in and whenever that person changes. Signed out there
  // is only the local copy: asking the server would only fail, and in an app
  // whose 401 handling re-checks the session that becomes a request loop.
  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    Promise.resolve(store.load ? store.load() : {}).then((loaded) => {
      if (!alive || !loaded) return;
      // load() already merged server and local, newest per tour. Merge again
      // only against what changed here while it was loading.
      progressRef.current = merge(loaded, progressRef.current);
      setProgress(progressRef.current);
    });
    return () => { alive = false; };
  }, [store, userId]);

  const saveProgress = useCallback((tourKey, patch) => {
    const entry = { ...(progressRef.current[tourKey] || {}), ...patch, updatedAt: now() };
    progressRef.current = { ...progressRef.current, [tourKey]: entry };
    setProgress(progressRef.current);
    store.save?.(progressRef.current, { remote: !!userIdRef.current });
  }, [store]);

  useEffect(() => { installRequestHooks(); }, []);
  useEffect(() => {
    setActiveRun(run);
    return undefined;
  }, [run]);
  // An unmounted provider must not leave its run on later requests.
  useEffect(() => () => setActiveRun(null), []);

  const tour = run ? registry[run.tourKey] : null;
  const steps = tour?.steps || [];
  const step = run ? steps[run.stepIndex] : null;
  const doneWhen = step ? (step.doneWhen ?? defaultDoneWhen(step.action)) : null;

  const ctxFor = useCallback((r = runRef.current) => ({
    t,
    vars: r?.vars || {},
    mode: r?.mode,
    tourKey: r?.tourKey,
    // The router's path (what the app shows), not window.location: under a
    // memory router the two differ.
    pathname: pathnameRef.current,
  }), [t]);

  // What the person has entered in this run's fields so far, kept in the
  // browser so Continue can put it back (fields.js).
  const captureFields = useCallback((r = runRef.current) => {
    if (!r) return;
    const def = registry[r.tourKey];
    if (!def) return;
    const values = {};
    def.steps.slice(0, r.stepIndex + 1).forEach((s, i) => {
      if (!isFill(s.action) || !s.target) return;
      const v = readField(s.action, locateAll(s.target, ctxFor(r))[0]);
      if (v !== undefined) values[stepKey(s, i)] = v;
    });
    if (Object.keys(values).length) saveFields(r.runId, values);
  }, [registry, ctxFor]);

  const go = useCallback((to) => {
    if (navigateProp) navigateProp(to);
    else if (navigateRef.current) navigateRef.current(to);
    else {
      window.history.pushState({}, '', to);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [navigateProp]);

  // ---- moving between steps -------------------------------------------------

  const [reviewing, setReviewing] = useState(null);
  const reviewRecordsRef = useRef(reviewRecords);
  reviewRecordsRef.current = reviewRecords;
  // Open the review yourself: one run, or every run with records left.
  const openRecordsReview = useCallback((runId) => setReviewing({ runId: runId || null }), []);

  const goToStep = useCallback((index, extraVars) => {
    const r = runRef.current;
    if (!r) return;
    const tourDef = registry[r.tourKey];
    const vars = extraVars ? { ...r.vars, ...extraVars } : r.vars;
    abortRef.current?.abort();
    if (!r.replay) captureFields(r);
    if (index >= (tourDef?.steps.length || 0)) {
      dropFields(r.runId);
      saveProgress(r.tourKey, {
        status: 'completed', stepIndex: index, stepId: null, completedAt: now(), vars, mode: r.mode, runId: r.runId,
      });
      emit('complete');
      tourDef?.onComplete?.({ ...ctxFor(r), vars });
      if (reviewRecordsRef.current) setReviewing({ runId: r.runId });
      setRun(null);
      setPhase('idle');
      return;
    }
    const nextRun = { ...r, stepIndex: Math.max(0, index), vars, notice: null };
    saveProgress(r.tourKey, {
      status: 'active', stepIndex: nextRun.stepIndex, stepId: stepKey(tourDef.steps[nextRun.stepIndex], nextRun.stepIndex), vars, mode: r.mode, runId: r.runId,
    });
    // Locating in the same update as the move: otherwise one render shows the
    // new step's card with the old step's phase, and a Next pressed then is
    // dropped as not located yet.
    setPhase('locating');
    setRun(nextRun);
  }, [registry, saveProgress, emit, ctxFor, captureFields]);

  // What a step keeps for later steps: saveAs, the value of its field;
  // saveFrom, values from the response its doneWhen request matched (the new
  // record's id, so a later step finds that exact row).
  const captureVars = useCallback(() => {
    const out = {};
    const el = targets[0];
    if (step?.saveAs && el) {
      const c = controlOf(el);
      out[step.saveAs] = c.isContentEditable ? c.textContent : (c.type === 'checkbox' ? c.checked : c.value);
    }
    if (step?.saveFrom) {
      const req = matchedRequest(doneWhen, stepState.current.requests, ctxFor(runRef.current));
      Object.assign(out, varsFromResponse(step.saveFrom, req?.body));
    }
    return Object.keys(out).length ? out : null;
  }, [step, targets, doneWhen, ctxFor]);

  const advance = useCallback(() => {
    const r = runRef.current;
    if (!r) return;
    const s = registry[r.tourKey]?.steps[r.stepIndex];
    s?.onExit?.(ctxFor(r));
    goToStep(r.stepIndex + 1, captureVars());
  }, [registry, goToStep, captureVars, ctxFor]);

  // ---- entering a step: route, then wait for the element(s) ------------------

  useEffect(() => {
    if (!run || !step) return undefined;
    stepState.current = { events: [], requests: [], committed: false, done: false };
    setTargets([]);
    setLeavingKey(null);
    setPhase('locating');
    const ctx = ctxFor(run);

    // skipIf: (ctx) => bool, or a condition as data ({ route: '/app/issues' }).
    const skip = typeof step.skipIf === 'function'
      ? step.skipIf(ctx)
      : step.skipIf && evaluate(step.skipIf, {
        events: [], requests: [], targets: [], pathname: ctx.pathname, ctx,
      });
    if (skip) {
      goToStep(run.stepIndex + 1);
      return undefined;
    }

    const route = typeof step.route === 'function' ? step.route(ctx) : step.route;
    if (route) {
      const matchesRoute = step.routeMatch
        ? routeMatches(step.routeMatch, window.location.pathname)
        : window.location.pathname === route.split('?')[0];
      if (!matchesRoute) go(route);
    }

    const key = runStepKey(run);
    if (!step.target) {
      setReadyKey(key);
      setPhase('ready');
      emit('step', { stepId: stepKey(step, run.stepIndex), stepIndex: run.stepIndex });
      step.onEnter?.(ctx);
      return undefined;
    }

    let finished = false;
    const find = () => {
      if (finished) return;
      const found = locateAll(step.target, ctxFor(run));
      if (found.length) {
        finished = true;
        observer.disconnect();
        window.clearTimeout(timer);
        setTargets(found);
        if (step.scroll !== false) found[0].scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        setReadyKey(key);
        setPhase('ready');
        emit('step', { stepId: stepKey(step, run.stepIndex), stepIndex: run.stepIndex });
        step.onEnter?.({ ...ctxFor(run), targets: found });
      }
    };
    const observer = new MutationObserver(find);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    const timer = window.setTimeout(() => {
      if (finished) return;
      finished = true;
      observer.disconnect();
      if (step.optional) {
        goToStep(run.stepIndex + 1);
        return;
      }
      setPhase('missing');
      emit('missing', { stepId: stepKey(step, run.stepIndex) });
      reportMissing(run, step);
    }, step.waitTimeout ?? waitTimeout);
    find();
    return () => {
      finished = true;
      observer.disconnect();
      window.clearTimeout(timer);
    };
    // Re-entering is keyed on the step, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.runId, run?.stepIndex, run?.tourKey, run?.nonce, step]);

  // Hands-on: the cursor goes in the field the step is about, once the step is
  // located (the spotlight's focus guard knows the field by then).
  useEffect(() => {
    if (!run || run.mode !== 'hands_on' || !isFill(step?.action) || !targets.length) return;
    if (readyKey !== runStepKey(run)) return;
    controlOf(targets[0]).focus?.({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyKey, targets]);

  // ---- while a step is showing: watch what happens --------------------------

  const check = useCallback(() => {
    const r = runRef.current;
    if (!r || !step || stepState.current.done) return;
    if (phase !== 'ready' && phase !== 'waiting') return;
    if (manualOnly(doneWhen)) return;
    // In a demo, a step that waits for Next is not finished by its own fill.
    if (r.mode === 'demo' && phase === 'ready' && !autoplay && !step.demo?.autoAdvance) return;
    const live = step.target ? locateAll(step.target, ctxFor(r)) : [];
    const state = {
      ...stepState.current,
      targets: live.length ? live : targets,
      pathname: window.location.pathname,
      ctx: ctxFor(r),
    };
    if (evaluate(doneWhen, state)) {
      stepState.current.done = true;
      window.setTimeout(advance, r.mode === 'demo' && autoplay ? demoDelay : advanceDelay);
    }
  }, [step, phase, doneWhen, targets, advance, ctxFor, autoplay, advanceDelay, demoDelay]);

  const checkRef = useRef(check);
  checkRef.current = check;

  useEffect(() => {
    if (!run) return undefined;
    const record = (type) => (e) => {
      // The tour's own card is not the app: its Next may carry the same label
      // as the app's button (Create Issue), and a press on it is not the
      // person clicking that button.
      if (e.target?.closest?.('[data-tour-ui]')) return;
      stepState.current.events.push({ type, el: e.target });
      if (type === 'blur') {
        const inside = targets.some((tEl) => tEl === e.target || tEl.contains(e.target));
        if (inside) stepState.current.committed = true;
      }
      window.requestAnimationFrame(() => checkRef.current());
    };
    const handlers = {
      click: record('click'),
      input: record('input'),
      change: record('change'),
      submit: record('submit'),
      focusout: record('blur'),
    };
    Object.entries(handlers).forEach(([type, fn]) => document.addEventListener(type, fn, true));
    const observer = new MutationObserver(() => window.requestAnimationFrame(() => checkRef.current()));
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    const stop = onRequestFinished((req) => {
      stepState.current.requests.push(req);
      window.requestAnimationFrame(() => checkRef.current());
    });
    return () => {
      Object.entries(handlers).forEach(([type, fn]) => document.removeEventListener(type, fn, true));
      observer.disconnect();
      stop();
    };
  }, [run, targets]);

  useEffect(() => { check(); }, [pathname, phase, check]);

  // ---- continuing: put the screen back as it was ----------------------------
  //
  // Continuing a run the screen no longer matches (the form it was in is
  // closed) goes back to the step that opens it and replays from there, fast:
  // clicks are pressed, fields refilled with what the person had entered, up
  // to the step they left. A step it can't replay shows as missing, as any
  // step would, and the person carries on from there.

  useEffect(() => {
    if (!run?.replay || phase !== 'ready' || readyKey !== runStepKey(run) || stepState.current.performed) return undefined;
    const { until, fields } = run.replay;
    const action = step?.action;
    const id = stepKey(step, run.stepIndex);
    let alive = true;
    (async () => {
      if (isFill(action) && fields[id] !== undefined) {
        await perform(withValue(action, fields[id]), { targets, ctx: ctxFor(run), speed: 0 });
      }
      if (!alive) return;
      if (run.stepIndex >= until) {
        // Landed where the person left off: from here it is their tour again.
        setRun((r) => (r ? { ...r, replay: null } : r));
        return;
      }
      stepState.current.performed = true;
      if (performsOnNext(action)) {
        setPhase('waiting');
        await perform(action, { targets, ctx: ctxFor(run), speed: 0 });
        if (!alive) return;
        if (manualOnly(doneWhen)) advance();
        else window.requestAnimationFrame(() => checkRef.current());
        return;
      }
      advance();
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.runId, run?.stepIndex, run?.nonce, run?.replay, phase, readyKey]);

  // A replay that hits a step it can't find stops there.
  useEffect(() => {
    if (phase === 'missing' && run?.replay) setRun((r) => (r ? { ...r, replay: null } : r));
  }, [phase, run?.replay]);

  // Leaving the page mid-tour (a reload, a link away) keeps what was entered.
  useEffect(() => {
    if (!run) return undefined;
    const keep = () => { if (!runRef.current?.replay) captureFields(); };
    window.addEventListener('pagehide', keep);
    window.addEventListener('beforeunload', keep);
    return () => {
      window.removeEventListener('pagehide', keep);
      window.removeEventListener('beforeunload', keep);
    };
  }, [run?.runId, captureFields]);

  // ---- demo: the tour performs fill actions itself ---------------------------

  // Set when the demo has done a step's own action. The countdown waits on
  // it as state, not only on the phase: an instant click (a tab) goes
  // performing -> ready in one render, so the phase alone never changes.
  const [performedKey, setPerformedKey] = useState(null);

  useEffect(() => {
    if (!run || run.mode !== 'demo' || run.replay || phase !== 'ready' || stepState.current.performed) return undefined;
    if (readyKey !== runStepKey(run)) return undefined;
    const action = actionFor(step, 'demo');
    // Autoplay: a click step presses its button, and a step with nothing to
    // do waits long enough to be read, then moves on.
    if (!action || action.type === 'none' || performsOnNext(action)) {
      if (!autoplay && !step?.demo?.autoAdvance) return undefined;
      const wait = performsOnNext(action) ? (step.demo?.delay ?? demoDelay) : (step.demo?.readTime ?? 2500);
      const timer = window.setTimeout(() => nextRef.current(), wait);
      return () => window.clearTimeout(timer);
    }
    // Cancelled by a step change, a pause or an early Next (all abort
    // abortRef), not by this effect's own phase change while it types.
    const controller = new AbortController();
    abortRef.current = controller;
    const timer = window.setTimeout(async () => {
      // An early Next already did it (and waits out the ring's fade before
      // moving on, so this timer can still fire): a second click would undo
      // a toggle, closing a menu the step just opened.
      if (controller.signal.aborted || stepState.current.performed) return;
      stepState.current.performed = true;
      setPhase('performing');
      await perform(action, { targets, ctx: ctxFor(run), signal: controller.signal, speed });
      if (controller.signal.aborted) return;
      setPerformedKey(runStepKey(run));
      if (action.type === 'type' && targets[0]) {
        stepState.current.committed = true;
        controlOf(targets[0]).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      }
      setPhase(autoplay || step.demo?.autoAdvance ? 'waiting' : 'ready');
    }, step.demo?.delay ?? demoDelay);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.runId, run?.stepIndex, run?.mode, run?.nonce, phase, readyKey]);

  // ---- demo: Next counts down, then presses itself ---------------------------

  // Narration: a demo step with a recording (narrationUrl, docs/TOURS.md)
  // plays it as the step opens; the step moves on when it ends. Sound can be
  // turned off on the card, and that choice is kept in the browser.
  const [soundOn, setSoundOn] = useState(() => {
    try { return window.localStorage.getItem(soundKey()) !== 'off'; } catch { return true; }
  });
  const toggleSound = useCallback(() => {
    setSoundOn((on) => {
      try { window.localStorage.setItem(soundKey(), on ? 'off' : 'on'); } catch { /* private mode */ }
      return !on;
    });
  }, []);
  const audioRef = useRef(null);
  // Where the person dragged the card, kept for the rest of this run.
  const [pinned, setPinned] = useState(null);
  const [narration, setNarration] = useState(null); // { key, status }
  useEffect(() => {
    if (!run || run.mode !== 'demo' || run.replay || !step?.narrationUrl || !soundOn) return undefined;
    if (readyKey !== runStepKey(run)) return undefined;
    const key = runStepKey(run);
    const audio = new window.Audio(step.narrationUrl);
    audioRef.current = audio;
    const set = (status) => setNarration((n) => (n?.key === key && n.status === 'ended' ? n : { key, status }));
    // No recording, blocked autoplay or a stall: fall back to the countdown.
    const stalled = window.setTimeout(() => set('failed'), 8000);
    audio.addEventListener('playing', () => { window.clearTimeout(stalled); set('playing'); });
    audio.addEventListener('ended', () => setNarration({ key, status: 'ended' }));
    audio.addEventListener('error', () => { window.clearTimeout(stalled); set('failed'); });
    set('loading');
    Promise.resolve(audio.play()).catch(() => { window.clearTimeout(stalled); set('failed'); });
    return () => {
      window.clearTimeout(stalled);
      audio.pause();
      audioRef.current = null;
      setNarration(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.runId, run?.stepIndex, run?.mode, run?.nonce, readyKey, soundOn]);

  // ---- demo: Next counts down, then presses itself ---------------------------
  // With narration, the bar follows the recording and Next presses itself a
  // moment after it ends; otherwise it counts demoAdvance seconds.

  const [countdown, setCountdown] = useState(null);
  // The step whose ring is fading because it is moving on. Cleared as each
  // step opens, so Back to a step does not find it still marked.
  const [leavingKey, setLeavingKey] = useState(null);
  // Held: the person paused the auto-advance (the button beside Next). The
  // countdown stops where it is, and so does a recording; Next still works.
  // It stays held across steps until they press play.
  const [held, setHeld] = useState(false);
  const toggleHold = useCallback(() => setHeld((h) => !h), []);
  useEffect(() => { setHeld(false); }, [run?.runId]);
  // Time a step's countdown has already run, so play carries on from there.
  const spentRef = useRef({ key: null, ms: 0 });
  // Declared before the countdown effect on purpose: effects run in order,
  // and the countdown reads audio.paused to freeze a held recording's bar.
  useEffect(() => {
    const a = audioRef.current;
    if (!a || a.ended) return;
    if (held) a.pause();
    else Promise.resolve(a.play()).catch(() => {});
  }, [held]);
  useEffect(() => {
    const plan = (() => {
      if (!run || run.mode !== 'demo' || run.replay || phase !== 'ready' || !step) return null;
      if (autoplay || step.demo?.autoAdvance) return null;
      if (readyKey !== runStepKey(run)) return null;
      if (run.stepIndex >= steps.length - 1) return null;
      // A step the demo fills counts down once its fill is done, not before.
      const action = actionFor(step, 'demo');
      if (action && action.type !== 'none' && !performsOnNext(action) && !stepState.current.performed) return null;
      const key = runStepKey(run);
      const narr = narration?.key === key ? narration.status : null;
      if (narr === 'loading') return null;
      if (narr === 'playing') {
        const a = audioRef.current;
        const length = a && Number.isFinite(a.duration) ? a.duration : null;
        const left = length ? Math.max(0.1, length - a.currentTime) : 1;
        const from = length ? Math.min(1, a.currentTime / length) : 0;
        return { seconds: left, key: `${key}:n`, after: null, from, frozen: held && a?.paused };
      }
      // One second's pause after the narration, then on.
      if (narr === 'ended') return { seconds: 1, key: `${key}:n`, after: 1000, from: 1, frozen: held };
      const seconds = Number(step.demo?.advanceAfter ?? demoAdvance);
      if (!(seconds > 0)) return null;
      return { seconds, key, after: seconds * 1000, timed: true };
    })();
    if (!plan) {
      setCountdown(null);
      return undefined;
    }
    if (plan.timed) {
      // A plain countdown: run what is left of it, or stop where it is.
      if (spentRef.current.key !== plan.key) spentRef.current = { key: plan.key, ms: 0 };
      const total = plan.after;
      const spent = Math.min(spentRef.current.ms, total);
      const from = spent / total;
      if (held) {
        setCountdown({ seconds: plan.seconds, key: `${plan.key}:held:${spent}`, from, held: true });
        return undefined;
      }
      const left = total - spent;
      const startedAt = Date.now();
      setCountdown((c) => (c?.key === `${plan.key}:${spent}` ? c : { seconds: left / 1000, key: `${plan.key}:${spent}`, from }));
      const timer = window.setTimeout(() => nextRef.current(), left);
      return () => {
        window.clearTimeout(timer);
        if (spentRef.current.key === plan.key) spentRef.current.ms = spent + (Date.now() - startedAt);
      };
    }
    // Narration: the same bar carries on from playing to ended rather than
    // restarting; held, it stops where it is.
    if (plan.frozen) {
      setCountdown({ seconds: plan.seconds, key: `${plan.key}:held`, from: plan.from, held: true });
      return undefined;
    }
    setCountdown((c) => (c?.key === plan.key ? c : { seconds: plan.seconds, key: plan.key, from: plan.from }));
    if (plan.after == null) return undefined;
    const timer = window.setTimeout(() => nextRef.current(), plan.after);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.runId, run?.stepIndex, run?.mode, run?.nonce, phase, readyKey, demoAdvance, narration, performedKey, held]);

  // Next: in a demo, presses the real button for a click step and waits for
  // its result; otherwise moves on.
  const next = useCallback(async () => {
    const r = runRef.current;
    if (!r || !step) return;
    // Not located yet: targets still belong to the previous step.
    if (readyKeyRef.current !== runStepKey(r)) return;
    const action = actionFor(step, r.mode);
    // Already finished, and moving on: a second advance would skip a step.
    if (stepState.current.done) return;
    // Hands-on, a step waiting on something in the app (a save, a row
    // appearing) moves on when that happens; Next must not skip the wait.
    if (waitsOnApp(r.mode, step.action, doneWhen)) {
      checkRef.current();
      return;
    }
    // The person clicked it a moment ago, before the check caught up: finish
    // through the check rather than click it a second time (a second issue,
    // a second order).
    const clicked = stepState.current.events.some((e) => e.type === 'click'
      && targets.some((tEl) => tEl === e.el || tEl.contains(e.el)));
    if (performsOnNext(action) && clicked) {
      checkRef.current();
      return;
    }
    // From here the step is moving on: its ring goes now. A second Next while
    // it fades cannot move on twice: after the fade, each checks the run is
    // still on this step.
    const leaving = runStepKey(r);
    setLeavingKey(leaving);
    // A click step: Next clicks it, in either mode.
    if (performsOnNext(action) && !stepState.current.performed) {
      stepState.current.performed = true;
      setPhase('waiting');
      await perform(action, { targets, ctx: ctxFor(r), speed });
      if (manualOnly(doneWhen)) advance();
      else window.requestAnimationFrame(() => checkRef.current());
      return;
    }
    if (r.mode === 'demo' && !stepState.current.performed && action && action.type !== 'none') {
      // Next before the demo finished its fill: do it now, then move on.
      abortRef.current?.abort();
      stepState.current.performed = true;
      await perform(action, { targets, ctx: ctxFor(r), speed: 0 });
    }
    // Let the ring's fade show (it is gone in the same render otherwise),
    // unless the run moved meanwhile (a pause, an exit, Back).
    await new Promise((resolve) => { window.setTimeout(resolve, RING_FADE_MS); });
    if (runStepKey(runRef.current) !== leaving) return;
    advance();
  }, [step, targets, doneWhen, advance, ctxFor, speed]);

  nextRef.current = next;

  // ---- starting, pausing, continuing, restarting -----------------------------

  const start = useCallback((tourKey, { mode: asked = 'hands_on', restart: fresh = false, stepIndex } = {}) => {
    const def = registry[tourKey];
    if (!def) {
      // eslint-disable-next-line no-console
      console.warn(`[tours] unknown tour "${tourKey}"`);
      return;
    }
    // Hands-on off: play as a demo, unless the tour is hands-on only, which
    // is then not offered at all (it is also left out of the menus).
    const offered = (def.modes || MODES).filter((m) => handsOn || m !== 'hands_on');
    const mode = offered.includes(asked) ? asked : offered[0];
    if (!mode) {
      // eslint-disable-next-line no-console
      console.warn(`[tours] "${tourKey}" is hands-on only, and hands-on is off`);
      return;
    }
    // Starting one tour while another runs pauses the other, keeping its place.
    const current = runRef.current;
    if (current && current.tourKey !== tourKey) {
      saveProgress(current.tourKey, {
        status: 'paused', stepIndex: current.stepIndex, vars: current.vars, mode: current.mode, runId: current.runId,
      });
    }
    const saved = progressRef.current[tourKey];
    const resuming = !fresh && saved && saved.status !== 'completed' && saved.stepIndex != null;
    let index = stepIndex ?? (resuming ? saved.stepIndex : 0);
    // A step may say where a resumed tour should pick up (say, the step that
    // opens the modal this one sits in), since the screen is not as it was.
    if (resuming && stepIndex == null) {
      const s = def.steps[index];
      if (s?.resumeFrom) {
        const back = def.steps.findIndex((x, i) => stepKey(x, i) === s.resumeFrom);
        if (back >= 0) index = back;
      }
    }
    startSeq.current += 1;
    const seq = startSeq.current;
    const runId = resuming && saved.runId ? saved.runId : newRunId();
    const vars = resuming ? (saved.vars || {}) : {};
    if (!resuming && saved?.runId) dropFields(saved.runId);
    const fields = resuming ? loadFields(runId) : {};
    const leftAt = resuming && stepIndex == null ? saved.stepIndex : index;
    // Replay when the screen must be rebuilt (resumeFrom went back) or there
    // is something to refill on the step itself.
    const replay = resuming && (index < leftAt || Object.keys(fields).length)
      ? { until: leftAt, fields }
      : null;
    const nextRun = {
      tourKey, mode, stepIndex: index, runId, vars, replay,
    };
    runRef.current = nextRun;
    saveProgress(tourKey, {
      status: 'active', mode, stepIndex: index, stepId: stepKey(def.steps[index], index), runId, vars,
      startedAt: resuming ? saved.startedAt : now(), completedAt: null,
    });
    emit(resuming ? 'resume' : (saved ? 'restart' : 'start'), { tourKey, mode });
    def.onStart?.({ ...ctxFor(nextRun), resumed: resuming });
    const rechecks = resuming
      ? def.steps.slice(0, leftAt).map((s, i) => [s, i]).filter(([s]) => typeof s.recheck === 'function')
      : [];
    if (!rechecks.length) {
      setRun(nextRun);
      return;
    }
    // Something an earlier step did may have been undone while the tour was
    // away (a setting switched back). Never re-apply it silently: land on the
    // first step whose result no longer holds, and say so.
    (async () => {
      for (const [s, i] of rechecks) {
        let holds = true;
        try { holds = await s.recheck(ctxFor(nextRun)); } catch { holds = true; }
        if (startSeq.current !== seq) return; // started over, paused or ended meanwhile
        if (holds === false) {
          // Refill what came before it, never the step itself: its old value
          // is exactly what changed, and putting it back is the silent
          // re-apply this check exists to prevent.
          const before = { ...fields };
          delete before[stepKey(s, i)];
          const landed = {
            ...nextRun, stepIndex: i, notice: 'changed', replay: Object.keys(before).length ? { until: i, fields: before } : null,
          };
          runRef.current = landed;
          setRun(landed);
          return;
        }
      }
      setRun(nextRun);
    })();
  }, [registry, saveProgress, emit, ctxFor, handsOn]);

  const resume = useCallback((tourKey, opts = {}) => {
    const saved = progressRef.current[tourKey];
    start(tourKey, { mode: opts.mode || saved?.mode || 'hands_on', restart: false });
  }, [start]);

  const restart = useCallback((tourKey, opts = {}) => {
    const saved = progressRef.current[tourKey];
    start(tourKey, { mode: opts.mode || saved?.mode || 'hands_on', restart: true });
  }, [start]);

  const stopRun = useCallback((status) => {
    startSeq.current += 1;
    const r = runRef.current;
    if (!r) return;
    abortRef.current?.abort();
    if (!r.replay) captureFields(r);
    // Paused or ended mid-replay: keep the place the person had reached.
    const stepIndex = r.replay ? r.replay.until : r.stepIndex;
    saveProgress(r.tourKey, { status, stepIndex, vars: r.vars, mode: r.mode, runId: r.runId });
    emit(status === 'paused' ? 'pause' : 'exit');
    setRun(null);
    setPhase('idle');
    setTargets([]);
  }, [saveProgress, emit, captureFields]);

  // Pause: step out to do real work; continue or restart later.
  const pause = useCallback(() => stopRun('paused'), [stopRun]);
  // End: stop the tour. Its place is still kept, so it can be continued.
  const exit = useCallback(() => stopRun('exited'), [stopRun]);

  // Hide a paused tour's resume offer; its place is still kept.
  const dismiss = useCallback((tourKey) => {
    if (progressRef.current[tourKey]) saveProgress(tourKey, { status: 'exited' });
  }, [saveProgress]);

  const back = useCallback(() => {
    const r = runRef.current;
    if (r && r.stepIndex > 0) goToStep(r.stepIndex - 1);
  }, [goToStep]);

  const retry = useCallback(() => {
    const r = runRef.current;
    if (r) setRun({ ...r, nonce: (r.nonce || 0) + 1 });
  }, []);

  const skip = useCallback(() => advance(), [advance]);

  // Escape pauses, as the tour's own way out.
  useEffect(() => {
    if (!run) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); pause(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [run, pause]);

  // A press on the tour's own layers (the dimmed overlay, the spotlight ring,
  // the card) is not a press on the app. Apps close a menu on any mousedown
  // that reaches the document from outside it, so without this, clicking
  // the overlay closes the menu a demo just opened. Stopped at the body, the
  // portal's own React handlers (on the same node) still run.
  useEffect(() => {
    if (!run) return undefined;
    const types = ['mousedown', 'pointerdown', 'touchstart', 'click'];
    const shield = (e) => {
      if (e.target?.closest?.('[data-handrails], [data-tour-ui]')) e.stopPropagation();
    };
    types.forEach((t) => document.body.addEventListener(t, shield));
    return () => types.forEach((t) => document.body.removeEventListener(t, shield));
  }, [run]);

  const list = useMemo(() => Object.values(registry).map((def) => {
    const p = progress[def.key] || null;
    const modes = (def.modes || MODES).filter((m) => handsOn || m !== 'hands_on');
    if (!modes.length) return null;
    return {
      key: def.key,
      title: def.title,
      description: def.description,
      modes,
      stepCount: def.steps.length,
      progress: p,
      // Something to continue: started, not finished.
      resumable: !!p && p.status !== 'completed' && p.stepIndex != null && p.stepIndex < def.steps.length,
    };
  }).filter(Boolean), [registry, progress, handsOn]);

  const value = useMemo(() => ({
    tours: list,
    active: run ? {
      ...run, step, stepCount: steps.length, phase, targets,
    } : null,
    start, resume, restart, pause, exit, dismiss, next, back, skip, retry,
    progressFor: (key) => progress[key] || null,
    openRecordsReview,
  }), [list, run, step, steps.length, phase, targets, start, resume, restart, pause, exit, dismiss, next, back, skip, retry, progress, openRecordsReview]);

  const showing = run && step && phase !== 'idle' && phase !== 'locating';
  // While replaying, the spotlight moves on its own; the card waits for the
  // step the person left (or one the replay could not find).
  const showCard = showing && (!run.replay || phase === 'missing');
  const blocking = step?.block !== false;

  return (
    <TourContext.Provider value={value}>
      {inRouter && <RouterBridge onLocation={onLocation} navigateRef={navigateRef} />}
      {children}
      {reviewing && (
        <TourRecordsReview runId={reviewing.runId} onClose={() => setReviewing(null)} />
      )}
      {showing && typeof document !== 'undefined' && createPortal(
        <>
          <TourOverlay
            targets={phase === 'missing' ? [] : targets}
            highlight={step.highlight}
            ctx={ctxFor(run)}
            blocking={blocking}
            // In a demo the person watches; the spotlit controls are not theirs to use.
            lockTargets={run.mode === 'demo' && !step.demo?.allowInput}
            leaving={leavingKey === runStepKey(run)}
            dimFor={run.mode === 'demo' && Number.isFinite(Number(step.demo?.dim ?? demoDim)) ? Number(step.demo?.dim ?? demoDim) * 1000 : null}
            stepKey={runStepKey(run)}
          />
          {showCard && (
          <TourTooltip
            step={step}
            notice={run.notice}
            stepIndex={run.stepIndex}
            stepCount={steps.length}
            mode={run.mode}
            phase={phase}
            targets={phase === 'missing' ? [] : targets}
            ctx={ctxFor(run)}
            doable={!manualOnly(doneWhen)}
            fillStep={isFill(step.action)}
            pressesOnNext={performsOnNext(actionFor(step, run.mode))}
            nextWaits={waitsOnApp(run.mode, step.action, doneWhen)}
            countdown={countdown}
            held={held}
            onToggleHold={toggleHold}
            pinned={pinned?.runId === run.runId ? pinned : null}
            dockSelector={tourDock}
            onPin={(at) => setPinned(at && { ...at, runId: run.runId })}
            narrated={run.mode === 'demo' && !!step.narrationUrl}
            soundOn={soundOn}
            onToggleSound={toggleSound}
            onNext={next}
            onBack={back}
            onSkip={skip}
            onPause={pause}
            onExit={exit}
            onRetry={retry}
          />
          )}
        </>,
        document.body,
      )}
    </TourContext.Provider>
  );
}

export function useTours() {
  const ctx = useContext(TourContext);
  if (!ctx) throw new Error('useTours must be used within a TourProvider');
  return ctx;
}

// For components that may render outside a TourProvider.
export function useOptionalTours() {
  return useContext(TourContext);
}
