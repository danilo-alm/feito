SELECT json_group_array(json_object(
    'id', id, 'revision', revision, 'data', json(data)
))
FROM focus_sessions
WHERE space_id = ?1 AND layer = ?2
