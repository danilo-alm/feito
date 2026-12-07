-- Anexos por tarefa. O servidor informa a contagem às réplicas; no espaço local do desktop, gatilhos
-- sobre os arquivos deste computador a mantêm. Só tarefas com anexos têm linha.
CREATE TABLE task_attachment_counts (
    space_id TEXT NOT NULL,
    layer TEXT NOT NULL,
    task_id TEXT NOT NULL,
    total INTEGER NOT NULL CHECK (total > 0),
    PRIMARY KEY (space_id, layer, task_id),
    FOREIGN KEY (space_id, layer, task_id) REFERENCES tasks (space_id, layer, id)
        ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
) STRICT, WITHOUT ROWID;
