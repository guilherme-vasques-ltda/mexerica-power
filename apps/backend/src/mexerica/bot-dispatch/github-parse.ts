import { z } from 'zod'

import { getGithubAppSlug } from '@/lib/byos/github-app-auth'

import { extractBotTargets, hasMexericaDispatchMarker, isGithubBotSender } from './parser'

import type { BotDispatchTarget } from './parser'
import type { SessionResourceDraft } from './session'

const labelSchema = z.object({ name: z.string() })
const senderSchema = z.object({
  id: z.number().int().positive().optional(),
  login: z.string(),
  type: z.string().optional(),
})
const itemBase = {
  number: z.number().int().positive(),
  title: z.string().default(''),
  body: z.string().nullable().optional(),
  state: z.string().optional(),
  html_url: z.string().optional(),
  labels: z.array(labelSchema).optional(),
}
const issueSchema = z.object({ ...itemBase, pull_request: z.unknown().optional() })
const pullRequestSchema = z.object({
  ...itemBase,
  merged: z.boolean().optional(),
  draft: z.boolean().optional(),
})
const commentSchema = z.object({
  id: z.number().int().positive().optional(),
  body: z.string().nullable().optional(),
  html_url: z.string().optional(),
  path: z.string().optional(),
  line: z.number().int().nullable().optional(),
})
const githubPayloadSchema = z.object({
  action: z.string().optional(),
  installation: z.object({ id: z.number().int().positive() }),
  repository: z.object({
    id: z.number().int().positive(),
    full_name: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  }),
  sender: senderSchema.optional(),
  label: labelSchema.optional(),
  issue: issueSchema.optional(),
  pull_request: pullRequestSchema.optional(),
  comment: commentSchema.optional(),
})

type GithubPayload = z.infer<typeof githubPayloadSchema>

export type ParsedGithubDispatchEvent = {
  event: 'issues' | 'issue_comment' | 'pull_request' | 'pull_request_review_comment'
  action: 'opened' | 'created' | 'labeled'
  installationId: number
  repositoryId: number
  repository: string
  issueNumber: number
  senderLogin: string
  senderId?: string
  commentId?: string
  targets: BotDispatchTarget[]
  resource: SessionResourceDraft
  sessionTitle: string
  externalDetails: string
}

function buildGithubUrl(repository: string, number: number, isIssue: boolean, htmlUrl?: string) {
  if (htmlUrl?.startsWith(`https://github.com/${repository}/`)) return htmlUrl

  return `https://github.com/${repository}/${isIssue ? 'issues' : 'pull'}/${String(number)}`
}

function resolvePullState(
  isIssue: boolean,
  state: string | undefined,
  merged: boolean | undefined,
): string {
  if (!isIssue && merged) return 'merged'

  return state ?? 'open'
}

function formatCommentLocation(
  isReview: boolean,
  comment: z.infer<typeof commentSchema>,
): string | undefined {
  if (!isReview || !comment.path) return undefined
  const lineSuffix = comment.line ? `:${String(comment.line)}` : ''

  return `File: ${comment.path}${lineSuffix}`
}

function buildParsedEvent(args: {
  body: GithubPayload
  senderLogin: string
  senderId?: string
  commentId?: string
  event: ParsedGithubDispatchEvent['event']
  action: ParsedGithubDispatchEvent['action']
  number: number
  title: string
  state: string
  htmlUrl?: string
  isIssue: boolean
  draft?: boolean
  targets: BotDispatchTarget[]
  externalDetails: string
}): ParsedGithubDispatchEvent {
  const { body, senderLogin, event, action, number, title, state, htmlUrl, isIssue, draft } = args
  const installationId = body.installation.id
  const repositoryId = body.repository.id
  const repository = body.repository.full_name

  return {
    event,
    action,
    installationId,
    repositoryId,
    repository,
    issueNumber: number,
    senderLogin,
    ...(args.senderId ? { senderId: args.senderId } : {}),
    ...(args.commentId ? { commentId: args.commentId } : {}),
    targets: args.targets,
    resource: {
      key: `github/${String(installationId)}/${String(repositoryId)}/${String(number)}`,
      provider: 'github',
      integrationId: String(installationId),
      resourceId: `${String(repositoryId)}/${String(number)}`,
      repository,
      number,
      title: (title || `#${String(number)}`).slice(0, 300),
      state,
      url: buildGithubUrl(repository, number, isIssue, htmlUrl),
      ...(isIssue ? { kind: 'issue' as const } : { draft: Boolean(draft) }),
    },
    sessionTitle: `${repository}#${String(number)} ${title}`.trim(),
    externalDetails: args.externalDetails,
  }
}

function targetsForOpenedOrLabeled(
  action: 'opened' | 'labeled',
  title: string,
  bodyText: string | null | undefined,
  labels: { name: string }[] | undefined,
  addedLabel: { name: string } | undefined,
): BotDispatchTarget[] {
  if (action === 'labeled') return extractBotTargets({ labels: [addedLabel?.name] })

  return extractBotTargets({
    texts: [title, bodyText],
    labels: labels?.map((item) => item.name),
  })
}

function parseOpenedOrLabeled(
  event: 'issues' | 'pull_request',
  body: GithubPayload,
  senderLogin: string,
  senderId?: string,
): ParsedGithubDispatchEvent | null {
  const action = body.action
  const isIssue = event === 'issues'
  const item = isIssue ? body.issue : body.pull_request

  if (!item || (action !== 'opened' && action !== 'labeled')) return null
  if (action === 'opened' && hasMexericaDispatchMarker(item.body)) return null
  const targets = targetsForOpenedOrLabeled(action, item.title, item.body, item.labels, body.label)

  if (!targets.length) return null
  const state = resolvePullState(isIssue, item.state, body.pull_request?.merged)
  const labelLine = action === 'labeled' && body.label ? [`Added label: ${body.label.name}`] : []
  const bodyLine = item.body ? [`Body:\n${item.body}`] : []

  return buildParsedEvent({
    body,
    senderLogin,
    senderId,
    event,
    action,
    number: item.number,
    title: item.title,
    state,
    htmlUrl: item.html_url,
    isIssue,
    draft: isIssue ? undefined : body.pull_request?.draft,
    targets,
    externalDetails: [`Title: ${item.title}`, ...labelLine, ...bodyLine].join('\n\n'),
  })
}

function buildCommentDetails(
  isReview: boolean,
  title: string,
  comment: NonNullable<GithubPayload['comment']>,
): string {
  const location = formatCommentLocation(isReview, comment)
  const heading = isReview ? 'Review comment' : 'Comment'

  return [
    `Title: ${title}`,
    ...(location ? [location] : []),
    `${heading}:\n${comment.body ?? ''}`,
  ].join('\n\n')
}

function parseCommentEvent(
  event: 'issue_comment' | 'pull_request_review_comment',
  body: GithubPayload,
  senderLogin: string,
  senderId?: string,
): ParsedGithubDispatchEvent | null {
  if (body.action !== 'created' || !body.comment) return null
  if (hasMexericaDispatchMarker(body.comment.body)) return null
  const isReview = event === 'pull_request_review_comment'
  const item = isReview ? body.pull_request : body.issue

  if (!item) return null
  const targets = extractBotTargets({ texts: [body.comment.body] })

  if (!targets.length) return null

  return buildParsedEvent({
    body,
    senderLogin,
    senderId,
    commentId: body.comment.id ? String(body.comment.id) : undefined,
    event,
    action: 'created',
    number: item.number,
    title: item.title,
    state: resolvePullState(!isReview, item.state, body.pull_request?.merged),
    htmlUrl: item.html_url,
    isIssue: !isReview && !body.issue?.pull_request,
    draft: isReview ? body.pull_request?.draft : undefined,
    targets,
    externalDetails: buildCommentDetails(isReview, item.title, body.comment),
  })
}

export function parseGithubDispatchEvent(
  event: string,
  payload: unknown,
  appSlug: string | undefined = getGithubAppSlug(),
): ParsedGithubDispatchEvent | null {
  const parsed = githubPayloadSchema.safeParse(payload)

  if (!parsed.success) return null
  const body = parsed.data

  if (isGithubBotSender(body.sender, appSlug)) return null
  const senderLogin = body.sender?.login

  if (!senderLogin) return null
  const senderId = body.sender?.id ? String(body.sender.id) : undefined

  if (event === 'issues' || event === 'pull_request') {
    return parseOpenedOrLabeled(event, body, senderLogin, senderId)
  }
  if (event === 'issue_comment' || event === 'pull_request_review_comment') {
    return parseCommentEvent(event, body, senderLogin, senderId)
  }

  return null
}
