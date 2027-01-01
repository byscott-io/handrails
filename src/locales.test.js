import { describe, it, expect, afterEach } from 'vitest';
import DEFAULTS from './defaults';
import { TRANSLATIONS, defaultTerm, configureTourHost, resetTourHost } from './host';

// Every handrails string in every language (#872): a missing key would fall
// back to English silently, so the gap has to fail here instead.
const placeholders = (text) => (String(text).match(/%\{\w+\}/g) || []).sort();

describe('handrails translations', () => {
  afterEach(() => { resetTourHost(); document.documentElement.lang = ''; });

  Object.entries(TRANSLATIONS).forEach(([lang, table]) => {
    it(`${lang} has exactly the English keys`, () => {
      expect(Object.keys(table).sort()).toEqual(Object.keys(DEFAULTS).sort());
    });

    it(`${lang} keeps every placeholder`, () => {
      const broken = Object.keys(DEFAULTS).filter((k) => placeholders(table[k]).join() !== placeholders(DEFAULTS[k]).join());
      expect(broken).toEqual([]);
    });
  });

  it("follows the page's <html lang>, a region included", () => {
    document.documentElement.lang = 'es-MX';
    expect(defaultTerm('handrails.tours.next')).toBe('Siguiente');
    expect(defaultTerm('handrails.tours.step_of', { n: 2, total: 5 })).toBe('Paso 2 de 5');
  });

  it('lets the host name the language, over the page', () => {
    document.documentElement.lang = 'es';
    configureTourHost({ locale: 'fr' });
    expect(defaultTerm('handrails.tours.next')).toBe('Suivant');
  });

  it('reads English for a language it lacks', () => {
    document.documentElement.lang = 'de';
    expect(defaultTerm('handrails.tours.next')).toBe('Next');
  });
});
