// Sandboxes in the browser: the launch button claims one and remembers the
// demo; the banner welcomes the visitor, waits while an empty pool catches up,
// plays the demo tour, changes the expiry, emails a link, and reports the
// demo's progress without any user or account id.
import React from 'react';
import {
  describe, it, expect, vi, afterEach, beforeEach,
} from 'vitest';
import {
  render, screen, fireEvent, waitFor, cleanup,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TourProvider } from './TourContext';
import { configureTourHost, resetTourHost } from './host';
import { SandboxLaunch } from './SandboxLaunch';
import { SandboxBanner } from './SandboxBanner';
import { getPendingDemo, setPendingDemo, partsIn } from './sandbox';

// Midnight tonight in a zone where that is at least three hours off, so the
// banner says "at midnight tonight" whenever the test runs.
function tonight() {
  const now = new Date();
  const zone = ['UTC', 'Pacific/Kiritimati', 'Etc/GMT+12'].find((z) => partsIn(now, z).hour < 21);
  const { hour, minute } = partsIn(now, zone);
  const ms = ((23 - hour) * 3600 + (59 - minute) * 60 + 30 - now.getUTCSeconds()) * 1000;
  return { expires_at: new Date(now.getTime() + ms).toISOString(), time_zone: zone };
}
const sandbox = (extra = {}) => ({
  id: 7, status: 'ready', demo: 'care', keep_until: null, max_keep_date: '2099-01-01', email_link: true,
  ...tonight(), ...extra,
});

const demoTour = {
  key: 'care',
  title: 'Care in a minute',
  steps: [{ id: 'hello', title: 'Welcome to the demo', placement: 'center' }, { id: 'two', title: 'Second step' }],
};

function memoryStore() {
  let data = {};
  return { loadLocal: () => data, load: async () => data, save: async (all) => { data = all; }, peek: () => data };
}

function renderBanner(props = {}) {
  return render(
    <MemoryRouter>
      <TourProvider tours={[demoTour]} store={memoryStore()} speed={0} advanceDelay={0} demoDelay={0} demoAdvance={0}>
        <SandboxBanner pollMs={10} {...props} />
      </TourProvider>
    </MemoryRouter>,
  );
}

const card = () => document.querySelector('[data-tour-ui]');

beforeEach(() => { window.sessionStorage.clear(); });
afterEach(() => { cleanup(); resetTourHost(); });

describe('SandboxLaunch', () => {
  it('claims a sandbox with the demo, visitor and time zone, and remembers the demo', async () => {
    const claim = vi.fn().mockResolvedValue({ sandbox: sandbox() });
    const onClaimed = vi.fn();
    configureTourHost({ sandbox: { claim } });
    render(<SandboxLaunch demo="care" visitorId="v1" onClaimed={onClaimed} />);

    fireEvent.click(screen.getByRole('button', { name: 'Watch it work' }));

    await waitFor(() => expect(onClaimed).toHaveBeenCalledWith(expect.objectContaining({ id: 7 })));
    expect(claim).toHaveBeenCalledWith(expect.objectContaining({ demo: 'care', visitor_id: 'v1', time_zone: expect.any(String) }));
    expect(getPendingDemo()).toBe('care');
  });

  it('reuses the sandbox a visitor is already in, opening it on the chosen demo', () => {
    const claim = vi.fn();
    const onClaimed = vi.fn();
    configureTourHost({ sandbox: { claim }, useInSandbox: () => true });
    render(<SandboxLaunch demo="prayer" onClaimed={onClaimed} />);

    fireEvent.click(screen.getByRole('button', { name: 'Watch it work' }));

    expect(claim).not.toHaveBeenCalled();
    expect(onClaimed).toHaveBeenCalledWith(null);
    expect(getPendingDemo()).toBe('prayer');
  });

  it('says so when the visitor has opened too many', async () => {
    configureTourHost({ sandbox: { claim: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { status: 429 })) } });
    render(<SandboxLaunch demo="care" />);
    fireEvent.click(screen.getByRole('button'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Too many demos/);
    expect(getPendingDemo()).toBeNull();
  });
});

describe('SandboxBanner', () => {
  it('renders nothing in an ordinary account', async () => {
    const show = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { status: 404 }));
    configureTourHost({ sandbox: { show } });
    renderBanner();
    await waitFor(() => expect(show).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Demo account' })).toBeNull();
  });

  it('holds Start while the data is set up, then plays the demo tour', async () => {
    setPendingDemo('care');
    const show = vi.fn()
      .mockResolvedValueOnce({ sandbox: sandbox({ status: 'building' }) })
      .mockResolvedValueOnce({ sandbox: sandbox({ status: 'building' }) })
      .mockResolvedValue({ sandbox: sandbox() });
    configureTourHost({ sandbox: { show } });
    renderBanner();

    const waiting = await screen.findByRole('button', { name: /Setting up your demo data/ });
    expect(waiting.disabled).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Setting up your demo' })).toBeTruthy();
    const startButton = await screen.findByRole('button', { name: 'Start the demo' }, { timeout: 2000 });
    expect(screen.getByRole('dialog', { name: 'Your demo is ready' })).toBeTruthy();
    expect(show.mock.calls.length).toBeGreaterThanOrEqual(3);

    fireEvent.click(startButton);
    await waitFor(() => expect(card()?.textContent).toContain('Welcome to the demo'));
    expect(getPendingDemo()).toBeNull();
  });

  it('shows no welcome to a visitor coming back, only the bar', async () => {
    configureTourHost({ sandbox: { show: vi.fn().mockResolvedValue({ sandbox: sandbox() }) } });
    renderBanner();
    expect((await screen.findByRole('region', { name: 'Demo account' })).textContent).toContain('expires at midnight tonight');
    expect(screen.queryByRole('button', { name: 'Start the demo' })).toBeNull();
  });

  it('keeps the demo to a chosen day, within the limit', async () => {
    const later = sandbox({ keep_until: '2098-06-01', expires_at: '2098-06-01T23:59:59.999Z', time_zone: 'UTC' });
    const keep = vi.fn().mockResolvedValue({ sandbox: later });
    configureTourHost({ sandbox: { show: vi.fn().mockResolvedValue({ sandbox: sandbox() }), keep } });
    renderBanner();

    fireEvent.click(await screen.findByRole('button', { name: 'at midnight tonight' }));
    const input = screen.getByLabelText('Keep it until');
    expect(input.getAttribute('max')).toBe('2099-01-01');
    fireEvent.change(input, { target: { value: '2098-06-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));

    await waitFor(() => expect(keep).toHaveBeenCalledWith('2098-06-01'));
    expect(await screen.findByRole('button', { name: /at midnight .*2098/ })).toBeTruthy();
  });

  it('emails a link back in', async () => {
    const emailLink = vi.fn().mockResolvedValue({ sent: true });
    configureTourHost({ sandbox: { show: vi.fn().mockResolvedValue({ sandbox: sandbox() }), emailLink } });
    renderBanner();

    fireEvent.click(await screen.findByRole('button', { name: 'Email me this demo' }));
    fireEvent.change(screen.getByLabelText('Your email address'), { target: { value: 'pat@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }));

    expect(await screen.findByText('Sent. Check pat@example.com for your link.')).toBeTruthy();
    expect(emailLink).toHaveBeenCalledWith('pat@example.com');
  });

  it('reports the demo a reused sandbox plays, not the one it was claimed with', async () => {
    setPendingDemo('prayer');
    const onDemoEvent = vi.fn();
    configureTourHost({ sandbox: { show: vi.fn().mockResolvedValue({ sandbox: sandbox() }) }, onDemoEvent, signupHref: '#signup' });
    const prayerTour = { ...demoTour, key: 'prayer', title: 'Prayer in a minute' };
    render(
      <MemoryRouter>
        <TourProvider tours={[demoTour, prayerTour]} store={memoryStore()} speed={0} advanceDelay={0} demoDelay={0} demoAdvance={0}>
          <SandboxBanner pollMs={10} />
        </TourProvider>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Start the demo' }));
    await waitFor(() => expect(onDemoEvent).toHaveBeenCalledWith('demo.step', expect.objectContaining({ demo: 'prayer', step_index: 0 })));
    fireEvent.click(screen.getByRole('link', { name: 'Sign up' }));
    expect(onDemoEvent).toHaveBeenCalledWith('demo.signup_clicked', { sandbox_id: 7, demo: 'prayer' });
    expect(onDemoEvent.mock.calls.filter(([, props]) => props.demo === 'care')).toEqual([]);
  });

  it('reports the demo\'s steps and the sign-up click, with no user or account id', async () => {
    setPendingDemo('care');
    const onDemoEvent = vi.fn();
    configureTourHost({
      sandbox: { show: vi.fn().mockResolvedValue({ sandbox: sandbox() }) }, onDemoEvent, signupHref: '#signup',
    });
    renderBanner();

    fireEvent.click(await screen.findByRole('button', { name: 'Start the demo' }));
    await waitFor(() => expect(onDemoEvent).toHaveBeenCalledWith('demo.step', expect.objectContaining({ step_index: 0 })));
    fireEvent.click(screen.getByRole('link', { name: 'Sign up' }));

    expect(onDemoEvent).toHaveBeenCalledWith('demo.signup_clicked', { sandbox_id: 7, demo: 'care' });
    onDemoEvent.mock.calls.forEach(([, props]) => {
      expect(Object.keys(props)).not.toEqual(expect.arrayContaining(['user_id']));
      expect(Object.keys(props)).not.toEqual(expect.arrayContaining(['container_id']));
    });
  });
});
