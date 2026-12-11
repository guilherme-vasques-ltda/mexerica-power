import { describe, expect, test } from 'bun:test'

import { systemSender } from './message-system-sender'

describe('systemSender display name', () => {
  test("the product's own notices read as Mexerica, ids untouched", () => {
    const meta = systemSender('nuphos:decision', 'Nuphos')

    expect(meta.sender).toEqual({ type: 'system', id: 'nuphos:decision', displayName: 'Mexerica' })
  })

  test('other senders keep the name they were given', () => {
    expect(systemSender('github', 'GitHub').sender.displayName).toBe('GitHub')
    expect(systemSender('nuphos:bot-template:x', 'Nuphos Account').sender.displayName).toBe(
      'Nuphos Account',
    )
  })
})
