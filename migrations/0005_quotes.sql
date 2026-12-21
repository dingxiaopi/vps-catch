-- 同一商品更换配置、付款方式或优惠条件后，旧报价留档，不混在一起比较。
CREATE VIEW current_quotes AS
SELECT p.id AS plan_id, p.checked_at AS at, p.price_cents, p.stock,
  json_array(p.deal_id,d.provider_id,d.regions,d.routes,d.promo_code,p.name,p.cpu,p.ram_mb,
    p.disk_gb,p.disk_type,p.traffic_gb,p.port_mbps,p.currency,p.cycle) AS spec
FROM plans p JOIN deals d ON d.id = p.deal_id;

CREATE TABLE quotes (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  stock TEXT NOT NULL,
  spec TEXT NOT NULL
);
CREATE INDEX quotes_plan ON quotes(plan_id,id);
INSERT INTO quotes(plan_id,at,price_cents,stock,spec) SELECT * FROM current_quotes WHERE at IS NOT NULL;

CREATE TRIGGER quote_first AFTER INSERT ON plans WHEN NEW.checked_at IS NOT NULL
BEGIN
  INSERT INTO quotes(plan_id,at,price_cents,stock,spec) SELECT * FROM current_quotes WHERE plan_id=NEW.id;
END;

-- 每个北京时间自然日留一条，日内变价或库存变化再追加。
CREATE TRIGGER quote_change AFTER UPDATE ON plans WHEN NEW.checked_at IS NOT NULL
BEGIN
  INSERT INTO quotes(plan_id,at,price_cents,stock,spec)
  SELECT c.* FROM current_quotes c LEFT JOIN quotes q ON q.id=(SELECT max(id) FROM quotes WHERE plan_id=NEW.id)
  WHERE c.plan_id=NEW.id AND (q.id IS NULL OR c.spec<>q.spec OR c.price_cents<>q.price_cents
    OR c.stock<>q.stock OR (c.at+28800)/86400 > (q.at+28800)/86400);
END;

ALTER TABLE events ADD COLUMN spec TEXT;
UPDATE events SET spec=(SELECT spec FROM current_quotes c WHERE c.plan_id=events.plan_id);
CREATE VIEW matching_events AS
  SELECT e.* FROM events e JOIN current_quotes c ON c.plan_id=e.plan_id AND c.spec=e.spec;
