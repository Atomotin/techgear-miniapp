// Core app state, shared helpers, analytics, and catalog bootstrap

const tg = window.Telegram?.WebApp || null;
    
    // Music is configured only through admin-managed settings.
    let audioElement = null;
    let isPlaying = false;

    window.addEventListener("DOMContentLoaded", initAudio);
    const STORAGE_KEYS = {
      cart: "techgear_cart_v1",
      favorites: "techgear_favorites_v1",
      checkout: "techgear_checkout_v1",
      activeView: "techgear_active_view_v1",
      profile: "techgear_profile_v1",
    };

    const CONFIG = {
      requireLocation: false,
      analyticsWebhookUrl: "https://script.google.com/macros/s/AKfycbwHfhqIfh7p1AEGuEDuBg2LeqgQcFS14Mtw9KfpSYAq3JyWINXA41rIp5yGmULwFFxS/exec",
      analyticsEnabled: true,
    };
    const PRODUCT_OPTION_GROUP_PREFIX = "__tg_option_groups__=";
    const IMAGE_FALLBACK_SRC = "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#161122"/>
            <stop offset="100%" stop-color="#2f1247"/>
          </linearGradient>
        </defs>
        <rect width="640" height="640" rx="48" fill="url(#bg)"/>
        <g fill="none" stroke="#c6ff33" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" opacity="0.95">
          <rect x="142" y="176" width="356" height="242" rx="26"/>
          <path d="M208 418v40c0 12 10 22 22 22h180c12 0 22-10 22-22v-40"/>
          <path d="M210 232h0"/>
          <path d="M274 232h156"/>
          <path d="M214 364l72-74 66 58 74-92 62 56"/>
        </g>
        <text x="320" y="538" text-anchor="middle" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="44" font-weight="700">TechGear</text>
      </svg>
    `);
    window.__TG_IMAGE_FALLBACK__ = IMAGE_FALLBACK_SRC;

    // Photos in images.img have light WebP copies in images.img/opt, made by
    // scripts/optimize-images.js (a.png -> opt/a.png.webp). Images load the
    // copy first, then the original file, then the placeholder.
    function getOptimizedImageSrc(src) {
      const value = String(src || "");
      const match = /^\/?images\.img\/([^/?#]+\.(?:png|jpe?g))$/i.exec(value);
      return match ? `images.img/opt/${match[1]}.webp` : value;
    }

    window.__tgImageError = function handleImageError(img) {
      const original = img.dataset.originalSrc;
      if (original && !img.dataset.originalTried && img.getAttribute("src") !== original) {
        img.dataset.originalTried = "1";
        img.src = original;
        return;
      }
      if (img.dataset.fallbackApplied) return;
      img.dataset.fallbackApplied = "1";
      img.src = window.__TG_IMAGE_FALLBACK__;
    };

    const DEFAULT_APP_SETTINGS = Object.freeze({
      music: {
        enabled: false,
        tracks: [],
        volume: 1
      }
    });

    let audioInitialized = false;
    let audioPromptBound = false;
    let audioTrackIndex = 0;
    let audioSettingsLoaded = false;
    let appSettings = normalizeClientAppSettings(DEFAULT_APP_SETTINGS);

    function normalizeMusicTrackList(value) {
      const source = Array.isArray(value) ? value : (typeof value === "string" ? value.split(/\r?\n|,/) : []);
      return [...new Set(
        source
          .map((item) => String(item || "").trim())
          .filter(Boolean)
      )].slice(0, 8);
    }

    function normalizeClientMusicSettings(settings = {}) {
      const tracks = normalizeMusicTrackList(settings?.tracks);
      const parsedVolume = Number(settings?.volume);
      const volume = Number.isFinite(parsedVolume)
        ? Math.min(1, Math.max(0, parsedVolume))
        : 1;

      return {
        enabled: settings?.enabled !== false && tracks.length > 0,
        tracks,
        volume
      };
    }

    function normalizeClientAppSettings(settings = {}) {
      return {
        music: normalizeClientMusicSettings(settings?.music || {})
      };
    }

    function getMusicPrompt() {
      return document.getElementById("musicPrompt");
    }

    function getMuteButton() {
      return document.getElementById("muteBtn");
    }

    function hideMusicUi() {
      const prompt = getMusicPrompt();
      const button = getMuteButton();
      if (prompt) prompt.style.display = "none";
      if (button) button.style.display = "none";
    }

    function showMusicUi() {
      const prompt = getMusicPrompt();
      const button = getMuteButton();
      if (button) button.style.display = "";
      if (prompt) {
        prompt.style.display = isPlaying ? "none" : "";
      }
    }

    function setAudioSource(track) {
      if (!audioElement) return;

      const nextTrack = String(track || "").trim();
      if (!nextTrack) {
        if (audioElement.getAttribute("src")) {
          audioElement.pause();
          audioElement.removeAttribute("src");
          delete audioElement.dataset.trackSrc;
          audioElement.load();
        }
        return;
      }

      if (audioElement.dataset.trackSrc === nextTrack) {
        return;
      }

      audioElement.dataset.trackSrc = nextTrack;
      audioElement.src = nextTrack;
      audioElement.load();
    }

    function syncMusicUi() {
      const music = appSettings.music;
      if (!music.enabled || !music.tracks.length) {
        hideMusicUi();
        isPlaying = false;
        syncAudioButtonState();
        return;
      }

      showMusicUi();
      if (audioElement) {
        audioElement.loop = true;
        audioElement.volume = music.volume;
      }
      syncAudioButtonState();
    }

    function tryPlayAudio() {
      const music = appSettings.music;
      if (!audioElement || !audioSettingsLoaded || !music.enabled || !music.tracks.length) {
        return Promise.resolve();
      }

      setAudioSource(music.tracks[audioTrackIndex] || music.tracks[0]);
      const playPromise = audioElement.play();
      if (playPromise && typeof playPromise.then === "function") {
        return playPromise
          .then(() => {
            isPlaying = true;
            syncAudioButtonState();
            const prompt = getMusicPrompt();
            if (prompt) prompt.style.display = "none";
          })
          .catch((error) => {
            isPlaying = false;
            syncAudioButtonState();
            showMusicUi();
            console.warn("Music autoplay blocked:", error?.name || error);
          });
      }

      isPlaying = !audioElement.paused;
      syncAudioButtonState();
      return Promise.resolve();
    }

    function handleAudioError(error) {
      const music = appSettings.music;
      console.error("Music load error for", audioElement?.src || "", error);
      audioTrackIndex += 1;

      if (audioTrackIndex < music.tracks.length) {
        setAudioSource(music.tracks[audioTrackIndex]);
        tryPlayAudio();
        return;
      }

      console.warn("All configured music sources failed to load");
    }

    function applyMusicSettings(settings = {}, options = {}) {
      const { autoplay = false } = options;
      appSettings = normalizeClientAppSettings(settings);
      audioSettingsLoaded = true;
      audioTrackIndex = 0;

      if (!audioInitialized) {
        return;
      }

      const music = appSettings.music;
      syncMusicUi();

      if (!audioElement) {
        return;
      }

      if (!music.enabled || !music.tracks.length) {
        audioElement.pause();
        setAudioSource("");
        return;
      }

      const shouldResume = autoplay || !audioElement.paused;
      setAudioSource(music.tracks[0]);
      if (shouldResume) {
        tryPlayAudio();
      }
    }

    function initAudio() {
      if (audioInitialized) {
        syncMusicUi();
        return;
      }

      audioElement = document.getElementById("bgm");
      if (!audioElement) return;

      audioInitialized = true;

      if (tg && tg.MainButton) {
        try {
          tg.MainButton.hide();
        } catch (error) {}
      }

      audioElement.addEventListener("play", () => {
        isPlaying = true;
        syncAudioButtonState();
        const prompt = getMusicPrompt();
        if (prompt) prompt.style.display = "none";
      });

      audioElement.addEventListener("pause", () => {
        isPlaying = false;
        syncAudioButtonState();
        if (appSettings.music.enabled && appSettings.music.tracks.length) {
          showMusicUi();
        }
      });

      audioElement.addEventListener("error", handleAudioError);

      const prompt = getMusicPrompt();
      if (prompt && !audioPromptBound) {
        prompt.addEventListener("click", () => {
          tryPlayAudio();
          prompt.style.display = "none";
        });
        audioPromptBound = true;
      }

      const autoplay = () => {
        tryPlayAudio();
      };

      document.addEventListener("click", autoplay, { once: true });
      document.addEventListener("touchstart", autoplay, { once: true });

      syncMusicUi();
      if (audioSettingsLoaded) {
        tryPlayAudio();
      }
    }

    function toggleMute() {
      if (!audioInitialized) {
        initAudio();
      }

      const music = appSettings.music;
      if (!audioElement || !audioSettingsLoaded || !music.enabled || !music.tracks.length) {
        return;
      }

      if (audioElement.paused) {
        tryPlayAudio().catch((error) => console.warn("Music play error:", error));
        return;
      }

      audioElement.pause();
      isPlaying = false;
      syncAudioButtonState();
    }

    function syncAudioButtonState() {
      const btn = getMuteButton();
      if (!btn) return;

      const music = appSettings.music;
      const canPlay = music.enabled && music.tracks.length > 0;
      btn.style.display = canPlay ? "" : "none";
      btn.disabled = !canPlay;
      btn.setAttribute("aria-pressed", isPlaying ? "true" : "false");

      const icon = btn.querySelector(".nav-icon");
      const label = btn.querySelector(".nav-label");
      if (icon) {
        icon.textContent = isPlaying ? "⏸️" : "▶️";
      }

      if (label) {
        label.textContent = isPlaying ? "Музыка: вкл" : "Музыка";
      }

      btn.classList.toggle("active", isPlaying);
    }

    if (tg) {
      tg.ready();
      tg.expand();
      try {
        tg.setHeaderColor("#0b0b0d");
        tg.setBackgroundColor("#0b0b0d");
      } catch (e) {}
    }

    const BOOTSTRAP_PRODUCTS = Array.isArray(window.TECHGEAR_PRODUCTS) ? window.TECHGEAR_PRODUCTS : [];
    const BOOTSTRAP_CATEGORIES = Array.isArray(window.TECHGEAR_CATEGORIES) ? window.TECHGEAR_CATEGORIES : [];
    const BOOTSTRAP_BANNERS = Array.isArray(window.TECHGEAR_BANNERS) ? window.TECHGEAR_BANNERS : [];
    const BOOTSTRAP_SETTINGS = normalizeClientAppSettings(window.TECHGEAR_SETTINGS || DEFAULT_APP_SETTINGS);

    appSettings = BOOTSTRAP_SETTINGS;

    let PRODUCTS = [];
    let PRODUCT_CACHE = new Map();
    let CATEGORIES = [];
    let PROMO_BANNERS = [];
    const PRODUCTS_PER_PAGE = 8;
    let catalogLoading = true;
    let catalogFeedLoading = false;
    let catalogUsesServerFeed = true;
    let catalogLoadFailed = false;
    let catalogRetryTimerId = null;
    let catalogRetryAttempt = 0;
    let catalogPagination = null;
    let catalogRequestToken = 0;
    let catalogSearchDebounceId = null;

    let state = {
      activeCategory: "all",
      search: "",
      availability: "all",
      sort: "manual",
      productPage: 1,
      cart: loadStorage(STORAGE_KEYS.cart, []).filter((item) => item && typeof item === "object" && Number(item.qty) > 0),
      favorites: loadStorage(STORAGE_KEYS.favorites, []),
      profile: loadStorage(STORAGE_KEYS.profile, {
        name: "",
        phone: "",
        username: "",
        delivery: "",
        comment: "",
      }),
      checkout: loadStorage(STORAGE_KEYS.checkout, {
        name: "",
        phone: "",
        username: "",
        delivery: "",
        location: "",
        contactMethod: "telegram",
        deliveryTime: "asap",
        comment: "",
      }),
      activeView: loadStorage(STORAGE_KEYS.activeView, "shop"),
    };

    let toastIdCounter = 0;
    let lightboxState = {
      images: [],
      originals: [],
      caption: null,
      index: 0,
      touchStartX: 0,
    };

    let promoState = {
      slides: [],
      index: 0,
      timerId: null,
      touchStartX: 0,
      touchMoved: false,
      suppressClick: false,
    };

    const splashState = {
      shownAt: typeof performance !== "undefined" ? performance.now() : Date.now(),
      minVisibleMs: 1100,
      hideTimerId: null,
      hidden: false,
    };

    function getSplashNow() {
      return typeof performance !== "undefined" ? performance.now() : Date.now();
    }

    function hideAppSplash(options = {}) {
      const { immediate = false } = options;
      if (splashState.hidden) return Promise.resolve();

      const splash = document.getElementById("appSplash");
      if (!splash) {
        document.body?.classList.remove("is-booting");
        splashState.hidden = true;
        return Promise.resolve();
      }

      if (splashState.hideTimerId) {
        clearTimeout(splashState.hideTimerId);
        splashState.hideTimerId = null;
      }

      const elapsed = getSplashNow() - splashState.shownAt;
      const waitMs = immediate ? 0 : Math.max(0, splashState.minVisibleMs - elapsed);

      return new Promise((resolve) => {
        const finishHide = () => {
          if (splashState.hidden) {
            resolve();
            return;
          }

          splash.classList.add("is-hiding");
          document.body?.classList.remove("is-booting");

          window.setTimeout(() => {
            splash.classList.add("is-hidden");
            splash.setAttribute("aria-hidden", "true");
            splashState.hidden = true;
            resolve();
          }, 480);
        };

        if (waitMs === 0) {
          finishHide();
          return;
        }

        splashState.hideTimerId = window.setTimeout(finishHide, waitMs);
      });
    }

    function getSessionId() {
      const key = "techgear_session_id_v1";
      let sessionId = sessionStorage.getItem(key);
      if (!sessionId) {
        sessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem(key, sessionId);
      }
      return sessionId;
    }

    // Returns the fallback when the stored value is missing, unparsable or of
    // a different type (for example a cart saved as null or {}), so a broken
    // value can never crash startup.
    function loadStorage(key, fallback) {
      try {
        const value = localStorage.getItem(key);
        if (!value) return fallback;
        const parsed = JSON.parse(value);
        if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : fallback;
        if (fallback && typeof fallback === "object") {
          return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? { ...fallback, ...parsed } : fallback;
        }
        if (typeof fallback === "string") return typeof parsed === "string" ? parsed : fallback;
        return parsed ?? fallback;
      } catch (e) {
        return fallback;
      }
    }

    function saveStorage(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (e) {}
    }

    function escapeHtml(text) {
      return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\"/g, "&quot;")
        .replace(/'/g, "&#039;");
    }

    function normalizeString(value) {
      return String(value ?? "").replace(/\s+/g, " ").trim();
    }

    function formatPrice(value) {
      if (!value) return "Цена по запросу";
      return new Intl.NumberFormat("ru-RU").format(value) + " сум";
    }

    function normalizeVariantOptionList(value) {
      const source = Array.isArray(value) ? value : (typeof value === "string" ? value.split(/\r?\n|,/) : []);
      return [...new Set(
        source
          .map((item) => normalizeString(item))
          .filter(Boolean)
      )].slice(0, 16);
    }

    function parseProductVariantOptions(variants = []) {
      const parsed = {
        colors: [],
        models: [],
        variants: []
      };

      (Array.isArray(variants) ? variants : []).forEach((item) => {
        const value = normalizeString(item);
        if (!value) return;

        if (value.startsWith(PRODUCT_OPTION_GROUP_PREFIX)) {
          try {
            const payload = JSON.parse(value.slice(PRODUCT_OPTION_GROUP_PREFIX.length));
            parsed.colors = normalizeVariantOptionList(payload?.colors);
            parsed.models = normalizeVariantOptionList(payload?.models);
            return;
          } catch (error) {}
        }

        parsed.variants.push(value);
      });

      parsed.searchableValues = [...parsed.colors, ...parsed.models, ...parsed.variants];
      return parsed;
    }

    function sanitizeLocationInput(value) {
      return String(value || "")
        .replace(/\s{2,}/g, " ")
        .trim()
        .slice(0, 120);
    }

    function formatSelectedVariant(parts = {}) {
      return [parts.color, parts.model, parts.variant]
        .map((item) => normalizeString(item))
        .filter(Boolean)
        .join(" • ");
    }

    function getDiscountPercent(product) {
      const oldPrice = Number(product?.oldPrice) || 0;
      const price = Number(product?.price) || 0;
      if (!oldPrice || !price || oldPrice <= price) return 0;
      return Math.round(((oldPrice - price) / oldPrice) * 100);
    }

    function renderProductPrice(product) {
      const discount = getDiscountPercent(product);
      const hasDiscount = discount > 0;
      return `
        <div class="price-stack">
          <div class="price-line">
            <div class="price price-current">${formatPrice(product.price)}</div>
            ${hasDiscount ? `<span class="discount-badge">-${discount}%</span>` : ""}
          </div>
          ${hasDiscount ? `<div class="price-old">${formatPrice(product.oldPrice)}</div>` : ""}
        </div>
      `;
    }

    function normalizeProducts(products) {
      if (!Array.isArray(products)) return [];
      return products
        .filter((product) => product && product.isVisible !== false)
        .map((product, index) => {
          const images = [...new Set(
            [product.image, ...(Array.isArray(product.images) ? product.images : [])]
              .map((image) => normalizeString(image))
              .filter(Boolean)
          )];
          const variantOptions = parseProductVariantOptions(product.variants);

          return {
            ...product,
            image: images[0] || normalizeString(product.image),
            oldPrice: Number(product.oldPrice) > Number(product.price || 0) ? Number(product.oldPrice) : 0,
            sortOrder: Number.isFinite(product.sortOrder) ? product.sortOrder : index + 1,
            variants: variantOptions.variants,
            variantOptions,
            images,
            isSoon: typeof product.isSoon === "boolean"
              ? product.isSoon
              : /скоро|под заказ/i.test(product.stock || ""),
          };
        });
    }

    function dedupeProductsById(products) {
      const seen = new Set();
      return (Array.isArray(products) ? products : []).filter((product) => {
        const key = String(product?.id || "");
        if (!key || seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      });
    }

    function cacheProducts(products) {
      const normalized = normalizeProducts(products);
      normalized.forEach((product) => {
        PRODUCT_CACHE.set(String(product.id), product);
      });
      return normalized;
    }

    function setCatalogProducts(products, { append = false } = {}) {
      const normalized = cacheProducts(products);
      PRODUCTS = append
        ? dedupeProductsById([...PRODUCTS, ...normalized])
        : normalized;
      return PRODUCTS;
    }

    function getCachedProduct(productId) {
      return PRODUCT_CACHE.get(String(productId)) || null;
    }

    function normalizeCatalogPaginationState(pagination, fallbackCount = 0) {
      const pageSize = Math.max(1, Number(pagination?.pageSize) || PRODUCTS_PER_PAGE);
      const totalItems = Math.max(0, Number(pagination?.totalItems) || fallbackCount);
      const totalPages = Math.max(1, Number(pagination?.totalPages) || Math.ceil(totalItems / pageSize) || 1);
      const currentPage = Math.min(Math.max(1, Number(pagination?.currentPage) || 1), totalPages);
      const endIndex = Math.max(0, Number(pagination?.endIndex) || Math.min(totalItems, currentPage * pageSize));

      return {
        currentPage,
        pageSize,
        totalItems,
        totalPages,
        endIndex,
        hasMorePages: Boolean(pagination?.hasMorePages || currentPage < totalPages),
        focusProductId: Number(pagination?.focusProductId) || 0,
        focusFound: Boolean(pagination?.focusFound)
      };
    }

    function buildCatalogApiUrl(options = {}) {
      const params = new URLSearchParams();
      const ids = [...new Set((Array.isArray(options.ids) ? options.ids : [])
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0))];

      if (ids.length) {
        params.set("ids", ids.join(","));
      } else {
        params.set("page", String(Math.max(1, Number(options.page) || 1)));
        params.set("pageSize", String(PRODUCTS_PER_PAGE));

        const searchValue = String(state.search || "").trim();
        if (searchValue) {
          params.set("search", searchValue);
        }

        if (state.activeCategory && state.activeCategory !== "all") {
          params.set("category", state.activeCategory);
        }

        if (state.availability && state.availability !== "all") {
          params.set("availability", state.availability);
        }

        if (state.sort && state.sort !== "manual") {
          params.set("sort", state.sort);
        }

        if (Number(options.focusProductId) > 0) {
          params.set("focusProductId", String(Number(options.focusProductId)));
        }
      }

      if (options.includeMeta) {
        params.set("includeMeta", "1");
      }

      const query = params.toString();
      return `/api/catalog/public${query ? `?${query}` : ""}`;
    }

    // ---- Demo mode -------------------------------------------------------
    // On static hosting (Vercel) there is no /api, so the storefront falls back
    // to a bundled sample catalog. The real server never triggers this: demo
    // mode needs a 404 / network error AND a *.vercel.app host or ?demo=1.
    let demoCatalogPromise = null;
    let demoModeActive = false;

    function demoModeAllowed() {
      const host = String(location.hostname || "");
      return host.endsWith(".vercel.app") || new URLSearchParams(location.search).get("demo") === "1";
    }

    function loadDemoCatalog() {
      if (!demoCatalogPromise) {
        demoCatalogPromise = fetch("/demo/catalog.json", { cache: "no-store" })
          .then((response) => {
            if (!response.ok) throw new Error("demo_catalog_unavailable");
            return response.json();
          })
          .catch((error) => {
            demoCatalogPromise = null;
            throw error;
          });
      }
      return demoCatalogPromise;
    }

    function enableDemoMode() {
      if (demoModeActive) return;
      demoModeActive = true;
      window.TECHGEAR_DEMO = true;
      const banner = document.createElement("div");
      banner.className = "demo-banner";
      banner.textContent = "Демо-версия магазина · заказы не отправляются";
      banner.style.cssText = "position:sticky;top:0;z-index:1000;padding:6px 12px;text-align:center;"
        + "font:600 12px/1.4 system-ui,sans-serif;color:#fff;background:linear-gradient(90deg,#7c3aed,#db2777);";
      document.body.prepend(banner);
    }

    function buildDemoCatalogResponse(catalog, options = {}) {
      const ids = [...new Set((Array.isArray(options.ids) ? options.ids : [])
        .map(Number).filter((id) => Number.isFinite(id) && id > 0))];
      let products = (Array.isArray(catalog.products) ? catalog.products : [])
        .filter((product) => product && product.isVisible !== false);

      if (ids.length) {
        products = products.filter((product) => ids.includes(Number(product.id)));
      } else {
        const search = String(state.search || "").trim().toLowerCase();
        products = products.filter((product) => {
          if (state.activeCategory && state.activeCategory !== "all" && product.category !== state.activeCategory) return false;
          if (state.availability === "available" && product.isSoon) return false;
          if (state.availability === "soon" && !product.isSoon) return false;
          if (!search) return true;
          return [product.name, product.desc, product.stock, ...(product.variants || [])]
            .filter(Boolean).join(" ").toLowerCase().includes(search);
        });
        const byOrder = (a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0);
        const sorters = {
          "price-asc": (a, b) => (Number(a.price) || Infinity) - (Number(b.price) || Infinity),
          "price-desc": (a, b) => (Number(b.price) || 0) - (Number(a.price) || 0),
          name: (a, b) => String(a.name || "").localeCompare(String(b.name || ""), "ru"),
        };
        products.sort(sorters[state.sort] || byOrder);
      }

      const pageSize = ids.length ? Math.max(1, products.length) : PRODUCTS_PER_PAGE;
      const totalItems = products.length;
      const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
      let currentPage = ids.length ? 1 : Math.max(1, Number(options.page) || 1);
      const focusId = Number(options.focusProductId) || 0;
      const focusIndex = focusId ? products.findIndex((product) => Number(product.id) === focusId) : -1;
      if (focusIndex >= 0) currentPage = Math.floor(focusIndex / pageSize) + 1;
      currentPage = Math.min(currentPage, totalPages);
      const start = (currentPage - 1) * pageSize;
      const items = products.slice(start, start + pageSize);

      const response = {
        products: items,
        pagination: {
          currentPage, pageSize, totalItems, totalPages,
          endIndex: start + items.length,
          hasMorePages: currentPage < totalPages,
          focusProductId: focusId || null,
          focusFound: focusIndex >= 0,
        },
        updatedAt: catalog.updatedAt,
      };
      if (options.includeMeta) {
        response.categories = catalog.categories;
        response.banners = Array.isArray(catalog.banners) ? catalog.banners : [];
      }
      return response;
    }

    async function requestCatalogData(options = {}) {
      let status = 0;
      if (!demoModeActive) {
        try {
          const response = await fetch(buildCatalogApiUrl(options), {
            method: "GET",
            headers: {
              "Accept": "application/json",
            },
            cache: "no-store",
          });
          if (response.ok) {
            return response.json();
          }
          status = response.status;
        } catch (error) {
          status = 0; // network error
        }
      }

      if (demoModeActive || ((status === 404 || status === 0) && demoModeAllowed())) {
        const catalog = await loadDemoCatalog().catch(() => null);
        if (catalog) {
          enableDemoMode();
          return buildDemoCatalogResponse(catalog, options);
        }
      }

      throw new Error("catalog_request_failed");
    }

    function applyCatalogMeta(data = {}) {
      CATEGORIES = Array.isArray(data.categories) ? data.categories : BOOTSTRAP_CATEGORIES;
      PROMO_BANNERS = Array.isArray(data.banners) ? data.banners : BOOTSTRAP_BANNERS;
      applyMusicSettings(data.settings || BOOTSTRAP_SETTINGS, { autoplay: true });
    }

    async function ensureFavoriteProductsLoaded() {
      const missingIds = [...new Set(
        state.favorites
          .map((id) => Number(id))
          .filter((id) => Number.isFinite(id) && id > 0 && !PRODUCT_CACHE.has(String(id)))
      )];

      if (!missingIds.length || !catalogUsesServerFeed) {
        return;
      }

      try {
        const data = await requestCatalogData({ ids: missingIds });
        cacheProducts(Array.isArray(data?.products) ? data.products : []);
      } catch (error) {
        console.warn("Favorite products hydration failed");
      }
    }

    function getTelegramUser() {
      return tg?.initDataUnsafe?.user || null;
    }

    // Signed Telegram launch data. The server verifies it and takes the
    // user identity only from it; initDataUnsafe is for display only.
    function getTelegramInitData() {
      return typeof tg?.initData === "string" ? tg.initData : "";
    }

    function getTelegramAuthHeaders() {
      const initData = getTelegramInitData();
      return initData ? { "X-Telegram-Init-Data": initData } : {};
    }

    function getPlatformLabel() {
      if (tg?.platform) return tg.platform;
      const ua = navigator.userAgent || "";
      if (/iphone|ipad|ios/i.test(ua)) return "ios_browser";
      if (/android/i.test(ua)) return "android_browser";
      if (/windows|macintosh|linux/i.test(ua)) return "desktop_browser";
      return "unknown";
    }

    function getTelegramDiagnostics() {
      const user = getTelegramUser();
      return {
        has_tg_object: !!tg,
        has_init_data: !!tg?.initData,
        has_init_data_unsafe: !!tg?.initDataUnsafe,
        has_telegram_user: !!user,
        has_username: !!user?.username,
        start_param: tg?.initDataUnsafe?.start_param || "",
        query_id: tg?.initDataUnsafe?.query_id || "",
        chat_type: tg?.initDataUnsafe?.chat_type || "",
        chat_instance: tg?.initDataUnsafe?.chat_instance || "",
        init_data_length: tg?.initData?.length || 0,
        url: window.location.href,
        referrer: document.referrer || "",
        user_agent: navigator.userAgent || "",
      };
    }

    function getAnalyticsPayload(eventName, extra = {}) {
      const user = getTelegramUser();
      const fullName = [user?.first_name || "", user?.last_name || ""].filter(Boolean).join(" ").trim();
      return {
        event: eventName,
        session_id: getSessionId(),
        opened_at: new Date().toISOString(),
        user_id: user?.id || "",
        username: user?.username || "",
        first_name: user?.first_name || "",
        last_name: user?.last_name || "",
        language_code: user?.language_code || "",
        platform: getPlatformLabel(),
        extra: {
          ...getTelegramDiagnostics(),
          full_name: fullName,
          ...extra,
        },
      };
    }

    async function trackEvent(eventName, extra = {}) {
      if (!CONFIG.analyticsEnabled || !CONFIG.analyticsWebhookUrl) return;

      try {
        await fetch(CONFIG.analyticsWebhookUrl, {
          method: "POST",
          headers: {
            "Content-Type": "text/plain;charset=utf-8",
          },
          mode: "no-cors",
          body: JSON.stringify(getAnalyticsPayload(eventName, extra)),
          keepalive: true,
        });
      } catch (error) {
        console.warn("Analytics error:", error);
      }
    }

    function trackMiniAppOpen() {
      const key = "techgear_open_tracked_v1";
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
      trackEvent("mini_app_open", {
        active_view: state.activeView || "shop",
      });
    }

    function waitMs(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    // One network blip at launch should not leave an empty shop: retry a
    // couple of times before falling back.
    async function requestInitialCatalogData() {
      const delays = [0, 1000, 3000];
      let lastError = null;
      for (const delay of delays) {
        if (delay) await waitMs(delay);
        try {
          return await requestCatalogData({ page: 1, includeMeta: true });
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError;
    }

    function renderCatalogViews() {
      setToolbarState();
      renderPromoBanner();
      renderCategories();
      renderProducts();
      renderFavorites();
    }

    function scheduleCatalogRetry() {
      if (catalogRetryTimerId || !catalogLoadFailed) return;
      const delay = Math.min(60000, 10000 * 2 ** Math.min(catalogRetryAttempt, 3));
      catalogRetryAttempt += 1;
      catalogRetryTimerId = setTimeout(() => {
        catalogRetryTimerId = null;
        retryCatalogLoad();
      }, delay);
    }

    async function retryCatalogLoad() {
      if (catalogRetryTimerId) {
        clearTimeout(catalogRetryTimerId);
        catalogRetryTimerId = null;
      }
      catalogLoading = true;
      renderProducts();
      await loadCatalogFromApi();
      renderCatalogViews();
    }

    window.addEventListener("online", () => {
      if (catalogLoadFailed) retryCatalogLoad();
    });

    async function loadCatalogFromApi() {
      catalogLoading = true;
      catalogFeedLoading = true;
      const requestToken = ++catalogRequestToken;

      try {
        const data = await requestInitialCatalogData();
        if (requestToken !== catalogRequestToken) {
          return;
        }

        catalogUsesServerFeed = true;
        catalogLoadFailed = false;
        catalogRetryAttempt = 0;
        PRODUCT_CACHE = new Map();
        applyCatalogMeta(data);
        setCatalogProducts(Array.isArray(data?.products) ? data.products : []);
        catalogPagination = normalizeCatalogPaginationState(data?.pagination, PRODUCTS.length);
        state.productPage = catalogPagination.currentPage;
        await ensureFavoriteProductsLoaded();
      } catch (error) {
        if (requestToken !== catalogRequestToken) {
          return;
        }

        catalogUsesServerFeed = false;
        PRODUCT_CACHE = new Map();
        CATEGORIES = BOOTSTRAP_CATEGORIES;
        PROMO_BANNERS = BOOTSTRAP_BANNERS;
        setCatalogProducts(BOOTSTRAP_PRODUCTS);
        catalogPagination = null;
        state.productPage = 1;
        applyMusicSettings(BOOTSTRAP_SETTINGS, { autoplay: true });
        catalogLoadFailed = true;
        scheduleCatalogRetry();
        console.warn("Catalog API unavailable, fallback to local data; retrying in background");
      } finally {
        if (requestToken === catalogRequestToken) {
          catalogFeedLoading = false;
          catalogLoading = false;
        }
      }
    }

    async function refreshCatalogFeed(options = {}) {
      if (catalogSearchDebounceId) {
        clearTimeout(catalogSearchDebounceId);
        catalogSearchDebounceId = null;
      }

      if (!catalogUsesServerFeed) {
        resetProductPage();
        renderProducts();
        return false;
      }

      const append = options.append === true;
      const nextPage = append
        ? Math.max(1, Number(options.page) || Number(catalogPagination?.currentPage || 1) + 1)
        : 1;
      const previousProducts = append ? PRODUCTS : [...PRODUCTS];
      const previousPagination = catalogPagination ? { ...catalogPagination } : null;
      const requestToken = ++catalogRequestToken;

      if (!append) {
        catalogFeedLoading = true;
        PRODUCTS = [];
        catalogPagination = normalizeCatalogPaginationState({
          currentPage: 1,
          pageSize: PRODUCTS_PER_PAGE,
          totalItems: 0,
          totalPages: 1,
          endIndex: 0,
          hasMorePages: false
        });
        state.productPage = 1;
        renderProducts();
      }

      try {
        const data = await requestCatalogData({
          page: nextPage,
          includeMeta: options.includeMeta === true,
          focusProductId: options.focusProductId || 0
        });

        if (requestToken !== catalogRequestToken) {
          return false;
        }

        if (options.includeMeta) {
          applyCatalogMeta(data);
        }

        setCatalogProducts(Array.isArray(data?.products) ? data.products : [], { append });
        catalogPagination = normalizeCatalogPaginationState(data?.pagination, PRODUCTS.length);
        state.productPage = catalogPagination.currentPage;
        await ensureFavoriteProductsLoaded();
        renderFavorites();
        return true;
      } catch (error) {
        if (requestToken !== catalogRequestToken) {
          return false;
        }

        if (!append) {
          PRODUCTS = previousProducts;
          catalogPagination = previousPagination;
        }

        console.warn("Catalog feed refresh failed");
        showToast("\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043e\u0431\u043d\u043e\u0432\u0438\u0442\u044c \u043a\u0430\u0442\u0430\u043b\u043e\u0433", "error", { replaceKey: "catalog-feed" });
        return false;
      } finally {
        if (requestToken === catalogRequestToken) {
          catalogFeedLoading = false;
          setToolbarState();
          renderCategories();
          renderProducts();
        }
      }
    }

    function queueCatalogSearchRefresh() {
      if (catalogSearchDebounceId) {
        clearTimeout(catalogSearchDebounceId);
      }

      if (!catalogUsesServerFeed) {
        resetProductPage();
        renderProducts();
        return;
      }

      catalogSearchDebounceId = window.setTimeout(() => {
        catalogSearchDebounceId = null;
        refreshCatalogFeed();
      }, 220);
    }

    async function ensureCatalogProduct(productId) {
      const cached = getCachedProduct(productId);
      if (cached) {
        return cached;
      }

      if (!catalogUsesServerFeed) {
        return normalizeProducts(BOOTSTRAP_PRODUCTS).find((product) => Number(product.id) === Number(productId)) || null;
      }

      try {
        const data = await requestCatalogData({ ids: [productId] });
        cacheProducts(Array.isArray(data?.products) ? data.products : []);
        return getCachedProduct(productId);
      } catch (error) {
        console.warn("Product preload failed");
        return null;
      }
    }

    function hydrateCheckoutFromTelegram() {
      const user = getTelegramUser();
      const nameInput = document.getElementById("customerName");
      const usernameInput = document.getElementById("customerUsername");

      if (!user) return false;

      if (user.first_name && !state.checkout.name) {
        state.checkout.name = user.first_name;
      }

      if (user.first_name && !state.profile.name) {
        state.profile.name = user.first_name;
      }

      if (user.username) {
        state.checkout.username = "@" + user.username;
        state.profile.username = "@" + user.username;
      }

      if (nameInput && state.checkout.name) {
        nameInput.value = state.checkout.name;
      }

      if (usernameInput) {
        usernameInput.value = state.checkout.username || "";
      }

      saveStorage(STORAGE_KEYS.checkout, state.checkout);
      saveStorage(STORAGE_KEYS.profile, state.profile);
      renderProfile();
      return true;
    }

    function waitForTelegramUser(attempt = 0) {
      const hydrated = hydrateCheckoutFromTelegram();
      if (hydrated) return;
      if (attempt < 10) {
        setTimeout(() => waitForTelegramUser(attempt + 1), 500);
      }
    }

    function persistCheckoutFields() {
      const customerName = document.getElementById("customerName");
      const customerPhone = document.getElementById("customerPhone");
      const customerUsername = document.getElementById("customerUsername");
      const customerLocation = document.getElementById("customerLocation");
      const customerContactMethod = document.getElementById("customerContactMethod");
      const customerDeliveryTime = document.getElementById("customerDeliveryTime");
      const customerComment = document.getElementById("customerComment");
      const profileDelivery = String(state.profile?.delivery || "").trim();
      if (customerName) customerName.value = sanitizeNameInput(customerName.value);
      if (customerUsername) customerUsername.value = sanitizeUsernameInput(customerUsername.value);
      if (customerLocation) customerLocation.value = sanitizeLocationInput(customerLocation.value);
      if (customerComment) customerComment.value = sanitizeLongText(customerComment.value, 500);

      state.checkout = {
        name: customerName ? customerName.value.trim() : (state.checkout.name || ""),
        phone: customerPhone ? customerPhone.value.trim() : (state.checkout.phone || ""),
        username: customerUsername ? customerUsername.value.trim() : (state.checkout.username || ""),
        delivery: profileDelivery,
        location: customerLocation ? customerLocation.value.trim() : (state.checkout.location || ""),
        contactMethod: customerContactMethod ? customerContactMethod.value : (state.checkout.contactMethod || "telegram"),
        deliveryTime: customerDeliveryTime ? customerDeliveryTime.value : (state.checkout.deliveryTime || "asap"),
        comment: customerComment ? customerComment.value.trim() : (state.checkout.comment || ""),
      };
      saveStorage(STORAGE_KEYS.checkout, state.checkout);
      renderLocationPreview();
    }

    function renderLocationPreview() {
      const preview = document.getElementById("customerLocationPreview");
      if (!preview) return;

      const title = preview.querySelector(".location-preview-title");
      const note = preview.querySelector(".location-preview-note");
      const hasLocation = Boolean(String(state.checkout.location || "").trim());

      preview.classList.toggle("is-ready", hasLocation);

      if (title) {
        title.textContent = hasLocation ? "Локация добавлена" : "Локация не выбрана";
      }

      if (note) {
        note.textContent = hasLocation
          ? "Можно открыть карту и выбрать другое место"
          : "Можно добавить точку на карте в один тап";
      }
    }

    function fillCheckoutFields() {
      const normalizedDelivery = String(state.profile?.delivery || "").trim();
      if (state.checkout.delivery !== normalizedDelivery) {
        state.checkout.delivery = normalizedDelivery;
        saveStorage(STORAGE_KEYS.checkout, state.checkout);
      }

      document.getElementById("customerName").value = state.checkout.name || "";
      document.getElementById("customerPhone").value = state.checkout.phone || "";
      document.getElementById("customerUsername").value = state.checkout.username || "";
      document.getElementById("customerLocation").value = state.checkout.location || "";
      document.getElementById("customerContactMethod").value = state.checkout.contactMethod || "telegram";
      document.getElementById("customerDeliveryTime").value = state.checkout.deliveryTime || "asap";
      document.getElementById("customerComment").value = state.checkout.comment || "";
      renderLocationPreview();
      waitForTelegramUser();
    }

    function fillProfileFields() {
      const mapping = {
        profileName: state.profile.name || "",
        profilePhone: state.profile.phone || "",
        profileUsername: state.profile.username || "",
        profileDelivery: state.profile.delivery || "",
        profileComment: state.profile.comment || "",
      };

      Object.entries(mapping).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) element.value = value;
      });

      const avatar = document.getElementById("profileAvatar");
      if (avatar) {
        const source = (state.profile.name || state.profile.username || "TG").replace(/^@/, "").trim();
        avatar.textContent = source.slice(0, 2).toUpperCase();
      }
    }

    function requireRegisteredProfile(message = "Сначала заполни профиль") {
      if (isRegisteredProfile()) return true;
      switchView("profile");
      showToast(message, "error");
      return false;
    }

    function scheduleToastRemoval(toast, duration) {
      if (!toast) return;
      if (toast.__removeTimer) {
        clearTimeout(toast.__removeTimer);
      }

      toast.__removeTimer = setTimeout(() => {
        toast.classList.add("is-leaving");
        window.setTimeout(() => {
          if (toast.isConnected) {
            toast.remove();
          }
        }, 180);
      }, duration);
    }

    function showToast(message, type = "success", options = {}) {
      const stack = document.getElementById("toastStack");
      const text = String(message || "").trim();
      if (!stack || !text) return;

      const replaceKey = String(options.replaceKey || "").trim();
      const duration = Number(options.duration) || (type === "error" ? 3200 : 2400);
      let toast = replaceKey
        ? [...stack.children].find((node) => node.dataset.toastKey === replaceKey)
        : null;

      if (!toast) {
        toast = document.createElement("div");
        toast.dataset.toastId = `toast-${toastIdCounter++}`;
        if (replaceKey) {
          toast.dataset.toastKey = replaceKey;
        }
        stack.appendChild(toast);
      }

      toast.className = "toast" + (type === "error" ? " error" : type === "info" ? " info" : "");
      toast.textContent = text;
      toast.classList.remove("is-leaving");
      toast.setAttribute("role", type === "error" ? "alert" : "status");

      while (stack.children.length > 3) {
        const oldestToast = stack.firstElementChild;
        if (!oldestToast || oldestToast === toast) break;
        oldestToast.remove();
      }

      scheduleToastRemoval(toast, duration);
    }

    function getCardDescription(product) {
      const description = normalizeString(product?.desc);
      if (!description) return "";
      return description.length > 84 ? `${description.slice(0, 81).trimEnd()}...` : description;
    }

    function isFavorite(productId) {
      return state.favorites.includes(String(productId));
    }

    function getFavoriteProducts() {
      return state.favorites
        .map((id) => getCachedProduct(id))
        .filter(Boolean);
    }

    function toggleFavorite(productId) {
      const key = String(productId);
      if (isFavorite(key)) {
        state.favorites = state.favorites.filter((id) => String(id) !== key);
        showToast("Убрано из избранного");
      } else {
        state.favorites = [...state.favorites, key];
        showToast("Добавлено в избранное");
      }

      saveStorage(STORAGE_KEYS.favorites, state.favorites);
      renderProducts();
      renderFavorites();
      updateFavoritesButton();
    }

    function renderCategorySkeletons(wrap) {
      const widths = [86, 118, 94, 126];
      wrap.innerHTML = widths.map((width) => (
        `<span class="chip chip-skeleton" style="width:${width}px" aria-hidden="true"></span>`
      )).join("");
    }

    function renderCategories() {
      const wrap = document.getElementById("categories");
      if (!wrap) return;
      wrap.innerHTML = "";
      wrap.setAttribute("aria-busy", catalogLoading ? "true" : "false");

      if (catalogLoading) {
        renderCategorySkeletons(wrap);
        return;
      }

      CATEGORIES.forEach((cat) => {
        const btn = document.createElement("button");
        btn.className = "chip" + (cat.key === state.activeCategory ? " active" : "");
        btn.textContent = cat.label;
        btn.onclick = () => {
          state.activeCategory = cat.key;
          resetProductPage();
          renderCategories();
          if (catalogUsesServerFeed) {
            void refreshCatalogFeed();
          } else {
            renderProducts();
          }
        };
        wrap.appendChild(btn);
      });
    }

    function setToolbarState() {
      const searchInput = document.getElementById("searchInput");
      const availabilityFilter = document.getElementById("availabilityFilter");
      const sortSelect = document.getElementById("sortSelect");

      if (searchInput) {
        searchInput.value = state.search;
        searchInput.disabled = catalogLoading;
        searchInput.placeholder = catalogLoading ? "Подключаем каталог..." : "Поиск";
        searchInput.setAttribute("aria-busy", (catalogLoading || catalogFeedLoading) ? "true" : "false");
      }

      if (availabilityFilter) {
        availabilityFilter.value = state.availability;
        availabilityFilter.disabled = catalogLoading;
      }

      if (sortSelect) {
        sortSelect.value = state.sort;
        sortSelect.disabled = catalogLoading;
      }

      updateFilterToggleState();
    }

    // On phones the selects are hidden behind the filter button; a dot on
    // the button shows that a filter or sorting is active.
    function updateFilterToggleState() {
      const filterToggle = document.getElementById("filterToggle");
      if (filterToggle) {
        filterToggle.classList.toggle("has-active", state.availability !== "all" || state.sort !== "manual");
      }
    }

