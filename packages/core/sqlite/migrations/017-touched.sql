ALTER TABLE pending_operations ADD COLUMN touched TEXT CHECK (touched IS NULL OR json_valid(touched));
