export const PIPELINE_STAGES = [
  { id: 'research', label: 'Research', required: true },
  { id: 'hooks', label: 'Hook concepts', required: true },
  { id: 'script', label: 'Script', required: true },
  { id: 'storyboard', label: 'Storyboard', required: true },
  { id: 'visual_prompts', label: 'Visual prompts', required: true },
  { id: 'voiceover', label: 'Voiceover', required: false },
  { id: 'thumbnail', label: 'Thumbnail', required: true },
  { id: 'metadata', label: 'Metadata', required: true },
  { id: 'quality_audit', label: 'Quality audit', required: true },
  { id: 'export', label: 'Export', required: true },
]

export function stagePrompt(stage, context) {
  const common = `Topic: ${context.title}\nNiche: ${context.niche}\nNotes:\n${context.notes}`
  const prompts = {
    research:
      `${common}\n\nProduce a research brief with key claims, uncertainties, and source placeholders. Return JSON: {"claims":[{"text":"...","source":null,"verified":false}]}.`,
    hooks:
      `${common}\n\nProduce 6 distinct high-retention hook concepts. Return JSON: {"hooks":[{"text":"...","pattern":"...","risk":"..."}]}.`,
    script:
      `${common}\n\nWrite a structured 6-7 minute script grounded in the approved research and hook. Return JSON: {"sections":[{"title":"...","body":"..."}],"wordCount":0}.`,
    storyboard:
      `${common}\n\nCreate one storyboard scene for every major script section. Return JSON: {"scenes":[{"number":1,"section":"...","prompt":"...","camera":"...","motion":"..." }]}.`,
    visual_prompts:
      `${common}\n\nCreate an image prompt and negative prompt for every storyboard scene. Return JSON: {"prompts":[{"scene":1,"prompt":"...","negativePrompt":"..."}]}.`,
    voiceover:
      `${common}\n\nPrepare the script for narration. Return JSON: {"text":"...","paceWpm":155,"pauses":[{"at":"...","seconds":1.5}]}.`,
    thumbnail:
      `${common}\n\nCreate 3 distinct thumbnail concepts. Return JSON: {"thumbnails":[{"title":"...","visual":"...","highlight":"..."}]}.`,
    metadata:
      `${common}\n\nCreate YouTube metadata. Return JSON: {"title":"...","description":"...","tags":[],"chapters":[],"pinnedComment":"..."}.`,
    quality_audit:
      `${common}\n\nAudit the package for unsupported claims and missing human checkpoints. Return JSON: {"status":"needs_human_review","issues":[],"requiredApprovals":["..."]}.`,
    export:
      `${common}\n\nPrepare an export from an approved persisted revision and project-owned asset. Return JSON with format, revisionId, and artifactId.`,
  }
  if (!prompts[stage]) throw new Error(`Unknown pipeline stage: ${stage}`)
  return prompts[stage]
}

export function validatePipelineStage(stage, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, errors: ['Stage output must be a JSON object.'] }
  }
  if (!PIPELINE_STAGES.some((item) => item.id === stage)) {
    return { valid: false, errors: ['Unknown pipeline stage.'] }
  }

  const errors = []
  const requireArray = (field, minimum = 1, textFields = []) => {
    const items = payload[field]
    if (!Array.isArray(items) || items.length < minimum) {
      errors.push(`${stage} requires at least ${minimum} ${field}.`)
      return
    }
    items.forEach((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        errors.push(`${field}[${index}] must be an object.`)
        return
      }
      for (const textField of textFields) {
        if (typeof item[textField] !== 'string' || !item[textField].trim()) {
          errors.push(`${field}[${index}].${textField} is required.`)
        }
      }
    })
  }

  const requireText = (field) => {
    if (typeof payload[field] !== 'string' || !payload[field].trim()) {
      errors.push(`${field} is required.`)
    }
  }

  switch (stage) {
    case 'research':
      requireArray('claims', 1, ['text'])
      break
    case 'hooks':
      requireArray('hooks', 3, ['text'])
      break
    case 'script':
      requireArray('sections', 1, ['title', 'body'])
      break
    case 'storyboard':
      requireArray('scenes', 1, ['section', 'prompt'])
      break
    case 'visual_prompts':
      requireArray('prompts', 1, ['prompt'])
      break
    case 'voiceover':
      requireText('text')
      break
    case 'thumbnail':
      requireArray('thumbnails', 3, ['title', 'visual'])
      break
    case 'metadata':
      requireText('title')
      requireText('description')
      if (payload.tags !== undefined && !Array.isArray(payload.tags)) errors.push('tags must be an array.')
      break
    case 'quality_audit':
      if (!['needs_human_review', 'blocked_pending_sources', 'passed', 'insufficient_content'].includes(payload.status)) {
        errors.push('quality_audit status is invalid.')
      }
      if (payload.issues !== undefined && !Array.isArray(payload.issues)) errors.push('issues must be an array.')
      break
    case 'export':
      if (!['zip', 'markdown', 'json'].includes(payload.format)) errors.push('format must be zip, markdown, or json.')
      requireText('revisionId')
      requireText('artifactId')
      break
  }

  return { valid: errors.length === 0, errors }
}
