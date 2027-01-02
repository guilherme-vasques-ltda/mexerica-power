import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { chromium } from 'playwright-core'

import { until } from './processes.ts'

const bundle = '/Applications/Google Chrome.app'
const executable = join(bundle, 'Contents', 'MacOS', 'Google Chrome')

export async function openProofChrome(profile: string, extension: string, expected: string) {
  assert.equal(process.platform, 'darwin')
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
  const { stdout } = await promisify(execFile)('/usr/bin/plutil', [
    '-extract',
    'CFBundleIdentifier',
    'raw',
    join(bundle, 'Contents', 'Info.plist'),
  ])
  assert.equal(stdout.trim(), 'com.google.Chrome')
  const defaults = join(profile, 'Default')
  await mkdir(defaults)
  await writeFile(
    join(defaults, 'Preferences'),
    JSON.stringify({ intl: { accept_languages: 'pt-BR,pt,en' } }),
  )
  const child = spawn(
    executable,
    [
      '--no-first-run',
      '--no-default-browser-check',
      '--lang=pt-BR',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  const closed = new Promise<void>((resolve) => {
    child.once('exit', () => resolve())
    child.once('error', () => resolve())
  })
  const stop = async () => {
    child.kill()
    await closed
  }
  try {
    let port = 0
    await until('Google Chrome debug endpoint', async () => {
      const found = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')
      port = Number(found.split('\n')[0])
      return Number.isSafeInteger(port) && port > 0 && port <= 65535
    })
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    const session = await browser.newBrowserCDPSession()
    const result = await session.send('Extensions.loadUnpacked', { path: extension })
    assert.equal(result.id, expected)
    const context = browser.contexts()[0]
    assert(context)
    console.log('Loaded the bundled extension in Google Chrome (com.google.Chrome).')

    const openWindow = async (url: string) => {
      assert(browser.isConnected(), 'Google Chrome did not remain running after its windows closed')
      const state = async (label: string) => {
        const { targetInfos } = await session.send('Target.getTargets')
        console.log(
          `${label}: windows=${targetInfos.filter(({ type }) => type === 'page').length} workers=${targetInfos.filter(({ type }) => type === 'service_worker').length} contexts=${browser.contexts().length}`,
        )
      }
      await state('before reopen')
      const waiting = context.waitForEvent('page', { timeout: 5000 }).catch(() => null)
      let made = false
      try {
        const { targetId } = await session.send('Target.createTarget', {
          url: 'about:blank',
          newWindow: true,
        })
        made = Boolean(targetId)
      } catch {
        console.log('Google Chrome refused the new-window debugging command.')
      }
      await state('after reopen')
      const opened = await waiting
      const page = opened ?? context.pages().at(-1)
      assert(made && page, 'The browser did not expose a new window to the test')
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      return page
    }

    return { context, stop, openWindow, isConnected: () => browser.isConnected() }
  } catch (error) {
    await stop()
    throw error
  }
}
