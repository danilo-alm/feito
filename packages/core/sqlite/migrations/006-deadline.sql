-- Last day to finish the task. Today and Upcoming list it by the earlier of this and the due date.
ALTER TABLE tasks ADD COLUMN deadline TEXT;
CREATE INDEX tasks_by_deadline ON tasks (space_id, layer, deadline, id)
    WHERE completed_at IS NULL AND deadline IS NOT NULL;
