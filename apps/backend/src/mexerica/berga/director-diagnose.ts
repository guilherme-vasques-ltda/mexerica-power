import { normalizeLanguage } from '@/mexerica/error-copy'

import { runAutopilotDiagnostic } from './autopilot'
import { runAutonomousNudges } from './autopilot-auto'
import { autoQuestionRefusal } from './autopilot-auto-question'
import { defaultGateDeps } from './autopilot-gate'
import { listEnabledAutopilotRules } from './autopilot-rules-store'
import {
  abortAutopilotAnalysis,
  claimAutopilotAnalysis,
  finishAutopilotAnalysis,
} from './autopilot-store'
import { briefWords } from './brief-copy'
import { directorReadiness } from './director-autonomy'
import { managedDirector } from './director-cloud'
import { directorDecisionState } from './director-decision-state'
import { directorDecisionAgrees } from './director-decision'
import { lessonRules } from './director-lessons-policy'
import { estimateTokens } from './director-memory'
import { classifyWithChain } from './director-model'
import { roleText, wakeText } from './director-policy'

import type { AutopilotDiagnoseResult } from './autopilot'
import type { DiagnosticCandidate } from './autopilot-gate'
import type { DirectorItem } from './director-gate'
import { readDirector } from './director-store'
import type { DirectorDoc } from './director-store'
import type { Scope } from './proposal-store'

export type Diagnosis = AutopilotDiagnoseResult & {
  finished?: boolean
  resumedId?: string
  noInference?: boolean
}

/** The stalled-task check, narrowed to the one task the Director chose, on its own model chain. */
export async function liveDiagnose(
  scope: Scope,
  item: DirectorItem,
  doc: DirectorDoc,
  onPrompt: (tokens: number) => void,
  onDecision?: () => void,
): Promise<Diagnosis> {
  const { settings } = doc
  const chain = classifyWithChain(
    managedDirector() ? [{ engine: 'mexerica-ai' }] : settings.models,
    `${wakeText(settings)}\n\n${roleText(settings)}`,
  )
  const lessons = lessonRules(doc.lessons ?? [], item)

  const automatic =
    settings.mode === 'autonomous' &&
    !!doc.wakeLeaseId &&
    (await directorReadiness(scope)).autonomousReady
  const directorWake =
    automatic && doc.wakeLeaseId ? { leaseId: doc.wakeLeaseId, revision: doc.revision } : undefined
  let finished = false
  let noInference = false
  let createdId: string | undefined
  const result = await runAutopilotDiagnostic(scope, settings.locale, {
    onCreated: (id) => {
      createdId = id
    },
    gate: {
      findIdleCandidates: async (s, since, quietBefore) =>
        (await defaultGateDeps.findIdleCandidates(s, since, quietBefore, item.sessionId)).filter(
          (row) => row.mexericaProjectId === item.projectId,
        ),
      findConversation: async (s, id) => {
        const row = await defaultGateDeps.findConversation(s, id)

        return row?.mexericaProjectId === item.projectId ? row : null
      },
    },
    store: {
      claim: (s, input, now) => claimAutopilotAnalysis(s, { ...input, directorWake }, now),
      finish: async (s, id, lease, response, now) => {
        const current = await readDirector(s)

        if (
          !current ||
          current.revision !== doc.revision ||
          current.wakeLeaseId !== doc.wakeLeaseId
        ) {
          await abortAutopilotAnalysis(s, id, lease)

          return false
        }
        const saved = await finishAutopilotAnalysis(s, id, lease, response, now)

        finished = saved && response.verdict === 'finished'

        return saved
      },
      listRules: async (s) => [...(await listEnabledAutopilotRules(s)), ...lessons],
    },
    classify: async (s, candidate: DiagnosticCandidate, locale, options) => {
      const review = {
        verdict: 'needs_user',
        reasonCode: 'needs_decision',
        confidence: 'high',
        summary: briefWords(normalizeLanguage(locale) ?? 'en').say('stoppedNeedsYou'),
      } as const
      const last = candidate.excerpt.at(-1)

      if (
        last?.role === 'assistant' &&
        (autoQuestionRefusal(last.text) ||
          /\b(?:credentials?|credenciais|credenciales|another project|outro projeto|otro proyecto|go ahead with it)\b/iu.test(
            last.text,
          ))
      ) {
        noInference = true

        return review
      }
      const result = await chain(s, candidate, locale, {
        ...options,
        singlePass: !automatic,
        countPrompt: (system, user) => onPrompt(estimateTokens(system, user)),
      })

      if (result.verdict === 'nudge' && !directorDecisionState(candidate)) return review
      if (!automatic || result.verdict !== 'nudge' || result.confidence !== 'high') return result
      if (managedDirector() || settings.decisionConnection || settings.decisionModel) onDecision?.()
      const ok = await directorDecisionAgrees(scope, settings, candidate, options?.deadlineAt)

      return ok ? result : review
    },
  })

  if (finished) return { ...result, finished }
  if (noInference) return { ...result, noInference }
  // An existing suggestion is never consent. Only this wake's freshly checked result may run.
  if (
    !automatic ||
    !createdId ||
    !result.proposals.some(
      (p) =>
        p.id === createdId &&
        p.sessionId === item.sessionId &&
        p.verdict === 'nudge' &&
        p.confidence === 'high',
    )
  )
    return result
  const { sent } = await runAutonomousNudges(scope, [createdId], settings.locale)

  return sent === 1 ? { ...result, resumedId: createdId } : result
}
