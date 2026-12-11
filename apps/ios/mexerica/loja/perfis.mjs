// Baixa (e, só com --criar, cria) os perfis App Store do Mexerica iOS pela API do App Store Connect.
// Uso: node perfis.mjs <pasta-de-saída> <serial-do-certificado> [--criar]
// Variáveis: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8_BASE64.
import { createPrivateKey, sign } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PROFILES = {
  "computer.mexerica.appios": "Mexerica iOS App Store",
  "computer.mexerica.appios.widgets": "Mexerica Widgets App Store",
  "computer.mexerica.appios.notifications": "Mexerica Notifications App Store",
  "computer.mexerica.appios.share": "Mexerica Share App Store",
};

const b64url = (value) => Buffer.from(value).toString("base64url");

function token() {
  const key = createPrivateKey(Buffer.from(process.env.ASC_KEY_P8_BASE64 ?? "", "base64").toString("utf8"));
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "ES256", kid: process.env.ASC_KEY_ID, typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: process.env.ASC_ISSUER_ID, iat: now, exp: now + 900, aud: "appstoreconnect-v1" }));
  const signature = sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${b64url(signature)}`;
}

async function api(path, init = {}) {
  const response = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" },
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`App Store Connect ${response.status} em ${path.split("?")[0]}: ${json.errors?.[0]?.detail ?? ""}`);
  return json;
}

const normalize = (serial) => serial.replace(/^0+/, "").toUpperCase();

async function certificateId(serial) {
  const { data } = await api("/v1/certificates?filter[certificateType]=DISTRIBUTION,IOS_DISTRIBUTION&limit=200");
  const match = data.find((cert) => normalize(cert.attributes.serialNumber) === normalize(serial));
  if (!match) throw new Error("O certificado de distribuição do .p12 não está nesta conta da Apple");
  return match.id;
}

async function create(bundleIdentifier, name, certId) {
  const { data } = await api(`/v1/bundleIds?filter[identifier]=${bundleIdentifier}&filter[platform]=IOS`);
  const bundle = data.find((item) => item.attributes.identifier === bundleIdentifier);
  if (!bundle) throw new Error(`O id ${bundleIdentifier} não está registrado na conta da Apple`);
  const created = await api("/v1/profiles", {
    method: "POST",
    body: JSON.stringify({
      data: {
        type: "profiles",
        attributes: { name, profileType: "IOS_APP_STORE" },
        relationships: {
          bundleId: { data: { type: "bundleIds", id: bundle.id } },
          certificates: { data: [{ type: "certificates", id: certId }] },
        },
      },
    }),
  });
  return created.data;
}

const [outDir, serial, flag] = process.argv.slice(2);
if (!outDir || !serial) throw new Error("Uso: node perfis.mjs <pasta> <serial> [--criar]");
mkdirSync(outDir, { recursive: true });
const certId = await certificateId(serial);
for (const [bundleIdentifier, name] of Object.entries(PROFILES)) {
  const { data } = await api(`/v1/profiles?filter[name]=${encodeURIComponent(name)}&include=certificates&limit=20`);
  let profile = data.find(
    (item) =>
      item.attributes.name === name &&
      item.attributes.profileState === "ACTIVE" &&
      item.relationships?.certificates?.data?.some((cert) => cert.id === certId),
  );
  const stale = data.find((item) => item.attributes.name === name && !profile);
  if (stale) {
    if (flag !== "--criar")
      throw new Error(`Perfil "${name}" existe, mas não está ativo ou não usa este certificado: apague-o na conta da Apple antes de recriar`);
    await api(`/v1/profiles/${stale.id}`, { method: "DELETE" });
    console.log(`Perfil inválido apagado: ${name}`);
  }
  if (!profile && flag === "--criar") profile = await create(bundleIdentifier, name, certId);
  if (!profile) throw new Error(`Perfil "${name}" não existe ou não usa este certificado (rode com --criar, com o ok do dono)`);
  writeFileSync(join(outDir, `${bundleIdentifier}.mobileprovision`), Buffer.from(profile.attributes.profileContent, "base64"));
  console.log(`Perfil ok: ${name}`);
}
