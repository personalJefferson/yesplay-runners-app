/**
 * Data de nascimento e aniversário do aluno.
 *
 * A data é opcional e privada: só o treinador e o próprio aluno veem.
 * No dia do aniversário (fuso America/Sao_Paulo, decidido por quem
 * chama com todayInSaoPaulo), o treinador recebe um lembrete em
 * Alertas e push. Nada é enviado ao aluno automaticamente.
 * Quem nasceu em 29/02 é lembrado em 28/02 nos anos não bissextos.
 */

export const BIRTHDAY_SETUP_MESSAGE =
  "Aniversário do aluno ainda não ativado no banco: execute uma vez o SQL yesplay-aniversario-aluno.sql no editor SQL do Supabase e confirme o Success. O cadastro continua salvando sem a data de nascimento até lá.";

export interface BirthDateParts {
  year: number;
  month: number;
  day: number;
}

export function parseBirthDate(value: string | null | undefined): BirthDateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/** Dia em que o aniversário é lembrado naquele ano (29/02 -> 28/02). */
export function birthdayOccurrence(birthDate: string, year: number): string | null {
  const birth = parseBirthDate(birthDate);
  if (!birth || year < birth.year) return null;
  const day = birth.month === 2 && birth.day === 29 && !isLeapYear(year) ? 28 : birth.day;
  return `${year}-${String(birth.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isBirthdayOn(birthDate: string | null | undefined, todayISO: string): boolean {
  if (!birthDate) return false;
  const year = Number(todayISO.slice(0, 4));
  return birthdayOccurrence(birthDate, year) === todayISO;
}

/** Idade completa na data informada; no aniversário já conta a nova. */
export function ageOnDate(
  birthDate: string | null | undefined,
  onISO: string,
): number | null {
  const birth = parseBirthDate(birthDate);
  const on = parseBirthDate(onISO);
  if (!birth || !on) return null;
  let age = on.year - birth.year;
  const occurrence = birthdayOccurrence(birthDate!, on.year);
  if (!occurrence || onISO < occurrence) age -= 1;
  return age >= 0 ? age : null;
}

/** Idade que o aluno faz no aniversário daquele ano. */
export function turningAge(birthDate: string, year: number): number | null {
  const birth = parseBirthDate(birthDate);
  if (!birth || year < birth.year) return null;
  return year - birth.year;
}

export function validateBirthDate(
  value: string,
  todayISO: string,
): { birthDate?: string; error?: string } {
  const clean = String(value ?? "").trim();
  if (!clean) return {};
  const birth = parseBirthDate(clean);
  if (!birth) {
    return { error: "Data de nascimento inválida: confira dia, mês e ano, ou deixe vazio." };
  }
  if (clean > todayISO) {
    return { error: "Data de nascimento no futuro: confira o ano, ou deixe vazio." };
  }
  const age = ageOnDate(clean, todayISO);
  if (age === null || age > 120) {
    return { error: "Data de nascimento fora da faixa: confira o ano, ou deixe vazio." };
  }
  return { birthDate: clean };
}

export function formatBirthDate(birthDate: string | null | undefined): string {
  const birth = parseBirthDate(birthDate);
  if (!birth) return "";
  return `${String(birth.day).padStart(2, "0")}/${String(birth.month).padStart(2, "0")}/${birth.year}`;
}

export function birthdayLabel(
  birthDate: string | null | undefined,
  todayISO: string,
): string {
  if (!birthDate) return "";
  const age = ageOnDate(birthDate, todayISO);
  if (age === null) return "";
  const date = formatBirthDate(birthDate);
  return isBirthdayOn(birthDate, todayISO)
    ? `🎂 Aniversário hoje (${date}) · faz ${age} ${age === 1 ? "ano" : "anos"}`
    : `🎂 ${date} · ${age} ${age === 1 ? "ano" : "anos"}`;
}

export function birthdayAlertMessage(studentName: string, age: number): string {
  return `🎂 Aniversário hoje: ${studentName} faz ${age} ${age === 1 ? "ano" : "anos"}`;
}

/** Chave anti-duplicação: um lembrete por aluno por ano. */
export function birthdayDedupeKey(studentId: string, year: number): string {
  return `aniversario:${studentId}:${year}`;
}

export interface BirthdayStudentRow {
  id: string;
  full_name: string;
  coach_id: string;
  birth_date?: string | null;
  active?: boolean | null;
}

export interface DueBirthday {
  studentId: string;
  studentName: string;
  coachId: string;
  age: number;
  year: number;
  dedupeKey: string;
  message: string;
}

/**
 * Quem faz aniversário hoje. Pausado e bloqueado manualmente continuam
 * lembrando (é lembrete pessoal do treinador); excluído/inativo, não.
 */
export function dueBirthdays(rows: BirthdayStudentRow[], todayISO: string): DueBirthday[] {
  const year = Number(todayISO.slice(0, 4));
  const due: DueBirthday[] = [];
  for (const row of rows) {
    if (row.active === false || !row.birth_date || !isBirthdayOn(row.birth_date, todayISO)) {
      continue;
    }
    const age = turningAge(row.birth_date, year);
    if (age === null) continue;
    due.push({
      studentId: row.id,
      studentName: row.full_name,
      coachId: row.coach_id,
      age,
      year,
      dedupeKey: birthdayDedupeKey(row.id, year),
      message: birthdayAlertMessage(row.full_name, age),
    });
  }
  return due;
}

/** Coluna/função do aniversário ainda não existe (SQL não executado). */
export function isBirthdaySetupMissing(
  error: { message?: string; code?: string } | null | undefined,
): boolean {
  if (!error) return false;
  const message = String(error.message || "").toLowerCase();
  return (
    message.includes("birth_date") ||
    message.includes("dedupe_key") ||
    (message.includes("update_my_health_profile") &&
      (message.includes("does not exist") ||
        message.includes("could not find") ||
        message.includes("schema cache") ||
        error.code === "PGRST202" ||
        error.code === "42883"))
  );
}
