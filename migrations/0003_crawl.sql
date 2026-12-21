-- 自动抓取的商家、优惠和规格。ext_id 为空表示人工录入，抓取程序不会碰。
ALTER TABLE deals ADD COLUMN ext_id TEXT;
ALTER TABLE plans ADD COLUMN ext_id TEXT;
CREATE UNIQUE INDEX deals_ext ON deals(ext_id);
CREATE UNIQUE INDEX plans_ext ON plans(ext_id);
-- 返佣链接模板，{pid} 换成商品编号，{url} 换成购买页网址
ALTER TABLE providers ADD COLUMN aff_template TEXT;
