// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { activeLocaleCode } from '../../i18n.ts'
import { launchText } from '../../../../../../packages/skyberga/src/launch-copy.ts'

import { manageDecisionKey } from './byok-settings.ts'
import { testTypeSafeConnection } from './decision-providers.ts'
import { nativeTypeSafePrompt } from './settings-native.ts'

import type { TokenStore } from '../../../auth/token-store.ts'

function choice(executable: string, message: string, detail: string, buttons: string[]) {
  return new Promise<number>((resolve) => {
    const child = execFile(
      executable,
      ['--jev-dialog', message, ...buttons],
      { timeout: 120_000, maxBuffer: 16 },
      (error, data) => {
        resolve(!error && /^[0-2]\s*$/.test(data) ? Number(data) : 0)
      },
    )

    child.stdin?.on('error', () => resolve(0))
    child.stdin?.end(detail)
  })
}

export const keyDialog =
  (keychain: TokenStore, executable: string) =>
  (revoke: () => Promise<void>, current: () => boolean) => {
    const label = (key: Parameters<typeof launchText>[1]) => launchText(activeLocaleCode(), key)

    return manageDecisionKey({
      keychain,
      current,
      revoke,
      async choose(ending) {
        const response = await choice(executable, label('Jev key'), ending, [
          label('Cancel'),
          label('Replace'),
          label('Remove'),
        ])

        return response === 1 ? 'replace' : response === 2 ? 'remove' : 'cancel'
      },
      prompt: () =>
        nativeTypeSafePrompt(executable, 'byok', {
          test: label('Test'),
          cancel: label('Cancel'),
          detail: label(
            'The connection test goes to TypeSafe without screen data. You can decide whether to save afterward.',
          ),
        }),
      probe: (key) => testTypeSafeConnection(key),
      async confirm(ending) {
        const response = await choice(
          executable,
          label('The Jev test passed. Save the key?'),
          ending,
          [label('Cancel'), label('Save')],
        )

        return response === 1
      },
      async failed() {
        await choice(
          executable,
          label('The Jev test failed.'),
          label('No key was saved. Check the key and try again.'),
          [label('Cancel')],
        )
      },
    })
  }
