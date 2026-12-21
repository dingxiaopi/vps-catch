-- 首次购买时另收一次的设置费，和价格同币种。空表示没有写明，不当作免费
ALTER TABLE plans ADD COLUMN setup_cents INTEGER;
