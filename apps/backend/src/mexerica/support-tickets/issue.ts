// A sent report becomes an issue for the team, with a neutral title and body: what the person
// approved in the card, the app facts and the report's id, never who sent it.
import { logEvent } from '@/lib/observability'

import { maskReport } from './mask'

import type { IssueLink, SupportReport } from './store'

const LINEAR_GRAPHQL = 'https://api.linear.app/graphql'
const TIMEOUT_MS = 8_000

const CREATE = `mutation ($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { identifier url } }
}`

const KIND_LABEL = { bug: 'Defect', feature: 'Request' } as const

/** The issue as the team reads it. */
export function issueBody(stored: SupportReport): { title: string; description: string } {
  if (stored.origin === 'moderation')
    return {
      title: '[Moderation] Content report',
      description: `Open the report in Management → Support tickets.\n\nReport: ${stored._id.toHexString()}`,
    }
  const report = maskReport(stored)
  const facts = [
    report.client ? `- App: ${report.client}` : null,
    report.platform ? `- Platform: ${report.platform}` : null,
    report.runtime ? `- Engine: ${report.runtime}` : null,
    `- Source: ${report.origin === 'dev' ? '@dev' : 'Bot'}`,
    report.images ? `- Screenshots: ${String(report.images)} (in Management)` : null,
    `- Report: ${report._id.toHexString()}`,
  ].filter(Boolean)

  return {
    title: `[${KIND_LABEL[report.kind]}] ${report.title}`,
    description: [
      report.description,
      ...(report.steps ? ['', '## Steps', report.steps] : []),
      '',
      '## App',
      ...facts,
    ].join('\n'),
  }
}

export type CreateIssue = (report: SupportReport) => Promise<IssueLink>

export function linearIssueCreator(settings: { apiKey?: string; teamId?: string }): CreateIssue {
  return (report) => createLinearIssue(settings, issueBody(report), report._id.toHexString())
}

export async function createLinearIssue(
  settings: { apiKey?: string; teamId?: string },
  content: { title: string; description: string },
  reference: string,
): Promise<IssueLink> {
  if (!settings.apiKey || !settings.teamId) return { state: 'failed' }
  try {
    const response = await fetch(LINEAR_GRAPHQL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: settings.apiKey },
      body: JSON.stringify({
        query: CREATE,
        variables: { input: { teamId: settings.teamId, ...content } },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const body = (await response.json().catch(() => null)) as {
      data?: {
        issueCreate?: { success?: boolean; issue?: { identifier?: unknown; url?: unknown } }
      }
    } | null
    const issue = body?.data?.issueCreate?.issue

    if (
      response.ok &&
      body?.data?.issueCreate?.success &&
      typeof issue?.identifier === 'string' &&
      typeof issue.url === 'string'
    )
      return { state: 'created', identifier: issue.identifier, url: issue.url }
    logEvent('warn', 'mexerica.support_ticket.issue_failed', {
      report_id: reference,
      status_code: response.status,
    })
  } catch {
    logEvent('warn', 'mexerica.support_ticket.issue_failed', {
      report_id: reference,
    })
  }

  return { state: 'failed' }
}
