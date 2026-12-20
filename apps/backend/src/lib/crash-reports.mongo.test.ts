// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { MongoClient } from 'mongodb'

import { config } from '@/config'
import { crashReportMetadata, saveCrashReport } from '@/lib/crash-reports'
import { useDb } from '@/lib/test/doubles/db'

const uri = process.env.TEST_CRASH_REPORT_MONGODB_URI
const useCrashDb = useDb({})
const day = 24 * 60 * 60

test.skipIf(!uri)(
  'Mongo expires only new crash metadata seven days after receipt',
  async () => {
    const mongo = new MongoClient(uri!)
    const database = mongo.db(`crash_reports_fixture_${crypto.randomUUID().replaceAll('-', '')}`)
    const store = config.fileTransfer.s3
    const savedConfig = { ...store }

    useCrashDb({ db: () => database })
    Object.assign(store, {
      bucket: 'fixture',
      accessKeyId: 'fixture',
      secretAccessKey: 'fixture',
    })
    try {
      const fresh = await saveCrashReport(
        8,
        crashReportMetadata({ platform: 'linux', device: 'fixture-device', uptime_s: '123' }),
      )
      const reports = database.collection<{
        _id: string
        receivedAt: Date
        sizeBytes?: number
        platform?: string
      }>('desktop_crash_report_metadata')
      const legacy = database.collection<{ _id: string; receivedAt: Date }>('legacy_fixture')
      const oldReceipt = new Date(Date.now() - (7 * day + 60) * 1000)

      expect(await reports.indexes()).toContainEqual(
        expect.objectContaining({ key: { receivedAt: 1 }, expireAfterSeconds: 7 * day }),
      )
      expect(await reports.findOne({ _id: fresh.id })).toEqual({
        _id: fresh.id,
        receivedAt: expect.any(Date),
        sizeBytes: 8,
        platform: 'linux',
      })

      await legacy.insertOne({ _id: 'legacy', receivedAt: oldReceipt })
      await reports.insertMany([
        { _id: 'expired', receivedAt: oldReceipt },
        { _id: 'still-valid', receivedAt: new Date(Date.now() - (7 * day - 300) * 1000) },
      ])
      const deadline = Date.now() + 75_000

      while (Date.now() < deadline && (await reports.countDocuments({ _id: 'expired' })) > 0) {
        await Bun.sleep(250)
      }
      expect(new Set(await reports.distinct('_id'))).toEqual(new Set([fresh.id, 'still-valid']))
      expect(await legacy.countDocuments({ _id: 'legacy' })).toBe(1)
    } finally {
      Object.assign(store, savedConfig)
      await database.dropDatabase()
      await mongo.close()
    }
  },
  80_000,
)
