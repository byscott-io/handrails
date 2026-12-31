import { describe, it, expect, beforeEach } from 'vitest';
import { locateAll, locate, accessibleName, fill } from './locate';

function html(markup) {
  document.body.innerHTML = markup;
}

describe('tour locators', () => {
  beforeEach(() => html(`
    <form>
      <label for="g">Goal name</label><input id="g" name="title" />
      <button type="submit">Save</button>
      <button aria-label="Close">x</button>
    </form>
    <table>
      <tr data-tour="goal-row" data-tour-id="1"><td>Grow revenue</td><td><button data-tour="edit">Edit</button></td></tr>
      <tr data-tour="goal-row" data-tour-id="2"><td>Hire two people</td><td><button data-tour="edit">Edit</button></td></tr>
      <tr data-tour="goal-row" data-tour-id="3" style="display:none"><td>Hidden</td></tr>
    </table>
    <p>Add goal</p>
  `));

  it('never finds the tour card itself, even when its Next has the same name', () => {
    document.body.insertAdjacentHTML('beforeend', '<div data-tour-ui><button data-tour-primary>Save</button></div>');
    const found = locateAll({ role: 'button', name: 'Save' });
    expect(found).toHaveLength(1);
    expect(found[0].closest('[data-tour-ui]')).toBeNull();
  });

  it('finds a data-tour marker, then a field name, then an id', () => {
    expect(locateAll('goal-row')).toHaveLength(2); // the hidden row is skipped
    expect(locate('title').id).toBe('g');
    expect(locate('g').tagName).toBe('INPUT');
  });

  it('finds by role and accessible name, and by label', () => {
    expect(locate({ role: 'button', name: 'Save' }).textContent).toBe('Save');
    expect(locate({ role: 'button', name: 'close' }).getAttribute('aria-label')).toBe('Close');
    expect(locate({ label: 'Goal name' }).id).toBe('g');
    expect(locate({ role: 'textbox', name: /goal/i }).id).toBe('g');
  });

  it('finds by a term, using its current wording', () => {
    const t = (key) => ({ 'goals.add': 'Add goal' }[key] || key);
    expect(locate({ term: 'goals.add' }, { t }).tagName).toBe('P');
    expect(locate({ term: 'goals.save', role: 'button' }, { t: () => 'Save' }).textContent).toBe('Save');
  });

  it('indexes rows rendered in a loop: nth, negative nth, id, hasText', () => {
    expect(locate({ tour: 'goal-row', nth: 0 }).textContent).toContain('Grow revenue');
    expect(locate({ tour: 'goal-row', nth: -1 }).textContent).toContain('Hire two people');
    expect(locate({ tour: 'goal-row', id: 2 }).textContent).toContain('Hire');
    expect(locate({ tour: 'goal-row', hasText: 'grow' }).getAttribute('data-tour-id')).toBe('1');
    expect(locate({ tour: 'goal-row', nth: 5 })).toBeNull();
  });

  it('scopes with within and filters with has, filling {{vars}}', () => {
    const vars = { goal: 'Hire two people' };
    const edit = locate({ within: { tour: 'goal-row', hasText: '{{goal}}' }, tour: 'edit' }, { vars });
    expect(edit.closest('tr').getAttribute('data-tour-id')).toBe('2');
    expect(locateAll({ tour: 'goal-row', has: { tour: 'edit' } })).toHaveLength(2);
    expect(fill('Row {{goal}}', vars)).toBe('Row Hire two people');
  });

  it('computes accessible names the way a reader would', () => {
    expect(accessibleName(document.getElementById('g'))).toBe('Goal name');
  });

  it('accepts a function', () => {
    expect(locateAll(() => document.querySelectorAll('button')[0])).toHaveLength(1);
  });
});
