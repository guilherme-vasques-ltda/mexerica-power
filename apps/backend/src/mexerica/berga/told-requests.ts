// The requests BERGA reads, without what their steps reported when that came from the person's Chrome
// and her model may not get it. The rest still says where each step stands.
import { mayReadChrome } from '../chrome-extension/model-lock'

import type { BergaRequestView } from './dispatch-store'

export async function toldRequests(
  reader: string,
  requests: BergaRequestView[],
): Promise<BergaRequestView[]> {
  const reported = requests.flatMap(({ steps }) =>
    steps.flatMap(({ outcome, sessionId }) => (outcome && sessionId ? [sessionId] : [])),
  )

  if (await mayReadChrome(reader, reported)) return requests

  return requests.map((request) => ({
    ...request,
    steps: request.steps.map(({ outcome: _outcome, ...step }) => step),
  }))
}
