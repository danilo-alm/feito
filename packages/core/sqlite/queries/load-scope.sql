WITH RECURSIVE
scope_all AS (
    SELECT CASE WHEN json_type(?3, '$.all') = 'true' THEN 1 ELSE 0 END AS flag
),
family_roots AS (
    SELECT t.id, t.parent_id
    FROM json_each(?3, '$.tasks') AS s
    JOIN tasks AS t ON t.space_id = ?1 AND t.layer = ?2 AND t.id = s.value ->> '$.family'
    WHERE json_type(s.value, '$.family') = 'text'
),
family_parents AS (
    SELECT p.id, p.parent_id
    FROM family_roots AS r
    JOIN tasks AS p ON p.space_id = ?1 AND p.layer = ?2 AND p.id = r.parent_id
),
family_children AS (
    SELECT c.id
    FROM family_roots AS r
    JOIN tasks AS c ON c.space_id = ?1 AND c.layer = ?2 AND c.parent_id = r.id
),
target_groups(project_id, section_id, parent_id) AS (
    SELECT t.project_id, t.section_id, t.parent_id
    FROM json_each(?3, '$.tasks') AS s
    JOIN tasks AS t ON t.space_id = ?1 AND t.layer = ?2 AND t.id = s.value ->> '$.groupOf'
    WHERE json_type(s.value, '$.groupOf') = 'text'
    UNION
    SELECT p.project_id, p.section_id, p.parent_id
    FROM json_each(?3, '$.tasks') AS s
    JOIN tasks AS t ON t.space_id = ?1 AND t.layer = ?2 AND t.id = s.value ->> '$.parentGroupOf'
    JOIN tasks AS p ON p.space_id = ?1 AND p.layer = ?2 AND p.id = t.parent_id
    WHERE json_type(s.value, '$.parentGroupOf') = 'text'
    UNION
    SELECT s.value ->> '$.group.projectId', s.value ->> '$.group.sectionId', s.value ->> '$.group.parentId'
    FROM json_each(?3, '$.tasks') AS s
    WHERE json_type(s.value, '$.group') = 'object'
    UNION
    SELECT p.id, NULL, NULL
    FROM json_each(?3, '$.tasks') AS s
    JOIN projects AS p ON p.space_id = ?1 AND p.layer = ?2 AND p.is_inbox = 1
    WHERE json_type(s.value, '$.inboxRoot') = 'true'
    UNION
    SELECT sec.project_id, NULL, NULL
    FROM json_each(?3, '$.tasks') AS s
    JOIN sections AS sec ON sec.space_id = ?1 AND sec.layer = ?2 AND sec.id = s.value ->> '$.sectionProjectRoot'
    WHERE json_type(s.value, '$.sectionProjectRoot') = 'text'
),
group_members AS (
    SELECT t.id
    FROM target_groups AS g
    JOIN tasks AS t ON t.space_id = ?1 AND t.layer = ?2
        AND t.project_id = g.project_id
        AND t.section_id IS g.section_id
        AND t.parent_id IS g.parent_id
),
subtree_ids(id) AS (
    SELECT t.id
    FROM json_each(?3, '$.tasks') AS s
    JOIN tasks AS t ON t.space_id = ?1 AND t.layer = ?2 AND t.id = s.value ->> '$.subtree'
    WHERE json_type(s.value, '$.subtree') = 'text'
    UNION ALL
    SELECT c.id
    FROM tasks AS c
    JOIN subtree_ids AS st ON c.space_id = ?1 AND c.layer = ?2 AND c.parent_id = st.id
),
ancestor_chain(id, parent_id, is_self) AS (
    SELECT t.id, t.parent_id, 1
    FROM json_each(?3, '$.tasks') AS s
    JOIN tasks AS t ON t.space_id = ?1 AND t.layer = ?2 AND t.id = s.value ->> '$.ancestors'
    WHERE json_type(s.value, '$.ancestors') = 'text'
    UNION ALL
    SELECT p.id, p.parent_id, 0
    FROM tasks AS p
    JOIN ancestor_chain AS a ON p.space_id = ?1 AND p.layer = ?2 AND p.id = a.parent_id
),
ancestor_ids AS (
    SELECT DISTINCT id FROM ancestor_chain WHERE is_self = 0
),
selected_task_ids(id) AS (
    SELECT t.id FROM tasks AS t, scope_all WHERE scope_all.flag = 1 AND t.space_id = ?1 AND t.layer = ?2
    UNION
    SELECT s.value ->> '$.task' FROM json_each(?3, '$.tasks') AS s WHERE json_type(s.value, '$.task') = 'text'
    UNION
    SELECT id FROM family_roots
    UNION
    SELECT id FROM family_parents
    UNION
    SELECT g.id FROM family_parents AS p JOIN tasks AS g ON g.space_id = ?1 AND g.layer = ?2 AND g.id = p.parent_id
    UNION
    SELECT id FROM family_children
    UNION
    SELECT gc.id FROM family_children AS c JOIN tasks AS gc ON gc.space_id = ?1 AND gc.layer = ?2 AND gc.parent_id = c.id
    UNION
    SELECT id FROM group_members
    UNION
    SELECT c.id FROM group_members AS m JOIN tasks AS c ON c.space_id = ?1 AND c.layer = ?2 AND c.parent_id = m.id
    UNION
    SELECT id FROM subtree_ids
    UNION
    SELECT id FROM ancestor_ids
    UNION
    SELECT c.id FROM ancestor_ids AS a JOIN tasks AS c ON c.space_id = ?1 AND c.layer = ?2 AND c.parent_id = a.id
    UNION
    SELECT t.id
    FROM json_each(?3, '$.tasks') AS s
    JOIN tasks AS t ON t.space_id = ?1 AND t.layer = ?2 AND t.section_id = s.value ->> '$.section'
    WHERE json_type(s.value, '$.section') = 'text'
    UNION
    SELECT t.id
    FROM json_each(?3, '$.tasks') AS s
    JOIN tasks AS t ON t.space_id = ?1 AND t.layer = ?2 AND t.project_id = s.value ->> '$.project'
    WHERE json_type(s.value, '$.project') = 'text'
),
loaded_tasks AS (
    SELECT t.* FROM tasks AS t
    WHERE t.space_id = ?1 AND t.layer = ?2 AND t.id IN (SELECT id FROM selected_task_ids)
),
section_projects(project_id) AS (
    SELECT value FROM json_each(?3, '$.sectionsOf')
    UNION
    SELECT s.project_id FROM sections AS s
    WHERE s.space_id = ?1 AND s.layer = ?2 AND s.id IN (SELECT value FROM json_each(?3, '$.sectionsOfSection'))
),
loaded_sections AS (
    SELECT s.* FROM sections AS s, scope_all
    WHERE s.space_id = ?1 AND s.layer = ?2 AND (
        scope_all.flag = 1
        OR s.project_id IN (SELECT project_id FROM section_projects)
        OR s.id IN (SELECT value FROM json_each(?3, '$.sections'))
        OR s.id IN (SELECT section_id FROM loaded_tasks WHERE section_id IS NOT NULL)
    )
),
label_link_tasks(task_id) AS (
    SELECT id FROM loaded_tasks
    UNION
    SELECT tl.task_id FROM task_labels AS tl
    WHERE tl.space_id = ?1 AND tl.layer = ?2
        AND tl.label_id IN (SELECT value FROM json_each(?3, '$.labelLinks'))
),
ordered_links AS (
    SELECT tl.task_id, tl.label_id
    FROM task_labels AS tl
    WHERE tl.space_id = ?1 AND tl.layer = ?2 AND tl.task_id IN (SELECT task_id FROM label_link_tasks)
    ORDER BY tl.task_id, tl.position, tl.label_id
)
SELECT json_object(
    'preferences', json_patch(
        json_object('theme', preferences.theme, 'timezone', preferences.timezone),
        json_object('locale', preferences.locale, 'todayLayout', preferences.today_layout, 'upcomingLayout', preferences.upcoming_layout,
            'lightTheme', preferences.light_theme, 'darkTheme', preferences.dark_theme, 'accent', preferences.accent,
            'todayTimeline', CASE preferences.today_timeline WHEN 1 THEN json('true') WHEN 0 THEN json('false') END,
            'timeFormat', preferences.time_format, 'displayName', preferences.display_name,
            'nickname', preferences.nickname, 'avatar', preferences.avatar)
    ),
    'projects', json((
        SELECT json_group_array(json_object(
            'id', p.id, 'revision', p.revision, 'isInbox', json(IIF(p.is_inbox, 'true', 'false')),
            'data', json_patch(json_object(
                'name', p.name, 'defaultSectionName', p.default_section_name,
                'description', p.description, 'color', p.color, 'icon', p.icon,
                'archived', json(IIF(p.archived, 'true', 'false')), 'view', json(p.view), 'createdAt', p.created_at
            ), json_object('position', p.position, 'parentId', p.parent_id))
        )) FROM projects AS p WHERE p.space_id = ?1 AND p.layer = ?2
    )),
    'sections', json((
        SELECT json_group_array(json_object(
            'id', s.id, 'revision', s.revision, 'projectId', s.project_id,
            'data', json_object('name', s.name, 'description', s.description, 'position', s.position)
        )) FROM loaded_sections AS s
    )),
    'tasks', json((
        SELECT json_group_array(json_object(
            'id', t.id, 'revision', t.revision, 'projectId', t.project_id,
            'parentId', t.parent_id, 'sectionId', t.section_id, 'occurrenceId', t.occurrence_id,
            'data', json_patch(json_object(
                'title', t.title, 'description', t.description, 'priority', t.priority,
                'position', t.position, 'createdAt', t.created_at, 'completedAt', t.completed_at,
                'dueDate', t.due_date, 'dueTime', t.due_time, 'durationMinutes', t.duration_minutes, 'deadline', t.deadline, 'recurrenceRule', json(t.recurrence_rule)
            ), json_object('postponements', json(t.postponements)))
        )) FROM loaded_tasks AS t
    )),
    'labels', json((
        SELECT json_group_array(json_object(
            'id', l.id, 'revision', l.revision,
            'data', json_patch(json_object('name', l.name), json_object('position', l.position))
        )) FROM labels AS l WHERE l.space_id = ?1 AND l.layer = ?2
    )),
    'taskLabels', json((
        SELECT json_group_array(json_array(task_id, json(label_ids)))
        FROM (SELECT task_id, json_group_array(label_id) AS label_ids FROM ordered_links GROUP BY task_id)
    )),
    'commentCounts', json((
        SELECT json_group_array(json_array(task_id, total))
        FROM (
            SELECT c.task_id, COUNT(*) AS total
            FROM task_comments AS c
            WHERE c.space_id = ?1 AND c.layer = ?2 AND c.task_id IN (SELECT id FROM loaded_tasks)
            GROUP BY c.task_id
        )
    )),
    'attachmentCounts', json((
        SELECT json_group_array(json_array(c.task_id, c.total))
        FROM task_attachment_counts AS c
        WHERE c.space_id = ?1 AND c.layer = ?2 AND c.task_id IN (SELECT id FROM loaded_tasks)
    )),
    'existing', json((
        SELECT json_group_array(id)
        FROM (
            SELECT t.id FROM json_each(?3, '$.ids') AS j
            JOIN tasks AS t ON t.space_id = ?1 AND t.layer = ?2 AND t.id = j.value ->> '$.id'
            WHERE j.value ->> '$.collection' = 'tasks'
            UNION
            SELECT p.id FROM json_each(?3, '$.ids') AS j
            JOIN projects AS p ON p.space_id = ?1 AND p.layer = ?2 AND p.id = j.value ->> '$.id'
            WHERE j.value ->> '$.collection' = 'projects'
            UNION
            SELECT s.id FROM json_each(?3, '$.ids') AS j
            JOIN sections AS s ON s.space_id = ?1 AND s.layer = ?2 AND s.id = j.value ->> '$.id'
            WHERE j.value ->> '$.collection' = 'sections'
            UNION
            SELECT l.id FROM json_each(?3, '$.ids') AS j
            JOIN labels AS l ON l.space_id = ?1 AND l.layer = ?2 AND l.id = j.value ->> '$.id'
            WHERE j.value ->> '$.collection' = 'labels'
        )
    )),
    'counts', json_object(
        'activeByProject', json((
            SELECT json_group_array(json_array(j.value, (
                SELECT COUNT(*) FROM tasks AS t
                WHERE t.space_id = ?1 AND t.layer = ?2 AND t.project_id = j.value AND t.completed_at IS NULL
            ))) FROM json_each(?3, '$.counts.activeByProject') AS j
        )),
        'totalByProject', json((
            SELECT json_group_array(json_array(j.value, (
                SELECT COUNT(*) FROM tasks AS t
                WHERE t.space_id = ?1 AND t.layer = ?2 AND t.project_id = j.value
            ))) FROM json_each(?3, '$.counts.totalByProject') AS j
        )),
        'bySection', json((
            SELECT json_group_array(json_array(j.value, (
                SELECT COUNT(*) FROM tasks AS t
                WHERE t.space_id = ?1 AND t.layer = ?2 AND t.section_id = j.value
            ))) FROM json_each(?3, '$.counts.bySection') AS j
        )),
        'activeByLabel', json((
            SELECT json_group_array(json_array(j.value, (
                SELECT COUNT(*) FROM task_labels AS tl
                JOIN tasks AS t ON t.space_id = tl.space_id AND t.layer = tl.layer AND t.id = tl.task_id
                JOIN projects AS p ON p.space_id = t.space_id AND p.layer = t.layer AND p.id = t.project_id
                WHERE tl.space_id = ?1 AND tl.layer = ?2 AND tl.label_id = j.value
                    AND t.completed_at IS NULL AND p.archived = 0
            ))) FROM json_each(?3, '$.counts.activeByLabel') AS j
        ))
    ),
    'previousCompletion', json((
        SELECT json_object(
            'taskId', o.task_id, 'occurrenceId', o.occurrence_id,
            'data', json_patch(json_object(
                'nominalDate', o.nominal_date, 'dueDate', o.due_date, 'dueTime', o.due_time,
                'completedAt', o.completed_at, 'nextOccurrenceId', o.next_occurrence_id
            ), json_object('postponements', json(o.postponements)))
        )
        FROM completed_occurrences AS o
        WHERE json_type(?3, '$.occurrence') = 'object'
            AND o.space_id = ?1 AND o.layer = ?2
            AND o.task_id = ?3 ->> '$.occurrence.taskId'
            AND o.occurrence_id = ?3 ->> '$.occurrence.occurrenceId'
    ))
)
FROM preferences
WHERE preferences.space_id = ?1 AND preferences.layer = ?2
