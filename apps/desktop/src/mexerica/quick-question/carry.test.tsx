import { expect, test } from 'bun:test'

import {
  activeDestinations,
  disarm,
  driveMarkdown,
  excerptFromSelection,
  initialChecks,
  plainCarry,
} from './carry.ts'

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
