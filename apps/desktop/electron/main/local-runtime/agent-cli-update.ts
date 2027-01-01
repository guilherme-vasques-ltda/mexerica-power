import { execFile } from 'node:child_process'
import path from 'node:path'

import { cmdLaunchOptions, cmdShell } from '../../../../runtime/image/cmd-shell.mjs'

import { homeOf } from './agent-cli-apps.ts'
import { LOCAL_AGENT_PROVIDERS, findAgentCli } from './agent-cli.ts'

import type { LocalAgentProvider } from './agent-cli.ts'

const UPDATE_TIMEOUT_MS = 5 * 60_000
/**
 * What `opencode upgrade` asks, with "No" chosen, about a copy that another program may keep. Nobody
 * sees it here, and it waits for a key for good.
 */
const KEPT_BY_ANOTHER = 'Install anyways?'
const LATEST_TIMEOUT_MS = 10_000
const LATEST_TTL_MS = 60 * 60_000
/** The CLIs whose newest release the update hint compares against. */
const NPM_PACKAGE: Partial<Record<LocalAgentProvider, string>> = {
  'claude-code': '@anthropic-ai/claude-code',
  codex: '@openai/codex',
  // The last 1.x, which a curl install too old to reach OpenCode 2 steps to first (engine-update-run.ts).
  opencode: 'opencode-ai',
}

/**
 * The command each CLI updates itself with: it knows how it was installed and updates that way. They
 * stop updating on their own when run behind the shim (OPENCODE_DISABLE_AUTOUPDATE, GROK_DISABLE_AUTOUPDATER),
 * so the Desktop runs this (engine-updates.ts). DeepSeek Harness has none: npm updates it.
 */
export const SELF_UPDATE_ARGS: Partial<Record<LocalAgentProvider, string[]>> = {
  'claude-code': ['update'],
  codex: ['update'],
  opencode: ['upgrade'],
  grok: ['update'],
  codebuddy: ['update'],
}

/** `claude update`, `opencode upgrade`, …: the CLI's own command for the way it was installed; its output. */
export function updateAgentCli(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
  args = SELF_UPDATE_ARGS[provider],
  checked?: string,
): Promise<string> {
  const file = SELF_UPDATE_ARGS[provider] ? (checked ?? findAgentCli(provider, env)) : null

  if (!args || !file)
    return Promise.reject(new Error('Install the runtime on this computer first.'))
  // `codex update` and `opencode upgrade` run a bare `npm install -g`, which would land in npm's own prefix
  // and leave the copy Nuphos installed into ~/.local stale. Pointing npm at ~/.local when the CLI lives
  // there keeps them one.
  const local = path.join(homeOf(env), '.local')
  const updateEnv =
    process.platform !== 'win32' && path.dirname(file) === path.join(local, 'bin')
      ? { ...env, npm_config_prefix: local }
      : env

  return new Promise((resolve, reject) => {
    const command = cmdShell(file, args)

    const child = execFile(
      command.file,
      command.args,
      { ...cmdLaunchOptions(command, updateEnv), timeout: UPDATE_TIMEOUT_MS, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) return reject(new Error(error.message))
        if (stdout.includes(KEPT_BY_ANOTHER))
          return reject(new Error('Another program on this computer keeps this runtime.'))
        resolve(`${stdout}${stderr}`)
      },
    )
    let asked = ''
    const answer = (text: string) => {
      asked += text
      if (!asked.includes(KEPT_BY_ANOTHER)) return
      child.stdout?.off('data', answer)
      child.stdin?.write('\r')
    }

    child.stdout?.on('data', answer)
  })
}

let latest: { at: number; versions: Promise<Partial<Record<LocalAgentProvider, string>>> } | null =
  null

async function npmLatest(provider: LocalAgentProvider): Promise<string | undefined> {
  const name = NPM_PACKAGE[provider]

  if (!name) return
  try {
    const response = await fetch(`https://registry.npmjs.org/${name}/latest`, {
      signal: AbortSignal.timeout(LATEST_TIMEOUT_MS),
    })
    const body = response.ok ? ((await response.json()) as { version?: unknown }) : {}

    return typeof body.version === 'string' ? body.version : undefined
  } catch {
    return
  }
}

/** Each CLI's newest release, for the update hint only: a failure just shows no hint. */
export function latestAgentCliVersions(): Promise<Partial<Record<LocalAgentProvider, string>>> {
  if (!latest || Date.now() - latest.at > LATEST_TTL_MS) {
    const versions = Promise.all(
      LOCAL_AGENT_PROVIDERS.map(async (provider) => [provider, await npmLatest(provider)] as const),
    ).then((entries) => Object.fromEntries(entries.filter(([, version]) => version)))

    latest = { at: Date.now(), versions }
  }

  return latest.versions
}
