-- Título e descrição de uma tarefa sendo criada ou editada, guardados só neste dispositivo até salvar ou cancelar.
-- Nunca entram na fila nem vão ao servidor. Saem com o espaço: apagar a conta deste dispositivo apaga os rascunhos.
CREATE TABLE task_drafts (
    space_id TEXT NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
    context TEXT NOT NULL CHECK (length(context) BETWEEN 1 AND 300),
    title TEXT CHECK (title IS NULL OR length(title) <= 500),
    description TEXT CHECK (description IS NULL OR length(description) <= 10000),
    saved_at TEXT NOT NULL,
    PRIMARY KEY (space_id, context),
    CHECK (title IS NOT NULL OR description IS NOT NULL)
) STRICT, WITHOUT ROWID;
