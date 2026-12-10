SELECT json_object(
    'timezone', p.timezone,
    'projects', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'isInbox', json(IIF(is_inbox, 'true', 'false')),
            'data', json_patch(json_object(
                'name', name, 'defaultSectionName', default_section_name, 'description', description,
                'color', color, 'icon', icon, 'archived', json(IIF(archived, 'true', 'false')),
                'view', json(view), 'createdAt', created_at
            ), json_object('position', position, 'parentId', parent_id))
        )) FROM projects WHERE space_id = ?1 AND layer = ?2
    )),
    'labels', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision,
            'data', json_patch(json_object('name', name), json_object('position', position))
        )) FROM labels WHERE space_id = ?1 AND layer = ?2
    )),
    'projectCounts', json((
        SELECT json_group_array(json_array(project_id, cnt))
        FROM (
            SELECT t.project_id, count(*) AS cnt
            FROM tasks AS t
            JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
            WHERE t.space_id = ?1 AND t.layer = ?2 AND t.completed_at IS NULL AND pr.archived = 0
            GROUP BY t.project_id
        )
    )),
    'labelCounts', json((
        SELECT json_group_array(json_array(label_id, cnt))
        FROM (
            SELECT tl.label_id, count(*) AS cnt
            FROM task_labels AS tl
            JOIN tasks AS t ON t.space_id = tl.space_id AND t.layer = tl.layer AND t.id = tl.task_id
            JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
            WHERE tl.space_id = ?1 AND tl.layer = ?2 AND t.completed_at IS NULL AND pr.archived = 0
            GROUP BY tl.label_id
        )
    )),
    'todayBuckets', json_array(
        (SELECT count(*)
         FROM tasks AS t
         JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
         WHERE t.space_id = ?1 AND t.layer = ?2 AND t.completed_at IS NULL AND pr.archived = 0
           AND (t.due_date <= ?3 OR t.deadline <= ?3)),
        (SELECT count(*)
         FROM tasks AS t
         JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
         WHERE t.space_id = ?1 AND t.layer = ?2 AND t.completed_at IS NULL AND pr.archived = 0
           AND min(coalesce(t.due_date, t.deadline), coalesce(t.deadline, t.due_date)) = ?4),
        (SELECT count(*)
         FROM tasks AS t
         JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
         WHERE t.space_id = ?1 AND t.layer = ?2 AND t.completed_at IS NULL AND pr.archived = 0
           AND min(coalesce(t.due_date, t.deadline), coalesce(t.deadline, t.due_date)) = ?5)
    )
)
FROM preferences AS p
WHERE p.space_id = ?1 AND p.layer = ?2
