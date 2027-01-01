export const templateSchema = `
  CREATE TABLE local_templates(
    row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    template_id TEXT NOT NULL, version TEXT NOT NULL, title TEXT NOT NULL,
    target TEXT NOT NULL, content TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0,1)),
    created_at TEXT NOT NULL, created_by INTEGER NOT NULL REFERENCES users(id),
    UNIQUE(template_id,version)
  );
  CREATE UNIQUE INDEX active_template ON local_templates(template_id) WHERE active=1;
`;
