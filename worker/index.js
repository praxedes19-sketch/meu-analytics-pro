/**
 * Meu Analytics Pro — Cloudflare Worker + D1 SQLite (24/7, HTTPS, Auto-Domínio)
 *
 * Recursos:
 * - 1 única tag universal (/tracker.js) para todos os seus sites
 * - Auto-cadastro automático de qualquer domínio novo ao receber a 1ª visita
 * - Geolocalização nativa na borda da Cloudflare (request.cf.country & city)
 * - API 100% compatível com o dashboard web premium e futuro APK Android
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const COUNTRY_NAMES_PT = {
  BR: "Brasil", US: "Estados Unidos", PT: "Portugal", AR: "Argentina",
  ES: "Espanha", MX: "México", CO: "Colômbia", CL: "Chile", PE: "Peru",
  UY: "Uruguai", PY: "Paraguai", DE: "Alemanha", FR: "França",
  GB: "Reino Unido", IT: "Itália", CA: "Canadá", JP: "Japão",
  AO: "Angola", MZ: "Moçambique", CH: "Suíça", NL: "Países Baixos",
  IN: "Índia", AU: "Austrália", IE: "Irlanda", BE: "Bélgica",
  AT: "Áustria", PL: "Polônia", SE: "Suécia", NO: "Noruega",
  DK: "Dinamarca", FI: "Finlândia", RU: "Rússia", UA: "Ucrânia",
  TR: "Turquia", ZA: "África do Sul", KR: "Coreia do Sul", CN: "China",
  RO: "Romênia", CZ: "República Tcheca", GR: "Grécia", HU: "Hungria",
  UN: "Desconhecido",
};

const SEARCH_ENGINES = [
  ["google.", "Google"],
  ["googlequicksearchbox", "Google (App)"],
  ["bing.com", "Bing"],
  ["duckduckgo.com", "DuckDuckGo"],
  ["yahoo.", "Yahoo"],
  ["yandex.", "Yandex"],
  ["ecosia.org", "Ecosia"],
  ["brave.com", "Brave Search"],
  ["qwant.com", "Qwant"],
  ["startpage.com", "Startpage"],
  ["baidu.com", "Baidu"],
];

const SOCIAL_NETWORKS = [
  ["instagram.com", "Instagram"],
  ["com.instagram", "Instagram"],
  ["facebook.com", "Facebook"],
  ["fb.com", "Facebook"],
  ["com.facebook", "Facebook"],
  ["t.co", "X (Twitter)"],
  ["twitter.com", "X (Twitter)"],
  ["x.com", "X (Twitter)"],
  ["youtube.com", "YouTube"],
  ["youtu.be", "YouTube"],
  ["tiktok.com", "TikTok"],
  ["linkedin.com", "LinkedIn"],
  ["pinterest.", "Pinterest"],
  ["pin.it", "Pinterest"],
  ["com.pinterest", "Pinterest"],
  ["reddit.com", "Reddit"],
  ["threads.net", "Threads"],
  ["bsky.app", "Bluesky"],
  ["whatsapp.com", "WhatsApp"],
  ["com.whatsapp", "WhatsApp"],
  ["t.me", "Telegram"],
  ["telegram.", "Telegram"],
];

const SEARCH_QUERY_PARAMS = ["q", "s", "search", "query", "keyword", "term", "p", "busca"];

// ----------------------------- Utilitários ---------------------------------

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      ...CORS_HEADERS,
    },
  });
}

function utcNowIso(date = new Date()) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function normalizeDomain(raw) {
  if (!raw) return "";
  let d = String(raw).trim().toLowerCase();
  d = d.replace(/^https?:\/\//, "");
  d = d.split("/")[0].split("?")[0].split("#")[0].split(":")[0].trim();
  if (d.startsWith("www.")) d = d.slice(4);
  return d;
}

function prettifyDomainName(domain) {
  const base = domain.split(".")[0] || domain;
  return base
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .slice(0, 80);
}

function generateSiteKey() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return (
    "ma_" +
    Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
  );
}

function countryCodeToFlag(code) {
  const c = (code || "").toUpperCase();
  if (c.length !== 2 || !/^[A-Z]{2}$/.test(c)) return "🌐";
  return (
    String.fromCodePoint(c.charCodeAt(0) + 127397) +
    String.fromCodePoint(c.charCodeAt(1) + 127397)
  );
}

function getCountryName(code) {
  const c = (code || "UN").toUpperCase();
  if (COUNTRY_NAMES_PT[c]) return COUNTRY_NAMES_PT[c];
  try {
    const dn = new Intl.DisplayNames(["pt-BR"], { type: "region" });
    return dn.of(c) || c;
  } catch {
    return c === "UN" ? "Desconhecido" : c;
  }
}

async function computeVisitorHash(ip, ua, siteKey) {
  const daySalt = new Date().toISOString().slice(0, 10);
  const raw = `${ip}|${ua}|${siteKey}|${daySalt}`;
  const data = new TextEncoder().encode(raw);
  const hashBuf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 24);
}

function extractPath(urlOrPath) {
  if (!urlOrPath) return "/";
  try {
    const u = new URL(urlOrPath, "https://placeholder.local");
    const p = u.pathname || "/";
    return (p.startsWith("/") ? p : "/" + p).slice(0, 250);
  } catch {
    return "/";
  }
}

const BOT_UA_REGEX =
  /bot|crawl|spider|slurp|mediapartners|adsbot|facebookexternalhit|meta-externalagent|whatsapp|telegrambot|discordbot|twitterbot|linkedinbot|pinterest|lighthouse|pagespeed|headlesschrome|phantomjs|puppeteer|playwright|python-requests|curl\/|wget\/|ahrefs|semrush|mj12bot|dotbot|bytespider|gptbot|claudebot|applebot|bingpreview|duckduckbot|yandex/i;

function isBotUserAgent(ua) {
  if (!ua || ua.trim().length < 8) return true;
  return BOT_UA_REGEX.test(ua);
}

function parseUserAgent(ua) {
  const s = (ua || "").toLowerCase();
  let device = "Desktop";
  if (/ipad|tablet|playbook|silk/.test(s)) device = "Tablet";
  else if (/mobile|iphone|android|windows phone/.test(s)) device = "Mobile";

  let browser = "Outro";
  if (s.includes("edg/") || s.includes("edge/")) browser = "Edge";
  else if (s.includes("opr/") || s.includes("opera")) browser = "Opera";
  else if (s.includes("firefox/") || s.includes("fxios")) browser = "Firefox";
  else if (s.includes("chrome/") || s.includes("crios")) browser = "Chrome";
  else if (s.includes("safari/")) browser = "Safari";

  let os = "Outro";
  if (s.includes("windows")) os = "Windows";
  else if (s.includes("android")) os = "Android";
  else if (/iphone|ipad|ios/.test(s)) os = "iOS";
  else if (s.includes("mac os") || s.includes("macintosh")) os = "macOS";
  else if (s.includes("linux")) os = "Linux";

  return { device, browser, os };
}

function parseSourceAndSearch(pageUrl, referrer, siteDomain) {
  let searchQuery = "";
  let utmSource = "";

  if (pageUrl) {
    try {
      const u = new URL(pageUrl, "https://placeholder.local");
      for (const key of SEARCH_QUERY_PARAMS) {
        const val = (u.searchParams.get(key) || "").trim();
        if (val) {
          searchQuery = val.slice(0, 120);
          break;
        }
      }
      utmSource = (u.searchParams.get("utm_source") || "").trim().slice(0, 60);
    } catch {}
  }

  const refClean = (referrer || "").trim();
  if (refClean) {
    try {
      const ru = new URL(refClean);
      let refHost = (ru.hostname || "").toLowerCase();
      if (refHost.startsWith("www.")) refHost = refHost.slice(4);

      if (!searchQuery && ru.search) {
        for (const key of SEARCH_QUERY_PARAMS) {
          const val = (ru.searchParams.get(key) || "").trim();
          if (val) {
            searchQuery = val.slice(0, 120);
            break;
          }
        }
      }

      if (refHost && refHost !== siteDomain && !refHost.endsWith("." + siteDomain)) {
        for (const [pattern, name] of SEARCH_ENGINES) {
          if (refHost.includes(pattern)) {
            return { source: name, category: "search", searchQuery };
          }
        }
        for (const [pattern, name] of SOCIAL_NETWORKS) {
          if (refHost.includes(pattern)) {
            return { source: name, category: "social", searchQuery };
          }
        }
        return { source: refHost, category: "referral", searchQuery };
      }
    } catch {}
  }

  if (utmSource) {
    const low = utmSource.toLowerCase();
    const cap = utmSource.charAt(0).toUpperCase() + utmSource.slice(1);
    if (["google", "bing", "seo", "organic"].includes(low)) {
      return { source: cap, category: "search", searchQuery };
    }
    if (["instagram", "facebook", "tiktok", "youtube", "whatsapp", "twitter", "x", "pinterest", "telegram", "reddit", "threads"].includes(low)) {
      return { source: cap, category: "social", searchQuery };
    }
    return { source: cap, category: "campaign", searchQuery };
  }

  return { source: "Direto", category: "direct", searchQuery };
}

function pctChange(current, previous) {
  if (previous <= 0) return current > 0 ? 100.0 : 0.0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

// ----------------------------- Tracker Universal ---------------------------

const TRACKER_JS = `/* Meu Analytics Pro — Tag Universal (Auto-Domínio, Zero Cookies, SPA-Ready) */
(function () {
  try {
    var script = document.currentScript;
    if (!script) return;
    var siteKey = script.getAttribute("data-site-key") || "";
    var domain = script.getAttribute("data-domain") || window.location.hostname;
    var endpoint = script.getAttribute("data-endpoint");
    if (!endpoint) {
      var srcUrl = new URL(script.src);
      endpoint = srcUrl.origin + "/api/collect";
    }

    var sessionKey = "__ma_sid_" + (siteKey || domain);
    var sessionId = "";
    try {
      sessionId = sessionStorage.getItem(sessionKey) || "";
      if (!sessionId) {
        sessionId = Math.random().toString(36).slice(2) + Date.now().toString(36);
        sessionStorage.setItem(sessionKey, sessionId);
      }
    } catch (e) {
      sessionId = "anon_" + Date.now().toString(36);
    }

    var lastPath = "";
    var heartbeatUrl = endpoint.replace("/api/collect", "/api/heartbeat");

    function postBeacon(targetUrl, obj) {
      var data = JSON.stringify(obj);
      if (navigator.sendBeacon) {
        var blob = new Blob([data], { type: "text/plain;charset=UTF-8" });
        navigator.sendBeacon(targetUrl, blob);
      } else {
        fetch(targetUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: data,
          keepalive: true,
          mode: "cors"
        }).catch(function () {});
      }
    }

    function sendHit(customUrl) {
      var url = customUrl || window.location.href;
      if (url === lastPath) return;
      lastPath = url;

      postBeacon(endpoint, {
        site_key: siteKey,
        domain: domain,
        url: url,
        title: document.title || "",
        referrer: document.referrer || "",
        session_id: sessionId,
        screen_width: window.innerWidth || 0
      });
    }

    sendHit();

    // Heartbeat a cada 30s enquanto o visitante permanece no site
    setInterval(function () {
      postBeacon(heartbeatUrl, {
        session_id: sessionId,
        domain: domain,
        url: window.location.href,
        action: "ping"
      });
    }, 30000);

    // Avisa na hora que o visitante fechar a aba ou sair do site
    function sendLeave() {
      postBeacon(heartbeatUrl, {
        session_id: sessionId,
        domain: domain,
        action: "leave"
      });
    }
    window.addEventListener("pagehide", sendLeave);
    window.addEventListener("beforeunload", sendLeave);

    var origPush = history.pushState;
    if (origPush) {
      history.pushState = function () {
        origPush.apply(this, arguments);
        setTimeout(function () { sendHit(); }, 50);
      };
      window.addEventListener("popstate", function () {
        setTimeout(function () { sendHit(); }, 50);
      });
    }
  } catch (err) {}
})();
`;

// ----------------------------- Handlers API --------------------------------

async function handleCollect(request, env) {
  let payload;
  try {
    const raw = await request.text();
    payload = JSON.parse(raw);
  } catch {
    return jsonResponse({ detail: "JSON inválido." }, 400);
  }

  let site = null;
  const siteKey = (payload.site_key || "").trim();

  if (siteKey) {
    site = await env.DB.prepare("SELECT * FROM sites WHERE site_key = ?")
      .bind(siteKey)
      .first();
  }

  // Detecção automática de domínio (payload.domain -> Origin -> Referer)
  let domain = normalizeDomain(payload.domain);
  if (!domain) {
    const originHdr = request.headers.get("origin") || request.headers.get("referer") || "";
    domain = normalizeDomain(originHdr);
  }

  // Ignora domínios de preview/staging (.pages.dev, .workers.dev, localhost)
  if (
    domain &&
    (domain.endsWith(".pages.dev") ||
      domain.endsWith(".workers.dev") ||
      domain === "localhost" ||
      domain === "127.0.0.1")
  ) {
    return jsonResponse({ ok: true, ignored: "preview-domain" });
  }

  let isNewDomain = false;
  if (!site && domain) {
    site = await env.DB.prepare("SELECT * FROM sites WHERE domain = ?")
      .bind(domain)
      .first();

    // Auto-cadastro automático! Qualquer domínio novo aparece sozinho no painel
    if (!site && (domain.includes(".") || domain === "localhost")) {
      const newKey = generateSiteKey();
      const nowIso = utcNowIso();
      const autoName = prettifyDomainName(domain);
      const ins = await env.DB.prepare(
        "INSERT OR IGNORE INTO sites (name, domain, site_key, created_at) VALUES (?, ?, ?, ?)"
      )
        .bind(autoName, domain, newKey, nowIso)
        .run();
      if (ins.meta.changes > 0) isNewDomain = true;

      site = await env.DB.prepare("SELECT * FROM sites WHERE domain = ?")
        .bind(domain)
        .first();
    }
  }

  if (!site) {
    return jsonResponse(
      { detail: "Não foi possível identificar o domínio do site." },
      400
    );
  }

  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "0.0.0.0";

  const ua = request.headers.get("user-agent") || "";
  if (isBotUserAgent(ua)) {
    return jsonResponse({ ok: true, ignored: "bot" });
  }
  const { device, browser, os } = parseUserAgent(ua);
  const { source, category, searchQuery: parsedQuery } = parseSourceAndSearch(
    payload.url || "/",
    payload.referrer || "",
    site.domain
  );
  const searchQuery = String(payload.search_query || parsedQuery || "").trim().slice(0, 120);

  // Geolocalização nativa Cloudflare Edge (100% grátis e instantânea!)
  const cf = request.cf || {};
  const countryCode = String(cf.country || "UN").toUpperCase();
  const countryName = getCountryName(countryCode);
  const city = String(cf.city || "").slice(0, 80);

  const visitorHash = await computeVisitorHash(clientIp, ua, site.site_key);
  const sessionId = String(payload.session_id || visitorHash).slice(0, 48);
  const path = extractPath(payload.url || "/");
  const nowIso = utcNowIso();

  await env.DB.prepare(
    `INSERT INTO pageviews (
      site_id, visitor_hash, session_id, path, title, referrer,
      source, source_category, search_query, country_code, country_name,
      city, device_type, browser, os, screen_width, is_simulated, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  )
    .bind(
      site.id,
      visitorHash,
      sessionId,
      path,
      String(payload.title || "").slice(0, 180),
      String(payload.referrer || "").slice(0, 300),
      source,
      category,
      searchQuery,
      countryCode,
      countryName,
      city,
      device,
      browser,
      os,
      Math.max(0, parseInt(payload.screen_width || 0, 10) || 0),
      nowIso
    )
    .run();

  await env.DB.prepare(
    `INSERT INTO live_sessions (
      session_id, site_id, visitor_hash, path, source, source_category,
      country_code, country_name, city, device_type, browser, last_seen_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      path=excluded.path,
      last_seen_at=excluded.last_seen_at`
  )
    .bind(
      sessionId,
      site.id,
      visitorHash,
      path,
      source,
      category,
      countryCode,
      countryName,
      city,
      device,
      browser,
      nowIso
    )
    .run();

  // Dispara alertas inteligentes conforme configurações do usuário
  try {
    await triggerVisitNotifications(env, {
      site,
      isNewDomain,
      countryCode,
      countryName,
      city,
      source,
      path,
      nowIso,
    });
  } catch {}

  return jsonResponse({
    ok: true,
    domain: site.domain,
    country: countryCode,
    recorded_at: nowIso,
  });
}

// ----------------------------- Notificações & FCM --------------------------

let _fcmTokenCache = { token: "", expiresAt: 0 };

function base64UrlEncode(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToArrayBuffer(pem) {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\\n/g, "")
    .replace(/\s+/g, "");
  const binary = atob(clean);
  const buf = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i);
  return buf.buffer;
}

async function getFirebaseAccessToken(env) {
  if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY || !env.FIREBASE_PROJECT_ID) {
    return null;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (_fcmTokenCache.token && _fcmTokenCache.expiresAt > nowSec + 60) {
    return _fcmTokenCache.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: env.FIREBASE_CLIENT_EMAIL,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(env.FIREBASE_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned)
  );
  const jwt = `${unsigned}.${base64UrlEncode(sig)}`;

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });
  if (!resp.ok) return null;
  const data = await resp.json();
  if (data.access_token) {
    _fcmTokenCache = {
      token: data.access_token,
      expiresAt: nowSec + Number(data.expires_in || 3500),
    };
    return data.access_token;
  }
  return null;
}

async function sendFcmPushToAll(env, title, body, notifId) {
  try {
    const accessToken = await getFirebaseAccessToken(env);
    if (!accessToken) return;

    const { results } = await env.DB.prepare("SELECT token FROM fcm_tokens LIMIT 50").all();
    if (!results || !results.length) return;

    const fcmUrl = `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`;
    await Promise.all(
      results.map(async ({ token }) => {
        try {
          const r = await fetch(fcmUrl, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              message: {
                token,
                data: {
                  title: String(title || ""),
                  body: String(body || ""),
                  notif_id: String(notifId || 0),
                },
                android: {
                  priority: "HIGH",
                },
              },
            }),
          });
          if (r.status === 404 || r.status === 410) {
            await env.DB.prepare("DELETE FROM fcm_tokens WHERE token = ?").bind(token).run();
          }
        } catch {}
      })
    );
  } catch {}
}

async function handleRegisterFcmToken(request, env) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ detail: "JSON inválido." }, 400);
  }
  const token = String(body.token || "").trim();
  if (!token || token.length < 20) {
    return jsonResponse({ detail: "Token FCM inválido." }, 400);
  }
  const deviceName = String(body.device_name || "").slice(0, 80);
  await env.DB.prepare(
    `INSERT INTO fcm_tokens (token, device_name, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(token) DO UPDATE SET device_name=excluded.device_name, updated_at=excluded.updated_at`
  )
    .bind(token, deviceName, utcNowIso())
    .run();
  return jsonResponse({ ok: true });
}

async function getNotificationSettings(env) {
  const row = await env.DB.prepare(
    "SELECT * FROM notification_settings WHERE id = 1"
  ).first();
  if (row) {
    return {
      enabled: Boolean(row.enabled),
      notify_new_visit: Boolean(row.notify_new_visit),
      notify_new_domain: Boolean(row.notify_new_domain),
      notify_milestones: Boolean(row.notify_milestones),
      notify_daily_summary: Boolean(row.notify_daily_summary),
      notify_downtime: Boolean(row.notify_downtime),
      sound_enabled: Boolean(row.sound_enabled),
      daily_hour_brt: Number(row.daily_hour_brt ?? 21),
    };
  }
  return {
    enabled: true,
    notify_new_visit: true,
    notify_new_domain: true,
    notify_milestones: true,
    notify_daily_summary: true,
    notify_downtime: true,
    sound_enabled: false,
    daily_hour_brt: 21,
  };
}

async function createNotification(env, { siteId = null, type, title, body, nowIso = null }) {
  const ts = nowIso || utcNowIso();
  const res = await env.DB.prepare(
    "INSERT INTO notifications (site_id, type, title, body, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)"
  )
    .bind(siteId, type, title, body, ts)
    .run();
  const id = res.meta.last_row_id;
  await sendFcmPushToAll(env, title, body, id);
  return id;
}

async function triggerVisitNotifications(env, ctx) {
  // 0. Limpeza automática de sessões antigas (> 1h) para manter o banco D1 sempre leve
  try {
    const oneHourAgo = utcNowIso(new Date(Date.now() - 60 * 60 * 1000));
    await env.DB.prepare("DELETE FROM live_sessions WHERE last_seen_at < ?")
      .bind(oneHourAgo)
      .run();
  } catch {}

  const settings = await getNotificationSettings(env);
  if (!settings.enabled) return;

  const { site, isNewDomain, countryCode, countryName, city, source, path, nowIso } = ctx;
  const flag = countryCodeToFlag(countryCode);

  // 1. Novo domínio detectado automaticamente
  if (isNewDomain && settings.notify_new_domain) {
    await createNotification(env, {
      siteId: site.id,
      type: "new_domain",
      title: `🌐 Novo domínio conectado: ${site.domain}`,
      body: `Primeira visita recebida de ${flag} ${countryName}${city ? ` (${city})` : ""} via ${source}.`,
      nowIso,
    });
  }

  // 2. Metas diárias (10, 50, 100, 250, 500, 1000, 2500, 5000) + Pico online
  if (settings.notify_milestones) {
    const todayPrefix = nowIso.slice(0, 10);
    const countRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM pageviews WHERE site_id = ? AND is_simulated = 0 AND created_at >= ?"
    )
      .bind(site.id, `${todayPrefix}T00:00:00Z`)
      .first();
    const todayCount = Number(countRow?.cnt || 0);
    const milestones = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
    if (milestones.includes(todayCount)) {
      await createNotification(env, {
        siteId: site.id,
        type: "milestone",
        title: `🎉 ${site.domain} bateu ${todayCount} visitas hoje!`,
        body: `Seu site atingiu a marca de ${todayCount} visualizações reais hoje.`,
        nowIso,
      });
    }

    // Pico online nos últimos 5 min (avisa a cada 15 min no máximo)
    const fiveMinAgo = utcNowIso(new Date(Date.now() - 5 * 60 * 1000));
    const onlineRow = await env.DB.prepare(
      "SELECT COUNT(DISTINCT visitor_hash) AS cnt FROM pageviews WHERE site_id = ? AND is_simulated = 0 AND created_at >= ?"
    )
      .bind(site.id, fiveMinAgo)
      .first();
    const online = Number(onlineRow?.cnt || 0);
    if (online >= 10) {
      const fifteenMinAgo = utcNowIso(new Date(Date.now() - 15 * 60 * 1000));
      const recentSpike = await env.DB.prepare(
        "SELECT id FROM notifications WHERE site_id = ? AND type = 'spike' AND created_at >= ? LIMIT 1"
      )
        .bind(site.id, fifteenMinAgo)
        .first();
      if (!recentSpike) {
        await createNotification(env, {
          siteId: site.id,
          type: "spike",
          title: `🔥 Pico em ${site.domain}: ${online} online agora!`,
          body: `Movimento alto em tempo real no seu site.`,
          nowIso,
        });
      }
    }
  }

  // 3. Alerta a cada nova visita (com trava anti-spam de 45s por site)
  if (settings.notify_new_visit && !isNewDomain) {
    const cooldownAgo = utcNowIso(new Date(Date.now() - 45 * 1000));
    const recentVisitNotif = await env.DB.prepare(
      "SELECT id FROM notifications WHERE site_id = ? AND type = 'new_visit' AND created_at >= ? LIMIT 1"
    )
      .bind(site.id, cooldownAgo)
      .first();
    if (!recentVisitNotif) {
      await createNotification(env, {
        siteId: site.id,
        type: "new_visit",
        title: `${flag} Nova visita em ${site.domain}`,
        body: `${countryName}${city ? ` • ${city}` : ""} • ${source} • ${path}`,
        nowIso,
      });
    }
  }
}

async function handleGetNotifications(env) {
  const [listRes, unreadRow, settings] = await Promise.all([
    env.DB.prepare(
      "SELECT * FROM notifications ORDER BY id DESC LIMIT 40"
    ).all(),
    env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM notifications WHERE is_read = 0"
    ).first(),
    getNotificationSettings(env),
  ]);
  return jsonResponse({
    items: listRes.results || [],
    unread_count: Number(unreadRow?.cnt || 0),
    settings,
  });
}

async function handlePendingNotifications(url, env) {
  const afterId = Math.max(0, parseInt(url.searchParams.get("after_id") || "0", 10) || 0);
  const settings = await getNotificationSettings(env);
  if (!settings.enabled) {
    return jsonResponse({ items: [], latest_id: afterId });
  }
  // Se já existe token FCM registrado, o Firebase já entrega tudo em tempo real — evita duplicação pelo WorkManager
  const fcmRow = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM fcm_tokens").first();
  if (Number(fcmRow?.cnt || 0) > 0) {
    const latestRow = await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS max_id FROM notifications").first();
    return jsonResponse({ items: [], latest_id: Math.max(afterId, Number(latestRow?.max_id || 0)) });
  }
  const { results } = await env.DB.prepare(
    "SELECT id, type, title, body, created_at FROM notifications WHERE id > ? ORDER BY id ASC LIMIT 10"
  )
    .bind(afterId)
    .all();
  const items = results || [];
  const latestId = items.length ? items[items.length - 1].id : afterId;
  return jsonResponse({ items, latest_id: latestId });
}

async function handleMarkNotificationsRead(env) {
  await env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE is_read = 0").run();
  return jsonResponse({ ok: true });
}

async function handleUpdateNotificationSettings(request, env) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ detail: "JSON inválido." }, 400);
  }
  const current = await getNotificationSettings(env);
  const next = {
    enabled: body.enabled !== undefined ? (body.enabled ? 1 : 0) : (current.enabled ? 1 : 0),
    notify_new_visit: body.notify_new_visit !== undefined ? (body.notify_new_visit ? 1 : 0) : (current.notify_new_visit ? 1 : 0),
    notify_new_domain: body.notify_new_domain !== undefined ? (body.notify_new_domain ? 1 : 0) : (current.notify_new_domain ? 1 : 0),
    notify_milestones: body.notify_milestones !== undefined ? (body.notify_milestones ? 1 : 0) : (current.notify_milestones ? 1 : 0),
    notify_daily_summary: body.notify_daily_summary !== undefined ? (body.notify_daily_summary ? 1 : 0) : (current.notify_daily_summary ? 1 : 0),
    notify_downtime: body.notify_downtime !== undefined ? (body.notify_downtime ? 1 : 0) : (current.notify_downtime ? 1 : 0),
    sound_enabled: body.sound_enabled !== undefined ? (body.sound_enabled ? 1 : 0) : (current.sound_enabled ? 1 : 0),
    daily_hour_brt: body.daily_hour_brt !== undefined ? Math.min(23, Math.max(0, parseInt(body.daily_hour_brt, 10) || 21)) : current.daily_hour_brt,
  };
  await env.DB.prepare(
    `INSERT INTO notification_settings (
      id, enabled, notify_new_visit, notify_new_domain, notify_milestones,
      notify_daily_summary, notify_downtime, sound_enabled, daily_hour_brt, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      enabled=excluded.enabled,
      notify_new_visit=excluded.notify_new_visit,
      notify_new_domain=excluded.notify_new_domain,
      notify_milestones=excluded.notify_milestones,
      notify_daily_summary=excluded.notify_daily_summary,
      notify_downtime=excluded.notify_downtime,
      sound_enabled=excluded.sound_enabled,
      daily_hour_brt=excluded.daily_hour_brt,
      updated_at=excluded.updated_at`
  )
    .bind(
      next.enabled,
      next.notify_new_visit,
      next.notify_new_domain,
      next.notify_milestones,
      next.notify_daily_summary,
      next.notify_downtime,
      next.sound_enabled,
      next.daily_hour_brt,
      utcNowIso()
    )
    .run();

  return jsonResponse({ ok: true, settings: await getNotificationSettings(env) });
}

async function handleTestNotification(env) {
  const id = await createNotification(env, {
    type: "test",
    title: "🔔 Teste Meu Analytics Pro",
    body: "Suas notificações nativas estão funcionando perfeitamente!",
  });
  return jsonResponse({ ok: true, id });
}

async function runScheduledChecks(env) {
  // 0. Limpeza automática de sessões antigas (> 1h) para manter o banco D1 sempre leve
  try {
    const oneHourAgo = utcNowIso(new Date(Date.now() - 60 * 60 * 1000));
    await env.DB.prepare("DELETE FROM live_sessions WHERE last_seen_at < ?")
      .bind(oneHourAgo)
      .run();
  } catch {}

  const settings = await getNotificationSettings(env);
  if (!settings.enabled) return;

  const now = new Date();
  const nowIso = utcNowIso(now);
  // Hora atual em Brasília (UTC-3)
  const brtHour = (now.getUTCHours() + 21) % 24;

  // 1. Resumo Diário Automático no horário configurado (padrão 21h BRT)
  if (settings.notify_daily_summary && brtHour === settings.daily_hour_brt) {
    const dayAgo = utcNowIso(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const recentSummary = await env.DB.prepare(
      "SELECT id FROM notifications WHERE type = 'daily_summary' AND created_at >= ? LIMIT 1"
    )
      .bind(utcNowIso(new Date(Date.now() - 20 * 60 * 60 * 1000)))
      .first();

    if (!recentSummary) {
      const statsRow = await env.DB.prepare(
        `SELECT COUNT(*) AS views, COUNT(DISTINCT visitor_hash) AS visitors
         FROM pageviews WHERE is_simulated = 0 AND created_at >= ?`
      )
        .bind(dayAgo)
        .first();
      const topCountry = await env.DB.prepare(
        `SELECT country_code, country_name, COUNT(*) AS cnt
         FROM pageviews WHERE is_simulated = 0 AND created_at >= ?
         GROUP BY country_code, country_name ORDER BY cnt DESC LIMIT 1`
      )
        .bind(dayAgo)
        .first();

      const views = Number(statsRow?.views || 0);
      const visitors = Number(statsRow?.visitors || 0);
      const countryPart = topCountry
        ? ` • Top: ${countryCodeToFlag(topCountry.country_code)} ${topCountry.country_name}`
        : "";
      await createNotification(env, {
        type: "daily_summary",
        title: `📊 Resumo do Dia: ${views} visualizações`,
        body: `${visitors} visitantes únicos nas últimas 24h${countryPart}.`,
        nowIso,
      });
    }
  }

  // 2. Alerta de site parado (tinha visitas nos últimos 7d, mas 0 nas últimas 12h)
  if (settings.notify_downtime) {
    const twelveHoursAgo = utcNowIso(new Date(Date.now() - 12 * 60 * 60 * 1000));
    const sevenDaysAgo = utcNowIso(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    const { results: sites } = await env.DB.prepare(
      `SELECT s.id, s.domain,
        (SELECT COUNT(*) FROM pageviews p WHERE p.site_id = s.id AND p.is_simulated = 0 AND p.created_at >= ?) AS views_7d,
        (SELECT COUNT(*) FROM pageviews p WHERE p.site_id = s.id AND p.is_simulated = 0 AND p.created_at >= ?) AS views_12h
       FROM sites s`
    )
      .bind(sevenDaysAgo, twelveHoursAgo)
      .all();

    for (const s of sites || []) {
      if (Number(s.views_7d) >= 5 && Number(s.views_12h) === 0) {
        const alreadyAlerted = await env.DB.prepare(
          "SELECT id FROM notifications WHERE site_id = ? AND type = 'downtime' AND created_at >= ? LIMIT 1"
        )
          .bind(s.id, twelveHoursAgo)
          .first();
        if (!alreadyAlerted) {
          await createNotification(env, {
            siteId: s.id,
            type: "downtime",
            title: `⚠️ Sem visitas há 12h em ${s.domain}`,
            body: `Verifique se o site ou a tag de rastreamento está online.`,
            nowIso,
          });
        }
      }
    }
  }
}

async function handleHeartbeat(request, env) {
  let payload;
  try {
    payload = JSON.parse(await request.text());
  } catch {
    return jsonResponse({ ok: false }, 400);
  }
  const sessionId = String(payload.session_id || "").trim().slice(0, 48);
  if (!sessionId) return jsonResponse({ ok: false }, 400);

  if (payload.action === "leave") {
    await env.DB.prepare("DELETE FROM live_sessions WHERE session_id = ?")
      .bind(sessionId)
      .run();
    return jsonResponse({ ok: true, action: "left" });
  }

  const nowIso = utcNowIso();
  const path = extractPath(payload.url || "/");
  await env.DB.prepare(
    "UPDATE live_sessions SET last_seen_at = ?, path = ? WHERE session_id = ?"
  )
    .bind(nowIso, path, sessionId)
    .run();
  return jsonResponse({ ok: true, action: "ping" });
}

async function handleResetSiteData(siteId, env) {
  await Promise.all([
    env.DB.prepare("DELETE FROM pageviews WHERE site_id = ?").bind(siteId).run(),
    env.DB.prepare("DELETE FROM live_sessions WHERE site_id = ?").bind(siteId).run(),
    env.DB.prepare("DELETE FROM notifications WHERE site_id = ?").bind(siteId).run(),
  ]);
  return jsonResponse({ ok: true });
}

async function handleListSites(env) {
  const now = Date.now();
  const liveCutoff = utcNowIso(new Date(now - 75 * 1000));
  const dayAgo = utcNowIso(new Date(now - 24 * 60 * 60 * 1000));

  const { results } = await env.DB.prepare(
    `SELECT
      s.id, s.name, s.domain, s.site_key, s.created_at,
      (SELECT COUNT(*) FROM pageviews p WHERE p.site_id = s.id) AS total_views,
      (SELECT COUNT(*) FROM pageviews p WHERE p.site_id = s.id AND p.created_at >= ?) AS views_24h,
      (SELECT COUNT(*) FROM live_sessions l WHERE l.site_id = s.id AND l.last_seen_at >= ?) AS active_now
    FROM sites s
    ORDER BY total_views DESC, s.created_at DESC`
  )
    .bind(dayAgo, liveCutoff)
    .all();

  return jsonResponse(results || []);
}

async function handleCreateSite(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ detail: "JSON inválido." }, 400);
  }

  const name = String(body.name || "").trim().slice(0, 80);
  const domain = normalizeDomain(body.domain);
  if (!name) return jsonResponse({ detail: "Informe o nome do site." }, 400);
  if (!domain || (!domain.includes(".") && domain !== "localhost")) {
    return jsonResponse({ detail: "Informe um domínio válido (ex: meusite.com.br)." }, 400);
  }

  const siteKey = generateSiteKey();
  const nowIso = utcNowIso();

  try {
    const res = await env.DB.prepare(
      "INSERT INTO sites (name, domain, site_key, created_at) VALUES (?, ?, ?, ?)"
    )
      .bind(name, domain, siteKey, nowIso)
      .run();

    return jsonResponse(
      {
        id: res.meta.last_row_id,
        name,
        domain,
        site_key: siteKey,
        created_at: nowIso,
        total_views: 0,
        views_24h: 0,
        active_now: 0,
      },
      201
    );
  } catch (err) {
    if (String(err).toUpperCase().includes("UNIQUE")) {
      return jsonResponse({ detail: `O domínio '${domain}' já está cadastrado.` }, 409);
    }
    throw err;
  }
}

async function handleDeleteSite(siteId, env) {
  const res = await env.DB.prepare("DELETE FROM sites WHERE id = ?").bind(siteId).run();
  if (!res.meta.changes) {
    return jsonResponse({ detail: "Site não encontrado." }, 404);
  }
  return jsonResponse({ ok: true });
}

async function handleSiteCalendar(siteId, url, env) {
  const isAll = siteId === 0;
  const nowBrt = new Date(Date.now() - 3 * 3600 * 1000);
  const defaultMonth = nowBrt.toISOString().slice(0, 7); // YYYY-MM
  const monthParam = (url.searchParams.get("month") || defaultMonth).trim();
  if (!/^\d{4}-\d{2}$/.test(monthParam)) {
    return jsonResponse({ detail: "Mês inválido (use YYYY-MM)." }, 400);
  }

  const [yStr, mStr] = monthParam.split("-");
  const year = Number(yStr);
  const month = Number(mStr); // 1..12
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const startUtc = `${monthParam}-01T03:00:00Z`;
  const endUtc = `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-01T03:00:00Z`;

  const siteWhere = isAll ? "1=1" : "site_id = ?";
  const params = isAll ? [startUtc, endUtc] : [siteId, startUtc, endUtc];

  // Agrupa por dia no horário de Brasília (subtraindo 3 horas do UTC)
  const { results } = await env.DB.prepare(
    `SELECT
      substr(datetime(created_at, '-3 hours'), 1, 10) AS day,
      COUNT(*) AS views,
      COUNT(DISTINCT visitor_hash) AS visitors
    FROM pageviews
    WHERE ${siteWhere} AND is_simulated = 0 AND created_at >= ? AND created_at < ?
    GROUP BY day
    ORDER BY day ASC`
  )
    .bind(...params)
    .all();

  const days = {};
  let totalMonth = 0;
  for (const r of results || []) {
    const v = Number(r.views || 0);
    days[r.day] = { views: v, visitors: Number(r.visitors || 0) };
    totalMonth += v;
  }

  return jsonResponse({
    month: monthParam,
    days,
    total_month: totalMonth,
  });
}

async function handleSiteStats(siteId, url, env) {
  const period = url.searchParams.get("period") || "30d";
  const dateParam = (url.searchParams.get("date") || "").trim();
  const isCustomDate = /^\d{4}-\d{2}-\d{2}$/.test(dateParam);
  const includeSimParam = url.searchParams.get("include_simulated");
  const includeSimulated = includeSimParam !== "false";
  const isAll = siteId === 0;

  let site;
  if (isAll) {
    site = { id: 0, name: "Todos os Sites", domain: "Rede Completa", site_key: "all" };
  } else {
    site = await env.DB.prepare("SELECT * FROM sites WHERE id = ?")
      .bind(siteId)
      .first();
    if (!site) return jsonResponse({ detail: "Site não encontrado." }, 404);
  }

  const nowMs = Date.now();
  const liveCutoff = utcNowIso(new Date(nowMs - 75 * 1000));
  const brtDayStr = new Date(nowMs - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const todayStartUtc = `${brtDayStr}T03:00:00Z`;
  const siteWhere = isAll ? "1=1" : "site_id = ?";
  const baseParams = isAll ? [] : [siteId];

  const todayRow = await env.DB.prepare(
    `SELECT COUNT(*) AS visits_today FROM pageviews WHERE ${siteWhere} AND is_simulated = 0 AND created_at >= ?`
  )
    .bind(...baseParams, todayStartUtc)
    .first();
  const visitsToday = Number(todayRow?.visits_today || 0);

  // MODO AO VIVO: exibe somente quem está conectado no site AGORA (some assim que sai)
  if (period === "live" && !isCustomDate) {
    const liveQuery = isAll
      ? env.DB.prepare(
          `SELECT l.*, s.domain AS site_domain
           FROM live_sessions l LEFT JOIN sites s ON s.id = l.site_id
           WHERE l.last_seen_at >= ? ORDER BY l.last_seen_at DESC`
        ).bind(liveCutoff)
      : env.DB.prepare(
          "SELECT * FROM live_sessions WHERE site_id = ? AND last_seen_at >= ? ORDER BY last_seen_at DESC"
        ).bind(siteId, liveCutoff);

    const { results: liveRows } = await liveQuery.all();

    const rows = liveRows || [];
    const total = rows.length;
    const pct = (v) => (total > 0 ? Math.round((v / total) * 1000) / 10 : 0);

    const groupBy = (keyFn, mapFn) => {
      const m = new Map();
      for (const r of rows) {
        const k = keyFn(r);
        if (!m.has(k)) m.set(k, { sample: r, count: 0 });
        m.get(k).count += 1;
      }
      return Array.from(m.values())
        .sort((a, b) => b.count - a.count)
        .map(({ sample, count }) => mapFn(sample, count));
    };

    const countries = groupBy(
      (r) => r.country_code,
      (r, count) => ({
        code: r.country_code,
        name: r.country_name,
        flag: countryCodeToFlag(r.country_code),
        views: count,
        visitors: count,
        percent: pct(count),
      })
    );

    const sources = groupBy(
      (r) => `${r.source}|${r.source_category}`,
      (r, count) => ({
        source: r.source,
        category: r.source_category,
        views: count,
        visitors: count,
        percent: pct(count),
      })
    );

    const catLabels = {
      search: "Buscas Orgânicas",
      direct: "Acesso Direto",
      social: "Redes Sociais",
      referral: "Referências",
      campaign: "Campanhas (UTM)",
    };
    const categories = groupBy(
      (r) => r.source_category,
      (r, count) => ({
        key: r.source_category,
        label: catLabels[r.source_category] || r.source_category,
        views: count,
        percent: pct(count),
      })
    );

    const pages = groupBy(
      (r) => (isAll && r.site_domain ? `${r.site_domain}${r.path}` : r.path),
      (r, count) => {
        const displayPath = isAll && r.site_domain ? `${r.site_domain}${r.path}` : r.path;
        return {
          path: displayPath,
          title: displayPath,
          views: count,
          visitors: count,
          percent: pct(count),
        };
      }
    );

    const devices = groupBy(
      (r) => r.device_type,
      (r, count) => ({ name: r.device_type, views: count, percent: pct(count) })
    );

    const browsers = groupBy(
      (r) => r.browser,
      (r, count) => ({ name: r.browser, views: count, percent: pct(count) })
    );

    const searchVisits = rows.filter((r) => r.source_category === "search").length;
    const socialVisits = rows.filter((r) => r.source_category === "social").length;

    return jsonResponse({
      site,
      period: "live",
      include_simulated: false,
      kpis: {
        pageviews: total,
        unique_visitors: total,
        sessions: total,
        pages_per_session: total > 0 ? 1 : 0,
        active_now: total,
        visits_today: visitsToday,
        search_visits: searchVisits,
        search_share: pct(searchVisits),
        top_country: countries[0] || null,
        simulated_count: 0,
        growth: { pageviews: null, visitors: null, searches: null },
      },
      timeseries: [
        { label: "Agora", bucket: "live", pageviews: total, visitors: total, searches: searchVisits, socials: socialVisits },
      ],
      countries,
      sources,
      categories,
      search_terms: [],
      pages,
      devices,
      browsers,
      recent: rows.map((r) => ({
        path: isAll && r.site_domain ? `${r.site_domain}${r.path}` : r.path,
        source: r.source,
        category: r.source_category,
        search_query: "",
        country_code: r.country_code,
        country_name: r.country_name,
        flag: countryCodeToFlag(r.country_code),
        city: r.city,
        device: r.device_type,
        browser: r.browser,
        is_simulated: false,
        created_at: r.last_seen_at,
      })),
    });
  }

  const periodMsMap = {
    "24h": 24 * 60 * 60 * 1000,
    "7d": 7 * 24 * 60 * 60 * 1000,
    "30d": 30 * 24 * 60 * 60 * 1000,
    "90d": 90 * 24 * 60 * 60 * 1000,
  };
  const deltaMs = periodMsMap[period] || null;
  const simClause = includeSimulated ? "" : "AND is_simulated = 0";

  let timeFilter = "";
  let params = [...baseParams];
  let startIso = null;
  let endIso = null;
  let prevStartIso = null;

  if (isCustomDate) {
    // Dia específico no horário de Brasília (00:00 BRT = 03:00 UTC até 03:00 UTC do dia seguinte)
    const dObj = new Date(`${dateParam}T03:00:00Z`);
    const nextObj = new Date(dObj.getTime() + 24 * 3600 * 1000);
    const prevObj = new Date(dObj.getTime() - 24 * 3600 * 1000);
    startIso = utcNowIso(dObj);
    endIso = utcNowIso(nextObj);
    prevStartIso = utcNowIso(prevObj);
    timeFilter = "AND created_at >= ? AND created_at < ?";
    params = [...baseParams, startIso, endIso];
  } else if (deltaMs) {
    startIso = utcNowIso(new Date(nowMs - deltaMs));
    prevStartIso = utcNowIso(new Date(nowMs - deltaMs * 2));
    timeFilter = "AND created_at >= ?";
    params = [...baseParams, startIso];
  }

  const bucketExpr = isCustomDate
    ? "substr(datetime(created_at, '-3 hours'), 1, 13)"
    : period === "24h"
      ? "substr(created_at, 1, 13)"
      : "substr(created_at, 1, 10)";

  // Executa todas as consultas em paralelo no D1 para resposta ultra-rápida
  const [
    kpiRow,
    prevRow,
    activeRow,
    tsRes,
    countryRes,
    sourceRes,
    catRes,
    queryRes,
    pageRes,
    deviceRes,
    browserRes,
    recentRes,
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT
        COUNT(*) AS pageviews,
        COUNT(DISTINCT visitor_hash) AS unique_visitors,
        COUNT(DISTINCT session_id) AS sessions,
        SUM(CASE WHEN source_category = 'search' THEN 1 ELSE 0 END) AS search_visits,
        SUM(CASE WHEN is_simulated = 1 THEN 1 ELSE 0 END) AS simulated_count
      FROM pageviews WHERE ${siteWhere} ${timeFilter} ${simClause}`
    ).bind(...params).first(),

    (isCustomDate || deltaMs)
      ? env.DB.prepare(
          `SELECT
            COUNT(*) AS pageviews,
            COUNT(DISTINCT visitor_hash) AS unique_visitors,
            SUM(CASE WHEN source_category = 'search' THEN 1 ELSE 0 END) AS search_visits
          FROM pageviews
          WHERE ${siteWhere} AND created_at >= ? AND created_at < ? ${simClause}`
        ).bind(...baseParams, prevStartIso, startIso).first()
      : Promise.resolve(null),

    env.DB.prepare(
      `SELECT COUNT(*) AS active_now
      FROM live_sessions WHERE ${siteWhere} AND last_seen_at >= ?`
    ).bind(...baseParams, liveCutoff).first(),

    env.DB.prepare(
      `SELECT
        ${bucketExpr} AS bucket,
        COUNT(*) AS pageviews,
        COUNT(DISTINCT visitor_hash) AS visitors,
        SUM(CASE WHEN source_category = 'search' THEN 1 ELSE 0 END) AS searches,
        SUM(CASE WHEN source_category = 'social' THEN 1 ELSE 0 END) AS socials
      FROM pageviews WHERE ${siteWhere} ${timeFilter} ${simClause}
      GROUP BY bucket ORDER BY bucket ASC`
    ).bind(...params).all(),

    env.DB.prepare(
      `SELECT country_code, country_name, COUNT(*) AS views, COUNT(DISTINCT visitor_hash) AS visitors
      FROM pageviews WHERE ${siteWhere} ${timeFilter} ${simClause}
      GROUP BY country_code, country_name ORDER BY views DESC LIMIT 25`
    ).bind(...params).all(),

    env.DB.prepare(
      `SELECT source, source_category, COUNT(*) AS views, COUNT(DISTINCT visitor_hash) AS visitors
      FROM pageviews WHERE ${siteWhere} ${timeFilter} ${simClause}
      GROUP BY source, source_category ORDER BY views DESC LIMIT 12`
    ).bind(...params).all(),

    env.DB.prepare(
      `SELECT source_category, COUNT(*) AS views
      FROM pageviews WHERE ${siteWhere} ${timeFilter} ${simClause}
      GROUP BY source_category ORDER BY views DESC`
    ).bind(...params).all(),

    env.DB.prepare(
      `SELECT search_query, COUNT(*) AS count, source
      FROM pageviews WHERE ${siteWhere} ${timeFilter} ${simClause} AND search_query != ''
      GROUP BY search_query ORDER BY count DESC LIMIT 15`
    ).bind(...params).all(),

    isAll
      ? env.DB.prepare(
          `SELECT (s.domain || p.path) AS path, MAX(p.title) AS title, COUNT(*) AS views, COUNT(DISTINCT p.visitor_hash) AS visitors
          FROM pageviews p LEFT JOIN sites s ON s.id = p.site_id
          WHERE 1=1 ${timeFilter.replaceAll("created_at", "p.created_at")} ${simClause.replaceAll("is_simulated", "p.is_simulated")}
          GROUP BY s.domain, p.path ORDER BY views DESC LIMIT 15`
        ).bind(...params).all()
      : env.DB.prepare(
          `SELECT path, MAX(title) AS title, COUNT(*) AS views, COUNT(DISTINCT visitor_hash) AS visitors
          FROM pageviews WHERE site_id = ? ${timeFilter} ${simClause}
          GROUP BY path ORDER BY views DESC LIMIT 15`
        ).bind(...params).all(),

    env.DB.prepare(
      `SELECT device_type, COUNT(*) AS views
      FROM pageviews WHERE ${siteWhere} ${timeFilter} ${simClause}
      GROUP BY device_type ORDER BY views DESC`
    ).bind(...params).all(),

    env.DB.prepare(
      `SELECT browser, COUNT(*) AS views
      FROM pageviews WHERE ${siteWhere} ${timeFilter} ${simClause}
      GROUP BY browser ORDER BY views DESC LIMIT 6`
    ).bind(...params).all(),

    isAll
      ? env.DB.prepare(
          `SELECT (s.domain || p.path) AS path, p.source, p.source_category, p.search_query, p.country_code, p.country_name,
            p.city, p.device_type, p.browser, p.is_simulated, p.created_at
          FROM pageviews p LEFT JOIN sites s ON s.id = p.site_id
          WHERE 1=1 ${isCustomDate ? timeFilter.replaceAll("created_at", "p.created_at") : ""} ${simClause.replaceAll("is_simulated", "p.is_simulated")}
          ORDER BY p.created_at DESC LIMIT 20`
        ).bind(...(isCustomDate ? [startIso, endIso] : [])).all()
      : env.DB.prepare(
          `SELECT path, source, source_category, search_query, country_code, country_name,
            city, device_type, browser, is_simulated, created_at
          FROM pageviews WHERE site_id = ? ${isCustomDate ? timeFilter : ""} ${simClause}
          ORDER BY created_at DESC LIMIT 20`
        ).bind(...(isCustomDate ? [siteId, startIso, endIso] : [siteId])).all(),
  ]);

  const pageviews = Number(kpiRow?.pageviews || 0);
  const uniqueVisitors = Number(kpiRow?.unique_visitors || 0);
  const sessions = Number(kpiRow?.sessions || 0);
  const searchVisits = Number(kpiRow?.search_visits || 0);
  const simulatedCount = Number(kpiRow?.simulated_count || 0);
  const pagesPerSession = sessions > 0 ? Math.round((pageviews / sessions) * 100) / 100 : 0;
  const searchShare = pageviews > 0 ? Math.round((searchVisits / pageviews) * 1000) / 10 : 0;

  // Monta série temporal completa sem buracos
  const tsMap = new Map((tsRes.results || []).map((r) => [r.bucket, r]));
  const timeseries = [];
  if (isCustomDate) {
    for (let h = 0; h < 24; h++) {
      const hh = String(h).padStart(2, "0");
      const key = `${dateParam} ${hh}`;
      const r = tsMap.get(key);
      timeseries.push({
        label: `${hh}h`,
        bucket: key,
        pageviews: Number(r?.pageviews || 0),
        visitors: Number(r?.visitors || 0),
        searches: Number(r?.searches || 0),
        socials: Number(r?.socials || 0),
      });
    }
  } else if (period === "24h") {
    for (let h = 23; h >= 0; h--) {
      const dt = new Date(nowMs - h * 3600 * 1000);
      const key = dt.toISOString().slice(0, 13);
      const r = tsMap.get(key);
      timeseries.push({
        label: dt.toISOString().slice(11, 13) + "h",
        bucket: key,
        pageviews: Number(r?.pageviews || 0),
        visitors: Number(r?.visitors || 0),
        searches: Number(r?.searches || 0),
        socials: Number(r?.socials || 0),
      });
    }
  } else if (deltaMs) {
    const days = Math.round(deltaMs / 86400000);
    for (let d = days - 1; d >= 0; d--) {
      const dt = new Date(nowMs - d * 86400000);
      const key = dt.toISOString().slice(0, 10);
      const r = tsMap.get(key);
      timeseries.push({
        label: `${key.slice(8, 10)}/${key.slice(5, 7)}`,
        bucket: key,
        pageviews: Number(r?.pageviews || 0),
        visitors: Number(r?.visitors || 0),
        searches: Number(r?.searches || 0),
        socials: Number(r?.socials || 0),
      });
    }
  } else {
    for (const r of tsRes.results || []) {
      timeseries.push({
        label: `${r.bucket.slice(8, 10)}/${r.bucket.slice(5, 7)}`,
        bucket: r.bucket,
        pageviews: Number(r.pageviews || 0),
        visitors: Number(r.visitors || 0),
        searches: Number(r.searches || 0),
        socials: Number(r.socials || 0),
      });
    }
  }

  const pct = (v) => (pageviews > 0 ? Math.round((Number(v) / pageviews) * 1000) / 10 : 0);

  const countries = (countryRes.results || []).map((r) => ({
    code: r.country_code,
    name: r.country_name,
    flag: countryCodeToFlag(r.country_code),
    views: Number(r.views),
    visitors: Number(r.visitors),
    percent: pct(r.views),
  }));

  const catLabels = {
    search: "Buscas Orgânicas",
    direct: "Acesso Direto",
    social: "Redes Sociais",
    referral: "Referências",
    campaign: "Campanhas (UTM)",
  };

  return jsonResponse({
    site,
    period: isCustomDate ? "date" : period,
    selected_date: isCustomDate ? dateParam : null,
    include_simulated: includeSimulated,
    kpis: {
      pageviews,
      unique_visitors: uniqueVisitors,
      sessions,
      pages_per_session: pagesPerSession,
      active_now: Number(activeRow?.active_now || 0),
      visits_today: visitsToday,
      search_visits: searchVisits,
      search_share: searchShare,
      top_country: countries[0] || null,
      simulated_count: simulatedCount,
      growth: {
        pageviews: prevRow ? pctChange(pageviews, Number(prevRow.pageviews || 0)) : null,
        visitors: prevRow ? pctChange(uniqueVisitors, Number(prevRow.unique_visitors || 0)) : null,
        searches: prevRow ? pctChange(searchVisits, Number(prevRow.search_visits || 0)) : null,
      },
    },
    timeseries,
    countries,
    sources: (sourceRes.results || []).map((r) => ({
      source: r.source,
      category: r.source_category,
      views: Number(r.views),
      visitors: Number(r.visitors),
      percent: pct(r.views),
    })),
    categories: (catRes.results || []).map((r) => ({
      key: r.source_category,
      label: catLabels[r.source_category] || r.source_category,
      views: Number(r.views),
      percent: pct(r.views),
    })),
    search_terms: (queryRes.results || []).map((r) => ({
      term: r.search_query,
      count: Number(r.count),
      source: r.source,
    })),
    pages: (pageRes.results || []).map((r) => ({
      path: r.path,
      title: r.title || r.path,
      views: Number(r.views),
      visitors: Number(r.visitors),
      percent: pct(r.views),
    })),
    devices: (deviceRes.results || []).map((r) => ({
      name: r.device_type,
      views: Number(r.views),
      percent: pct(r.views),
    })),
    browsers: (browserRes.results || []).map((r) => ({
      name: r.browser,
      views: Number(r.views),
      percent: pct(r.views),
    })),
    recent: (recentRes.results || []).map((r) => ({
      path: r.path,
      source: r.source,
      category: r.source_category,
      search_query: r.search_query,
      country_code: r.country_code,
      country_name: r.country_name,
      flag: countryCodeToFlag(r.country_code),
      city: r.city,
      device: r.device_type,
      browser: r.browser,
      is_simulated: Boolean(r.is_simulated),
      created_at: r.created_at,
    })),
  });
}

async function handleSimulate(siteId, request, env) {
  let body = {};
  try {
    body = await request.json();
  } catch {}

  const count = Math.min(300, Math.max(10, parseInt(body.count || 180, 10)));
  const days = Math.min(90, Math.max(1, parseInt(body.days || 30, 10)));

  const site = await env.DB.prepare("SELECT id FROM sites WHERE id = ?").bind(siteId).first();
  if (!site) return jsonResponse({ detail: "Site não encontrado." }, 404);

  const weightedCountries = [
    ["DE", "Alemanha", "Berlim", 30],
    ["BR", "Brasil", "São Paulo", 26],
    ["US", "Estados Unidos", "Miami", 14],
    ["PT", "Portugal", "Lisboa", 10],
    ["GB", "Reino Unido", "Londres", 6],
    ["FR", "França", "Paris", 5],
    ["ES", "Espanha", "Madri", 5],
    ["NL", "Países Baixos", "Amsterdã", 4],
  ];
  const weightedSources = [
    ["Google", "search", 44],
    ["Direto", "direct", 24],
    ["Instagram", "social", 10],
    ["YouTube", "social", 8],
    ["Bing", "search", 6],
    ["DuckDuckGo", "search", 4],
    ["parceiro.com", "referral", 4],
  ];
  const samplePages = [
    ["/", "Página Inicial", 34],
    ["/radio-online", "Rádio Ao Vivo", 22],
    ["/top-80s", "Top Anos 80", 16],
    ["/top-90s", "Top Anos 90", 12],
    ["/programacao", "Programação", 9],
    ["/contato", "Contato", 7],
  ];
  const sampleQueries = [
    "radio 80s online", "techno radio 24h", "flashback anos 80",
    "radio ao vivo gratis", "melhores musicas 90s", "web radio europa",
  ];
  const devices = [["Mobile", 60], ["Desktop", 35], ["Tablet", 5]];
  const browsers = [["Chrome", 62], ["Safari", 19], ["Edge", 10], ["Firefox", 6], ["Opera", 3]];

  const pick = (items) => {
    const total = items.reduce((acc, x) => acc + x[x.length - 1], 0);
    let r = Math.random() * total;
    for (const item of items) {
      r -= item[item.length - 1];
      if (r <= 0) return item;
    }
    return items[0];
  };

  const nowMs = Date.now();
  const stmt = env.DB.prepare(
    `INSERT INTO pageviews (
      site_id, visitor_hash, session_id, path, title, referrer,
      source, source_category, search_query, country_code, country_name,
      city, device_type, browser, os, screen_width, is_simulated, created_at
    ) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );

  const batch = [];
  for (let i = 0; i < count; i++) {
    const offsetSec =
      i < 4
        ? Math.floor(Math.random() * 220) + 5
        : Math.floor(Math.random() * days * 86400) + 300;
    const ts = utcNowIso(new Date(nowMs - offsetSec * 1000));
    const [cCode, cName, city] = pick(weightedCountries);
    const [srcName, srcCat] = pick(weightedSources);
    const [path, title] = pick(samplePages);
    const [dev] = pick(devices);
    const [br] = pick(browsers);
    const os = dev === "Mobile" ? (Math.random() < 0.65 ? "Android" : "iOS") : "Windows";
    const vIdx = Math.floor(Math.random() * Math.max(15, Math.floor(count / 3)));
    const visitor = `sim_v_${String(vIdx).padStart(4, "0")}`;
    const session = `${visitor}_${Math.floor(offsetSec / 1800)}`;
    const sQuery =
      srcCat === "search" && Math.random() < 0.55
        ? sampleQueries[Math.floor(Math.random() * sampleQueries.length)]
        : "";

    batch.push(
      stmt.bind(
        siteId, visitor, session, path, title, srcName, srcCat, sQuery,
        cCode, cName, city, dev, br, os, dev === "Mobile" ? 390 : 1440, ts
      )
    );
  }

  // D1 batch aceita até ~100 statements por chamada com folga
  for (let i = 0; i < batch.length; i += 80) {
    await env.DB.batch(batch.slice(i, i + 80));
  }

  return jsonResponse({ ok: true, inserted: count });
}

async function handleClearSimulated(siteId, env) {
  const res = await env.DB.prepare(
    "DELETE FROM pageviews WHERE site_id = ? AND is_simulated = 1"
  )
    .bind(siteId)
    .run();
  return jsonResponse({ ok: true, deleted: res.meta.changes || 0 });
}

// ----------------------------- Roteador Principal --------------------------

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    // 1. Tracker Universal (sem cache para refletir melhorias na hora)
    if (pathname === "/tracker.js") {
      return new Response(TRACKER_JS, {
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
          ...CORS_HEADERS,
        },
      });
    }

    // 2. Coleta de visitas reais (com auto-domínio!) e heartbeat ao vivo
    if (pathname === "/api/collect" && request.method === "POST") {
      return handleCollect(request, env);
    }
    if (pathname === "/api/heartbeat" && request.method === "POST") {
      return handleHeartbeat(request, env);
    }

    // 3. Health, Favicon & Manifest PWA
    if (pathname === "/api/health") {
      return jsonResponse({ status: "ok", service: "MeuAnalytics Pro", mode: "cloudflare-d1" });
    }

    if (pathname === "/favicon.ico") {
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
        '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0%" stop-color="#6366f1"/><stop offset="100%" stop-color="#06b6d4"/>' +
        '</linearGradient></defs>' +
        '<rect width="64" height="64" rx="16" fill="url(#g)"/>' +
        '<path d="M16 44L27 33L35 40L48 22" stroke="#fff" stroke-width="5" ' +
        'stroke-linecap="round" stroke-linejoin="round" fill="none"/>' +
        "</svg>";
      return new Response(svg, { headers: { "Content-Type": "image/svg+xml" } });
    }

    if (pathname === "/manifest.json") {
      return jsonResponse({
        name: "Meu Analytics Pro",
        short_name: "MeuAnalytics",
        description: "Painel pessoal de tráfego real 24/7 para seus sites.",
        start_url: "/",
        display: "standalone",
        background_color: "#070b14",
        theme_color: "#070b14",
        orientation: "any",
        icons: [
          { src: "/static/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/static/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      });
    }

    // 4. API de Notificações
    if (pathname === "/api/notifications" && request.method === "GET") {
      return handleGetNotifications(env);
    }
    if (pathname === "/api/notifications/pending" && request.method === "GET") {
      return handlePendingNotifications(url, env);
    }
    if (pathname === "/api/notifications/read" && request.method === "POST") {
      return handleMarkNotificationsRead(env);
    }
    if (pathname === "/api/notifications/settings" && request.method === "PUT") {
      return handleUpdateNotificationSettings(request, env);
    }
    if (pathname === "/api/notifications/test" && request.method === "POST") {
      return handleTestNotification(env);
    }
    if (pathname === "/api/fcm/register" && request.method === "POST") {
      return handleRegisterFcmToken(request, env);
    }

    // 5. API de Sites e Estatísticas
    if (pathname === "/api/sites") {
      if (request.method === "GET") return handleListSites(env);
      if (request.method === "POST") return handleCreateSite(request, env);
    }

    const siteMatch = pathname.match(/^\/api\/sites\/(\d+)$/);
    if (siteMatch && request.method === "DELETE") {
      return handleDeleteSite(Number(siteMatch[1]), env);
    }

    const statsMatch = pathname.match(/^\/api\/sites\/(\d+)\/stats$/);
    if (statsMatch && request.method === "GET") {
      return handleSiteStats(Number(statsMatch[1]), url, env);
    }

    const calMatch = pathname.match(/^\/api\/sites\/(\d+)\/calendar$/);
    if (calMatch && request.method === "GET") {
      return handleSiteCalendar(Number(calMatch[1]), url, env);
    }

    const simMatch = pathname.match(/^\/api\/sites\/(\d+)\/simulate$/);
    if (simMatch && request.method === "POST") {
      return handleSimulate(Number(simMatch[1]), request, env);
    }

    const clearSimMatch = pathname.match(/^\/api\/sites\/(\d+)\/simulated$/);
    if (clearSimMatch && request.method === "DELETE") {
      return handleClearSimulated(Number(clearSimMatch[1]), env);
    }

    const resetMatch = pathname.match(/^\/api\/sites\/(\d+)\/reset$/);
    if (resetMatch && request.method === "DELETE") {
      return handleResetSiteData(Number(resetMatch[1]), env);
    }

    // 6. Frontend Estático (sem cache preso para atualizar instantaneamente no PC e APK)
    if (env.ASSETS) {
      let assetResp;
      if (pathname.startsWith("/static/")) {
        const assetUrl = new URL(request.url);
        assetUrl.pathname = pathname.slice("/static".length);
        assetResp = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
      } else {
        assetResp = await env.ASSETS.fetch(request);
      }
      const newHeaders = new Headers(assetResp.headers);
      newHeaders.set("Cache-Control", "no-cache, no-store, must-revalidate, max-age=0");
      return new Response(assetResp.body, {
        status: assetResp.status,
        statusText: assetResp.statusText,
        headers: newHeaders,
      });
    }

    return jsonResponse({ detail: "Rota não encontrada." }, 404);
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runScheduledChecks(env));
  },
};
