import { describe, it, expect } from 'vitest';
import { expiryWording, partsIn, todayIn } from './sandbox';

const box = (expiresAt, timeZone = 'America/Chicago') => ({ expires_at: expiresAt, time_zone: timeZone });

describe('expiryWording', () => {
  // 9am in Chicago, 10 January 2027.
  const now = new Date('2027-01-10T15:00:00Z');

  it('says midnight tonight for the end of today in the visitor\'s zone', () => {
    expect(expiryWording(box('2027-01-11T05:59:59.999Z'), now)).toEqual({ key: 'handrails.sandbox.expires_tonight' });
  });

  it('gives the date for midnight on a later day', () => {
    const w = expiryWording(box('2027-01-13T05:59:59.999Z'), now, 'en-US');
    expect(w).toEqual({ key: 'handrails.sandbox.expires_on', vars: { date: '01/12/2027' } });
  });

  it('counts down the last hour in minutes', () => {
    expect(expiryWording(box('2027-01-10T15:44:30Z'), now))
      .toEqual({ key: 'handrails.sandbox.expires_in_minutes', vars: { n: 45 } });
    expect(expiryWording(box('2027-01-10T15:00:30Z'), now)).toEqual({ key: 'handrails.sandbox.expires_soon' });
  });

  it('gives a time when the last visit carried it past midnight', () => {
    const w = expiryWording(box('2027-01-11T06:50:00Z'), now, 'en-US');
    expect(w).toEqual({ key: 'handrails.sandbox.expires_at_time', vars: { time: '12:50 AM' } });
    // The 7-day cap can end one late in the evening: that is a time, not midnight.
    expect(expiryWording(box('2027-01-11T05:30:00Z'), now, 'en-US'))
      .toEqual({ key: 'handrails.sandbox.expires_at_time', vars: { time: '11:30 PM' } });
  });
});

describe('dates in a time zone', () => {
  it('reads the day and time where the visitor is, not in UTC', () => {
    const late = new Date('2027-01-11T04:30:00Z'); // 10:30pm on the 10th in Chicago
    expect(partsIn(late, 'America/Chicago')).toEqual({ date: '2027-01-10', hour: 22, minute: 30 });
    expect(todayIn('UTC', late)).toBe('2027-01-11');
  });
});
