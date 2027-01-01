# Trocar a versão com o servidor no ar

Opcional e **desligado por padrão**: nada aqui roda sozinho nem muda a receita de `deploy/compose`.
Serve a quem usa Podman e não quer pausa ao atualizar o backend.

Um proxy local (Caddy, licença Apache 2.0) fica nas portas de sempre e entrega cada pedido a uma API
que responda `200` em `/health/ready`. A versão nova sobe ao lado da atual; só depois de pronta a
atual recebe o aviso de saída e termina o que está fazendo.

```mermaid
flowchart LR
  tunel[Túnel] --> proxy[Proxy local :3000]
  proxy --> a[API atual :3001]
  proxy --> b[API nova :3002]
```

## O que precisa

- Redis ligado (`ATLAS_REDIS_ENABLED=true`). Sem ele, duas APIs não se enxergam.
- As APIs e o proxy na mesma rede de contêiner, cada API com a própria porta e sem porta publicada.
- Memória para uma API a mais durante a troca.
- `CLIENT_IP_SOURCE` diferente de `socket`: atrás do proxy, a conexão vem sempre dele.

## Configuração

Copie só o que muda para `troca.json`, ao lado do comando (ou aponte `TROCA_CONFIG`):

| Campo                                | Padrão                    | Para quê                                                               |
| :----------------------------------- | :------------------------ | :--------------------------------------------------------------------- |
| `api`                                | `mexerica-api`            | começo do nome das APIs e valor da etiqueta `org.mexerica.troca`       |
| `proxy`                              | `mexerica-proxy`          | nome do contêiner do proxy                                             |
| `portas`                             | `[3001, 3002]`            | uma por API, com uma livre para a troca; ponha mais para ter mais APIs |
| `portaPublica`                       | `3000`                    | onde o proxy atende                                                    |
| `portasGestao`, `portaPublicaGestao` | `[]`, `3010`              | o mesmo para a entrada privada da Gestão                               |
| `saidaSegundos`                      | `90`                      | quanto a API que sai espera os turnos; o resto passa para a outra      |
| `prontaSegundos`                     | `180`                     | quanto a nova tem para ficar pronta                                    |
| `observaSegundos`                    | `10`                      | quanto a nova é observada depois da troca                              |
| `memoriaLivreMb`                     | `3584`                    | mínimo livre para começar                                              |
| `estado`                             | `/var/lib/mexerica-troca` | trava e versão anterior                                                |
| `opcoesPodman`                       | `[]`                      | opções logo depois de `podman`, como `["--root", "/pasta"]`            |

## Ligar (há uma última pausa)

1. `trocar.py proxy > Caddyfile`.
2. Pare a API atual. Suba-a de novo com `PORT=3001`, um `HOSTNAME` só dela e as etiquetas
   `org.mexerica.troca=<api>` e `org.mexerica.troca.porta=3001`.
3. Suba o Caddy na mesma rede, com esse arquivo em `/etc/caddy/Caddyfile`.
4. `trocar.py estado` mostra a API como `pronta`.

O túnel não muda: ele continua falando com a porta 3000.

## Usar

```sh
trocar.py estado
trocar.py trocar <imagem já baixada>
trocar.py voltar
trocar.py copias 4
trocar.py direto
```

- A nova não ficou pronta: ela é retirada, e a atual nem recebe o aviso.
- A nova caiu depois da troca: a anterior volta sozinha.
- A API que saiu fica parada até a troca seguinte, para conferência.
- O comando foi interrompido no meio: ficam duas versões no ar, atendendo. `trocar` com a nova termina; `trocar`
  com a anterior desfaz.

## Mais de uma API

`trocar.py copias 4` sobe APIs iguais, uma de cada vez, e `trocar.py copias 1` volta a uma. Não há
pausa. Ponha em `portas` uma porta por API e mais uma, a livre da troca: para 4 APIs, 5 portas. O
Caddyfile e o proxy já precisam conhecer todas elas.

- `trocar` e `voltar` passam por todas, uma por vez, e só uma a mais fica no ar.
- Os pedidos se revezam entre elas. Mandar cada um a quem tem menos conexões abertas encheria a API que
  acabou de subir, porque as telas abertas ficam onde estavam.
- Dê também um limite de memória ao proxy.
- Se a memória não der para mais uma, o comando recusa antes de mexer em qualquer coisa.
- Crie a API com `--memory`: as cópias repetem o comando dela, com o mesmo limite.

## Desligar

`trocar.py direto` para o proxy e sobe uma API igual na porta 3000. Quem usa sente uma pausa: o tempo
de a API subir. Os turnos em andamento terminam na API de antes ou passam para a nova. Se a nova não
ficar pronta, o proxy volta sozinho.

Se só o proxy falhou, `podman start <proxy>` resolve em segundos, sem trocar nada.

Para ligar de novo, siga "Ligar".

## Ensaiar

`sh ensaio.sh` usa Podman e APIs de mentira. Troca, volta, tenta uma versão que não sobe e uma que
cai depois de pronta, interrompe a troca em três momentos, com pedidos correndo, e falha se algum pedido
for recusado. No fim, tira o proxy.
