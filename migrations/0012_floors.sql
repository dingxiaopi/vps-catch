-- 捡漏线每天记一次：每个地区、每档内存当天最低的折合年价。region 为空表示不限地区，ram 是这一档的下限（MB）
CREATE TABLE floors (
  day TEXT NOT NULL,
  region TEXT NOT NULL,
  ram INTEGER NOT NULL,
  cny REAL NOT NULL,
  plan_id INTEGER NOT NULL,
  PRIMARY KEY (region, ram, day)
) WITHOUT ROWID;
