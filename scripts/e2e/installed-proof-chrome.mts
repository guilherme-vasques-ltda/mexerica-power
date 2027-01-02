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
      await promisify(execFile)(executable, [`--user-data-dir=${profile}`, '--new-window', url], {
        timeout: 5000,
      })
      let opened = context.pages().find((page) => page.url() === url)
      await until('Google Chrome to open the extension in a new window', async () => {
        opened = context.pages().find((page) => page.url() === url)
        return opened !== undefined
      })
      assert(opened)
      return opened
    }

    return { context, stop, openWindow, isConnected: () => browser.isConnected() }
  } catch (error) {
    await stop()
    throw error
  }
}
