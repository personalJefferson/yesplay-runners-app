// Construção única para os dois lugares onde o app roda:
// - Cloudflare Workers Builds define WORKERS_CI=1: gera o Worker (OpenNext),
//   mesmo que o comando no painel esteja como o padrão `npm run build`.
// - Vercel e máquina local: construção normal do Next.js.
//
// Atenção: o OpenNext chama `npm run build` por dentro para compilar o Next.
// A trava YESPLAY_CF_BUILD faz essa chamada interna ir direto ao Next,
// sem entrar em repetição.
import { spawnSync } from "node:child_process";

const onCloudflare = Boolean(process.env.WORKERS_CI || process.env.CF_PAGES);
const innerCall = Boolean(process.env.YESPLAY_CF_BUILD);
const useOpenNext = onCloudflare && !innerCall;
const command = useOpenNext ? "opennextjs-cloudflare" : "next";

console.log(
  useOpenNext
    ? "Ambiente Cloudflare detectado: construindo o Worker com OpenNext."
    : "Construindo com Next.js (Vercel/local).",
);

const result = spawnSync("npx", [command, "build"], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, YESPLAY_CF_BUILD: "1" },
});

process.exit(result.status ?? 1);
