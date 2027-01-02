// "Release on its own" for a project, kept on this computer alone. The server can neither turn it on
// nor widen it: it holds for the key names the person saw then, for a while, and for a few computers
// an hour. A server someone took over could still ask for those names while it is on.
import path from 'node:path'

import { readYaml, writeYaml } from '../../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../../cli-config-path.ts'

import type {
  CloudKeysAsk,
  CloudKeysAuto,
  CloudKeysRefusal,
  CloudKeysRelease,
} from '../../../shared/mexerica/cloud-keys.ts'

const HOUR_MS = 60 * 60_000

export const AUTO_LASTS_MS = 30 * 24 * HOUR_MS
export const AUTO_PER_HOUR = 5
const KEPT = 100

type Kept = {
  projects?: Partial<Record<string, { names: string[]; until: string }>>
  releases?: (CloudKeysRelease & { cloudMachineId: string; askedAt: string; publicKey: string })[]
}

export type AutoStore = {
  read: (userId: string) => Promise<Kept>
  write: (userId: string, kept: Kept) => Promise<void>
}

const fileOf = (userId: string) =>
  path.join(path.dirname(DESKTOP_CONFIG_PATH), `cloud-keys-${userId}.yaml`)

const live: AutoStore = {
  read: async (userId) => (await readYaml<Kept>(fileOf(userId))) ?? {},
  write: (userId, kept) => writeYaml(fileOf(userId), kept),
}

export function cloudKeysAuto(store = live, now = () => Date.now()) {
  let last: Promise<unknown> = Promise.resolve()

  /** One at a time, so two requests at once both count. */
  function inTurn<T>(act: () => Promise<T>): Promise<T> {
    const done = last.then(act)

    last = done.catch(() => null)

    return done
  }

  const view = ({ projects = {}, releases = [] }: Kept, projectId: string): CloudKeysAuto => {
    const kept = projects[projectId]
    const on = kept && Date.parse(kept.until) > now() ? kept : null

    return {
      until: on?.until ?? null,
      names: on?.names ?? [],
      releases: releases
        .filter((one) => one.projectId === projectId)
        .map(({ at, taskTitle, names }) => ({ at, projectId, taskTitle, names }))
        .toReversed(),
    }
  }

  function refusal({ projects = {}, releases = [] }: Kept, ask: CloudKeysAsk) {
    const on = projects[ask.projectId]

    if (!on) return 'off'
    if (Date.parse(on.until) <= now()) return 'expired'
    if (ask.items.some(({ name }) => !on.names.includes(name))) return 'new_key'
    if (
      releases.some(
        (one) => one.cloudMachineId === ask.cloudMachineId && one.publicKey !== ask.publicKey,
      )
    )
      return 'other_computer'
    if (
      releases.some(
        (one) => one.cloudMachineId === ask.cloudMachineId && one.askedAt === ask.askedAt,
      )
    )
      return 'tried'
    const lately = releases.filter((one) => now() - Date.parse(one.at) < HOUR_MS)

    return lately.length >= AUTO_PER_HOUR ? 'limit' : null
  }

  return {
    read: async (userId: string, projectId: string) => view(await store.read(userId), projectId),

    set: (userId: string, projectId: string, names: string[] | null) =>
      inTurn(async () => {
        const { projects = {}, ...rest } = await store.read(userId)
        const { [projectId]: _was, ...others } = projects
        const until = new Date(now() + AUTO_LASTS_MS).toISOString()
        const kept = {
          ...rest,
          projects: names ? { ...others, [projectId]: { names, until } } : others,
        }

        await store.write(userId, kept)

        return view(kept, projectId)
      }),

    /** Written down before anything is given, so what is given is always on record here. */
    take: (userId: string, ask: CloudKeysAsk): Promise<CloudKeysRefusal | null> =>
      inTurn(async () => {
        const kept = await store.read(userId)
        const refused = refusal(kept, ask)

        if (refused) return refused
        const release = {
          at: new Date(now()).toISOString(),
          projectId: ask.projectId,
          taskTitle: ask.taskTitle,
          names: ask.items.map(({ name }) => name),
          cloudMachineId: ask.cloudMachineId,
          askedAt: ask.askedAt,
          publicKey: ask.publicKey,
        }

        await store.write(userId, {
          ...kept,
          releases: [...(kept.releases ?? []), release].slice(-KEPT),
        })

        return null
      }),
  }
}
