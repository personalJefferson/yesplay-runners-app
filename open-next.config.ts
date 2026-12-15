import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Sem cache incremental externo (R2/KV): o app não usa ISR; os dados vêm do Supabase.
export default defineCloudflareConfig();
