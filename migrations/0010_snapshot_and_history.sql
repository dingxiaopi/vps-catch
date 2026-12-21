-- 全部在售套餐打包成一份，页面直接读，不用每次把几张表连起来查。数据变了就给 version 加一，下次访问时重新打包
CREATE TABLE snapshot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 0,
  built TEXT,
  body TEXT
);
INSERT INTO snapshot (id) VALUES (1);

-- 判断“还是不是同一个商品”时，不再看地区和线路标签，名称忽略横线、空格和大小写。
-- 以前补一个线路标签、商家把 VDS-1 写成 VDS 1，都会让这一档的历史报价断开
DROP VIEW current_quotes;
CREATE VIEW current_quotes AS
SELECT p.id AS plan_id, p.checked_at AS at, p.price_cents, p.stock,
  json_array(p.deal_id,d.provider_id,d.promo_code,lower(replace(replace(p.name,'-',''),' ','')),p.cpu,p.ram_mb,
    p.disk_gb,p.disk_type,p.traffic_gb,p.port_mbps,p.currency,p.cycle) AS spec
FROM plans p JOIN deals d ON d.id = p.deal_id;
-- 已有记录换成新写法：去掉第 2、3 项（地区、线路），名称统一格式
UPDATE quotes SET spec = json_set(json_remove(spec,'$[3]','$[2]'),'$[3]',lower(replace(replace(spec->>'$[5]','-',''),' ','')));
UPDATE events SET spec = json_set(json_remove(spec,'$[3]','$[2]'),'$[3]',lower(replace(replace(spec->>'$[5]','-',''),' ',''))) WHERE spec IS NOT NULL;
