import { existsSync } from "node:fs";
import { loadLocalEnv } from "./env.mjs";

loadLocalEnv();

const groups = [
  ["Supabase", ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]],
  ["Treinador inicial", ["COACH_NAME", "COACH_EMAIL", "COACH_PASSWORD"]],
  ["Asaas", ["ASAAS_API_KEY", "ASAAS_BASE_URL", "ASAAS_WEBHOOK_TOKEN"]],
  ["WhatsApp oficial", ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"]],
  ["IA opcional", ["OPENAI_API_KEY"]],
  ["Publicação", ["NEXT_PUBLIC_APP_URL", "CRON_SECRET"]],
];

console.log("YesPlay Runners — verificação de configuração (valores não são exibidos)\n");
for (const [label, names] of groups) {
  console.log(label);
  for (const name of names) console.log(`  ${process.env[name] ? "OK " : "-- "} ${name}`);
}

const files = [
  "supabase/migrations/0001_init.sql",
  "supabase/migrations/0002_auth_invites.sql",
  "supabase/config.toml",
  "public/modelo-importacao-alunos.csv",
  "vercel.json",
];
console.log("\nArquivos de setup");
for (const file of files) console.log(`  ${existsSync(file) ? "OK " : "-- "} ${file}`);

console.log("\nSem Supabase/Asaas/WhatsApp, o app continua em demonstração local com dados fictícios.");
