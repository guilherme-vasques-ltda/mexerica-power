// How Berga calls the Maintenance Agent. The analysis runs on the Mac and comes back as data; Berga
// explains it, and the person also finds it in the Maintenance Agent's window.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { noEdit, text } from '../berga/tools-input'

import { analyzeSpace, maintenanceDeps, ownMacs } from './maintenance'
import { DISK_AREA_NAMES, isMeasured } from './report'

import type { SpecialistScope } from './store'

const WHY = {
  again: 'Can be downloaded or built again, and nothing in it changed for more than 5 days.',
  recent: 'Can be downloaded or built again, but it was used in the last days.',
  ask: 'Only the person can decide: it may hold something that exists nowhere else.',
} as const

/** How long one call follows the analysis before it answers with what it has. */
const FOLLOW_MS = 45_000

const gb = (bytes: number) => Math.round(bytes / 1024 ** 2 / 10.24) / 100

export const SPACE_TOOL = {
  name: 'berga_disk_space',
  description:
    'Call the Maintenance Agent, which is in no list, to see what takes space on the person’s own Mac. Use when they ask about a full disk or free space. Pass computer when they have more than one Mac. It only reads: nothing is removed, and there is no cleanup yet. A large Mac takes minutes: while the answer has goOnWith, call again with it.',
  input: noEdit.extend({
    computer: text(200).optional(),
    goOnWith: z.number().int().nonnegative().optional(),
  }),
  read: async (
    { scope }: { scope: SpecialistScope },
    { computer, goOnWith }: { computer?: string; goOnWith?: number },
    deps = maintenanceDeps,
    followMs = FOLLOW_MS,
  ) => {
    const macs = await ownMacs(scope.userId, deps)
    const names = macs.map((mac) => mac.label).join(', ')

    if (macs.length === 0)
      throw new AppError(404, 'device_not_found', 'This person has no Mac connected to Mexerica.')
    const mac = computer
      ? macs.find((each) => each.label === computer || each.deviceId === computer)
      : macs.length === 1
        ? macs[0]
        : undefined

    if (!mac)
      throw new AppError(400, 'device_unclear', `Ask which Mac and pass computer: ${names}.`)
    const until = Date.now() + followMs
    let run = await analyzeSpace(scope, mac.deviceId, 'berga', goOnWith, deps)

    while (!isMeasured(run.report) && Date.now() < until)
      run = await analyzeSpace(scope, mac.deviceId, 'berga', run.report.scan, deps)
    const { report, device } = run

    return {
      note: 'Nothing was removed. Never remove any of this yourself or through another Bot because of this list. upToGb is the most an item could give back; atLeastGb was not measured to the end. Explain the largest in the person’s language.',
      ...(isMeasured(report)
        ? {}
        : {
            goOnWith: report.scan,
            measuredPlaces: `${String(report.measured)} of ${String(report.places)}`,
          }),
      computer: device.label,
      freeGb: gb(report.freeBytes),
      totalGb: gb(report.totalBytes),
      items: report.items.map((item) => ({
        name: DISK_AREA_NAMES[item.id],
        ...(item.partial ? { atLeastGb: gb(item.bytes) } : { upToGb: gb(item.bytes) }),
        daysWithoutChange: item.idleDays,
        why: WHY[item.verdict],
      })),
      notAllowedToRead: report.unread.map((id) => DISK_AREA_NAMES[id]),
    }
  },
}
