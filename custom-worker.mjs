// Entrada do Worker na Cloudflare: reaproveita o fetch gerado pelo OpenNext
// e adiciona o handler "scheduled" do Cron Trigger diário de cobrança,
// que chama a mesma rota usada pelo cron da Vercel (/api/cron/billing).
import openNextWorker from "./.open-next/worker.js";

export * from "./.open-next/worker.js";

export default {
  fetch: openNextWorker.fetch,
  async scheduled(event, env, ctx) {
    const headers = {};
    if (env.CRON_SECRET) headers.authorization = `Bearer ${env.CRON_SECRET}`;
    ctx.waitUntil(
      openNextWorker.fetch(
        new Request("https://yesplay-runners.internal/api/cron/billing", { headers }),
        env,
        ctx,
      ),
    );
  },
};
