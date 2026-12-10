-- ?1 instante limite: rascunhos esquecidos (tarefa apagada, dia que passou) não ficam para sempre.
DELETE FROM task_drafts WHERE saved_at < ?1
