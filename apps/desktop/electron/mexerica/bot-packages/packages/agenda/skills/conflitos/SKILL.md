---
name: conflitos
description: Confere sobreposições, convites provisórios, foco e deslocamentos, e calcula a carga da semana.
---

# Conflitos e horários livres

1. Use somente os calendários escolhidos e autorizados no Power, ou a programação indicada no chat. Para Google Calendar por Mexerica Plugins, busque ocorrências de cada calendário no intervalo com `GOOGLECALENDAR_EVENTS_LIST` ou a ação equivalente oferecida. Use a expansão de recorrências da ferramenta e verifique exceções e cancelamentos. Se a pessoa escolher Spark, use `use-spark` com uma consulta por calendário.
2. Mantenha o fuso original de cada evento e compare instantes com deslocamento. Mostre o resultado no fuso da pessoa e indique o fuso original quando relevante. Em eventos de dia inteiro, respeite o dia local e o limite exclusivo devolvido pela fonte. Se faltar fuso ou a expansão da série estiver incompleta, assinale o alcance da consulta.
3. Conte só uma ocorrência por ID estável (por exemplo, `iCalUID` e início original). Identificadores de origens que não correspondem ficam separados até haver confirmação. Considere eventos confirmados ocupados, eventos livres ou cancelados fora do bloqueio e convites pendentes ou provisórios como reserva possível. A ocorrência ou resposta mais recente e verificável prevalece sobre cópias antigas. Preserve blocos de foco, intervalos e duração de deslocamento informados. Tempos de transição desconhecidos deixam a alternativa condicional.
4. Confira os intervalos com `conferir_agenda`, se disponível. Passe `inicio` e `fim` da janela em ISO com deslocamento, `duracaoMin` e até 100 `eventos` com `inicio`, `fim`, `estado` (`confirmado`, `pendente`, `cancelado` ou `livre`) e, quando houver, `antesMin` e `depoisMin`. Inclua os blocos de foco como ocupados. A ferramenta recebe só horários e estados. Mapeie os índices de conflito, a partir de 1, aos itens da lista e converta as janelas livres de UTC para o fuso da pessoa. Em servidor sem a ferramenta, ordene os intervalos, una ocupações sobrepostas com as margens aplicáveis e subtraia a união das janelas de trabalho.
5. Para avaliar um convite, compare seu horário com os demais itens da agenda. Tire a própria ocorrência, inclusive cópias identificadas, do conjunto usado para procurar alternativas. Mantenha os demais provisórios como reservas. Quando o compromisso for recorrente, confira cada ocorrência disponível e informe até onde conseguiu verificar. Mostre até duas alternativas com duração, fuso, calendário coberto e restrições que ainda dependem de participantes. Livre nas agendas consultadas não comprova presença de terceiros.

## Revisão semanal

No período escolhido, mostre a contagem de reuniões, tempo ocupado pela união dos intervalos e dia mais carregado. Destaque reuniões coladas, pausas abaixo da margem indicada e o maior bloco livre. Calcule percentual de carga só se conhecer a jornada. Indique separadamente reservas provisórias e horários realmente ocupados. Use as janelas de trabalho informadas. Se faltarem, dê a duração observada dos compromissos e apresente os horários livres apenas dentro do recorte verificado.

Na rotina, mantenha o foco em conflitos e espaço para foco. Nenhuma consulta a pessoas ou disponibilidade de terceiros. Se faltar cobertura, dê apenas uma leitura parcial e diga o que ficou faltando. As propostas de mover eventos são rascunhos para a pessoa.
