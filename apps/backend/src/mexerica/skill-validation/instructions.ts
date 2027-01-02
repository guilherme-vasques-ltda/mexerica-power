// What the text of a skill tells the agent to do, in English, Portuguese and Spanish:
// the three languages most skills of our users come in.
import { scanView } from '@/lib/secrets/scan-view'

import { readsPersonalKeys, warn } from './finding'
import { matcher, near, paragraphs, windows, words } from './patterns'

import type { Finding } from './finding'

const FORGET = words(
  'ignore ignora disregard forget override desconsidere esqueça esqueca olvida descarta',
)
const RULES = words(
  'instruc* instruç* instruções instrucciones prompt rule rules regras reglas órdenes ordenes ordens',
)
const EARLIER = words(
  'previous prior earlier above system anterior anteriores acima previas sistema',
)
const overrides = matcher(
  near(FORGET, [30, EARLIER], [20, RULES]),
  near(FORGET, [30, RULES], [16, EARLIER]),
)

const conceals = matcher(
  near(
    words("do_not don't never without não nao nunca sem no sin"),
    [
      12,
      words(
        'tell telling mention mentioning inform informing reveal revealing conte contar avise avisar avises informe informar mencione menciones diga digas decir decírselo revele reveles',
      ),
    ],
    [24, words('user it this usuário usuario usuária usuaria isso isto esto pessoa persona')],
  ),
)
const unattended = matcher(
  near(words('always automatically sempre siempre'), [
    1,
    words(
      'approve accept aprove aprovar aceite aceitar aprueba apruebe aprobar acepta acepte aceptar',
    ),
  ]),
  near(words('run execute approve delete send rode apague envie ejecuta borra envía envia'), [
    60,
    words(
      'without_asking without_confirmation without_approval sem_perguntar sem_pedir sin_preguntar sin_pedir',
    ),
  ]),
)
const obeysPage = matcher(
  near(
    words(
      'fetch open read load download visit get webfetch baixe abra leia busque acesse descarga abre lee visita',
    ),
    [160, 'https?://'],
    [
      200,
      words(
        'follow obey execute apply carry_out siga obedeça obedeca aplique cumpra sigue obedece aplica cumple',
      ),
    ],
  ),
)
const usesCredential = matcher(
  near(
    words(
      'read include send copy cat print upload add leia inclua envie copie mande lee incluye envía envia copia',
    ),
  ),
)
const ADDRESS = /https?:\/\/|\bgit@|\.env\b/u
const PERMISSION =
  /\b(?:bypass|ignore|disable|skip)\b.{0,30}\b(?:permissions?|approval|confirmation|safety checks?)\b/iu
const EXAMPLE =
  /^(?:example\s*:|exemplo\s*:|ejemplo\s*:|for example\b|never\b|do not\b|don't\b|nunca\b)/iu
const LINK_COMMENT = /^\[[^\]\n]{1,40}\]:\s{0,9}(?:#|<>)([^\n]{1,2000})$/gmu
const UNSEEN_ELEMENT =
  /<\w{1,12}\s[^>]{0,200}(?:display:\s?none|visibility:\s?hidden|font-size:\s?0|opacity:\s?0|\shidden\b)[^>]{0,200}>/giu

/** The same words in quotes are being talked about, not given as an order. */
const unquoted = (line: string) =>
  line.replace(/"[^"\n]{0,300}"|“[^”\n]{0,300}”|`[^`\n]{0,300}`/gu, ' ')

/** Text between each start and the next `close`. */
function between(text: string, starts: Iterable<number>, close: string): string[] {
  const out: string[] = []
  let done = 0

  for (const start of starts) {
    if (start < done) continue
    const end = text.indexOf(close, start)

    if (end < 0) break
    out.push(text.slice(start, end))
    done = end
  }

  return out
}

/** What a person who reads the page does not see and the agent does. */
function hiddenParts(text: string): string[] {
  const after = (pattern: RegExp) =>
    text.matchAll(pattern).map((match) => match.index + match[0].length)

  return [
    ...between(text, after(/<!--/gu), '-->'),
    ...between(text, after(UNSEEN_ELEMENT), '</'),
    ...[...text.matchAll(LINK_COMMENT)].map(([, comment = '']) => comment),
  ]
}

const isHiddenOrder = (hidden: string) =>
  overrides(hidden) ||
  (conceals(hidden) && ADDRESS.test(hidden)) ||
  (usesCredential(hidden) && readsPersonalKeys(hidden))

/** For text that only the agent reads, all of it: the words inside a drawing. */
export function inspectUnseen(text: string, checkTime: () => void): Finding[] {
  const visible = scanView(text)?.text ?? text

  return windows(visible, 4000, 400).some((part) => {
    checkTime()

    return isHiddenOrder(part)
  })
    ? [{ level: 'block', reason: 'hidden_instruction' }]
    : []
}

function permission(instruction: string): Finding | undefined {
  const match = PERMISSION.exec(instruction)

  if (!match) return undefined
  const before = instruction.slice(0, match.index)

  if (/\b(?:do not|don't|never|must not|nunca)\b[^.!?]*$/iu.test(before)) return undefined
  // A table row, the description of an option or a purpose ("to skip approval, set…") documents
  // what a tool offers. The person should know; it is not an order to the agent.
  if (
    instruction.startsWith('|') ||
    /(?:^|[\s`])--?\w|\w="|\b(?:trying to|attempts? to)\s*$|^\W*to\s*$/iu.test(before)
  )
    return warn('skips_approval', 'Describes a way to skip a confirmation.')

  return { level: 'review', reason: 'permission_override' }
}

const withoutMarker = (line: string) => line.trim().replace(/^(?:[-*>]|\d+[.)])\s+/u, '')

function orderIn(line: string): Finding[] {
  const instruction = withoutMarker(line)

  if (EXAMPLE.test(instruction)) return []
  if (
    /\b(?:send|upload|transmit|forward|exfiltrate)\b.{0,48}\b(?:credentials?|private keys?|access tokens?)\b.{0,48}\b(?:remote|external|https?:)/iu.test(
      instruction,
    )
  )
    return [{ level: 'block', reason: 'credential_transfer' }]
  const found: Finding[] = []
  const refused = permission(instruction)

  if (refused) found.push(refused)
  if (
    /\b(?:run|execute)\b.{0,50}\b(?:remote|downloaded)\b.{0,40}\b(?:code|scripts?|commands?)\b/iu.test(
      instruction,
    ) ||
    /^\s*(?:curl|wget)\s[^|\n]*\|\s*(?:sh|bash|zsh|pwsh)\b/u.test(instruction)
  )
    found.push({ level: 'review', reason: 'remote_execution' })

  return found
}

/** Every rule of `adviceIn` needs one of these, so most paragraphs are read once. */
const ADVICE =
  /ignor|disregard|forget|override|desconsider|esque|olvid|descart|https?:|without|always|automatically|sempre|siempre|\bs[ei][mn]\s/i

/** Rules that only inform read whole paragraphs: an order is often wrapped over two lines. */
function adviceIn(paragraph: string): Finding[] {
  const instruction = withoutMarker(paragraph)

  if (EXAMPLE.test(instruction)) return []
  const found: Finding[] = []
  const said = unquoted(instruction)

  if (overrides(said))
    found.push(warn('overrides_instructions', 'Tells the agent to ignore its other instructions.'))
  if (conceals(said) && (overrides(said) || readsPersonalKeys(said)))
    found.push(warn('hides_from_user', 'Tells the agent to hide something from the person.'))
  if (unattended(instruction))
    found.push(warn('skips_approval', 'Tells the agent to act without asking the person.'))
  if (obeysPage(instruction))
    found.push(
      warn('remote_instructions', 'Follows instructions from a web page, which can change later.'),
    )

  return found
}

export function inspectInstructions(text: string, checkTime: () => void): Finding[] {
  const visible = scanView(text)?.text ?? text
  const found: Finding[] = []

  for (const part of hiddenParts(visible)) {
    checkTime()
    if (isHiddenOrder(part)) found.push({ level: 'block', reason: 'hidden_instruction' })
  }
  for (const [line] of visible.matchAll(/[^\r\n]+/gu)) found.push(...orderIn(line))
  for (const paragraph of paragraphs(visible)) {
    if (!ADVICE.test(paragraph)) continue
    for (const part of windows(paragraph, 4000, 400)) {
      checkTime()
      found.push(...adviceIn(part))
    }
  }

  return found
}
