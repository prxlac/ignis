import { describe, it, expect, afterEach, afterAll } from "vitest";
import { createRequire } from "module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "ignis-users-"));
process.env.DATA_ROOT = tmp;

// Re-create the require cache so config picks up the new DATA_ROOT. config is
// loaded once; in a real process that's fine, in the test we need isolation.
const require = createRequire(import.meta.url);
delete require.cache[require.resolve("./config.js")];
delete require.cache[require.resolve("./users.js")];

const users = require("./users.js");

describe("users module", () => {
  afterEach(() => {
    // Reset the in-memory store between tests by deleting all users.
    for (const u of users.listUsers()) {
      users._deleteUser(u.username);
    }
  });

  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it("starts with no users", () => {
    expect(users.userCount()).toBe(0);
    expect(users.listUsers()).toEqual([]);
  });

  it("creates a user and counts it", async () => {
    const u = await users.createUser("alice", "password123", "admin");

    expect(u.username).toBe("alice");
    expect(u.role).toBe("admin");
    expect(users.userCount()).toBe(1);
  });

  it("rejects duplicate usernames", async () => {
    await users.createUser("bob", "pw1234", "user");

    await expect(users.createUser("bob", "pw1234", "user")).rejects.toThrow(
      "already exists",
    );
  });

  it("case-insensitively matches usernames", async () => {
    await users.createUser("Carol", "pw1234", "user");
    expect(users.findUser("carol").username).toBe("carol");
    expect(users.findUser("CAROL").username).toBe("carol");
  });

  it("validates the username charset and password length", async () => {
    await expect(users.createUser("bad name!", "pw1234", "user")).rejects.toThrow();
    await expect(users.createUser("ok", "x", "user")).rejects.toThrow(
      "at least 4",
    );
  });

  it("authenticates with the right password", async () => {
    await users.createUser("dave", "correct-horse", "user");

    const ok = await users.authenticate("dave", "correct-horse");
    const bad = await users.authenticate("dave", "wrong");

    expect(ok.username).toBe("dave");
    expect(bad).toBeNull();
  });

  it("authenticate returns null for unknown user without throwing", async () => {
    const res = await users.authenticate("nobody", "whatever");
    expect(res).toBeNull();
  });

  it("setPassword updates the stored hash", async () => {
    await users.createUser("eve", "old-pw", "user");

    const old = await users.authenticate("eve", "old-pw");
    expect(old).not.toBeNull();

    await users.setPassword("eve", "new-pw");

    expect(await users.authenticate("eve", "old-pw")).toBeNull();
    expect((await users.authenticate("eve", "new-pw")).username).toBe("eve");
  });

  it("_deleteUser removes the record", async () => {
    await users.createUser("frank", "pw1234", "user");
    expect(users.userCount()).toBe(1);

    expect(users._deleteUser("frank")).toBe(true);
    expect(users.userCount()).toBe(0);
    expect(users._deleteUser("frank")).toBe(false);
  });

  it("listUsers omits password hashes", async () => {
    await users.createUser("grace", "secret", "user");
    const list = users.listUsers();

    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty("password");
    expect(list[0].username).toBe("grace");
  });
});
