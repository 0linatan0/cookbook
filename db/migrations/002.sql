ALTER TABLE recipes ADD COLUMN deleted_at TEXT;
CREATE INDEX recipes_active_name ON recipes(search_name) WHERE deleted_at IS NULL;
CREATE TABLE recipe_redirects (
 old_id TEXT PRIMARY KEY,
 recipe_id TEXT NOT NULL REFERENCES recipes(id)
);
PRAGMA user_version = 2;
