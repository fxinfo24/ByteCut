import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('SQLite database initializes required tables', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bytecut-db-'))
  process.env.BYTECUT_DATA_DIR = directory
  const { db } = await import('../lib/database.js')

  const tables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
  ).all().map((row) => row.name)

  for (const table of [
    'projects',
    'project_revisions',
    'assets',
    'comments',
    'approvals',
    'exports',
    'channel_profiles',
    'quality_reports',
    'pipeline_runs',
    'model_runs',
    'sources',
    'blind_evaluations',
    'analytics_snapshots',
  ]) {
    assert.ok(tables.includes(table), `Missing table: ${table}`)
  }

  db.close()
  fs.rmSync(directory, { recursive: true, force: true })
})

test('F-16 migration: model_runs FK parity and user_version', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bytecut-mig-'))
  const dbPath = directory + '/bytecut.sqlite'
  // Create old-style DB (v0) with orphan model_run row
  const old = new DatabaseSync(dbPath)
  old.exec(`PRAGMA foreign_keys=OFF;
    CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT, niche TEXT DEFAULT '', notes TEXT DEFAULT '', channel_profile_id TEXT, status TEXT DEFAULT 'draft', created_at TEXT, updated_at TEXT);
    CREATE TABLE model_runs (id TEXT PRIMARY KEY, project_id TEXT, pipeline_run_id TEXT, stage TEXT, model TEXT, fallback_model TEXT, usage_json TEXT DEFAULT '{}', cost_json TEXT DEFAULT '{}', latency_ms INTEGER, status TEXT, error TEXT, created_at TEXT);
  `)
  old.prepare('INSERT INTO projects VALUES (?,?,?,?,?,?,?,?)').run('p1','T','','','', 'draft','2024-01-01T00:00:00Z','2024-01-01T00:00:00Z')
  old.prepare('INSERT INTO model_runs VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run('m1','p1',null,'script','x',null,'{}','{"totalUsd":0.5}',10,'success',null,new Date().toISOString())
  old.prepare('INSERT INTO model_runs VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run('m-orphan','missing-project',null,'script','x',null,'{}','{"totalUsd":9}',10,'success',null,new Date().toISOString())
  old.close()
  process.env.BYTECUT_DATA_DIR = directory
  const { db } = await import('../lib/database.js?mig=1')
  const v = db.prepare('PRAGMA user_version').get().user_version
  if (v !== 1) throw new Error(`expected user_version 1, got ${v}`)
  const rows = db.prepare('SELECT id, project_id FROM model_runs ORDER BY id').all()
  if (rows.find(r=>r.id==='m-orphan')?.project_id !== null) throw new Error('orphan project_id should be nulled')
  if (!rows.find(r=>r.id==='m1')?.project_id) throw new Error('valid project_id lost')
  const fks = db.prepare('PRAGMA foreign_key_list(model_runs)').all()
  if (!fks.some(f=>f.table==='projects')) throw new Error('missing FK to projects')
  if (!fks.some(f=>f.table==='pipeline_runs')) throw new Error('missing FK to pipeline_runs')
  db.close()
  fs.rmSync(directory, { recursive: true, force: true })
})
