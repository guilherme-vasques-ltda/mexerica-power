// What the person reads when an automatic turn was refused another channel. Full Access is what lets the
// Agent do it, so the step carries a mark the app turns into a way there.
import { WAKING_CHANNEL_TOOLS } from '@/lib/claude-code-preview/unattended-permission'
import { ERROR_COPY, localizedErrorMessage, normalizeLanguage } from '@/mexerica/error-copy'

/** What the Agent wanted in the other channel, or nothing for any other tool. */
export function refusedChannel(tool: string | null): 'post' | 'use' | undefined {
  if (tool === null || !WAKING_CHANNEL_TOOLS.has(tool)) return undefined

  return tool === 'channel_post' ? 'post' : 'use'
}

export function refusedChannelText(wanted: 'post' | 'use', locale?: string | null): string {
  const code = `channel_${wanted}_needs_full_access`

  return localizedErrorMessage(code, ERROR_COPY[code]!.en, normalizeLanguage(locale) ?? 'en')
}
