// Mexerica: on Windows, Node cannot name a home folder of 260 characters or more: os.homedir()
// fails, and with it Pi before its first answer. A conversation's home passes that on an added
// agent, in a teammate's turn or with a long user name, so the agent is given a short link to it.
import { createHash } from 'node:crypto'
import { mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'

const LONGEST = 259

export function windowsShortHome(home, runtimeHome, platform = process.platform) {
  if (platform !== 'win32' || !home || Buffer.byteLength(home) <= LONGEST) return {}
  const links = join(runtimeHome, '.mexerica', 'h')
  const link = join(links, createHash('sha256').update(home).digest('hex').slice(0, 16))

  try {
    mkdirSync(links, { recursive: true, mode: 0o700 })
    // A junction, where a symlink needs Developer Mode or an administrator.
    symlinkSync(home, link, 'junction')
  } catch (error) {
    if (error.code !== 'EEXIST') {
      process.stderr.write(`mexerica: could not shorten the home folder: ${error.message}\n`)

      return {}
    }
  }

  return { USERPROFILE: link }
}
