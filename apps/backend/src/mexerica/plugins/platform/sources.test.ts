import { describe, expect, test } from 'bun:test'

import { projectPlugins } from './projection'
import { officialRegistry } from './registry'
import { currentSources } from './sources'

describe('currentSources', () => {
  test('projects the live configuration without throwing or writing', () => {
    const list = projectPlugins(
      officialRegistry(),
      { teamId: 'team-1', userId: 'user-1' },
      currentSources,
    )

    expect(list).toHaveLength(8)
    expect(list.some((item) => item.state === 'error')).toBe(false)
  })
})
