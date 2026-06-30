const express = require("express");
const fs = require("fs");
const config = require("../config");
const path = require("path");
const bootstrapRoutes = require("./bootstrap");
const { sanitizeError } = require("@ignis/server-core");
const { isEnabled: authEnabled } = require("../auth");
const { makeStorageName } = require("../auth/vault-access");
const vaultPerms = require("../vault-permissions");

const router = express.Router();

// Vault names become directories under VAULT_ROOT; reject traversal, hidden, and reserved-device names.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function isValidVaultName(name) {
  if (typeof name !== "string" || name.length === 0 || name.length > 255) {
    return false;
  }

  if (/[/\\:*?"<>|]/.test(name)) {
    return false;
  }

  if (name.startsWith(".")) {
    return false;
  }

  return !WINDOWS_RESERVED.test(name);
}

// Resolve the on-disk name to use for a create/rename. In multi-user mode this
// namespaces the vault under the user's prefix; in demo mode req.body.name is
// already a storage name (demo prefix), and with no user it's used as-is.
function storageNameForCreate(req, userVaultName) {
  if (authEnabled() && req.user) {
    return makeStorageName(req.user.id, userVaultName);
  }

  return userVaultName;
}

// Enforce that the current user can modify the given storage-named vault.
function ensureCanWrite(req, res, storageName) {
  if (!authEnabled() || !req.user) {
    return true;
  }

  if (!vaultPerms.canWrite(storageName, req.user.id)) {
    res
      .status(403)
      .json({ error: "You do not have permission to modify this vault" });
    return false;
  }

  return true;
}

// GET /api/vault/list - returns all discovered vaults (re-scans on each call)
router.get("/list", (req, res) => {
  config.refreshVaults();

  const list = Object.entries(config.vaults).map(([id, vaultPath]) => ({
    id,
    name: id,
    path: vaultPath,
  }));

  res.json(list);
});

// GET /api/vault/info?vault=<id> - returns info for a specific vault
router.get("/info", async (req, res) => {
  const vaultId = req.query.vault || config.defaultVaultId;
  const vaultPath = config.getVaultPath(vaultId);

  if (!vaultPath) {
    return res.status(404).json({ error: "Vault not found", id: vaultId });
  }

  res.json({
    id: vaultId,
    name: vaultId,
    path: vaultPath,
    platform: process.platform,
    version: config.obsidianVersion,
  });
});

// POST /api/vault/create { name } - create a new vault in VAULT_ROOT
router.post("/create", async (req, res) => {
  const name = req.body?.name;

  if (!isValidVaultName(name)) {
    return res.status(400).json({ error: "Invalid vault name" });
  }

  const storageName = storageNameForCreate(req, name);
  const vaultPath = path.join(config.vaultRoot, storageName);

  try {
    await fs.promises.mkdir(vaultPath, { recursive: false });
    await fs.promises.mkdir(path.join(vaultPath, ".obsidian"), {
      recursive: false,
    });

    if (authEnabled() && req.user) {
      vaultPerms.registerVault(storageName, req.user.id);
    }

    config.refreshVaults();
    bootstrapRoutes.invalidateVault(storageName);

    res.json({ ok: true, id: storageName, path: vaultPath });
  } catch (e) {
    if (e.code === "EEXIST") {
      return res.status(409).json({ error: "Vault already exists" });
    }

    res.status(500).json(sanitizeError(e));
  }
});

// POST /api/vault/rename { vault, name } - rename a vault
router.post("/rename", async (req, res) => {
  const vaultId = req.body?.vault;
  const newName = req.body?.name;

  if (!isValidVaultName(newName)) {
    return res.status(400).json({ error: "Invalid vault name" });
  }

  const vaultPath = config.getVaultPath(vaultId);

  if (!vaultPath) {
    return res.status(404).json({ error: "Vault not found" });
  }

  if (!ensureCanWrite(req, res, vaultId)) {
    return;
  }

  // Only the owner may rename; shared users can't rename someone else's vault.
  if (authEnabled() && req.user && !vaultPerms.isOwner(vaultId, req.user.id)) {
    return res
      .status(403)
      .json({ error: "Only the owner can rename this vault" });
  }

  const newStorageName = storageNameForCreate(req, newName);
  const newPath = path.join(config.vaultRoot, newStorageName);

  try {
    await fs.promises.rename(vaultPath, newPath);

    if (authEnabled() && req.user) {
      vaultPerms.renameVault(vaultId, newStorageName);
    }

    config.refreshVaults();
    bootstrapRoutes.invalidateVault(vaultId);
    bootstrapRoutes.invalidateVault(newStorageName);

    res.json({ ok: true, id: newStorageName, path: newPath });
  } catch (e) {
    if (e.code === "ENOTEMPTY" || e.code === "EEXIST") {
      return res
        .status(409)
        .json({ error: "A vault with that name already exists" });
    }

    res.status(500).json(sanitizeError(e));
  }
});

// DELETE /api/vault/remove?vault=<id> - remove a vault from disk
router.delete("/remove", async (req, res) => {
  const vaultId = req.query.vault;
  const vaultPath = config.getVaultPath(vaultId);

  if (!vaultPath) {
    return res.status(404).json({ error: "Vault not found" });
  }

  if (!ensureCanWrite(req, res, vaultId)) {
    return;
  }

  // Only the owner may delete a vault; shared users must unshare, not delete.
  if (authEnabled() && req.user && !vaultPerms.isOwner(vaultId, req.user.id)) {
    return res
      .status(403)
      .json({ error: "Only the owner can delete this vault" });
  }

  try {
    await fs.promises.rm(vaultPath, { recursive: true });

    if (authEnabled() && req.user) {
      vaultPerms.unregisterVault(vaultId);
    }

    config.refreshVaults();
    bootstrapRoutes.invalidateVault(vaultId);

    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(sanitizeError(e));
  }
});

module.exports = router;
