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
const PEOPLES_TEXT =
  /(<nuphos_instructions>[\s\S]*?<\/nuphos_instructions>|<nuphos_bot_identity>[\s\S]*?<\/nuphos_bot_identity>)/u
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
// of each message, and the few notices it writes into a message body. Names, ids and the
// message bodies people wrote pass through untouched.
const METADATA_BLOCK = /(<nuphos_message_metadata>\n)(.*)(\n<\/nuphos_message_metadata>)/gu
const AGENT_FALLBACK_NAME = 'Nuphos agent'
const SERVER_PHRASES = [
  'has been decided in Nuphos.',
  'Nuphos Desktop has reported the local tool result.',
  'no verified Nuphos identity.',
  'New messages in a Nuphos channel',
  'You were just added to Nuphos as',
  'Nuphos lost contact with the runtime',
].map((phrase) => [phrase, phrase.replace('Nuphos', BRAND_NAME)] as const)

type Sender = { type?: unknown; displayName?: unknown }

function brandMetadata(json: string): string {
  let metadata: { instructions?: unknown; sender?: Sender }

  try {
    metadata = JSON.parse(json) as typeof metadata
  } catch {
    return json
  }
  const { sender } = metadata
  const serverName =
    sender &&
    typeof sender.displayName === 'string' &&
    (sender.type === 'system' || sender.displayName === AGENT_FALLBACK_NAME)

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

/** A turn's prompt text as the model reads it: what the server wrote there, branded. */
export function brandTurnForModel<T extends string | undefined>(text: T): T {
  if (text === undefined) return text
  const blocks = text.replace(
    METADATA_BLOCK,
    (_match, open: string, json: string, close: string) => open + brandMetadata(json) + close,
  )

  return SERVER_PHRASES.reduce((out, [origin, ours]) => out.replaceAll(origin, ours), blocks) as T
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

  return {
    ...turn,
    message: brandTurnForModel(turn.message),
    ...(turn.text === undefined ? {} : { text: brandTurnForModel(turn.text) }),
    ...(fresh
      ? { freshSessionMessage: (uncertain?: boolean) => brandTurnForModel(fresh(uncertain)) }
      : {}),
  }
}

/** A standing-instructions update as the model reads it. */
export function brandInstructionsUpdate<T extends { text: string }>(update: T): T {
  return { ...update, text: brandForModel(update.text) }
}
