// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { publishedProfile, resolveCapability } from './model-profile/index.ts'

const publicationOnly = {
  scope: {
    team: '',
    person: '',
    target: { kind: 'device', reference: '' },
    binding: '',
    bindingRevision: '',
    credentialRevision: '',
    termsRevision: '',
  },
  delivery: { client: '', adapter: '', session: '' },
} as const

export type AnthropicRetirement = { retired: true } | { retired: false; at: string }

/** What the published profile says about a chat model on the direct Anthropic API, if anything. */
export function anthropicChatRetirement(
  model: string,
  now: string,
): AnthropicRetirement | undefined {
  const identity = { provider: 'anthropic', channel: 'messages', model, operation: 'chat' } as const
  const profile = publishedProfile(identity)

  if (!profile) return
  if (resolveCapability({ ...publicationOnly, identity, profile, now }).reason === 'retired')
    return { retired: true }
  const at = profile.withdrawals
    ?.filter((item) => item.region === undefined && Date.parse(item.effectiveAt) > Date.parse(now))
    .map((item) => item.effectiveAt)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0]

  return at ? { retired: false, at } : undefined
}
