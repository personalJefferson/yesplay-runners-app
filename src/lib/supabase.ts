import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Configuração pública vinda do servidor em tempo de execução (/api/config).
// Serve quando as variáveis foram cadastradas na hospedagem depois da
// construção, caso em que elas não entraram no código do navegador.
let runtimeConfig: { url: string; anonKey: string } | null = null;

function publicConfig(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && anonKey) return { url, anonKey };
  return runtimeConfig;
}

export function isSupabaseConfigured(): boolean {
  return publicConfig() !== null;
}

export async function loadRuntimeConfig(): Promise<boolean> {
  if (isSupabaseConfigured()) return true;
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    if (!response.ok) return false;
    const data = (await response.json()) as {
      supabaseUrl?: string | null;
      supabaseAnonKey?: string | null;
    };
    if (data.supabaseUrl && data.supabaseAnonKey) {
      runtimeConfig = { url: data.supabaseUrl, anonKey: data.supabaseAnonKey };
      browserClient = null;
      return true;
    }
  } catch {
    // Sem configuração no servidor: segue em modo demonstração.
  }
  return false;
}

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  const config = publicConfig();
  if (!config) return null;
  browserClient ??= createClient(config.url, config.anonKey);
  return browserClient;
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
