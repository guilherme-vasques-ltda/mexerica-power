/** Ends the id of the note that asks for a message's answer once more. */
const AGAIN = '-after-crash'

export const againId = (messageId: string) => `${messageId}${AGAIN}`

export const isAgainNote = (messageId: string | undefined) => messageId?.endsWith(AGAIN) === true

const again = new WeakSet<Error>()

export const markAnswersAgain = (error: Error) => {
  again.add(error)
}

/** Whether the turn that failed so is answered again by itself. */
export const answersAgain = (error: unknown) => error instanceof Error && again.has(error)
