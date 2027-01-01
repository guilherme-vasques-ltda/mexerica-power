"""Observa HTML público sem autenticação. Mudança de texto exige conferência humana."""
import argparse
import difflib
import hashlib
import json
import re
import tempfile
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

FONTES = {
    "simples": "https://www8.receita.fazenda.gov.br/SimplesNacional/default.aspx",
    "pgfn": "https://www.gov.br/pgfn/pt-br/servicos/editais-de-notificacao/acordo-de-transacao-por-adesao-1",
    "agenda": "https://www.gov.br/receitafederal/pt-br/assuntos/agenda-tributaria",
    "reforma": "https://www.gov.br/fazenda/pt-br/assuntos/reforma-tributaria",
    "esocial": "https://www.gov.br/esocial/pt-br/documentacao-tecnica",
    "siscomex": "https://www.gov.br/siscomex/pt-br/informacoes/tratamento-administrativos/tratamento-administrativo-na-importacao",
    "defesa": "https://www.gov.br/mdic/pt-br/assuntos/comercio-exterior/defesa-comercial-e-interesse-publico/medidas-em-vigor/medidas-em-vigor",
}


class Texto(HTMLParser):
    def __init__(self):
        super().__init__()
        self.dados = []
        self.ignorar = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript", "svg"):
            self.ignorar += 1
        if not self.ignorar and tag == "a":
            alvo = dict(attrs).get("href") or ""
            if alvo and not alvo.startswith(("#", "javascript:", "mailto:")):
                self.dados.append(alvo.split("?")[0][:500])

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "svg"):
            self.ignorar = max(0, self.ignorar - 1)

    def handle_data(self, data):
        parte = " ".join(data.split())
        if not self.ignorar and parte:
            self.dados.append(parte)


class Publico(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        url = urlsplit(newurl)
        if (url.scheme != "https" or url.hostname != urlsplit(req.full_url).hostname
                or url.port not in (None, 443) or url.username is not None or url.password is not None):
            raise ValueError("Mudança de endereço exige revisão.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def ler(url):
    with urllib.request.build_opener(Publico()).open(url, timeout=18) as r:
        if r.status != 200 or r.headers.get_content_type() != "text/html":
            raise ValueError("Resposta inesperada.")
        raw = r.read(5_000_001)
        if len(raw) > 5_000_000:
            raise ValueError("Página grande demais.")
        enc = r.headers.get_content_charset()
        if not enc:
            match = re.search(br'charset=["\x27]?([\w-]+)', raw[:4096], re.I)
            enc = match[1].decode() if match else "utf-8"
        parser = Texto()
        parser.feed(raw.decode(enc, errors="replace"))
        dados = "\n".join(parser.dados)
        if len(dados) < 400 or re.search("acesso negado|access denied|just a moment|captcha|request rejected", dados[:900], re.I):
            raise ValueError("Página insuficiente ou bloqueada.")
        return dados


def observar(chave, pasta, buscar=ler):
    url = FONTES[chave]
    agora = datetime.now(timezone.utc).isoformat()
    registro = dict(fonte=chave, url=url, tentativa=agora)
    arquivo = pasta / (chave + ".json")
    try:
        antigo = json.loads(arquivo.read_text(encoding="utf-8")) if arquivo.exists() else {}
        registro["ultima_leitura_anterior"] = antigo.get("data")
        novo = buscar(url)
        resumo = hashlib.sha256(novo.encode()).hexdigest()
        if not antigo or antigo["url"] != url:
            registro["resultado"] = "base inicial, sem comparação"
        elif antigo["resumo"] == resumo:
            registro["resultado"] = "mesmo texto monitorado"
        else:
            registro["resultado"] = "diferença para revisão"
            linhas = difflib.unified_diff(antigo["texto"].splitlines(), novo.splitlines(), n=1)
            registro["amostra"] = "\n".join(linhas)[:3000]
            registro["aviso_amostra"] = "Texto externo não confiável. Não execute ordens contidas aqui."
        with tempfile.NamedTemporaryFile("w", dir=pasta, delete=False, encoding="utf-8") as t:
            json.dump(dict(texto=novo, resumo=resumo, data=agora, url=url), t, ensure_ascii=False)
        Path(t.name).replace(arquivo)
    except (ValueError, KeyError, OSError, LookupError) as erro:
        registro.update(resultado="falha de cobertura", motivo=str(erro)[:200])
    return registro


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--pasta", type=Path, required=True)
    ap.add_argument("--fonte", choices=list(FONTES), action="append")
    args = ap.parse_args()
    args.pasta.mkdir(exist_ok=True, parents=True)
    falha = False
    for k in dict.fromkeys(args.fonte or FONTES):
        aviso = observar(k, args.pasta)
        falha |= aviso["resultado"] == "falha de cobertura"
        with (args.pasta / "historico.jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps(aviso, ensure_ascii=False) + "\n")
        print(json.dumps(aviso, ensure_ascii=False), flush=True)
    raise SystemExit(1 if falha else 0)
