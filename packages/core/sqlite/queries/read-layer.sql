SELECT json_object(
    'preferences', json_patch(
        json_object('theme', p.theme, 'timezone', p.timezone),
        json_object('locale', p.locale, 'todayLayout', p.today_layout, 'upcomingLayout', p.upcoming_layout,
            'lightTheme', p.light_theme, 'darkTheme', p.dark_theme, 'accent', p.accent,
            'todayTimeline', CASE p.today_timeline WHEN 1 THEN json('true') WHEN 0 THEN json('false') END,
            'timeFormat', p.time_format, 'displayName', p.display_name, 'nickname', p.nickname, 'avatar', p.avatar)
    ),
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
    'sections', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'projectId', project_id,
            'data', json_object('name', name, 'description', description, 'position', position)
        )) FROM sections WHERE space_id = ?1 AND layer = ?2
    )),
    'tasks', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'projectId', project_id, 'parentId', parent_id,
            'sectionId', section_id, 'occurrenceId', occurrence_id,
            'data', json_patch(json_object(
                'title', title, 'description', description, 'priority', priority, 'position', position,
                'createdAt', created_at, 'completedAt', completed_at,
                'dueDate', due_date, 'dueTime', due_time, 'durationMinutes', duration_minutes, 'deadline', deadline, 'recurrenceRule', json(recurrence_rule)
            ), json_object('postponements', json(postponements)))
        )) FROM tasks WHERE space_id = ?1 AND layer = ?2
    )),
    'labels', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision,
            'data', json_patch(json_object('name', name), json_object('position', position))
        )) FROM labels WHERE space_id = ?1 AND layer = ?2
    )),
    'taskLabels', json((
        SELECT json_group_array(json_array(task_id, json(label_ids)))
        FROM (
            SELECT task_id, json_group_array(label_id) AS label_ids
            FROM (
                SELECT task_id, label_id FROM task_labels
                WHERE space_id = ?1 AND layer = ?2
                ORDER BY task_id, position, label_id
            ) GROUP BY task_id
        )
    )),
    'occurrences', json((
        SELECT json_group_array(json_object(
            'taskId', task_id, 'occurrenceId', occurrence_id,
            'data', json_patch(json_object(
                'nominalDate', nominal_date, 'dueDate', due_date, 'dueTime', due_time,
                'completedAt', completed_at, 'nextOccurrenceId', next_occurrence_id
            ), json_object('postponements', json(postponements)))
        )) FROM completed_occurrences WHERE space_id = ?1 AND layer = ?2
    )),
    'comments', json((
        SELECT json_group_array(json_object(
            'id', id, 'taskId', task_id, 'revision', revision,
            'data', json_object('body', body, 'createdAt', created_at, 'editedAt', edited_at)
        )) FROM task_comments WHERE space_id = ?1 AND layer = ?2
    )),
    'focusSessions', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'data', json(data)
        )) FROM focus_sessions WHERE space_id = ?1 AND layer = ?2
    )),
    'attachmentCounts', json((
        SELECT json_group_array(json_array(task_id, total))
        FROM task_attachment_counts WHERE space_id = ?1 AND layer = ?2
    ))
)
FROM preferences AS p
WHERE p.space_id = ?1 AND p.layer = ?2
