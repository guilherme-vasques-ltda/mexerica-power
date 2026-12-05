// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// OpenCode can retry a free-tier refusal inside an open prompt without another ACP update.
// Its loopback status endpoint gives the session-specific retry reason without parsing logs.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { promisify } from 'node:util'

import { cmdShell } from './cmd-shell.mjs'

const runFile = promisify(execFile)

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
  // OpenCode applies the last rule that matches, so the denials go after every other rule.
  const { skill: skillRules, ...permission } =
    typeof config.permission === 'string' ? { '*': config.permission } : (config.permission ?? {})
  const skill = Object.fromEntries(
    Object.entries(
      typeof skillRules === 'string' ? { '*': skillRules } : (skillRules ?? {}),
    ).filter(([name]) => !hidden.includes(name)),
  )

  return {
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      ...config,
      agent: { ...agent, title: { ...agent.title, disable: true } },
      ...(hidden.length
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

export async function readOpenCodeConfig(executable, env, cwd) {
  const cmd = cmdShell(executable, ['debug', 'config', '--pure'])
  try {
    const { stdout } = await runFile(cmd.file, cmd.args, {
      env,
      cwd,
      shell: cmd.shell,
      timeout: 10_000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    })

    return JSON.parse(stdout)
  } catch {
    throw new Error('Could not validate the effective OpenCode configuration.')
  }
}

export function reportOpenCodeStderr(stderr, log) {
  stderr.once('data', () => log('OpenCode wrote diagnostics; raw output omitted.'))
  stderr.resume()
}
