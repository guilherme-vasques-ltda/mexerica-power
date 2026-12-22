// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withRedis } from '@/lib/redis'

export type VaultLeaseStore = {
  read(userId: string): Promise<string | undefined>
  swap(
    userId: string,
    expected: string | undefined,
    next: { raw: string; ttlMs: number } | undefined,
  ): Promise<boolean>
}

const transition = `
local current = redis.call('GET', KEYS[1])
if (current or '') ~= ARGV[1] then return 0 end
if ARGV[2] == '' then
  redis.call('DEL', KEYS[1])
else
  redis.call('PSETEX', KEYS[1], ARGV[3], ARGV[2])
end
return 1
`

const key = (userId: string) => `mexerica:skyberga:voice-vault:v1:${userId}`

export const redisVaultLeaseStore: VaultLeaseStore = {
  async read(userId) {
    const response = await withRedis(async (redis) => ({ raw: await redis.get(key(userId)) }))

    if (!response) throw new Error('Voice lease store unavailable')

    return response.raw ?? undefined
  },
  async swap(userId, expected, next) {
    const response = await withRedis((redis) =>
      redis.eval(transition, 1, key(userId), expected ?? '', next?.raw ?? '', next?.ttlMs ?? 0),
    )

    if (response === null) throw new Error('Voice lease store unavailable')

    return response === 1
  },
}
