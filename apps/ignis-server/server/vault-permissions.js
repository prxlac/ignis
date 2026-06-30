// Vault ownership and sharing metadata.
//
// Stored in <dataRoot>/vault-permissions.json as:
//   { "<storageName>": { owner, sharedWith: [userId, ...] } }
//
// Storage names are the on-disk directory names (e.g. "u<uuid>__My Vault").
// This module is the single source of truth for who can see/edit a vault.

const fs = require("fs");
const path = require("path");
const config = require("./config");

const PERMISSIONS_FILE = path.join(config.dataRoot, "vault-permissions.json");

let permissions = loadFile();

function loadFile() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PERMISSIONS_FILE, "utf-8"));

    if (parsed && typeof parsed === "object") {
      return parsed;
    }
  } catch (e) {
    if (e.code !== "ENOENT") {
      console.error("[vault-permissions] Failed to read file:", e.message);
    }
  }

  return {};
}

function persist() {
  fs.mkdirSync(path.dirname(PERMISSIONS_FILE), { recursive: true });
  fs.writeFileSync(PERMISSIONS_FILE, JSON.stringify(permissions, null, 2));
}

function getEntry(storageName) {
  return permissions[storageName] || null;
}

function registerVault(storageName, ownerUserId) {
  permissions[storageName] = { owner: ownerUserId, sharedWith: [] };
  persist();
}

function unregisterVault(storageName) {
  delete permissions[storageName];
  persist();
}

function renameVault(oldStorageName, newStorageName) {
  const entry = permissions[oldStorageName];

  if (entry) {
    permissions[newStorageName] = entry;
    delete permissions[oldStorageName];
    persist();
  }
}

function setOwner(storageName, ownerUserId) {
  if (!permissions[storageName]) {
    permissions[storageName] = { owner: ownerUserId, sharedWith: [] };
  } else {
    permissions[storageName].owner = ownerUserId;
  }

  persist();
}

function shareVault(storageName, userId) {
  if (!permissions[storageName]) {
    return false;
  }

  if (!Array.isArray(permissions[storageName].sharedWith)) {
    permissions[storageName].sharedWith = [];
  }

  if (!permissions[storageName].sharedWith.includes(userId)) {
    permissions[storageName].sharedWith.push(userId);
    persist();
  }

  return true;
}

function unshareVault(storageName, userId) {
  const entry = permissions[storageName];

  if (!entry || !Array.isArray(entry.sharedWith)) {
    return false;
  }

  const idx = entry.sharedWith.indexOf(userId);

  if (idx >= 0) {
    entry.sharedWith.splice(idx, 1);
    persist();
  }

  return true;
}

function isOwner(storageName, userId) {
  const entry = permissions[storageName];
  return !!entry && entry.owner === userId;
}

function isSharedWith(storageName, userId) {
  const entry = permissions[storageName];
  return (
    !!entry &&
    Array.isArray(entry.sharedWith) &&
    entry.sharedWith.includes(userId)
  );
}

// Can the user read/see this vault? (owner or shared)
function canAccess(storageName, userId) {
  return isOwner(storageName, userId) || isSharedWith(storageName, userId);
}

// Can the user modify this vault? With read/write sharing, that's the same as access.
function canWrite(storageName, userId) {
  return canAccess(storageName, userId);
}

// All storage names a user can see (owned + shared).
function vaultsForUser(userId) {
  const result = [];

  for (const [storageName, entry] of Object.entries(permissions)) {
    if (entry.owner === userId || (entry.sharedWith || []).includes(userId)) {
      result.push(storageName);
    }
  }

  return result;
}

function sharedWith(storageName) {
  const entry = permissions[storageName];
  return entry && Array.isArray(entry.sharedWith) ? [...entry.sharedWith] : [];
}

module.exports = {
  getEntry,
  registerVault,
  unregisterVault,
  renameVault,
  setOwner,
  shareVault,
  unshareVault,
  isOwner,
  isSharedWith,
  canAccess,
  canWrite,
  vaultsForUser,
  sharedWith,
};
