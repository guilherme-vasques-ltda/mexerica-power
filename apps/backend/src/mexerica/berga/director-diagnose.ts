import { directorDecisionKeys } from '@/config/mexerica-berga-autopilot'
import { normalizeLanguage } from '@/mexerica/error-copy'

import { runAutopilotDiagnostic } from './autopilot'
import { runAutonomousNudges } from './autopilot-auto'
import { autoQuestionRefusal } from './autopilot-auto-question'
import { defaultGateDeps } from './autopilot-gate'
import { listEnabledAutopilotRules } from './autopilot-rules-store'
import { claimAutopilotAnalysis } from './autopilot-store'
import { briefWords } from './brief-copy'
import { directorReadiness } from './director-autonomy'
import { decisionAgrees } from './director-decision'
import { lessonRules } from './director-lessons-policy'
import { estimateTokens } from './director-memory'
import { classifyWithChain } from './director-model'
import { roleText, wakeText } from './director-policy'

import type { AutopilotDiagnoseResult } from './autopilot'
import type { DiagnosticCandidate } from './autopilot-gate'
import type { DirectorItem } from './director-gate'
import type { DirectorDoc } from './director-store'
import type { Scope } from './proposal-store'

export type Diagnosis = AutopilotDiagnoseResult & { resumedId?: string; noInference?: boolean }

/** The stalled-task check, narrowed to the one task the Director chose, on its own model chain. */
export async function liveDiagnose(
  scope: Scope,
  item: DirectorItem,
  doc: DirectorDoc,
  onPrompt: (tokens: number) => void,
): Promise<Diagnosis> {
  const { settings } = doc
  const chain = classifyWithChain(settings.models, `${wakeText(settings)}\n\n${roleText(settings)}`)
  const lessons = lessonRules(doc.lessons ?? [], item)

  const automatic =
    settings.mode === 'autonomous' &&
    !!doc.wakeLeaseId &&
    (await directorReadiness(scope)).autonomousReady
  const directorWake =
    automatic && doc.wakeLeaseId ? { leaseId: doc.wakeLeaseId, revision: doc.revision } : undefined
  let noInference = false
  let createdId: string | undefined
  const result = await runAutopilotDiagnostic(scope, settings.locale, {
    onCreated: (id) => {
      createdId = id
    },
    gate: {
      findIdleCandidates: async (s, since, quietBefore) =>
        (await defaultGateDeps.findIdleCandidates(s, since, quietBefore)).filter(
          (row) => row.sessionId === item.sessionId,
        ),
    },
    store: {
      claim: (s, input, now) => claimAutopilotAnalysis(s, { ...input, directorWake }, now),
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

      if (last?.role === 'assistant' && autoQuestionRefusal(last.text)) {
        noInference = true

        return review
      }
      const result = await chain(s, candidate, locale, {
        ...options,
        singlePass: !automatic,
        countPrompt: (system, user) => onPrompt(estimateTokens(system, user)),
      })
      const model = settings.decisionModel

      if (!automatic || !model || result.verdict !== 'nudge' || result.confidence !== 'high')
        return result
      const ok = await decisionAgrees(
        model,
        candidate,
        directorDecisionKeys(scope.userId)[model],
        options?.deadlineAt,
      )

      return ok ? result : review
    },
  })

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
