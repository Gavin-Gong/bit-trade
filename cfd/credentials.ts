import { t as translate } from "nsh/i18n";
import process, { platform, run, spawn } from "process";
import type { Credentials } from "./model";

const security = "/usr/bin/security", service = "com.example.bittrade.bitget-cfd";
const sharedAccount = "single-account";
function macOS() { if (platform !== "macos") throw new Error(translate("keychain.platform")); }
export function developmentCredentials(): Credentials | null {
  const { BITGET_API_KEY: apiKey, BITGET_SECRET_KEY: secret, BITGET_PASSPHRASE: passphrase } = process.env;
  return apiKey && secret && passphrase ? { apiKey, secret, passphrase } : null;
}

export async function loadCredentials(): Promise<Credentials | null> {
  macOS();
  const result = await run(security, ["find-generic-password", "-a", sharedAccount, "-s", service, "-w"]);
  if (result.code === 44) return null;
  if (result.code !== 0) throw new Error(translate("keychain.readFailed"));
  try {
    const c = JSON.parse(Buffer.from(result.stdout.trim(), "base64").toString("utf8"));
    if ([c.apiKey, c.secret, c.passphrase].every(s => typeof s === "string" && s.length)) return c;
  } catch { /* Present only the operation, never the credential contents. */ }
  throw new Error(translate("keychain.invalid"));
}
export async function saveCredentials(credentials: Credentials) {
  macOS();
  if (![credentials.apiKey, credentials.secret, credentials.passphrase].every(s => typeof s === "string" && s.length)) throw new Error(translate("keychain.incomplete"));
  const encoded = Buffer.from(JSON.stringify(credentials)).toString("base64");
  const hex = Buffer.from(encoded).toString("hex");
  // Fixed command and hex-only input over stdin keep secrets out of argv and shell syntax.
  const child = spawn(security, ["-i"], { stdin: "pipe", timeoutMs: 60_000 });
  try {
    await new Promise<void>((resolve, reject) => {
      let failed = false;
      child.on("stderr", () => { failed = true; });
      child.on("exit", result => result.code === 0 && !failed ? resolve() : reject(new Error(translate("keychain.writeFailed"))));
      child.write(`add-generic-password -a ${sharedAccount} -s ${service} -U -T "" -X ${hex}\n`);
      child.end();
    });
  } finally { child.dispose(); }
}
export async function forgetCredentials() {
  macOS();
  const result = await run(security, ["delete-generic-password", "-a", sharedAccount, "-s", service]);
  if (result.code !== 0 && result.code !== 44) throw new Error(translate("keychain.removeFailed"));
}
