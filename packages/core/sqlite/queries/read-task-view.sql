WITH selected_tasks AS (
    SELECT t.* FROM tasks AS t
    JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
    WHERE t.space_id = ?1 AND t.layer = ?2 AND pr.archived = 0
      AND (?3 ->> '$.mode') = 'today'
      AND (
          (t.completed_at IS NULL AND (t.due_date <= (?3 ->> '$.maxDue') OR t.deadline <= (?3 ->> '$.maxDue')))
          OR ((?3 ->> '$.includeCompleted') = 1 AND t.completed_at IS NOT NULL AND t.completed_at >= (?3 ->> '$.minCompleted'))
      )
    UNION ALL
    SELECT t.* FROM tasks AS t
    JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
    WHERE t.space_id = ?1 AND t.layer = ?2 AND pr.archived = 0
      AND (?3 ->> '$.mode') = 'upcoming'
      AND t.completed_at IS NULL
      AND ((t.due_date >= (?3 ->> '$.minDue') AND t.due_date <= (?3 ->> '$.maxDue'))
          OR (t.deadline >= (?3 ->> '$.minDue') AND t.deadline <= (?3 ->> '$.maxDue')))
    UNION ALL
    SELECT t.* FROM (
        SELECT t.* FROM task_labels AS tl
        JOIN tasks AS t ON t.space_id = tl.space_id AND t.layer = tl.layer AND t.id = tl.task_id
        JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
        WHERE tl.space_id = ?1 AND tl.layer = ?2
          AND (?3 ->> '$.mode') = 'label'
          AND tl.label_id = (?3 ->> '$.labelId')
          AND t.completed_at IS NULL AND pr.archived = 0
          AND ((?3 ->> '$.after') IS NULL OR t.id > (?3 ->> '$.after'))
        ORDER BY t.id
        LIMIT coalesce(?3 ->> '$.limit', 100)
    ) AS t
    UNION ALL
    SELECT t.* FROM tasks AS t
    JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
    WHERE t.space_id = ?1 AND t.layer = ?2 AND pr.archived = 0
      AND (?3 ->> '$.mode') = 'taskIds'
      AND t.id IN (SELECT value FROM json_each(?3, '$.ids'))
    UNION ALL
    SELECT t.* FROM tasks AS t
    JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
    WHERE t.space_id = ?1 AND t.layer = ?2 AND pr.archived = 0
      AND (?3 ->> '$.mode') = 'projectIds'
      AND t.parent_id IS NULL
      AND t.project_id IN (SELECT value FROM json_each(?3, '$.ids'))
      AND (t.completed_at IS NULL OR t.id IN (SELECT value FROM json_each(?3, '$.doneIds')))
    UNION ALL
    SELECT t.* FROM tasks AS t
    JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
    WHERE t.space_id = ?1 AND t.layer = ?2 AND pr.archived = 0
      AND (?3 ->> '$.mode') = 'postponed'
      AND t.completed_at IS NULL AND t.postponements IS NOT NULL
),
candidate_ids AS (
    SELECT DISTINCT id FROM selected_tasks
),
related_tasks AS (
    SELECT * FROM selected_tasks
    UNION
    SELECT t.* FROM tasks AS t
    WHERE t.space_id = ?1 AND t.layer = ?2
      AND t.id IN (SELECT DISTINCT parent_id FROM selected_tasks WHERE parent_id IS NOT NULL)
    UNION
    SELECT t.* FROM tasks AS t
    WHERE t.space_id = ?1 AND t.layer = ?2
      AND t.parent_id IN (SELECT id FROM candidate_ids)
)
SELECT json_object(
    'timezone', p.timezone,
    'projectExists', CASE WHEN (?3 ->> '$.checkProjectId') IS NULL THEN 1 ELSE EXISTS(
        SELECT 1 FROM projects WHERE space_id = ?1 AND layer = ?2 AND id = (?3 ->> '$.checkProjectId')
    ) END,
    'labelExists', CASE WHEN (?3 ->> '$.checkLabelId') IS NULL THEN 1 ELSE EXISTS(
        SELECT 1 FROM labels WHERE space_id = ?1 AND layer = ?2 AND id = (?3 ->> '$.checkLabelId')
    ) END,
    'candidateIds', json((SELECT json_group_array(id) FROM candidate_ids)),
    'tasks', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'projectId', project_id, 'parentId', parent_id,
            'sectionId', section_id, 'occurrenceId', occurrence_id,
            'data', json_patch(json_object(
                'title', title, 'description', description, 'priority', priority, 'position', position,
                'createdAt', created_at, 'completedAt', completed_at,
                'dueDate', due_date, 'dueTime', due_time, 'durationMinutes', duration_minutes, 'deadline', deadline, 'recurrenceRule', json(recurrence_rule)
            ), json_object('postponements', json(postponements)))
        )) FROM related_tasks
    )),
    'projects', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'isInbox', json(IIF(is_inbox, 'true', 'false')),
            'data', json_patch(json_object(
                'name', name, 'defaultSectionName', default_section_name, 'description', description,
                'color', color, 'icon', icon, 'archived', json(IIF(archived, 'true', 'false')),
                'view', json(view), 'createdAt', created_at
            ), json_object('position', position, 'parentId', parent_id))
        )) FROM projects
        WHERE space_id = ?1 AND layer = ?2
          AND id IN (SELECT DISTINCT project_id FROM related_tasks)
    )),
    'sections', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'projectId', project_id,
            'data', json_object('name', name, 'description', description, 'position', position)
        )) FROM sections
        WHERE space_id = ?1 AND layer = ?2
          AND id IN (SELECT DISTINCT section_id FROM related_tasks WHERE section_id IS NOT NULL)
    )),
    'taskLabels', json((
        SELECT json_group_array(json_array(task_id, json(label_ids)))
        FROM (
            SELECT task_id, json_group_array(label_id) AS label_ids
            FROM (
                SELECT task_id, label_id FROM task_labels
                WHERE space_id = ?1 AND layer = ?2
                  AND task_id IN (SELECT id FROM candidate_ids)
                ORDER BY task_id, position, label_id
            ) GROUP BY task_id
        )
    )),
    'attachmentCounts', json((
        SELECT json_group_array(json_array(task_id, total)) FROM task_attachment_counts
        WHERE space_id = ?1 AND layer = ?2 AND task_id IN (SELECT id FROM related_tasks)
    )),
    'labels', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision,
            'data', json_patch(json_object('name', name), json_object('position', position))
        )) FROM labels
        WHERE space_id = ?1 AND layer = ?2
          AND id IN (
              SELECT DISTINCT label_id FROM task_labels
              WHERE space_id = ?1 AND layer = ?2 AND task_id IN (SELECT id FROM candidate_ids)
          )
    ))
)
FROM preferences AS p
WHERE p.space_id = ?1 AND p.layer = ?2
