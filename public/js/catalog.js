// Catalog, promo banner, favorites, and lightbox UI

function buildPromoSlides() {
      const adminSlides = (Array.isArray(PROMO_BANNERS) ? PROMO_BANNERS : [])
        .filter((banner) => banner && banner.isActive !== false)
        .sort((left, right) => (left.sortOrder || 0) - (right.sortOrder || 0))
        .map((banner, index) => {
          const mapAction = (type, value) => {
            if (!type) return null;
            if (type === "link") return String(value || "").toLowerCase().startsWith("https://") ? { type: "link", href: value } : null;
            if (type === "category") return { type: "category", category: value || "all", sort: "manual" };
            if (type === "product") return { type: "product", productId: Number(value), sort: "manual" };
            return { type: "reset" };
          };

          return {
            id: `banner-${banner.id || index}`,
            kicker: banner.kicker || "TechGear",
            title: banner.title || "Новая подборка",
            text: "",
            chips: [],
            image: banner.image || "",
            cta: banner.cta || banner.ctaLabel || "Открыть",
            secondary: banner.secondary || banner.secondaryLabel || "",
            action: mapAction(banner.actionType, banner.actionValue),
            secondaryAction: mapAction(banner.secondaryActionType, banner.secondaryActionValue),
          };
        })
        .filter((slide) => slide.image && slide.title);

      return adminSlides;
    }

    function setPromoIndex(nextIndex) {
      const track = document.getElementById("promoTrack");
      const dots = document.querySelectorAll(".promo-dot");
      if (!track || !promoState.slides.length) return;

      promoState.index = (nextIndex + promoState.slides.length) % promoState.slides.length;
      track.style.transform = `translateX(-${promoState.index * 100}%)`;
      dots.forEach((dot, index) => {
        dot.classList.toggle("active", index === promoState.index);
      });
    }

    function stopPromoAutoplay() {
      if (promoState.timerId) {
        clearInterval(promoState.timerId);
        promoState.timerId = null;
      }
    }

    function startPromoAutoplay() {
      stopPromoAutoplay();
      if (promoState.slides.length < 2) return;
      promoState.timerId = setInterval(() => {
        setPromoIndex(promoState.index + 1);
      }, 4600);
    }

    const productFeedState = {
      observer: null,
      autoLoading: false,
      scrollHandler: null,
      // Back off after a failed page load: the sentinel stays on screen, so
      // without this the observer would re-request the page in a tight loop.
      failures: 0,
      pausedUntil: 0,
      retryTimerId: null
    };
    const PRODUCT_FEED_MAX_AUTO_RETRIES = 5;

    function handleProductFeedResult(ok) {
      if (ok) {
        productFeedState.failures = 0;
        productFeedState.pausedUntil = 0;
        return;
      }

      productFeedState.failures += 1;
      const delay = Math.min(30000, 2000 * 2 ** (productFeedState.failures - 1));
      productFeedState.pausedUntil = Date.now() + delay;

      if (productFeedState.failures <= PRODUCT_FEED_MAX_AUTO_RETRIES && !productFeedState.retryTimerId) {
        productFeedState.retryTimerId = setTimeout(() => {
          productFeedState.retryTimerId = null;
          loadNextProductPage(catalogPagination);
        }, delay);
      }
    }

    function buildCatalogSkeletonCards(count = 4) {
      return Array.from({ length: count }, (_, index) => `
        <article class="card catalog-skeleton-card" aria-hidden="true">
          <div class="catalog-skeleton-media catalog-skeleton-surface"></div>
          <div class="catalog-skeleton-body">
            <span class="catalog-skeleton-line catalog-skeleton-surface ${index % 2 === 0 ? "is-wide" : ""}"></span>
            <span class="catalog-skeleton-line catalog-skeleton-surface is-muted"></span>
            <span class="catalog-skeleton-line catalog-skeleton-surface is-short"></span>
            <div class="catalog-skeleton-variants">
              <span class="catalog-skeleton-pill catalog-skeleton-surface"></span>
              <span class="catalog-skeleton-pill catalog-skeleton-surface is-small"></span>
            </div>
            <div class="catalog-skeleton-footer">
              <span class="catalog-skeleton-price catalog-skeleton-surface"></span>
              <div class="catalog-skeleton-actions">
                <span class="catalog-skeleton-icon catalog-skeleton-surface"></span>
                <span class="catalog-skeleton-button catalog-skeleton-surface"></span>
              </div>
            </div>
          </div>
        </article>
      `).join("");
    }

    function getProductPageSize() {
      return PRODUCTS_PER_PAGE;
    }

    function resetProductPage() {
      state.productPage = 1;
      // A new search or filter starts a fresh feed: forget earlier failures.
      productFeedState.failures = 0;
      productFeedState.pausedUntil = 0;
      if (productFeedState.retryTimerId) {
        clearTimeout(productFeedState.retryTimerId);
        productFeedState.retryTimerId = null;
      }
    }

    function getProductPageCount(totalItems) {
      return Math.max(1, Math.ceil(totalItems / getProductPageSize()));
    }

    function syncProductPage(totalItems) {
      const totalPages = getProductPageCount(totalItems);
      const nextPage = Math.min(Math.max(Number(state.productPage) || 1, 1), totalPages);
      state.productPage = nextPage;
      return totalPages;
    }

    function goToProductPage(productId) {
      const filtered = getFilteredProducts();
      const productIndex = filtered.findIndex((product) => Number(product.id) === Number(productId));
      if (productIndex === -1) {
        resetProductPage();
        return false;
      }

      state.productPage = Math.floor(productIndex / getProductPageSize()) + 1;
      return true;
    }

    function disconnectProductFeedObserver() {
      if (productFeedState.observer) {
        productFeedState.observer.disconnect();
        productFeedState.observer = null;
      }

      if (productFeedState.scrollHandler) {
        window.removeEventListener("scroll", productFeedState.scrollHandler);
        productFeedState.scrollHandler = null;
      }
    }

    function setProductFeedLoading(isLoading) {
      const indicator = document.querySelector("[data-product-feed-loading]");
      if (!indicator) {
        return;
      }

      indicator.hidden = !isLoading;
      indicator.setAttribute("aria-hidden", isLoading ? "false" : "true");
    }

    function loadNextProductPage(paginationState) {
      if (!paginationState || paginationState.currentPage >= paginationState.totalPages) {
        return false;
      }

      if (productFeedState.autoLoading || Date.now() < productFeedState.pausedUntil) {
        return false;
      }

      productFeedState.autoLoading = true;
      setProductFeedLoading(true);

      if (catalogUsesServerFeed) {
        void refreshCatalogFeed({
          append: true,
          page: paginationState.currentPage + 1
        }).then(handleProductFeedResult, () => handleProductFeedResult(false)).finally(() => {
          productFeedState.autoLoading = false;
          setProductFeedLoading(false);
        });
        return true;
      }

      state.productPage = paginationState.currentPage + 1;
      renderProducts();
      requestAnimationFrame(() => {
        productFeedState.autoLoading = false;
        setProductFeedLoading(false);
      });

      return true;
    }

    function renderProductPagination(paginationState) {
      const pagination = document.getElementById("productPagination");
      if (!pagination) return;

      disconnectProductFeedObserver();
      productFeedState.autoLoading = false;

      if (paginationState?.loading) {
        pagination.hidden = false;
        pagination.innerHTML = `
          <div class="pagination-loading pagination-loading-static" aria-hidden="false">
            <span class="pagination-loading-dot" aria-hidden="true"></span>
            <span>Подключаем каталог...</span>
          </div>
          <div class="pagination-auto-hint">Карточки и категории появятся сразу после ответа сервера</div>
        `;
        return;
      }

      if (!paginationState || paginationState.totalPages <= 1) {
        pagination.hidden = true;
        pagination.innerHTML = "";
        return;
      }

      const { totalItems, totalPages, currentPage, endIndex } = paginationState;
      const hasMorePages = currentPage < totalPages;
      const autoLoadSupported = typeof window.IntersectionObserver === "function";

      pagination.hidden = false;
      pagination.innerHTML = `
        <div class="pagination-summary">\u041f\u043e\u043a\u0430\u0437\u0430\u043d\u043e ${endIndex} \u0438\u0437 ${totalItems}</div>
        ${hasMorePages ? `
          <div class="pagination-auto-hint">
            ${autoLoadSupported
              ? "\u041b\u0438\u0441\u0442\u0430\u0439 \u0434\u043e \u043d\u0438\u0437\u0430, \u0438 \u0441\u043b\u0435\u0434\u0443\u044e\u0449\u0438\u0435 \u0442\u043e\u0432\u0430\u0440\u044b \u043e\u0442\u043a\u0440\u043e\u044e\u0442\u0441\u044f \u0441\u0430\u043c\u0438"
              : "\u0414\u043e\u0433\u0440\u0443\u0437\u043a\u0430 \u0441\u0440\u0430\u0431\u0430\u0442\u044b\u0432\u0430\u0435\u0442 \u0430\u0432\u0442\u043e\u043c\u0430\u0442\u0438\u0447\u0435\u0441\u043a\u0438 \u043f\u043e \u043c\u0435\u0440\u0435 \u043f\u0440\u043e\u043a\u0440\u0443\u0442\u043a\u0438"}
          </div>
          <div class="pagination-loading" data-product-feed-loading hidden aria-hidden="true">
            <span class="pagination-loading-dot" aria-hidden="true"></span>
            <span>\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043c \u0435\u0449\u0435...</span>
          </div>
          <div class="pagination-sentinel" data-product-feed-sentinel aria-hidden="true"></div>
        ` : `
          <div class="pagination-end">\u0412\u0441\u0435 \u0442\u043e\u0432\u0430\u0440\u044b \u0443\u0436\u0435 \u043d\u0430 \u044d\u043a\u0440\u0430\u043d\u0435</div>
        `}
      `;

      if (!hasMorePages || !autoLoadSupported) {
        if (!hasMorePages) {
          return;
        }

        productFeedState.scrollHandler = () => {
          const scrollPosition = window.scrollY + window.innerHeight;
          const threshold = document.documentElement.scrollHeight - 280;
          if (scrollPosition >= threshold) {
            loadNextProductPage(paginationState);
          }
        };

        window.addEventListener("scroll", productFeedState.scrollHandler, { passive: true });
        requestAnimationFrame(productFeedState.scrollHandler);
        return;
      }

      const sentinel = pagination.querySelector("[data-product-feed-sentinel]");
      if (!sentinel) {
        return;
      }

      productFeedState.observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) {
          return;
        }

        loadNextProductPage(paginationState);
      }, {
        rootMargin: "320px 0px 480px 0px"
      });

      productFeedState.observer.observe(sentinel);
    }

    function focusPromoProduct(productId) {
      requestAnimationFrame(() => {
        const card = document.querySelector(`[data-product-id="${productId}"]`);
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }

    async function openCatalogProduct(productId) {
      const product = await ensureCatalogProduct(productId);
      if (!product) {
        return false;
      }

      state.search = "";
      state.availability = "all";
      state.sort = "manual";
      state.activeCategory = product.category || "all";
      resetProductPage();
      setToolbarState();
      renderCategories();

      if (catalogUsesServerFeed) {
        await refreshCatalogFeed({ focusProductId: productId });
      } else {
        goToProductPage(productId);
        renderProducts();
      }

      switchView("shop");
      focusPromoProduct(productId);
      return true;
    }

    async function applyPromoAction(action) {
      if (!action) return;

      if (action.type === "link" && action.href) {
        window.open(action.href, "_blank", "noopener,noreferrer");
        return;
      }

      state.search = "";
      state.availability = "all";

      if (action.type === "reset") {
        state.activeCategory = "all";
        state.sort = "manual";
      }

      if (action.type === "category") {
        state.activeCategory = action.category || "all";
        state.sort = action.sort || "manual";
      }

      if (action.type === "product") {
        state.activeCategory = action.category || "all";
        state.sort = action.sort || "manual";
      }

      if (action.type === "product" && action.productId) {
        await openCatalogProduct(action.productId);
        return;
      } else {
        resetProductPage();
      }

      setToolbarState();
      renderCategories();
      switchView("shop");

      if (catalogUsesServerFeed) {
        await refreshCatalogFeed();
      } else {
        renderProducts();
      }
    }

    function renderPromoBanner() {
      const shell = document.getElementById("promoBanner");
      const track = document.getElementById("promoTrack");
      const dotsWrap = document.getElementById("promoDots");
      const prevBtn = document.getElementById("promoPrev");
      const nextBtn = document.getElementById("promoNext");
      if (!shell || !track || !dotsWrap) return;
      shell.setAttribute("aria-busy", catalogLoading ? "true" : "false");

      if (catalogLoading) {
        shell.classList.remove("hidden");
        shell.classList.add("is-loading");
        track.innerHTML = `
          <article class="promo-slide promo-slide-skeleton" aria-hidden="true">
            <div class="promo-skeleton-surface">
              <div class="promo-skeleton-copy">
                <span class="promo-skeleton-pill"></span>
                <span class="promo-skeleton-title"></span>
              </div>
            </div>
          </article>
        `;
        dotsWrap.innerHTML = "";
        dotsWrap.hidden = true;
        if (prevBtn) prevBtn.hidden = true;
        if (nextBtn) nextBtn.hidden = true;
        stopPromoAutoplay();
        return;
      }

      shell.classList.remove("is-loading");

      promoState.slides = buildPromoSlides();
      if (!promoState.slides.length) {
        shell.classList.add("hidden");
        track.innerHTML = "";
        dotsWrap.innerHTML = "";
        if (prevBtn) prevBtn.hidden = true;
        if (nextBtn) nextBtn.hidden = true;
        stopPromoAutoplay();
        return;
      }

      shell.classList.remove("hidden");
      promoState.index = Math.min(promoState.index, Math.max(promoState.slides.length - 1, 0));
      if (prevBtn) prevBtn.hidden = promoState.slides.length < 2;
      if (nextBtn) nextBtn.hidden = promoState.slides.length < 2;
      dotsWrap.hidden = promoState.slides.length < 2;

      track.innerHTML = promoState.slides.map((slide) => {
        const imageHtml = slide.image
          ? `<img src="${escapeHtml(slide.image)}" alt="${escapeHtml(slide.title)}" loading="lazy" onerror="if(this.dataset.fallbackApplied)return;this.dataset.fallbackApplied='1';this.src=window.__TG_IMAGE_FALLBACK__;">`
          : `<div class="promo-fallback">TG</div>`;

        return `
          <article class="promo-slide${slide.action ? " is-clickable" : ""}" data-promo-slide="${escapeHtml(slide.id)}" aria-label="${escapeHtml(slide.title)}">
            <div class="promo-visual">${imageHtml}</div>
          </article>
        `;
      }).join("");

      dotsWrap.innerHTML = promoState.slides.map((slide, index) => (
        `<button class="promo-dot${index === promoState.index ? " active" : ""}" type="button" data-promo-dot="${index}" aria-label="${escapeHtml(slide.kicker)}"></button>`
      )).join("");

      track.querySelectorAll("[data-promo-slide]").forEach((slideNode) => {
        slideNode.addEventListener("click", () => {
          if (promoState.suppressClick) {
            promoState.suppressClick = false;
            return;
          }
          const slide = promoState.slides.find((item) => item.id === slideNode.dataset.promoSlide);
          applyPromoAction(slide?.action);
        });
      });

      dotsWrap.querySelectorAll("[data-promo-dot]").forEach((dot) => {
        dot.addEventListener("click", () => {
          setPromoIndex(Number(dot.dataset.promoDot || 0));
          startPromoAutoplay();
        });
      });

      if (prevBtn) prevBtn.onclick = () => {
        setPromoIndex(promoState.index - 1);
        startPromoAutoplay();
      };

      if (nextBtn) nextBtn.onclick = () => {
        setPromoIndex(promoState.index + 1);
        startPromoAutoplay();
      };

      if (!shell.dataset.swipeBound) {
        shell.dataset.swipeBound = "1";

        shell.addEventListener("touchstart", (e) => {
          stopPromoAutoplay();
          promoState.touchStartX = e.touches[0].clientX;
          promoState.touchMoved = false;
        }, { passive: true });

        shell.addEventListener("touchmove", (e) => {
          if (Math.abs(e.touches[0].clientX - promoState.touchStartX) > 8) {
            promoState.touchMoved = true;
          }
        }, { passive: true });

        shell.addEventListener("touchend", (e) => {
          const deltaX = e.changedTouches[0].clientX - promoState.touchStartX;
          if (Math.abs(deltaX) > 40) {
            promoState.suppressClick = true;
            setPromoIndex(promoState.index + (deltaX < 0 ? 1 : -1));
          }
          startPromoAutoplay();
        }, { passive: true });
      }

      setPromoIndex(promoState.index);
      startPromoAutoplay();
    }

    function renderCatalogLoadingState() {
      const list = document.getElementById("productList");
      if (!list) return;

      list.setAttribute("aria-busy", "true");
      list.innerHTML = buildCatalogSkeletonCards(Math.min(4, getProductPageSize()));
      renderProductPagination({ loading: true });
    }

    function hasResettableCatalogState() {
      return Boolean(
        String(state.search || "").trim()
        || state.activeCategory !== "all"
        || state.availability !== "all"
        || state.sort !== "manual"
      );
    }

    function resetCatalogFilters() {
      state.search = "";
      state.activeCategory = "all";
      state.availability = "all";
      state.sort = "manual";
      resetProductPage();
      setToolbarState();
      renderCategories();
      if (catalogUsesServerFeed) {
        void refreshCatalogFeed();
      } else {
        renderProducts();
      }
    }

    function renderCatalogEmptyState() {
      const list = document.getElementById("productList");
      if (!list) return;

      if (catalogLoadFailed && !normalizeProducts(PRODUCTS).length) {
        list.innerHTML = `
          <div class="empty-text empty-text-stack">
            <strong>Не удалось загрузить каталог.</strong>
            <span>Проверьте интернет. Мы попробуем ещё раз автоматически.</span>
            <button class="btn btn-outline empty-reset-btn" type="button" data-retry-catalog>Повторить</button>
          </div>
        `;
        list.querySelector("[data-retry-catalog]")?.addEventListener("click", () => retryCatalogLoad());
        return;
      }

      const hasProductsInCatalog = catalogUsesServerFeed
        ? Boolean(PRODUCT_CACHE.size || CATEGORIES.some((category) => category?.key && category.key !== "all"))
        : normalizeProducts(PRODUCTS).length > 0;
      const canReset = hasProductsInCatalog && hasResettableCatalogState();
      list.innerHTML = `
        <div class="empty-text empty-text-stack">
          <strong>${canReset ? "Ничего не найдено по текущим фильтрам." : "Ничего не найдено."}</strong>
          ${canReset ? "<span>Сбросьте поиск и фильтры, чтобы снова увидеть весь каталог.</span>" : ""}
          ${canReset ? '<button class="btn btn-outline empty-reset-btn" type="button" data-reset-catalog-filters>Сбросить фильтры</button>' : ""}
        </div>
      `;

      const resetButton = list.querySelector("[data-reset-catalog-filters]");
      if (resetButton) {
        resetButton.addEventListener("click", resetCatalogFilters);
      }
    }

    function getFilteredProducts() {
      const query = state.search.trim().toLowerCase();
      const filtered = normalizeProducts(PRODUCTS).filter((product) => {
        const byCategory = state.activeCategory === "all" || product.category === state.activeCategory;
        const searchableVariants = product.variantOptions?.searchableValues || product.variants || [];
        const bySearch = !query || [product.name, product.desc, ...searchableVariants].join(" ").toLowerCase().includes(query);
        const byAvailability = state.availability === "all"
          || (state.availability === "available" && !product.isSoon)
          || (state.availability === "soon" && product.isSoon);
        return byCategory && bySearch && byAvailability;
      });

      const sorted = [...filtered];
      sorted.sort((a, b) => {
        if (state.sort === "price-asc") return (a.price || Number.MAX_SAFE_INTEGER) - (b.price || Number.MAX_SAFE_INTEGER);
        if (state.sort === "price-desc") return (b.price || 0) - (a.price || 0);
        if (state.sort === "name") return a.name.localeCompare(b.name, "ru");
        if (state.sort === "newest") {
          const score = (item) => item.badge === "new" ? 0 : item.badge === "hot" ? 1 : item.isSoon ? 2 : 3;
          const diff = score(a) - score(b);
          return diff || a.sortOrder - b.sortOrder;
        }
        return a.sortOrder - b.sortOrder;
      });

      return sorted;
    }

    function renderProducts() {
      const list = document.getElementById("productList");
      if (!list) return;

      if (catalogLoading || (catalogFeedLoading && !PRODUCTS.length)) {
        renderCatalogLoadingState();
        return;
      }

      list.setAttribute("aria-busy", catalogFeedLoading ? "true" : "false");
      let visibleItems = [];
      let paginationState = null;

      if (catalogUsesServerFeed) {
        visibleItems = normalizeProducts(PRODUCTS);
        paginationState = catalogPagination || normalizeCatalogPaginationState(null, visibleItems.length);
      } else {
        const filtered = getFilteredProducts();
        const totalPages = syncProductPage(filtered.length);
        const currentPage = state.productPage;
        const pageSize = getProductPageSize();
        visibleItems = filtered.slice(0, currentPage * pageSize);
        paginationState = {
          totalItems: filtered.length,
          totalPages,
          currentPage,
          endIndex: visibleItems.length,
          hasMorePages: currentPage < totalPages
        };
      }

      list.innerHTML = "";

      if (!visibleItems.length) {
        renderProductPagination(null);
        renderCatalogEmptyState();
        return;
      }

      visibleItems.forEach((product) => {
        try {
          const card = document.createElement("div");
          card.className = "card";
          card.dataset.productId = String(product.id);
          const images = Array.isArray(product.images) ? product.images : [];
          const favoriteActive = isFavorite(product.id);
          const favoriteButtonHtml = `<button class="favorite-btn${favoriteActive ? " active" : ""}" type="button" aria-label="${favoriteActive ? "Убрать из избранного" : "Добавить в избранное"}">${favoriteActive ? "❤" : "♡"}</button>`;
          const stockText = normalizeString(product.stock);
          const stockHtml = stockText ? `<div class="stock">${escapeHtml(stockText)}</div>` : "";
          // Stock label and favorite button sit on the photo to keep cards short.
          const mediaOverlayHtml = `<div class="media-overlay">${stockHtml}${favoriteButtonHtml}</div>`;
          const mediaHtml = images.length > 1
            ? `
              <div class="product-media zoomable" data-carousel>
                <div class="product-track">
                  ${images.map((src) => buildProductImageHtml(src, product.name)).join("")}
                </div>
                <button class="carousel-btn prev" type="button" aria-label="Предыдущее фото">‹</button>
                <button class="carousel-btn next" type="button" aria-label="Следующее фото">›</button>
                <div class="carousel-dots">
                  ${images.map((_, index) => `<button class="carousel-dot${index === 0 ? " active" : ""}" type="button" data-index="${index}" aria-label="Фото ${index + 1}"></button>`).join("")}
                </div>
                ${mediaOverlayHtml}
              </div>
            `
            : (images[0] ? `<div class="product-media zoomable" data-single-image="${escapeHtml(images[0])}">${buildProductImageHtml(images[0], product.name)}${mediaOverlayHtml}</div>` : "");

          const hasMedia = Boolean(mediaHtml);

          // The full description lives in the product sheet (tap the photo or
          // the name), so the card itself stays compact. The cart slot holds
          // "В корзину" or a "− N +" stepper (see syncCartHost).
          card.dataset.cartHost = "";
          card.innerHTML = `
            ${mediaHtml}
            <div class="card-content">
              <h3 class="card-title is-clickable">${escapeHtml(product.name)}</h3>
              ${hasMedia ? "" : stockHtml}
              ${buildVariantPickerHtml(product)}
              <div class="meta-row">
                ${renderProductPrice(product)}
                <div class="card-actions-row">
                  ${hasMedia ? "" : favoriteButtonHtml}
                  <div class="cart-slot" data-cart-slot></div>
                </div>
              </div>
            </div>
          `;
          syncCartHost(card);

          card.querySelector(".favorite-btn").addEventListener("click", (event) => {
            // The button sits on the photo: do not open the product sheet.
            event.stopPropagation();
            toggleFavorite(product.id);
          });

          const openSheet = () => openProductSheet(product.id);
          initCardCarousel(card, openSheet);
          card.querySelector(".card-title")?.addEventListener("click", openSheet);
          list.appendChild(card);
        } catch (error) {
          console.error("Failed to render product card", product, error);
        }
      });

      renderProductPagination(paginationState);

      if (!list.children.length) {
        renderProductPagination(null);
        list.innerHTML = '<div class="empty-text">Не удалось отрисовать товары. Обновите Mini App.</div>';
      }
    }

    function renderFavorites() {
      const list = document.getElementById("favoriteList");
      if (!list) return;

      if (catalogLoading && state.favorites.length) {
        list.setAttribute("aria-busy", "true");
        list.innerHTML = buildCatalogSkeletonCards(Math.min(2, state.favorites.length));
        return;
      }

      list.setAttribute("aria-busy", "false");

      const favorites = getFavoriteProducts();
      list.innerHTML = "";

      if (!favorites.length) {
        list.innerHTML = '<div class="empty-text">Пока пусто. Добавляй понравившиеся товары в избранное прямо из каталога.</div>';
        return;
      }

      favorites.forEach((product) => {
        const card = document.createElement("div");
        card.className = "card";
        const images = product.images || [];
        const imageSrc = images[0] ? escapeHtml(images[0]) : "";
        const cardDescription = getCardDescription(product);

        card.innerHTML = `
          ${imageSrc ? `<div class="product-media zoomable" data-single-image="${imageSrc}">${buildProductImageHtml(images[0], product.name)}</div>` : ""}
          <div class="card-content">
            <h3>${escapeHtml(product.name)}</h3>
            ${cardDescription ? `<div class="desc">${escapeHtml(cardDescription)}</div>` : ""}
            <div class="stock">${escapeHtml(product.stock)}</div>
            <div class="meta-row">
              ${renderProductPrice(product)}
              <div class="card-actions-row">
                <button class="favorite-btn active" type="button" aria-label="Убрать из избранного">❤</button>
                <button class="btn btn-primary" type="button">Открыть</button>
              </div>
            </div>
          </div>
        `;

        initCardCarousel(card, () => openProductSheet(product.id));
        card.querySelector(".favorite-btn").onclick = () => toggleFavorite(product.id);
        card.querySelector(".btn-primary").onclick = () => openProductSheet(product.id);

        list.appendChild(card);
      });
    }

    function buildProductImageHtml(src, alt) {
      return `<img src="${escapeHtml(getOptimizedImageSrc(src))}" data-original-src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" class="product-image" loading="lazy" onerror="__tgImageError(this)">`;
    }

    function getProductVariantLists(product) {
      const options = product.variantOptions || parseProductVariantOptions(product.variants);
      return {
        variants: Array.isArray(options.variants) ? options.variants : [],
        colors: Array.isArray(options.colors) ? options.colors : [],
        models: Array.isArray(options.models) ? options.models : []
      };
    }

    function buildVariantPickerHtml(product) {
      const { variants, colors, models } = getProductVariantLists(product);
      if (!models.length && !colors.length && variants.length <= 1) return "";
      const buildSelect = (kind, label, values) => values.length
        ? `
          <label class="variant-picker">
            <span class="variant-picker-label">${label}</span>
            <select class="variant-select" data-variant-kind="${kind}">
              ${values.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("")}
            </select>
          </label>
        `
        : "";
      return `
        <div class="variant-picker-stack">
          ${buildSelect("model", "Модель", models)}
          ${buildSelect("color", "Цвет", colors)}
          ${variants.length > 1 ? buildSelect("variant", "Вариант", variants) : ""}
        </div>
      `;
    }

    // The variant chosen in a card or in the product sheet (host element).
    function readSelectedVariant(host, product) {
      const { variants, colors, models } = getProductVariantLists(product);
      return formatSelectedVariant({
        model: host.querySelector('[data-variant-kind="model"]')?.value || models[0] || "",
        color: host.querySelector('[data-variant-kind="color"]')?.value || colors[0] || "",
        variant: host.querySelector('[data-variant-kind="variant"]')?.value || (variants.length === 1 ? variants[0] : "")
      });
    }

    // Same key format as addToCart.
    function getCartKey(productId, selectedVariant) {
      return selectedVariant ? `${productId}::${selectedVariant}` : String(productId);
    }

    function buildCartControlHtml(product, cartKey) {
      const item = state.cart.find((entry) => (entry.cartKey || String(entry.id)) === cartKey);
      if (!item) {
        return `<button class="btn btn-primary cart-add-btn" type="button" data-cart-op="add">${product.isSoon ? "Предзаказ" : "В корзину"}</button>`;
      }
      return `
        <div class="qty-stepper" role="group" aria-label="Количество в корзине">
          <button type="button" data-cart-op="dec" aria-label="Убрать одну штуку">−</button>
          <span>${item.qty} шт.</span>
          <button type="button" data-cart-op="inc" aria-label="Добавить ещё одну">+</button>
        </div>
      `;
    }

    // A cart host is a product card or the product sheet: an element with
    // data-cart-host, data-product-id and a [data-cart-slot] inside.
    function syncCartHost(host) {
      const product = getCachedProduct(host.dataset.productId);
      const slot = host.querySelector("[data-cart-slot]");
      if (!product || !slot) return;
      slot.innerHTML = buildCartControlHtml(product, getCartKey(product.id, readSelectedVariant(host, product)));
    }

    function syncAllCartHosts() {
      document.querySelectorAll("[data-cart-host]").forEach(syncCartHost);
    }

    function handleCartHostAction(host, op) {
      const product = getCachedProduct(host.dataset.productId);
      if (!product) return;
      const selectedVariant = readSelectedVariant(host, product);
      if (op === "dec") {
        decreaseQty(getCartKey(product.id, selectedVariant));
      } else {
        addToCart(product.id, selectedVariant);
      }
    }

    function isProductSheetOpen() {
      const sheet = document.getElementById("productSheet");
      return Boolean(sheet && !sheet.classList.contains("hidden"));
    }

    function isLightboxOpen() {
      const lightbox = document.getElementById("imageLightbox");
      return Boolean(lightbox && !lightbox.classList.contains("hidden"));
    }

    function syncBodyScrollLock() {
      document.body.style.overflow = (isProductSheetOpen() || isLightboxOpen()) ? "hidden" : "";
    }

    function openProductSheet(productId) {
      const product = getCachedProduct(productId);
      const sheet = document.getElementById("productSheet");
      const body = document.getElementById("productSheetBody");
      if (!product || !sheet || !body) return;

      const images = Array.isArray(product.images) ? product.images : [];
      const stockText = normalizeString(product.stock);
      const description = normalizeString(product.desc);
      const favoriteActive = isFavorite(product.id);

      body.innerHTML = `
        <div class="sheet-content" data-cart-host data-product-id="${escapeHtml(String(product.id))}">
          ${images.length ? `
            <div class="sheet-gallery-wrap">
              <div class="sheet-gallery" data-sheet-gallery>
                ${images.map((src, index) => `<button type="button" class="sheet-photo" data-photo-index="${index}" aria-label="Открыть фото ${index + 1}">${buildProductImageHtml(src, product.name)}</button>`).join("")}
              </div>
              ${images.length > 1 ? `<div class="sheet-photo-count" data-sheet-count>1 / ${images.length}</div>` : ""}
            </div>
          ` : ""}
          <div class="sheet-info">
            <h2 id="productSheetTitle" class="sheet-title">${escapeHtml(product.name)}</h2>
            <div class="sheet-meta">
              ${renderProductPrice(product)}
              ${stockText ? `<div class="stock">${escapeHtml(stockText)}</div>` : ""}
            </div>
            ${buildVariantPickerHtml(product)}
            ${description ? `<p class="sheet-desc">${escapeHtml(description)}</p>` : ""}
          </div>
          <div class="sheet-footer">
            <button class="favorite-btn${favoriteActive ? " active" : ""}" type="button" data-sheet-favorite aria-label="${favoriteActive ? "Убрать из избранного" : "Добавить в избранное"}">${favoriteActive ? "❤" : "♡"}</button>
            <div class="cart-slot" data-cart-slot></div>
          </div>
        </div>
      `;

      const host = body.querySelector("[data-cart-host]");
      syncCartHost(host);

      const gallery = body.querySelector("[data-sheet-gallery]");
      const counter = body.querySelector("[data-sheet-count]");
      if (gallery && counter) {
        gallery.addEventListener("scroll", () => {
          const index = Math.round(gallery.scrollLeft / Math.max(gallery.clientWidth, 1));
          counter.textContent = `${Math.min(index + 1, images.length)} / ${images.length}`;
        }, { passive: true });
      }
      body.querySelectorAll("[data-photo-index]").forEach((button) => {
        button.addEventListener("click", () => {
          const imgs = Array.from(body.querySelectorAll(".sheet-photo .product-image"));
          openLightbox(
            imgs.map((img) => img.getAttribute("src")),
            Number(button.dataset.photoIndex) || 0,
            { title: product.name },
            imgs.map((img) => img.dataset.originalSrc || "")
          );
        });
      });
      body.querySelector("[data-sheet-favorite]")?.addEventListener("click", (event) => {
        toggleFavorite(product.id);
        const active = isFavorite(product.id);
        event.currentTarget.classList.toggle("active", active);
        event.currentTarget.textContent = active ? "❤" : "♡";
        event.currentTarget.setAttribute("aria-label", active ? "Убрать из избранного" : "Добавить в избранное");
      });

      sheet.classList.remove("hidden");
      sheet.setAttribute("aria-hidden", "false");
      body.scrollTop = 0;
      syncBodyScrollLock();
      syncTelegramButtons();
    }

    function closeProductSheet() {
      const sheet = document.getElementById("productSheet");
      if (!sheet || sheet.classList.contains("hidden")) return;
      sheet.classList.add("hidden");
      sheet.setAttribute("aria-hidden", "true");
      const body = document.getElementById("productSheetBody");
      if (body) body.innerHTML = "";
      syncBodyScrollLock();
      syncTelegramButtons();
    }

    // Wires the photo (or photo carousel) of a card: a tap calls onOpen
    // (opens the product sheet). Returns a function that does the same, or
    // null when the card has no photo.
    function initCardCarousel(card, onOpen) {
      const carousel = card.querySelector("[data-carousel]");
      const singleMedia = card.querySelector("[data-single-image]");
      const media = carousel || singleMedia;
      if (!media) return null;

      const openViewer = (index = 0) => {
        if (typeof onOpen === "function") onOpen(index);
      };

      if (singleMedia) {
        singleMedia.addEventListener("click", (e) => {
          if (e.target.closest(".favorite-btn")) return;
          openViewer(0);
        });
        return openViewer;
      }

      const track = carousel.querySelector(".product-track");
      const slides = carousel.querySelectorAll(".product-image");
      const dots = carousel.querySelectorAll(".carousel-dot");
      const prevBtn = carousel.querySelector(".carousel-btn.prev");
      const nextBtn = carousel.querySelector(".carousel-btn.next");
      let currentIndex = 0;
      let autoplayId = null;
      let startX = 0;
      let moved = false;

      const updateCarousel = (index) => {
        const total = slides.length;
        currentIndex = (index + total) % total;
        track.style.transform = `translateX(-${currentIndex * 100}%)`;
        dots.forEach((dot, dotIndex) => {
          dot.classList.toggle("active", dotIndex === currentIndex);
        });
      };

      const startAutoplay = () => {
        stopAutoplay();
        if (slides.length < 2) return;
        autoplayId = setInterval(() => {
          // Cards are rebuilt on every render; stop timers of removed cards
          // instead of leaking one interval per card per render.
          if (!carousel.isConnected) {
            stopAutoplay();
            return;
          }
          updateCarousel(currentIndex + 1);
        }, 3200);
      };

      const stopAutoplay = () => {
        if (autoplayId) {
          clearInterval(autoplayId);
          autoplayId = null;
        }
      };

      prevBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        updateCarousel(currentIndex - 1);
        startAutoplay();
      });
      nextBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        updateCarousel(currentIndex + 1);
        startAutoplay();
      });
      dots.forEach((dot, index) => {
        dot.addEventListener("click", (e) => {
          e.stopPropagation();
          updateCarousel(index);
          startAutoplay();
        });
      });

      carousel.addEventListener("mouseenter", stopAutoplay);
      carousel.addEventListener("mouseleave", startAutoplay);

      carousel.addEventListener("touchstart", (e) => {
        stopAutoplay();
        startX = e.touches[0].clientX;
        moved = false;
      }, { passive: true });

      carousel.addEventListener("touchmove", (e) => {
        if (Math.abs(e.touches[0].clientX - startX) > 8) {
          moved = true;
        }
      }, { passive: true });

      carousel.addEventListener("touchend", (e) => {
        // Taps on the favorite button, arrows and dots must not open the viewer.
        if (e.target.closest(".favorite-btn, .carousel-btn, .carousel-dot")) {
          startAutoplay();
          return;
        }
        const endX = e.changedTouches[0].clientX;
        const deltaX = endX - startX;
        if (Math.abs(deltaX) > 40) {
          updateCarousel(currentIndex + (deltaX < 0 ? 1 : -1));
        } else if (!moved) {
          // Cancel the click the browser synthesizes after the tap: it would
          // land on the just-opened viewer's backdrop and close it.
          e.preventDefault();
          openViewer(currentIndex);
        }
        startAutoplay();
      });

      carousel.addEventListener("click", (e) => {
        if (e.target.closest(".carousel-btn") || e.target.closest(".carousel-dot") || e.target.closest(".favorite-btn")) return;
        openViewer(currentIndex);
      });

      startAutoplay();
      return openViewer;
    }

    function renderLightbox() {
      const image = document.getElementById("lightboxImage");
      const dots = document.getElementById("lightboxDots");
      if (!image || !dots || !lightboxState.images.length) return;

      // Reset the per-image fallback flags: the element is reused.
      delete image.dataset.originalTried;
      delete image.dataset.fallbackApplied;
      image.dataset.originalSrc = lightboxState.originals[lightboxState.index] || "";
      image.onerror = () => window.__tgImageError(image);
      image.src = lightboxState.images[lightboxState.index];

      const caption = document.getElementById("lightboxCaption");
      if (caption) {
        const title = lightboxState.caption?.title || "";
        const text = lightboxState.caption?.text || "";
        caption.hidden = !title && !text;
        // A shorter photo leaves room for the caption on small screens.
        caption.parentElement?.classList.toggle("has-caption", !caption.hidden);
        caption.innerHTML = `${title ? `<strong>${escapeHtml(title)}</strong>` : ""}${text ? `<p>${escapeHtml(text)}</p>` : ""}`;
      }
      dots.innerHTML = lightboxState.images.map((_, index) =>
        `<button class="carousel-dot${index === lightboxState.index ? " active" : ""}" type="button" data-lightbox-index="${index}" aria-label="Фото ${index + 1}"></button>`
      ).join("");

      dots.querySelectorAll("[data-lightbox-index]").forEach((dot) => {
        dot.addEventListener("click", () => {
          lightboxState.index = Number(dot.dataset.lightboxIndex) || 0;
          renderLightbox();
        });
      });
    }

    function openLightbox(images, startIndex = 0, caption = null, originals = []) {
      const lightbox = document.getElementById("imageLightbox");
      if (!lightbox || !images.length) return;

      lightboxState.images = images;
      lightboxState.originals = originals;
      lightboxState.caption = caption;
      lightboxState.index = startIndex;
      renderLightbox();
      lightbox.classList.remove("hidden");
      lightbox.setAttribute("aria-hidden", "false");
      syncBodyScrollLock();
      syncTelegramButtons();
    }

    function closeLightbox() {
      const lightbox = document.getElementById("imageLightbox");
      if (!lightbox) return;
      lightbox.classList.add("hidden");
      lightbox.setAttribute("aria-hidden", "true");
      syncBodyScrollLock();
      syncTelegramButtons();
    }

    function moveLightbox(step) {
      if (!lightboxState.images.length) return;
      const total = lightboxState.images.length;
      lightboxState.index = (lightboxState.index + step + total) % total;
      renderLightbox();
    }
