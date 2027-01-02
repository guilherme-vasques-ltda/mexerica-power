const secretDirectories = new Set(['.ssh', '.aws', '.gnupg'])
const secretNames = new Set(['.npmrc', '.pypirc', '.netrc', '.git-credentials', 'credentials.json'])
const secretExtension = /\.(?:pem|key|p12|pfx|jks|keystore|kdbx)$/u

/** Recognizes protected names in Git paths on any supported desktop OS. */
export function isSecretPath(path: string): boolean {
  const parts = path.toLowerCase().split(/[/\\]/u)
  return parts.some((part) => {
    const name = part.replace(/[. ]+$/u, '')
    return (
      secretDirectories.has(name) ||
      secretNames.has(name) ||
      name.startsWith('.env') ||
      name.startsWith('id_rsa') ||
      name.startsWith('id_ed25519') ||
      secretExtension.test(name)
    )
  })
}
