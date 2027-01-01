import assert from 'node:assert/strict'
import test from 'node:test'

import {
  formatImageDimensions,
  imageLinkFileName,
  isImageFileUrl,
  isSvgLink,
  replyImageGroupId,
} from './imageLinkTarget.ts'

test('replyImageGroupId extracts 24-hex IDs from both product hosts', () => {
  assert.equal(
    replyImageGroupId('https://mexerica.app/_reply-images/0123456789abcdef01234567'),
    '0123456789abcdef01234567',
  )
  assert.equal(
    replyImageGroupId('https://nuphos.ai/_reply-images/0123456789abcdef01234567'),
    '0123456789abcdef01234567',
  )
  assert.equal(
    replyImageGroupId('https://example.com/_reply-images/0123456789abcdef01234567'),
    null,
  )
  assert.equal(replyImageGroupId('https://mexerica.app/_reply-images/not-an-id'), null)
})

test('isImageFileUrl accepts supported image links and rejects credentials or unsafe schemes', () => {
  assert.equal(isImageFileUrl('https://cdn.example.com/shots/home.png?w=800'), true)
  assert.equal(isImageFileUrl('https://cdn.example.com/photo.JPG'), true)
  assert.equal(isImageFileUrl('https://cdn.example.com/diagram.svg'), true)
  assert.equal(isImageFileUrl('data:image/png;base64,iVBORw0KGgo='), true)
  assert.equal(isImageFileUrl('https://mexerica.app/_reply-images/0123456789abcdef01234567'), true)
  assert.equal(isImageFileUrl('https://example.com/report.pdf'), false)
  assert.equal(isImageFileUrl('https://user:pass@example.com/secret.png'), false)
  assert.equal(isImageFileUrl(`${'javascript'}:alert(1)//x.png`), false)
  assert.equal(isImageFileUrl('file:///tmp/photo.png'), false)
  assert.equal(isImageFileUrl('not a url'), false)
})

test('imageLinkFileName decodes the trailing path segment', () => {
  assert.equal(imageLinkFileName('https://cdn.example.com/a/tela%20nova.png?v=1'), 'tela nova.png')
  assert.equal(imageLinkFileName('data:image/png;base64,abc'), undefined)
  assert.equal(
    imageLinkFileName('https://mexerica.app/_reply-images/0123456789abcdef01234567'),
    undefined,
  )
})

test('formatImageDimensions formats positive sizes only', () => {
  assert.equal(formatImageDimensions(1440, 900), '1440 × 900')
  assert.equal(formatImageDimensions(0, 900), undefined)
  assert.equal(formatImageDimensions(Number.NaN, 100), undefined)
})

test('an SVG link is told from the other images', () => {
  assert.equal(isSvgLink('https://example.com/a/logo.SVG?v=2'), true)
  assert.equal(isSvgLink('data:image/svg+xml,%3Csvg/%3E'), true)
  assert.equal(isSvgLink('https://example.com/logo.png?from=a.svg'), false)
  assert.equal(isSvgLink('data:image/png;base64,AAAA.svg'), false)
  assert.equal(isSvgLink('not a link.svg'), false)
})
