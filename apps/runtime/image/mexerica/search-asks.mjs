// Mexerica: the web search OpenCode and Hermes bring goes to other companies without asking anyone. With
// a server that answers for it (it says so in the session's environment), that search asks first: OpenCode
// by a permission request (opencode-shell.mjs), Hermes by this file, run as its hook. The server refuses
// in a conversation with content from the person's Chrome, and the search runs in the others as before.
import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { desktopProxy } from '../mcp-bridge-config.mjs'
import { uploadFetch } from './upload-fetch.mjs'

export const searchAsks = (session) => session?.MEXERICA_WEB_SEARCH_ASKS === '1'

const HOOK = fileURLToPath(import.meta.url)

/** For a profile's config.yaml. With `fail_closed`, a hook that cannot run stops the search too. */
export const hermesSearchHook = (node = process.execPath, hook = HOOK) => `hooks_auto_accept: true
hooks:
  pre_tool_call:
    - matcher: web_search|web_extract
      command: ${JSON.stringify(`"${node}" "${hook}"`)}
      timeout: 20
      fail_closed: true
`

/** Any of these gives Hermes a search service the person chose; with none, it uses free ones. */
const OWN_SEARCH =
  /^(?:(?:BRAVE_SEARCH|EXA|FIRECRAWL|KEENABLE|PARALLEL|PERPLEXITY|TAVILY)_API_KEY|FIRECRAWL_API_URL|SEARXNG_URL)$/u

/** What Hermes reads: an empty answer lets the call run. */
export async function hookAnswer(env, get = uploadFetch) {
  try {
    const dir = env.OPENAB_CREDENTIALS_DIR
    const token = dir ? readFileSync(join(dir, 'NUPHOS_TOKEN'), 'utf8').trim() : env.NUPHOS_TOKEN
    const base = env.NUPHOS_BACKEND_URL.replace(/\/$/u, '')
    const own = Object.keys(env).some((name) => OWN_SEARCH.test(name) && env[name])
    const response = await get(
      `${base}/agent-sessions/${env.NUPHOS_SESSION_ID}/teams/${env.NUPHOS_TEAM_ID}/chrome-web?search=${own ? 'own' : 'free'}`,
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
  return {
    action: 'block',
    message: 'Mexerica could not check whether this search may run, so it did not. Try once more.',
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(HOOK)) {
  const system = desktopProxy(process.env)
  if (system) process.env.ALL_PROXY = system
  process.stdout.write(JSON.stringify(await hookAnswer(process.env)))
}
