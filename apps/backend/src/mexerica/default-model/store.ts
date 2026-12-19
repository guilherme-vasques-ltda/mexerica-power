// The team's default model for new Bots: one connection and one of its models.
import { db } from '@/lib/db'

export type TeamDefaultModel = { runtimeId: string; model: string }

type Doc = TeamDefaultModel & { _id: string; updatedAt: Date; updatedBy: string }

const docs = () => db().collection<Doc>('mexerica_team_default_models')

export async function readTeamDefaultModel(teamId: string): Promise<TeamDefaultModel | null> {
  const doc = await docs().findOne({ _id: teamId })

  return doc ? { runtimeId: doc.runtimeId, model: doc.model } : null
}

export async function saveTeamDefaultModel(
  teamId: string,
  value: TeamDefaultModel | null,
  userId: string,
) {
  if (!value) {
    await docs().deleteOne({ _id: teamId })

    return
  }
  await docs().updateOne(
    { _id: teamId },
    { $set: { ...value, updatedAt: new Date(), updatedBy: userId } },
    { upsert: true },
  )
}

export const eraseTeamDefaultModel = (teamId: string) => docs().deleteOne({ _id: teamId })
