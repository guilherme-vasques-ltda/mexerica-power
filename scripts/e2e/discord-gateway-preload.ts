const port = process.env.E2E_DISCORD_GATEWAY_PORT

if (!port || !/^\d+$/.test(port)) throw new Error('Missing Discord fixture port')

globalThis.WebSocket = new Proxy(globalThis.WebSocket, {
  construct(target, args: ConstructorParameters<typeof WebSocket>, newTarget: typeof WebSocket) {
    if (String(args[0]) === 'wss://e2e-gateway.discord.gg/gateway?v=10&encoding=json') {
      args[0] = `ws://127.0.0.1:${port}/gateway?v=10&encoding=json`
    }

    return Reflect.construct(target, args, newTarget) as WebSocket
  },
})

export {}
