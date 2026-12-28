-- Tabelas de notificações e configurações no Cloudflare D1

CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    is_read INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notif_time ON notifications (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_read ON notifications (is_read);

CREATE TABLE IF NOT EXISTS notification_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER DEFAULT 1,
    notify_new_visit INTEGER DEFAULT 1,
    notify_new_domain INTEGER DEFAULT 1,
    notify_milestones INTEGER DEFAULT 1,
    notify_daily_summary INTEGER DEFAULT 1,
    notify_downtime INTEGER DEFAULT 1,
    sound_enabled INTEGER DEFAULT 0,
    daily_hour_brt INTEGER DEFAULT 21,
    updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO notification_settings (
    id, enabled, notify_new_visit, notify_new_domain, notify_milestones,
    notify_daily_summary, notify_downtime, sound_enabled, daily_hour_brt, updated_at
) VALUES (1, 1, 1, 1, 1, 1, 1, 0, 21, '2026-12-28T00:00:00Z');
