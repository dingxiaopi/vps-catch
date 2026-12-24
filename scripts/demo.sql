-- 仅供 npm run demo 使用。所有商品均为虚构示例，重复运行只重建示例数据。
DELETE FROM deals WHERE provider_id IN (SELECT id FROM providers WHERE slug IN ('demo-moon','demo-pine','demo-blue','demo-snow'));
INSERT OR IGNORE INTO providers (slug, name) VALUES
  ('demo-moon','月港示例'), ('demo-pine','松山示例'), ('demo-blue','蓝海示例'), ('demo-snow','初雪示例');

WITH items(slug, shop, title, region, city, route, renewal) AS (VALUES
  ('demo-la', 'demo-blue', '洛杉矶 · 轻量建站', 'us_west','洛杉矶','cn2gia','same'),
  ('demo-hk', 'demo-moon', '香港 · 三网优化', 'hongkong','香港','cmi,as9929','unknown'),
  ('demo-jp', 'demo-pine', '东京 · 软银线路', 'japan','东京','softbank','same'),
  ('demo-sg', 'demo-moon', '新加坡 · 大带宽', 'singapore','新加坡','bgp','same'),
  ('demo-de', 'demo-snow', '法兰克福 · 大容量存储', 'germany','法兰克福','bgp','same'),
  ('demo-os', 'demo-pine', '大阪 · 入门款', 'japan','大阪','bgp','unknown')
)
INSERT INTO deals (slug,provider_id,title,regions,location,routes,renewal,note,status)
SELECT i.slug,p.id,i.title,i.region,i.city,i.route,i.renewal,'演示数据，无真实购买链接。','published'
FROM items i JOIN providers p ON p.slug=i.shop;

WITH specs(slug, cpu, ram, disk, type, traffic, port, cents, currency, cycle, stock) AS (VALUES
  ('demo-la', 1,1024,25,'SSD',1000,1000,1999,'USD','yearly','in_stock'),
  ('demo-hk', 2,2048,40,'NVMe',500,200,2800,'CNY','monthly','in_stock'),
  ('demo-jp', 2,4096,60,'NVMe',2000,1000,4800,'USD','yearly','in_stock'),
  ('demo-sg', 4,8192,120,'NVMe',4000,2500,990,'USD','monthly','in_stock'),
  ('demo-de', 2,4096,2048,'HDD',-1,1000,699,'EUR','monthly','in_stock'),
  ('demo-os', 1,1024,20,'SSD',500,500,1299,'USD','yearly','out_of_stock')
)
INSERT INTO plans (deal_id,name,cpu,ram_mb,disk_gb,disk_type,traffic_gb,port_mbps,price_cents,currency,cycle,stock,checked_at)
SELECT d.id,'Demo',s.cpu,s.ram,s.disk,s.type,s.traffic,s.port,s.cents,s.currency,s.cycle,s.stock,unixepoch()-300
FROM specs s JOIN deals d ON d.slug=s.slug;

-- 为洛杉矶套餐补上六天的历史价格，按时间顺序写入。
DELETE FROM quotes WHERE plan_id IN (SELECT p.id FROM plans p JOIN deals d ON p.deal_id=d.id WHERE d.slug='demo-la');
WITH prices(days, cents) AS (VALUES (6,2999),(5,2999),(4,2599),(3,2599),(2,2399),(1,2399),(0,1999))
INSERT INTO quotes (plan_id,at,price_cents,stock,spec)
SELECT c.plan_id,c.at-prices.days*86400,prices.cents,c.stock,c.spec
FROM current_quotes c JOIN plans p ON p.id=c.plan_id JOIN deals d ON d.id=p.deal_id
CROSS JOIN prices WHERE d.slug='demo-la' ORDER BY prices.days DESC;
INSERT INTO events (plan_id,kind,old_cents,new_cents,at,spec)
SELECT c.plan_id,'price',2399,1999,c.at,c.spec
FROM current_quotes c JOIN plans p ON p.id=c.plan_id JOIN deals d ON d.id=p.deal_id WHERE d.slug='demo-la';
INSERT INTO events (plan_id,kind,old_cents,new_cents,at,spec)
SELECT c.plan_id,'restock',c.price_cents,c.price_cents,c.at,c.spec
FROM current_quotes c JOIN plans p ON p.id=c.plan_id JOIN deals d ON d.id=p.deal_id WHERE d.slug='demo-de';
-- 三十天的底价走势，同样是虚构的。之后每次定时任务补上当天
DELETE FROM floors;
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<30),
bands(ram,cny) AS (VALUES (1024,142),(2048,336),(4096,336),(8192,843))
INSERT INTO floors (day,region,ram,cny,plan_id)
SELECT date('now','+8 hours','-'||n.i||' days'),'',b.ram,round(b.cny*(1+(n.i/7)*0.08),2),(SELECT min(id) FROM plans)
FROM n CROSS JOIN bands b;
UPDATE snapshot SET version=version+1 WHERE id=1;
