// Auth Express middleware for the non-demo, multi-user mode.
//
// Activated only when DEMO_MODE is false and AUTH_DISABLED is not "true".
// - requireAuth: blocks /api/* (except allowlisted public paths) and serves
//   the login page for unauthenticated HTML requests to /.
// - pageAuthHandler: redirects the SPA entrypoint to /login when there's no
//   valid session (or when no users exist yet, which triggers first-run setup).

const fs = require("fs");
const path = require("path");

const {
  COOKIE_NAME,
  getSessionFromRequest,
} = require("./sessions");
const users = require("../users");

const LOGIN_HTML_PATH = path.join(__dirname, "login.html");
const LOGIN_HTML = fs.readFileSync(LOGIN_HTML_PATH, "utf-8");

// Paths that remain reachable without auth.
const PUBLIC_PATHS = new Set([
  "/api/auth/status",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/version",
  "/login",
  "/favicon.png",
]);

function isPublicApiPath(p) {
  return PUBLIC_PATHS.has(p);
}

// Attach the resolved session + public user object to req for downstream routes.
function attachSession(req, res, next) {
  const session = getSessionFromRequest(req);

  if (session) {
    req.session = session;
    req.user = {
      id: session.userId,
      username: session.username,
      role: session.role,
    };
  }

  next();
}

// Block API calls when not authenticated. JSON for XHR/fetch, 401 redirect is
// handled client-side so the SPA can recover.
function requireAuth(req, res, next) {
  if (req.session) {
    return next();
  }

  if (req.path.startsWith("/api/")) {
    return res
      .status(401)
      .json({ error: "Not authenticated", authenticated: false });
  }

  // Non-API HTML request: send to login.
  return res.redirect(302, "/login");
}

// HTML entrypoint guard. Sends unauthenticated visitors to /login and lets
// /login through so the page can render the form / first-run setup.
function pageAuthHandler(req, res, next) {
  if (req.path !== "/" && req.path !== "/index.html") {
    return next();
  }

  const session = getSessionFromRequest(req);

  if (session) {
    return next();
  }

  return res.redirect(302, "/login");
}

function serveLoginPage(req, res) {
  const userCount = users.userCount();
  const needsSetup = userCount === 0;

  // Inject flags into the page without touching the file.
  let html = LOGIN_HTML;

  html = html.replace(
    "__NEEDS_SETUP__",
    needsSetup ? "true" : "false",
  );

  res.set("Content-Type", "text/html; charset=utf-8");
  res.set("Cache-Control", "no-cache");
  res.send(html);
}

// Express router mounting the page-level handlers.
// Mounted early in index.js, before the SPA catch-all.
function setupAuthPages(app) {
  app.get("/login", serveLoginPage);
  app.get(["/", "/index.html"], pageAuthHandler);
}

// Apply requireAuth to an Express app for a list of path prefixes,
// skipping the public paths.
function protectApi(app) {
  // A catch-all that runs for /api/* requests, letting public ones through.
  app.use("/api", (req, res, next) => {
    if (isPublicApiPath(req.baseUrl + req.path) || isPublicApiPath(req.path)) {
      return next();
    }

    return requireAuth(req, res, next);
  });
}

module.exports = {
  COOKIE_NAME,
  attachSession,
  requireAuth,
  pageAuthHandler,
  serveLoginPage,
  setupAuthPages,
  protectApi,
  LOGIN_HTML,
};
