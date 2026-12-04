UPDATE pending_operations SET authored_at = ?3, body = ?4
WHERE space_id = ?1 AND id = ?2 AND sent = 0
