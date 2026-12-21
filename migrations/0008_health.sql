-- 连续几次完整抓取都没在官网看到。第一次先标“待核验”，第二次才当作下架，避免漏读一页就误报缺货和补货。
ALTER TABLE plans ADD COLUMN missed INTEGER NOT NULL DEFAULT 0;
-- 第一次在官网看到的时间，用来判断是不是新上架
ALTER TABLE plans ADD COLUMN first_seen INTEGER;
-- 跌到三成以下或涨到三倍以上的报价先放在这里，下一次抓到同样的价格才采用
ALTER TABLE plans ADD COLUMN pending_cents INTEGER;
-- 同一个商品被存成两档时，旧的一档指向保留的那一档，前台不再显示，历史记录还在
ALTER TABLE plans ADD COLUMN replaced_by INTEGER;

UPDATE plans SET first_seen = (SELECT min(at) FROM quotes WHERE plan_id = plans.id) WHERE ext_id IS NOT NULL;
UPDATE plans SET replaced_by = (
  SELECT n.id FROM plans n WHERE n.deal_id = plans.deal_id AND n.url = plans.url AND n.cycle = plans.cycle AND n.currency = plans.currency
    AND lower(replace(replace(n.name, '-', ''), ' ', '')) = lower(replace(replace(plans.name, '-', ''), ' ', ''))
    AND n.ext_id IS NOT NULL AND n.id <> plans.id AND n.checked_at > plans.checked_at ORDER BY n.checked_at DESC LIMIT 1)
WHERE ext_id IS NOT NULL;

-- 每次抓取每家商家一行，失败也记
CREATE TABLE crawls (
  id INTEGER PRIMARY KEY,
  provider TEXT NOT NULL,
  at INTEGER NOT NULL DEFAULT (unixepoch()),
  ok INTEGER NOT NULL,
  complete INTEGER NOT NULL DEFAULT 0,
  plans INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  ms INTEGER,
  error TEXT
);
CREATE INDEX crawls_provider ON crawls(provider, id);
