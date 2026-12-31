// A static check for tour definitions, for an app's own test suite, so a tour
// that drifted from the app fails CI rather than a person mid-tour:
//
//   const problems = checkTours(tours, { terms, routes });
//   assert.deepEqual(problems, []);
//
// terms:  the app's wording, as a flat { 'tours.x.title': 'text' } map, a Set
//         of keys, or (key) => boolean. Keys the host knows
//         without the app (handrails' own wording) always count as present.
// routes: the app's route patterns ('/app/issues', '/app/issues/:id'); for
//         example every path="..." in App.jsx.
//
// What it cannot see: whether a step's element is on screen. A tour run in a
// browser shows that, and at run time a missing element is reported through
// config.onError.
import { tourHost } from './host';

const TERM_KEY = /^[\w-]+(\.[\w-]+)+$/;

function hasTermFn(terms) {
  if (typeof terms === 'function') return terms;
  if (terms instanceof Set) return (k) => terms.has(k);
  if (terms && typeof terms === 'object') return (k) => Object.prototype.hasOwnProperty.call(terms, k);
  return null;
}

function routeMatches(pattern, path) {
  // A bare catch-all is the router's fallback (usually a redirect home), not
  // a destination: it would make every route look present.
  if (pattern === '*' || pattern === '/*') return false;
  const a = pattern.split('?')[0].replace(/\/+$/, '').split('/');
  const b = path.split('?')[0].replace(/\/+$/, '').split('/');
  if (pattern.endsWith('*')) {
    const prefix = a.slice(0, -1);
    return prefix.every((seg, i) => seg.startsWith(':') || seg === b[i]);
  }
  return a.length === b.length && a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
}

export function checkTours(tours, { terms, routes } = {}) {
  const has = hasTermFn(terms);
  const isCore = (k) => tourHost().isHostTerm(k);
  const problems = [];
  const keys = new Set();

  (tours || []).forEach((tour) => {
    const where = (step, i) => `${tour.key} / ${step?.id || `step ${i + 1}`}`;
    if (!tour.key) problems.push('a tour has no key');
    else if (keys.has(tour.key)) problems.push(`two tours share the key "${tour.key}"`);
    keys.add(tour.key);

    const text = (value, label) => {
      if (typeof value !== 'string' || !TERM_KEY.test(value) || !has) return;
      if (!has(value) && !isCore(value)) problems.push(`${label}: no wording for "${value}"`);
    };
    text(tour.title, `${tour.key} title`);
    text(tour.description, `${tour.key} description`);

    const ids = new Set();
    (tour.steps || []).forEach((step, i) => {
      const at = where(step, i);
      if (!step.id) problems.push(`${at}: no id (progress and resumeFrom need one)`);
      else if (ids.has(step.id)) problems.push(`${at}: id used twice`);
      ids.add(step.id);
      text(step.title, `${at} title`);
      text(step.body, `${at} body`);
      text(step.demo?.nextLabel, `${at} demo.nextLabel`);
      if (routes && typeof step.route === 'string' && !routes.some((r) => routeMatches(r, step.route))) {
        problems.push(`${at}: no route matches "${step.route}"`);
      }
    });

    (tour.steps || []).forEach((step, i) => {
      if (step.resumeFrom && !ids.has(step.resumeFrom)) {
        problems.push(`${where(step, i)}: resumeFrom "${step.resumeFrom}" is not a step of this tour`);
      }
    });
  });
  return problems;
}
