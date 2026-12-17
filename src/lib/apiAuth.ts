import { createClient } from "@supabase/supabase-js";

/**
 * Trava das rotas de API do app (IA, WhatsApp, cobrança Asaas).
 *
 * Com o Supabase configurado, só entra quem está logado com um dos
 * papéis permitidos: professor visitante (somente visualização) e
 * chamada sem login são recusados, para ele não criar cobrança,
 * mensagem ou rascunho direto pela API. Sem Supabase configurado
 * (demonstração local), a rota segue como antes, sem dado real.
 */
export function apiRoleAllowed(role: string | null | undefined, allowed: string[]): boolean {
  return Boolean(role && allowed.includes(role));
}

export async function requireAppRole(
  request: Request,
  allowed: string[],
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return { ok: true };

  const header = request.headers.get("authorization") || "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return { ok: false, status: 401, message: "Faça login para usar este recurso." };
  }

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: auth, error: authError } = await supabase.auth.getUser(token);
  if (authError || !auth.user) {
    return { ok: false, status: 401, message: "Sessão inválida. Entre de novo no app." };
  }
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (!apiRoleAllowed(profile?.role, allowed)) {
    return {
      ok: false,
      status: 403,
      message: "Este acesso é somente visualização e não pode usar este recurso.",
    };
  }
  return { ok: true };
}
