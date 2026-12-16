// Provas do aluno: lógica pura (próxima prova alvo, contagem regressiva,
// validação do formulário e detecção da tabela ainda não criada).
// A prova alvo orienta o gerador de ciclo (ver generateCycle em domain.ts),
// mas o rascunho continua editável e só publica com aprovação do treinador.

export type RacePriority = "principal" | "secundaria";

export interface StudentRace {
  id: string;
  studentId: string;
  name: string;
  raceDate: string; // aaaa-mm-dd
  distanceKm: number;
  goalTime?: string;
  location?: string;
  priority: RacePriority;
  notes?: string;
  createdAt?: string;
}

export const racePriorityLabel: Record<RacePriority, string> = {
  principal: "Prova principal",
  secundaria: "Prova secundária",
};

/** Data aaaa-mm-dd como Date local ao meio-dia (sem virar o dia por fuso). */
export function parseRaceDate(value: string): Date | null {
  const match = String(value ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  if (date.getFullYear() !== Number(match[1]) || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) {
    return null;
  }
  return date;
}

export function toISODate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatRaceDate(value: string): string {
  const date = parseRaceDate(value);
  if (!date) return value;
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatDistanceKm(distanceKm: number): string {
  const value = Number(distanceKm);
  if (!Number.isFinite(value)) return "";
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Dias corridos de hoje até a prova (0 = hoje, negativo = já passou). */
export function daysUntilRace(raceDate: string, today = new Date()): number | null {
  const date = parseRaceDate(raceDate);
  if (!date) return null;
  return Math.round((startOfDay(date) - startOfDay(today)) / 86_400_000);
}

/**
 * Semanas que faltam contando a semana atual: prova daqui a 10 dias está
 * a 2 semanas de treino (esta semana + a semana da prova).
 */
export function weeksUntilRace(raceDate: string, today = new Date()): number | null {
  const days = daysUntilRace(raceDate, today);
  if (days === null) return null;
  if (days <= 0) return 0;
  return Math.ceil(days / 7);
}

export function raceCountdownLabel(raceDate: string, today = new Date()): string {
  const days = daysUntilRace(raceDate, today);
  if (days === null) return "";
  if (days < 0) return days === -1 ? "foi ontem" : `foi há ${-days} dias`;
  if (days === 0) return "é hoje!";
  if (days === 1) return "é amanhã!";
  const weeks = Math.floor(days / 7);
  const rest = days % 7;
  if (!weeks) return `faltam ${days} dias`;
  const weeksLabel = weeks === 1 ? "1 semana" : `${weeks} semanas`;
  if (!rest) return `faltam ${weeksLabel}`;
  return `faltam ${weeksLabel} e ${rest} ${rest === 1 ? "dia" : "dias"}`;
}

function byRaceDate(a: StudentRace, b: StudentRace): number {
  return a.raceDate < b.raceDate ? -1 : a.raceDate > b.raceDate ? 1 : a.name.localeCompare(b.name, "pt-BR");
}

export function racesForStudent(races: StudentRace[], studentId: string): StudentRace[] {
  return races.filter((race) => race.studentId === studentId).sort(byRaceDate);
}

export function upcomingRaces(races: StudentRace[], today = new Date()): StudentRace[] {
  return races
    .filter((race) => {
      const days = daysUntilRace(race.raceDate, today);
      return days !== null && days >= 0;
    })
    .sort(byRaceDate);
}

/**
 * Prova alvo do ciclo: a próxima prova principal futura; sem principal,
 * a prova futura mais próxima. Prova que já passou não mira ciclo novo.
 */
export function nextTargetRace(races: StudentRace[], today = new Date()): StudentRace | null {
  const upcoming = upcomingRaces(races, today);
  return upcoming.find((race) => race.priority === "principal") || upcoming[0] || null;
}

/** "Mirando: Meia de Taquara, 21,1 km em 12/04/2027 (faltam 8 semanas)" */
export function raceTargetLabel(race: StudentRace, today = new Date()): string {
  const weeks = weeksUntilRace(race.raceDate, today);
  const days = daysUntilRace(race.raceDate, today);
  let countdown = "";
  if (days === 0) countdown = "é hoje";
  else if (days === 1) countdown = "é amanhã";
  else if (weeks !== null && weeks > 0) countdown = weeks === 1 ? "falta 1 semana" : `faltam ${weeks} semanas`;
  return `Mirando: ${race.name}, ${formatDistanceKm(race.distanceKm)} km em ${formatRaceDate(race.raceDate)}${countdown ? ` (${countdown})` : ""}`;
}

/**
 * Pace alvo a partir do tempo alvo digitado: aceita "1h45", "1h45min",
 * "1:45:00", "45:00" e "45min". Sem tempo reconhecível, retorna "".
 */
export function goalPaceLabel(race: Pick<StudentRace, "distanceKm" | "goalTime">): string {
  const text = String(race.goalTime ?? "").trim().toLowerCase();
  const distance = Number(race.distanceKm);
  if (!text || !Number.isFinite(distance) || distance <= 0) return "";
  let totalSeconds: number | null = null;
  const colon = text.match(/^(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)$/);
  const hours = text.match(/^(\d{1,2})\s*h\s*([0-5]?\d)?\s*(?:min)?$/);
  const minutes = text.match(/^(\d{1,3})\s*(?:min|m)$/);
  if (colon) totalSeconds = Number(colon[1] || 0) * 3600 + Number(colon[2]) * 60 + Number(colon[3]);
  else if (hours) totalSeconds = Number(hours[1]) * 3600 + Number(hours[2] || 0) * 60;
  else if (minutes) totalSeconds = Number(minutes[1]) * 60;
  if (!totalSeconds || totalSeconds <= 0) return "";
  const paceSeconds = totalSeconds / distance;
  const paceMinutes = Math.floor(paceSeconds / 60);
  const paceRest = Math.round(paceSeconds % 60).toString().padStart(2, "0");
  const speed = (3600 / paceSeconds).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${paceMinutes}'${paceRest}/km · ${speed} km/h`;
}

export interface RaceFormInput {
  name: string;
  raceDate: string;
  distanceKm: string;
  goalTime: string;
  location: string;
  priority: RacePriority;
  notes: string;
}

/** Valida a prova digitada; distância aceita vírgula (ex.: 21,1). */
export function validateRaceInput(input: RaceFormInput): {
  race?: Omit<StudentRace, "id" | "studentId" | "createdAt">;
  error?: string;
} {
  const name = input.name.trim();
  if (!name) return { error: "Informe o nome da prova, por exemplo Meia Maratona de Taquara." };
  if (name.length > 120) return { error: "Nome da prova muito longo: no máximo 120 caracteres." };
  if (!parseRaceDate(input.raceDate)) return { error: "Informe a data da prova." };
  const distance = Number(String(input.distanceKm ?? "").trim().replace(/\s+/g, "").replace(",", "."));
  if (!Number.isFinite(distance) || distance <= 0 || distance > 300) {
    return { error: "Distância fora da faixa: informe em km, por exemplo 10 ou 21,1." };
  }
  const goalTime = input.goalTime.trim();
  const location = input.location.trim();
  const notes = input.notes.trim();
  if (goalTime.length > 30) return { error: "Tempo alvo muito longo: use algo como 1h45 ou 45:00." };
  if (location.length > 120) return { error: "Local muito longo: no máximo 120 caracteres." };
  if (notes.length > 500) return { error: "Observações muito longas: no máximo 500 caracteres." };
  return {
    race: {
      name,
      raceDate: input.raceDate,
      distanceKm: Math.round(distance * 100) / 100,
      goalTime: goalTime || undefined,
      location: location || undefined,
      priority: input.priority === "secundaria" ? "secundaria" : "principal",
      notes: notes || undefined,
    },
  };
}

/**
 * A tabela student_races só existe depois que o treinador executa o SQL
 * yesplay-provas.sql. Antes disso o PostgREST devolve erro de tabela
 * ausente (PGRST205/42P01) e o app mostra aviso amigável em vez de quebrar.
 */
export function isRacesTableMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const message = (error.message || "").toLowerCase();
  return message.includes("student_races")
    && (message.includes("does not exist")
      || message.includes("schema cache")
      || message.includes("could not find")
      || message.includes("not find"));
}
