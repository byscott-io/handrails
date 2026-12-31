import { describe, it, expect, vi } from 'vitest';
import {
  installRequestHooks, setActiveRun, onRequestFinished, tourHeader,
} from './requests';

describe('tour request tagging', () => {
  it('tags same-origin fetches only while a run is active, and reports them', async () => {
    const seen = [];
    const fake = vi.fn(async () => ({ status: 201 }));
    window.fetch = fake;
    installRequestHooks(window);
    const stop = onRequestFinished((r) => seen.push(r));

    await window.fetch('/api/goals', { method: 'POST' });
    expect(fake.mock.calls[0][1].headers).toBeUndefined();

    setActiveRun({ runId: 'r1', mode: 'demo', tourKey: 'goals' });
    await window.fetch('/api/goals', { method: 'POST' });
    const headers = fake.mock.calls[1][1].headers;
    expect(headers.get(tourHeader())).toBe('r1; mode=demo; tour=goals');

    await window.fetch('https://elsewhere.example.com/x');
    expect(fake.mock.calls[2][1]?.headers).toBeUndefined();

    expect(seen).toContainEqual({ method: 'POST', path: '/api/goals', status: 201 });

    // A write's JSON response is kept (saveFrom reads the new id); a GET's never is.
    const json = (body) => ({
      status: 201,
      headers: { get: () => 'application/json; charset=utf-8' },
      clone: () => ({ json: async () => body }),
    });
    fake.mockImplementation(async () => json({ goal: { id: 42 } }));
    await window.fetch('/api/goals', { method: 'POST' });
    await window.fetch('/api/goals');
    await new Promise((r) => { setTimeout(r, 0); });
    expect(seen).toContainEqual({ method: 'POST', path: '/api/goals', status: 201, body: { goal: { id: 42 } } });
    expect(seen.filter((x) => x.method === 'GET').every((x) => x.body === undefined)).toBe(true);
    setActiveRun(null);
    stop();
  });
});
