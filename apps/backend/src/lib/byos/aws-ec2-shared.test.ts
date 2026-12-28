import { expect, test } from 'bun:test'

import { mapEc2Instance } from './aws-ec2-shared'

test.each([
  ['us-west-2', 'us-west-2a'],
  ['us-west-2', 'us-west-2-lax-1a'],
  ['us-east-1', 'us-east-1-wl1-bos-wlz-1'],
])('an instance in %s keeps that region when its zone is %s', (region, zone) => {
  const instance = mapEc2Instance(
    { InstanceId: 'i-1', Placement: { AvailabilityZone: zone } },
    region,
  )

  expect(instance).toMatchObject({ region, availabilityZone: zone })
})
