// Pi's own providers that take one API key at one address, with the variables Pi reads the key from
// (pi-ai 1.11: `env-api-keys.js` and `providers/`). Those that need more than a key, such as a
// cloud project or a region, are left out.

export const PI_PROVIDERS: Record<string, { base: string; env: string[] }> = {
  anthropic: { base: 'https://api.anthropic.com', env: ['ANTHROPIC_API_KEY'] },
  openai: { base: 'https://api.openai.com/v1', env: ['OPENAI_API_KEY'] },
  google: { base: 'https://generativelanguage.googleapis.com/v1beta', env: ['GEMINI_API_KEY'] },
  openrouter: { base: 'https://openrouter.ai/api/v1', env: ['OPENROUTER_API_KEY'] },
  deepseek: { base: 'https://api.deepseek.com', env: ['DEEPSEEK_API_KEY'] },
  groq: { base: 'https://api.groq.com/openai/v1', env: ['GROQ_API_KEY'] },
  xai: { base: 'https://api.x.ai/v1', env: ['XAI_API_KEY'] },
  mistral: { base: 'https://api.mistral.ai', env: ['MISTRAL_API_KEY'] },
  cerebras: { base: 'https://api.cerebras.ai/v1', env: ['CEREBRAS_API_KEY'] },
  together: { base: 'https://api.together.ai/v1', env: ['TOGETHER_API_KEY'] },
  nvidia: { base: 'https://integrate.api.nvidia.com/v1', env: ['NVIDIA_API_KEY'] },
  huggingface: { base: 'https://router.huggingface.co/v1', env: ['HF_TOKEN'] },
  moonshotai: { base: 'https://api.moonshot.ai/v1', env: ['MOONSHOT_API_KEY'] },
  'kimi-coding': { base: 'https://api.kimi.com/coding/v1', env: ['KIMI_API_KEY'] },
  minimax: { base: 'https://api.minimax.io/anthropic', env: ['MINIMAX_API_KEY'] },
  zai: { base: 'https://api.z.ai/api/coding/paas/v4', env: ['ZAI_API_KEY'] },
}
