import { generateDeviceKey } from '../../../../desktop/electron/vault/crypto.ts'
import { appProofResponder } from '../../../../desktop/electron/mexerica/mcp-login/app-proof.ts'

const device = generateDeviceKey()
const responder = appProofResponder()

process.on('message', async ({ packet, context, confirm }) => {
  const accepted = await responder.answer(packet, {
    current: () => context,
    confirmedKey: device.publicKey,
    unlock: () => Promise.resolve(device.privateKey),
    confirmInMain: () => Promise.resolve(confirm === true),
    signal: new AbortController().signal,
    send: (_id, proof) => {
      process.send({ pid: process.pid, proof })
      return Promise.resolve()
    },
  })
  if (!accepted) process.send({ pid: process.pid })
})
process.send({ pid: process.pid, key: device.publicKey.toString('base64') })
