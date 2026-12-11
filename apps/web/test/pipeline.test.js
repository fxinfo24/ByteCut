import test from 'node:test'
import assert from 'node:assert/strict'

import { validatePipelineStage } from '../lib/pipeline.js'

test('pipeline rejects missing stage fields', () => {
  assert.equal(validatePipelineStage('hooks', {}).valid, false)
  assert.equal(validatePipelineStage('hooks', { hooks: [] }).valid, false)
})

test('pipeline accepts valid hook and metadata stages', () => {
  assert.equal(
    validatePipelineStage('hooks', {
      hooks: [
        { text: 'Why does this happen?' },
        { text: 'What changes if you try this?' },
        { text: 'A practical way to begin.' },
      ],
    }).valid,
    true
  )
  assert.equal(
    validatePipelineStage('metadata', {
      title: 'A useful title',
      description: 'A grounded description',
    }).valid,
    true
  )
})

test('pipeline validates script and export contracts and rejects unknown stages', () => {
  assert.equal(validatePipelineStage('script', {}).valid, false)
  assert.equal(validatePipelineStage('script', {
    sections: [{ title: 'Opening', body: 'A complete section.' }],
  }).valid, true)
  assert.equal(validatePipelineStage('export', {}).valid, false)
  assert.equal(validatePipelineStage('export', {
    format: 'zip',
    revisionId: 'revision-id',
    artifactId: 'asset-id',
  }).valid, true)
  assert.equal(validatePipelineStage('unregistered', {}).valid, false)
})
