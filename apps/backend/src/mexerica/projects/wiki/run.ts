// What one automatic Wiki run works with: the book as last saved, what its owner may read, their own
// AI, and the outer edges, gathered so tests can replace them.
import { ObjectId } from 'mongodb'

import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { getTeamMembership } from '@/lib/identity'
import { users } from '@/lib/identity/shared'
import { ownAiAnswer } from '@/mexerica/own-ai-answer'

import { canSeeProject } from '../access'
import { mongoProjectStore } from '../store'

import { livingSources, visibleWiki } from './access'
import { wikiSystem } from './ai-prompt'
import { bookFor } from './book-visibility'
import { repoAccessDetail } from './github'
import { projectItems } from './items'
import { branchCommit, compareCommits, repoFile, repoTree } from './repo-files'
import { saveBook } from './save'
import { countWikiRun, finishWikiRun, getWiki, renewWikiLease } from './store'
import { wikiRuntimeDeps } from './update-runtime'

import type { ProjectDoc, ProjectRepo } from '../schema'
import type { ClosedRepos } from './book-visibility'
import type { WikiItem } from './items'
import type { SaveInput } from './save'
import type { WikiBook, WikiDoc } from './schema'
import type { RepoSnapshot } from './source-data'
import type { RuntimeTarget } from './update-runtime'

/** Planning a large book in one answer takes minutes. */
const ANSWER_MS = 5 * 60_000

const connect: NonNullable<Parameters<typeof ownAiAnswer>[1]> = (endpoint) =>
  OpenAbAcpClient.connect({ ...endpoint, callTimeoutMs: 15_000, promptTimeoutMs: ANSWER_MS })

async function userLanguage(userId: string): Promise<string> {
  if (!ObjectId.isValid(userId)) return 'en'
  const user = await users().findOne({ _id: new ObjectId(userId) }, { projection: { language: 1 } })

  return user?.language || 'en'
}

export const wikiRunDeps = {
  ...wikiRuntimeDeps,
  projects: mongoProjectStore,
  member: getTeamMembership,
  language: userLanguage,
  getWiki,
  living: livingSources,
  visible: visibleWiki,
  items: projectItems,
  repoAccess: repoAccessDetail,
  branchCommit,
  compare: compareCommits,
  tree: repoTree,
  repoFile,
  answer: (question: Parameters<typeof ownAiAnswer>[0]) => ownAiAnswer(question, connect),
  renew: renewWikiLease,
  count: countWikiRun,
  save: saveBook,
  finish: finishWikiRun,
  now: () => new Date(),
}
export type WikiRunDeps = typeof wikiRunDeps

/** Why a run stopped, in a code the page puts into words. `retry` keeps the work for later. */
export class RunFailure extends Error {
  constructor(
    readonly code: string,
    readonly retry = false,
  ) {
    super(code)
  }
}

/** The Wiki, its project or its lease went away during the run: nothing else is written. */
export class WikiGone extends Error {}

export type WikiRun = {
  deps: WikiRunDeps
  project: ProjectDoc
  /** The book as last saved by this run. */
  wiki: WikiDoc
  /** The project's repositories the owner of the update can read. */
  repos: ProjectRepo[]
  closed: ClosedRepos
  items: WikiItem[]
  brief: string
  locale: string
  /** Repositories GitHub did not answer about; they stay for the next run. */
  unread: number
  /** The book the owner sees, or the part of it a request of that signature may carry. */
  view: (signature?: string) => Promise<WikiBook>
  snapshot: (repo: ProjectRepo) => Promise<(RepoSnapshot & { etag?: string }) | null>
  ask: (text: string) => Promise<string>
  save: (input: Pick<SaveInput, 'apply' | 'draft'>) => Promise<void>
  /** Tokens spent so far, unless some answer came without its usage. */
  tokens: () => number | undefined
}

function usageTokens(usage: unknown): number | undefined {
  const { totalTokens, inputTokens, outputTokens } = (usage ?? {}) as Record<string, unknown>
  const count = (value: unknown) => (typeof value === 'number' && value >= 0 ? value : undefined)
  const input = count(inputTokens)
  const output = count(outputTokens)

  return count(totalTokens) ?? (input === undefined ? output : input + (output ?? 0))
}

export function startRun(input: {
  deps: WikiRunDeps
  project: ProjectDoc
  wiki: WikiDoc
  leaseId: string
  repos: ProjectRepo[]
  closed: ClosedRepos
  items: WikiItem[]
  brief: string
  locale: string
  unread: number
  reasons: string[]
  target: Extract<RuntimeTarget, { kind: 'target' }>
}): WikiRun {
  const { deps, project, target, leaseId, reasons, ...known } = input
  const { teamId, _id: projectId } = project
  const system = wikiSystem(input.locale)
  const snapshots = new Map<string, ReturnType<WikiRun['snapshot']>>()
  let asked = 0
  let spent: number | undefined = 0

  const run: WikiRun = {
    deps,
    project,
    ...known,
    view: async (signature) => {
      const seen = await deps.visible(project, run.wiki.auto.userId, run.wiki)

      return signature === undefined ? seen : bookFor(seen, signature, run.closed)
    },
    snapshot: (repo) => {
      const found = snapshots.get(repo.fullName) ?? load(repo)

      snapshots.set(repo.fullName, found)

      return found
    },
    ask: async (text) => {
      // Asked again each time: a run lasts minutes, and turning the Wiki off or leaving ends it.
      const live = await deps.projects.get(teamId, projectId)

      if (!live || !(await deps.renew(teamId, projectId, leaseId, deps.now()))) throw new WikiGone()
      if (!canSeeProject(live, run.wiki.auto.userId)) throw new RunFailure('owner_unavailable')
      // Writing the book the first time is outside the daily limit.
      if (!asked && run.wiki.revision > 0) await deps.count(teamId, projectId, deps.now())
      asked += 1
      let usage: unknown
      const reply = await deps.answer({
        provider: target.provider,
        endpoint: target.endpoint,
        system,
        text,
        ...(target.model ? { model: target.model } : {}),
        scope: { teamId, sessionId: `project-wiki:${projectId}` },
        onUsage: (report) => {
          usage = report.usage
        },
        maxChars: 300_000,
        timeoutMs: ANSWER_MS,
        signal: new AbortController().signal,
      })
      const tokens = usageTokens(usage)

      spent = spent === undefined || tokens === undefined ? undefined : spent + tokens
      if (!reply) throw new RunFailure('ai_failed', true)

      return reply
    },
    save: async ({ apply, draft }) => {
      if (!(await deps.projects.get(teamId, projectId))) throw new WikiGone()
      const saved = await deps.save({
        teamId,
        projectId,
        now: deps.now(),
        when: { lease: leaseId },
        author: 'auto',
        reasons,
        ...(draft ? { draft } : {}),
        apply,
      })

      if (!saved.ok) throw new WikiGone()
      run.wiki = saved.doc
    },
    tokens: () => spent,
  }

  async function load({ fullName, branch }: ProjectRepo) {
    const commit = await deps.branchCommit(teamId, fullName, branch)

    if (!commit) throw new RunFailure('repo_unavailable', true)
    const { sha, etag } = commit

    if (!sha) return null

    return {
      repo: fullName,
      sha,
      ...(etag ? { etag } : {}),
      files: await deps.tree(teamId, fullName, sha),
      read: (path: string, maxBytes: number) =>
        deps.repoFile(teamId, fullName, path, sha, maxBytes),
    }
  }

  return run
}
