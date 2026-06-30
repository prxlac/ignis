// Auth session store keyed by session-cookie value.
//
// In-memory, opaque tokens bound to a user id. Sessions expire after AUTH_SESSION_TTL_MS.
// The cookie is HttpOnly so the browser never exposes it to JS.

const crypto = require("crypto");

const COOKIE_NAME = "ignis-session";
const PREFIX_SEPARATOR = "__";

const TTL_MS =
  parseInt(process.env.AUTH_SESSION_TTL_MS, 10) ||
  30 * 24 * 60 * 60 * 1000; // 30 days

// sessionId -> { userId, username, role, lastActivity }
const sessions = new Map();

function newSessionId() {
  return crypto.randomBytes(24).toString("hex");
}

// accept only the format we issue.
const SESSION_ID_RE = /^[a-f0-9]{48}$/;

function isValidSessionId(id) {
  return typeof id === "string" && SESSION_ID_RE.test(id);
}

function parseCookies(req) {
  const header = req.headers.cookie;

  if (!header) {
    return {};
  }

  const out = {};

  for (const part of header.split(/;\s*/)) {
    const eq = part.indexOf("=");

    if (eq < 0) {
      continue;
    }

    out[part.slice(0, eq)] = decodeURIComponent(part.slice(eq + 1));
  }

  return out;
}

function isSecureRequest(req) {
  // HTTPS or localhost: the browser will accept the Secure flag.
  return (
    req.protocol === "https" ||
    req.hostname === "localhost" ||
    req.hostname === "127.0.0.1" ||
    req.hostname === "::1"
  );
}

function setSessionCookie(res, sessionId, req) {
  const maxAgeSeconds = Math.floor(TTL_MS / 1000);
  const secure = isSecureRequest(req) ? "; Secure" : "";

  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${sessionId}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${maxAgeSeconds}`,
  );
}

function clearSessionCookie(res, req) {
  const secure = isSecureRequest(req) ? "; Secure" : "";

  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=0`,
  );
}

function createSession(user, req, res) {
  const sessionId = newSessionId();

  sessions.set(sessionId, {
    userId: user.id,
    username: user.username,
    role: user.role,
    lastActivity: Date.now(),
  });

  setSessionCookie(res, sessionId, req);
  return sessionId;
}

function destroySession(req, res) {
  const cookies = parseCookies(req);
  const sessionId = cookies[COOKIE_NAME];

  if (sessionId && sessions.has(sessionId)) {
    sessions.delete(sessionId);
  }

  clearSessionCookie(res, req);
}

function getSessionFromRequest(req) {
  const cookies = parseCookies(req);
  const sessionId = cookies[COOKIE_NAME];

  if (!sessionId || !isValidSessionId(sessionId)) {
    return null;
  }

  const session = sessions.get(sessionId);

  if (!session) {
    return null;
  }

  session.lastActivity = Date.now();
  return session;
}

// User-visible vault names are namespaced on disk by owner id to keep users isolated.
// Disk layout: <vaultRoot>/<prefix><userId>__<userVaultName>
function prefixFor(userId) {
  return "u" + userId + PREFIX_SEPARATOR;
}

function isUserOwnedStorageName(storageName) {
  // u<uuid>__<name>
  return /^u[0-9a-f-]{36}__/.test(storageName);
}

function ownerUserIdFromStorageName(storageName) {
  const match = /^u([0-9a-f-]{36})__/.exec(storageName || "");

  return match ? match[1] : null;
}

// Periodic cleanup of expired sessions. Called on a timer from index.js.
function cleanupExpiredSessions() {
  const now = Date.now();

  for (const [id, session] of sessions) {
    if (now - session.lastActivity > TTL_MS) {
      sessions.delete(id);
    }
  }
}

module.exports = {
  COOKIE_NAME,
  PREFIX_SEPARATOR,
  TTL_MS,
  sessions,
  isValidSessionId,
  parseCookies,
  setSessionCookie,
  clearSessionCookie,
  createSession,
  destroySession,
  getSessionFromRequest,
  prefixFor,
  isUserOwnedStorageName,
  ownerUserIdFromStorageName,
  cleanupExpiredSessions,
};
