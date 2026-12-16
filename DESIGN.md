# Diseño de Ritmo

## Objetivo

Ritmo ocupa solo la zona central de la app personalizada. Spotify ya muestra la
biblioteca a la izquierda, la canción y las letras a la derecha y el reproductor
abajo. Mantener esos paneles nativos evita duplicarlos y deja más espacio a la
música guardada.

## Composición

```text
┌──────────────────────────────────────────────────────────┐
│ TU ESPACIO DE ESCUCHA                     Spotify conectado│
│ Vuelve a escuchar                                        │
├──────────────────────────────────────────────────────────┤
│ portada actual     canción, artista y reproducir          │
├──────────────────────────────────────────────────────────┤
│ Tu música                             buscar              │
│ Todo · Listas · Álbumes · Artistas · Podcasts             │
│ [colección] [colección] [colección] [colección]           │
│ [colección] [colección] [colección] [colección]           │
└──────────────────────────────────────────────────────────┘
```

## Sistema visual

- Fondo azul carbón con una luz verde menta suave detrás de la portada.
- Tarjetas discretas; la portada, el título y el estado de hover tienen una
  jerarquía clara.
- Coral se reserva para los acentos de Spotify visibles alrededor; menta marca
  las acciones principales de Ritmo.
- Inter con fallback a Segoe UI; títulos compactos y texto secundario legible.

## Interacción y datos

- La canción actual se lee del reproductor real de Spotify.
- Las listas vienen de la biblioteca de Spotify; no hay artistas o radios
  inventados para rellenar la pantalla.
- Buscar y filtrar oculta las tarjetas que no coinciden sin recrear el DOM,
  preservando hover y foco.
- La barra de reproducción y las letras siguen siendo las de Spotify y sus
  extensiones activas.
- Rust genera el contenido visible y escapa los metadatos. JavaScript mantiene
  el puente mínimo requerido por React y Spicetify.

## Referencia a Spotifast

Se tomaron como guía su separación entre contenido y controles y la actualización
de la interfaz basada en eventos. La adaptación usa el marco de Spotify ya
presente, por lo que Ritmo no vuelve a dibujar paneles que la app ya proporciona.
