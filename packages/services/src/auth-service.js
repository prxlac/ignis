// Client-side service for the multi-user vault sharing API (/api/share/*)
// and user management API (/api/auth/*). These only work when the server runs
// in multi-user auth mode (non-demo, AUTH_DISABLED != true).

async function fetchJson(url, options) {
  const res = await fetch(url, options);

  if (res.status === 401 && window.location.pathname !== "/login") {
    const next = encodeURIComponent(
      window.location.pathname + window.location.search,
    );

    window.location.href = "/login?next=" + next;
    throw new Error("Not authenticated");
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(data.error || "Request failed");
  }

  return res.json();
}

export const shareService = {
  // Share one of my vaults with another user.
  async share(vault, username) {
    return fetchJson("/api/share/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vault, username }),
    });
  },

  // Revoke a user's access to one of my vaults.
  async unshare(vault, username) {
    return fetchJson("/api/share/unshare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vault, username }),
    });
  },

  // List who I've shared a vault with.
  async sharers(vault) {
    return fetchJson(
      "/api/share/sharers?vault=" + encodeURIComponent(vault),
    );
  },

  // List vaults that other users have shared with me.
  async sharedWithMe() {
    return fetchJson("/api/share/shared-with-me");
  },
};

export const userService = {
  // Current session info; { authenticated, needsSetup, user }
  async status() {
    return fetchJson("/api/auth/status");
  },

  // Sign in (or create admin on first run). Sets the session cookie.
  async login(username, password) {
    return fetchJson("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
  },

  async logout() {
    return fetchJson("/api/auth/logout", { method: "POST" });
  },

  // Current user (requires auth). { user }
  async me() {
    return fetchJson("/api/auth/me");
  },

  // Admin: list users. { users }
  async listUsers() {
    return fetchJson("/api/auth/users");
  },

  // Admin: create a user.
  async createUser(username, password, role) {
    return fetchJson("/api/auth/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, role }),
    });
  },

  // Admin: delete a user by username.
  async deleteUser(username) {
    return fetchJson(
      "/api/auth/users?username=" + encodeURIComponent(username),
      { method: "DELETE" },
    );
  },

  // Admin: reset a user's password.
  async resetPassword(username, password) {
    return fetchJson("/api/auth/users/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
  },
};
