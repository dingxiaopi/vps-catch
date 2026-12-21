-- 官网明确给出的余量。NULL 表示只有状态，没有具体数字。
ALTER TABLE plans ADD COLUMN stock_count INTEGER;
