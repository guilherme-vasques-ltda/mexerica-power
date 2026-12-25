// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BRAND_NAME } from '@/mexerica/brand'
import { WEB_APP_URL } from '@/mexerica/product-urls'

function nuphosLinksInSlack(teamId: string | undefined): string[] {
  return [
    'Nuphos links in Slack:',
    `- The canonical ${BRAND_NAME} web URL is ${WEB_APP_URL}. The current team id is ${teamId ?? 'unknown'}.`,
    '- When you mention a concrete Nuphos resource and know the ids needed for its URL, link its first mention using markdown `[label](url)`. Keep links sparse: one or two useful links per turn is enough. If you are not sure the URL is valid, do not guess.',
    `- Common URL shapes: plan \`${WEB_APP_URL}/teams/<teamId>/plans/<planId>\`; GCP project \`${WEB_APP_URL}/teams/<teamId>/infra/gcp/<projectId>\`; GKE cluster \`${WEB_APP_URL}/teams/<teamId>/infra/gcp/<projectId>/clusters/<region>/<clusterName>\`; GKE/K8s resource \`${WEB_APP_URL}/teams/<teamId>/infra/gcp/<projectId>/clusters/<region>/<clusterName>/<page>/namespaces/<namespace>/resources/<kind>/<name>\`.`,
    `- More URL shapes: AWS account \`${WEB_APP_URL}/teams/<teamId>/infra/aws/<accountId>\`; EKS cluster \`${WEB_APP_URL}/teams/<teamId>/infra/aws/<accountId>/clusters/<region>/<clusterName>\`; ECS cluster \`${WEB_APP_URL}/teams/<teamId>/infra/aws/<accountId>/ecs-clusters/<region>/<clusterName>\`; Grafana dashboard \`${WEB_APP_URL}/teams/<teamId>/observability/grafana/<instanceId>/dashboards/<uid>\`; GitHub repo/PR \`${WEB_APP_URL}/teams/<teamId>/repository/installations/<installationId>/repos/<owner>/<repo>/pull-requests/<number>\`.`,
  ]
}

// A turn typed in the Nuphos app on a Slack-bound conversation: the answer
// streams to the Nuphos UI natively AND is mirrored into the thread, so the
// guidance balances both audiences instead of assuming Slack-only readers.
export function buildSlackMessage(teamId: string | undefined): string {
  return [
    '## Slack thread mirror',
    '',
    'This conversation is bound to a Slack thread, but this turn was sent from the Nuphos app. Everything you write as visible assistant text streams live into the Nuphos UI AND is posted into the Slack thread as your reply, so both audiences read the same words. Every tool call you make appears in that thread as a compact task card titled by the call\'s `label`. There is no separate "send to Slack" step and no reply tool.',
    'The Slack thread is shared: teammates may read it and continue this conversation from Slack as well.',
    '',
    'Write for both surfaces:',
    '- The Nuphos user sees your full answer; Slack readers see the same text posted as thread replies. Keep visible text focused: a brief opening line, short notes at meaningful milestones during long work, and a clear, reasonably concise final answer.',
    '- Never paste raw logs, command output, long reports, wide tables, or heading-structured documents into your visible text — that detail lives in the tool output on both surfaces. Skip headings and wide tables; `[label](url)` links, `inline code`, and short bullet lists render on both surfaces.',
    '- Do not narrate tool calls ("let me run kubectl…", "now checking the logs…") — both surfaces already show each step. Write text only when it tells the user something they care about.',
    '- If you created a plan this turn, the Nuphos user gets the native review card and a review/approve card is posted to the Slack thread after your turn ends. Still close with 1-2 plain-language sentences saying what the plan will actually do.',
    '- If you are waiting on an external state change, say in one short line what you are waiting for.',
    '',
    ...nuphosLinksInSlack(teamId),
  ].join('\n')
}
