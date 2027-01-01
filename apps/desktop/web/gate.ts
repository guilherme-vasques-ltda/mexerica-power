import { PageAccessError, pageAccess } from '../shared/mexerica/page-access.ts'

/** The page's server never redirects a call and refuses in JSON: anything else is a gate before it. */
const fromGate = (answer: Response) =>
  answer.type === 'opaqueredirect' ||
  ((answer.status === 401 || answer.status === 403) &&
    /^text\/html/iu.test(answer.headers.get('content-type') ?? ''))

/** Notes whether the page's address still lets this browser in, and throws when it does not. */
export function passGate(answer: Response) {
  const gate = fromGate(answer)

  pageAccess.report(gate)
  if (!gate) return
  void answer.body?.cancel().catch(() => undefined)
  throw new PageAccessError()
}
