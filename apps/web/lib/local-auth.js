import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const SESSION_COOKIE = 'bytecut_session'

export function loadOrCreateAccessToken(dataDirectory, configuredToken) {
  if (configuredToken) {
    if (configuredToken.length < 32) {
      throw new Error('BYTECUT_ACCESS_TOKEN must contain at least 32 characters.')
    }
    return configuredToken
  }

  fs.mkdirSync(dataDirectory, { recursive: true, mode: 0o700 })
  const tokenPath = path.join(dataDirectory, 'access-token')

  try {
    const token = fs.readFileSync(tokenPath, 'utf8').trim()
    if (token.length < 32) throw new Error('Stored ByteCut access token is invalid.')
    fs.chmodSync(tokenPath, 0o600)
    return token
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }

  const token = crypto.randomBytes(32).toString('base64url')
  try {
    fs.writeFileSync(tokenPath, `${token}\n`, { flag: 'wx', mode: 0o600 })
    return token
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    const existingToken = fs.readFileSync(tokenPath, 'utf8').trim()
    if (existingToken.length < 32) throw new Error('Stored ByteCut access token is invalid.')
    fs.chmodSync(tokenPath, 0o600)
    return existingToken
  }
}

function tokenMatches(candidate, expected) {
  if (typeof candidate !== 'string' || typeof expected !== 'string') return false
  const candidateBytes = Buffer.from(candidate || '')
  const expectedBytes = Buffer.from(expected)
  return candidateBytes.length === expectedBytes.length &&
    crypto.timingSafeEqual(candidateBytes, expectedBytes)
}

function isLoopbackHost(hostHeader) {
  if (!hostHeader || /[\s/@\\?#]/.test(hostHeader)) return false
  let hostname
  try {
    hostname = new URL(`http://${hostHeader}`).hostname.toLowerCase()
  } catch {
    return false
  }
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
}

function cookieValue(cookieHeader, name) {
  const prefix = `${name}=`
  const value = (cookieHeader || '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
  if (!value) return ''
  const raw = value.slice(prefix.length)
  try { return decodeURIComponent(raw) } catch { return raw }
}

// F-20: random per-login session IDs so logout revokes a session and the
// cookie never equals the master access token.
const sessions = new Map()
const SESSION_TTL_MS = 12 * 60 * 60 * 1000

export function createSession() {
  const now = Date.now()
  for (const [id, expiry] of sessions) if (expiry <= now) sessions.delete(id)
  const id = crypto.randomBytes(32).toString('base64url')
  sessions.set(id, now + SESSION_TTL_MS)
  return id
}

export function isValidSession(candidate) {
  if (typeof candidate !== 'string' || !candidate) return false
  const expiry = sessions.get(candidate)
  if (!expiry || expiry <= Date.now()) { sessions.delete(candidate); return false }
  return true
}

export function revokeSession(candidate) {
  if (typeof candidate === 'string') sessions.delete(candidate)
}

export function clearSessions() { sessions.clear() }

export function readSessionToken(cookieHeader) {
  return cookieValue(cookieHeader, SESSION_COOKIE)
}

export function createLocalAuth({ allowedOrigin, token: _token, hosted = false }) {
  return function requireLocalSession(request, response, next) {
    if (!hosted && !isLoopbackHost(request.get('host'))) {
      response.status(403).json({ error: 'ByteCut accepts local requests only.' })
      return
    }

    const origin = request.get('origin')
    const oauthCallback = request.path === '/youtube/callback' && request.method === 'GET'
    const allowedOrigins = Array.isArray(allowedOrigin) ? allowedOrigin : [allowedOrigin]
    if (origin && !allowedOrigins.includes(origin) && !oauthCallback) {
      response.status(403).json({ error: 'Request origin is not allowed.' })
      return
    }

    const publicSessionRoute = request.path === '/session' &&
      ['GET', 'POST', 'DELETE'].includes(request.method)
    if (request.path === '/status' && request.method === 'GET') return next()
    if (publicSessionRoute) return next()

    if (!isValidSession(readSessionToken(request.get('cookie')))) {
      response.status(401).json({ error: hosted ? 'Sign in is required.' : 'ByteCut session is not paired. Enter the local access token.' })
      return
    }
    next()
  }
}

export function setSessionCookie(response, token, secure = false) {
  const attributes = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=43200',
  ]
  if (secure) attributes.push('Secure')
  response.setHeader('Set-Cookie', attributes.join('; '))
}

export function clearSessionCookie(response, secure = false) {
  const attributes = [
    `${SESSION_COOKIE}=`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ]
  if (secure) attributes.push('Secure')
  response.setHeader('Set-Cookie', attributes.join('; '))
}

export function isSessionTokenValid(candidate, expected) {
  return tokenMatches(candidate, expected)
}
