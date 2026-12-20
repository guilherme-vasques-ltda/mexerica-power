// Põe no grupo interno do TestFlight um build já enviado ao App Store Connect, depois que a Apple o processa.
// Só grupo interno: recusa grupo externo e nunca pede revisão nem envia à App Store.
// Uso: node testflight-interno.mjs --check
//      node testflight-interno.mjs --versao X.Y.Z --build N [--notas "..."] [--grupo "Mexerica interno"] [--esperar-min 60]
// Variáveis: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8_BASE64.
import { pathToFileURL } from "node:url";

import { api as ascApi } from "./asc.mjs";

export const BUNDLE_ID = "computer.mexerica.appios";
export const GRUPO_PADRAO = "Mexerica interno";

export async function appId(api) {
  const { data } = await api(`/v1/apps?filter[bundleId]=${BUNDLE_ID}&limit=2`);
  const app = data.find((item) => item.attributes?.bundleId === BUNDLE_ID);
  if (!app) throw new Error(`App ${BUNDLE_ID} não encontrado na conta`);
  return app.id;
}

export async function grupoInterno(api, app, nome) {
  const { data } = await api(`/v1/apps/${app}/betaGroups?limit=200`);
  const grupo = data.find((item) => item.attributes?.name === nome);
  if (!grupo) throw new Error(`Grupo "${nome}" não existe no app`);
  if (grupo.attributes.isInternalGroup !== true) throw new Error(`Grupo "${nome}" não é interno; nada foi feito`);
  return grupo.id;
}

export async function esperarBuild(api, app, versao, build, { minutos = 60, intervaloMs = 30000, dormir } = {}) {
  const pausa = dormir ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const limite = Date.now() + minutos * 60000;
  const path = `/v1/builds?filter[app]=${app}&filter[version]=${build}&filter[preReleaseVersion.version]=${versao}&limit=1`;
  for (;;) {
    const { data } = await api(path);
    const estado = data[0]?.attributes?.processingState;
    if (estado === "VALID") return data[0].id;
    if (estado === "FAILED" || estado === "INVALID") throw new Error(`A Apple recusou o build ${versao} (${build}): ${estado}`);
    if (Date.now() > limite) throw new Error(`O build ${versao} (${build}) não ficou pronto em ${minutos} min (${estado ?? "ainda não aparece"})`);
    console.log(`build ${versao} (${build}): ${estado ?? "ainda não aparece"}; esperando`);
    await pausa(intervaloMs);
  }
}

export async function gravarNotas(api, build, notas) {
  const { data } = await api(`/v1/builds/${build}/betaBuildLocalizations?limit=50`);
  const atual = data.find((item) => item.attributes?.locale === "pt-BR");
  if (atual) {
    await api(`/v1/betaBuildLocalizations/${atual.id}`, {
      method: "PATCH",
      body: JSON.stringify({ data: { type: "betaBuildLocalizations", id: atual.id, attributes: { whatsNew: notas } } }),
    });
  } else {
    await api("/v1/betaBuildLocalizations", {
      method: "POST",
      body: JSON.stringify({
        data: {
          type: "betaBuildLocalizations",
          attributes: { locale: "pt-BR", whatsNew: notas },
          relationships: { build: { data: { type: "builds", id: build } } },
        },
      }),
    });
  }
}

export async function porNoGrupo(api, grupo, build) {
  await api(`/v1/betaGroups/${grupo}/relationships/builds`, {
    method: "POST",
    body: JSON.stringify({ data: [{ type: "builds", id: build }] }),
  });
}

function opcao(args, nome) {
  const i = args.indexOf(nome);
  return i >= 0 ? args[i + 1] : undefined;
}

export async function main(args, api = ascApi, espera = {}) {
  const nome = opcao(args, "--grupo") ?? GRUPO_PADRAO;
  const app = await appId(api);
  const grupo = await grupoInterno(api, app, nome);
  if (args.includes("--check")) {
    console.log(`app e grupo interno "${nome}" encontrados (nada foi alterado)`);
    return;
  }
  const versao = opcao(args, "--versao");
  const build = opcao(args, "--build");
  if (!/^\d+\.\d+\.\d+$/.test(versao ?? "") || !/^\d+$/.test(build ?? ""))
    throw new Error("Uso: --versao X.Y.Z --build N [--notas texto] [--grupo nome] [--esperar-min N]");
  const minutos = Number(opcao(args, "--esperar-min") ?? 60);
  const id = await esperarBuild(api, app, versao, build, { minutos, ...espera });
  const notas = opcao(args, "--notas");
  if (notas) await gravarNotas(api, id, notas);
  await porNoGrupo(api, grupo, id);
  console.log(`build ${versao} (${build}) no grupo interno "${nome}"`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
