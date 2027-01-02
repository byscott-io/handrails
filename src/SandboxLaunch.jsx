import React, { useState } from 'react';
import { tourHost, useTourInSandbox, useTourTerm } from './host';
import { browserTimeZone, setPendingDemo } from './sandbox';

// The button on a marketing page that opens a demo (docs/SANDBOXES.md). A
// click claims a sandbox (a POST, so crawlers never take one), which signs
// the visitor in; then the browser goes to the app, where SandboxBanner
// plays the demo tour. A visitor already in a sandbox (the host's
// useInSandbox) reuses it: no second claim, so no second account and no
// count against the rate limit; onClaimed gets null.
//
//   <SandboxLaunch demo="care_needs" visitorId={analytics.visitorId()} />
export function SandboxLaunch({ demo, visitorId, label, className, onClaimed }) {
  const t = useTourTerm();
  const inSandbox = useTourInSandbox();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const launch = async () => {
    const host = tourHost();
    if (inSandbox) {
      setPendingDemo(demo);
      if (onClaimed) onClaimed(null);
      else window.location.assign(host.sandboxHome);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await host.sandbox.claim({ demo, visitor_id: visitorId || undefined, time_zone: browserTimeZone() });
      setPendingDemo(demo);
      if (onClaimed) onClaimed(res?.sandbox);
      else window.location.assign(host.sandboxHome);
    } catch (e) {
      setBusy(false);
      setError(t(e?.status === 429 ? 'handrails.sandbox.too_many' : 'handrails.sandbox.launch_failed'));
    }
  };

  return (
    <span data-handrails className="hr-sandbox-launch">
      <button type="button" onClick={launch} disabled={busy} aria-busy={busy}
              className={className || 'hr-btn hr-btn-primary'}>
        {busy && <span className="hr-spinner" aria-hidden="true" />}
        {busy ? t('handrails.sandbox.opening') : (label || t('handrails.sandbox.launch'))}
      </button>
      {error && <span role="alert" className="hr-sandbox-error">{error}</span>}
    </span>
  );
}
