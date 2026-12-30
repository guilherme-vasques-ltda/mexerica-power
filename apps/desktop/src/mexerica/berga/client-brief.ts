import { request } from './client'
import { parseBrief, parseMeetingAgenda } from './contract'

import type { BriefAnswer, BriefPreferences, MeetingAgendaChange } from './contract'

export const readBrief = async (teamId: string) =>
  parseBrief(await request(teamId, { kind: 'brief' }))

/** `told`: the kept notices the summary on screen spoke of, when `id` is that summary. */
export const dismissBrief = async (teamId: string, id: string, told?: string[]) =>
  parseBrief(await request(teamId, { kind: 'dismiss', id, ...(told && { told }) }))

/** Opening a notice tells the server it was seen: the daily summary's pace restarts. */
export const openedBrief = async (teamId: string, id: string, told?: string[]) =>
  parseBrief(await request(teamId, { kind: 'opened', id, ...(told && { told }) }))

export const answerBrief = async (teamId: string, id: string, answer: BriefAnswer) =>
  parseBrief(await request(teamId, { kind: 'briefAnswer', id, answer }))

export const replyToNotice = async (teamId: string, id: string, revision: string, text: string) =>
  parseBrief(await request(teamId, { kind: 'noticeReply', id, revision, text }))

export const confirmNoticeReply = async (
  teamId: string,
  id: string,
  token: string,
  accept: boolean,
) => parseBrief(await request(teamId, { kind: 'confirmNoticeReply', id, token, accept }))

export const undoBriefRule = async (teamId: string, id: string) =>
  parseBrief(await request(teamId, { kind: 'undoBriefRule', id }))

export const saveBriefPreferences = async (
  teamId: string,
  preferences: Partial<BriefPreferences>,
) => parseBrief(await request(teamId, { kind: 'preferences', preferences }))

export const updateMeetingAgenda = async (teamId: string, change: MeetingAgendaChange) =>
  parseMeetingAgenda(await request(teamId, { kind: 'meetingAgenda', ...change }))
