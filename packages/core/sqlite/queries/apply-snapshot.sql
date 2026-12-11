DELETE FROM focus_sessions WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.replace') = 'true';

DELETE FROM task_comments WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.replace') = 'true';

DELETE FROM task_attachment_counts WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.replace') = 'true';

DELETE FROM completed_occurrences WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.replace') = 'true';

DELETE FROM task_labels WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.replace') = 'true';

DELETE FROM tasks WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.replace') = 'true';

DELETE FROM sections WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.replace') = 'true';

DELETE FROM labels WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.replace') = 'true';

DELETE FROM projects WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.replace') = 'true';

UPDATE preferences
SET timezone = json_extract(?3, '$.preferences.timezone'),
    theme = json_extract(?3, '$.preferences.theme'),
    locale = json_extract(?3, '$.preferences.locale'),
    today_layout = json_extract(?3, '$.preferences.todayLayout'),
    upcoming_layout = json_extract(?3, '$.preferences.upcomingLayout'),
    light_theme = json_extract(?3, '$.preferences.lightTheme'),
    dark_theme = json_extract(?3, '$.preferences.darkTheme'),
    accent = json_extract(?3, '$.preferences.accent'),
    today_timeline = json_extract(?3, '$.preferences.todayTimeline'),
    time_format = json_extract(?3, '$.preferences.timeFormat'),
    display_name = json_extract(?3, '$.preferences.displayName'),
    nickname = json_extract(?3, '$.preferences.nickname'),
    avatar = json_extract(?3, '$.preferences.avatar')
WHERE space_id = ?1 AND layer = ?2 AND json_type(?3, '$.preferences') = 'object';

INSERT INTO projects (space_id, layer, id, revision, is_inbox, name,
    default_section_name, description, color, icon, archived, view, created_at, position, parent_id)
SELECT ?1, ?2, value ->> '$.id', value ->> '$.revision',
    json_extract(value, '$.isInbox'), value ->> '$.data.name', value ->> '$.data.defaultSectionName',
    coalesce(value ->> '$.data.description', ''), value ->> '$.data.color',
    coalesce(value ->> '$.data.icon', 'hash'), json_extract(value, '$.data.archived'),
    value -> '$.data.view', coalesce(value ->> '$.data.createdAt', '1970-01-01T00:00:00Z'),
    value ->> '$.data.position', value ->> '$.data.parentId'
FROM json_each(?3, '$.projects.upsert')
WHERE true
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
SELECT ?1, ?2, value ->> '$.id', value ->> '$.projectId', value ->> '$.revision',
    value ->> '$.data.name', coalesce(value ->> '$.data.description', ''), value ->> '$.data.position'
FROM json_each(?3, '$.sections.upsert')
WHERE true
ON CONFLICT (space_id, layer, id) DO UPDATE SET
    project_id = excluded.project_id,
    revision = excluded.revision,
    name = excluded.name,
    description = excluded.description,
    position = excluded.position;

INSERT INTO labels (space_id, layer, id, revision, name, position)
SELECT ?1, ?2, value ->> '$.id', value ->> '$.revision', value ->> '$.data.name', value ->> '$.data.position'
FROM json_each(?3, '$.labels.upsert')
WHERE true
ON CONFLICT (space_id, layer, id) DO UPDATE SET
    revision = excluded.revision,
    name = excluded.name,
    position = excluded.position;

INSERT INTO tasks (space_id, layer, id, project_id, section_id, parent_id, revision, occurrence_id,
    title, description, priority, position, created_at, completed_at, due_date, due_time, duration_minutes, deadline, recurrence_rule, postponements)
SELECT ?1, ?2, value ->> '$.id', value ->> '$.projectId',
    value ->> '$.sectionId', value ->> '$.parentId', value ->> '$.revision',
    value ->> '$.occurrenceId', value ->> '$.data.title', value ->> '$.data.description',
    value ->> '$.data.priority', value ->> '$.data.position', value ->> '$.data.createdAt',
    value ->> '$.data.completedAt', value ->> '$.data.dueDate', value ->> '$.data.dueTime',
    value ->> '$.data.durationMinutes', value ->> '$.data.deadline', value ->> '$.data.recurrenceRule', value -> '$.data.postponements'
FROM json_each(?3, '$.tasks.upsert')
WHERE true
ON CONFLICT (space_id, layer, id) DO UPDATE SET
    project_id = excluded.project_id,
    section_id = excluded.section_id,
    parent_id = excluded.parent_id,
    revision = excluded.revision,
    occurrence_id = excluded.occurrence_id,
    title = excluded.title,
    description = excluded.description,
    priority = excluded.priority,
    position = excluded.position,
    created_at = excluded.created_at,
    completed_at = excluded.completed_at,
    due_date = excluded.due_date,
    due_time = excluded.due_time,
    duration_minutes = excluded.duration_minutes,
    deadline = excluded.deadline,
    recurrence_rule = excluded.recurrence_rule,
    postponements = excluded.postponements;

DELETE FROM task_labels
WHERE space_id = ?1 AND layer = ?2 AND task_id IN (
    SELECT value ->> '$[0]' FROM json_each(?3, '$.taskLabels')
    UNION
    SELECT value FROM json_each(?3, '$.tasks.remove')
);

DELETE FROM completed_occurrences
WHERE space_id = ?1 AND layer = ?2 AND task_id IN (
    SELECT value ->> '$[0]' FROM json_each(?3, '$.occurrences')
    UNION
    SELECT value FROM json_each(?3, '$.tasks.remove')
);

DELETE FROM task_comments
WHERE space_id = ?1 AND layer = ?2 AND (
    id IN (SELECT value FROM json_each(?3, '$.comments.remove'))
    OR task_id IN (SELECT value FROM json_each(?3, '$.tasks.remove'))
);

DELETE FROM focus_sessions
WHERE space_id = ?1 AND layer = ?2 AND id IN (SELECT value FROM json_each(?3, '$.focusSessions.remove'));

DELETE FROM task_attachment_counts
WHERE space_id = ?1 AND layer = ?2 AND task_id IN (
    SELECT value ->> '$[0]' FROM json_each(?3, '$.attachmentCounts')
    UNION
    SELECT value FROM json_each(?3, '$.tasks.remove')
);

DELETE FROM tasks
WHERE space_id = ?1 AND layer = ?2 AND id IN (SELECT value FROM json_each(?3, '$.tasks.remove'));

DELETE FROM sections
WHERE space_id = ?1 AND layer = ?2 AND id IN (SELECT value FROM json_each(?3, '$.sections.remove'));

DELETE FROM labels
WHERE space_id = ?1 AND layer = ?2 AND id IN (SELECT value FROM json_each(?3, '$.labels.remove'));

DELETE FROM projects
WHERE space_id = ?1 AND layer = ?2 AND id IN (SELECT value FROM json_each(?3, '$.projects.remove'));

INSERT INTO task_labels (space_id, layer, task_id, label_id, position)
SELECT ?1, ?2, link.value ->> '$[0]', label.value, CAST(label.key AS INTEGER)
FROM json_each(?3, '$.taskLabels') AS link
CROSS JOIN json_each(link.value, '$[1]') AS label
WHERE EXISTS (SELECT 1 FROM tasks AS t WHERE t.space_id = ?1 AND t.layer = ?2 AND t.id = link.value ->> '$[0]');

INSERT INTO completed_occurrences (space_id, layer, task_id, occurrence_id, nominal_date,
    due_date, due_time, completed_at, next_occurrence_id, postponements)
SELECT ?1, ?2,
    occ.value ->> '$.taskId', occ.value ->> '$.occurrenceId',
    occ.value ->> '$.data.nominalDate', occ.value ->> '$.data.dueDate', occ.value ->> '$.data.dueTime',
    occ.value ->> '$.data.completedAt', occ.value ->> '$.data.nextOccurrenceId',
    occ.value -> '$.data.postponements'
FROM json_each(?3, '$.occurrences') AS entry
CROSS JOIN json_each(entry.value, '$[1]') AS occ
WHERE EXISTS (SELECT 1 FROM tasks AS t WHERE t.space_id = ?1 AND t.layer = ?2 AND t.id = occ.value ->> '$.taskId')
ON CONFLICT (space_id, layer, task_id, occurrence_id) DO UPDATE SET
    nominal_date = excluded.nominal_date,
    due_date = excluded.due_date,
    due_time = excluded.due_time,
    completed_at = excluded.completed_at,
    next_occurrence_id = excluded.next_occurrence_id,
    postponements = excluded.postponements;

INSERT INTO task_comments (space_id, layer, id, task_id, revision, body, created_at, edited_at)
SELECT ?1, ?2, value ->> '$.id', value ->> '$.taskId', value ->> '$.revision',
    value ->> '$.data.body', value ->> '$.data.createdAt', value ->> '$.data.editedAt'
FROM json_each(?3, '$.comments.upsert')
WHERE EXISTS (SELECT 1 FROM tasks AS t WHERE t.space_id = ?1 AND t.layer = ?2 AND t.id = value ->> '$.taskId')
ON CONFLICT (space_id, layer, id) DO UPDATE SET
    task_id = excluded.task_id,
    revision = excluded.revision,
    body = excluded.body,
    created_at = excluded.created_at,
    edited_at = excluded.edited_at;

INSERT INTO focus_sessions (space_id, layer, id, revision, data)
SELECT ?1, ?2, value ->> '$.id', value ->> '$.revision', json(value -> '$.data')
FROM json_each(?3, '$.focusSessions.upsert')
WHERE true
ON CONFLICT (space_id, layer, id) DO UPDATE SET
    revision = excluded.revision,
    data = excluded.data;

INSERT INTO task_attachment_counts (space_id, layer, task_id, total)
SELECT ?1, ?2, value ->> '$[0]', value ->> '$[1]'
FROM json_each(?3, '$.attachmentCounts')
WHERE value ->> '$[1]' > 0
    AND EXISTS (SELECT 1 FROM tasks AS t WHERE t.space_id = ?1 AND t.layer = ?2 AND t.id = value ->> '$[0]')
ON CONFLICT (space_id, layer, task_id) DO UPDATE SET total = excluded.total;
