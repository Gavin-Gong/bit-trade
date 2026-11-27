import { createHash } from "crypto";
import { Storage } from "nsh";
import { parseInstruments } from "./bitget";
import type { Credentials, Instrument } from "./model";

const maxAge = 24 * 60 * 60 * 1000;

export function accountFingerprint(credentials: Credentials) {
  return createHash("sha256").update(credentials.apiKey).digest("hex");
}

export function instrumentCache(credentials: Credentials) {
  const key = `bitget.cfd.instruments.v1.${accountFingerprint(credentials)}`;
  return {
    async read(): Promise<Instrument[] | undefined> {
      try {
        const value = await Storage.getItem(key);
        if (!value) return;
        const { savedAt, instruments } = JSON.parse(value);
        const age = Date.now() - savedAt;
        if (Number.isFinite(savedAt) && age >= 0 && age < maxAge) return parseInstruments(instruments);
      } catch { /* Unavailable or invalid cache entries are fetched from Bitget. */ }
    },
    async write(instruments: Instrument[]) {
      try {
        await Storage.setItem(key, JSON.stringify({ savedAt: Date.now(), instruments }));
      } catch { /* A storage failure must not prevent a verified connection. */ }
    },
    async clear() {
      try { await Storage.removeItem(key); } catch { /* Best effort. */ }
    },
  };
}
