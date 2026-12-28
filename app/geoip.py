"""Geolocalização real de IP com cache local em SQLite e fallback seguro."""

from __future__ import annotations

import ipaddress
import time
from typing import Dict, Tuple

import httpx

from .database import get_db, utc_now_iso

# Cache em memória para evitar idas ao disco em alto volume
_MEM_CACHE: Dict[str, Tuple[str, str, str, float]] = {}
_CACHE_TTL = 60 * 60 * 24 * 7  # 7 dias


COUNTRY_NAMES_PT: Dict[str, str] = {
    "BR": "Brasil",
    "US": "Estados Unidos",
    "PT": "Portugal",
    "AR": "Argentina",
    "ES": "Espanha",
    "MX": "México",
    "CO": "Colômbia",
    "CL": "Chile",
    "PE": "Peru",
    "UY": "Uruguai",
    "PY": "Paraguai",
    "DE": "Alemanha",
    "FR": "França",
    "GB": "Reino Unido",
    "IT": "Itália",
    "CA": "Canadá",
    "JP": "Japão",
    "AO": "Angola",
    "MZ": "Moçambique",
    "CH": "Suíça",
    "NL": "Países Baixos",
    "IN": "Índia",
    "AU": "Austrália",
    "IE": "Irlanda",
    "LOCAL": "Rede Local",
    "UN": "Desconhecido",
}


def country_code_to_flag(code: str) -> str:
    code = (code or "").upper()
    if len(code) != 2 or not code.isalpha():
        return "🌐"
    return chr(ord(code[0]) + 127397) + chr(ord(code[1]) + 127397)


def _is_private_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
        return (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_reserved
            or ip_obj.is_link_local
        )
    except ValueError:
        return True


def resolve_ip_geo(ip_str: str) -> Tuple[str, str, str]:
    """Retorna (country_code, country_name, city) para o IP informado."""
    ip_str = (ip_str or "").strip()
    if not ip_str or _is_private_ip(ip_str):
        return ("BR", "Brasil (Local)", "Localhost")

    now = time.time()
    cached = _MEM_CACHE.get(ip_str)
    if cached and (now - cached[3]) < _CACHE_TTL:
        return (cached[0], cached[1], cached[2])

    # Verifica cache persistente no SQLite
    with get_db() as conn:
        row = conn.execute(
            "SELECT country_code, country_name, city FROM ip_cache WHERE ip = ?",
            (ip_str,),
        ).fetchone()
        if row:
            code, name, city = row["country_code"], row["country_name"], row["city"]
            _MEM_CACHE[ip_str] = (code, name, city, now)
            return (code, name, city)

    # Consulta externa leve com timeout curto para nunca travar o tracking
    code, name, city = "UN", "Desconhecido", ""
    try:
        resp = httpx.get(
            f"http://ip-api.com/json/{ip_str}?fields=status,countryCode,country,city",
            timeout=2.0,
        )
        if resp.status_code == 200:
            data = resp.json()
            if data.get("status") == "success":
                code = (data.get("countryCode") or "UN").upper()
                raw_name = data.get("country") or "Desconhecido"
                name = COUNTRY_NAMES_PT.get(code, raw_name)
                city = data.get("city") or ""
    except Exception:
        pass

    _MEM_CACHE[ip_str] = (code, name, city, now)
    try:
        with get_db() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO ip_cache (ip, country_code, country_name, city, updated_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (ip_str, code, name, city, utc_now_iso()),
            )
    except Exception:
        pass

    return (code, name, city)
