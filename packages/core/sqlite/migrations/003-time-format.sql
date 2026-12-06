ALTER TABLE preferences ADD COLUMN time_format TEXT CHECK (time_format IN ('12h', '24h'));
