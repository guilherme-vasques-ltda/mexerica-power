// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const ARGON = 'gemini-4-argon'
const CARBON = 'gemini-4-carbon'
const OPUS_45_CUTOFF = '2027-01-22T00:00:00.000Z'
const OPUS_45 = new Set(['claude-opus-4-5', 'claude-opus-4-5-20251101'])

const GROK_REDIRECTS = new Map([
  ['grok-4-1-fast-reasoning', ['grok-4.3', { effort: 'low' }]],
  ['grok-4-1-fast-non-reasoning', ['grok-4.3', { effort: 'none' }]],
  ['grok-4-fast-reasoning', ['grok-4.3', { effort: 'low' }]],
  ['grok-4-fast-non-reasoning', ['grok-4.3', { effort: 'none' }]],
  ['grok-4-0709', ['grok-4.3']],
  ['grok-code-fast-1', ['grok-4.3']],
  ['grok-3', ['grok-4.3']],
  ['grok-imagine-image-quality', ['grok-imagine-image-2.0', { quality: 'low' }]],
  ['grok-imagine-image-pro', ['grok-imagine-image-2.0', { quality: 'low' }]],
  ['grok-voice-transcribe-1.0', ['grok-voice-transcribe-2.0']],
])
const GROK_ALIASES = new Map([
  ['grok-4.20', 'grok-4.20-0309-reasoning'],
  ['grok-voice-latest', 'grok-voice-3.0'],
])

export function inspectModel(connection, model, now = Date.now()) {
  if (connection === 'google' && model === ARGON)
    return {
      status: 'redirected',
      action: 'confirm',
      effectiveModel: CARBON,
      replacement: CARBON,
    }

  if (connection === 'anthropic' && OPUS_45.has(model)) {
    const retired = now >= Date.parse(OPUS_45_CUTOFF)
    return {
      status: retired ? 'retired' : 'retiring',
      action: retired ? 'block' : 'keep',
      cutoff: OPUS_45_CUTOFF,
      replacement: 'claude-opus-5-5',
    }
  }

  if (connection !== 'xai') return
  const redirect = GROK_REDIRECTS.get(model)
  if (redirect) {
    const [effectiveModel, settings] = redirect
    return {
      status: 'redirected',
      action: 'confirm',
      effectiveModel,
      replacement: effectiveModel,
      ...(settings ? { settings: { ...settings } } : {}),
    }
  }

  const alias = GROK_ALIASES.get(model)
  if (alias) return { status: 'alias', action: 'keep', effectiveModel: alias }
  if (model === 'grok-imagine-image-2.0-low')
    return {
      status: 'result-variant',
      action: 'block',
      effectiveModel: 'grok-imagine-image-2.0',
      replacement: 'grok-imagine-image-2.0',
      settings: { quality: 'low' },
    }
  if (model === 'grok-build-0.1') return { status: 'retired', action: 'block' }
  if (model === 'grok-4.7-fast') return { status: 'unsupported', action: 'block' }
}

export function replacementIfEligible(rule, eligibleModels) {
  const replacement = rule?.replacement
  return replacement && eligibleModels.includes(replacement) ? replacement : undefined
}

export function modelSuggestions(
  connection,
  ids,
  { now = Date.now(), carbonEligible = false } = {},
) {
  const listed = new Set(ids)
  return [...listed].filter((id) => {
    if (connection === 'concentrate-fallback') return id !== ARGON
    if (connection === 'google' && id === CARBON) return carbonEligible
    const rule = inspectModel(connection, id, now)
    return !rule || (rule.status === 'alias' && !listed.has(rule.effectiveModel))
  })
}
