import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { validSummaryLimits } from '../../../../shared/mexerica/openai-background-summary.ts'

import type { SummaryLimits } from '../../../../shared/mexerica/openai-background-summary.ts'

type Scope = { team: string; chat: string; model: string; revision: string }
type Decision = { limits: SummaryLimits | null; attempted?: boolean }

export const summaryScope = ({ team, chat, model, revision }: Scope) =>
  JSON.stringify([team, chat, model, revision])

function location(folder: string, { team, chat }: Scope) {
  const id = createHash('sha256')
    .update(JSON.stringify([team, chat]))
    .digest('hex')

  return path.join(folder, `background-summary-${id}.json`)
}

function readDecision(folder: string, scope: Scope): Decision {
  try {
    const file = location(folder, scope)
    const stat = lstatSync(file)

    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024) return { limits: null }
    const { model, revision, limits, attempted } = JSON.parse(readFileSync(file, 'utf8'))

    if (model === scope.model && revision === scope.revision)
      return {
        limits: validSummaryLimits(limits, 1e6)
          ? { prepareAt: limits.prepareAt, applyAt: limits.applyAt }
          : null,
        attempted: attempted === true,
      }
  } catch {
    return { limits: null }
  }

  return { limits: null }
}

export function readSummarySettings(folder: string, scope: Scope) {
  return readDecision(folder, scope).limits
}

function writeDecision(folder: string, scope: Scope, decision: Decision) {
  const temporary = path.join(folder, `background-summary-${randomUUID()}.tmp`)

  try {
    writeFileSync(
      temporary,
      JSON.stringify({
        model: scope.model,
        revision: scope.revision,
        ...decision,
      }),
      { flag: 'wx', mode: 0o600 },
    )
    renameSync(temporary, location(folder, scope))
  } finally {
    rmSync(temporary, { force: true })
  }
}

export function saveSummarySettings(folder: string, scope: Scope, limits: SummaryLimits | null) {
  const { attempted } = readDecision(folder, scope)

  writeDecision(folder, scope, {
    limits: limits && { prepareAt: limits.prepareAt, applyAt: limits.applyAt },
    attempted,
  })
}

export function summaryPreparationCycle(folder: string, scope: Scope) {
  return {
    claim() {
      const { limits, attempted } = readDecision(folder, scope)

      if (!limits || attempted) return false
      writeDecision(folder, scope, { limits, attempted: true })

      return true
    },
    reset() {
      const { limits, attempted } = readDecision(folder, scope)

      if (limits && attempted) writeDecision(folder, scope, { limits })
    },
  }
}
