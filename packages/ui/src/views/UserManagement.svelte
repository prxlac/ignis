<script>
  import { onMount, createEventDispatcher } from "svelte";
  import { Users, Plus, Trash2, KeyRound, Check } from "lucide-svelte";
  import Modal from "../components/layout/Modal.svelte";
  import Button from "../components/input/Button.svelte";
  import MessageDialog from "../components/layout/MessageDialog.svelte";

  const dispatch = createEventDispatcher();

  let modalRef;
  let users = [];
  let currentUser = null;
  let loading = true;
  let error = "";

  // Create-user form state
  let newUsername = "";
  let newPassword = "";
  let newRole = "user";
  let createError = "";

  // Reset-password dialog state
  let resetTarget = null;
  let resetPassword = "";
  let resetError = "";

  let activeDialog = null;
  let messageTitle = "";
  let messageText = "";

  async function load() {
    loading = true;

    try {
      const [usersRes, meRes] = await Promise.all([
        fetch("/api/auth/users"),
        fetch("/api/auth/me"),
      ]);

      if (usersRes.ok) {
        const data = await usersRes.json();
        users = data.users || [];
      } else {
        // Not an admin (403) or not authenticated (401). Hide the view.
        error = "Admin access required.";
      }

      if (meRes.ok) {
        const meData = await meRes.json();
        currentUser = meData.user;
      }
    } catch (e) {
      error = "Failed to load users.";
    }

    loading = false;
  }

  async function onCreate() {
    const username = newUsername.trim();

    if (!username || !newPassword) {
      createError = "Username and password are required.";
      return;
    }

    createError = "";

    try {
      const res = await fetch("/api/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password: newPassword,
          role: newRole,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        createError = data.error || "Failed to create user.";
        return;
      }

      newUsername = "";
      newPassword = "";
      newRole = "user";
      await load();
    } catch (e) {
      createError = e.message;
    }
  }

  function showResetDialog(user) {
    resetTarget = user;
    resetPassword = "";
    resetError = "";
    activeDialog = "reset";
  }

  async function onResetConfirm() {
    if (!resetPassword) {
      resetError = "Password is required.";
      return;
    }

    resetError = "";

    try {
      const res = await fetch("/api/auth/users/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: resetTarget.username,
          password: resetPassword,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        resetError = data.error || "Failed to reset password.";
        return;
      }

      activeDialog = null;
      resetTarget = null;
      messageTitle = "Password reset";
      messageText = "The password was updated.";
      activeDialog = "message";
    } catch (e) {
      resetError = e.message;
    }
  }

  function showDeleteDialog(user) {
    if (user.username === currentUser?.username) {
      messageTitle = "Cannot delete";
      messageText = "You cannot delete your own account.";
      activeDialog = "message";
      return;
    }

    resetTarget = user;
    activeDialog = "confirm-delete";
  }

  async function onDeleteConfirm() {
    try {
      const res = await fetch(
        "/api/auth/users?username=" + encodeURIComponent(resetTarget.username),
        { method: "DELETE" },
      );

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        messageTitle = "Delete failed";
        messageText = data.error || "Failed to delete user.";
        activeDialog = "message";
        return;
      }

      activeDialog = null;
      await load();
    } catch (e) {
      messageTitle = "Delete failed";
      messageText = e.message;
      activeDialog = "message";
    }
  }

  function closeDialog() {
    activeDialog = null;
    resetTarget = null;
    createError = "";
    resetError = "";
  }

  onMount(load);
</script>

<Modal
  title="User Management"
  width="640px"
  bind:this={modalRef}
  on:escape={() => modalRef.dismiss()}
  on:close={() => dispatch("close")}
  closeOnOverlayClick={false}
>
  <svelte:fragment slot="icon">
    <Users size="1.25rem" />
  </svelte:fragment>

  {#if loading}
    <div class="loading">Loading...</div>
  {:else if error}
    <div class="error">{error}</div>
  {:else}
    <div class="section">
      <h3>Add user</h3>
      <div class="form-row">
        <input
          type="text"
          class="field"
          placeholder="Username"
          bind:value={newUsername}
        />
        <input
          type="password"
          class="field"
          placeholder="Password"
          bind:value={newPassword}
        />
        <select class="field" bind:value={newRole}>
          <option value="user">User</option>
          <option value="admin">Admin</option>
        </select>
        <Button variant="primary" on:click={onCreate}>
          <svelte:fragment slot="icon">
            <Plus size="0.875rem" />
          </svelte:fragment>
          Add
        </Button>
      </div>
      {#if createError}
        <div class="form-error">{createError}</div>
      {/if}
    </div>

    <div class="section">
      <h3>Users ({users.length})</h3>
      <div class="user-list">
        {#each users as u (u.username)}
          <div class="user-row">
            <div class="user-info">
              <span class="user-name">{u.username}</span>
              {#if u.role === "admin"}
                <span class="badge admin">admin</span>
              {/if}
              {#if u.username === currentUser?.username}
                <span class="badge me">you</span>
              {/if}
            </div>
            <div class="user-actions">
              <Button variant="ghost" on:click={() => showResetDialog(u)}>
                <svelte:fragment slot="icon">
                  <KeyRound size="0.875rem" />
                </svelte:fragment>
                Reset password
              </Button>
              <Button variant="ghost" on:click={() => showDeleteDialog(u)}>
                <svelte:fragment slot="icon">
                  <Trash2 size="0.875rem" />
                </svelte:fragment>
                Delete
              </Button>
            </div>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</Modal>

{#if activeDialog === "reset" && resetTarget}
  <Modal
    title={"Reset password: " + resetTarget.username}
    width="440px"
    on:escape={closeDialog}
    on:close={closeDialog}
    closeOnOverlayClick={true}
  >
    <div class="reset-body">
      <input
        type="password"
        class="field"
        placeholder="New password"
        bind:value={resetPassword}
        on:keydown={(e) => e.key === "Enter" && onResetConfirm()}
      />
      {#if resetError}
        <div class="form-error">{resetError}</div>
      {/if}
    </div>
    <svelte:fragment slot="footer">
      <div class="footer-right">
        <Button variant="ghost" on:click={closeDialog}>Cancel</Button>
        <Button variant="primary" on:click={onResetConfirm}>
          <svelte:fragment slot="icon">
            <Check size="0.875rem" />
          </svelte:fragment>
          Reset
        </Button>
      </div>
    </svelte:fragment>
  </Modal>
{/if}

{#if activeDialog === "confirm-delete" && resetTarget}
  <Modal
    title="Delete user"
    width="440px"
    on:escape={closeDialog}
    on:close={closeDialog}
    closeOnOverlayClick={true}
  >
    <div class="reset-body">
      <p class="confirm-text">
        Delete the account <strong>{resetTarget.username}</strong>? Their vaults
        will remain on disk but become unmanaged.
      </p>
    </div>
    <svelte:fragment slot="footer">
      <div class="footer-right">
        <Button variant="ghost" on:click={closeDialog}>Cancel</Button>
        <Button variant="danger" on:click={onDeleteConfirm}>Delete</Button>
      </div>
    </svelte:fragment>
  </Modal>
{/if}

{#if activeDialog === "message"}
  <MessageDialog
    title={messageTitle}
    message={messageText}
    on:confirm={closeDialog}
  />
{/if}

<style>
  .loading,
  .error {
    padding: 1.5rem;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  .error {
    color: #fca5a5;
  }

  .section {
    padding: 0.5rem 1.5rem 1rem 1.5rem;
  }

  .section h3 {
    margin: 0 0 0.75rem 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-normal);
  }

  .form-row {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .field {
    padding: 0.5rem 0.625rem;
    background: var(--background-secondary);
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    color: var(--text-normal);
    font-size: 0.875rem;
    outline: none;
  }

  .field:focus {
    border-color: var(--interactive-accent);
  }

  .form-error {
    margin-top: 0.5rem;
    font-size: 0.8125rem;
    color: #fca5a5;
  }

  .user-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    max-height: 320px;
    overflow-y: auto;
  }

  .user-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--background-modifier-border);
  }

  .user-row:last-child {
    border-bottom: none;
  }

  .user-info {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .user-name {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-normal);
  }

  .badge {
    font-size: 0.625rem;
    padding: 0.0625rem 0.3125rem;
    border-radius: 4px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .badge.admin {
    color: #c4b5fd;
    background: rgba(124, 58, 237, 0.2);
  }

  .badge.me {
    color: var(--text-muted);
    background: var(--background-modifier-border);
  }

  .user-actions {
    display: flex;
    gap: 0.25rem;
  }

  .reset-body {
    padding: 0 1.5rem 1rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .confirm-text {
    margin: 0;
    font-size: 0.875rem;
    color: var(--text-normal);
    line-height: 1.5;
  }

  .footer-right {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
