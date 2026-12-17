// This JavaScript entry is the small Spicetify/React host required by Spotify.
// Rust/WASM owns the page markup; this file adapts Spotify state and events.
const RITMO_WASM_BASE64 = "__RITMO_WASM_BASE64__";
const savedCollections = [
  { uri: "spotify:playlist:37i9dQZF1F5p3rmiWPIYgZ", name: "Canciones que te gustan", kind: "Liked",
    image: "https://misc.scdn.co/liked-songs/liked-songs-300.jpg" },
  { uri: "spotify:playlist:37i9dQZF1FgnTBfUlzkeKt", name: "Tus episodios", kind: "Episodes",
    image: "https://misc.scdn.co/your-episodes/SE-300.jpg" },
];

function savedCollection(uri) {
  if (/^spotify:(?:user:[^:]+:)?collection:your-episodes$/.test(uri)) return savedCollections[1];
  if (/^spotify:(?:user:[^:]+:)?collection(?::tracks)?$/.test(uri)) return savedCollections[0];
  return savedCollections.find((entry) => entry.uri === uri);
}

function collectionCategory(item) {
  const kind = String(item?.kind || "");
  if (kind === "Liked") return "playlist";
  if (kind === "Episodes") return "show";
  return kind.toLowerCase();
}

const RitmoReact = Spicetify.React;
const useEffect = RitmoReact.useEffect;
const useRef = RitmoReact.useRef;

function render() {
  return RitmoReact.createElement(RitmoRustApp);
}

function RitmoRustApp() {
  const mount = useRef(null);

  useEffect(() => {
    const root = mount.current;
    document.body.classList.add("ritmo-active");
    let alive = true;
    let wasm = null;
    let player = null;
    let libraryEntries = [];
    let libraryLoading = true;
    let sidebar;
    let sidebarContainer;
    let sidebarResize;
    let sidebarMountObserver;
    let sidebarQuery = "";
    let sidebarKind = "all";
    let sidebarLimit = 48;
    let useRitmoSidebar = true;
    try { useRitmoSidebar = sessionStorage.getItem("ritmo-sidebar") !== "spotify"; } catch (_) {}
    const libraryPageSize = 48;
    let libraryVisibleLimit = libraryPageSize;
    let activeLibraryKind = "all";
    let libraryQuery = "";
    let libraryView = "covers";
    try { if (localStorage.getItem("ritmo-library-view") === "list") libraryView = "list"; } catch (_) {}
    let detail = null;
    let trackQuery = "";
    const trackPageSize = 100;
    let trackVisibleLimit = trackPageSize;
    let matchingTrackRows = [];
    let selectedTracks = new Set();
    let selectionAnchor = "";
    let queueInProgress = false;
    let detailLoading = false;
    let detailError = "";
    const detailTrail = [];
    let lyricMarkup = "";
    let lyricSnapshot = "";
    let lyricLinesKey = "";
    let lastActiveLyricIdx = -1;
    let sourceLyricNodes = [];
    let lyricsReadyAfter = 0;
    const lrcCache = new Map();
    const lrcInFlight = new Set();
    let lyricsRefreshTimer;
    const coverLookups = new Set();
    const coverCache = new Map();
    const contextMetaLookups = new Set();
    const contextMetaCache = new Map();

    function collectionKey(uri) {
      const m = String(uri || "").match(/spotify:(?:user:[^:]+:)?(playlist|album|artist|show):([a-z0-9]+)/i);
      return m ? `spotify:${m[1].toLowerCase()}:${m[2]}` : String(uri || "");
    }

    const RITMO_VERSION = "1.0.9";
    const RITMO_MANIFEST_URL = "https://raw.githubusercontent.com/Galindadas/ritmo-spicetify-rust/main/manifest.json";
    const RITMO_RELEASE_URL = "https://github.com/Galindadas/ritmo-spicetify-rust/releases/latest";
    let availableUpdateVersion = "";
    let availableUpdateNotes = "";
    const utf8Encoder = new TextEncoder();
    const utf8Decoder = new TextDecoder();
    let progressNow = null;
    let progressTotal = null;
    let progressBar = null;
    let volumeBar = null;
    let lyricsDrawer = null;

    function utf8Pointer(value) {
      const bytes = utf8Encoder.encode(value || "");
      const pointer = wasm.alloc(bytes.length);
      if (bytes.length) new Uint8Array(wasm.memory.buffer, pointer, bytes.length).set(bytes);
      return { pointer, length: bytes.length };
    }

    function outputString(pointer) {
      const length = wasm.output_len();
      return utf8Decoder.decode(new Uint8Array(wasm.memory.buffer, pointer, length));
    }

    function callRustString(method, values, ...numbers) {
      const fields = values.map(utf8Pointer);
      try {
        const args = fields.flatMap((field) => [field.pointer, field.length]);
        return outputString(wasm[method](...args, ...numbers));
      } finally {
        for (const field of fields) wasm.dealloc(field.pointer, field.length);
      }
    }

    function renderLibrary(items) {
      if (!items.length) return "";
      const clean = (v) => String(v || "").replace(/[\t\r\n]+/g, " ");
      const records = items.map((item) =>
        `${clean(item.name)}\t${clean(item.kind)}\t${clean(item.uri)}\t${clean(item.image)}`
      ).join("\n");
      return callRustString("render_library_batch", [records]);
    }

    function renderTrackRows(rows) {
      if (!rows.length) return "";
      const clean = (v) => String(v || "").replace(/[\t\r\n\x1e\x1f]+/g, " ");
      const records = rows.map(({ track, position }) => {
        const artists = (track.artistLinks?.length ? track.artistLinks : [{ name: track.artist, uri: "" }])
          .map((artist) => `${clean(artist.name)}\x1e${clean(artist.uri)}`)
          .join("\x1f");
        return `${position}\t${Number(track.durationMs) || 0}\t${clean(track.uri)}\t${clean(track.image)}\t${clean(track.name)}\t${clean(track.album)}\t${clean(track.albumUri)}\t${artists}`;
      }).join("\n");
      return callRustString("render_tracks_batch", [records]);
    }

    function renderDetail() {
      if (!detail) return "";
      const fields = [detail.name, detail.subtitle, detail.image || "", detail.kindLabel].map(utf8Pointer);
      try {
        const args = fields.flatMap((field) => [field.pointer, field.length]);
        const markup = outputString(wasm.render_detail(...args));
        const statusHtml = callRustString(
          "render_detail_status",
          [detailError || ""],
          Number(detailLoading),
          Number(collectionCategory(detail) === "show"),
        );
        return statusHtml
          ? markup.replace("<div class='ritmo-track-list'", `${statusHtml}<div class='ritmo-track-list'`)
          : markup;
      } finally { for (const field of fields) wasm.dealloc(field.pointer, field.length); }
    }

    function escapeHtml(value) {
      return String(value || "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
      })[character]);
    }

    function htmlFromRust(state) {
      const artistLink = state.artist
        ? callRustString("render_entity_link", [state.artist, state.artistUri, "artist"])
        : "";
      const subtitleMarkup = state.playingContext
        ? callRustString("render_hero_playing_subtitle", [state.title, artistLink])
        : artistLink;
      const fields = [
        utf8Pointer(state.heroTitle || state.title),
        utf8Pointer(subtitleMarkup),
        utf8Pointer(state.heroCover || state.cover),
        utf8Pointer(state.heroLabel || "En reproducción"),
      ];
      try {
        const [title, artist, cover, nowLabel] = fields;
        const pointer = wasm.render(
          title.pointer, title.length,
          artist.pointer, artist.length,
          cover.pointer, cover.length,
          state.progress, state.duration, state.playing ? 1 : 0,
          state.liked ? 1 : 0, state.shuffle ? 1 : 0,
          state.repeat, state.volume,
          nowLabel.pointer, nowLabel.length,
        );
        return outputString(pointer);
      } finally {
        for (const field of fields) wasm.dealloc(field.pointer, field.length);
      }
    }

    function parseLrc(lrcText) {
      return callRustString("parse_lrc", [lrcText])
        .split("\n")
        .filter(Boolean)
        .map((row) => {
          const tab = row.indexOf("\t");
          return tab > 0 ? { timeMs: Number(row.slice(0, tab)) || 0, text: row.slice(tab + 1) } : null;
        })
        .filter(Boolean);
    }

    async function fetchLrcFallback(trackUri, title, artist, durationMs) {
      if (!trackUri || lrcCache.has(trackUri) || lrcInFlight.has(trackUri)) return;
      const cleanTitle = String(title || "").trim();
      const mainArtist = String(artist || "").split(",")[0].trim();
      if (!cleanTitle || !mainArtist) { lrcCache.set(trackUri, []); return; }
      lrcInFlight.add(trackUri);
      try {
        const params = new URLSearchParams({ track_name: cleanTitle, artist_name: mainArtist });
        if (durationMs > 0) params.set("duration", String(Math.round(durationMs / 1000)));
        let res = await fetch(`https://lrclib.net/api/get?${params}`);
        let data = res.ok ? await res.json() : null;
        if (!data?.syncedLyrics) {
          res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${mainArtist}`)}`);
          const list = res.ok ? await res.json() : [];
          const targetSec = durationMs > 0 ? durationMs / 1000 : 0;
          data = Array.isArray(list) ? list.find((entry) =>
            entry?.syncedLyrics && (!targetSec || !entry.duration || Math.abs(entry.duration - targetSec) <= 10)
          ) : null;
        }
        const parsed = data?.syncedLyrics ? parseLrc(data.syncedLyrics) : [];
        lrcCache.set(trackUri, parsed);
        if (alive && !lyricsDrawer?.hidden) updateLyricsFromSpicyLyrics();
      } catch (_) {
        lrcCache.set(trackUri, []);
      } finally {
        lrcInFlight.delete(trackUri);
      }
    }

    function updateLyricsFromSpicyLyrics() {
      if (!alive || !wasm || !root || lyricsDrawer?.hidden) return;
      if (Date.now() < lyricsReadyAfter) return;
      const card = document.querySelector("#SpicyLyricsNPVCard");
      const source = card && card.querySelector("#SpicyLyricsPage .SpicyLyricsScrollContainer");
      const sourceLines = source ? [...source.querySelectorAll(".line:not(.musical-line)")] : [];
      const entries = sourceLines
        .map((line) => ({
          node: line,
          text: readLyricText(line),
          active: line.classList.contains("Active"),
        }))
        .filter((line) => line.text);
      const hasSpicySync = entries.some((line) => line.active);
      const state = readState();
      const dataItem = player?.data && (player.data.item || player.data.track || player.data.current_track);
      const trackUri = String(dataItem?.uri || "");
      let lines = entries.map(({ text, active }) => ({ text, active }));
      let statusLabel = hasSpicySync ? "Sincronizadas con Spicy Lyrics" : (lines.length ? "Letras de Spicy Lyrics" : "Esperando letras");

      if (!hasSpicySync && trackUri) {
        const cachedLrc = lrcCache.get(trackUri);
        if (!cachedLrc) {
          fetchLrcFallback(trackUri, state.title, state.artist, state.duration);
        } else if (cachedLrc.length) {
          const pos = (Number(player?.getProgress?.()) || 0) + 150;
          let activeIdx = -1;
          for (let i = 0; i < cachedLrc.length; i += 1) {
            if (cachedLrc[i].timeMs <= pos) activeIdx = i;
            else break;
          }
          lines = cachedLrc.map((entry, idx) => ({ text: entry.text, active: idx === activeIdx }));
          sourceLyricNodes = cachedLrc.map((entry) => ({ timeMs: entry.timeMs }));
          statusLabel = "Sincronizadas con LRCLIB";
        }
      }

      if (hasSpicySync || statusLabel !== "Sincronizadas con LRCLIB") {
        sourceLyricNodes = entries.map((line) => line.node);
      }
      const normalized = JSON.stringify(lines);
      if (normalized === lyricSnapshot) return;
      lyricSnapshot = normalized;
      const nextLinesKey = lines.map((line) => line.text).join("\n");
      let activeIdx = -1;
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        if (lines[i].active) { activeIdx = i; break; }
      }
      const viewport = root.querySelector("[data-ritmo-lyrics]:not([hidden]) [data-lyrics-content]");
      if (viewport && nextLinesKey === lyricLinesKey) {
        const nodes = viewport.querySelectorAll(".ritmo-lyric-line");
        if (nodes.length === lines.length) {
          nodes.forEach((node, idx) => {
            const active = idx === activeIdx;
            node.classList.toggle("is-active", active);
            if (active) node.setAttribute("aria-current", "true");
            else node.removeAttribute("aria-current");
          });
          const syncNode = root.querySelector("[data-ritmo-lyrics] .ritmo-lyrics-sync");
          if (syncNode) syncNode.innerHTML = `<i></i>${escapeHtml(statusLabel)}`;
          if (activeIdx >= 0 && activeIdx !== lastActiveLyricIdx) {
            lastActiveLyricIdx = activeIdx;
            const current = nodes[activeIdx];
            if (current) {
              const targetTop = Math.max(0, current.offsetTop - viewport.clientHeight / 2 + current.offsetHeight / 2);
              viewport.scrollTo({ top: targetTop, behavior: "smooth" });
            }
          }
          return;
        }
      }
      lastActiveLyricIdx = activeIdx;
      lyricLinesKey = nextLinesKey;
      const rows = lines.map((line, index) =>
        callRustString("render_lyric_line", [line.text], index, Number(line.active)),
      ).join("");
      lyricMarkup = callRustString("render_lyrics_panel", [
        state.title || "Letras sincronizadas", rows, statusLabel,
      ]);
      paintLyrics();
    }

    function paintLyrics(follow = true) {
      const drawer = root.querySelector("[data-ritmo-lyrics]");
      if (!drawer || drawer.hidden) return;
      const scroll = drawer.querySelector("[data-lyrics-content]")?.scrollTop || 0;
      drawer.innerHTML = lyricMarkup;
      const viewport = drawer.querySelector("[data-lyrics-content]");
      if (!viewport) return;
      const current = follow && viewport.querySelector('[aria-current="true"]');
      if (current) {
        viewport.scrollTop = Math.max(0, current.offsetTop - viewport.clientHeight / 2 + current.offsetHeight / 2);
      } else {
        viewport.scrollTop = scroll;
      }
    }

    function toggleLyrics() {
      const drawer = lyricsDrawer || root.querySelector("[data-ritmo-lyrics]");
      if (!drawer) return;
      drawer.hidden = !drawer.hidden;
      root.querySelector("[data-action='toggle-lyrics']")?.setAttribute("aria-pressed", String(!drawer.hidden));
      if (!drawer.hidden) {
        updateLyricsFromSpicyLyrics();
        paintLyrics();
      }
    }

    function isNewerVersion(remote, local) {
      const fields = [remote || "", local || ""].map(utf8Pointer);
      try {
        return wasm.is_newer_version(...fields.flatMap((f) => [f.pointer, f.length])) === 1;
      } finally {
        for (const f of fields) wasm.dealloc(f.pointer, f.length);
      }
    }

    function isSpanishLocale() {
      const lang = String(navigator.language || navigator.languages?.[0] || window.Spicetify?.Locale?.getLocale?.() || document.documentElement.lang || "es");
      return /^es\b/i.test(lang);
    }

    function updateLabels() {
      return isSpanishLocale()
        ? {
          pill: (v) => `Actualizar v${v}`,
          pickerPill: (v) => `Actualizar Ritmo (v${v})`,
          notify: (v) => `Nueva versión de Ritmo disponible: v${v}`,
          title: (v) => `Actualizar Ritmo a v${v}`,
          copiedToast: "Comando copiado. Pégalo en PowerShell para actualizar.",
        }
        : {
          pill: (v) => `Update v${v}`,
          pickerPill: (v) => `Update Ritmo (v${v})`,
          notify: (v) => `New Ritmo version available: v${v}`,
          title: (v) => `Update Ritmo to v${v}`,
          copiedToast: "Command copied. Paste it in PowerShell to update.",
        };
    }

    async function checkForRitmoUpdate() {
      try {
        let remote = "";
        const apiRes = await fetch("https://api.github.com/repos/Galindadas/ritmo-spicetify-rust/releases/latest", { cache: "no-store" });
        if (apiRes.ok) {
          const release = await apiRes.json();
          remote = String(release?.tag_name || "").replace(/^v/i, "").trim();
          if (release?.body) availableUpdateNotes = String(release.body).trim();
        }
        if (!remote) {
          const res = await fetch(`${RITMO_MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store" });
          if (res.ok) {
            const manifest = await res.json();
            remote = String(manifest?.version || "").trim();
          }
        }
        if (!remote || !isNewerVersion(remote, RITMO_VERSION) || !alive || !root) return;
        availableUpdateVersion = remote;
        const t = updateLabels();
        const transportLink = root.querySelector("[data-ritmo-update]");
        if (transportLink) {
          transportLink.textContent = t.pill(remote);
          transportLink.hidden = false;
        }
        const header = root.querySelector("[data-ritmo-theme-picker] > header");
        if (header && !header.querySelector(".ritmo-update-pill")) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "ritmo-update-pill";
          btn.dataset.action = "open-update";
          btn.textContent = t.pickerPill(remote);
          header.querySelector("h2")?.after(btn);
        }
        window.Spicetify?.showNotification?.(t.notify(remote));
      } catch (_) {}
    }

    async function showUpdateModal() {
      const t = updateLabels();
      const version = availableUpdateVersion || RITMO_VERSION;
      if (!availableUpdateNotes) {
        try {
          const res = await fetch("https://api.github.com/repos/Galindadas/ritmo-spicetify-rust/releases/latest");
          if (res.ok) {
            const release = await res.json();
            availableUpdateNotes = String(release?.body || "").trim();
          }
        } catch (_) {}
      }
      const command = "irm https://raw.githubusercontent.com/Galindadas/ritmo-spicetify-rust/main/update.ps1 | iex";
      const modal = window.Spicetify?.PopupModal;
      if (!modal?.display) {
        window.open(RITMO_RELEASE_URL, "_blank", "noopener,noreferrer");
        return;
      }
      const box = document.createElement("div");
      box.innerHTML = callRustString(
        "render_update_modal",
        [RITMO_VERSION, version, availableUpdateNotes, command, RITMO_RELEASE_URL],
        Number(isSpanishLocale()),
      );
      box.querySelector("[data-copy-update]")?.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(command);
          window.Spicetify?.showNotification?.(t.copiedToast);
        } catch (_) {}
      });
      modal.display({ title: t.title(version), content: box });
    }

    function syncThemePicker() {
      const currentTheme = document.documentElement.dataset.ritmoTheme || "violeta";
      root.querySelectorAll(".ritmo-theme-option").forEach((option) => {
        option.setAttribute("aria-pressed", String(option.dataset.ritmoTheme === currentTheme));
      });
    }

    function openThemePicker() {
      try { sessionStorage.removeItem("ritmo-open-theme"); } catch (_) {}
      const picker = root.querySelector("[data-ritmo-theme-picker]");
      if (!picker) return;
      picker.hidden = false;
      syncThemePicker();
      picker.querySelector("h2").focus({ preventScroll: true });
      picker.scrollIntoView({ block: "nearest" });
    }

    function closeThemePicker() {
      root.querySelector("[data-ritmo-theme-picker]").hidden = true;
      document.querySelector('.Root__globalNav .custom-navlink[aria-label="Ritmo"]')?.focus();
    }

    function readLyricText(line) {
      const words = [...line.querySelectorAll(":scope > .word, :scope > .word-group")];
      const text = words.length ? words.map((word) => word.textContent).join(" ") : line.textContent;
      return String(text || "").replace(/\s+/g, " ").trim();
    }

    async function loadPlayingContextMeta(uri, key) {
      if (!uri || contextMetaLookups.has(key)) return;
      const playlistApi = Spicetify.Platform && Spicetify.Platform.PlaylistAPI;
      if (!playlistApi || typeof playlistApi.getMetadata !== "function") return;
      contextMetaLookups.add(key);
      try {
        const meta = await playlistApi.getMetadata(uri);
        const name = String(meta && meta.name || "").trim();
        const image = firstImageUrl([
          meta && meta.images, meta && meta.coverArt,
          meta && meta.image, meta && meta.picture, meta && meta.metadata,
        ]);
        let mosaic = null;
        if (!image && typeof playlistApi.getContents === "function") {
          const contents = await playlistApi.getContents(uri, { offset: 0, limit: 4 });
          const tracks = Array.isArray(contents) ? contents : contents && (contents.items || contents.contents || contents.data?.items) || [];
          const images = tracks.map(trackImage).filter(Boolean).slice(0, 4);
          if (images.length) mosaic = images;
        }
        if (name || image || mosaic) {
          contextMetaCache.set(key, { name, image, mosaic });
          if (image || mosaic) coverCache.set(key, { image, mosaic });
          const activeRaw = String(player?.data?.context?.uri || "");
          if (alive && !detail && collectionKey(activeRaw) === key) paint();
        }
      } catch (_) {}
    }

    function resolvePlayingContext(data, item, metadata) {
      const rawContextUri = String(data?.context?.uri || metadata?.context_uri || "").trim();
      if (!rawContextUri) return null;
      let uri = extractEntityUri(rawContextUri, "playlist");
      let isLiked = false;
      if (!uri && /^spotify:(?:user:[^:]+:)?collection(?::tracks)?$/i.test(rawContextUri)) {
        const likedEntry = libraryEntries.find((entry) => entry.kind === "Liked");
        uri = likedEntry ? likedEntry.uri : "";
        isLiked = Boolean(uri);
      }
      if (!uri) return null;
      const key = collectionKey(uri);
      const saved = libraryEntries.find((entry) => collectionKey(entry.uri) === key);
      if (saved?.kind === "Liked") isLiked = true;
      const cachedCover = coverCache.get(key);
      const cachedMeta = contextMetaCache.get(key);
      const ctxMeta = data?.context?.metadata || {};
      const metaName = String(ctxMeta.context_description || ctxMeta.title || ctxMeta.name || "").trim();
      const metaImage = firstImageUrl([ctxMeta.image_url, ctxMeta.image]);
      const name = saved?.name || cachedMeta?.name || metaName || (isLiked ? "Canciones que te gustan" : "");
      const image = saved?.image || cachedCover?.image || cachedMeta?.image || metaImage || "";
      const mosaic = saved?.mosaic || cachedCover?.mosaic || cachedMeta?.mosaic || null;
      if ((!name || (!image && !mosaic?.length)) && !isLiked) {
        loadPlayingContextMeta(uri, key);
      }
      return {
        uri,
        kind: saved?.kind || "Playlist",
        label: isLiked ? "En reproducción · Biblioteca" : "Playlist en reproducción",
        name: name || "Playlist",
        image,
        mosaic,
      };
    }

    function openCurrentTrack() {
      const data = player?.data;
      const item = data && (data.item || data.track || data.current_track);
      const metadata = item && (item.metadata || item);
      const playingContext = resolvePlayingContext(data, item, metadata);
      if (playingContext?.uri) {
        openLibraryItem({
          uri: playingContext.uri,
          name: playingContext.name,
          image: playingContext.image || firstImageUrl([metadata?.image_xlarge_url, metadata?.image_url, item?.album?.images]),
          mosaic: playingContext.mosaic || undefined,
          kind: playingContext.kind || "Playlist",
        }, true);
        return;
      }
      const albumUri = extractEntityUri(metadata?.album_uri || item?.album || item?.albumOfTrack, "album");
      const contextUri = extractEntityUri(data?.context?.uri || metadata?.context_uri, "album");
      const uri = contextUri || albumUri;
      if (!uri) return;
      const name = metadata?.album_title || item?.album?.name || "";
      const image = firstImageUrl([metadata?.image_xlarge_url, metadata?.image_url, item?.album?.images]);
      openLibraryItem({ uri, name, image, kind: "Album" }, true);
    }

    function handleSongChange() {
      lyricsReadyAfter = Date.now() + 650;
      lyricSnapshot = "__awaiting-new-track__";
      lyricLinesKey = "";
      lastActiveLyricIdx = -1;
      sourceLyricNodes = [];
      lyricMarkup = callRustString("render_lyrics_panel", [readState().title || "Letras sincronizadas", "", "Cargando letras de Spicy Lyrics…"]);
      paintLyrics(false);
      paint();
      window.setTimeout(updateLyricsFromSpicyLyrics, 750);
    }

    function readState() {
      const data = player.data;
      const item = data && (data.item || data.track || data.current_track);
      const metadata = item && (item.metadata || item);
      const artistValue = metadata && (metadata.artist_name || metadata.artist || metadata.artists || item.artists);
      const artists = Array.isArray(artistValue)
        ? artistValue.map((artist) => typeof artist === "string" ? artist : artist.name).filter(Boolean).join(", ")
        : artistValue || "";
      const firstArtist = Array.isArray(artistValue) ? artistValue[0] : artistValue || metadata?.artists?.[0] || item?.artists?.[0];
      const coverCandidates = [
        metadata && metadata.image_xlarge_url, metadata && metadata.image_url,
        metadata && metadata.image, metadata && metadata.images,
        metadata && metadata.album && metadata.album.images,
        metadata && metadata.album && metadata.album.coverArt && metadata.album.coverArt.sources,
        metadata && metadata.albumOfTrack && metadata.albumOfTrack.coverArt && metadata.albumOfTrack.coverArt.sources,
        item && item.album && item.album.images,
        item && item.albumOfTrack && item.albumOfTrack.coverArt && item.albumOfTrack.coverArt.sources,
      ];
      const title = metadata && (metadata.title || metadata.name) || (item && (item.name || item.title)) || "";
      const cover = firstImageUrl(coverCandidates);
      const playingContext = resolvePlayingContext(data, item, metadata);
      const heroLabel = playingContext ? playingContext.label : "En reproducción";
      const heroTitle = playingContext ? playingContext.name : String(title);
      const heroCover = playingContext
        ? (playingContext.mosaic?.length === 4 ? playingContext.mosaic.join("\n") : (playingContext.image || cover))
        : cover;
      const duration = Number(data && data.duration || metadata && metadata.duration_ms || item && item.duration_ms || player.getDuration() || 0);
      return {
        title: String(title), artist: String(artists), artistUri: extractEntityUri(firstArtist, "artist") || extractEntityUri(metadata, "artist"), cover,
        heroLabel, heroTitle, heroCover, playingContext,
        progress: Math.max(0, Number(player.getProgress()) || 0),
        duration: Math.max(0, duration), playing: !!player.isPlaying(),
        liked: !!player.getHeart(), shuffle: !!player.getShuffle(),
        repeat: Number(player.getRepeat()) || 0,
        volume: Math.round((Number(player.getVolume()) || 0) * 100),
      };
    }

    function firstImageUrl(values) {
      const queue = [...values];
      while (queue.length) {
        const value = queue.shift();
        if (!value) continue;
        if (Array.isArray(value)) { queue.unshift(...value); continue; }
        if (typeof value === "object") {
          queue.unshift(
            value.url, value.image_url, value.image_xlarge_url, value.image_large_url,
            value.image_small_url, value.uri, value.image, value.sources, value.images,
            value.coverArt, value.picture, value.metadata, value.value,
          );
          continue;
        }
        const source = String(value).trim();
        if (source) {
          const resolved = callRustString("normalize_image_url", [source]);
          if (resolved) return resolved;
        }
      }
      return "";
    }

    function extractEntityUri(value, kind) {
      if (!value) return "";
      const candidates = typeof value === "string" ? [value] : [
        value.uri, value.link, value.href, value.artist_uri, value.album_uri,
        value.profile?.uri, value.id && `spotify:${kind}:${value.id}`,
      ];
      for (const candidate of candidates) {
        const text = String(candidate || "");
        if (!text) continue;
        const uri = callRustString("extract_entity_uri", [text, kind]);
        if (uri) return uri;
      }
      return "";
    }

    function paint() {
      if (!alive || !wasm || !player || !root) return;
      updateLyricsFromSpicyLyrics();
      const restoreSearchFocus = document.activeElement?.matches("[data-track-search]");
      const state = readState();
      const content = root.querySelector("[data-ritmo-content]");
      if (!content) return;
      content.innerHTML = detail ? renderDetail() : htmlFromRust(state);
      updateTransport(state);
      syncSidebarSelection();
      if (detail) {
        applyTrackFilter();
        syncSaveCollectionButton();
        const byline = root.querySelector(".ritmo-detail-byline");
        if (byline && detail.artistLinks?.length) {
          const names = detail.artistLinks.map(({ name, uri }) => callRustString("render_entity_link", [name, uri, "artist"]));
          byline.innerHTML = [...names, escapeHtml(detail.subtitle)].filter(Boolean).join(" · ");
        }
        if (detail.albumType) root.querySelector(".ritmo-detail-copy .ritmo-eyebrow").textContent = detail.albumType;
        if (detail.mosaic?.length === 4) {
          const cover = root.querySelector(".ritmo-detail-cover");
          if (cover) {
            const mosaic = document.createElement("span");
            mosaic.className = "ritmo-cover-mosaic";
            for (const src of detail.mosaic) {
              const img = document.createElement("img");
              img.src = src;
              img.alt = "";
              img.loading = "lazy";
              mosaic.append(img);
            }
            cover.replaceChildren(mosaic);
          }
        }
        const releases = root.querySelector("[data-detail-releases]");
        if (releases && detail.releases?.length) {
          releases.hidden = false;
          releases.querySelector(".ritmo-grid").innerHTML = renderLibrary(detail.releases);
        }
        if (restoreSearchFocus) root.querySelector("[data-track-search]")?.focus({ preventScroll: true });
      } else {
        applyLibraryFilter();
      }
    }

    function showRitmoHome() {
      const picker = root.querySelector("[data-ritmo-theme-picker]");
      if (picker) picker.hidden = true;
      detail = null;
      detailTrail.length = 0;
      selectedTracks = new Set();
      selectionAnchor = "";
      paint();
      root.scrollIntoView({ block: "start" });
    }

    function goBack() {
      const previous = detailTrail.pop();
      if (!previous) { showRitmoHome(); return; }
      ({ detail, trackQuery, trackVisibleLimit, selectedTracks, selectionAnchor, detailError } = previous);
      detailLoading = false;
      paint();
      root.querySelector(".ritmo-detail-copy h1")?.focus({ preventScroll: true });
    }

    let sidebarReturn = null;
    function syncSidebarMode() {
      if (!sidebarContainer || !sidebar) return;
      const available = sidebarContainer.clientWidth >= 155;
      const active = available && useRitmoSidebar;
      sidebar.hidden = !active;
      if (sidebarReturn) sidebarReturn.hidden = !available || active;
      sidebarContainer.classList.toggle("ritmo-sidebar-active", active);
      const toggle = root.querySelector("[data-action='toggle-sidebar']");
      if (toggle) {
        toggle.hidden = !available;
        toggle.textContent = active ? "Biblioteca" : "Volver a Ritmo";
        toggle.title = active ? "Cambiar a la biblioteca de Spotify" : "Cambiar a la biblioteca de Ritmo";
        toggle.setAttribute("aria-label", toggle.title);
        toggle.setAttribute("aria-pressed", String(active));
      }
    }

    function changeSidebarMode() {
      useRitmoSidebar = !useRitmoSidebar;
      try { sessionStorage.setItem("ritmo-sidebar", useRitmoSidebar ? "ritmo" : "spotify"); } catch (_) {}
      syncSidebarMode();
      if (useRitmoSidebar && !sidebar?.hidden) {
        sidebar.querySelector("[data-ritmo-side-query]")?.focus({ preventScroll: true });
      } else {
        root.querySelector("[data-action='toggle-sidebar']")?.focus({ preventScroll: true });
      }
    }

    function syncSidebarSelection() {
      if (!sidebar) return;
      for (const row of sidebar.querySelectorAll("[data-ritmo-side-uri]")) {
        if (row.dataset.ritmoSideUri === detail?.uri) row.setAttribute("aria-current", "page");
        else row.removeAttribute("aria-current");
      }
    }

    function renderSidebarItems() {
      if (!sidebar) return;
      const items = libraryEntries.filter((item) =>
        (sidebarKind === "all" || collectionCategory(item) === sidebarKind) && matchesSearch(item.name, sidebarQuery),
      );
      const shown = items.slice(0, sidebarLimit);
      const clean = (v) => String(v || "").replace(/[\t\r\n]+/g, " ");
      const records = shown.map((item) =>
        `${clean(item.name)}\t${clean(item.uri)}\t${clean(item.image || item.mosaic?.[0])}\t${clean(item.kind.toLowerCase())}`
      ).join("\n");
      sidebar.querySelector("[data-ritmo-side-items]").innerHTML = shown.length
        ? callRustString("render_sidebar_batch", [records])
        : "";
      syncSidebarSelection();
      const status = sidebar.querySelector("[data-ritmo-side-status]");
      status.textContent = libraryLoading ? "Cargando tu biblioteca…" : (items.length ? "" : "No hay elementos en esta vista.");
      sidebar.querySelector("[data-ritmo-side-more]").hidden = shown.length >= items.length;
      for (const button of sidebar.querySelectorAll("[data-ritmo-side-kind]")) {
        button.setAttribute("aria-pressed", String(button.dataset.ritmoSideKind === sidebarKind));
      }
      if (!sidebar.hidden) loadMissingPlaylistCovers(shown);
    }

    function mountSidebar() {
      sidebarContainer = document.getElementById("Desktop_LeftSidebar_Id");
      if (!sidebarContainer) {
        if (!sidebarMountObserver) {
          sidebarMountObserver = new MutationObserver(mountSidebar);
          sidebarMountObserver.observe(document.body, { childList: true, subtree: true });
        }
        return;
      }
      sidebarMountObserver?.disconnect();
      sidebar = document.createElement("div");
      sidebar.className = "ritmo-sidebar-host";
      sidebar.innerHTML = outputString(wasm.render_sidebar());
      sidebarReturn = document.createElement("button");
      sidebarReturn.type = "button";
      sidebarReturn.className = "ritmo-side-return";
      sidebarReturn.textContent = "Ver en Ritmo";
      sidebarReturn.hidden = true;
      sidebarReturn.addEventListener("click", changeSidebarMode);
      sidebarContainer.append(sidebar, sidebarReturn);
      sidebar.addEventListener("input", (event) => {
        if (!event.target.matches("[data-ritmo-side-query]")) return;
        sidebarQuery = event.target.value;
        sidebarLimit = 48;
        sidebar.querySelector(".ritmo-side-scroll").scrollTop = 0;
        renderSidebarItems();
      });
      sidebar.addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        if (button.matches("[data-ritmo-side-native]")) { changeSidebarMode(); return; }
        if (button.dataset.ritmoSideKind) {
          sidebarKind = button.dataset.ritmoSideKind;
          sidebarLimit = 48;
          sidebar.querySelector(".ritmo-side-scroll").scrollTop = 0;
          renderSidebarItems();
          return;
        }
        if (button.matches("[data-ritmo-side-more]")) {
          sidebarLimit += 48;
          renderSidebarItems();
          return;
        }
        const item = libraryEntries.find((entry) => entry.uri === button.dataset.ritmoSideUri);
        if (item && /^(playlist|album|artist|show)$/.test(collectionCategory(item))) {
          openLibraryItem(item);
          root.scrollIntoView({ block: "start" });
          root.querySelector(".ritmo-detail-copy h1")?.focus({ preventScroll: true });
        } else if (item) {
          player.playUri(item.uri).catch((error) => console.info("Ritmo: no se pudo abrir el elemento", error));
        }
      });
      sidebarResize = new ResizeObserver(syncSidebarMode);
      sidebarResize.observe(sidebarContainer);
      syncSidebarMode();
      renderSidebarItems();
    }

    function refreshSidebarCover(uri, image) {
      if (!sidebar || !image) return;
      const row = [...sidebar.querySelectorAll("[data-ritmo-side-uri]")].find((item) => item.dataset.ritmoSideUri === uri);
      const art = row?.querySelector(".ritmo-side-art");
      if (art && !art.querySelector("img")) {
        const img = document.createElement("img");
        img.src = image;
        img.alt = "";
        art.replaceChildren(img);
      }
    }

    function matchesSearch(haystack, query) {
      const fields = [haystack || "", query || ""].map(utf8Pointer);
      try {
        return wasm.matches_search(...fields.flatMap((f) => [f.pointer, f.length])) === 1;
      } finally {
        for (const f of fields) wasm.dealloc(f.pointer, f.length);
      }
    }

    function applyTrackFilter() {
      const list = root.querySelector("[data-track-list]");
      if (!detail || !list) return;
      const search = root.querySelector("[data-track-search]");
      if (search && search.value !== trackQuery) search.value = trackQuery;
      matchingTrackRows = detail.tracks.flatMap((track, index) => {
        const text = [track.name, track.artist, track.album].join(" ");
        return matchesSearch(text, trackQuery) ? [{ track, position: index + 1 }] : [];
      });
      const shown = matchingTrackRows.slice(0, trackVisibleLimit);
      list.innerHTML = renderTrackRows(shown);
      if (detail.trackUri) {
        const focusedTrack = [...list.children].find((row) => row.dataset.trackUri === detail.trackUri);
        focusedTrack?.classList.add("is-context-track");
      }
      const count = root.querySelector("[data-track-count]");
      const noResults = root.querySelector("[data-track-no-results]");
      const more = root.querySelector("[data-track-more]");
      const total = detail.tracks.length;
      if (count) count.textContent = total ? (trackQuery.trim() ? `${matchingTrackRows.length} / ${total}` : String(total)) : "";
      if (noResults) noResults.hidden = !total || matchingTrackRows.length > 0;
      if (more) more.hidden = shown.length >= matchingTrackRows.length;
      syncSelection();
    }

    function syncSelection() {
      const count = root.querySelector("[data-selection-count]");
      const queue = root.querySelector("[data-queue-selected]");
      const empty = root.querySelector("[data-detail-empty]");
      root.querySelectorAll("[data-track-select]").forEach((button) => {
        const position = button.dataset.trackSelect;
        const selected = selectedTracks.has(position);
        button.textContent = selected ? "✓" : position;
        button.setAttribute("aria-pressed", String(selected));
        button.closest("[data-track-row]")?.classList.toggle("is-selected", selected);
      });
      const matchingPositions = new Set(matchingTrackRows.map(({ position }) => String(position)));
      const hiddenCount = [...selectedTracks].filter((position) => !matchingPositions.has(position)).length;
      if (count) {
        count.textContent = outputString(wasm.format_selection_count(selectedTracks.size, hiddenCount));
      }
      const selectAll = root.querySelector("[data-action='select-all']");
      if (selectAll) {
        selectAll.disabled = !matchingPositions.size;
        const allSelected = matchingPositions.size && [...matchingPositions].every((position) => selectedTracks.has(position));
        selectAll.textContent = outputString(wasm.format_select_all_label(Number(Boolean(trackQuery.trim())), Number(Boolean(allSelected))));
      }
      if (queue) {
        queue.disabled = queueInProgress || selectedTracks.size === 0;
        queue.textContent = queueInProgress ? "Añadiendo…" : "Añadir a la cola";
      }
      if (empty) empty.hidden = detailLoading || detailError || !detail || detail.tracks.length > 0;
    }

    function selectTrack(position, event, toggle = false) {
      const positions = matchingTrackRows.map(({ position }) => String(position)).join(",");
      const current = [...selectedTracks].join(",");
      const result = callRustString(
        "selection_toggle",
        [current, selectionAnchor, position, positions],
        Number(Boolean(toggle || event.ctrlKey || event.metaKey)),
        Number(Boolean(event.shiftKey)),
      );
      const [nextSelected = "", nextAnchor = ""] = result.split("\n");
      selectedTracks = new Set(nextSelected.split(",").filter(Boolean));
      selectionAnchor = nextAnchor;
      syncSelection();
    }

    function normalizedTrack(entry) {
      let track = entry;
      for (let depth = 0; depth < 4 && track; depth += 1) {
        const next = track.track || track.episode || track.item || track.data?.track || track.data?.episode ||
          track.data?.item || (!track.uri && track.data);
        if (!next || next === track) break;
        track = next;
      }
      const metadata = track.metadata || track.data?.metadata || track.data || track;
      const uri = String(track.uri || metadata.uri || track.link || metadata.link || "");
      const name = String(track.name || track.title || metadata.name || metadata.title || "");
      if (!/^spotify:(track|episode):/.test(uri) || !name) return null;
      const duration = Number(metadata.duration_ms ?? track.duration_ms ?? metadata.durationMs ?? track.durationMs ??
        metadata.duration?.totalMilliseconds ?? track.duration?.totalMilliseconds ?? metadata.duration?.milliseconds ??
        track.duration?.milliseconds ?? metadata.trackDuration?.totalMilliseconds);
      const durationMs = Number.isFinite(duration) && duration > 0 && duration <= 0xffffffff ? Math.floor(duration) : 0;
      if (uri.startsWith("spotify:episode:")) {
        const show = track.show || metadata.show || metadata.podcast;
        return { name, uri, artist: show?.name || metadata.publisher || "", album: "", durationMs,
          image: firstImageUrl([metadata.coverArt, metadata.covers, metadata.images, trackImage(track)]) };
      }
      const artistRaw = track.artists || metadata.artists || metadata.artist || metadata.artist_name || [];
      const artistEntries = Array.isArray(artistRaw) ? artistRaw : artistRaw.items || [artistRaw];
      const artistLinks = artistEntries.map((artist) => ({
        name: typeof artist === "string" ? artist : artist.name || artist.profile?.name || "",
        uri: extractEntityUri(artist, "artist"),
      })).filter((artist) => artist.name);
      const artists = artistLinks.map((artist) => artist.name).join(", ") || String(artistRaw || "");
      const albumRaw = track.album || metadata.album || metadata.albumOfTrack || {};
      const album = typeof albumRaw === "string" ? albumRaw : albumRaw.name || albumRaw.title || albumRaw.albumTitle || "";
      return {
        name, uri, artist: artists || "Artista desconocido", artistLinks, durationMs,
        album, albumUri: extractEntityUri(albumRaw, "album"), image: trackImage(track),
      };
    }

    function collectTracks(value) {
      const output = [];
      const queue = Array.isArray(value) ? [...value] : [value && (value.items || value.contents || value.tracks || value.data) || value];
      while (queue.length) {
        const entry = queue.shift();
        if (!entry) continue;
        if (Array.isArray(entry)) { queue.unshift(...entry); continue; }
        const track = normalizedTrack(entry);
        if (track) {
          output.push(track);
          continue;
        }
        const children = entry.items || entry.contents || entry.tracks || entry.data?.items || entry.data?.tracks;
        if (children && children !== entry) queue.push(children);
      }
      return output;
    }

    async function fetchPagedTracks(fetchPage, current) {
      const limit = 50;
      const seenPages = new Set();
      for (let offset = 0; alive && detail === current;) {
        const result = await fetchPage(offset, limit);
        if (!alive || detail !== current) break;
        const page = Array.isArray(result) ? result : result?.items ?? result?.contents?.items ?? result?.contents ?? result?.tracks?.items ?? result?.tracks ?? result?.data?.items;
        const tracks = collectTracks(result);
        const size = Array.isArray(page) ? page.length : tracks.length;
        if (!size) break;
        const total = result?.totalLength ?? result?.totalCount ?? result?.total;
        const signature = JSON.stringify(tracks.map(({ uri }) => uri));
        if (!Number.isFinite(total) && tracks.length && seenPages.has(signature)) break;
        seenPages.add(signature);
        for (const track of tracks) current.tracks.push(track);
        offset += size;
        if (Number.isFinite(total) ? offset >= total : size < limit) break;
      }
      return current.tracks;
    }

    async function fetchEntityTracks(item, current) {
      const graphql = Spicetify.GraphQL;
      const definitions = graphql?.Definitions;
      if (current.kindLabel === "Artist") {
        const definition = definitions?.queryArtistOverview;
        if (!definition || typeof graphql.Request !== "function") throw new Error("Spotify no permite consultar las canciones de este artista desde esta versión.");
        const response = await graphql.Request(definition, { uri: item.uri, locale: null });
        const artist = response && response.data && response.data.artistUnion;
        const discography = artist?.discography;
        current.name = artist?.profile?.name || current.name;
        current.image = firstImageUrl([artist?.visuals?.avatarImage, current.image]);
        current.releases = normalizeReleases([
          discography?.latest, ...discography?.popularReleasesAlbums?.items || [],
          ...discography?.albums?.items || [], ...discography?.singles?.items || [],
        ]);
        return collectTracks(discography?.topTracks);
      }
      const platform = Spicetify.Platform;
      const api = platform && platform.PlaylistAPI;
      if (current.kindLabel === "Liked" && typeof platform?.LibraryAPI?.getTracks === "function") {
        return fetchPagedTracks((offset, limit) => platform.LibraryAPI.getTracks({ offset, limit }), current);
      }
      if ((current.kindLabel === "Episodes" || current.kindLabel === "Liked") && typeof api?.getContents === "function") {
        return fetchPagedTracks((offset, limit) => api.getContents(item.uri, { offset, limit }), current);
      }
      if (item.kind.toLowerCase() === "show") {
        if (typeof platform?.ShowAPI?.getContents !== "function") {
          throw new Error("Esta versión de Spotify no ofrece acceso a episodios desde Ritmo.");
        }
        return fetchPagedTracks((offset, limit) => platform.ShowAPI.getContents(item.uri, { offset, limit }), current);
      }
      if (item.kind.toLowerCase() === "playlist" && api && typeof api.getContents === "function") {
        return fetchPagedTracks((offset, limit) => api.getContents(item.uri, { offset, limit }), current);
      }
      if (current.kindLabel === "Album") {
        const definition = definitions?.getAlbum || definitions?.getAlbumNameAndTracks;
        if (definition && typeof graphql.Request === "function") {
          try {
            return await fetchPagedTracks(async (offset, limit) => {
              const { data } = await graphql.Request(definition, { uri: item.uri, locale: null, offset, limit });
              const album = data?.albumUnion;
              if (!Array.isArray(album?.tracksV2?.items)) throw new Error("Spotify no devolvió las canciones del lanzamiento.");
              if (offset === 0) {
                current.name = album.name || current.name;
                current.image = firstImageUrl([album.coverArt, current.image]);
                current.artistLinks = (album.artists?.items || []).map((artist) => ({
                  name: artist.profile?.name || artist.name, uri: extractEntityUri(artist, "artist"),
                })).filter((artist) => artist.name);
                const year = album.date?.year || /^\d{4}/.exec(album.date?.isoString || "")?.[0];
                const count = album.tracksV2.totalCount;
                current.subtitle = [year, Number.isInteger(count) ? `${count} ${count === 1 ? "canción" : "canciones"}` : ""]
                  .filter(Boolean).join(" · ");
                current.albumType = { SINGLE: "Sencillo", EP: "EP", COMPILATION: "Recopilación" }[String(album.type).toUpperCase()];
                current.releases = normalizeReleases((album.moreAlbumsByArtist?.items || [])
                  .flatMap((artist) => artist.discography?.popularReleasesAlbums?.items || [])).filter(({ uri }) => uri !== item.uri);
              }
              return { items: album.tracksV2.items, totalCount: album.tracksV2.totalCount };
            }, current);
          } catch (error) {
            if (typeof platform?.AlbumAPI?.getContents !== "function" || current.tracks.length) throw error;
          }
        }
        if (typeof platform?.AlbumAPI?.getContents === "function") {
          return fetchPagedTracks((offset, limit) => platform.AlbumAPI.getContents(item.uri, { offset, limit }), current);
        }
      }
      throw new Error("Spotify no ha expuesto la lista de canciones para este tipo de elemento.");
    }

    function normalizeReleases(items) {
      const releases = new Map();
      for (const item of items) {
        for (const album of item?.releases?.items || [item]) {
          const uri = extractEntityUri(album, "album");
          if (uri && album.name && !releases.has(uri)) {
            releases.set(uri, { uri, name: album.name, kind: "Album", image: firstImageUrl([album.coverArt, album.images]) });
          }
        }
      }
      return [...releases.values()];
    }

    async function openLibraryItem(item, fromDetail = false) {
      if (fromDetail && detail?.uri === item.uri) return;
      if (fromDetail && detail && !detailLoading) {
        detailTrail.push({ detail, trackQuery, trackVisibleLimit, selectedTracks, selectionAnchor, detailError });
      } else {
        detailTrail.length = 0;
      }
      trackQuery = "";
      trackVisibleLimit = trackPageSize;
      const kind = item.kind[0].toUpperCase() + item.kind.slice(1).toLowerCase();
      const current = { ...item, image: item.image || item.mosaic?.[0] || "", kindLabel: kind,
        subtitle: kind === "Artist" ? "Canciones populares" : "Tu biblioteca", tracks: [] };
      detail = current;
      selectedTracks = new Set();
      selectionAnchor = "";
      detailLoading = true;
      detailError = "";
      paint();
      const playlistApi = Spicetify.Platform?.PlaylistAPI;
      if (kind === "Playlist" && typeof playlistApi?.getMetadata === "function" && (item.name === "Playlist" || !item.image)) {
        Promise.resolve().then(() => playlistApi.getMetadata(item.uri)).then((result) => {
          if (!alive || detail !== current || !result) return;
          const metadata = result.metadata || result;
          const name = metadata.name || metadata.title || result.name;
          const image = firstImageUrl([metadata.images, metadata.coverArt, metadata.image, metadata.picture, result.images]);
          if (current.name === "Playlist" && typeof name === "string" && name.trim()) current.name = name;
          if (!current.image && image) current.image = image;
          const heading = root.querySelector(".ritmo-detail-copy h1");
          if (heading) heading.textContent = current.name;
          if (image && image === current.image) {
            const cover = root.querySelector(".ritmo-detail-cover");
            if (cover && !cover.querySelector("img")) {
              const art = document.createElement("img");
              art.src = image;
              art.alt = "";
              cover.replaceChildren(art);
            }
          }
        }).catch((error) => console.info("Ritmo: no se pudo cargar la portada de la playlist", error));
      }
      try {
        current.tracks = await fetchEntityTracks(item, current);
        if (!current.image && current.tracks.length) {
          const covers = [];
          for (const track of current.tracks) {
            if (track.image && !covers.includes(track.image)) {
              covers.push(track.image);
              if (covers.length === 4) break;
            }
          }
          current.image = covers[0] || "";
          current.mosaic = covers.length === 4 ? covers : [];
        }
      } catch (error) {
        if (!alive || detail !== current) return;
        detailError = error && error.message || "No se pudieron cargar las canciones.";
        console.info("Ritmo: no se pudo abrir el elemento de la biblioteca", error);
      } finally {
        if (alive && detail === current) {
          detailLoading = false;
          paint();
        }
      }
    }

    function onCollectionRequest(event) {
      const request = event.detail || {};
      const saved = savedCollection(request.uri);
      if (saved) {
        try { sessionStorage.removeItem("ritmo-pending-collection"); } catch (_) {}
        openLibraryItem({ ...saved, trackUri: request.trackUri }, true);
        return;
      }
      const type = /^spotify:(playlist|album|artist):[a-z0-9]+$/i.exec(request.uri)?.[1];
      if (!type) return;
      const kind = { playlist: "Playlist", album: "Album", artist: "Artist" }[type.toLowerCase()];
      const fallbackName = { Playlist: "Playlist", Album: "Álbum", Artist: "Artista" }[kind];
      try { sessionStorage.removeItem("ritmo-pending-collection"); } catch (_) {}
      const item = libraryEntries.find((candidate) => candidate.uri === request.uri) || {
        uri: request.uri, kind, name: request.name || fallbackName, image: firstImageUrl([request.image]),
      };
      openLibraryItem({ ...item, trackUri: request.trackUri }, true);
    }

    function formatTime(milliseconds) {
      const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
      return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    }

    // Progress is a high-frequency signal. Update its own nodes so hover,
    // focus, and controls retain their DOM identity instead of blinking.
    function updateTransport(state) {
      const title = root.querySelector("[data-transport-title]");
      if (title) {
        title.textContent = state.title || "Ritmo";
        title.title = title.textContent;
      }
      const play = root.querySelector("[data-action='transport-play']");
      if (play) {
        const label = state.playing ? "Pausar" : "Reproducir";
        play.textContent = state.playing ? "Ⅱ" : "▶";
        play.title = label;
        play.setAttribute("aria-label", label);
      }
      const shuffle = root.querySelector("[data-action='toggle-shuffle']");
      if (shuffle) shuffle.setAttribute("aria-pressed", String(Boolean(state.shuffle)));
      const like = root.querySelector("[data-transport-like]");
      if (like) {
        like.textContent = state.liked ? "♥" : "♡";
        like.setAttribute("aria-pressed", String(Boolean(state.liked)));
        const label = state.liked ? "Quitar de Me gusta" : "Guardar en Me gusta";
        like.title = label;
        like.setAttribute("aria-label", label);
      }
      updateProgress();
    }

    function updateProgress() {
      if (!alive || !wasm || !root || lyricsDrawer?.hidden) return;
      updateLyricsFromSpicyLyrics();
    }

    function normalizeLibrary(raw) {
      const output = [];
      const visited = new Set();
      const queue = Array.isArray(raw)
        ? [...raw]
        : [raw && (raw.items || raw.children || raw.entries || raw.contents || raw.data) || raw];

      const traversed = new WeakSet();
      while (queue.length) {
        const value = queue.shift();
        if (!value || typeof value !== "object" || traversed.has(value)) continue;
        traversed.add(value);
        if (Array.isArray(value)) {
          queue.unshift(...value);
          continue;
        }

        const entry = value.data && typeof value.data === "object" ? { ...value.data, ...value } : value;
        const uri = String(entry.uri || entry.link || entry.playlist_uri || "");
        const saved = savedCollection(uri);
        if (saved) continue;
        const metadata = entry.metadata || entry.attributes || {};
        const name = String(entry.name || entry.title || metadata.name || metadata.title || "");
        const uriKind = uri.match(/^spotify:(playlist|album|artist|show|audiobook):/i)?.[1];
        const kind = String(uriKind || entry.type || metadata.type || (uri.split(":")[1] || "playlist")).toLowerCase();
        const allowed = /^(playlist|album|artist|show|audiobook)$/.test(kind) ||
          /^(spotify:(playlist|album|artist|show|audiobook):)/.test(uri);

        if (allowed && uri && name && !visited.has(uri)) {
          visited.add(uri);
          const sources = entry.images || metadata.images || entry.coverArt?.sources || [];
          const image = firstImageUrl([
            entry.image_url, entry.imageURL, entry.image, metadata.image_url,
            sources, metadata.coverArt && metadata.coverArt.sources,
          ]);
          output.push({ name, kind: kind[0].toUpperCase() + kind.slice(1), uri, image });
        }

        const children = entry.children || entry.items || entry.contents || entry.data?.items;
        if (children && children !== value) queue.push(children);
      }
      return output;
    }

    async function loadLibrary() {
      const platform = Spicetify.Platform;
      const rootlist = platform && platform.RootlistAPI;
      const library = platform && platform.LibraryAPI;
      if (rootlist && typeof rootlist.getContents === "function") {
        try {
          const flattened = await rootlist.getContents({ flatten: true });
          const items = normalizeLibrary(flattened);
          if (items.length) {
            // Rootlist includes playlists and folders; LibraryAPI supplies the
            // saved albums, followed artists, and podcasts for the other tabs.
            const categories = await loadLibraryCategories(library);
            return mergeLibrary(items, categories);
          }
        } catch (error) {
          console.info("Ritmo: RootlistAPI not available; trying LibraryAPI", error);
        }
        try {
          const items = normalizeLibrary(await rootlist.getContents());
          return mergeLibrary(items, await loadLibraryCategories(library));
        } catch (error) {
          console.info("Ritmo: could not read the Spotify root list", error);
        }
      }
      if (library && typeof library.getContents === "function") {
        try { return mergeLibrary(normalizeLibrary(await library.getContents()), await loadLibraryCategories(library)); }
        catch (error) { console.info("Ritmo: could not read the Spotify library", error); }
      }
      return [];
    }

    async function loadLibraryCategories(library) {
      if (!library || typeof library.getContents !== "function" || typeof library.getContentsPrimaryFilterId !== "function") return [];
      const categories = ["album", "artist", "show"];
      const pages = await Promise.all(categories.map(async (kind) => {
        const found = new Map();
        try {
          const filter = library.getContentsPrimaryFilterId(kind) || library.getContentsPrimaryFilterId(kind.toUpperCase());
          if (!filter) return [];
          const limit = 50;
          for (let offset = 0; alive; offset += limit) {
            const result = await library.getContents({
              offset, limit, filters: [filter], sortOrder: "", sortDirection: "",
              textFilter: "", allAvailableConfigsProvided: true,
            });
            const previousSize = found.size;
            for (const item of normalizeLibrary(result)) found.set(item.uri, item);
            const total = result?.totalCount ?? result?.total;
            if (found.size === previousSize || (Number.isFinite(total) && offset + limit >= total)) break;
          }
        } catch (error) {
          console.info(`Ritmo: no se pudo cargar ${kind}`, error);
        }
        return [...found.values()];
      }));
      return pages.flat();
    }

    function mergeLibrary(...groups) {
      const merged = new Map();
      for (const item of groups.flat()) {
        const prior = merged.get(item.uri);
        merged.set(item.uri, prior ? { ...prior, ...item, image: item.image || prior.image } : item);
      }
      return [...merged.values()];
    }

    function paintCardCover(uri, image) {
      const card = [...root.querySelectorAll(".ritmo-card")].find((candidate) => candidate.dataset.uri === uri);
      const art = card && card.querySelector(".ritmo-card-art");
      if (!art || !image || art.querySelector("img")) return;
      const img = document.createElement("img");
      img.src = image;
      img.alt = "";
      img.loading = "lazy";
      const play = art.querySelector(".ritmo-card-play");
      art.querySelector("[aria-hidden='true']")?.remove();
      art.insertBefore(img, play || null);
    }

    function paintCardMosaic(uri, images) {
      const card = [...root.querySelectorAll(".ritmo-card")].find((candidate) => candidate.dataset.uri === uri);
      const art = card && card.querySelector(".ritmo-card-art");
      if (!art || !images.length || art.querySelector("img, .ritmo-card-mosaic")) return;
      art.querySelector("[aria-hidden='true']")?.remove();
      const mosaic = document.createElement("span");
      mosaic.className = "ritmo-card-mosaic";
      mosaic.setAttribute("aria-hidden", "true");
      for (const image of images.slice(0, 4)) {
        const img = document.createElement("img");
        img.src = image;
        img.alt = "";
        img.loading = "lazy";
        mosaic.appendChild(img);
      }
      const play = art.querySelector(".ritmo-card-play");
      art.insertBefore(mosaic, play || null);
    }

    function trackImage(track) {
      const metadata = track && (track.metadata || track.data?.metadata || track.data || track);
      const album = metadata && (metadata.album || metadata.albumOfTrack || metadata.album_metadata);
      return firstImageUrl([
        track && track.images, metadata && metadata.images, metadata && metadata.image_url,
        metadata && metadata.image_xlarge_url, metadata && metadata.image_large_url,
        album && album.images, album && album.coverArt, album && album.image,
      ]);
    }

    async function loadMissingPlaylistCovers(items) {
      const playlistApi = Spicetify.Platform && Spicetify.Platform.PlaylistAPI;
      if (!playlistApi || typeof playlistApi.getMetadata !== "function") return;
      const missing = items.filter((item) => {
        const key = collectionKey(item.uri);
        const cached = coverCache.get(key);
        if (cached && !item.image && !item.mosaic) {
          if (cached.image) item.image = cached.image;
          if (cached.mosaic) item.mosaic = cached.mosaic;
        }
        return item.kind.toLowerCase() === "playlist" && !item.image && !item.mosaic && !coverLookups.has(key);
      });
      for (const item of missing) coverLookups.add(collectionKey(item.uri));
      for (let offset = 0; offset < missing.length; offset += 5) {
        if (!alive) return;
        const batch = missing.slice(offset, offset + 5);
        await Promise.all(batch.map(async (item) => {
          const key = collectionKey(item.uri);
          try {
            const metadata = await playlistApi.getMetadata(item.uri);
            let image = firstImageUrl([
              metadata && metadata.images, metadata && metadata.coverArt,
              metadata && metadata.image, metadata && metadata.picture,
              metadata && metadata.metadata,
            ]);
            if (image && alive) {
              item.image = image;
              coverCache.set(key, { image });
              paintCardCover(item.uri, image);
              refreshSidebarCover(item.uri, image);
              return;
            }
            // Some playlists have no uploaded cover. Spotify displays a
            // four-tile collage made from the first tracks instead.
            if (typeof playlistApi.getContents !== "function") {
              coverLookups.delete(key);
              return;
            }
            const contents = await playlistApi.getContents(item.uri, { offset: 0, limit: 4 });
            const tracks = Array.isArray(contents) ? contents : contents && (contents.items || contents.contents || contents.data?.items) || [];
            const images = tracks.map(trackImage).filter(Boolean).slice(0, 4);
            if (images.length && alive) {
              item.mosaic = images;
              coverCache.set(key, { mosaic: images });
              paintCardMosaic(item.uri, images);
              refreshSidebarCover(item.uri, images[0]);
            } else {
              coverLookups.delete(key);
            }
          } catch (error) {
            coverLookups.delete(key);
            console.info("Ritmo: playlist artwork unavailable", item.uri, error);
          }
        }));
      }
    }

    function applyLibraryFilter() {
      const grid = root.querySelector("[data-library-grid]");
      if (!grid) return;
      syncLibraryView(grid);
      const search = root.querySelector("[data-library-search]");
      if (search && search.value !== libraryQuery) search.value = libraryQuery;
      const matches = libraryEntries.filter((item) => {
        const type = collectionCategory(item);
        return (activeLibraryKind === "all" || type === activeLibraryKind) && matchesSearch(item.name, libraryQuery);
      });
      const shown = matches.slice(0, libraryVisibleLimit);
      grid.innerHTML = renderLibrary(shown);
      for (const item of shown) if (item.mosaic) paintCardMosaic(item.uri, item.mosaic);
      loadMissingPlaylistCovers(shown);
      const empty = root.querySelector("[data-empty]");
      if (empty) {
        empty.hidden = matches.length > 0;
        empty.textContent = libraryLoading ? "Cargando tu biblioteca…" : "No hay elementos en esta vista.";
      }
      const count = root.querySelector("[data-library-count]");
      if (count) count.textContent = matches.length > shown.length ? `${shown.length} de ${matches.length}` : `${matches.length} elementos`;
      const more = root.querySelector("[data-library-more]");
      if (more) more.hidden = shown.length >= matches.length;
      root.querySelectorAll("[data-filter-kind]").forEach((button) => {
        button.classList.toggle("is-active", button.dataset.filterKind === activeLibraryKind);
      });
    }

    let lastLibraryRefresh = 0;
    let libraryRefreshPending = false;
    async function refreshLibrary() {
      if (!alive || libraryRefreshPending) return;
      libraryRefreshPending = true;
      lastLibraryRefresh = Date.now();
      try {
        const previous = new Map(libraryEntries.map((item) => [collectionKey(item.uri), item]));
        const loaded = await loadLibrary();
        if (!alive) return;
        libraryEntries = [...savedCollections, ...loaded].map((item) => {
          const key = collectionKey(item.uri);
          const old = previous.get(key) || coverCache.get(key);
          return old ? { ...item, image: item.image || old.image || "", mosaic: item.mosaic || old.mosaic } : item;
        });
        renderSidebarItems();
        if (!detail) applyLibraryFilter();
        syncSaveCollectionButton();
      } catch (_) {} finally {
        libraryRefreshPending = false;
      }
    }

    function onWindowFocusRefresh() {
      if (Date.now() - lastLibraryRefresh > 3500) refreshLibrary();
    }

    function sameCollectionUri(a, b) {
      if (!a || !b) return false;
      if (a === b) return true;
      const ma = String(a).match(/spotify:(?:user:[^:]+:)?(playlist|album|artist|show):([a-z0-9]+)/i);
      const mb = String(b).match(/spotify:(?:user:[^:]+:)?(playlist|album|artist|show):([a-z0-9]+)/i);
      return Boolean(ma && mb && ma[1].toLowerCase() === mb[1].toLowerCase() && ma[2] === mb[2]);
    }

    function applySaveButtonState(btn, saved) {
      if (!btn) return;
      btn.innerHTML = saved ? "✓ <span>Quitar de biblioteca</span>" : "♡ <span>Guardar en biblioteca</span>";
      btn.setAttribute("aria-pressed", String(Boolean(saved)));
      btn.title = saved ? "Quitar de Tu biblioteca" : "Guardar en Tu biblioteca";
    }

    async function syncSaveCollectionButton(overrideSaved) {
      const btn = root?.querySelector("[data-save-collection]");
      const uri = detail?.uri;
      if (!btn || !uri) return;
      if (typeof overrideSaved === "boolean") {
        applySaveButtonState(btn, overrideSaved);
        return;
      }
      let saved = libraryEntries.some((item) => sameCollectionUri(item.uri, uri));
      applySaveButtonState(btn, saved);
      const isPlaylist = /:playlist:/i.test(uri);
      const rootlistContains = isPlaylist && window.Spicetify?.Platform?.RootlistAPI?.contains;
      const libraryContains = !isPlaylist && window.Spicetify?.Platform?.LibraryAPI?.contains;
      const checker = rootlistContains || libraryContains;
      if (typeof checker === "function") {
        try {
          const result = await (isPlaylist
            ? window.Spicetify.Platform.RootlistAPI.contains([uri])
            : window.Spicetify.Platform.LibraryAPI.contains(uri));
          const apiSaved = Array.isArray(result) ? Boolean(result[0]) : Boolean(result);
          if (alive && detail?.uri === uri && apiSaved !== saved) {
            applySaveButtonState(btn, apiSaved);
          }
        } catch (_) {}
      }
    }

    async function copyDetailLink() {
      const url = detail?.uri ? callRustString("uri_to_web_url", [detail.uri]) : "";
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        window.Spicetify?.showNotification?.("Enlace copiado al portapapeles");
      } catch (_) {}
    }

    async function toggleSaveCollection() {
      const current = detail;
      const uri = current?.uri;
      if (!uri) return;
      const btn = root?.querySelector("[data-save-collection]");
      const saved = btn?.getAttribute("aria-pressed") === "true"
        || libraryEntries.some((item) => sameCollectionUri(item.uri, uri));
      const library = window.Spicetify?.Platform?.LibraryAPI;
      const rootlist = window.Spicetify?.Platform?.RootlistAPI;
      const isPlaylist = /:playlist:/i.test(uri);
      try {
        if (saved) {
          if (isPlaylist && typeof rootlist?.remove === "function") {
            await rootlist.remove([{ uri }]);
          } else if (typeof library?.remove === "function") {
            await library.remove({ uris: [uri] });
          }
          libraryEntries = libraryEntries.filter((item) => !sameCollectionUri(item.uri, uri));
          renderSidebarItems();
          applySaveButtonState(btn, false);
          window.Spicetify?.showNotification?.("Quitado de Tu biblioteca");
        } else {
          if (isPlaylist && typeof rootlist?.add === "function") {
            await rootlist.add([uri], { after: "end" });
          } else if (typeof library?.add === "function") {
            await library.add({ uris: [uri] });
          }
          if (!libraryEntries.some((item) => sameCollectionUri(item.uri, uri))) {
            const entry = {
              uri,
              name: current.name || "Playlist",
              kind: current.kindLabel || "Playlist",
              image: current.image || "",
              mosaic: current.mosaic,
            };
            if (entry.image || entry.mosaic) {
              coverCache.set(collectionKey(uri), { image: entry.image, mosaic: entry.mosaic });
            }
            libraryEntries = [...savedCollections, entry, ...libraryEntries.filter((item) => item.kind !== "Liked" && item.kind !== "Episodes")];
          }
          renderSidebarItems();
          applySaveButtonState(btn, true);
          window.Spicetify?.showNotification?.("Añadido a Tu biblioteca");
        }
        window.setTimeout(refreshLibrary, 700);
      } catch (error) {
        console.info("Ritmo: no se pudo actualizar Tu biblioteca", error);
      }
    }

    async function queueSelection() {
      if (!detail || queueInProgress) return;
      const tracks = detail.tracks.filter((track, index) => selectedTracks.has(String(index + 1)))
        .map(({ uri }) => ({ uri }));
      if (!tracks.length) return;
      queueInProgress = true;
      syncSelection();
      try {
        if (typeof Spicetify.addToQueue !== "function") throw new Error("addToQueue no disponible");
        await Spicetify.addToQueue(tracks);
        Spicetify.showNotification?.(tracks.length === 1 ? "Canción añadida a la cola" : `${tracks.length} canciones añadidas a la cola`);
      } catch (error) {
        console.info("Ritmo: no se pudo añadir la selección a la cola", error);
        Spicetify.showNotification?.("No se pudo añadir la selección a la cola", true);
      } finally {
        queueInProgress = false;
        if (alive && detail) syncSelection();
      }
    }

    function syncLibraryView(grid) {
      if (!grid) return;
      grid.classList.toggle("ritmo-grid-list", libraryView === "list");
      for (const control of root.querySelectorAll("[data-library-view]")) {
        control.setAttribute("aria-pressed", String(control.dataset.libraryView === libraryView));
      }
    }

    const onClick = (event) => {
      const view = event.target.closest("[data-library-view]");
      if (view) {
        libraryView = view.dataset.libraryView;
        try { localStorage.setItem("ritmo-library-view", libraryView); } catch (_) {}
        syncLibraryView(root.querySelector("[data-library-grid]"));
        return;
      }
      const lyric = event.target.closest("[data-lyric-index]");
      if (lyric) {
        const source = sourceLyricNodes[Number(lyric.dataset.lyricIndex)];
        if (typeof source?.timeMs === "number" && player) {
          const duration = Number(player.getDuration()) || 0;
          if (duration > 0) player.seek(Math.min(1, Math.max(0, source.timeMs / duration)));
        } else {
          source?.click?.();
        }
        return;
      }

      const themeOption = event.target.closest(".ritmo-theme-option");
      if (themeOption) {
        const theme = themeOption.dataset.ritmoTheme;
        document.documentElement.dataset.ritmoTheme = theme;
        try { localStorage.setItem("ritmo-theme", theme); } catch (_) {}
        syncThemePicker();
        return;
      }

      const button = event.target.closest("[data-action]");
      if (button && player) {
        switch (button.dataset.action) {
          case "open-update": showUpdateModal(); return;
          case "open-current-track": openCurrentTrack(); return;
          case "copy-link": copyDetailLink(); return;
          case "toggle-save-collection": toggleSaveCollection(); return;
          case "toggle-like": player.toggleHeart?.(); window.setTimeout(paint, 140); return;
          case "toggle-sidebar": changeSidebarMode(); return;
          case "toggle-lyrics": toggleLyrics(); return;
          case "close-theme": closeThemePicker(); return;
          case "toggle-shuffle": player.toggleShuffle?.(); window.setTimeout(paint, 120); return;
          case "transport-play": player.togglePlay(); return;
          case "previous": player.back(); return;
          case "next": player.next(); return;
          case "transport-play": player.togglePlay(); return;
          case "play": player.togglePlay(); break;
          case "back": goBack(); return;
          case "play-context":
            if (detail) player.playUri(detail.uri).catch((error) => console.info("Ritmo: no se pudo reproducir", error));
            return;
          case "shuffle-context":
            if (detail) {
              if (!player.getShuffle?.()) player.toggleShuffle?.();
              const tracks = detail.tracks || [];
              const target = tracks.length ? tracks[Math.floor(Math.random() * tracks.length)]?.uri : detail.uri;
              player.playUri(target || detail.uri).catch((error) => console.info("Ritmo: no se pudo reproducir en aleatorio", error));
            }
            return;
          case "open-native":
            if (detail?.uri) {
              const path = callRustString("uri_to_native_path", [detail.uri]);
              if (path) Spicetify.Platform?.History?.push(path);
            }
            return;
          case "select-all":
            if (detail) {
              const positions = matchingTrackRows.map(({ position }) => String(position)).join(",");
              const next = callRustString("selection_select_all", [[...selectedTracks].join(","), positions]);
              selectedTracks = new Set(next.split(",").filter(Boolean));
              syncSelection();
            }
            return;
          case "queue-selected": queueSelection(); return;
          case "track-more":
            trackVisibleLimit += trackPageSize;
            applyTrackFilter();
            return;
          case "library-more":
            libraryVisibleLimit += libraryPageSize;
            applyLibraryFilter();
            return;
        }
        window.setTimeout(paint, 180);
        return;
      }

      const trackRow = event.target.closest("[data-track-row]");
      const selectButton = trackRow?.querySelector("[data-track-select]");
      if (selectButton && (event.target === selectButton || event.ctrlKey || event.metaKey || event.shiftKey)) {
        selectTrack(selectButton.dataset.trackSelect, event, event.target === selectButton);
        return;
      }

      const playTrack = event.target.closest("[data-play-track]");
      if (playTrack && player) {
        player.playUri(playTrack.dataset.playTrack).catch((error) => console.info("Ritmo: no se pudo reproducir la canción", error));
        return;
      }

      const entityLink = event.target.closest("[data-open-artist], [data-open-album]");
      if (entityLink) {
        const isArtist = !!entityLink.dataset.openArtist;
        const uri = isArtist ? entityLink.dataset.openArtist : entityLink.dataset.openAlbum;
        const kind = isArtist ? "Artist" : "Album";
        const item = libraryEntries.find((candidate) => candidate.uri === uri) || {
          uri, kind, name: entityLink.textContent.trim() || kind, image: "",
        };
        openLibraryItem(item, true);
        return;
      }

      if (selectButton && !event.target.closest("button, a")) {
        if (event.detail === 2 || event.ctrlKey || event.metaKey || event.shiftKey) {
          selectTrack(selectButton.dataset.trackSelect, event);
        } else if (player) {
          player.playUri(trackRow.dataset.trackUri).catch((error) => console.info("Ritmo: no se pudo reproducir la canción", error));
        }
        return;
      }

      const filter = event.target.closest("[data-filter-kind]");
      if (filter) {
        activeLibraryKind = filter.dataset.filterKind;
        libraryVisibleLimit = libraryPageSize;
        applyLibraryFilter();
        return;
      }

      const item = event.target.closest("[data-uri]");
      if (item && item.dataset.uri && player) {
        const release = detail?.releases?.find((candidate) => candidate.uri === item.dataset.uri);
        const entry = release || libraryEntries.find((candidate) => candidate.uri === item.dataset.uri);
        if (entry && /^(playlist|artist|album|show)$/.test(collectionCategory(entry))) openLibraryItem(entry, Boolean(release));
        else player.playUri(item.dataset.uri).catch((error) => console.info("Ritmo: Spotify could not start that item", error));
      }
    };

    const onChange = (event) => {
      if (event.target.matches("[data-progress]") && player) {
        player.seek(Number(event.target.value) / 1000);
      }
    };

    const onInput = (event) => {
      if (event.target.matches("[data-volume]") && player) {
        player.setVolume(Number(event.target.value) / 100);
      } else if (event.target.matches("[data-progress]") && player) {
        const current = root.querySelector("[data-progress-now]");
        if (current) current.textContent = formatTime(Number(event.target.value) * player.getDuration() / 1000);
      } else if (event.target.matches("[data-library-search]")) {
        libraryQuery = event.target.value;
        libraryVisibleLimit = libraryPageSize;
        applyLibraryFilter();
      } else if (event.target.matches("[data-track-search]")) {
        trackQuery = event.target.value;
        trackVisibleLimit = trackPageSize;
        applyTrackFilter();
      }
    };

    async function start() {
      while (alive && (!window.Spicetify || !Spicetify.Player || !Spicetify.React)) {
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }
      if (!alive) return;

      player = Spicetify.Player;
      const binary = Uint8Array.from(atob(RITMO_WASM_BASE64), (character) => character.charCodeAt(0));
      const result = await WebAssembly.instantiate(binary, {});
      if (!alive) return;
      wasm = result.instance.exports;
      root.innerHTML = outputString(wasm.render_transport()) + outputString(wasm.render_theme_picker()) +
        "<div data-ritmo-lyrics hidden></div><div data-ritmo-content></div>";
      lyricsDrawer = root.querySelector("[data-ritmo-lyrics]");
      mountSidebar();
      lyricMarkup = callRustString("render_lyrics_panel", ["Letras sincronizadas", "", "Abre Spicy Lyrics para sincronizar las letras en Ritmo"]);
      root.addEventListener("click", onClick);
      root.addEventListener("input", onInput);
      root.addEventListener("change", onChange);
      document.addEventListener("keydown", onKeyDown);
      window.addEventListener("ritmo:open-collection", onCollectionRequest);
      window.addEventListener("ritmo:home", showRitmoHome);
      window.addEventListener("ritmo:open-theme", openThemePicker);
      window.addEventListener("focus", onWindowFocusRefresh);
      Spicetify.Platform?.LibraryAPI?.getEvents?.()?.addListener?.("update", refreshLibrary);
      Spicetify.Platform?.RootlistAPI?.getEvents?.()?.addListener?.("update", refreshLibrary);
      player.addEventListener("songchange", handleSongChange);
      player.addEventListener("onplaypause", paint);
      player.addEventListener("onprogress", updateProgress);
      lyricsRefreshTimer = window.setInterval(() => {
        if (!player.isPlaying() && !document.hidden) updateProgress();
      }, 500);
      paint();
      updateProgress();
      let pendingCollection = null;
      try { pendingCollection = JSON.parse(sessionStorage.getItem("ritmo-pending-collection") || "null"); } catch (_) {}
      if (pendingCollection) onCollectionRequest({ detail: pendingCollection });
      try { if (sessionStorage.getItem("ritmo-open-theme") === "1") openThemePicker(); } catch (_) {}
      window.dispatchEvent(new Event("ritmo:ready"));
      checkForRitmoUpdate();
      libraryEntries = [...savedCollections, ...await loadLibrary()];
      libraryLoading = false;
      renderSidebarItems();
      paint();
    }

    const onKeyDown = (event) => {
      if (!alive || !root) return;
      if (event.key === "Escape") {
        const picker = root.querySelector("[data-ritmo-theme-picker]");
        if (picker && !picker.hidden) { closeThemePicker(); return; }
        if (lyricsDrawer && !lyricsDrawer.hidden) { toggleLyrics(); return; }
        return;
      }
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const activeTag = document.activeElement?.tagName;
        if (activeTag === "INPUT" || activeTag === "TEXTAREA" || document.activeElement?.isContentEditable) return;
        const target = root.querySelector("[data-track-search]") || root.querySelector("[data-library-search]");
        if (target) {
          event.preventDefault();
          target.focus();
        }
      }
    };

    start().catch((error) => {
      if (alive && root) {
        root.innerHTML = "<section class='ritmo-error'><h1>No se pudo iniciar Ritmo</h1><p>Vuelve a compilar la app desde la carpeta del proyecto.</p></section>";
        window.dispatchEvent(new Event("ritmo:ready"));
        console.error("Ritmo Rust/WASM failed to start:", error);
      }
    });

    return () => {
      alive = false;
      sidebarResize?.disconnect();
      sidebarMountObserver?.disconnect();
      sidebarContainer?.classList.remove("ritmo-sidebar-active");
      sidebar?.remove();
      sidebarReturn?.remove();
      window.clearInterval(lyricsRefreshTimer);
      document.body.classList.remove("ritmo-active");
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("focus", onWindowFocusRefresh);
      Spicetify.Platform?.LibraryAPI?.getEvents?.()?.removeListener?.("update", refreshLibrary);
      Spicetify.Platform?.RootlistAPI?.getEvents?.()?.removeListener?.("update", refreshLibrary);
      if (root) {
        root.removeEventListener("click", onClick);
        root.removeEventListener("input", onInput);
        root.removeEventListener("change", onChange);
      }
      window.removeEventListener("ritmo:open-collection", onCollectionRequest);
      window.removeEventListener("ritmo:home", showRitmoHome);
      window.removeEventListener("ritmo:open-theme", openThemePicker);
      if (player) {
        player.removeEventListener("songchange", handleSongChange);
        player.removeEventListener("onplaypause", paint);
        player.removeEventListener("onprogress", updateProgress);
      }
    };
  }, []);

  return RitmoReact.createElement("main", { className: "ritmo-root", ref: mount },
    RitmoReact.createElement("div", { className: "ritmo-start-screen ritmo-start-inline", role: "status" },
      RitmoReact.createElement("span", { className: "ritmo-start-mark", "aria-hidden": true }, RitmoReact.createElement("i")),
      RitmoReact.createElement("strong", null, "Iniciando Ritmo")));
}
