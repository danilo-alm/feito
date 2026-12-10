-- ?1 espaço, ?2 epoch da seleção, ?3 contexto, ?4 título, ?5 descrição, ?6 instante.
-- Uma seleção trocada (outra conta, outro espaço) não grava nada.
INSERT INTO task_drafts (space_id, context, title, description, saved_at)
SELECT space_id, ?3, ?4, ?5, ?6 FROM selection WHERE id = 1 AND space_id = ?1 AND epoch = ?2
ON CONFLICT (space_id, context) DO UPDATE SET
    title = excluded.title, description = excluded.description, saved_at = excluded.saved_at
