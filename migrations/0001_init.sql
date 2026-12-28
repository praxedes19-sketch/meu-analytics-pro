-- Schema inicial do Meu Analytics Pro no Cloudflare D1 (SQLite)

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

CREATE INDEX IF NOT EXISTS idx_pv_site_time ON pageviews (site_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pv_site_country ON pageviews (site_id, country_code);
CREATE INDEX IF NOT EXISTS idx_pv_site_visitor ON pageviews (site_id, visitor_hash);
CREATE INDEX IF NOT EXISTS idx_pv_site_sim ON pageviews (site_id, is_simulated);
