import assert from 'node:assert/strict'
import test from 'node:test'

import { Window } from 'happy-dom'

import { EXPORT_POLICY } from './artifactExport.ts'
import {
  ARTIFACT_FRAME_SANDBOX,
  ARTIFACT_LINK_MAX,
  ARTIFACT_POLICY,
  ARTIFACT_THUMBNAIL_SANDBOX,
  TRUSTED_TYPES_DEFAULT,
  artifactSrcDoc,
  parseArtifactClick,
  readArtifactFrameMessage,
  readArtifactLink,
  simulationHtml,
  withArtifactHead,
} from './artifactSandbox.ts'
import { SANDBOX_CDNS } from './sandboxCdns.ts'
import { visualizeSrcDoc } from '../visualize/visualizeSandbox.ts'

const bootstrapAt = (doc: string) => doc.indexOf('<base target="_blank">')

test('active previews install the frame guard before content and leave template content inert', () => {
  const html = '<template SHADOWROOTMODE="open"><p>Template sample</p></template>'
  const previews = [
    artifactSrcDoc(html, 'c'),
    artifactSrcDoc(html, 'c', true),
    visualizeSrcDoc(html, 'c', { theme: 'light', vars: {} }),
  ]

  for (const doc of previews) {
    const guard = doc.indexOf('MutationObserver')
    const content = doc.indexOf('<template')

    assert.ok(guard > doc.indexOf('Content-Security-Policy') && guard < content)
    assert.match(doc.slice(content), /^<template data-removed-shadowrootmode="open">/u)
    assert.match(doc, /<p>Template sample<\/p>/u)
  }
})

test('the bootstrap runs before anything the page loads', () => {
  const doc = artifactSrcDoc(
    '<!DOCTYPE html><html lang="en"><head><script src="https://cdn.example/x.js"></script></head><body></body></html>',
    'c1',
  )

  assert.ok(bootstrapAt(doc) < doc.indexOf('cdn.example'))
  assert.ok(doc.includes('"c1"'))
})

test('a fragment is wrapped in a standards-mode document', () => {
  const doc = artifactSrcDoc('<div>hi</div>', 'c')

  assert.ok(doc.startsWith('<!doctype html><html><head>'))
  assert.ok(doc.endsWith('</head><div>hi</div>'))
})

// What a browser would make of the page: the policy only counts in the head.
const POLICY = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">'

test('the head comes first, whatever the page starts with', () => {
  const pages = [
    '<p>x</p>',
    "<html a='>'><body>x",
    "<!doctype html><html a='>'><head><title>t</title></head><body>x",
    "<html><head a='>'></head><body>x",
    '<html a=">"><body>x',
    '<!--><body>x',
    '<!----><body>x',
    '<!--<head>--><body>x',
    "<script>var s='<head>'</script>",
  ]

  for (const page of pages) {
    const document = new Window().document

    document.write(withArtifactHead(page, `${POLICY}<title>ours</title>`))
    const first = document.head.firstElementChild

    assert.equal(first?.getAttribute('http-equiv'), 'Content-Security-Policy', page)
  }
})

test('a page gets a viewport only when it brought none, and defaults it can override', () => {
  const bare = artifactSrcDoc('<!doctype html><html><head><title>T</title></head></html>', 'c')
  const own = artifactSrcDoc(
    '<html><head><meta name="viewport" content="width=600"></head></html>',
    'c',
  )

  assert.ok(bare.includes('content="width=device-width,initial-scale=1,viewport-fit=cover"'))
  assert.ok(!own.includes('viewport-fit=cover'))
  assert.ok(bare.includes(':where(img,video,canvas){max-width:100%;height:auto}'))
})

test('only messages on the frame’s own channel are read', () => {
  assert.deepEqual(
    readArtifactFrameMessage({ nuphosArtifact: 'c', type: 'error', message: 'boom' }, 'c'),
    {
      channel: 'c',
      type: 'error',
      message: 'boom',
    },
  )
  assert.equal(
    readArtifactFrameMessage({ nuphosArtifact: 'other', type: 'error', message: 'x' }, 'c'),
    null,
  )
  assert.equal(readArtifactFrameMessage('boom', 'c'), null)
})

test('a click report is read, and a malformed one is dropped', () => {
  const report = { goto: 'next', text: 'Go', clickable: true, declared: true }

  assert.equal(
    readArtifactFrameMessage(
      { nuphosArtifact: 'c', type: 'click', message: JSON.stringify(report) },
      'c',
    )?.type,
    'click',
  )
  assert.deepEqual(parseArtifactClick(JSON.stringify(report)), report)
  assert.deepEqual(parseArtifactClick('{"goto":""}'), {
    goto: null,
    text: '',
    clickable: false,
    declared: false,
  })
  assert.equal(parseArtifactClick('not json'), null)
})

test('an arrow key the page left alone is reported, outside fields only', () => {
  const doc = artifactSrcDoc('<p>hi</p>', 'c')

  assert.equal(
    readArtifactFrameMessage({ nuphosArtifact: 'c', type: 'arrow', message: 'left' }, 'c')?.type,
    'arrow',
  )
  assert.ok(doc.includes("type:'arrow'"))
  assert.ok(doc.includes('event.defaultPrevented'))
  assert.ok(doc.includes('input,textarea,select'))
})

const directives = (policy: string) =>
  new Map(
    policy.split('; ').map((part) => {
      const [name, ...values] = part.split(' ')

      return [name, values] as const
    }),
  )

test('a live page carries its policy ahead of everything else', () => {
  const page =
    '<!doctype html><html><head><script src="https://cdn.example/x.js"></script></head><body></body></html>'
  const doc = artifactSrcDoc(page, 'c')
  const document = new Window().document

  document.write(doc)
  const first = document.head.firstElementChild
  const policy = document.head.querySelector('meta[http-equiv="Content-Security-Policy"]')

  assert.equal(first?.getAttribute('http-equiv'), 'x-dns-prefetch-control')
  assert.equal(policy?.getAttribute('content'), ARTIFACT_POLICY)
  assert.ok(doc.indexOf(ARTIFACT_POLICY) < bootstrapAt(doc))
  assert.ok(doc.indexOf(ARTIFACT_POLICY) < doc.indexOf('cdn.example'))
})

test('the live policy is the downloaded file’s, plus the CDNs for libraries, styles and fonts', () => {
  const live = directives(ARTIFACT_POLICY)
  const offline = directives(EXPORT_POLICY)

  assert.deepEqual([...live.keys()], [...offline.keys(), 'require-trusted-types-for'])
  assert.deepEqual(live.get('require-trusted-types-for'), ["'script'"])
  for (const [name, values] of offline) {
    const extra = ['script-src', 'style-src', 'font-src'].includes(name) ? SANDBOX_CDNS : []

    assert.deepEqual(live.get(name), [...values, ...extra], name)
  }
})

test('a library from a listed CDN loads; any other origin does not', () => {
  const live = directives(ARTIFACT_POLICY)

  assert.deepEqual(SANDBOX_CDNS, [
    'https://cdn.jsdelivr.net',
    'https://unpkg.com',
    'https://cdnjs.cloudflare.com',
  ])
  for (const name of ['script-src', 'style-src', 'font-src']) {
    const origins = (live.get(name) ?? []).filter((value) => /^https?:/.test(value))

    assert.deepEqual(origins, [...SANDBOX_CDNS], name)
  }
  assert.deepEqual(live.get('default-src'), ["'none'"])
  assert.deepEqual(live.get('connect-src'), ["'none'"])
  assert.deepEqual(live.get('img-src'), ['data:', 'blob:'])
  assert.deepEqual(live.get('media-src'), ['data:', 'blob:'])
  assert.deepEqual(live.get('frame-src'), ["'none'"])
  assert.deepEqual(live.get('form-action'), ["'none'"])
  assert.deepEqual(live.get('base-uri'), ["'none'"])
  assert.ok(!ARTIFACT_POLICY.includes('*'))
})

test('neither frame may navigate the app window', () => {
  for (const sandbox of [ARTIFACT_FRAME_SANDBOX, ARTIFACT_THUMBNAIL_SANDBOX]) {
    assert.doesNotMatch(sandbox, /allow-top-navigation|allow-same-origin|allow-popups/)
  }
  assert.equal(ARTIFACT_THUMBNAIL_SANDBOX, 'allow-scripts')
})

test('WebRTC, which no policy covers, is taken away before the page runs', () => {
  const doc = artifactSrcDoc('<script>new RTCPeerConnection()</script>', 'c')

  assert.ok(doc.indexOf('RTCPeerConnection') < bootstrapAt(doc))
})

test('a blocked load is read as its own message', () => {
  assert.deepEqual(
    readArtifactFrameMessage(
      { nuphosArtifact: 'c', type: 'blocked', message: 'https://example.com/x.png' },
      'c',
    ),
    { channel: 'c', type: 'blocked', message: 'https://example.com/x.png' },
  )
  assert.equal(
    readArtifactFrameMessage({ nuphosArtifact: 'c', type: 'navigate', message: 'x' }, 'c'),
    null,
  )
})

test('a page hands the app only web and mail links, and only from a click', () => {
  const doc = artifactSrcDoc('<a href="https://example.com/">x</a>', 'c')

  assert.ok(doc.includes("type:'open'"))
  assert.ok(doc.includes('ua.isActive'))
  assert.ok(doc.includes('event.defaultPrevented'))
  assert.ok(doc.includes('window.open=function'))
  assert.equal(
    readArtifactFrameMessage({ nuphosArtifact: 'c', type: 'open', message: 'https://e.com' }, 'c')
      ?.type,
    'open',
  )
  assert.equal(readArtifactLink('https://example.com/a?b=c'), 'https://example.com/a?b=c')
  assert.equal(readArtifactLink('mailto:a@example.com'), 'mailto:a@example.com')
  for (const bad of [
    'vbscript:msgbox',
    'data:text/html,x',
    'file:///etc/hosts',
    'nuphos://x',
    `https://e.com/${'a'.repeat(ARTIFACT_LINK_MAX)}`,
  ])
    assert.equal(readArtifactLink(bad), null, bad)
})

test('page script keeps working under Trusted Types, but a javascript: URL does not run', () => {
  const doc = artifactSrcDoc('<p>x</p>', 'c')

  assert.ok(doc.includes(TRUSTED_TYPES_DEFAULT))
  assert.ok(doc.indexOf(TRUSTED_TYPES_DEFAULT) < doc.indexOf('<p>x</p>'))
  for (const rule of [
    'createHTML:function(s){return s}',
    'createScriptURL:function(s){return s}',
    'createScript:function(s,type,sink){return /^Location/.test(String(sink))?null:s}',
  ])
    assert.ok(TRUSTED_TYPES_DEFAULT.includes(rule), rule)
})

test('simulation restrictions precede the supplied document without affecting normal artifacts', () => {
  const content = '<script>fetch("/submit")</script>'
  const doc = artifactSrcDoc(content, 'id', true)

  assert.match(doc, /script-src 'nonce-[a-f0-9]+'/)
  assert.doesNotMatch(doc, /script-src 'unsafe-inline'/)
  assert.match(doc, /connect-src 'none'/)
  assert.match(doc, /form-action 'none'/)
  assert.ok(doc.indexOf('Content-Security-Policy') < doc.indexOf(content))
  assert.ok(doc.includes("require-trusted-types-for 'script'"))
  assert.ok(doc.includes('RTCPeerConnection'))
  assert.ok(doc.includes('x-dns-prefetch-control'))
  assert.ok(!doc.includes(SANDBOX_CDNS[0]))
  const nonce = /script-src 'nonce-([a-f0-9]+)'/.exec(doc)?.[1]

  assert.ok(nonce)
  assert.equal(doc.split(`<script nonce="${nonce}">`).length, 3)
  assert.ok(artifactSrcDoc(content, 'id').includes(ARTIFACT_POLICY))
})

test('simulations keep the local destination and remove redirects, scripts and outgoing URLs', () => {
  const win = new Window()
  const safe = simulationHtml(
    '<meta http-equiv="refresh" content="0;url=/go"><a href="/charge" target="_self" data-goto="done">Confirm</a><script>location="/go"</script>',
    win.document as unknown as Document,
  )

  assert.match(safe, /data-goto="done"/)
  assert.doesNotMatch(safe, /charge|refresh|script|_self/)
  void win.close()
})
