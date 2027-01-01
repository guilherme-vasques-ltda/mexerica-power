// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Everyone Skyberga itself wrote a message to, since the last one went out: the question before it
// is sent names them all. Kept by window and site, for the lists of the Agent, Live and a lone click.
import { forBar } from './amount.ts'
import { isAddress, isBody, plain } from './recipient.ts'

import type { WorkStep } from './work-step.ts'

type At = { appPid: number; windowId: number; site?: string | null }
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

const sameAt = (a: At, b: At) =>
  a.appPid === b.appPid && a.windowId === b.windowId && (!a.site || !b.site || a.site === b.site)

const namesIn = (text: string) =>
  text
    .split(/[,;\n]/u)
    .map((name) => name.trim())
    .filter(Boolean)

export function createAddressed() {
  let people: Person[] = []

  return {
    /** Text that Skyberga wrote in a field. What only looks like an address is kept as unsure. */
    typed(step: WorkStep, at: At) {
      if (step.step?.action !== 'type_text') return
      const label = plain(step.selector?.redactedLabel ?? '')
      const copy = copies(label)
      const sure = copy || isAddress(step)
      const names = namesIn(step.step.args.text)

      if (!sure && (isBody(step) || !names.length || !names.some(hasMail))) return
      // A new message starts with who it is for, once the last one was sent.
      if (sure && !copy) people = people.filter((one) => !one.gone || !sameAt(one.at, at))
      people.push(...names.map((name) => ({ at, name, sure, gone: false })))
    },
    /** `seen`: it surely went out. Otherwise the same message may still be there. */
    sent(at: At, seen: boolean) {
      people = people.flatMap((one) => {
        if (!sameAt(one.at, at)) return [one]

        return seen ? [] : [{ ...one, gone: true }]
      })
    },
    /** A page opened again is a new one. */
    opened(url: string) {
      const origin = URL.canParse(url) ? new URL(url).origin : null

      people = people.filter(({ at }) => !at.site || at.site !== origin)
    },
    /** `sure`: only those written in a field of who a message is for. */
    at: (at: At, sure = false) =>
      people.filter((one) => sameAt(one.at, at) && (one.sure || !sure)).map(({ name }) => name),
  }
}

/** All of them, or the first and how many more when they do not fit. Null with none. */
export function everyone(first: string | null, names: readonly string[]) {
  const said = [first, ...names].filter((name) => name !== null)
  const [one, ...others] = said.filter(
    (name, at) => said.findIndex((other) => plain(other) === plain(name)) === at,
  )

  if (!one) return null

  return forBar([one, ...others].join(', ')) ?? forBar(`${one} +${others.length}`)
}
