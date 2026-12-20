// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  publishedProfile,
  resolveCapability,
} from '../../../shared/mexerica/model-profile/index.ts'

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

export function isRetiredAnthropicChat(model: string, now: string): boolean {
  const identity = { provider: 'anthropic', channel: 'messages', model, operation: 'chat' } as const
  const profile = publishedProfile(identity)

  return (
    profile !== undefined &&
    resolveCapability({ ...publicationOnly, identity, profile, now }).reason === 'retired'
  )
}
