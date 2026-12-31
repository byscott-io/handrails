// Progress kept on two devices: the newer copy of each tour wins, so a tour
// continued elsewhere is not pulled back by an older copy in this browser.
import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { render, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TourProvider, useTours } from './TourContext';
import { merge } from './progress';

afterEach(cleanup);

const tour = { key: 'goals', title: 'Goals', steps: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }, { id: 'f' }] };

describe('tour progress', () => {
  it('merge keeps the newer entry per tour', () => {
    const old = { goals: { stepIndex: 1, updatedAt: '2026-12-01T00:00:00Z' }, other: { stepIndex: 3, updatedAt: '2026-12-05T00:00:00Z' } };
    const fresh = { goals: { stepIndex: 4, updatedAt: '2026-12-02T00:00:00Z' }, other: { stepIndex: 0, updatedAt: '2026-11-01T00:00:00Z' } };
    expect(merge(old, fresh)).toEqual({ goals: fresh.goals, other: old.other });
  });

  it('shows the newer server copy over an older local one', async () => {
    const local = { goals: { status: 'paused', stepIndex: 1, updatedAt: '2026-12-01T00:00:00Z' } };
    const server = { goals: { status: 'paused', stepIndex: 4, updatedAt: '2026-12-02T00:00:00Z' } };
    const store = { loadLocal: () => local, load: async () => merge(local, server), save: async () => {} };
    let seen;
    function Probe() {
      seen = useTours().progressFor('goals');
      return null;
    }
    render(
      <MemoryRouter>
        <TourProvider handsOn tours={[tour]} store={store} userId={7}><Probe /></TourProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(seen?.stepIndex).toBe(4));
  });

  it('asks the server nothing while signed out', async () => {
    const store = { loadLocal: () => ({}), load: vi.fn().mockResolvedValue({}), save: vi.fn() };
    render(
      <MemoryRouter>
        <TourProvider handsOn tours={[tour]} store={store}><div /></TourProvider>
      </MemoryRouter>,
    );
    await new Promise((r) => { setTimeout(r, 50); });
    expect(store.load).not.toHaveBeenCalled();
  });
});
