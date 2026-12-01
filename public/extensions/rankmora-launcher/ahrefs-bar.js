/* Orbyt Rush Ahrefs SEO Bar + Google SERP Overlay */
(function () {
  if (window !== window.top) return;

  const host = (window.location.hostname || "").toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith("orbytrush.com") ||
    host.endsWith(".up.railway.app")
  ) {
    return;
  }

  const STORAGE_DEFAULTS = {
    orbytBarEnabled: true,
    orbytSerpEnabled: true,
    orbytAutoFetch: false,
  };

  function formatCompact(n) {
    if (n === null || n === undefined) return "--";
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
    if (n >= 1_000) return (n / 1_000).toFixed(1) + "K";
    return String(n);
  }

  function getOnPageAudit() {
    const title = (document.title || "").trim();
    const metaDescEl = document.querySelector('meta[name="description"]');
    const metaDesc = metaDescEl ? (metaDescEl.getAttribute("content") || "").trim() : "";
    const h1Count = document.querySelectorAll("h1").length;
    const text = (document.body?.innerText || "").trim();
    const words = text ? text.split(/\s+/).length : 0;
    return {
      titleLen: title.length,
      hasMeta: metaDesc.length > 0,
      h1Count,
      words,
    };
  }

  function requestMetrics(url) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { type: "AHREFS_BAR_METRICS", url },
          (res) => {
            if (chrome.runtime.lastError) {
              resolve({ ok: false, error: chrome.runtime.lastError.message });
              return;
            }
            resolve(res || { ok: false, error: "No response from extension" });
          }
        );
      } catch (e) {
        resolve({ ok: false, error: e instanceof Error ? e.message : "Failed" });
      }
    });
  }

  function requestCredits() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "AHREFS_BAR_CREDITS" }, (res) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(res || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function mountTopBar(autoFetch) {
    if (document.getElementById("orbyt-ahrefs-bar-root")) return;

    const currentUrl = window.location.href;
    const encodedTarget = encodeURIComponent(currentUrl);
    const defaultExplorerUrl = `https://ahr.orbytrush.com/site-explorer/overview/v2/subdomains/live?target=${encodedTarget}`;
    const audit = getOnPageAudit();

    const root = document.createElement("div");
    root.id = "orbyt-ahrefs-bar-root";
    root.innerHTML = `
      <div class="orbyt-ab-inner">
        <div class="orbyt-ab-left">
          <a class="orbyt-ab-brand" href="https://tools.orbytrush.com/dashboard" target="_blank" rel="noopener">ORBYT RUSH BAR</a>
          <span class="orbyt-ab-pill" title="Title length">Title: <strong>${audit.titleLen}</strong></span>
          <span class="orbyt-ab-pill" title="H1 headings">H1: <strong>${audit.h1Count}</strong></span>
          <span class="orbyt-ab-pill" title="Word count">Words: <strong>${formatCompact(audit.words)}</strong></span>
          <span class="orbyt-ab-pill" title="Meta description">Meta: <strong>${audit.hasMeta ? "OK" : "Missing"}</strong></span>
        </div>

        <div class="orbyt-ab-center" id="orbyt-ab-metrics-wrap">
          <span class="orbyt-ab-pill">DR: <strong id="orbyt-ab-dr">--</strong></span>
          <span class="orbyt-ab-pill">UR: <strong id="orbyt-ab-ur">--</strong></span>
          <span class="orbyt-ab-pill">BL: <strong id="orbyt-ab-bl">--</strong></span>
          <span class="orbyt-ab-pill">RD: <strong id="orbyt-ab-rd">--</strong></span>
          <span class="orbyt-ab-pill">Traffic: <strong id="orbyt-ab-tr">--</strong></span>
          <span class="orbyt-ab-pill">KW: <strong id="orbyt-ab-kw">--</strong></span>
          <span class="orbyt-ab-status" id="orbyt-ab-status"></span>
        </div>

        <div class="orbyt-ab-right">
          <span class="orbyt-ab-pill orbyt-ab-pill-gold" id="orbyt-ab-credits">Credits: <strong>--</strong></span>
          <button type="button" class="orbyt-ab-btn" id="orbyt-ab-fetch">Check Metrics</button>
          <a class="orbyt-ab-btn orbyt-ab-btn-dark" id="orbyt-ab-open" href="${defaultExplorerUrl}" target="_blank" rel="noopener">Site Explorer</a>
          <button type="button" class="orbyt-ab-close" id="orbyt-ab-close" title="Hide bar on this page">x</button>
        </div>
      </div>
    `;

    document.documentElement.appendChild(root);

    // Push page down slightly so fixed bar does not overlap page header
    const barHeight = root.offsetHeight || 42;
    const prevMargin = parseInt(window.getComputedStyle(document.body).marginTop || "0", 10) || 0;
    document.body.style.marginTop = `${prevMargin + barHeight}px`;

    const fetchBtn = root.querySelector("#orbyt-ab-fetch");
    const statusEl = root.querySelector("#orbyt-ab-status");
    const creditsEl = root.querySelector("#orbyt-ab-credits");
    const openLink = root.querySelector("#orbyt-ab-open");
    const closeBtn = root.querySelector("#orbyt-ab-close");

    function updateCreditsPill(credits) {
      if (!creditsEl || !credits) return;
      const total =
        typeof credits.totalAvailable === "number"
          ? credits.totalAvailable
          : typeof credits.totalCredits === "number"
            ? credits.totalCredits
            : null;
      if (total !== null) {
        creditsEl.innerHTML = `Credits: <strong>${total.toLocaleString()}</strong>`;
      }
    }

    async function runLookup() {
      if (!fetchBtn || !statusEl) return;
      fetchBtn.disabled = true;
      fetchBtn.textContent = "Checking...";
      statusEl.className = "orbyt-ab-status";
      statusEl.textContent = "";

      const res = await requestMetrics(currentUrl);
      fetchBtn.disabled = false;
      fetchBtn.textContent = "Check Metrics";

      if (res.openInAhrefsUrl && openLink) {
        openLink.href = res.openInAhrefsUrl;
      }
      if (res.credits) {
        updateCreditsPill(res.credits);
      }

      if (!res.ok) {
        statusEl.className = "orbyt-ab-status orbyt-ab-status-err";
        statusEl.textContent = res.error || "Sign in on tools.orbytrush.com";
        return;
      }

      if (!res.metricsAvailable || !res.metrics) {
        statusEl.className = "orbyt-ab-status";
        statusEl.textContent = res.reason || "Open Site Explorer for full report";
        return;
      }

      const m = res.metrics;
      root.querySelector("#orbyt-ab-dr").textContent = m.dr ?? "--";
      root.querySelector("#orbyt-ab-ur").textContent = m.ur ?? "--";
      root.querySelector("#orbyt-ab-bl").textContent = formatCompact(m.backlinks);
      root.querySelector("#orbyt-ab-rd").textContent = formatCompact(m.refDomains);
      root.querySelector("#orbyt-ab-tr").textContent = formatCompact(m.organicTraffic);
      root.querySelector("#orbyt-ab-kw").textContent = formatCompact(m.organicKeywords);
      statusEl.textContent = res.cached ? "Cached (0 credits)" : "Updated (-1 credit)";
    }

    fetchBtn?.addEventListener("click", runLookup);
    closeBtn?.addEventListener("click", () => {
      root.remove();
      document.body.style.marginTop = `${prevMargin}px`;
    });

    requestCredits().then((c) => {
      if (c && c.ok) updateCreditsPill(c);
    });

    if (autoFetch) {
      runLookup();
    }
  }

  function isGoogleSearchPage() {
    return (
      /(^|\.)google\.[a-z.]+$/i.test(host) &&
      window.location.pathname.startsWith("/search")
    );
  }

  function injectSerpOverlays() {
    if (!isGoogleSearchPage()) return;

    const resultLinks = document.querySelectorAll("div#search a > h3");
    resultLinks.forEach((h3) => {
      const anchor = h3.closest("a");
      if (!anchor || !anchor.href) return;
      const href = anchor.href;
      if (!/^https?:\/\//i.test(href) || href.includes("google.")) return;

      const container = anchor.closest("div.g") || anchor.closest("div[data-hveid]") || anchor.parentElement;
      if (!container || container.querySelector(".orbyt-serp-strip")) return;

      const strip = document.createElement("div");
      strip.className = "orbyt-serp-strip";
      const explorerUrl = `https://ahr.orbytrush.com/site-explorer/overview/v2/subdomains/live?target=${encodeURIComponent(
        href
      )}`;

      strip.innerHTML = `
        <span class="orbyt-serp-badge">ORBYT</span>
        <span class="orbyt-ab-pill">DR: <strong data-field="dr">--</strong></span>
        <span class="orbyt-ab-pill">UR: <strong data-field="ur">--</strong></span>
        <span class="orbyt-ab-pill">BL: <strong data-field="bl">--</strong></span>
        <span class="orbyt-ab-pill">RD: <strong data-field="rd">--</strong></span>
        <span class="orbyt-ab-pill">Traffic: <strong data-field="tr">--</strong></span>
        <button type="button" class="orbyt-ab-btn" data-action="check">Check</button>
        <a class="orbyt-ab-btn orbyt-ab-btn-dark" href="${explorerUrl}" target="_blank" rel="noopener">Site Explorer</a>
        <span class="orbyt-ab-status" data-field="msg"></span>
      `;

      const checkBtn = strip.querySelector('[data-action="check"]');
      const msgEl = strip.querySelector('[data-field="msg"]');

      checkBtn?.addEventListener("click", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        checkBtn.disabled = true;
        checkBtn.textContent = "...";
        if (msgEl) msgEl.textContent = "";

        const res = await requestMetrics(href);
        checkBtn.disabled = false;
        checkBtn.textContent = "Check";

        if (!res.ok) {
          if (msgEl) {
            msgEl.className = "orbyt-ab-status orbyt-ab-status-err";
            msgEl.textContent = res.error || "Sign in required";
          }
          return;
        }
        if (!res.metricsAvailable || !res.metrics) {
          if (msgEl) msgEl.textContent = res.reason || "Use Site Explorer";
          return;
        }
        const m = res.metrics;
        strip.querySelector('[data-field="dr"]').textContent = m.dr ?? "--";
        strip.querySelector('[data-field="ur"]').textContent = m.ur ?? "--";
        strip.querySelector('[data-field="bl"]').textContent = formatCompact(m.backlinks);
        strip.querySelector('[data-field="rd"]').textContent = formatCompact(m.refDomains);
        strip.querySelector('[data-field="tr"]').textContent = formatCompact(m.organicTraffic);
      });

      container.appendChild(strip);
    });
  }

  function init() {
    chrome.storage.local.get(STORAGE_DEFAULTS, (prefs) => {
      if (prefs.orbytBarEnabled && !isGoogleSearchPage()) {
        mountTopBar(Boolean(prefs.orbytAutoFetch));
      }
      if (prefs.orbytSerpEnabled && isGoogleSearchPage()) {
        injectSerpOverlays();
        const observer = new MutationObserver(() => injectSerpOverlays());
        observer.observe(document.body, { childList: true, subtree: true });
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
