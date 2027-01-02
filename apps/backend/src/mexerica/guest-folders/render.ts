import { escapeHtml } from '@/lib/html'
import { browserFavicon } from '@/mexerica/browser-brand'
import { browserPage } from '@/mexerica/browser-page'

import drive from '../drive/public-copy.json'
import external from '../external-mcp/copy.json'

import { GUEST_FOLDER_PATH, MAX_MESSAGE_LENGTH } from './contract'
import copyJson from './guest-copy.json'
import { balance } from './quota'
import { versionKey } from './version'

import type { GuestMessage, PublishedGuestFile } from './contract'
import type { Share, Version } from './store'
import type { SupportedLanguage } from '@/mexerica/error-copy'

type CopyKey = keyof (typeof copyJson)['en']
const copy: Record<SupportedLanguage, Record<CopyKey, string>> = copyJson
const say = (lang: SupportedLanguage, key: CopyKey, values: Record<string, string> = {}) =>
  escapeHtml(copy[lang][key]).replace(/\{(\w+)\}/gu, (_, name: string) => values[name] ?? '')
const bdi = (text: string) => `<bdi>${escapeHtml(text)}</bdi>`
const utc = (lang: SupportedLanguage, date: Date) =>
  `${new Intl.DateTimeFormat(lang, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hourCycle: 'h23' }).format(date)} (UTC)`

export const folderUrl = (id: string) => `${GUEST_FOLDER_PATH}/${id}`
export const messagesUrl = (id: string) => `${folderUrl(id)}/messages`

const page = (lang: SupportedLanguage, heading: string, body: string) =>
  browserPage({ lang, title: 'Mexerica', heading, body, favicon: browserFavicon })
const back = (lang: SupportedLanguage, id: string) =>
  `<p><a href="${folderUrl(id)}">${escapeHtml(drive[lang].back)}</a></p>`

export function notice(
  lang: SupportedLanguage,
  reason: 'gone' | 'offline' | 'rate' | 'total' | Date,
) {
  const message =
    reason instanceof Date
      ? say(lang, 'daily', { date: bdi(utc(lang, reason)) })
      : reason === 'offline'
        ? escapeHtml(drive[lang].offline)
        : reason === 'rate'
          ? escapeHtml(external[lang].tooMany)
          : say(lang, reason)

  return page(lang, message, '')
}

export const entryPage = (lang: SupportedLanguage, share: Share) =>
  page(
    lang,
    say(lang, 'enterAs', { name: bdi(share.name) }),
    `
    <form method="post"><button type="submit">${say(lang, 'enter')}</button></form>`,
  )

const fileList = (lang: SupportedLanguage, share: Share, version: Version) => {
  const key = encodeURIComponent(versionKey(version))
  const items = version.files
    .map(({ path, previousPath }, index) => {
      const name = previousPath ? `${bdi(previousPath)} → ${bdi(path)}` : bdi(path)
      const item = share.rights.content
        ? `<a href="${folderUrl(share._id)}/files/${index}?v=${key}">${name}</a>`
        : name

      return `<li style="overflow-wrap:anywhere">${item}</li>`
    })
    .join('')

  return items
    ? `<ul style="padding-inline-start:24px">${items}</ul>`
    : `<p>${escapeHtml(drive[lang].empty)}</p>`
}

export function listPage(
  lang: SupportedLanguage,
  share: Share,
  version: Version | null,
  updated: boolean,
) {
  const alert = updated ? `<p class="scope" role="status">${say(lang, 'folderChanged')}</p>` : ''
  const files = version
    ? `<p>${say(lang, 'updated', { date: bdi(utc(lang, version.publishedAt)) })}</p>${fileList(lang, share, version)}`
    : `<p>${say(lang, 'empty')}</p>`
  const messages = share.rights.comment
    ? `<a class="btn btn-secondary" href="${messagesUrl(share._id)}">${say(lang, 'messages')}</a>`
    : ''

  return page(lang, bdi(share.title || share.name), alert + files + messages)
}

export function filePage(lang: SupportedLanguage, share: Share, file: PublishedGuestFile) {
  const text = file.patch
    ? `<pre dir="auto" class="scope" tabindex="0" style="white-space:pre-wrap;overflow-wrap:anywhere;text-align:start;max-height:50vh;overflow:auto">${escapeHtml(file.patch)}</pre>`
    : `<p>${say(lang, 'hidden')}</p>`

  return page(lang, bdi(file.path), back(lang, share._id) + text)
}

export function messagesPage(lang: SupportedLanguage, share: Share, messages: GuestMessage[]) {
  const { today, total } = balance(share)
  const number = new Intl.NumberFormat(lang)
  const remaining = say(lang, 'balance', {
    n: number.format(Math.min(today, total)),
    m: number.format(total),
  })
  const request = share.rights.request
    ? `<label class="choice"><input type="checkbox" name="kind" value="request">${say(lang, 'request')}</label>`
    : ''
  const history = messages
    .map(
      ({ text, kind, sentAt }) => `<article class="scope">
    <p class="muted"><bdi>${escapeHtml(utc(lang, new Date(sentAt)))}</bdi>${kind === 'request' ? ` · ${say(lang, 'request')}` : ''}</p>
    <p dir="auto" style="white-space:pre-wrap;overflow-wrap:anywhere;text-align:start">${escapeHtml(text)}</p>
    </article>`,
    )
    .join('')

  return page(
    lang,
    say(lang, 'messages'),
    `${back(lang, share._id)}<p>${remaining}</p>
    <form action="${messagesUrl(share._id)}" method="post">
      <label for="text">${say(lang, 'message')}</label>
      <textarea id="text" name="text" dir="auto" maxlength="${MAX_MESSAGE_LENGTH}" required rows="4"
        style="width:100%;padding:12px;border:1.5px solid var(--muted);border-radius:12px;background:var(--field);color:var(--ink);font:inherit"></textarea>
      ${request}
      <button type="submit">${escapeHtml(drive[lang].send)}</button>
    </form>${history}`,
  )
}
