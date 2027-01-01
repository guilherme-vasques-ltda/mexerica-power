import { describe, expect, test } from 'bun:test'

import { validateCloudRetentionReminders } from './retention'

describe('cloud retention reminder settings', () => {
  test('requires unique positive times shorter than the retention period', () => {
    expect(validateCloudRetentionReminders([20, 10], 30)).toEqual([10, 20])
    expect(() => validateCloudRetentionReminders([], 30)).toThrow(RangeError)
    expect(() => validateCloudRetentionReminders([0], 30)).toThrow(RangeError)
    expect(() => validateCloudRetentionReminders([30], 30)).toThrow(RangeError)
    expect(() => validateCloudRetentionReminders([10, 10], 30)).toThrow(RangeError)
  })
})
