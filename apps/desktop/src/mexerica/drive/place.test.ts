import assert from 'node:assert/strict'
import { test } from 'node:test'

import { localizedServerError } from '../serverErrors.ts'

import { drivePlaceError, hostOption, placeLine, teamOnOwnComputer } from './place.ts'

import type { DriveDoc } from './contract.ts'

test('each refusal about where documents live reads as its own sentence, anywhere it shows', () => {
  for (const code of [
    'drive_no_place',
    'drive_host_offline',
    'drive_host_outdated',
    'drive_choose_host',
  ]) {
    const line = drivePlaceError(code)

    assert.ok(line)
    assert.equal(localizedServerError(code, 'raw server text'), line)
  }
  assert.equal(drivePlaceError('drive_forbidden'), undefined)
  assert.equal(localizedServerError('drive_forbidden', 'raw'), 'raw')
})

test('the place line names the computer, and says nothing for an older server', () => {
  assert.equal(placeLine({ place: 'computer', placeLabel: 'Mac' }), 'Kept in: computer Mac')
  assert.equal(placeLine({ place: 'computer' }), 'Kept in: a computer')
  assert.equal(placeLine({ place: 'own' }), 'Kept in: own cloud')
  assert.equal(placeLine({}), undefined)
})

test("only a team document on its reader's own computer raises the team notice", () => {
  const team = { scope: 'team', place: 'computer', placeMine: true } as DriveDoc

  assert.equal(teamOnOwnComputer(team), true)
  assert.equal(teamOnOwnComputer({ ...team, placeMine: undefined }), false)
  assert.equal(teamOnOwnComputer({ ...team, place: 'own' }), false)
  assert.equal(teamOnOwnComputer({ ...team, scope: 'personal' }), undefined)
  assert.equal(teamOnOwnComputer({ ...team, place: undefined }), undefined)
  assert.equal(teamOnOwnComputer(undefined), undefined)
})

test('only a computer that keeps documents now can be picked', () => {
  assert.deepEqual(hostOption({ id: 'a', label: 'Mac', state: 'ready' }), {
    value: 'a',
    label: 'Mac',
    disabled: false,
  })
  assert.equal(hostOption({ id: 'b', label: 'Old', state: 'off' }).disabled, true)
})
