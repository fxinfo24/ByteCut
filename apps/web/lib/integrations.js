export function integrationStatus() {
  const costBudgetValue = process.env.BYTECUT_MAX_COST_USD
  const costBudget = costBudgetValue ? Number(costBudgetValue) : null
  const costBudgetConfigured = costBudget !== null &&
    Number.isFinite(costBudget) &&
    costBudget >= 0

  return {
    openrouter: {
      configured: Boolean(process.env.OPENROUTER_API_KEY),
      budgetConfigured: costBudgetConfigured,
      maxCostUsd: costBudgetConfigured ? costBudget : null,
      capabilities: ['chat', 'model-discovery', 'usage'],
    },
    elevenlabs: {
      configured: Boolean(process.env.ELEVENLABS_API_KEY),
      capabilities: ['tts'],
    },
    localTts: {
      configured: Boolean(process.env.BYTECUT_LOCAL_TTS_COMMAND),
      capabilities: ['tts'],
    },
    image: {
      configured: Boolean(process.env.IMAGE_PROVIDER_API_KEY),
      capabilities: ['image-generation'],
    },
    video: {
      configured: Boolean(process.env.VIDEO_PROVIDER_API_KEY),
      capabilities: ['video-generation'],
    },
    youtube: {
      configured: Boolean(
        process.env.YOUTUBE_CLIENT_ID &&
        process.env.YOUTUBE_CLIENT_SECRET &&
        process.env.YOUTUBE_REFRESH_TOKEN
      ),
      capabilities: ['upload', 'analytics'],
    },
    postgres: {
      configured: false,
      migrationConfigured: Boolean(process.env.POSTGRES_URL),
      runtime: 'sqlite',
      capabilities: ['schema-migration-only'],
    },
  }
}
