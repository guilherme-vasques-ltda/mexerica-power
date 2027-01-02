// The private socket accepts one bounded request per connection, no session state.
import { createServer } from 'node:net'

import { execute, parseRequest, verifyImage } from './runner.mjs'

export function broker(image, invoke) {
  let active = 0
  const server = createServer((socket) => {
    const cancel = new AbortController()
    const fail = () => socket.destroy()
    const reply = (answer) => {
      if (!socket.destroyed) socket.end(JSON.stringify(answer))
    }

    socket.on('error', fail)
    socket.on('close', () => cancel.abort())
    socket.setTimeout(1500, fail)
    let started = false
    let input = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      if (started) return fail()
      input += chunk
      if (input.length > 66_000) return fail()
      if (!input.includes('\n')) return
      started = true
      socket.setTimeout(25_000)
      let request

      try {
        request = parseRequest(input)
      } catch {
        return fail()
      }
      if (!request || active >= 2) return fail()
      active++
      const task =
        request.action === 'probe'
          ? verifyImage(image, invoke).then(() => ({ status: 'ready' }))
          : execute(image, request, cancel.signal, invoke)

      void task
        .then(reply, (error) => {
          fail()
          // Mandatory cleanup failed. Restart under systemd and reap before accepting new work.
          if (request.action === 'run') server.emit('error', error)
        })
        .finally(() => {
          active--
        })
    })
  })

  server.maxConnections = 8
  return server
}
