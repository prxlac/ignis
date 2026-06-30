// User accounts persisted to disk.
//
// Stores users with scrypt-hashed passwords in <dataRoot>/users.json.
// Active auth is disabled when no users exist (first-run setup: the first login
// creates an admin account automatically).

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const config = require("./config");

const USERS_FILE = path.join(config.dataRoot, "users.json");

// scrypt parameters. Strong but fast enough for a small self-hosted instance.
const SCRYPT_KEYLEN = 32;
const SCRYPT_SALTLEN = 16;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(SCRYPT_SALTLEN);

    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, derived) => {
        if (err) {
          return reject(err);
        }

        // Format: scrypt$<params>$<salt>$<hash>, all base64.
        resolve(
          "scrypt$" +
            `${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}` +
            "$" +
            salt.toString("base64") +
            "$" +
            derived.toString("base64"),
        );
      },
    );
  });
}

function verifyPassword(password, stored) {
  return new Promise((resolve, reject) => {
    const parts = String(stored).split("$");

    if (parts.length !== 6 || parts[0] !== "scrypt") {
      return resolve(false);
    }

    const N = parseInt(parts[1], 10);
    const r = parseInt(parts[2], 10);
    const p = parseInt(parts[3], 10);
    const salt = Buffer.from(parts[4], "base64");
    const hash = Buffer.from(parts[5], "base64");

    crypto.scrypt(
      password,
      salt,
      hash.length,
      { N, r, p },
      (err, derived) => {
        if (err) {
          return reject(err);
        }

        // constant-time comparison
        if (derived.length !== hash.length) {
          return resolve(false);
        }

        resolve(crypto.timingSafeEqual(derived, hash));
      },
    );
  });
}

function readUsers() {
  try {
    const parsed = JSON.parse(fs.readFileSync(USERS_FILE, "utf-8"));

    if (parsed && typeof parsed === "object" && parsed.users) {
      return parsed.users;
    }
  } catch (e) {
    if (e.code !== "ENOENT") {
      console.error("[users] Failed to read users file:", e.message);
    }
  }

  return {};
}

function writeUsers(users) {
  fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
  fs.writeFileSync(USERS_FILE, JSON.stringify({ users }, null, 2));
}

// In-memory cache, reloaded lazily. Mutations go through the helpers so the
// cache and the file stay in sync.
let users = readUsers();

function listUsers() {
  return Object.values(users).map((u) => ({
    id: u.id,
    username: u.username,
    role: u.role,
    createdAt: u.createdAt,
  }));
}

function findUser(username) {
  const key = String(username || "").toLowerCase();
  return users[key] || null;
}

function userCount() {
  return Object.keys(users).length;
}

async function createUser(username, password, role) {
  const key = String(username || "").trim().toLowerCase();

  if (!key) {
    throw new Error("Username is required");
  }

  if (key.length > 64) {
    throw new Error("Username is too long");
  }

  if (!/^[a-z0-9._-]+$/i.test(key)) {
    throw new Error("Username may only contain letters, numbers, ., _ and -");
  }

  if (!password || password.length < 4) {
    throw new Error("Password must be at least 4 characters");
  }

  if (users[key]) {
    throw new Error("Username already exists");
  }

  const user = {
    id: crypto.randomUUID(),
    username: key,
    role: role === "admin" ? "admin" : "user",
    password: await hashPassword(password),
    createdAt: Date.now(),
  };

  users[key] = user;
  writeUsers(users);

  return {
    id: user.id,
    username: user.username,
    role: user.role,
    createdAt: user.createdAt,
  };
}

async function authenticate(username, password) {
  const user = findUser(username);

  if (!user) {
    // Run a dummy verify so response timing doesn't leak which users exist.
    await verifyPassword(password, "scrypt$16384$8$1$" + "0".repeat(22) + "$" + "0".repeat(44));
    return null;
  }

  const ok = await verifyPassword(password, user.password);

  return ok
    ? {
        id: user.id,
        username: user.username,
        role: user.role,
        createdAt: user.createdAt,
      }
    : null;
}

function _deleteUser(username) {
  const key = String(username || "").toLowerCase();

  if (!key || !users[key]) {
    return false;
  }

  delete users[key];
  writeUsers(users);
  return true;
}

async function setPassword(username, password) {
  const key = String(username || "").toLowerCase();
  const user = users[key];

  if (!user) {
    throw new Error("User not found");
  }

  if (!password || password.length < 4) {
    throw new Error("Password must be at least 4 characters");
  }

  user.password = await hashPassword(password);
  writeUsers(users);

  return {
    id: user.id,
    username: user.username,
    role: user.role,
    createdAt: user.createdAt,
  };
}

module.exports = {
  listUsers,
  findUser,
  userCount,
  createUser,
  authenticate,
  hashPassword,
  verifyPassword,
  _deleteUser,
  setPassword,
};
