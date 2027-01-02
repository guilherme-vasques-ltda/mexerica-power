import { usePiConnections } from '../connect-ai/usePiConnections'

import { chatModelProvider, keyConnectionId } from './chatModelOrigin'
import { providerIcon } from './providerIcon'

import type { ModelChoice } from './modelChoiceGroups'

/** A group's name after the mark of its provider; a connection its owner renamed keeps its card's. */
export function ModelGroupName({
  label,
  first,
}: {
  label: string
  /** A model of the group, which tells the provider; absent when the provider has no mark to show. */
  first?: ModelChoice
}) {
  const { connections } = usePiConnections()
  const connection = first && keyConnectionId(first.value)
  const card = connections.find((row) => row.id === connection)?.card

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {first && providerIcon(chatModelProvider(first.name, first.value), card)}
      <span className="truncate">{label}</span>
    </span>
  )
}
