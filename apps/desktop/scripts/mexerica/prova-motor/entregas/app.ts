// Starts the installed (packaged) app on a throwaway profile, against the local stack.
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium } from 'playwright-core'

import { freePorts, spawn, until } from '../processes.ts'

export async function startApp(binary: string, apiUrl: string) {
  const root = mkdtempSync(join(tmpdir(), 'mexerica-smoke-'))

  for (const dir of ['home', 'app-data/Mexerica', 'session-data'])
    mkdirSync(join(root, dir), { recursive: true })
  const [port] = await freePorts(1)
  const args = [`--remote-debugging-port=${String(port)}`]

  if (process.platform === 'linux') args.push('--no-sandbox', '--disable-gpu')
  spawn('app', [binary, ...args], {
    env: {
      NUPHOS_E2E: '1',
      MEXERICA_SMOKE_HOME: root,
      MEXERICA_API_URL: apiUrl,
      // macOS finds the keychain through HOME, and a throwaway one has none.
      ...(process.platform === 'darwin'
        ? {}
        : { HOME: join(root, 'home'), USERPROFILE: join(root, 'home') }),
      NUPHOS_CLI_CONFIG: join(root, 'cli.yaml'),
      ELECTRON_ENABLE_LOGGING: '1',
    },
  })
  const cdp = `http://127.0.0.1:${String(port)}`

  await until('the app to open its DevTools port', async () => (await fetch(`${cdp}/json/version`)).ok, 120_000)
  const browser = await chromium.connectOverCDP(cdp)
  let page

  await until('the app window', async () => {
    page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().startsWith('app:') || candidate.url().includes('index.html'))

    return page
  })

  return { page: page!, browser, cdp, root }
}
