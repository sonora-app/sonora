# SONORA

**Tu música, tu mundo, tu sonido.**

SONORA es una plataforma musical personal que reúne tu biblioteca local y, más adelante, fuentes online autorizadas en una experiencia única.

## Estado del proyecto

**Versión actual: 0.3.0 — Experiencia móvil**

- Interfaz original adaptable a escritorio y móvil.
- Navegación principal y reproductor persistente.
- Importación de archivos de audio desde el dispositivo.
- Biblioteca local guardada en IndexedDB.
- Reproducción, pausa, anterior/siguiente, progreso y volumen.
- Favoritos durante la sesión.
- Reproductor ampliado a pantalla completa con progreso, controles y modos de reproducción.
- Búsqueda accesible desde la navegación móvil.
- Navegación inferior y controles adaptados a zonas táctiles y áreas seguras del teléfono.
- Base instalable como PWA y caché inicial para la interfaz.

## Desarrollo local

Requisitos: Node.js 20 o superior.

```bash
npm install
npm run dev
```

Para comprobar la compilación:

```bash
npm run build
npm run preview
```

## Organización

- `src/App.tsx`: interfaz y experiencia principal.
- `src/library.ts`: persistencia local de audio con IndexedDB.
- `src/types.ts`: tipos compartidos.
- `src/styles.css`: sistema visual adaptable.
- `public/`: manifiesto, icono y service worker.

## Privacidad y fuentes

Los archivos importados se guardan en el almacenamiento local del navegador y no se envían a SONORA. La compatibilidad de reproducción depende del navegador y del formato. Las futuras integraciones online se limitarán a servicios y contenidos con acceso autorizado.

## Hoja de ruta

- **0.1** Fundamentos, identidad y PWA.
- **0.2** Biblioteca local avanzada y gestión de metadatos.
- **0.3** Reproductor ampliado y experiencia móvil.
- **0.4** Playlists y favoritos persistentes.
- **0.4** Playlists y favoritos persistentes.
- **0.5** Importación y exportación de listas.
- **0.6** Fuentes online autorizadas.
- **0.7** Descargas offline compatibles con licencias y permisos.
- **1.0** Lanzamiento estable.
