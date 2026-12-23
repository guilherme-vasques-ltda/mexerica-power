import { ObjectId } from 'mongodb'

import { users } from '@/lib/identity/shared'
import { normalizeLanguage } from '@/mexerica/error-copy'
import { createNoticePush } from '@/mexerica/notice-push'
import { stillMember } from '@/mexerica/official-mcp/membership'

import copy from './notice-copy.json'
import { openAIProvider } from './provider'
import { advance } from './reconcile'
import { openAIAsyncAvailable } from './routes'
import { change, claim, find, openField, sealField } from './store'

import type { Job } from './store'
import type { SupportedLanguage } from '@/mexerica/error-copy'

const noticeCopy: Record<SupportedLanguage, string> = copy
const push = createNoticePush()

async function canRun(job: Job) {
  return (
    (await stillMember(job)) &&
    Boolean(
      await users().findOne(
        { _id: new ObjectId(job.userId), deletedAt: { $exists: false } },
        { projection: { _id: 1 } },
      ),
    )
  )
}

const deps: Parameters<typeof advance>[0] = {
  canRun,
  canStart: openAIAsyncAvailable,
  change,
  provider: (job) => openAIProvider(openField(job, 'key')),
  input: (job) => openField(job, 'input'),
  sealResult: (job, items) => sealField(job._id, 'output', items),
  async notify(job) {
    const { userId, teamId, membership } = job

    if (!(await canRun(job)) || !(await find({ userId, teamId, membership }, job.id))) return
    await push(job.userId, {
      teamId: job.teamId,
      kind: 'mexerica-openai-async',
      about: 'finished',
      key: `openai-task:${job.id}`,
      alert: (language) => ({
        title: 'Mexerica',
        body: noticeCopy[normalizeLanguage(language) ?? 'en'],
      }),
    })
  },
  now: Date.now,
}

export async function reconcileOpenAIAsync() {
  for (let i = 0; i < 4; i++) {
    const job = await claim(new Date())

    if (!job) return
    await advance(deps, job)
  }
}
