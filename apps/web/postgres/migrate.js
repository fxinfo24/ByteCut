import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'

const connectionString = process.env.POSTGRES_URL
if (!connectionString) {
  console.error('POSTGRES_URL is required.')
  process.exit(1)
}

const schemaPath = path.join(import.meta.dirname, 'schema.sql')
const schema = fs.readFileSync(schemaPath, 'utf8')
const client = new pg.Client({ connectionString })

await client.connect()
try {
  await client.query('BEGIN')
  await client.query(schema)
  await client.query('COMMIT')
  console.log('PostgreSQL schema migration completed.')
} catch (error) {
  await client.query('ROLLBACK')
  console.error('PostgreSQL schema migration failed:', error.message)
  process.exitCode = 1
} finally {
  await client.end()
}
