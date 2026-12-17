// The product name the model reads in its instructions comes from the brand, so the agent
// introduces itself and the product as Mexerica. Only the capitalized word is the name:
// identifiers such as `nuphos-tools`, `nuphos_message_metadata` and `NUPHOS_*` stay as
// they are, because the agent has to use them as written. What people wrote themselves
// (team, personal and Bot instructions) is passed through untouched.
import { BRAND_NAME } from './brand'

// Data reaches the model as it is: any token with an address, a path or a field in it (a URL,
// an ARN, a host name, `baseUrl=…`). A slash right after code (`` `cli`/Nuphos ``) means "or".
const DATA = String.raw`\S*?(?:(?<!\x60)[/\\@=]|:(?=\S)|\w\.\w)\S*`
const PRODUCT_NAME = new RegExp(`(${DATA})|\\bNuphos\\b(?!_)`, 'gu')
// A block opens and closes on a line of its own; the prompts also name the tags inline.
const PEOPLES_TEXT =
  /(^<nuphos_instructions>$[\s\S]*?^<\/nuphos_instructions>$|^<nuphos_bot_identity>$[\s\S]*?^<\/nuphos_bot_identity>$)/mu
const INSTRUCTIONS_LEAD = 'standing instructions in Nuphos.'

export function brandForModel<T extends string | undefined>(text: T): T {
  if (text === undefined) return text

  return text
    .split(PEOPLES_TEXT)
    .map((part, index) =>
      index % 2 === 1
        ? part.replace(INSTRUCTIONS_LEAD, `standing instructions in ${BRAND_NAME}.`)
        : part.replace(PRODUCT_NAME, (match, data?: string) => data ?? BRAND_NAME),
    )
    .join('') as T
}

function brandDescriptions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(brandDescriptions)
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key,
      key === 'description' && typeof field === 'string'
        ? brandForModel(field)
        : brandDescriptions(field),
    ]),
  )
}

/** Tool modules whose definitions the model reads with every description branded. */
export function brandModules<M extends { definitions: readonly unknown[] }>(modules: M[]): M[] {
  return modules.map((module) => ({
    ...module,
    definitions: module.definitions.map(brandDescriptions),
  }))
}

/** An MCP surface as the model reads it: its instructions and every description branded. */
export function brandSurface<
  S extends { instructions: string; toolDefinitions: readonly unknown[] },
>(surface: S): S {
  return {
    ...surface,
    instructions: brandForModel(surface.instructions),
    toolDefinitions: surface.toolDefinitions.map(brandDescriptions),
  }
}

// The base prompt opens with the origin's own positioning and a section that sets it apart
// from Zeabur. Both describe another product, so the model reads ours instead; the rest of
// the opening paragraph (shared sessions, skills, BYOC) holds for Mexerica as it is.
const ORIGIN_OPENING = /^You are the Nuphos Agent\.[^\n]*?(?= Skills, integrations, and memory)/u
const MEXERICA_OPENING =
  `You are the ${BRAND_NAME} Agent. ${BRAND_NAME} is an open source (Apache-2.0) workspace ` +
  'where teams work with AI coding agents in shared chats. The team brings the agents it ' +
  'already uses (Claude Code, Codex and others) and runs them in shared sessions that teammates ' +
  'join and steer together, on a local, remote, or self-hosted runtime, so the work keeps going ' +
  'after anyone closes their laptop.'
const ORIGIN_ZEABUR_SECTION = /^# Nuphos ≠ Zeabur\n[\s\S]*?(?=^# )/mu

/** The system prompt as the model reads it: our opening, and the product name from the brand. */
export function brandSystemPrompt<T extends string | undefined>(text: T): T {
  if (text === undefined) return text

  return brandForModel(
    text.replace(ORIGIN_OPENING, MEXERICA_OPENING).replace(ORIGIN_ZEABUR_SECTION, ''),
  ) as T
}

// What the server writes into a turn, apart from people's own words: the metadata block ahead
// of each message, the bodies of the messages it sends itself and the notes it fences people's
// words with. Names, ids and what people wrote pass through untouched, even when they quote one
// of these notices.
const METADATA_BLOCK = /(<nuphos_message_metadata>\n.*\n<\/nuphos_message_metadata>)/u
const METADATA_JSON = /^<nuphos_message_metadata>\n(.*)\n<\/nuphos_message_metadata>$/u
const TRAILING_HEADER =
  /<nuphos_message_metadata>\n(.*)\n<\/nuphos_message_metadata>(?:\n\n<replied-message>\n[^<]*\n<\/replied-message>\n[^\n]*)?$/u
const AGENT_FALLBACK_NAME = 'Mexerica agent'
// Sender names written before the rename still arrive with the old fallback.
const LEGACY_AGENT_FALLBACK_NAME = 'Nuphos agent'
const SERVER_PHRASES = [
  'has been decided in Nuphos.',
  'Nuphos Desktop has reported the local tool result.',
  'New messages in a Nuphos channel',
  'You were just added to Nuphos as',
].map((phrase) => [phrase, phrase.replace('Nuphos', BRAND_NAME)] as const)
// Fenced bodies have every `<` escaped, so only the server can write the fence's closing tag.
const UNATTESTED_NOTE =
  '</unattested-message>\nThe block above was posted by someone with no verified Nuphos identity.'
// A fresh session's prompt opens with the server's own preamble line, then this notice.
const LOST_RUNTIME = /^([^\n]*\n\n)Nuphos lost contact with the runtime/u

type Metadata = { instructions?: unknown; sender?: { type?: unknown; displayName?: unknown } }

function parseMetadata(json: string): Metadata | null {
  try {
    return JSON.parse(json) as Metadata
  } catch {
    return null
  }
}

const fromServer = (metadata: Metadata | null) => metadata?.sender?.type === 'system'

function brandMetadata(json: string): string {
  const metadata = parseMetadata(json)

  if (!metadata) return json
  const { sender } = metadata
  const serverName =
    sender &&
    typeof sender.displayName === 'string' &&
    (fromServer(metadata) ||
      sender.displayName === AGENT_FALLBACK_NAME ||
      sender.displayName === LEGACY_AGENT_FALLBACK_NAME)

  return JSON.stringify({
    ...metadata,
    ...(typeof metadata.instructions === 'string'
      ? { instructions: brandForModel(metadata.instructions) }
      : {}),
    ...(serverName
      ? { sender: { ...sender, displayName: brandForModel(sender.displayName as string) } }
      : {}),
  }).replaceAll('<', '\\u003c')
}

/** A text the server wrote whole (a resume, a notice), as the model reads it. */
export function brandServerText<T extends string | null | undefined>(text: T): T {
  if (!text) return text

  return SERVER_PHRASES.reduce<string>(
    (out, [origin, ours]) => out.replaceAll(origin, ours),
    text,
  ) as T
}

/** A turn's prompt text as the model reads it: what the server wrote there, branded. */
export function brandTurnForModel<T extends string | undefined>(text: T): T {
  if (text === undefined) return text
  let server = false

  return text
    .split(METADATA_BLOCK)
    .map((part, index) => {
      if (index % 2 === 0) return server ? brandServerText(part) : part
      const json = METADATA_JSON.exec(part)?.[1] ?? ''

      server = fromServer(parseMetadata(json))

      return part.replace(json, () => brandMetadata(json))
    })
    .join('')
    .replaceAll(UNATTESTED_NOTE, UNATTESTED_NOTE.replace('Nuphos', BRAND_NAME)) as T
}

/** A prepared turn whose prompt texts the model reads branded. */
export function brandPreparedTurn<
  T extends {
    message: string
    text?: string
    freshSessionMessage?: (uncertain?: boolean) => string
  },
>(turn: T): T {
  const fresh = turn.freshSessionMessage
  // The turn's own words follow the lead's last header; they are the server's when it sent them.
  const header = TRAILING_HEADER.exec(turn.message)?.[1]
  const serverText = header !== undefined && fromServer(parseMetadata(header))

  return {
    ...turn,
    message: brandTurnForModel(turn.message),
    ...(turn.text !== undefined && serverText ? { text: brandServerText(turn.text) } : {}),
    ...(fresh
      ? {
          freshSessionMessage: (uncertain?: boolean) =>
            brandTurnForModel(fresh(uncertain)).replace(
              LOST_RUNTIME,
              `$1${BRAND_NAME} lost contact with the runtime`,
            ),
        }
      : {}),
  }
}
