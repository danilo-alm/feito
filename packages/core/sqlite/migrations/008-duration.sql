-- Minutes the task takes from its time. Only a task with a time has one.
ALTER TABLE tasks ADD COLUMN duration_minutes INTEGER CHECK (duration_minutes IS NULL OR (due_time IS NOT NULL AND duration_minutes BETWEEN 1 AND 1440));
