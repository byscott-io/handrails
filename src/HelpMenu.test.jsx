// The "?" help menu: one search box over tours and help articles, and the
// tour menu when nothing is typed.
import React from 'react';
import {
  describe, it, expect, vi, afterEach, beforeEach,
} from 'vitest';
import {
  render, screen, fireEvent, waitFor, cleanup, within,
} from '@testing-library/react';
import { configureTourHost, resetTourHost } from './host';
import { HelpMenu } from './HelpMenu';
import { useOptionalTours } from './TourContext';

vi.mock('./TourContext', () => ({ useOptionalTours: vi.fn() }));

const actions = { resume: vi.fn(), restart: vi.fn(), start: vi.fn() };
const tours = [
  {
    key: 'file_issue', title: 'File an issue', description: 'Report a bug', modes: ['hands_on', 'demo'],
    stepCount: 6, progress: null, resumable: false,
  },
  {
    key: 'projects', title: 'Projects', description: 'Group issues', modes: ['hands_on', 'demo'],
    stepCount: 4, progress: { status: 'paused', stepIndex: 1, updatedAt: '2026-12-29T10:00:00Z' }, resumable: true,
  },
];

const searchHelp = vi.fn();

beforeEach(() => {
  useOptionalTours.mockReturnValue({ tours, ...actions });
  searchHelp.mockResolvedValue([{ path: 'issues/filing', name: 'Filing issues', snippet: 'how to file an issue', href: '/help/issues/filing' }]);
  configureTourHost({ searchHelp });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); resetTourHost(); });

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Help' }));
const rows = () => [...document.querySelectorAll('[data-help-menu-tour]')].map((x) => x.dataset.helpMenuTour);

describe('HelpMenu', () => {
  it('opens on the tour menu, a paused tour first with Continue, and the search box focused', () => {
    render(<HelpMenu />);
    open();

    expect(rows()).toEqual(['projects', 'file_issue']);
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
    fireEvent.click(within(document.querySelector('[data-help-menu-tour="projects"]')).getByText('Continue'));
    expect(actions.resume).toHaveBeenCalledWith('projects');
    // Starting a tour closes the menu.
    expect(document.querySelector('[data-help-menu]')).toBeNull();
  });

  it('starts or restarts in the mode asked for', () => {
    render(<HelpMenu />);
    open();
    fireEvent.click(within(document.querySelector('[data-help-menu-tour="file_issue"]')).getByText('Watch'));
    expect(actions.start).toHaveBeenCalledWith('file_issue', { mode: 'demo' });

    open();
    fireEvent.click(within(document.querySelector('[data-help-menu-tour="projects"]')).getByText('Try it'));
    expect(actions.restart).toHaveBeenCalledWith('projects', { mode: 'hands_on' });
  });

  it('searches tours and help articles together', async () => {
    render(<HelpMenu />);
    open();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'file' } });

    expect(rows()).toEqual(['file_issue']);
    const doc = await screen.findByText('Filing issues');
    expect(doc.closest('a').getAttribute('href')).toBe('/help/issues/filing');
    expect(searchHelp).toHaveBeenCalledWith('file');
  });

  it('says so when nothing matches', async () => {
    searchHelp.mockResolvedValue([]);
    render(<HelpMenu />);
    open();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zebra' } });

    expect(await screen.findByText('Nothing matches "zebra".')).toBeTruthy();
    expect(rows()).toEqual([]);
  });

  it('searches only tours when docs are off, and works without a TourProvider', async () => {
    render(<HelpMenu docs={false} />);
    open();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'proj' } });
    expect(rows()).toEqual(['projects']);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zebra' } });
    expect(screen.getByText('Nothing matches "zebra".')).toBeTruthy();
    expect(searchHelp).not.toHaveBeenCalled();

    cleanup();
    useOptionalTours.mockReturnValue(null);
    render(<HelpMenu />);
    open();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'filing' } });
    await waitFor(() => expect(screen.getByText('Filing issues')).toBeTruthy());
    expect(rows()).toEqual([]);
  });
});
