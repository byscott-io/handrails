import { describe, it, expect } from 'vitest';
import { checkTours } from './check';

const terms = { 'tours.a.title': 'A', 'tours.a.one': 'One' };
const routes = ['/app', '/app/issues', '/app/issues/:id', '/help/*', '*'];

describe('checkTours', () => {
  it('passes a tour whose wording and routes exist', () => {
    const tour = {
      key: 'a',
      title: 'tours.a.title',
      steps: [
        { id: 'one', title: 'tours.a.one', route: '/app/issues/42' },
        { id: 'two', title: 'Plain text is fine', route: '/help/tours', demo: { nextLabel: 'handrails.tours.next' } },
      ],
    };
    expect(checkTours([tour], { terms, routes })).toEqual([]);
  });

  it('names each drifted piece', () => {
    const tour = {
      key: 'a',
      title: 'tours.a.gone',
      steps: [
        { id: 'one', title: 'tours.a.one', route: '/app/isues' },
        { id: 'one', body: 'tours.a.missing', resumeFrom: 'nowhere' },
        { title: 'x' },
      ],
    };
    expect(checkTours([tour, { key: 'a', steps: [] }], { terms, routes })).toEqual([
      'a title: no wording for "tours.a.gone"',
      'a / one: no route matches "/app/isues"',
      'a / one: id used twice',
      'a / one body: no wording for "tours.a.missing"',
      'a / step 3: no id (progress and resumeFrom need one)',
      'a / one: resumeFrom "nowhere" is not a step of this tour',
      'two tours share the key "a"',
    ]);
  });
});
