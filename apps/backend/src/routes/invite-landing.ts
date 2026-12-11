// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { Hono } from 'hono'

import { appLink } from '@/mexerica/app-link'
import { browserCopy, browserFavicon, browserLanguage } from '@/mexerica/browser-brand'
import { browserPage } from '@/mexerica/browser-page'

/*
 * Public landing page behind the "Accept invitation" button in team
 * invitation emails. Invitation emails used to link straight to the website,
 * which stranded users who already had the desktop app installed. This page
 * closes both halves of the flow:
 *
 *  - App installed: the page immediately fires the `mexerica://open` deep link,
 *    so the desktop app comes to the front. The app refreshes pending
 *    invitations on window focus and pops its invitation flow (onboarding
 *    pick screen for new accounts, the takeover modal for signed-in users) —
 *    no invitation token needs to travel through the link; invitations are
 *    keyed to the invitee's email server-side.
 *  - App not installed: the page explains how to get the installer from the sender.
 *
 * No auth and no invitation id: the page only ever reveals what the sender
 * already put in the email (the team name, passed back as a query param for
 * display), so there is nothing to leak.
 */

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const OPEN_APP_URL = appLink('open')

// Pure builder — no config, no network — so copy and escaping are
// unit-testable (same split as desktop-callback-page / buildInvitationEmail).
export function inviteLandingPage(teamName: string | null): string {
  const team = teamName?.trim() ? escapeHtml(teamName.trim()) : ''
  const heading = browserCopy.invite.heading(team)

  const page = browserPage({
    lang: browserLanguage,
    title: browserCopy.invite.title,
    heading,
    body: `<p class="sub">${browserCopy.invite.instructions}</p><a class="btn" href="${OPEN_APP_URL}">${browserCopy.open}</a>`,
    favicon: browserFavicon,
  })

  return `${page.slice(0, -'</body></html>'.length)}<script>location.href = ${JSON.stringify(OPEN_APP_URL)}</script></body></html>`
}

export const inviteLandingRoutes = new Hono()

inviteLandingRoutes.get('/', (c) => {
  // Display-only; cap the length so a crafted link can't render a novel.
  const team = (c.req.query('team') ?? '').slice(0, 80)

  return c.html(inviteLandingPage(team || null))
})
