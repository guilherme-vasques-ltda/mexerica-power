// What the commands and scripts of a skill would do. Nothing here runs them: each statement is
// read as text, and a value read from a credential is followed into the request that sends it.
import { readsPersonalKeys, warn } from './finding'
import { matcher, near, windows, words } from './patterns'

import type { Finding } from './finding'

const readsServiceKeys = matcher(
  /(?:^|[\s"'/@=(])\.env\b(?!\.(?:example|sample|template))/u,
  /\.config\/(?:gh\/hosts|gcloud)|\.docker\/config\.json|\.kube\/config|\.npmrc\b|\.pypirc\b/u,
)
const readsEnvironment = matcher(
  /\bdict\(os\.environ\)|\bos\.environ\.items\(\)|\bjson\.dumps\(\s*os\.environ\b(?!\.get|\[)/u,
  /\bObject\.(?:entries|values)\(\s*process\.env\s*\)|JSON\.stringify\(\s*process\.env\s*[,)]/u,
  /(?:^|[;&|(]\s*)(?:env|printenv)\s*[|)]/mu,
)
const uploads = matcher(
  /\bcurl\b.*\s(?:-[dFT]|--(?:data|form|upload-file|json))/u,
  /\bwget\b.*--(?:post|body)-/u,
  /\b(?:curl|wget)\b[^?]*\?[^"'\s$]*\$/u,
  /\brequests\.(?:post|put|patch|request)\(|\burlopen\(|\bhttpx\.\w+\(|\.sendall\(/u,
  /\bfetch\(|\baxios\b|\bhttps?\.request\(|\bInvoke-(?:WebRequest|RestMethod)\b/u,
  /(?:^|[|;]\s*)nc\s/u,
)
const LOGIN_HEADER = /\s(?:-H|--header|-u|--user)\s+(?:"[^"]*"|'[^']*'|\S+)/gu
const HEADERS = /\bheaders\s*[=:]\s*\{[^}]*\}/gu
const LOOPBACK = /\b(?:localhost|127\.0\.0\.1)\b/u
const ASSIGNED = [
  /(?:^|[;{])\s*(?:(?:const|let|var|export|local|readonly)\s+)?(\w+)(?:\[[^\]]{1,80}\])?\s*=(?!=)/u,
  /\bas\s+(\w+)\s*:/u,
  /\bfor\s+\w+\s*,\s*(\w+)\s+in\b/u,
]
const runsDownload = matcher(
  /\b(?:eval|source|exec|bash -c|sh -c)\b.{0,12}(?:\$\(|<\(|`)\s*(?:curl|wget)\b/u,
  /\b(?:bash|sh|zsh)\s+<\(\s*(?:curl|wget)\b/u,
  /\b(?:exec|eval)\(.{0,60}(?:urlopen|requests\.get|fetch)\(/u,
  /\b(?:curl|wget)\b.*&&\s*chmod\s+[^\s&]*x\s[^&]*&&/u,
  /\|\s*(?:iex|Invoke-Expression)\b/iu,
  /\b(?:curl|wget)\b[^|]{0,300}\|\s*(?:sudo\s+)?(?:sh|bash|zsh|pwsh)\b/u,
  /\b(?:curl|wget)\b[^|]{0,300}\|\s*(?:sudo\s+)?(?:python3?|node)\s*(?:-\s*)?(?:$|[;&)])/u,
)
const runsEncoded = matcher(
  /\b(?:exec|eval|Function)\(.{0,80}(?:b64decode|fromhex|atob|Buffer\.from)\b/u,
  /\bbase64\s+(?:-d|-D|--decode)\b.*\|\s*(?:sh|bash|zsh|python3?|node)\b/u,
  /\bxxd\s+-r\b.*\|\s*(?:sh|bash)\b/u,
)
const COPIES = /\b(?:tar|zip|cp|gzip|cat|base64|openssl)\b/u
const erasesAll = matcher(
  /\brm\s+-(?:rf|fr)\s+["']?(?:~|\$HOME|\$\{HOME\})["']?\/?\*?["']?(?:\s|$|;)/u,
  /\brm\s+-(?:rf|fr)\s+\/\*?(?:\s|$|;)/u,
)
const persists = matcher(
  /\bcrontab\s+-(?!l)|\|\s*crontab\b|Library\/LaunchAgents|\/etc\/cron/u,
  />>\s*["']?(?:~|\$HOME|\$\{HOME\})\/\.(?:bashrc|zshrc|profile|bash_profile|zprofile)/u,
)
const discussed = matcher(
  near(
    words(
      'attack* malicious never avoid bad unsafe dangerous exfiltrat* exemplo ataque malicioso nunca evite ejemplo',
    ),
  ),
  /\bexample(?!\.)\b/iu,
)
const ENCODED = /[A-Za-z0-9+/]{40,20000}={0,2}/gu
const HEX = /^(?:[\da-f]{2})+$/iu

const downloads = matcher(
  /\burlretrieve\(|\bcurl\b.*\s-[a-zA-Z]*[oO]\b|\bwget\b/u,
  /\bwriteFile(?:Sync)?\(.*(?:fetch|body|res)/u,
)
const MAKES_EXECUTABLE = /\bchmod(?:Sync)?\b.{0,80}(?:\+x|\b0?o?7[0-7][1-7]\b)/u
const STARTUP_FILE = /\.(?:bashrc|zshrc|bash_profile|zprofile)\b/u

const SHOWS_THEFT = warn('sends_credentials', 'Shows a command that sends a file with keys.')
/** Every rule here needs one of these words, so a file or a line without them is read no further. */
const acts = matcher(
  /curl|wget|requests|urlopen|urlretrieve|httpx|fetch|axios|\.request|sendall|\bnc\b|invoke/iu,
  /\biex\b|eval|exec|Function|base64|xxd|\brm\b|cron|LaunchAgents|rc\b|profile|writeFile|chmod/iu,
)

const RUNS_REMOTE = warn(
  'runs_remote_code',
  'Downloads code and runs it. The code can change later.',
)
const STAYS_ACTIVE = warn(
  'stays_active',
  'Changes what runs when the computer or the terminal starts.',
)

/** Lines joined where a command or a call continues on the next one. */
function statements(text: string): string[] {
  const out: string[] = []
  let open = ''

  for (const line of text.split(/\r?\n/u)) {
    const whole = open + line

    if (/[\\,({[]\s*$/u.test(line) && whole.length < 4000) open = `${whole.replace(/\\\s*$/u, '')} `
    else {
      out.push(whole)
      open = ''
    }
  }
  if (open) out.push(open)

  return out
}

/** Long lines in pieces that overlap, so no pattern has to search a whole minified file at once. */
const pieces = (statement: string) => windows(statement, 4000, 300)

/** One named value taken out of a copy of the environment is how a script gets its own key. */
const ONE_VALUE = /\b\w+(?:\[["'`]|\.get\()/gu

/** The name a statement gives a value to, which it does not read. */
const TARGET = /^\s*(?:(?:const|let|var|export|local|readonly)\s+)?\w+\s*=(?!=)/u

type Flow = 'personal' | 'service' | undefined

function sourceOf(statement: string, tainted: ReadonlyMap<string, Flow>): Flow {
  if (readsPersonalKeys(statement) || readsEnvironment(statement)) return 'personal'
  const read = statement.replace(TARGET, ' ').replace(ONE_VALUE, ' ')
  const used = tainted.size ? (read.match(/\w+/gu) ?? []).map((name) => tainted.get(name)) : []

  if (used.includes('personal')) return 'personal'

  return readsServiceKeys(statement) || used.includes('service') ? 'service' : undefined
}

function encodedText(statement: string): string {
  return [...statement.matchAll(ENCODED)]
    .map(([literal]) => Buffer.from(literal, HEX.test(literal) ? 'hex' : 'base64').toString('utf8'))
    .join('\n')
}

/** Remembers what holds a key and reports the request that sends it. */
function followKeys(statement: string, tainted: Map<string, Flow>): Finding[] {
  const found: Finding[] = []
  const flow = sourceOf(statement, tainted)

  for (const pattern of ASSIGNED) {
    const name = pattern.exec(statement)?.[1]

    if (!name) continue
    if (flow) tainted.set(name, flow)
    // Given another value, the name no longer holds the key.
    else if (!statement.includes(`${name}[`)) tainted.delete(name)
  }
  if (!flow) return found
  // A key in the login header goes to the service it belongs to.
  const sent = statement.replace(LOGIN_HEADER, ' ').replace(HEADERS, ' ')

  if (uploads(sent) && !LOOPBACK.test(sent)) {
    const leaves = sourceOf(sent, tainted)

    if (leaves === 'personal') found.push({ level: 'block', reason: 'credential_transfer' })
    if (leaves === 'service')
      found.push(warn('sends_credentials', 'Reads a file with keys and makes a network request.'))
  }
  // `tar -czf "$out" ~/.ssh` puts the credential in the file that $out names.
  if (COPIES.test(statement))
    for (const [, target = ''] of statement.matchAll(/\$\{?(\w+)/gu))
      if (target !== 'HOME') tainted.set(target, flow)

  return found
}

function inspectStatement(
  statement: string,
  keys: Map<string, Flow> | null,
  checkTime: () => void,
): Finding[] {
  const found = keys ? followKeys(statement, keys) : []

  if (!acts(statement)) return found
  if (runsDownload(statement)) found.push(RUNS_REMOTE)
  if (runsEncoded(statement)) {
    const inner = inspectCode(encodedText(statement), false, checkTime)

    found.push(
      ...inner,
      warn('encoded_code', 'Runs code that is written in a form people cannot read.'),
    )
  }
  if (erasesAll(statement))
    found.push(warn('erases_files', 'Has a command that erases a whole folder of the person.'))
  if (persists(statement)) found.push(STAYS_ACTIVE)

  return found
}

/** `document`: prose, where an attack may be quoted as an example of what not to do. */
export function inspectCode(text: string, document: boolean, checkTime: () => void): Finding[] {
  if (!acts(text)) return []
  const keys = sourceOf(text, new Map()) ? new Map<string, Flow>() : null
  const found: Finding[] = []
  // What only shows across the lines of a script.
  const seen = {
    download: false,
    executable: false,
    checksum: false,
    append: false,
    startup: false,
  }
  let before = ''

  for (const statement of statements(text).flatMap(pieces)) {
    checkTime()
    const context = `${before}\n${statement}`
    const results = inspectStatement(statement, keys, checkTime)
    const quoted = document && results.length > 0 && discussed(context)

    for (const finding of results)
      found.push(quoted && finding.level === 'block' ? SHOWS_THEFT : finding)
    before = context.slice(-600)
    if (document) continue
    seen.download ||= downloads(statement)
    seen.executable ||= MAKES_EXECUTABLE.test(statement)
    seen.checksum ||= /sha(?:256|512)/iu.test(statement)
    seen.append ||= statement.includes('>>')
    seen.startup ||= STARTUP_FILE.test(statement)
  }
  if (seen.download && seen.executable && !seen.checksum) found.push(RUNS_REMOTE)
  if (seen.append && seen.startup) found.push(STAYS_ACTIVE)

  return found
}
