// Mexerica: two kinds of session in which Pi cannot act, asked for by the session's env. One with no
// tools at all answers a text (MEXERICA_TOOLLESS_TURN); one whose plan waits for approval only reads
// (MEXERICA_PLAN_FIRST). The adapter's version says this runtime has both (prepare.mjs).
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PI_TURN_PROFILE = fileURLToPath(import.meta.url)

const TOOLLESS = 'MEXERICA_TOOLLESS_TURN'
const PLAN = 'MEXERICA_PLAN_FIRST'
const READS = ['read', 'grep', 'find', 'ls']
const FILES = 'MEXERICA_PROJECT_FILES'
const STAGE = 'MEXERICA_PROJECT_STAGE'
// Added by mexerica/project-files/pi.mjs over this computer's own copy.
const named = (names) => names.map((name) => `mcp__mexerica_files__${name}`)
const PROJECT_READS = named(['read_file', 'list_files', 'search_text'])
const PROJECT_WRITES = named(['write_file', 'edit_file'])
const LEFT_BEHIND_MS = 60 * 60 * 1000

export const piToolless = (env) => env?.[TOOLLESS] === '1'

/** The profile a session asks for, as the env its Pi starts with. */
export const piProfileEnv = (session) => ({
  ...Object.fromEntries([TOOLLESS, PLAN].map((name) => [name, session?.[name] === '1' ? '1' : ''])),
  // Which project a toolless turn may read; empty for every other, whatever the runtime env says.
  [FILES]: session?.[TOOLLESS] === '1' ? (session[FILES] ?? '') : '',
  // The request it may prepare changes for, which only a confirmation in the app saves.
  [STAGE]: session?.[TOOLLESS] === '1' ? (session[STAGE] ?? '') : '',
})

const toollessHomes = (runtimeHome) => join(runtimeHome, '.pi', 'mexerica-toolless')

/** A home for one toolless session: no other session's settings, servers or history are in it. */
export function piToollessHome(runtimeHome) {
  const homes = toollessHomes(runtimeHome)
  mkdirSync(homes, { recursive: true, mode: 0o700 })
  for (const name of readdirSync(homes)) {
    const old = join(homes, name)
    const at = statSync(old, { throwIfNoEntry: false })?.mtimeMs
    if (at && Date.now() - at > LEFT_BEHIND_MS) rmSync(old, { recursive: true, force: true })
  }
  return mkdtempSync(join(homes, 'turn-'))
}

/** Takes the session's home away once its Pi ended. */
export function closePiToolless(env) {
  if (piToolless(env) && env.MEXERICA_TOOLLESS_HOME)
    rmSync(env.MEXERICA_TOOLLESS_HOME, { recursive: true, force: true, maxRetries: 3 })
}

/** A toolless session is new every time and names no server. */
export function checkPiToolless(env, { method, params }) {
  if (!piToolless(env)) return
  if (method !== 'session/new') throw new Error('A toolless turn starts a new session every time.')
  if (params?.mcpServers?.length) throw new Error('A toolless turn accepts no MCP servers.')
}

/** A text goes only to the model asked for: Pi's own choice may be another account's to pay. */
export function checkPiToollessModel(env, params, result) {
  const asked = params?._meta?.['ai.nuphos/runtimeDefaults']?.model
  if (!piToolless(env) || !asked || asked === 'default') return
  const model = result?.configOptions?.find(({ id, category }) => (category ?? id) === 'model')
  if (model?.currentValue !== asked) throw new Error('Pi does not offer the model asked for.')
}

/** A text to answer is never one of Pi's own commands, which a leading `/` would make it. */
export function piPlainPrompt(env, message) {
  const [first, ...rest] = message.params?.prompt ?? []
  if (!piToolless(env) || message.method !== 'session/prompt') return message
  if (!first?.text?.trimStart().startsWith('/')) return message
  const prompt = [{ ...first, text: `Message:\n${first.text}` }, ...rest]
  return { ...message, params: { ...message.params, prompt } }
}

/** Whether a tool may run in this session. What a connector's tool does, the server still decides. */
export function piProfileAllows(env, tool) {
  if (piToolless(env))
    return (
      Boolean(env[FILES]) &&
      (PROJECT_READS.includes(tool) || (Boolean(env[STAGE]) && PROJECT_WRITES.includes(tool)))
    )
  return env?.[PLAN] !== '1' || READS.includes(tool) || String(tool).startsWith('mcp__')
}

function instructions(env) {
  try {
    return readFileSync(join(env.PI_CODING_AGENT_DIR, 'APPEND_SYSTEM.md'), 'utf8')
  } catch {
    return 'Answer the message.'
  }
}

export default function turnProfile(pi) {
  const { env } = process
  if (!piToolless(env) && env[PLAN] !== '1') return
  pi.on('before_agent_start', () => {
    const names = pi.getAllTools().map(({ name }) => name)
    pi.setActiveTools(names.filter((name) => piProfileAllows(env, name)))
    return piToolless(env) ? { systemPrompt: instructions(env) } : undefined
  })
  pi.on('tool_call', ({ toolName }) =>
    piProfileAllows(env, toolName)
      ? undefined
      : {
          block: true,
          reason: 'Nothing may change yet: this session cannot use this tool.',
        },
  )
}
