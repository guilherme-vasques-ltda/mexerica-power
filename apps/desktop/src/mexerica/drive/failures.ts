export type Failure = { name: string; error: unknown }

/** Nothing answered: offline, a timeout, or a transfer cut short. */
export function unanswered(error: unknown) {
  return (error as { status?: number }).status === 0
}
