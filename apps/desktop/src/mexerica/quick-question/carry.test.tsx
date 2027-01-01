import { expect, test } from 'bun:test'

import { activeDestinations } from './activeDestinations.test.ts'
import { disarm, driveMarkdown, excerptFromSelection, initialChecks, plainCarry } from './carry.ts'

import type { QuickQuestionSource } from '../../../shared/mexerica/quick-question.ts'

const page = (id: number, url: string, title = 'A page'): QuickQuestionSource => ({
  id,
  title,
  url,
  domain: 'example.com',
  reading: 'consulted',
})

test('the excerpt starts from a selection inside the answer, otherwise the whole answer', () => {
  const node = {}
  const root = {
    contains: (item: unknown) => item === node,
    ownerDocument: {
      defaultView: {
        getSelection: () => ({
          rangeCount: 1,
          isCollapsed: false,
          anchorNode: node,
          focusNode: node,
          toString: () => '  thirty days  ',
        }),
      },
    },
  }

  expect(excerptFromSelection(root as never, 'whole')).toBe('thirty days')
  expect(excerptFromSelection(null, 'whole')).toBe('whole')
  expect(
    excerptFromSelection(
      {
        contains: () => false,
        ownerDocument: {
          defaultView: {
            getSelection: () => ({
              rangeCount: 1,
              isCollapsed: false,
              anchorNode: node,
              focusNode: node,
              toString: () => 'outside',
            }),
          },
        },
      } as never,
      'whole',
    ),
  ).toBe('whole')
})

test('only a cited public source starts checked', () => {
  const sources = [page(1, 'https://example.com/a'), page(2, 'http://127.0.0.1/secret', 'Desk')]

  expect(initialChecks('See [1] and [2] and [9].', sources)).toEqual([1])
})

test('a planted image, tag or link stays inactive, and only a chosen public address is a link', () => {
  const planted =
    'See ![x](https://evil.test/a.png) <img src="https://evil.test/x"> ' +
    '<a href="https://evil.test">go</a> https://evil.test/bare'
  const sources = [
    page(1, 'https://example.com/ok', 'Ok <b>title</b>'),
    page(2, 'http://10.0.0.8/hidden', 'Desk'),
  ]
  const markdown = driveMarkdown(planted, `${planted} [1] [2]`, sources)
  const plain = plainCarry(planted, planted, sources)

  expect(activeDestinations(markdown)).toEqual(['https://example.com/ok'])
  expect(markdown.includes(planted)).toBe(true)
  expect(plain.includes('http://10.0.0.8')).toBe(false)
  expect(plain.includes('Desk')).toBe(true)
  expect(disarm(planted).includes('<img')).toBe(false)
})

test('a selection that leaves the answer is the whole answer', () => {
  const inside = {}
  const outside = {}
  const root = {
    contains: (item: unknown) => item === inside,
    ownerDocument: {
      defaultView: {
        getSelection: () => ({
          rangeCount: 1,
          isCollapsed: false,
          anchorNode: inside,
          focusNode: outside,
          toString: () => 'bled out',
        }),
      },
    },
  }

  expect(excerptFromSelection(root as never, 'whole')).toBe('whole')
})

test('a title stays one line, and a bare email or repeated space cannot become active', () => {
  const titled = page(1, 'https://example.com/a', 'Rain\n# more   later')

  expect(plainCarry('When?', 'Thirty', [titled])).not.toMatch(/Rain\n/)
  expect(plainCarry('When?', 'Thirty', [titled])).not.toMatch(/ {2,}/)
  expect(disarm('ada@example.com')).not.toContain('ada@example.com')
  expect(disarm('two   spaces')).toBe('two spaces')
  expect(disarm('line\n\n# next')).not.toContain('\n')
})

test('a closing parenthesis in a source address cannot open another link', () => {
  const planted = 'https://a.com/)![x](https://evil.example/t.png'
  const markdown = driveMarkdown('When?', 'Thirty', [page(1, planted, 'Ok')])

  expect(markdown).toContain('](https://a.com/%29![x]%28https://evil.example/t.png)')
  expect(markdown).not.toContain('](https://a.com/)')
  expect(markdown.includes('![x](')).toBe(false)
})

test('an excerpt with no chosen source has no cited-sources heading', () => {
  expect(plainCarry('When?', 'Thirty', [])).not.toContain('Cited sources')
  expect(driveMarkdown('When?', 'Thirty', [])).not.toContain('Cited sources')
  expect(driveMarkdown('When?', 'Thirty', [])).toContain('Thirty')
})
