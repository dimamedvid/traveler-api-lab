-- Приклад міграції для всіх 16 БД: таблиця версій схеми і новий індекс
CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_locations_name ON locations(name);

INSERT INTO schema_migrations (version)
VALUES ('002_locations_name_index')
ON CONFLICT DO NOTHING;
