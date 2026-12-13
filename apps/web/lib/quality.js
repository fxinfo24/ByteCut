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

export function stripProse(text) {
  // F-01/F-05: audit spoken prose only. Drop Markdown headings (inc. timestamp
  // headings), YAML front matter, list/metadata lines and timestamps.
  let value = String(text || '')
  if (value.startsWith('---')) {
    const end = value.indexOf('\n---', 3)
    if (end !== -1) value = value.slice(end + 4)
  }
  return value
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim()
      if (!trimmed) return false
      if (/^#{1,6}\s/.test(trimmed)) return false
      if (/^\*\*[^*]+:\*\*/.test(trimmed)) return false
      if (/^\*\s+\*\*[^*]+:\*\*/.test(trimmed)) return false
      if (/estimated length/i.test(trimmed)) return false
      return true
    })
    .map((line) => line.replace(/^\s*[-*>]\s+/, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[\d{1,2}:\d{2}(?::\d{2})?\]/g, ' '))
    .join(' ')
}

export function detectUnsupportedClaims(text, sources = [], { proseOnly = false } = {}) {
  const prose = proseOnly ? stripProse(text) : text
  const sentences = prose
    .split(/(?<=[.!?।])\s+/)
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
  // F-06: Unicode-aware (keeps Bengali etc.): NFKC, lowercase, keep letters/numbers marks.
  return String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim()
}

export function auditText(text, sources = [], options = {}) {
  const prose = options.proseOnly ? stripProse(text) : text
  const unsupportedClaims = detectUnsupportedClaims(text, sources, options)
  const wordCount = countWords(prose)
  return {
    wordCount,
    reading: estimateReadability(prose),
    speaking: estimateSpeakingTime(prose),
    unsupportedClaims,
    status: wordCount === 0
      ? 'insufficient_content'
      : unsupportedClaims.length === 0
        ? 'needs_human_review'
        : 'blocked_pending_sources',
  }
}
