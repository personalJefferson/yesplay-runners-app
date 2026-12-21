import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BIRTHDAY_SETUP_MESSAGE,
  dueBirthdays,
  isBirthdaySetupMissing,
  type BirthdayStudentRow,
} from "./birthday";
import { dispatchBirthdayPush } from "./pushServer";
import { getSupabaseAdminClient } from "./supabase";

/**
 * Lembrete de aniversário no servidor.
 *
 * A régua diária (cron das 9h de Brasília) chama isto antes da
 * cobrança, então funciona mesmo se Jefferson não abrir o app de
 * manhã e mesmo antes de a mensalidade começar em janeiro. Abrir o
 * painel no dia também chama (rota /api/birthdays/ensure), para quem
 * cadastrou a data depois das 9h. O alerta nasce com dedupe_key
 * único por aluno/ano e o push usa a mesma chave no registro de
 * disparos: rodar duas vezes não duplica alerta nem push.
 *
 * Pausado e bloqueado manualmente continuam lembrando; aluno
 * excluído/inativo não. Nada é enviado ao aluno.
 */

export interface BirthdayReminderOutcome {
  configured: boolean;
  setupMissing?: boolean;
  message?: string;
  today: string;
  due: number;
  created: number;
  already: number;
  pushSent: number;
}

export async function ensureBirthdayReminders(
  todayISO: string,
  options: {
    /** Limita a um treinador (abertura do painel) ou a um aluno (ficha). */
    coachId?: string;
    studentProfileId?: string;
    admin?: SupabaseClient | null;
    fetchFn?: typeof fetch;
  } = {},
): Promise<BirthdayReminderOutcome> {
  const admin = options.admin === undefined ? getSupabaseAdminClient() : options.admin;
  const base: BirthdayReminderOutcome = {
    configured: Boolean(admin),
    today: todayISO,
    due: 0,
    created: 0,
    already: 0,
    pushSent: 0,
  };
  if (!admin) return base;

  let query = admin
    .from("students")
    .select("id, full_name, coach_id, birth_date, active")
    .eq("active", true)
    .not("birth_date", "is", null);
  if (options.coachId) query = query.eq("coach_id", options.coachId);
  if (options.studentProfileId) query = query.eq("profile_id", options.studentProfileId);
  const { data, error } = await query;
  if (error) {
    if (isBirthdaySetupMissing(error)) {
      return { ...base, configured: false, setupMissing: true, message: BIRTHDAY_SETUP_MESSAGE };
    }
    return { ...base, message: error.message };
  }

  const due = dueBirthdays((data || []) as BirthdayStudentRow[], todayISO);
  base.due = due.length;

  for (const birthday of due) {
    const { data: inserted, error: insertError } = await admin
      .from("coach_notifications")
      .insert({
        coach_id: birthday.coachId,
        student_id: birthday.studentId,
        kind: "aniversario",
        message: birthday.message,
        urgent: false,
        dedupe_key: birthday.dedupeKey,
      })
      .select("id")
      .single();
    if (insertError) {
      if (insertError.code === "23505") {
        // Alerta deste ano já criado (cron ou painel): não duplica.
        base.already += 1;
        continue;
      }
      if (isBirthdaySetupMissing(insertError)) {
        return {
          ...base,
          configured: false,
          setupMissing: true,
          message: BIRTHDAY_SETUP_MESSAGE,
        };
      }
      base.message = insertError.message;
      continue;
    }
    base.created += 1;
    const push = await dispatchBirthdayPush(
      {
        coachId: birthday.coachId,
        studentName: birthday.studentName,
        age: birthday.age,
        notificationId: inserted.id,
        dedupeKey: birthday.dedupeKey,
      },
      admin,
      options.fetchFn,
    );
    base.pushSent += push.sent;
  }
  return base;
}
