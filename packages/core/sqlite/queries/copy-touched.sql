UPDATE preferences
SET (timezone, theme, locale, today_layout, upcoming_layout, light_theme, dark_theme, accent, today_timeline, time_format, display_name, nickname, avatar) = (
    SELECT c.timezone, c.theme, c.locale, c.today_layout, c.upcoming_layout, c.light_theme, c.dark_theme, c.accent, c.today_timeline, c.time_format, c.display_name, c.nickname, c.avatar
    FROM preferences AS c
    WHERE c.space_id = ?1 AND c.layer = 'confirmed'
)
WHERE space_id = ?1 AND layer = 'working'
    AND (json_type(?2, '$.all') = 'true' OR json_type(?2, '$.preferences') = 'true');

DELETE FROM focus_sessions
WHERE space_id = ?1 AND layer = 'working' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.focusSessions'))
);

DELETE FROM task_comments
WHERE space_id = ?1 AND layer = 'working' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.comments'))
    OR task_id IN (SELECT value FROM json_each(?2, '$.tasks'))
);

DELETE FROM task_attachment_counts
WHERE space_id = ?1 AND layer = 'working' AND (
    json_type(?2, '$.all') = 'true'
    OR task_id IN (SELECT value FROM json_each(?2, '$.attachmentCounts'))
    OR task_id IN (SELECT value FROM json_each(?2, '$.tasks'))
);

DELETE FROM completed_occurrences
WHERE space_id = ?1 AND layer = 'working' AND (
    json_type(?2, '$.all') = 'true'
    OR task_id IN (SELECT value FROM json_each(?2, '$.occurrences'))
    OR task_id IN (SELECT value FROM json_each(?2, '$.tasks'))
);

DELETE FROM task_labels
WHERE space_id = ?1 AND layer = 'working' AND (
    json_type(?2, '$.all') = 'true'
    OR task_id IN (SELECT value FROM json_each(?2, '$.taskLabels'))
    OR task_id IN (SELECT value FROM json_each(?2, '$.tasks'))
    OR label_id IN (SELECT value FROM json_each(?2, '$.labels'))
);

DELETE FROM tasks
WHERE space_id = ?1 AND layer = 'working' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.tasks'))
);

DELETE FROM sections
WHERE space_id = ?1 AND layer = 'working' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.sections'))
);

DELETE FROM labels
WHERE space_id = ?1 AND layer = 'working' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.labels'))
);

-- Deleting a project cascades to its sections and tasks, which are not all touched, so a project
-- still confirmed is updated in place below and only one gone from the confirmed layer is removed.
DELETE FROM projects
WHERE space_id = ?1 AND layer = 'working' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.projects'))
) AND NOT EXISTS (
    SELECT 1 FROM projects AS c WHERE c.space_id = ?1 AND c.layer = 'confirmed' AND c.id = projects.id
);

INSERT INTO projects (space_id, layer, id, revision, is_inbox, name,
    default_section_name, description, color, icon, archived, view, created_at, position, parent_id)
SELECT space_id, 'working', id, revision, is_inbox, name,
    default_section_name, description, color, icon, archived, view, created_at, position, parent_id
FROM projects
WHERE space_id = ?1 AND layer = 'confirmed' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.projects'))
)
ON CONFLICT (space_id, layer, id) DO UPDATE SET
    revision = excluded.revision,
    is_inbox = excluded.is_inbox,
    name = excluded.name,
    default_section_name = excluded.default_section_name,
    description = excluded.description,
    color = excluded.color,
    icon = excluded.icon,
    archived = excluded.archived,
    view = excluded.view,
    created_at = excluded.created_at,
    position = excluded.position,
    parent_id = excluded.parent_id;

INSERT INTO sections (space_id, layer, id, project_id, revision, name, description, position)
SELECT space_id, 'working', id, project_id, revision, name, description, position
FROM sections
WHERE space_id = ?1 AND layer = 'confirmed' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.sections'))
);

INSERT INTO labels (space_id, layer, id, revision, name, position)
SELECT space_id, 'working', id, revision, name, position
FROM labels
WHERE space_id = ?1 AND layer = 'confirmed' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.labels'))
);

INSERT INTO tasks (space_id, layer, id, project_id, section_id, parent_id, revision, occurrence_id,
    title, description, priority, position, created_at, completed_at, due_date, due_time, duration_minutes, deadline, recurrence_rule, postponements)
SELECT space_id, 'working', id, project_id, section_id, parent_id, revision, occurrence_id,
    title, description, priority, position, created_at, completed_at, due_date, due_time, duration_minutes, deadline, recurrence_rule, postponements
FROM tasks
WHERE space_id = ?1 AND layer = 'confirmed' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.tasks'))
);

INSERT INTO task_labels (space_id, layer, task_id, label_id, position)
SELECT space_id, 'working', task_id, label_id, position
FROM task_labels
WHERE space_id = ?1 AND layer = 'confirmed' AND (
    json_type(?2, '$.all') = 'true'
    OR task_id IN (SELECT value FROM json_each(?2, '$.taskLabels'))
    OR task_id IN (SELECT value FROM json_each(?2, '$.tasks'))
    OR label_id IN (SELECT value FROM json_each(?2, '$.labels'))
);

INSERT INTO completed_occurrences (space_id, layer, task_id, occurrence_id, nominal_date,
    due_date, due_time, completed_at, next_occurrence_id, postponements)
SELECT space_id, 'working', task_id, occurrence_id, nominal_date,
    due_date, due_time, completed_at, next_occurrence_id, postponements
FROM completed_occurrences
WHERE space_id = ?1 AND layer = 'confirmed' AND (
    json_type(?2, '$.all') = 'true'
    OR task_id IN (SELECT value FROM json_each(?2, '$.occurrences'))
    OR task_id IN (SELECT value FROM json_each(?2, '$.tasks'))
);

INSERT INTO task_comments (space_id, layer, id, task_id, revision, body, created_at, edited_at)
SELECT space_id, 'working', id, task_id, revision, body, created_at, edited_at
FROM task_comments
WHERE space_id = ?1 AND layer = 'confirmed' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.comments'))
    OR task_id IN (SELECT value FROM json_each(?2, '$.tasks'))
);

INSERT INTO focus_sessions (space_id, layer, id, revision, data)
SELECT space_id, 'working', id, revision, data
FROM focus_sessions
WHERE space_id = ?1 AND layer = 'confirmed' AND (
    json_type(?2, '$.all') = 'true'
    OR id IN (SELECT value FROM json_each(?2, '$.focusSessions'))
);

-- Tasks gone from the working layer, or not yet in it, keep no count.
INSERT INTO task_attachment_counts (space_id, layer, task_id, total)
SELECT c.space_id, 'working', c.task_id, c.total
FROM task_attachment_counts AS c
WHERE c.space_id = ?1 AND c.layer = 'confirmed' AND (
    json_type(?2, '$.all') = 'true'
    OR c.task_id IN (SELECT value FROM json_each(?2, '$.attachmentCounts'))
    OR c.task_id IN (SELECT value FROM json_each(?2, '$.tasks'))
) AND EXISTS (SELECT 1 FROM tasks AS t WHERE t.space_id = ?1 AND t.layer = 'working' AND t.id = c.task_id)
ON CONFLICT (space_id, layer, task_id) DO UPDATE SET total = excluded.total;
