// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An email's HTML comes from anyone: what its frame may do.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import { blocksFilePreviewNavigation } from '../../../electron/main/file-preview-guard.ts'

import { MAIL_FRAME_NAME, MAIL_FRAME_SANDBOX, mailCsp, mailSrcDoc } from './message-frame.ts'

const parse = (html: string) =>
  new new Window().DOMParser().parseFromString(html, 'text/html') as unknown as Document

test('the frame runs no script and has no origin, form or top navigation', () => {
  assert.equal(MAIL_FRAME_SANDBOX, 'allow-popups')
})

test('nothing remote loads until images are asked for, and then only https images', () => {
  assert.equal(
    mailCsp(false),
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  )
  assert.equal(
    mailCsp(true),
    "default-src 'none'; img-src data: https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  )
})

test('the policy comes before the email, which keeps no hint that reaches a server early', () => {
  const doc = mailSrcDoc(
    '<link rel="dns-prefetch" href="//track.example.test"><link rel="preconnect" href="https://track.example.test"><p>Hi</p>',
    false,
    parse,
  )

  assert.ok(doc.indexOf('Content-Security-Policy') < doc.indexOf('<p>Hi</p>'))
  assert.equal(doc.includes('track.example.test'), false)
  assert.match(doc, /<base target="_blank">/u)
  assert.match(doc, /name="referrer" content="no-referrer"/u)
})

test('the main process keeps the frame on its own document, so links only open outside', () => {
  const link = { isMainFrame: false, frameName: MAIL_FRAME_NAME }

  assert.equal(blocksFilePreviewNavigation({ ...link, url: 'https://example.com/' }), true)
  assert.equal(blocksFilePreviewNavigation({ ...link, url: 'about:srcdoc' }), false)
})
