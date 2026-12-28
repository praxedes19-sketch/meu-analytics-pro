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
    document.getElementById("btnOpenInstall").style.display = "none";
    return;
  }

  document.getElementById("emptyState").style.display = "none";
  document.getElementById("dashboardContent").style.display = "block";
  document.getElementById("btnOpenInstall").style.display = "inline-block";

  if (selectId && state.sites.some((s) => s.id === selectId)) {
    state.activeSiteId = selectId;
  } else {
    const savedId = Number(localStorage.getItem("ma_active_site_id") || 0);
    if (savedId && state.sites.some((s) => s.id === savedId)) {
      state.activeSiteId = savedId;
    } else if (!state.activeSiteId || !state.sites.some((s) => s.id === state.activeSiteId)) {
      state.activeSiteId = state.sites[0].id;
    }
  }
  localStorage.setItem("ma_active_site_id", String(state.activeSiteId));

  renderSidebarSites();
  await loadStats();
}

async function loadStats() {
  if (!state.activeSiteId) return;
  const url = `/api/sites/${state.activeSiteId}/stats?period=${state.period}&include_simulated=${state.includeSimulated}`;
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
    renderSidebarSites();
    loadStats();
    closeSidebar();
  };

  container.innerHTML = state.sites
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
    tabsBar.innerHTML = state.sites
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

  // Banner de simulação
  const clearBtn = document.getElementById("btnClearSim");
  const pill = document.getElementById("simStatusPill");
  const hint = document.getElementById("simHintText");
  if (kpis.simulated_count > 0) {
    clearBtn.style.display = "inline-block";
    pill.textContent = `${fmt.format(kpis.simulated_count)} acessos de demonstração ativos`;
    hint.textContent = "Marque 'Só reais' no topo ou clique em 'Limpar Demo' quando quiser ver apenas visitas reais.";
  } else {
    clearBtn.style.display = "none";
    pill.textContent = "Somente tráfego real";
    hint.textContent = "Instale a tag no seu site ou clique em 'Simular Tráfego (Demo)' para testar os gráficos.";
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
    document.getElementById("kpiTopCountry").textContent = `${kpis.top_country.flag} ${kpis.top_country.name}`;
    document.getElementById("kpiTopCountrySub").textContent =
      `${fmt.format(kpis.top_country.views)} acessos (${kpis.top_country.percent}%)`;
  } else {
    document.getElementById("kpiTopCountry").textContent = "—";
    document.getElementById("kpiTopCountrySub").textContent = "Aguardando acessos";
  }

  // Gráficos & Mapas
  renderTrafficChart(data.timeseries);
  renderWorldMap(data.countries);
  renderChannelsChart(data.categories);

  // Listas
  renderRankList(
    "countriesList",
    data.countries.map((c) => ({
      icon: c.flag,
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
      icon: s.category === "search" ? "🔍" : s.category === "social" ? "📣" : s.category === "direct" ? "⚡" : "🔗",
      label: s.source,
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

  // Atualiza snippet de instalação
  updateInstallModal(site);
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
            <span>${hit.flag} ${escapeHtml(hit.country_name)}${cityPart}</span>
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
          label: "Buscas Orgânicas",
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

  const hasData = categories && categories.length > 0;
  const labels = hasData ? categories.map((c) => c.label) : ["Sem dados"];
  const values = hasData ? categories.map((c) => c.views) : [1];
  const colors = hasData
    ? categories.map((c) => colorMap[c.key] || "#94a3b8")
    : ["rgba(148,163,184,0.15)"];

  state.channelsChart = new Chart(ctx, {
    type: "doughnut",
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
      cutout: "66%",
      plugins: {
        legend: {
          position: "bottom",
          labels: { color: "#cbd5e1", boxWidth: 10, padding: 14, font: { size: 11.5 } },
        },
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
  // Abrir modais
  ["btnOpenAddSite", "btnAddSiteTop", "btnEmptyAdd"].forEach((id) => {
    document.getElementById(id).addEventListener("click", () => {
      document.getElementById("formAddSite").reset();
      openModal("modalAddSite");
      setTimeout(() => document.getElementById("inputSiteName").focus(), 50);
    });
  });

  document.getElementById("btnOpenInstall").addEventListener("click", () => openModal("modalInstall"));
  document.getElementById("btnOpenApkInfo").addEventListener("click", () => openModal("modalApkInfo"));
  document.getElementById("btnShutdownApp").addEventListener("click", async () => {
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
      state.period = btn.dataset.period;
      localStorage.setItem("ma_period", state.period);
      loadStats();
    });
  });

  // Toggle apenas reais
  document.getElementById("toggleOnlyReal").addEventListener("change", (e) => {
    state.includeSimulated = !e.target.checked;
    loadStats();
  });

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
      openModal("modalInstall");
    } catch (err) {
      showToast(err.message);
    }
  });

  // Copiar snippet
  document.getElementById("btnCopySnippet").addEventListener("click", async () => {
    const code = document.getElementById("installSnippetCode").textContent;
    try {
      await navigator.clipboard.writeText(code);
      showToast("Código copiado! Cole dentro do <head> do seu site.");
    } catch {
      showToast("Selecione e copie o código manualmente.");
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
        closeModal("modalInstall");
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

  // Excluir site
  document.getElementById("btnDeleteCurrentSite").addEventListener("click", async () => {
    const site = state.sites.find((s) => s.id === state.activeSiteId);
    if (!site) return;
    if (!confirm(`Tem certeza que deseja excluir "${site.domain}" e todo o histórico dele?`)) return;
    try {
      await apiFetch(`/api/sites/${site.id}`, { method: "DELETE" });
      closeModal("modalInstall");
      showToast(`Site "${site.domain}" removido.`);
      await loadSites();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Simular tráfego demo
  document.getElementById("btnSimulate").addEventListener("click", async () => {
    if (!state.activeSiteId) return;
    try {
      const res = await apiFetch(`/api/sites/${state.activeSiteId}/simulate`, {
        method: "POST",
        body: JSON.stringify({ count: 220, days: 30 }),
      });
      showToast(`${res.inserted} acessos de demonstração gerados!`);
      await loadSites(state.activeSiteId);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Limpar demo
  document.getElementById("btnClearSim").addEventListener("click", async () => {
    if (!state.activeSiteId) return;
    try {
      const res = await apiFetch(`/api/sites/${state.activeSiteId}/simulated`, {
        method: "DELETE",
      });
      showToast(`${res.deleted} acessos de demonstração removidos.`);
      await loadSites(state.activeSiteId);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Testar 1 visita real agora
  document.getElementById("btnSendRealPing").addEventListener("click", async () => {
    const site = state.sites.find((s) => s.id === state.activeSiteId);
    if (!site) return;
    try {
      await apiFetch("/api/collect", {
        method: "POST",
        body: JSON.stringify({
          site_key: site.site_key,
          domain: site.domain,
          url: `https://${site.domain}/?q=teste+real`,
          title: `${site.name} — Visita Real`,
          referrer: "https://www.google.com/",
          screen_width: window.innerWidth,
        }),
      });
      showToast("1 visita real registrada com sucesso!");
      await loadSites(state.activeSiteId);
      await loadNotifications(true);
    } catch (err) {
      showToast(err.message);
    }
  });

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
        const res = await apiFetch("/api/notifications/test", { method: "POST" });
        if (window.AndroidBridge && window.AndroidBridge.showNotification) {
          window.AndroidBridge.showNotification(
            "🔔 Teste Meu Analytics Pro",
            "Suas notificações nativas estão funcionando perfeitamente!",
            res.id || Date.now()
          );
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

    // Dispara push nativo no Android (e som opcional) para alertas novos
    if (items.length) {
      const newestId = items[0].id;
      if (state.lastNotifId > 0 && newestId > state.lastNotifId && triggerPush) {
        const newItems = items.filter((i) => i.id > state.lastNotifId).reverse();
        newItems.forEach((n) => {
          if (window.AndroidBridge && window.AndroidBridge.showNotification) {
            window.AndroidBridge.showNotification(n.title, n.body, n.id);
          }
        });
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
      if (state.activeSiteId) loadStats().catch(() => {});
      loadNotifications(true).catch(() => {});
    }
  }, 15000);
});
