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
  const headers = { Origin: additionalEnv.BYTECUT_WEB_ORIGIN || 'http://localhost:5173' }
  const unauthenticated = await fetch(`${baseUrl}/api/projects`, { headers })
  assert.equal(unauthenticated.status, 401)

  const badPairing = await fetch(`${baseUrl}/api/session`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'incorrect' }),
  })
  assert.equal(badPairing.status, 401)

  const hostedTest = additionalEnv.BYTECUT_HOSTED === 'true'
  const pairing = await fetch(`${baseUrl}/api/session`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(hostedTest
      ? { password: additionalEnv.BYTECUT_LOGIN_PASSWORD }
      : { token: 'test-access-token-that-is-at-least-32-chars' }),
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

function listenOnLoopback(requestHandler) {
  return new Promise((resolve) => {
    const server = http.createServer(requestHandler)
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` })
    })
  })
}

test('profile and timeline delete endpoints remove rows and clear profile links', async (t) => {
  const api = await startServer(t)
  const { payload: profile } = await api.json('/api/channel-profiles', {
    name: 'Removable profile',
    brandVoice: { tone: 'plain' },
  })
  assert.equal(profile.name, 'Removable profile')

  const { payload: project } = await api.json('/api/projects', {
    title: 'Profile project',
    niche: 'Education',
    notes: '',
    stage: 'autosave',
    channelProfileId: profile.id,
    content: { title: 'Profile project' },
  })
  assert.equal(project.channel_profile_id, profile.id)

  const { response: timelineResponse, payload: timeline } = await api.json(
    `/api/projects/${project.id}/timelines`,
    { name: 'Removable timeline', tracks: [{ name: 'Voiceover' }], durationSeconds: 390 },
  )
  assert.equal(timelineResponse.status, 201)

  const rawDelete = async (route) => fetch(`${api.baseUrl}${route}`, { method: 'DELETE', headers: api.headers })
  assert.equal((await rawDelete(`/api/timelines/${timeline.id}`)).status, 204)
  assert.equal((await rawDelete(`/api/timelines/${timeline.id}`)).status, 404)
  assert.equal((await rawDelete(`/api/channel-profiles/${profile.id}`)).status, 204)
  assert.equal((await rawDelete(`/api/channel-profiles/${profile.id}`)).status, 404)

  const { payload: afterDelete } = await api.json(`/api/projects/${project.id}`, undefined, 'GET')
  assert.equal(afterDelete.channel_profile_id, null)
  assert.equal(afterDelete.timelines.length, 0)

  const { payload: profilesAfter } = await api.json('/api/channel-profiles', undefined, 'GET')
  assert.equal(profilesAfter.profiles.length, 0)
})

test('fake providers receive correct ElevenLabs, media, and YouTube request shapes', async (t) => {
  const seen = { elevenlabs: null, media: null, oauth: null, uploadInitiate: null, uploadPut: null }
  const record = (body) => { let text = ''; body.on('data', (c) => { text += c }); return new Promise((r) => body.on('end', () => r(text))) }

  const eleven = await listenOnLoopback(async (req, res) => {
    const body = await record(req)
    seen.elevenlabs = { method: req.method, url: req.url, key: req.headers['xi-api-key'], accept: req.headers.accept, body: JSON.parse(body || '{}') }
    res.writeHead(200, { 'Content-Type': 'audio/mpeg' })
    res.end(Buffer.from('fake-mp3-bytes'))
  })
  t.after(() => eleven.server.close())
  const media = await listenOnLoopback(async (req, res) => {
    const body = await record(req)
    seen.media = { method: req.method, url: req.url, auth: req.headers.authorization, body: JSON.parse(body || '{}') }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ imageUrl: 'https://example.invalid/fake.png' }))
  })
  t.after(() => media.server.close())
  const yt = await listenOnLoopback(async (req, res) => {
    const bodyText = await record(req)
    if (req.url === '/token') {
      seen.oauth = { method: req.method, contentType: req.headers['content-type'], params: Object.fromEntries(new URLSearchParams(bodyText)) }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ access_token: 'fake-access-token', expires_in: 3600 }))
      return
    }
    if (req.url.startsWith('/upload/youtube/v3/videos')) {
      seen.uploadInitiate = { method: req.method, url: req.url, auth: req.headers.authorization, body: JSON.parse(bodyText || '{}') }
      res.writeHead(200, { Location: `${yt.baseUrl}/upload/session/fake-1` })
      res.end()
      return
    }
    if (req.url === '/upload/session/fake-1') {
      seen.uploadPut = { method: req.method, auth: req.headers.authorization, length: req.headers['content-length'], bodyText }
      res.writeHead(201, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ id: 'fake-video-id' }))
      return
    }
    res.writeHead(404).end()
  })
  t.after(() => yt.server.close())

  const api = await startServer(t, {
    ELEVENLABS_API_KEY: 'fake-eleven-key',
    ELEVENLABS_BASE_URL: `${eleven.baseUrl}/v1`,
    IMAGE_PROVIDER_API_URL: `${media.baseUrl}/gen`,
    IMAGE_PROVIDER_API_KEY: 'fake-media-key',
    YOUTUBE_CLIENT_ID: 'fake-client-id',
    YOUTUBE_CLIENT_SECRET: 'fake-client-secret',
    YOUTUBE_REFRESH_TOKEN: 'fake-refresh-token',
    GOOGLE_OAUTH_BASE_URL: yt.baseUrl,
    YOUTUBE_UPLOAD_BASE_URL: yt.baseUrl,
  })

  const tts = await api.json('/api/tts/elevenlabs', { voiceId: 'voice-1', text: 'Hello world', modelId: 'eleven_turbo_v2_5' })
  assert.equal(tts.response.status, 201)
  assert.equal(seen.elevenlabs.method, 'POST')
  assert.equal(seen.elevenlabs.url, '/v1/text-to-speech/voice-1')
  assert.equal(seen.elevenlabs.key, 'fake-eleven-key')
  assert.equal(seen.elevenlabs.accept, 'audio/mpeg')
  assert.equal(seen.elevenlabs.body.text, 'Hello world')
  assert.equal(seen.elevenlabs.body.model_id, 'eleven_turbo_v2_5')

  const mediaResult = await api.json('/api/media/generate', { kind: 'image', prompt: 'A calm lake at dawn' })
  assert.equal(mediaResult.response.status, 201)
  assert.equal(seen.media.method, 'POST')
  assert.equal(seen.media.url, '/gen')
  assert.equal(seen.media.auth, 'Bearer fake-media-key')
  assert.equal(seen.media.body.kind, 'image')
  assert.equal(seen.media.body.prompt, 'A calm lake at dawn')

  const { payload: project } = await api.json('/api/projects', {
    title: 'Fake upload project',
    content: { title: 'Fake upload project', sections: [{ title: 'Hook', body: 'A useful opening with a clear explanation and a practical next step for today.' }] },
  })
  const revisionId = project.revisions[0].id
  const assetResponse = await fetch(`${api.baseUrl}/api/projects/${project.id}/assets/videos?revisionId=${revisionId}`, {
    method: 'POST',
    headers: { ...api.headers, 'Content-Type': 'video/mp4' },
    body: Buffer.from('small fake video'),
  })
  const asset = await assetResponse.json()
  assert.equal(assetResponse.status, 201)

  const audit = await api.json(`/api/projects/${project.id}/quality`, {
    stage: 'script',
    revisionId,
    text: 'A project has a useful opening, a clear explanation, and a practical next step.',
  })
  assert.equal(audit.response.status, 201)
  const approval = await api.json(`/api/projects/${project.id}/approvals`, { stage: 'quality_audit', status: 'approved' })
  assert.equal(approval.response.status, 201)

  const upload = await api.json('/api/youtube/upload', {
    projectId: project.id,
    revisionId,
    assetId: asset.id,
    title: 'Fake title',
    privacyStatus: 'private',
  })
  assert.equal(upload.response.status, 201)
  assert.equal(upload.payload.videoId, 'fake-video-id')
  assert.equal(seen.oauth.method, 'POST')
  assert.equal(seen.oauth.contentType, 'application/x-www-form-urlencoded')
  assert.equal(seen.oauth.params.grant_type, 'refresh_token')
  assert.equal(seen.oauth.params.refresh_token, 'fake-refresh-token')
  assert.equal(seen.oauth.params.client_id, 'fake-client-id')
  assert.equal(seen.uploadInitiate.method, 'POST')
  assert.match(seen.uploadInitiate.url, /uploadType=resumable/)
  assert.equal(seen.uploadInitiate.auth, 'Bearer fake-access-token')
  assert.equal(seen.uploadInitiate.body.snippet.title, 'Fake title')
  assert.equal(seen.uploadInitiate.body.status.privacyStatus, 'private')
  assert.equal(seen.uploadPut.method, 'PUT')
  assert.equal(seen.uploadPut.auth, 'Bearer fake-access-token')
  assert.equal(seen.uploadPut.bodyText, 'small fake video')
})

test('hosted mode serves the built page and accepts password sign-in', async (t) => {
  const distDirectory = path.join(appDirectory, 'dist')
  const distIndex = path.join(distDirectory, 'index.html')
  const createdFixture = !fs.existsSync(distIndex)
  if (createdFixture) {
    fs.mkdirSync(distDirectory, { recursive: true })
    fs.writeFileSync(distIndex, '<!doctype html><html><head><title>ByteCut</title></head><body>ByteCut</body></html>')
    t.after(() => { if (fs.existsSync(distIndex)) fs.rmSync(distIndex, { force: true }) })
  }
  const api = await startServer(t, {
    BYTECUT_HOSTED: 'true',
    BYTECUT_LOGIN_PASSWORD: 'hosted-test-password-12ch',
    BYTECUT_WEB_ORIGIN: 'http://127.0.0.1:5173',
  })
  const home = await fetch(`${api.baseUrl}/`)
  assert.equal(home.status, 200)
  const panel = await fetch(`${api.baseUrl}/some/route`, { headers: { Accept: 'text/html' } })
  assert.equal(panel.status, 200)
  const bad = await fetch(`${api.baseUrl}/api/session`, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'wrong-password' }),
  })
  assert.equal(bad.status, 401)
  const good = await fetch(`${api.baseUrl}/api/session`, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'hosted-test-password-12ch' }),
  })
  assert.equal(good.status, 200)
  const projects = await fetch(`${api.baseUrl}/api/projects`, {
    headers: { Origin: 'http://127.0.0.1:5173', Cookie: good.headers.get('set-cookie').split(';', 1)[0] },
  })
  assert.equal(projects.status, 200)
})
