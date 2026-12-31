"""Controles auxiliares em BRL. Python 3.10+. Não determina incidência nem transmite dados."""
import csv
import json
import re
import sys
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

CENTAVO = Decimal("0.01")


def numero(valor, casas=2):
    texto = str(valor).strip().replace(",", ".")
    if not re.fullmatch(r"[0-9]{1,13}(?:\.[0-9]{1," + str(casas) + r"})?", texto):
        raise ValueError("Esperado valor não negativo sem separador de milhar.")
    return Decimal(texto)


def brl(valor):
    return str(Decimal(valor).quantize(CENTAVO, rounding=ROUND_HALF_UP))


def conciliar(linhas):
    """Uma linha por obrigação. Duplicatas e valores faltantes não viram saldos."""
    vistos, relatorio = set(), []
    for i, r in enumerate(linhas, 2):
        chave = tuple(r[k].strip().upper() for k in ("empresa", "estabelecimento", "ente", "codigo", "periodo", "obrigacao"))
        if not all(chave) or not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", chave[4]):
            raise ValueError(f"Linha {i} sem identificação ou competência válida.")
        if chave in vistos:
            raise ValueError(f"Linha {i} repetida. Confira rateios, exportações e transferências.")
        vistos.add(chave)
        campos = ("recalculado", "declarado", "pago", "apropriado")
        valores = {k: numero(r[k]) if r[k].strip() else None for k in campos}
        item = {"chave": list(chave), "faltantes": [k for k, v in valores.items() if v is None]}
        for a, b in (("recalculado", "declarado"), ("declarado", "apropriado"), ("pago", "apropriado")):
            x, y = valores[a], valores[b]
            item[a + "_menos_" + b] = None if None in (x, y) else brl(x - y)
        item["acao"] = ("Obter documentos" if item["faltantes"] else
                        "Revisar divergência" if len(set(valores.values())) > 1 else
                        "Valores coincidem. Verificar extrato e exigibilidade.")
        relatorio.append(item)
    if not relatorio:
        raise ValueError("Arquivo sem obrigações.")
    return relatorio


def acordos(d):
    """Compara fluxos efetivos. Aportes recorrentes já devem descontar tributos correntes."""
    caixa = numero(d["caixa_inicial"])
    livres = list(map(numero, d["livre_por_mes"]))
    if not livres or not d["alternativas"]:
        raise ValueError("Informe horizonte e opções.")
    resultado = []
    for op in d["alternativas"]:
        parcelas = list(map(numero, op["desembolsos"]))
        if len(parcelas) != len(livres):
            raise ValueError("Use o mesmo horizonte, com zeros explícitos somente após a quitação.")
        entrada = numero(op["entrada"])
        saldo = minimo = caixa - entrada
        falta = 0 if saldo < 0 else None
        for mes, (livre, parcela) in enumerate(zip(livres, parcelas), 1):
            saldo += livre - parcela
            minimo = min(minimo, saldo)
            if saldo < 0 and falta is None:
                falta = mes
        resultado.append(dict(nome=op["nome"], total_informado=brl(entrada + sum(parcelas)),
                              caixa_minimo=brl(minimo), primeiro_deficit_mes=falta,
                              reforco_minimo=brl(max(0, -minimo)), caixa_final=brl(saldo)))
    return resultado


def custo(d):
    """Um lote homogêneo. Todos os valores em reais, sem sobreposição de rubricas."""
    va = numero(d["valor_aduaneiro"])
    base = numero(d["base_antes_icms"])
    taxa = numero(d["percentual_icms"], 6) / 100
    if taxa >= 1 or not d["unidades"] or type(d["unidades"]) is not int or d["unidades"] < 1:
        raise ValueError("Verifique alíquota e unidades.")
    if d["modelo"] != "icms_simples_por_dentro_sem_fcp":
        raise ValueError("Use a simulação oficial para reduções, FCP ou fórmulas especiais.")
    icms = (base * taxa / (1 - taxa)).quantize(CENTAVO, rounding=ROUND_HALF_UP)
    caixa = numero(d["compra_frete_seguro"]) + numero(d["tributos_sem_icms"]) + numero(d["outros_custos"]) + icms
    credito = numero(d["creditos_validados"])
    if credito > icms + numero(d["tributos_sem_icms"]):
        raise ValueError("Crédito supera os tributos deste modelo.")
    return dict(va_referencia=brl(va), base_por_dentro=brl(base + icms), icms_estimado=brl(icms),
                desembolso=brl(caixa), custo_apos_creditos=brl(caixa - credito),
                por_unidade=brl((caixa - credito) / d["unidades"]))


def executar(modo, arquivo):
    with Path(arquivo).open(encoding="utf-8-sig", newline="") as f:
        if modo == "conciliar":
            return conciliar(csv.DictReader(f, delimiter=";"))
        return {"acordos": acordos, "custo": custo}[modo](json.load(f, parse_float=Decimal))


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in {"conciliar", "acordos", "custo"}:
        sys.exit("Use python3 calculos.py conciliar|acordos|custo arquivo")
    try:
        print(json.dumps(executar(*sys.argv[1:]), ensure_ascii=False, indent=2))
    except (OSError, KeyError, ValueError, TypeError, AttributeError) as erro:
        sys.exit(f"Entrada inválida. Confira o modelo. {erro}")
