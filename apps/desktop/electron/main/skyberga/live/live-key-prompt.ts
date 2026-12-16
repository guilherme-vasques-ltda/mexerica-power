// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { credentialServices } from '../../../../../../brand/credential-services.ts'
import { secureStorageEnabled } from '../../../auth/token-store.ts'
import { macKeyPresence } from '../../mexerica/skyberga/decision-credentials.ts'
import { execFile } from 'node:child_process'
import { isLiveProvider } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { liveAccounts } from './live-provider.ts'
import type { LiveProvider } from '../../../../../../packages/skyberga/src/v1.4.ts'

export async function liveKeyStatus() {
  const has = (provider: LiveProvider) =>
    secureStorageEnabled() &&
    macKeyPresence(credentialServices.provider, liveAccounts[provider]).catch(() => false)
  const [geminiLiveKeySaved, openaiRealtimeKeySaved] = await Promise.all([
    has('gemini_live'),
    has('openai_realtime'),
  ])

  return { geminiLiveKeySaved, openaiRealtimeKeySaved }
}

function ask(provider: LiveProvider) {
  const name = provider === 'gemini_live' ? 'Gemini Live' : 'OpenAI Realtime'
  const script =
    'text returned of (display dialog "Enter the API key for ' +
    name +
    '." with title "Skyberga Live" default answer "" with hidden answer buttons {"Cancel", "Save"} default button "Save" cancel button "Cancel")'

  return new Promise<string | null>((resolve) => {
    execFile(
      '/usr/bin/osascript',
      ['-e', script],
      { encoding: 'buffer', maxBuffer: 4096 },
      (error, stdout) => {
        const key = error ? null : stdout.toString('utf8').trim()

        stdout.fill(0)
        resolve(key)
      },
    )
  })
}

export function createLiveKeyPrompt(
  keychain: { set(account: string, value: string): Promise<void> },
  revoke: (provider: LiveProvider) => void,
  prompt = ask,
) {
  let open = false

  return async (provider: unknown, trusted: () => boolean) => {
    if (
      open ||
      (prompt === ask && (process.platform !== 'darwin' || !secureStorageEnabled())) ||
      !isLiveProvider(provider) ||
      !trusted()
    )
      return { saved: false }
    open = true
    try {
      const key = await prompt(provider)

      if (!key || !/^[A-Za-z0-9_./~+\-=]{1,2048}$/.test(key) || !trusted()) return { saved: false }
      revoke(provider)
      await keychain.set(liveAccounts[provider], key)
      revoke(provider)

      return { saved: trusted() }
    } catch {
      return { saved: false }
    } finally {
      open = false
    }
  }
}
