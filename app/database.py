"""Camada de banco de dados SQLite para o MeuAnalytics Pro."""

from __future__ import annotations

import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "analytics.db"


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS sites (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                domain TEXT NOT NULL UNIQUE,
                site_key TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS pageviews (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                site_id INTEGER NOT NULL,
                visitor_hash TEXT NOT NULL,
                session_id TEXT NOT NULL,
                path TEXT NOT NULL,
                title TEXT DEFAULT '',
                referrer TEXT DEFAULT '',
                source TEXT DEFAULT 'Direto',
                source_category TEXT DEFAULT 'direct',
                search_query TEXT DEFAULT '',
                country_code TEXT DEFAULT 'UN',
                country_name TEXT DEFAULT 'Desconhecido',
                city TEXT DEFAULT '',
                device_type TEXT DEFAULT 'Desktop',
                browser TEXT DEFAULT 'Outro',
                os TEXT DEFAULT 'Outro',
                screen_width INTEGER DEFAULT 0,
                is_simulated INTEGER DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_pv_site_time
                ON pageviews (site_id, created_at);
            CREATE INDEX IF NOT EXISTS idx_pv_site_country
                ON pageviews (site_id, country_code);
            CREATE INDEX IF NOT EXISTS idx_pv_site_visitor
                ON pageviews (site_id, visitor_hash);
            CREATE INDEX IF NOT EXISTS idx_pv_site_sim
                ON pageviews (site_id, is_simulated);

            CREATE TABLE IF NOT EXISTS ip_cache (
                ip TEXT PRIMARY KEY,
                country_code TEXT NOT NULL,
                country_name TEXT NOT NULL,
                city TEXT DEFAULT '',
                updated_at TEXT NOT NULL
            );
            """
        )


def normalize_domain(raw_domain: str) -> str:
    domain = raw_domain.strip().lower()
    for prefix in ("https://", "http://"):
        if domain.startswith(prefix):
            domain = domain[len(prefix):]
    domain = domain.split("/")[0].split("?")[0].split("#")[0].strip()
    if domain.startswith("www."):
        domain = domain[4:]
    return domain


def generate_site_key() -> str:
    return "ma_" + secrets.token_hex(12)
