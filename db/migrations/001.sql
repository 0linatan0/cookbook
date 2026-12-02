PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, source_key TEXT NOT NULL UNIQUE, url TEXT NOT NULL, raw TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS recipes (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, search_name TEXT NOT NULL, categories TEXT NOT NULL,
 pinned INTEGER NOT NULL DEFAULT 0, current_version TEXT, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recipe_sources (
 source_id TEXT NOT NULL REFERENCES sources(id), name_key TEXT NOT NULL,
 recipe_id TEXT NOT NULL REFERENCES recipes(id), PRIMARY KEY(source_id,name_key)
);
CREATE TABLE IF NOT EXISTS versions (
 id TEXT PRIMARY KEY, recipe_id TEXT NOT NULL REFERENCES recipes(id), source_id TEXT NOT NULL REFERENCES sources(id),
 content TEXT NOT NULL, hash TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(recipe_id,source_id,hash)
);
CREATE TABLE IF NOT EXISTS entries (
 id TEXT PRIMARY KEY, recipe_id TEXT NOT NULL REFERENCES recipes(id), version_id TEXT NOT NULL REFERENCES versions(id),
 day TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', revision INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS entries_recipe_day ON entries(recipe_id,day DESC,created_at DESC);
CREATE INDEX IF NOT EXISTS entries_day ON entries(day);
CREATE TABLE IF NOT EXISTS photos (
 id TEXT PRIMARY KEY, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
 entry_id TEXT REFERENCES entries(id), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS photos_entry ON photos(entry_id);
CREATE TABLE IF NOT EXISTS operations (key TEXT PRIMARY KEY, hash TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL);
PRAGMA user_version = 1;
