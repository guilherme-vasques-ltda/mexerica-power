import { expect, test } from 'bun:test'

import { driverContract } from './driver-contract'
import { fakeBoxDriver } from './testing'

const ephemeral = fakeBoxDriver('fake-ephemeral', { ephemeral: true })
const lasting = fakeBoxDriver('fake-lasting')
const noPause = fakeBoxDriver('fake-no-pause', { ephemeral: true, macos: true, pausable: false })

driverContract(ephemeral.driver, ephemeral.server)
driverContract(lasting.driver, lasting.server)
driverContract(noPause.driver, noPause.server)

test('the fakes declare what the contract runs against', () => {
  expect([ephemeral.driver.ephemeral, lasting.driver.ephemeral]).toEqual([true, false])
  expect([noPause.driver.pause, noPause.driver.resume]).toEqual([undefined, undefined])
})
