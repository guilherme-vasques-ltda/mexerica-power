// This app's own record for the person's private notes (MEP-501): the device fingerprints they
// compared, the note versions and keyring keys this app saw. Every save merges into what the file
// holds now, one at a time, so two operations at once never drop each other's records.
import path from 'node:path'

import { signedIn } from '../../account-request.ts'
import { readYaml, writeYaml } from '../../auth/yaml-file.ts'
import { DESKTOP_CONFIG_PATH } from '../../cli-config-path.ts'
import { fail } from '../../vault/vault.ts'

export type LocalRecord = {
  trusted?: string[]
  seen?: Record<string, number>
  /** Per team, every key this app saw in the keyring, as its check. */
  keys?: Record<string, Record<string, string>>
}

export type LocalState = Awaited<ReturnType<typeof localState>>

let saving: Promise<unknown> = Promise.resolve()

/** Only ever grows: a fingerprint, a newer version or a key seen stays seen. */
export function mergeRecords(stored: LocalRecord, next: LocalRecord): LocalRecord {
  const seen = { ...stored.seen }

  for (const [at, version] of Object.entries(next.seen ?? {}))
    seen[at] = Math.max(seen[at] ?? 0, version)
  const keys = { ...stored.keys }

  for (const [team, checks] of Object.entries(next.keys ?? {}))
    keys[team] = { ...checks, ...keys[team] }

  return {
    trusted: [...new Set([...(stored.trusted ?? []), ...(next.trusted ?? [])])],
    seen,
    keys,
  }
}

export async function localState() {
  const { userId } = await signedIn()

  if (!userId) throw fail('Sign in again to use private notes.')
  const file = path.join(path.dirname(DESKTOP_CONFIG_PATH), `project-notes-${userId}.yaml`)
  const stored = (await readYaml<LocalRecord>(file)) ?? {}
  const save = (next: LocalRecord) => {
    const done = saving.then(async () =>
      writeYaml(file, mergeRecords((await readYaml<LocalRecord>(file)) ?? {}, next)),
    )

    saving = done.catch(() => null)

    return done
  }

  /** The one save that drops records: a team that starts its private notes over. */
  const startTeamOver = (teamId: string, checks: Record<string, string>) => {
    const done = saving.then(async () => {
      const now = (await readYaml<LocalRecord>(file)) ?? {}

      await writeYaml(file, { ...now, keys: { ...now.keys, [teamId]: checks } })
    })

    saving = done.catch(() => null)

    return done
  }

  return {
    userId,
    trusted: new Set(stored.trusted ?? []),
    seen: stored.seen ?? {},
    keys: stored.keys ?? {},
    save,
    startTeamOver,
  }
}
