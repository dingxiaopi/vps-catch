-- 只收录有来源、已确认与首付同币种同周期的固定续费报价。
ALTER TABLE plans ADD COLUMN renewal_cents INTEGER;
ALTER TABLE plans ADD COLUMN renewal_source TEXT;
ALTER TABLE plans ADD COLUMN renewal_date TEXT;
CREATE TRIGGER reset_renewal AFTER UPDATE ON plans
WHEN OLD.renewal_cents IS NOT NULL AND NEW.renewal_cents IS NOT NULL AND
  (OLD.deal_id<>NEW.deal_id OR OLD.currency<>NEW.currency OR OLD.cycle<>NEW.cycle
   OR OLD.price_cents<>NEW.price_cents OR OLD.name IS NOT NEW.name
   OR OLD.cpu IS NOT NEW.cpu OR OLD.ram_mb IS NOT NEW.ram_mb OR OLD.disk_gb IS NOT NEW.disk_gb
   OR OLD.disk_type IS NOT NEW.disk_type OR OLD.traffic_gb IS NOT NEW.traffic_gb OR OLD.port_mbps IS NOT NEW.port_mbps)
BEGIN
  UPDATE plans SET renewal_cents=NULL,renewal_source=NULL,renewal_date=NULL WHERE id=NEW.id;
END;
