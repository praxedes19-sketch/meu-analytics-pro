-- Tabela de tokens FCM dos dispositivos Android para Push instantâneo

CREATE TABLE IF NOT EXISTS fcm_tokens (
    token TEXT PRIMARY KEY,
    device_name TEXT DEFAULT '',
    updated_at TEXT NOT NULL
);
