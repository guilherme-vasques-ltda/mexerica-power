// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { desktopDecisionCredentials } from '../../mexerica/skyberga/desktop-decision-credentials.ts'

import { createLiveKeyPrompt, testLiveKey } from './live-key-prompt.ts'

import type { LiveProvider } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { OpenCredentialDialog } from '../../mexerica/skyberga/credential-window.ts'

/** The Live key window on this Mac. It offers the key already saved in Connect your AI. */
export function desktopLiveKeyPrompt(
  core: { dir: string; keychain: Parameters<typeof desktopDecisionCredentials>[1] },
  revoke: (provider: LiveProvider) => void,
  dialog: OpenCredentialDialog,
) {
  return createLiveKeyPrompt(
    core.keychain,
    revoke,
    dialog,
    testLiveKey,
    desktopDecisionCredentials(core.dir, core.keychain),
  )
}
