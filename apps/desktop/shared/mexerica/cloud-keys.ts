// What a cloud computer's work asks for: the project's keys by name, never a value, and the public
// key they are to be wrapped for. It comes from the server, so main reads it again before acting.
export type CloudKeysAsk = {
  cloudMachineId: string
  askedAt: string
  publicKey: string
  projectId: string
  projectName: string
  taskTitle: string
  items: { id: string; name: string; updatedAt: string }[]
}

/** Why this computer did not give them by itself, which leaves the question to the person. */
export type CloudKeysRefusal = 'off' | 'new_key' | 'expired' | 'limit' | 'other_computer' | 'tried'

export type CloudKeysGiven = { given: true } | { given: false; reason: CloudKeysRefusal }

export type CloudKeysRelease = {
  at: string
  projectId: string
  taskTitle: string
  names: string[]
}

/** "Release on its own" as this computer keeps it: no other device and no server knows of it. */
export type CloudKeysAuto = {
  until: string | null
  names: string[]
  /** What this computer gave by itself, newest first. */
  releases: CloudKeysRelease[]
}

const UUID = /^[a-f0-9-]{36}$/u
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 500) : '')
const isDate = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value))

/** Null for anything that is not a whole request. */
export function parseCloudKeys(value: unknown): CloudKeysAsk | null {
  const ask = value as Partial<Record<keyof CloudKeysAsk, unknown>> | null | undefined

  if (
    !ask ||
    typeof ask !== 'object' ||
    typeof ask.cloudMachineId !== 'string' ||
    !UUID.test(ask.cloudMachineId) ||
    typeof ask.projectId !== 'string' ||
    !UUID.test(ask.projectId) ||
    typeof ask.publicKey !== 'string' ||
    !/^[A-Za-z0-9+/]{43}=$/u.test(ask.publicKey) ||
    !isDate(ask.askedAt) ||
    !Array.isArray(ask.items) ||
    !ask.items.length
  )
    return null
  const items = ask.items.flatMap((entry: unknown) => {
    const item = entry as Partial<CloudKeysAsk['items'][number]> | null

    return typeof item?.id === 'string' &&
      UUID.test(item.id) &&
      typeof item.name === 'string' &&
      NAME.test(item.name) &&
      isDate(item.updatedAt)
      ? [{ id: item.id, name: item.name, updatedAt: item.updatedAt }]
      : []
  })

  // One it cannot show is one the person would not know of.
  if (
    items.length !== ask.items.length ||
    new Set(items.map(({ name }) => name)).size !== items.length
  )
    return null

  return {
    cloudMachineId: ask.cloudMachineId,
    askedAt: ask.askedAt,
    publicKey: ask.publicKey,
    projectId: ask.projectId,
    projectName: text(ask.projectName),
    taskTitle: text(ask.taskTitle),
    items,
  }
}
