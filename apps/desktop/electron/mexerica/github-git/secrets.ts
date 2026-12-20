// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const names = new Set(['credentials.json', '.npmrc', '.pypirc', '.netrc'])
const envExamples = new Set(['.env.example', '.env.sample', '.env.template'])

export function blockedSecretPaths(paths: string[]): string[] {
  return paths.filter((entry) => {
    const base = (entry.split(/[\\/]/).pop() ?? '').toLowerCase()

    if (base === '.env' || (base.startsWith('.env.') && !envExamples.has(base))) return true
    if (names.has(base)) return true

    return (
      /\.(?:pem|key|p12|pfx)$/.test(base) ||
      base.startsWith('id_rsa') ||
      base.startsWith('id_ed25519')
    )
  })
}
