// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which mark each card shows. Where and under which license each file came from is in ORIGEM.md
// beside this file; a provider without a public mark shows its initial.

import { CONNECT_AI_PROVIDERS } from '../catalog'
import { PENDING_PI_PROVIDERS } from '../piCatalog'

import concentrate from './concentrate.svg?url'
import experiential from './experiential.svg?url'
import huggingface from './huggingface.svg?url'
import impossibl from './impossibl.png?url'
import anthropic from './lobe/anthropic.svg?url'
import azure from './lobe/azure-color.svg?url'
import baseten from './lobe/baseten.svg?url'
import bedrock from './lobe/bedrock-color.svg?url'
import cerebras from './lobe/cerebras-color.svg?url'
import cloudflare from './lobe/cloudflare-color.svg?url'
import codex from './lobe/codex-color.svg?url'
import deepseek from './lobe/deepseek-color.svg?url'
import fireworks from './lobe/fireworks-color.svg?url'
import gemini from './lobe/gemini-color.svg?url'
import copilot from './lobe/githubcopilot.svg?url'
import groq from './lobe/groq.svg?url'
import ling from './lobe/ling-color.svg?url'
import meta from './lobe/meta-color.svg?url'
import minimax from './lobe/minimax-color.svg?url'
import mistral from './lobe/mistral-color.svg?url'
import moonshot from './lobe/moonshot.svg?url'
import nvidia from './lobe/nvidia-color.svg?url'
import openai from './lobe/openai.svg?url'
import opencode from './lobe/opencode.svg?url'
import qwen from './lobe/qwen-color.svg?url'
import together from './lobe/together-color.svg?url'
import typesafe from './lobe/typesafeai.svg?url'
import vertex from './lobe/vertexai-color.svg?url'
import workersai from './lobe/workersai-color.svg?url'
import xai from './lobe/xai.svg?url'
import zai from './lobe/zai.svg?url'
import maritaca from './maritaca.svg?url'
import verboo from './verboo.png?url'
import vercel from './vercel.svg?url'
import xiaomi from './xiaomi.svg?url'

import type { CardId } from '../connectAiDraft'

export type LogoId = CardId | (typeof PENDING_PI_PROVIDERS)[number][0]

export const assets: Partial<Record<LogoId, string>> = {
  'amazon-bedrock': bedrock,
  anthropic,
  'ant-ling': ling,
  azure,
  baseten,
  cerebras,
  'cloudflare-ai-gateway': cloudflare,
  'cloudflare-workers-ai': workersai,
  concentrate,
  deepseek,
  'experiential-labs': experiential,
  fireworks,
  'github-copilot': copilot,
  glm: zai,
  google: gemini,
  'google-vertex': vertex,
  groq,
  huggingface,
  impossibl,
  maritaca,
  meta,
  minimax,
  'minimax-cn': minimax,
  mistral,
  'moonshotai-cn': moonshot,
  nvidia,
  openai,
  'openai-codex': codex,
  opencode,
  'opencode-go': opencode,
  'qwen-token-plan': qwen,
  'qwen-token-plan-cn': qwen,
  together,
  typesafe,
  verboo,
  'vercel-ai-gateway': vercel,
  xai,
  xiaomi,
  'xiaomi-token-plan-ams': xiaomi,
  'xiaomi-token-plan-cn': xiaomi,
  'xiaomi-token-plan-sgp': xiaomi,
  zai,
  'zai-coding-cn': zai,
}

export const kimi = (id: LogoId) => id === 'kimi' || id === 'kimi-coding' || id === 'moonshotai-cn'

/** Whether a card has a mark of its own, rather than its initial. */
export const hasProviderMark = (id: LogoId) => id === 'openrouter' || kimi(id) || id in assets

const byName = new Map<string, LogoId>([
  ...[...CONNECT_AI_PROVIDERS, ...PENDING_PI_PROVIDERS.map(([id, name]) => ({ id, name }))].flatMap(
    ({ id, name }) => [[id, id] as const, [name.toLowerCase(), id] as const],
  ),
  ['bedrock', 'amazon-bedrock'],
  ['cloudflare', 'cloudflare-workers-ai'],
  ['gemini', 'google'],
  ['meta-llama', 'meta'],
  ['mistralai', 'mistral'],
  ['moonshotai', 'kimi'],
  ['qwen', 'qwen-token-plan'],
  ['x-ai', 'xai'],
  ['z.ai', 'zai'],
  ['z-ai', 'zai'],
])

/** The card a provider's id or name in a model list stands for, when that card has a mark. */
export function providerMarkFor(provider: string): LogoId | undefined {
  const id = byName.get(provider.trim().toLowerCase())

  return id && hasProviderMark(id) ? id : undefined
}
