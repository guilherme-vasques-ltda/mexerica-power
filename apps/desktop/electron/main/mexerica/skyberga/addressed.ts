// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Everyone Skyberga itself wrote a message to, since the last one went out: the question before it
// is sent names them all. Kept by window and site, for the lists of the Agent, Live and a lone click.
import { forBar } from './amount.ts'
import { addresses, isBody, plain } from './recipient.ts'
import { ordinaryOrigin } from './browser-page.ts'

import type { WorkStep } from './work-step.ts'

type At = {
  appPid: number
  windowId: number
  site?: string | null
  /** What a window only seen in front has in place of the site. */
  pages?: unknown
}
type Person = { at: At; name: string; sure: boolean; gone: boolean }

/** A field for who gets a copy, by its whole name. */
const COPIES = new Set(
  `
    cc|bcc|cco|cci|ccn|dw|udw|copy|carbon copy|blind copy|blind carbon copy|cópia|cópia oculta
    |copia|copia oculta|copia nascosta|copie|copie cachée|copie carbone|copie conforme|copie carbone cachée
    |kopie|blindkopie|kopia|ukryta kopia|do wiadomości|ukryte do wiadomości|копия|скрытая копия
    |копія|прихована копія|tembusan|tembusan tersembunyi|tembusan buta|写し|참조|숨은 참조|숨은참조
    |抄送|密送|副本|密件副本|สำเนา|สำเนาลับ|प्रतिलिपि|गुप्त प्रतिलिपि|प्रति|गुप्त प्रति|অনুলিপি|গোপন অনুলিপি
    |প্রতিলিপি|গোপন প্রতিলিপি|نقل|خفیہ نقل|کاپی|خفیہ کاپی
  `
    .normalize('NFKC')
    .split('|')
    .map((name) => name.trim()),
)
/** What may come around it, as in "Add Cc recipients" or "Destinatários em Cópia". */
const AROUND = new Set(
  'add adicionar añadir agregar ajouter aggiungi recipient recipients em en in com con'.split(' '),
)
const copies = (label: string) => {
  const words = (label.match(/[\p{L}\p{M}]+/gu) ?? []).filter(
    (word) => !AROUND.has(word) && !word.startsWith('destinat'),
  )

  return COPIES.has(words.join(' '))
}
/** Whether a text has an address of mail in it. */
const hasMail = (text: string) => {
  const [user, domain] = text.split('@')

  return !!user && !!domain && domain.includes('.')
}

const siteOf = ({ site, pages }: At) => site ?? ordinaryOrigin(pages)

/** A site not known never tells two places apart. */
function sameAt(a: At, b: At) {
  const [one, other] = [siteOf(a), siteOf(b)]

  return a.appPid === b.appPid && a.windowId === b.windowId && (!one || !other || one === other)
}

const namesIn = (text: string) =>
  text
    .split(/[,;\n]/u)
    .map((name) => name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim())
    .filter(Boolean)

export function createAddressed() {
  let people: Person[] = []

  return {
    /** Text that Skyberga wrote in a field. What only looks like an address is kept as unsure. */
    typed(step: WorkStep, at: At) {
      if (step.step?.action !== 'type_text') return
      const label = plain(step.selector?.redactedLabel ?? '')
      const names = namesIn(step.step.args.text)
      // A box of names may have the role of one for a text.
      const sure = copies(label) || (addresses(label) && (!isBody(step) || names.every(hasMail)))

      // The text of a new message leaves behind who got the last one.
      if (!sure && isBody(step)) people = people.filter((one) => !one.gone || !sameAt(one.at, at))
      if (!sure && (isBody(step) || !names.some(hasMail))) return
      people.push(...names.map((name) => ({ at, name, sure, gone: false })))
    },
    /** `seen`: it surely went out. Otherwise the same message may still be there. */
    sent(at: At, seen: boolean) {
      people = people.flatMap((one) => {
        if (!sameAt(one.at, at)) return [one]

        return seen ? [] : [{ ...one, gone: true }]
      })
    },
    /** `sure`: only those written in a field of who a message is for. */
    at: (at: At, sure = false) =>
      people.filter((one) => sameAt(one.at, at) && (one.sure || !sure)).map(({ name }) => name),
  }
}

/** A name too long for the bar, by its two ends: where a mail goes is at the last one. */
const ends = (name: string) => {
  const letters = Array.from(name)

  return letters.length > 50
    ? letters.slice(0, 20).join('') + '…' + letters.slice(-29).join('')
    : name
}

/** All of them, or the first and how many more when they do not fit. Null with none. */
export function everyone(first: string | null, names: readonly string[]) {
  const said = [first, ...names].filter((name) => name !== null)
  const [one, ...others] = said.filter(
    (name, at) => said.findIndex((other) => plain(other) === plain(name)) === at,
  )

  if (!one) return null

  const more = others.length ? ` +${others.length}` : ''

  return forBar([one, ...others].join(', ')) ?? forBar(one + more) ?? forBar(ends(one) + more)
}
