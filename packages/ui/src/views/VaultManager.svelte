<script>
  import { onMount } from "svelte";
  import {
    Vault,
    Folder,
    Plus,
    SquarePlus,
    PenLine,
    Trash2,
    Check,
    Share2,
  } from "lucide-svelte";
  import Modal from "../components/layout/Modal.svelte";
  import PromptDialog from "../components/layout/PromptDialog.svelte";
  import ConfirmDialog from "../components/layout/ConfirmDialog.svelte";
  import MessageDialog from "../components/layout/MessageDialog.svelte";
  import SearchInput from "../components/input/SearchInput.svelte";
  import Button from "../components/input/Button.svelte";
  import ListItem from "../components/display/ListItem.svelte";
  import PopoverMenu from "../components/menu/PopoverMenu.svelte";
  import { shareService } from "@ignis/services";

  export let vaultService;

  // Sharing is only available in multi-user auth mode. Detected by calling
  // /api/auth/status once on mount; hidden otherwise so demo/legacy setups
  // keep the existing single-user UI.
  let sharingEnabled = false;

  let vaults = [];
  let searchQuery = "";
  let openMenuId = null;
  let modalRef;

  let activeDialog = null;
  let targetVault = null;
  let dialogValue = "";
  let errorMessage = "";
  let pendingReload = false;
  let version = "";

  $: menuItems = sharingEnabled
    ? [
        { id: "rename", label: "Rename" },
        { id: "share", label: "Share" },
        { id: "delete", label: "Delete", danger: true },
      ]
    : [
        { id: "rename", label: "Rename" },
        { id: "delete", label: "Delete", danger: true },
      ];

  let currentVaultId = vaultService.getCurrentVaultId();

  $: deleteMessage = targetVault
    ? 'Are you sure you want to delete "' + targetVault.name + '"?'
    : "";
  $: filteredVaults = searchQuery
    ? vaults.filter((v) =>
        v.name.toLowerCase().includes(searchQuery.toLowerCase()),
      )
    : vaults;

  async function fetchVersion() {
    try {
      const res = await fetch("/api/version");
      const data = await res.json();
      version = data.version;
    } catch (e) {
      console.warn("[VaultManager] Failed to fetch version:", e);
    }
  }

  async function refreshVaults() {
    try {
      vaults = await vaultService.listVaults();
    } catch {
      vaults = [];
    }
  }

  function openVault(vault) {
    if (vault.id === currentVaultId) {
      modalRef.dismiss();
      return;
    }
    vaultService.openVault(vault.id);
  }

  function toggleMenu(vaultId) {
    if (openMenuId === vaultId) {
      openMenuId = null;
    } else {
      openMenuId = vaultId;
    }
  }

  function onMenuSelect(vault, item) {
    openMenuId = null;
    if (item.id === "rename") {
      showRenameDialog(vault);
    } else if (item.id === "share") {
      showShareDialog(vault);
    } else if (item.id === "delete") {
      showDeleteDialog(vault);
    }
  }

  // --- Sharing state ---
  let shareTarget = null;
  let shareUsername = "";
  let shareSharers = [];
  let shareError = "";

  async function showShareDialog(vault) {
    shareTarget = vault;
    shareUsername = "";
    shareError = "";
    activeDialog = "share";

    try {
      const res = await shareService.sharers(vault.id);
      shareSharers = res.sharers || [];
    } catch (e) {
      shareSharers = [];
    }
  }

  async function onShareConfirm() {
    const username = shareUsername.trim();

    if (!username) {
      return;
    }

    try {
      await shareService.share(shareTarget.id, username);
      shareUsername = "";
      const res = await shareService.sharers(shareTarget.id);
      shareSharers = res.sharers || [];
    } catch (err) {
      shareError = err.message;
    }
  }

  async function onUnshare(username) {
    try {
      await shareService.unshare(shareTarget.id, username);
      const res = await shareService.sharers(shareTarget.id);
      shareSharers = res.sharers || [];
    } catch (err) {
      shareError = err.message;
    }
  }

  function showCreateDialog() {
    dialogValue = "";
    activeDialog = "create";
  }

  function showRenameDialog(vault) {
    targetVault = vault;
    dialogValue = vault.name;
    activeDialog = "rename";
  }

  function showDeleteDialog(vault) {
    targetVault = vault;
    activeDialog = "delete";
  }

  function closeDialog() {
    activeDialog = null;
    targetVault = null;
    dialogValue = "";
  }

  async function onCreateConfirm(e) {
    const name = e.detail.trim();

    if (!name) {
      return;
    }

    try {
      vaults = await vaultService.createVault(name);
      closeDialog();
    } catch (err) {
      errorMessage = "Failed to create vault: " + err.message;
      activeDialog = "error";
    }
  }

  async function onRenameConfirm(e) {
    const trimmed = e.detail.trim();

    if (!trimmed || trimmed === targetVault.name) {
      closeDialog();
      return;
    }

    const wasCurrentVault = targetVault.id === currentVaultId;

    try {
      vaults = await vaultService.renameVault(targetVault.id, trimmed);
      closeDialog();

      if (wasCurrentVault) {
        currentVaultId = vaultService.getCurrentVaultId();
        pendingReload = true;
      }
    } catch (err) {
      errorMessage = "Failed to rename vault: " + err.message;
      activeDialog = "error";
    }
  }

  async function onDeleteConfirm() {
    try {
      const { wasCurrentVault } = await vaultService.deleteVault(
        targetVault.id,
      );

      closeDialog();

      vaults = await vaultService.listVaults();

      if (wasCurrentVault) {
        vaultService.openVault("");
      }
    } catch (err) {
      errorMessage = "Failed to delete vault: " + err.message;
      activeDialog = "error";
    }
  }

  function onModalClose() {
    if (pendingReload) {
      window.location.reload();
    }
  }

  function onEscape() {
    if (openMenuId) {
      openMenuId = null;
    } else {
      modalRef.dismiss();
    }
  }

  async function detectSharing() {
    try {
      const res = await fetch("/api/auth/status");
      const data = await res.json();
      // Sharing makes sense once at least one user is set up and auth is on.
      sharingEnabled = !!(data && data.authenticated && !data.needsSetup);
    } catch {
      sharingEnabled = false;
    }
  }

  onMount(() => {
    refreshVaults();
    fetchVersion();
    detectSharing();
  });
</script>

<Modal
  title="Vault Manager"
  width="600px"
  bind:this={modalRef}
  on:escape={onEscape}
  on:close={onModalClose}
  closeOnOverlayClick={false}
>
  <svelte:fragment slot="icon">
    <Vault size="1.25rem" />
  </svelte:fragment>

  <div class="section-header">
    <h3>Vaults</h3>
    <div class="search-wrapper">
      <SearchInput
        value={searchQuery}
        on:input={(e) => {
          searchQuery = e.detail;
        }}
      />
    </div>
  </div>

  <div class="section-body">
    <div class="vault-list">
      {#if vaults.length === 0}
        <div class="empty">No vaults yet. Create one below.</div>
      {:else if filteredVaults.length === 0}
        <div class="empty">No vaults match your search.</div>
      {:else}
        {#each filteredVaults as vault (vault.id)}
          <ListItem
            primary={vault.name}
            secondary={vault.path}
            active={vault.id === currentVaultId}
            on:click={() => openVault(vault)}
          >
            <svelte:fragment slot="icon">
              <Folder size="1.5rem" />
            </svelte:fragment>
            <svelte:fragment slot="default">
              <span class="vault-name">
                {vault.name}
                {#if vault.id === currentVaultId}
                  <span class="active-label">(active)</span>
                  <span class="active-check">&#10003;</span>
                {/if}
              </span>
              <span class="vault-path">{vault.path}</span>
            </svelte:fragment>
            <svelte:fragment slot="action">
              <PopoverMenu
                open={openMenuId === vault.id}
                items={menuItems}
                on:toggle={() => toggleMenu(vault.id)}
                on:select={(e) => onMenuSelect(vault, e.detail)}
              />
            </svelte:fragment>
          </ListItem>
        {/each}
      {/if}
    </div>
  </div>

  <svelte:fragment slot="footer">
    <div class="footer-left">
      {#if version}
        <span class="version-info">Ignis v{version}</span>
      {/if}
    </div>
    <div class="footer-right">
      <Button variant="ghost" on:click={showCreateDialog}>
        <svelte:fragment slot="icon">
          <Plus size="1rem" />
        </svelte:fragment>
        Create New Vault
      </Button>
    </div>
  </svelte:fragment>
</Modal>

{#if activeDialog === "create"}
  <PromptDialog
    title="Create Vault"
    label="Vault Name:"
    placeholder="My New Vault"
    confirmText="Create Vault"
    bind:value={dialogValue}
    on:confirm={onCreateConfirm}
    on:cancel={closeDialog}
  >
    <svelte:fragment slot="icon">
      <SquarePlus size="1.25rem" />
    </svelte:fragment>
    <svelte:fragment slot="confirmIcon">
      <Plus size="0.875rem" />
    </svelte:fragment>
  </PromptDialog>
{/if}

{#if activeDialog === "rename"}
  <PromptDialog
    title="Rename Item"
    label="New Name:"
    confirmText="Save"
    bind:value={dialogValue}
    on:confirm={onRenameConfirm}
    on:cancel={closeDialog}
  >
    <svelte:fragment slot="icon">
      <PenLine size="1.25rem" />
    </svelte:fragment>
    <svelte:fragment slot="confirmIcon">
      <Check size="0.875rem" />
    </svelte:fragment>
  </PromptDialog>
{/if}

{#if activeDialog === "delete" && targetVault}
  <ConfirmDialog
    title="Delete Confirmation"
    message={deleteMessage}
    description="This action cannot be undone. All notes and linked files within this vault will be permanently removed from your system."
    confirmText="Confirm Delete"
    confirmVariant="danger"
    on:confirm={onDeleteConfirm}
    on:cancel={closeDialog}
  >
    <svelte:fragment slot="icon">
      <Trash2 size="1.25rem" />
    </svelte:fragment>
    <svelte:fragment slot="confirmIcon">
      <Check size="0.875rem" />
    </svelte:fragment>
  </ConfirmDialog>
{/if}

{#if activeDialog === "error"}
  <MessageDialog
    title="Error"
    message={errorMessage}
    on:confirm={() => {
      activeDialog = null;
      errorMessage = "";
    }}
  />
{/if}

{#if activeDialog === "share" && shareTarget}
  <Modal
    title={"Share \u201C" + shareTarget.name + "\u201D"}
    width="520px"
    on:escape={closeDialog}
    on:close={closeDialog}
    closeOnOverlayClick={true}
  >
    <svelte:fragment slot="icon">
      <Share2 size="1.25rem" />
    </svelte:fragment>

    <div class="share-body">
      <p class="share-hint">
        Share this vault with another user. They'll get read and write access.
      </p>

      <div class="share-add">
        <input
          type="text"
          class="share-input"
          placeholder="Username"
          bind:value={shareUsername}
          on:keydown={(e) => e.key === "Enter" && onShareConfirm()}
        />
        <Button variant="primary" on:click={onShareConfirm}>Add</Button>
      </div>

      {#if shareError}
        <div class="share-error">{shareError}</div>
      {/if}

      <div class="share-list">
        <h4>Shared with</h4>
        {#if shareSharers.length === 0}
          <div class="share-empty">Not shared with anyone yet.</div>
        {:else}
          {#each shareSharers as s (s.username)}
            <div class="share-row">
              <span class="share-user">
                {s.username}
                {#if s.role === "admin"}
                  <span class="share-role">admin</span>
                {/if}
              </span>
              <Button variant="ghost" on:click={() => onUnshare(s.username)}>
                Remove
              </Button>
            </div>
          {/each}
        {/if}
      </div>
    </div>

    <svelte:fragment slot="footer">
      <div class="footer-right">
        <Button variant="ghost" on:click={closeDialog}>Done</Button>
      </div>
    </svelte:fragment>
  </Modal>
{/if}

<style>
  .section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 2rem 0rem 1.5rem;
    flex-shrink: 0;
  }

  .section-header h3 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-normal);
  }

  .search-wrapper {
    width: 11rem;
  }

  .section-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 1rem 1.1rem 0rem 1rem;
  }

  .vault-list {
    flex: 1;
    overflow-y: auto;
    scrollbar-gutter: stable;
    min-height: 300px;
    max-height: 300px;
    padding: 0rem 0 1rem 0;
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    border-bottom: 1px solid var(--background-modifier-border);
  }

  .empty {
    color: var(--text-muted);
    padding: 2rem 1rem;
    text-align: center;
    font-size: 0.875rem;
  }

  .vault-name {
    font-weight: 600;
    font-size: 1rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .active-label {
    color: var(--interactive-accent);
    font-weight: 400;
    font-size: 0.875rem;
    margin-left: 0.375rem;
  }

  .active-check {
    color: var(--interactive-accent);
    font-size: 0.875rem;
    margin-left: 0.125rem;
  }

  .vault-path {
    font-size: 0.8125rem;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .footer-left {
    display: flex;
    align-items: center;
  }

  .footer-right {
    display: flex;
    justify-content: flex-end;
  }

  .version-info {
    font-size: 0.75rem;
    color: var(--text-muted);
    user-select: none;
  }

  .share-body {
    padding: 0 1.5rem 1rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .share-hint {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .share-add {
    display: flex;
    gap: 0.5rem;
  }

  .share-input {
    flex: 1;
    padding: 0.5rem 0.625rem;
    background: var(--background-secondary);
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    color: var(--text-normal);
    font-size: 0.875rem;
    outline: none;
  }

  .share-input:focus {
    border-color: var(--interactive-accent);
  }

  .share-error {
    background: var(--background-modifier-error);
    color: #fca5a5;
    border-radius: 6px;
    padding: 0.5rem 0.625rem;
    font-size: 0.8125rem;
  }

  .share-list h4 {
    margin: 0 0 0.5rem 0;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .share-empty {
    font-size: 0.8125rem;
    color: var(--text-muted);
    padding: 0.75rem 0;
  }

  .share-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.375rem 0;
    border-bottom: 1px solid var(--background-modifier-border);
  }

  .share-row:last-child {
    border-bottom: none;
  }

  .share-user {
    font-size: 0.875rem;
    color: var(--text-normal);
  }

  .share-role {
    font-size: 0.6875rem;
    color: var(--text-muted);
    background: var(--background-modifier-border);
    border-radius: 4px;
    padding: 0.0625rem 0.3125rem;
    margin-left: 0.375rem;
  }
</style>
