import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'

const dataDirectory = process.env.BYTECUT_DATA_DIR
  ? path.resolve(process.env.BYTECUT_DATA_DIR)
  : path.resolve(process.cwd(), '.bytecut')

fs.mkdirSync(dataDirectory, { recursive: true, mode: 0o700 })
try { fs.chmodSync(dataDirectory, 0o700) } catch { /* best effort on shared volumes */ }

const databasePath = path.join(dataDirectory, 'bytecut.sqlite')
export const db = new DatabaseSync(databasePath)
try { fs.chmodSync(databasePath, 0o600) } catch { /* best effort */ }

function migrate(db) {
  const v = db.prepare('PRAGMA user_version').get().user_version || 0
  if (v < 1) {
    // F-16: add FK parity for model_runs (SQLite cannot ALTER constraints).
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS model_runs_new (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
        pipeline_run_id TEXT REFERENCES pipeline_runs(id) ON DELETE SET NULL,
        stage TEXT NOT NULL,
        model TEXT NOT NULL,
        fallback_model TEXT,
        usage_json TEXT NOT NULL DEFAULT '{}',
        cost_json TEXT NOT NULL DEFAULT '{}',
        latency_ms INTEGER NOT NULL,
        status TEXT NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO model_runs_new (id,project_id,pipeline_run_id,stage,model,fallback_model,usage_json,cost_json,latency_ms,status,error,created_at)
        SELECT id,
          CASE WHEN project_id IN (SELECT id FROM projects) THEN project_id ELSE NULL END,
          CASE WHEN pipeline_run_id IN (SELECT id FROM pipeline_runs) THEN pipeline_run_id ELSE NULL END,
          stage,model,fallback_model,usage_json,cost_json,latency_ms,status,error,created_at
        FROM model_runs;
      DROP TABLE model_runs;
      ALTER TABLE model_runs_new RENAME TO model_runs;
      CREATE INDEX IF NOT EXISTS idx_model_runs_project ON model_runs(project_id, created_at);
      PRAGMA user_version = 1;
      COMMIT;
    `)
  }
}

// Run schema first (creates tables if missing), then migrations.
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    niche TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    channel_profile_id TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (channel_profile_id) REFERENCES channel_profiles(id)
  );

  CREATE TABLE IF NOT EXISTS project_revisions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    content_json TEXT NOT NULL,
    source_hash TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT 'local',
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS assets (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    revision_id TEXT,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    file_path TEXT,
    content_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (revision_id) REFERENCES project_revisions(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    revision_id TEXT,
    author TEXT NOT NULL DEFAULT 'local',
    body TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (revision_id) REFERENCES project_revisions(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS approvals (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    status TEXT NOT NULL,
    reviewer TEXT NOT NULL DEFAULT 'local',
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS exports (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    revision_id TEXT,
    format TEXT NOT NULL,
    status TEXT NOT NULL,
    output_path TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (revision_id) REFERENCES project_revisions(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS channel_profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    brand_voice_json TEXT NOT NULL DEFAULT '{}',
    characters_json TEXT NOT NULL DEFAULT '[]',
    style_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS quality_reports (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    revision_id TEXT,
    stage TEXT NOT NULL,
    status TEXT NOT NULL,
    report_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (revision_id) REFERENCES project_revisions(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS pipeline_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    current_stage TEXT NOT NULL,
    status TEXT NOT NULL,
    stage_results_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS model_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    pipeline_run_id TEXT,
    stage TEXT NOT NULL,
    model TEXT NOT NULL,
    fallback_model TEXT,
    usage_json TEXT NOT NULL DEFAULT '{}',
    cost_json TEXT NOT NULL DEFAULT '{}',
    latency_ms INTEGER NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sources (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    claim_text TEXT NOT NULL,
    url TEXT,
    title TEXT,
    published_at TEXT,
    verified INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS blind_evaluations (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    candidate_a TEXT NOT NULL,
    candidate_b TEXT NOT NULL,
    choice TEXT,
    rationale TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS analytics_snapshots (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    external_video_id TEXT,
    metrics_json TEXT NOT NULL,
    captured_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS timelines (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    revision_id TEXT,
    name TEXT NOT NULL,
    timeline_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (revision_id) REFERENCES project_revisions(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS caption_exports (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    timeline_id TEXT,
    format TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (timeline_id) REFERENCES timelines(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_revisions_project ON project_revisions(project_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_comments_project ON comments(project_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_assets_project ON assets(project_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_model_runs_project ON model_runs(project_id, created_at);
`)

migrate(db)

