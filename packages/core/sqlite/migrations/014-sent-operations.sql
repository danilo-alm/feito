-- An operation that may have reached the server keeps its content, because the server ties it to the ID.
-- Rows queued before this version have no record of it, so they count as sent.
ALTER TABLE pending_operations ADD COLUMN sent INTEGER NOT NULL DEFAULT 0 CHECK (sent IN (0, 1));
UPDATE pending_operations SET sent = 1;

-- save_workspace_profile_insert adds and removes operations. A merge also rewrites one that stays in its place.
CREATE TRIGGER save_workspace_profile_update_operations
INSTEAD OF INSERT ON save_workspace_profile
BEGIN
    UPDATE pending_operations
    SET authored_at = changed.authored_at, body = changed.body, sent = changed.sent
    FROM (
        SELECT remote.value ->> '$.id' AS space_id, operation.value ->> '$.id' AS id,
            operation.value ->> '$.authoredAt' AS authored_at, operation.value -> '$.body' AS body,
            coalesce(operation.value ->> '$.sent', 0) AS sent
        FROM json_each(NEW.document, '$.remotes') AS remote
        JOIN json_each(remote.value, '$.pending') AS operation
    ) AS changed
    WHERE pending_operations.space_id = changed.space_id AND pending_operations.id = changed.id
        AND pending_operations.sent = 0
        AND (pending_operations.authored_at IS NOT changed.authored_at OR pending_operations.body IS NOT changed.body
            OR pending_operations.sent IS NOT changed.sent);
END;

DROP VIEW workspace_replicas;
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
