// Auth + user management API routes.
//
//   GET  /api/auth/status    -> { authenticated, needsSetup }
//   POST /api/auth/login     -> { username, password } => session cookie + { user }
//   POST /api/auth/logout    -> clears session
//   GET  /api/auth/me        -> current user (requires auth)
//   GET  /api/auth/users     -> list users (admin only)
//   POST /api/auth/users     -> create user (admin only)
//   DELETE /api/auth/users   -> delete user (admin only)

const express = require("express");

const users = require("../users");
const {
  createSession,
  destroySession,
  getSessionFromRequest,
} = require("./sessions");
const router = express.Router();

// Rate-limit login attempts per IP to slow down brute force.
// Simple in-memory window; resets after the window elapses.
const LOGIN_WINDOW_MS = 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const loginAttempts = new Map();

function loginRateCheck(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip) || { count: 0, firstAt: now };

  if (now - entry.firstAt > LOGIN_WINDOW_MS) {
    entry.count = 0;
    entry.firstAt = now;
  }

  entry.count += 1;
  loginAttempts.set(ip, entry);

  return entry.count <= LOGIN_MAX_ATTEMPTS;
}

function clientIp(req) {
  return (
    (req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.ip ||
    req.connection?.remoteAddress ||
    "unknown"
  );
}

// GET /api/auth/status
router.get("/status", (req, res) => {
  const session = getSessionFromRequest(req);

  res.json({
    authenticated: !!session,
    needsSetup: users.userCount() === 0,
    user: session
      ? { id: session.userId, username: session.username, role: session.role }
      : null,
  });
});

// POST /api/auth/login { username, password }
router.post("/login", async (req, res) => {
  const ip = clientIp(req);

  if (!loginRateCheck(ip)) {
    return res
      .status(429)
      .json({ error: "Too many login attempts. Try again in a minute." });
  }

  const username = req.body?.username;
  const password = req.body?.password;
  const needsSetup = users.userCount() === 0;

  // First-run setup: no users yet. Create an admin account from these credentials.
  if (needsSetup) {
    try {
      const user = await users.createUser(username, password, "admin");
      createSession(user, req, res);

      return res.json({
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
        },
        created: true,
      });
    } catch (e) {
      // createUser throws deliberate, safe validation messages; don't use sanitizeError.
      // leak-allow
      return res.status(400).json({ error: e.message });
    }
  }

  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required" });
  }

  const user = await users.authenticate(username, password);

  if (!user) {
    return res.status(401).json({ error: "Invalid username or password" });
  }

  createSession(user, req, res);

  res.json({
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
    },
  });
});

// POST /api/auth/logout
router.post("/logout", (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

// GET /api/auth/me (auth required)
router.get("/me", (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  res.json({ user: req.user });
});

// Admin-only guard for the user-management routes below.
function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin access required" });
  }

  next();
}

// GET /api/auth/users (admin only)
router.get("/users", requireAdmin, (req, res) => {
  res.json({ users: users.listUsers() });
});

// POST /api/auth/users { username, password, role } (admin only)
router.post("/users", requireAdmin, async (req, res) => {
  const { username, password, role } = req.body || {};

  try {
    const user = await users.createUser(username, password, role);
    res.json({
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
      },
    });
  } catch (e) {
    // createUser throws deliberate, safe validation messages; don't use sanitizeError.
    // leak-allow
    res.status(400).json({ error: e.message });
  }
});

// POST /api/auth/users/reset-password { username, password } (admin only)
router.post("/users/reset-password", requireAdmin, async (req, res) => {
  const { username, password } = req.body || {};

  try {
    const user = await users.setPassword(username, password);
    res.json({ user: { id: user.id, username: user.username, role: user.role } });
  } catch (e) {
    // setPassword throws deliberate, safe validation messages; don't use sanitizeError.
    // leak-allow
    res.status(400).json({ error: e.message });
  }
});

// DELETE /api/auth/users?username=<username> (admin only)
router.delete("/users", requireAdmin, async (req, res) => {
  const username = req.query.username;

  if (!username) {
    return res.status(400).json({ error: "username is required" });
  }

  const target = users.findUser(username);

  if (!target) {
    return res.status(404).json({ error: "User not found" });
  }

  // Prevent deleting yourself or the last admin.
  if (target.id === req.user.id) {
    return res.status(400).json({ error: "You cannot delete your own account" });
  }

  const adminCount = users
    .listUsers()
    .filter((u) => u.role === "admin").length;

  if (target.role === "admin" && adminCount <= 1) {
    return res
      .status(400)
      .json({ error: "Cannot delete the last admin account" });
  }

  // Remove the user record. Their vaults stay on disk; an admin can reassign
  // ownership via the permissions file if needed.
  if (users._deleteUser(target.username)) {
    return res.json({ ok: true });
  }

  return res.status(500).json({ error: "Failed to delete user" });
});

module.exports = router;
