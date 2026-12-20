// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { anthropicChatRetirement } from '../../../shared/mexerica/anthropic-retirement.ts'

export function isRetiredAnthropicChat(model: string, now: string): boolean {
  return anthropicChatRetirement(model, now)?.retired === true
}
