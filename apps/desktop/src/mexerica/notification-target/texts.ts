// Original clean-room implementation for Mexerica (MEP-1572).
import { t } from '../../i18n/index.ts'

export const approvalGoneText = () => t('This approval was already answered or has expired.')
export const questionGoneText = () => t('This question was already answered or is no longer open.')
export const messageGoneInChatText = () =>
  t("We couldn't find that message anymore, so we opened the conversation.")
export const messageGoneInChannelText = () =>
  t("We couldn't find that message in the channel anymore.")
export const foreignTeamText = () =>
  t("This notification is from a team that isn't open in this account.")
