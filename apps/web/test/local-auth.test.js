import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  clearSessionCookie,
  createSession,
  isValidSession,
  revokeSession,
  createLocalAuth,
  isSessionTokenValid,
  loadOrCreateAccessToken,
  setSessionCookie,
} from '../lib/local-auth.js'

test('access token is persisted with owner-only permissions and reused', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bytecut-auth-'))
  try {
    const token = loadOrCreateAccessToken(directory)
    assert.equal(token.length, 43)
    assert.equal(loadOrCreateAccessToken(directory), token)
    assert.equal(fs.statSync(path.join(directory, 'access-token')).mode & 0o777, 0o600)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('configured access token must be sufficiently long', () => {
  assert.throws(() => loadOrCreateAccessToken('/unused', 'short'), /at least 32 characters/)
})

test('session tokens compare without accepting mismatched lengths or values', () => {
  assert.equal(isSessionTokenValid('a'.repeat(32), 'a'.repeat(32)), true)
  assert.equal(isSessionTokenValid('a'.repeat(31), 'a'.repeat(32)), false)
  assert.equal(isSessionTokenValid('b'.repeat(32), 'a'.repeat(32)), false)
})

test('session cookies are HttpOnly, SameSite lax and scoped to the API', () => {
  const headers = {}
  const response = { setHeader: (name, value) => { headers[name] = value } }
  setSessionCookie(response, 'token')
  assert.match(headers['Set-Cookie'], /HttpOnly/)
  assert.match(headers['Set-Cookie'], /SameSite=Lax/)
  assert.match(headers['Set-Cookie'], /Path=\/api/)
  assert.doesNotMatch(headers['Set-Cookie'], /; Secure/)
  clearSessionCookie(response)
  assert.match(headers['Set-Cookie'], /Max-Age=0/)
})

test('local session middleware rejects non-loopback hosts and foreign origins', () => {
  const middleware = createLocalAuth({
    token: 'a'.repeat(32),
    allowedOrigin: 'http://localhost:5173',
  })
  for (const [host, origin, expectedStatus] of [
    ['attacker.example', 'http://localhost:5173', 403],
    ['localhost:5173', 'http://attacker.example', 403],
  ]) {
    let responseStatus = 0
    let continued = false
    middleware(
      { get: (name) => name === 'host' ? host : origin, path: '/projects', method: 'GET' },
      { status(status) { responseStatus = status; return this }, json() {} },
      () => { continued = true }
    )
    assert.equal(responseStatus, expectedStatus)
    assert.equal(continued, false)
  }
})

test('local session middleware blocks private API access without a paired cookie', () => {
  const middleware = createLocalAuth({
    token: 'a'.repeat(32),
    allowedOrigin: 'http://localhost:5173',
  })
  let responseStatus = 0
  let continued = false
  middleware(
    {
      get: (name) => name === 'host' ? '127.0.0.1:8795' : 'http://localhost:5173',
      path: '/projects',
      method: 'GET',
    },
    { status(status) { responseStatus = status; return this }, json() {} },
    () => { continued = true }
  )
  assert.equal(responseStatus, 401)
  assert.equal(continued, false)
})

test('random sessions validate and revoke (F-20)', () => {
  const id = createSession()
  assert.equal(isValidSession(id), true)
  revokeSession(id)
  assert.equal(isValidSession(id), false)
  assert.equal(isValidSession('a'.repeat(32)), false)
})
