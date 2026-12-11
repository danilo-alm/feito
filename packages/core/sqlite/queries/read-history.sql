WITH RECURSIVE seed_tasks(id, parent_id) AS (
    SELECT id, parent_id FROM tasks
    WHERE space_id = ?1 AND layer = ?2 AND ?3 IS NOT NULL AND id = ?3
    UNION
    SELECT id, parent_id FROM tasks
    WHERE space_id = ?1 AND layer = ?2 AND ?3 IS NULL AND completed_at IS NOT NULL
    UNION
    SELECT t.id, t.parent_id FROM tasks AS t
    WHERE t.space_id = ?1 AND t.layer = ?2 AND ?3 IS NULL
      AND t.id IN (SELECT DISTINCT task_id FROM completed_occurrences WHERE space_id = ?1 AND layer = ?2)
),
history_task_ids(id, parent_id) AS (
    SELECT id, parent_id FROM seed_tasks
    UNION
    SELECT t.id, t.parent_id FROM tasks AS t
    JOIN history_task_ids AS h ON t.id = h.parent_id
    WHERE t.space_id = ?1 AND t.layer = ?2 AND ?3 IS NULL
)
SELECT json_object(
    'timezone', p.timezone,
    'taskExists', CASE WHEN ?3 IS NULL THEN 1 ELSE EXISTS(
        SELECT 1 FROM tasks WHERE space_id = ?1 AND layer = ?2 AND id = ?3
    ) END,
    'projects', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'isInbox', json(IIF(is_inbox, 'true', 'false')),
            'data', json_patch(json_object(
                'name', name, 'defaultSectionName', default_section_name, 'description', description,
                'color', color, 'icon', icon, 'archived', json(IIF(archived, 'true', 'false')),
                'view', json(view), 'createdAt', created_at
            ), json_object('position', position, 'parentId', parent_id))
        )) FROM projects
        WHERE space_id = ?1 AND layer = ?2 AND ?3 IS NULL
    )),
    'tasks', json((
        SELECT json_group_array(json_object(
            'id', t.id, 'revision', t.revision, 'projectId', t.project_id, 'parentId', t.parent_id,
            'sectionId', t.section_id, 'occurrenceId', t.occurrence_id,
            'data', json_patch(json_object(
                'title', t.title, 'description', t.description, 'priority', t.priority, 'position', t.position,
                'createdAt', t.created_at, 'completedAt', t.completed_at,
                'dueDate', t.due_date, 'dueTime', t.due_time, 'durationMinutes', t.duration_minutes, 'deadline', t.deadline, 'recurrenceRule', json(t.recurrence_rule)
            ), json_object('postponements', json(t.postponements)))
        )) FROM tasks AS t
        WHERE t.space_id = ?1 AND t.layer = ?2
          AND t.id IN (SELECT id FROM history_task_ids)
    )),
    'occurrences', json((
        SELECT json_group_array(json_object(
            'taskId', task_id, 'occurrenceId', occurrence_id,
            'data', json_patch(json_object(
                'nominalDate', nominal_date, 'dueDate', due_date, 'dueTime', due_time,
                'completedAt', completed_at, 'nextOccurrenceId', next_occurrence_id
            ), json_object('postponements', json(postponements)))
        )) FROM completed_occurrences
        WHERE space_id = ?1 AND layer = ?2
          AND (?3 IS NULL OR task_id = ?3)
    ))
)
FROM preferences AS p
WHERE p.space_id = ?1 AND p.layer = ?2
