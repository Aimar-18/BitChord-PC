# Añadir un idioma a BitChord

La interfaz, los controles de escritorio y los encabezados de YouTube Music comparten el mismo catálogo.

1. Crea un archivo en esta carpeta con el código del idioma, por ejemplo `fr.json`. Usa las claves de `es.json` y traduce solo los valores. Puedes empezar con pocas entradas.
2. En `index.ts`, añade `import fr from './fr.json';`, incorpora `fr` a `catalogs` y añade `{ value: 'fr', label: 'Français' },` a `languages`. El selector y la detección del idioma del sistema usan ese registro.
3. Vuelve a compilar la aplicación y prueba el selector en Ajustes → Apariencia → Idioma.

```json
{
  "Home": "Accueil",
  "Play {0}": "Lire {0}",
  "yt:listen again": "Réécouter"
}
```

Conserva los marcadores como `{0}` y `{1}`. Puedes cambiar su posición. Si una clave falta o su valor está vacío, BitChord usa el texto original en inglés. Las claves con el prefijo `yt:` se escriben en minúsculas y solo se aplican a encabezados y categorías. Si falta una de ellas, se conserva el título recibido de YouTube.

El catálogo se incluye durante la compilación. Editar el JSON en GitHub no cambia una copia portátil ya compilada.
