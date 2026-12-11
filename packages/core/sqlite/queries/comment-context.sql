WITH target_comment AS (
    SELECT * FROM task_comments
    WHERE space_id = ?1 AND layer = ?2 AND ?4 IS NOT NULL AND id = ?4
),
target_task AS (
    SELECT * FROM tasks
    WHERE space_id = ?1 AND layer = ?2 AND id = COALESCE(?3, (SELECT task_id FROM target_comment))
)
SELECT json_object(
    'task', json_object(
        'id', t.id, 'revision', t.revision, 'projectId', t.project_id,
        'parentId', t.parent_id, 'sectionId', t.section_id, 'occurrenceId', t.occurrence_id,
        'data', json_patch(json_object(
            'title', t.title, 'description', t.description, 'priority', t.priority,
            'position', t.position, 'createdAt', t.created_at, 'completedAt', t.completed_at,
            'dueDate', t.due_date, 'dueTime', t.due_time, 'durationMinutes', t.duration_minutes, 'deadline', t.deadline, 'recurrenceRule', json(t.recurrence_rule)
        ), json_object('postponements', json(t.postponements)))
    ),
    'project', json_object(
        'id', p.id, 'revision', p.revision, 'isInbox', json(IIF(p.is_inbox, 'true', 'false')),
        'data', json_patch(json_object(
            'name', p.name, 'defaultSectionName', p.default_section_name,
            'description', p.description, 'color', p.color, 'icon', p.icon,
            'archived', json(IIF(p.archived, 'true', 'false')), 'view', json(p.view), 'createdAt', p.created_at
        ), json_object('position', p.position, 'parentId', p.parent_id))
    ),
    'comment', json((
        SELECT json_object(
            'id', c.id, 'taskId', c.task_id, 'revision', c.revision,
            'data', json_object('body', c.body, 'createdAt', c.created_at, 'editedAt', c.edited_at)
        ) FROM target_comment AS c
    )),
    'count', (
        SELECT COUNT(*) FROM task_comments AS c
        WHERE c.space_id = ?1 AND c.layer = ?2 AND c.task_id = t.id
    )
)
FROM target_task AS t
JOIN projects AS p ON p.space_id = t.space_id AND p.layer = t.layer AND p.id = t.project_id
