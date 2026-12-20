import type {
  BullJobLike,
  BullQueueLike,
  BullRedisEvalClient,
  QueuedJobProducer,
} from './bullmq-job-guard'

export type ExpectedStaleJobMatch = {
  name: string
  producer: QueuedJobProducer
  enqueueNonce: string
  timestamp: string
  fingerprint: string
}

/**
 * Atomically remove a BullMQ job ONLY if it is STILL in the `completed` ZSET,
 * unlocked, matches the exact observed `(name, producer, enqueueNonce, timestamp)`,
 * and does NOT carry `returnvalue.executed === true`. Eliminates the TOCTOU window
 * where an un-fenced `job.remove()` could delete a concurrent replacement job.
 */
export const REMOVE_STALE_COMPLETED_JOB_LUA = `
  local completedKey = KEYS[1]
  local jobKey = KEYS[2]
  local lockKey = KEYS[3]
  local jobId = ARGV[1]
  local expectedName = ARGV[2]
  local expectedProducer = ARGV[3]
  local expectedNonce = ARGV[4]
  local expectedTimestamp = ARGV[5]

  if not redis.call('ZSCORE', completedKey, jobId) then
    return 0
  end
  if redis.call('EXISTS', lockKey) == 1 then
    return 0
  end
  if redis.call('HGET', jobKey, 'name') ~= expectedName then
    return 0
  end
  local actualTs = redis.call('HGET', jobKey, 'timestamp') or ''
  if expectedTimestamp ~= '' and actualTs ~= expectedTimestamp then
    return 0
  end

  local rawData = redis.call('HGET', jobKey, 'data')
  if not rawData then
    return 0
  end
  local okData, data = pcall(cjson.decode, rawData)
  if not okData or type(data) ~= 'table' then
    return 0
  end
  if data.producer ~= nil and data.producer ~= expectedProducer then
    return 0
  end
  local actualNonce = type(data.enqueueNonce) == 'string' and data.enqueueNonce or ''
  if actualNonce ~= expectedNonce then
    return 0
  end

  local rawRet = redis.call('HGET', jobKey, 'returnvalue')
  if rawRet and rawRet ~= '' and rawRet ~= 'null' then
    local okRet, ret = pcall(cjson.decode, rawRet)
    if not okRet or (type(ret) == 'table' and ret.executed == true) then
      return 0
    end
  end

  redis.call('ZREM', completedKey, jobId)
  redis.call(
    'DEL',
    jobKey,
    jobKey .. ':logs',
    jobKey .. ':dependencies',
    jobKey .. ':processed',
    jobKey .. ':failed',
    jobKey .. ':unsuccessful'
  )
  return 1
`

export function buildExpectedStaleJobMatch(
  job: BullJobLike,
  producer: QueuedJobProducer,
  fingerprint: string,
): ExpectedStaleJobMatch {
  const data =
    job.data && typeof job.data === 'object' ? (job.data as Record<string, unknown>) : null

  return {
    name: job.name,
    producer,
    enqueueNonce: typeof data?.enqueueNonce === 'string' ? data.enqueueNonce : '',
    timestamp: typeof job.timestamp === 'number' ? String(job.timestamp) : '',
    fingerprint,
  }
}

function hasRedisEval(client: unknown): client is BullRedisEvalClient {
  return (
    typeof client === 'object' &&
    client !== null &&
    'eval' in client &&
    typeof (client as { eval?: unknown }).eval === 'function'
  )
}

export async function removeStaleCompletedJobFenced(
  q: BullQueueLike,
  jobId: string,
  expected: ExpectedStaleJobMatch,
): Promise<boolean> {
  if (q.client && q.toKey) {
    const client = await q.client

    if (!hasRedisEval(client)) return false
    const removed = await client.eval(
      REMOVE_STALE_COMPLETED_JOB_LUA,
      3,
      q.toKey('completed'),
      q.toKey(jobId),
      q.toKey(`${jobId}:lock`),
      jobId,
      expected.name,
      expected.producer,
      expected.enqueueNonce,
      expected.timestamp,
    )

    return Number(removed) === 1
  }
  if (q.removeIfMatches) return await q.removeIfMatches(jobId, expected)

  // Refuse un-fenced `job.remove()` so a paused removal can never delete a concurrent replacement job.
  return false
}
