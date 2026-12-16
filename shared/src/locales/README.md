# Adding a language to BitChord

The app, desktop controls, and YouTube Music section headings share one translation catalog per language.

1. Create a JSON file in this folder using the language code as its name, such as `fr.json` for French. Copy the keys from `es.json` and translate only the values. You can start with a few entries.
2. In `index.ts`, add `import fr from './fr.json';`, include `fr` in `catalogs`, and add `{ value: 'fr', label: 'Français' },` to `languages`. Both the language menu and system language detection use this list.
3. Rebuild the app and test the new language under **Settings → Appearance → Language**.

## Example French catalog

```json
{
  "Home": "Accueil",
  "Play {0}": "Lire {0}",
  "yt:listen again": "Réécouter"
}
```

Keep placeholders such as `{0}` and `{1}`. You can move them to suit the word order of the target language.

BitChord falls back to the original English text when a translation is missing or blank. Lowercase keys prefixed with `yt:` apply only to YouTube Music headings and categories. If a translation is missing, BitChord keeps the title YouTube supplied.

BitChord bundles the catalog at build time. Rebuild the portable app to include changes made on GitHub.
