import { tourHost } from './host';

// Helpers for sandboxes (docs/SANDBOXES.md): the expiry wording, dates in
// the visitor's time zone, and the demo a launch asked for, kept across the
// page load that signs the visitor in.

const pendingKey = () => `${tourHost().storagePrefix}_sandbox_demo`;

export function setPendingDemo(demo) {
  try { if (demo) window.sessionStorage.setItem(pendingKey(), demo); } catch { /* private mode */ }
}

export function getPendingDemo() {
  try { return window.sessionStorage.getItem(pendingKey()); } catch { return null; }
}

export function clearPendingDemo() {
  try { window.sessionStorage.removeItem(pendingKey()); } catch { /* private mode */ }
}

export function browserTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}

// { date: 'YYYY-MM-DD', hour, minute } of an instant in a time zone.
export function partsIn(instant, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(fmt.formatToParts(instant).map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

export function todayIn(timeZone, now = new Date()) {
  return partsIn(now, timeZone).date;
}

// The wording key and values for when a sandbox expires, as the banner says
// it: "in 45 minutes", "at midnight tonight", "at midnight 01/07/2027", or a
// time when the last visit carried it past midnight.
export function expiryWording(sandbox, now = new Date(), locale = undefined) {
  const at = new Date(sandbox.expires_at);
  const timeZone = sandbox.time_zone || 'UTC';
  const left = at.getTime() - now.getTime();
  if (left <= 60 * 1000) return { key: 'handrails.sandbox.expires_soon' };
  if (left < 60 * 60 * 1000) {
    return { key: 'handrails.sandbox.expires_in_minutes', vars: { n: Math.ceil(left / 60000) } };
  }
  const when = partsIn(at, timeZone);
  const midnight = when.hour === 23 && when.minute === 59;
  if (midnight && when.date === todayIn(timeZone, now)) return { key: 'handrails.sandbox.expires_tonight' };
  if (midnight) {
    const date = new Intl.DateTimeFormat(locale, { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
    return { key: 'handrails.sandbox.expires_on', vars: { date } };
  }
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: 'numeric', minute: '2-digit' }).format(at);
  return { key: 'handrails.sandbox.expires_at_time', vars: { time } };
}
