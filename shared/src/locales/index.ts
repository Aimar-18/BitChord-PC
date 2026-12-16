import es from './es.json';


export const catalogs: Record<string, Record<string, string>> = { es };
export const languages = [
  { value: 'es', label: 'Español' },
  { value: 'en', label: 'English' },
] as const;
export type Language = (typeof languages)[number]['value'];

export function isLanguage(value: unknown): value is Language {
  return languages.some((entry) => entry.value === value);
}

export function translated(code: string | undefined, text: string): string {
  const catalog = code && Object.hasOwn(catalogs, code) ? catalogs[code] : undefined;
  const value = catalog && Object.hasOwn(catalog, text) ? catalog[text] : undefined;
  return value?.trim() ? value : text;
}
