import { db } from '@/lib/db'

export type FallbackModel = { runtimeId: string; model: string }
export type FallbackSettings = { enabled: boolean; models: FallbackModel[] }
export type FallbackSettingsPatch = { enabled: boolean } | { models: FallbackModel[] }

type SettingsDoc = Partial<FallbackSettings> & { _id: string }

const settings = () => db().collection<SettingsDoc>('mexerica_ai_fallback_settings')

export async function readFallbackSettings(teamId: string): Promise<FallbackSettings> {
  const doc = await settings().findOne({ _id: teamId })

  return { enabled: doc?.enabled ?? true, models: doc?.models ?? [] }
}

export async function saveFallbackSettings(teamId: string, patch: FallbackSettingsPatch) {
  await settings().updateOne({ _id: teamId }, { $set: patch }, { upsert: true })

  return readFallbackSettings(teamId)
}

export const eraseFallbackSettings = (teamId: string) => settings().deleteOne({ _id: teamId })
