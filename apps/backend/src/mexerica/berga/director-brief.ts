// The Director's one card in the brief: its last summary, up to five lines. It interrupts only
// when the wake judged it worth a notice, and quiet hours and focus still hold it back.
import { DAY } from './brief-policy'
import { stillVisible } from './director-gate'
import { readDirector } from './director-store'

import type { BriefScope } from './brief-store'
import type { Draft } from './brief-types'
import type { DirectorDoc, DirectorLine } from './director-store'

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

function detailOf(lines: readonly DirectorLine[]): string {
  const count = (pick: (line: DirectorLine) => boolean) => lines.filter(pick).length
  const parts: [number, string, string][] = [
    [count((l) => l.reason === 'decision'), 'pediu sua decisão', 'pediram sua decisão'],
    [
      count((l) => l.reason === 'failed' || l.reason === 'blocked'),
      'falhou ou travou',
      'falharam ou travaram',
    ],
    [count((l) => l.verdict === 'unblocked'), 'tem sugestão pronta', 'têm sugestão pronta'],
    [
      count((l) => l.reason === 'stalled' || l.reason === 'model_needs_you'),
      'parada precisa de você',
      'paradas precisam de você',
    ],
    [count((l) => l.verdict === 'finished'), 'terminou', 'terminaram'],
  ]

  return parts
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => `${String(n)} ${plural(n, one, many)}`)
    .join(', ')
}

export function directorDraft(doc: DirectorDoc | null, now: Date): Draft | null {
  const summary = doc?.summary

  if (!doc || doc.settings.mode === 'off' || !summary?.lines.length) return null
  if (now.getTime() - summary.at.getTime() > DAY) return null
  const first = summary.lines.find((line) => line.verdict !== 'finished') ?? summary.lines[0]

  return {
    id: summary.id,
    title: 'Resumo do Diretor',
    detail: `${detailOf(summary.lines)}.`,
    ...(first ? { sessionId: first.sessionId } : {}),
    at: summary.at.toISOString(),
    source: 'tasks',
    kind: 'director',
    critical: summary.notice,
    verified: ['Tarefas que você vê na Torre e mudaram desde a última olhada'],
    unverified: ['Tarefas além das cinco primeiras ficam para a próxima acordada'],
    director: { lines: summary.lines },
  }
}

/** The card as the person may see it now: lines for tasks they can no longer open drop out. */
export async function readDirectorDraft(scope: BriefScope, now: Date): Promise<Draft | null> {
  const doc = await readDirector(scope)
  const summary = doc?.summary

  if (!doc || !summary?.lines.length) return null
  const visible = await stillVisible(
    scope,
    summary.lines.map((line) => line.sessionId),
  )

  return directorDraft(
    {
      ...doc,
      summary: { ...summary, lines: summary.lines.filter((l) => visible.has(l.sessionId)) },
    },
    now,
  )
}
