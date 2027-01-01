import { db } from '@/lib/db'

export async function setupBergaDispatch(): Promise<void> {
  await db()
    .collection('mexerica_berga_review_modes')
    .createIndex({ createdAt: 1 }, { expireAfterSeconds: 2592000 })
  await db()
    .collection('mexerica_berga_requests')
    .createIndexes([
      { key: { userId: 1, teamId: 1, createdAt: -1 } },
      { key: { 'steps.sessionId': 1 } },
      { key: { status: 1, updatedAt: 1 } },
      {
        key: { teamId: 1, userId: 1, slot: 1 },
        unique: true,
        partialFilterExpression: { status: 'running', slot: { $exists: true } },
      },
      {
        key: { teamId: 1, userId: 1, parkedSlot: 1 },
        unique: true,
        partialFilterExpression: { status: 'running', parkedSlot: { $exists: true } },
      },
    ])
}
