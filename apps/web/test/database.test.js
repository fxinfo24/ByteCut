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
