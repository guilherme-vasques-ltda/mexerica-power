import { mock } from 'node:test'

import * as availability from '../../../../src/mexerica/availability.ts'

mock.module('../../../../src/mexerica/availability.ts', {
  namedExports: { ...availability, MEXERICA_ENGINE_ENABLED: true },
})
