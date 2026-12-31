// The keep-or-delete screen for what a tour created: demo records default to
// Delete, hands-on ones and anything edited since default to Keep, and the
// choices are what gets sent.
import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  render, screen, fireEvent, waitFor, cleanup,
} from '@testing-library/react';
import { TourRecordsReview } from './TourRecordsReview';

afterEach(cleanup);

const runs = [
  {
    run_id: 'run-demo01',
    tour_key: 'goals',
    mode: 'demo',
    records: [
      { id: 1, type_label: 'Goal', label: 'Grow revenue', exists: true, changed_since: false },
      { id: 2, type_label: 'Goal', label: 'Edited since', exists: true, changed_since: true },
    ],
  },
  {
    run_id: 'run-hands1',
    tour_key: 'goals',
    mode: 'hands_on',
    records: [{ id: 3, type_label: 'Goal', label: 'My real goal', exists: true, changed_since: false }],
  },
  {
    run_id: 'run-demo02',
    tour_key: 'goals',
    mode: 'demo',
    records: [
      {
        id: 5, kind: 'updated', type_label: 'Setting', label: 'Reminders', exists: true, changed_since: false,
        changes: [{ field: 'Status', before: 'off', now: 'on' }],
      },
      {
        id: 6, kind: 'updated', type_label: 'Setting', label: 'Digest', exists: true, changed_since: true,
        changes: [{ field: 'Frequency', before: 'weekly', now: 'daily' }],
      },
    ],
  },
];

function fakeApi(result = { deleted: [], kept: 0, failed: [] }) {
  return {
    list: vi.fn().mockResolvedValue({ runs }),
    resolve: vi.fn().mockResolvedValue(result),
  };
}

const choiceOf = (name) => screen.getByLabelText(new RegExp(name)).value;

describe('TourRecordsReview', () => {
  it('defaults demo records to delete, the rest to keep, and sends the choices', async () => {
    const api = fakeApi({ deleted: [1, 3], kept: 1, failed: [] });
    const onClose = vi.fn();
    render(<TourRecordsReview api={api} onClose={onClose} />);

    await screen.findByText('Grow revenue');
    expect(choiceOf('Grow revenue')).toBe('delete');
    expect(choiceOf('Edited since')).toBe('keep');
    expect(choiceOf('My real goal')).toBe('keep');

    fireEvent.change(screen.getByLabelText(/My real goal/), { target: { value: 'delete' } });
    fireEvent.click(document.querySelector('[data-tour-records-apply]'));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.resolve).toHaveBeenCalledWith({ remove: [1, 3], revert: [5], keep: [2, 6], confirmed: [] });
  });

  it('offers to put back what a demo changed, says what changed, and never offers a delete for it', async () => {
    const api = fakeApi();
    render(<TourRecordsReview api={api} onClose={vi.fn()} />);

    await screen.findByText('Reminders');
    expect(screen.getByText('Status: off → on')).toBeTruthy();
    expect(choiceOf('Reminders')).toBe('revert');
    expect(choiceOf('Digest')).toBe('keep'); // edited since the tour
    expect(screen.getByLabelText('Keep or put back the change to Reminders')).toBeTruthy();
    const options = [...screen.getByLabelText(/Reminders/).options].map((o) => o.value);
    expect(options).toEqual(['keep', 'revert']);

    // Undo all acts at once: created records deleted, changed ones put back,
    // and the two flagged "changed since the tour" confirmed as chosen.
    fireEvent.click(screen.getByText('Undo all'));
    await waitFor(() => expect(api.resolve).toHaveBeenCalledWith({
      remove: [1, 2, 3], revert: [5, 6], keep: [], confirmed: [2, 6],
    }));
    expect(api.resolve).toHaveBeenCalledTimes(1);
  });

  it('keeps everything at once with Keep all', async () => {
    const api = fakeApi();
    const onClose = vi.fn();
    render(<TourRecordsReview api={api} onClose={onClose} />);

    await screen.findByText('Grow revenue');
    fireEvent.click(screen.getByText('Keep all'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.resolve).toHaveBeenCalledWith({ remove: [], revert: [], keep: [1, 2, 3, 5, 6], confirmed: [] });
  });

  it('closes by itself when the tour created nothing', async () => {
    const api = { list: vi.fn().mockResolvedValue({ runs: [] }), resolve: vi.fn() };
    const onClose = vi.fn();
    render(<TourRecordsReview runId="run-none01" api={api} onClose={onClose} />);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.list).toHaveBeenCalledWith('run-none01');
  });

  it('stays open and shows why when a delete is refused', async () => {
    const api = fakeApi({ deleted: [], kept: 2, failed: [{ id: 1, error: 'In use elsewhere' }] });
    const onClose = vi.fn();
    render(<TourRecordsReview api={api} onClose={onClose} />);

    await screen.findByText('Grow revenue');
    fireEvent.click(document.querySelector('[data-tour-records-apply]'));

    await screen.findByText('In use elsewhere');
    expect(onClose).not.toHaveBeenCalled();
  });
});
