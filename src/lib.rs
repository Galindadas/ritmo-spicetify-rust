use core::{fmt::Write as _, ptr, slice};

const OUTPUT_CAPACITY: usize = 512 * 1024;
static mut OUTPUT: [u8; OUTPUT_CAPACITY] = [0; OUTPUT_CAPACITY];
static mut OUTPUT_LENGTH: u32 = 0;

#[unsafe(no_mangle)]
pub extern "C" fn alloc(length: u32) -> u32 {
    let buffer = vec![0_u8; length as usize].into_boxed_slice();
    Box::into_raw(buffer) as *mut u8 as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn dealloc(pointer: u32, length: u32) {
    if pointer == 0 || length == 0 { return; }
    unsafe {
        let slice = ptr::slice_from_raw_parts_mut(pointer as *mut u8, length as usize);
        drop(Box::from_raw(slice));
    }
}

fn read_utf8(pointer: u32, length: u32) -> String {
    if pointer == 0 || length == 0 { return String::new(); }
    let bytes = unsafe { slice::from_raw_parts(pointer as *const u8, length as usize) };
    String::from_utf8_lossy(bytes).into_owned()
}

fn escape_html(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for character in value.chars() {
        match character {
            '&' => escaped.push_str("&amp;"), '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"), '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&#39;"), _ => escaped.push(character),
        }
    }
    escaped
}

fn publish(html: String) -> u32 {
    let length = html.len().min(OUTPUT_CAPACITY);
    unsafe {
        let destination = ptr::addr_of_mut!(OUTPUT).cast::<u8>();
        ptr::copy_nonoverlapping(html.as_ptr(), destination, length);
        ptr::addr_of_mut!(OUTPUT_LENGTH).write(length as u32);
        destination as u32
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn output_len() -> u32 { unsafe { ptr::addr_of!(OUTPUT_LENGTH).read() } }

#[unsafe(no_mangle)]
pub extern "C" fn render_library_item(
    title_pointer: u32, title_length: u32, subtitle_pointer: u32, subtitle_length: u32,
    uri_pointer: u32, uri_length: u32, cover_pointer: u32, cover_length: u32,
) -> u32 {
    let title = escape_html(&read_utf8(title_pointer, title_length));
    let kind = read_utf8(subtitle_pointer, subtitle_length);
    let subtitle = match kind.as_str() {
        "Liked" => "Biblioteca".to_owned(),
        "Episodes" => "Episodios guardados".to_owned(),
        _ => escape_html(&kind),
    };
    let uri = escape_html(&read_utf8(uri_pointer, uri_length));
    let cover = read_utf8(cover_pointer, cover_length);
    let art = render_cover_markup(&cover, "<span aria-hidden='true'>♫</span>");
    let mut html = String::with_capacity(640);
    let _ = write!(html,
        "<button class='ritmo-card' data-uri='{uri}' data-kind='{subtitle}' data-filter-text='{title} {subtitle}' title='{title}'>\
         <span class='ritmo-card-art'>{art}<span class='ritmo-card-play' aria-hidden='true'>▶</span></span>\
         <span class='ritmo-card-title'>{title}</span><span class='ritmo-card-subtitle'>{subtitle}</span></button>");
    publish(html)
}

fn render_entity_link_html(name: &str, uri: &str, kind: &str) -> String {
    let name = escape_html(name);
    let uri = escape_html(uri);
    if matches!(kind, "artist" | "album") && uri.starts_with(&format!("spotify:{kind}:")) {
        format!("<button class='ritmo-entity-link ritmo-{kind}-link' data-open-{kind}='{uri}' aria-label='Abrir {kind} {name}'>{name}</button>")
    } else {
        format!("<span class='ritmo-entity-link'>{name}</span>")
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn render_entity_link(
    name_pointer: u32, name_length: u32, uri_pointer: u32, uri_length: u32,
    kind_pointer: u32, kind_length: u32,
) -> u32 {
    let name = read_utf8(name_pointer, name_length);
    let uri = read_utf8(uri_pointer, uri_length);
    let kind = read_utf8(kind_pointer, kind_length);
    publish(render_entity_link_html(&name, &uri, &kind))
}

fn append_track_item_html(
    out: &mut String,
    title: &str, artist_markup: &str, album_markup: &str,
    uri: &str, cover: &str, index: u32, duration_ms: u32,
) {
    let title = escape_html(title);
    let uri = escape_html(uri);
    let seconds = duration_ms / 1000;
    let duration = if duration_ms > 0 {
        format!("{}:{:02}", seconds / 60, seconds % 60)
    } else { String::new() };
    let art = if cover.starts_with("https://") || cover.starts_with("http://") {
        format!("<img src='{}' alt='' loading='lazy'>", escape_html(cover))
    } else { "<span aria-hidden='true'>♫</span>".to_owned() };
    let _ = write!(out,
        "<article class='ritmo-track' data-track-row data-track-uri='{uri}'>\
         <button type='button' class='ritmo-track-index' data-track-select='{index}' aria-label='Seleccionar {title}' aria-pressed='false'>{index}</button>\
         <button class='ritmo-track-art' data-play-track='{uri}' aria-label='Reproducir {title}'>{art}</button>\
         <span class='ritmo-track-copy'><button class='ritmo-track-title' data-play-track='{uri}'>{title}</button><small>{artist_markup}</small></span><span class='ritmo-track-album'>{album_markup}</span>\
         <span class='ritmo-track-duration'>{duration}</span><button class='ritmo-track-play' data-play-track='{uri}' aria-label='Reproducir {title}'>▶</button></article>");
}

#[unsafe(no_mangle)]
pub extern "C" fn render_track_item(
    title_pointer: u32, title_length: u32, artist_markup_pointer: u32, artist_markup_length: u32,
    album_markup_pointer: u32, album_markup_length: u32, uri_pointer: u32, uri_length: u32,
    cover_pointer: u32, cover_length: u32, index: u32, duration_ms: u32,
) -> u32 {
    let title = read_utf8(title_pointer, title_length);
    let artist_markup = read_utf8(artist_markup_pointer, artist_markup_length);
    let album_markup = read_utf8(album_markup_pointer, album_markup_length);
    let uri = read_utf8(uri_pointer, uri_length);
    let cover = read_utf8(cover_pointer, cover_length);
    let mut html = String::with_capacity(560);
    append_track_item_html(&mut html, &title, &artist_markup, &album_markup, &uri, &cover, index, duration_ms);
    publish(html)
}

fn render_tracks_batch_str(raw: &str) -> String {
    let mut html = String::with_capacity(raw.len() * 4);
    for line in raw.lines() {
        if line.is_empty() { continue; }
        let mut cols = line.splitn(8, '\t');
        let position: u32 = cols.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let duration_ms: u32 = cols.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let uri = cols.next().unwrap_or("");
        let cover = cols.next().unwrap_or("");
        let title = cols.next().unwrap_or("");
        let album_name = cols.next().unwrap_or("");
        let album_uri = cols.next().unwrap_or("");
        let artists_raw = cols.next().unwrap_or("");

        let mut artist_markup = String::new();
        for (idx, pair) in artists_raw.split('\x1f').enumerate() {
            if idx > 0 { artist_markup.push_str(", "); }
            let (a_name, a_uri) = pair.split_once('\x1e').unwrap_or((pair, ""));
            artist_markup.push_str(&render_entity_link_html(a_name, a_uri, "artist"));
        }
        let album_markup = render_entity_link_html(album_name, album_uri, "album");
        append_track_item_html(&mut html, title, &artist_markup, &album_markup, uri, cover, position, duration_ms);
    }
    html
}

#[unsafe(no_mangle)]
pub extern "C" fn render_tracks_batch(records_pointer: u32, records_length: u32) -> u32 {
    let raw = read_utf8(records_pointer, records_length);
    publish(render_tracks_batch_str(&raw))
}

#[unsafe(no_mangle)]
pub extern "C" fn render_detail(
    title_pointer: u32, title_length: u32, subtitle_pointer: u32, subtitle_length: u32,
    cover_pointer: u32, cover_length: u32, kind_pointer: u32, kind_length: u32,
) -> u32 {
    let title = escape_html(&read_utf8(title_pointer, title_length));
    let subtitle = escape_html(&read_utf8(subtitle_pointer, subtitle_length));
    let kind = escape_html(&read_utf8(kind_pointer, kind_length));
    let (label, items, item, secondary) = match kind.as_str() {
        "Show" => ("Podcast", "Episodios", "Episodio", "Programa"),
        "Episodes" => ("Episodios guardados", "Episodios", "Episodio", "Programa"),
        "Liked" => ("Biblioteca", "Canciones", "Canción", "Álbum"),
        "Playlist" => ("Playlist", "Canciones", "Canción", "Álbum"),
        "Artist" => ("Artista", "Canciones", "Canción", "Álbum"),
        "Album" => ("Álbum", "Canciones", "Canción", "Álbum"),
        _ => (kind.as_str(), "Canciones", "Canción", "Álbum"),
    };
    let open_native = "<button type='button' class='ritmo-detail-btn' data-action='open-native'>Abrir en Spotify ↗</button>";
    let collection_actions = if kind != "Liked" && kind != "Episodes" {
        "<button type='button' class='ritmo-detail-btn' data-action='shuffle-context'>⇄ <span>Aleatorio</span></button>\
         <button type='button' class='ritmo-detail-btn' data-action='toggle-save-collection' data-save-collection>♡ <span>Guardar en biblioteca</span></button>\
         <button type='button' class='ritmo-detail-btn' data-action='copy-link'>⎘ <span>Copiar enlace</span></button>"
    } else {
        "<button type='button' class='ritmo-detail-btn' data-action='shuffle-context'>⇄ <span>Aleatorio</span></button>"
    };
    let items_lower = items.to_lowercase();
    let cover = read_utf8(cover_pointer, cover_length);
    let art = render_cover_markup(&cover, "<span aria-hidden='true'>♫</span>");
    let mut html = String::with_capacity(4096);
    let _ = write!(html,
        "<section class='ritmo-detail' data-collection-kind='{kind}'><button class='ritmo-back' data-action='back'>‹ <span>Tu música</span></button>\
         <header class='ritmo-detail-hero'><div class='ritmo-detail-cover'>{art}</div><div class='ritmo-detail-copy'>\
         <p class='ritmo-eyebrow'>{label}</p><h1 tabindex='-1'>{title}</h1><p class='ritmo-detail-byline'>{subtitle}</p>\
         </div></header><div class='ritmo-detail-actions'><button class='ritmo-detail-play' data-action='play-context'>▶ <span>Reproducir</span></button>{collection_actions}{open_native}</div>\
         <div class='ritmo-track-heading'><h2>{items} <small data-track-count></small></h2>\
         <div class='ritmo-selection-actions'><span data-selection-count>0 seleccionadas</span>\
         <button data-action='select-all'>Seleccionar todas</button><button data-action='queue-selected' disabled data-queue-selected>Añadir a la cola</button></div></div>\
         <label class='ritmo-search ritmo-track-search'><span aria-hidden='true'>⌕</span><input type='search' data-track-search aria-label='Filtrar {items_lower}' placeholder='Filtrar {items_lower}'></label>\
         <div class='ritmo-track-columns' aria-hidden='true'><span class='ritmo-track-column-title'>{item}</span><span class='ritmo-track-album'>{secondary}</span><span class='ritmo-track-duration'>Tiempo</span></div>\
         <div class='ritmo-track-list' data-track-list></div>\
         <div class='ritmo-library-pagination'><button type='button' data-action='track-more' data-track-more hidden>Mostrar más {items_lower}</button></div>\
         <p class='ritmo-empty' data-track-no-results hidden>No hay {items_lower} que coincidan con el filtro.</p>\
         <p class='ritmo-empty' data-detail-empty hidden>No se encontraron {items_lower} para mostrar.</p>\
         <section class='ritmo-detail-releases' data-detail-releases hidden><h2>{}</h2><div class='ritmo-grid'></div></section></section>",
        if kind == "Artist" { "Discografía" } else { "Más de este artista" });
    publish(html)
}

#[unsafe(no_mangle)]
pub extern "C" fn render_lyric_line(
    text_pointer: u32, text_length: u32, index: u32, active: u32,
) -> u32 {
    let text = escape_html(&read_utf8(text_pointer, text_length));
    let class = if active == 1 { "ritmo-lyric-line is-active" } else { "ritmo-lyric-line" };
    let mut html = String::with_capacity(text.len() + 160);
    let _ = write!(html,
        "<p class='{class}' data-lyric-index='{index}' aria-current='{}'>{text}</p>",
        if active == 1 { "true" } else { "false" });
    publish(html)
}

#[unsafe(no_mangle)]
pub extern "C" fn render_lyrics_panel(
    title_pointer: u32, title_length: u32, lines_pointer: u32, lines_length: u32,
    active_pointer: u32, active_length: u32,
) -> u32 {
    let title = escape_html(&read_utf8(title_pointer, title_length));
    let active = escape_html(&read_utf8(active_pointer, active_length));
    let lines = read_utf8(lines_pointer, lines_length);
    let body = if lines.is_empty() {
        "<p class='ritmo-lyrics-empty'>Las letras aparecerán cuando Spicy Lyrics las cargue en «Vista Sonando».</p>".to_owned()
    } else { lines };
    let mut html = String::with_capacity(1024 + body.len());
    let _ = write!(html,
        "<section class='ritmo-lyrics' data-lyrics-panel aria-label='Letras sincronizadas'>\
         <header><div><p class='ritmo-eyebrow'>LETRAS</p><h2>{title}</h2></div>\
         <span class='ritmo-lyrics-sync'><i></i>{active}</span></header>\
         <div class='ritmo-lyrics-viewport' data-lyrics-content>{body}</div></section>");
    publish(html)
}

#[unsafe(no_mangle)]
pub extern "C" fn render_sidebar() -> u32 {
    publish("<section class='ritmo-side-panel' aria-label='Biblioteca de Ritmo'>\
      <header><h2>Tu biblioteca</h2><button type='button' data-ritmo-side-native>Ver en Spotify</button></header>\
      <label class='ritmo-search'><span aria-hidden='true'>⌕</span><input type='search' data-ritmo-side-query aria-label='Buscar en la biblioteca lateral' placeholder='Buscar en tu biblioteca'></label>\
      <div class='ritmo-side-filters' aria-label='Tipos de contenido'>\
        <button type='button' data-ritmo-side-kind='all' aria-pressed='true'>Todo</button><button type='button' data-ritmo-side-kind='playlist'>Listas</button>\
        <button type='button' data-ritmo-side-kind='album'>Álbumes</button><button type='button' data-ritmo-side-kind='artist'>Artistas</button>\
        <button type='button' data-ritmo-side-kind='show'>Podcasts</button>\
      </div>\
      <div class='ritmo-side-scroll'><div data-ritmo-side-items></div><p data-ritmo-side-status role='status'></p>\
      <button type='button' class='ritmo-side-more' data-ritmo-side-more hidden>Mostrar más</button></div>\
    </section>".to_owned())
}

#[unsafe(no_mangle)]
pub extern "C" fn render_sidebar_item(
    name_pointer: u32, name_length: u32, uri_pointer: u32, uri_length: u32,
    image_pointer: u32, image_length: u32, kind_pointer: u32, kind_length: u32,
) -> u32 {
    let name = escape_html(&read_utf8(name_pointer, name_length));
    let uri = escape_html(&read_utf8(uri_pointer, uri_length));
    let image = read_utf8(image_pointer, image_length);
    let kind = read_utf8(kind_pointer, kind_length);
    let label = match kind.as_str() {
        "playlist" => "Lista",
        "album" => "Álbum",
        "artist" => "Artista",
        "show" => "Podcast",
        "episodes" => "Episodios guardados",
        "liked" => "Biblioteca",
        _ => "Biblioteca",
    };
    let art = if image.starts_with("https://") || image.starts_with("http://") {
        format!("<img src='{}' alt='' loading='lazy'>", escape_html(&image))
    } else { "<span aria-hidden='true'>♫</span>".to_owned() };
    publish(format!("<button type='button' class='ritmo-side-item' data-ritmo-side-uri='{uri}' title='{name}'>\
      <span class='ritmo-side-art' data-kind='{kind}'>{art}</span><span class='ritmo-side-copy'><b>{name}</b><small>{label}</small></span></button>"))
}

#[unsafe(no_mangle)]
pub extern "C" fn render_theme_picker() -> u32 {
    let mut html = String::from("<section class='ritmo-theme-picker' data-ritmo-theme-picker hidden aria-labelledby='ritmo-theme-title'>\
        <header><h2 id='ritmo-theme-title' tabindex='-1'>Tema de Ritmo</h2>\
        <button type='button' class='ritmo-side-switch' data-action='close-theme'>Cerrar</button></header>\
        <div class='ritmo-theme-options' role='group' aria-label='Temas disponibles'>");
    for (id, name) in [
        ("violeta", "Violeta"),
        ("oscuro", "Oscuro"),
        ("blanco", "Blanco"),
        ("jade", "Jade"),
        ("oceano", "Océano"),
        ("carmesi", "Carmesí"),
        ("ambar", "Ámbar"),
        ("nordico", "Nórdico"),
        ("medianoche", "Medianoche"),
        ("crema", "Crema"),
    ] {
        let _ = write!(html, "<button type='button' class='ritmo-theme-option' data-ritmo-theme='{id}' aria-pressed='false'>\
            <span class='ritmo-theme-swatch' aria-hidden='true'><i></i><i></i></span><span>{name}</span></button>");
    }
    html.push_str("</div></section>");
    publish(html)
}

#[unsafe(no_mangle)]
pub extern "C" fn render_transport() -> u32 {
    publish("<section class='ritmo-transport' aria-label='Controles de Ritmo'>\
      <button type='button' class='ritmo-transport-title' data-transport-title data-action='open-current-track'>Ritmo</button>\
      <div class='ritmo-transport-buttons'>\
        <button type='button' data-action='toggle-shuffle' aria-pressed='false' aria-label='Aleatorio' title='Aleatorio'>⇄</button>\
        <button type='button' data-action='previous' aria-label='Pista anterior' title='Pista anterior'>⏮</button>\
        <button type='button' class='ritmo-transport-play' data-action='transport-play' aria-label='Reproducir' title='Reproducir'>▶</button>\
        <button type='button' data-action='next' aria-label='Pista siguiente' title='Pista siguiente'>⏭</button>\
        <button type='button' data-action='toggle-like' data-transport-like aria-pressed='false' aria-label='Guardar en Me gusta' title='Guardar en Me gusta'>♡</button>\
      </div>\
      <div class='ritmo-transport-extras'>\
        <button type='button' class='ritmo-update-pill' data-action='open-update' data-ritmo-update hidden>Actualizar</button>\
        <button type='button' class='ritmo-side-switch' data-action='toggle-lyrics' aria-pressed='false'>Letras</button>\
        <button type='button' class='ritmo-side-switch' data-action='toggle-sidebar' aria-pressed='false' hidden>Biblioteca</button>\
      </div>\
    </section>".to_owned())
}

fn render_cover_markup(cover: &str, fallback: &str) -> String {
    let urls: Vec<&str> = cover
        .lines()
        .map(str::trim)
        .filter(|line| line.starts_with("https://") || line.starts_with("http://"))
        .take(4)
        .collect();
    if urls.len() >= 4 {
        let mut html = String::from("<span class='ritmo-cover-mosaic' aria-hidden='true'>");
        for url in urls {
            let _ = write!(html, "<img src='{}' alt='' loading='lazy'>", escape_html(url));
        }
        html.push_str("</span>");
        return html;
    }
    if let Some(first) = urls.first() {
        return format!("<img src='{}' alt='' loading='lazy'>", escape_html(first));
    }
    fallback.to_owned()
}

fn render_hero_playing_subtitle_str(track: &str, artist_markup: &str) -> String {
    let clean_track = track.trim();
    if clean_track.is_empty() { return artist_markup.to_owned(); }
    let escaped_track = escape_html(clean_track);
    if artist_markup.trim().is_empty() {
        return format!("<span class='ritmo-hero-track'>Sonando: {escaped_track}</span>");
    }
    format!("<span class='ritmo-hero-track'>Sonando: {escaped_track}</span><span aria-hidden='true'>·</span>{artist_markup}")
}

#[unsafe(no_mangle)]
pub extern "C" fn render_hero_playing_subtitle(
    track_pointer: u32, track_length: u32,
    artist_markup_pointer: u32, artist_markup_length: u32,
) -> u32 {
    let track = read_utf8(track_pointer, track_length);
    let artist_markup = read_utf8(artist_markup_pointer, artist_markup_length);
    publish(render_hero_playing_subtitle_str(&track, &artist_markup))
}

/// Render only Ritmo's central page. Spotify supplies the surrounding shell,
/// library, lyrics panel, and playback bar.
#[unsafe(no_mangle)]
pub extern "C" fn render(
    title_pointer: u32, title_length: u32, artist_markup_pointer: u32, artist_markup_length: u32,
    cover_pointer: u32, cover_length: u32,
    _progress_ms: u32, _duration_ms: u32, is_playing: u32, is_liked: u32,
    _shuffle: u32, _repeat_mode: u32, _volume: u32,
    now_label_pointer: u32, now_label_length: u32,
) -> u32 {
    let raw_title = read_utf8(title_pointer, title_length);
    let title = escape_html(if raw_title.trim().is_empty() { "Elige algo para escuchar" } else { &raw_title });
    let artist_markup = read_utf8(artist_markup_pointer, artist_markup_length);
    let cover = read_utf8(cover_pointer, cover_length);
    let artwork = render_cover_markup(&cover, "<span class='ritmo-hero-note' aria-hidden='true'>♫</span>");
    let raw_label = read_utf8(now_label_pointer, now_label_length);
    let now_label = escape_html(if raw_label.trim().is_empty() { "En reproducción" } else { raw_label.trim() });
    let play_icon = if is_playing == 1 { "Ⅱ" } else { "▶" };
    let play_label = if is_playing == 1 { "Pausar" } else { "Reproducir" };
    let liked_pressed = if is_liked == 1 { "true" } else { "false" };
    let liked_icon = if is_liked == 1 { "♥" } else { "♡" };
    let liked_label = if is_liked == 1 { "Quitar de Me gusta" } else { "Guardar en Me gusta" };
    let artist_markup = if artist_markup.is_empty() {
        "<span class='ritmo-artist-link'>Tu música te espera</span>".to_owned()
    } else { artist_markup };

    let mut html = String::with_capacity(8192);
    let _ = write!(html,
        "<section class='ritmo-page' aria-label='Ritmo'>\
         <section class='ritmo-hero' aria-label='Reproducción actual'><div class='ritmo-hero-art'>{artwork}</div>\
         <div class='ritmo-hero-copy'><p class='ritmo-now-label'>{now_label}</p><h2><button type='button' class='ritmo-hero-title-btn' data-action='open-current-track'>{title}</button></h2><p class='ritmo-artist'>{artist_markup}</p>\
         <div class='ritmo-hero-actions'><button class='ritmo-play' data-action='play' aria-label='{play_label}' title='{play_label}'>{play_icon}<span>{play_label}</span></button>\
         <button type='button' class='ritmo-like' data-action='toggle-like' aria-pressed='{liked_pressed}' aria-label='{liked_label}' title='{liked_label}'>{liked_icon}</button></div></div>\
         </section>\
         <section class='ritmo-library'><div class='ritmo-section-top'><h1>Tu música</h1>\
         <div class='ritmo-library-tools'><label class='ritmo-search'><span aria-hidden='true'>⌕</span><input type='search' data-library-search placeholder='Buscar en tu música' aria-label='Buscar en tu música'></label>\
         <div class='ritmo-view-switch' role='group' aria-label='Vista de la biblioteca'><button type='button' data-library-view='covers' aria-pressed='true'>Carátulas</button><button type='button' data-library-view='list' aria-pressed='false'>Lista</button></div></div></div>\
         <nav class='ritmo-filters' aria-label='Filtrar música'><button class='is-active' data-filter-kind='all'>Todo</button>\
         <button data-filter-kind='playlist'>Listas</button><button data-filter-kind='album'>Álbumes</button>\
         <button data-filter-kind='artist'>Artistas</button><button data-filter-kind='show'>Podcasts</button></nav>\
         <div class='ritmo-grid' data-library-grid></div>\
         <p class='ritmo-empty' data-empty hidden>Todavía no hay elementos que mostrar.</p>\
         <div class='ritmo-library-pagination'><p class='ritmo-count' data-library-count aria-live='polite'></p>\
         <button type='button' data-action='library-more' data-library-more hidden>Mostrar más</button></div></section>\
         </section>");
    publish(html)
}

fn is_newer_version_str(remote: &str, local: &str) -> bool {
    let mut a = remote.trim().trim_start_matches(['v', 'V']).split('.');
    let mut b = local.trim().trim_start_matches(['v', 'V']).split('.');
    loop {
        let pa = a.next();
        let pb = b.next();
        if pa.is_none() && pb.is_none() { return false; }
        let va: u32 = pa.and_then(|s| s.parse().ok()).unwrap_or(0);
        let vb: u32 = pb.and_then(|s| s.parse().ok()).unwrap_or(0);
        if va != vb { return va > vb; }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn is_newer_version(
    remote_pointer: u32, remote_length: u32, local_pointer: u32, local_length: u32,
) -> u32 {
    let remote = read_utf8(remote_pointer, remote_length);
    let local = read_utf8(local_pointer, local_length);
    u32::from(is_newer_version_str(&remote, &local))
}

fn parse_lrc_str(raw: &str) -> String {
    let mut entries: Vec<(u32, String)> = Vec::new();
    for line in raw.lines() {
        let mut rest = line.trim();
        let mut times: Vec<u32> = Vec::new();
        while rest.starts_with('[') {
            let Some(end) = rest.find(']') else { break; };
            let tag = &rest[1..end];
            if let Some((min_str, sec_str)) = tag.split_once(':') {
                if let Ok(min) = min_str.trim().parse::<u32>() {
                    let (sec_part, ms_part) = sec_str.split_once('.').unwrap_or((sec_str, ""));
                    if let Ok(sec) = sec_part.trim().parse::<u32>() {
                        let ms_digits = ms_part.trim();
                        let ms = if ms_digits.is_empty() {
                            0
                        } else {
                            let val = ms_digits.chars().take(3).collect::<String>();
                            let parsed = val.parse::<u32>().unwrap_or(0);
                            match val.len() {
                                1 => parsed * 100,
                                2 => parsed * 10,
                                _ => parsed,
                            }
                        };
                        times.push((min * 60 + sec) * 1000 + ms);
                        rest = rest[end + 1..].trim_start();
                        continue;
                    }
                }
            }
            break;
        }
        let text = rest.replace(['\r', '\n', '\t'], " ").trim().to_owned();
        if !text.is_empty() {
            for t in times {
                entries.push((t, text.clone()));
            }
        }
    }
    entries.sort_by_key(|(t, _)| *t);
    let mut out = String::with_capacity(raw.len());
    for (t, text) in entries {
        let _ = writeln!(out, "{t}\t{text}");
    }
    out
}

#[unsafe(no_mangle)]
pub extern "C" fn parse_lrc(lrc_pointer: u32, lrc_length: u32) -> u32 {
    let raw = read_utf8(lrc_pointer, lrc_length);
    publish(parse_lrc_str(&raw))
}

#[unsafe(no_mangle)]
pub extern "C" fn render_update_modal(
    installed_pointer: u32, installed_length: u32,
    available_pointer: u32, available_length: u32,
    notes_pointer: u32, notes_length: u32,
    command_pointer: u32, command_length: u32,
    url_pointer: u32, url_length: u32,
    is_es: u32,
) -> u32 {
    let installed = escape_html(&read_utf8(installed_pointer, installed_length));
    let available = escape_html(&read_utf8(available_pointer, available_length));
    let raw_notes = read_utf8(notes_pointer, notes_length);
    let notes = escape_html(if raw_notes.trim().is_empty() {
        if is_es == 1 {
            "Mejoras visuales, correcciones y optimizaciones de rendimiento."
        } else {
            "Visual improvements, fixes, and performance optimizations."
        }
    } else {
        raw_notes.trim()
    });
    let command = escape_html(&read_utf8(command_pointer, command_length));
    let raw_url = read_utf8(url_pointer, url_length);
    let url = if raw_url.starts_with("https://") || raw_url.starts_with("http://") {
        escape_html(&raw_url)
    } else {
        "#".to_owned()
    };
    let (lbl_inst, lbl_avail, lbl_notes, lbl_steps, steps_body, lbl_copy, lbl_rel) = if is_es == 1 {
        (
            "Versión instalada:", "Disponible:", "Novedades", "Cómo actualizar (2 pasos)",
            "1. Pulsa <b>Copiar comando automático</b>.<br>2. Abre PowerShell (<code>Win + R</code> → <code>powershell</code>) y pégalo.",
            "Copiar comando automático", "Abrir Release en GitHub",
        )
    } else {
        (
            "Installed version:", "Available:", "What's new", "How to update (2 steps)",
            "1. Click <b>Copy auto-update command</b>.<br>2. Open PowerShell (<code>Win + R</code> → <code>powershell</code>) and paste it.",
            "Copy auto-update command", "Open GitHub Release",
        )
    };
    let mut html = String::with_capacity(1024);
    let _ = write!(
        html,
        "<p style='margin:0 0 10px'>{lbl_inst} <b>v{installed}</b> → {lbl_avail} <b>v{available}</b></p>\
         <p style='margin:0 0 6px;font-weight:700'>{lbl_notes}</p>\
         <p style='margin:0 0 12px;opacity:.85;white-space:pre-line'>{notes}</p>\
         <p style='margin:0 0 6px;font-weight:700'>{lbl_steps}</p>\
         <p style='margin:0 0 8px;opacity:.85'>{steps_body}</p>\
         <pre style='margin:0 0 14px;padding:8px 10px;border:1px solid var(--ritmo-line);border-radius:8px;background:var(--ritmo-base);font-size:11px;overflow:auto;user-select:all'>{command}</pre>\
         <div style='display:flex;flex-wrap:wrap;gap:8px'>\
         <button type='button' data-copy-update style='padding:8px 14px;border:0;border-radius:999px;background:var(--ritmo-accent);color:var(--ritmo-on-accent);font-weight:700;cursor:pointer'>{lbl_copy}</button>\
         <a href='{url}' target='_blank' rel='noopener noreferrer' style='padding:8px 14px;border:1px solid var(--ritmo-line);border-radius:999px;color:var(--ritmo-text);text-decoration:none;font-weight:600'>{lbl_rel}</a>\
         </div>"
    );
    publish(html)
}

fn extract_entity_uri_str(raw: &str, kind: &str) -> String {
    let kind = kind.to_ascii_lowercase();
    if kind.is_empty() || raw.is_empty() {
        return String::new();
    }
    let lower = raw.to_ascii_lowercase();
    let spotify_prefix = format!("spotify:{kind}:");
    let web_prefix = format!("open.spotify.com/{kind}/");
    let rest = if let Some(idx) = lower.find(&spotify_prefix) {
        &raw[idx + spotify_prefix.len()..]
    } else if let Some(idx) = lower.find(&web_prefix) {
        &raw[idx + web_prefix.len()..]
    } else {
        return String::new();
    };
    let id: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
    if id.is_empty() { String::new() } else { format!("spotify:{kind}:{id}") }
}

#[unsafe(no_mangle)]
pub extern "C" fn extract_entity_uri(
    raw_pointer: u32, raw_length: u32, kind_pointer: u32, kind_length: u32,
) -> u32 {
    let raw = read_utf8(raw_pointer, raw_length);
    let kind = read_utf8(kind_pointer, kind_length);
    publish(extract_entity_uri_str(&raw, &kind))
}

fn normalize_image_url_str(source: &str) -> String {
    let trimmed = source.trim();
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("https://") || lower.starts_with("http://") {
        return trimmed.to_owned();
    }
    let rest = if let Some(r) = trimmed.strip_prefix("spotify:image:") {
        r
    } else if let Some(r) = trimmed.strip_prefix("image://") {
        r
    } else {
        return String::new();
    };
    if !rest.is_empty() && rest.chars().all(|c| c.is_ascii_alphanumeric()) {
        format!("https://i.scdn.co/image/{rest}")
    } else {
        String::new()
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn normalize_image_url(raw_pointer: u32, raw_length: u32) -> u32 {
    let source = read_utf8(raw_pointer, raw_length);
    publish(normalize_image_url_str(&source))
}

fn fold_search_text(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let mapped = match ch {
            'á' | 'à' | 'ä' | 'â' | 'ã' | 'Á' | 'À' | 'Ä' | 'Â' | 'Ã' => 'a',
            'é' | 'è' | 'ë' | 'ê' | 'É' | 'È' | 'Ë' | 'Ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' | 'Í' | 'Ì' | 'Ï' | 'Î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' | 'Ó' | 'Ò' | 'Ö' | 'Ô' | 'Õ' => 'o',
            'ú' | 'ù' | 'ü' | 'û' | 'Ú' | 'Ù' | 'Ü' | 'Û' => 'u',
            'ñ' | 'Ñ' => 'n',
            'ç' | 'Ç' => 'c',
            _ => ch.to_ascii_lowercase(),
        };
        out.push(mapped);
    }
    out
}

fn matches_search_str(haystack: &str, query: &str) -> bool {
    let folded_query = fold_search_text(query);
    let terms: Vec<&str> = folded_query.split_whitespace().collect();
    if terms.is_empty() {
        return true;
    }
    let folded_haystack = fold_search_text(haystack);
    terms.iter().all(|term| folded_haystack.contains(term))
}

#[unsafe(no_mangle)]
pub extern "C" fn matches_search(
    haystack_pointer: u32, haystack_length: u32, query_pointer: u32, query_length: u32,
) -> u32 {
    let haystack = read_utf8(haystack_pointer, haystack_length);
    let query = read_utf8(query_pointer, query_length);
    u32::from(matches_search_str(&haystack, &query))
}

#[unsafe(no_mangle)]
pub extern "C" fn render_detail_status(
    loading: u32, is_show: u32, error_pointer: u32, error_length: u32,
) -> u32 {
    if loading == 1 {
        let what = if is_show == 1 { "episodios" } else { "canciones" };
        publish(format!("<p class='ritmo-detail-loading'>Cargando {what}…</p>"))
    } else {
        let err = read_utf8(error_pointer, error_length);
        if err.is_empty() {
            publish(String::new())
        } else {
            publish(format!("<p class='ritmo-detail-error'>{}</p>", escape_html(&err)))
        }
    }
}

fn collection_category_str(kind: &str) -> String {
    match kind.trim() {
        "Liked" => "playlist".to_owned(),
        "Episodes" => "show".to_owned(),
        other => other.to_ascii_lowercase(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn collection_category(kind_pointer: u32, kind_length: u32) -> u32 {
    let kind = read_utf8(kind_pointer, kind_length);
    publish(collection_category_str(&kind))
}

fn format_time_str(ms: u32) -> String {
    let total_seconds = ms / 1000;
    format!("{:02}:{:02}", total_seconds / 60, total_seconds % 60)
}

#[unsafe(no_mangle)]
pub extern "C" fn format_time(ms: u32) -> u32 {
    publish(format_time_str(ms))
}

fn render_library_item_html(name: &str, kind: &str, uri: &str, image: &str) -> String {
    let title = escape_html(name);
    let subtitle = escape_html(kind);
    let target = escape_html(uri);
    let art = if image.starts_with("https://") || image.starts_with("http://") {
        format!("<img src='{}' alt='' loading='lazy'>", escape_html(image))
    } else { "<span aria-hidden='true'>♫</span>".to_owned() };
    format!(
        "<button class='ritmo-card' data-uri='{target}'>\
         <span class='ritmo-card-art'>{art}<span class='ritmo-card-play' aria-hidden='true'>▶</span></span>\
         <span class='ritmo-card-title'>{title}</span>\
         <span class='ritmo-card-subtitle'>{subtitle}</span>\
         </button>"
    )
}

#[unsafe(no_mangle)]
pub extern "C" fn render_library_batch(records_pointer: u32, records_length: u32) -> u32 {
    let raw = read_utf8(records_pointer, records_length);
    let mut html = String::with_capacity(raw.len() * 3);
    for line in raw.lines() {
        if line.is_empty() { continue; }
        let mut cols = line.splitn(4, '\t');
        let name = cols.next().unwrap_or("");
        let kind = cols.next().unwrap_or("");
        let uri = cols.next().unwrap_or("");
        let image = cols.next().unwrap_or("");
        html.push_str(&render_library_item_html(name, kind, uri, image));
    }
    publish(html)
}

fn render_sidebar_item_html(name: &str, uri: &str, image: &str, kind: &str) -> String {
    let title = escape_html(name);
    let target = escape_html(uri);
    let kind = escape_html(kind);
    let art = if image.starts_with("https://") || image.starts_with("http://") {
        format!("<img src='{}' alt='' loading='lazy'>", escape_html(image))
    } else { "<span aria-hidden='true'>♫</span>".to_owned() };
    format!(
        "<button type='button' class='ritmo-side-item' data-ritmo-side-uri='{target}'>\
         <span class='ritmo-side-art' data-kind='{kind}'>{art}</span>\
         <span class='ritmo-side-copy'><b>{title}</b><small>{kind}</small></span></button>"
    )
}

#[unsafe(no_mangle)]
pub extern "C" fn render_sidebar_batch(records_pointer: u32, records_length: u32) -> u32 {
    let raw = read_utf8(records_pointer, records_length);
    let mut html = String::with_capacity(raw.len() * 3);
    for line in raw.lines() {
        if line.is_empty() { continue; }
        let mut cols = line.splitn(4, '\t');
        let name = cols.next().unwrap_or("");
        let uri = cols.next().unwrap_or("");
        let image = cols.next().unwrap_or("");
        let kind = cols.next().unwrap_or("");
        html.push_str(&render_sidebar_item_html(name, uri, image, kind));
    }
    publish(html)
}

#[unsafe(no_mangle)]
pub extern "C" fn format_selection_count(selected_count: u32, hidden_count: u32) -> u32 {
    let plural = if selected_count == 1 { "" } else { "s" };
    let base = format!("{selected_count} seleccionada{plural}");
    if hidden_count > 0 {
        publish(format!("{base} · {hidden_count} fuera del filtro"))
    } else {
        publish(base)
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn format_select_all_label(has_query: u32, all_selected: u32) -> u32 {
    let text = match (has_query == 1, all_selected == 1) {
        (true, true) => "Deseleccionar coincidencias",
        (true, false) => "Seleccionar coincidencias",
        (false, true) => "Deseleccionar todas",
        (false, false) => "Seleccionar todas",
    };
    publish(text.to_owned())
}

fn split_spotify_uri(raw: &str) -> Option<(String, String)> {
    let trimmed = raw.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("spotify:") {
        return None;
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    let (kind, id) = match parts.as_slice() {
        [_, kind, id] => (*kind, *id),
        [_, user, _, kind, id] if user.eq_ignore_ascii_case("user") => (*kind, *id),
        _ => return None,
    };
    let kind_lower = kind.to_ascii_lowercase();
    if matches!(kind_lower.as_str(), "playlist" | "album" | "artist" | "show" | "track")
        && !id.is_empty()
        && id.chars().all(|c| c.is_ascii_alphanumeric())
    {
        Some((kind_lower, id.to_owned()))
    } else {
        None
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn uri_to_web_url(uri_pointer: u32, uri_length: u32) -> u32 {
    let raw = read_utf8(uri_pointer, uri_length);
    match split_spotify_uri(&raw) {
        Some((kind, id)) => publish(format!("https://open.spotify.com/{kind}/{id}")),
        None => publish(String::new()),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn uri_to_native_path(uri_pointer: u32, uri_length: u32) -> u32 {
    let raw = read_utf8(uri_pointer, uri_length);
    match split_spotify_uri(&raw) {
        Some((kind, id)) if matches!(kind.as_str(), "playlist" | "album" | "artist" | "show") => {
            publish(format!("/{kind}/{id}"))
        }
        _ => publish(String::new()),
    }
}

fn selection_toggle_str(
    selected_csv: &str, anchor: &str, position: &str, visible_csv: &str, toggle: bool, shift: bool,
) -> String {
    let visible: Vec<&str> = visible_csv.split(',').filter(|s| !s.is_empty()).collect();
    let mut selected: Vec<String> = selected_csv
        .split(',')
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .collect();
    let mut next_anchor = anchor.to_owned();
    if shift {
        if let (Some(a_idx), Some(p_idx)) = (
            visible.iter().position(|&v| v == anchor),
            visible.iter().position(|&v| v == position),
        ) {
            let (start, end) = if a_idx <= p_idx { (a_idx, p_idx) } else { (p_idx, a_idx) };
            selected = visible[start..=end].iter().map(|s| (*s).to_owned()).collect();
            return format!("{}\n{}", selected.join(","), next_anchor);
        }
    }
    if toggle {
        if let Some(pos) = selected.iter().position(|s| s == position) {
            selected.remove(pos);
        } else {
            selected.push(position.to_owned());
        }
    } else {
        selected.clear();
        selected.push(position.to_owned());
    }
    next_anchor = position.to_owned();
    format!("{}\n{}", selected.join(","), next_anchor)
}

#[unsafe(no_mangle)]
pub extern "C" fn selection_toggle(
    selected_pointer: u32, selected_length: u32,
    anchor_pointer: u32, anchor_length: u32,
    position_pointer: u32, position_length: u32,
    visible_pointer: u32, visible_length: u32,
    toggle: u32, shift: u32,
) -> u32 {
    let selected = read_utf8(selected_pointer, selected_length);
    let anchor = read_utf8(anchor_pointer, anchor_length);
    let position = read_utf8(position_pointer, position_length);
    let visible = read_utf8(visible_pointer, visible_length);
    publish(selection_toggle_str(&selected, &anchor, &position, &visible, toggle == 1, shift == 1))
}

fn selection_select_all_str(selected_csv: &str, visible_csv: &str) -> String {
    let visible: Vec<&str> = visible_csv.split(',').filter(|s| !s.is_empty()).collect();
    let mut selected: Vec<String> = selected_csv
        .split(',')
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .collect();
    let all_selected = !visible.is_empty() && visible.iter().all(|v| selected.iter().any(|s| s == v));
    if all_selected {
        selected.retain(|s| !visible.iter().any(|v| v == s));
    } else {
        for v in visible {
            if !selected.iter().any(|s| s == v) {
                selected.push(v.to_owned());
            }
        }
    }
    selected.join(",")
}

#[unsafe(no_mangle)]
pub extern "C" fn selection_select_all(
    selected_pointer: u32, selected_length: u32,
    visible_pointer: u32, visible_length: u32,
) -> u32 {
    let selected = read_utf8(selected_pointer, selected_length);
    let visible = read_utf8(visible_pointer, visible_length);
    publish(selection_select_all_str(&selected, &visible))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_html_entities() {
        assert_eq!(escape_html("<script>'\"&"), "&lt;script&gt;&#39;&quot;&amp;");
    }

    #[test]
    fn folds_accents_and_case() {
        assert_eq!(fold_search_text("Música Ñandú Árbol"), "musica nandu arbol");
    }

    #[test]
    fn compares_semver_versions() {
        assert!(is_newer_version_str("1.0.7", "1.0.6"));
        assert!(!is_newer_version_str("v1.0.6", "1.0.6"));
        assert!(!is_newer_version_str("1.0.5", "1.0.6"));
    }

    #[test]
    fn parses_and_sorts_lrc_lines() {
        let sample = "[00:12.50]Segunda\n[00:05.1]Primera\n[00:20]Tercera";
        assert_eq!(parse_lrc_str(sample), "5100\tPrimera\n12500\tSegunda\n20000\tTercera\n");
    }

    #[test]
    fn extracts_spotify_and_web_uris() {
        assert_eq!(
            extract_entity_uri_str("https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy?si=1", "album"),
            "spotify:album:4aawyAB9vmqN3uQ7FjRGTy"
        );
        assert_eq!(
            extract_entity_uri_str("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", "playlist"),
            "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"
        );
    }

    #[test]
    fn normalizes_spotify_image_urls() {
        assert_eq!(
            normalize_image_url_str("spotify:image:ab67616d0000b273"),
            "https://i.scdn.co/image/ab67616d0000b273"
        );
        assert_eq!(normalize_image_url_str("https://i.scdn.co/image/abc"), "https://i.scdn.co/image/abc");
        assert_eq!(normalize_image_url_str("javascript:alert(1)"), "");
    }

    #[test]
    fn matches_multi_term_accent_insensitive_search() {
        assert!(matches_search_str("Canciones que te gustan · Música", "musica gustan"));
        assert!(!matches_search_str("Canciones que te gustan", "podcast"));
    }

    #[test]
    fn maps_collection_categories_and_formats_time() {
        assert_eq!(collection_category_str("Liked"), "playlist");
        assert_eq!(collection_category_str("Episodes"), "show");
        assert_eq!(collection_category_str("Album"), "album");
        assert_eq!(format_time_str(125_000), "02:05");
    }

    #[test]
    fn renders_tracks_batch_in_single_pass() {
        let row = "1\t158000\tspotify:track:abc\thttps://i.scdn.co/image/1\tGata Linda\tGata Linda\tspotify:album:alb1\tXiyo\x1espotify:artist:a1\x1fFernandezz\x1espotify:artist:a2";
        let html = render_tracks_batch_str(row);
        assert!(html.contains("data-track-select='1'"));
        assert!(html.contains("data-open-artist='spotify:artist:a1'"));
        assert!(html.contains("data-open-artist='spotify:artist:a2'"));
        assert!(html.contains("data-open-album='spotify:album:alb1'"));
        assert!(html.contains("2:38"));
    }

    #[test]
    fn converts_uris_and_applies_selection_ranges() {
        assert_eq!(
            split_spotify_uri("spotify:user:d1ego:playlist:37i9dQZF1DXcBWIGoYBM5M"),
            Some(("playlist".to_owned(), "37i9dQZF1DXcBWIGoYBM5M".to_owned()))
        );
        assert_eq!(selection_toggle_str("", "", "2", "1,2,3,4", false, false), "2\n2");
        assert_eq!(selection_toggle_str("2", "2", "4", "1,2,3,4", false, true), "2,3,4\n2");
        assert_eq!(selection_select_all_str("2", "1,2,3"), "2,1,3");
        assert_eq!(selection_select_all_str("1,2,3", "1,2,3"), "");
    }

    #[test]
    fn renders_cover_mosaic_and_playlist_subtitle() {
        let mosaic = render_cover_markup(
            "https://i.scdn.co/a\nhttps://i.scdn.co/b\nhttps://i.scdn.co/c\nhttps://i.scdn.co/d",
            "♫",
        );
        assert!(mosaic.starts_with("<span class='ritmo-cover-mosaic'"));
        assert!(mosaic.contains("https://i.scdn.co/d"));
        assert_eq!(
            render_cover_markup("https://i.scdn.co/a", "♫"),
            "<img src='https://i.scdn.co/a' alt='' loading='lazy'>"
        );
        assert_eq!(render_cover_markup("javascript:bad", "♫"), "♫");
        assert_eq!(
            render_hero_playing_subtitle_str("Gata Linda", "<button>Xiyo</button>"),
            "<span class='ritmo-hero-track'>Sonando: Gata Linda</span><span aria-hidden='true'>·</span><button>Xiyo</button>"
        );
    }
}
