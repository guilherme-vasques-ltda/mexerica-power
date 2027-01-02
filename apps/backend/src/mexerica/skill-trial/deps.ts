// What a trial runs on; tests replace the computer, the AI and the stored skills.
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'

import { askSample } from '../bot-interview/ask'
import { listOwnKeyRuntimes } from '../next-prompt/replies/pi-keys'
import { quickQuestionCatalog } from '../quick-question/catalog'
import { approvedScopePackages } from '../skill-validation/delivery'
import { refreshSkills } from '../skill-validation/refresh'

import type { TrialAsk } from './run'
import type { Side, TrialDoc } from './store'

export const trialDeps = {
  /** The person's own AIs that answer in a session without tools, never a shared or managed one. */
  ais: async (teamId: string, userId: string) =>
    quickQuestionCatalog(await listOwnKeyRuntimes(teamId, userId), userId).usable,
  files: async (scope: string, name: string): Promise<ReadonlyMap<string, Buffer> | undefined> =>
    (await approvedScopePackages(scope, await refreshSkills([scope]))).get(name),
  /** No payer: without the person's own plan or key there is no answer. */
  ask:
    ({ _id, teamId, userId, runtimeId, model }: TrialDoc): TrialAsk =>
    (question, signal) =>
      askSample(
        async () => {
          const found = (await trialDeps.ais(teamId, userId)).find(
            ({ connection }) => connection.runtimeId === runtimeId,
          )

          return {
            endpoint: await resolveLocalRuntimeEndpoint(teamId, runtimeId, userId, 'transport'),
            runtime: found?.instance.provider ?? 'custom',
          }
        },
        { ...question, model, scope: { teamId, sessionId: `skill-trial-${_id}` } },
        signal,
      ),
  newSide: undefined as (() => Side) | undefined,
  pause: undefined as (() => Promise<unknown>) | undefined,
}
export type TrialDeps = typeof trialDeps
