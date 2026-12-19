import { expect, test } from 'bun:test'

import { mexericaPersonalNotesConfig } from './mexerica-personal-notes'
import { mexericaPersonalPeopleConfig } from './mexerica-personal-people'
import { mexericaPersonalTasksConfig } from './mexerica-personal-tasks'

test.each([
  ['TASKS', mexericaPersonalTasksConfig],
  ['PEOPLE', mexericaPersonalPeopleConfig],
  ['NOTES', mexericaPersonalNotesConfig],
] as const)(
  'personal %s is on by default, can be turned off, and the pilot list only narrows it',
  (area, read) => {
    const names = [`MEXERICA_PERSONAL_${area}_ENABLED`, `MEXERICA_PERSONAL_${area}_PILOT`]
    const original = names.map((name) => process.env[name])

    try {
      for (const name of names) delete process.env[name]
      expect(read()).toEqual({ enabled: true, pilot: new Set() })
      process.env[`MEXERICA_PERSONAL_${area}_ENABLED`] = 'false'
      expect(read().enabled).toBe(false)
      process.env[`MEXERICA_PERSONAL_${area}_ENABLED`] = 'true'
      process.env[`MEXERICA_PERSONAL_${area}_PILOT`] = 'team:person'
      expect(read()).toEqual({ enabled: true, pilot: new Set(['team:person']) })
    } finally {
      names.forEach((name, index) => {
        const value = original[index]

        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      })
    }
  },
)
