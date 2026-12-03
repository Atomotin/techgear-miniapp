// Vercel entry point: every /api/* request is routed here (see vercel.json)
// and handled by the same code that `npm start` runs as a long-lived server.
const { handleServerlessRequest } = require("../server");

module.exports = handleServerlessRequest;
