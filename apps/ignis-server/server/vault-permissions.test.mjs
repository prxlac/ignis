import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "ignis-perms-"));
process.env.DATA_ROOT = tmp;

const require = createRequire(import.meta.url);
delete require.cache[require.resolve("./config.js")];
delete require.cache[require.resolve("./vault-permissions.js")];

const perms = require("./vault-permissions.js");

describe("vault-permissions", () => {
  it("registers a vault with an owner", () => {
    perms.registerVault("storage1", "owner-a");
    const entry = perms.getEntry("storage1");

    expect(entry.owner).toBe("owner-a");
    expect(entry.sharedWith).toEqual([]);
  });

  it("reports ownership and access correctly", () => {
    perms.registerVault("storage2", "owner-b");

    expect(perms.isOwner("storage2", "owner-b")).toBe(true);
    expect(perms.isOwner("storage2", "other")).toBe(false);
    expect(perms.canAccess("storage2", "owner-b")).toBe(true);
    expect(perms.canAccess("storage2", "other")).toBe(false);
  });

  it("shares and revokes access", () => {
    perms.registerVault("storage3", "owner-c");

    expect(perms.shareVault("storage3", "user-x")).toBe(true);
    expect(perms.isSharedWith("storage3", "user-x")).toBe(true);
    expect(perms.canAccess("storage3", "user-x")).toBe(true);
    expect(perms.sharedWith("storage3")).toEqual(["user-x"]);

    expect(perms.unshareVault("storage3", "user-x")).toBe(true);
    expect(perms.isSharedWith("storage3", "user-x")).toBe(false);
  });

  it("does not double-share the same user", () => {
    perms.registerVault("storage4", "owner-d");

    perms.shareVault("storage4", "user-y");
    perms.shareVault("storage4", "user-y");

    expect(perms.sharedWith("storage4")).toEqual(["user-y"]);
  });

  it("unregisters a vault", () => {
    perms.registerVault("storage5", "owner-e");
    expect(perms.getEntry("storage5")).not.toBeNull();

    perms.unregisterVault("storage5");
    expect(perms.getEntry("storage5")).toBeNull();
  });

  it("renames a vault, preserving ownership and shares", () => {
    perms.registerVault("old-name", "owner-f");
    perms.shareVault("old-name", "user-z");

    perms.renameVault("old-name", "new-name");

    expect(perms.getEntry("old-name")).toBeNull();
    expect(perms.isOwner("new-name", "owner-f")).toBe(true);
    expect(perms.isSharedWith("new-name", "user-z")).toBe(true);
  });

  it("lists all vaults a user can access", () => {
    perms.registerVault("a", "owner-1");
    perms.registerVault("b", "owner-2");
    perms.shareVault("b", "viewer");
    perms.registerVault("c", "viewer");

    const list = perms.vaultsForUser("viewer");

    expect(list).toContain("b");
    expect(list).toContain("c");
    expect(list).not.toContain("a");
  });
});
