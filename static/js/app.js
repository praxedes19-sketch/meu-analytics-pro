/* MeuAnalytics Pro — Frontend Dashboard */

const state = {
  sites: [],
  activeSiteId: null,
  period: "30d",
  includeSimulated: true,
  trafficChart: null,
  channelsChart: null,
  worldMap: null,
  refreshTimer: null,
  lastNotifId: 0,
  notifSettings: null,
  lastTrafficKey: "",
  lastChannelsKey: "",
  lastMapKey: "",
  isTouching: false,
  selectedDate: null,
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth() + 1,
};

const fmt = new Intl.NumberFormat("pt-BR");

// ----------------------------- Helpers UI ----------------------------------

function showToast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 3200);
}

function openSidebar() {
  const sb = document.getElementById("sidebar");
  const bd = document.getElementById("sidebarBackdrop");
  if (!sb || sb.classList.contains("open")) return;
  sb.classList.add("open");
  if (bd) bd.classList.add("open");
  try {
    history.pushState({ uiLayer: "sidebar" }, "");
  } catch {}
}

function closeSidebar(fromPopstate = false) {
  const sb = document.getElementById("sidebar");
  const bd = document.getElementById("sidebarBackdrop");
  if (!sb || !sb.classList.contains("open")) return;
  sb.classList.remove("open");
  if (bd) bd.classList.remove("open");
  if (!fromPopstate && history.state && history.state.uiLayer === "sidebar") {
    try { history.back(); } catch {}
  }
}

function openModal(id) {
  const el = document.getElementById(id);
  if (!el || el.classList.contains("open")) return;
  el.classList.add("open");
  try {
    history.pushState({ uiLayer: "modal", id }, "");
  } catch {}
}

function closeModal(id, fromPopstate = false) {
  const el = document.getElementById(id);
  if (!el || !el.classList.contains("open")) return;
  el.classList.remove("open");
  if (!fromPopstate && history.state && history.state.uiLayer === "modal" && history.state.id === id) {
    try { history.back(); } catch {}
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function timeAgo(isoStr) {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000));
  if (diffSec < 60) return `há ${diffSec}s`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `há ${min}m`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `há ${hrs}h`;
  return `há ${Math.floor(hrs / 24)}d`;
}

function setTrend(elId, value) {
  const el = document.getElementById(elId);
  if (value === null || value === undefined) {
    el.textContent = "—";
    el.className = "trend-badge";
    return;
  }
  const sign = value > 0 ? "+" : "";
  el.textContent = `${sign}${value}%`;
  el.className = "trend-badge " + (value > 0 ? "trend-up" : value < 0 ? "trend-down" : "");
}

// ----------------------------- API Calls -----------------------------------

async function apiFetch(url, options = {}) {
  const resp = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.detail || "Erro ao comunicar com o servidor.");
  }
  return data;
}

async function loadSites(selectId = null) {
  state.sites = await apiFetch("/api/sites");
  renderSidebarSites();

  if (state.sites.length === 0) {
    state.activeSiteId = null;
    document.getElementById("emptyState").style.display = "grid";
    document.getElementById("dashboardContent").style.display = "none";
    document.getElementById("headerSiteName").textContent = "Nenhum site cadastrado";
    document.getElementById("headerSiteDomain").style.display = "none";
    document.getElementById("liveBadge").style.display = "none";
    const todayEl = document.getElementById("todayBadge");
    if (todayEl) todayEl.style.display = "none";
    const resetEl = document.getElementById("btnResetCurrentSite");
    if (resetEl) resetEl.style.display = "none";
    return;
  }

  document.getElementById("emptyState").style.display = "none";
  document.getElementById("dashboardContent").style.display = "block";
  const resetEl = document.getElementById("btnResetCurrentSite");
  if (resetEl) resetEl.style.display = "inline-block";

  if (selectId !== null && (selectId === 0 || state.sites.some((s) => s.id === selectId))) {
    state.activeSiteId = selectId;
  } else {
    const rawSaved = localStorage.getItem("ma_active_site_id");
    const savedId = rawSaved !== null ? Number(rawSaved) : null;
    if (savedId === 0 && state.sites.length > 1) {
      state.activeSiteId = 0;
    } else if (savedId && state.sites.some((s) => s.id === savedId)) {
      state.activeSiteId = savedId;
    } else if (state.activeSiteId === null || (state.activeSiteId !== 0 && !state.sites.some((s) => s.id === state.activeSiteId))) {
      state.activeSiteId = state.sites[0].id;
    }
  }
  localStorage.setItem("ma_active_site_id", String(state.activeSiteId));
  const resetBtnTop = document.getElementById("btnResetCurrentSite");
  if (resetBtnTop) resetBtnTop.style.display = state.activeSiteId === 0 ? "none" : "inline-block";

  renderSidebarSites();
  await loadStats();
}

async function loadStats() {
  if (state.activeSiteId === null || state.activeSiteId === undefined) return;
  const dateQs = state.selectedDate ? `&date=${encodeURIComponent(state.selectedDate)}` : "";
  const url = `/api/sites/${state.activeSiteId}/stats?period=${state.period}&include_simulated=${state.includeSimulated}${dateQs}`;
  const data = await apiFetch(url);
  renderDashboard(data);
}

// ----------------------------- Renderização --------------------------------

function siteLogoHtml(domain) {
  const safe = encodeURIComponent(domain || "");
  return `<img class="site-logo-img" src="https://www.google.com/s2/favicons?domain=${safe}&sz=64" alt="" loading="lazy" onerror="this.style.display='none'" />`;
}

function renderSidebarSites() {
  const container = document.getElementById("siteList");
  const tabsBar = document.getElementById("domainTabsBar");

  if (!state.sites.length) {
    container.innerHTML = `<div class="empty-mini">Nenhum domínio ainda</div>`;
    if (tabsBar) tabsBar.style.display = "none";
    return;
  }

  const selectSite = (siteId) => {
    state.activeSiteId = Number(siteId);
    localStorage.setItem("ma_active_site_id", String(state.activeSiteId));
    state.lastTrafficKey = "";
    state.lastChannelsKey = "";
    state.lastMapKey = "";
    const resetBtnTop = document.getElementById("btnResetCurrentSite");
    if (resetBtnTop) resetBtnTop.style.display = state.activeSiteId === 0 ? "none" : "inline-block";
    renderSidebarSites();
    loadStats();
    closeSidebar();
  };

  const totalAllViews = state.sites.reduce((acc, s) => acc + Number(s.total_views || 0), 0);
  const allSidebarItem =
    state.sites.length > 1
      ? `
        <button class="site-item ${state.activeSiteId === 0 ? "active" : ""}" data-site-id="0">
          <div class="site-item-left">
            <span style="font-size:18px; width:20px; text-align:center;">🌐</span>
            <div style="min-width:0;">
              <div class="site-item-name">Todos os Sites</div>
              <div class="site-item-domain">${state.sites.length} domínios juntos</div>
            </div>
          </div>
          <div class="site-item-meta">
            <span class="site-views-pill">${fmt.format(totalAllViews)}</span>
          </div>
        </button>
      `
      : "";

  container.innerHTML =
    allSidebarItem +
    state.sites
      .map((site) => {
        const active = site.id === state.activeSiteId ? "active" : "";
        return `
          <button class="site-item ${active}" data-site-id="${site.id}">
            <div class="site-item-left">
              ${siteLogoHtml(site.domain)}
              <div style="min-width:0;">
                <div class="site-item-name">${escapeHtml(site.name)}</div>
                <div class="site-item-domain">${escapeHtml(site.domain)}</div>
              </div>
            </div>
            <div class="site-item-meta">
              <span class="site-views-pill">${fmt.format(site.total_views)}</span>
            </div>
          </button>
        `;
      })
      .join("");

  container.querySelectorAll(".site-item").forEach((btn) => {
    btn.addEventListener("click", () => selectSite(btn.dataset.siteId));
  });

  if (tabsBar) {
    tabsBar.style.display = "flex";
    const allPill =
      state.sites.length > 1
        ? `
          <button class="domain-tab-pill ${state.activeSiteId === 0 ? "active" : ""}" data-site-id="0">
            <span>🌐 Todos os Sites</span>
            <span class="domain-tab-count">${fmt.format(totalAllViews)}</span>
          </button>
        `
        : "";
    tabsBar.innerHTML =
      allPill +
      state.sites
        .map((site) => {
          const active = site.id === state.activeSiteId ? "active" : "";
          return `
            <button class="domain-tab-pill ${active}" data-site-id="${site.id}">
              ${siteLogoHtml(site.domain)}
              <span>${escapeHtml(site.domain)}</span>
              <span class="domain-tab-count">${fmt.format(site.total_views)}</span>
            </button>
          `;
        })
        .join("");

    tabsBar.querySelectorAll(".domain-tab-pill").forEach((btn) => {
      btn.addEventListener("click", () => selectSite(btn.dataset.siteId));
    });
  }
}

function countryFlagHtml(code, fallbackEmoji = "🌐") {
  const c = String(code || "").toLowerCase();
  if (/^[a-z]{2}$/.test(c) && c !== "un") {
    return `<img class="flag-img" src="https://flagcdn.com/24x18/${c}.png" alt="${c.toUpperCase()}" loading="lazy" onerror="this.replaceWith(document.createTextNode('${fallbackEmoji}'))" />`;
  }
  return `<span>${fallbackEmoji}</span>`;
}

function renderDashboard(data) {
  const { site, kpis } = data;

  // Header
  document.getElementById("headerSiteName").textContent = site.name;
  const domainEl = document.getElementById("headerSiteDomain");
  domainEl.textContent = site.domain;
  domainEl.style.display = "inline-block";

  const liveEl = document.getElementById("liveBadge");
  liveEl.style.display = "inline-flex";
  document.getElementById("activeNowCount").textContent = fmt.format(kpis.active_now);

  const todayEl = document.getElementById("todayBadge");
  if (todayEl) {
    todayEl.style.display = "inline-flex";
    if (data.selected_date) {
      const [yy, mm, dd] = data.selected_date.split("-");
      const dayViews = Number(kpis.pageviews || 0);
      todayEl.classList.add("date-active");
      todayEl.innerHTML = `📅 Dia ${dd}/${mm}/${yy}: <strong>${fmt.format(dayViews)} ${dayViews === 1 ? "visita" : "visitas"}</strong> ▾`;
    } else {
      const todayCount = Number(kpis.visits_today || 0);
      const todayDate = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(new Date());
      todayEl.classList.remove("date-active");
      todayEl.innerHTML = `📅 Hoje (${todayDate}): <strong>${fmt.format(todayCount)} ${todayCount === 1 ? "visita" : "visitas"}</strong> ▾`;
    }
  }

  // KPIs
  document.getElementById("kpiPageviews").textContent = fmt.format(kpis.pageviews);
  document.getElementById("kpiVisitors").textContent = fmt.format(kpis.unique_visitors);
  document.getElementById("kpiSearches").textContent = fmt.format(kpis.search_visits);
  document.getElementById("kpiPagesPerSession").textContent = `${kpis.pages_per_session} págs/sessão`;
  document.getElementById("kpiSearchShare").textContent = `${kpis.search_share}% do tráfego`;

  setTrend("trendPageviews", kpis.growth.pageviews);
  setTrend("trendVisitors", kpis.growth.visitors);
  setTrend("trendSearches", kpis.growth.searches);

  if (kpis.top_country) {
    document.getElementById("kpiTopCountry").innerHTML =
      `<span style="display:inline-flex;align-items:center;gap:8px;">${countryFlagHtml(kpis.top_country.code, kpis.top_country.flag)}<span>${escapeHtml(kpis.top_country.name)}</span></span>`;
    document.getElementById("kpiTopCountrySub").textContent =
      `${fmt.format(kpis.top_country.views)} acessos (${kpis.top_country.percent}%)`;
  } else {
    document.getElementById("kpiTopCountry").textContent = "—";
    document.getElementById("kpiTopCountrySub").textContent = "Aguardando acessos";
  }

  // Mini gráficos SVG dentro dos 4 cards KPI
  renderKpiSparkline("sparkPageviews", data.timeseries.map((t) => t.pageviews), "#6366f1", "gradPv");
  renderKpiSparkline("sparkVisitors", data.timeseries.map((t) => t.visitors), "#06b6d4", "gradUv");
  renderKpiSparkline("sparkSearches", data.timeseries.map((t) => t.searches), "#10b981", "gradSr");
  renderKpiCountryBars("sparkCountries", data.countries);

  // Gráficos & Mapas
  renderTrafficChart(data.timeseries);
  renderWorldMap(data.countries);
  renderChannelsChart(data.categories);

function sourceIconFor(source, category) {
  const s = String(source || "").toLowerCase();
  if (s.includes("google")) return "🔍";
  if (s.includes("bing") || s.includes("duck") || s.includes("yahoo")) return "🔎";
  if (s.includes("pinterest")) return "📌";
  if (s.includes("instagram")) return "📸";
  if (s.includes("youtube")) return "▶️";
  if (s.includes("facebook")) return "📘";
  if (s.includes("tiktok")) return "🎵";
  if (s.includes("whatsapp")) return "💬";
  if (s.includes("telegram")) return "✈️";
  if (s.includes("twitter") || s.startsWith("x ")) return "𝕏";
  if (s.includes("reddit")) return "👽";
  if (category === "search") return "🔍";
  if (category === "social") return "📣";
  if (category === "direct") return "⚡";
  if (category === "campaign") return "🎯";
  return "🔗";
}

function sourceCatBadgeHtml(category) {
  const map = {
    search: ["Busca Orgânica", "src-cat-search"],
    social: ["Rede Social", "src-cat-social"],
    direct: ["Direto", "src-cat-direct"],
    referral: ["Referência", "src-cat-referral"],
    campaign: ["Campanha", "src-cat-campaign"],
  };
  const [text, cls] = map[category] || ["Outro", "src-cat-direct"];
  return `<span class="src-cat-tag ${cls}">${text}</span>`;
}

  // Listas
  renderRankList(
    "countriesList",
    data.countries.map((c) => ({
      icon: countryFlagHtml(c.code, c.flag),
      label: c.name,
      value: c.views,
      percent: c.percent,
    })),
    "Nenhum acesso por país ainda."
  );

  renderRankList(
    "searchTermsList",
    data.search_terms.map((q) => ({
      icon: "🔎",
      label: q.term,
      value: q.count,
      percent: null,
    })),
    "Nenhum termo de busca capturado ainda."
  );

  renderRankList(
    "sourcesList",
    data.sources.map((s) => ({
      icon: sourceIconFor(s.source, s.category),
      label: s.source,
      badgeHtml: sourceCatBadgeHtml(s.category),
      value: s.views,
      percent: s.percent,
    })),
    "Nenhuma origem registrada ainda."
  );

  renderRankList(
    "pagesList",
    data.pages.map((p) => ({
      icon: "📄",
      label: p.path,
      value: p.views,
      percent: p.percent,
    })),
    "Nenhuma página acessada ainda."
  );

  renderRankList(
    "devicesList",
    data.devices.map((d) => ({
      icon: d.name === "Mobile" ? "📱" : d.name === "Tablet" ? "📲" : "💻",
      label: d.name,
      value: d.views,
      percent: d.percent,
    })),
    "Sem dados."
  );

  renderRankList(
    "browsersList",
    data.browsers.map((b) => ({
      icon: "🌐",
      label: b.name,
      value: b.views,
      percent: b.percent,
    })),
    "Sem dados."
  );

  renderRecentFeed(data.recent);
}

function renderRankList(containerId, items, emptyText) {
  const el = document.getElementById(containerId);
  if (!items || items.length === 0) {
    el.innerHTML = `<div class="empty-mini">${emptyText}</div>`;
    return;
  }
  const maxVal = Math.max(...items.map((i) => i.value), 1);
  el.innerHTML = items
    .map((item) => {
      const width = Math.max(4, Math.round((item.value / maxVal) * 100));
      const pctHtml = item.percent !== null && item.percent !== undefined
        ? `<span class="rank-pct">${item.percent}%</span>`
        : "";
      return `
        <div class="rank-item">
          <div class="rank-bar" style="width:${width}%"></div>
          <div class="rank-content">
            <div class="rank-label">
              <span>${item.icon}</span>
              <span class="truncate" title="${escapeHtml(item.label)}">${escapeHtml(item.label)}</span>
              ${item.badgeHtml || ""}
            </div>
            <div class="rank-value">
              <span>${fmt.format(item.value)}</span>
              ${pctHtml}
            </div>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderRecentFeed(recent) {
  const el = document.getElementById("recentFeed");
  if (!recent || recent.length === 0) {
    el.innerHTML = `<div class="empty-mini">Aguardando os primeiros acessos em tempo real...</div>`;
    return;
  }

  el.innerHTML = recent
    .map((hit) => {
      const cityPart = hit.city ? ` • ${escapeHtml(hit.city)}` : "";
      const qPart = hit.search_query ? ` • 🔎 "${escapeHtml(hit.search_query)}"` : "";
      const simTag = hit.is_simulated ? `<span class="tag-demo">DEMO</span>` : "";
      return `
        <div class="feed-item">
          <div class="feed-top">
            <span class="feed-path">${escapeHtml(hit.path)}</span>
            <span class="muted" style="font-size:11px; flex-shrink:0;">${timeAgo(hit.created_at)}</span>
          </div>
          <div class="feed-meta">
            <span style="display:inline-flex;align-items:center;gap:5px;">${countryFlagHtml(hit.country_code, hit.flag)} ${escapeHtml(hit.country_name)}${cityPart}</span>
            <span>• ${escapeHtml(hit.source)}</span>
            <span>• ${escapeHtml(hit.device)}</span>
            ${qPart}
            ${simTag}
          </div>
        </div>
      `;
    })
    .join("");
}

// ----------------------------- Mini Sparklines KPI -------------------------

function renderKpiSparkline(containerId, rawValues, color, gradId) {
  const el = document.getElementById(containerId);
  if (!el) return;

  // Garante pelo menos 6 pontos para uma curva bonita mesmo em modo Ao Vivo
  let values = Array.isArray(rawValues) && rawValues.length ? rawValues.slice(-14) : [0];
  if (values.length === 1) {
    const v = values[0];
    values = v > 0 ? [0, v * 0.35, v * 0.25, v * 0.7, v * 0.6, v] : [0, 0, 0, 0, 0, 0];
  } else if (values.length < 4) {
    while (values.length < 4) values.unshift(0);
  }

  const W = 280;
  const H = 64;
  const padY = 7;
  const maxVal = Math.max(...values, 1);
  const stepX = W / (values.length - 1);

  const pts = values.map((v, i) => ({
    x: Math.round(i * stepX * 10) / 10,
    y: Math.round((H - padY - (v / maxVal) * (H - padY * 2)) * 10) / 10,
  }));

  // Curva suave (Catmull / quadratic midpoint)
  let linePath = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const cx = Math.round(((prev.x + curr.x) / 2) * 10) / 10;
    linePath += ` Q ${prev.x} ${prev.y}, ${cx} ${Math.round(((prev.y + curr.y) / 2) * 10) / 10}`;
  }
  const last = pts[pts.length - 1];
  linePath += ` T ${last.x} ${last.y}`;

  const areaPath = `${linePath} L ${W} ${H} L 0 ${H} Z`;
  const hasActivity = values.some((v) => v > 0);
  const dotsHtml = hasActivity
    ? pts
        .map((p, idx) =>
          values[idx] > 0
            ? `<circle cx="${p.x}" cy="${p.y}" r="${idx === pts.length - 1 ? 3.8 : 2.3}" fill="${color}" stroke="#070b14" stroke-width="1.3" />`
            : ""
        )
        .join("")
    : "";

  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="${hasActivity ? "0.45" : "0.14"}"/>
          <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <line x1="0" y1="${Math.round(H * 0.25)}" x2="${W}" y2="${Math.round(H * 0.25)}" stroke="rgba(148,163,184,0.09)" stroke-dasharray="3 3" />
      <line x1="0" y1="${Math.round(H * 0.62)}" x2="${W}" y2="${Math.round(H * 0.62)}" stroke="rgba(148,163,184,0.09)" stroke-dasharray="3 3" />
      <path d="${areaPath}" fill="url(#${gradId})" />
      <path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity="${hasActivity ? "1" : "0.4"}" />
      ${dotsHtml}
    </svg>
  `;
}

function renderKpiCountryBars(containerId, countries) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!countries || !countries.length) {
    el.innerHTML = `<div class="kpi-cbar-track"><div class="kpi-cbar-seg" style="width:100%; background:rgba(148,163,184,0.16);"></div></div>`;
    return;
  }
  const palette = ["#f59e0b", "#6366f1", "#06b6d4", "#10b981"];
  const top = countries.slice(0, 3);
  const segs = top
    .map(
      (c, i) =>
        `<div class="kpi-cbar-seg" style="width:${Math.max(8, c.percent)}%; background:${palette[i]};" title="${escapeHtml(c.name)}: ${c.percent}%"></div>`
    )
    .join("");
  const legend = top
    .map((c) => `<span style="display:inline-flex;align-items:center;gap:4px;">${countryFlagHtml(c.code, c.flag)} ${c.percent}%</span>`)
    .join("");

  el.innerHTML = `
    <div class="kpi-cbar-track">${segs}</div>
    <div class="kpi-cbar-legend">${legend}</div>
  `;
}

// ----------------------------- Gráficos ------------------------------------

function renderTrafficChart(timeseries) {
  const key = JSON.stringify(timeseries);
  if (key === state.lastTrafficKey && state.trafficChart) return;
  state.lastTrafficKey = key;

  const ctx = document.getElementById("trafficChart").getContext("2d");
  const labels = timeseries.map((t) => t.label);
  const pageviews = timeseries.map((t) => t.pageviews);
  const visitors = timeseries.map((t) => t.visitors);
  const searches = timeseries.map((t) => t.searches);
  const socials = timeseries.map((t) => t.socials || 0);

  if (state.trafficChart) {
    state.trafficChart.destroy();
  }

  const gradIndigo = ctx.createLinearGradient(0, 0, 0, 290);
  gradIndigo.addColorStop(0, "rgba(99, 102, 241, 0.36)");
  gradIndigo.addColorStop(1, "rgba(99, 102, 241, 0.0)");

  const gradCyan = ctx.createLinearGradient(0, 0, 0, 290);
  gradCyan.addColorStop(0, "rgba(6, 182, 212, 0.25)");
  gradCyan.addColorStop(1, "rgba(6, 182, 212, 0.0)");

  state.trafficChart = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Visualizações",
          data: pageviews,
          borderColor: "#6366f1",
          backgroundColor: gradIndigo,
          borderWidth: 2.5,
          fill: true,
          tension: 0.36,
          pointRadius: 0,
          pointHoverRadius: 5,
        },
        {
          label: "Visitantes Únicos",
          data: visitors,
          borderColor: "#06b6d4",
          backgroundColor: gradCyan,
          borderWidth: 2.2,
          fill: true,
          tension: 0.36,
          pointRadius: 0,
          pointHoverRadius: 5,
        },
        {
          label: "Buscas (Google/Bing)",
          data: searches,
          borderColor: "#10b981",
          backgroundColor: "transparent",
          borderWidth: 2,
          borderDash: [5, 4],
          fill: false,
          tension: 0.36,
          pointRadius: 0,
          pointHoverRadius: 5,
        },
        {
          label: "Redes Sociais",
          data: socials,
          borderColor: "#ec4899",
          backgroundColor: "transparent",
          borderWidth: 2,
          borderDash: [3, 3],
          fill: false,
          tension: 0.36,
          pointRadius: 0,
          pointHoverRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#0f172a",
          borderColor: "rgba(148,163,184,0.25)",
          borderWidth: 1,
          titleColor: "#f8fafc",
          bodyColor: "#cbd5e1",
          padding: 12,
          cornerRadius: 10,
        },
      },
      scales: {
        x: {
          grid: { color: "rgba(148,163,184,0.06)" },
          ticks: { color: "#64748b", maxTicksLimit: 10, font: { size: 11 } },
        },
        y: {
          beginAtZero: true,
          grid: { color: "rgba(148,163,184,0.08)" },
          ticks: { color: "#64748b", precision: 0, font: { size: 11 } },
        },
      },
    },
  });
}

function renderChannelsChart(categories) {
  const key = JSON.stringify(categories);
  if (key === state.lastChannelsKey && state.channelsChart) return;
  state.lastChannelsKey = key;

  const ctx = document.getElementById("channelsChart").getContext("2d");
  if (state.channelsChart) {
    state.channelsChart.destroy();
  }

  const colorMap = {
    search: "#10b981",
    direct: "#6366f1",
    social: "#06b6d4",
    referral: "#f59e0b",
    campaign: "#ec4899",
  };

  // Legenda fixa detalhada com todas as cores e o que cada canal representa
  const legendEl = document.getElementById("channelsLegend");
  if (legendEl) {
    const catByKey = new Map((categories || []).map((c) => [c.key, c]));
    const catalog = [
      { key: "search", name: "Buscas Orgânicas", hint: "Google, Bing, DuckDuckGo, Yahoo" },
      { key: "social", name: "Redes Sociais", hint: "Pinterest, Instagram, YouTube, Facebook, TikTok" },
      { key: "direct", name: "Acesso Direto", hint: "Link direto, favoritos ou app" },
      { key: "referral", name: "Referências", hint: "Outros sites e diretórios" },
      { key: "campaign", name: "Campanhas (UTM)", hint: "Links divulgados com ?utm_source=" },
    ];
    legendEl.innerHTML = catalog
      .map((item) => {
        const found = catByKey.get(item.key);
        const views = found ? Number(found.views || 0) : 0;
        const pct = found ? found.percent : 0;
        return `
          <div class="ch-leg-row">
            <div class="ch-leg-left">
              <span class="ch-leg-dot" style="background:${colorMap[item.key]}"></span>
              <div>
                <span class="ch-leg-name">${item.name}</span>
                <span class="ch-leg-hint">${item.hint}</span>
              </div>
            </div>
            <span class="ch-leg-val">${fmt.format(views)} <span class="rank-pct">(${pct}%)</span></span>
          </div>
        `;
      })
      .join("");
  }

  const hasData = categories && categories.length > 0;
  const labels = hasData ? categories.map((c) => c.label) : ["Sem dados"];
  const values = hasData ? categories.map((c) => c.views) : [1];
  const colors = hasData
    ? categories.map((c) => colorMap[c.key] || "#94a3b8")
    : ["rgba(148,163,184,0.15)"];

  const totalViews = hasData ? values.reduce((a, b) => a + b, 0) : 0;
  const shortLabelMap = {
    search: "Buscas",
    direct: "Direto",
    social: "Social",
    referral: "Sites",
    campaign: "UTM",
  };

  // Plugin inline leve para desenhar o nome + % diretamente em cima do gráfico de rosca
  const sliceLabelsPlugin = {
    id: "sliceLabelsPlugin",
    afterDatasetsDraw(chart) {
      const { ctx: c, chartArea } = chart;
      if (!chartArea) return;
      const cx = (chartArea.left + chartArea.right) / 2;
      const cy = (chartArea.top + chartArea.bottom) / 2;

      c.save();
      c.textAlign = "center";
      c.textBaseline = "middle";

      // Total no centro da rosca
      c.fillStyle = "#f1f5f9";
      c.font = "800 18px Inter, sans-serif";
      c.fillText(fmt.format(totalViews), cx, cy - 7);
      c.fillStyle = "#94a3b8";
      c.font = "600 10.5px Inter, sans-serif";
      c.fillText(totalViews === 1 ? "acesso" : "acessos", cx, cy + 10);

      if (hasData && totalViews > 0) {
        const meta = chart.getDatasetMeta(0);
        meta.data.forEach((arc, idx) => {
          const cat = categories[idx];
          if (!cat || cat.percent < 5) return;
          const midAngle = (arc.startAngle + arc.endAngle) / 2;
          const r = (arc.innerRadius + arc.outerRadius) / 2;
          const x = arc.x + Math.cos(midAngle) * r;
          const y = arc.y + Math.sin(midAngle) * r;
          const shortName = shortLabelMap[cat.key] || cat.label;
          c.fillStyle = "#ffffff";
          c.font = "700 10px Inter, sans-serif";
          c.fillText(`${shortName} ${Math.round(cat.percent)}%`, x, y);
        });
      }
      c.restore();
    },
  };

  state.channelsChart = new Chart(ctx, {
    type: "doughnut",
    plugins: [sliceLabelsPlugin],
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: colors,
          borderColor: "#0f172a",
          borderWidth: 3,
          hoverOffset: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "56%",
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: hasData,
          backgroundColor: "#0f172a",
          borderColor: "rgba(148,163,184,0.25)",
          borderWidth: 1,
          padding: 10,
        },
      },
    },
  });
}

function renderWorldMap(countries) {
  const key = JSON.stringify(countries.map((c) => [c.code, c.views]));
  if (key === state.lastMapKey && state.worldMap) return;
  state.lastMapKey = key;

  const mapEl = document.getElementById("worldMap");
  mapEl.innerHTML = "";

  if (typeof jsVectorMap === "undefined") {
    mapEl.innerHTML = `<div class="empty-mini" style="padding-top:130px;">Mapa offline — ranking por país disponível ao lado.</div>`;
    return;
  }

  const values = {};
  countries.forEach((c) => {
    if (c.code && c.code.length === 2 && c.code !== "UN") {
      values[c.code.toUpperCase()] = c.views;
    }
  });

  try {
    state.worldMap = new jsVectorMap({
      selector: "#worldMap",
      map: "world",
      backgroundColor: "transparent",
      zoomButtons: false,
      zoomOnScroll: false,
      draggable: false,
      regionStyle: {
        initial: {
          fill: "#1e293b",
          stroke: "#0f172a",
          strokeWidth: 0.6,
          fillOpacity: 1,
        },
        hover: {
          fill: "#38bdf8",
          fillOpacity: 0.9,
        },
      },
      series: {
        regions: [
          {
            attribute: "fill",
            scale: ["#312e81", "#6366f1", "#06b6d4", "#10b981"],
            values,
          },
        ],
      },
      onRegionTooltipShow(event, tooltip, code) {
        const count = values[code] || 0;
        tooltip.text(
          `${tooltip.text()} — ${fmt.format(count)} ${count === 1 ? "acesso" : "acessos"}`
        );
      },
    });
  } catch (err) {
    mapEl.innerHTML = `<div class="empty-mini" style="padding-top:130px;">Mapa carregado no ranking ao lado.</div>`;
  }
}

function updateInstallModal(site) {
  const origin = window.location.origin;
  document.getElementById("installDomainLabel").textContent = site.domain;
  const isCloud = !["127.0.0.1", "localhost"].includes(window.location.hostname);
  const snippet = isCloud
    ? `<script defer src="${origin}/tracker.js"></script>`
    : `<script defer src="${origin}/tracker.js" data-site-key="${site.site_key}" data-domain="${site.domain}"></script>`;
  document.getElementById("installSnippetCode").textContent = snippet;
}

// ----------------------------- Eventos -------------------------------------

function bindEvents() {
  // Abrir modal de adicionar site
  ["btnOpenAddSite", "btnEmptyAdd"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("click", () => {
      document.getElementById("formAddSite").reset();
      openModal("modalAddSite");
      setTimeout(() => document.getElementById("inputSiteName").focus(), 50);
    });
  });

  const shutdownBtn = document.getElementById("btnShutdownApp");
  if (shutdownBtn) {
    shutdownBtn.addEventListener("click", async () => {
      if (!confirm("Deseja encerrar o servidor em segundo plano do MeuAnalytics Pro?")) return;
      try {
        await apiFetch("/api/shutdown", { method: "POST" });
        showToast("Servidor encerrado. Você já pode fechar esta janela.");
        clearInterval(state.refreshTimer);
        setTimeout(() => window.close(), 700);
      } catch {
        showToast("Servidor encerrado.");
      }
    });
  }

  // Fechar modais
  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.classList.remove("open");
    });
  });

  // Menu mobile: abrir, botão X, tocar fora, arrastar para a esquerda e botão Voltar do Android
  document.getElementById("btnToggleMenu").addEventListener("click", () => {
    const sb = document.getElementById("sidebar");
    if (sb.classList.contains("open")) closeSidebar();
    else openSidebar();
  });

  const closeSbBtn = document.getElementById("btnCloseSidebar");
  if (closeSbBtn) closeSbBtn.addEventListener("click", () => closeSidebar());

  const sbBackdrop = document.getElementById("sidebarBackdrop");
  if (sbBackdrop) sbBackdrop.addEventListener("click", () => closeSidebar());

  // Gesto de arrastar para a esquerda (swipe left) para fechar o menu lateral
  const sbEl = document.getElementById("sidebar");
  let sbTouchStartX = 0;
  let sbTouchStartY = 0;
  sbEl.addEventListener("touchstart", (e) => {
    if (!e.touches || !e.touches.length) return;
    sbTouchStartX = e.touches[0].clientX;
    sbTouchStartY = e.touches[0].clientY;
  }, { passive: true });
  sbEl.addEventListener("touchend", (e) => {
    if (!sbEl.classList.contains("open") || !e.changedTouches || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - sbTouchStartX;
    const dy = Math.abs(e.changedTouches[0].clientY - sbTouchStartY);
    if (dx < -45 && dy < 80) {
      closeSidebar();
    }
  }, { passive: true });

  // Botão Voltar do Android fecha primeiro o menu lateral ou modal aberto antes de sair do app
  window.addEventListener("popstate", () => {
    const sb = document.getElementById("sidebar");
    if (sb && sb.classList.contains("open")) {
      closeSidebar(true);
      return;
    }
    document.querySelectorAll(".modal-backdrop.open").forEach((m) => {
      closeModal(m.id, true);
    });
  });

  // Período (salva no localStorage também)
  const savedPeriod = localStorage.getItem("ma_period");
  if (savedPeriod) {
    const matchBtn = document.querySelector(`.period-btn[data-period="${savedPeriod}"]`);
    if (matchBtn) {
      document.querySelectorAll(".period-btn").forEach((b) => b.classList.remove("active"));
      matchBtn.classList.add("active");
      state.period = savedPeriod;
    }
  }
  document.querySelectorAll(".period-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".period-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.selectedDate = null;
      state.period = btn.dataset.period;
      localStorage.setItem("ma_period", state.period);
      state.lastTrafficKey = "";
      state.lastChannelsKey = "";
      state.lastMapKey = "";
      loadStats();
    });
  });

  // Calendário completo de visitas por dia
  const todayBadgeBtn = document.getElementById("todayBadge");
  if (todayBadgeBtn) {
    todayBadgeBtn.addEventListener("click", async () => {
      if (state.selectedDate) {
        const [y, m] = state.selectedDate.split("-").map(Number);
        state.calYear = y;
        state.calMonth = m;
      } else {
        const brtNow = new Date(Date.now() - 3 * 3600 * 1000);
        state.calYear = brtNow.getUTCFullYear();
        state.calMonth = brtNow.getUTCMonth() + 1;
      }
      openModal("modalCalendar");
      await renderCalendarMonth();
    });
  }

  const prevCalBtn = document.getElementById("btnCalPrev");
  if (prevCalBtn) {
    prevCalBtn.addEventListener("click", async () => {
      state.calMonth -= 1;
      if (state.calMonth < 1) { state.calMonth = 12; state.calYear -= 1; }
      await renderCalendarMonth();
    });
  }

  const nextCalBtn = document.getElementById("btnCalNext");
  if (nextCalBtn) {
    nextCalBtn.addEventListener("click", async () => {
      state.calMonth += 1;
      if (state.calMonth > 12) { state.calMonth = 1; state.calYear += 1; }
      await renderCalendarMonth();
    });
  }

  const calTodayBtn = document.getElementById("btnCalToday");
  if (calTodayBtn) {
    calTodayBtn.addEventListener("click", async () => {
      state.selectedDate = null;
      closeModal("modalCalendar");
      const matchBtn = document.querySelector(`.period-btn[data-period="${state.period}"]`);
      document.querySelectorAll(".period-btn").forEach((b) => b.classList.remove("active"));
      if (matchBtn) matchBtn.classList.add("active");
      state.lastTrafficKey = "";
      state.lastChannelsKey = "";
      state.lastMapKey = "";
      await loadStats();
    });
  }

  // Cadastrar site
  document.getElementById("formAddSite").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("inputSiteName").value.trim();
    const domain = document.getElementById("inputSiteDomain").value.trim();
    try {
      const created = await apiFetch("/api/sites", {
        method: "POST",
        body: JSON.stringify({ name, domain }),
      });
      closeModal("modalAddSite");
      showToast(`Site "${created.domain}" cadastrado!`);
      await loadSites(created.id);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Zerar histórico de visitas do site (limpa testes antigos)
  const resetBtn = document.getElementById("btnResetCurrentSite");
  if (resetBtn) {
    resetBtn.addEventListener("click", async () => {
      const site = state.sites.find((s) => s.id === state.activeSiteId);
      if (!site) return;
      if (!confirm(`Deseja zerar todo o histórico de visitas de "${site.domain}"?`)) return;
      try {
        await apiFetch(`/api/sites/${site.id}/reset`, { method: "DELETE" });
        state.lastTrafficKey = "";
        state.lastChannelsKey = "";
        state.lastMapKey = "";
        showToast(`Histórico de "${site.domain}" zerado!`);
        await loadSites(site.id);
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  // No PC (Windows), pede permissão de notificação nativa no 1º clique do usuário
  if (!window.AndroidBridge && "Notification" in window && Notification.permission === "default") {
    const askOnce = () => {
      Notification.requestPermission().catch(() => {});
      document.removeEventListener("click", askOnce);
    };
    document.addEventListener("click", askOnce, { once: true });
  }

  // Botão Sininho / Notificações (ao abrir, já zera o contador vermelho automaticamente)
  const bellBtn = document.getElementById("btnOpenNotifications");
  if (bellBtn) {
    bellBtn.addEventListener("click", async () => {
      openModal("modalNotifications");
      const badge = document.getElementById("bellBadge");
      if (badge) badge.style.display = "none";
      await loadNotifications(false);
      apiFetch("/api/notifications/read", { method: "POST" }).catch(() => {});
    });
  }

  document.querySelectorAll(".notif-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".notif-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const target = tab.dataset.notifTab;
      document.getElementById("notifTabFeed").style.display = target === "feed" ? "block" : "none";
      document.getElementById("notifTabSettings").style.display = target === "settings" ? "block" : "none";
    });
  });

  const markReadBtn = document.getElementById("btnMarkAllRead");
  if (markReadBtn) {
    markReadBtn.addEventListener("click", async () => {
      try {
        await apiFetch("/api/notifications/read", { method: "POST" });
        await loadNotifications(false);
        showToast("Notificações marcadas como lidas.");
      } catch {}
    });
  }

  const testNotifBtn = document.getElementById("btnTestNotification");
  if (testNotifBtn) {
    testNotifBtn.addEventListener("click", async () => {
      try {
        if (!window.AndroidBridge && "Notification" in window && Notification.permission === "default") {
          await Notification.requestPermission().catch(() => {});
        }
        await apiFetch("/api/notifications/test", { method: "POST" });
        if (!window.AndroidBridge && "Notification" in window && Notification.permission === "granted") {
          const n = new Notification("🔔 Teste Meu Analytics Pro", {
            body: "Notificações nativas no Windows estão funcionando!",
            icon: "/static/icon-192.png",
          });
          n.onclick = () => { window.focus(); n.close(); };
        }
        await loadNotifications(false);
        showToast("Notificação de teste enviada!");
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  const cfgMap = [
    ["cfgEnabled", "enabled"],
    ["cfgNewVisit", "notify_new_visit"],
    ["cfgMilestones", "notify_milestones"],
    ["cfgNewDomain", "notify_new_domain"],
    ["cfgDailySummary", "notify_daily_summary"],
    ["cfgDowntime", "notify_downtime"],
    ["cfgSound", "sound_enabled"],
  ];
  cfgMap.forEach(([elId, key]) => {
    const el = document.getElementById(elId);
    if (!el) return;
    el.addEventListener("change", async () => {
      try {
        const res = await apiFetch("/api/notifications/settings", {
          method: "PUT",
          body: JSON.stringify({ [key]: el.checked }),
        });
        state.notifSettings = res.settings;
        showToast("Configuração de alertas salva!");
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

// ----------------------------- Calendário Mensal ---------------------------

async function renderCalendarMonth() {
  const grid = document.getElementById("calGrid");
  const labelEl = document.getElementById("calMonthLabel");
  const totalEl = document.getElementById("calMonthTotal");
  if (!grid || state.activeSiteId === null || state.activeSiteId === undefined) return;

  const monthStr = `${state.calYear}-${String(state.calMonth).padStart(2, "0")}`;
  const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
    new Date(state.calYear, state.calMonth - 1, 15)
  );
  labelEl.textContent = monthName;
  totalEl.textContent = "Carregando...";
  grid.innerHTML = `<div class="empty-mini" style="grid-column:1/-1;">Carregando dias...</div>`;

  try {
    const data = await apiFetch(`/api/sites/${state.activeSiteId}/calendar?month=${monthStr}`);
    const daysData = data.days || {};
    totalEl.textContent = `${fmt.format(data.total_month || 0)} visitas no mês`;

    const firstWeekday = new Date(state.calYear, state.calMonth - 1, 1).getDay(); // 0=Dom
    const daysInMonth = new Date(state.calYear, state.calMonth, 0).getDate();
    const todayBrt = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

    let html = "";
    for (let i = 0; i < firstWeekday; i++) {
      html += `<div class="cal-day empty"></div>`;
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${monthStr}-${String(d).padStart(2, "0")}`;
      const info = daysData[iso];
      const views = info ? Number(info.views || 0) : 0;
      const cls = [
        "cal-day",
        views > 0 ? "has-views" : "",
        iso === todayBrt ? "is-today" : "",
        iso === state.selectedDate ? "is-selected" : "",
      ].filter(Boolean).join(" ");

      html += `
        <button type="button" class="${cls}" data-cal-date="${iso}">
          <span class="cal-day-num">${d}</span>
          ${views > 0 ? `<span class="cal-day-count">${fmt.format(views)}</span>` : `<span class="cal-day-zero">—</span>`}
        </button>
      `;
    }
    grid.innerHTML = html;

    grid.querySelectorAll("[data-cal-date]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        state.selectedDate = btn.dataset.calDate;
        document.querySelectorAll(".period-btn").forEach((b) => b.classList.remove("active"));
        closeModal("modalCalendar");
        state.lastTrafficKey = "";
        state.lastChannelsKey = "";
        state.lastMapKey = "";
        await loadStats();
      });
    });
  } catch (err) {
    grid.innerHTML = `<div class="empty-mini" style="grid-column:1/-1;">Erro ao carregar calendário.</div>`;
  }
}

// ----------------------------- Notificações --------------------------------

function playSubtleChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  } catch {}
}

async function loadNotifications(triggerPush = true) {
  try {
    const data = await apiFetch("/api/notifications");
    const badge = document.getElementById("bellBadge");
    if (badge) {
      if (data.unread_count > 0) {
        badge.textContent = data.unread_count > 99 ? "99+" : String(data.unread_count);
        badge.style.display = "inline-flex";
      } else {
        badge.style.display = "none";
      }
    }

    if (data.settings) {
      state.notifSettings = data.settings;
      const setChk = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.checked = Boolean(v);
      };
      setChk("cfgEnabled", data.settings.enabled);
      setChk("cfgNewVisit", data.settings.notify_new_visit);
      setChk("cfgMilestones", data.settings.notify_milestones);
      setChk("cfgNewDomain", data.settings.notify_new_domain);
      setChk("cfgDailySummary", data.settings.notify_daily_summary);
      setChk("cfgDowntime", data.settings.notify_downtime);
      setChk("cfgSound", data.settings.sound_enabled);
    }

    const items = data.items || [];
    const listEl = document.getElementById("notificationsList");
    if (listEl) {
      if (!items.length) {
        listEl.innerHTML = `<div class="empty-mini">Nenhuma notificação ainda.</div>`;
      } else {
        listEl.innerHTML = items
          .map(
            (n) => `
            <div class="notif-item ${n.is_read ? "" : "unread"}">
              <div class="feed-top">
                <span class="notif-item-title">${escapeHtml(n.title)}</span>
                <span class="muted" style="font-size:11px; flex-shrink:0;">${timeAgo(n.created_at)}</span>
              </div>
              <div class="notif-item-body">${escapeHtml(n.body)}</div>
            </div>
          `
          )
          .join("");
      }
    }

    // Som opcional + Notificação nativa do Windows quando chegar alerta novo com o app aberto no PC
    if (items.length) {
      const newestId = items[0].id;
      if (state.lastNotifId > 0 && newestId > state.lastNotifId && triggerPush) {
        const newItems = items.filter((i) => i.id > state.lastNotifId).reverse();
        if (!window.AndroidBridge && "Notification" in window && Notification.permission === "granted") {
          newItems.forEach((n) => {
            try {
              const wn = new Notification(n.title, {
                body: n.body,
                icon: "/static/icon-192.png",
                tag: `ma_${n.id}`,
              });
              wn.onclick = () => { window.focus(); wn.close(); };
            } catch {}
          });
        }
        if (state.notifSettings && state.notifSettings.sound_enabled) {
          playSubtleChime();
        }
      }
      state.lastNotifId = Math.max(state.lastNotifId, newestId);
      if (window.AndroidBridge && window.AndroidBridge.syncLastNotificationId) {
        window.AndroidBridge.syncLastNotificationId(state.lastNotifId);
      }
    }
  } catch {}
}

async function checkWebUpdatePill() {
  if (!window.AndroidBridge) return;
  try {
    const resp = await fetch("https://api.github.com/repos/praxedes19-sketch/meu-analytics-pro/releases/latest");
    if (!resp.ok) return;
    const rel = await resp.json();
    const latest = (rel.tag_name || "").replace(/^v/i, "");
    const installed = localStorage.getItem("ma_apk_version") || "1.2.0";
    if (!latest || latest === installed) return;
    const toNum = (v) => v.split(".").map((n) => parseInt(n, 10) || 0);
    const a = toNum(latest), b = toNum(installed);
    let isNewer = false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if ((a[i] || 0) > (b[i] || 0)) { isNewer = true; break; }
      if ((a[i] || 0) < (b[i] || 0)) break;
    }
    if (!isNewer) return;
    const apkAsset = (rel.assets || []).find((x) => (x.name || "").endsWith(".apk"));
    const url = apkAsset ? apkAsset.browser_download_url : rel.html_url;
    const btn = document.getElementById("btnAppUpdate");
    if (btn && url) {
      btn.href = url;
      btn.textContent = `🚀 Nova atualização (${rel.tag_name})`;
      btn.style.display = "inline-flex";
    }
  } catch {}
}

// ----------------------------- Inicialização -------------------------------

document.addEventListener("DOMContentLoaded", async () => {
  const isCloud = !["127.0.0.1", "localhost"].includes(window.location.hostname);
  if (isCloud) {
    const shutdownBtn = document.getElementById("btnShutdownApp");
    if (shutdownBtn) shutdownBtn.style.display = "none";
    const modeLabel = document.getElementById("serverModeLabel");
    if (modeLabel) modeLabel.textContent = "Cloudflare 24/7 Ativo";
  }

  bindEvents();
  await loadSites();
  await loadNotifications(false);
  checkWebUpdatePill();

  // No app Android, ao abrir ou voltar para o app, já limpa o número vermelho do sininho
  if (window.AndroidBridge) {
    const clearBellInApp = () => {
      const badge = document.getElementById("bellBadge");
      if (badge) badge.style.display = "none";
      apiFetch("/api/notifications/read", { method: "POST" }).catch(() => {});
    };
    clearBellInApp();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") clearBellInApp();
    });
  }

  // Evita qualquer re-renderização enquanto o usuário está arrastando o dedo na tela
  window.addEventListener("touchstart", () => { state.isTouching = true; }, { passive: true });
  window.addEventListener("touchend", () => {
    setTimeout(() => { state.isTouching = false; }, 600);
  }, { passive: true });

  // Atualização silenciosa em tempo real a cada 15s (só quando não estiver rolando)
  state.refreshTimer = setInterval(() => {
    if (document.visibilityState === "visible" && !state.isTouching) {
      if (state.activeSiteId !== null && state.activeSiteId !== undefined) loadStats().catch(() => {});
      loadNotifications(true).catch(() => {});
    }
  }, 15000);
});
