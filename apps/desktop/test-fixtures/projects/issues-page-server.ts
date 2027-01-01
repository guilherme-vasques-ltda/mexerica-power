// What the preview answers for the page of one issue.
// ?screen= issue, issueempty, subissue, issuereadonly, conflict, start, issueloading, notfound,
// commentfail
import type {
  Comment,
  HistoryEntry,
  Issue,
  IssueDetail,
} from '../../shared/mexerica/project-issues/model'
import type { IssuePageOperation } from '../../shared/mexerica/project-issues/request'

import { BOTS, ISSUES, PEOPLE, TEAMS } from './issues-data'

const at = (day: number, hour: number) =>
  `2026-12-${day}T${String(hour).padStart(2, '0')}:10:00.000Z`
const numbered = (number: number) => ISSUES.find((issue) => issue.identifier === `LOJ-${number}`)!

/** Which issue each screen opens at. */
export const PAGES: Record<string, string> = {
  issue: numbered(30).id,
  issueempty: numbered(49).id,
  subissue: numbered(34).id,
  issuereadonly: numbered(30).id,
  conflict: numbered(30).id,
  start: numbered(49).id,
  split: numbered(30).id,
  splitloading: numbered(30).id,
  splitempty: numbered(30).id,
  splitunsupported: numbered(30).id,
  splitfail: numbered(30).id,
  splitlimit: numbered(30).id,
  issueloading: numbered(30).id,
  notfound: '80000000-0000-4000-8000-000000009999',
  commentfail: numbered(30).id,
}

export const descriptions = new Map([
  [
    numbered(30).id,
    'A loja volta na **segunda às 9h**. Para isso, quem chega pelo celular precisa conseguir:\n\n- ver as fotos novas;\n- escolher a planta e pagar sem ajuda.\n\n@Ana Prado confere o texto antes.',
  ],
])

const comment = (n: number, over: Partial<Comment>): Comment => ({
  id: `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  body: '',
  url: 'https://linear.app/example',
  createdAt: at(29, 14),
  updatedAt: at(29, 14),
  parent: null,
  user: PEOPLE.an,
  reactions: [],
  ...over,
})

const comments: Comment[] = [
  comment(1, {
    body: 'Falta a foto da samambaia grande. Consigo tirar hoje à tarde.',
    reactions: [{ id: 'r1', emoji: '+1', user: PEOPLE.ma }],
  }),
  comment(2, {
    body: 'Ótimo, obrigada.',
    user: PEOPLE.ma,
    parent: { id: 'c0000000-0000-4000-8000-000000000001' },
    createdAt: at(29, 15),
    updatedAt: at(29, 15),
  }),
  comment(3, {
    body: 'O pull request com as fotos novas está aberto e os testes passaram.',
    user: PEOPLE.ma,
    agent: true,
    createdAt: at(31, 9),
    updatedAt: at(31, 9),
  }),
]

const entry = (
  n: number,
  day: number,
  hour: number,
  over: Partial<HistoryEntry>,
): HistoryEntry => ({
  id: `h${n}`,
  createdAt: at(day, hour),
  actor: PEOPLE.ma,
  fromState: null,
  toState: null,
  fromAssignee: null,
  toAssignee: null,
  fromPriority: null,
  toPriority: null,
  fromTitle: null,
  toTitle: null,
  fromDueDate: null,
  toDueDate: null,
  fromEstimate: null,
  toEstimate: null,
  fromCycle: null,
  toCycle: null,
  fromProject: null,
  toProject: null,
  addedLabels: null,
  removedLabels: null,
  ...over,
})

const history = () => {
  const [, todo, doing] = TEAMS[0]!.states

  return [
    entry(1, 28, 10, { fromPriority: 0, toPriority: 2 }),
    entry(2, 28, 10, { toDueDate: '2027-01-04' }),
    entry(3, 28, 11, { toAssignee: PEOPLE.ma }),
    entry(4, 30, 16, { fromState: todo!, toState: doing! }),
  ]
}

const earlier = comment(90, {
  body: 'Alguém já mediu o banner no celular?',
  createdAt: at(27, 11),
  updatedAt: at(27, 11),
})

export function detail(screen: string, issue: Issue, older = false): IssueDetail {
  const full = issue.id === numbered(30).id
  const parent = ISSUES.find((each) => each.id === issue.parentId)

  return {
    issue: {
      ...issue,
      createdAt: at(27, 9),
      creator: PEOPLE.ma,
      description:
        descriptions.get(issue.id) ??
        (screen === 'subissue' ? 'Testar com uma pessoa de fora.' : ''),
    },
    ancestors: parent ? [parent] : [],
    comments: {
      nodes: structuredClone(full ? (older ? [earlier] : comments) : []),
      nextCursor: full && !older ? 'older' : null,
    },
    history: { nodes: full && !older ? history() : [], nextCursor: null },
  }
}

/** The preview's way to show a change made in Linear while the person was typing. */
let renamed = ''

Object.assign(globalThis, {
  changeInLinear: () => {
    renamed = 'Deixar a loja pronta para a reabertura de terça'
  },
})

const failure = (status: number, code: string, message: string) => ({
  ok: false,
  status,
  code,
  message: `__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`,
})
const ok = (value: unknown) => ({ ok: true, value })

async function splitAnswer(screen: string) {
  if (screen === 'splitloading') return new Promise(() => undefined)
  await new Promise((resolve) => setTimeout(resolve, 400))
  if (screen === 'splitunsupported') return failure(409, 'issue_split_unsupported', 'No AI')
  if (screen === 'splitfail') return failure(503, 'issue_split_failed', 'No suggestion')
  if (screen === 'splitlimit') return failure(429, 'issue_split_limit', 'No more today')
  const titles = [
    'Descobrir em quais telas acontece',
    'Corrigir',
    'Conferir no iPhone e no Android',
  ]

  return ok({ titles: screen === 'splitempty' ? [] : titles })
}

export async function pageAnswer(screen: string, op: IssuePageOperation, issues: Issue[]) {
  switch (op.kind) {
    case 'projectIssue': {
      const issue = issues.find((each) => each.id === op.issueId)

      if (screen === 'issueloading') return new Promise(() => undefined)

      if (!issue) return failure(404, 'linear_not_found', 'Not found')

      return ok(
        detail(screen, renamed ? { ...issue, title: renamed } : issue, Boolean(op.commentsAfter)),
      )
    }
    case 'projectIssueComment': {
      if (screen === 'commentfail') return failure(502, 'linear_failed', 'O Linear não respondeu.')
      comments.push(
        comment(comments.length + 1, {
          body: op.body,
          user: PEOPLE.ma,
          parent: op.parentId ? { id: op.parentId } : null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
      )

      return ok({})
    }
    case 'projectIssueCommentEdit': {
      const found = comments.find((each) => each.id === op.commentId)!

      found.body = op.body

      return ok({})
    }
    case 'projectIssueReact':
    case 'projectIssueUnreact': {
      const found = comments.find((each) => each.id === op.commentId)!

      found.reactions =
        op.kind === 'projectIssueReact'
          ? [...found.reactions, { id: op.id, emoji: op.emoji, user: PEOPLE.ma }]
          : found.reactions.filter((each) => each.id !== op.reactionId)

      return ok({})
    }
    case 'projectIssueBots':
      return ok({ bots: BOTS.map((bot) => ({ id: bot.sessionId, name: bot.title })) })
    case 'projectIssueStart':
      return ok({ sessionId: 'started', existing: false })
    case 'projectIssueSplitCancel':
      return ok(null)
    case 'projectIssueSplit':
      return splitAnswer(screen)
  }
}
