// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Cdp, launchChromium } from '../local-runtime/cli-chromium.ts'

export function startManagedChromium(executable: string, flags: string[]) {
  const profile = mkdtempSync(join(tmpdir(), 'mexerica-agent-browser-'))
  const browser = launchChromium(executable, profile, flags, { sandboxRequired: true })

  void browser.exited.then(() => rmSync(profile, { force: true, recursive: true })).catch(() => {})

  return browser
}

/** The actual browser must report both process isolation and seccomp, under the host's UID. */
export async function probeManagedBrowser(executable: string, flags: string[]) {
  const browser = startManagedChromium(executable, flags)
  const cdp = new Cdp(browser)
  let timeout: ReturnType<typeof setTimeout> | undefined

  try {
    return await Promise.race([
      new Promise<boolean>((resolve) => {
        timeout = setTimeout(() => resolve(false), 8_000)
      }),
      (async () => {
        void browser.exited.then(() => cdp.end())
        const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', {
          url: 'chrome://sandbox',
        })
        const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
          targetId,
          flatten: true,
        })

        for (let attempt = 0; attempt < 20; attempt++) {
          const { result } = await cdp.send<{ result: { value: string } }>(
            'Runtime.evaluate',
            {
              expression: 'document.body?.innerText ?? ""',
              returnByValue: true,
            },
            sessionId,
          )
          const value = result.value

          if (/Seccomp-BPF sandbox\s+Yes/i.test(value) && /PID namespaces\s+Yes/i.test(value))
            return true
          await new Promise((resolve) => setTimeout(resolve, 200))
        }

        return false
      })(),
    ])
  } catch {
    return false
  } finally {
    clearTimeout(timeout)
    browser.stop?.()
  }
}
