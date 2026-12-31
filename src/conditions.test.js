import { describe, it, expect, beforeEach } from 'vitest';
import {
  evaluate, manualOnly, matchedRequest, varsFromResponse,
} from './conditions';
import { defaultDoneWhen, performsOnNext, isFill } from './actions';

function state(extra = {}) {
  return {
    events: [], requests: [], committed: false, targets: [], pathname: '/', ctx: { vars: {} }, ...extra,
  };
}

describe('step done conditions', () => {
  let input;
  beforeEach(() => {
    document.body.innerHTML = '<input id="i" /><button id="b">Go</button><ul></ul>';
    input = document.getElementById('i');
  });

  it('value filled waits for commit when asked', () => {
    const cond = { value: 'filled', commit: 'blur' };
    expect(evaluate(cond, state({ targets: [input] }))).toBe(false);
    input.value = 'Grow';
    expect(evaluate(cond, state({ targets: [input] }))).toBe(false);
    expect(evaluate(cond, state({ targets: [input], committed: true }))).toBe(true);
    expect(evaluate({ value: 'filled' }, state({ targets: [input] }))).toBe(true);
  });

  it('value can be exact, a regex, a {{var}} or a function', () => {
    input.value = 'Grow revenue';
    const s = state({ targets: [input], ctx: { vars: { g: 'Grow revenue' } } });
    expect(evaluate({ value: 'Grow revenue' }, s)).toBe(true);
    expect(evaluate({ value: /revenue/ }, s)).toBe(true);
    expect(evaluate({ value: '{{g}}' }, s)).toBe(true);
    expect(evaluate({ value: (v) => v.length > 20 }, s)).toBe(false);
  });

  it('events count only on the target', () => {
    const b = document.getElementById('b');
    expect(evaluate({ event: 'click' }, state({ targets: [b], events: [{ type: 'click', el: input }] }))).toBe(false);
    expect(evaluate({ event: 'click' }, state({ targets: [b], events: [{ type: 'click', el: b }] }))).toBe(true);
  });

  it('route, appears, disappears and request', () => {
    expect(evaluate({ route: '/goals' }, state({ pathname: '/goals/' }))).toBe(true);
    expect(evaluate({ route: /^\/goals\/\d+$/ }, state({ pathname: '/goals/4' }))).toBe(true);
    expect(evaluate({ appears: { css: 'li' } }, state())).toBe(false);
    document.querySelector('ul').innerHTML = '<li>x</li>';
    expect(evaluate({ appears: { css: 'li' } }, state())).toBe(true);
    expect(evaluate({ disappears: { css: 'li' } }, state())).toBe(false);
    const reqs = [{ method: 'POST', path: '/api/goals', status: 201 }];
    expect(evaluate({ request: { method: 'post', path: '/api/goals' } }, state({ requests: reqs }))).toBe(true);
    expect(evaluate({ request: { method: 'POST', path: '/api/goals' } }, state({ requests: [{ ...reqs[0], status: 422 }] }))).toBe(false);
  });

  it('combines with all, any and arrays; next is manual only', () => {
    const s = state({ pathname: '/a' });
    expect(evaluate([{ route: '/a' }, { route: '/b' }], s)).toBe(false);
    expect(evaluate({ any: [{ route: '/a' }, { route: '/b' }] }, s)).toBe(true);
    expect(evaluate({ all: [{ route: '/a' }, () => true] }, s)).toBe(true);
    expect(evaluate('next', s)).toBe(false);
    expect(manualOnly('next')).toBe(true);
  });

  it('picks a sensible default per action', () => {
    // A field is done when the person presses Next, never by typing or picking.
    expect(defaultDoneWhen({ type: 'type' })).toBe('next');
    expect(defaultDoneWhen({ type: 'select' })).toBe('next');
    expect(defaultDoneWhen({ type: 'toggle' })).toBe('next');
    expect(isFill({ type: 'select' })).toBe(true);
    expect(isFill({ type: 'click' })).toBe(false);
    expect(defaultDoneWhen({ type: 'click' })).toEqual({ event: 'click' });
    expect(defaultDoneWhen(undefined)).toBe('next');
    expect(performsOnNext({ type: 'click' })).toBe(true);
    expect(performsOnNext({ type: 'type' })).toBe(false);
    expect(performsOnNext({ type: 'click', onNext: false })).toBe(false);
  });
});

describe('values from the response a step waited for (saveFrom)', () => {
  const reqs = [
    { method: 'POST', path: '/api/issues', status: 422, body: { errors: ['Title'] } },
    { method: 'POST', path: '/api/issues', status: 201, body: { issue: { id: 7, title: 'First' } } },
    { method: 'GET', path: '/api/issues', status: 200 },
    { method: 'POST', path: '/api/issues', status: 201, body: { issue: { id: 9, title: 'Second' } } },
  ];
  const cond = { request: { method: 'POST', path: '/api/issues' } };

  it('takes the latest successful match, also inside all/any', () => {
    expect(matchedRequest(cond, reqs, {}).body.issue.id).toBe(9);
    expect(matchedRequest({ all: [{ route: '/x' }, cond] }, reqs, {}).body.issue.id).toBe(9);
    expect(matchedRequest({ request: { method: 'DELETE' } }, reqs, {})).toBeNull();
    expect(matchedRequest('next', reqs, {})).toBeNull();
  });

  it('reads a dotted path or a function, and leaves out what is missing', () => {
    const body = { issue: { id: 9, title: 'Second' } };
    expect(varsFromResponse({ issueId: 'issue.id', t: (b) => b.issue.title, gone: 'issue.nope.x' }, body))
      .toEqual({ issueId: 9, t: 'Second' });
    expect(varsFromResponse({ issueId: 'issue.id' }, undefined)).toEqual({});
  });
});
