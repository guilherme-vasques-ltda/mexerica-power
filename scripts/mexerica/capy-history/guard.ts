// Runs before the product code loads: no test key, no real database, no live provider.
delete process.env.CAPY_TEST_API_KEY
if (!process.env.MONGODB_URI) process.env.MONGODB_URI = 'mongodb://127.0.0.1:9/unused'

const originalFetch = globalThis.fetch

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)

  if (url.includes('api.capy.ai') || url.includes('api.devin.ai'))
    throw new Error('refusing a live provider call')

  return originalFetch(input, init)
}) as typeof fetch
