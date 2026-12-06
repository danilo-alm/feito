WITH filtered AS (
    SELECT t.id, t.title, t.description, (t.completed_at IS NOT NULL) AS completed
    FROM tasks AS t
    JOIN projects AS pr ON pr.space_id = t.space_id AND pr.layer = t.layer AND pr.id = t.project_id
    WHERE t.space_id = ?1 AND t.layer = ?2 AND pr.archived = 0
      AND ((?3 ->> '$.projectId') IS NULL OR t.project_id = (?3 ->> '$.projectId'))
      AND ((?3 ->> '$.labelId') IS NULL OR EXISTS(
          SELECT 1 FROM task_labels AS tl
          WHERE tl.space_id = t.space_id AND tl.layer = t.layer
            AND tl.task_id = t.id AND tl.label_id = (?3 ->> '$.labelId')
      ))
      AND ((?3 ->> '$.includeCompleted') = 1 OR t.completed_at IS NULL)
      AND ((?3 ->> '$.priority') IS NULL OR t.priority = (?3 ->> '$.priority'))
      AND (
          (?3 ->> '$.dateKind') IS NULL
          OR ((?3 ->> '$.dateKind') = 'today' AND t.due_date = (?3 ->> '$.today'))
          OR ((?3 ->> '$.dateKind') = 'overdue' AND t.completed_at IS NULL AND t.due_date IS NOT NULL AND t.due_date < (?3 ->> '$.today'))
          OR ((?3 ->> '$.dateKind') = 'none' AND t.due_date IS NULL)
          OR ((?3 ->> '$.dateKind') = 'range' AND t.due_date IS NOT NULL AND t.due_date >= (?3 ->> '$.dateFrom') AND t.due_date <= (?3 ->> '$.dateTo'))
      )
),
paged AS (
    SELECT id, title, description, completed FROM filtered
    WHERE (?3 ->> '$.hasText') = 1
    UNION ALL
    SELECT id, title, description, completed FROM (
        SELECT id, title, description, completed FROM filtered
        WHERE (?3 ->> '$.hasText') = 0
          AND (
              (?3 ->> '$.afterId') IS NULL
              OR completed > (?3 ->> '$.afterCompleted')
              OR (completed = (?3 ->> '$.afterCompleted') AND id > (?3 ->> '$.afterId'))
          )
        ORDER BY completed ASC, id ASC
        LIMIT coalesce(?3 ->> '$.limit', 51)
    )
)
SELECT json_object(
    'projectExists', CASE WHEN (?3 ->> '$.projectId') IS NULL THEN 1 ELSE EXISTS(
        SELECT 1 FROM projects WHERE space_id = ?1 AND layer = ?2 AND id = (?3 ->> '$.projectId')
    ) END,
    'labelExists', CASE WHEN (?3 ->> '$.labelId') IS NULL THEN 1 ELSE EXISTS(
        SELECT 1 FROM labels WHERE space_id = ?1 AND layer = ?2 AND id = (?3 ->> '$.labelId')
    ) END,
    'rows', json((
        SELECT json_group_array(json_array(id, title, description, completed))
        FROM paged
    ))
)
