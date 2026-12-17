// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const desktopBundleId = 'computer.mexerica.desktop'

export function isOwnDesktop(pid: number, bundleId: string): boolean {
  const bundle = bundleId.trim().toLowerCase()

  return (
    pid === process.pid || bundle === desktopBundleId || bundle.startsWith(`${desktopBundleId}.`)
  )
}
