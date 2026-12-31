// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whether a page answered the form that was just sent. A form that only went away is no proof, as
// a page of error or of sign-in takes its place too: only words of confirmation that were not there
// before count, and any new word of error or doubt beside them undoes it.
import { sameTabLoaded } from './step-tab.ts'
import { watchFor } from './step-evidence.ts'
import { hasVisibleError, normalizeScreenText } from './verify-rules.ts'
import { sameWindow } from './window-view.ts'

import type { Sight } from './window-view.ts'

type Page = Pick<Sight, 'window' | 'pageTexts' | 'tab' | 'tabNames' | 'page'>

const ANSWER = { watchMs: 3000, pollMs: 250 }
const words = (list: string) => list.split(' ')
const THANKS = [
  ...['obrigado', 'obrigada', 'muito obrigado', 'muito obrigada', 'thank you', 'thanks'],
  ...['gracias', 'muchas gracias', 'merci', 'merci pour', 'merci beaucoup', 'grazie'],
  ...['danke', 'vielen dank'],
]
const SUCCESS = [
  ...['com sucesso', 'successfully', 'con exito', 'avec succes', 'con successo', 'erfolgreich'],
]
const SENT = new Set([
  ...words('inscricao pedido solicitacao formulario cadastro resposta entrega chamado reserva'),
  ...words('registration order request form application submission response ticket booking'),
  ...words('inscripcion solicitud respuesta inscription demande commande formulaire reponse'),
  ...words('iscrizione richiesta ordine modulo risposta'),
  ...words('anmeldung bestellung anfrage formular antwort'),
])
const ACCEPTED = new Set([
  ...words('recebido recebida enviado enviada confirmado confirmada registrado registrada'),
  ...words('concluido concluida guardado guardada aberto aberta criado criada'),
  ...words('received submitted sent confirmed registered completed created'),
  ...words('recibido recibida completado completada recu recue envoye envoyee confirme confirmee'),
  ...words('enregistre enregistree ricevuto ricevuta inviato inviata confermato confermata'),
  ...words('registrato registrata erhalten gesendet bestatigt registriert'),
])
const BETWEEN = new Set(words('foi has been was is esta ha sido fue a ete e stato stata wurde'))
/** With one of these beside it, a confirmation may be of something else, or of nothing. */
const DOUBT = new Set([
  ...words('not nao non pas nicht nunca never if se si wenn when quando cuando after apos antes'),
  ...words(
    'before until pending pendente required obrigatorio obrigatoria obligatorio obligatoria',
  ),
  ...words(
    'obligatoire requis erforderlich again novamente intenta incorreto incorreta incorrecto',
  ),
  ...words('incorrecta incorrect expirou expired fehler ungultig erreur errore invalide verifier'),
])
const wordsOf = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? []

function confirms(text: string) {
  const said = wordsOf(text)
  const line = said.join(' ')

  if (text.length > 200) return false
  // "Merci de…" asks for something instead.
  if (THANKS.some((one) => `${line} `.startsWith(`${one} `)) && !line.startsWith('merci de '))
    return true
  if (SUCCESS.some((one) => ` ${line} `.includes(` ${one} `))) return true

  return said.some((word, at) => {
    if (!SENT.has(word)) return false
    const next = said.slice(at + 1).find((one) => !BETWEEN.has(one))

    return next !== undefined && ACCEPTED.has(next)
  })
}

const doubtful = (text: string) => text.includes('?') || wordsOf(text).some((one) => DOUBT.has(one))

/** `typed`: what was written in the form, which a page may repeat without having taken it. */
export function pageAnswered(before: Page, after: Page, typed: readonly string[]) {
  if (
    !before.page ||
    !after.page ||
    !before.window.site ||
    before.window.site !== after.window.site ||
    !sameWindow(before.window, after.window) ||
    !sameTabLoaded(before, after) ||
    !before.pageTexts ||
    !after.pageTexts
  )
    return false
  const texts = (said: string[]) => said.map(normalizeScreenText).filter(Boolean)
  const known = new Set(texts(before.pageTexts))
  const written = typed.map(normalizeScreenText).filter((text) => text.length > 1)
  const fresh = texts(after.pageTexts).filter((text) => !known.has(text))

  if (hasVisibleError(fresh) || fresh.some(doubtful)) return false

  return fresh.some((text) => confirms(text) && !written.some((one) => text.includes(one)))
}

export async function answeredBy(
  look: () => Promise<Sight | null>,
  before: Sight | null,
  typed: readonly string[],
  signal: AbortSignal,
) {
  if (!before?.page) return false

  return (
    (await watchFor(
      async () => {
        const after = await look()

        const yes = !!after && pageAnswered(before, after, typed)

        console.log(`BENCH_ANSWER ${JSON.stringify({ at: Date.now(), yes, window: after?.screen.controls.length, more: after?.screen.more, was: before.pageTexts?.length, page: after?.pageTexts?.length, site: before.window.site === after?.window.site, same: !!after && sameTabLoaded(before, after), names: [before.tabNames?.length, after?.tabNames?.length], tabs: [before.tab?.split(':').slice(-2), after?.tab?.split(':').slice(-2)] })}`)

        return yes ? true : null
      },
      signal,
      ANSWER,
    )) === true
  )
}
