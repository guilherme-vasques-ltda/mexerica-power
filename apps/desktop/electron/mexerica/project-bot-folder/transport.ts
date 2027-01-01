// The project's folder for the project's own Bot (MEP-2839). The server says, with each message its
// person typed, that the conversation may work in it; the app finds the folder and leaves it where the
// Agent's adapter reads it as the message arrives. A message with no such word takes it back first.
import type { LinkedRepo } from '../project-repos/linked.ts'

const META = 'ai.mexerica/projectFolder'
const SESSION = 'dev.openab/sessionMeta'
const MAX_WAIT_MS = 1_500

export type ProjectFolderGrant = {
  userId: string
  teamId: string
  sessionId: string
  projectId: string
  folder: string
  apart: string[]
  expiresAt: number
}

export type ProjectFolderKeeper = {
  /** The folder on this computer, or nothing when the Bot may not have it. */
  find: (grant: ProjectFolderGrant) => Promise<string | undefined>
  /** Which linked folders a message may use, when that has to be asked first. */
  links?: () => (() => Promise<LinkFilter>) | undefined
  /**
   * Gives a conversation its folder, or takes it back; with no conversation, every one's. Without
   * `links`, none the app linked by itself is given.
   */
  keep: (conversation: string | undefined, root?: string, links?: LinkFilter) => void
}

export type LinkFilter = (link: LinkedRepo) => boolean

type Prompt = {
  method?: unknown
  params?: { prompt?: { type?: unknown; text?: unknown }[]; _meta?: Record<string, unknown> }
}

const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0

function granted(value: unknown): ProjectFolderGrant | undefined {
  const grant = value as Partial<ProjectFolderGrant> | null | undefined
  const now = Date.now()

  return grant &&
    [grant.userId, grant.teamId, grant.sessionId, grant.projectId, grant.folder].every(text) &&
    Array.isArray(grant.apart) &&
    grant.apart.every(text) &&
    typeof grant.expiresAt === 'number' &&
    grant.expiresAt > now &&
    grant.expiresAt <= now + 15_000
    ? (grant as ProjectFolderGrant)
    : undefined
}

/** Its session runs in another folder, so the Agent is told where this one is. */
function withFolder(frame: Prompt, folder: string) {
  const { prompt } = frame.params ?? {}
  const last = prompt?.at(-1)

  // A command reaches the Agent alone.
  if (!prompt || (typeof last?.text === 'string' && last.text.trimStart().startsWith('/')))
    return JSON.stringify(frame)
  prompt.unshift({
    type: 'text',
    text: `This project's folder on this computer is ${JSON.stringify(folder)}. For this message you may work in it.`,
  })

  return JSON.stringify(frame)
}

/** The conversation a message is for, as each AI's session names it. */
function conversationOf(meta: Record<string, unknown> | undefined): string | undefined {
  const session = meta?.[SESSION] as
    | {
        claudeCode?: { options?: { env?: Record<string, unknown> } }
        'ai.nuphos/codex'?: { env?: Record<string, unknown> }
        'ai.nuphos/session'?: { env?: Record<string, unknown> }
      }
    | undefined
  const env =
    session?.claudeCode?.options?.env ??
    session?.['ai.nuphos/codex']?.env ??
    session?.['ai.nuphos/session']?.env
  const id = env?.NUPHOS_SESSION_ID

  return text(id) ? id : undefined
}

function read(data: string) {
  if (!data.includes('session/prompt')) return
  let frame: Prompt | null

  try {
    frame = JSON.parse(data) as Prompt | null
  } catch {
    return
  }
  if (frame?.method !== 'session/prompt') return
  const meta = frame.params?._meta
  const conversation = conversationOf(meta)

  if (!meta || !Object.hasOwn(meta, META)) return { conversation, plain: data }
  const grant = granted(meta[META])

  // For this app alone: it never reaches OpenAB, which would keep it.
  Reflect.deleteProperty(meta, META)

  return {
    conversation,
    plain: JSON.stringify(frame),
    given: grant && grant.sessionId === conversation ? { ...grant, frame } : undefined,
  }
}

/** Keeps the order of the frames: one that arrives while the folder is looked for sends the message without it. */
export function projectFolderTransport(
  send: (data: string) => void,
  keeper: ProjectFolderKeeper,
  close: () => void,
) {
  let waiting: (() => void) | undefined
  const deliver = (
    data: string,
    conversation: string | undefined,
    root?: string,
    links?: LinkFilter,
  ) => {
    try {
      keeper.keep(conversation, root, links)
    } catch {
      return close()
    }
    send(data)
  }

  return (data: string) => {
    waiting?.()
    const prompt = read(data)

    if (!prompt) return send(data)
    const { conversation, given, plain } = prompt

    const ask = keeper.links?.()

    if (!given && !ask) return deliver(plain, conversation)
    let root: string | undefined
    let links: LinkFilter | undefined
    const finish = () => {
      if (waiting !== finish) return
      waiting = undefined
      clearTimeout(timer)
      if (given && root && Date.now() < given.expiresAt)
        deliver(withFolder(given.frame, root), conversation, root, links)
      else deliver(plain, conversation, undefined, links)
    }
    const timer = setTimeout(finish, MAX_WAIT_MS)
    const found = async () => {
      if (!given) return
      const { frame: _, ...grant } = given

      root = await keeper.find(grant)
    }
    const asked = async () => {
      links = await ask?.()
    }

    waiting = finish
    void Promise.allSettled([found(), asked()]).then(finish)
  }
}
