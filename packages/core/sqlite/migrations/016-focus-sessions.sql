-- Focus sessions. Each session keeps its whole payload as JSON: the timer phases are read and written together.
-- The table has triggers of its own on the layer views, beside the ones that write the other collections. SQLite
-- runs every INSTEAD OF trigger of the statement and their order does not matter here: these touch only
-- focus_sessions, and the link to the layer's preferences is checked at commit, after all of them ran.
-- Only the view that reads the layers needs to be recreated to include the new collection.
CREATE TABLE focus_sessions (
    space_id TEXT NOT NULL,
    layer TEXT NOT NULL,
    id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    data TEXT NOT NULL CHECK (json_valid(data)),
    PRIMARY KEY (space_id, layer, id),
    FOREIGN KEY (space_id, layer) REFERENCES preferences (space_id, layer)
        ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
) STRICT, WITHOUT ROWID;

CREATE TRIGGER import_workspace_layer_focus_sessions
INSTEAD OF INSERT ON import_workspace_layer
BEGIN
    SELECT CASE WHEN json_type(NEW.document, '$.focusSessions') IS NOT NULL
        AND json_type(NEW.document, '$.focusSessions') IS NOT 'array'
        THEN RAISE(ABORT, 'Invalid workspace document') END;

    INSERT INTO focus_sessions (space_id, layer, id, revision, data)
    SELECT NEW.space_id, NEW.layer, value ->> '$.id', value ->> '$.revision', json(value -> '$.data')
    FROM json_each(NEW.document, '$.focusSessions');
END;

CREATE TRIGGER save_workspace_layer_focus_sessions
INSTEAD OF INSERT ON save_workspace_layer
BEGIN
    SELECT CASE WHEN json_type(NEW.document, '$.focusSessions') IS NOT NULL
        AND json_type(NEW.document, '$.focusSessions') IS NOT 'array'
        THEN RAISE(ABORT, 'Invalid workspace document') END;

    INSERT INTO focus_sessions (space_id, layer, id, revision, data)
    SELECT NEW.space_id, NEW.layer, value ->> '$.id', value ->> '$.revision', json(value -> '$.data')
    FROM json_each(NEW.document, '$.focusSessions') WHERE true
    ON CONFLICT (space_id, layer, id) DO UPDATE SET
        revision = excluded.revision,
        data = excluded.data
    WHERE focus_sessions.revision IS NOT excluded.revision
        OR focus_sessions.data IS NOT excluded.data;

    DELETE FROM focus_sessions WHERE space_id = NEW.space_id AND layer = NEW.layer
        AND id NOT IN (SELECT value ->> '$.id' FROM json_each(NEW.document, '$.focusSessions'));
END;

DROP VIEW workspace_replicas;
DROP VIEW workspace_layers;

CREATE VIEW workspace_layers AS
SELECT p.space_id, p.layer, json_object(
    'preferences', json_patch(json_object('timezone', p.timezone, 'theme', p.theme), json_object(
        'locale', p.locale, 'todayLayout', p.today_layout, 'upcomingLayout', p.upcoming_layout,
        'lightTheme', p.light_theme, 'darkTheme', p.dark_theme, 'accent', p.accent,
        'todayTimeline', CASE p.today_timeline WHEN 1 THEN json('true') WHEN 0 THEN json('false') END)),
    'projects', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'isInbox', json(iif(is_inbox, 'true', 'false')),
            'data', json_patch(json_object(
                'name', name, 'defaultSectionName', default_section_name, 'description', description,
                'color', color, 'icon', icon, 'archived', json(iif(archived, 'true', 'false')),
                'view', json(view), 'createdAt', created_at
            ), json_object('position', position, 'parentId', parent_id))
        )) FROM projects WHERE space_id = p.space_id AND layer = p.layer
    )),
    'sections', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'projectId', project_id,
            'data', json_object('name', name, 'description', description, 'position', position)
        )) FROM sections WHERE space_id = p.space_id AND layer = p.layer
    )),
    'tasks', json((
        SELECT json_group_array(json_object(
            'id', id, 'revision', revision, 'projectId', project_id, 'sectionId', section_id,
            'parentId', parent_id, 'occurrenceId', occurrence_id,
            'data', json_object(
                'title', title, 'description', description, 'priority', priority, 'position', position,
                'createdAt', created_at, 'completedAt', completed_at, 'dueDate', due_date,
                'dueTime', due_time, 'recurrenceRule', json(recurrence_rule)
            )
        )) FROM tasks WHERE space_id = p.space_id AND layer = p.layer
    )),
    'labels', json((
        SELECT json_group_array(json_object('id', id, 'revision', revision,
            'data', json_patch(json_object('name', name), json_object('position', position))))
        FROM labels WHERE space_id = p.space_id AND layer = p.layer
    )),
    'taskLabels', json((
        SELECT json_group_array(json_array(task_id, json(label_ids))) FROM (
            SELECT task_id, json_group_array(label_id) AS label_ids FROM (
                SELECT task_id, label_id FROM task_labels WHERE space_id = p.space_id AND layer = p.layer
                ORDER BY task_id, position, label_id
            ) GROUP BY task_id
        )
    )),
    'occurrences', json((
        SELECT json_group_array(json_object('taskId', task_id, 'occurrenceId', occurrence_id,
            'data', json_patch(
                json_object('nominalDate', nominal_date, 'dueDate', due_date, 'dueTime', due_time, 'completedAt', completed_at),
                json_object('nextOccurrenceId', next_occurrence_id)
            )
        )) FROM completed_occurrences WHERE space_id = p.space_id AND layer = p.layer
    )),
    'comments', json((
        SELECT json_group_array(json_object('id', id, 'taskId', task_id, 'revision', revision,
            'data', json_object('body', body, 'createdAt', created_at, 'editedAt', edited_at)
        )) FROM task_comments WHERE space_id = p.space_id AND layer = p.layer
    )),
    'focusSessions', json((
        SELECT json_group_array(json_object('id', id, 'revision', revision, 'data', json(data)))
        FROM focus_sessions WHERE space_id = p.space_id AND layer = p.layer
    ))
) AS workspace
FROM preferences AS p;

CREATE VIEW workspace_replicas AS
SELECT s.id, s.server_order, json_patch(json_object(
    'id', s.id, 'origin', s.origin, 'user', json_object('id', s.account_id, 'email', s.account_email),
    'cursor', state.cursor, 'notice', state.notice,
    'confirmed', json(confirmed.workspace), 'working', json(working.workspace),
    'pending', json((
        SELECT json_group_array(json(operation)) FROM (
            SELECT json_remove(
                json_object('id', id, 'method', method, 'path', path, 'authoredAt', authored_at,
                            'body', json(body), 'generatedIds', json(generated_ids), 'sent', json('true')),
                iif(body IS NULL, '$.body', '$.unused'),
                iif(generated_ids IS NULL, '$.generatedIds', '$.unused'),
                iif(sent = 0, '$.sent', '$.unused')
            ) AS operation FROM pending_operations WHERE space_id = s.id ORDER BY sequence
        )
    ))
), json_object('syncPaused', json(CASE WHEN state.sync_paused THEN 'true' END))) AS replica
FROM spaces AS s LEFT JOIN replica_state AS state ON state.space_id = s.id
LEFT JOIN workspace_layers AS confirmed ON confirmed.space_id = s.id AND confirmed.layer = 'confirmed'
LEFT JOIN workspace_layers AS working ON working.space_id = s.id AND working.layer = 'working'
WHERE s.kind = 'remote';
