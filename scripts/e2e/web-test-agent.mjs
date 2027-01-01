// What the scripted agent of web-test.ts says: written a word at a time, as a model does, about an
// invented bakery.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

const REPLY = `Olhei os pedidos de hoje da padaria. O resumo:

- **12 pedidos** confirmados para retirada até as 11h
- **3 entregas** no centro, todas pagas
- **1 pendência:** o bolo da Ana ainda está sem horário

Sugiro ligar para a Ana antes das 10h. Posso também deixar pronta a lista de compras de amanhã.`
/** Pictures of other sites in every way a message can carry them (web-test-outside.ts). */
const OUTSIDE = `Achei estas fotos:

![Bolo](https://markdown.outside.test/cake.png)

<img src="https://html.outside.test/cake.png" alt="Torta">

<picture><source srcset="https://srcset.outside.test/cake.png"><img alt="Pudim"></picture>

<video src="https://video.outside.test/cake.mp4" poster="https://poster.outside.test/cake.png"></video>

<audio src="https://audio.outside.test/cake.mp3"></audio>

<div style="background-image:url(https://css.outside.test/cake.png)">fundo</div>

![Da nossa API](https://api.mexerica.app/redirect.png)

[foto do bolo](https://link.outside.test/cake.png)

Fim das fotos.`
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const call = {
  title: 'mcp__padaria__enviar_lista',
  kind: 'other',
  rawInput: { description: 'Enviar a lista de compras ao fornecedor', itens: 14 },
  announce: true,
}

const released = async (file) => {
  while (!existsSync(file)) await wait(100)
}

export const bakery = (text) => /padaria|fornecedor/iu.test(text)

export async function answerBakery({ send, sessionId, text, ask }) {
  // A question asked across a deploy of the API: the answer stops halfway until the test lets it go.
  const swap = [...text.matchAll(/na troca (\d+)/gu)].at(-1)?.[1]
  const say = async (words) => {
    for (const [index, piece] of words.match(/\S+\s*/gu).entries()) {
      if (swap && index === 12)
        await released(join(dirname(process.env.E2E_ACP_LOG), `swap-${swap}`))
      send({
        method: 'session/update',
        params: {
          sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: piece } },
        },
      })
      await wait(90)
    }
  }

  // A conversation carries its earlier messages; the last thing asked decides.
  if (text.toLowerCase().lastIndexOf('fornecedor') > text.toLowerCase().lastIndexOf('padaria')) {
    const answer = await ask(call)

    await say(
      answer === 'allow'
        ? 'Pronto. A lista com 14 itens foi enviada ao fornecedor.'
        : 'Tudo bem, não enviei nada. A lista continua aqui se você quiser revisar.',
    )
  } else await say(text.includes('fotos de fora') ? OUTSIDE : REPLY)

  return { stopReason: 'end_turn' }
}
