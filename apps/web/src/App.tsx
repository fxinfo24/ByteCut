import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import JSZip from 'jszip'
import './App.css'

type Section = { title: string; body: string }
type Model = {
  id: string
  name: string
  contextLength: number
  free: boolean
  pricing: { prompt?: string; completion?: string }
}

type ProjectSummary = {
  id: string
  title: string
  niche: string
  updated_at: string
}

type ProjectDetails = {
  id: string
  revisions: Array<{
    id: string
    stage: string
    content_json: {
      sectionOutline?: string
      sections?: Section[]
      generated?: boolean
      [key: string]: unknown
    }
    created_at: string
  }>
  assets: Array<{ id: string; kind: string; name: string; revision_id: string | null; content_json: object }>
  comments: Array<{ id: string; body: string; author: string; resolved: number }>
  approvals: Array<{ id: string; stage: string; status: string; reason: string; reviewer: string }>
  timelines: Array<{ id: string; name: string; timeline_json: { tracks: unknown[]; durationSeconds: number } }>
  captionExports: Array<{ id: string; format: string; content: string }>
  sources: Array<{ id: string; claim_text: string; title?: string; url?: string; verified: number; status: string; notes: string }>
  qualityReports: Array<{ id: string; stage: string; status: string; report_json: unknown }>
  blindEvaluations: Array<{ id: string; stage: string; candidate_a: string; candidate_b: string; choice?: string; rationale: string; created_at: string }>
}

type IntegrationStatus = Record<string, {
  configured: boolean
  capabilities: string[]
  budgetConfigured?: boolean
  maxCostUsd?: number | null
}>

const GENERAL_OUTLINE = [
  'Hook',
  'Question or promise',
  'Context',
  'Core explanation',
  'Evidence or example',
  'Practical takeaway',
  'Closing',
].join('\n')
const PREFERRED_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free'

const PSYCHOLOGY_SEED_OUTLINE = [
  'Hook',
  'The visible pattern',
  'What may drive it',
  'Evidence and uncertainty',
  'The cost',
  'Common interpretations',
  'A useful distinction',
  'Practical response',
  'Example in context',
  'Closing reflection',
].join('\n')

function slugify(value: string) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s-]/gu, '')
    .trim().replace(/[\s-]+/g, '-') || 'untitled-video'
}

function parseOutline(value: string) {
  const seen = new Set<string>()
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line || seen.has(line.toLocaleLowerCase())) return false
      seen.add(line.toLocaleLowerCase())
      return true
    })
}

function makeSections(title: string, notes: string, titles: string[]): Section[] {
  const sentences =
    notes
      .replace(/[#*_`[\]()]/g, ' ')
      .replace(/\s+/g, ' ')
      .match(/[^.!?।]+[.!?।]?/g)
      ?.map((sentence) => sentence.trim())
      .filter((sentence) => sentence.length > 20)
      .slice(0, titles.length) ?? []

  return titles.map((sectionTitle, index) => ({
    title: sectionTitle,
    body: index === 0
      ? `Open with a specific question, tension, or promise that is relevant to ${title}.`
      : index === titles.length - 1
        ? `Close by summarizing the central idea and offering one practical next step related to ${title}.`
        : sentences[index - 1] || `Develop ${sectionTitle.toLowerCase()} using clear reasoning, concrete examples, and the source material provided, section by section.`,
  }))
}

function timestamp(index: number) {
  const seconds = index * 36
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function App() {
  const [topic, setTopic] = useState('How to Build a Habit That Lasts')
  const [niche, setNiche] = useState('Practical education')
  const [notes, setNotes] = useState(
    'Use source-backed research, a specific real-world example, and a practical action the viewer can try.'
  )
  const [sectionOutline, setSectionOutline] = useState(GENERAL_OUTLINE)
  const [outlinePreset, setOutlinePreset] = useState('general')
  const [activeTab, setActiveTab] = useState<'Script' | 'Storyboard' | 'Metadata' | 'Review' | 'Profiles' | 'Timeline' | 'Integrations' | 'Analytics'>('Script')
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const TAB_NAMES = ['Script', 'Storyboard', 'Metadata', 'Review', 'Profiles', 'Timeline', 'Integrations', 'Analytics'] as const
  function focusTab(name: (typeof TAB_NAMES)[number]) {
    setActiveTab(name)
    const index = TAB_NAMES.indexOf(name)
    window.setTimeout(() => tabRefs.current[index]?.focus(), 0)
  }
  function onTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, tab: (typeof TAB_NAMES)[number]) {
    const index = TAB_NAMES.indexOf(tab)
    let next: (typeof TAB_NAMES)[number] | null = null
    if (event.key === 'ArrowRight') next = TAB_NAMES[(index + 1) % TAB_NAMES.length]
    else if (event.key === 'ArrowLeft') next = TAB_NAMES[(index - 1 + TAB_NAMES.length) % TAB_NAMES.length]
    else if (event.key === 'Home') next = TAB_NAMES[0]
    else if (event.key === 'End') next = TAB_NAMES[TAB_NAMES.length - 1]
    if (next) { event.preventDefault(); focusTab(next) }
  }
  const [generated, setGenerated] = useState(false)
  const [authenticated, setAuthenticated] = useState(false)
  const [authChecked, setAuthChecked] = useState(false)
  const [accessToken, setAccessToken] = useState('')
  const [hostedMode, setHostedMode] = useState(false)
  const [aiEnabled, setAiEnabled] = useState(false)
  const [freeOnly, setFreeOnly] = useState(true)
  const [models, setModels] = useState<Model[]>([])
  const [model, setModel] = useState('')
  const [providerConfigured, setProviderConfigured] = useState(false)
  const [budgetConfigured, setBudgetConfigured] = useState(false)
  const [maxCostUsd, setMaxCostUsd] = useState<number | null>(null)
  const [generating, setGenerating] = useState(false)
  const [usage, setUsage] = useState<Record<string, number> | null>(null)
  const [generationCost, setGenerationCost] = useState<number | null>(null)
  const [generationBudget, setGenerationBudget] = useState<{ limitUsd: number; remainingUsd: number } | null>(null)
  const [error, setError] = useState('')
  const [aiSections, setAiSections] = useState<Section[] | null>(null)
  const [sectionsStale, setSectionsStale] = useState(false)
  const [userEdited, setUserEdited] = useState(false)
  const [captionFormat, setCaptionFormat] = useState('srt')
  const [channelProfileId, setChannelProfileId] = useState('')
  const [pipelineStage, setPipelineStage] = useState('research')
  const [pipelinePayload, setPipelinePayload] = useState('{"claims":[{"text":"Example claim","source":null,"verified":false}]}')
  const [pipelineMessage, setPipelineMessage] = useState('')
  const [mediaKind, setMediaKind] = useState('image')
  const [mediaPrompt, setMediaPrompt] = useState('')
  const [mediaMessage, setMediaMessage] = useState('')
  const [selectedTimelineId, setSelectedTimelineId] = useState('')
  const [timelineDuration, setTimelineDuration] = useState('390')
  const saveInFlightRef = useRef(false)
  const [projectId, setProjectId] = useState<string | null>(null)
  const projectIdRef = useRef<string | null>(null)
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [saving, setSaving] = useState(false)
  const [revisionNumber, setRevisionNumber] = useState(0)
  const [projectDetails, setProjectDetails] = useState<ProjectDetails | null>(null)
  const [commentText, setCommentText] = useState('')
  const [approvalStage, setApprovalStage] = useState('quality_audit')
  const [approvalStatus, setApprovalStatus] = useState('pending')
  const [approvalReason, setApprovalReason] = useState('')
  const [profiles, setProfiles] = useState<Array<{ id: string; name: string; brand_voice_json: object; characters_json: unknown[]; style_json: object }>>([])
  const [profileName, setProfileName] = useState('')
  const [profileVoice, setProfileVoice] = useState('{}')
  const [profileCharacters, setProfileCharacters] = useState('[]')
  const [profileStyle, setProfileStyle] = useState('{}')
  const [editingProfileId, setEditingProfileId] = useState('')
  const [timelineName, setTimelineName] = useState('Main timeline')
  const [timelineText, setTimelineText] = useState('[]')
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus>({})
  const [ttsText, setTtsText] = useState('')
  const [ttsVoiceId, setTtsVoiceId] = useState('')
  const [youtubeAssetId, setYoutubeAssetId] = useState('')
  const [youtubeTitle, setYoutubeTitle] = useState('')
  const [youtubeDescription, setYoutubeDescription] = useState('')
  const [youtubePrivacy, setYoutubePrivacy] = useState('private')
  const [analyticsVideoId, setAnalyticsVideoId] = useState('')
  const [analyticsStart, setAnalyticsStart] = useState('')
  const [analyticsEnd, setAnalyticsEnd] = useState('')
  const [analyticsResult, setAnalyticsResult] = useState<object | null>(null)
  const [sourceClaim, setSourceClaim] = useState('')
  const [sourceTitle, setSourceTitle] = useState('')
  const [sourceUrl, setSourceUrl] = useState('')
  const [sourceVerified, setSourceVerified] = useState(false)
  const [blindStage, setBlindStage] = useState('script')
  const [blindCandidateA, setBlindCandidateA] = useState('')
  const [blindCandidateB, setBlindCandidateB] = useState('')
  const [blindChoice, setBlindChoice] = useState('')
  const [blindRationale, setBlindRationale] = useState('')

  const outlineTitles = useMemo(() => parseOutline(sectionOutline), [sectionOutline])
  const templateSections = useMemo(
    () => makeSections(topic, notes, outlineTitles),
    [topic, notes, outlineTitles]
  )
  const sections = aiSections ?? templateSections
  const currentRevisionId = projectDetails?.revisions?.[0]?.id || null

  useEffect(() => {
    if (!authenticated || !userEdited) return
    if (!topic.trim() || !notes.trim()) return
    if (saveInFlightRef.current) return
    const timer = window.setTimeout(() => {
      void (async () => {
        if (saveInFlightRef.current) return
        saveInFlightRef.current = true
        setSaving(true)
        try {
          const currentProjectId = projectIdRef.current
          const response = await fetch(
            currentProjectId ? `/api/projects/${currentProjectId}` : '/api/projects',
            {
              method: currentProjectId ? 'PUT' : 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                title: topic,
                niche,
                notes,
                stage: 'autosave',
                content: { topic, niche, notes, sectionOutline, sections, generated },
                author: 'local',
              }),
            }
          )
          const payload = await response.json()
          if (!response.ok) throw new Error(payload.error || 'Could not autosave project.')
          projectIdRef.current = payload.id
          setProjectId(payload.id)
          setRevisionNumber(payload.revisions?.length || 0)
          setProjectDetails(payload)
        } catch (saveError) {
          setError(saveError instanceof Error ? saveError.message : 'Could not autosave project.')
        } finally {
          setSaving(false)
          saveInFlightRef.current = false
        }
      })()
    }, 900)
    return () => window.clearTimeout(timer)
  }, [authenticated, topic, niche, notes, sectionOutline, sections, generated, userEdited])

  useEffect(() => {
    void fetch('/api/status')
      .then((response) => response.json())
      .then((status) => {
        setProviderConfigured(Boolean(status.configured))
        setIntegrationStatus(status.integrations || {})
        setBudgetConfigured(Boolean(status.integrations?.openrouter?.budgetConfigured))
        setMaxCostUsd(status.integrations?.openrouter?.maxCostUsd ?? null)
      })
      .catch(() => setProviderConfigured(false))
    void fetch('/api/session')
      .then((response) => response.json())
      .then((session) => { setHostedMode(Boolean(session.hosted)); setAuthenticated(Boolean(session.authenticated)) })
      .catch(() => setError('Could not connect to the local ByteCut API.'))
      .finally(() => setAuthChecked(true))
  }, [])

  useEffect(() => {
    if (!authenticated) return
    void refreshProjects()
    void refreshProfiles()
  }, [authenticated])

  useEffect(() => {
    if (!authenticated || !providerConfigured) return
    void fetch(`/api/models?free=${freeOnly}`)
      .then(async (response) => {
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Could not load models.')
        setModels(payload.models)
        setModel((current) =>
          payload.models.some((item: Model) => item.id === current)
            ? current
            : payload.models.find((item: Model) => item.id === PREFERRED_MODEL)?.id ||
              payload.models[0]?.id || ''
        )
      })
      .catch((modelError) => setError(modelError instanceof Error ? modelError.message : 'Could not load models.'))
  }, [authenticated, providerConfigured, freeOnly])

  const script = useMemo(
    () => `# ${topic}\n\n* **Niche:** ${niche}\n* **Estimated length:** 6-7 minutes\n\n${sections
      .map((section, index) => `### [${timestamp(index)}] ${section.title}\n\n${section.body}`)
      .join('\n\n')}\n`,
    [topic, niche, sections]
  )

  const storyboard = useMemo(
    () => `# Storyboard: ${topic}\n\n**Canvas:** Warm yellow\n**Style:** 2D flat-vector, thick black outlines\n\n${sections
      .map(
        (section, index) =>
          `## Scene ${index + 1}\n* **Section:** ${section.title}\n* **Prompt:** A clear flat-vector scene illustrating ${section.title.toLowerCase()}: ${section.body}\n* **Camera:** Medium centered shot with a slow push-in\n* **Motion:** One clear visual action, 6-second loop\n* **Text:** Short on-screen phrase highlighting the key idea`
      )
      .join('\n\n')}\n`,
    [topic, sections]
  )

  const metadata = useMemo(
    () => `# Metadata: ${topic}\n\n## Title options\n1. ${topic}\n2. A Practical Guide to ${topic}\n3. What to Know About ${topic}\n\n## Description\nExplore ${topic.toLowerCase()} with a clear explanation, useful examples, and practical next steps.\n\n## Timestamps\n${sections.map((section, index) => `- ${timestamp(index)} - ${section.title}`).join('\n')}\n\n## Comment prompt\nWhat is one question or experience this topic brings up for you?\n`,
    [topic, sections]
  )

  const activeText =
    activeTab === 'Script'
      ? script
      : activeTab === 'Storyboard'
        ? storyboard
        : activeTab === 'Metadata'
          ? metadata
          : activeTab === 'Review'
            ? JSON.stringify(projectDetails?.approvals || [], null, 2)
            : activeTab === 'Profiles'
              ? JSON.stringify(profiles, null, 2)
              : activeTab === 'Timeline'
                ? JSON.stringify(projectDetails?.timelines || [], null, 2)
                : activeTab === 'Analytics'
                  ? JSON.stringify(analyticsResult, null, 2)
                  : JSON.stringify(integrationStatus, null, 2)

  async function downloadPackage() {
    if (!projectId || !currentRevisionId) {
      setError('Save a project revision before exporting.')
      return
    }
    const zip = new JSZip()
    const folderName = slugify(topic)
    zip.file(`${folderName}/script.md`, script)
    zip.file(`${folderName}/storyboard.md`, storyboard)
    zip.file(
      `${folderName}/thumbnail.md`,
      `# Thumbnail Concepts: ${topic}\n\n- Pure white or warm yellow background\n- Giant centered headline\n- One strong behavioral metaphor\n- Brick red highlight word\n`
    )
    zip.file(`${folderName}/metadata.md`, metadata)
    zip.file(
      `${folderName}/project.json`,
      JSON.stringify({ title: topic, niche, sections }, null, 2)
    )
    try {
      const blob = await zip.generateAsync({ type: 'blob' })
      const recordResponse = await fetch(`/api/projects/${projectId}/exports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format: 'zip',
          revisionId: currentRevisionId,
          metadata: {
            artifactName: `${folderName}-package.zip`,
            artifactBytes: blob.size,
            topic,
            niche,
            files: ['script.md', 'storyboard.md', 'thumbnail.md', 'metadata.md', 'project.json'],
          },
        }),
      })
      const payload = await recordResponse.json()
      if (!recordResponse.ok) throw new Error(payload.error || 'Could not verify export prerequisites.')
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${folderName}-package.zip`
      anchor.click()
      URL.revokeObjectURL(url)
      setError('')
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Could not export package.')
    }
  }

  async function pairLocalSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(hostedMode ? { password: accessToken.trim() } : { token: accessToken.trim() }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Could not pair this browser.')
      setAccessToken('')
      setAuthenticated(true)
    } catch (pairError) {
      setError(pairError instanceof Error ? pairError.message : 'Could not pair this browser.')
    }
  }

  async function signOut() {
    const response = await fetch('/api/session', { method: 'DELETE' })
    if (!response.ok) {
      setError('Could not end the local session.')
      return
    }
    setAuthenticated(false)
    setProjects([])
    setProfiles([])
    setProjectDetails(null)
  }

  async function loadFile(file: File) {
    setNotes(await file.text())
  }

  async function refreshProjects() {
    try {
      const response = await fetch('/api/projects')
      const payload = await response.json()
      if (response.ok) setProjects(payload.projects)
    } catch {
      setProjects([])
    }
  }

  async function refreshProfiles() {
    try {
      const response = await fetch('/api/channel-profiles')
      const payload = await response.json()
      if (response.ok) setProfiles(payload.profiles)
    } catch {
      setProfiles([])
    }
  }

  async function saveProject(stage = 'autosave', content?: object) {
    setSaving(true)
    try {
      const body = {
        title: topic,
        niche,
        notes,
        stage,
        content: content || { topic, niche, notes, sectionOutline, sections, generated },
        author: 'local',
      }
      const response = await fetch(
        projectId ? `/api/projects/${projectId}` : '/api/projects',
        {
          method: projectId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      )
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Could not save project.')
      projectIdRef.current = payload.id
      setProjectId(payload.id)
      setRevisionNumber(payload.revisions?.length || 0)
      setProjectDetails(payload)
      await refreshProjects()
      return payload
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save project.')
      return null
    } finally {
      setSaving(false)
    }
  }

  async function openProject(id: string) {
    try {
      const response = await fetch(`/api/projects/${id}`)
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Could not open project.')
      projectIdRef.current = payload.id
      setProjectId(payload.id)
      setTopic(payload.title)
      setNiche(payload.niche)
      setNotes(payload.notes)
      const savedContent = payload.revisions?.[0]?.content_json
      if (typeof savedContent?.sectionOutline === 'string') {
        setSectionOutline(savedContent.sectionOutline)
        setOutlinePreset('custom')
      } else if (Array.isArray(savedContent?.sections)) {
        setSectionOutline(savedContent.sections.map((section: Section) => section.title).join('\n'))
        setOutlinePreset('custom')
      }
      const hasGeneratedRevision = payload.revisions?.some((revision: ProjectDetails['revisions'][number]) =>
        revision.content_json?.generated === true || revision.stage === 'script'
      )
      const restoredSections = savedContent?.sections
      const validSections = Array.isArray(restoredSections) &&
        restoredSections.length > 0 &&
        restoredSections.every((section: Section) =>
          typeof section.title === 'string' && section.title.trim() &&
          typeof section.body === 'string' && section.body.trim()
        )
      setAiSections(hasGeneratedRevision && validSections ? restoredSections : null)
      setGenerated(Boolean(hasGeneratedRevision && validSections))
      setRevisionNumber(payload.revisions?.length || 0)
      setProjectDetails(payload)
      setError('')
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : 'Could not open project.')
    }
  }

  async function refreshProjectDetails() {
    if (!projectId) return
    const response = await fetch(`/api/projects/${projectId}`)
    const payload = await response.json()
    if (response.ok) setProjectDetails(payload)
  }

  async function addComment() {
    if (!projectId || !commentText.trim()) return
    const response = await fetch(`/api/projects/${projectId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: commentText, author: 'local' }),
    })
    if (response.ok) {
      setCommentText('')
      await refreshProjectDetails()
    } else {
      const payload = await response.json()
      setError(payload.error || 'Could not add comment.')
    }
  }

  async function resolveComment(commentId: string, resolved: boolean) {
    const response = await fetch(`/api/comments/${commentId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolved }),
    })
    if (response.ok) await refreshProjectDetails()
  }

  async function submitApproval() {
    if (!projectId) return
    const response = await fetch(`/api/projects/${projectId}/approvals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stage: approvalStage,
        status: approvalStatus,
        reviewer: 'local',
        reason: approvalReason,
      }),
    })
    if (response.ok) {
      setApprovalReason('')
      await refreshProjectDetails()
    } else {
      const payload = await response.json()
      setError(payload.error || 'Could not submit approval.')
    }
  }

  async function addSource() {
    if (!projectId || !sourceClaim.trim()) return
    const response = await fetch(`/api/projects/${projectId}/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        claimText: sourceClaim,
        title: sourceTitle,
        url: sourceUrl,
        verified: sourceVerified,
        status: sourceVerified ? 'verified' : 'pending',
      }),
    })
    const payload = await response.json()
    if (!response.ok) {
      setError(payload.error || 'Could not add source.')
      return
    }
    setSourceClaim('')
    setSourceTitle('')
    setSourceUrl('')
    setSourceVerified(false)
    await refreshProjectDetails()
  }

  async function runQualityAudit() {
    if (!projectId) return
    const saved = await saveProject('script', {
      topic,
      niche,
      notes,
      sectionOutline,
      sections,
      generated,
    })
    const revisionId = saved?.revisions?.[0]?.id
    if (!saved || !revisionId) return
    const response = await fetch(`/api/projects/${saved.id}/quality`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage: 'script', revisionId }),
    })
    const payload = await response.json()
    if (response.status === 401) { setAuthenticated(false); setError('Session expired. Please re-pair.'); return }
    if (!response.ok) {
      setError(payload.error || 'Could not run quality audit.')
      return
    }
    const detailsResponse = await fetch(`/api/projects/${saved.id}`)
    const details = await detailsResponse.json()
    if (detailsResponse.ok) setProjectDetails(details)
  }

  async function saveBlindEvaluation() {
    if (!projectId || !blindCandidateA.trim() || !blindCandidateB.trim() || !blindChoice) return
    const response = await fetch(`/api/projects/${projectId}/blind-evaluations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stage: blindStage,
        candidateA: blindCandidateA,
        candidateB: blindCandidateB,
        choice: blindChoice,
        rationale: blindRationale,
      }),
    })
    const payload = await response.json()
    if (!response.ok) {
      setError(payload.error || 'Could not save blind evaluation.')
      return
    }
    setBlindCandidateA('')
    setBlindCandidateB('')
    setBlindChoice('')
    setBlindRationale('')
    await refreshProjectDetails()
  }

  async function saveProfile() {
    if (!profileName.trim()) return
    try {
      const editing = Boolean(editingProfileId)
      const response = await fetch(editing ? `/api/channel-profiles/${editingProfileId}` : '/api/channel-profiles', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: profileName,
          brandVoice: JSON.parse(profileVoice),
          characters: JSON.parse(profileCharacters),
          style: JSON.parse(profileStyle),
        }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Could not save profile.')
      setEditingProfileId('')
      setProfileName('')
      setProfileVoice('{}')
      setProfileCharacters('[]')
      setProfileStyle('{}')
      await refreshProfiles()
    } catch (profileError) {
      setError(profileError instanceof Error ? profileError.message : 'Invalid profile JSON.')
    }
  }

  function loadProfileForEdit(profile: { id: string; name: string; brand_voice_json: object; characters_json: unknown[]; style_json: object }) {
    setEditingProfileId(profile.id)
    setProfileName(profile.name)
    setProfileVoice(JSON.stringify(profile.brand_voice_json || {}, null, 2))
    setProfileCharacters(JSON.stringify(profile.characters_json || [], null, 2))
    setProfileStyle(JSON.stringify(profile.style_json || {}, null, 2))
  }

  async function deleteProfile(profileId: string, profileNameValue: string) {
    if (!window.confirm(`Delete profile "${profileNameValue}"? This cannot be undone.`)) return
    try {
      const response = await fetch(`/api/channel-profiles/${profileId}`, { method: 'DELETE' })
      if (!response.ok) throw new Error('Could not delete profile.')
      if (editingProfileId === profileId) {
        setEditingProfileId('')
        setProfileName('')
      }
      if (channelProfileId === profileId) setChannelProfileId('')
      await refreshProfiles()
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete profile.')
    }
  }

  async function deleteTimeline(timelineId: string, timelineNameValue: string) {
    if (!window.confirm(`Delete timeline "${timelineNameValue}"? This cannot be undone.`)) return
    try {
      const response = await fetch(`/api/timelines/${timelineId}`, { method: 'DELETE' })
      if (!response.ok) throw new Error('Could not delete timeline.')
      if (selectedTimelineId === timelineId) {
        setSelectedTimelineId('')
        setTimelineName('Main timeline')
        setTimelineText('[]')
        setTimelineDuration('390')
      }
      await refreshProjectDetails()
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete timeline.')
    }
  }

  async function saveTimeline() {
    if (!projectId) return
    try {
      const tracks = JSON.parse(timelineText)
      if (!Array.isArray(tracks)) throw new Error('Timeline JSON must contain a tracks array.')
      const durationSeconds = Number(timelineDuration) || 0
      const url = selectedTimelineId ? `/api/timelines/${selectedTimelineId}` : `/api/projects/${projectId}/timelines`
      const method = selectedTimelineId ? 'PUT' : 'POST'
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: timelineName, tracks, durationSeconds }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Could not save timeline.')
      await refreshProjectDetails()
    } catch (timelineError) {
      setError(timelineError instanceof Error ? timelineError.message : 'Invalid timeline JSON.')
    }
  }

  function loadTimelineForEdit(timeline: { id: string; name: string; timeline_json: { tracks: unknown[]; durationSeconds: number } }) {
    setSelectedTimelineId(timeline.id)
    setTimelineName(timeline.name)
    setTimelineText(JSON.stringify(timeline.timeline_json?.tracks || [], null, 2))
    setTimelineDuration(String(timeline.timeline_json?.durationSeconds || 0))
  }

  async function runPipelineStage() {
    if (!projectId) return
    setPipelineMessage('')
    try {
      const payload = JSON.parse(pipelinePayload)
      const response = await fetch(`/api/projects/${projectId}/pipeline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: pipelineStage, payload, title: topic, niche, notes }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Pipeline stage failed.')
      setPipelineMessage(`Stage "${pipelineStage}" saved (run ${result.id || 'ok'}).`)
      await refreshProjectDetails()
    } catch (e) {
      setPipelineMessage(e instanceof Error ? e.message : 'Invalid pipeline payload JSON.')
    }
  }

  async function generateMediaAsset() {
    if (!projectId || !mediaPrompt.trim()) return
    setMediaMessage('')
    try {
      const response = await fetch('/api/media/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, revisionId: currentRevisionId || undefined, kind: mediaKind, prompt: mediaPrompt }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Media generation failed.')
      setMediaMessage(`Media request recorded for ${mediaKind}.`)
      await refreshProjectDetails()
    } catch (e) {
      setMediaMessage(e instanceof Error ? e.message : 'Media generation failed.')
    }
  }

  async function generateElevenLabsTts() {
    if (!projectId || !ttsText.trim()) return
    const response = await fetch('/api/tts/elevenlabs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId,
        voiceId: ttsVoiceId || 'default',
        text: ttsText,
      }),
    })
    const payload = await response.json()
    if (!response.ok) setError(payload.error || 'ElevenLabs generation failed.')
    else await refreshProjectDetails()
  }

  async function generateLocalTts() {
    if (!projectId || !ttsText.trim()) return
    const response = await fetch('/api/tts/local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, text: ttsText }),
    })
    const payload = await response.json()
    if (!response.ok) setError(payload.error || 'Local TTS failed.')
    else await refreshProjectDetails()
  }

  async function startYouTubeAuth() {
    const response = await fetch('/api/youtube/auth-url')
    const payload = await response.json()
    if (!response.ok) setError(payload.error || 'Could not start YouTube OAuth.')
    else window.open(payload.url, '_blank', 'noopener,noreferrer')
  }

  async function uploadVideoAsset(file: File) {
    if (!projectId || !currentRevisionId) {
      setError('Save a project revision before adding a video asset.')
      return
    }
    try {
      const response = await fetch(
        `/api/projects/${projectId}/assets/videos?revisionId=${encodeURIComponent(currentRevisionId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': file.type },
          body: file,
        }
      )
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Could not add video asset.')
      setYoutubeAssetId(payload.id)
      await refreshProjectDetails()
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Could not add video asset.')
    }
  }

  async function deleteCurrentProject() {
    if (!projectId || !window.confirm('Delete this project? This cannot be undone.')) return
    const res = await fetch(`/api/projects/${projectId}`, { method: 'DELETE' })
    if (res.ok) { setProjectId(null); projectIdRef.current = null; setProjectDetails(null); setAiSections(null); setGenerated(false); await refreshProjects() }
    else setError('Could not delete project.')
  }
  async function assignProfile(profileId: string) {
    setChannelProfileId(profileId)
    if (!projectId) return
    const res = await fetch(`/api/projects/${projectId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: topic, niche, notes, channelProfileId: profileId || null, stage: 'autosave', content: { topic, niche, notes, sectionOutline, sections, generated } }) })
    if (res.ok) await refreshProjectDetails(); else setError('Could not assign profile.')
  }
  async function downloadCaptions() {
    if (!projectId) return
    const cues = sections.map((section, i) => ({ start: i * 36, end: (i + 1) * 36, text: section.body }))
    const res = await fetch(`/api/projects/${projectId}/captions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ format: captionFormat, cues }) })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok) { setError(payload.error || 'Could not create captions.'); return }
    const blob = new Blob([payload.content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url
    a.download = `captions.${captionFormat}`; a.click(); URL.revokeObjectURL(url)
  }
  async function uploadVideoToYouTube() {
    if (!projectId || !currentRevisionId || !youtubeAssetId || !youtubeTitle.trim()) return
    const response = await fetch('/api/youtube/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId,
        revisionId: currentRevisionId,
        assetId: youtubeAssetId,
        title: youtubeTitle,
        description: youtubeDescription,
        privacyStatus: youtubePrivacy,
      }),
    })
    const payload = await response.json()
    if (!response.ok) {
      setError(payload.error || 'Could not upload video to YouTube.')
      return
    }
    setError(payload.videoId ? `Uploaded to YouTube: ${payload.videoId}` : 'Upload recorded.')
    await refreshProjectDetails()
  }

  async function importYouTubeAnalytics() {
    if (!projectId) return
    const response = await fetch('/api/youtube/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId,
        externalVideoId: analyticsVideoId,
        startDate: analyticsStart,
        endDate: analyticsEnd,
      }),
    })
    const payload = await response.json()
    if (!response.ok) setError(payload.error || 'Could not import YouTube analytics.')
    else setAnalyticsResult(payload.metrics)
  }

  async function generateWithAi() {
    if (!providerConfigured) {
      setError('Add OPENROUTER_API_KEY to .env, then restart the ByteCut server.')
      return
    }
    if (!budgetConfigured) {
      setError('Set BYTECUT_MAX_COST_USD in .env to a non-negative amount before OpenRouter generation; requests are blocked when no hard ceiling is configured.')
      return
    }
    if (!model) {
      setError('Select an available OpenRouter model.')
      return
    }
    if (outlineTitles.length < 2 || outlineTitles.length > 20) {
      setError('The outline must contain between 2 and 20 non-empty, unique section titles.')
      return
    }

    setGenerating(true)
    setError('')
    setUsage(null)
    setGenerationCost(null)
    setGenerationBudget(null)
    try {
      const prompt = `Create a YouTube production outline using the user's editable section outline below.

Video topic: ${topic}
Target niche: ${niche}
Source notes:
${notes}

Return only valid JSON with this exact shape:
{"sections":[{"title":"...","body":"..."},...]}

Use each supplied section title exactly once and in the same order:
${outlineTitles.map((title, index) => `${index + 1}. ${title}`).join('\n')}

Write 2-4 substantive sentences per section. Ground factual statements in the source notes, distinguish uncertainty, and do not invent evidence.`
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          projectId,
          stage: 'script',
          messages: [
            {
              role: 'system',
              content:
                'You are a rigorous YouTube research and script editor. Be specific, honest, useful, and avoid unsupported claims.',
            },
            { role: 'user', content: prompt },
          ],
          temperature: 0.6,
          maxTokens: 3500,
        }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Generation failed.')

      const cleaned = payload.content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
      const parsed = JSON.parse(cleaned)
      if (
        !Array.isArray(parsed.sections) ||
        parsed.sections.length !== outlineTitles.length ||
        parsed.sections.some((section: Section, index: number) =>
          typeof section?.title !== 'string' ||
          section.title.trim() !== outlineTitles[index] ||
          typeof section?.body !== 'string' ||
          !section.body.trim()
        )
      ) {
        throw new Error('The model output did not match the current editable section outline.')
      }
      setAiSections(parsed.sections); setSectionsStale(false); setUserEdited(true)
      setUsage(payload.usage)
      setGenerationCost(typeof payload.cost?.totalUsd === 'number' ? payload.cost.totalUsd : null)
      setGenerationBudget(
        payload.budget
          ? { limitUsd: payload.budget.limitUsd, remainingUsd: payload.budget.remainingUsd }
          : null
      )
      setGenerated(true)
      await saveProject('script', {
        topic,
        niche,
        notes,
        sectionOutline,
        sections: parsed.sections,
        generated: true,
        model: payload.model,
        usage: payload.usage,
      })
    } catch (generationError) {
      setError(
        generationError instanceof Error
          ? generationError.message
          : 'Could not generate the package.'
      )
    } finally {
      setGenerating(false)
    }
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">Y</span>
          <div>
            <strong>ByteCut</strong>
            <small>Content Engine</small>
          </div>
        </div>

        <nav>
          <button className="nav-item active">Create</button>
          <button className="nav-item" onClick={() => void refreshProjects()}>
            Projects ({projects.length})
          </button>
          <button className="nav-item">Templates</button>
        </nav>
        {authenticated && (
          <button className="nav-item sign-out-button" onClick={() => void signOut()}>
            Lock ByteCut
          </button>
        )}
        {projects.length > 0 && (
          <div className="project-list" aria-label="Recent projects">
            {projects.slice(0, 5).map((project) => (
              <button
                key={project.id}
                className={projectId === project.id ? 'project-link active' : 'project-link'}
                onClick={() => void openProject(project.id)}
              >
                <span>{project.title}</span>
                <small>{project.niche || 'No niche'}</small>
              </button>
            ))}
          </div>
        )}

        <div className="sidebar-status">
          <span className="status-dot" />
          {saving ? 'Autosaving…' : revisionNumber > 0 ? `${revisionNumber} revision${revisionNumber === 1 ? '' : 's'} saved` : 'Local engine ready'}
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">New production</p>
            <h1>Build a video package</h1>
          </div>
          <button className="download-button" onClick={downloadPackage} disabled={!generated || !projectId || !currentRevisionId}>
            Export package
          </button>
        </header>

        <div className="content-grid">
          <section className="form-card">
            <div className="section-heading">
              <span>01</span>
              <h2>Source material</h2>
            </div>

            <label>
              Video topic
              <input
                value={topic}
                onChange={(event) => {
                  setTopic(event.target.value); setUserEdited(true); if (aiSections) setSectionsStale(true)
                }}
              />
            </label>

            <label>
              Target niche
              <input
                value={niche}
                onChange={(event) => {
                  setNiche(event.target.value); setUserEdited(true); if (aiSections) setSectionsStale(true)
                }}
              />
            </label>

            <label>
              Research or notes
              <textarea
                value={notes}
                onChange={(event) => {
                  setNotes(event.target.value); setUserEdited(true); if (aiSections) setSectionsStale(true)
                }}
                rows={8}
              />
            </label>

            <label>
              Starter outline
              <select
                value={outlinePreset}
                onChange={(event) => {
                  const preset = event.target.value
                  setOutlinePreset(preset)
                  if (preset === 'general') setSectionOutline(GENERAL_OUTLINE)
                  if (preset === 'psychology-seed') setSectionOutline(PSYCHOLOGY_SEED_OUTLINE)
                }}
              >
                <option value="general">General explainer (editable default)</option>
                <option value="psychology-seed">Behavioral psychology (seed example)</option>
                <option value="custom">Custom outline</option>
              </select>
              <textarea
                value={sectionOutline}
                onChange={(event) => {
                  setOutlinePreset('custom')
                  setSectionOutline(event.target.value); setUserEdited(true)
                }}
                placeholder="One section title per line"
                rows={6}
              />
              <small>Editable outline: 2–20 unique section titles. The psychology example is a starter, not a required format.</small>
            </label>

            <label className="file-upload">
              <input
                type="file"
                accept=".md,.txt"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void loadFile(file)
                }}
              />
              Upload Markdown or text
            </label>

            <div className="ai-panel">
              <label className="toggle-row">
                <span>
                  <strong>OpenRouter generation</strong>
                  <small>
                    {!providerConfigured
                      ? 'API key not configured'
                      : budgetConfigured
                        ? `Hard ceiling $${maxCostUsd?.toFixed(4)} per generation`
                        : 'Set BYTECUT_MAX_COST_USD to enable generation'}
                  </small>
                </span>
                <input
                  type="checkbox"
                  checked={aiEnabled}
                  onChange={(event) => setAiEnabled(event.target.checked)}
                />
              </label>

              {aiEnabled && (
                <>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={freeOnly}
                      onChange={(event) => setFreeOnly(event.target.checked)}
                    />
                    Free models only
                  </label>
                  <label>
                    Model
                    <select
                      value={model}
                      onChange={(event) => setModel(event.target.value)}
                      disabled={models.length === 0}
                    >
                      {models.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name || item.id}{item.free ? ' · Free' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>

            {error && <div className="engine-error" role="alert">{error}</div>}
            {usage && (
              <div className="usage-note">
                {usage.totalTokens ? `${usage.totalTokens} tokens` : `${usage.promptTokens || 0} prompt / ${usage.completionTokens || 0} completion`}
                {generationCost !== null ? ` · estimated $${generationCost.toFixed(6)}` : ''}
                {generationBudget ? ` · hard ceiling $${generationBudget.limitUsd.toFixed(6)}, remaining $${generationBudget.remainingUsd.toFixed(6)}` : ''}
              </div>
            )}

            <button
              className="generate-button"
              onClick={() => {
                if (aiEnabled) {
                  void generateWithAi()
                } else {
                  setSectionsStale(false); setUserEdited(true)
                  setGenerated(true)
                  void saveProject('script', {
                    topic,
                    niche,
                    notes,
                    sections: templateSections,
                    generated: true,
                  })
                }
              }}
              disabled={!topic.trim() || !notes.trim() || outlineTitles.length < 2 || outlineTitles.length > 20 || generating || (aiEnabled && (!providerConfigured || !budgetConfigured))}
            >
              {generating ? 'Generating…' : 'Generate production package'}
            </button>
          </section>

          <section className="preview-card">
            <div className="preview-header">
              <div className="tabs" role="tablist" aria-label="Production package">
                {(['Script', 'Storyboard', 'Metadata', 'Review', 'Profiles', 'Timeline', 'Integrations', 'Analytics'] as const).map((tab, tabIndex) => (
                  <button
                    key={tab}
                    ref={(element) => { tabRefs.current[tabIndex] = element }}
                    type="button"
                    role="tab"
                    id={`tab-${tab.toLowerCase()}`}
                    aria-selected={activeTab === tab}
                    aria-controls={`panel-${tab.toLowerCase()}`}
                    tabIndex={activeTab === tab ? 0 : -1}
                    className={activeTab === tab ? 'tab active' : 'tab'}
                    onClick={() => setActiveTab(tab)}
                    onKeyDown={(event) => onTabKeyDown(event, tab)}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              <span className={generated ? 'ready-badge' : 'draft-badge'}>
                {generated ? 'Ready' : 'Draft'}
              </span>
            </div>

            {activeTab === 'Review' ? (
              <div className="review-panel">
                <div className="review-columns">
                  <div>
                    <h3>Comments</h3>
                    <textarea
                      value={commentText}
                      onChange={(event) => setCommentText(event.target.value)}
                      placeholder="Add a review comment"
                      rows={3}
                    />
                    <button className="small-button" onClick={() => void addComment()} disabled={!projectId}>
                      Add comment
                    </button>
                    {(projectDetails?.comments || []).map((comment) => (
                      <div className={comment.resolved ? 'comment-row resolved' : 'comment-row'} key={comment.id}>
                        <strong>{comment.author}</strong>
                        <p>{comment.body}</p>
                        <button onClick={() => void resolveComment(comment.id, !comment.resolved)}>
                          {comment.resolved ? 'Reopen' : 'Resolve'}
                        </button>
                      </div>
                    ))}
                  </div>
                  <div>
                    <h3>Approval gate</h3>
                    <p className="review-help">Quality approval requires a current, unblocked report. Other stages require a validated pipeline run.</p>
                    <label>
                      Stage
                      <select value={approvalStage} onChange={(event) => setApprovalStage(event.target.value)}>
                        {['research', 'hooks', 'script', 'storyboard', 'visual_prompts', 'voiceover', 'thumbnail', 'metadata', 'quality_audit', 'export'].map((stage) => (
                          <option key={stage} value={stage}>{stage}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Decision
                      <select value={approvalStatus} onChange={(event) => setApprovalStatus(event.target.value)}>
                        <option value="pending">Pending</option>
                        <option value="approved">Approved</option>
                        <option value="changes_requested">Changes requested</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    </label>
                    <textarea
                      value={approvalReason}
                      onChange={(event) => setApprovalReason(event.target.value)}
                      placeholder="Review reason"
                      rows={3}
                    />
                    <button className="small-button" onClick={() => void submitApproval()} disabled={!projectId}>
                      Record decision
                    </button>
                  </div>
                </div>

                <section className="review-section">
                  <h3>Pipeline stage run</h3>
                  <p className="review-help">Save a stage result to the server pipeline. Required previous stages must be approved first.</p>
                  <label>Stage
                    <select aria-label="Pipeline stage" value={pipelineStage} onChange={(e) => setPipelineStage(e.target.value)}>
                      {['research','hooks','script','storyboard','visual_prompts','voiceover','thumbnail','metadata','quality_audit','export'].map((st) => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </label>
                  <textarea aria-label="Pipeline payload JSON" value={pipelinePayload} onChange={(e) => setPipelinePayload(e.target.value)} rows={6} />
                  <button className="small-button" onClick={() => void runPipelineStage()} disabled={!projectId}>Run pipeline stage</button>
                  {pipelineMessage && <p className="usage-note" role="status">{pipelineMessage}</p>}
                </section>

                <section className="review-section">
                  <h3>Sources and claim tracking</h3>
                  <p className="review-help">Record evidence for factual claims. Mark a source verified only after checking it yourself.</p>
                  <input
                    value={sourceClaim}
                    onChange={(event) => setSourceClaim(event.target.value)}
                    placeholder="Claim this source supports"
                  />
                  <div className="profile-grid">
                    <input
                      value={sourceTitle}
                      onChange={(event) => setSourceTitle(event.target.value)}
                      placeholder="Source title"
                    />
                    <input
                      value={sourceUrl}
                      onChange={(event) => setSourceUrl(event.target.value)}
                      placeholder="Source URL"
                    />
                  </div>
                  <label className="review-check-label">
                    <input
                      className="review-checkbox"
                      type="checkbox"
                      checked={sourceVerified}
                      onChange={(event) => setSourceVerified(event.target.checked)}
                    />
                    I verified this source
                  </label>
                  <button className="small-button" onClick={() => void addSource()} disabled={!projectId || !sourceClaim.trim()}>
                    Add source
                  </button>
                  {(projectDetails?.sources || []).map((source) => (
                    <div className="profile-row" key={source.id}>
                      <strong>{source.claim_text}</strong>
                      <code>{source.title || source.url || 'Source details not provided'} · {source.verified ? 'Verified by user' : 'Needs verification'}</code>
                      {source.url && <a href={source.url} target="_blank" rel="noreferrer">Open source</a>}
                    </div>
                  ))}
                </section>

                <section className="review-section">
                  <h3>Quality reports</h3>
                  <p className="review-help">Run heuristic readability, speaking-time, and unsupported-claim checks. This is not a factuality guarantee.</p>
                  <button className="small-button" onClick={() => void runQualityAudit()} disabled={!projectId}>
                    Run script quality audit
                  </button>
                  {(projectDetails?.qualityReports || []).map((report) => (
                    <details className="profile-row" key={report.id}>
                      <summary>{report.stage} · {report.status}</summary>
                      <pre className="analytics-result">{JSON.stringify(report.report_json, null, 2)}</pre>
                    </details>
                  ))}
                </section>

                <section className="review-section">
                  <h3>Blind candidate comparison</h3>
                  <p className="review-help">Compare candidates without model names, choose a winner, and record why. ByteCut does not infer or store model identities here.</p>
                  <label>
                    Production stage
                    <select value={blindStage} onChange={(event) => setBlindStage(event.target.value)}>
                      {['hooks', 'script', 'storyboard', 'thumbnail', 'metadata'].map((stage) => (
                        <option key={stage} value={stage}>{stage}</option>
                      ))}
                    </select>
                  </label>
                  <div className="review-columns">
                    <textarea
                      value={blindCandidateA}
                      onChange={(event) => setBlindCandidateA(event.target.value)}
                      placeholder="Candidate A"
                      rows={5}
                    />
                    <textarea
                      value={blindCandidateB}
                      onChange={(event) => setBlindCandidateB(event.target.value)}
                      placeholder="Candidate B"
                      rows={5}
                    />
                  </div>
                  <label>
                    Preferred candidate
                    <select value={blindChoice} onChange={(event) => setBlindChoice(event.target.value)}>
                      <option value="">Choose after comparing</option>
                      <option value="A">Candidate A</option>
                      <option value="B">Candidate B</option>
                      <option value="tie">Tie</option>
                    </select>
                  </label>
                  <textarea
                    value={blindRationale}
                    onChange={(event) => setBlindRationale(event.target.value)}
                    placeholder="What made this candidate stronger?"
                    rows={3}
                  />
                  <button
                    className="small-button"
                    onClick={() => void saveBlindEvaluation()}
                    disabled={!projectId || !blindCandidateA.trim() || !blindCandidateB.trim() || !blindChoice}
                  >
                    Save comparison
                  </button>
                  {(projectDetails?.blindEvaluations || []).map((evaluation) => (
                    <details className="profile-row" key={evaluation.id}>
                      <summary>{evaluation.stage} · Choice: {evaluation.choice || 'not recorded'}</summary>
                      <p><strong>Candidate A</strong></p>
                      <pre className="analytics-result">{evaluation.candidate_a}</pre>
                      <p><strong>Candidate B</strong></p>
                      <pre className="analytics-result">{evaluation.candidate_b}</pre>
                      {evaluation.rationale && <p>Rationale: {evaluation.rationale}</p>}
                    </details>
                  ))}
                </section>
              </div>
            ) : activeTab === 'Profiles' ? (
              <div className="review-panel">
                <h3>Channel profiles</h3>
                <div className="profile-grid">
                  <input
                    value={profileName}
                    onChange={(event) => setProfileName(event.target.value)}
                    placeholder="Profile name"
                  />
                  <textarea value={profileVoice} onChange={(event) => setProfileVoice(event.target.value)} placeholder='Brand voice JSON' rows={4} />
                  <textarea value={profileCharacters} onChange={(event) => setProfileCharacters(event.target.value)} placeholder='Characters JSON' rows={4} />
                  <textarea value={profileStyle} onChange={(event) => setProfileStyle(event.target.value)} placeholder='Style JSON' rows={4} />
                  <button className="small-button" onClick={() => void saveProfile()}>
                    {editingProfileId ? 'Update profile' : 'Create profile'}
                  </button>
                  {editingProfileId && <button className="small-button" onClick={() => { setEditingProfileId(''); setProfileName(''); setProfileVoice('{}'); setProfileCharacters('[]'); setProfileStyle('{}') }}>Cancel edit</button>}
                </div>
                <label>Assign profile to current project
                  <select aria-label="Assign channel profile" value={channelProfileId} onChange={(e) => void assignProfile(e.target.value)}>
                    <option value="">No profile</option>
                    {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
                  </select>
                </label>
                {profiles.map((profile) => (
                  <div className="profile-row" key={profile.id}>
                    <strong>{profile.name}</strong>
                    <code>{JSON.stringify(profile.brand_voice_json)}</code>
                    <button type="button" className="small-button" onClick={() => loadProfileForEdit(profile)}>Edit</button>
                    <button type="button" className="small-button" onClick={() => void deleteProfile(profile.id, profile.name)}>Delete</button>
                  </div>
                ))}
              </div>
            ) : activeTab === 'Timeline' ? (
              <div className="review-panel">
                <h3>Timeline and captions</h3>
                <input
                  value={timelineName}
                  onChange={(event) => setTimelineName(event.target.value)}
                  placeholder="Timeline name"
                />
                <label>Duration (seconds)
                  <input aria-label="Timeline duration seconds" value={timelineDuration} onChange={(e) => setTimelineDuration(e.target.value)} placeholder="390" />
                </label>
                <textarea
                  value={timelineText}
                  onChange={(event) => setTimelineText(event.target.value)}
                  placeholder='[{"name":"Voiceover","start":0,"end":390,"source":"script"}]'
                  rows={8}
                />
                <div className="button-row">
                  <button className="small-button" onClick={() => void saveTimeline()} disabled={!projectId}>
                    {selectedTimelineId ? 'Update timeline' : 'Save timeline'}
                  </button>
                  {selectedTimelineId && <button className="small-button" onClick={() => { setSelectedTimelineId(''); setTimelineName('Main timeline'); setTimelineText('[]'); setTimelineDuration('390') }}>New timeline</button>}
                </div>
                <label>Caption format
                  <select aria-label="Caption format" value={captionFormat} onChange={(e) => setCaptionFormat(e.target.value)}><option value="srt">SRT</option><option value="vtt">VTT</option></select>
                </label>
                <button className="small-button" onClick={() => void downloadCaptions()} disabled={!projectId}>Download captions</button>
                <button className="small-button" onClick={() => void deleteCurrentProject()} disabled={!projectId}>Delete current project</button>
                {(projectDetails?.timelines || []).map((timeline) => (
                  <div className="profile-row" key={timeline.id}>
                    <button type="button" className="profile-row" onClick={() => loadTimelineForEdit(timeline)}>
                      <strong>{timeline.name}</strong>
                      <code>{timeline.timeline_json.tracks.length} tracks · {timeline.timeline_json.durationSeconds}s{selectedTimelineId === timeline.id ? ' (editing)' : ' (click to edit)'}</code>
                    </button>
                    <button type="button" className="small-button" onClick={() => void deleteTimeline(timeline.id, timeline.name)}>Delete</button>
                  </div>
                ))}
              </div>
            ) : activeTab === 'Integrations' ? (
              <div className="review-panel">
                <h3>Production integrations</h3>
                {Object.entries(integrationStatus).map(([name, status]) => (
                  <div className="profile-row" key={name}>
                    <strong>{name}</strong>
                    <code>{status.configured ? 'Configured' : 'Not configured'} · {status.capabilities.join(', ')}</code>
                  </div>
                ))}
                <h3>Media generation</h3>
                <p className="review-help">Uses the configured image/video provider endpoint. The request is recorded as a project asset when the provider responds.</p>
                <label>Media kind
                  <select aria-label="Media kind" value={mediaKind} onChange={(e) => setMediaKind(e.target.value)}>
                    <option value="image">image</option>
                    <option value="video">video</option>
                  </select>
                </label>
                <textarea aria-label="Media prompt" value={mediaPrompt} onChange={(e) => setMediaPrompt(e.target.value)} placeholder="Prompt for the provider" rows={4} />
                <button className="small-button" onClick={() => void generateMediaAsset()} disabled={!projectId || !mediaPrompt.trim()}>Generate media asset</button>
                {mediaMessage && <p className="usage-note" role="status">{mediaMessage}</p>}

                <h3>TTS</h3>
                <input
                  value={ttsVoiceId}
                  onChange={(event) => setTtsVoiceId(event.target.value)}
                  placeholder="ElevenLabs voice ID"
                />
                <textarea
                  value={ttsText}
                  onChange={(event) => setTtsText(event.target.value)}
                  placeholder="Narration text"
                  rows={5}
                />
                <div className="button-row">
                  <button className="small-button" onClick={() => void generateElevenLabsTts()} disabled={!projectId}>
                    Generate ElevenLabs TTS
                  </button>
                  <button className="small-button" onClick={() => void generateLocalTts()} disabled={!projectId}>
                    Generate local TTS
                  </button>
                  <button className="small-button" onClick={() => void startYouTubeAuth()}>
                    Connect YouTube
                  </button>
                </div>
                <h3>YouTube video upload</h3>
                <p className="review-help">Uploads are limited to video assets stored inside this project and require current quality approval.</p>
                <label className="file-upload">
                  <input
                    type="file"
                    accept="video/mp4,video/quicktime,video/x-m4v,video/webm"
                    disabled={!projectId || !currentRevisionId}
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      if (file) void uploadVideoAsset(file)
                      event.currentTarget.value = ''
                    }}
                  />
                  Add local video asset
                </label>
                <label>
                  Video asset
                  <select value={youtubeAssetId} onChange={(event) => setYoutubeAssetId(event.target.value)}>
                    <option value="">Select a video asset for this revision</option>
                    {(projectDetails?.assets || [])
                      .filter((asset) => asset.kind === 'video' && asset.revision_id === currentRevisionId)
                      .map((asset) => (
                        <option key={asset.id} value={asset.id}>{asset.name}</option>
                      ))}
                  </select>
                </label>
                <input
                  value={youtubeTitle}
                  onChange={(event) => setYoutubeTitle(event.target.value)}
                  placeholder="YouTube title"
                  maxLength={100}
                />
                <textarea
                  value={youtubeDescription}
                  onChange={(event) => setYoutubeDescription(event.target.value)}
                  placeholder="YouTube description"
                  rows={4}
                />
                <label>
                  Privacy
                  <select value={youtubePrivacy} onChange={(event) => setYoutubePrivacy(event.target.value)}>
                    <option value="private">Private</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="public">Public</option>
                  </select>
                </label>
                <button
                  className="small-button"
                  onClick={() => void uploadVideoToYouTube()}
                  disabled={!projectId || !currentRevisionId || !youtubeAssetId || !youtubeTitle.trim()}
                >
                  Upload approved video
                </button>
              </div>
            ) : activeTab === 'Analytics' ? (
              <div className="review-panel">
                <h3>YouTube Analytics import</h3>
                <input value={analyticsVideoId} onChange={(event) => setAnalyticsVideoId(event.target.value)} placeholder="YouTube video ID" />
                <input value={analyticsStart} onChange={(event) => setAnalyticsStart(event.target.value)} placeholder="Start date YYYY-MM-DD" />
                <input value={analyticsEnd} onChange={(event) => setAnalyticsEnd(event.target.value)} placeholder="End date YYYY-MM-DD" />
                <button className="small-button" onClick={() => void importYouTubeAnalytics()} disabled={!projectId}>
                  Import analytics
                </button>
                {analyticsResult && (
                  <pre className="analytics-result">{JSON.stringify(analyticsResult, null, 2)}</pre>
                )}
              </div>
            ) : activeTab === 'Script' && generated ? (
              <div>
                {sectionsStale && <p role="status" className="review-help">Inputs changed since generation. Sections are kept; regenerate or save edits to continue.</p>}
                {sections.map((section, index) => (
                  <div key={`${section.title}-${index}`} className="section-editor">
                    <h4>{section.title}</h4>
                    <textarea aria-label={`Edit ${section.title}`} value={section.body} rows={4}
                      onChange={(event) => {
                        const next = sections.map((item, i) => i === index ? { ...item, body: event.target.value } : item)
                        setAiSections(next); setUserEdited(true)
                      }} />
                  </div>
                ))}
                <button className="small-button" onClick={() => { void saveProject('script', { topic, niche, notes, sectionOutline, sections, generated: true }).then(() => setSectionsStale(false)) }}>Save edits as new revision</button>
                <pre className="preview-content">{activeText}</pre>
              </div>
            ) : (
              <div className="empty-preview">
                <div className="empty-icon">↗</div>
                <h2>Your production package will appear here</h2>
                <p>Add a topic and source notes, then generate the script, storyboard, and metadata.</p>
              </div>
            )}
          </section>
        </div>
      </section>
      {authChecked && !authenticated && (
        <div className="pairing-backdrop">
          <form className="pairing-card" onSubmit={(event) => void pairLocalSession(event)}>
            <span className="brand-mark">Y</span>
            <h2>{hostedMode ? 'Sign in to ByteCut' : 'Unlock this ByteCut browser'}</h2>
            <p>
              {hostedMode
                ? 'ByteCut is online. Enter your password to continue. Never share it in chat.'
                : 'ByteCut is local-only. Get the token from the app data directory on this computer, then enter it below. Never share it in chat.'}
            </p>
            {!hostedMode && (
            <details className="pairing-help">
              <summary>How to get the local access token</summary>
              <p>Docker (run from <code>ByteCut/apps/web</code>):</p>
              <pre>docker compose exec -T bytecut node -e &quot;process.stdout.write(require('node:fs').readFileSync('/app/.bytecut/access-token','utf8').trim())&quot;</pre>
              <p>Native app (run from <code>apps/web</code>):</p>
              <pre>node -e &quot;process.stdout.write(require('node:fs').readFileSync('.bytecut/access-token','utf8').trim())&quot;</pre>
              <small>Copy the terminal output into this field. If you set BYTECUT_ACCESS_TOKEN in your .env, use that value instead.</small>
            </details>
            )}
            <label>
              {hostedMode ? 'Password' : 'Local access token'}
              <input
                type="password"
                value={accessToken}
                onChange={(event) => setAccessToken(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            {error && <div className="engine-error" role="alert">{error}</div>}
            <button className="generate-button" type="submit" disabled={!accessToken.trim()}>
              {hostedMode ? 'Sign in' : 'Pair browser'}
            </button>
            <small>{hostedMode ? 'Signing in starts a 12-hour session on this browser.' : 'The token stays on this computer. Pairing grants this browser a 12-hour session.'}</small>
          </form>
        </div>
      )}
    </main>
  )
}

export default App
