import { sign } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { readDesktopRecovery } from '../../electron/mexerica/desktop-feed-recovery.ts'
import { DESKTOP_RECOVERY, desktopUpdates } from '../../electron/mexerica/desktop-update-channel.ts'
import { signedMessage } from '../../electron/mexerica/release-signing.ts'

import { keychainKey } from './release-signature.mjs'

export function signRecovery({ epoch, publicKey, minVersion }, privateKey, initialKey, recovery) {
  const payload = Buffer.from(JSON.stringify({ epoch, publicKey, minVersion }))
  const signature = sign(null, signedMessage(DESKTOP_RECOVERY, payload), privateKey)
  const text = `${JSON.stringify({ payload: payload.toString('base64'), signature: signature.toString('base64') })}\n`

  readDesktopRecovery(text, initialKey, recovery)

  return text
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [epoch, publicKey, minVersion, output] = process.argv.slice(2)

  if (
    process.platform !== 'darwin' ||
    !desktopUpdates.recovery ||
    !/^(0|[1-9]\d*)$/u.test(epoch) ||
    !minVersion ||
    !output
  )
    throw new Error(
      'Expected a configured Desktop release key and: epoch, public key (or revoke), minimum version, output file',
    )

  const text = signRecovery(
    { epoch: Number(epoch), publicKey: publicKey === 'revoke' ? null : publicKey, minVersion },
    keychainKey(),
    desktopUpdates.publicKey,
    desktopUpdates.recovery,
  )

  await writeFile(output, text, { mode: 0o600, flag: 'wx' })
}
