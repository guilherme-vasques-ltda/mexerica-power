// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { Hono } from 'hono'

import { appLink } from '@/mexerica/app-link'
import { browserCopy, browserFavicon, browserLanguage } from '@/mexerica/browser-brand'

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

  return `<!doctype html>
<html lang="${browserLanguage}"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${browserCopy.invite.title}</title>
${browserFavicon}
<style>
  *{box-sizing:border-box}
  body{font-family:Geist,-apple-system,'Segoe UI',Roboto,sans-serif;background:#18181b;color:#fff;display:flex;min-height:100vh;margin:0;align-items:center;justify-content:center;padding:24px}
  .card{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:32px;width:400px;max-width:100%;text-align:center}
  h1{font-size:19px;font-weight:600;margin:0 0 6px;letter-spacing:-.01em}
  p.sub{color:rgba(255,255,255,.65);font-size:13.5px;margin:0 0 20px;line-height:1.6}
  .btn{display:block;width:100%;text-align:center;text-decoration:none;margin-top:18px;padding:10px 12px 11px;border:0;border-radius:6px;background:#7d36ec;box-shadow:inset 0 -2px 0 0 #5621aa;color:#fff;font-size:14px;font-weight:500;font-family:inherit;cursor:pointer}
  .btn:hover{background:#8b46f2}
</style></head>
<body><div class="card">
  <h1>${heading}</h1>
  <p class="sub">${browserCopy.invite.instructions}</p>
  <a class="btn" href="${OPEN_APP_URL}">${browserCopy.open}</a>
</div>
<script>location.href = ${JSON.stringify(OPEN_APP_URL)}</script>
</body></html>`
}

export const inviteLandingRoutes = new Hono()

inviteLandingRoutes.get('/', (c) => {
  // Display-only; cap the length so a crafted link can't render a novel.
  const team = (c.req.query('team') ?? '').slice(0, 80)

  return c.html(inviteLandingPage(team || null))
})
