SELECT json_object(
    'generation', s.generation,
    'epoch', s.epoch,
    'spaceId', s.space_id,
    'currentServerId', s.current_server_id,
    'discoverSession', json(IIF(s.discover_session, 'true', 'false')),
    'revokeSession', s.revoke_session,
    'localId', (SELECT id FROM spaces WHERE kind = 'local'),
    'remotes', json((
        SELECT json_group_array(json_object(
            'id', sp.id,
            'origin', sp.origin,
            'user', json_object('id', sp.account_id, 'email', sp.account_email),
            'cursor', r.cursor,
            'notice', r.notice,
            'syncPaused', json(IIF(r.sync_paused, 'true', 'false')),
            'pending', json((
                SELECT json_group_array(json_patch(
                    json_object('id', o.id, 'method', o.method, 'path', o.path, 'authoredAt', o.authored_at),
                    json_object(
                        'body', json(o.body),
                        'generatedIds', json(o.generated_ids),
                        'sent', CASE o.sent WHEN 1 THEN json('true') ELSE NULL END
                    )
                ))
                FROM (
                    SELECT id, method, path, authored_at, body, generated_ids, sent
                    FROM pending_operations
                    WHERE space_id = sp.id
                    ORDER BY sequence
                ) AS o
            ))
        ))
        FROM (
            SELECT id, origin, account_id, account_email
            FROM spaces
            WHERE kind = 'remote'
            ORDER BY server_order, id
        ) AS sp
        JOIN replica_state AS r ON r.space_id = sp.id
    ))
)
FROM selection AS s
WHERE s.id = 1
