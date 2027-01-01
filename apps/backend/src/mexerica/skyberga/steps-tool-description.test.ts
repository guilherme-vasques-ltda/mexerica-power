// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { STEPS_DESCRIPTION } from './steps-tool-description'

test('points Windows file operations to move_file instead of opening File Explorer', () => {
  expect(STEPS_DESCRIPTION).toMatch(/use move_file[^.]+instead of[^.]+File Explorer on Windows/)
})
