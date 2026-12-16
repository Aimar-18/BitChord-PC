import es from './es.json';

export type LanguagePreference = 'system' | 'en' | 'es';
const key = 'bitchord:language';

function readLanguage(): LanguagePreference {
  const saved = globalThis.localStorage?.getItem(key);
  return saved === 'es' || saved === 'en' ? saved : 'system';
}

export function resolveLanguage(preference: LanguagePreference, system: string) {
  return preference === 'system' ? (/^es(?:-|$)/i.test(system) ? 'es' : 'en') : preference;
}

export const languagePreference = readLanguage();
export const language = resolveLanguage(languagePreference, typeof window === 'undefined' ? 'en' : window.navigator.language);

export function setLanguage(next: LanguagePreference) {
  localStorage.setItem(key, next);
  // Rebuild module-level navigation labels and settings options in the new language.
  window.location.reload();
}

export function tr(message: keyof typeof es, ...values: unknown[]): string {
  const template = language === 'es' ? es[message] : message;
  return template.replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)]));
}
