// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A cell of LibreOffice takes a value written to it and ignores it. The engine that reads the window
// knows the way: it goes to the cell by its address, types and commits it, and reads it back.
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { Node } from './ax-snapshot.ts'
import type { AxFacts } from './confirm-policy.ts'

const CALC = 'org.libreoffice.script'
/** What ends a cell in a text with several. */
const BREAKS = /[\n\r\t\v\f\u0085\u2028\u2029]/u
/** A character nobody sees and LibreOffice leaves out, joining what is around it. */
const HIDDEN = /(?![\n\r\t\v\f\u0085])\p{Cc}/u
const ADDRESS = /^[a-z]{1,3}[1-9]\d{0,6}$/iu
/** Functions that only count with what is in the sheet, as LibreOffice names them in each language. */
const COUNTS = new Set(
  `SUM SUMIF AVERAGE MIN MAX COUNT COUNTA COUNTIF IF AND OR NOT ROUND ABS
   SOMA SOMASE SOMA.SE MÉDIA MÍNIMO MÁXIMO CONT.NÚM CONT.VALORES CONT.SE CONTAR CONTAR.VAL CONTAR.SE
   SE E OU NÃO ARRED
   SUMA SUMAR.SI PROMEDIO MÍN MÁX CONTARA CONTAR.SI SI Y O NO REDONDEAR
   SOMME SOMME.SI MOYENNE NB NBVAL NB.SI ET NON ARRONDI
   SOMMA SOMMA.SE MEDIA CONTA.NUMERI CONTA.VALORI CONTA.SE ARROTONDA ASS
   SUMME SUMMEWENN MITTELWERT ANZAHL ANZAHL2 ZÄHLENWENN WENN UND ODER NICHT RUNDEN
   SUMA.JEŻELI ŚREDNIA MAKS LICZBA NIEPUSTE LICZ.JEŻELI JEŻELI I LUB NIE ZAOKR MODUŁ.LICZBY
   СУММ СУММЕСЛИ СРЗНАЧ МИН МАКС СЧЁТ СЧЁТА СЧЁТЕСЛИ ЕСЛИ И ИЛИ НЕ ОКРУГЛ`.split(/\s+/u),
)

/**
 * A formula works as soon as it is typed, and one may open an address with what other cells hold,
 * with no question: WEBSERVICE, DDE, INDIRECT, a cell of another file, a macro. So only the
 * functions above go, and nothing that names another file.
 */
export function staysInSheet(typed: string) {
  if (HIDDEN.test(typed)) return false
  const text = typed
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .trimStart()

  if (!/^[=+-]/u.test(text)) return true
  const bare = text.replace(/"[^"]*"/gu, ' ')

  return (
    !/["'#|[\]{}]/u.test(bare) &&
    bare
      .split('(')
      .slice(0, -1)
      .map((before) =>
        before
          .trimEnd()
          .split(/[^\p{L}\p{N}_.]/u)
          .at(-1)!,
      )
      .every((name) => !/\p{L}|_/u.test(name) || COUNTS.has(name.toUpperCase()))
  )
}

const named = ({ title, label }: { title?: string; label?: string }) => title || label || ''
const cellIn = (nodes: readonly Node[]) =>
  nodes.some((node) => node.automation_id === 'pos_window' || ADDRESS.test(named(node)))

/** Nobody is writing in a cell: what is typed in one is then all it will hold. */
export const atRest = (focus: AxFacts | null) =>
  focus?.role === 'AXTable' || (focus?.role === 'AXTextField' && ADDRESS.test(named(focus)))

/** One character: key by key, or after what a cell holds, no step has the whole formula to check. */
export const spells = (keys: string, bundleId: string | null | undefined) =>
  bundleId === CALC && /^(?:(?:shift|opt)\+)*[^+]$/iu.test(keys)

/** The box with the name of the font: the window of a document has it, and that of a wizard does not. */
const FONT = 'fontnamecombobox'

/**
 * A text of LibreOffice that may be a part of a formula: its line, a cell being written in or the
 * wizard. Only the window of a document, read to its end and with no cell, takes text.
 */
export const joinsFormula = (
  { bundleId, nodes, cut }: { bundleId?: string; nodes: readonly Node[]; cut?: unknown },
  role: string,
) =>
  bundleId === CALC &&
  role === 'AXTextArea' &&
  (!!cut || cellIn(nodes) || !nodes.some((node) => node.automation_id === FONT))

/** The engine call that writes this cell, or null for any other control. */
export function cellCall(
  intent: ActionIntent,
  bundleId: string | null | undefined,
  args: Record<string, unknown>,
) {
  if (intent.action !== 'type_text' || bundleId !== CALC) return null
  const { role, redactedLabel } = intent.target.semantic

  if (role !== 'AXTextField' || !ADDRESS.test(redactedLabel) || /[\n\r\t]/u.test(intent.args.text))
    return null
  // The tool refuses a call with anything it does not know.
  const { session, pid, window_id, element_token } = args

  return {
    tool: 'set_value' as const,
    args: { session, pid, window_id, element_token, value: intent.args.text },
  }
}

/**
 * Typing this in LibreOffice may send what a sheet holds somewhere else. In any field, as the line of
 * the formula writes in the cell too, and a new line or a tab goes on in another one.
 */
export const leavesSheet = (intent: ActionIntent, bundleId: string | null | undefined) =>
  intent.action === 'type_text' &&
  bundleId === CALC &&
  !intent.args.text.split(BREAKS).every(staysInSheet)

/** What was copied last, as the apps are given it. */
export type Copied = { text: string; html: string }

/** How LibreOffice names what pastes, in the languages of this app. */
const PASTE_WORDS = [
  '(?<!\\p{L})(?:paste|colar|pegar|coller|incolla|einfügen|wklej|вставить|вставити|tempel)',
  '貼り付け|붙여|粘[贴貼]|貼上|วาง|चिपका|পেস্ট|چسپاں',
]
const PASTE = new RegExp(PASTE_WORDS.join('|'), 'iu')
const pastesKeys = (keys: string) => /^(?:(?:opt|shift)\+)*cmd\+(?:(?:opt|shift)\+)*v$/iu.test(keys)
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}
/** A character a page writes in a code that is not one of those above, or that has no end. */
const UNKNOWN = /&(?!(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);)/iu
const NO_CHARACTER = '\0'
const decoded = (html: string) =>
  html.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/giu, (all, ten, sixteen, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all
    const code = ten ? Number(ten) : parseInt(sixteen, 16)

    return code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)
      ? NO_CHARACTER
      : String.fromCodePoint(code)
  })

/** A cell as Google Sheets names it beside a copied one, counted from there. */
const FROM_THERE = /R\[-?\d+\]C\[-?\d+\]/gu
const MAX_PAGE = 1_000_000
/** A tag, a tab or the end of a line: a cell may start there, or both sides may be joined. */
const EDGE = '\uE000'
/** What may open a formula where a cell may start. A number with its sign, alone there, does not. */
const OPENS = new RegExp(
  `(?:^|${EDGE}) ?(?![+-] ?(?:R\\$|\\p{Sc})? ?\\d[\\d.,]* ?%?(?:$|${EDGE}(?:$|[\\p{L}\\p{N}+-])))[=+-]`,
  'u',
)

/**
 * Whether a copied text may become a formula that leaves the sheet. Where LibreOffice starts each
 * cell is not guessed: from the first sign that may open a formula on, everything has to be harmless.
 * With a hidden character, nothing is told for sure.
 */
function mayLeave(copied: string) {
  if (HIDDEN.test(copied)) return true
  const text = copied
    .normalize('NFKC')
    .replace(/["\p{Cf}]/gu, '')
    .split(BREAKS)
    .join(EDGE)
    .replace(/[\s\uE000]+/gu, (run) => (run.includes(EDGE) ? EDGE : ' '))
  const at = text.search(OPENS)

  return at >= 0 && !staysInSheet('=' + text.slice(at).replaceAll(EDGE, ''))
}

/** The text of a page, and each value kept beside it: a sheet may take a formula from there. */
function partsOf(html: string): string[] | null {
  const text = html.replace(/<[^<>]*>/gu, EDGE)

  if (html.length > MAX_PAGE || UNKNOWN.test(html) || /[<>]/u.test(text)) return null
  const beside = html.matchAll(/=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/gu)

  return [
    decoded(text),
    ...[...beside].map(([, a, b, c]) => decoded(a ?? b ?? c ?? '').replace(FROM_THERE, 'A1')),
  ]
}

/** Pasting in LibreOffice what would not be typed there: a formula that may take the sheet elsewhere. */
export async function pastesOut(
  input: { keys?: string; names?: readonly string[] },
  bundleId: string | null | undefined,
  copied: (() => Promise<Copied>) | undefined,
) {
  if (bundleId !== CALC) return false
  if (!pastesKeys(input.keys ?? '') && !input.names?.some((name) => PASTE.test(name))) return false
  const seen = await copied?.().catch(() => null)
  const page = seen && partsOf(seen.html)

  if (!page) return true
  // Between quotes a cell may have tabs and lines of its own.
  const cells = seen.text.includes('"') ? [seen.text] : seen.text.split(BREAKS)

  return [...cells, ...page].some(mayLeave)
}
