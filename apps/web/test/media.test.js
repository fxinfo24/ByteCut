import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizeMediaRequest, selectMediaProvider } from '../lib/media.js'

test('media provider selection follows the requested kind without fallback', () => {
  assert.deepEqual(selectMediaProvider('image', {
    IMAGE_PROVIDER_API_URL: 'https://image.example/generate',
    IMAGE_PROVIDER_API_KEY: 'image-key',
    VIDEO_PROVIDER_API_URL: 'https://video.example/generate',
    VIDEO_PROVIDER_API_KEY: 'video-key',
  }), {
    endpoint: 'https://image.example/generate',
    apiKey: 'image-key',
  })
  assert.deepEqual(selectMediaProvider('video', {
    VIDEO_PROVIDER_API_URL: 'https://video.example/generate',
    VIDEO_PROVIDER_API_KEY: 'video-key',
  }), {
    endpoint: 'https://video.example/generate',
    apiKey: 'video-key',
  })
})

test('validated kind and prompt cannot be overridden by client options', () => {
  assert.deepEqual(normalizeMediaRequest('image', 'A useful prompt', {
    width: 1024,
    height: 768,
  }), {
    width: 1024,
    height: 768,
    kind: 'image',
    prompt: 'A useful prompt',
  })
})

test('media options reject unknown fields and invalid values', () => {
  assert.throws(() => normalizeMediaRequest('image', 'prompt', { endpoint: 'https://attacker.example' }), /Unsupported media option/)
  assert.throws(() => normalizeMediaRequest('video', 'prompt', { durationSeconds: 0 }), /Invalid value/)
  assert.throws(() => normalizeMediaRequest('audio', 'prompt'), /kind must/)
})
