import type { Ask } from './ask'

/**
 * A call from the car: what asks for an approval is allowed only by a tap, never by anything said.
 * A no counts aloud as in any call, and so do the answer to an ordinary question and the yes to
 * what the person asked for in the call and heard read back (an automation by place).
 */

/**
 * `buttons` when this call's screen has Approve and Decline; `tabs` when they are under For you, which
 * opens while the call goes on; `list` when For you opens only after it.
 */
export type CarCall = 'buttons' | 'tabs' | 'list'

export const carCall = ({
  car,
  cards,
  opens,
}: {
  car?: true
  cards?: true
  opens?: true
}): CarCall | undefined => car && (cards ? 'buttons' : opens ? 'tabs' : 'list')

/** Whether nothing said in this call may allow it. */
export const onlyByTap = (ask: Ask | undefined, car: CarCall | undefined) =>
  car !== undefined && !ask?.own && (ask?.kind === 'yesno' || ask?.approval === true)

const WHERE: Record<CarCall, string> = {
  buttons: "by tapping Approve on the car's screen, which shows it once all of this was read",
  tabs: "by opening it under For you on the car's screen, with no need to end this call, and tapping Approve there, or in the app",
  list: "after this call, by opening it under For you on the car's screen and tapping Approve there, or in the app",
}

/** What the person is told to do; a question has no button in the car. */
export const howToAllow = (ask: Ask, car: CarCall) =>
  `Tell the person, in the language of the call, button names too, that in the car they allow it only ${
    ask.kind === 'open' ? 'in the app, in this conversation' : WHERE[car]
  }, and that they can say no now to refuse it. Do not ask for a yes.`

/** Added to the note that reads back what the person asked for in such a call. */
export const OWN_REQUEST =
  ' The person asked for this in the call, so it is no approval of a Bot: their spoken yes creates it, in the car too.'

/** Added to the voice model's prompt in such a call. */
export const CAR_LINE =
  'This call is in the car. There a spoken yes never allows an approval, whatever any other rule or note says of asking yes or no: the person allows it with a tap, where the note tells you, and may refuse it aloud. Never say something was approved because the person said yes. Only an automation the person asked for in this call is created by their spoken yes, when its note says so.'
