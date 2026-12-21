CREATE TABLE providers (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  website TEXT,
  payment TEXT,
  founded INTEGER,
  summary TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE deals (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  provider_id INTEGER NOT NULL REFERENCES providers(id),
  title TEXT NOT NULL,
  regions TEXT NOT NULL DEFAULT '',      -- 逗号分隔，取值见 src/lib/dict.ts
  location TEXT,
  routes TEXT NOT NULL DEFAULT '',       -- 逗号分隔
  renewal TEXT NOT NULL DEFAULT 'unknown' CHECK (renewal IN ('same','higher','unknown')),
  promo_code TEXT,
  test_ip TEXT,
  note TEXT,
  url TEXT,                              -- 官网购买页
  aff_url TEXT,                          -- 返佣链接，优先于 url
  source_url TEXT,                       -- 信息来源
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','ended')),
  is_pick INTEGER NOT NULL DEFAULT 0,
  ends_on TEXT,                          -- 活动最后一天（北京时间）YYYY-MM-DD
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX deals_status ON deals(status, created_at);
CREATE INDEX deals_provider ON deals(provider_id);

CREATE TABLE plans (
  id INTEGER PRIMARY KEY,
  deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  sort INTEGER NOT NULL DEFAULT 0,
  name TEXT,
  cpu REAL,
  ram_mb INTEGER,
  disk_gb INTEGER,
  disk_type TEXT,
  traffic_gb INTEGER,                    -- -1 = 不限；NULL = 未注明
  port_mbps INTEGER,
  price_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  cycle TEXT NOT NULL CHECK (cycle IN ('monthly','quarterly','semiannual','yearly','biennial','triennial')),
  stock TEXT NOT NULL DEFAULT 'unknown' CHECK (stock IN ('in_stock','out_of_stock','unknown')),
  checked_at INTEGER,                    -- 上次核验成功的时间
  check_url TEXT,                        -- 自动核验打开的页面
  check_text TEXT,                       -- 页面上必须出现的文字，一般填价格
  tried_at INTEGER,
  check_error TEXT
);
CREATE INDEX plans_deal ON plans(deal_id, sort);
CREATE INDEX plans_check ON plans(tried_at) WHERE check_url IS NOT NULL;

CREATE TABLE inbox (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  guid TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '',
  published_at INTEGER,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','drafted','ignored')),
  extracted TEXT NOT NULL,               -- JSON
  ai_state TEXT NOT NULL DEFAULT 'pending' CHECK (ai_state IN ('pending','done','failed','skip')),
  deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX inbox_status ON inbox(status, published_at);

CREATE TABLE clicks (
  day TEXT NOT NULL,
  deal_id INTEGER NOT NULL,
  plan_id INTEGER NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, plan_id)
);

CREATE TABLE fx (currency TEXT PRIMARY KEY, per_usd REAL NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE runs (
  id INTEGER PRIMARY KEY,
  job TEXT NOT NULL,
  ok INTEGER NOT NULL,
  message TEXT NOT NULL,
  at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE login_attempts (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX login_attempts_ip ON login_attempts(ip, at);
