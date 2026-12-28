import { noticeSnooze } from './noticeSnooze.ts'

/** A disk warning comes back early once the disk is 3 points fuller than when it was put away. */
const disk = noticeSnooze('nuphos.diskSnooze', 3)

export const diskSnoozed = disk.snoozed
export const dismissDisk = disk.dismiss
export const subscribeDiskSnooze = disk.subscribe
export const diskSnoozeRevision = disk.revision
