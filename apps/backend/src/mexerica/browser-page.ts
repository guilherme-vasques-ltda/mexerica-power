// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { isRtlLanguage } from './error-copy'

/**
 * Shared shell for the HTML pages the backend serves in the browser during
 * sign-in (social login, link-code confirmation, OAuth consent and the
 * callback/waiting pages). One small inline stylesheet in the Mexerica
 * identity from mexerica.app / brand/ — no external requests, so it works
 * under the existing CSPs (`style-src 'unsafe-inline'` on the social routes;
 * frame-ancestors only elsewhere) and on self-hosted servers.
 *
 * Appearance only: callers keep their own copy, forms, fields, routes and
 * behaviour. The brand mark is the flat Mexerica symbol (the size rule in
 * brand/assets/logo/LEIA-ME.txt: below the flat logo's minimum width, use
 * only the symbol). Provider buttons keep each brand's own look (Google's
 * white standard button, Apple's black button).
 *
 * Inline SVG here carries no xmlns on purpose: these pages are parsed as
 * HTML, where it is not needed, and brand tests assert the pages contain no
 * http(s) URLs at all.
 */

export const BROWSER_PAGE_STYLE = `
*{box-sizing:border-box}
:root{color-scheme:light dark;--bg:#FFF8EE;--card:#FFF8EE;--ink:#2A1C14;--muted:#6B5A4D;--line:#EADCC9;--accent:#F58A1F;--accent-ink:#2A1C14;--field:#FFF8EE}
@media (prefers-color-scheme:dark){:root{--bg:#1B1511;--card:#241C16;--ink:#FFF8EE;--muted:#C9B8A6;--line:#3D2F24;--field:#1B1511}}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px 16px;background:var(--bg);color:var(--ink);font:400 16px/1.55 "DM Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.card{width:100%;max-width:400px;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:28px 24px;box-shadow:0 24px 64px rgba(42,28,20,.14)}
.symbol{display:block;width:52px;height:52px;margin:0 auto 16px}
h1{margin:0 0 8px;font:800 22px/1.2 Nunito,ui-rounded,system-ui,sans-serif;text-align:center;overflow-wrap:anywhere}
p{margin:0 0 14px;color:var(--muted)}
p strong,p b{color:var(--ink)}
a{color:var(--ink)}
label{display:block;font-size:13px;font-weight:600;color:var(--muted);margin:14px 0 6px}
input{width:100%;padding:12px 14px;border:1.5px solid var(--muted);border-radius:12px;background:var(--field);color:var(--ink);font:400 16px "DM Sans",system-ui,sans-serif}
input:focus{outline:2px solid var(--accent);outline-offset:1px}
button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:48px;padding:12px 20px;border:0;border-radius:12px;background:var(--accent);color:var(--accent-ink);font:600 16px "DM Sans",system-ui,sans-serif;text-decoration:none;cursor:pointer;margin-top:16px;text-align:center}
button:hover,.btn:hover{filter:brightness(1.05)}
button.secondary,.btn-secondary{background:var(--card);color:var(--ink);border:1.5px solid var(--line)}
code{font-size:19px;font-weight:700;letter-spacing:.12em;color:var(--ink)}
.muted{color:var(--muted);font-size:14px}
[role="alert"]{font-weight:600;color:#B45309}
@media (prefers-color-scheme:dark){[role="alert"]{color:#F0B429}}
.scope{background:var(--field);border:1px solid var(--line);border-radius:12px;padding:10px 12px;font-size:13px;color:var(--muted);margin:12px 0}
.scope b{color:var(--ink)}
.dest{font-size:13px;color:var(--muted);margin:0 0 8px;text-align:center}
.dest b{color:var(--ink)}
.warn{font-size:12px;color:#B45309;margin:0 0 12px;text-align:center}
@media (prefers-color-scheme:dark){.warn{color:#F0B429}}
fieldset{border:0;margin:16px 0 0;padding:0;min-width:0}
legend{padding:0;margin-bottom:8px;font-weight:600;color:var(--ink)}
.choice{display:flex;align-items:center;gap:12px;min-height:44px;margin:0 0 8px;padding:8px 14px;border:1.5px solid var(--line);border-radius:12px;font:400 16px "DM Sans",system-ui,sans-serif;color:var(--ink);cursor:pointer;overflow-wrap:anywhere}
.choice:has(:checked){border-color:var(--accent)}
.choice input{flex:none;width:20px;height:20px;margin:0;padding:0;accent-color:var(--accent)}
.answers{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.links{display:grid;gap:12px;margin-top:16px}
.provider{width:100%;min-height:48px;display:inline-flex;align-items:center;justify-content:center;gap:12px;padding:0 16px;border-radius:12px;font:500 15px "DM Sans",system-ui,sans-serif;text-decoration:none}
.provider-google{background:#fff;color:#1f1f1f;border:1px solid #747775}
.provider-google:hover{background:#f8f9fa}
.provider-apple{background:#000;color:#fff}
.provider-apple:hover{background:#1d1d1f}
.provider-oidc{background:var(--card);color:var(--ink);border:1.5px solid var(--line);font-weight:600}
.provider svg{flex:none}
.items{list-style:none;margin:12px 0 0;padding:0}
.items li{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}
.items small{flex:none;color:var(--muted)}
.switch{display:block;margin-top:12px;font-size:13px;color:var(--muted);text-align:center}
.error{color:#B45309;font-weight:600}
@media (prefers-color-scheme:dark){.error{color:#F0B429}}
`.trim()

const SYMBOL =
  '<svg class="symbol" viewBox="257.09 -93.09 43.81 43.81" role="img" aria-label="Mexerica"><title>Mexerica</title><path d="M278.86 -79.16Q281.91 -91.32 294.26 -89.20Q291.22 -77.04 278.86 -79.16Z" fill="#5C9B3A"/><path d="M263.05 -66.37a13.75 13.75 0 1 0 27.50 0a13.75 13.75 0 1 0 -27.50 0Z" fill="#F58A1F"/><path d="M270.39 -66.37a2.20 2.20 0 1 0 4.40 0a2.20 2.20 0 1 0 -4.40 0ZM278.81 -66.37a2.20 2.20 0 1 0 4.40 0a2.20 2.20 0 1 0 -4.40 0Z" fill="#2A1C14"/></svg>'

const GOOGLE_G =
  '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.486 12.268c0-.785-.07-1.542-.2-2.268H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.822z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V11.2H1.29C.47 12.98 0 14.95 0 17s.47 4.02 1.29 5.8l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"/></svg>'

const APPLE_LOGO =
  '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.05 12.54c-.03-2.9 2.37-4.29 2.48-4.36-1.35-1.98-3.46-2.25-4.21-2.28-1.79-.18-3.5 1.06-4.4 1.06-.91 0-2.31-1.03-3.8-1-1.95.03-3.75 1.14-4.76 2.88-2.03 3.52-.52 8.74 1.46 11.6.97 1.4 2.12 2.97 3.63 2.91 1.46-.06 2.01-.94 3.77-.94s2.26.94 3.8.91c1.57-.02 2.57-1.43 3.53-2.83 1.11-1.63 1.57-3.2 1.6-3.28-.04-.02-3.07-1.18-3.1-4.67zM14.16 4.06c.8-.97 1.34-2.31 1.19-3.65-1.15.05-2.55.77-3.38 1.74-.74.86-1.39 2.23-1.22 3.55 1.29.1 2.61-.65 3.41-1.64z"/></svg>'

export function providerButton(provider: string, href: string, label: string, extra = ''): string {
  if (provider === 'google')
    return `<a class="provider provider-google" href="${href}"${extra}>${GOOGLE_G}<span>${label}</span></a>`
  if (provider === 'apple')
    return `<a class="provider provider-apple" href="${href}"${extra}>${APPLE_LOGO}<span>${label}</span></a>`

  return `<a class="provider provider-oidc" href="${href}"${extra}><span>${label}</span></a>`
}

export function browserPage(opts: {
  lang: string
  title: string
  heading?: string
  body: string
  favicon?: string
}): string {
  const heading = opts.heading ? `<h1>${opts.heading}</h1>` : ''
  const dir = isRtlLanguage(opts.lang) ? ' dir="rtl"' : ''

  return `<!doctype html><html lang="${opts.lang}"${dir}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${opts.title}</title>${opts.favicon ?? ''}<style>${BROWSER_PAGE_STYLE}</style></head><body><main class="card">${SYMBOL}${heading}${opts.body}</main></body></html>`
}
