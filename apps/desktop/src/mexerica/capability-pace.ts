const ON_MS = 30_000
const OFF_MS = 5 * 60_000

/**
 * How often an area asks the server whether it is on. One the server answered as off (null) is
 * asked rarely, and whenever the window is used again; a failure is not an answer.
 */
export const capabilityPollMs = ({ state }: { state: { status: string; data?: unknown } }) =>
  state.status === 'success' && state.data === null ? OFF_MS : ON_MS
