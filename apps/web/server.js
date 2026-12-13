import dotenv from 'dotenv'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

dotenv.config({ path: fileURLToPath(new URL('.env', import.meta.url)) })

const hostedMode = process.env.BYTECUT_HOSTED === 'true'
const hostedPassword = process.env.BYTECUT_LOGIN_PASSWORD || ''
if (hostedMode && hostedPassword.length < 12) {
  throw new Error('BYTECUT_LOGIN_PASSWORD must contain at least 12 characters in hosted mode.')
}
const port = process.env.PORT === '0' ? 0 : Number(process.env.PORT || 8795)
const host = process.env.HOST || '127.0.0.1'
if (!hostedMode && !['127.0.0.1', 'localhost', '::1'].includes(host) &&
  process.env.BYTECUT_CONTAINER_BIND !== 'true') {
  throw new Error('ByteCut must bind to loopback outside its loopback-published Docker container.')
}

const [{ default: express }, { default: cors }] = await Promise.all([
  import('express'),
  import('cors'),
])
const [
  { db },
  { generateWithProvider },
  { PIPELINE_STAGES, stagePrompt, validatePipelineStage },
  { auditText },
  { integrationStatus },
  { clearSessionCookie, createLocalAuth, createSession, isSessionTokenValid, isValidSession, loadOrCreateAccessToken, readSessionToken, revokeSession, setSessionCookie },
  { DEFAULT_MAX_VIDEO_UPLOAD_BYTES, resolveAssetPath, resolveVideoAsset, videoExtension, videoMimeType },
  { normalizeMediaRequest, selectMediaProvider },
] = await Promise.all([
  import('./lib/database.js'),
  import('./lib/provider.js'),
  import('./lib/pipeline.js'),
  import('./lib/quality.js'),
  import('./lib/integrations.js'),
  import('./lib/local-auth.js'),
  import('./lib/youtube-assets.js'),
  import('./lib/media.js'),
])

const app = express()
const webOrigin = process.env.BYTECUT_WEB_ORIGIN || 'http://localhost:5173'
const dataDirectory = process.env.BYTECUT_DATA_DIR
  ? path.resolve(process.env.BYTECUT_DATA_DIR)
  : path.resolve(process.cwd(), '.bytecut')
const localAccessToken = loadOrCreateAccessToken(dataDirectory, process.env.BYTECUT_ACCESS_TOKEN)
const allowedOrigins = hostedMode
  ? [...new Set([webOrigin, process.env.RENDER_EXTERNAL_URL].filter(Boolean))].filter((origin) => /^https?:\/\//.test(origin))
  : webOrigin
const secureSessionCookie = hostedMode || process.env.BYTECUT_SECURE_COOKIE === 'true'
const maxYouTubeVideoBytes = Number(
  process.env.BYTECUT_YOUTUBE_MAX_UPLOAD_BYTES || DEFAULT_MAX_VIDEO_UPLOAD_BYTES
)
if (!Number.isSafeInteger(maxYouTubeVideoBytes) || maxYouTubeVideoBytes <= 0) {
  throw new Error('BYTECUT_YOUTUBE_MAX_UPLOAD_BYTES must be a positive safe integer.')
}
app.use(cors({ origin: allowedOrigins, credentials: true }))
app.use(express.json({ limit: '2mb' }))
app.use('/api', createLocalAuth({ token: localAccessToken, allowedOrigin: allowedOrigins, hosted: hostedMode }))

const openRouterKey = process.env.OPENROUTER_API_KEY
const openRouterBase = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'
// Optional base-URL overrides let tests point providers at a local fake server.
// Production defaults stay on the real provider hosts.
const elevenLabsBase = (process.env.ELEVENLABS_BASE_URL || 'https://api.elevenlabs.io/v1').replace(/\/+$/, '')
const googleOAuthBase = (process.env.GOOGLE_OAUTH_BASE_URL || 'https://oauth2.googleapis.com').replace(/\/+$/, '')
const youTubeUploadBase = (process.env.YOUTUBE_UPLOAD_BASE_URL || 'https://www.googleapis.com').replace(/\/+$/, '')

const now = () => new Date().toISOString()
const uuid = () => crypto.randomUUID()
const sourceHash = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const youtubeOAuthStates = new Map()
const youtubeRefreshTokenPath = path.join(dataDirectory, 'youtube-refresh-token')
const youtubeOAuthStateTtlMs = 10 * 60 * 1000
const maxYouTubeOAuthStates = 500
const catalogCache = { at: 0, data: null }
const OUTBOUND_TIMEOUT_MS = 30000
async function timedFetch(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || OUTBOUND_TIMEOUT_MS)
  try { return await fetch(url, { ...options, timeoutMs: undefined, signal: options.signal || controller.signal }) }
  finally { clearTimeout(timer) }
}

function parseDailyCap() {
  const raw = process.env.BYTECUT_DAILY_MAX_COST_USD
  if (raw === undefined || String(raw).trim() === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) throw Object.assign(new Error('BYTECUT_DAILY_MAX_COST_USD must be a non-negative number.'), { status: 503 })
  return n
}
function dailyCostUsd() {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const rows = db.prepare(`SELECT cost_json FROM model_runs WHERE created_at >= ? AND status = 'success'`).all(since)
  let total = 0
  for (const row of rows) {
    try { const c = JSON.parse(row.cost_json || '{}'); const v = Number(c.totalUsd ?? c.total_usd ?? 0); if (Number.isFinite(v) && v > 0) total += v } catch { /* ignore malformed row */ }
  }
  return total
}
function enforceDailyCap() {
  const cap = parseDailyCap()
  if (cap === null) return { cap: null, used: dailyCostUsd() }
  const used = dailyCostUsd()
  if (used >= cap) throw Object.assign(new Error(`Daily cost cap reached: $${used.toFixed(6)} used in last 24h (cap $${cap.toFixed(6)}).`), { status: 429 })
  return { cap, used }
}
async function fetchCatalog() {
  if (catalogCache.data && Date.now() - catalogCache.at < 5 * 60 * 1000) return catalogCache.data
  const response = await timedFetch(`${openRouterBase}/models`)
  if (!response.ok) throw new Error(`OpenRouter returned ${response.status}`)
  const payload = await response.json()
  catalogCache.data = payload.data || []; catalogCache.at = Date.now()
  return catalogCache.data
}
function revisionProse(revision) {
  let content = {}
  try { content = JSON.parse(revision.content_json || '{}') } catch { content = {} }
  if (Array.isArray(content.sections)) return content.sections.map((sec) => String(sec.body || '')).join('\n\n')
  if (typeof content.script === 'string') return content.script
  if (typeof content.text === 'string') return content.text
  if (typeof content.body === 'string') return content.body
  return ''
}
function requireOwnedProfile(profileId) {
  if (!profileId) return null
  const row = db.prepare('SELECT id FROM channel_profiles WHERE id = ?').get(profileId)
  if (!row) throw Object.assign(new Error('Channel profile not found.'), { status: 400 })
  return profileId
}

function readStoredYouTubeRefreshToken() {
  try {
    const token = fs.readFileSync(youtubeRefreshTokenPath, 'utf8').trim()
    if (!token) return null
    fs.chmodSync(youtubeRefreshTokenPath, 0o600)
    return token
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function persistYouTubeRefreshToken(token) {
  const temporaryPath = `${youtubeRefreshTokenPath}.${uuid()}.tmp`
  fs.writeFileSync(temporaryPath, `${token}\n`, { flag: 'wx', mode: 0o600 })
  fs.renameSync(temporaryPath, youtubeRefreshTokenPath)
  fs.chmodSync(youtubeRefreshTokenPath, 0o600)
}

let inMemoryYouTubeRefreshToken =
  readStoredYouTubeRefreshToken() || process.env.YOUTUBE_REFRESH_TOKEN

function inTransaction(operation) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function recordRevision(projectId, stage, content, timestamp) {
  const hash = sourceHash(content)
  const latest = db.prepare(`
    SELECT * FROM project_revisions
    WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1
  `).get(projectId)
  if (latest?.source_hash === hash) return latest

  const id = uuid()
  db.prepare(`
    INSERT INTO project_revisions
    (id, project_id, stage, content_json, source_hash, author, created_at)
    VALUES (?, ?, ?, ?, ?, 'local', ?)
  `).run(id, projectId, stage, JSON.stringify(content), hash, timestamp)
  db.prepare(`DELETE FROM project_revisions WHERE project_id = ? AND id NOT IN (
    SELECT id FROM project_revisions WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100
  )`).run(projectId, projectId)
  return db.prepare('SELECT * FROM project_revisions WHERE id = ?').get(id)
}

function jsonResult(row, jsonColumns = []) {
  if (!row) return null
  const result = { ...row }
  for (const column of jsonColumns) {
    if (result[column] !== undefined) {
      try {
        result[column] = JSON.parse(result[column])
      } catch {
        result[column] = null
      }
    }
  }
  return result
}

function redactError(error) {
  const msg = String(error?.message || '')
  return msg.replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]').replace(/[A-Za-z0-9_-]{32,}/g, '[redacted]')
}
function errorResponse(error, response) {
  const status = Number(error.status) || 500
  if (status >= 500) console.error('[ByteCut]', redactError(error))
  response.status(status).json({
    error: (status === 500 ? 'Internal server error.' : (error.message || 'Request failed.')),
    ...(error.failures ? { failures: error.failures } : {}),
  })
}

function requireText(value, name, maxLength = 100000) {
  if (typeof value !== 'string' || !value.trim()) {
    throw Object.assign(new Error(`${name} is required.`), { status: 400 })
  }
  if (value.length > maxLength) {
    throw Object.assign(new Error(`${name} exceeds ${maxLength} characters.`), { status: 400 })
  }
  return value.trim()
}

function requireProject(id) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
  if (!project) throw Object.assign(new Error('Project not found.'), { status: 404 })
  return project
}

function requireRevision(projectId, revisionId) {
  const revision = db.prepare(
    'SELECT * FROM project_revisions WHERE id = ? AND project_id = ?'
  ).get(revisionId, projectId)
  if (!revision) throw Object.assign(new Error('Revision does not belong to this project.'), { status: 400 })
  return revision
}

function requireFreshQualityApproval(projectId, revisionId) {
  const revision = requireRevision(projectId, revisionId)
  const latestRevision = db.prepare(`
    SELECT * FROM project_revisions
    WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1
  `).get(projectId)
  if (!latestRevision || latestRevision.id !== revision.id) {
    throw Object.assign(new Error('Export the latest saved revision only.'), { status: 409 })
  }
  const report = db.prepare(`
    SELECT * FROM quality_reports
    WHERE project_id = ? AND revision_id = ?
    ORDER BY created_at DESC, rowid DESC LIMIT 1
  `).get(projectId, revisionId)
  if (!report || ['blocked_pending_sources', 'insufficient_content'].includes(report.status)) {
    throw Object.assign(new Error('Run and resolve the quality audit for this revision before export.'), { status: 409 })
  }
  const approval = db.prepare(`
    SELECT id, status, created_at FROM approvals
    WHERE project_id = ? AND stage = 'quality_audit' AND status = 'approved'
      AND created_at >= ?
    ORDER BY created_at DESC, rowid DESC LIMIT 1
  `).get(projectId, report.created_at)
  const latestDecision = db.prepare(`
    SELECT id, status, created_at FROM approvals
    WHERE project_id = ? AND stage = 'quality_audit'
    ORDER BY created_at DESC, rowid DESC LIMIT 1
  `).get(projectId)
  if (!approval || latestDecision?.id !== approval.id) {
    throw Object.assign(new Error('A human quality-audit approval is required for this revision.'), { status: 409 })
  }
  return revision
}

function projectPayload(id) {
  const project = requireProject(id)
  return {
    ...jsonResult(project),
    revisions: db.prepare(
      'SELECT * FROM project_revisions WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100'
    ).all(id).map((row) => jsonResult(row, ['content_json'])),
    assets: db.prepare(
      'SELECT * FROM assets WHERE project_id = ? ORDER BY created_at DESC'
    ).all(id).map((row) => jsonResult(row, ['content_json'])),
    comments: db.prepare(
      'SELECT * FROM comments WHERE project_id = ? ORDER BY created_at DESC'
    ).all(id),
    approvals: db.prepare(
      'SELECT * FROM approvals WHERE project_id = ? ORDER BY created_at DESC'
    ).all(id),
    exports: db.prepare(
      'SELECT * FROM exports WHERE project_id = ? ORDER BY created_at DESC'
    ).all(id).map((row) => jsonResult(row, ['metadata_json'])),
    sources: db.prepare(
      'SELECT * FROM sources WHERE project_id = ? ORDER BY created_at DESC'
    ).all(id),
    qualityReports: db.prepare(
      'SELECT * FROM quality_reports WHERE project_id = ? ORDER BY created_at DESC'
    ).all(id).map((row) => jsonResult(row, ['report_json'])),
    blindEvaluations: db.prepare(
      'SELECT * FROM blind_evaluations WHERE project_id = ? ORDER BY created_at DESC'
    ).all(id),
    pipelineRuns: db.prepare(
      'SELECT * FROM pipeline_runs WHERE project_id = ? ORDER BY created_at DESC'
    ).all(id).map((row) => jsonResult(row, ['stage_results_json'])),
    timelines: db.prepare(
      'SELECT * FROM timelines WHERE project_id = ? ORDER BY updated_at DESC'
    ).all(id).map((row) => jsonResult(row, ['timeline_json'])),
    captionExports: db.prepare(
      'SELECT * FROM caption_exports WHERE project_id = ? ORDER BY created_at DESC'
    ).all(id),
  }

}

const assetsDirectory = () => {
  const assets = path.join(dataDirectory, 'assets')
  fs.mkdirSync(assets, { recursive: true })
  return assets
}

app.get('/api/session', (request, response) => {
  response.json({ authenticated: isValidSession(readSessionToken(request.get('cookie'))), hosted: hostedMode })
})

app.post('/api/session', (request, response) => {
  const passwordOk = hostedMode
    ? isSessionTokenValid(request.body?.password, hostedPassword)
    : isSessionTokenValid(request.body?.token, localAccessToken)
  if (!passwordOk) {
    response.status(401).json({ error: hostedMode ? 'Password is incorrect.' : 'Access token is incorrect.' })
    return
  }
  setSessionCookie(response, createSession(), secureSessionCookie)
  response.json({ authenticated: true, hosted: hostedMode })
})

app.delete('/api/session', (request, response) => {
  revokeSession(readSessionToken(request.get('cookie')))
  clearSessionCookie(response, secureSessionCookie)
  response.status(204).end()
})

app.get('/api/status', (_request, response) => {
  const integrations = integrationStatus()
  integrations.youtube.configured = Boolean(
    process.env.YOUTUBE_CLIENT_ID &&
    process.env.YOUTUBE_CLIENT_SECRET &&
    inMemoryYouTubeRefreshToken
  )
  response.json({
    provider: 'openrouter',
    hosted: hostedMode,
    configured: Boolean(openRouterKey),
    baseUrl: openRouterBase,
    integrations,
    pipelineStages: PIPELINE_STAGES,
  })
})

app.get('/api/models', async (request, response) => {
  if (!openRouterKey) {
    response.status(503).json({ error: 'OPENROUTER_API_KEY is not configured.' })
    return
  }

  try {
    const data = await fetchCatalog()
    const payload = { data }
    const freeOnly = request.query.free === 'true'
    const models = (payload.data || [])
      .filter((model) => model.architecture?.output_modalities?.includes('text'))
      .filter((model) => !freeOnly || (
        Number(model.pricing?.prompt || 0) === 0 &&
        Number(model.pricing?.completion || 0) === 0
      ))
      .map((model) => ({
        id: model.id,
        name: model.name,
        contextLength: model.context_length,
        pricing: model.pricing,
        free:
          Number(model.pricing?.prompt || 0) === 0 &&
          Number(model.pricing?.completion || 0) === 0,
      }))
      .sort((left, right) => Number(right.free) - Number(left.free))
    response.json({ models })
  } catch (error) {
    errorResponse(error.status ? error : Object.assign(error, { status: 502 }), response)
  }
})

app.get('/api/projects', (request, response) => {
  const limit = Math.min(Math.max(Number(request.query.limit) || 50, 1), 200)
  const offset = Math.max(Number(request.query.offset) || 0, 0)
  const total = db.prepare('SELECT COUNT(*) AS n FROM projects').get().n
  const projects = db.prepare(
    'SELECT * FROM projects ORDER BY updated_at DESC LIMIT ? OFFSET ?'
  ).all(limit, offset).map((row) => jsonResult(row))
  response.json({ projects, total, limit, offset })
})

app.post('/api/projects', (request, response) => {
  try {
    const title = requireText(request.body?.title, 'title', 300)
    const niche = typeof request.body?.niche === 'string' ? request.body.niche.slice(0, 300) : ''
    const notes = typeof request.body?.notes === 'string' ? request.body.notes.slice(0, 100000) : ''
    const timestamp = now()
    const id = uuid()
    const content = request.body?.content &&
      typeof request.body.content === 'object' &&
      !Array.isArray(request.body.content)
      ? request.body.content
      : { title, niche, notes }
    inTransaction(() => {
      db.prepare(`
        INSERT INTO projects (id, title, niche, notes, channel_profile_id, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)
      `).run(id, title, niche, notes, requireOwnedProfile(request.body?.channelProfileId || null), timestamp, timestamp)
      recordRevision(id, request.body?.stage || 'autosave', content, timestamp)
    })
    response.status(201).json(projectPayload(id))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.get('/api/projects/:id', (request, response) => {
  try {
    response.json(projectPayload(request.params.id))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.put('/api/projects/:id', (request, response) => {
  try {
    requireProject(request.params.id)
    const title = requireText(request.body?.title, 'title', 300)
    const niche = typeof request.body?.niche === 'string' ? request.body.niche.slice(0, 300) : ''
    const notes = typeof request.body?.notes === 'string' ? request.body.notes.slice(0, 100000) : ''
    const timestamp = now()
    const stage = requireText(request.body?.stage || 'autosave', 'stage', 100)
    const content = request.body?.content &&
      typeof request.body.content === 'object' &&
      !Array.isArray(request.body.content)
      ? request.body.content
      : { title, niche, notes }
    const existingProject = requireProject(request.params.id)
    const profileId = Object.prototype.hasOwnProperty.call(request.body || {}, 'channelProfileId')
      ? requireOwnedProfile(request.body.channelProfileId || null)
      : existingProject.channel_profile_id
    inTransaction(() => {
      db.prepare(`
        UPDATE projects
        SET title = ?, niche = ?, notes = ?, channel_profile_id = ?, updated_at = ?
        WHERE id = ?
      `).run(title, niche, notes, profileId, timestamp, request.params.id)
      recordRevision(request.params.id, stage, content, timestamp)
    })
    response.json(projectPayload(request.params.id))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.delete('/api/projects/:id', (request, response) => {
  try {
    requireProject(request.params.id)
    inTransaction(() => {
      db.prepare('DELETE FROM project_revisions WHERE project_id = ?').run(request.params.id)
      db.prepare('DELETE FROM projects WHERE id = ?').run(request.params.id)
    })
    response.status(204).end()
  } catch (error) { errorResponse(error, response) }
})

app.post('/api/projects/:id/revisions', (request, response) => {
  try {
    requireProject(request.params.id)
    const stage = requireText(request.body?.stage, 'stage', 100)
    if (!request.body?.content || typeof request.body.content !== 'object') {
      throw Object.assign(new Error('content must be an object.'), { status: 400 })
    }
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO project_revisions
      (id, project_id, stage, content_json, source_hash, author, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      request.params.id,
      stage,
      JSON.stringify(request.body.content),
      sourceHash(request.body.content),
      'local',
      timestamp
    )
    response.status(201).json(jsonResult(
      db.prepare('SELECT * FROM project_revisions WHERE id = ?').get(id),
      ['content_json']
    ))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/assets', (request, response) => {
  try {
    requireProject(request.params.id)
    const kind = requireText(request.body?.kind, 'kind', 100)
    const name = requireText(request.body?.name, 'name', 300)
    const revisionId = request.body?.revisionId
      ? requireText(request.body.revisionId, 'revisionId', 100)
      : null
    if (revisionId) requireRevision(request.params.id, revisionId)
    const filePath = typeof request.body.filePath === 'string' && request.body.filePath
      ? resolveAssetPath(request.body.filePath, assetsDirectory()).path
      : null
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO assets
      (id, project_id, revision_id, kind, name, file_path, content_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      request.params.id,
      revisionId,
      kind,
      name,
      filePath,
      JSON.stringify(request.body.content || {}),
      timestamp
    )
    response.status(201).json(jsonResult(
      db.prepare('SELECT * FROM assets WHERE id = ?').get(id),
      ['content_json']
    ))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/assets/videos', async (request, response) => {
  let filePath = null
  try {
    requireProject(request.params.id)
    const mimeType = videoMimeType((request.get('content-type') || '').split(';', 1)[0].trim())
    if (!mimeType) {
      throw Object.assign(new Error('Video upload must use MP4, MOV, M4V, or WebM content type.'), { status: 415 })
    }
    const contentLength = request.get('content-length')
    if (contentLength !== undefined && (!/^\d+$/.test(contentLength) || Number(contentLength) > maxYouTubeVideoBytes)) {
      throw Object.assign(new Error('Video upload exceeds the configured size limit.'), { status: 413 })
    }
    const extension = videoExtension(mimeType)
    const filename = `video-${uuid()}${extension}`
    filePath = path.join(assetsDirectory(), filename)
    let size = 0
    const sizeGuard = new Transform({
      transform(chunk, _encoding, callback) {
        size += chunk.length
        if (size > maxYouTubeVideoBytes) {
          callback(Object.assign(new Error('Video upload exceeds the configured size limit.'), { status: 413 }))
          return
        }
        callback(null, chunk)
      },
    })
    await pipeline(
      request,
      sizeGuard,
      fs.createWriteStream(filePath, { flags: 'wx', mode: 0o600 })
    )
    if (size === 0) {
      throw Object.assign(new Error('Video upload cannot be empty.'), { status: 400 })
    }

    const revisionId = request.query.revisionId
      ? requireText(request.query.revisionId, 'revisionId', 100)
      : null
    if (revisionId && !db.prepare(
      'SELECT id FROM project_revisions WHERE id = ? AND project_id = ?'
    ).get(revisionId, request.params.id)) {
      throw Object.assign(new Error('Revision does not belong to this project.'), { status: 400 })
    }
    const id = uuid()
    const timestamp = now()
    db.prepare(`
      INSERT INTO assets
      (id, project_id, revision_id, kind, name, file_path, content_json, created_at)
      VALUES (?, ?, ?, 'video', ?, ?, ?, ?)
    `).run(
      id,
      request.params.id,
      revisionId,
      filename,
      filePath,
      JSON.stringify({ mimeType, size }),
      timestamp
    )
    response.status(201).json(jsonResult(
      db.prepare('SELECT * FROM assets WHERE id = ?').get(id),
      ['content_json']
    ))
  } catch (error) {
    if (filePath) fs.rmSync(filePath, { force: true })
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/comments', (request, response) => {
  try {
    requireProject(request.params.id)
    const body = requireText(request.body?.body, 'body', 5000)
    if (request.body.revisionId) requireRevision(request.params.id, requireText(request.body.revisionId, 'revisionId', 100))
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO comments
      (id, project_id, revision_id, author, body, resolved, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      request.params.id,
      request.body.revisionId || null,
      'local',
      body,
      timestamp
    )
    response.status(201).json(db.prepare('SELECT * FROM comments WHERE id = ?').get(id))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.patch('/api/comments/:id', (request, response) => {
  try {
    const comment = db.prepare('SELECT * FROM comments WHERE id = ?').get(request.params.id)
    if (!comment) throw Object.assign(new Error('Comment not found.'), { status: 404 })
    db.prepare('UPDATE comments SET resolved = ? WHERE id = ?').run(
      request.body.resolved ? 1 : 0,
      request.params.id
    )
    response.json(db.prepare('SELECT * FROM comments WHERE id = ?').get(request.params.id))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/approvals', (request, response) => {
  try {
    requireProject(request.params.id)
    const stage = requireText(request.body?.stage, 'stage', 100)
    const status = requireText(request.body?.status, 'status', 100)
    if (!PIPELINE_STAGES.some((item) => item.id === stage)) {
      throw Object.assign(new Error('Unknown approval stage.'), { status: 400 })
    }
    if (!['approved', 'rejected', 'changes_requested', 'pending'].includes(status)) {
      throw Object.assign(new Error('Invalid approval status.'), { status: 400 })
    }
    if (status === 'approved' && stage === 'quality_audit') {
      const latestRevision = db.prepare(
        'SELECT * FROM project_revisions WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1'
      ).get(request.params.id)
      if (!latestRevision) {
        throw Object.assign(new Error('Save a project revision before approving its quality audit.'), { status: 409 })
      }
      const report = db.prepare(`
        SELECT * FROM quality_reports
        WHERE project_id = ? AND revision_id = ?
        ORDER BY created_at DESC, rowid DESC LIMIT 1
      `).get(request.params.id, latestRevision.id)
      if (!report || ['blocked_pending_sources', 'insufficient_content'].includes(report.status)) {
        throw Object.assign(new Error('A current, unblocked quality report is required for approval.'), { status: 409 })
      }
    } else if (status === 'approved') {
      const completedRun = db.prepare(`
        SELECT id FROM pipeline_runs
        WHERE project_id = ? AND current_stage = ? AND status = 'succeeded'
        ORDER BY created_at DESC, rowid DESC LIMIT 1
      `).get(request.params.id, stage)
      if (!completedRun) {
        throw Object.assign(new Error('Complete and validate this pipeline stage before approving it.'), { status: 409 })
      }
    }
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO approvals
      (id, project_id, stage, status, reviewer, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      request.params.id,
      stage,
      status,
      'local',
      request.body.reason || '',
      timestamp
    )
    response.status(201).json(db.prepare('SELECT * FROM approvals WHERE id = ?').get(id))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/exports', (request, response) => {
  try {
    requireProject(request.params.id)
    if (Object.hasOwn(request.body || {}, 'outputPath')) {
      throw Object.assign(new Error('Caller-supplied output paths are not accepted.'), { status: 400 })
    }
    const format = requireText(request.body?.format, 'format', 20)
    if (!['zip', 'markdown', 'json'].includes(format)) {
      throw Object.assign(new Error('Export format must be zip, markdown, or json.'), { status: 400 })
    }
    const revisionId = requireText(request.body?.revisionId, 'revisionId', 100)
    requireFreshQualityApproval(request.params.id, revisionId)
    const metadata = request.body?.metadata
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
      throw Object.assign(new Error('Export metadata must be a JSON object.'), { status: 400 })
    }
    const artifactName = requireText(metadata.artifactName, 'metadata.artifactName', 300)
    const artifactBytes = Number(metadata.artifactBytes)
    if (!Number.isSafeInteger(artifactBytes) || artifactBytes <= 0) {
      throw Object.assign(new Error('metadata.artifactBytes must be a positive safe integer.'), { status: 400 })
    }
    if (!Array.isArray(metadata.files) || metadata.files.length === 0 || metadata.files.length > 50 ||
      metadata.files.some((file) =>
        typeof file !== 'string' ||
        !file.trim() ||
        file.length > 300 ||
        file.split(/[\\/]/).includes('..') ||
        path.isAbsolute(file)
      )) {
      throw Object.assign(new Error('metadata.files must contain 1-50 non-empty filenames.'), { status: 400 })
    }
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO exports
      (id, project_id, revision_id, format, status, output_path, metadata_json, created_at)
      VALUES (?, ?, ?, ?, 'recorded', ?, ?, ?)
    `).run(
      id,
      request.params.id,
      revisionId,
      format,
      null,
      JSON.stringify({
        artifactName,
        artifactBytes,
        files: metadata.files,
        topic: typeof metadata.topic === 'string' ? metadata.topic.slice(0, 300) : '',
        niche: typeof metadata.niche === 'string' ? metadata.niche.slice(0, 300) : '',
        delivery: 'browser-generated',
        durableArtifactStored: false,
      }),
      timestamp
    )
    response.status(201).json(jsonResult(
      db.prepare('SELECT * FROM exports WHERE id = ?').get(id),
      ['metadata_json']
    ))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.get('/api/channel-profiles', (_request, response) => {
  const profiles = db.prepare(
    'SELECT * FROM channel_profiles ORDER BY updated_at DESC'
  ).all().map((row) => jsonResult(row, ['brand_voice_json', 'characters_json', 'style_json']))
  response.json({ profiles })
})

app.post('/api/channel-profiles', (request, response) => {
  try {
    const name = requireText(request.body?.name, 'name', 300)
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO channel_profiles
      (id, name, brand_voice_json, characters_json, style_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      name,
      JSON.stringify(request.body.brandVoice || {}),
      JSON.stringify(request.body.characters || []),
      JSON.stringify(request.body.style || {}),
      timestamp,
      timestamp
    )
    response.status(201).json(jsonResult(
      db.prepare('SELECT * FROM channel_profiles WHERE id = ?').get(id),
      ['brand_voice_json', 'characters_json', 'style_json']
    ))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.put('/api/channel-profiles/:id', (request, response) => {
  try {
    const profile = db.prepare('SELECT * FROM channel_profiles WHERE id = ?').get(request.params.id)
    if (!profile) throw Object.assign(new Error('Channel profile not found.'), { status: 404 })
    const name = requireText(request.body?.name || profile.name, 'name', 300)
    const timestamp = now()
    db.prepare(`
      UPDATE channel_profiles
      SET name = ?, brand_voice_json = ?, characters_json = ?, style_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      name,
      JSON.stringify(request.body.brandVoice || jsonResult(profile, ['brand_voice_json']).brand_voice_json || {}),
      JSON.stringify(request.body.characters || jsonResult(profile, ['characters_json']).characters_json || []),
      JSON.stringify(request.body.style || jsonResult(profile, ['style_json']).style_json || {}),
      timestamp,
      request.params.id
    )
    response.json(jsonResult(
      db.prepare('SELECT * FROM channel_profiles WHERE id = ?').get(request.params.id),
      ['brand_voice_json', 'characters_json', 'style_json']
    ))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.delete('/api/channel-profiles/:id', (request, response) => {
  try {
    const profile = db.prepare('SELECT * FROM channel_profiles WHERE id = ?').get(request.params.id)
    if (!profile) throw Object.assign(new Error('Channel profile not found.'), { status: 404 })
    inTransaction(() => {
      // projects.channel_profile_id has no ON DELETE action; clear it first.
      db.prepare('UPDATE projects SET channel_profile_id = NULL WHERE channel_profile_id = ?').run(request.params.id)
      db.prepare('DELETE FROM channel_profiles WHERE id = ?').run(request.params.id)
    })
    response.status(204).end()
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/timelines', (request, response) => {
  try {
    requireProject(request.params.id)
    if (request.body.revisionId) requireRevision(request.params.id, requireText(request.body.revisionId, 'revisionId', 100))
    const name = requireText(request.body?.name || 'Main timeline', 'name', 300)
    if (!Array.isArray(request.body?.tracks)) {
      throw Object.assign(new Error('tracks must be an array.'), { status: 400 })
    }
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO timelines
      (id, project_id, revision_id, name, timeline_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      request.params.id,
      request.body.revisionId || null,
      name,
      JSON.stringify({ tracks: request.body.tracks, durationSeconds: request.body.durationSeconds || 0 }),
      timestamp,
      timestamp
    )
    response.status(201).json(jsonResult(
      db.prepare('SELECT * FROM timelines WHERE id = ?').get(id),
      ['timeline_json']
    ))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.put('/api/timelines/:id', (request, response) => {
  try {
    const timeline = db.prepare('SELECT * FROM timelines WHERE id = ?').get(request.params.id)
    if (!timeline) throw Object.assign(new Error('Timeline not found.'), { status: 404 })
    if (!Array.isArray(request.body?.tracks)) {
      throw Object.assign(new Error('tracks must be an array.'), { status: 400 })
    }
    const timestamp = now()
    db.prepare(`
      UPDATE timelines
      SET name = ?, timeline_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      request.body.name || timeline.name,
      JSON.stringify({ tracks: request.body.tracks, durationSeconds: request.body.durationSeconds || 0 }),
      timestamp,
      request.params.id
    )
    response.json(jsonResult(
      db.prepare('SELECT * FROM timelines WHERE id = ?').get(request.params.id),
      ['timeline_json']
    ))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.delete('/api/timelines/:id', (request, response) => {
  try {
    const timeline = db.prepare('SELECT * FROM timelines WHERE id = ?').get(request.params.id)
    if (!timeline) throw Object.assign(new Error('Timeline not found.'), { status: 404 })
    db.prepare('DELETE FROM timelines WHERE id = ?').run(request.params.id)
    response.status(204).end()
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/captions', (request, response) => {
  try {
    requireProject(request.params.id)
    const format = requireText(request.body?.format, 'format', 10).toLowerCase()
    if (!['srt', 'vtt'].includes(format)) {
      throw Object.assign(new Error('format must be srt or vtt.'), { status: 400 })
    }
    if (!Array.isArray(request.body?.cues)) {
      throw Object.assign(new Error('cues must be an array.'), { status: 400 })
    }

    if (request.body.timelineId) {
      const tl = db.prepare('SELECT id FROM timelines WHERE id = ? AND project_id = ?').get(request.body.timelineId, request.params.id)
      if (!tl) throw Object.assign(new Error('Timeline does not belong to this project.'), { status: 400 })
    }
    const formatTime = (seconds, outputFormat) => {
      let total = Math.max(0, Math.round((Number(seconds) || 0) * 1000))
      const hours = Math.floor(total / 3600000); total -= hours*3600000
      const minutes = Math.floor(total/60000); total -= minutes*60000
      const secs = Math.floor(total/1000); const millis = total - secs*1000
      const separator = outputFormat === 'srt' ? ',' : '.'
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}${separator}${String(millis).padStart(3, '0')}`
    }
    let content = format === 'vtt' ? 'WEBVTT\n\n' : ''
    let cueNumber = 0
    request.body.cues.forEach((cue) => {
      const text = typeof cue.text === 'string' ? cue.text.trim() : ''
      if (!text) return
      cueNumber += 1
      content += `${format === 'srt' ? `${cueNumber}\n` : ''}${formatTime(cue.start, format)} --> ${formatTime(cue.end, format)}\n${text}\n\n`
    })

    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO caption_exports
      (id, project_id, timeline_id, format, content, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      id,
      request.params.id,
      request.body.timelineId || null,
      format,
      content,
      timestamp
    )
    response.status(201).json({
      id,
      projectId: request.params.id,
      format,
      content,
      createdAt: timestamp,
    })
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/sources', (request, response) => {
  try {
    requireProject(request.params.id)
    const claimText = requireText(request.body?.claimText, 'claimText', 1000)
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO sources
      (id, project_id, claim_text, url, title, published_at, verified, status, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      request.params.id,
      claimText,
      request.body.url || null,
      request.body.title || null,
      request.body.publishedAt || null,
      request.body.verified ? 1 : 0,
      request.body.status || 'pending',
      request.body.notes || '',
      timestamp
    )
    response.status(201).json(db.prepare('SELECT * FROM sources WHERE id = ?').get(id))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/quality', (request, response) => {
  try {
    requireProject(request.params.id)
    const stage = requireText(request.body?.stage, 'stage', 100)
    const revisionId = requireText(request.body?.revisionId, 'revisionId', 100)
    const revision = requireRevision(request.params.id, revisionId)
    const text = revisionProse(revision)
    const sources = db.prepare('SELECT * FROM sources WHERE project_id = ?').all(request.params.id)
    const report = auditText(text, sources, { proseOnly: true })
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO quality_reports
      (id, project_id, revision_id, stage, status, report_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, request.params.id, revisionId, stage, report.status, JSON.stringify(report), timestamp)
    response.status(201).json(jsonResult(
      db.prepare('SELECT * FROM quality_reports WHERE id = ?').get(id),
      ['report_json']
    ))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/pipeline', (request, response) => {
  try {
    requireProject(request.params.id)
    const stage = requireText(request.body?.stage, 'stage', 100)
    if (!PIPELINE_STAGES.some((item) => item.id === stage)) {
      throw Object.assign(new Error('Unknown pipeline stage.'), { status: 400 })
    }
    const payload = request.body?.payload
    const validation = validatePipelineStage(stage, payload)
    if (!validation.valid) {
      throw Object.assign(new Error(`Stage validation failed: ${validation.errors.join(' ')}`), { status: 422 })
    }
    const stageIndex = PIPELINE_STAGES.findIndex((item) => item.id === stage)
    const previousRequiredStage = PIPELINE_STAGES
      .slice(0, stageIndex)
      .filter((item) => item.required)
      .at(-1)
    if (previousRequiredStage) {
      const approval = db.prepare(`
        SELECT id, status, created_at FROM approvals
        WHERE project_id = ? AND stage = ? AND status = 'approved'
        ORDER BY created_at DESC, rowid DESC LIMIT 1
      `).get(request.params.id, previousRequiredStage.id)
      const previousRun = db.prepare(`
        SELECT id, created_at FROM pipeline_runs
        WHERE project_id = ? AND current_stage = ? AND status = 'succeeded'
        ORDER BY created_at DESC, rowid DESC LIMIT 1
      `).get(request.params.id, previousRequiredStage.id)
      const latestApproval = db.prepare(`
        SELECT id, status, created_at FROM approvals
        WHERE project_id = ? AND stage = ?
        ORDER BY created_at DESC, rowid DESC LIMIT 1
      `).get(request.params.id, previousRequiredStage.id)
      if (!approval || !previousRun || latestApproval?.id !== approval.id ||
        Date.parse(approval.created_at) < Date.parse(previousRun.created_at)) {
        throw Object.assign(new Error(`Approve the ${previousRequiredStage.label} stage before continuing.`), { status: 409 })
      }
    }
    if (stage === 'export') {
      requireFreshQualityApproval(request.params.id, payload.revisionId)
      const asset = db.prepare(
        'SELECT id FROM assets WHERE id = ? AND project_id = ?'
      ).get(payload.artifactId, request.params.id)
      if (!asset) {
        throw Object.assign(new Error('Export artifact must be a project-owned asset.'), { status: 400 })
      }
    }
    const timestamp = now()
    const runId = uuid()
    db.prepare(`
      INSERT INTO pipeline_runs
      (id, project_id, current_stage, status, stage_results_json, created_at, updated_at)
      VALUES (?, ?, ?, 'succeeded', ?, ?, ?)
    `).run(runId, request.params.id, stage, JSON.stringify({ [stage]: payload }), timestamp, timestamp)
    response.status(201).json({
      id: runId,
      stage,
      prompt: stagePrompt(stage, {
        title: request.body.title || '',
        niche: request.body.niche || '',
        notes: request.body.notes || '',
      }),
      validation,
    })
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/blind-evaluations', (request, response) => {
  try {
    requireProject(request.params.id)
    const stage = requireText(request.body?.stage, 'stage', 100)
    const candidateA = requireText(request.body?.candidateA, 'candidateA', 100000)
    const candidateB = requireText(request.body?.candidateB, 'candidateB', 100000)
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO blind_evaluations
      (id, project_id, stage, candidate_a, candidate_b, choice, rationale, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      request.params.id,
      stage,
      candidateA,
      candidateB,
      request.body.choice || null,
      request.body.rationale || '',
      timestamp
    )
    response.status(201).json(db.prepare('SELECT * FROM blind_evaluations WHERE id = ?').get(id))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/projects/:id/analytics', (request, response) => {
  try {
    requireProject(request.params.id)
    if (!request.body?.metrics || typeof request.body.metrics !== 'object') {
      throw Object.assign(new Error('metrics must be an object.'), { status: 400 })
    }
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO analytics_snapshots
      (id, project_id, external_video_id, metrics_json, captured_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      id,
      request.params.id,
      request.body.externalVideoId || null,
      JSON.stringify(request.body.metrics),
      timestamp
    )
    response.status(201).json(jsonResult(
      db.prepare('SELECT * FROM analytics_snapshots WHERE id = ?').get(id),
      ['metrics_json']
    ))
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/tts/elevenlabs', async (request, response) => {
  try {
    const apiKey = process.env.ELEVENLABS_API_KEY
    const voiceId = requireText(request.body?.voiceId, 'voiceId', 200)
    const text = requireText(request.body?.text, 'text', 100000)
    if (!apiKey) throw Object.assign(new Error('ELEVENLABS_API_KEY is not configured.'), { status: 503 })
    if (request.body.projectId) { requireProject(request.body.projectId); if (request.body.revisionId) requireRevision(request.body.projectId, requireText(request.body.revisionId, 'revisionId', 100)) }
    enforceDailyCap()

    const upstream = await timedFetch(
      `${elevenLabsBase}/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: request.body.modelId || 'eleven_turbo_v2_5',
        }),
      }
    )
    if (!upstream.ok) {
      const detail = await upstream.text()
      throw Object.assign(new Error(`ElevenLabs returned ${upstream.status}: ${detail.slice(0, 500)}`), { status: upstream.status })
    }

    const filename = `tts-${uuid()}.mp3`
    const filePath = path.join(assetsDirectory(), filename)
    if (upstream.body) {
      const { Readable } = await import('node:stream')
      await pipeline(Readable.fromWeb(upstream.body), fs.createWriteStream(filePath, { flags: 'wx', mode: 0o600 }))
    } else {
      fs.writeFileSync(filePath, Buffer.from(await upstream.arrayBuffer()), { mode: 0o600 })
    }
    if (request.body.projectId) {
      const timestamp = now()
      db.prepare(`
        INSERT INTO assets
        (id, project_id, revision_id, kind, name, file_path, content_json, created_at)
        VALUES (?, ?, ?, 'audio', ?, ?, ?, ?)
      `).run(
        uuid(),
        request.body.projectId,
        request.body.revisionId || null,
        filename,
        filePath,
        JSON.stringify({ provider: 'elevenlabs', voiceId, modelId: request.body.modelId || 'eleven_turbo_v2_5' }),
        timestamp
      )
    }
    response.status(201).json({ provider: 'elevenlabs', filePath, filename, voiceId })
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/tts/local', async (request, response) => {
  try {
    const command = process.env.BYTECUT_LOCAL_TTS_COMMAND
    if (!command) throw Object.assign(new Error('BYTECUT_LOCAL_TTS_COMMAND is not configured.'), { status: 503 })
    const text = requireText(request.body?.text, 'text', 100000)
    if (request.body.projectId) requireProject(request.body.projectId)

    if (request.body.projectId && request.body.revisionId) requireRevision(request.body.projectId, requireText(request.body.revisionId, 'revisionId', 100))
    enforceDailyCap()
    const filename = `tts-${uuid()}.wav`
    const filePath = path.join(assetsDirectory(), filename)
    let args = []
    if (typeof process.env.BYTECUT_LOCAL_TTS_ARGS === 'string') {
      try {
        const parsed = JSON.parse(process.env.BYTECUT_LOCAL_TTS_ARGS)
        args = Array.isArray(parsed) ? parsed : []
      } catch {
        args = process.env.BYTECUT_LOCAL_TTS_ARGS.split(' ').filter(Boolean)
      }
    }
    const literal = (arg) => String(arg).split('{text}').join(text).split('{output}').join(filePath)
    args = args.map(literal)
    const hasTextSlot = args.some((arg) => arg === text)
    if (!hasTextSlot) args.push('--', text)
    else {
      const idx = args.findIndex((arg) => arg.includes(text))
      if (!args.slice(0, idx).includes('--') && text.startsWith('-')) args.splice(idx, 0, '--')
    }
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk) => { if (stderr.length < 8192) stderr += chunk.toString() })
    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.kill('SIGKILL') }, 120000)
      child.on('error', (err) => { clearTimeout(timer); reject(err) })
      child.on('close', (code) => { clearTimeout(timer); resolve(code ?? 1) })
    }).catch((err) => { if (filePath) fs.rmSync(filePath, { force: true }); throw err })
    if (exitCode !== 0) {
      if (filePath) fs.rmSync(filePath, { force: true })
      throw Object.assign(new Error(`Local TTS failed: ${stderr.slice(0, 500)}`), { status: 502 })
    }
    if (!fs.existsSync(filePath)) {
      throw Object.assign(new Error('Local TTS completed without creating the requested output file.'), { status: 502 })
    }
    if (request.body.projectId) { requireProject(request.body.projectId); if (request.body.revisionId) requireRevision(request.body.projectId, requireText(request.body.revisionId, 'revisionId', 100)) }
    if (request.body.projectId) {
      db.prepare(`
        INSERT INTO assets
        (id, project_id, revision_id, kind, name, file_path, content_json, created_at)
        VALUES (?, ?, ?, 'audio', ?, ?, ?, ?)
      `).run(
        uuid(),
        request.body.projectId,
        request.body.revisionId || null,
        filename,
        filePath,
        JSON.stringify({ provider: 'local', command }),
        now()
      )
    }
    response.status(201).json({ provider: 'local', filePath, filename })
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/media/generate', async (request, response) => {
  try {
    const kind = requireText(request.body?.kind, 'kind', 20)
    const prompt = requireText(request.body?.prompt, 'prompt', 10000)
    if (request.body.projectId) { requireProject(request.body.projectId); if (request.body.revisionId) requireRevision(request.body.projectId, requireText(request.body.revisionId, 'revisionId', 100)) }
    const mediaRequest = normalizeMediaRequest(kind, prompt, request.body?.options || {})
    const { endpoint, apiKey } = selectMediaProvider(kind, process.env)
    if (!endpoint) {
      throw Object.assign(new Error(`${kind.toUpperCase()}_PROVIDER_API_URL is not configured.`), { status: 503 })
    }
    enforceDailyCap()
    const upstream = await timedFetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(mediaRequest),
    })
    const payload = await upstream.json().catch(() => ({ error: 'Provider returned non-JSON output.' }))
    if (!upstream.ok) {
      throw Object.assign(new Error(payload.error?.message || payload.error || `Media provider returned ${upstream.status}`), { status: upstream.status })
    }
    if (request.body.projectId) {
      requireProject(request.body.projectId)
      db.prepare(`
        INSERT INTO assets
        (id, project_id, revision_id, kind, name, file_path, content_json, created_at)
        VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
      `).run(
        uuid(),
        request.body.projectId,
        request.body.revisionId || null,
        kind,
        `${kind}-${uuid()}`,
        JSON.stringify({ provider: 'configured-media-provider', prompt, response: payload }),
        now()
      )
    }
    response.status(201).json({ provider: 'configured-media-provider', kind, result: payload })
  } catch (error) {
    errorResponse(error, response)
  }
})

app.get('/api/youtube/auth-url', (request, response) => {
  const clientId = process.env.YOUTUBE_CLIENT_ID
  const redirectUri = process.env.YOUTUBE_REDIRECT_URI
  if (!clientId || !redirectUri) {
    response.status(503).json({ error: 'YOUTUBE_CLIENT_ID and YOUTUBE_REDIRECT_URI are required.' })
    return
  }
  const timestamp = Date.now()
  for (const [state, entry] of youtubeOAuthStates) {
    if (timestamp - entry.createdAt > youtubeOAuthStateTtlMs) youtubeOAuthStates.delete(state)
  }
  while (youtubeOAuthStates.size >= maxYouTubeOAuthStates) {
    youtubeOAuthStates.delete(youtubeOAuthStates.keys().next().value)
  }
  const state = crypto.randomUUID()
  youtubeOAuthStates.set(state, {
    createdAt: timestamp,
    sessionToken: readSessionToken(request.get('cookie')),
  })
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/yt-analytics.readonly',
    state,
  })
  response.json({
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`,
  })
})

app.get('/api/youtube/callback', async (request, response) => {
  try {
    const code = requireText(request.query.code, 'code', 2000)
    const state = requireText(request.query.state, 'state', 200)
    const stateEntry = youtubeOAuthStates.get(state)
    const sessionToken = readSessionToken(request.get('cookie'))
    const validState = stateEntry &&
      Date.now() - stateEntry.createdAt <= youtubeOAuthStateTtlMs &&
      isSessionTokenValid(sessionToken, stateEntry.sessionToken)
    youtubeOAuthStates.delete(state)
    if (!validState) {
      throw Object.assign(new Error('Invalid or expired OAuth state.'), { status: 400 })
    }
    const clientId = process.env.YOUTUBE_CLIENT_ID
    const clientSecret = process.env.YOUTUBE_CLIENT_SECRET
    const redirectUri = process.env.YOUTUBE_REDIRECT_URI
    if (!clientId || !clientSecret || !redirectUri) {
      throw Object.assign(new Error('YouTube OAuth server credentials are incomplete.'), { status: 503 })
    }
    const upstream = await timedFetch(`${googleOAuthBase}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    })
    const payload = await upstream.json()
    if (!upstream.ok) {
      throw Object.assign(new Error(payload.error_description || payload.error || 'YouTube OAuth failed.'), { status: upstream.status })
    }
    if (payload.refresh_token) {
      persistYouTubeRefreshToken(payload.refresh_token)
      inMemoryYouTubeRefreshToken = payload.refresh_token
    }
    response.json({
      connected: true,
      refreshTokenConfigured: Boolean(inMemoryYouTubeRefreshToken),
      expiresIn: payload.expires_in || null,
    })
  } catch (error) {
    errorResponse(error, response)
  }
})

async function getYouTubeAccessToken() {
  const refreshToken = inMemoryYouTubeRefreshToken || process.env.YOUTUBE_REFRESH_TOKEN
  if (!refreshToken) throw Object.assign(new Error('YouTube OAuth is not connected.'), { status: 503 })
  if (!process.env.YOUTUBE_CLIENT_ID || !process.env.YOUTUBE_CLIENT_SECRET) {
    throw Object.assign(new Error('YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are required.'), { status: 503 })
  }
  const upstream = await timedFetch(`${googleOAuthBase}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.YOUTUBE_CLIENT_ID,
      client_secret: process.env.YOUTUBE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const payload = await upstream.json()
  if (!upstream.ok) {
    throw Object.assign(new Error(payload.error_description || payload.error || 'YouTube token refresh failed.'), { status: upstream.status })
  }
  return payload.access_token
}

app.post('/api/youtube/upload', async (request, response) => {
  try {
    const projectId = requireText(request.body?.projectId, 'projectId', 100)
    requireProject(projectId)
    const revisionId = requireText(request.body?.revisionId, 'revisionId', 100)
    requireFreshQualityApproval(projectId, revisionId)
    const assetId = requireText(request.body?.assetId, 'assetId', 100)
    const asset = db.prepare(
      'SELECT * FROM assets WHERE id = ? AND project_id = ?'
    ).get(assetId, projectId)
    if (!asset || asset.revision_id !== revisionId) {
      throw Object.assign(new Error('Video asset must belong to this project and revision.'), { status: 400 })
    }
    const { filePath, size, mimeType } = resolveVideoAsset(
      asset,
      assetsDirectory(),
      maxYouTubeVideoBytes
    )
    const title = requireText(request.body?.title, 'title', 100)
    const description = typeof request.body?.description === 'string' ? request.body.description.slice(0, 5000) : ''
    const privacyStatus = ['private', 'unlisted', 'public'].includes(request.body?.privacyStatus)
      ? request.body.privacyStatus
      : 'private'
    const accessToken = await getYouTubeAccessToken()

    const initiate = await timedFetch(
      `${youTubeUploadBase}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-Upload-Content-Type': mimeType,
          'X-Upload-Content-Length': String(size),
        },
        body: JSON.stringify({
          snippet: { title, description },
          status: { privacyStatus, selfDeclaredMadeForKids: false },
        }),
      }
    )
    if (!initiate.ok) {
      const detail = await initiate.text()
      throw Object.assign(new Error(`YouTube upload initiation failed: ${detail.slice(0, 500)}`), { status: initiate.status })
    }
    const uploadUrl = initiate.headers.get('location')
    if (!uploadUrl) throw Object.assign(new Error('YouTube did not return a resumable upload URL.'), { status: 502 })
    const parsedUploadUrl = new URL(uploadUrl)
    // Accept the real Google host, or the exact origin of an operator-configured
    // override (used only by tests with a local fake server).
    let overrideOrigin = null
    try { overrideOrigin = new URL(youTubeUploadBase).origin } catch { overrideOrigin = null }
    const isGoogleUpload = parsedUploadUrl.protocol === 'https:' && parsedUploadUrl.hostname === 'www.googleapis.com'
    const isOverrideUpload = overrideOrigin !== null && parsedUploadUrl.origin === overrideOrigin
    if (!isGoogleUpload && !isOverrideUpload) {
      throw Object.assign(new Error('YouTube returned an unexpected upload destination.'), { status: 502 })
    }

    const upload = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': mimeType,
        'Content-Length': String(size),
      },
      body: fs.createReadStream(filePath),
      duplex: 'half',
    })
    const payload = await upload.json().catch(() => ({}))
    if (!upload.ok) {
      throw Object.assign(new Error(payload.error?.message || payload.error || 'YouTube upload failed.'), { status: upload.status })
    }

    db.prepare(`
      INSERT INTO exports
      (id, project_id, revision_id, format, status, output_path, metadata_json, created_at)
      VALUES (?, ?, ?, 'youtube', 'uploaded', NULL, ?, ?)
    `).run(
      uuid(),
      projectId,
      revisionId,
      JSON.stringify({ assetId, videoId: payload.id || null, privacyStatus }),
      now()
    )
    response.status(201).json({
      provider: 'youtube',
      videoId: payload.id || null,
      privacyStatus,
    })
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/youtube/analytics', async (request, response) => {
  try {
    if (!request.body?.projectId) throw Object.assign(new Error('projectId is required.'), { status: 400 })
    requireProject(request.body.projectId)
    const videoId = requireText(request.body?.externalVideoId, 'externalVideoId', 100)
    const startDate = requireText(request.body?.startDate, 'startDate', 10)
    const endDate = requireText(request.body?.endDate, 'endDate', 10)
    const accessToken = await getYouTubeAccessToken()
    const params = new URLSearchParams({
      ids: `video==${videoId}`,
      startDate,
      endDate,
      metrics: 'views,estimatedMinutesWatched,averageViewPercentage,subscribersGained',
      dimensions: 'video',
      sort: '-views',
    })
    const upstream = await timedFetch(`https://youtubeanalytics.googleapis.com/v2/reports?${params}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    const payload = await upstream.json()
    if (!upstream.ok) {
      throw Object.assign(new Error(payload.error?.message || payload.error || 'YouTube Analytics request failed.'), { status: upstream.status })
    }
    const timestamp = now()
    const id = uuid()
    db.prepare(`
      INSERT INTO analytics_snapshots
      (id, project_id, external_video_id, metrics_json, captured_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, request.body.projectId, videoId, JSON.stringify(payload), timestamp)
    response.status(201).json({
      id,
      projectId: request.body.projectId,
      externalVideoId: videoId,
      metrics: payload,
      capturedAt: timestamp,
    })
  } catch (error) {
    errorResponse(error, response)
  }
})

app.post('/api/generate', async (request, response) => {
  try {
    const model = requireText(request.body?.model, 'model', 300)
    if (!Array.isArray(request.body?.messages) || request.body.messages.length === 0) {
      throw Object.assign(new Error('messages is required.'), { status: 400 })
    }
    if (request.body.messages.length > 50) {
      throw Object.assign(new Error('messages exceeds 50 entries.'), { status: 400 })
    }

    let catalog
    try {
      const data = await fetchCatalog()
      catalog = Object.fromEntries(data.map((item) => [item.id, item]))
    } catch (error) {
      errorResponse(
        Object.assign(new Error(`Could not load OpenRouter model pricing: ${error.message}`), { status: 502 }),
        response
      )
      return
    }

    if (request.body.projectId) { requireProject(request.body.projectId); if (request.body.pipelineRunId) { const pr = db.prepare('SELECT id FROM pipeline_runs WHERE id = ? AND project_id = ?').get(request.body.pipelineRunId, request.body.projectId); if (!pr) throw Object.assign(new Error('Pipeline run does not belong to this project.'), { status: 400 }) } }
    enforceDailyCap()
    const result = await generateWithProvider({
      model,
      messages: request.body.messages,
      temperature: request.body.temperature ?? 0.7,
      maxTokens: request.body.maxTokens ?? 4000,
      timeoutMs: request.body.timeoutMs,
      maxCostUsd: request.body.maxCostUsd,
      catalog,
    })
    if (request.body.projectId) {
      requireProject(request.body.projectId)
      const timestamp = now()
      db.prepare(`
        INSERT INTO model_runs
        (id, project_id, pipeline_run_id, stage, model, fallback_model, usage_json,
         cost_json, latency_ms, status, error, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'success', NULL, ?)
      `).run(
        uuid(),
        request.body.projectId,
        request.body.pipelineRunId || null,
        request.body.stage || 'script',
        result.model,
        result.requestedModel !== result.model ? result.requestedModel : null,
        JSON.stringify(result.usage),
        JSON.stringify(result.cost),
        result.latencyMs,
        timestamp
      )
    }
    response.json(result)
  } catch (error) {
    if (request.body?.projectId) {
      try {
        requireProject(request.body.projectId)
        db.prepare(`
          INSERT INTO model_runs
          (id, project_id, pipeline_run_id, stage, model, fallback_model, usage_json,
           cost_json, latency_ms, status, error, created_at)
          VALUES (?, ?, ?, ?, '', NULL, '{}', '{}', 0, 'failed', ?, ?)
        `).run(
          uuid(),
          request.body.projectId,
          request.body.pipelineRunId || null,
          request.body.stage || 'script',
          error.message || 'Provider generation failed.',
          now()
        )
      } catch (recordError) {
        error.recordError = recordError.message
      }
    }
    errorResponse(error, response)
  }
})

app.use((error, _request, response, _next) => {
  errorResponse(error, response)
})

if (hostedMode) {
  const distDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist')
  app.use(express.static(distDirectory))
  app.use((request, response, next) => {
    if (request.method !== 'GET' || request.path.startsWith('/api/')) return next()
    response.sendFile(path.join(distDirectory, 'index.html'), (error) => { if (error) next(error) })
  })
}

const server = app.listen(port, host, () => {
  console.log(`ByteCut proxy listening on http://${host}:${server.address().port}`)
  console.log(openRouterKey ? 'OpenRouter API key loaded.' : 'OpenRouter API key missing.')
})
server.requestTimeout = 0
server.headersTimeout = 60000
