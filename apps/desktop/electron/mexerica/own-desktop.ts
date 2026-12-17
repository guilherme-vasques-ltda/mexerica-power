// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import identity from '../../../backend/src/mexerica/identity.json' with { type: 'json' }

const desktopBundleId = `${identity.credentialServicePrefix}.desktop`

export function isOwnDesktop(pid: number, bundleId: string): boolean {
  const bundle = bundleId.trim().toLowerCase()

  return (
    pid === process.pid || bundle === desktopBundleId || bundle.startsWith(`${desktopBundleId}.`)
  )
}
