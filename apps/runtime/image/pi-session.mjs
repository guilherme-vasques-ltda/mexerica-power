// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pi keeps everything it has in its agent directory: its login (auth.json), its settings,
// its sessions and the MCP servers it connects to (mcp.json). pi-acp passes the session's
// MCP servers nowhere, so they are written to that file, and they hold this conversation's
// credentials. So each session home, that is each conversation and each teammate acting
// in it, gets an agent directory of its own.
//
// It signs in with the root's login (~/.pi/agent/auth.json) and starts on the model the
// sign-in chose, which is copied from the root's settings.
import { randomUUID } from 'node:crypto'
import {
  constants,
  existsSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

import { PI_APPROVALS } from './mexerica/pi-approvals.mjs'
import { PI_NOTICES } from './mexerica/pi-notices.mjs'
import { PI_TURN_PROFILE, piToolless } from './mexerica/pi-turn-profile.mjs'
import { PI_KNOWN_MODELS } from './mexerica/pi-known-models.mjs'
import { withoutSavedKeys } from './mexerica/pi-key-redaction.mjs'

// By its path: Desktop builds this module into the app, without the packages that one reads with.
const PI_FILES = join(dirname(PI_APPROVALS), 'pi-files.mjs')
// The same way: a `new URL` of it would put the whole file, as data, into the app.
const PI_PROJECT_FILES = join(dirname(PI_APPROVALS), 'project-files/pi.mjs')

/** The settings a sign-in writes: the model every conversation starts on. */
export const MODEL_SETTINGS = ['defaultProvider', 'defaultModel']

export const piModelOption = (option) => option?.id === 'model' || option?.category === 'model'

export function piReportedConfiguration(result, confirmed) {
  if (!result) return result
  const model = result.configOptions?.find(piModelOption)
  const models = result.models
  const active = (value, first) =>
    value === 'default' || (value === first && value !== confirmed) ? '' : value
  return {
    ...result,
    ...(model
      ? {
          configOptions: result.configOptions.map((option) =>
            option === model
              ? { ...option, currentValue: active(option.currentValue, option.options?.[0]?.value) }
              : option,
          ),
        }
      : {}),
    ...(models
      ? {
          models: {
            ...models,
            currentModelId: active(models.currentModelId, models.availableModels?.[0]?.modelId),
          },
        }
      : {}),
  }
}

export function readJson(file, read = readFileSync) {
  try {
    return JSON.parse(read(file, 'utf8'))
  } catch {
    return {}
  }
}

/** Puts a file in place through a new one (`wx`), so nothing is written where a link there leads. */
function putFile(file, text) {
  const temporary = `${file}.${randomUUID()}.tmp`
  writeFileSync(temporary, text, { mode: 0o600, flag: 'wx' })
  renameSync(temporary, file)
}

export const writeJson = (file, value) => putFile(file, `${JSON.stringify(value, null, 2)}\n`)

/**
 * Leaves only the sessions in a conversation's agent directory. Pi also loads programs from there,
 * so an agent held to its folder starts each time with what this program gives it and no more.
 */
export function clearPiAgentDir(sessionHome) {
  const dir = join(sessionHome, '.pi', 'agent')
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir))
    if (name !== 'sessions') rmSync(join(dir, name), { recursive: true, force: true })
}

/** Prepares the agent directory for `sessionHome` and returns it (PI_CODING_AGENT_DIR). */
export function piAgentDir(runtimeHome, sessionHome, workspace = process.cwd()) {
  const root = join(runtimeHome, '.pi', 'agent')
  const dir = join(sessionHome, '.pi', 'agent')
  mkdirSync(root, { recursive: true, mode: 0o700 })
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  // The login and the user's own model providers, as the sign-in last left them: copied,
  // as Windows links files only for administrators.
  if (dir !== root)
    for (const name of ['auth.json', 'models.json']) {
      rmSync(join(dir, name), { force: true })
      try {
        copyFileSync(join(root, name), join(dir, name), constants.COPYFILE_EXCL)
      } catch {
        // None yet.
      }
    }
  const chosen = readJson(join(root, 'settings.json'))
  writeJson(join(dir, 'settings.json'), {
    ...(dir === root ? chosen : {}),
    ...Object.fromEntries(
      MODEL_SETTINGS.filter((key) => typeof chosen[key] === 'string').map((key) => [
        key,
        chosen[key],
      ]),
    ),
    // pi-acp sends the startup listing as the agent's first message otherwise.
    quietStartup: true,
    enableInstallTelemetry: false,
    // A workspace's own extensions and settings never load: no terminal is there to ask.
    defaultProjectTrust: 'never',
    // Pi keeps the first of two skills with one name: the team's before the person's own.
    skills: [
      join(workspace, '.agents', 'skills'),
      join(sessionHome, '.agents', 'skills'),
      join(sessionHome, 'personal-skills', '.claude', 'skills'),
    ],
    // Mexerica: Pi asks before what OpenCode asks about (mexerica/pi-approvals.mjs), knows the
    // models of connections made with a key (mexerica/pi-known-models.mjs), sends the PDF, audio
    // and video the person attached (mexerica/pi-files.mjs), and reports a summary of the
    // conversation (mexerica/pi-notices.mjs). Before them all, what the session may not use at all
    // (mexerica/pi-turn-profile.mjs).
    // A Desktop also carries the project files of a shared conversation.
    extensions: [
      PI_TURN_PROFILE,
      PI_APPROVALS,
      PI_KNOWN_MODELS,
      PI_FILES,
      PI_NOTICES,
      ...(existsSync(PI_PROJECT_FILES) ? [PI_PROJECT_FILES] : []),
    ],
  })
  return dir
}

/**
 * Gives a conversation's instructions to Pi as part of its system prompt, which a summary of the
 * conversation leaves alone; Pi reads the file each time it opens a session. False when the
 * session has no agent directory of its own: the runtime's belongs to the person.
 */
export function writePiInstructions(env, text) {
  if (!env.NUPHOS_SESSION_HOME && !piToolless(env)) return false
  const file = join(env.PI_CODING_AGENT_DIR, 'APPEND_SYSTEM.md')
  if (text) putFile(file, text)
  else rmSync(file, { force: true })
  return true
}

// Pi reads `$NAME` in these values as an environment variable and a leading `!` as a command
// to run; a session's values are taken as they are.
export const literal = (value) => {
  const escaped = String(value).replace(/\$/gu, () => '$$')
  return escaped.startsWith('!') ? `$${escaped}` : escaped
}

const pairs = (values) =>
  Object.fromEntries((values ?? []).map(({ name, value }) => [name, literal(value)]))

/** Writes a session's ACP MCP servers as the mcp.json Pi reads when it starts. */
export function writePiMcpServers(agentDir, servers = []) {
  const mcpServers = Object.fromEntries(
    servers.map((server) => [
      server.name,
      {
        ...(server.url
          ? { url: server.url, headers: pairs(server.headers) }
          : { command: server.command, args: server.args ?? [], env: pairs(server.env) }),
        // Offered as tools of their own, as every other agent offers them.
        exposure: 'direct',
        // Mexerica: Pi gives a call 60 seconds, less than a person has to answer a question.
        timeout: 180,
      },
    ]),
  )
  writeJson(join(agentDir, 'mcp.json'), { mcpServers })
}

// Providers echo part of a rejected key (OpenAI: `sk-proj-****abcd`), and the error is
// shown to everyone in the conversation. An error can also quote a URL that carries a secret.
const KEY =
  /\b(?:(?:sk|pk|rk)[-_]|xai-|gsk_|hf_|nvapi-|AIza|AQ\.)[\w*-]{4,}|\bBearer\s+\S+|(?<=:\/\/)[^\s/?#"']+(?=@)/gu
// Query names come in any case (`apiKey`, `X-Amz-Signature`), unlike the key shapes above.
const QUERY_SECRET = /(?<=[?&][\w-]*(?:key|token|secret|sig|signature|password)=)[^\s&#"')\]]+/giu

export const redactKeys = (text) =>
  text.replace(QUERY_SECRET, '[redacted]').replace(KEY, '[redacted]')

/** The file Pi keeps a session in, or undefined before it wrote one. */
export function piSessionFile(agentDir, sessionId) {
  const sessions = join(agentDir, 'sessions')
  try {
    for (const folder of readdirSync(sessions)) {
      const name = readdirSync(join(sessions, folder)).find((file) =>
        file.endsWith(`_${sessionId}.jsonl`),
      )
      if (name) return join(sessions, folder, name)
    }
  } catch {
    // No session yet.
  }
  return undefined
}

/** Whether Pi still holds what was said in a session: opened without its file, one is empty. */
export function piSessionHasMessages(agentDir, sessionId, read = readFileSync) {
  const file = piSessionFile(agentDir, sessionId)
  try {
    return Boolean(file) && read(file, 'utf8').includes('"role":"user"')
  } catch {
    return false
  }
}

/**
 * Why a session's last turn failed, as Pi recorded it, or undefined. pi-acp drops the
 * error a provider answered with (a rejected key, a spent quota) and ends the turn as if
 * it had replied, so the answer is read from the session file Pi keeps.
 */
export function piTurnError(agentDir, sessionId, read = readFileSync) {
  const file = piSessionFile(agentDir, sessionId)
  if (!file) return undefined
  let lines
  try {
    lines = read(file, 'utf8').trimEnd().split('\n')
  } catch {
    return undefined
  }
  // The last message, not the last line: after a prompt over the model's context Pi
  // appends a context_edit that takes the error out of what it sends next time.
  // Read from the end, past a line Pi is still writing.
  for (const line of lines.reverse()) {
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    if (entry?.type !== 'message') continue
    const { message } = entry
    return message?.role === 'assistant' && message.stopReason === 'error'
      ? redactKeys(
          withoutSavedKeys(
            agentDir,
            String(message.errorMessage || 'The model provider returned an error.'),
            read,
          ),
        )
      : undefined
  }
  return undefined
}
