import { sambaPlan } from '../../src/mexerica/motion/samba'

export function sambaConversation() {
  const proposal = (line: string, textos?: Record<string, string>) =>
    [line, '', '```mexerica-producao', JSON.stringify({ estilo: 'samba', textos }), '```'].join(
      '\n',
    )
  const help = 'Para testar, envie “Final: A sua empresa, o seu ritmo.” ou “Cena 5: Combinado!”.'
  const answer = proposal(
    'O telefone toca. O pedido é de 300 camisetas para hoje. A lata abre e o som da oficina entra na batida.\n\nNo Estúdio, escolha “Aplicar roteiro”. Se o projeto não estiver incluído, abra SAMBA-Motion.zip em “Projeto”. ' +
      help,
  )

  return {
    first:
      'Crie um lançamento de 30 segundos do energético SAMBA para quem toca o próprio negócio. Quero mostrar o foco durante o dia.',
    answer,
    reply(text: string) {
      if (/^\/(samba|demo samba)$/iu.test(text.trim())) return answer
      const line = text.trim().split('\n').at(-1)?.trim() ?? ''
      const edit =
        /^(?:\/editar +)?(?:final|assinatura|cena +(\d{1,2}))\s*:\s*([^`]{1,50})$/iu.exec(line)
      const scene = sambaPlan().cenas[Number(edit?.[1] ?? 21) - 1]

      if (!scene || !edit) return help

      return proposal('Mudei só o texto da cena ' + (edit[1] ?? 21) + '. A voz continua igual.', {
        [scene.id]: edit[2].trim(),
      })
    },
  }
}
