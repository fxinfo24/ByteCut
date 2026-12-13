const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

function parseLimit(value, name) {
  if (value === undefined || value === null || value === '') return null
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw Object.assign(new Error(`${name} must be a non-negative number.`), { status: 500 })
  }
  return parsed
}

function getBudget(maxCostUsd) {
  const configuredBudget = parseLimit(process.env.BYTECUT_MAX_COST_USD, 'BYTECUT_MAX_COST_USD')
  if (configuredBudget === null) {
    throw Object.assign(
      new Error('BYTECUT_MAX_COST_USD must be set before OpenRouter generation; requests fail closed without a hard ceiling.'),
      { status: 503 }
    )
  }
  const requestedBudget = parseLimit(maxCostUsd, 'maxCostUsd')
  if (requestedBudget === null) return configuredBudget
  return Math.min(configuredBudget, requestedBudget)
}

function pricePerToken(value) {
  if (value === undefined || value === null || value === '') return null
  const price = Number(value)
  return Number.isFinite(price) && price >= 0 ? price : null
}

function normalizeUsage(usage) {
  if (!usage) return { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  return {
    promptTokens: Number(usage.prompt_tokens ?? usage.promptTokens ?? 0),
    completionTokens: Number(usage.completion_tokens ?? usage.completionTokens ?? 0),
    totalTokens: Number(
      usage.total_tokens ??
      usage.totalTokens ??
      (Number(usage.prompt_tokens ?? usage.promptTokens ?? 0) +
        Number(usage.completion_tokens ?? usage.completionTokens ?? 0))
    ),
  }
}

function estimateCost(normalizedUsage, modelPricing, providerCost) {
  const promptPrice = pricePerToken(modelPricing?.prompt)
  const completionPrice = pricePerToken(modelPricing?.completion)
  const cost = Number(providerCost)
  const hasProviderCost = providerCost !== undefined &&
    providerCost !== null &&
    Number.isFinite(cost) &&
    cost >= 0
  if (promptPrice === null || completionPrice === null) {
    if (!hasProviderCost) return null
    return { promptUsd: null, completionUsd: null, totalUsd: cost, source: 'provider-reported' }
  }
  const promptUsd = normalizedUsage.promptTokens * promptPrice
  const completionUsd = normalizedUsage.completionTokens * completionPrice
  return {
    promptUsd,
    completionUsd,
    totalUsd: hasProviderCost ? cost : promptUsd + completionUsd,
    source: hasProviderCost ? 'provider-reported' : 'catalog-estimate',
  }
}

function estimateMaximumCost(messages, maxTokens, modelPricing) {
  const promptPrice = pricePerToken(modelPricing?.prompt)
  const completionPrice = pricePerToken(modelPricing?.completion)
  if (promptPrice === null || completionPrice === null) return null

  const promptTokenUpperBound =
    Buffer.byteLength(JSON.stringify(messages), 'utf8') + messages.length * 16 + 64
  return {
    promptTokenUpperBound,
    totalUsd: promptTokenUpperBound * promptPrice + maxTokens * completionPrice,
  }
}

export function getFallbackModels(primaryModel) {
  const configured = process.env.OPENROUTER_FALLBACK_MODELS
    ?.split(',')
    .map((model) => model.trim())
    .filter(Boolean) || []
  return [...new Set([primaryModel, ...configured, 'openrouter/free'])].filter(Boolean)
}

export async function generateWithProvider({
  model,
  messages,
  temperature = 0.7,
  maxTokens = 4000,
  timeoutMs,
  maxCostUsd,
  catalog = {},
}) {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) {
    throw Object.assign(new Error('OPENROUTER_API_KEY is not configured.'), { status: 503 })
  }

  const baseUrl = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'
  const timeoutRaw = parseLimit(timeoutMs, 'timeoutMs') ??
    parseLimit(process.env.OPENROUTER_TIMEOUT_MS, 'OPENROUTER_TIMEOUT_MS') ?? 120000
  // F-11: clamp; setTimeout overflows to 1ms above 2^31-1.
  const timeout = Math.min(Math.max(timeoutRaw, 1), 2147483647)
  const budget = getBudget(maxCostUsd)
  const retries = parseLimit(process.env.OPENROUTER_RETRIES, 'OPENROUTER_RETRIES') ?? 2
  const outputLimit = Number(maxTokens)
  if (!Number.isSafeInteger(outputLimit) || outputLimit < 1) {
    throw Object.assign(new Error('maxTokens must be a positive integer.'), { status: 400 })
  }
  const attempts = Math.max(1, retries + 1)
  const models = getFallbackModels(model)
  const failures = []
  let reservedCostUsd = 0

  for (const candidate of models) {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const maximumCost = budget === null
        ? null
        : estimateMaximumCost(messages, outputLimit, catalog[candidate]?.pricing)

      if (budget !== null && maximumCost === null) {
        failures.push({
          model: candidate,
          attempt,
          status: 503,
          error: `Cannot enforce BYTECUT_MAX_COST_USD because pricing for ${candidate} is unavailable.`,
        })
        break
      }

      if (
        budget !== null &&
        reservedCostUsd + maximumCost.totalUsd > budget
      ) {
        failures.push({
          model: candidate,
          attempt,
          status: 402,
          error: `Request blocked before sending: worst-case estimated cost $${maximumCost.totalUsd.toFixed(6)} plus $${reservedCostUsd.toFixed(6)} reserved for earlier attempts exceeds the $${budget.toFixed(6)} hard ceiling.`,
          budgetExceeded: true,
        })
        break
      }

      const reservedBeforeAttempt = reservedCostUsd
      if (maximumCost) reservedCostUsd += maximumCost.totalUsd
      const started = Date.now()
      const abortController = new AbortController()
      const timer = setTimeout(() => abortController.abort(), timeout)
      try {
        const upstream = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          signal: abortController.signal,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'http://127.0.0.1:5173',
            'X-Title': process.env.OPENROUTER_APP_NAME || 'ByteCut YouTube Content Engine',
          },
          body: JSON.stringify({
            model: candidate,
            messages,
            temperature,
            max_tokens: outputLimit,
            stream: false,
            usage: { include: true },
          }),
        })

        let payload = {}
        let rawBody = ''
        if (typeof upstream.text === 'function') {
          rawBody = await upstream.text()
          try { payload = JSON.parse(rawBody) } catch { payload = {} }
        } else if (typeof upstream.json === 'function') {
          payload = await upstream.json().catch(() => ({}))
          rawBody = JSON.stringify(payload)
        }
        if (!upstream.ok) {
          throw Object.assign(
            new Error(payload.error?.message || payload.error || `OpenRouter returned ${upstream.status}`),
            { status: upstream.status, retryable: upstream.status >= 429 || upstream.status >= 500 }
          )
        }
        if (!rawBody || !payload.choices) {
          throw Object.assign(new Error(`OpenRouter returned non-JSON output for ${candidate}.`), { status: 502, retryable: true })
        }

        const usage = normalizeUsage(payload.usage)
        const cost = estimateCost(usage, catalog[candidate]?.pricing, payload.usage?.cost)
        const providerReportedCost = Number(payload.usage?.cost)
        const hasProviderReportedCost = payload.usage?.cost !== undefined &&
          payload.usage?.cost !== null &&
          Number.isFinite(providerReportedCost) &&
          providerReportedCost >= 0
        if (budget !== null && !hasProviderReportedCost) {
          throw Object.assign(
            new Error(`OpenRouter did not return a valid provider-reported cost for ${candidate}; the response is rejected because the hard cost ceiling cannot be verified.`),
            { status: 502, retryable: false, budgetViolation: true }
          )
        }
        if (budget !== null && cost === null) {
          throw Object.assign(
            new Error(`OpenRouter did not return usable pricing for ${candidate}; the response is rejected because the hard cost ceiling cannot be verified.`),
            { status: 502, retryable: false, budgetViolation: true }
          )
        }
        if (
          budget !== null &&
          cost.totalUsd + reservedBeforeAttempt > budget
        ) {
          throw Object.assign(
            new Error(`OpenRouter-reported cost $${cost.totalUsd.toFixed(6)} exceeded the remaining hard ceiling of $${(budget - reservedBeforeAttempt).toFixed(6)}. The provider request has already completed; configure an OpenRouter key-level spending limit for a billing-side cap.`),
            { status: 502, retryable: false, budgetViolation: true }
          )
        }

        const content = payload.choices?.[0]?.message?.content
        if (typeof content !== 'string' || !content.trim()) {
          throw Object.assign(
            new Error(`OpenRouter returned no text content for ${candidate}.`),
            { status: 502, retryable: true }
          )
        }

        return {
          content,
          model: payload.model || candidate,
          requestedModel: candidate,
          usage,
          cost,
          latencyMs: Date.now() - started,
          attempts: failures.length + attempt,
          fallbacksUsed: failures.map((failure) => failure.model),
          budget: budget === null
            ? null
            : {
                limitUsd: budget,
                reservedUsd: reservedBeforeAttempt,
                maximumRequestUsd: maximumCost.totalUsd,
                actualCostUsd: cost.totalUsd,
                remainingUsd: Math.max(0, budget - reservedBeforeAttempt - cost.totalUsd),
              },
        }
      } catch (error) {
        const latencyMs = Date.now() - started
        const timeoutError = error.name === 'AbortError'
        const networkError = error instanceof TypeError
        const retryable = timeoutError || networkError || error.retryable || error.status === 429 || error.status >= 500
        failures.push({
          model: candidate,
          attempt,
          status: timeoutError ? 408 : error.status || 502,
          latencyMs,
          error: timeoutError ? `Request exceeded ${timeout}ms timeout.` : error.message,
          budgetViolation: Boolean(error.budgetViolation),
        })

        if (error.budgetViolation) {
          const finalError = new Error(error.message)
          finalError.status = error.status
          finalError.failures = failures
          throw finalError
        }
        if (!retryable || attempt === attempts) break
        await sleep(250 * (2 ** (attempt - 1)))
      } finally {
        clearTimeout(timer)
      }
    }
  }

  const budgetFailure = failures.find((failure) => failure.budgetExceeded)
  const pricingFailure = failures.find((failure) => failure.status === 503)
  const finalError = new Error(
    budgetFailure?.error || pricingFailure?.error || 'All configured models failed.'
  )
  finalError.status = budgetFailure ? 402 : pricingFailure ? 503 : 502
  finalError.failures = failures
  throw finalError
}
