import test from 'node:test'
import assert from 'node:assert/strict'

import { getFallbackModels, generateWithProvider } from '../lib/provider.js'

test('fallback model list keeps unique primary and configured models', () => {
  process.env.OPENROUTER_FALLBACK_MODELS = ' model/a, model/b, model/a '
  assert.deepEqual(
    getFallbackModels('model/primary'),
    ['model/primary', 'model/a', 'model/b', 'openrouter/free']
  )
  delete process.env.OPENROUTER_FALLBACK_MODELS
})

test('provider returns a clear missing-key error', async () => {
  delete process.env.OPENROUTER_API_KEY
  await assert.rejects(
    () =>
      generateWithProvider({
        model: 'model/test',
        messages: [{ role: 'user', content: 'hello' }],
      }),
    (error) => error.status === 503
  )
})

test('hard ceiling blocks paid requests before sending and cannot be raised by request input', async () => {
  const previous = {
    apiKey: process.env.OPENROUTER_API_KEY,
    fallbackModels: process.env.OPENROUTER_FALLBACK_MODELS,
    retries: process.env.OPENROUTER_RETRIES,
    budget: process.env.BYTECUT_MAX_COST_USD,
    fetch: globalThis.fetch,
  }
  let fetchCalls = 0
  process.env.OPENROUTER_API_KEY = 'test-key'
  process.env.OPENROUTER_FALLBACK_MODELS = ''
  process.env.OPENROUTER_RETRIES = '0'
  process.env.BYTECUT_MAX_COST_USD = '0.001'
  globalThis.fetch = async () => {
    fetchCalls += 1
    throw new Error('Fetch must not be called when preflight rejects the request.')
  }

  try {
    await assert.rejects(
      generateWithProvider({
        model: 'model/test',
        messages: [{ role: 'user', content: 'x'.repeat(500) }],
        maxTokens: 100,
        maxCostUsd: 1,
        catalog: {
          'model/test': {
            pricing: { prompt: '0.000001', completion: '0.00001' },
          },
        },
      }),
      (error) => error.status === 402 && error.message.includes('blocked before sending')
    )
    assert.equal(fetchCalls, 0)
  } finally {
    if (previous.apiKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = previous.apiKey
    if (previous.fallbackModels === undefined) delete process.env.OPENROUTER_FALLBACK_MODELS
    else process.env.OPENROUTER_FALLBACK_MODELS = previous.fallbackModels
    if (previous.retries === undefined) delete process.env.OPENROUTER_RETRIES
    else process.env.OPENROUTER_RETRIES = previous.retries
    if (previous.budget === undefined) delete process.env.BYTECUT_MAX_COST_USD
    else process.env.BYTECUT_MAX_COST_USD = previous.budget
    globalThis.fetch = previous.fetch
  }
})

test('hard ceiling fails closed when model pricing is unavailable', async () => {
  const previous = {
    apiKey: process.env.OPENROUTER_API_KEY,
    fallbackModels: process.env.OPENROUTER_FALLBACK_MODELS,
    retries: process.env.OPENROUTER_RETRIES,
    budget: process.env.BYTECUT_MAX_COST_USD,
    fetch: globalThis.fetch,
  }
  let fetchCalls = 0
  process.env.OPENROUTER_API_KEY = 'test-key'
  process.env.OPENROUTER_FALLBACK_MODELS = ''
  process.env.OPENROUTER_RETRIES = '0'
  process.env.BYTECUT_MAX_COST_USD = '0.10'
  globalThis.fetch = async () => {
    fetchCalls += 1
    throw new Error('Fetch must not be called without model pricing.')
  }

  try {
    await assert.rejects(
      generateWithProvider({
        model: 'model/unpriced',
        messages: [{ role: 'user', content: 'hello' }],
        maxTokens: 100,
        catalog: {},
      }),
      (error) => error.status === 503 && error.message.includes('pricing')
    )
    assert.equal(fetchCalls, 0)
  } finally {
    if (previous.apiKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = previous.apiKey
    if (previous.fallbackModels === undefined) delete process.env.OPENROUTER_FALLBACK_MODELS
    else process.env.OPENROUTER_FALLBACK_MODELS = previous.fallbackModels
    if (previous.retries === undefined) delete process.env.OPENROUTER_RETRIES
    else process.env.OPENROUTER_RETRIES = previous.retries
    if (previous.budget === undefined) delete process.env.BYTECUT_MAX_COST_USD
    else process.env.BYTECUT_MAX_COST_USD = previous.budget
    globalThis.fetch = previous.fetch
  }
})

test('generation is blocked when the hard ceiling is not configured', async () => {
  const previous = {
    apiKey: process.env.OPENROUTER_API_KEY,
    budget: process.env.BYTECUT_MAX_COST_USD,
    fetch: globalThis.fetch,
  }
  let fetchCalls = 0
  process.env.OPENROUTER_API_KEY = 'test-key'
  delete process.env.BYTECUT_MAX_COST_USD
  globalThis.fetch = async () => {
    fetchCalls += 1
    throw new Error('Fetch must not be called without a configured ceiling.')
  }

  try {
    await assert.rejects(
      generateWithProvider({
        model: 'model/test',
        messages: [{ role: 'user', content: 'hello' }],
        catalog: { 'model/test': { pricing: { prompt: '0', completion: '0' } } },
      }),
      (error) => error.status === 503 && error.message.includes('BYTECUT_MAX_COST_USD')
    )
    assert.equal(fetchCalls, 0)
  } finally {
    if (previous.apiKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = previous.apiKey
    if (previous.budget === undefined) delete process.env.BYTECUT_MAX_COST_USD
    else process.env.BYTECUT_MAX_COST_USD = previous.budget
    globalThis.fetch = previous.fetch
  }
})

test('successful generation reports provider cost and remaining ceiling', async () => {
  const previous = {
    apiKey: process.env.OPENROUTER_API_KEY,
    fallbackModels: process.env.OPENROUTER_FALLBACK_MODELS,
    retries: process.env.OPENROUTER_RETRIES,
    budget: process.env.BYTECUT_MAX_COST_USD,
    fetch: globalThis.fetch,
  }
  process.env.OPENROUTER_API_KEY = 'test-key'
  process.env.OPENROUTER_FALLBACK_MODELS = ''
  process.env.OPENROUTER_RETRIES = '0'
  process.env.BYTECUT_MAX_COST_USD = '0.10'
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body)
    assert.deepEqual(body.usage, { include: true })
    return {
      ok: true,
      json: async () => ({
        model: 'model/test',
        choices: [{ message: { content: 'Generated content' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.00002 },
      }),
    }
  }

  try {
    const result = await generateWithProvider({
      model: 'model/test',
      messages: [{ role: 'user', content: 'hello' }],
      maxTokens: 100,
      catalog: {
        'model/test': {
          pricing: { prompt: '0.000001', completion: '0.000002' },
        },
      },
    })
    assert.equal(result.cost.totalUsd, 0.00002)
    assert.equal(result.cost.source, 'provider-reported')
    assert.equal(result.budget.limitUsd, 0.1)
    assert.equal(result.budget.remainingUsd, 0.09998)
  } finally {
    if (previous.apiKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = previous.apiKey
    if (previous.fallbackModels === undefined) delete process.env.OPENROUTER_FALLBACK_MODELS
    else process.env.OPENROUTER_FALLBACK_MODELS = previous.fallbackModels
    if (previous.retries === undefined) delete process.env.OPENROUTER_RETRIES
    else process.env.OPENROUTER_RETRIES = previous.retries
    if (previous.budget === undefined) delete process.env.BYTECUT_MAX_COST_USD
    else process.env.BYTECUT_MAX_COST_USD = previous.budget
    globalThis.fetch = previous.fetch
  }
})

test('empty model output falls back instead of returning success-shaped empty content', async () => {
  const previous = {
    apiKey: process.env.OPENROUTER_API_KEY,
    fallbackModels: process.env.OPENROUTER_FALLBACK_MODELS,
    retries: process.env.OPENROUTER_RETRIES,
    budget: process.env.BYTECUT_MAX_COST_USD,
    fetch: globalThis.fetch,
  }
  process.env.OPENROUTER_API_KEY = 'test-key'
  process.env.OPENROUTER_FALLBACK_MODELS = 'model/fallback'
  process.env.OPENROUTER_RETRIES = '0'
  process.env.BYTECUT_MAX_COST_USD = '0'
  globalThis.fetch = async (_url, options) => {
    const { model } = JSON.parse(options.body)
    return {
      ok: true,
      json: async () => ({
        model,
        choices: [{ message: { content: model === 'model/primary' ? '' : 'Recovered output' } }],
        usage: { prompt_tokens: 0, completion_tokens: 0, cost: 0 },
      }),
    }
  }

  try {
    const result = await generateWithProvider({
      model: 'model/primary',
      messages: [{ role: 'user', content: 'hello' }],
      maxTokens: 10,
      catalog: Object.fromEntries(
        ['model/primary', 'model/fallback', 'openrouter/free'].map((model) => [
          model,
          { pricing: { prompt: '0', completion: '0' } },
        ])
      ),
    })
    assert.equal(result.content, 'Recovered output')
    assert.equal(result.requestedModel, 'model/fallback')
    assert.deepEqual(result.fallbacksUsed, ['model/primary'])
  } finally {
    if (previous.apiKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = previous.apiKey
    if (previous.fallbackModels === undefined) delete process.env.OPENROUTER_FALLBACK_MODELS
    else process.env.OPENROUTER_FALLBACK_MODELS = previous.fallbackModels
    if (previous.retries === undefined) delete process.env.OPENROUTER_RETRIES
    else process.env.OPENROUTER_RETRIES = previous.retries
    if (previous.budget === undefined) delete process.env.BYTECUT_MAX_COST_USD
    else process.env.BYTECUT_MAX_COST_USD = previous.budget
    globalThis.fetch = previous.fetch
  }
})

test('retry attempts reserve against the same hard ceiling', async () => {
  const previous = {
    apiKey: process.env.OPENROUTER_API_KEY,
    fallbackModels: process.env.OPENROUTER_FALLBACK_MODELS,
    retries: process.env.OPENROUTER_RETRIES,
    budget: process.env.BYTECUT_MAX_COST_USD,
    fetch: globalThis.fetch,
  }
  let fetchCalls = 0
  process.env.OPENROUTER_API_KEY = 'test-key'
  process.env.OPENROUTER_FALLBACK_MODELS = ''
  process.env.OPENROUTER_RETRIES = '1'
  process.env.BYTECUT_MAX_COST_USD = '0.0002'
  globalThis.fetch = async () => {
    fetchCalls += 1
    return { ok: false, status: 500, json: async () => ({ error: 'temporary failure' }) }
  }

  try {
    await assert.rejects(
      generateWithProvider({
        model: 'model/test',
        messages: [{ role: 'user', content: 'hello' }],
        maxTokens: 10,
        catalog: {
          'model/test': {
            pricing: { prompt: '0.000001', completion: '0.0000001' },
          },
        },
      }),
      (error) => error.status === 402 && error.message.includes('reserved for earlier attempts')
    )
    assert.equal(fetchCalls, 1)
  } finally {
    if (previous.apiKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = previous.apiKey
    if (previous.fallbackModels === undefined) delete process.env.OPENROUTER_FALLBACK_MODELS
    else process.env.OPENROUTER_FALLBACK_MODELS = previous.fallbackModels
    if (previous.retries === undefined) delete process.env.OPENROUTER_RETRIES
    else process.env.OPENROUTER_RETRIES = previous.retries
    if (previous.budget === undefined) delete process.env.BYTECUT_MAX_COST_USD
    else process.env.BYTECUT_MAX_COST_USD = previous.budget
    globalThis.fetch = previous.fetch
  }
})
