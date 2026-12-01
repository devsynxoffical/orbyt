import type { ServerResponse, IncomingMessage } from "http";
import httpProxy from "http-proxy";
import {
  isAllowedRedirectHost,
  rewriteLocationToProxy,
} from "./url-allowlist.js";

export type ProxySession = {
  id: string;
  userId: string;
  toolId: string;
  toolAccountId: string;
  toolSlug: string;
  upstream: string;
  cookieHeader: string;
  allowedHosts: string[];
  expiresAt: number;
  lastAccessCheckAt: number;
  creditsEnabled: boolean;
  creditCostPerAction: number;
  dailyCreditLimit: number | null;
  dashboardUrl: string;
};

const sessions = new Map<string, ProxySession>();

export function cacheProxySession(session: ProxySession) {
  sessions.set(session.id, session);
  return session;
}

export function getCachedProxySession(id: string | undefined): ProxySession | null {
  if (!id) return null;
  const session = sessions.get(id);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(id);
    return null;
  }
  return session;
}

export function dropCachedProxySession(id: string) {
  sessions.delete(id);
}

export function dropCachedSessionsMatching(predicate: (s: ProxySession) => boolean) {
  for (const [id, session] of sessions.entries()) {
    if (predicate(session)) sessions.delete(id);
  }
}

function buildCreditsBarSnippet(dashboardUrl: string): string {
  const safeUrl = dashboardUrl.replace(/\/$/, "") + "/dashboard/credits";
  return `
<script>
(function(){
  if (window !== window.top || document.getElementById('orbyt-credits-bar')) return;
  var bar = document.createElement('div');
  bar.id = 'orbyt-credits-bar';
  bar.setAttribute('style', [
    'position:fixed',
    'top:10px',
    'left:50%',
    'transform:translateX(-50%)',
    'z-index:2147483647',
    'display:flex',
    'align-items:center',
    'gap:10px',
    'background:#FACC15',
    'color:#171717',
    'font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
    'font-size:12px',
    'font-weight:700',
    'padding:6px 12px',
    'border-radius:10px',
    'box-shadow:0 6px 20px rgba(0,0,0,0.18)',
    'border:1px solid rgba(23,23,23,0.15)',
    'line-height:1.2'
  ].join(';'));

  bar.innerHTML =
    '<span style="background:#171717;color:#FACC15;padding:2px 7px;border-radius:6px;font-size:11px;letter-spacing:0.02em;">Orbyt Rush</span>' +
    '<span id="orbyt-credits-text">Loading credits...</span>' +
    '<a href="${safeUrl}" target="_blank" rel="noopener" style="background:#171717;color:#ffffff;text-decoration:none;padding:3px 9px;border-radius:6px;font-size:11px;">Top Up</a>' +
    '<button id="orbyt-credits-hide" type="button" title="Minimize" style="background:transparent;border:none;color:#171717;cursor:pointer;font-weight:800;font-size:13px;padding:0 2px;">x</button>';

  function attach() {
    if (!document.body || document.getElementById('orbyt-credits-bar')) return;
    document.body.appendChild(bar);
    var hideBtn = document.getElementById('orbyt-credits-hide');
    if (hideBtn) {
      hideBtn.addEventListener('click', function() { bar.style.display = 'none'; });
    }
    refresh();
  }

  function refresh() {
    fetch('/__orbyt/credits', { credentials: 'include', cache: 'no-store' })
      .then(function(r) { return r.ok ? r.json() : null; })
      .then(function(d) {
        if (!d) return;
        var el = document.getElementById('orbyt-credits-text');
        if (!el) return;
        var limitText = d.dailyLimit != null ? (' | Today: ' + d.usedToday + '/' + d.dailyLimit) : (' | Used Today: ' + d.usedToday);
        el.textContent = 'Credits Remaining: ' + d.totalAvailable + limitText;
      })
      .catch(function(){});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attach);
  } else {
    attach();
  }
  setInterval(refresh, 15000);
})();
</script>`;
}

const proxy = httpProxy.createProxyServer({
  changeOrigin: true,
  secure: true,
  xfwd: true,
  selfHandleResponse: true,
});

proxy.on("proxyRes", (proxyRes, req, res) => {
  const headers = { ...proxyRes.headers };
  delete headers["set-cookie"];
  delete headers["content-security-policy"];
  delete headers["content-security-policy-report-only"];
  delete headers["x-frame-options"];

  const metaReq = req as IncomingMessage & {
    __gbSession?: ProxySession;
    __gbOnToolHost?: boolean;
  };
  const session = metaReq.__gbSession;
  const onToolHost = Boolean(metaReq.__gbOnToolHost);

  const location = headers.location;
  if (session && typeof location === "string") {
    if (
      !isAllowedRedirectHost(location, session.upstream, session.allowedHosts)
    ) {
      delete headers.location;
    } else {
      const prefix = onToolHost ? "" : `/proxy/${session.toolSlug}`;
      const rewritten = rewriteLocationToProxy(
        location,
        session.upstream,
        prefix
      );
      if (rewritten) {
        headers.location = rewritten;
      }
    }
  }

  const contentType = String(headers["content-type"] ?? "").toLowerCase();
  const shouldInjectBar =
    Boolean(session?.creditsEnabled) &&
    contentType.includes("text/html") &&
    !headers["content-encoding"] &&
    (proxyRes.statusCode ?? 200) >= 200 &&
    (proxyRes.statusCode ?? 200) < 300;

  if (!shouldInjectBar) {
    res.writeHead(proxyRes.statusCode ?? 200, headers);
    proxyRes.pipe(res);
    return;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const MAX_INJECT_BYTES = 4 * 1024 * 1024;

  proxyRes.on("data", (chunk: Buffer) => {
    totalBytes += chunk.length;
    if (totalBytes <= MAX_INJECT_BYTES) {
      chunks.push(chunk);
    }
  });

  proxyRes.on("end", () => {
    const snippet = buildCreditsBarSnippet(
      session?.dashboardUrl || "https://tools.orbytrush.com"
    );
    let html = Buffer.concat(chunks).toString("utf8");
    const closeBodyIdx = html.lastIndexOf("</body>");
    if (closeBodyIdx >= 0) {
      html =
        html.slice(0, closeBodyIdx) + snippet + html.slice(closeBodyIdx);
    } else {
      html += snippet;
    }

    const outBuf = Buffer.from(html, "utf8");
    delete headers["content-length"];
    delete headers["transfer-encoding"];
    headers["content-length"] = String(outBuf.length);
    res.writeHead(proxyRes.statusCode ?? 200, headers);
    res.end(outBuf);
  });

  proxyRes.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
    }
    res.end("Upstream read error");
  });
});

export function proxyRequest(
  req: IncomingMessage,
  res: ServerResponse,
  session: ProxySession,
  targetPath: string,
  onToolHost = false
) {
  const upstream = new URL(session.upstream);
  // Prefer the browser query string; strip any Fastify-matched path noise.
  const rawUrl = req.url ?? "";
  const queryIndex = rawUrl.indexOf("?");
  const query = queryIndex >= 0 ? rawUrl.slice(queryIndex) : "";
  const normalizedPath = targetPath.startsWith("/") ? targetPath : `/${targetPath}`;

  // Block logout and account termination requests to protect shared proxy sessions
  const lowerPath = normalizedPath.toLowerCase();
  if (
    lowerPath === "/logout" ||
    lowerPath.startsWith("/logout/") ||
    lowerPath === "/signout" ||
    lowerPath.startsWith("/signout/") ||
    lowerPath.includes("/auth/logout") ||
    lowerPath.includes("/user/logout") ||
    lowerPath.includes("/api/auth/signout")
  ) {
    res.writeHead(302, {
      Location: onToolHost ? "/" : `/proxy/${session.toolSlug}/`,
    });
    res.end();
    return;
  }

  const target = `${upstream.origin}${normalizedPath}${query}`;

  const metaReq = req as IncomingMessage & {
    __gbSession?: ProxySession;
    __gbOnToolHost?: boolean;
  };
  metaReq.__gbSession = session;
  metaReq.__gbOnToolHost = onToolHost;

  req.headers.cookie = session.cookieHeader;
  req.headers.host = upstream.host;
  delete req.headers["accept-encoding"];
  delete req.headers.authorization;

  proxy.web(req, res, { target, changeOrigin: true, ignorePath: true }, (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
      res.end(`Proxy error: ${err?.message ?? "unknown"}`);
    }
  });
}

setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (session.expiresAt < now) sessions.delete(id);
  }
}, 5 * 60 * 1000);
