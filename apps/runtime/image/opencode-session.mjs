// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// OpenCode can retry a free-tier refusal inside an open prompt without another ACP update.
// Its loopback status endpoint gives the session-specific retry reason without parsing logs.
import { execFile } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, join } from 'node:path'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { promisify } from 'node:util'

import { cmdLaunchOptions, cmdShell } from './cmd-shell.mjs'
import {
  OpenCodeConfigRefusal,
  openCodeAcceptsPure,
  openCodeEffectiveConfig,
} from './mexerica/opencode-v2-config.mjs'

const runFile = promisify(execFile)

// OpenCode allows every tool unless told to ask, and only a tool that asks reaches the
// conversation's approval rules (Full Access answers it without a card). So the shell
// (`bash` in OpenCode 1.x, `shell` in 2.x), file edits, web fetches and the `nuphos-tools` and
// `nuphos-credentials` calls always ask; a path outside the working directory already does.
// OpenCode names an MCP tool `<server>_<tool>`. The `nuphos-tools` ones the Claude Code session
// runs without asking (its settings.json allowlist) run here too, and so do the computer and
// Vault tools, which the backend asks about itself for a runtime like this one, so that each
// call gets one card. OpenCode applies the last rule that matches, with the permission keys in
// the order each first appears across its config layers, this one read last. These rules set only the top-level map: a wildcard key such as `*` that
// follows them in a config read before (the global or the workspace opencode.json) still
// decides them, and so does an agent's own `permission`. Each skill name is an OpenCode
// pattern, and a numeric one sorts before the other skill rules; provider skill names are
// plain words.
const RULES = {
  bash: 'ask',
  shell: 'ask',
  edit: 'ask',
  webfetch: 'ask',
  'nuphos-tools_*': 'ask',
  'nuphos-credentials_*': 'ask',
  'nuphos-desktop_*': 'ask',
  'nuphos-tools_memory_get': 'allow',
  'nuphos-tools_channel_read': 'allow',
  'nuphos-tools_channel_post': 'allow',
  'nuphos-tools_message_react': 'allow',
  'nuphos-tools_local_exec': 'allow',
  'nuphos-tools_local_terminal': 'allow',
  'nuphos-tools_local_upload': 'allow',
  'nuphos-tools_local_download': 'allow',
  'nuphos-tools_local_browser': 'allow',
  'nuphos-tools_local_cua': 'allow',
  'nuphos-tools_vault_get': 'allow',
}

export function openCodePermissions(env) {
  let config = {}
  try {
    const parsed = JSON.parse(env.OPENCODE_CONFIG_CONTENT || '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) config = parsed
  } catch {}
  const { ...permission } =
    typeof config.permission === 'string' ? { '*': config.permission } : (config.permission ?? {})
  for (const [key, action] of Object.entries(RULES)) {
    delete permission[key]
    permission[key] = action
  }
  return { OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...config, permission }) }
}

export function openCodeStatusRefusal(status, sessionId) {
  const entry = status?.[sessionId]

  if (entry?.type !== 'retry') return undefined
  if (
    entry.action?.reason !== 'free_tier_limit' &&
    !/^free usage limit reached\b/i.test(entry.message ?? '')
  )
    return undefined
  return typeof entry.message === 'string' && entry.message.trim() ? entry.message : undefined
}

// Mexerica names each task itself and never reads the title OpenCode generates, which costs
// one more model call carrying the whole first prompt, the session's instructions included.
// The provider skills the backend names as unselected for this conversation
// (NUPHOS_HIDDEN_SKILLS) are denied, which also leaves them out of OpenCode's skill list,
// as the Claude Code session already does.
export function openCodeSessionConfig(env, hiddenSkills = '') {
  let config = {}
  try {
    config = JSON.parse(env.OPENCODE_CONFIG_CONTENT || '{}')
  } catch {
    return {}
  }
  const agent = config.agent ?? {}
  const hidden = String(hiddenSkills).split(',').filter(Boolean)
  const rules =
    typeof config.permission === 'string' ? { '*': config.permission } : (config.permission ?? {})
  const { skill: _, ...permission } = rules
  // OpenCode applies the last rule that matches. Every rule it weighs for a skill (`skill` and
  // wildcards such as `*`) is copied, in order, to a `skill` entry placed last, which keeps
  // each skill's decision; the denials then go after them.
  const skill = {}
  for (const [key, value] of Object.entries(rules))
    if (openCodePattern(key).test('skill'))
      for (const [pattern, action] of Object.entries(
        typeof value === 'string' ? { '*': value } : value,
      )) {
        delete skill[pattern]
        skill[pattern] = action
      }
  for (const name of hidden) delete skill[name]
  // A name such as `365` always comes first in a JSON object, before any rule it followed:
  // then the order cannot be kept, and the policy stays as it was.
  const hides =
    hidden.length > 0 &&
    ![...Object.keys(skill), ...hidden].some((name) => /^(0|[1-9]\d*)$/.test(name))

  return {
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      ...config,
      agent: { ...agent, title: { ...agent.title, disable: true } },
      ...(hides
        ? {
            permission: {
              ...permission,
              skill: { ...skill, ...Object.fromEntries(hidden.map((name) => [name, 'deny'])) },
            },
          }
        : {}),
    }),
  }
}

// OpenCode's wildcard: `*` is any run of characters and `?` one.
const openCodePattern = (pattern) =>
  new RegExp(
    '^' +
      pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.') +
      '$',
    's',
  )

/** Choose a loopback port and a fresh password for one OpenCode process. */
export async function openCodeEndpoint() {
  const server = createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
  return { port, password: randomBytes(24).toString('hex') }
}

export const openCodeFetch = (endpoint, path, directory, options = {}, limit) => {
  const query = new URLSearchParams({ ...(directory && { directory }), ...(limit && { limit }) })
  return fetch(`http://127.0.0.1:${endpoint.port}${path}?${query}`, {
    signal: AbortSignal.timeout(5000),
    ...options,
    headers: {
      ...options.headers,
      Authorization: `Basic ${Buffer.from(`opencode:${endpoint.password}`).toString('base64')}`,
    },
  })
}

const read = async (response) => {
  if (!response.ok) throw new Error(`OpenCode answered ${response.status}`)
  return response.json()
}

/** The session a subagent's session was started from; undefined for any other, or if unread. */
export async function openCodeParent(endpoint, sessionId, directory) {
  const path = `/session/${encodeURIComponent(sessionId)}`
  return openCodeFetch(endpoint, path, directory)
    .then(read)
    .then(
      (session) => session.parentID,
      () => undefined,
    )
}

/** The input of a tool call in one of the session's messages; undefined if unread. */
export async function openCodeToolInput(endpoint, sessionId, { messageID, callID }, directory) {
  const path = `/session/${encodeURIComponent(sessionId)}/message/${encodeURIComponent(messageID)}`
  return openCodeFetch(endpoint, path, directory)
    .then(read)
    .then(
      (message) => message.parts.findLast((part) => part.callID === callID)?.state.input,
      () => undefined,
    )
}

/** Answers a permission request OpenCode is waiting on: `once`, `always` or `reject`. */
export async function openCodePermissionReply(endpoint, permissionId, reply, directory) {
  await openCodeFetch(
    endpoint,
    `/permission/${encodeURIComponent(permissionId)}/reply`,
    directory,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reply }),
    },
  ).then(read)
}

/**
 * Follows OpenCode's event stream for a directory until `stop` is called or the stream ends,
 * then calls `onEnd`, also when it could not connect.
 */
export function openCodeEvents(endpoint, directory, onEvent, onEnd = () => {}) {
  const controller = new AbortController()
  void (async () => {
    const response = await openCodeFetch(endpoint, '/event', directory, {
      headers: { Accept: 'text/event-stream' },
      signal: controller.signal,
    })
    if (!response.ok || !response.body) return
    const decoder = new TextDecoder()
    let buffer = ''
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        try {
          onEvent(JSON.parse(line.slice(5)))
        } catch {
          // Not an event this reads.
        }
      }
    }
  })()
    .catch(() => {})
    .finally(onEnd)
  return () => controller.abort()
}

/** An unavailable or malformed endpoint is not a reason to end a turn. */
export async function openCodeRefusal(endpoint, sessionId, directory) {
  try {
    const query = directory ? `?directory=${encodeURIComponent(directory)}` : ''
    const response = await fetch(`http://127.0.0.1:${endpoint.port}/session/status${query}`, {
      headers: {
        Authorization: `Basic ${Buffer.from(`opencode:${endpoint.password}`).toString('base64')}`,
      },
      signal: AbortSignal.timeout(1500),
    })
    if (!response.ok) return undefined
    return openCodeStatusRefusal(await response.json(), sessionId)
  } catch {
    return undefined
  }
}

/**
 * Takes a refused prompt back out of OpenCode's history. OpenCode stores a prompt before it asks
 * the model and keeps it when the model refuses, so a message sent again until the allowance
 * resets would add a copy each time, until the history no longer fits the model nor its own
 * compaction. A turn that wrote anything or ran a tool stays. So does one that failed for
 * anything but a 402 or 429, unless `cancelled` for its refusal. Says whether the prompt is gone.
 */
export async function forgetOpenCodePrompt(endpoint, sessionId, directory, since, cancelled) {
  const messages = `/session/${encodeURIComponent(sessionId)}/message`
  const signal = () => AbortSignal.timeout(1500)
  try {
    const recent = await openCodeFetch(endpoint, messages, directory, { signal: signal() }, 20)
    const turn = (await read(recent)).filter(({ info }) => info.time.created >= since)
    const answered = turn.some(
      ({ info, parts }) =>
        info.role === 'assistant' &&
        parts.some(({ type }) => ['text', 'reasoning', 'tool'].includes(type)),
    )
    const refused =
      cancelled || turn.some(({ info }) => [402, 429].includes(info.error?.data?.statusCode))
    if (!turn.length || answered || !refused) return false
    for (const { info } of turn.reverse())
      await openCodeFetch(endpoint, `${messages}/${encodeURIComponent(info.id)}`, directory, {
        method: 'DELETE',
        signal: signal(),
      }).then(read)
    return true
  } catch {
    return false
  }
}

export async function openCodeCompatibleSession(bridge, env) {
  const { origin, control, protocol, name, models, defaultModel } = JSON.parse(bridge)
  const url = new URL(origin)
  if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:' || url.origin !== origin) {
    throw new Error('Invalid compatible provider bridge.')
  }
  let lease
  try {
    lease = await openCompatibleLease(origin, control)
    const { token } = lease
    const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT || '{}')
    const id = 'nuphos-custom'
    const npm =
      protocol === 'anthropic-messages' ? '@ai-sdk/anthropic' : '@ai-sdk/openai-compatible'
    const permitted = models.map((model) => `${id}/${model}`)
    const picked = [defaultModel, config.model, permitted[0]].find((model) =>
      permitted.includes(model),
    )

    return {
      env: {
        ...env,
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          ...config,
          provider: {
            ...config.provider,
            [id]: {
              npm,
              name,
              options: { baseURL: origin, apiKey: token },
              models: Object.fromEntries(models.map((model) => [model, { name: model }])),
            },
          },
          model: picked,
        }),
      },
      close: lease.close,
      check: (resolved) => {
        const provider = resolved.provider?.[id]
        if (
          provider?.npm !== npm ||
          provider.options?.baseURL !== origin ||
          resolved.disabled_providers?.includes(id) ||
          (resolved.enabled_providers && !resolved.enabled_providers.includes(id)) ||
          !permitted.includes(resolved.model) ||
          Object.keys(provider.models ?? {}).length !== models.length ||
          Object.entries(provider.models ?? {}).some(
            ([model, entry]) =>
              !models.includes(model) ||
              (entry.provider &&
                (entry.provider.npm !== undefined || entry.provider.api !== undefined)),
          )
        ) {
          throw new Error(
            'The OpenCode project overrides the compatible provider. Remove the conflicting provider or model configuration.',
          )
        }
      },
    }
  } catch {
    lease?.close()
    throw new Error('Unable to open the compatible provider in this session.')
  }
}

function openCompatibleLease(origin, control) {
  return new Promise((resolve, reject) => {
    const req = request(`${origin}/session`, {
      method: 'POST',
      headers: { authorization: `Bearer ${control}` },
      agent: false,
    })
    const timer = setTimeout(() => req.destroy(new Error('Bridge session timed out.')), 5000)
    const close = () => req.destroy()
    req.on('error', reject)
    req.once('close', () => {
      clearTimeout(timer)
      reject(new Error('Bridge session ended.'))
    })
    req.once('response', (response) => {
      if (response.statusCode !== 201) {
        close()
        return
      }
      let line = ''
      const receive = (chunk) => {
        line += chunk
        if (line.length > 512) return close()
        if (!line.includes('\n')) return
        let token
        try {
          token = JSON.parse(line.split('\n')[0]).token
        } catch {
          return close()
        }
        if (typeof token !== 'string' || !/^[\w-]{43}$/u.test(token)) return close()
        clearTimeout(timer)
        response.off('data', receive)
        response.resume()
        resolve({ token, close })
      }
      response.setEncoding('utf8')
      response.on('error', close)
      response.on('data', receive)
    })
    req.end()
  })
}

export async function readOpenCodeConfig(executable, env, cwd, run = runFile) {
  // Mexerica: OpenCode 2.x has no --pure and lists its sources (mexerica/opencode-v2-config.mjs).
  const v2 = !(await openCodeAcceptsPure(executable, env, run))
  try {
    const cmd = cmdShell(executable, ['debug', 'config', v2 ? '--standalone' : '--pure'])
    const { stdout } = await run(cmd.file, cmd.args, {
      ...cmdLaunchOptions(cmd, env),
      cwd,
      timeout: 10_000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    })

    return openCodeEffectiveConfig(JSON.parse(stdout), v2, env, openCodePattern)
  } catch (error) {
    if (error instanceof OpenCodeConfigRefusal) throw error
    throw new Error('Could not validate the effective OpenCode configuration.')
  }
}

export function reportOpenCodeStderr(stderr, log) {
  stderr.once('data', () => log('OpenCode wrote diagnostics; raw output omitted.'))
  stderr.resume()
}

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const boundedObject = (value, fields) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.entries(value).every(([name, val]) => Object.hasOwn(fields, name) && fields[name](val))
const boolean = (value) => typeof value === 'boolean'
const flags = (fields) => (value) => boundedObject(value, fields)
const safeResult = (result) =>
  Number.isSafeInteger(result?.protocolVersion) &&
  boundedObject(result, {
    protocolVersion: (value) => value === 1,
    agentInfo: (value) =>
      /^(?:OpenCode|opencode)$/u.test(value?.name) &&
      boundedObject(value, {
        name: (name) => name === 'OpenCode' || name === 'opencode',
        version: (version) =>
          typeof version === 'string' && /^\d{1,5}(?:\.\d{1,5}){2}$/u.test(version),
      }),
    authMethods: (value) => Array.isArray(value) && !value.length,
    agentCapabilities: flags({
      loadSession: boolean,
      promptCapabilities: flags({ audio: boolean, image: boolean, embeddedContext: boolean }),
      mcpCapabilities: flags({ http: boolean, sse: boolean }),
      sessionCapabilities: flags({ list: flags({}), resume: flags({}), fork: flags({}) }),
    }),
  })

export function openCodeBuild(executable, env) {
  const paths = executable.includes('/')
    ? [executable]
    : (env.PATH ?? '')
        .split(delimiter)
        .filter(Boolean)
        .map((path) => join(path, executable))
  for (const path of paths) {
    try {
      const stat = statSync(path, { bigint: true })
      if (stat.isFile() && (stat.mode & 0o111n) !== 0n) {
        return hash([stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].map(String))
      }
    } catch {}
  }
}

export function openCodeInitializeCache(home, build) {
  if (!home || !build) return
  const folder = join(home, '.cache', 'mexerica-runtime')
  const file = join(folder, 'opencode-initialize-v1.json')
  let saved
  try {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(fd)
      if (
        stat.isFile() &&
        stat.uid === process.getuid() &&
        (stat.mode & 0o077) === 0 &&
        stat.size <= 4096
      ) {
        const parsed = JSON.parse(readFileSync(fd, 'utf8'))
        if (parsed.build === build && safeResult(parsed.result)) saved = parsed
      }
    } finally {
      closeSync(fd)
    }
  } catch {}
  return {
    has: () => Boolean(saved),
    read: (params) => (saved?.params === hash(params) ? saved.result : undefined),
    write(params, result) {
      if (!safeResult(result)) return
      const temp = join(folder, randomUUID())
      try {
        mkdirSync(folder, { recursive: true, mode: 0o700 })
        writeFileSync(temp, JSON.stringify({ build, params: hash(params), result }), {
          flag: 'wx',
          mode: 0o600,
        })
        renameSync(temp, file)
      } catch {
        try {
          rmSync(temp, { force: true })
        } catch {}
      }
    },
  }
}
