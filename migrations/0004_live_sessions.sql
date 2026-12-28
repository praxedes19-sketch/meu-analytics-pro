-- Tabela de sessões ativas em tempo real (some assim que o visitante sai do site)

CREATE TABLE IF NOT EXISTS live_sessions (
    session_id TEXT PRIMARY KEY,
    site_id INTEGER NOT NULL,
    visitor_hash TEXT NOT NULL,
    path TEXT NOT NULL,
    source TEXT DEFAULT 'Direto',
    source_category TEXT DEFAULT 'direct',
    country_code TEXT DEFAULT 'UN',
    country_name TEXT DEFAULT 'Desconhecido',
    city TEXT DEFAULT '',
    device_type TEXT DEFAULT 'Desktop',
    browser TEXT DEFAULT 'Outro',
    last_seen_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_live_site_seen ON live_sessions (site_id, last_seen_at);
