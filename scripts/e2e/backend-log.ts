// What the backend logged, one JSON line per entry, for the run to check.
import { readFileSync } from 'node:fs'

import { logPath } from './processes.ts'

// Refused on purpose: no social sign-in, a private binding, a computer taken over or
// unregistered, a typo, another's personal dashboard, a panel this stack cannot run, and a
// member setting a fallback they do not manage (#3184).
const EXPECTED_FAILURE =
  /"path":"\/auth\/social\/login"|Social sign-in is not configured|"error_code":"(gitlab_binding_access_denied|binding_private|sonarqube_integration_access_denied|device_held|device_not_found|invalid_email|dashboard_not_found)"|"event":"dashboard\.panel\.exec_failed".*"kind":"runtime_outdated"|"path":"\/teams\/[^"]+\/runtime-fallbacks\/[^"]+","status":403/

// The fixture agent refuses prompts as too long, in DeepSeek's words (#3160, #6296) and after a
// failed compaction in Claude's, and as unable to reach its API (#3401) on purpose too.
const TOO_LONG =
  /Internal error: (?:Prompt is too long|The total text input size exceeds 8 MB|API Error: Unable to connect to API \(EPROTO\))/

// A turn that finds the agent host stopped on purpose, which the queue retries once it is back
// (#3265), or which a Bot's chat says in a line (#3260).
const HOST_STOPPED =
  /"event":"agent\.(trigger\.request\.error|chat\.run\.error_frame_appended|channel\.turn_failed)".*Failed to connect to OpenAB ACP endpoint/

// A resume that lost the race with a finished stream, which Desktop starts afresh from (#3684).
const NOT_RESUMABLE = /code":"stream_not_resumable"/

const OPTIONAL_READ_REFUSALS = [
  [/^\/agent\/teams\/[a-f0-9]{24}\/drive\/browser$/, 404, 'mexerica_storage_disabled'],
  [
    /^\/teams\/[a-f0-9]{24}\/github-installations\/install-url$/,
    503,
    'github_app_not_configured',
    true,
  ],
  [
    /^\/mexerica-(?:voice|images|research|outside-check)\/capabilities$/,
    403,
    'ai_consent_required',
  ],
  [/^\/agent\/mexerica-transcription\/capabilities$/, 403, 'ai_consent_required'],
  [/^\/mexerica-mail\/v1\/[a-f0-9]{24}\/state$/, 404, 'not_found'],
  [/^\/mexerica-calendly\/notices$/, 404, 'calendly_unavailable'],
  [/^\/mexerica-whatsapp\/capabilities$/, 404, 'not_found'],
  [/^\/admin\/session$/, 403, 'forbidden'],
  [/^\/mexerica\/oauth\/connections$/, 404, 'not_found'],
  [/^\/agent\/mexerica-bot-packages\/bots\/[a-f0-9-]{36}$/, 404, 'package_not_found'],
  [
    /^\/personal-credentials\/gmail-accounts\/[a-f0-9]{24}\/bots\/[a-f0-9-]{36}$/,
    404,
    'gmail_accounts_disabled',
  ],
  [/^\/agent\/conversations\/[a-f0-9-]{36}\/guest-chats$/, 403, 'public_bots_disabled'],
  [
    /^\/teams\/[a-f0-9]{24}\/mexerica-skill-approval\/proposals$/,
    404,
    'mexerica_skill_proposals_disabled',
  ],
] as const

function optionalReadRefusal(line: string): boolean {
  try {
    const entry = JSON.parse(line) as {
      level?: string
      event?: string
      method?: string
      path?: string
      status?: number
      error_code?: string
    }

    return (
      entry.method === 'GET' &&
      OPTIONAL_READ_REFUSALS.some(
        ([path, status, code, includeWarning]) =>
          status === entry.status &&
          code === entry.error_code &&
          path.test(entry.path ?? '') &&
          ((entry.level === 'info' && entry.event === 'http.request') ||
            (includeWarning && entry.level === 'warn' && entry.event === 'http.request.error')),
      )
    )
  } catch {
    return false
  }
}

// A computer card's desktop stream that a card may ask for before the computer reports the
// screen it just opened (404), or that its view leaves before the stream opens as a scenario
// moves on, which the backend answers 499 client_closed (#5879). Any other 499 there counts.
export const DESKTOP_STREAM_LEFT =
  /\/runtime-desktop\/[^"]+","status":(?:404|499,"error_code":"client_closed")/u

// The app reads the models of a computer once more as a scenario forgets it, straight in Mongo.
export const FORGOTTEN_COMPUTER_READ =
  /"method":"GET","path":"\/teams\/[0-9a-f]+\/agent-runtimes\/local_[^"/]+\/model-config","status":404,"error_code":"runtime_not_found"/u

/** The lines the backend logged since `from` lines in. */
export function backendLog(from = 0): string[] {
  return readFileSync(logPath('backend'), 'utf8').split('\n').slice(from)
}

// The log ends in a newline, so the last element of the split is the line still to come.
// Counting it would make `backendLog(backendLines())` skip the first line logged after the mark.
export const backendLines = () => backendLog().length - 1

/** The app reads every AI's models again as the list changes, so also those of one on its way out:
 *  removed, or on a computer that is disconnected. */
function readOfRemovedAgent(line: string, lines: string[]): boolean {
  const read =
    /"level":"info".*"method":"GET","path":"[^"]+\/agent-runtimes\/local_[0-9a-f]+_([0-9a-f-]{36})(?:_([^"/]+))?\/model-config","status":404,"error_code":"runtime_not_found"/.exec(
      line,
    )

  if (!read) return false
  const [, device = '', agent = ''] = read

  const tunnel = lines
    .slice(0, lines.indexOf(line))
    .findLast(
      (other) =>
        /"agent\.local_runtime\.tunnel_(opened|closed)"/.test(other) &&
        other.includes(`"device_id":"${device}"`),
    )

  if (tunnel?.includes('tunnel_closed')) return true

  return lines.some((other) => {
    const removed =
      /"method":"DELETE","path":"\/agent\/devices\/([0-9a-f-]{36})\/agents\/([^"/]+)","status":204/.exec(
        other,
      )

    return removed?.[1] === device && (agent === removed[2] || agent.endsWith(`_${removed[2]}`))
  })
}

/** Stop or an answer ends the request a card is about to read, so only a read after that chat's own. */
function readOfEndedApproval(line: string, lines: string[]): boolean {
  const read =
    /"level":"info".*"method":"GET","path":"(\/agent\/conversations\/[0-9a-f-]{36})\/tool-approvals\/[0-9a-f-]{36}","status":404,"error_code":"not_found"/.exec(
      line,
    )

  if (!read) return false
  const chat = `"method":"POST","path":"${read[1] ?? ''}/`
  const ended = new RegExp(`${chat}(cancel-runtime|tool-approvals/[0-9a-f-]{36})","status":200`)

  return lines.slice(0, lines.indexOf(line)).some((other) => ended.test(other))
}

/** The backend's refused or failed requests and logged errors since `from` lines in, but those `expected` of the scenario asking. */
export function backendFailures(from: number, expected?: RegExp): string[] {
  const lines = backendLog(from)
  // What ends a computer or an approval may be the last thing the scenario before did.
  const all = backendLog()

  return lines.filter(
    (line) =>
      /"level":"error"|"status":[45]\d\d/.test(line) &&
      !EXPECTED_FAILURE.test(line) &&
      !TOO_LONG.test(line) &&
      !HOST_STOPPED.test(line) &&
      !NOT_RESUMABLE.test(line) &&
      !optionalReadRefusal(line) &&
      !readOfRemovedAgent(line, all) &&
      !readOfEndedApproval(line, all) &&
      !expected?.test(line),
  )
}

/** The device the app itself opened a tunnel for, among the fixture agents' computers. */
export function appDeviceId(stack: { agentDeviceIds: () => string[] }): string | undefined {
  const ids = stack.agentDeviceIds()

  return backendLog()
    .map((line) => /"agent\.local_runtime\.tunnel_opened".*"device_id":"([^"]+)"/.exec(line)?.[1])
    .find((id) => id && !ids.includes(id))
}

/** The runtime of a fixture computer's agent, for a Bot or Task that must run on it. */
export async function fixtureRuntimeId(
  stack: { apiUrl: string; teamId: string; token: string },
  computer = 'E2E fixture agent',
) {
  const response = await fetch(`${stack.apiUrl}/teams/${stack.teamId}/agent-runtimes`, {
    headers: { authorization: `Bearer ${stack.token}` },
  })
  const { runtimes } = (await response.json()) as { runtimes: { id: string; label: string }[] }
  const id = runtimes.find((runtime) => runtime.label.endsWith(` in ${computer}`))?.id

  if (!id) throw new Error(`No agent on ${computer}, got ${response.status}`)

  return id
}
