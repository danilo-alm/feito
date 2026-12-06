-- The dates a task or a completed occurrence was moved to a later day, as stored in its payload.
ALTER TABLE tasks ADD COLUMN postponements TEXT CHECK (postponements IS NULL OR json_valid(postponements));
ALTER TABLE completed_occurrences ADD COLUMN postponements TEXT CHECK (postponements IS NULL OR json_valid(postponements));
