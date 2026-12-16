// Keep Ritmo as Spotify's opening surface and route collection navigation into it.
(async function ritmoStartup() {
  const destination = "/ritmo-rust";
  const bootClass = "ritmo-booting";
  const html = document.documentElement;
  try {
    const savedTheme = localStorage.getItem("ritmo-theme");
    if (/^(violeta|oscuro|blanco|jade|oceano|carmesi|ambar|nordico|medianoche|crema)$/.test(savedTheme)) html.dataset.ritmoTheme = savedTheme;
  } catch (_) {}
  const isEs = /^es\b/i.test(navigator.language || navigator.languages?.[0] || "es");
  const screen = document.createElement("div");
  screen.className = "ritmo-start-screen";
  screen.setAttribute("role", "status");
  screen.innerHTML = `<span class='ritmo-start-mark' aria-hidden='true'><i></i></span><strong>${isEs ? "Iniciando Ritmo" : "Starting Ritmo"}</strong>`;
  html.classList.add(bootClass);

  const adOrigin = "https://open.spotifycdn.com";
  const seenFrames = new WeakSet();
  const frameSelector = "iframe#leaderboard-ad-element";
  function prepareLeaderboardFrame(frame) {
    if (!frame || seenFrames.has(frame) || frame.src !== `${adOrigin}/cdn/templates/leaderboard.html`) return;
    seenFrames.add(frame);
    frame.setAttribute("data-ritmo-frame-loading", "");
    const onMessage = (event) => {
      if (event.origin === adOrigin && event.source === frame.contentWindow && event.data?.type === "sax-ad-rendered") {
        restoreFrame();
      }
    };
    const deadline = window.setTimeout(restoreFrame, 2500);
    window.addEventListener("message", onMessage);
    function restoreFrame() {
      window.clearTimeout(deadline);
      window.removeEventListener("message", onMessage);
      frame.removeAttribute("data-ritmo-frame-loading");
    }
  }

  const frameObserver = new MutationObserver((records) => {
    for (const { addedNodes } of records) {
      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.id === "leaderboard-ad-element") prepareLeaderboardFrame(node);
        else if (node.childElementCount) prepareLeaderboardFrame(node.querySelector(frameSelector));
      }
    }
  });
  frameObserver.observe(document.body, { childList: true, subtree: true });
  prepareLeaderboardFrame(document.querySelector(frameSelector));

  const mountScreen = () => {
    if (!screen.isConnected) document.querySelector(".Root__main-view .main-view-container")?.append(screen);
  };
  const startupObserver = new MutationObserver(mountScreen);
  startupObserver.observe(document.body, { childList: true, subtree: true });
  mountScreen();

  const bootTimeout = window.setTimeout(endStartup, 7000);
  window.addEventListener("ritmo:ready", endStartup, { once: true });
  function endStartup() {
    window.clearTimeout(bootTimeout);
    window.removeEventListener("ritmo:ready", endStartup);
    startupObserver.disconnect();
    html.classList.remove(bootClass);
    screen.remove();
  }
  const isSpotifyHome = (location) => /^\/(?:home)?\/?(?:[?#].*)?$/.test(
    typeof location === "string" ? location : location?.pathname || location?.path || "",
  );

  const getCollection = (value) => {
    const text = typeof value === "string" ? value : value?.pathname || value?.path || value?.href || value?.uri || "";
    if (/^(?:spotify:(?:user:[^:]+:)?collection:your-episodes|\/(?:user\/[^/]+\/)?collection\/(?:episodes|your-episodes))(?:\/?$|[?#])/i.test(text)) {
      return "spotify:collection:your-episodes";
    }
    if (/^(?:spotify:(?:user:[^:]+:)?collection(?::tracks)?|\/(?:user\/[^/]+\/)?collection\/tracks)(?:\/?$|[?#])/i.test(text)) {
      return "spotify:collection:tracks";
    }
    const match = text.match(/^spotify:(playlist|album|artist):([a-z0-9]+)(?:$|[?#])/i) ||
      text.match(/^(?:https?:\/\/open\.spotify\.com)?\/(?:intl-[a-z-]+\/)?(playlist|album|artist)\/([a-z0-9]+)(?:\/?$|[?#])/i);
    return match ? `spotify:${match[1].toLowerCase()}:${match[2]}` : "";
  };
  const currentPath = () => {
    const location = window.Spicetify?.Platform?.History?.location;
    return location && (location.pathname || location.path) || window.location.pathname || "";
  };
  const saveCollection = (payload) => {
    try { sessionStorage.setItem("ritmo-pending-collection", JSON.stringify(payload)); } catch (_) {}
  };
  const openCollection = (payload) => {
    saveCollection(payload);
    if (currentPath() === destination) {
      window.dispatchEvent(new CustomEvent("ritmo:open-collection", { detail: payload }));
      return;
    }
    navigateToRitmo();
  };

  let navigating = false;
  function navigateToRitmo(attempt = 0) {
    const history = window.Spicetify?.Platform?.History;
    if (!history || navigating || attempt > 12) return;
    if (currentPath() === destination || document.querySelector(".ritmo-root")) return;
    navigating = true;
    try {
      const target = { pathname: destination };
      if (typeof history.push === "function") history.push(target);
      else if (typeof history.replace === "function") history.replace(target);
    } catch (error) {
      console.info("Ritmo: no se pudo abrir la página automáticamente", error);
    }
    window.setTimeout(() => {
      navigating = false;
      if (currentPath() !== destination && !document.querySelector(".ritmo-root")) navigateToRitmo(attempt + 1);
    }, 350);
  }

  function collectionFromClick(event) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        event.target?.closest?.(".ritmo-root, .ritmo-sidebar-host, button")) return;
    let node = event.target?.closest?.("[data-uri], a[href]");
    while (node) {
      const currentTitle = node.matches('.Root__now-playing-bar [data-testid="context-item-link"]');
      const playerData = currentTitle ? window.Spicetify?.Player?.data : null;
      const track = playerData?.item || playerData?.track || playerData?.current_track;
      const metadata = track?.metadata || track;
      const albumUri = currentTitle && getCollection(metadata?.album_uri || track?.album?.uri || track?.albumOfTrack?.uri);
      const uri = getCollection(node.getAttribute("href")) || getCollection(node.getAttribute("data-uri")) || albumUri;
      if (uri) {
        const lines = String(node.innerText || node.textContent || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        const art = node.querySelector("img");
        const image = art?.currentSrc || art?.src || (currentTitle ? metadata?.image_xlarge_url || metadata?.image_url : "");
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const name = currentTitle ? metadata?.album_title || track?.album?.name :
          node.getAttribute("aria-label") || node.getAttribute("title") || lines[0] || "";
        openCollection({ uri, name, image, trackUri: currentTitle ? track?.uri : undefined });
        return;
      }
      node = node.parentElement?.closest("[data-uri], a[href]") || null;
    }
  }
  document.addEventListener("click", collectionFromClick, true);

  function openHome() {
    if (currentPath() === destination && document.querySelector(".ritmo-root")) {
      window.dispatchEvent(new Event("ritmo:home"));
    } else {
      navigateToRitmo();
    }
  }

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const themeButton = event.target.closest?.('.Root__globalNav .custom-navlink[aria-label="Ritmo"]');
    if (themeButton) {
      event.preventDefault();
      event.stopImmediatePropagation();
      try { sessionStorage.setItem("ritmo-open-theme", "1"); } catch (_) {}
      if (currentPath() === destination) window.dispatchEvent(new Event("ritmo:open-theme"));
      else navigateToRitmo();
      return;
    }
    const button = event.target.closest?.(".Root__globalNav button.main-globalNav-navLink, .Root__globalNav button[data-testid='home-button']");
    if (!button || (!button.matches("[data-testid='home-button']") && !/^(Inicio|Home)$/i.test(button.getAttribute("aria-label") || ""))) return;
    event.preventDefault();
    event.stopPropagation();
    openHome();
  }, true);

  for (let attempt = 0; attempt < 120; attempt += 1) {
    const history = window.Spicetify?.Platform?.History;
    if (history) {
      const onNavigation = (location) => {
        const target = location?.location || location;
        if (isSpotifyHome(target)) { openHome(); return; }
        const uri = getCollection(target);
        if (uri) {
          saveCollection({ uri });
          navigateToRitmo();
        } else if (target?.pathname && target.pathname !== destination) {
          endStartup();
        }
      };
      try {
        if (typeof history.listen === "function") history.listen(onNavigation);
        for (const method of ["push", "replace"]) {
          const original = history[method];
          if (typeof original !== "function" || original.__ritmoGuarded) continue;
          const guarded = function (path, ...rest) {
            const uri = getCollection(path);
            if (uri) {
              if (currentPath() === destination) { openCollection({ uri }); return; }
              saveCollection({ uri });
              return original.call(this, { pathname: destination }, ...rest);
            }
            return original.call(this, path, ...rest);
          };
          guarded.__ritmoGuarded = true;
          history[method] = guarded;
        }
      } catch (error) {
        console.info("Ritmo: no se pudo enganchar a la navegación de Spotify", error);
      }

      const currentCollection = getCollection(history.location);
      if (currentCollection) saveCollection({ uri: currentCollection });
      if (currentPath() !== destination) navigateToRitmo();
      return;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 125));
  }
})();
