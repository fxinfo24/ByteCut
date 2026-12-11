import test from 'node:test'
import assert from 'node:assert/strict'

import {
  auditText,
  detectUnsupportedClaims,
  estimateSpeakingTime,
  validateStage,
} from '../lib/quality.js'

test('speaking time uses a 155 words-per-minute default', () => {
  const result = estimateSpeakingTime('one two three')
  assert.equal(result.words, 3)
  assert.equal(result.wordsPerMinute, 155)
  assert.equal(result.seconds, 1)
})

test('unsupported claim detection flags statistics and absolutes', () => {
  const claims = detectUnsupportedClaims(
    'This approach always causes 40% better outcomes because it fixes every flaw.'
  )
  assert.equal(claims.length, 1)
  assert.ok(claims[0].reasons.length >= 2)
})

test('quality audit with no sources blocks causal and statistical claims', () => {
  const result = auditText('Studies show 90% of people improve because this method always works.')
  assert.equal(result.status, 'blocked_pending_sources')
  assert.equal(result.unsupportedClaims.length, 1)
})

test('quality audit marks empty content as insufficient', () => {
  const result = auditText('')
  assert.equal(result.wordCount, 0)
  assert.equal(result.status, 'insufficient_content')
})

test('unrelated verified sources do not suppress unsupported claims', () => {
  const claim = 'This method always improves outcomes for 40% of people because it changes behavior.'
  const result = detectUnsupportedClaims(claim, [{
    claim_text: 'Cats are furry animals.',
    status: 'verified',
    verified: 1,
    title: 'Unrelated source',
  }])
  assert.equal(result.length, 1)
  assert.equal(result[0].sentence, claim)
})

test('only an exact verified claim-linked source suppresses its claim', () => {
  const verifiedClaim = 'This method always improves outcomes for 40% of people because it changes behavior.'
  const unsupportedClaim = 'This supplement guarantees a 25% increase in focus for everyone.'
  const claims = detectUnsupportedClaims(`${verifiedClaim} ${unsupportedClaim}`, [
    { claim_text: verifiedClaim, status: 'verified', verified: 1 },
  ])
  assert.deepEqual(claims.map((claim) => claim.sentence), [unsupportedClaim])
  assert.equal(detectUnsupportedClaims(verifiedClaim, [
    { claim_text: verifiedClaim, status: 'pending', verified: 0 },
  ]).length, 1)
})

test('stage validation rejects empty and short script output', () => {
  assert.equal(validateStage('script', '').valid, false)
  assert.equal(validateStage('script', 'Too short').valid, false)
  assert.equal(validateStage('metadata', { title: 'Title', description: 'Description' }).valid, true)
})
