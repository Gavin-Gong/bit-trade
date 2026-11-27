import { platform, run, spawn } from "process";
import type { Credentials } from "./model";

const security = "/usr/bin/security", service = "com.example.bittrade.bitget-cfd";
export type CredentialProfile = "live" | "demo";
// Keep the original Keychain account name for credentials saved before profiles existed.
const accountName = (profile: CredentialProfile) => profile === "demo" ? "paper-account" : "single-account";
function macOS() { if (platform !== "macos") throw new Error("凭证保存需要 macOS 钥匙串"); }
export async function loadCredentials(profile: CredentialProfile = "live"): Promise<Credentials | null> {
  macOS();
  const result = await run(security, ["find-generic-password", "-a", accountName(profile), "-s", service, "-w"]);
  if (result.code === 44) return null;
  if (result.code !== 0) throw new Error("读取钥匙串失败");
  try {
    const c = JSON.parse(Buffer.from(result.stdout.trim(), "base64").toString("utf8"));
    if ([c.apiKey, c.secret, c.passphrase].every(s => typeof s === "string" && s.length)) return c;
  } catch { /* Present only the operation, never the credential contents. */ }
  throw new Error("钥匙串凭证格式无效");
}
export async function saveCredentials(credentials: Credentials, profile: CredentialProfile = "live") {
  macOS();
  if (![credentials.apiKey, credentials.secret, credentials.passphrase].every(s => typeof s === "string" && s.length)) throw new Error("请先填写完整凭证");
  const encoded = Buffer.from(JSON.stringify(credentials)).toString("base64");
  const hex = Buffer.from(encoded).toString("hex");
  // Fixed command and hex-only input over stdin keep secrets out of argv and shell syntax.
  const child = spawn(security, ["-i"], { stdin: "pipe", timeoutMs: 60_000 });
  try {
    await new Promise<void>((resolve, reject) => {
      let failed = false;
      child.on("stderr", () => { failed = true; });
      child.on("exit", result => result.code === 0 && !failed ? resolve() : reject(new Error("写入钥匙串失败")));
      child.write(`add-generic-password -a ${accountName(profile)} -s ${service} -U -T "" -X ${hex}\n`);
      child.end();
    });
  } finally { child.dispose(); }
}
export async function forgetCredentials(profile: CredentialProfile = "live") {
  macOS();
  const result = await run(security, ["delete-generic-password", "-a", accountName(profile), "-s", service]);
  if (result.code !== 0 && result.code !== 44) throw new Error("移除钥匙串凭证失败");
}
