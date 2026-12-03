const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const vm = require("vm");
const { createHttpHelpers } = require("./src/server/http");
const { createStaticHandler } = require("./src/server/static");
const { createTelegramService } = require("./src/server/telegram");
const { createTelegramAuth } = require("./src/server/telegram-auth");
const { createRateLimiter, getClientIp } = require("./src/server/rate-limit");
const { createAdminAuth } = require("./src/server/admin-auth");
const { createUploadService } = require("./src/server/uploads");
const { createApiHandler } = require("./src/server/api");
const { createStorageRuntime } = require("./src/server/storage");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const DATA_DIR = path.join(ROOT_DIR, "data");
const IMAGE_UPLOAD_DIR = path.join(PUBLIC_DIR, "images.img");
const CATALOG_PATH = path.join(DATA_DIR, "catalog.json");
const ORDERS_PATH = path.join(DATA_DIR, "orders.json");
const CUSTOMERS_PATH = path.join(DATA_DIR, "customers.json");
const BANNERS_PATH = path.join(DATA_DIR, "banners.json");
const SETTINGS_PATH = path.join(DATA_DIR, "settings.json");
const LEGACY_CATALOG_PATH = path.join(ROOT_DIR, "card-tovary.js");

const adminAuth = createAdminAuth({
  password: process.env.ADMIN_PASSWORD,
  secret: process.env.ADMIN_SECRET,
  tokenTtlMs: 1000 * 60 * 60 * 12
});
const ADMIN_AUTH_ENABLED = adminAuth.enabled;

const SUPABASE_URL = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
const SUPABASE_SERVICE_ROLE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const SUPABASE_ENABLED = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
const SUPABASE_REST_URL = SUPABASE_ENABLED ? `${SUPABASE_URL}/rest/v1` : "";
const SUPABASE_STORAGE_URL = SUPABASE_ENABLED ? `${SUPABASE_URL}/storage/v1` : "";
const SUPABASE_UPLOAD_BUCKET = normalizeString(process.env.SUPABASE_STORAGE_BUCKET || "techgear-assets") || "techgear-assets";
const PUBLIC_BASE_URL = String(process.env.PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
const RAILWAY_DEPLOYMENT = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_SERVICE_ID);
// Vercel runs server.js as a serverless function (api/index.js) instead of a
// long-lived process: see handleServerlessRequest at the bottom.
const VERCEL_DEPLOYMENT = Boolean(process.env.VERCEL);
const TRUST_PROXY = parseBooleanEnv(process.env.TRUST_PROXY, RAILWAY_DEPLOYMENT || VERCEL_DEPLOYMENT);
const REQUIRE_PERSISTENT_ADMIN_STORAGE = parseBooleanEnv(
  process.env.REQUIRE_PERSISTENT_ADMIN_STORAGE,
  RAILWAY_DEPLOYMENT || VERCEL_DEPLOYMENT || process.env.NODE_ENV === "production"
);
const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
const CONFIGURED_TELEGRAM_WEBHOOK_SECRET = String(process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
// The webhook always requires a secret. If none is configured, generate one
// per start: configureTelegramBot registers it with Telegram via setWebhook.
// Telegram only allows A-Z, a-z, 0-9, _ and - (1-256 chars).
const TELEGRAM_WEBHOOK_SECRET = /^[A-Za-z0-9_-]{1,256}$/.test(CONFIGURED_TELEGRAM_WEBHOOK_SECRET)
  ? CONFIGURED_TELEGRAM_WEBHOOK_SECRET
  : crypto.randomBytes(32).toString("hex");
const TELEGRAM_CHANNEL_URL = normalizeTelegramUrl(process.env.TELEGRAM_CHANNEL_URL || "https://t.me/techgear_uz");
const TELEGRAM_MANAGER_URL = normalizeTelegramUrl(process.env.TELEGRAM_MANAGER_URL || "https://t.me/atomotin");
const TELEGRAM_MANAGER_CHAT_IDS = normalizeChatIdList(
  process.env.TELEGRAM_MANAGER_CHAT_IDS || process.env.TELEGRAM_MANAGER_CHAT_ID || ""
);
const TELEGRAM_LOGO_URL = normalizeTelegramUrl(process.env.TELEGRAM_LOGO_URL || "");
const TELEGRAM_BOT_NAME = normalizeString(process.env.TELEGRAM_BOT_NAME || "TechGear Store");
const TELEGRAM_BOT_ENABLED = Boolean(TELEGRAM_BOT_TOKEN && PUBLIC_BASE_URL);
const TELEGRAM_MANAGER_NOTIFICATIONS_ENABLED = Boolean(TELEGRAM_BOT_ENABLED && TELEGRAM_MANAGER_CHAT_IDS.length);
const TELEGRAM_API_BASE = TELEGRAM_BOT_ENABLED ? `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}` : "";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

const UPLOAD_EXTENSIONS = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  // SVG is not accepted: it can contain scripts that would run on this origin.
  ["audio/mpeg", ".mp3"],
  ["audio/mp3", ".mp3"],
  ["audio/x-mpeg-3", ".mp3"],
  ["audio/mpeg3", ".mp3"]
]);

const DEFAULT_MUSIC_TRACKS = [];

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

const { sendJson, sendText, readBinaryBody, readBody } = createHttpHelpers({ createHttpError });

function normalizeTelegramUrl(value) {
  const normalized = String(value || "").trim();
  return normalized.startsWith("https://") ? normalized : "";
}

function normalizeString(value) {
  return String(value ?? "").trim();
}

function normalizeChatIdList(value) {
  const source = Array.isArray(value)
    ? value
    : String(value || "").split(/\r?\n|,/);

  return [...new Set(
    source
      .map((item) => String(item || "").trim())
      .filter(Boolean)
  )];
}

function parseBooleanEnv(value, fallback = false) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (!normalized) return fallback;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

const telegramService = createTelegramService({
  normalizeString,
  telegramApiBase: TELEGRAM_API_BASE,
  publicBaseUrl: PUBLIC_BASE_URL,
  telegramBotEnabled: TELEGRAM_BOT_ENABLED,
  telegramBotName: TELEGRAM_BOT_NAME,
  telegramChannelUrl: TELEGRAM_CHANNEL_URL,
  telegramManagerUrl: TELEGRAM_MANAGER_URL,
  telegramManagerChatIds: TELEGRAM_MANAGER_CHAT_IDS,
  telegramLogoUrl: TELEGRAM_LOGO_URL
});

function limitString(value, maxLength) {
  return normalizeString(value).slice(0, maxLength);
}

function stripEmoji(value) {
  return normalizeString(value).replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, "");
}

function sanitizePersonName(value) {
  return stripEmoji(value)
    .replace(/[0-9]/g, "")
    .replace(/[^\p{L}\s'-]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 100);
}

function sanitizeTelegramUsername(value) {
  return stripEmoji(value)
    .replace(/\s+/g, "")
    .replace(/[^A-Za-z0-9_@]/g, "")
    .slice(0, 50);
}

function sanitizeLongText(value, maxLength) {
  return stripEmoji(value)
    .replace(/\s{3,}/g, "  ")
    .trim()
    .slice(0, maxLength);
}

function sanitizeTrackList(value) {
  const source = Array.isArray(value) ? value : (typeof value === "string" ? value.split(/\r?\n|,/) : []);
  return [...new Set(
    source
      .map((item) => normalizeString(item))
      .filter(Boolean)
  )].slice(0, 8);
}

function sanitizeMusicSettings(payload = {}) {
  const tracks = sanitizeTrackList(payload?.tracks);
  const parsedVolume = Number(payload?.volume);
  const volume = Number.isFinite(parsedVolume)
    ? Math.min(1, Math.max(0, parsedVolume))
    : 1;
  const enabled = payload?.enabled !== false && tracks.length > 0;

  return {
    enabled,
    tracks,
    volume
  };
}

function buildDefaultAppSettings() {
  return {
    music: sanitizeMusicSettings({
      enabled: false,
      tracks: DEFAULT_MUSIC_TRACKS,
      volume: 1
    })
  };
}

function sanitizeAppSettings(settings = {}) {
  return {
    music: sanitizeMusicSettings(settings?.music || {})
  };
}

function normalizeArray(value) {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeString(item)).filter(Boolean);
  }

  if (typeof value === "string") {
    return value.split(/\r?\n|,/).map((item) => item.trim()).filter(Boolean);
  }

  return [];
}

function sanitizeCategories(categories) {
  const normalized = categories
    .map((category) => ({
      key: normalizeString(category?.key),
      label: normalizeString(category?.label)
    }))
    .filter((category) => category.key && category.label);

  if (!normalized.some((category) => category.key === "all")) {
    normalized.unshift({ key: "all", label: "Все" });
  }

  return normalized;
}

function sanitizeProduct(product, fallbackId) {
  const explicitImages = Array.isArray(product?.images) ? product.images : [];
  const normalizedImages = [...new Set([...explicitImages, product?.image].map((item) => normalizeString(item)).filter(Boolean))];
  const parsedId = Number(product?.id);
  const resolvedId = Number.isFinite(parsedId) && parsedId > 0
    ? parsedId
    : (Number.isFinite(Number(fallbackId)) && Number(fallbackId) > 0 ? Number(fallbackId) : null);
  const parsedSortOrder = Number(product?.sortOrder);
  const parsedPrice = Number(product?.price) || 0;
  const parsedOldPrice = Number(product?.oldPrice) || 0;
  const normalizedOldPrice = parsedOldPrice > parsedPrice ? parsedOldPrice : 0;

  return {
    id: resolvedId,
    name: normalizeString(product?.name),
    category: normalizeString(product?.category),
    sortOrder: Number.isFinite(parsedSortOrder) ? parsedSortOrder : (resolvedId || 1),
    isVisible: product?.isVisible !== false,
    isSoon: Boolean(product?.isSoon),
    price: parsedPrice,
    oldPrice: normalizedOldPrice,
    image: normalizedImages[0] || "",
    images: normalizedImages,
    desc: normalizeString(product?.desc),
    stock: normalizeString(product?.stock),
    variants: normalizeArray(product?.variants),
    badge: ["new", "hot"].includes(normalizeString(product?.badge)) ? normalizeString(product?.badge) : ""
  };
}

function sanitizeProducts(products) {
  return products
    .map((product, index) => sanitizeProduct(product, index + 1))
    .filter((product) => product.name && product.category)
    .map((product, index) => ({
      ...product,
      id: product.id || index + 1
    }));
}

function buildEmptyCatalog() {
  return {
    categories: [{ key: "all", label: "\u0412\u0441\u0435" }],
    products: [],
    updatedAt: new Date().toISOString()
  };
}

function normalizeCatalogPayload(catalog = {}, fallback = buildEmptyCatalog()) {
  return {
    categories: sanitizeCategories(Array.isArray(catalog.categories) ? catalog.categories : fallback.categories),
    products: sanitizeProducts(Array.isArray(catalog.products) ? catalog.products : fallback.products),
    updatedAt: catalog.updatedAt || new Date().toISOString()
  };
}

function loadCatalogFile() {
  const fallback = buildEmptyCatalog();

  if (!fs.existsSync(CATALOG_PATH)) {
    return fallback;
  }

  try {
    const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
    return normalizeCatalogPayload(catalog, fallback);
  } catch (error) {
    console.warn("Failed to read data/catalog.json, fallback to empty catalog:", error.message);
    return fallback;
  }
}

function loadLegacyCatalog() {
  const fallback = buildEmptyCatalog();

  if (!fs.existsSync(LEGACY_CATALOG_PATH)) {
    return fallback;
  }

  const source = fs.readFileSync(LEGACY_CATALOG_PATH, "utf8");
  const sandbox = { window: {} };

  try {
    vm.runInNewContext(source, sandbox, { filename: "card-tovary.js" });
  } catch (error) {
    console.error("Failed to seed catalog from card-tovary.js:", error);
    return fallback;
  }

  return normalizeCatalogPayload({
    categories: Array.isArray(sandbox.window.TECHGEAR_CATEGORIES) ? sandbox.window.TECHGEAR_CATEGORIES : fallback.categories,
    products: Array.isArray(sandbox.window.TECHGEAR_PRODUCTS) ? sandbox.window.TECHGEAR_PRODUCTS : fallback.products
  }, fallback);
}

function formatOrderAmount(value) {
  return `${new Intl.NumberFormat("ru-RU").format(Number(value) || 0)} сум`;
}

function parseOrderCoordinates(location) {
  const match = String(location || "").trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;

  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  return { lat, lon };
}

function buildOrderMapLink(location) {
  const coords = parseOrderCoordinates(location);
  if (!coords) return "";
  return `https://yandex.uz/maps/?pt=${encodeURIComponent(coords.lon)},${encodeURIComponent(coords.lat)}&z=16&l=map`;
}

function buildOrderRawText({ customer = {}, items = [], total = 0, telegram = {} }) {
  const telegramId = normalizeString(telegram?.id);
  const telegramUsername = sanitizeTelegramUsername(telegram?.username).replace(/^@/, "");
  const customerUsername = normalizeString(customer?.username) || (telegramUsername ? `@${telegramUsername}` : "");
  const location = normalizeString(customer?.location);
  const yandexMapsLink = buildOrderMapLink(location);
  const itemLines = (Array.isArray(items) ? items : []).map((item) => {
    const itemTotal = (Number(item?.price) || 0) * (Number(item?.qty) || 0);
    const variant = normalizeString(item?.variant);
    return `• ${normalizeString(item?.name) || "Товар"} x${Number(item?.qty) || 0}${variant ? ` (${variant})` : ""} — ${formatOrderAmount(itemTotal)}`;
  });

  const lines = [
    "Новый заказ TechGear",
    "",
    `Имя: ${normalizeString(customer?.name) || "Не указано"}`,
    `Телефон: ${normalizeString(customer?.phone) || "Не указан"}`,
    `Telegram username: ${customerUsername || "Не указан"}`,
    `Способ связи: ${normalizeString(customer?.contactMethod) || "Не указан"}`,
    `Когда удобно: ${normalizeString(customer?.deliveryTime) || "Не указано"}`,
    `Адрес / ориентир: ${normalizeString(customer?.delivery) || "Не указан"}`,
    `Комментарий: ${normalizeString(customer?.comment) || "Нет"}`,
    `Локация: ${location || "Не указана"}`,
    telegramId ? `Telegram ID: ${telegramId}` : "",
    telegramUsername ? `Telegram профиль: @${telegramUsername}` : "",
    yandexMapsLink ? `Yandex Maps: ${yandexMapsLink}` : "",
    "",
    "Товары:",
    ...itemLines,
    "",
    `Итого: ${formatOrderAmount(total)}`
  ];

  return lines.filter(Boolean).join("\n");
}

// Order IDs stay timestamp-like (shown to customers as #id) but are
// strictly increasing within the process, so two orders in the same
// millisecond can no longer get the same ID.
let lastOrderId = 0;
function generateOrderId(minId = 0) {
  const id = Math.max(Date.now(), lastOrderId + 1, Number(minId) || 0);
  lastOrderId = id;
  return id;
}

function buildOrderRecord(payload, req, { minId = 0 } = {}) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  const customer = {
    name: sanitizePersonName(payload.name),
    phone: limitString(payload.phone, 32),
    username: sanitizeTelegramUsername(payload.username),
    contactMethod: limitString(payload.contactMethod, 32),
    deliveryTime: limitString(payload.deliveryTime, 32),
    delivery: sanitizeLongText(payload.delivery, 300),
    comment: sanitizeLongText(payload.comment, 500),
    location: sanitizeLongText(payload.location, 300)
  };
  const normalizedItems = items.slice(0, 24).map((item) => ({
    id: Number(item.id) || 0,
    name: limitString(item.name, 200),
    qty: Number(item.qty) || 0,
    variant: limitString(item.variant, 160),
    price: Number(item.price) || 0
  }));
  const total = Number(payload.total) || 0;
  const telegram = payload.telegram || {};

  return {
    id: generateOrderId(minId),
    status: "new",
    createdAt: new Date().toISOString(),
    source: "miniapp",
    customer,
    items: normalizedItems,
    total,
    rawText: buildOrderRawText({ customer, items: normalizedItems, total, telegram }),
    telegram,
    requestMeta: {
      userAgent: req.headers["user-agent"] || "",
      ip: getClientIp(req, { trustProxy: TRUST_PROXY })
    }
  };
}

function buildCustomerKey(payload = {}) {
  const telegramId = normalizeString(payload.telegramId || payload.telegram?.id);
  const phone = normalizeString(payload.phone);
  const username = normalizeString(payload.username).replace(/^@/, "");
  const name = normalizeString(payload.name).toLowerCase();
  const delivery = normalizeString(payload.delivery).toLowerCase();

  if (telegramId) return `tg:${telegramId}`;
  if (phone) return `phone:${phone.replace(/[^\d+]/g, "")}`;
  if (username) return `user:${username.toLowerCase()}`;
  if (name || delivery) return `fallback:${name}|${delivery}`;
  return "";
}

function sanitizeCustomerProfile(payload = {}) {
  return {
    key: buildCustomerKey(payload),
    telegramId: normalizeString(payload.telegramId || payload.telegram?.id),
    name: sanitizePersonName(payload.name),
    phone: limitString(payload.phone, 32),
    username: sanitizeTelegramUsername(payload.username),
    delivery: sanitizeLongText(payload.delivery, 300),
    comment: sanitizeLongText(payload.comment, 500),
    createdAt: payload.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function sanitizePromoBanner(payload = {}, fallbackId) {
  const explicitId = Number(payload?.id);
  const id = Number.isFinite(explicitId) && explicitId > 0
    ? explicitId
    : (Number.isFinite(Number(fallbackId)) && Number(fallbackId) > 0 ? Number(fallbackId) : null);
  const sortOrder = Number(payload?.sortOrder);
  const actionType = normalizeString(payload?.actionType || "reset").toLowerCase();
  const secondaryActionType = normalizeString(payload?.secondaryActionType || "").toLowerCase();
  const allowedActionTypes = ["reset", "category", "product", "link"];
  const image = normalizeString(payload?.image);

  return {
    id,
    title: normalizeString(payload?.title),
    kicker: normalizeString(payload?.kicker),
    image,
    cta: normalizeString(payload?.cta || payload?.ctaLabel),
    secondary: normalizeString(payload?.secondary || payload?.secondaryLabel),
    sortOrder: Number.isFinite(sortOrder) ? sortOrder : (id || 1),
    isActive: payload?.isActive !== false,
    ...(() => {
      const primary = sanitizeBannerAction(allowedActionTypes.includes(actionType) ? actionType : "reset", payload?.actionValue);
      const secondary = secondaryActionType && allowedActionTypes.includes(secondaryActionType)
        ? sanitizeBannerAction(secondaryActionType, payload?.secondaryActionValue)
        : { type: "", value: normalizeString(payload?.secondaryActionValue) };
      return {
        actionType: primary.type,
        actionValue: primary.value,
        secondaryActionType: secondary.type,
        secondaryActionValue: secondary.value
      };
    })(),
  };
}

// Banner links may only point to https:// pages (no javascript:, data: etc.).
function sanitizeBannerLink(value) {
  const raw = normalizeString(value);
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.toString() : "";
  } catch (error) {
    return "";
  }
}

function sanitizeBannerAction(type, value) {
  if (type === "link") {
    const href = sanitizeBannerLink(value);
    return href ? { type, value: href } : { type: "reset", value: "" };
  }
  return { type, value: normalizeString(value) };
}

function sanitizePromoBanners(banners) {
  return (Array.isArray(banners) ? banners : [])
    .map((banner, index) => sanitizePromoBanner(banner, index + 1))
    .filter((banner) => banner.title && banner.image)
    .map((banner, index) => ({
      ...banner,
      id: banner.id || index + 1,
      sortOrder: Number.isFinite(Number(banner.sortOrder)) ? Number(banner.sortOrder) : index + 1,
    }))
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || (a.id || 0) - (b.id || 0));
}

function buildDefaultPromoBanners(products = []) {
  // Promo banners are managed explicitly from the admin panel.
  return [];
}

function validateCustomerProfile(payload) {
  const profile = sanitizeCustomerProfile(payload);
  if (!profile.key) return "Нужен хотя бы telegramId, телефон, username или имя";
  if (!profile.name) return "Введите имя";
  if (!/^[\p{L}\s'-]+$/u.test(profile.name)) return "В имени нельзя цифры и эмодзи";
  if (!profile.phone && !profile.username && !profile.telegramId) {
    return "Нужен хотя бы один контакт: телефон, username или Telegram";
  }
  return "";
}

function validateOrderPayload(payload) {
  const name = sanitizePersonName(payload.name);
  const username = sanitizeTelegramUsername(payload.username);
  const delivery = sanitizeLongText(payload.delivery, 300);
  const location = sanitizeLongText(payload.location, 300);
  const comment = sanitizeLongText(payload.comment, 500);
  if (!name) return "Введите имя";
  if (!/^[\p{L}\s'-]+$/u.test(name)) return "В имени нельзя цифры и эмодзи";
  if (!normalizeString(payload.phone)) return "Введите телефон";
  if (!delivery && !location) return "Выберите точку на карте или укажите адрес";
  if (username.length > 50) return "Username слишком длинный";
  if (comment.length > 500) return "Комментарий слишком длинный";
  if (!Array.isArray(payload.items) || payload.items.length === 0) return "Добавьте товары";
  return "";
}

const storageRuntime = createStorageRuntime({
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
  loadLegacyCatalog,
  dataDir: DATA_DIR,
  catalogPath: CATALOG_PATH,
  ordersPath: ORDERS_PATH,
  customersPath: CUSTOMERS_PATH,
  bannersPath: BANNERS_PATH,
  settingsPath: SETTINGS_PATH,
  supabaseEnabled: SUPABASE_ENABLED,
  supabaseRestUrl: SUPABASE_REST_URL,
  supabaseStorageUrl: SUPABASE_STORAGE_URL,
  supabaseServiceRoleKey: SUPABASE_SERVICE_ROLE_KEY,
  supabaseUploadBucket: SUPABASE_UPLOAD_BUCKET,
  uploadExtensions: UPLOAD_EXTENSIONS
});

const { storage, ensureDataFiles, uploadBinaryToSupabaseStorage } = storageRuntime;

const saveAdminUpload = createUploadService({
  normalizeString,
  uploadExtensions: UPLOAD_EXTENSIONS,
  readBinaryBody,
  createHttpError,
  imageUploadDir: IMAGE_UPLOAD_DIR,
  supabaseEnabled: SUPABASE_ENABLED,
  requirePersistentStorage: REQUIRE_PERSISTENT_ADMIN_STORAGE,
  uploadBinaryToSupabaseStorage
});

function verifyToken(token) {
  return adminAuth.verifyToken(token);
}

function getAuthToken(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return "";
  return header.slice("Bearer ".length).trim();
}

function ensureAdmin(req, res) {
  if (!ADMIN_AUTH_ENABLED) {
    sendJson(res, 503, { error: "Admin login is disabled until ADMIN_PASSWORD is configured" });
    return false;
  }

  if (verifyToken(getAuthToken(req))) return true;
  sendJson(res, 401, { error: "Unauthorized" });
  return false;
}

const getVerifiedTelegramUser = createTelegramAuth({ botToken: TELEGRAM_BOT_TOKEN });
const resolveClientIp = (req) => getClientIp(req, { trustProxy: TRUST_PROXY });
const rateLimiters = {
  // Orders: per client IP and per verified Telegram user.
  ordersPerIp: createRateLimiter({ windowMs: 10 * 60 * 1000, max: 5 }),
  ordersPerIpDaily: createRateLimiter({ windowMs: 24 * 60 * 60 * 1000, max: 30 }),
  ordersPerTelegramUser: createRateLimiter({ windowMs: 10 * 60 * 1000, max: 5 }),
  profileWrites: createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 })
};

const handleApi = createApiHandler({
  storage,
  getVerifiedTelegramUser,
  resolveClientIp,
  rateLimiters,
  sendJson,
  readBody,
  normalizeString,
  sanitizeLongText,
  sanitizeCustomerProfile,
  validateCustomerProfile,
  validateOrderPayload,
  adminAuthEnabled: ADMIN_AUTH_ENABLED,
  adminAuth,
  getAuthToken,
  ensureAdmin,
  saveAdminUpload,
  supabaseEnabled: SUPABASE_ENABLED,
  requirePersistentAdminStorage: REQUIRE_PERSISTENT_ADMIN_STORAGE,
  telegramBotEnabled: TELEGRAM_BOT_ENABLED,
  telegramManagerNotificationsEnabled: TELEGRAM_MANAGER_NOTIFICATIONS_ENABLED,
  telegramWebhookSecret: TELEGRAM_WEBHOOK_SECRET,
  handleTelegramUpdate: telegramService.handleTelegramUpdate,
  notifyOrderCreated: telegramService.notifyOrderCreated,
  notifyOrderStatusUpdate: telegramService.notifyOrderStatusUpdate,
  runInBackground
});

const { serveStatic } = createStaticHandler({
  rootDir: ROOT_DIR,
  publicDir: PUBLIC_DIR,
  mimeTypes: MIME_TYPES,
  sendText
});

async function requestListener(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  try {
    const handled = await handleApi(req, res, url);
    if (handled) return;
    serveStatic(res, url);
  } catch (error) {
    if (error?.statusCode && error.expose === false) {
      console.error("Storage error:", error.message);
      sendJson(res, error.statusCode >= 500 ? 502 : error.statusCode, { error: "Ошибка хранилища данных. Попробуйте позже." });
      return;
    }

    if (error?.statusCode) {
      sendJson(res, error.statusCode, { error: error.message });
      return;
    }

    console.error(error);
    sendJson(res, 500, { error: "Internal server error" });
  }
}

const WEBHOOK_SECRET_IS_CONFIGURED = TELEGRAM_WEBHOOK_SECRET === CONFIGURED_TELEGRAM_WEBHOOK_SECRET;

function configureTelegramBot() {
  if (CONFIGURED_TELEGRAM_WEBHOOK_SECRET && !WEBHOOK_SECRET_IS_CONFIGURED) {
    console.warn("TELEGRAM_WEBHOOK_SECRET contains characters Telegram does not allow; using a generated secret instead");
  }
  // Serverless instances run side by side: a secret generated per instance
  // would reject updates signed with another instance's secret.
  if (VERCEL_DEPLOYMENT && TELEGRAM_BOT_ENABLED && !WEBHOOK_SECRET_IS_CONFIGURED) {
    console.error("TELEGRAM_WEBHOOK_SECRET must be set on Vercel (A-Z, a-z, 0-9, _ and -); the webhook is not registered");
    return Promise.resolve();
  }
  return telegramService.configureTelegramBot({ telegramWebhookSecret: TELEGRAM_WEBHOOK_SECRET })
    .catch((error) => console.error("Failed to configure Telegram bot:", error));
}

// Keeps a serverless function alive until a background promise settles.
// Vercel exposes waitUntil through this request context (the same one
// @vercel/functions reads); elsewhere the process lives on anyway.
function runInBackground(promise) {
  const context = globalThis[Symbol.for("@vercel/request-context")]?.get?.();
  if (typeof context?.waitUntil === "function") {
    context.waitUntil(Promise.resolve(promise).catch(() => {}));
  }
}

let serverlessReady = null;

async function handleServerlessRequest(req, res) {
  // Without Supabase there is nowhere to keep data on Vercel (read-only disk).
  // Answer 404 like a static site, so the storefront falls back to demo mode.
  if (!SUPABASE_ENABLED) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  if (!serverlessReady) {
    serverlessReady = storage.init().catch((error) => {
      serverlessReady = null;
      throw error;
    });
    // Once per cold start; setWebhook with the same URL and secret is harmless.
    runInBackground(configureTelegramBot());
  }

  try {
    await serverlessReady;
  } catch (error) {
    console.error("Failed to initialize storage:", error);
    sendJson(res, 502, { error: "Ошибка хранилища данных. Попробуйте позже." });
    return;
  }

  await requestListener(req, res);
}

async function main() {
  ensureDataFiles();
  await storage.init();
  http.createServer(requestListener).listen(PORT, HOST, () => {
    // Configure the bot after listening, so a slow Telegram API cannot
    // delay startup or fail the deploy health check.
    configureTelegramBot();
    console.log(`TechGear server running at http://localhost:${PORT}`);
    console.log(`Admin panel: http://localhost:${PORT}/admin`);
    console.log(`Storage mode: ${storage.mode}`);
    adminAuth.logStartupWarnings();
  });
}

if (require.main === module) {
  main().catch((error) => {
    console.error("Failed to start server:", error);
    process.exit(1);
  });
}

module.exports = { handleServerlessRequest };
