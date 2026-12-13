import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function startServer(t, additionalEnv = {}) {
  const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'bytecut-api-'))
  const child = spawn(process.execPath, ['server.js'], {
    cwd: appDirectory,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: '0',
      BYTECUT_ACCESS_TOKEN: 'test-access-token-that-is-at-least-32-chars',
      BYTECUT_DATA_DIR: dataDirectory,
      BYTECUT_WEB_ORIGIN: 'http://localhost:5173',
      BYTECUT_YOUTUBE_MAX_UPLOAD_BYTES: '64',
      YOUTUBE_CLIENT_ID: '',
      YOUTUBE_CLIENT_SECRET: '',
      YOUTUBE_REFRESH_TOKEN: '',
      ...additionalEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk.toString() })
  child.stderr.on('data', (chunk) => { output += chunk.toString() })
  t.after(async () => {
    child.kill('SIGTERM')
    if (child.exitCode === null) {
      await new Promise((resolve) => child.once('exit', resolve))
    }
    fs.rmSync(dataDirectory, { recursive: true, force: true })
  })

  const readyAt = Date.now()
  let port
  while (!port && Date.now() - readyAt < 10000) {
    const match = output.match(/ByteCut proxy listening on http:\/\/127\.0\.0\.1:(\d+)/)
    if (match) port = Number(match[1])
    else if (child.exitCode !== null) throw new Error(`ByteCut server exited: ${output}`)
    else await new Promise((resolve) => setTimeout(resolve, 50))
  }
  if (!port) throw new Error(`ByteCut server did not start: ${output}`)

  const baseUrl = `http://127.0.0.1:${port}`
  const headers = { Origin: 'http://localhost:5173' }
  const unauthenticated = await fetch(`${baseUrl}/api/projects`, { headers })
  assert.equal(unauthenticated.status, 401)

  const badPairing = await fetch(`${baseUrl}/api/session`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'incorrect' }),
  })
  assert.equal(badPairing.status, 401)

  const pairing = await fetch(`${baseUrl}/api/session`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'test-access-token-that-is-at-least-32-chars' }),
  })
  assert.equal(pairing.status, 200)
  const cookie = pairing.headers.get('set-cookie').split(';', 1)[0]
  assert.match(pairing.headers.get('set-cookie'), /HttpOnly/)
  return {
    baseUrl,
    headers: { ...headers, Cookie: cookie },
    json: async (route, body, method = 'POST') => {
      const response = await fetch(`${baseUrl}${route}`, {
        method,
        headers: { ...headers, Cookie: cookie, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      return { response, payload: await response.json() }
    },
  }
}

test('generation reports model-pricing lookup failures instead of hiding them', async (t) => {
  const api = await startServer(t, {
    OPENROUTER_API_KEY: 'test-key',
    OPENROUTER_BASE_URL: 'http://127.0.0.1:1/v1',
  })
  const { response, payload } = await api.json('/api/generate', {
    model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    messages: [{ role: 'user', content: 'Return one short greeting.' }],
    maxTokens: 32,
  })
  assert.equal(response.status, 502)
  assert.match(payload.error, /Could not load OpenRouter model pricing/)
})

test('local API requires pairing and rejects foreign host/origin requests', async (t) => {
  const { baseUrl, headers } = await startServer(t)
  const foreignOrigin = await fetch(`${baseUrl}/api/projects`, {
    headers: { ...headers, Origin: 'http://attacker.example' },
  })
  assert.equal(foreignOrigin.status, 403)

  const { port } = new URL(baseUrl)
  const foreignHost = await new Promise((resolve, reject) => {
    const request = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/api/projects',
      headers: { ...headers, Host: 'attacker.example' },
    }, resolve)
    request.on('error', reject)
    request.end()
  })
  assert.equal(foreignHost.statusCode, 403)
})

test('project saves deduplicate revisions and enforce current quality approval for export', async (t) => {
  const api = await startServer(t)
  const { response: createdResponse, payload: project } = await api.json('/api/projects', {
    title: 'Reviewable project',
    niche: 'Education',
    notes: 'Source notes',
    stage: 'script',
    content: {
      topic: 'Reviewable project',
      sectionOutline: 'Hook\nEvidence',
      sections: [{ title: 'Hook', body: 'A complete opening section.' }],
      generated: true,
    },
  })
  assert.equal(createdResponse.status, 201)
  assert.equal(project.revisions.length, 1)
  assert.equal(project.revisions[0].author, 'local')

  const unchanged = await api.json(`/api/projects/${project.id}`, {
    title: 'Reviewable project',
    niche: 'Education',
    notes: 'Source notes',
    stage: 'autosave',
    author: 'untrusted-author',
    content: project.revisions[0].content_json,
  }, 'PUT')
  assert.equal(unchanged.response.status, 200)
  assert.equal(unchanged.payload.revisions.length, 1)

  const prematureExport = await api.json(`/api/projects/${project.id}/exports`, {
    format: 'zip',
    revisionId: project.revisions[0].id,
    metadata: {
      artifactName: 'package.zip',
      artifactBytes: 120,
      files: ['script.md'],
    },
  })
  assert.equal(prematureExport.response.status, 409)

  const audit = await api.json(`/api/projects/${project.id}/quality`, {
    stage: 'script',
    revisionId: project.revisions[0].id,
    text: 'A useful script draft that describes one idea, gives context, and invites a practical next step.',
  })
  assert.equal(audit.response.status, 201)
  assert.equal(audit.payload.revision_id, project.revisions[0].id)

  const approval = await api.json(`/api/projects/${project.id}/approvals`, {
    stage: 'quality_audit',
    status: 'approved',
    reviewer: 'forged reviewer',
  })
  assert.equal(approval.response.status, 201)
  assert.equal(approval.payload.reviewer, 'local')

  const arbitraryPathExport = await api.json(`/api/projects/${project.id}/exports`, {
    format: 'zip',
    revisionId: project.revisions[0].id,
    outputPath: '/private/local/path',
    metadata: {
      artifactName: 'package.zip',
      artifactBytes: 120,
      files: ['script.md'],
    },
  })
  assert.equal(arbitraryPathExport.response.status, 400)

  const exported = await api.json(`/api/projects/${project.id}/exports`, {
    format: 'zip',
    revisionId: project.revisions[0].id,
    metadata: {
      artifactName: 'package.zip',
      artifactBytes: 120,
      files: ['script.md'],
    },
  })
  assert.equal(exported.response.status, 201)
  assert.equal(exported.payload.output_path, null)
  assert.equal(exported.payload.metadata_json.durableArtifactStored, false)
})

test('pipeline rejects malformed stages and requires the previous required-stage approval', async (t) => {
  const api = await startServer(t)
  const { payload: project } = await api.json('/api/projects', { title: 'Pipeline project' })
  const invalidScript = await api.json(`/api/projects/${project.id}/pipeline`, {
    stage: 'script',
    payload: {},
  })
  assert.equal(invalidScript.response.status, 422)

  const prematureHooks = await api.json(`/api/projects/${project.id}/pipeline`, {
    stage: 'hooks',
    payload: { hooks: [
      { text: 'First hook' },
      { text: 'Second hook' },
      { text: 'Third hook' },
    ] },
  })
  assert.equal(prematureHooks.response.status, 409)

  const research = await api.json(`/api/projects/${project.id}/pipeline`, {
    stage: 'research',
    payload: { claims: [{ text: 'A claim to verify.' }] },
  })
  assert.equal(research.response.status, 201)
  const stage = await api.json(`/api/projects/${project.id}/approvals`, {
    stage: 'research',
    status: 'approved',
  })
  assert.equal(stage.response.status, 201)
  const hooks = await api.json(`/api/projects/${project.id}/pipeline`, {
    stage: 'hooks',
    payload: { hooks: [
      { text: 'First hook' },
      { text: 'Second hook' },
      { text: 'Third hook' },
    ] },
  })
  assert.equal(hooks.response.status, 201)
})

test('video asset upload is streamed into the managed assets directory', async (t) => {
  const api = await startServer(t)
  const { payload: project } = await api.json('/api/projects', {
    title: 'Video asset project',
    content: { title: 'Video asset project', sections: [{ title: 'Hook', body: 'A useful opening with a clear explanation and a practical next step for today.' }] },
  })
  const revisionId = project.revisions[0].id
  const response = await fetch(
    `${api.baseUrl}/api/projects/${project.id}/assets/videos?revisionId=${revisionId}`,
    {
      method: 'POST',
      headers: {
        ...api.headers,
        'Content-Type': 'video/mp4',
      },
      body: Buffer.from('small test video'),
    }
  )
  const asset = await response.json()
  assert.equal(response.status, 201)
  assert.equal(asset.kind, 'video')
  assert.equal(asset.revision_id, revisionId)
  assert.match(asset.file_path, /\/assets\/video-[\w-]+\.mp4$/)

  const outsideDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'bytecut-outside-'))
  const outsidePath = path.join(outsideDirectory, 'private.mp4')
  fs.writeFileSync(outsidePath, 'private')
  t.after(() => fs.rmSync(outsideDirectory, { recursive: true, force: true }))
  const outsideAsset = await api.json(`/api/projects/${project.id}/assets`, {
    kind: 'video',
    name: 'outside file',
    revisionId,
    filePath: outsidePath,
  })
  assert.equal(outsideAsset.response.status, 403)

  const audit = await api.json(`/api/projects/${project.id}/quality`, {
    stage: 'script',
    revisionId,
    text: 'A project has a useful opening, a clear explanation, and a practical next step.',
  })
  assert.equal(audit.response.status, 201)
  const approval = await api.json(`/api/projects/${project.id}/approvals`, {
    stage: 'quality_audit',
    status: 'approved',
  })
  assert.equal(approval.response.status, 201)

  const uploadWithoutOAuth = await api.json('/api/youtube/upload', {
    projectId: project.id,
    revisionId,
    assetId: asset.id,
    filePath: outsidePath,
    title: 'No network upload',
  })
  assert.equal(uploadWithoutOAuth.response.status, 503)
  assert.match(uploadWithoutOAuth.payload.error, /YouTube OAuth is not connected/)
})


test('F-26 projects list paginates with limit/offset', async (t) => {
  const api = await startServer(t)
  const { payload: a } = await api.json('/api/projects', { title: 'Page A' })
  const { payload: b } = await api.json('/api/projects', { title: 'Page B' })
  const { payload: page1 } = await api.json('/api/projects?limit=1&offset=0', undefined, 'GET')
  const { payload: page2 } = await api.json('/api/projects?limit=1&offset=1', undefined, 'GET')
  assert.equal(page1.projects.length, 1)
  assert.ok(page1.total >= 2)
  assert.equal(page2.projects.length, 1)
  assert.notEqual(page2.projects[0].id, page1.projects[0].id)
})

test('F-10 daily cost cap blocks generate when exhausted', async (t) => {
  const api = await startServer(t, { BYTECUT_DAILY_MAX_COST_USD: '0' })
  const { response, payload } = await api.json('/api/generate', {
    model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    messages: [{ role: 'user', content: 'hi' }],
  })
  assert.equal(response.status, 429)
  assert.match(payload.error, /Daily cost cap/)
})
