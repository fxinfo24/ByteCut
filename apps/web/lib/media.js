const optionRules = {
  aspectRatio: (value) => typeof value === 'string' && /^\d{1,2}:\d{1,2}$/.test(value),
  durationSeconds: (value) => Number.isInteger(value) && value >= 1 && value <= 600,
  height: (value) => Number.isInteger(value) && value >= 64 && value <= 8192,
  negativePrompt: (value) => typeof value === 'string' && value.length <= 10000,
  quality: (value) => ['low', 'medium', 'high'].includes(value),
  seed: (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff,
  style: (value) => typeof value === 'string' && value.length <= 1000,
  width: (value) => Number.isInteger(value) && value >= 64 && value <= 8192,
}

export function normalizeMediaRequest(kind, prompt, options = {}) {
  if (!['image', 'video'].includes(kind)) {
    throw Object.assign(new Error('kind must be image or video.'), { status: 400 })
  }
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 10000) {
    throw Object.assign(new Error('prompt is required and must be 10000 characters or fewer.'), { status: 400 })
  }
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw Object.assign(new Error('options must be a JSON object.'), { status: 400 })
  }
  for (const [key, value] of Object.entries(options)) {
    const validate = optionRules[key]
    if (!validate) {
      throw Object.assign(new Error(`Unsupported media option: ${key}.`), { status: 400 })
    }
    if (!validate(value)) {
      throw Object.assign(new Error(`Invalid value for media option: ${key}.`), { status: 400 })
    }
  }
  return { ...options, kind, prompt: prompt.trim() }
}

export function selectMediaProvider(kind, environment) {
  const prefix = kind === 'image' ? 'IMAGE' : 'VIDEO'
  return {
    endpoint: environment[`${prefix}_PROVIDER_API_URL`],
    apiKey: environment[`${prefix}_PROVIDER_API_KEY`],
  }
}
