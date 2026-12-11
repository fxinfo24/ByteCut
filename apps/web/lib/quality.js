export function countWords(text) {
  return (text.trim().match(/\S+/g) || []).length
}

export function estimateSpeakingTime(text, wordsPerMinute = 155) {
  const words = countWords(text)
  return {
    words,
    wordsPerMinute,
    seconds: words === 0 ? 0 : Math.round((words / wordsPerMinute) * 60),
  }
}

export function estimateReadability(text) {
  const sentences = (text.match(/[.!?]+/g) || []).length || 1
  const words = countWords(text)
  const syllables = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .reduce((total, word) => total + Math.max(1, (word.match(/[aeiouy]+/g) || []).length), 0)
  const score = 206.835 - 1.015 * (words / sentences) - 84.6 * (syllables / Math.max(words, 1))
  return {
    score: Math.round(score * 10) / 10,
    level:
      score >= 80 ? 'Easy' :
      score >= 60 ? 'Standard' :
      score >= 40 ? 'Difficult' : 'Very difficult',
  }
}

export function detectUnsupportedClaims(text, sources = []) {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)

  return sentences
    .filter((sentence) => {
      if (sentence.length < 35) return false
      const statistical = /\b\d+(?:\.\d+)?%|\b\d+(?:,\d{3})*\b/.test(sentence)
      const definitive = /\b(always|never|everyone|nobody|proven|causes|guarantees)\b/i.test(sentence)
      const causal = /\bbecause\b|\btherefore\b|\bleads to\b/i.test(sentence)
      const normalizedClaim = normalizeClaim(sentence)
      const linkedVerifiedSource = sources.some((source) =>
        Boolean(source.verified) &&
        source.status === 'verified' &&
        normalizeClaim(source.claim_text || source.claimText || '') === normalizedClaim
      )
      return (statistical || definitive || causal) && !linkedVerifiedSource
    })
    .map((sentence) => ({
      sentence,
      reasons: [
        /\b\d+(?:\.\d+)?%|\b\d+(?:,\d{3})*\b/.test(sentence) ? 'contains a statistic' : null,
        /\b(always|never|everyone|nobody|proven|causes|guarantees)\b/i.test(sentence) ? 'contains an absolute claim' : null,
        /\bbecause\b|\btherefore\b|\bleads to\b/i.test(sentence) ? 'contains a causal assertion' : null,
      ].filter(Boolean),
    }))
}

function normalizeClaim(value) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export function validateStage(stage, payload) {
  const text = typeof payload === 'string'
    ? payload
    : JSON.stringify(payload || {})
  const missing = []

  if (!text.trim()) missing.push('Stage output is empty.')
  if (stage === 'script' && text.length < 500) missing.push('Script is shorter than 500 characters.')
  if (stage === 'hooks' && Array.isArray(payload) && payload.length < 3) {
    missing.push('At least 3 hook concepts are required.')
  }
  if (stage === 'storyboard' && Array.isArray(payload) && payload.length < 3) {
    missing.push('At least 3 storyboard scenes are required.')
  }
  if (stage === 'metadata' && typeof payload === 'object') {
    if (!payload.title) missing.push('Metadata title is missing.')
    if (!payload.description) missing.push('Metadata description is missing.')
  }

  return {
    valid: missing.length === 0,
    errors: missing,
  }
}

export function auditText(text, sources = []) {
  const unsupportedClaims = detectUnsupportedClaims(text, sources)
  const wordCount = countWords(text)
  return {
    wordCount,
    reading: estimateReadability(text),
    speaking: estimateSpeakingTime(text),
    unsupportedClaims,
    status: wordCount === 0
      ? 'insufficient_content'
      : unsupportedClaims.length === 0
        ? 'needs_human_review'
        : 'blocked_pending_sources',
  }
}
