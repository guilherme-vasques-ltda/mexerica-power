// Chamadas à API do App Store Connect com a chave da API (ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8_BASE64).
import { createPrivateKey, sign } from "node:crypto";

const b64url = (value) => Buffer.from(value).toString("base64url");

function token() {
  const key = createPrivateKey(Buffer.from(process.env.ASC_KEY_P8_BASE64 ?? "", "base64").toString("utf8"));
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "ES256", kid: process.env.ASC_KEY_ID, typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: process.env.ASC_ISSUER_ID, iat: now, exp: now + 900, aud: "appstoreconnect-v1" }));
  const signature = sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${b64url(signature)}`;
}

export async function api(path, init = {}, send = fetch) {
  const response = await send(`https://api.appstoreconnect.apple.com${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" },
  });
  const json = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`App Store Connect ${response.status} em ${path.split("?")[0]}: ${json.errors?.[0]?.detail ?? ""}`);
  return json;
}
