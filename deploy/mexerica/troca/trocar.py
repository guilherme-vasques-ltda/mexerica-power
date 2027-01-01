#!/usr/bin/env python3
"""Troca a versao do servidor com ele no ar, atras do proxy local (LEIA-ME.md).

  trocar.py estado | proxy | trocar <imagem> | voltar | copias <quantas> | direto

A API nova sobe ao lado da atual, numa porta livre. So depois de pronta a atual recebe o aviso
de saida. Se a nova falhar em qualquer ponto, a atual continua ou volta sozinha.
"""

import fcntl
import json
import os
import subprocess
import sys
import time
from pathlib import Path

AQUI = Path(__file__).parent
TRAVA_DE_ESPERA = "/run/mexerica-computer-wait-open"
PADRAO = {
    "api": "mexerica-api",
    "proxy": "mexerica-proxy",
    "portas": [3001, 3002],
    "portaPublica": 3000,
    # Uma porta por API para a entrada privada da Gestao, na mesma ordem. Vazio: sem Gestao.
    "portasGestao": [],
    "portaPublicaGestao": 3010,
    "saidaSegundos": 90,
    "prontaSegundos": 180,
    "observaSegundos": 10,
    "memoriaLivreMb": 3584,
    "estado": "/var/lib/mexerica-troca",
    # Opcoes que vem logo depois de `podman`, como a pasta de quem guarda os conteineres em outro lugar.
    "opcoesPodman": [],
}


class Recusa(Exception):
    pass


def exige(ok, motivo):
    if not ok:
        raise Recusa(motivo)


def diz(texto):
    print(time.strftime("%H:%M:%S"), texto, flush=True)


opcoes_podman = []


def podman(*args, ok=True, segundos=60):
    r = subprocess.run(["podman", *opcoes_podman, *map(str, args)], capture_output=True, text=True, timeout=segundos)
    # O comando de criacao pode levar segredo: o erro diz so qual acao falhou.
    exige(r.returncode == 0 or not ok, f"podman {args[0]} falhou")
    return r


def le_config():
    arquivo = Path(os.environ.get("TROCA_CONFIG", AQUI / "troca.json"))
    dito = json.loads(arquivo.read_text()) if arquivo.is_file() else {}
    exige(dito.keys() <= PADRAO.keys(), "troca.json tem campo desconhecido")
    cfg = PADRAO | dito
    exige(len(cfg["portas"]) >= 2, "sao precisas ao menos duas portas")
    exige(not cfg["portasGestao"] or len(cfg["portasGestao"]) == len(cfg["portas"]),
          "portasGestao precisa de uma porta por API")
    opcoes_podman[:] = cfg["opcoesPodman"]
    return cfg


def caddyfile(cfg):
    def entrada(publica, portas, saude):
        # Os cabecalhos de quem chama chegam a API como vieram: os limites por IP dependem deles.
        return f"""http://:{publica} {{
  bind 127.0.0.1
  reverse_proxy {' '.join(f'127.0.0.1:{p}' for p in portas)} {{
    lb_policy round_robin
    lb_try_duration 10s
    lb_try_interval 100ms
{saude}    flush_interval -1
    header_up X-Forwarded-For {{http.request.header.X-Forwarded-For}}
    header_up X-Forwarded-Proto {{http.request.header.X-Forwarded-Proto}}
    header_up X-Forwarded-Host {{http.request.header.X-Forwarded-Host}}
  }}
}}
"""
    pronta = """    health_uri /health/ready
    health_interval 1s
    health_timeout 2s
"""
    texto = "{\n  admin off\n  auto_https off\n}\n" + entrada(cfg["portaPublica"], cfg["portas"], pronta)
    if cfg["portasGestao"]:
        # A Gestao nao tem pagina de saude: a conexao recusada passa para a outra API.
        texto += entrada(cfg["portaPublicaGestao"], cfg["portasGestao"], "")
    return texto


def apis(cfg):
    """As APIs desta pilha, da mais antiga para a mais nova."""
    r = podman("ps", "--all", "--format", "json", "--filter", "label=org.mexerica.troca=" + cfg["api"])
    nomes = [c["Id"] for c in json.loads(r.stdout or "[]")]
    if not nomes:
        return []
    linhas = json.loads(podman("inspect", "--type", "container", *nomes).stdout)
    return sorted(linhas, key=lambda c: c["Created"])


def ligada(c):
    return c["State"]["Running"]


def porta(c):
    return int(c["Config"]["Labels"]["org.mexerica.troca.porta"])


def nome(c):
    return c["Name"].lstrip("/")


def pronta(cfg, p):
    """Pergunta de dentro da rede do proxy, que e quem vai mandar gente para la."""
    return podman("exec", cfg["proxy"], "wget", "-q", "-T", "3", "-O", "/dev/null",
                  f"http://127.0.0.1:{p}/health/ready", ok=False).returncode == 0


def espera(condicao, segundos):
    fim = time.monotonic() + segundos
    while time.monotonic() < fim:
        if condicao():
            return True
        time.sleep(0.5)
    return False


def comando_da_nova(cfg, modelo, imagem, p, quando):
    """O mesmo comando que criou a API atual, com outra imagem, porta e nome."""
    antigo = list(modelo["Config"]["CreateCommand"])
    acao = next((i for i, x in enumerate(antigo) if i and x in ("run", "create")), None)
    exige(acao, "nao sei repetir a criacao desta API")
    antigo = antigo[acao - 1:]
    da_imagem = {modelo["Config"].get("Image"), modelo.get("ImageName"), modelo["Image"],
                 "sha256:" + modelo["Image"].removeprefix("sha256:")}
    completo = modelo.get("ImageName") or ""
    lugares = [i for i, x in enumerate(antigo)
               if i > 1 and (x in da_imagem or (":" in x and completo.endswith("/" + x)))]
    exige(len(lugares) == 1, "nao achei a imagem no comando da API atual")
    opcoes, final, pula = [], antigo[lugares[0] + 1:], False
    exige(not any(x in ("-p", "--publish") or x.startswith(("-p=", "--publish=")) for x in antigo[2:lugares[0]]),
          "a API nao pode publicar porta: quem recebe gente e o proxy")
    meus = ("PORT=", "HOSTNAME=", "MEXERICA_GESTAO_PORT=", "TERMINATION_GRACE_SECONDS=")
    trecho = antigo[2:lugares[0]]
    for i, x in enumerate(trecho):
        seguinte = trecho[i + 1] if i + 1 < len(trecho) else ""
        if pula:
            pula = False
        elif x in ("-d", "--detach") or x.startswith(("--name=", "--hostname=")):
            pass
        elif x in ("--name", "--hostname") or (x in ("-e", "--env") and seguinte.startswith(meus)) or (
                x == "--label" and seguinte.startswith("org.mexerica.troca")):
            pula = True
        else:
            opcoes.append(x)
    novo = f"{cfg['api']}-{quando}"
    # Nome proprio: com o mesmo nome, uma API tomaria como suas as conversas da outra.
    env = {"PORT": p, "HOSTNAME": novo, "TERMINATION_GRACE_SECONDS": cfg["saidaSegundos"]}
    if cfg["portasGestao"]:
        gestao = dict(zip(cfg["portas"], cfg["portasGestao"])) | {cfg["portaPublica"]: cfg["portaPublicaGestao"]}
        env["MEXERICA_GESTAO_PORT"] = gestao[p]
    return novo, ["create", *opcoes, "--name", novo,
                  "--label", "org.mexerica.troca=" + cfg["api"], "--label", f"org.mexerica.troca.porta={p}",
                  *(x for k, v in env.items() for x in ("-e", f"{k}={v}")), imagem, *final]


def memoria_livre_mb():
    for linha in Path("/proc/meminfo").read_text().splitlines():
        if linha.startswith("MemAvailable:"):
            return int(linha.split()[1]) // 1024
    return 0


def copia_trava_de_espera(velha, nova):
    aberta = podman("exec", velha, "test", "-d", TRAVA_DE_ESPERA, ok=False).returncode == 0
    if aberta:
        podman("exec", "--user", "0", nova, "mkdir", "-m", "755", TRAVA_DE_ESPERA, ok=False)


def sobe(cfg, modelo, imagem):
    """Sobe mais uma API e so volta com ela pronta; se falhar, retira e nada muda."""
    livres = [p for p in cfg["portas"] if p not in {porta(c) for c in apis(cfg) if ligada(c)}]
    exige(livres, "nenhuma porta livre para a API nova")
    exige(memoria_livre_mb() >= cfg["memoriaLivreMb"], "memoria livre insuficiente para mais uma API")
    p = livres[0]
    nova, comando = comando_da_nova(cfg, modelo, imagem, p, time.strftime("%Y%m%d-%H%M%S"))
    diz(f"subindo {nova} na porta {p}; {nome(modelo)} continua atendendo")
    podman(*comando)
    try:
        podman("start", nova)
        copia_trava_de_espera(nome(modelo), nova)
        exige(espera(lambda: pronta(cfg, p), cfg["prontaSegundos"]), "a API nova nao ficou pronta a tempo")
        # O proxy confere a saude a cada segundo; a nova precisa continuar pronta antes da saida da atual.
        for _ in range(4):
            time.sleep(1)
            exige(pronta(cfg, p), "a API nova caiu logo depois de ficar pronta")
    except BaseException:
        podman("rm", "--force", "--time", "5", nova, ok=False)
        diz("a nova foi retirada; nada mudou para quem usa")
        raise
    return nova, p


def para(cfg, c):
    podman("stop", "--time", cfg["saidaSegundos"] + 5, nome(c), segundos=cfg["saidaSegundos"] + 60)


def retira(cfg, c):
    """Uma troca interrompida deixa a API antiga saindo: ela termina o que faz antes de ser retirada."""
    def saindo():
        return json.loads(podman("inspect", "--type", "container", c["Id"]).stdout)[0]["State"]["Status"] == "stopping"
    if saindo():
        diz(f"{nome(c)} ainda esta saindo de uma troca interrompida; espero")
        espera(lambda: not saindo(), cfg["saidaSegundos"] + 15)
    podman("rm", "--force", "--time", "5", nome(c))


def substitui(cfg, velha, imagem):
    nova, p = sobe(cfg, velha, imagem)
    diz(f"{nova} pronta; {nome(velha)} recebe o aviso de saida")
    try:
        para(cfg, velha)
        fim = time.monotonic() + cfg["observaSegundos"]
        while time.monotonic() < fim:
            exige(pronta(cfg, p), "a API nova falhou depois da troca")
            time.sleep(1)
    except BaseException:
        podman("start", nome(velha), ok=False)
        if espera(lambda: pronta(cfg, porta(velha)), cfg["prontaSegundos"]):
            podman("rm", "--force", "--time", cfg["saidaSegundos"] + 5, nova, ok=False,
                   segundos=cfg["saidaSegundos"] + 60)
            diz(f"{nome(velha)} voltou a atender; a nova foi retirada")
        else:
            diz("ATENCAO: a anterior nao voltou a ficar pronta; as duas ficaram como estao")
        raise
    return nova


def trocar(cfg, imagem):
    exige(podman("image", "exists", imagem, ok=False).returncode == 0, "imagem ausente neste servidor")
    todas = apis(cfg)
    atuais = [c for c in todas if ligada(c)]
    exige(atuais, "nenhuma API ligada")
    exige(espera(lambda: all(pronta(cfg, porta(c)) for c in atuais), 30), "ha API ligada que nao esta pronta")
    alvo = podman("image", "inspect", "--format", "{{.Id}}", imagem).stdout.strip().removeprefix("sha256:")
    pendentes = [c for c in atuais if c["Image"].removeprefix("sha256:") != alvo]
    if not pendentes:
        diz("esta versao ja esta no ar")
        return
    interrompida = len(atuais) == len(cfg["portas"]) and len(pendentes) < len(atuais)
    exige(interrompida or len(atuais) < len(cfg["portas"]), "falta uma porta livre para a troca")
    # As paradas de trocas antigas saem agora; as desta ficam para conferencia.
    for c in todas:
        if not ligada(c):
            retira(cfg, c)
    if interrompida:
        # Parou com a nova ja no ar e a antiga ainda atendendo: uma sai e as outras seguem.
        sobra = pendentes.pop(0)
        diz(f"{nome(sobra)} sobrou de uma troca interrompida e recebe o aviso de saida")
        para(cfg, sobra)
    anterior = Path(cfg["estado"]) / "anterior"
    for c in pendentes:
        inicio = time.monotonic()
        nova = substitui(cfg, c, imagem)
        anterior.write_text(c["Image"].removeprefix("sha256:") + "\n")
        diz(f"troca feita em {time.monotonic() - inicio:.0f} s: {nova}")


def voltar(cfg):
    anterior = Path(cfg["estado"]) / "anterior"
    exige(anterior.is_file(), "nao ha versao anterior registrada")
    trocar(cfg, anterior.read_text().strip())


def copias(cfg, quantas):
    """Muda quantas APIs iguais atendem, uma de cada vez e sem pausa."""
    exige(1 <= quantas < len(cfg["portas"]), "use de 1 ate o numero de portas menos uma, a livre da troca")
    atuais = [c for c in apis(cfg) if ligada(c)]
    exige(atuais, "nenhuma API ligada")
    exige(all(pronta(cfg, porta(c)) for c in atuais), "ha API ligada que nao esta pronta")
    exige(len({c["Image"] for c in atuais}) == 1, "ha duas versoes no ar: termine a troca antes")
    for _ in range(quantas - len(atuais)):
        nova, _ = sobe(cfg, atuais[-1], atuais[-1]["Image"])
        diz(f"{nova} pronta e atendendo")
    for c in atuais[:max(0, len(atuais) - quantas)]:
        diz(f"{nome(c)} recebe o aviso de saida; as outras continuam atendendo")
        para(cfg, c)
        podman("rm", nome(c))
    diz(f"{quantas} no ar")


def direto(cfg):
    """Tira o proxy: uma API passa a atender na porta de sempre. Ha uma pausa enquanto ela sobe."""
    atuais = [c for c in apis(cfg) if ligada(c)]
    exige(atuais, "nenhuma API ligada")
    exige(memoria_livre_mb() >= cfg["memoriaLivreMb"], "memoria livre insuficiente para duas APIs")
    p, velha = cfg["portaPublica"], atuais[-1]
    exige(porta(velha) != p, "o caminho ja e direto")
    imagem_do_proxy = json.loads(podman("inspect", "--type", "container", cfg["proxy"]).stdout)[0]["ImageName"]
    nova, comando = comando_da_nova(cfg, velha, velha["Image"], p, time.strftime("%Y%m%d-%H%M%S"))
    podman(*comando)

    def atende():
        # O proxy esta parado: quem pergunta e um conteiner de passagem, na mesma rede.
        return podman("run", "--rm", "--network", "container:" + nova, imagem_do_proxy, "wget", "-q", "-T", "3",
                      "-O", "/dev/null", f"http://127.0.0.1:{p}/health/ready", ok=False).returncode == 0

    inicio = time.monotonic()
    diz(f"o proxy para; {nova} sobe na porta {p}")
    try:
        podman("stop", "--time", "1", cfg["proxy"])
        podman("start", nova)
        copia_trava_de_espera(nome(velha), nova)
        exige(espera(atende, cfg["prontaSegundos"]), "a API nova nao ficou pronta a tempo")
    except BaseException:
        podman("rm", "--force", "--time", "5", nova, ok=False)
        podman("start", cfg["proxy"], ok=False)
        diz("o proxy voltou; as APIs de antes seguem atendendo")
        raise
    diz(f"caminho direto depois de {time.monotonic() - inicio:.0f} s de pausa; as APIs de antes saem agora")
    for c in atuais:
        para(cfg, c)


def estado(cfg):
    for c in apis(cfg):
        if not ligada(c):
            situacao = "parada"
        elif porta(c) == cfg["portaPublica"]:
            situacao = "ligada, sem proxy"
        else:
            situacao = "pronta" if pronta(cfg, porta(c)) else "ligada, nao pronta"
        diz(f"{nome(c)} porta {porta(c)} imagem {c['Image'].removeprefix('sha256:')[:12]} {situacao}")


def main(args):
    cfg = le_config()
    if args == ["proxy"]:
        print(caddyfile(cfg), end="")
        return
    if args == ["estado"]:
        estado(cfg)
        return
    numero = len(args) == 2 and args[0] == "copias" and args[1].isdecimal()
    exige(numero or args in (["voltar"], ["direto"]) or (len(args) == 2 and args[0] == "trocar"), __doc__)
    pasta = Path(cfg["estado"])
    pasta.mkdir(mode=0o700, parents=True, exist_ok=True)
    with open(pasta / "trava", "w") as trava:
        def pega():
            try:
                fcntl.flock(trava, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                return False
            return True

        # Quem vigia as copias segura a trava por um instante a cada conferencia; outra troca, por minutos.
        exige(espera(pega, 5), "outra troca esta em andamento")
        acao = {"voltar": voltar, "direto": direto}.get(args[0])
        if acao:
            acao(cfg)
        elif numero:
            copias(cfg, int(args[1]))
        else:
            trocar(cfg, args[1])


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except Recusa as motivo:
        sys.exit(f"RECUSADO: {motivo}")
