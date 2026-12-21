// The machine providers a server announces on its device list (boxProviders) and what each one's
// machines can do. A server from before the list sends nothing, which reads as no providers; an
// entry this app cannot read is left out, and an action it does not know is kept as the server named it.
export type BoxProvider = {
  id: string
  actions: string[]
  ephemeral: boolean
  macos: boolean
  desktop: boolean
}

function provider(entry: unknown): BoxProvider | undefined {
  if (!entry || typeof entry !== 'object') return undefined
  const { id, actions, ephemeral, macos, desktop } = entry as Record<string, unknown>

  if (typeof id !== 'string' || !id || !Array.isArray(actions)) return undefined

  return {
    id,
    actions: actions.filter((action): action is string => typeof action === 'string'),
    ephemeral: ephemeral === true,
    macos: macos === true,
    desktop: desktop === true,
  }
}

export function parseBoxProviders(list: { boxProviders?: unknown }): BoxProvider[] {
  if (!Array.isArray(list.boxProviders)) return []

  return list.boxProviders.flatMap((entry) => provider(entry) ?? [])
}
