import test from 'node:test'
import assert from 'node:assert/strict'
import { integrationStatus } from '../lib/integrations.js'

test('PostgreSQL migration configuration does not imply PostgreSQL runtime', () => {
  const previousUrl = process.env.POSTGRES_URL
  process.env.POSTGRES_URL = 'postgresql://migration-only'

  try {
    const postgres = integrationStatus().postgres

    assert.equal(postgres.configured, false)
    assert.equal(postgres.migrationConfigured, true)
    assert.equal(postgres.runtime, 'sqlite')
    assert.deepEqual(postgres.capabilities, ['schema-migration-only'])
  } finally {
    if (previousUrl === undefined) delete process.env.POSTGRES_URL
    else process.env.POSTGRES_URL = previousUrl
  }
})
