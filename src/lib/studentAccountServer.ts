import type { SupabaseClient } from "@supabase/supabase-js";
import { validateProvisionalPassword } from "./studentAccount";

export interface StudentAccountResult {
  ok: boolean;
  message: string;
  created?: boolean;
  email?: string;
}

/**
 * Cria ou reseta o login do aluno com a senha provisória do treinador.
 * - Já existe login com o e-mail (ou já vinculado): reseta a senha,
 *   confirma o e-mail e mantém cadastro, treinos e histórico.
 * - Não existe: cria já confirmado, sem depender de e-mail, e vincula.
 * A senha só passa por aqui para o Supabase Auth; nunca é guardada
 * no banco do app, registrada em log nem devolvida na resposta.
 */
export async function setStudentProvisionalPassword(
  admin: SupabaseClient,
  coachId: string,
  studentId: string,
  password: string,
): Promise<StudentAccountResult> {
  const invalid = validateProvisionalPassword(password);
  if (invalid) return { ok: false, message: invalid };

  const { data: student } = await admin
    .from("students")
    .select("id, full_name, email, phone, profile_id")
    .eq("id", studentId)
    .eq("coach_id", coachId)
    .maybeSingle();
  if (!student) return { ok: false, message: "Aluno não encontrado." };
  const email = String(student.email || "").trim().toLowerCase();
  if (!email.includes("@")) {
    return { ok: false, message: "Este aluno está sem e-mail válido no cadastro. Corrija o e-mail em Editar e tente de novo." };
  }

  // Login já vinculado manda; senão procura pelo e-mail cadastrado.
  let authUserId: string | null = student.profile_id || null;
  if (!authUserId) {
    const { data: profile } = await admin
      .from("profiles").select("id, role").eq("email", email).maybeSingle();
    if (profile) {
      if (profile.role !== "student") {
        return { ok: false, message: "Este e-mail já é de um acesso que não é de aluno. Confira o e-mail do cadastro." };
      }
      authUserId = profile.id;
    }
  }
  if (authUserId) {
    const { data: other } = await admin
      .from("students").select("id").eq("profile_id", authUserId).neq("id", student.id).maybeSingle();
    if (other) {
      return { ok: false, message: "Este login já está vinculado a outro cadastro de aluno. Confira os cadastros antes de resetar." };
    }
    const { data: existing } = await admin.auth.admin.getUserById(authUserId);
    if (!existing?.user) authUserId = null; // perfil órfão: cria login novo abaixo
  }

  let created = false;
  if (authUserId) {
    const { data: existing } = await admin.auth.admin.getUserById(authUserId);
    const metadata = { ...(existing?.user?.user_metadata || {}), must_change_password: true };
    const { error } = await admin.auth.admin.updateUserById(authUserId, {
      password,
      email,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (error) return { ok: false, message: "Não deu para resetar a senha agora. Nada foi alterado; tente de novo." };
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: student.full_name, must_change_password: true },
    });
    if (error || !data.user) {
      return { ok: false, message: "Não deu para criar a conta agora. Confira o e-mail do aluno e tente de novo." };
    }
    authUserId = data.user.id;
    created = true;
  }

  const { error: profileError } = await admin.from("profiles").upsert({
    id: authUserId,
    role: "student",
    full_name: student.full_name,
    email,
    phone: student.phone || null,
  }, { onConflict: "id" });
  if (profileError) {
    return { ok: false, message: "A senha foi definida, mas não deu para vincular o cadastro. Tente de novo em instantes." };
  }
  const { error: linkError } = await admin
    .from("students").update({ profile_id: authUserId }).eq("id", student.id).eq("coach_id", coachId);
  if (linkError) {
    return { ok: false, message: "A senha foi definida, mas não deu para vincular o cadastro. Tente de novo em instantes." };
  }

  return {
    ok: true,
    created,
    email,
    message: created
      ? `Conta criada para ${email}. Passe a senha provisória ao aluno: ele entra com ela e troca em Minha ficha de saúde → Trocar minha senha.`
      : `Senha resetada para ${email}. Passe a senha provisória ao aluno: ele entra com ela e troca em Minha ficha de saúde → Trocar minha senha. Treinos e histórico ficaram como estavam.`,
  };
}
