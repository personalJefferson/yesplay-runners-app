import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Carrega .env.local sem imprimir valores. Variáveis já exportadas têm prioridade. */
export function loadLocalEnv() {
  for (const file of [".env.local", ".env"]) {
    const path = resolve(process.cwd(), file);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      if (separator < 1) continue;
      const key = trimmed.slice(0, separator).trim();
      let value = trimmed.slice(separator + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[key] ??= value;
    }
  }
}

export function requireEnv(names) {
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length) {
    console.error(`Faltam variáveis no .env.local: ${missing.join(", ")}`);
    console.error("Copie .env.example para .env.local e preencha somente no seu computador/Vercel.");
    process.exit(1);
  }
}
