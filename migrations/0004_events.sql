-- 自动抓取发现的变动：price 是改价，restock 是从缺货变有货
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('price','restock')),
  old_cents INTEGER NOT NULL,
  new_cents INTEGER NOT NULL,
  at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX events_at ON events(at);
CREATE INDEX events_plan ON events(plan_id);
