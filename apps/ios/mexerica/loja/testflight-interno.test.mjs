import assert from "node:assert/strict";
import { test } from "node:test";

import { main } from "./testflight-interno.mjs";

function conta({ interno = true, estados = ["PROCESSING", "VALID"], notas = [] } = {}) {
  const chamadas = [];
  let consulta = 0;
  const api = async (path, init = {}) => {
    chamadas.push({ method: init.method ?? "GET", path, body: init.body });
    if (path.startsWith("/v1/apps?")) return { data: [{ id: "app1", attributes: { bundleId: "computer.mexerica.appios" } }] };
    if (path.startsWith("/v1/apps/app1/betaGroups"))
      return { data: [{ id: "g1", attributes: { name: "Mexerica interno", isInternalGroup: interno } }] };
    if (path.startsWith("/v1/builds?")) {
      const estado = estados[Math.min(consulta++, estados.length - 1)];
      return { data: estado ? [{ id: "b1", attributes: { processingState: estado } }] : [] };
    }
    if (path.startsWith("/v1/builds/b1/betaBuildLocalizations")) return { data: notas };
    return {};
  };
  return { api, chamadas };
}

const rapido = { intervaloMs: 0, dormir: async () => {} };

test("espera o build ficar pronto e o põe só no grupo interno", async () => {
  const { api, chamadas } = conta({ estados: [undefined, "PROCESSING", "VALID"] });
  await main(["--versao", "0.76.0", "--build", "202612201200", "--notas", "Teste"], api, rapido);
  const escritas = chamadas.filter((c) => c.method !== "GET");
  assert.deepEqual(
    escritas.map((c) => `${c.method} ${c.path}`),
    ["POST /v1/betaBuildLocalizations", "POST /v1/betaGroups/g1/relationships/builds"],
  );
  assert.match(escritas[0].body, /"locale":"pt-BR"/);
  assert.ok(chamadas.every((c) => !/Submission|appStoreVersion|reviewDetail/i.test(c.path)));
});

test("recusa grupo externo sem escrever nada", async () => {
  const { api, chamadas } = conta({ interno: false });
  await assert.rejects(main(["--versao", "0.76.0", "--build", "1"], api, rapido), /não é interno/);
  assert.ok(chamadas.every((c) => c.method === "GET"));
});

test("para quando a Apple recusa o build", async () => {
  const { api, chamadas } = conta({ estados: ["PROCESSING", "INVALID"] });
  await assert.rejects(main(["--versao", "0.76.0", "--build", "1"], api, rapido), /recusou/);
  assert.ok(chamadas.every((c) => c.method === "GET"));
});

test("atualiza as notas pt-BR que já existem", async () => {
  const { api, chamadas } = conta({ notas: [{ id: "l1", attributes: { locale: "pt-BR" } }] });
  await main(["--versao", "0.76.0", "--build", "1", "--notas", "Nova"], api, rapido);
  assert.ok(chamadas.some((c) => c.method === "PATCH" && c.path === "/v1/betaBuildLocalizations/l1"));
});

test("--check só lê", async () => {
  const { api, chamadas } = conta();
  await main(["--check"], api, rapido);
  assert.ok(chamadas.every((c) => c.method === "GET"));
});

test("recusa versão ou build mal formados", async () => {
  const { api } = conta();
  await assert.rejects(main(["--versao", "0.76", "--build", "1"], api, rapido), /Uso/);
  await assert.rejects(main(["--versao", "0.76.0", "--build", "1;x"], api, rapido), /Uso/);
});
