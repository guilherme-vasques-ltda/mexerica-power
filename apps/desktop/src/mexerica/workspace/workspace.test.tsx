import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'

import { browserAddressOption } from '../../app/workspace/browserAddressOption'

import { searchDestinations } from './destinations'
import { tabKeyDown } from './tabKeys'

import type { NewTabOption } from '../../lib/launcherMatch'

test('search includes collapsed groups, merges pins by id and keeps distinct pages with the same title', () => {
  const option = (id: string): NewTabOption => ({ id, label: 'Report', icon: null, open: () => {} })
  const groups = [
    { key: 'favorites', title: 'Favorites', options: [option('x')] },
    {
      key: 'advanced',
      title: 'Advanced',
      defaultCollapsed: true,
      options: [option('x'), option('y')],
    },
  ]
  const entries = ['/one', '/two'].map((href) => ({ title: 'Report', href, count: 1, openedAt: 1 }))
  const ids = (q: string) =>
    searchDestinations(
      groups,
      entries,
      (entry) => ({ ...option(entry.href), fallbackMatch: true }),
      null,
      q,
      1,
    ).map((item) => item.id)

  expect(ids('Report')).toEqual(['x', 'y', '/one', '/two'])
  expect(ids('two')).toEqual(['/two'])
})

test('focus, order and delete follow the focused tab and respect RTL and modifiers', () => {
  const dom = new Window()
  const doc = dom.document as unknown as Document
  const refs = new Map<string, HTMLDivElement>()
  const calls: string[] = []
  const tabs = ['a', 'b', 'c'].map((id) => {
    const el = doc.createElement('div')

    el.innerHTML = '<button data-page-path></button>'
    doc.body.append(el)
    refs.set(id, el)

    return { id }
  })
  const target = refs.get('b')!.firstElementChild as HTMLButtonElement
  const press = (key: string, shiftKey = false, ctrlKey = false) =>
    tabKeyDown(
      {
        key,
        shiftKey,
        ctrlKey,
        target,
        currentTarget: doc.body,
        nativeEvent: {},
        preventDefault: () => {},
      } as unknown as Parameters<typeof tabKeyDown>[0],
      {
        tabs: tabs as Parameters<typeof tabKeyDown>[1]['tabs'],
        onSelect: (id) => calls.push(id),
        onClose: (id) => {
          calls.push('close ' + id)

          return 'a'
        },
        onReorder: (...args) => calls.push(args.join(' ')),
      },
      refs,
    )

  press('ArrowRight')
  expect(doc.activeElement).toBe(refs.get('c')!.firstElementChild)
  target.style.direction = 'rtl'
  press('ArrowRight')
  press('ArrowLeft', true)
  press('Home')
  press('End')
  press('Delete', false, true)
  press('Delete')
  expect(calls).toEqual(['c', 'a', 'b c after', 'a', 'c', 'close b'])
  expect(doc.activeElement).toBe(refs.get('a')!.firstElementChild)
  void dom.close()
})

test('a browser destination passes the complete URL, team and new-tab choice to native navigation', () => {
  const calls: unknown[] = []
  const open = (...args: unknown[]) => {
    calls.push(args)
  }
  const url = 'https://example.org/report?q=a&b=2#part'
  const row = browserAddressOption(url, 'a/b', open)

  row?.open(true)
  row?.open(false)
  const href = '/teams/a%2Fb/browser?' + new URLSearchParams({ url }).toString()

  expect(calls).toEqual([
    [href, url, true],
    [href, url, false],
  ])
  expect(browserAddressOption('some text', 'a/b', open)).toBeNull()
})
