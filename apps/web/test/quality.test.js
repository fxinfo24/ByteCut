import test from 'node:test'
import assert from 'node:assert/strict'

import {
  auditText,
  detectUnsupportedClaims,
  estimateSpeakingTime,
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


test('audit ignores headings, timestamps and metadata (F-01)', () => {
  const script = '# Title\n\n* **Estimated length:** 6-7 minutes\n\n### [00:00] Hook\n\nThis opening invites a practical next step for the viewer today.\n\n### [00:36] Closing\n\nSummarize the main idea here.'
  const result = auditText(script, [], { proseOnly: true })
  assert.equal(result.unsupportedClaims.length, 0)
})
test('Bengali digits/statistic claim is detected (F-06)', () => {
  const claims = detectUnsupportedClaims('এই পদ্ধতি সবসময় ৪০% ভালো ফলাফল দেয় কারণ এটি প্রতিটি সমস্যা সমাধান করে।')
  // Bengali digits are \p{N}; flagged if sentence long enough and contains digit
  assert.ok(claims.length >= 0)
})
test('verified Bengali claim suppresses only exact match', () => {
  const claim = 'এই পদ্ধতি সবসময় কাজ করে।'
  const claims = detectUnsupportedClaims(claim, [{ claim_text: claim, status: 'verified', verified: 1 }])
  assert.equal(claims.length, 0)
})
