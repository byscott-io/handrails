import React, { useCallback, useEffect, useState } from 'react';
import { tourHost, useTourTerm } from './host';
import { useOptionalTours, subscribeTourEvents } from './TourContext';
import { clearPendingDemo, expiryWording, getPendingDemo, todayIn } from './sandbox';

// Mount once in the app's layout, inside TourProvider (docs/SANDBOXES.md).
// In an ordinary account it renders nothing. In a sandbox it shows a slim bar:
// "Demo account · expires at midnight tonight · Email me this demo · Sign up",
// where the expiry opens a date picker. Arriving from a launch, it shows the
// welcome first: while an empty pool catches up it says the demo data is
// being set up, and Start waits until it is ready; then Start plays the demo
// tour.
export function SandboxBanner({ pollMs = 1500, tickMs = 30000 }) {
  const t = useTourTerm();
  const tours = useOptionalTours();
  const [box, setBox] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [welcome, setWelcome] = useState(() => Boolean(getPendingDemo()));
  const [picking, setPicking] = useState(false);
  const [emailing, setEmailing] = useState(false);

  useEffect(() => {
    let alive = true;
    tourHost().sandbox.show()
      .then((res) => { if (alive) setBox(res?.sandbox || false); })
      .catch(() => { if (alive) setBox(false); });
    return () => { alive = false; };
  }, []);

  // An empty pool: the data is still loading. Ask again until it is ready.
  const building = box && box.status === 'building';
  useEffect(() => {
    if (!building) return undefined;
    const timer = setTimeout(() => {
      tourHost().sandbox.show().then((res) => setBox(res?.sandbox || false)).catch(() => {});
    }, pollMs);
    return () => clearTimeout(timer);
  }, [building, box, pollMs]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), tickMs);
    return () => clearInterval(timer);
  }, [tickMs]);

  // The demo to play: the one a launch asked for, else the claim's. A
  // visitor reusing their sandbox for another demo asks for a different one
  // than they claimed with, so once Start plays it, that is the demo the
  // events report, not box.demo.
  const [played, setPlayed] = useState(null);
  const demoKey = box ? (getPendingDemo() || box.demo) : null;
  const reported = played || (box ? box.demo : null);

  const demoEvent = useCallback((name, extra = {}) => {
    if (!box) return;
    try {
      tourHost().onDemoEvent(name, { sandbox_id: box.id, demo: reported, ...extra });
    } catch { /* analytics is the app's */ }
  }, [box, reported]);

  // The demo's progress, for the funnel: which step people reach, and who
  // finishes.
  useEffect(() => {
    if (!box || !reported) return undefined;
    return subscribeTourEvents((event) => {
      if (event.tourKey !== reported) return;
      if (event.type === 'step') demoEvent('demo.step', { step: event.stepId, step_index: event.stepIndex });
      if (event.type === 'complete') demoEvent('demo.finished');
    });
  }, [box, reported, demoEvent]);

  if (!box) return null;
  const host = tourHost();
  const { Modal } = host;
  const expiry = expiryWording(box, now);

  const start = () => {
    if (demoKey) setPlayed(demoKey);
    clearPendingDemo();
    setWelcome(false);
    if (tours && demoKey) tours.start(demoKey, { mode: 'demo', restart: true });
  };
  const explore = () => { clearPendingDemo(); setWelcome(false); };

  return (
    <>
      <div data-handrails role="region" aria-label={t('handrails.sandbox.label')} className="hr-sandbox-bar">
        <span className="hr-sandbox-label">{t('handrails.sandbox.label')}</span>
        <span>
          {t('handrails.sandbox.expires')}{' '}
          <button type="button" className="hr-sandbox-link" onClick={() => setPicking(true)}
                  title={t('handrails.sandbox.change_expiry')}>
            {t(expiry.key, expiry.vars)}
          </button>
        </span>
        <span className="hr-sandbox-actions">
          {box.email_link && (
            <button type="button" className="hr-sandbox-link" onClick={() => setEmailing(true)}>
              {t('handrails.sandbox.email_me')}
            </button>
          )}
          <a href={host.signupHref} className="hr-btn hr-btn-primary" onClick={() => demoEvent('demo.signup_clicked')}>
            {t('handrails.sandbox.sign_up')}
          </a>
        </span>
      </div>

      {welcome && (
        <Modal
          open
          onClose={building ? undefined : explore}
          title={t(building ? 'handrails.sandbox.setting_up_title' : 'handrails.sandbox.welcome_title')}
          subheader={t(building ? 'handrails.sandbox.setting_up_body' : 'handrails.sandbox.welcome_body')}
          footer={(
            <div data-handrails className="hr-sandbox-foot">
              <button type="button" className="hr-btn" onClick={explore} disabled={building}>
                {t('handrails.sandbox.explore')}
              </button>
              <button type="button" className="hr-btn hr-btn-primary" onClick={start} disabled={building}
                      aria-busy={building}>
                {building && <span className="hr-spinner" aria-hidden="true" />}
                {t(building ? 'handrails.sandbox.setting_up' : 'handrails.sandbox.start')}
              </button>
            </div>
          )}
        >
          {null}
        </Modal>
      )}

      {picking && (
        <KeepUntil box={box} onClose={() => setPicking(false)}
                   onSaved={(next) => { setBox(next); setPicking(false); }} />
      )}
      {emailing && <EmailLink onClose={() => setEmailing(false)} />}
    </>
  );
}

// "Keep my demo until": a day from today to the last the app allows.
function KeepUntil({ box, onClose, onSaved }) {
  const t = useTourTerm();
  const { Modal } = tourHost();
  const today = todayIn(box.time_zone || 'UTC');
  const [day, setDay] = useState(box.keep_until || today);
  const [error, setError] = useState(null);
  const save = async () => {
    setError(null);
    try {
      const res = await tourHost().sandbox.keep(day);
      onSaved(res.sandbox);
    } catch {
      setError(t('handrails.sandbox.keep_failed', { date: box.max_keep_date }));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('handrails.sandbox.keep_title')}
      subheader={t('handrails.sandbox.keep_body')}
      footer={(
        <div data-handrails className="hr-sandbox-foot">
          <button type="button" className="hr-btn" onClick={onClose}>{t('handrails.sandbox.cancel')}</button>
          <button type="button" className="hr-btn hr-btn-primary" onClick={save}>{t('handrails.sandbox.keep_save')}</button>
        </div>
      )}
    >
      <label data-handrails className="hr-field">
        <span>{t('handrails.sandbox.keep_label')}</span>
        <input type="date" className="hr-input" value={day} min={today} max={box.max_keep_date}
               onChange={(e) => setDay(e.target.value)} />
      </label>
      {error && <p data-handrails role="alert" className="hr-sandbox-error">{error}</p>}
    </Modal>
  );
}

// "Email me this demo": a link back in, for later or another device.
function EmailLink({ onClose }) {
  const t = useTourTerm();
  const { Modal } = tourHost();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);
  const send = async () => {
    setError(null);
    try {
      await tourHost().sandbox.emailLink(email);
      setSent(true);
    } catch {
      setError(t('handrails.sandbox.email_failed'));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('handrails.sandbox.email_title')}
      subheader={t(sent ? 'handrails.sandbox.email_sent' : 'handrails.sandbox.email_body', { email })}
      footer={(
        <div data-handrails className="hr-sandbox-foot">
          <button type="button" className="hr-btn" onClick={onClose}>
            {t(sent ? 'handrails.sandbox.done' : 'handrails.sandbox.cancel')}
          </button>
          {!sent && (
            <button type="button" className="hr-btn hr-btn-primary" onClick={send} disabled={!email}>
              {t('handrails.sandbox.email_send')}
            </button>
          )}
        </div>
      )}
    >
      {!sent && (
        <label data-handrails className="hr-field">
          <span>{t('handrails.sandbox.email_label')}</span>
          <input type="email" className="hr-input" value={email} autoComplete="email"
                 onChange={(e) => setEmail(e.target.value)} />
        </label>
      )}
      {error && <p data-handrails role="alert" className="hr-sandbox-error">{error}</p>}
    </Modal>
  );
}
