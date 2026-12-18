// The plain pages a browser lands on while signing in to X, and the one-time cookie that ties a
// start to the browser that began it.
import { setCookie } from 'hono/cookie'

import type { ConnectOutcome } from './connect'
import type { Context } from 'hono'

export const BIND_COOKIE = 'mexerica_x_oauth'
export const BIND_PATH = '/mexerica/x-bot/oauth'
export const BIND_SECONDS = 10 * 60

export const page = (title: string, text: string, form = '') =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>${title}</h1><p>${text}</p>${form}</body></html>`

export const OUTCOMES: Record<ConnectOutcome, readonly [string, string]> = {
  connected: ['Conta conectada', 'A conta do bot está conectada. Pode fechar esta página.'],
  linked: ['Conta do X ligada', 'Sua conta do X está ligada ao Mexerica. Pode fechar esta página.'],
  expired: ['Link vencido', 'Comece de novo.'],
  other_browser: ['Outro navegador', 'Termine a conexão no mesmo navegador em que ela começou.'],
  not_admin: ['Sem permissão', 'Entre como administrador do servidor e comece de novo.'],
  wrong_account: [
    'Conta errada',
    'Esta não é a conta do bot. Saia do X, entre como a conta do bot e comece de novo.',
  ],
  in_use: ['Conta já ligada', 'Esta conta do X já está ligada a outra conta do Mexerica.'],
  failed: ['Não deu certo', 'O X não confirmou a conexão. Tente de novo em alguns minutos.'],
}

export function bindBrowser(c: Context, binding: string) {
  setCookie(c, BIND_COOKIE, binding, {
    path: BIND_PATH,
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: BIND_SECONDS,
  })
}
