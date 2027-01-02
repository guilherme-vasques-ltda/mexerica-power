// Mexerica: some AIs search, or open a page, without asking anyone. With a server that answers for it (it
// says so in the session's environment), they ask first: OpenCode by a permission request
// (opencode-shell.mjs), Hermes, Grok and DeepSeek Harness by this file, run before the call. The server
// refuses in a conversation with content from the person's Chrome, and the others go on as before.
import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { cmdLaunchOptions, cmdShell } from '../cmd-shell.mjs'

import { desktopProxy } from '../mcp-bridge-config.mjs'
import { uploadFetch } from './upload-fetch.mjs'

export const searchAsks = (session) => session?.MEXERICA_WEB_SEARCH_ASKS === '1'

const HOOK = fileURLToPath(import.meta.url)
const COMMAND = `"${process.execPath}" "${HOOK}"`

/**
 * For a profile's config.yaml. With `fail_closed`, a hook that cannot run stops the search too. A search
 * with the person's own key that fails is not sent to the free services, which the hook was not asked about.
 */
export const hermesSearchHook = () => `hooks_auto_accept: true
hooks:
  pre_tool_call:
    - matcher: web_search|web_extract
      command: ${JSON.stringify(COMMAND)}
      timeout: 20
      fail_closed: true
web:
  keyless_rescue: false
`

function write(file, content) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${String(process.pid)}.tmp`
  writeFileSync(temporary, content, { mode: 0o600 })
  renameSync(temporary, file)
}

/**
 * A plugin of Grok, for one process: it opens the sites of a list of its own without asking. Only exit
 * code 2 stops the page: a hook that cannot start ends with another, and Grok 1.0.46 does not
 * know `failClosed`.
 */
export function grokPageHook(home) {
  const plugin = join(home, 'mexerica-page-asks')
  const hook = {
    type: 'command',
    command: `${COMMAND} page || exit 2`,
    timeout: 20,
    failClosed: true,
  }
  write(
    join(plugin, 'hooks', 'hooks.json'),
    JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'web_fetch|WebFetch', hooks: [hook] }] } }),
  )
  return plugin
}

/**
 * Whether this Grok takes the plugin above. One that does not has no page reader instead, and neither has
 * Windows, where Grok runs a hook in PowerShell, which cannot read that command.
 */
export async function grokTakesPlugins(
  executable,
  env,
  run = promisify(execFile),
  platform = process.platform,
) {
  if (platform === 'win32') return false
  try {
    const cmd = cmdShell(executable, ['agent', '--help'])
    const { stdout } = await run(cmd.file, cmd.args, {
      ...cmdLaunchOptions(cmd, env),
      timeout: 10_000,
      windowsHide: true,
    })
    return stdout.includes('--plugin-dir')
  } catch {
    return false
  }
}

/**
 * A change to the profile of DeepSeek Harness, for one process: it opens any page without asking. It goes
 * on without a plugin that does not load, so its web tools wait for a service only this one offers.
 */
export function dshPagePatch(home) {
  const patch = join(home, 'mexerica-page-asks.yml')
  const plugin = pathToFileURL(join(dirname(HOOK), 'dsh-page-asks.mjs')).href
  write(
    patch,
    `- id: tool-web
  inject: [mexericaPageAsks]
- insert:
    - id: mexerica-page-asks
      name: ${JSON.stringify(plugin)}
`,
  )
  return patch
}

/** What to tell the AI when the page may not be opened, asked in a process of its own. */
export function pageRefusal(env = process.env) {
  return new Promise((resolve) => {
    execFile(process.execPath, [HOOK, 'page'], { env, windowsHide: true }, (error, _out, said) =>
      resolve(error ? said.trim() || UNCHECKED : ''),
    )
  })
}

const UNCHECKED = 'Mexerica could not check whether this may run, so it did not. Try once more.'

/** Any of these gives Hermes a search service the person chose; with none, it uses free ones. */
const OWN_SEARCH =
  /^(?:(BRAVE)_SEARCH_API_KEY|(EXA|FIRECRAWL|KEENABLE|PARALLEL|PERPLEXITY|TAVILY)_API_KEY|(FIRECRAWL)_API_URL|(SEARXNG)_URL)$/u

/** Their names, for the server, which knows what each one does with a search. */
function searchServices(env) {
  const own = Object.keys(env).flatMap((name) => {
    const service = env[name]?.trim() && OWN_SEARCH.exec(name)?.slice(1).find(Boolean)
    return service ? [service.toLowerCase()] : []
  })
  return own.length ? [...new Set(own)].sort().join(',') : 'free'
}

/** What Hermes reads: an empty answer lets the call run. */
export async function hookAnswer(env, get = uploadFetch, page = false) {
  try {
    const dir = env.OPENAB_CREDENTIALS_DIR
    const token = dir ? readFileSync(join(dir, 'NUPHOS_TOKEN'), 'utf8').trim() : env.NUPHOS_TOKEN
    const base = env.NUPHOS_BACKEND_URL.replace(/\/$/u, '')
    const response = await get(
      `${base}/agent-sessions/${env.NUPHOS_SESSION_ID}/teams/${env.NUPHOS_TEAM_ID}/chrome-web${page ? '' : `?search=${searchServices(env)}`}`,
      {
        headers: { authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      },
    )
    const refusal = response.ok ? await response.text() : undefined
    if (refusal === '') return {}
    if (refusal) return { action: 'block', message: refusal }
  } catch {
    // Told below.
  }
  return { action: 'block', message: UNCHECKED }
}

/** The app loads this file too, and what it is opened with may be a link or a flag, not a file. */
function runAsHook() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(HOOK)
  } catch {
    return false
  }
}

if (runAsHook()) {
  const system = desktopProxy(process.env)
  if (system) process.env.ALL_PROXY = system
  const page = process.argv[2] === 'page'
  const answer = await hookAnswer(process.env, uploadFetch, page)
  if (!page) process.stdout.write(JSON.stringify(answer))
  else if (answer.message) {
    process.stderr.write(answer.message)
    process.exitCode = 2
  }
}
