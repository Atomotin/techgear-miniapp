function buildSupabaseStorageModule({
  createHttpError,
  normalizeString,
  sanitizeCategories,
  sanitizeProduct,
  sanitizeProducts,
  sanitizeCustomerProfile,
  sanitizePromoBanner,
  sanitizePromoBanners,
  sanitizeAppSettings,
  buildDefaultPromoBanners,
  buildDefaultAppSettings,
  buildOrderRecord,
  loadCatalogFile,
  bannersPath,
  settingsPath,
  supabaseEnabled,
  supabaseRestUrl,
  supabaseStorageUrl,
  supabaseServiceRoleKey,
  supabaseUploadBucket,
  uploadExtensions,
  readJson,
  writeJson,
  getFallbackCustomers,
  upsertFallbackCustomerProfile,
  shouldUseCustomerFallback,
  shouldUseBannerFallback,
  getFallbackSettings,
  saveFallbackSettings,
  shouldUseSettingsFallback,
  categoryRowToModel,
  productRowToModel,
  productModelToRow,
  orderRowToModel,
  orderModelToRow,
  customerRowToModel,
  customerModelToRow,
  bannerRowToModel,
  bannerModelToRow,
  settingsRowToModel,
  settingsModelToRow,
  normalizeCatalogFeedOptions,
  buildPublicCatalogFeed,
  buildCatalogImportPlan
}) {
// Seeding and catalog import write rows with explicit ids, which does not
// move the identity sequence: a plain insert could then collide with an
// existing id. New rows therefore get max(id) + 1 explicitly, retried if two
// inserts race for the same id.
async function insertRowWithNextId(table, buildRow) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rows = await supabaseRequest("GET", table, { query: "select=id&order=id.desc&limit=1" });
    const nextId = (Number(Array.isArray(rows) ? rows[0]?.id : 0) || 0) + 1;
    try {
      return await supabaseRequest("POST", table, {
        body: [buildRow(nextId)],
        prefer: "return=representation"
      });
    } catch (error) {
      if (error?.statusCode !== 409 || attempt === 2) throw error;
    }
  }
  return null;
}

function parseSupabaseError(payload, response) {
  if (payload && typeof payload === "object") {
    if (payload.code === "23505") {
      return createHttpError(409, "Запись уже существует");
    }

    if (payload.code === "23503") {
      return createHttpError(409, "Связанная запись не найдена");
    }
  }

  // Keep the PostgREST message for logs and fallback checks, but never send
  // it to clients: it reveals table and column details.
  return createInternalHttpError(response.status || 500, payload?.message || payload?.error || "Supabase request failed");
}

function createInternalHttpError(statusCode, message) {
  const error = createHttpError(statusCode, message);
  error.expose = false;
  return error;
}

function parseSupabaseStorageError(payload, response) {
  if (payload && typeof payload === "object") {
    const statusCode = response?.status || 500;
    return createInternalHttpError(
      statusCode,
      payload.message || payload.error || payload.msg || "Supabase Storage request failed"
    );
  }

  return createInternalHttpError(response?.status || 500, "Supabase Storage request failed");
}

function isMissingBucketError(error) {
  const message = String(error?.message || "").toLowerCase();
  return error?.statusCode === 404 || message.includes("bucket not found");
}

// Legacy service_role keys are JWTs and go in both headers. New secret keys
// (sb_secret_...) are not JWTs: the gateway rejects them as a Bearer token, so
// they are sent only as apikey and Supabase maps them to the service role.
function supabaseAuthHeaders() {
  const headers = { apikey: supabaseServiceRoleKey };
  if (!supabaseServiceRoleKey.startsWith("sb_")) {
    headers.Authorization = `Bearer ${supabaseServiceRoleKey}`;
  }
  return headers;
}

async function supabaseRequest(method, resource, { query = "", body, prefer, headers = {} } = {}) {
  if (!supabaseEnabled) {
    throw createHttpError(500, "Supabase is not configured");
  }

  const response = await fetch(`${supabaseRestUrl}/${resource}${query ? `?${query}` : ""}`, {
    method,
    headers: {
      ...supabaseAuthHeaders(),
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw parseSupabaseError(data, response);
  }

  return data;
}

async function supabaseStorageRequest(method, resourcePath, { body, headers = {}, contentType, expectJson = true } = {}) {
  if (!supabaseEnabled) {
    throw createHttpError(500, "Supabase is not configured");
  }

  const response = await fetch(`${supabaseStorageUrl}/${resourcePath}`, {
    method,
    headers: {
      ...supabaseAuthHeaders(),
      ...(contentType ? { "Content-Type": contentType } : {}),
      ...headers
    },
    body
  });

  const text = response.status === 204 ? "" : await response.text();
  const data = text && expectJson ? JSON.parse(text) : text || null;

  if (!response.ok) {
    throw parseSupabaseStorageError(data, response);
  }

  return data;
}

let uploadBucketReadyPromise = null;

async function ensureSupabaseUploadBucket() {
  if (!supabaseEnabled) {
    return false;
  }

  if (uploadBucketReadyPromise) {
    return uploadBucketReadyPromise;
  }

  uploadBucketReadyPromise = (async () => {
    try {
      await supabaseStorageRequest("GET", `bucket/${encodeURIComponent(supabaseUploadBucket)}`);
      return true;
    } catch (error) {
      if (!isMissingBucketError(error)) {
        throw error;
      }

      await supabaseStorageRequest("POST", "bucket", {
        body: JSON.stringify({
          id: supabaseUploadBucket,
          name: supabaseUploadBucket,
          public: true,
          allowed_mime_types: Array.from(uploadExtensions.keys())
        }),
        contentType: "application/json"
      });

      return true;
    }
  })().catch((error) => {
    uploadBucketReadyPromise = null;
    throw error;
  });

  return uploadBucketReadyPromise;
}

async function uploadBinaryToSupabaseStorage(fileName, buffer, contentType) {
  await ensureSupabaseUploadBucket();

  const objectPath = `admin/${fileName}`;
  await supabaseStorageRequest("POST", `object/${encodeURIComponent(supabaseUploadBucket)}/${objectPath}`, {
    body: buffer,
    headers: {
      "x-upsert": "true",
      "cache-control": "3600"
    },
    contentType,
    expectJson: false
  });

  return {
    ok: true,
    path: `${supabaseStorageUrl}/object/public/${supabaseUploadBucket}/${objectPath}`,
    fileName,
    storage: "supabase",
    persistent: true
  };
}

function createSupabaseStorageProvider() {
  function mergeOrderRequestMeta(baseMeta = {}, patch = {}) {
    return {
      ...(baseMeta || {}),
      ...(patch || {})
    };
  }

  function wrapDiscountSchemaError(error) {
    if (String(error?.message || "").toLowerCase().includes("old_price")) {
      throw createHttpError(400, "Для скидок сначала обновите Supabase через supabase/schema.sql");
    }
    throw error;
  }

  async function getProductsWithDiscountSupport(queryWithDiscount, fallbackQuery) {
    try {
      return await supabaseRequest("GET", "products", { query: queryWithDiscount });
    } catch (error) {
      if (String(error?.message || "").toLowerCase().includes("old_price")) {
        return supabaseRequest("GET", "products", { query: fallbackQuery });
      }
      throw error;
    }
  }

  async function getCatalog() {
    const [categoriesRows, productRows] = await Promise.all([
      supabaseRequest("GET", "categories", {
        query: "select=key,label&order=key.asc"
      }),
      getProductsWithDiscountSupport(
        "select=id,name,category_key,sort_order,is_visible,is_soon,price,old_price,image,images,description,stock,variants,badge&order=sort_order.asc,id.asc",
        "select=id,name,category_key,sort_order,is_visible,is_soon,price,image,images,description,stock,variants,badge&order=sort_order.asc,id.asc"
      )
    ]);

    return {
      categories: sanitizeCategories((categoriesRows || []).map(categoryRowToModel)),
      products: sanitizeProducts((productRows || []).map(productRowToModel)),
      updatedAt: new Date().toISOString()
    };
  }

  async function getSettings() {
    try {
      const rows = await supabaseRequest("GET", "app_settings", {
        query: "id=eq.miniapp&select=id,value&limit=1"
      });
      const row = Array.isArray(rows) ? rows[0] : rows;
      return row ? settingsRowToModel(row) : buildDefaultAppSettings();
    } catch (error) {
      if (shouldUseSettingsFallback(error)) {
        return getFallbackSettings();
      }
      throw error;
    }
  }

  function buildPublicProductQuery(options = {}) {
    const normalized = normalizeCatalogFeedOptions(options);
    const filters = [
      "is_visible=eq.true"
    ];

    if (normalized.ids.length) {
      filters.push(`id=in.(${normalized.ids.map((id) => Number(id)).join(",")})`);
    } else {
      if (normalized.category !== "all") {
        filters.push(`category_key=eq.${encodeURIComponent(normalized.category)}`);
      }

      if (normalized.availability === "available") {
        filters.push("is_soon=eq.false");
      } else if (normalized.availability === "soon") {
        filters.push("is_soon=eq.true");
      }
    }

    filters.push("order=sort_order.asc,id.asc");
    return filters.join("&");
  }

  async function ensureSeeded() {
    const existingCategories = await supabaseRequest("GET", "categories", {
      query: "select=key&limit=1"
    });

    if (Array.isArray(existingCategories) && existingCategories.length > 0) {
      return;
    }

    const fileCatalog = loadCatalogFile();
    const categories = sanitizeCategories(fileCatalog.categories)
      .map((category) => ({ key: category.key, label: category.label }));
    const products = sanitizeProducts(fileCatalog.products)
      .map((product) => productModelToRow(product, { includeId: true }));

    if (categories.length) {
      await supabaseRequest("POST", "categories", {
        body: categories,
        prefer: "return=representation,resolution=merge-duplicates"
      });
    }

    if (products.length) {
      await supabaseRequest("POST", "products", {
        body: products,
        prefer: "return=representation,resolution=merge-duplicates"
      });
    }

    try {
      const existingBanners = await supabaseRequest("GET", "promo_banners", {
        query: "select=id&limit=1"
      });

      if (Array.isArray(existingBanners) && existingBanners.length === 0) {
        const banners = buildDefaultPromoBanners(fileCatalog.products).map((banner) => bannerModelToRow(banner, { includeId: true }));
        if (banners.length) {
          await supabaseRequest("POST", "promo_banners", {
            body: banners,
            prefer: "return=representation,resolution=merge-duplicates"
          });
        }
      }
    } catch (error) {
      if (!shouldUseBannerFallback(error)) {
        throw error;
      }
    }

    try {
      const existingSettings = await supabaseRequest("GET", "app_settings", {
        query: "id=eq.miniapp&select=id&limit=1"
      });

      if (!Array.isArray(existingSettings) || existingSettings.length === 0) {
        await supabaseRequest("POST", "app_settings", {
          body: [settingsModelToRow(buildDefaultAppSettings())],
          prefer: "return=representation,resolution=merge-duplicates"
        });
      }
    } catch (error) {
      if (!shouldUseSettingsFallback(error)) {
        throw error;
      }
    }
  }

  return {
    mode: "supabase",
    async init() {
      try {
        await ensureSupabaseUploadBucket();
      } catch (error) {
        console.warn("Supabase upload bucket is not ready:", error.message);
      }
      await ensureSeeded();
    },
    async getDiagnostics() {
      const diagnostics = {
        storageMode: "supabase",
        catalog: {
          mode: "supabase",
          persistent: true,
          reason: ""
        },
        settings: {
          mode: "supabase",
          persistent: true,
          reason: ""
        },
        banners: {
          mode: "supabase",
          persistent: true,
          reason: ""
        },
        uploads: {
          mode: "supabase",
          persistent: true,
          reason: ""
        }
      };

      try {
        await supabaseRequest("GET", "app_settings", {
          query: "id=eq.miniapp&select=id&limit=1"
        });
      } catch (error) {
        diagnostics.settings = shouldUseSettingsFallback(error)
          ? {
              mode: "local-fallback",
              persistent: false,
              reason: "В Supabase нет таблицы app_settings. Выполните supabase/schema.sql заново."
            }
          : {
              mode: "error",
              persistent: false,
              reason: String(error?.message || "Не удалось проверить таблицу app_settings")
            };
      }

      try {
        await supabaseRequest("GET", "promo_banners", {
          query: "select=id&limit=1"
        });
      } catch (error) {
        diagnostics.banners = shouldUseBannerFallback(error)
          ? {
              mode: "local-fallback",
              persistent: false,
              reason: "В Supabase нет таблицы promo_banners. Выполните supabase/schema.sql заново."
            }
          : {
              mode: "error",
              persistent: false,
              reason: String(error?.message || "Не удалось проверить таблицу promo_banners")
            };
      }

      try {
        await ensureSupabaseUploadBucket();
      } catch (error) {
        diagnostics.uploads = {
          mode: "local-fallback",
          persistent: false,
          reason: `Supabase Storage недоступен: ${String(error?.message || "ошибка подключения")}`
        };
      }

      return diagnostics;
    },
    async getCatalog() {
      const catalog = await getCatalog();
      let banners = [];
      const settings = await getSettings();

      try {
        const rows = await supabaseRequest("GET", "promo_banners", {
          query: "select=id,title,kicker,image,cta_label,secondary_label,sort_order,is_active,action_type,action_value,secondary_action_type,secondary_action_value&order=sort_order.asc,id.asc"
        });
        banners = sanitizePromoBanners((rows || []).map(bannerRowToModel));
      } catch (error) {
        if (shouldUseBannerFallback(error)) {
          banners = readJson(bannersPath, buildDefaultPromoBanners(catalog.products));
        } else {
          throw error;
        }
      }

      return {
        ...catalog,
        banners,
        settings
      };
    },
    async getPublicCatalog(options = {}) {
      const normalized = normalizeCatalogFeedOptions(options);
      const productQuery = buildPublicProductQuery(normalized);
      const [productRows, categories, banners, settings] = await Promise.all([
        getProductsWithDiscountSupport(
          `select=id,name,category_key,sort_order,is_visible,is_soon,price,old_price,image,images,description,stock,variants,badge&${productQuery}`,
          `select=id,name,category_key,sort_order,is_visible,is_soon,price,image,images,description,stock,variants,badge&${productQuery}`
        ),
        normalized.includeMeta
          ? supabaseRequest("GET", "categories", { query: "select=key,label&order=key.asc" })
          : Promise.resolve(null),
        normalized.includeMeta
          ? this.getBanners()
          : Promise.resolve(undefined),
        normalized.includeMeta
          ? getSettings()
          : Promise.resolve(undefined)
      ]);

      const catalogProducts = sanitizeProducts((productRows || []).map(productRowToModel));
      const { items, pagination } = buildPublicCatalogFeed(catalogProducts, normalized);
      const response = {
        products: items,
        pagination,
        updatedAt: new Date().toISOString()
      };

      if (normalized.includeMeta) {
        response.categories = sanitizeCategories((categories || []).map(categoryRowToModel));
        response.banners = banners;
        response.settings = settings;
      }

      return response;
    },
    async getOrders() {
      const rows = await supabaseRequest("GET", "orders", {
        query: "select=id,status,created_at,source,customer,items,total,raw_text,telegram,request_meta&order=created_at.desc"
      });

      return (rows || []).map(orderRowToModel);
    },
    async getCustomers() {
      try {
        const rows = await supabaseRequest("GET", "customers", {
          query: "select=key,telegram_id,name,phone,username,delivery,comment,created_at,updated_at&order=updated_at.desc"
        });

        return (rows || []).map(customerRowToModel);
      } catch (error) {
        if (shouldUseCustomerFallback(error)) {
          return getFallbackCustomers();
        }
        throw error;
      }
    },
    async getBanners() {
      try {
        const rows = await supabaseRequest("GET", "promo_banners", {
          query: "select=id,title,kicker,image,cta_label,secondary_label,sort_order,is_active,action_type,action_value,secondary_action_type,secondary_action_value&order=sort_order.asc,id.asc"
        });
        return sanitizePromoBanners((rows || []).map(bannerRowToModel));
      } catch (error) {
        if (shouldUseBannerFallback(error)) {
          return readJson(bannersPath, buildDefaultPromoBanners(loadCatalogFile().products));
        }
        throw error;
      }
    },
    async getSettings() {
      return getSettings();
    },
    async updateSettings(payload) {
      const settings = sanitizeAppSettings(payload);

      try {
        const rows = await supabaseRequest("POST", "app_settings", {
          body: [settingsModelToRow(settings)],
          prefer: "return=representation,resolution=merge-duplicates"
        });

        const row = Array.isArray(rows) ? rows[0] : rows;
        return settingsRowToModel(row || settingsModelToRow(settings));
      } catch (error) {
        if (shouldUseSettingsFallback(error)) {
          return saveFallbackSettings(settings);
        }
        throw error;
      }
    },
    async upsertCustomerProfile(payload, { overwrite = true } = {}) {
      const profile = sanitizeCustomerProfile(payload);
      if (!profile.key) {
        throw createHttpError(400, "Некорректный профиль клиента");
      }

      try {
        const rows = await supabaseRequest("POST", "customers", {
          body: [customerModelToRow(profile, { includeKey: true })],
          prefer: `return=representation,resolution=${overwrite ? "merge-duplicates" : "ignore-duplicates"}`
        });

        const row = Array.isArray(rows) ? rows[0] : rows;
        // ignore-duplicates returns no row when the profile already exists.
        return row ? customerRowToModel(row) : null;
      } catch (error) {
        if (shouldUseCustomerFallback(error)) {
          return upsertFallbackCustomerProfile(profile, { overwrite });
        }
        throw error;
      }
    },
    async createOrder(payload, req, { telegramVerified = false } = {}) {
      // IDs are unique within this process; retry with a new one if another
      // instance already used it (409 duplicate key).
      let order;
      let rows;
      for (let attempt = 1; ; attempt += 1) {
        order = buildOrderRecord(payload, req);
        try {
          rows = await supabaseRequest("POST", "orders", {
            body: [orderModelToRow(order, { includeId: true })],
            prefer: "return=representation"
          });
          break;
        } catch (error) {
          if (error?.statusCode !== 409 || attempt >= 3) throw error;
        }
      }

      // Without a verified Telegram identity the profile key falls back to the
      // phone number, so only create a new profile and never overwrite one.
      await this.upsertCustomerProfile({
        ...order.customer,
        telegramId: order.telegram?.id,
        telegram: order.telegram
      }, { overwrite: telegramVerified });

      return orderRowToModel(Array.isArray(rows) ? rows[0] : rows);
    },
    async updateOrderStatus(orderId, status, options = {}) {
      const existingRows = await supabaseRequest("GET", "orders", {
        query: `id=eq.${encodeURIComponent(orderId)}&select=id,status,created_at,source,customer,items,total,raw_text,telegram,request_meta&limit=1`
      });

      if (!Array.isArray(existingRows) || existingRows.length === 0) {
        throw createHttpError(404, "Заказ не найден");
      }

      const patch = {};

      if (status) {
        patch.status = status;
      }

      if (Object.prototype.hasOwnProperty.call(options, "managerNote")) {
        const managerNote = String(options.managerNote || "");
        const requestMeta = { ...(existingRows[0]?.request_meta || {}) };

        requestMeta.adminNote = managerNote;
        if (managerNote) {
          requestMeta.adminNoteUpdatedAt = new Date().toISOString();
        } else {
          delete requestMeta.adminNoteUpdatedAt;
        }

        patch.request_meta = requestMeta;
      }

      if (Object.prototype.hasOwnProperty.call(options, "managerAssignee")) {
        const managerAssignee = String(options.managerAssignee || "");
        const requestMeta = { ...(patch.request_meta || existingRows[0]?.request_meta || {}) };

        requestMeta.adminAssignee = managerAssignee;
        if (managerAssignee) {
          requestMeta.adminAssigneeUpdatedAt = new Date().toISOString();
        } else {
          delete requestMeta.adminAssigneeUpdatedAt;
        }

        patch.request_meta = requestMeta;
      }

      const rows = await supabaseRequest("PATCH", "orders", {
        query: `id=eq.${encodeURIComponent(orderId)}&select=id,status,created_at,source,customer,items,total,raw_text,telegram,request_meta`,
        body: patch,
        prefer: "return=representation"
      });

      return orderRowToModel(rows[0]);
    },
    async updateOrderRequestMeta(orderId, patch = {}) {
      const existingRows = await supabaseRequest("GET", "orders", {
        query: `id=eq.${encodeURIComponent(orderId)}&select=id,status,created_at,source,customer,items,total,raw_text,telegram,request_meta&limit=1`
      });

      if (!Array.isArray(existingRows) || existingRows.length === 0) {
        throw createHttpError(404, "Заказ не найден");
      }

      const requestMeta = mergeOrderRequestMeta(existingRows[0]?.request_meta || {}, patch);
      const rows = await supabaseRequest("PATCH", "orders", {
        query: `id=eq.${encodeURIComponent(orderId)}&select=id,status,created_at,source,customer,items,total,raw_text,telegram,request_meta`,
        body: { request_meta: requestMeta },
        prefer: "return=representation"
      });

      return orderRowToModel(rows[0]);
    },
    async addCategory(category) {
      await supabaseRequest("POST", "categories", {
        body: [category],
        prefer: "return=representation"
      });

      return getCatalog();
    },
    async deleteCategory(categoryKey) {
      if (categoryKey === "all") {
        throw createHttpError(400, "Категорию all удалять нельзя");
      }

      const products = await supabaseRequest("GET", "products", {
        query: `select=id&category_key=eq.${encodeURIComponent(categoryKey)}&limit=1`
      });

      if (Array.isArray(products) && products.length > 0) {
        throw createHttpError(409, "Сначала перенесите или удалите товары из этой категории");
      }

      await supabaseRequest("DELETE", "categories", {
        query: `key=eq.${encodeURIComponent(categoryKey)}`,
        headers: {
          Prefer: "return=minimal"
        }
      });

      return getCatalog();
    },
    async createProduct(body) {
      const product = sanitizeProduct(body);

      if (!product.name || !product.category) {
        throw createHttpError(400, "У товара должны быть name и category");
      }

      try {
        await insertRowWithNextId("products", (id) => productModelToRow({ ...product, id }, { includeId: true }));
      } catch (error) {
        wrapDiscountSchemaError(error);
      }

      return getCatalog();
    },
    async importCatalog(options = {}) {
      const catalog = await getCatalog();
      const plan = buildCatalogImportPlan(catalog, options);

      if (options.apply !== true) {
        return {
          ...plan.report,
          storageMode: "supabase",
          dryRun: true,
          applied: false
        };
      }

      if (!plan.report.summary.hasChanges) {
        return {
          ...plan.report,
          storageMode: "supabase",
          dryRun: false,
          applied: false
        };
      }

      if (plan.categoriesToUpsert.length) {
        await supabaseRequest("POST", "categories", {
          body: plan.categoriesToUpsert.map((category) => ({
            key: category.key,
            label: category.label
          })),
          prefer: "return=representation,resolution=merge-duplicates"
        });
      }

      if (plan.productsToUpsert.length) {
        try {
          await supabaseRequest("POST", "products", {
            body: plan.productsToUpsert.map((product) => productModelToRow(product, { includeId: true })),
            prefer: "return=representation,resolution=merge-duplicates"
          });
        } catch (error) {
          wrapDiscountSchemaError(error);
        }
      }

      const updatedCatalog = await getCatalog();
      return {
        ...plan.report,
        storageMode: "supabase",
        dryRun: false,
        applied: true,
        result: {
          categories: Array.isArray(updatedCatalog?.categories) ? updatedCatalog.categories.length : 0,
          products: Array.isArray(updatedCatalog?.products) ? updatedCatalog.products.length : 0
        }
      };
    },
    async updateProduct(productId, body) {
      const existingRows = await getProductsWithDiscountSupport(
        `select=id,name,category_key,sort_order,is_visible,is_soon,price,old_price,image,images,description,stock,variants,badge&id=eq.${encodeURIComponent(productId)}&limit=1`,
        `select=id,name,category_key,sort_order,is_visible,is_soon,price,image,images,description,stock,variants,badge&id=eq.${encodeURIComponent(productId)}&limit=1`
      );

      if (!Array.isArray(existingRows) || existingRows.length === 0) {
        throw createHttpError(404, "Товар не найден");
      }

      const existingProduct = productRowToModel(existingRows[0]);
      const product = sanitizeProduct({ ...existingProduct, ...body, id: productId }, productId);

      try {
        await supabaseRequest("PATCH", "products", {
          query: `id=eq.${encodeURIComponent(productId)}`,
          body: productModelToRow(product, { includeId: false }),
          prefer: "return=representation"
        });
      } catch (error) {
        wrapDiscountSchemaError(error);
      }

      return getCatalog();
    },
    async deleteProduct(productId) {
      const rows = await supabaseRequest("DELETE", "products", {
        query: `id=eq.${encodeURIComponent(productId)}&select=id`,
        headers: {
          Prefer: "return=representation"
        }
      });

      if (!Array.isArray(rows) || rows.length === 0) {
        throw createHttpError(404, "Товар не найден");
      }

      return getCatalog();
    },
    async createBanner(body) {
      const banner = sanitizePromoBanner(body);
      if (!banner.title || !banner.image) {
        throw createHttpError(400, "У баннера должны быть title и image");
      }

      try {
        await insertRowWithNextId("promo_banners", (id) => bannerModelToRow({ ...banner, id }, { includeId: true }));
      } catch (error) {
        if (shouldUseBannerFallback(error)) {
          const banners = readJson(bannersPath, buildDefaultPromoBanners(loadCatalogFile().products));
          const nextId = banners.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
          banners.unshift(sanitizePromoBanner(body, nextId));
          writeJson(bannersPath, sanitizePromoBanners(banners));
          return sanitizePromoBanners(banners);
        }
        throw error;
      }

      return this.getBanners();
    },
    async updateBanner(bannerId, body) {
      try {
        const existingRows = await supabaseRequest("GET", "promo_banners", {
          query: `id=eq.${encodeURIComponent(bannerId)}&select=id,title,kicker,image,cta_label,secondary_label,sort_order,is_active,action_type,action_value,secondary_action_type,secondary_action_value&limit=1`
        });
        const existing = Array.isArray(existingRows) ? existingRows[0] : null;
        if (!existing) {
          throw createHttpError(404, "Баннер не найден");
        }
        const merged = sanitizePromoBanner({ ...bannerRowToModel(existing), ...body, id: bannerId }, bannerId);
        await supabaseRequest("PATCH", "promo_banners", {
          query: `id=eq.${encodeURIComponent(bannerId)}`,
          body: bannerModelToRow(merged, { includeId: false }),
          prefer: "return=representation"
        });
      } catch (error) {
        if (shouldUseBannerFallback(error)) {
          const banners = readJson(bannersPath, buildDefaultPromoBanners(loadCatalogFile().products));
          const index = banners.findIndex((item) => Number(item.id) === bannerId);
          if (index === -1) {
            throw createHttpError(404, "Баннер не найден");
          }
          banners[index] = sanitizePromoBanner({ ...banners[index], ...body, id: bannerId }, bannerId);
          writeJson(bannersPath, sanitizePromoBanners(banners));
          return sanitizePromoBanners(banners);
        }
        throw error;
      }

      return this.getBanners();
    },
    async deleteBanner(bannerId) {
      try {
        await supabaseRequest("DELETE", "promo_banners", {
          query: `id=eq.${encodeURIComponent(bannerId)}`
        });
      } catch (error) {
        if (shouldUseBannerFallback(error)) {
          const banners = readJson(bannersPath, buildDefaultPromoBanners(loadCatalogFile().products));
          const nextBanners = banners.filter((item) => Number(item.id) !== bannerId);
          if (nextBanners.length === banners.length) {
            throw createHttpError(404, "Баннер не найден");
          }
          writeJson(bannersPath, sanitizePromoBanners(nextBanners));
          return sanitizePromoBanners(nextBanners);
        }
        throw error;
      }

      return this.getBanners();
    }
  };
}

  return {
    createSupabaseStorageProvider,
    ensureSupabaseUploadBucket,
    uploadBinaryToSupabaseStorage
  };
}

module.exports = {
  buildSupabaseStorageModule
};
