"""MeuAnalytics Pro — Plataforma pessoal de Analytics em Python (FastAPI + SQLite)."""

from __future__ import annotations

import hashlib
import os
import random
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .database import (
    generate_site_key,
    get_db,
    init_db,
    normalize_domain,
    utc_now_iso,
)
from .geoip import country_code_to_flag, resolve_ip_geo
from .parser import parse_source_and_search, parse_user_agent

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(
    title="MeuAnalytics Pro",
    description="Google Analytics pessoal em Python — pronto para PC e futuro APK.",
    version="1.0.0",
)

# CORS liberado para que qualquer site seu possa enviar beacons de visita
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


# ----------------------------- Modelos Pydantic -----------------------------


class SiteCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    domain: str = Field(..., min_length=3, max_length=120)


class CollectPayload(BaseModel):
    site_key: Optional[str] = None
    domain: Optional[str] = None
    url: str = "/"
    title: str = ""
    referrer: str = ""
    session_id: str = ""
    screen_width: int = 0
    search_query: str = ""


class SimulateRequest(BaseModel):
    count: int = Field(default=180, ge=10, le=1000)
    days: int = Field(default=30, ge=1, le=90)


# ----------------------------- Utilitários ----------------------------------


def _extract_client_ip(request: Request) -> str:
    for header in ("cf-connecting-ip", "x-real-ip", "x-forwarded-for"):
        val = request.headers.get(header)
        if val:
            return val.split(",")[0].strip()
    return request.client.host if request.client else "127.0.0.1"


def _compute_visitor_hash(ip: str, user_agent: str, site_key: str) -> str:
    """Hash diário amigável à privacidade (não armazena IP em texto puro)."""
    day_salt = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    raw = f"{ip}|{user_agent}|{site_key}|{day_salt}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def _extract_path(url_or_path: str) -> str:
    if not url_or_path:
        return "/"
    parsed = urlparse(url_or_path)
    path = parsed.path or "/"
    if not path.startswith("/"):
        path = "/" + path
    return path[:250]


def _pct_change(current: float, previous: float) -> Optional[float]:
    if previous <= 0:
        return 100.0 if current > 0 else 0.0
    return round(((current - previous) / previous) * 100.0, 1)


def _period_delta(period: str) -> Optional[timedelta]:
    mapping = {
        "24h": timedelta(hours=24),
        "7d": timedelta(days=7),
        "30d": timedelta(days=30),
        "90d": timedelta(days=90),
    }
    return mapping.get(period)


# ----------------------------- Script Tracker JS ----------------------------


TRACKER_JS_TEMPLATE = r"""/* MeuAnalytics Pro — Tracker Leve (Zero Cookies, SPA-Ready) */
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
    function sendHit(customUrl) {
      var url = customUrl || window.location.href;
      if (url === lastPath) return;
      lastPath = url;

      var payload = JSON.stringify({
        site_key: siteKey,
        domain: domain,
        url: url,
        title: document.title || "",
        referrer: document.referrer || "",
        session_id: sessionId,
        screen_width: window.innerWidth || 0
      });

      if (navigator.sendBeacon) {
        var blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon(endpoint, blob);
      } else {
        fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
          mode: "cors"
        }).catch(function () {});
      }
    }

    // Dispara no carregamento inicial
    sendHit();

    // Suporte automático para SPAs (React, Next.js, Vue, etc.)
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
"""


@app.get("/tracker.js")
def serve_tracker_js() -> Response:
    return Response(
        content=TRACKER_JS_TEMPLATE,
        media_type="application/javascript; charset=utf-8",
        headers={"Cache-Control": "public, max-age=300"},
    )


# ----------------------------- API de Coleta --------------------------------


@app.post("/api/collect")
async def collect_pageview(payload: CollectPayload, request: Request) -> Dict[str, Any]:
    with get_db() as conn:
        site = None
        if payload.site_key:
            site = conn.execute(
                "SELECT * FROM sites WHERE site_key = ?", (payload.site_key.strip(),)
            ).fetchone()
        if site is None and payload.domain:
            norm = normalize_domain(payload.domain)
            site = conn.execute(
                "SELECT * FROM sites WHERE domain = ?", (norm,)
            ).fetchone()

        if site is None:
            raise HTTPException(
                status_code=404,
                detail="Site não encontrado. Cadastre o domínio no painel primeiro.",
            )

        client_ip = _extract_client_ip(request)
        ua = request.headers.get("user-agent", "")
        device_type, browser, os_name = parse_user_agent(ua)
        source, source_cat, parsed_query = parse_source_and_search(
            payload.url, payload.referrer, site["domain"]
        )
        search_query = (payload.search_query or parsed_query or "").strip()[:120]
        country_code, country_name, city = resolve_ip_geo(client_ip)
        visitor_hash = _compute_visitor_hash(client_ip, ua, site["site_key"])
        session_id = (payload.session_id or visitor_hash)[:48]
        path = _extract_path(payload.url)
        now_iso = utc_now_iso()

        conn.execute(
            """
            INSERT INTO pageviews (
                site_id, visitor_hash, session_id, path, title, referrer,
                source, source_category, search_query, country_code, country_name,
                city, device_type, browser, os, screen_width, is_simulated, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (
                site["id"],
                visitor_hash,
                session_id,
                path,
                (payload.title or "")[:180],
                (payload.referrer or "")[:300],
                source,
                source_cat,
                search_query,
                country_code,
                country_name,
                city,
                device_type,
                browser,
                os_name,
                max(0, int(payload.screen_width or 0)),
                now_iso,
            ),
        )

    return {"ok": True, "recorded_at": now_iso}


# ----------------------------- Gestão de Sites ------------------------------


@app.get("/api/sites")
def list_sites() -> List[Dict[str, Any]]:
    five_min_ago = (datetime.now(timezone.utc) - timedelta(minutes=5)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )
    day_ago = (datetime.now(timezone.utc) - timedelta(hours=24)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )

    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT
                s.id, s.name, s.domain, s.site_key, s.created_at,
                (SELECT COUNT(*) FROM pageviews p WHERE p.site_id = s.id) AS total_views,
                (SELECT COUNT(*) FROM pageviews p WHERE p.site_id = s.id AND p.created_at >= ?) AS views_24h,
                (SELECT COUNT(DISTINCT p.visitor_hash) FROM pageviews p WHERE p.site_id = s.id AND p.created_at >= ?) AS active_now
            FROM sites s
            ORDER BY s.created_at DESC
            """,
            (day_ago, five_min_ago),
        ).fetchall()

    return [dict(r) for r in rows]


@app.post("/api/sites", status_code=201)
def create_site(body: SiteCreate) -> Dict[str, Any]:
    domain = normalize_domain(body.domain)
    if not domain or "." not in domain and domain != "localhost":
        raise HTTPException(
            status_code=400, detail="Informe um domínio válido (ex: meusite.com.br)."
        )

    site_key = generate_site_key()
    now_iso = utc_now_iso()
    try:
        with get_db() as conn:
            cur = conn.execute(
                """
                INSERT INTO sites (name, domain, site_key, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (body.name.strip(), domain, site_key, now_iso),
            )
            site_id = cur.lastrowid
    except Exception as exc:
        if "UNIQUE" in str(exc).upper():
            raise HTTPException(
                status_code=409, detail=f"O domínio '{domain}' já está cadastrado."
            ) from exc
        raise

    return {
        "id": site_id,
        "name": body.name.strip(),
        "domain": domain,
        "site_key": site_key,
        "created_at": now_iso,
        "total_views": 0,
        "views_24h": 0,
        "active_now": 0,
    }


@app.delete("/api/sites/{site_id}")
def delete_site(site_id: int) -> Dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM sites WHERE id = ?", (site_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Site não encontrado.")
    return {"ok": True}


# ----------------------------- Estatísticas ---------------------------------


@app.get("/api/sites/{site_id}/stats")
def get_site_stats(
    site_id: int,
    period: str = Query("30d", pattern="^(24h|7d|30d|90d|all)$"),
    include_simulated: bool = Query(True),
) -> Dict[str, Any]:
    now = datetime.now(timezone.utc)
    delta = _period_delta(period)

    sim_clause = "" if include_simulated else "AND is_simulated = 0"

    with get_db() as conn:
        site = conn.execute("SELECT * FROM sites WHERE id = ?", (site_id,)).fetchone()
        if not site:
            raise HTTPException(status_code=404, detail="Site não encontrado.")

        if delta:
            start_dt = now - delta
            prev_start_dt = start_dt - delta
            start_iso = start_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
            prev_start_iso = prev_start_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
            time_filter = "AND created_at >= ?"
            params: List[Any] = [site_id, start_iso]
        else:
            start_dt = None
            start_iso = None
            prev_start_iso = None
            time_filter = ""
            params = [site_id]

        # 1. KPIs principais do período atual
        kpi_row = conn.execute(
            f"""
            SELECT
                COUNT(*) AS pageviews,
                COUNT(DISTINCT visitor_hash) AS unique_visitors,
                COUNT(DISTINCT session_id) AS sessions,
                SUM(CASE WHEN source_category = 'search' THEN 1 ELSE 0 END) AS search_visits,
                SUM(CASE WHEN is_simulated = 1 THEN 1 ELSE 0 END) AS simulated_count
            FROM pageviews
            WHERE site_id = ? {time_filter} {sim_clause}
            """,
            params,
        ).fetchone()

        pageviews = int(kpi_row["pageviews"] or 0)
        unique_visitors = int(kpi_row["unique_visitors"] or 0)
        sessions = int(kpi_row["sessions"] or 0)
        search_visits = int(kpi_row["search_visits"] or 0)
        simulated_count = int(kpi_row["simulated_count"] or 0)
        pages_per_session = round(pageviews / sessions, 2) if sessions > 0 else 0.0
        search_share = round((search_visits / pageviews) * 100.0, 1) if pageviews > 0 else 0.0

        # Comparação com o período anterior
        pv_growth = None
        uv_growth = None
        search_growth = None
        if delta and prev_start_iso and start_iso:
            prev_row = conn.execute(
                f"""
                SELECT
                    COUNT(*) AS pageviews,
                    COUNT(DISTINCT visitor_hash) AS unique_visitors,
                    SUM(CASE WHEN source_category = 'search' THEN 1 ELSE 0 END) AS search_visits
                FROM pageviews
                WHERE site_id = ? AND created_at >= ? AND created_at < ? {sim_clause}
                """,
                [site_id, prev_start_iso, start_iso],
            ).fetchone()
            pv_growth = _pct_change(pageviews, int(prev_row["pageviews"] or 0))
            uv_growth = _pct_change(unique_visitors, int(prev_row["unique_visitors"] or 0))
            search_growth = _pct_change(search_visits, int(prev_row["search_visits"] or 0))

        # Visitantes ativos agora (últimos 5 min)
        five_min_ago = (now - timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
        active_now = int(
            conn.execute(
                f"""
                SELECT COUNT(DISTINCT visitor_hash)
                FROM pageviews
                WHERE site_id = ? AND created_at >= ? {sim_clause}
                """,
                [site_id, five_min_ago],
            ).fetchone()[0]
            or 0
        )

        # 2. Série temporal (por hora em 24h, por dia nos demais períodos)
        if period == "24h":
            bucket_expr = "substr(created_at, 1, 13)"  # YYYY-MM-DDTHH
            ts_rows = conn.execute(
                f"""
                SELECT
                    {bucket_expr} AS bucket,
                    COUNT(*) AS pageviews,
                    COUNT(DISTINCT visitor_hash) AS visitors,
                    SUM(CASE WHEN source_category = 'search' THEN 1 ELSE 0 END) AS searches
                FROM pageviews
                WHERE site_id = ? {time_filter} {sim_clause}
                GROUP BY bucket
                ORDER BY bucket ASC
                """,
                params,
            ).fetchall()
            row_map = {r["bucket"]: r for r in ts_rows}
            timeseries = []
            for h in range(23, -1, -1):
                dt = now - timedelta(hours=h)
                key = dt.strftime("%Y-%m-%dT%H")
                r = row_map.get(key)
                timeseries.append(
                    {
                        "label": dt.strftime("%Hh"),
                        "bucket": key,
                        "pageviews": int(r["pageviews"]) if r else 0,
                        "visitors": int(r["visitors"]) if r else 0,
                        "searches": int(r["searches"]) if r else 0,
                    }
                )
        else:
            bucket_expr = "substr(created_at, 1, 10)"  # YYYY-MM-DD
            ts_rows = conn.execute(
                f"""
                SELECT
                    {bucket_expr} AS bucket,
                    COUNT(*) AS pageviews,
                    COUNT(DISTINCT visitor_hash) AS visitors,
                    SUM(CASE WHEN source_category = 'search' THEN 1 ELSE 0 END) AS searches
                FROM pageviews
                WHERE site_id = ? {time_filter} {sim_clause}
                GROUP BY bucket
                ORDER BY bucket ASC
                """,
                params,
            ).fetchall()
            row_map = {r["bucket"]: r for r in ts_rows}
            if delta:
                num_days = delta.days
                timeseries = []
                for d in range(num_days - 1, -1, -1):
                    dt = now - timedelta(days=d)
                    key = dt.strftime("%Y-%m-%d")
                    r = row_map.get(key)
                    timeseries.append(
                        {
                            "label": dt.strftime("%d/%m"),
                            "bucket": key,
                            "pageviews": int(r["pageviews"]) if r else 0,
                            "visitors": int(r["visitors"]) if r else 0,
                            "searches": int(r["searches"]) if r else 0,
                        }
                    )
            else:
                timeseries = [
                    {
                        "label": r["bucket"][8:10] + "/" + r["bucket"][5:7],
                        "bucket": r["bucket"],
                        "pageviews": int(r["pageviews"]),
                        "visitors": int(r["visitors"]),
                        "searches": int(r["searches"]),
                    }
                    for r in ts_rows
                ]

        # 3. Países (para Mapa Mundi + Ranking com bandeiras)
        country_rows = conn.execute(
            f"""
            SELECT
                country_code,
                country_name,
                COUNT(*) AS views,
                COUNT(DISTINCT visitor_hash) AS visitors
            FROM pageviews
            WHERE site_id = ? {time_filter} {sim_clause}
            GROUP BY country_code, country_name
            ORDER BY views DESC
            LIMIT 25
            """,
            params,
        ).fetchall()
        countries = [
            {
                "code": r["country_code"],
                "name": r["country_name"],
                "flag": country_code_to_flag(r["country_code"]),
                "views": int(r["views"]),
                "visitors": int(r["visitors"]),
                "percent": round((int(r["views"]) / pageviews) * 100.0, 1)
                if pageviews > 0
                else 0.0,
            }
            for r in country_rows
        ]

        # 4. Origens de tráfego (Buscadores, Redes Sociais, Direto, Referência)
        source_rows = conn.execute(
            f"""
            SELECT
                source,
                source_category,
                COUNT(*) AS views,
                COUNT(DISTINCT visitor_hash) AS visitors
            FROM pageviews
            WHERE site_id = ? {time_filter} {sim_clause}
            GROUP BY source, source_category
            ORDER BY views DESC
            LIMIT 12
            """,
            params,
        ).fetchall()
        sources = [
            {
                "source": r["source"],
                "category": r["source_category"],
                "views": int(r["views"]),
                "visitors": int(r["visitors"]),
                "percent": round((int(r["views"]) / pageviews) * 100.0, 1)
                if pageviews > 0
                else 0.0,
            }
            for r in source_rows
        ]

        # Categorias agregadas (para gráfico de rosca)
        cat_rows = conn.execute(
            f"""
            SELECT source_category, COUNT(*) AS views
            FROM pageviews
            WHERE site_id = ? {time_filter} {sim_clause}
            GROUP BY source_category
            ORDER BY views DESC
            """,
            params,
        ).fetchall()
        cat_labels = {
            "search": "Buscas Orgânicas",
            "direct": "Acesso Direto",
            "social": "Redes Sociais",
            "referral": "Referências",
            "campaign": "Campanhas (UTM)",
        }
        categories = [
            {
                "key": r["source_category"],
                "label": cat_labels.get(r["source_category"], r["source_category"]),
                "views": int(r["views"]),
                "percent": round((int(r["views"]) / pageviews) * 100.0, 1)
                if pageviews > 0
                else 0.0,
            }
            for r in cat_rows
        ]

        # 5. Termos de Busca (Volume de Buscas capturado via URL/referrer)
        query_rows = conn.execute(
            f"""
            SELECT search_query, COUNT(*) AS count, source
            FROM pageviews
            WHERE site_id = ? {time_filter} {sim_clause} AND search_query != ''
            GROUP BY search_query
            ORDER BY count DESC
            LIMIT 15
            """,
            params,
        ).fetchall()
        search_terms = [
            {"term": r["search_query"], "count": int(r["count"]), "source": r["source"]}
            for r in query_rows
        ]

        # 6. Páginas mais acessadas
        page_rows = conn.execute(
            f"""
            SELECT
                path,
                MAX(title) AS title,
                COUNT(*) AS views,
                COUNT(DISTINCT visitor_hash) AS visitors
            FROM pageviews
            WHERE site_id = ? {time_filter} {sim_clause}
            GROUP BY path
            ORDER BY views DESC
            LIMIT 15
            """,
            params,
        ).fetchall()
        pages = [
            {
                "path": r["path"],
                "title": r["title"] or r["path"],
                "views": int(r["views"]),
                "visitors": int(r["visitors"]),
                "percent": round((int(r["views"]) / pageviews) * 100.0, 1)
                if pageviews > 0
                else 0.0,
            }
            for r in page_rows
        ]

        # 7. Dispositivos e Navegadores
        device_rows = conn.execute(
            f"""
            SELECT device_type, COUNT(*) AS views
            FROM pageviews
            WHERE site_id = ? {time_filter} {sim_clause}
            GROUP BY device_type
            ORDER BY views DESC
            """,
            params,
        ).fetchall()
        devices = [
            {
                "name": r["device_type"],
                "views": int(r["views"]),
                "percent": round((int(r["views"]) / pageviews) * 100.0, 1)
                if pageviews > 0
                else 0.0,
            }
            for r in device_rows
        ]

        browser_rows = conn.execute(
            f"""
            SELECT browser, COUNT(*) AS views
            FROM pageviews
            WHERE site_id = ? {time_filter} {sim_clause}
            GROUP BY browser
            ORDER BY views DESC
            LIMIT 6
            """,
            params,
        ).fetchall()
        browsers = [
            {
                "name": r["browser"],
                "views": int(r["views"]),
                "percent": round((int(r["views"]) / pageviews) * 100.0, 1)
                if pageviews > 0
                else 0.0,
            }
            for r in browser_rows
        ]

        # 8. Feed de acessos recentes (Tempo Real)
        recent_rows = conn.execute(
            f"""
            SELECT
                path, source, source_category, search_query,
                country_code, country_name, city,
                device_type, browser, is_simulated, created_at
            FROM pageviews
            WHERE site_id = ? {sim_clause}
            ORDER BY created_at DESC
            LIMIT 20
            """,
            [site_id],
        ).fetchall()
        recent = [
            {
                "path": r["path"],
                "source": r["source"],
                "category": r["source_category"],
                "search_query": r["search_query"],
                "country_code": r["country_code"],
                "country_name": r["country_name"],
                "flag": country_code_to_flag(r["country_code"]),
                "city": r["city"],
                "device": r["device_type"],
                "browser": r["browser"],
                "is_simulated": bool(r["is_simulated"]),
                "created_at": r["created_at"],
            }
            for r in recent_rows
        ]

    return {
        "site": dict(site),
        "period": period,
        "include_simulated": include_simulated,
        "kpis": {
            "pageviews": pageviews,
            "unique_visitors": unique_visitors,
            "sessions": sessions,
            "pages_per_session": pages_per_session,
            "active_now": active_now,
            "search_visits": search_visits,
            "search_share": search_share,
            "top_country": countries[0] if countries else None,
            "simulated_count": simulated_count,
            "growth": {
                "pageviews": pv_growth,
                "visitors": uv_growth,
                "searches": search_growth,
            },
        },
        "timeseries": timeseries,
        "countries": countries,
        "sources": sources,
        "categories": categories,
        "search_terms": search_terms,
        "pages": pages,
        "devices": devices,
        "browsers": browsers,
        "recent": recent,
    }


# ----------------------------- Simulador de Teste ---------------------------


@app.post("/api/sites/{site_id}/simulate")
def simulate_traffic(site_id: int, body: SimulateRequest) -> Dict[str, Any]:
    """Gera acessos marcados como teste (is_simulated=1) para validar o painel."""
    with get_db() as conn:
        site = conn.execute("SELECT * FROM sites WHERE id = ?", (site_id,)).fetchone()
        if not site:
            raise HTTPException(status_code=404, detail="Site não encontrado.")

        now = datetime.now(timezone.utc)
        weighted_countries = [
            ("BR", "Brasil", "São Paulo", 46),
            ("US", "Estados Unidos", "Miami", 15),
            ("PT", "Portugal", "Lisboa", 12),
            ("AR", "Argentina", "Buenos Aires", 6),
            ("ES", "Espanha", "Madri", 5),
            ("MX", "México", "Cidade do México", 4),
            ("DE", "Alemanha", "Berlim", 3),
            ("GB", "Reino Unido", "Londres", 3),
            ("CA", "Canadá", "Toronto", 3),
            ("AO", "Angola", "Luanda", 3),
        ]
        weighted_sources = [
            ("Google", "search", 42),
            ("Direto", "direct", 22),
            ("Instagram", "social", 12),
            ("YouTube", "social", 8),
            ("Bing", "search", 6),
            ("Facebook", "social", 4),
            ("DuckDuckGo", "search", 3),
            ("parceiro.com", "referral", 3),
        ]
        sample_pages = [
            ("/", "Página Inicial", 32),
            ("/produtos", "Produtos", 18),
            ("/blog/guia-completo", "Guia Completo", 14),
            ("/contato", "Contato", 11),
            ("/precos", "Planos e Preços", 10),
            ("/sobre", "Sobre Nós", 8),
            ("/buscar", "Resultados da Busca", 7),
        ]
        sample_queries = [
            "melhor oferta hoje",
            "como funciona",
            "preço atualizado",
            "download gratis",
            "contato whatsapp",
            "tutorial passo a passo",
            "avaliacao clientes",
            "promocao",
        ]
        devices = [("Mobile", 58), ("Desktop", 37), ("Tablet", 5)]
        browsers = [("Chrome", 62), ("Safari", 18), ("Edge", 10), ("Firefox", 6), ("Opera", 4)]
        os_by_device = {
            "Mobile": ["Android", "iOS"],
            "Desktop": ["Windows", "macOS", "Linux"],
            "Tablet": ["iOS", "Android"],
        }

        def pick(items):
            weights = [x[-1] for x in items]
            return random.choices(items, weights=weights, k=1)[0]

        visitor_pool = [f"sim_v_{i:04d}" for i in range(max(15, body.count // 3))]
        rows_to_insert = []

        for idx in range(body.count):
            # Mantém alguns acessos nos últimos 4 minutos para acender o "Online Agora"
            if idx < 4:
                offset_sec = random.randint(5, 240)
            else:
                offset_sec = random.randint(300, body.days * 86400)
            ts = (now - timedelta(seconds=offset_sec)).strftime("%Y-%m-%dT%H:%M:%SZ")

            c_code, c_name, city, _ = pick(weighted_countries)
            src_name, src_cat, _ = pick(weighted_sources)
            path, title, _ = pick(sample_pages)
            dev_name, _ = pick(devices)
            br_name, _ = pick(browsers)
            os_name = random.choice(os_by_device[dev_name])
            visitor = random.choice(visitor_pool)
            session = f"{visitor}_{offset_sec // 1800}"
            s_query = ""
            if src_cat == "search" and random.random() < 0.55:
                s_query = random.choice(sample_queries)
            elif path == "/buscar":
                s_query = random.choice(sample_queries)

            rows_to_insert.append(
                (
                    site_id,
                    visitor,
                    session,
                    path,
                    title,
                    "",
                    src_name,
                    src_cat,
                    s_query,
                    c_code,
                    c_name,
                    city,
                    dev_name,
                    br_name,
                    os_name,
                    390 if dev_name == "Mobile" else 1440,
                    1,
                    ts,
                )
            )

        conn.executemany(
            """
            INSERT INTO pageviews (
                site_id, visitor_hash, session_id, path, title, referrer,
                source, source_category, search_query, country_code, country_name,
                city, device_type, browser, os, screen_width, is_simulated, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows_to_insert,
        )

    return {"ok": True, "inserted": len(rows_to_insert)}


@app.delete("/api/sites/{site_id}/simulated")
def clear_simulated(site_id: int) -> Dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute(
            "DELETE FROM pageviews WHERE site_id = ? AND is_simulated = 1",
            (site_id,),
        )
    return {"ok": True, "deleted": cur.rowcount}


# ----------------------------- PWA & Frontend -------------------------------


@app.get("/manifest.json")
def pwa_manifest() -> JSONResponse:
    return JSONResponse(
        {
            "name": "MeuAnalytics Pro",
            "short_name": "MeuAnalytics",
            "description": "Painel pessoal de tráfego real para seus sites.",
            "start_url": "/",
            "display": "standalone",
            "background_color": "#070b14",
            "theme_color": "#070b14",
            "orientation": "any",
        }
    )


@app.get("/api/health")
def health() -> Dict[str, str]:
    return {"status": "ok", "service": "MeuAnalytics Pro"}


@app.get("/favicon.ico")
def favicon() -> Response:
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
        '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
        '<stop offset="0%" stop-color="#6366f1"/><stop offset="100%" stop-color="#06b6d4"/>'
        '</linearGradient></defs>'
        '<rect width="64" height="64" rx="16" fill="url(#g)"/>'
        '<path d="M16 44L27 33L35 40L48 22" stroke="#fff" stroke-width="5" '
        'stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
        "</svg>"
    )
    return Response(content=svg, media_type="image/svg+xml")


@app.post("/api/shutdown")
def shutdown_server() -> Dict[str, bool]:
    """Encerra o servidor local em segundo plano de forma limpa."""
    def _stop() -> None:
        time.sleep(0.4)
        os._exit(0)

    threading.Thread(target=_stop, daemon=True).start()
    return {"ok": True}


# Arquivos estáticos e página principal
if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
def serve_index() -> FileResponse:
    index_path = STATIC_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=500, detail="Frontend não encontrado.")
    return FileResponse(index_path)
