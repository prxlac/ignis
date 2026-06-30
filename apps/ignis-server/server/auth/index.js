// Auth entrypoint for non-demo, multi-user mode.
//
// Mirrors the demo module's shape: setupAuth(app) mounts middleware before the
// API routes, protectApi guards them, and setupAuthPages handles the login page.
// WireAuthWebSocket is a no-op for now (auth doesn't translate WS events the way
// demo does; the watcher already scopes by vault path).

const config = require("../config");
const users = require("../users");
const { attachSession, protectApi, setupAuthPages } = require("./middleware");
const {
  inboundTranslator,
  outboundTranslator,
  userVisibleNameFor,
  resolveStorageNameForUser,
  makeStorageName,
} = require("./vault-access");
const vaultPerms = require("../vault-permissions");
const authRoutes = require("./routes");
const {
  cleanupExpiredSessions,
} = require("./sessions");

const AUTH_DISABLED = process.env.AUTH_DISABLED === "true";

function isEnabled() {
  return !config.demoMode && !AUTH_DISABLED;
}

function setupAuth(app) {
  if (!isEnabled()) {
    return;
  }

  console.log("[auth] Multi-user auth enabled");
  console.log(`[auth] Users on disk: ${users.userCount()}`);

  // Attach req.session / req.user for every request.
  app.use(attachSession);

  // Inbound/outbound vault name translation, scoped to the vault/api routes.
  // Run before the routes mount so they intercept first.
  app.use(
    ["/api/vault", "/api/fs", "/api/bootstrap"],
    inboundTranslator,
    outboundTranslator,
  );

  // Auth + user-management routes (public login/status plus guarded ones).
  app.use("/api/auth", authRoutes);

  // Guard all other /api/* routes (the public ones live under /api/auth and
  // /api/version, which protectApi allows through).
  protectApi(app);

  // Login page + entrypoint redirect.
  setupAuthPages(app);

  // Session expiry cleanup.
  const interval = setInterval(() => {
    cleanupExpiredSessions();
  }, 60 * 1000);

  if (interval.unref) {
    interval.unref();
  }
}

// Sharing API. Mounted at /api/share (not under /api/vault) so the inbound
// vault translator doesn't rewrite the user-visible vault name in the body
// before we see it.
function shareRoutes(express) {
  const router = express.Router();

  function requireUser(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    next();
  }

  router.use(requireUser);

  // GET /api/share/shared-with-me - list vaults shared with the current user
  router.get("/shared-with-me", (req, res) => {
    const userId = req.user.id;
    const out = [];

    for (const storageName of vaultPerms.vaultsForUser(userId)) {
      if (!vaultPerms.isSharedWith(storageName, userId)) {
        continue;
      }

      const path = config.getVaultPath(storageName);

      if (!path) {
        continue;
      }

      const name = userVisibleNameFor(userId, storageName);
      const ownerId = vaultPerms.getEntry(storageName)?.owner;
      const ownerRec = ownerId
        ? users.listUsers().find((u) => u.id === ownerId)
        : null;

      out.push({
        id: name,
        name,
        path,
        owner: ownerRec ? ownerRec.username : null,
        shared: true,
      });
    }

    res.json(out);
  });

  // POST /api/share/share { vault, username } - share one of my vaults with a user
  router.post("/share", (req, res) => {
    const ownerId = req.user.id;
    const userVaultName = req.body?.vault;
    const targetUsername = req.body?.username;

    if (!userVaultName || !targetUsername) {
      return res
        .status(400)
        .json({ error: "vault and username are required" });
    }

    const target = users.findUser(targetUsername);

    if (!target) {
      return res.status(404).json({ error: "User not found" });
    }

    const storageName = makeStorageName(ownerId, userVaultName);

    if (!vaultPerms.isOwner(storageName, ownerId)) {
      return res
        .status(403)
        .json({ error: "You can only share vaults you own" });
    }

    if (!config.getVaultPath(storageName)) {
      return res.status(404).json({ error: "Vault not found" });
    }

    // Don't share with yourself.
    if (target.id === ownerId) {
      return res.status(400).json({ error: "You already own this vault" });
    }

    vaultPerms.shareVault(storageName, target.id);

    res.json({
      ok: true,
      sharedWith: target.username,
      vault: userVaultName,
    });
  });

  // POST /api/share/unshare { vault, username }
  router.post("/unshare", (req, res) => {
    const ownerId = req.user.id;
    const userVaultName = req.body?.vault;
    const targetUsername = req.body?.username;

    if (!userVaultName || !targetUsername) {
      return res
        .status(400)
        .json({ error: "vault and username are required" });
    }

    const target = users.findUser(targetUsername);

    if (!target) {
      return res.status(404).json({ error: "User not found" });
    }

    const storageName = makeStorageName(ownerId, userVaultName);

    if (!vaultPerms.isOwner(storageName, ownerId)) {
      return res
        .status(403)
        .json({ error: "You can only unshare vaults you own" });
    }

    vaultPerms.unshareVault(storageName, target.id);

    res.json({ ok: true, unsharedFrom: target.username, vault: userVaultName });
  });

  // GET /api/share/sharers?vault=<name> - list who I've shared a vault with
  router.get("/sharers", (req, res) => {
    const ownerId = req.user.id;
    const userVaultName = req.query.vault;

    if (!userVaultName) {
      return res.status(400).json({ error: "vault is required" });
    }

    const storageName = makeStorageName(ownerId, userVaultName);

    if (!vaultPerms.isOwner(storageName, ownerId)) {
      return res
        .status(403)
        .json({ error: "You can only view sharers of vaults you own" });
    }

    const sharedIds = vaultPerms.sharedWith(storageName);
    const all = users.listUsers();
    const sharers = sharedIds
      .map((id) => all.find((u) => u.id === id))
      .filter(Boolean)
      .map((u) => ({ username: u.username, role: u.role }));

    res.json({ sharers });
  });

  return router;
}

module.exports = {
  setupAuth,
  shareRoutes,
  isEnabled,
  inboundTranslator,
  outboundTranslator,
  resolveStorageNameForUser,
};
