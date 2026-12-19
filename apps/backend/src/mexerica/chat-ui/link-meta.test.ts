import { describe, expect, test } from 'bun:test'

import { parseLinkMeta } from './link-meta'

describe('parseLinkMeta', () => {
  test('prefers og, then twitter, then the page title and description', () => {
    expect(
      parseLinkMeta(
        `<head><title>T</title><meta name="twitter:title" content="Tw"><meta content='D' name=description></head>`,
        'https://a.example/',
      ),
    ).toEqual({ title: 'Tw', description: 'D' })
    expect(
      parseLinkMeta('<head><title> Só  o\ntítulo </title></head>', 'https://a.example/'),
    ).toEqual({
      title: 'Só o título',
    })
  })

  test('decodes entities, removes control and direction characters, and clamps', () => {
    const long = 'x'.repeat(300)
    const meta = parseLinkMeta(
      `<head><meta property="og:title" content="A &#x26; B &lt;3&gt; \u202eevil\u0007"><meta property="og:description" content="${long.repeat(2)}"></head>`,
      'https://a.example/',
    )

    expect(meta.title).toBe('A & B <3> evil')
    expect(meta.description).toHaveLength(500)
    expect(meta.description?.endsWith('…')).toBe(true)
  })

  test('the image is resolved against the page and must be https', () => {
    const at = (content: string) =>
      parseLinkMeta(
        `<head><meta property="og:image" content="${content}"></head>`,
        'https://a.example/b/c',
      ).image

    expect(at('../img.png')).toBe('https://a.example/img.png')
    expect(at('http://a.example/img.png')).toBeUndefined()
    expect(at(['javascript', 'alert(1)'].join(':'))).toBeUndefined()
    expect(at('https://u:p@a.example/img.png')).toBeUndefined()
  })

  test('attributes in any order, quoting and spacing are read', () => {
    expect(
      parseLinkMeta(
        `<head><meta charset=utf-8><meta\ncontent = 'Um' property=og:title><meta name=description content="Dois"></head>`,
        'https://a.example/',
      ),
    ).toEqual({ title: 'Um', description: 'Dois' })
  })

  test('only the head is read', () => {
    expect(
      parseLinkMeta(
        '<head></head><body><meta property="og:title" content="no"></body>',
        'https://a.example/',
      ),
    ).toEqual({})
  })
})
