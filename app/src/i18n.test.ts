// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { resolveLanguage } from './i18n';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.resetModules();
});

it('recognizes regional Spanish and falls back to English', () => {
  expect(resolveLanguage('system', 'es-MX')).toBe('es');
  expect(resolveLanguage('system', 'es')).toBe('es');
  expect(resolveLanguage('system', 'fr')).toBe('en');
  expect(resolveLanguage('en', 'es-ES')).toBe('en');
  expect(resolveLanguage('es', 'en-US')).toBe('es');
});

it('uses the saved language after reload and preserves user content', async () => {
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
  const { setLanguage } = await import('./i18n');
  setLanguage('es');
  expect(reload).toHaveBeenCalledOnce();
  vi.resetModules();
  const spanish = await import('./i18n');
  expect(spanish.tr('Language')).toBe('Idioma');
  expect(spanish.tr('Play {0}', 'Home $&')).toBe('Reproducir Home $&');
  spanish.setLanguage('en');
  vi.resetModules();
  const english = await import('./i18n');
  expect(english.tr('Play {0}', 'Home')).toBe('Play Home');
});
