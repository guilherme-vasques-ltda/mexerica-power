import { blocks } from './wiki-blocks'
import { at, estado, updatedAt } from './wiki-common'
import { changeSummaries } from './wiki-history'
import { pages } from './wiki-pages'

import type { WikiAnswer } from '../../shared/mexerica/project-wiki.ts'

export const makeDoc = (overrides: Partial<WikiAnswer> = {}): WikiAnswer => ({
  revision: 6,
  state: 'idle',
  pending: false,
  canEdit: true,
  auto: { on: true, perDay: 6, mine: true, runtimeId: 'r-demo', model: 'claude-sonnet' },
  usedToday: 2,
  pages,
  blocks,
  closedRepos: [],
  changes: changeSummaries,
  updatedAt,
  ...overrides,
})

export const initialDoc = (): WikiAnswer => {
  if (estado === 'vazio')
    return makeDoc({
      revision: 0,
      pages: [],
      blocks: [],
      changes: [],
      updatedAt: undefined,
      auto: { on: false, perDay: 6, mine: true },
      usedToday: 0,
    })
  if (estado === 'falhou')
    return makeDoc({
      revision: 0,
      state: 'failed',
      error: 'ai_failed',
      pages: [],
      blocks: [],
      changes: [],
      updatedAt: undefined,
      usedToday: 0,
      auto: { on: true, perDay: 6, mine: true, runtimeId: 'r-demo' },
    })
  if (estado === 'escrevendo')
    return makeDoc({
      revision: 0,
      state: 'running',
      progress: { done: 2, total: 20 },
      changes: [],
      updatedAt: at(0, 15, 10),
      auto: { on: true, perDay: 6, mine: true, runtimeId: 'r-demo' },
      usedToday: 1,
    })
  if (estado === 'desligado')
    return makeDoc({
      revision: 0,
      state: 'running',
      pending: true,
      waiting: 'computer',
      progress: { done: 1, total: 20 },
      changes: [],
      updatedAt: at(0, 15, 10),
      auto: { on: true, perDay: 6, mine: true, runtimeId: 'r-demo' },
      usedToday: 1,
    })
  if (estado === 'leitor') return makeDoc({ canEdit: false })
  if (estado === 'semcodigo') return makeDoc({ closedRepos: ['exemplo/operacao'] })

  return makeDoc()
}
