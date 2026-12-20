# STUN para a tela ao vivo

A tela de um computador pode chegar ao app por WebRTC, direto do computador para quem olha. Para isso os dois aparelhos precisam descobrir o endereço pelo qual a internet os vê. Quem responde isso é um servidor STUN, leve: ele não recebe o vídeo, só responde "você aparece como tal endereço".

Esta receita sobe um STUN nosso, ao lado do backend. Não use STUN público de terceiros.

Sem ponte (TURN): quando a rede de um dos lados bloqueia a ligação direta (comum em rede de empresa e em 4G), a tela segue pelo caminho de sempre, pelo WebSocket. Nada quebra.

## Ligar

1. Abra a porta **3478/UDP** no firewall do servidor e no do provedor. O túnel da Cloudflare só leva HTTP; o STUN precisa da porta aberta no endereço público da máquina.
2. Crie um nome de DNS apontando para o endereço público do servidor, **sem** o proxy da Cloudflare (nuvem cinza), por exemplo `stun.example.com`.
3. No `.env`, acrescente:

   ```sh
   WEBRTC_STUN_URLS=stun:stun.example.com:3478   # troque pelo seu nome
   ```

4. Suba com o arquivo desta pasta por último na lista:

   ```sh
   cd deploy/compose
   docker compose -f docker-compose.yml -f docker-compose.override.yml \
     -f ../mexerica/stun.compose.yml up -d
   ```

## Conferir

De outra máquina, fora da rede do servidor:

```sh
# Pacote stuntman-client (Debian/Ubuntu); responde com o seu endereço visto de fora.
stunclient stun.example.com 3478
```

"Binding test: success" mostra que o STUN responde.

## Medir

Cada tela que pediu WebRTC deixa uma linha no log do backend quando fecha, sem pessoa, equipe nem endereço:

- `"outcome":"live"`: a tela chegou por WebRTC.
- `"outcome":"fallback"`: o WebRTC foi oferecido mas a imagem não chegou; ficou no caminho de sempre. É o número que diz se vale ter a ponte (TURN).
- `"outcome":"unsupported"` com `reason`: não chegou a ser oferecido (`no_servers` sem STUN, `computer` computador sem suporte, `invitee` convidado, `browser_view` aba de navegador).

Contagem do dia:

```sh
docker compose logs --since 24h backend | grep desktop_webrtc_outcome \
  | grep -o '"outcome":"[a-z]*"' | sort | uniq -c
```

## Desligar

Tire `WEBRTC_STUN_URLS` do `.env` e suba de novo sem `stun.compose.yml`. Todas as telas voltam ao caminho de sempre.
