"""Ficha local de uma empresa por arquivo. Sem rede ou telemetria. Use volume privado cifrado."""
import argparse
import json
import re
import sqlite3
from contextlib import closing
from datetime import date, datetime, timezone
from pathlib import Path

ID = re.compile(r"[A-Z][A-Z0-9-]{1,45}")
CAMPOS = {"campo", "valor", "desde", "revisar", "fonte", "estado", "versao_anterior"}
ESTADOS = {"informado", "comprovado", "divergente", "encerrado"}
CPF = re.compile(r"(?<![0-9])(?:[0-9]{11}|[0-9]{3}(?:\.[0-9]{3}){2}-[0-9]{2})(?![0-9])")
CREDENCIAL = re.compile(
    r"\b(?:senha|password|token|segredo|chave[-_ ](?:privada|de[-_ ]acesso)|private[-_ ]key)\b",
    re.IGNORECASE,
)


def validar(lote):
    unicos = set()
    if not isinstance(lote, list) or not lote:
        raise ValueError("Esperada lista de fatos.")
    for r in lote:
        if not isinstance(r, dict) or set(r) != CAMPOS:
            raise ValueError("Campos divergentes do modelo.")
        for k in CAMPOS - {"versao_anterior"}:
            if not isinstance(r[k], str) or not 1 <= len(r[k].strip()) <= 300:
                raise ValueError("Use textos curtos e sem dados pessoais.")
            if CPF.search(r[k]) or CREDENCIAL.search(r[k]):
                raise ValueError("Remova o CPF completo ou a credencial antes de guardar.")
        if r["estado"] not in ESTADOS or not ID.fullmatch(r["campo"]) or r["campo"] in unicos:
            raise ValueError("Estado, identificador de fato inválido ou duplicado.")
        unicos.add(r["campo"])
        if type(r["versao_anterior"]) is not int or r["versao_anterior"] < 0:
            raise ValueError("Versão inválida.")
        for k in ("desde", "revisar"):
            if date.fromisoformat(r[k]).isoformat() != r[k]:
                raise ValueError("Informe uma data ISO AAAA-MM-DD.")


def acessar(pasta, empresa, lote=None, historico=False):
    if not ID.fullmatch(empresa):
        raise ValueError("Use um apelido empresarial de 2 a 46 letras maiúsculas, dígitos e hífen.")
    local = pasta / (empresa + ".sqlite3")
    if local.is_symlink():
        raise ValueError("Escolha arquivo da empresa, sem vínculo simbólico.")
    if lote is not None:
        validar(lote)
        pasta.mkdir(mode=0o700, parents=True, exist_ok=True)
        local.touch(mode=0o600, exist_ok=True)
    elif not local.exists():
        return []
    alvo = local.absolute().as_uri() + ("?mode=ro" if lote is None else "?mode=rw")
    with closing(sqlite3.connect(alvo, uri=True)) as db, db:
        db.row_factory = sqlite3.Row
        if lote is not None:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE IF NOT EXISTS fatos (
                empresa TEXT, campo TEXT, versao INTEGER, valor TEXT, desde TEXT,
                revisar TEXT, fonte TEXT, estado TEXT, registrado TEXT,
                PRIMARY KEY(campo, versao))""")
            for r in lote:
                atual = db.execute("SELECT COALESCE(MAX(versao),0) FROM fatos WHERE campo=?", (r["campo"],)).fetchone()[0]
                if atual != r["versao_anterior"]:
                    raise ValueError("Ficha alterada. Releia antes de confirmar.")
                db.execute("INSERT INTO fatos VALUES(?,?,?,?,?,?,?,?,?)", (
                    empresa, r["campo"], atual+1, r["valor"], r["desde"], r["revisar"],
                    r["fonte"], r["estado"], datetime.now(timezone.utc).isoformat()))
        linhas = db.execute("SELECT * FROM fatos ORDER BY campo, versao DESC").fetchall()
        if any(r["empresa"] != empresa for r in linhas):
            raise ValueError("Arquivo pertence a outra empresa.")
        saida = []
        vistos = set()
        for r in linhas:
            if historico or r["campo"] not in vistos:
                saida.append(dict(r, rever=r["revisar"] <= date.today().isoformat(),
                                  efeito_futuro=r["desde"] > date.today().isoformat()))
            vistos.add(r["campo"])
        return saida


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--pasta", type=Path, required=True)
    ap.add_argument("--empresa", required=True)
    ap.add_argument("--historico", action="store_true")
    ap.add_argument("--registrar", type=Path)
    ap.add_argument("--confirmado", action="store_true")
    args = ap.parse_args()
    dados = None
    if args.registrar:
        if not args.confirmado:
            ap.error("Mostre a mudança e o destino. Use --confirmado só após aprovação.")
        dados = json.loads(args.registrar.read_text(encoding="utf-8"))
        if not isinstance(dados, dict) or dados.get("empresa") != args.empresa or not dados.get("fatos"):
            ap.error("Empresa ou fatos divergentes.")
        dados = dados["fatos"]
    print(json.dumps(acessar(args.pasta, args.empresa, dados, args.historico), ensure_ascii=False, indent=2))
