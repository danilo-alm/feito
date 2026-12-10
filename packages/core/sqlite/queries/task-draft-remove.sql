-- ?1 espaço, ?2 epoch da seleção, ?3 contexto.
DELETE FROM task_drafts
WHERE space_id = ?1 AND context = ?3
  AND EXISTS (SELECT 1 FROM selection WHERE id = 1 AND space_id = ?1 AND epoch = ?2)
