// Signs the files that announce a release with the Mexerica release key (ed25519).
// The private key stays in the macOS Keychain of the machine that publishes; the
// public half is built into the Desktop app, the CLI and the install script.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { execFileSync } from 'node:child_process'

export const RELEASE_PUBLIC_KEY = 'iN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw='
/** The namespace an SSH signature is made for, so it is not valid for any other use. */
export const SSH_NAMESPACE = 'mexerica-release'
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

/** The release key, read from the Keychain item that holds its PKCS#8 PEM in base64. */
export function keychainKey() {
  const stored = execFileSync(
    'security',
    ['find-generic-password', '-s', 'mexerica-release-signing', '-a', 'mexerica-release', '-w'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  )

  return createPrivateKey(Buffer.from(stored.trim(), 'base64').toString('utf8'))
}

export function publicKeyOf(base64) {
  return createPublicKey({
    key: Buffer.concat([SPKI_PREFIX, Buffer.from(base64, 'base64')]),
    format: 'der',
    type: 'spki',
  })
}

const sshString = (bytes) => {
  const length = Buffer.alloc(4)

  length.writeUInt32BE(bytes.length)

  return Buffer.concat([length, Buffer.from(bytes)])
}

/** What an SSH signature (ssh-keygen -Y sign) covers for these bytes. */
function sshSigned(bytes) {
  return Buffer.concat([
    Buffer.from('SSHSIG'),
    sshString(SSH_NAMESPACE),
    sshString(''),
    sshString('sha512'),
    sshString(createHash('sha512').update(bytes).digest()),
  ])
}

/**
 * What the key signs for a file: its place on the download site, then its bytes,
 * so a signature is valid only for the file it was made for.
 */
export function signedMessage(name, bytes) {
  return Buffer.concat([Buffer.from(`mexerica-release:${name}\n`), bytes])
}

/**
 * The two signatures published beside the file at `name`: `.sig`, the raw ed25519 signature
 * in base64 that the app and the CLI check, and `.sshsig`, the same key's SSH
 * signature that the install script checks with ssh-keygen where openssl lacks
 * ed25519 (macOS). Each is checked against the built-in public key before use.
 */
export function signatures(name, file, privateKey, publicKey = RELEASE_PUBLIC_KEY) {
  const bytes = signedMessage(name, file)
  const raw = sign(null, bytes, privateKey)
  const ssh = sign(null, sshSigned(bytes), privateKey)
  const key = publicKeyOf(publicKey)

  if (!verify(null, bytes, key, raw) || !verify(null, sshSigned(bytes), key, ssh))
    throw new Error('the signing key is not the release key the apps trust')
  const keyBlob = Buffer.concat([
    sshString('ssh-ed25519'),
    sshString(Buffer.from(publicKey, 'base64')),
  ])
  const blob = Buffer.concat([
    Buffer.from('SSHSIG'),
    Buffer.from([0, 0, 0, 1]),
    sshString(keyBlob),
    sshString(SSH_NAMESPACE),
    sshString(''),
    sshString('sha512'),
    sshString(Buffer.concat([sshString('ssh-ed25519'), sshString(ssh)])),
  ])
  const armored = blob
    .toString('base64')
    .match(/.{1,70}/gu)
    .join('\n')

  return {
    sig: Buffer.from(`${raw.toString('base64')}\n`),
    sshsig: Buffer.from(`-----BEGIN SSH SIGNATURE-----\n${armored}\n-----END SSH SIGNATURE-----\n`),
  }
}
