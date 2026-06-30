// Per-user vault isolation + sharing middleware (non-demo, multi-user mode).
//
// On disk, a user's vaults are stored as "u<userId>__<userVaultName>".
// Shared vaults keep the OWNER's storage name on disk; the user sees them
// by the user-visible name chosen by the owner.
//
// This module translates between user-visible vault names (what the client
// sees in /api/vault/list, ?vault=, request bodies) and storage names
// (what the vault/fs/bootstrap routes operate on), and enforces that a
// user can only reach vaults they own or that were shared with them.

const config = require("../config");
const {
  prefixFor,
  isUserOwnedStorageName,
} = require("./sessions");
const vaultPerms = require("../vault-permissions");

// Build the storage name for one of the current user's own vaults.
function makeStorageName(userId, userVaultName) {
  return prefixFor(userId) + userVaultName;
}

// Resolve a user-visible vault name to a storage name the current user can access.
// Returns null if the user can't see it.
function resolveStorageNameForUser(userId, userVaultName) {
  // 1. One of the user's own vaults.
  const ownStorage = makeStorageName(userId, userVaultName);

  if (config.getVaultPath(ownStorage) && vaultPerms.isOwner(ownStorage, userId)) {
    return ownStorage;
  }

  // 2. A vault shared with this user, where the user-visible name matches.
  //    Shared vaults are keyed by owner storage name on disk; we search the
  //    user's accessible vaults for a matching user-visible name.
  for (const storageName of vaultPerms.vaultsForUser(userId)) {
    if (vaultPerms.isSharedWith(storageName, userId)) {
      const vname = userVisibleNameForShared(storageName, userId);

      if (vname === userVaultName && config.getVaultPath(storageName)) {
        return storageName;
      }
    }
  }

  return null;
}

// The user-visible name of a vault for a given user.
// Own vault: strip the user's storage prefix.
// Shared vault: use the original (owner-chosen) name, which is the part after
// the owner's prefix. We keep shared vaults visible by their original name;
// collisions with the user's own vault names are disambiguated client-side.
function userVisibleNameFor(userId, storageName) {
  if (!storageName) {
    return null;
  }

  if (vaultPerms.isOwner(storageName, userId)) {
    const prefix = prefixFor(userId);
    return storageName.startsWith(prefix)
      ? storageName.slice(prefix.length)
      : storageName;
  }

  // Shared: original owner name.
  const ownerPrefix = /^u[0-9a-f-]{36}__/;
  return storageName.replace(ownerPrefix, "");
}

// Shared vault: the visible name is the owner's original name.
function userVisibleNameForShared(storageName, _userId) {
  const ownerPrefix = /^u[0-9a-f-]{36}__/;
  return storageName.replace(ownerPrefix, "");
}

// Strip any user-storage prefix from a path for display.
function stripPrefix(value, prefix) {
  return typeof value === "string" ? value.replace(prefix, "") : value;
}

// Rewrite inbound ?vault= and request body vault/name fields to storage names.
function inboundTranslator(req, res, next) {
  const user = req.user;

  if (!user) {
    return next();
  }

  req._authUserId = user.id;

  function translate(name) {
    if (typeof name !== "string" || name === "") {
      return name;
    }

    // Already a storage name? Leave it (e.g. from bootstrap warming). Only translate
    // bare user-visible names.
    if (isUserOwnedStorageName(name)) {
      return name;
    }

    const storage = resolveStorageNameForUser(user.id, name);
    return storage || name;
  }

  if (req.query && typeof req.query.vault === "string") {
    req.query.vault = translate(req.query.vault);
  }

  if (req.body) {
    if (typeof req.body.vault === "string") {
      req.body.vault = translate(req.body.vault);
    }
  }

  next();
}

// Rewrite outbound JSON so vault ids/names/paths use user-visible names and
// the list is filtered to what the current user can access.
function outboundTranslator(req, res, next) {
  const user = req.user;

  if (!user) {
    return next();
  }

  const userId = user.id;
  const origJson = res.json.bind(res);

  function visibleVault(storageName) {
    const vname = userVisibleNameFor(userId, storageName);

    if (!vname || !config.getVaultPath(storageName)) {
      return null;
    }

    const owner = vaultPerms.isOwner(storageName, userId);
    const shared = !owner;

    return {
      id: vname,
      name: vname,
      path: config.getVaultPath(storageName),
      owner,
      shared,
    };
  }

  function userVaultsList() {
    const out = [];

    for (const storageName of vaultPerms.vaultsForUser(userId)) {
      const v = visibleVault(storageName);

      if (v) {
        out.push(v);
      }
    }

    return out;
  }

  res.json = function (body) {
    // /api/vault/list -> array of vaults
    if (Array.isArray(body)) {
      return origJson(userVaultsList());
    }

    if (body && typeof body === "object") {
      // /api/vault/info, /api/vault/create, /api/vault/rename, /api/bootstrap
      if (typeof body.id === "string" && config.getVaultPath(body.id) === null) {
        // body.id is already a user-visible name; nothing to translate. Common
        // for routes that already responded with the user-visible name.
      } else if (typeof body.id === "string") {
        const v = visibleVault(body.id);

        if (v) {
          body.id = v.id;
          body.name = v.name;
          body.path = v.path;
        }
      }

      if (body.vault && typeof body.vault.id === "string") {
        const v = visibleVault(body.vault.id);

        if (v) {
          body.vault.id = v.id;
          body.vault.name = v.name;
          body.vault.path = v.path;
        }
      }

      if (Array.isArray(body.vaultList)) {
        body.vaultList = userVaultsList();
      }
    }

    return origJson(body);
  };

  next();
}

module.exports = {
  makeStorageName,
  resolveStorageNameForUser,
  userVisibleNameFor,
  userVisibleNameForShared,
  stripPrefix,
  inboundTranslator,
  outboundTranslator,
};
