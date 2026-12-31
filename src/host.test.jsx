import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { configureTourHost, resetTourHost } from './host';
import { TourProvider, useTours } from './TourContext';
import { HelpMenu } from './HelpMenu';

// The tours reach the app around them only through host.js. These prove both
// halves: no file reaches outside src/ or into a package beyond React and
// React Router, and a configured host is the one a running tour uses.

const DIR = path.dirname(new URL(import.meta.url).pathname);

describe('tour host', () => {
  afterEach(() => { cleanup(); resetTourHost(); });

  it('imports nothing from outside src/ but React and React Router', () => {
    const files = fs.readdirSync(DIR).filter((f) => /\.(js|jsx)$/.test(f) && !/\.test\./.test(f));
    const outside = files.flatMap((f) => {
      const src = fs.readFileSync(path.join(DIR, f), 'utf8');
      return [...src.matchAll(/from '([^']+)'/g)]
        .map((m) => m[1])
        .filter((spec) => !/^\.\/[\w.-]+$/.test(spec) && !/^(react|react-dom|react-router-dom)$/.test(spec))
        .map((spec) => `${f}: ${spec}`);
    });
    expect(outside).toEqual([]);
  });

  it('runs a tour through a configured host: its wording, its user, its tours, its search', async () => {
    const loadTours = vi.fn(async () => [{
      key: 'hosted',
      title: 'Hosted tour',
      steps: [{ id: 'one', title: 'From the host' }, { id: 'two', title: 'Second' }],
    }]);
    const searchHelp = vi.fn(async () => [{ title: 'An article', path: '/help/a' }]);
    configureTourHost({
      useTerm: () => (key) => `«${key.split('.').pop()}»`,
      useIdentity: () => ({ userId: 7, containerId: 3 }),
      isHostTerm: () => false,
      loadTours,
      searchHelp,
      loadSetting: async () => ({}),
      saveSetting: async () => {},
    });

    function Start() {
      const { start } = useTours();
      return <button type="button" onClick={() => start('hosted', { mode: 'demo' })}>go</button>;
    }
    render(
      <MemoryRouter>
        <TourProvider demoAdvance={0}>
          <Start />
          <HelpMenu docs />
        </TourProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(loadTours).toHaveBeenCalled()); // signed in as the host says
    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(document.querySelector('[data-tour-ui]')?.textContent).toContain('From the host'));
    // The card's own wording came from the host's t().
    expect(document.querySelector('[data-tour-ui]').textContent).toMatch(/«[a-z_]+»/);

    // The help menu searches through the host.
    fireEvent.click(screen.getByRole('button', { name: '«button»' }));
    fireEvent.change(document.querySelector('input'), { target: { value: 'article' } });
    await waitFor(() => expect(searchHelp).toHaveBeenCalledWith('article'));
  });
  it('works with no configuration: English wording, the browser for progress, its own widgets', async () => {
    function Start() {
      const { start } = useTours();
      return <button type="button" onClick={() => start('plain', { mode: 'hands_on' })}>go</button>;
    }
    render(
      <MemoryRouter>
        <TourProvider tours={[{ key: 'plain', title: 'Plain', steps: [{ id: 'one', title: 'Only step' }] }]} advanceDelay={0}>
          <Start />
          <HelpMenu />
        </TourProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(document.querySelector('[data-tour-ui]')?.textContent).toContain('Only step'));
    expect(document.querySelector('[data-tour-ui]').textContent).toContain('Finish');
    expect(window.localStorage.getItem('handrails_tours')).toContain('plain');

    // The help menu opens in the built-in dropdown, with no article search.
    fireEvent.click(screen.getByRole('button', { name: 'Help' }));
    expect(document.querySelector('[data-help-menu]')).toBeTruthy();
    expect(document.querySelector('.hr-dropdown-panel')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'plain' } });
    await new Promise((r) => { setTimeout(r, 300); });
    expect(screen.queryByText('Help articles')).toBeNull();
    expect(document.querySelectorAll('[data-help-menu-tour]').length).toBe(1);
  });

  it("keeps an app's own storage names and header when it sets them", async () => {
    configureTourHost({ storagePrefix: 'myapp', header: 'X-My-Tour' });
    const { tourHeader } = await import('./requests');
    expect(tourHeader()).toBe('X-My-Tour');
    function Start() {
      const { start } = useTours();
      return <button type="button" onClick={() => start('plain', { mode: 'hands_on' })}>go</button>;
    }
    render(
      <MemoryRouter>
        <TourProvider tours={[{ key: 'plain', title: 'Plain', steps: [{ id: 'one', title: 'Only step' }] }]} advanceDelay={0}>
          <Start />
        </TourProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(window.localStorage.getItem('myapp_tours')).toContain('plain'));
  });
});
