const { createTelegramRouteHandler } = require("./routes/telegram");
const { createPublicRouteHandler } = require("./routes/public");
const { createOrdersRouteHandler } = require("./routes/orders");
const { createProfileRouteHandler } = require("./routes/profile");
const { createAdminRouteHandler } = require("./routes/admin");

function createApiHandler({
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
  adminAuthEnabled,
  adminAuth,
  getAuthToken,
  ensureAdmin,
  saveAdminUpload,
  supabaseEnabled,
  requirePersistentAdminStorage,
  telegramBotEnabled,
  telegramManagerNotificationsEnabled,
  telegramWebhookSecret,
  handleTelegramUpdate,
  notifyOrderCreated,
  notifyOrderStatusUpdate,
  runInBackground
}) {
  const routeHandlers = [
    createTelegramRouteHandler({
      sendJson,
      readBody,
      telegramBotEnabled,
      telegramWebhookSecret,
      handleTelegramUpdate
    }),
    createPublicRouteHandler({
      storage,
      sendJson,
      supabaseEnabled,
      requirePersistentAdminStorage,
      telegramBotEnabled,
      telegramManagerNotificationsEnabled
    }),
    createOrdersRouteHandler({
      storage,
      sendJson,
      readBody,
      validateOrderPayload,
      notifyOrderCreated,
      getVerifiedTelegramUser,
      resolveClientIp,
      rateLimiters,
      runInBackground
    }),
    createProfileRouteHandler({
      storage,
      sendJson,
      readBody,
      sanitizeCustomerProfile,
      validateCustomerProfile,
      getVerifiedTelegramUser,
      resolveClientIp,
      rateLimiters
    }),
    createAdminRouteHandler({
      storage,
      sendJson,
      readBody,
      normalizeString,
      sanitizeLongText,
      adminAuthEnabled,
      adminAuth,
      getAuthToken,
      resolveClientIp,
      ensureAdmin,
      saveAdminUpload,
      requirePersistentAdminStorage,
      notifyOrderStatusUpdate
    })
  ];

  return async function handleApi(req, res, url) {
    for (const routeHandler of routeHandlers) {
      const handled = await routeHandler(req, res, url);
      if (handled) {
        return true;
      }
    }

    return false;
  };
}

module.exports = {
  createApiHandler
};
