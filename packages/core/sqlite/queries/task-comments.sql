SELECT json_object(
    'exists', EXISTS (SELECT 1 FROM tasks WHERE space_id = ?1 AND layer = ?2 AND id = ?3),
    'comments', json((
        SELECT json_group_array(json_object(
            'id', c.id, 'taskId', c.task_id, 'revision', c.revision,
            'data', json_object('body', c.body, 'createdAt', c.created_at, 'editedAt', c.edited_at)
        ))
        FROM task_comments AS c
        WHERE c.space_id = ?1 AND c.layer = ?2 AND c.task_id = ?3
    ))
)
