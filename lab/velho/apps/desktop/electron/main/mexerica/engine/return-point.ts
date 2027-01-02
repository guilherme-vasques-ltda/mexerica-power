import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'

import { removeDurably, writeDurably } from '../durable-file.ts'

import { containsResponsesMedia } from './responses-request.ts'

type Cipher = { seal: (value: string) => Buffer; open: (value: Buffer) => string }
type Options = {
  /** The app version: another one may change the instructions the history was built on. */
  build: string
  /** Null while the OS has no protected storage; nothing is written then. */
  cipher: () => Cipher | null
  now?: () => number
}
type Conversation = { folder: string; revision: string; conversation: string }
type Place = Conversation & { account: string; scope: string }
type ReturnPoint = { history: unknown[]; toolCalls: string[] }

const directory = 'return-points'
const lifetimeMs = 24 * 60 * 60 * 1000
const clockSkewMs = 5 * 60 * 1000
const sweepMs = 60 * 60 * 1000
const maxBytes = 4 * 1024 * 1024
const maxPoints = 32
const media =
  /"type":"(?:image|image_url|input_image|document|audio|file)"|data:[\w.+-]+\/[\w.+-]+;base64,/u

function folders(parent: string) {
  try {
    return readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    return []
  }
}

function files(dir: string) {
  try {
    return readdirSync(dir).map((name) => {
      const file = path.join(dir, name)

      return { file, savedAt: statSync(file).mtimeMs }
    })
  } catch {
    return []
  }
}

const profilesIn = (root: string) =>
  folders(path.join(root, 'engine-profiles')).flatMap((scope) =>
    folders(path.join(root, 'engine-profiles', scope)).map((name) => ({
      scope,
      folder: path.join(root, 'engine-profiles', scope, name),
    })),
  )

function quietly(change: () => void) {
  try {
    change()
  } catch {
    // The next sweep removes what is left, and an expired or foreign point never opens.
  }
}

/**
 * The exact context a conversation returns to after the app restarts, sealed by the OS and
 * kept beside its AI profile. A point only ever describes a finished turn: it is gone from
 * disk before the next one starts, so a crash midway leaves nothing to resume from.
 * Reading one sends nothing and runs nothing.
 */
export function returnPoints({ build, cipher, now = Date.now }: Options) {
  const target = ({ folder, revision, conversation }: Conversation) => {
    const name = createHash('sha256')
      .update(JSON.stringify([revision, conversation]))
      .digest('hex')

    return path.join(folder, directory, `${name}.sealed`)
  }
  const authority = ({ account, revision, conversation, scope }: Place) =>
    JSON.stringify([1, build, account, revision, conversation, scope])
  const fresh = (savedAt: unknown) =>
    typeof savedAt === 'number' && savedAt <= now() + clockSkewMs && now() - savedAt < lifetimeMs

  function open(place: Place): ReturnPoint | undefined {
    const file = target(place)

    if (statSync(file).size > maxBytes * 2) return
    const text = cipher()?.open(readFileSync(file))

    if (!text) return
    const {
      authority: owner,
      savedAt,
      history,
      toolCalls,
    } = JSON.parse(text) as Record<string, unknown>

    if (
      owner !== authority(place) ||
      !fresh(savedAt) ||
      !Array.isArray(history) ||
      !Array.isArray(toolCalls) ||
      !toolCalls.every((id) => typeof id === 'string')
    )
      return

    return { history, toolCalls }
  }

  function sweep(root: string) {
    for (const { folder } of profilesIn(root))
      for (const { file, savedAt } of files(path.join(folder, directory)))
        if (!file.endsWith('.sealed') || !fresh(savedAt)) quietly(() => rmSync(file))
  }

  return {
    /** Throws when the point cannot be removed: a turn must not start with it still there. */
    drop: (place: Conversation) => removeDurably(target(place)),
    /** For a conversation that ended: nothing resumes it, so a failure can wait for a sweep. */
    discard: (place: Conversation) => quietly(() => removeDurably(target(place))),
    read(place: Place) {
      try {
        const point = open(place)

        if (point) return point
      } catch {
        // Missing, damaged or sealed by another system account: the conversation starts over.
      }
      quietly(() => removeDurably(target(place)))
    },
    save(place: Place, { history, toolCalls }: ReturnPoint) {
      quietly(() => {
        const sealer = cipher()

        if (!sealer) return
        const kept = history.filter(
          (entry) => (entry as { role?: unknown } | null)?.role !== 'system',
        )
        const text = JSON.stringify({
          authority: authority(place),
          savedAt: now(),
          history: kept,
          toolCalls,
        })

        if (Buffer.byteLength(text) > maxBytes || media.test(text) || containsResponsesMedia(kept))
          return
        const file = target(place)

        writeDurably(file, sealer.seal(text))
        const saved = files(path.dirname(file)).sort((a, b) => b.savedAt - a.savedAt)

        for (const old of saved.slice(maxPoints)) quietly(() => rmSync(old.file))
      })
    },
    dropProfile: (folder: string) =>
      quietly(() => rmSync(path.join(folder, directory), { recursive: true, force: true })),
    /** Erases every account's points, or every one but the account of `keep`. */
    forget(root: string, keep?: string) {
      for (const { scope, folder } of profilesIn(root))
        if (scope !== keep)
          quietly(() => rmSync(path.join(folder, directory), { recursive: true, force: true }))
    },
    /** Erases expired points now and every hour. */
    keepSwept(root: string) {
      sweep(root)
      setInterval(() => sweep(root), sweepMs).unref()
    },
    sweep,
  }
}

export type ReturnPoints = ReturnType<typeof returnPoints>
