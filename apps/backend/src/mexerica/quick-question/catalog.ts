// Which of the person's own AIs may answer a quick question: never a shared or managed one.
import { eligible, names } from '@/mexerica/next-prompt/replies/models'

import type { QuickQuestionConnection, QuickQuestionOffer } from './contract'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

/** Signed in on a computer of the person that is reporting now. */
const connected = ({ local }: LocalRuntimeInstance, userId: string) =>
  local.ownerUserId === userId && !local.shared && local.online && local.signedIn !== false

function connectionOf(
  instance: LocalRuntimeInstance,
  userId: string,
): QuickQuestionConnection | undefined {
  const { id, provider, local } = instance

  if (!connected(instance, userId)) return
  const label = [local.agentLabel, local.deviceLabel].filter(Boolean).join(' · ')

  if (provider === 'claude-code')
    return local.box
      ? undefined
      : { runtimeId: id, label: local.agentLabel ? label : instance.label, models: [] }
  if (!eligible(instance, userId)) return
  const models = [...names(instance)]

  if (models.length) return { runtimeId: id, label: label || instance.label, models }
}

export function quickQuestionCatalog(instances: LocalRuntimeInstance[], userId: string) {
  const usable = instances.flatMap((instance) => {
    const connection = connectionOf(instance, userId)

    return connection ? [{ instance, connection }] : []
  })
  let ai: QuickQuestionOffer['ai'] = 'missing'

  if (usable.length) ai = 'ready'
  else if (instances.some((instance) => connected(instance, userId))) ai = 'unsupported'

  return { ai, usable }
}
