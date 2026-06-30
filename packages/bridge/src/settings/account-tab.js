import { Setting } from "obsidian";
import { isDemoMode } from "../demo-guards.js";

// "Account" settings tab. Only meaningful in multi-user auth mode; hidden in
// demo mode (the demo has no accounts).
function display(containerEl) {
  if (isDemoMode()) {
    containerEl.createEl("p", {
      text: "Accounts are not available in demo mode.",
      cls: "ignis-muted",
    });
    return;
  }

  new Setting(containerEl)
    .setName("Account")
    .setHeading()
    .setDesc("Your Ignis session.");

  const infoSetting = new Setting(containerEl).setName("Signed in as");

  const adminSetting = new Setting(containerEl);

  // Logout button.
  const logoutSetting = new Setting(containerEl).addButton((btn) => {
    btn.setButtonText("Sign out").onClick(async () => {
      try {
        await fetch("/api/auth/logout", { method: "POST" });
      } catch {}

      window.location.href = "/login";
    });
  });

  fetch("/api/auth/status")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data || !data.authenticated) {
        infoSetting.setDesc("Not signed in.");
        adminSetting.settingEl.detach();
        logoutSetting.settingEl.detach();
        return;
      }

      infoSetting.setDesc(
        `${data.user.username} (${data.user.role})`,
      );

      if (data.user.role === "admin") {
        adminSetting.setName("User management");
        adminSetting.setDesc("Create, delete, and reset passwords for users.");
        adminSetting.addButton((btn) => {
          btn.setButtonText("Manage users").onClick(() => {
            if (window.__ignis && window.__ignis.ui && window.__ignis.ui.showUserManagement) {
              window.__ignis.ui.showUserManagement();
            }
          });
        });
      } else {
        adminSetting.settingEl.detach();
      }
    })
    .catch(() => {
      // Auth disabled or offline: hide the whole tab's interactive bits.
      infoSetting.setDesc("Account management is unavailable.");
      adminSetting.settingEl.detach();
      logoutSetting.settingEl.detach();
    });
}

export const accountTab = { display };
