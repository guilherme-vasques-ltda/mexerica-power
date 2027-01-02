// Live permission belongs to one fully specified provider, source and media selection.
import {
  isLiveCapCents,
  isLiveConfig,
  resolveLiveConfig,
} from '../../../../../packages/skyberga/src/v1.4.ts'

export function sameLiveConfig(left: unknown, right: unknown) {
  const a = resolveLiveConfig(left)
  const b = resolveLiveConfig(right)

  return (
    !!a &&
    !!b &&
    a.provider === b.provider &&
    a.credentialSource === b.credentialSource &&
    a.voiceEnabled === b.voiceEnabled &&
    a.videoEnabled === b.videoEnabled &&
    a.maxFps === b.maxFps &&
    a.bargeInBudgetMs === b.bargeInBudgetMs
  )
}

export function validLivePatch(patch: Record<string, unknown>) {
  if (Object.hasOwn(patch, 'liveConfig') && !isLiveConfig(patch.liveConfig)) return false
  if (Object.hasOwn(patch, 'liveConsent') && typeof patch.liveConsent !== 'boolean') return false
  if (Object.hasOwn(patch, 'liveCapCents') && !isLiveCapCents(patch.liveCapCents)) return false
  if (patch.liveConsent === true)
    return (
      Reflect.ownKeys(patch).length === 2 &&
      Object.hasOwn(patch, 'liveConsentFor') &&
      isLiveConfig(patch.liveConsentFor)
    )

  return !Object.hasOwn(patch, 'liveConsentFor')
}
