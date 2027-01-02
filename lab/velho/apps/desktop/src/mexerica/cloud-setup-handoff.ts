import { t } from '../i18n/index.ts'
import { CLOUD_CLIS, cloudCliSetupPrompt } from '../lib/cloudCli.ts'

import { BRAND_NAME, brandText } from './brand.ts'

import type { CloudCliProbe, CloudCliProvider } from '../lib/cloudCli.ts'

/**
 * What the cloud-account shortcut hands the bot. The chat shows only the short
 * sentence; this part is never drawn. Every request to the model rebuilds the
 * full instruction from it (`toUiMessages`), the way a local file's path is.
 */
export type CloudSetupHandoffPart = {
  type: 'cloud-setup-handoff'
  provider: CloudCliProvider
  teamId: string
  probe: CloudCliProbe
  device: { deviceId: string; label: string }
}

export function cloudSetupHandoffPart(
  provider: CloudCliProvider,
  teamId: string,
  probe: CloudCliProbe,
  device: { deviceId: string; label: string },
): CloudSetupHandoffPart {
  return { type: 'cloud-setup-handoff', provider, teamId, probe, device }
}

/** The one line the person sees as their own message, in the app's language. */
export function cloudSetupVisibleText(provider: CloudCliProvider): string {
  return t('Connect my {provider} account to {brand}.', {
    provider: CLOUD_CLIS[provider].label,
    brand: BRAND_NAME,
  })
}

/** The full instruction for the model; its last line keeps the answers in the app's language, which the visible line is already in. */
export function cloudSetupInstruction(part: CloudSetupHandoffPart): string {
  return [
    brandText(cloudCliSetupPrompt(part.provider, part.teamId, part.probe, part.device)),
    'Keep tool call labels and every reply in the language of the visible user message (the app language) unless the user explicitly asks otherwise.',
  ].join('\n\n')
}

export function readCloudSetupHandoff(value: unknown): CloudSetupHandoffPart | null {
  if (!value || typeof value !== 'object') return null
  const part = value as Record<string, unknown>
  const device = part.device as Record<string, unknown> | undefined
  const probe = part.probe as Record<string, unknown> | undefined

  if (
    part.type !== 'cloud-setup-handoff' ||
    typeof part.provider !== 'string' ||
    !Object.hasOwn(CLOUD_CLIS, part.provider) ||
    typeof part.teamId !== 'string' ||
    typeof device?.deviceId !== 'string' ||
    typeof device.label !== 'string' ||
    !probe ||
    typeof probe.installed !== 'boolean'
  )
    return null

  return {
    type: 'cloud-setup-handoff',
    provider: part.provider as CloudCliProvider,
    teamId: part.teamId,
    device: { deviceId: device.deviceId, label: device.label },
    probe: {
      installed: probe.installed,
      command: typeof probe.command === 'string' ? probe.command : null,
      path: typeof probe.path === 'string' ? probe.path : null,
      ...(typeof probe.version === 'string' ? { version: probe.version } : {}),
    },
  }
}
