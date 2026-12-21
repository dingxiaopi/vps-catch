-- 每一档自己的购买链接（可以带返佣参数），优先于整条优惠的链接
ALTER TABLE plans ADD COLUMN url TEXT;
