/** The id of the note that asks for an answer once more: one of a message's own. */
const AGAIN_ID = /-after-crash$/u

export const againId = (messageId: string) => `${messageId}-after-crash`

export const isAgainNote = (messageId: string | undefined) => AGAIN_ID.test(messageId ?? '')

const again = new WeakSet<Error>()

export const markAnswersAgain = (error: Error) => {
  again.add(error)
}

/** Whether the turn that failed so is answered again by itself. */
export const answersAgain = (error: unknown) => error instanceof Error && again.has(error)
