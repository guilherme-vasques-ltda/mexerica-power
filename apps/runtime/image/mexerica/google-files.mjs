// Mexerica: whether a connection to Google made with a key may send a person's file. Google asks for
// professional use, age, region and billing; Desktop keeps the answers beside the connection in Pi's
// models.json (main/mexerica/pi-google-access.ts), one per team, bound to the key they were given for.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The version of the text a person answers (google-access.ts). */
export const GOOGLE_TERMS = '2026-12-20.1'
const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta'

const own = (object, name) =>
  object && Object.hasOwn(object, name ?? '') ? object[name] : undefined
const read = (dir, name) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
const connection = (dir, id) => own(read(dir, 'models.json').providers, id)

/** `project`, which the key belongs to, and each team's answers by its id. */
export const readGoogleAccess = (dir, id) => connection(dir, id)?.googleAccess

/** What the answers are bound to: another key needs answers of its own. */
export function googleRevision(dir, id) {
  if (!id.startsWith('key-') || connection(dir, id)?.baseUrl !== GOOGLE) return undefined
  const key = own(read(dir, 'auth.json'), id)?.key
  return key
    ? createHash('sha256')
        .update(JSON.stringify([id, key]))
        .digest('hex')
    : undefined
}

/** The rule of the app's own engine: everything declared, in today's text, for this team and key. */
export function googleFilesDeclared(dir, id, team) {
  try {
    const said = own(readGoogleAccess(dir, id)?.teams, team)
    return (
      said?.status === 'declared' &&
      said.termsVersion === GOOGLE_TERMS &&
      [said.professional, said.adult, said.regionEligible, said.billingActive].every(
        (answer) => answer === true,
      ) &&
      Boolean(said.countryCode && said.projectId) &&
      said.credentialRevision === googleRevision(dir, id)
    )
  } catch {
    return false
  }
}
