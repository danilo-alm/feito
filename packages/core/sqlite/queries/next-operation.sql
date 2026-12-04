SELECT id, method, path, authored_at, body, generated_ids, sent
FROM pending_operations
WHERE space_id = ?1 AND id NOT IN (SELECT value FROM json_each(?2))
ORDER BY sequence LIMIT 1
