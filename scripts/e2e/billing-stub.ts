import { createServer } from 'node:http'

export const billingStub = { unexpected: 0 }

export async function startBillingStub() {
  const server = createServer((request, response) => {
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    const base = /^\/teams\/[a-f0-9]{24}\/(subscription|tool-credits)$/
    const resource = request.method === 'GET' && base.exec(request.url ?? '')?.[1]

    if (resource === 'subscription') return send(200, { plan: null, invoices: [] })
    if (resource === 'tool-credits')
      return send(200, { balanceCredits: 0, balanceLabel: '0 credits', currency: 'USD' })

    billingStub.unexpected++
    send(404, { error: 'unexpected_billing_request' })
  })

  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))
  server.unref()
  const { port } = server.address() as { port: number }

  return { MEXERICA_BILLING_URL: `http://127.0.0.1:${String(port)}` }
}
