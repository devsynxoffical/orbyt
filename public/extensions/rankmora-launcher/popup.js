(function () {
  const DEFAULTS = {
    orbytBarEnabled: true,
    orbytSerpEnabled: true,
    orbytAutoFetch: false,
  };

  const barEl = document.getElementById("toggle-bar");
  const serpEl = document.getElementById("toggle-serp");
  const autoEl = document.getElementById("toggle-autofetch");
  const creditsEl = document.getElementById("popup-credits");

  chrome.storage.local.get(DEFAULTS, (prefs) => {
    if (barEl) barEl.checked = Boolean(prefs.orbytBarEnabled);
    if (serpEl) serpEl.checked = Boolean(prefs.orbytSerpEnabled);
    if (autoEl) autoEl.checked = Boolean(prefs.orbytAutoFetch);
  });

  barEl?.addEventListener("change", () => {
    chrome.storage.local.set({ orbytBarEnabled: Boolean(barEl.checked) });
  });
  serpEl?.addEventListener("change", () => {
    chrome.storage.local.set({ orbytSerpEnabled: Boolean(serpEl.checked) });
  });
  autoEl?.addEventListener("change", () => {
    chrome.storage.local.set({ orbytAutoFetch: Boolean(autoEl.checked) });
  });

  chrome.runtime.sendMessage({ type: "AHREFS_BAR_CREDITS" }, (res) => {
    if (!creditsEl) return;
    if (res && res.ok && typeof res.totalCredits === "number") {
      creditsEl.textContent = res.totalCredits.toLocaleString();
    } else {
      creditsEl.textContent = "Sign in";
    }
  });
})();
