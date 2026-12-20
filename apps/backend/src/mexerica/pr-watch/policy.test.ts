import { describe, expect, test } from 'bun:test'

import { decidePrWatch, MAX_AUTO_FIXES, withPrWatchDefaults } from './policy'

import type { PrWatch } from './policy'

const failed = { ciId: 'ci-1', health: 'checks_failed' as const, root: true }
const green = { ciId: 'ci-1', health: null, root: true }

describe('PR watch policy', () => {
  test('an absent watch is on by default and starts a watch on the first settled CI', () => {
    const decision = decidePrWatch(undefined, failed)

    expect(decision.wake).toBe(true)
    expect(decision.notify).toBeNull()
    expect(decision.next).toMatchObject({
      enabled: true,
      status: 'fixing',
      attempts: 1,
      lastCiId: 'ci-1',
    })
    expect(decision.next?.updatedAt).toBeString()
  })

  test('the same settled CI twice wakes once', () => {
    const first = decidePrWatch(undefined, failed)

    expect(first.wake).toBe(true)
    const second = decidePrWatch(first.next!, failed)

    expect(second).toEqual({ wake: false, next: null, notify: null })
  })

  test('a conversation with a parent session never wakes, writes or notifies', () => {
    for (const health of ['checks_failed', null] as const) {
      expect(decidePrWatch(undefined, { ciId: 'ci-1', health, root: false })).toEqual({
        wake: false,
        next: null,
        notify: null,
      })
    }
    expect(
      decidePrWatch(
        { enabled: true, status: 'fixing', attempts: 2, lastCiId: 'old' },
        { ciId: 'ci-2', health: 'checks_failed', root: false },
      ),
    ).toEqual({ wake: false, next: null, notify: null })
  })

  test('a disabled watch never wakes on CI', () => {
    const disabled: PrWatch = { enabled: false, status: 'paused', attempts: 1 }

    expect(decidePrWatch(disabled, failed)).toEqual({ wake: false, next: null, notify: null })
    expect(decidePrWatch(disabled, green)).toEqual({ wake: false, next: null, notify: null })
  })

  test('a paused watch records the CI without waking', () => {
    const current: PrWatch = {
      enabled: true,
      status: 'paused',
      attempts: MAX_AUTO_FIXES,
      lastCiId: 'old',
    }
    const decision = decidePrWatch(current, { ...failed, ciId: 'ci-new' })

    expect(decision.wake).toBe(false)
    expect(decision.notify).toBeNull()
    expect(decision.next).toMatchObject({
      enabled: true,
      status: 'paused',
      attempts: MAX_AUTO_FIXES,
      lastCiId: 'ci-new',
    })
  })

  test('a fourth failure after three attempts pauses and notifies once', () => {
    const current: PrWatch = {
      enabled: true,
      status: 'fixing',
      attempts: MAX_AUTO_FIXES,
      lastCiId: 'ci-3',
    }
    const decision = decidePrWatch(current, { ...failed, ciId: 'ci-4' })

    expect(decision.wake).toBe(false)
    expect(decision.notify).toBe('paused')
    expect(decision.next).toMatchObject({
      status: 'paused',
      attempts: MAX_AUTO_FIXES,
      lastCiId: 'ci-4',
    })
    // The same paused CI does not notify again.
    expect(decidePrWatch(decision.next!, { ...failed, ciId: 'ci-4' })).toEqual({
      wake: false,
      next: null,
      notify: null,
    })
  })

  test('failed, failing again, then passed resets attempts and notifies green once', () => {
    const first = decidePrWatch(undefined, { ...failed, ciId: 'ci-1' })
    const second = decidePrWatch(first.next!, { ...failed, ciId: 'ci-2' })
    const passed = decidePrWatch(second.next!, { ...green, ciId: 'ci-3' })

    expect(second.next).toMatchObject({ status: 'fixing', attempts: 2 })
    expect(passed).toMatchObject({
      wake: true,
      notify: 'green',
      next: { status: 'green', attempts: 0, lastCiId: 'ci-3' },
    })
    const anotherGreen = decidePrWatch(passed.next!, { ...green, ciId: 'ci-4' })

    expect(anotherGreen).toMatchObject({
      wake: true,
      notify: null,
      next: { status: 'green', attempts: 0, lastCiId: 'ci-4' },
    })
  })

  test('changes requested and conflict also wake to fix', () => {
    for (const health of ['changes_requested', 'conflict'] as const) {
      expect(decidePrWatch(undefined, { ciId: health, health, root: true })).toMatchObject({
        wake: true,
        notify: null,
        next: { status: 'fixing', attempts: 1 },
      })
    }
  })

  test('every write records the last CI id and when it changed', () => {
    const decision = decidePrWatch(undefined, green)

    expect(decision.next?.lastCiId).toBe('ci-1')
    expect(decision.next?.updatedAt).toBeString()
    expect(Date.parse(decision.next!.updatedAt!)).toBeGreaterThan(0)
  })
})

describe('withPrWatchDefaults', () => {
  test('a linked pull request without a watch shows the default; issues and others stay as they are', () => {
    const links: { provider: string; kind?: string; watch?: PrWatch }[] = [
      { provider: 'github' },
      { provider: 'github', kind: 'issue' },
      { provider: 'linear' },
      { provider: 'github', watch: { enabled: false, status: 'paused', attempts: 1 } },
    ]
    const [pull, issue, linear, watched] = withPrWatchDefaults(links)

    expect(pull?.watch).toEqual({ enabled: true, status: 'watching', attempts: 0 })
    expect(issue?.watch).toBeUndefined()
    expect(linear?.watch).toBeUndefined()
    expect(watched?.watch?.enabled).toBe(false)
  })
})
