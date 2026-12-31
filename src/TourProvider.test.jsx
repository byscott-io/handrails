// A whole tour against a small app: navigation, a modal, a typed value, a Save
// that adds a row, and a final step that finds that row by what was typed.
// Run as hands-on (the test acts as the person) and as a demo (the tour acts).
import React, { useState } from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  render, screen, fireEvent, waitFor, act, cleanup,
} from '@testing-library/react';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';
import { TourProvider, useTours } from './TourContext';
import { TourMenu } from './TourMenu';
import { configureTourHost, resetTourHost } from './host';

function GoalsPage() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [goals, setGoals] = useState(['Existing goal']);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>Add goal</button>
      <ul>
        {goals.map((g) => <li key={g} data-tour="goal-row">{g}</li>)}
      </ul>
      {open && (
        <div role="dialog">
          <label htmlFor="goal-name">Goal name</label>
          <input id="goal-name" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" onClick={() => { setGoals((x) => [...x, name]); setOpen(false); setName(''); }}>Save</button>
        </div>
      )}
    </div>
  );
}

const tour = {
  key: 'goals',
  title: 'Your first goal',
  steps: [
    { id: 'intro', title: 'Welcome', body: 'Let us add a goal' },
    { id: 'open', route: '/goals', target: { role: 'button', name: 'Add goal' }, action: { type: 'click' }, title: 'Open it' },
    {
      id: 'name', target: { label: 'Goal name' }, action: { type: 'type', value: 'Grow revenue' }, saveAs: 'goalName', title: 'Name it', resumeFrom: 'open',
    },
    {
      id: 'save', target: { role: 'button', name: 'Save' }, action: { type: 'click' }, doneWhen: { appears: { tour: 'goal-row', hasText: '{{goalName}}' } }, title: 'Save it',
    },
    { id: 'done', target: { tour: 'goal-row', hasText: '{{goalName}}' }, title: 'There it is' },
  ],
};

function Controls() {
  const { start, pause, resume, restart, next, active } = useTours();
  return (
    <div>
      <button type="button" onClick={() => start('goals', { mode: 'hands_on' })}>start-hands</button>
      <button type="button" onClick={() => start('goals', { mode: 'demo' })}>start-demo</button>
      <button type="button" onClick={() => pause()}>do-pause</button>
      <button type="button" onClick={() => resume('goals')}>do-resume</button>
      <button type="button" onClick={() => restart('goals')}>do-restart</button>
      <button type="button" onClick={() => next()}>do-next</button>
      <span data-testid="at">{active ? `${active.stepIndex}:${active.mode}:${active.runId}` : 'none'}</span>
    </div>
  );
}

function memoryStore() {
  let data = {};
  return {
    loadLocal: () => data,
    load: async () => data,
    save: vi.fn(async (all) => { data = all; }),
    peek: () => data,
  };
}

function setup(store = memoryStore(), props = {}) {
  render(
    <MemoryRouter initialEntries={['/']}>
      <TourProvider handsOn tours={[tour]} store={store} speed={0} advanceDelay={0} demoDelay={0} waitTimeout={2000} {...props}>
        <Link to="/">home</Link>
        <Controls />
        <Routes>
          <Route path="/" element={<p>Home</p>} />
          <Route path="/goals" element={<GoalsPage />} />
        </Routes>
        <TourMenu />
      </TourProvider>
    </MemoryRouter>,
  );
  return store;
}

const card = () => document.querySelector('[data-tour-ui]');
const at = () => screen.getByTestId('at').textContent;
const titleIs = async (text, timeout = 1000) => waitFor(() => expect(card()?.textContent).toContain(text), { timeout });
const press = (label) => fireEvent.click([...card().querySelectorAll('button')].find((b) => b.textContent === label));

afterEach(() => { cleanup(); window.localStorage.clear(); });

describe('TourProvider', () => {
  it('the ring fades as a step moves on, and a step with nothing to light shows none', async () => {
    const lit = {
      key: 'goals',
      title: 'Lit',
      steps: [
        { id: 'a', route: '/goals', target: { role: 'button', name: 'Add goal' }, title: 'Lit step' },
        { id: 'b', title: 'Nothing to light' },
        { id: 'c', title: 'Last' },
      ],
    };
    setup(memoryStore(), { tours: [lit], demoAdvance: 0 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Lit step');
    await waitFor(() => expect(document.querySelectorAll('[data-tour-ring]')).toHaveLength(1));
    expect(document.querySelector('[data-tour-ring]').hasAttribute('data-tour-leaving')).toBe(false);
    press('Next');
    await titleIs('Nothing to light');
    await waitFor(() => expect(document.querySelectorAll('[data-tour-ring]')).toHaveLength(0));
  });

  it('the ring fades on a plain step too, Back finds it solid again, and a double Next moves one step', async () => {
    const lit = {
      key: 'goals',
      title: 'Lit',
      steps: [
        { id: 'a', route: '/goals', target: { role: 'button', name: 'Add goal' }, title: 'First lit' },
        { id: 'b', target: { role: 'button', name: 'Add goal' }, title: 'Second lit' },
        { id: 'c', title: 'Third' },
        { id: 'd', title: 'Last' },
      ],
    };
    setup(memoryStore(), { tours: [lit], demoAdvance: 0 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('First lit');
    const ring = () => document.querySelector('[data-tour-ring]');
    await waitFor(() => expect(ring()).toBeTruthy());
    press('Next'); // a plain step: the fade shows before it moves on
    expect(ring().getAttribute('data-tour-leaving')).toBe('true');
    expect(card().textContent).toContain('First lit');
    await titleIs('Second lit');
    await waitFor(() => expect(ring()).toBeTruthy());
    press('Back');
    await titleIs('First lit');
    await waitFor(() => expect(ring()).toBeTruthy());
    expect(ring().hasAttribute('data-tour-leaving')).toBe(false); // solid, not fading

    press('Next');
    press('Next'); // pressed again while it fades
    await titleIs('Second lit');
    await new Promise((r) => { setTimeout(r, 400); });
    expect(card().textContent).toContain('Second lit'); // one step, not two
  });

  it('pressing Next marks the ring as leaving before the next step draws', async () => {
    setup(memoryStore(), { demoAdvance: 0 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    await waitFor(() => expect(document.querySelectorAll('[data-tour-ring]')).toHaveLength(1));
    press('Next'); // a click step: Next clicks Add goal, then the step moves on
    expect(document.querySelector('[data-tour-ring]').getAttribute('data-tour-leaving')).toBe('true');
  });

  it('demo: pause beside Next holds the countdown across steps, and play moves on again', async () => {
    setup(memoryStore(), { demoAdvance: 0.4 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    const hold = () => card().querySelector('[data-tour-hold]');
    await waitFor(() => expect(hold().getAttribute('data-tour-hold')).toBe('running'));
    fireEvent.click(hold());
    expect(hold().getAttribute('data-tour-hold')).toBe('held');
    expect(card().querySelector('[data-tour-countdown-fill]').getAttribute('data-tour-held')).toBe('true');
    await new Promise((r) => { setTimeout(r, 700); });
    expect(card().textContent).toContain('Welcome'); // held: did not move on

    press('Next'); // Next still works by hand
    await titleIs('Open it');
    await new Promise((r) => { setTimeout(r, 700); });
    expect(card().textContent).toContain('Open it'); // still held on the next step
    expect(hold().getAttribute('data-tour-hold')).toBe('held');

    fireEvent.click(hold()); // play
    await waitFor(() => expect(card().textContent).toContain('Name it'), { timeout: 3000 });
  });

  it('demo: pause also pauses a recording, and play resumes it', async () => {
    const made = [];
    class FakeAudio extends EventTarget {
      constructor(src) { super(); this.src = src; this.duration = 4; this.currentTime = 1; this.paused = true; this.plays = 0; made.push(this); }

      play() { this.paused = false; this.plays += 1; setTimeout(() => this.dispatchEvent(new Event('playing')), 0); return Promise.resolve(); }

      pause() { this.paused = true; }
    }
    vi.stubGlobal('Audio', FakeAudio);
    try {
      const narrated = { ...tour, steps: tour.steps.map((st, i) => (i === 0 ? { ...st, narrationUrl: 'https://audio/intro.mp3' } : st)) };
      setup(memoryStore(), { tours: [narrated], demoAdvance: 0 });
      fireEvent.click(screen.getByText('start-demo'));
      await titleIs('Welcome');
      await waitFor(() => expect(card().querySelector('[data-tour-hold]')).toBeTruthy());
      fireEvent.click(card().querySelector('[data-tour-hold]'));
      expect(made[0].paused).toBe(true);
      await waitFor(() => expect(card().querySelector('[data-tour-countdown-fill]').getAttribute('data-tour-held')).toBe('true'));
      fireEvent.click(card().querySelector('[data-tour-hold]')); // play resumes the recording
      await waitFor(() => expect(made[0].plays).toBe(2));
      expect(made[0].paused).toBe(false);
      fireEvent.click(card().querySelector('[data-tour-hold]')); // and hold again
      expect(made[0].paused).toBe(true);
      made[0].dispatchEvent(new Event('ended')); // even if it ends, held waits
      await new Promise((r) => { setTimeout(r, 1300); });
      expect(card().textContent).toContain('Welcome');
      fireEvent.click(card().querySelector('[data-tour-hold]'));
      await titleIs('Open it', 3000); // play: the pause after the recording, then on
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('demo: a click marked onNext: false (a tab) happens as the step opens, and the step waits to be read', async () => {
    const tab = {
      ...tour,
      steps: [
        tour.steps[0],
        {
          id: 'open', route: '/goals', target: { role: 'button', name: 'Add goal' }, action: { type: 'click', onNext: false }, doneWhen: { appears: { label: 'Goal name' } }, title: 'Open it',
        },
        ...tour.steps.slice(2),
      ],
    };
    setup(memoryStore(), { tours: [tab], demoAdvance: 0 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    // Clicked by the demo itself, before anyone presses Next...
    await waitFor(() => expect(screen.getByLabelText('Goal name')).toBeTruthy());
    // ...and the step stays up to be read, though its doneWhen is met.
    await new Promise((r) => { setTimeout(r, 300); });
    expect(card().textContent).toContain('Open it');
    press('Next');
    await titleIs('Name it');
  });

  it('demo: after a click marked onNext: false, the countdown still runs and moves on', async () => {
    const tab = {
      ...tour,
      steps: [
        tour.steps[0],
        {
          id: 'open', route: '/goals', target: { role: 'button', name: 'Add goal' }, action: { type: 'click', onNext: false }, doneWhen: { appears: { label: 'Goal name' } }, title: 'Open it',
        },
        ...tour.steps.slice(2),
      ],
    };
    setup(memoryStore(), { tours: [tab], demoAdvance: 0.3 });
    fireEvent.click(screen.getByText('start-demo'));
    const slow = { timeout: 4000 };
    await waitFor(() => expect(card()?.textContent).toContain('Open it'), slow);
    await waitFor(() => expect(screen.getByLabelText('Goal name')).toBeTruthy(), slow);
    // Nobody presses anything: the countdown moves it on.
    await waitFor(() => expect(card()?.textContent).toContain('Name it'), slow);
  });

  it('demo: a tab-like click (onNext: false) that only changes the route still gets its countdown', async () => {
    const tabby = {
      key: 'goals',
      title: 'Tabs',
      steps: [
        { id: 'a', title: 'First' },
        {
          id: 'tab', route: '/goals', routeMatch: '/*', target: { role: 'link', name: 'home' }, action: { type: 'click', onNext: false }, title: 'The tab',
        },
        { id: 'c', title: 'After the tab' },
        { id: 'd', title: 'Last' },
      ],
    };
    setup(memoryStore(), { tours: [tabby], demoAdvance: 0.3 });
    fireEvent.click(screen.getByText('start-demo'));
    const slow = { timeout: 4000 };
    await waitFor(() => expect(card()?.textContent).toContain('The tab'), slow);
    await waitFor(() => expect(screen.getByText('Home')).toBeTruthy(), slow); // clicked: on / now
    await waitFor(() => expect(card().querySelector('[data-tour-primary]').getAttribute('data-tour-countdown')).toBe('0.3'), slow);
    await waitFor(() => expect(card()?.textContent).toContain('After the tab'), slow);
  });

  it('demo defaults: Next counts down 5s', async () => {
    setup(memoryStore(), { demoAdvance: undefined });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    await waitFor(() => expect(card().querySelector('[data-tour-primary]').getAttribute('data-tour-countdown')).toBe('5'));
    // No dimming by default: the ring marks the element.
    expect(document.querySelector('[data-tour-scrim]').getAttribute('data-tour-scrim')).toBe('clear');
  });

  it('demo: dims briefly as each step opens, then clears the page; hands-on stays dim', async () => {
    setup(memoryStore(), { demoDim: 0.05, demoAdvance: 0 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    const scrim = () => document.querySelector('[data-tour-scrim]');
    expect(scrim().getAttribute('data-tour-scrim')).toBe('dim');
    await waitFor(() => expect(scrim().getAttribute('data-tour-scrim')).toBe('clear'));
    expect(scrim().style.opacity).toBe('0');
    press('Next');
    await titleIs('Open it');
    expect(scrim().getAttribute('data-tour-scrim')).toBe('dim'); // dims again for the new step
    await waitFor(() => expect(scrim().getAttribute('data-tour-scrim')).toBe('clear'));

    cleanup();
    setup(memoryStore(), { demoDim: 0.05 });
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Welcome');
    await new Promise((r) => { setTimeout(r, 120); });
    expect(scrim().getAttribute('data-tour-scrim')).toBe('dim');
  });

  it('the card can be dragged out of the way, stays there for later steps, and double-click puts it back', async () => {
    setup(memoryStore(), { demoAdvance: 0 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    const handle = () => card().querySelector('[data-tour-drag]');
    fireEvent.pointerDown(handle(), { clientX: 100, clientY: 100, button: 0 });
    fireEvent.pointerMove(handle(), { clientX: 140, clientY: 160 });
    fireEvent.pointerUp(handle(), { clientX: 140, clientY: 160 });
    await waitFor(() => expect(card().getAttribute('data-tour-pinned')).toBe('true'));
    const where = { top: card().style.top, left: card().style.left };

    press('Next');
    await titleIs('Open it');
    expect(card().getAttribute('data-tour-pinned')).toBe('true');
    expect({ top: card().style.top, left: card().style.left }).toEqual(where);

    fireEvent.doubleClick(handle());
    await waitFor(() => expect(card().hasAttribute('data-tour-pinned')).toBe(false));
  });

  it('offers only demos unless hands-on is turned on; a hands-on start plays as a demo', async () => {
    setup(memoryStore(), { handsOn: undefined }); // the default
    const menu = document.querySelector('[data-tour-menu-item="goals"]');
    expect(menu.textContent).not.toContain('Try it yourself');
    expect(menu.textContent).toContain('Watch');
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Welcome');
    expect(at()).toMatch(/:demo:/);
  });

  it('with hands-on off, a hands-on-only tour is neither listed nor started as a demo', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setup(memoryStore(), { handsOn: undefined, tours: [{ ...tour, modes: ['hands_on'] }] });
    expect(document.querySelector('[data-tour-menu-item="goals"]')).toBeNull();
    fireEvent.click(screen.getByText('start-hands'));
    fireEvent.click(screen.getByText('start-demo'));
    await new Promise((r) => { setTimeout(r, 50); });
    expect(card()).toBeNull();
    expect(at()).toBe('none');
    expect(warn).toHaveBeenCalledWith('[tours] "goals" is hands-on only, and hands-on is off');
    warn.mockRestore();
  });

  it('demo narration: plays each step recording, moves on when it ends, and can be turned off', async () => {
    const made = [];
    class FakeAudio extends EventTarget {
      constructor(src) { super(); this.src = src; this.duration = 4; this.currentTime = 0; made.push(this); }

      play() { setTimeout(() => this.dispatchEvent(new Event('playing')), 0); return Promise.resolve(); }

      pause() { this.paused = true; }
    }
    vi.stubGlobal('Audio', FakeAudio);
    try {
      const narrated = { ...tour, steps: tour.steps.map((st, i) => (i < 2 ? { ...st, narrationUrl: `https://audio/${st.id}.mp3` } : st)) };
      setup(memoryStore(), { tours: [narrated], demoAdvance: 0 });
      fireEvent.click(screen.getByText('start-demo'));
      await titleIs('Welcome');
      await waitFor(() => expect(made.map((a) => a.src)).toEqual(['https://audio/intro.mp3']));
      await waitFor(() => expect(card().querySelector('[data-tour-primary]').getAttribute('data-tour-countdown')).toBe('4'));
      await new Promise((r) => { setTimeout(r, 100); });
      expect(card().textContent).toContain('Welcome'); // still speaking

      made[0].dispatchEvent(new Event('ended'));
      // A one-second pause after the recording, then on.
      await new Promise((r) => { setTimeout(r, 700); });
      expect(card().textContent).toContain('Welcome');
      await titleIs('Open it', 3000); // moved on by itself after the recording
      // Stopped as the step leaves (an effect cleanup, just after the render).
      await waitFor(() => expect(made[0].paused).toBe(true));
      await waitFor(() => expect(made).toHaveLength(2));

      // Sound off: the recording stops, the choice is kept, and with
      // demoAdvance 0 the step waits for Next again.
      fireEvent.click(card().querySelector('[data-tour-sound]'));
      expect(made.every((a) => a.paused)).toBe(true);
      expect(window.localStorage.getItem('handrails_tour_sound')).toBe('off');
      expect(card().querySelector('[data-tour-sound]').getAttribute('data-tour-sound')).toBe('off');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('demo narration: with no recording, falls back to the countdown', async () => {
    class Missing extends EventTarget {
      play() { return Promise.reject(new Error('404')); }

      pause() {}
    }
    vi.stubGlobal('Audio', Missing);
    try {
      const narrated = { ...tour, steps: [{ ...tour.steps[0], narrationUrl: 'https://audio/none.mp3' }, ...tour.steps.slice(1)] };
      setup(memoryStore(), { tours: [narrated], demoAdvance: 0.05 });
      fireEvent.click(screen.getByText('start-demo'));
      await titleIs('Open it');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('demo: Next counts down, fills, and moves on by itself; the last step waits', async () => {
    setup(memoryStore(), { demoAdvance: 0.05 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    const primary = () => card().querySelector('[data-tour-primary]');
    // Checked together: a 0.05s countdown can end between two separate checks.
    await waitFor(() => {
      expect(primary().getAttribute('data-tour-countdown')).toBe('0.05');
      expect(primary().querySelector('[data-tour-countdown-fill]')).toBeTruthy();
    });

    // Nobody presses anything: it opens the form, types, saves, finds the row.
    await titleIs('There it is', 4000); // several steps, each a countdown and a ring fade
    expect(screen.getByText('Grow revenue')).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 200); });
    expect(card().textContent).toContain('There it is'); // the last step waits for Finish
    expect(primary().hasAttribute('data-tour-countdown')).toBe(false);
  });

  it('demo: a countdown of 0 waits for Next, as before; a step can set its own', async () => {
    setup(memoryStore(), { demoAdvance: 0 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    await new Promise((r) => { setTimeout(r, 200); });
    expect(card().textContent).toContain('Welcome');
    expect(card().querySelector('[data-tour-primary]').hasAttribute('data-tour-countdown')).toBe(false);

    cleanup();
    const ownTime = { ...tour, steps: [{ ...tour.steps[0], demo: { advanceAfter: 0.05 } }, ...tour.steps.slice(1)] };
    setup(memoryStore(), { demoAdvance: 0, tours: [ownTime] });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Open it'); // the first step's own countdown
    await new Promise((r) => { setTimeout(r, 200); });
    expect(card().textContent).toContain('Open it'); // the rest wait
  });

  it('runs a tour stored as data, loaded from the server: prefix routes, skipIf and typed terms as data', async () => {
    // The same tour as above, with no functions: what config/tours.yml holds.
    const asData = {
      key: 'goals',
      title: 'Your first goal',
      steps: [
        { id: 'intro', title: 'Welcome', body: 'Let us add a goal' },
        {
          id: 'open', route: '/goals', routeMatch: '/goals/*', target: { role: 'button', name: 'Add goal' }, action: { type: 'click' }, title: 'Open it',
        },
        { id: 'already', skipIf: { route: '/goals' }, title: 'Never shown' },
        {
          id: 'name', target: { label: 'Goal name' }, action: { type: 'type', value: { term: 'handrails.tours.finish' } }, saveAs: 'goalName', title: 'Name it',
        },
        {
          id: 'save', target: { role: 'button', name: 'Save' }, action: { type: 'click' }, doneWhen: { appears: { tour: 'goal-row', hasText: '{{goalName}}' } }, title: 'Save it',
        },
        { id: 'done', target: { tour: 'goal-row', hasText: '{{goalName}}' }, title: 'There it is' },
      ],
    };
    const loadTours = vi.fn(async () => [asData]);
    setup(memoryStore(), { tours: [], loadTours, userId: 7 });
    await waitFor(() => expect(loadTours).toHaveBeenCalled());

    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    press('Next');
    await titleIs('Name it'); // "Never shown" was skipped: already on /goals
    await waitFor(() => expect(screen.getByLabelText('Goal name').value).toBe('Finish'));
    press('Next');
    await titleIs('Save it');
    press('Next');
    await titleIs('There it is');
  });

  it('a tour in the tours prop wins over a stored one with the same key; nothing is loaded signed out', async () => {
    const loadTours = vi.fn(async () => [{ key: 'goals', title: 'Stored version', steps: [{ id: 'x', title: 'Stored step' }] },
      { key: 'extra', title: 'Only stored', steps: [{ id: 'x', title: 'Hi' }] }]);
    setup(memoryStore(), { loadTours, userId: 7 });
    await waitFor(() => expect(document.querySelector('[data-tour-menu-item="extra"]')).toBeTruthy());
    expect(document.querySelector('[data-tour-menu-item="goals"]').textContent).toContain('Your first goal');

    cleanup();
    const signedOut = vi.fn(async () => []);
    setup(memoryStore(), { loadTours: signedOut });
    expect(signedOut).not.toHaveBeenCalled();
  });

  it('hands-on: navigates, then moves on as the person does each step', async () => {
    const store = setup();
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Welcome');
    press('Next');

    // Navigated to /goals and spotlit the real button. Next is there too, but
    // the person clicks the button themselves.
    await titleIs('Open it');
    expect([...card().querySelectorAll('button')].map((b) => b.textContent)).toContain('Next');
    fireEvent.click(screen.getByRole('button', { name: 'Add goal' }));

    await titleIs('Name it');
    const input = screen.getByLabelText('Goal name');
    // The cursor is already in the field.
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: 'Hire two people' } });
    // Typing and leaving the field do not advance: Next does.
    fireEvent.focusOut(input);
    await new Promise((r) => setTimeout(r, 50));
    expect(card().textContent).toContain('Name it');
    press('Next');

    await titleIs('Save it');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    // The last step found the new row by the text the person typed.
    await titleIs('There it is');
    press('Finish');
    await waitFor(() => expect(card()).toBeNull());
    expect(store.peek().goals.status).toBe('completed');
    expect(store.peek().goals.vars.goalName).toBe('Hire two people');
  });

  it('demo: the tour types for itself and Next presses the real buttons', async () => {
    setup();
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    press('Next');

    await titleIs('Open it');
    press('Next'); // presses "Add goal"
    await titleIs('Name it');
    await waitFor(() => expect(screen.getByLabelText('Goal name').value).toBe('Grow revenue'));
    press('Next');

    await titleIs('Save it');
    press('Next'); // presses "Save"
    await titleIs('There it is');
    expect(screen.getByText('Grow revenue')).toBeTruthy();
  });

  it('demo locks the spotlit controls; hands-on leaves them usable', async () => {
    setup();
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    const scrim = document.querySelector('[data-tour-scrim]');
    expect(scrim.style.pointerEvents).toBe('auto');
    await waitFor(() => expect(document.querySelector('[data-tour-ring]')).toBeTruthy());
    expect(document.querySelector('[data-tour-ring]').style.pointerEvents).toBe('auto');
  });

  it("a press on the overlay, ring or card never reaches the app's outside-click handlers", async () => {
    setup();
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    await waitFor(() => expect(document.querySelector('[data-tour-ring]')).toBeTruthy());
    const seen = [];
    const onDoc = (e) => seen.push(e.type);
    ['mousedown', 'pointerdown', 'touchstart', 'click'].forEach((t) => document.addEventListener(t, onDoc));
    try {
      const layers = [
        document.querySelector('[data-tour-scrim]'),
        document.querySelector('[data-tour-ring]'),
        card(),
      ];
      layers.forEach((el) => {
        fireEvent.mouseDown(el);
        fireEvent.pointerDown(el);
        fireEvent.touchStart(el);
        fireEvent.click(el);
      });
      expect(seen).toEqual([]);
      fireEvent.mouseDown(screen.getByText('start-demo')); // the app itself still reaches it
      expect(seen).toEqual(['mousedown']);
    } finally {
      ['mousedown', 'pointerdown', 'touchstart', 'click'].forEach((t) => document.removeEventListener(t, onDoc));
    }
    // The card's own buttons still work.
    press('Next');
    await waitFor(() => expect(card()?.textContent).not.toContain('Open it'));
  });

  it('the card keeps clear of what the step lights, not just its target', async () => {
    const menuTour = {
      key: 'menu',
      title: 'Menu',
      steps: [{
        id: 'menu', target: { tour: 'trigger' }, highlight: { tour: 'panel' }, title: 'Your menu',
      }],
    };
    function Starter() {
      const { start } = useTours();
      return <button type="button" onClick={() => start('menu', { mode: 'demo' })}>start-menu</button>;
    }
    const box = (top, left, width, height) => () => ({
      top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {},
    });
    render(
      <MemoryRouter initialEntries={['/']}>
        <TourProvider tours={[menuTour]} store={memoryStore()} speed={0}>
          <Starter />
          <button type="button" data-tour="trigger" ref={(el) => { if (el) el.getBoundingClientRect = box(10, 600, 40, 40); }}>pic</button>
          <div data-tour="panel" ref={(el) => { if (el) el.getBoundingClientRect = box(60, 400, 240, 300); }}>menu</div>
        </TourProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('start-menu'));
    await titleIs('Your menu');
    // Below the panel (which ends at 360), not just below the trigger (50).
    await waitFor(() => expect(parseFloat(card().style.top)).toBeGreaterThanOrEqual(360));
  });

  it('pauses for real work, then continues or restarts', async () => {
    const store = setup();
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    fireEvent.click(screen.getByRole('button', { name: 'Add goal' }));
    await titleIs('Name it');
    const runId = at().split(':')[2];
    fireEvent.change(screen.getByLabelText('Goal name'), { target: { value: 'Hire two people' } });

    // Pause: the overlay goes, the app is usable, the place is kept.
    act(() => { press('Pause tour'); });
    await waitFor(() => expect(card()).toBeNull());
    expect(document.querySelector('[data-tour-scrim]')).toBeNull();
    expect(store.peek().goals).toMatchObject({ status: 'paused', stepIndex: 2 });
    expect(screen.getByText('Continue')).toBeTruthy();

    // Go elsewhere, then continue: the modal is gone, so it replays from the
    // step that opens it (resumeFrom), puts back what was typed, and lands on
    // the step the person left. Same run.
    fireEvent.click(screen.getByText('home'));
    expect(screen.queryByLabelText('Goal name')).toBeNull();
    fireEvent.click(screen.getByText('do-resume'));
    await titleIs('Name it');
    expect(screen.getByLabelText('Goal name').value).toBe('Hire two people');
    expect(at().split(':')[2]).toBe(runId);
    // What was typed stays in the browser, never in saved progress.
    expect(JSON.stringify(store.peek())).not.toContain('Hire two people');

    // Restart: step one, a new run.
    fireEvent.click(screen.getByText('do-restart'));
    await titleIs('Welcome');
    expect(at().startsWith('0:')).toBe(true);
    expect(at().split(':')[2]).not.toBe(runId);
  });

  it('continues after a reload with the form put back as it was', async () => {
    const store = memoryStore();
    const first = setup(store);
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    fireEvent.click(screen.getByRole('button', { name: 'Add goal' }));
    await titleIs('Name it');
    fireEvent.change(screen.getByLabelText('Goal name'), { target: { value: 'Open a second office' } });
    // A reload: no Pause pressed, the page just goes.
    window.dispatchEvent(new Event('pagehide'));
    cleanup();
    setup(first);
    fireEvent.click(screen.getByText('do-resume'));
    await titleIs('Name it');
    expect(screen.getByLabelText('Goal name').value).toBe('Open a second office');
  });

  it('lands on an earlier step, and says so, when what it did has been undone', async () => {
    let enabled = true;
    function Settings() {
      const [on, setOn] = useState(false);
      return (
        <div>
          <label htmlFor="flag">Feature</label>
          <input id="flag" type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); enabled = e.target.checked; }} />
        </div>
      );
    }
    const settingsTour = {
      key: 'goals',
      title: 'x',
      steps: [
        { id: 'on', target: 'flag', action: { type: 'toggle', value: true }, recheck: async () => enabled, title: 'Turn it on' },
        { id: 'use', title: 'Use it' },
        { id: 'end', title: 'End' },
      ],
    };
    const store = memoryStore();
    const view = (
      <MemoryRouter>
        <TourProvider handsOn tours={[settingsTour]} store={store} advanceDelay={0}>
          <Controls />
          <Settings />
        </TourProvider>
      </MemoryRouter>
    );
    render(view);
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Turn it on');
    fireEvent.click(screen.getByLabelText('Feature'));
    press('Next');
    await titleIs('Use it');
    act(() => { press('Pause tour'); });
    await waitFor(() => expect(card()).toBeNull());

    // Still on: continue where it was left.
    fireEvent.click(screen.getByText('do-resume'));
    await titleIs('Use it');
    expect(document.querySelector('[data-tour-notice]')).toBeNull();
    act(() => { press('Pause tour'); });
    await waitFor(() => expect(card()).toBeNull());

    // Switched back off meanwhile: never turned on again silently.
    fireEvent.click(screen.getByLabelText('Feature'));
    expect(enabled).toBe(false);
    fireEvent.click(screen.getByText('do-resume'));
    await titleIs('Turn it on');
    expect(document.querySelector('[data-tour-notice]')).toBeTruthy();
    expect(screen.getByLabelText('Feature').checked).toBe(false);
  });

  it('says so when a step cannot find its element, and can skip it', async () => {
    const broken = { key: 'goals', title: 'x', steps: [{ id: 'a', target: { tour: 'nope' }, title: 'A' }, { id: 'b', title: 'B' }] };
    render(
      <MemoryRouter>
        <TourProvider handsOn tours={[broken]} store={memoryStore()} waitTimeout={50} advanceDelay={0}>
          <Controls />
        </TourProvider>
      </MemoryRouter>,
    );
    const reported = [];
    configureTourHost({ reportError: (error, info) => reported.push([error.name, error.message, info.stepId]) });
    try {
      fireEvent.click(screen.getByText('start-hands'));
      await titleIs("Can't find this step");
      // The phase is on the card, for a browser test to wait on.
      expect(card().getAttribute('data-tour-phase')).toBe('missing');
      // A drifted tour reaches the app's error reporter, not only the screen.
      expect(reported).toEqual([['TourStepMissing', 'Guided tour step not found: goals / a', 'a']]);
      press('Skip');
      await titleIs('B');
      expect(card().getAttribute('data-tour-phase')).toBe('ready');
    } finally {
      resetTourHost();
    }
  });

  it('hands-on: Next on a click step clicks it for the person', async () => {
    setup();
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    press('Next');
    // The real button was clicked: the dialog is open and the tour moved on.
    await titleIs('Name it');
    expect(screen.getByLabelText('Goal name')).toBeTruthy();
  });

  it('a demo-only action (demo.action) belongs to the demo: hands-on Next still clicks with the plain action', async () => {
    const demoOnly = {
      ...tour,
      steps: tour.steps.map((st) => (st.id === 'open'
        ? { ...st, demo: { action: { type: 'click', onNext: false } } } : st)),
    };
    setup(memoryStore(), { tours: [demoOnly] });
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    press('Next'); // hands-on: Next clicks Add goal, as the plain action says
    await titleIs('Name it');
    expect(screen.getByLabelText('Goal name')).toBeTruthy();
  });

  it('a demo-only onNext: false clicks as the demo step opens', async () => {
    const demoOnly = {
      ...tour,
      steps: tour.steps.map((st) => (st.id === 'open'
        ? { ...st, demo: { action: { type: 'click', onNext: false } } } : st)),
    };
    setup(memoryStore(), { tours: [demoOnly], demoAdvance: 0 });
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Welcome');
    press('Next');
    await titleIs('Open it');
    await waitFor(() => expect(screen.getByLabelText('Goal name')).toBeTruthy()); // clicked as it opened
    expect(card().textContent).toContain('Open it'); // and waits for Next
  });

  it('hands-on: clicking the button and pressing Next together clicks once and moves on one step', async () => {
    const clicks = vi.fn();
    const counted = {
      key: 'goals',
      title: 'x',
      steps: [
        { id: 'save', target: 'save', action: { type: 'click' }, title: 'Save' },
        { id: 'after', title: 'After' },
        { id: 'last', title: 'Last' },
      ],
    };
    render(
      <MemoryRouter>
        <TourProvider handsOn tours={[counted]} store={memoryStore()} advanceDelay={40}>
          <Controls />
          <button type="button" id="save" onClick={clicks}>Save</button>
        </TourProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Save');
    fireEvent.click(document.getElementById('save'));
    press('Next');
    await titleIs('After');
    await new Promise((r) => { setTimeout(r, 120); });
    expect(card().textContent).toContain('After');
    // Next did not click Save a second time (a second issue, a second order).
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it('demo: Next pressed before a step-opening click (a menu toggle) clicks it once, not twice', async () => {
    const clicks = vi.fn();
    const toggled = {
      key: 'goals',
      title: 'x',
      steps: [
        { id: 'open', target: 'menu', action: { type: 'click', onNext: false }, title: 'Menu' },
        { id: 'after', title: 'After' },
        { id: 'last', title: 'Last' },
      ],
    };
    render(
      <MemoryRouter>
        <TourProvider tours={[toggled]} store={memoryStore()} speed={0} demoDelay={150} demoAdvance={0}>
          <Controls />
          <button type="button" id="menu" onClick={clicks}>Menu</button>
        </TourProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Menu');
    press('Next'); // before the demo's own click (150ms) has happened
    await titleIs('After');
    await new Promise((r) => { setTimeout(r, 300); }); // past when that click was due
    expect(clicks).toHaveBeenCalledTimes(1); // clicked twice, a menu opens and shuts
  });

  it('hands-on: a step waiting on the app holds Next, and moves on when it happens', async () => {
    function Later() {
      const [shown, setShown] = useState(false);
      return (
        <div>
          <input id="note" />
          <button type="button" onClick={() => setShown(true)}>reveal</button>
          {shown && <p data-tour="saved">Saved</p>}
        </div>
      );
    }
    const waiting = {
      key: 'goals',
      title: 'x',
      steps: [
        { id: 'note', target: 'note', action: { type: 'type' }, doneWhen: { appears: 'saved' }, title: 'Note' },
        { id: 'after', title: 'After' },
      ],
    };
    render(
      <MemoryRouter>
        <TourProvider handsOn tours={[waiting]} store={memoryStore()} advanceDelay={0}>
          <Controls />
          <Later />
        </TourProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Note');
    const next = card().querySelector('[data-tour-primary]');
    expect(next.disabled).toBe(true);
    expect(card().textContent).toContain('Do this in the app to continue.');
    // Even a Next called from code does not skip the wait.
    fireEvent.click(screen.getByText('do-next'));
    await new Promise((r) => { setTimeout(r, 50); });
    expect(card().textContent).toContain('Note');
    fireEvent.click(screen.getByText('reveal'));
    await titleIs('After');
  });

  it('a field step waits for Next: a value already right, Enter, or leaving never move on', async () => {
    const onSubmit = vi.fn((e) => e.preventDefault());
    const picked = {
      key: 'goals',
      title: 'x',
      steps: [
        { id: 'level', target: 'level', action: { type: 'select', value: 'medium' }, title: 'Level' },
        { id: 'name', target: 'name', action: { type: 'type' }, title: 'Name' },
        { id: 'after', title: 'After' },
      ],
    };
    render(
      <MemoryRouter>
        <TourProvider handsOn tours={[picked]} store={memoryStore()} advanceDelay={0}>
          <Controls />
          <form onSubmit={onSubmit}>
            <select id="level" defaultValue="medium"><option value="low">Low</option><option value="medium">Medium</option></select>
            <input id="name" />
          </form>
        </TourProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('start-hands'));
    await titleIs('Level');
    // Medium is already chosen: Next takes it as it is.
    expect(card().textContent).toContain('Fill this in, then press Next.');
    press('Next');
    await titleIs('Name');
    const box = document.getElementById('name');
    fireEvent.input(box, { target: { value: 'Grow revenue' } });
    // Enter is the app's own: the tour neither takes it nor stops it.
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    box.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    fireEvent.focusOut(box);
    await new Promise((r) => { setTimeout(r, 50); });
    expect(card().textContent).toContain('Name');
    press('Next');
    await titleIs('After');
  });

  it('demo: fills one field after another, each into its own control', async () => {
    function Form() {
      const [form, setForm] = useState({ title: '', priority: 'medium' });
      return (
        <div>
          <input id="t" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <select id="p" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <output data-testid="state">{JSON.stringify(form)}</output>
        </div>
      );
    }
    const fills = {
      key: 'goals',
      title: 'x',
      steps: [
        { id: 't', target: 't', action: { type: 'type', value: 'Grow' }, title: 'Title' },
        { id: 'p', target: 'p', action: { type: 'select', value: 'high' }, title: 'Priority' },
        { id: 'end', title: 'End' },
      ],
    };
    render(
      <MemoryRouter>
        <TourProvider handsOn tours={[fills]} store={memoryStore()} speed={0} advanceDelay={0} demoDelay={0}>
          <Controls />
          <Form />
        </TourProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('start-demo'));
    await titleIs('Title');
    await waitFor(() => expect(screen.getByTestId('state').textContent).toContain('Grow'));
    press('Next');
    await titleIs('Priority');
    await waitFor(() => expect(screen.getByTestId('state').textContent).toContain('high'));
    expect(screen.getByTestId('state').textContent).toBe('{"title":"Grow","priority":"high"}');
    press('Next');
    await titleIs('End');
  });
});

