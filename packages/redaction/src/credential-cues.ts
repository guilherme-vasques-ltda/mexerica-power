// A step of a list that names a credential and seems to carry it, in prose the redaction patterns do not know.
// Shared so the server hides it before it is stored and the Desktop before it is shown.
export const CREDENTIAL_HIDDEN = '[•••]'
const CREDENTIAL_CUES = [
  'senha',
  'password',
  'passwd',
  'pwd',
  'passcode',
  'token',
  'secret',
  'segredo',
  'api key',
  'api_key',
  'api-key',
  'apikey',
  'chave',
  'credencia',
  'credential',
  'contraseña',
  'contrasena',
  'mot de passe',
  'passwort',
  'kennwort',
]
const IS_WORDS = new Set(['é', 'is', 'es', 'est', 'ist'])

/** A step that names a credential and seems to carry it, in prose the redaction patterns do not know. */
export function carriesCredential(text: string): boolean {
  const lower = text.toLowerCase()
  const found = CREDENTIAL_CUES.map((cue) => ({ cue, at: lower.indexOf(cue) })).filter(
    ({ at }) => at >= 0,
  )

  const first = found.toSorted((a, b) => a.at - b.at)[0]

  if (!first) return false
  const { cue, at } = first
  const after = lower.slice(at + cue.length)
  const words = after.split(' ').filter(Boolean)

  return (
    /[:=]\s*\S/.test(after) ||
    (IS_WORDS.has(words[0] ?? '') && words.length > 1) ||
    words.some((word) => /[\d_@#$%^&*+/\\]/.test(word))
  )
}
