-- 商家的客观资料，一项一行，都要有官网出处和核对日期。body 为空表示后台删掉了，自动导入不再补回来
CREATE TABLE provider_facts (
  provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  source TEXT,
  checked_on TEXT NOT NULL,
  PRIMARY KEY (provider_id, kind)
) WITHOUT ROWID;

-- 以前在后台填过的成立年份和付款方式搬过来，旧字段保留不再使用
INSERT INTO provider_facts SELECT id, 'founded', founded || ' 年', NULL, date('now', '+8 hours') FROM providers WHERE founded IS NOT NULL;
INSERT INTO provider_facts SELECT id, 'payment', payment, NULL, date('now', '+8 hours') FROM providers WHERE payment IS NOT NULL AND payment <> '';
