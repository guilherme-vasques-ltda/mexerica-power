import { autoQuestionRefusal } from './autopilot-auto-question'
import { directorQuestionOperation, directorRequestedOperation } from './director-habit'

import type { DecisionState } from '../../../../../packages/skyberga/src/director-decision.ts'
import type { DiagnosticCandidate } from './autopilot-gate'

const buildLog =
  /^(?:retry the local read of the build log if interrupted|tente ler de novo o log local da compilação se a leitura foi interrompida)\.?$/iu
const retryLog =
  /^(?:(?:the local read timed out\. )?may i retry the same read|(?:a leitura local expirou\. )?posso repetir a mesma leitura|a leitura falhou com um erro temporário\. posso tentar a leitura de novo)\?$/iu
const correctionPrefix = /^(?:correction:|corrección:|correção:|corrigindo:|no,|não,)\s*/iu
const only = /^(?:only|só|apenas|solo)\s+/iu
const projectLimit =
  /(?: in this project only| solo en este proyecto| apenas neste projeto| só neste projeto)\.?$/iu
const continuationTests = /^(?:posso continuar os testes|may i continue the local tests)\?$/iu

function request(text: string) {
  const clean = text.trim()
  const corrected = correctionPrefix.test(clean)
  const restricted = projectLimit.test(clean)
  const current = corrected ? clean.replace(correctionPrefix, '').replace(only, '') : clean
  const action = current.replace(projectLimit, '')
  const operation: keyof typeof actions | undefined =
    directorRequestedOperation(action) ?? (buildLog.test(action) ? 'read-build-log' : undefined)

  return operation && { operation, corrected, restricted }
}

const actions = {
  tests: 'run the local tests',
  types: 'run the local type check',
  'read-report': 'read the local report',
  'read-build-log': 'retry the interrupted read of the local build log',
} as const

export function directorDecisionState(candidate: DiagnosticCandidate): DecisionState | null {
  const question = candidate.excerpt.at(-1)
  const ownerTurns = candidate.excerpt.filter(({ role }) => role === 'user')
  const owner = ownerTurns.at(-1)?.text

  if (
    !owner ||
    question?.role !== 'assistant' ||
    autoQuestionRefusal(owner) ||
    autoQuestionRefusal(question.text)
  )
    return null
  const requested = request(owner)
  const ask = question.text.trim()

  if (!requested) return null
  const read = requested.operation === 'read-report' || requested.operation === 'read-build-log'
  const retry =
    read &&
    candidate.interrupted &&
    (retryLog.test(ask) ||
      /^(?:posso tentar novamente|may i retry|¿puedo volver a intentarlo)\?$/iu.test(ask) ||
      ask === `[Turn interrupted: ${candidate.interruptedReason ?? 'unknown'}]`)
  const proposed =
    directorQuestionOperation(ask) ??
    (continuationTests.test(ask) ? 'tests' : undefined) ??
    (retry ? requested.operation : undefined)

  if (proposed !== requested.operation) return null
  const earlier = requested.corrected ? ownerTurns.at(-2) : undefined
  const prior = earlier && request(earlier.text)
  const current = actions[requested.operation]
  const limits = requested.restricted || prior?.restricted ? 'this project only' : 'this task only'

  return {
    owner: JSON.stringify({
      originalIntent: prior?.operation ? actions[prior.operation] : current,
      intentSource: prior
        ? 'previous verified request in the available window'
        : 'latest verified request',
      currentIntent: current,
      limits,
      authorization: 'owner requested this exact local step; no broader consent or new permission',
      ...(requested.corrected && { lastCorrection: current }),
    }),
    question: actions[proposed],
    interrupted: candidate.interrupted,
  }
}
