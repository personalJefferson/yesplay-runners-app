import {
  daysUntilRace,
  formatDistanceKm,
  formatRaceDate,
  goalPaceLabel,
  parseRaceDate,
  raceTargetLabel,
  toISODate,
  type StudentRace,
} from "./races";
import { workoutTotalKm } from "./workoutDistance";

export type Frequency = 3 | 4 | 5;
export type WorkoutStatus = "pendente" | "feito" | "adaptado" | "nao-feito";
export type PaymentStatus = "pago" | "pendente" | "atrasado" | "bloqueado" | "pausado";

export interface Zone {
  pace: string;
  heartRate?: string;
  use: string;
}

export interface Student {
  id: string;
  name: string;
  email: string;
  phone: string;
  cpf?: string;
  profileId?: string;
  coachId?: string;
  monthlyFee?: number;
  manualBlock?: boolean;
  /** Pausado pelo treinador: histórico fica, sem mensalidade nem treino novo. */
  pausedAt?: string;
  /** Mês (AAAA-MM-01) em que a mensalidade volta após reativar. */
  billingResumeMonth?: string;
  /** Dia próprio de vencimento (1–28); null/ausente usa o dia geral. */
  billingDueDay?: number | null;
  /** Data de nascimento (aaaa-mm-dd), opcional e privada. */
  birthDate?: string;
  // Ficha de saúde (sensível: só o próprio aluno e o treinador veem)
  injuryHistory?: string;
  healthConditions?: string;
  weightKg?: number;
  heightCm?: number;
  bodyFatPercent?: number;
  asaasCustomerId?: string;
  frequency: Frequency;
  goal: string;
  level: "iniciante" | "intermediário" | "avançado";
  paymentStatus: PaymentStatus;
  paymentPaid?: boolean;
  zones: Record<"Z1" | "Z2" | "Z3" | "Z4" | "Z5", Zone>;
  targets: { distance: string; pace: string }[];
  planned: number;
  completed: number;
  /** Feitos no mês atual: é a contagem do ranking, que zera todo mês. */
  completedThisMonth?: number;
  adapted: number;
  streak: number;
  weeklyKm: number[];
  paceHistory: number[]; // segundos por km; menor é melhor
}

export interface Workout {
  id: string;
  studentId: string;
  week: number;
  weekday: string;
  title: string;
  type: string;
  description: string;
  distanceKm: number;
  status: WorkoutStatus;
  feedback?: string;
  effort?: number;
  pain?: string;
  actualKm?: number;
  actualPace?: string;
  /** Pace médio real do feedback, em segundos por km (avg_pace_seconds). */
  actualPaceSeconds?: number;
  /** Data prevista do treino (aaaa-mm-dd), quando conhecida. */
  scheduledOn?: string;
  /** Quando o aluno enviou o feedback (ISO), para ordenar a evolução. */
  feedbackAt?: string;
  /** Resumo do Strava quando o treino veio sincronizado, para o treinador verificar. */
  strava?: import("./strava").StravaWorkoutData;
  /** Resumo do Garmin quando o treino veio sincronizado, para o treinador verificar. */
  garmin?: import("./garmin").GarminWorkoutData;
  /** Resumo do Polar quando o treino veio sincronizado, para o treinador verificar. */
  polar?: import("./polar").PolarWorkoutData;
  /** Ciclo publicado ao qual o treino pertence (training_cycles). */
  cycleId?: string;
  cycleTitle?: string;
  cycleStartsOn?: string;
}

export interface CycleDraft {
  studentId: string;
  weeks: number;
  summary: string;
  workouts: Workout[];
  status: "rascunho" | "publicado";
  source: "regras-yesplay" | "ia" | "manual";
  /** Título do ciclo (ex.: importado do PDF de dezembro). */
  title?: string;
  /** Data de início do ciclo (aaaa-mm-dd), quando conhecida. */
  startsOn?: string;
  /** Data de fim da planilha (aaaa-mm-dd), quando Jefferson definiu o período. */
  endsOn?: string;
  /** Meta do período (km) e meses de preparação, quando gerado por meta. */
  goalKm?: number;
  goalMonths?: number;
  /** Foco da preparação: evoluir na distância ou melhorar o pace. */
  goalFocus?: "distancia" | "pace";
  /** Data da meta informada (aaaa-mm ou aaaa-mm-dd), quando houver. */
  goalDate?: string;
  /** Zonas recalculadas pela análise do mês, aplicadas a este rascunho. */
  adjustedZones?: Student["zones"];
  /** Frase do ajuste de zonas para Jefferson ver antes de aprovar. */
  zoneAdjustmentLabel?: string;
  /** Resumo por semana do período (fase, datas e volume) para o rascunho. */
  weekPlans?: { week: number; phase: string; startsOn: string; endsOn: string; volumeKm: number }[];
}

export interface CoachAlert {
  id: string;
  studentId?: string;
  studentName: string;
  kind: "feedback" | "dor" | "treino-perdido" | "evolução" | "atraso" | "pagamento" | "mensagem" | "novo-aluno" | "aniversario";
  message: string;
  when: string;
  urgent?: boolean;
  /** Alerta de novo aluno ainda não visto pelo treinador. */
  isNew?: boolean;
}

export interface HealthProfile {
  injuryHistory?: string;
  healthConditions?: string;
  weightKg?: number;
  heightCm?: number;
  bodyFatPercent?: number;
}

/** Aceita vírgula ou ponto decimal. Vazio -> null; texto inválido -> NaN. */
export function parseDecimalInput(value: string): number | null {
  const clean = String(value ?? "").trim().replace(/\s+/g, "").replace(",", ".");
  if (!clean) return null;
  return Number(clean);
}

export function calculateBmi(weightKg?: number | null, heightCm?: number | null): number | null {
  const weight = Number(weightKg);
  const height = Number(heightCm);
  if (!Number.isFinite(weight) || !Number.isFinite(height) || weight <= 0 || height <= 0) return null;
  const meters = height / 100;
  return Math.round((weight / (meters * meters)) * 10) / 10;
}

export function formatHealthNumber(value: number): string {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

export function healthSummary(student: HealthProfile): string {
  const parts: string[] = [];
  if (student.weightKg) parts.push(`${formatHealthNumber(student.weightKg)} kg`);
  if (student.heightCm) parts.push(`${formatHealthNumber(student.heightCm)} cm`);
  const bmi = calculateBmi(student.weightKg, student.heightCm);
  if (bmi) parts.push(`IMC ${formatHealthNumber(bmi)}`);
  if (student.bodyFatPercent) parts.push(`${formatHealthNumber(student.bodyFatPercent)}% de gordura`);
  return parts.join(" · ");
}

/**
 * Valida a ficha de saúde digitada (todos os campos opcionais).
 * Altura aceita cm (ex.: 175) ou metros (ex.: 1,75, convertido para cm).
 */
export function validateHealthProfile(input: {
  injuryHistory: string;
  healthConditions: string;
  weightKg: string;
  heightCm: string;
  bodyFatPercent: string;
}): { profile: HealthProfile; error?: string } {
  const weight = parseDecimalInput(input.weightKg);
  let height = parseDecimalInput(input.heightCm);
  const bodyFat = parseDecimalInput(input.bodyFatPercent);
  if (height !== null && Number.isFinite(height) && height >= 1 && height <= 2.5) height = Math.round(height * 100);
  if (weight !== null && (!Number.isFinite(weight) || weight < 20 || weight > 300)) {
    return { profile: {}, error: "Peso fora da faixa: informe entre 20 e 300 kg, ou deixe vazio." };
  }
  if (height !== null && (!Number.isFinite(height) || height < 100 || height > 250)) {
    return { profile: {}, error: "Altura fora da faixa: informe em cm, por exemplo 175, ou deixe vazio." };
  }
  if (bodyFat !== null && (!Number.isFinite(bodyFat) || bodyFat < 1 || bodyFat > 70)) {
    return { profile: {}, error: "Percentual de gordura fora da faixa: informe entre 1% e 70%, ou deixe vazio." };
  }
  return {
    profile: {
      injuryHistory: input.injuryHistory.trim() || undefined,
      healthConditions: input.healthConditions.trim() || undefined,
      weightKg: weight ?? undefined,
      heightCm: height ?? undefined,
      bodyFatPercent: bodyFat ?? undefined,
    },
  };
}

export const MONTHLY_FEE = 85;

export function studentFee(student: Pick<Student, "monthlyFee">): number {
  const fee = Number(student.monthlyFee);
  return Number.isFinite(fee) && fee > 0 ? fee : MONTHLY_FEE;
}

export function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
export const DUE_DAY = 10;
export const BLOCK_DAY = 25;
export const REMINDER_DAYS = [5, 10, 13, 17, 24] as const;

export type BillingAction =
  | "nenhuma"
  | "lembrete-antecipado"
  | "vencimento"
  | "atraso-3"
  | "atraso-7"
  | "ultimo-aviso"
  | "bloquear";

export function billingActionForDay(day: number, paid: boolean): BillingAction {
  if (paid) return "nenhuma";
  if (day >= BLOCK_DAY) return "bloquear";
  if (day === 24) return "ultimo-aviso";
  if (day === 17) return "atraso-7";
  if (day === 13) return "atraso-3";
  if (day === DUE_DAY) return "vencimento";
  if (day === 5) return "lembrete-antecipado";
  return "nenhuma";
}

export function billingState(date: Date, paid: boolean): {
  status: PaymentStatus;
  blocked: boolean;
  action: BillingAction;
  label: string;
} {
  const day = date.getDate();
  const action = billingActionForDay(day, paid);
  if (paid) return { status: "pago", blocked: false, action, label: "Mensalidade paga" };
  if (day >= BLOCK_DAY)
    return { status: "bloqueado", blocked: true, action, label: "Acesso bloqueado — pague para liberar" };
  if (day > DUE_DAY)
    return { status: "atrasado", blocked: false, action, label: `Em atraso — bloqueio no dia ${BLOCK_DAY}` };
  return { status: "pendente", blocked: false, action, label: `Vence dia ${DUE_DAY}` };
}

export function adherence(student: Pick<Student, "planned" | "completed" | "adapted">): number {
  if (student.planned <= 0) return 0;
  return Math.min(100, Math.round(((student.completed + student.adapted * 0.5) / student.planned) * 100));
}

/**
 * Treinos realizados dentro de um mês (aaaa-mm), para o ranking mensal:
 * feito e adaptado contam igual (decisão de Jefferson em 2026-12-26).
 *
 * O ranking zera todo mês (aprovado por Jefferson em 2026-12-28): sem
 * isso, quem entrou antes acumula uma vantagem que aluno novo nunca
 * alcança, mesmo fazendo todos os treinos. O histórico completo continua
 * na evolução e na adesão; aqui só conta o mês corrente. Treino feito sem
 * data (ciclo antigo) não entra, porque não dá para saber o mês dele.
 */
export function completedInMonth(
  workouts: Pick<Workout, "status" | "scheduledOn">[],
  monthISO: string,
): number {
  return workouts.filter(
    (workout) =>
      (workout.status === "feito" || workout.status === "adaptado") &&
      workout.scheduledOn?.startsWith(monthISO),
  ).length;
}

/** Rótulo do ranking: treino feito e adaptado contam igual, sem percentual. */
export function completedWorkoutsLabel(completedWorkouts: number): string {
  return completedWorkouts === 1 ? "1 treino realizado" : `${completedWorkouts} treinos realizados`;
}

/**
 * Ranking único, todos juntos, pela quantidade de treinos realizados no
 * mês corrente: feito e adaptado contam igual (decisão de Jefferson em
 * 2026-12-26 — quem adaptou não deixou de treinar) e o ranking zera todo
 * mês (aprovado em 2026-12-28). Sequência desempata (ela já conta
 * adaptado como treino realizado) e, persistindo o empate, o nome em
 * pt-BR. Sem a contagem do mês (demonstração), cai para o total de
 * feitos + adaptados.
 */
export function rankStudents<T extends Pick<Student, "completed" | "completedThisMonth" | "streak" | "name"> & { adapted?: number; pausedAt?: string | null }>(
  students: T[],
): (T & { completedWorkouts: number; position: number })[] {
  // Aluno pausado sai do ranking enquanto estiver pausado; o histórico
  // de feitos continua guardado e volta com ele ao reativar.
  return students.filter((student) => !student.pausedAt)
    .map((student) => ({ ...student, completedWorkouts: student.completedThisMonth ?? student.completed + (student.adapted ?? 0) }))
    .sort(
      (a, b) =>
        b.completedWorkouts - a.completedWorkouts ||
        b.streak - a.streak ||
        a.name.localeCompare(b.name, "pt-BR"),
    )
    .map((student, index) => ({ ...student, position: index + 1 }));
}

type ZoneKey = "Z1" | "Z2" | "Z3" | "Z4" | "Z5";

/** Pace cadastrado da zona, ou "" quando o aluno ainda não tem zonas (nunca inventa pace). */
function zonePace(zones: Student["zones"], key: ZoneKey): string {
  const pace = String(zones?.[key]?.pace ?? "").trim();
  return pace && pace !== "—" && pace !== "-" ? pace : "";
}

function formatSpeed(kmh: number): string {
  return kmh.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/**
 * Velocidade (km/h) correspondente a um pace ou faixa de pace.
 * Aceita "6'15–5'35", "6:00–6:30", "5'30" e "≤4'20".
 * Pace mais rápido vira velocidade maior, então a faixa sai invertida e ordenada:
 * "6:00–6:30" -> "9,2–10,0 km/h". Sem pace reconhecível, retorna "".
 */
export function speedLabelForPace(pace: string): string {
  const text = String(pace ?? "").trim();
  const matches = [...text.matchAll(/(\d{1,2})[':](\d{2})/g)];
  if (!matches.length) return "";
  const speeds = matches
    .map((m) => 60 / (Number(m[1]) + Number(m[2]) / 60))
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (!speeds.length) return "";
  const min = formatSpeed(speeds[0]);
  const max = formatSpeed(speeds[speeds.length - 1]);
  if (text.startsWith("≤") || text.startsWith("<")) return `≥${max} km/h`;
  if (text.startsWith("≥") || text.startsWith(">")) return `≤${min} km/h`;
  return min === max ? `${min} km/h` : `${min}–${max} km/h`;
}

export interface CalculatedZones {
  z1: string;
  z2: string;
  z3: string;
  z4: string;
  z5: string;
}

function formatZonePace(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}'${seconds}`;
}

function roundTo5(seconds: number): number {
  return Math.round(seconds / 5) * 5;
}

/**
 * Calcula Z1–Z4 a partir da Z5, no espaçamento das planilhas do Jefferson.
 *
 * Tabelas reais dele (pace lento–rápido):
 * - Planilha de 3 dias: Z1 8'48–7'20, Z2 7'20–6'17, Z3 6'17–5'30,
 *   Z4 5'30–4'53, Z5 4'53–4'24 (zonas largas, proporcionais à velocidade).
 * - Planilha avançada de 4 dias: Z1 6'15–5'35, Z2 5'30–5'05, Z3 5'00–4'40,
 *   Z4 4'34–4'21, Z5 ≤4'20 (faixa de treino 4'20–4'10; zonas estreitas).
 *
 * Como os espaçamentos diferem, a regra usa a MÉDIA da largura de cada zona
 * nas duas planilhas, como percentual do pace de entrada da Z5 (o limite
 * lento dela), para escalar com o nível do aluno:
 * larguras médias Z4 8,8%, Z3 11,9%, Z2 15,6%, Z1 22,7% (Z5: 6,9%).
 * Limites acumulados a partir da entrada da Z5: x1,088 / x1,207 / x1,362 / x1,589.
 * Limites arredondados para múltiplos de 5 segundos.
 *
 * Aceita pace único ("4'30", "4:30", "≤4'20" = limite lento da Z5) ou faixa
 * ("4'30–4'10", mantida como Z5). Os campos seguem editáveis na mão depois.
 */
export function calculateZonesFromZ5(input: string): { zones?: CalculatedZones; error?: string } {
  const invalid = {
    error: "Pace da Z5 inválido: digite como 4'30 ou a faixa 4'30–4'10 e toque em Calcular zonas pela Z5.",
  };
  const text = String(input ?? "").trim().replace(/\/km/gi, "");
  if (!text || /[^\d\s'’:≤<>–—\-/a]/i.test(text)) return invalid;
  const matches = [...text.matchAll(/(\d{1,2})['’:](\d{2})/g)];
  if (!matches.length || matches.length > 2) return invalid;
  const paces = matches.map((m) => Number(m[1]) * 60 + Number(m[2]));
  if (matches.some((m) => Number(m[2]) >= 60)) return invalid;
  if (paces.some((pace) => pace < 120 || pace > 720)) {
    return { error: "Pace da Z5 fora da faixa: informe entre 2'00 e 12'00 por km." };
  }
  const slow = Math.max(...paces); // limite lento da Z5 = entrada da zona
  let fast = Math.min(...paces);
  if (paces.length === 2 && (slow - fast <= 0 || slow - fast > 90)) return invalid;
  if (paces.length === 1) fast = Math.min(roundTo5(slow * 0.9313), slow - 5);

  const boundaries: number[] = [];
  for (const multiplier of [1.0881, 1.2068, 1.3624, 1.5895]) {
    const previous = boundaries.length ? boundaries[boundaries.length - 1] : slow;
    boundaries.push(Math.max(roundTo5(slow * multiplier), previous + 5));
  }
  const [z4Slow, z3Slow, z2Slow, z1Slow] = boundaries;
  const range = (rangeSlow: number, rangeFast: number) =>
    `${formatZonePace(rangeSlow)}–${formatZonePace(rangeFast)}`;
  return {
    zones: {
      z1: range(z1Slow, z2Slow),
      z2: range(z2Slow, z3Slow),
      z3: range(z3Slow, z4Slow),
      z4: range(z4Slow, slow),
      z5: range(slow, fast),
    },
  };
}

/** " (pace/km · velocidade)" para colar depois da zona; vazio sem zona cadastrada. */
export function zp(zones: Student["zones"], key: ZoneKey): string {
  const pace = zonePace(zones, key);
  if (!pace) return "";
  const speed = speedLabelForPace(pace);
  return speed ? ` (${pace}/km · ${speed})` : ` (${pace}/km)`;
}

/** Faixa combinada, ex.: Z1/Z2 (6'15–5'35 a 5'30–5'05/km · 9,6–11,8 km/h). */
export function zpRange(zones: Student["zones"], from: ZoneKey, to: ZoneKey): string {
  const a = zonePace(zones, from);
  const b = zonePace(zones, to);
  if (!a && !b) return "";
  if (!a || !b) return zp(zones, a ? from : to);
  const speed = speedLabelForPace(`${a} ${b}`);
  return speed ? ` (${a} a ${b}/km · ${speed})` : ` (${a} a ${b}/km)`;
}

/**
 * Treino forte/qualidade montado em blocos, no formato do Jefferson:
 * Bloco 1 educativos, Bloco 2 aquecimento, Bloco 3 treino alvo
 * (parte principal) e Bloco 4 desaquecimento. Um bloco por linha,
 * no formato do Jefferson: distância primeiro, zona em segundo e
 * parênteses só no pace e velocidade (ex.: "5km Z1 (pace · velocidade)").
 * para o aluno ver separado e o rascunho seguir editável em texto livre.
 * Pace e velocidade aparecem em todas as zonas com zonas cadastradas.
 */
export function strongWorkout(zones: Student["zones"], target: string): string {
  return [
    "Bloco 1 · Educativos: educativos técnicos + mobilidade + 3x200m acelerações.",
    `Bloco 2 · Aquecimento: 1km Z1${zp(zones, "Z1")} + 400m Z1${zp(zones, "Z1")}.`,
    `Bloco 3 · Treino alvo: ${target}`,
    `Bloco 4 · Desaquecimento: 1km Z1${zp(zones, "Z1")}.`,
  ].join("\n");
}

function workout(
  studentId: string,
  week: number,
  weekday: string,
  title: string,
  type: string,
  description: string,
  distanceKm: number,
): Workout {
  return {
    id: `${studentId}-s${week}-${weekday.toLowerCase()}-${type}`,
    studentId,
    week,
    weekday,
    title,
    type,
    description,
    distanceKm,
    status: "pendente",
  };
}

const WEEKDAY_NAMES = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

function mondayOf(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}


/** Meta em km escrita no objetivo do aluno ("fazer até 5 km", "primeiros 10 km"). */
export function parseGoalKmFromText(goal: string): number | null {
  const match = String(goal ?? "").toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(?:km|k\b)/);
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  return Number.isFinite(value) && value >= 3 && value <= 100 ? value : null;
}

/** Teto seguro do longão de sábado para cada meta (interpolado). */
export function longRunCapKm(goalKm: number): number {
  const points: [number, number][] = [[5, 8], [10, 14], [21, 18.5], [42, 31]];
  if (goalKm <= points[0][0]) return Math.max(6, Math.round(goalKm * 1.6 * 2) / 2);
  for (let i = 1; i < points.length; i += 1) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    if (goalKm <= x2) return Math.round((y1 + ((goalKm - x1) / (x2 - x1)) * (y2 - y1)) * 2) / 2;
  }
  return 32;
}

export interface TrainingCaps {
  /** Teto de volume semanal (km) por nível + meta. */
  weeklyCapKm: number;
  /** Volume semanal padrão quando não há feedback nem planejado. */
  baseWeeklyKm: number;
  /** Teto do longão de sábado (km) por nível + meta. */
  longCapKm: number;
  /** Longão da primeira semana (km): iniciante começa baixo. */
  longStartKm: number;
  /** Teto de uma sessão forte/ritmo (km). */
  strongCapKm: number;
  /** Teto de uma rodagem leve (km). */
  easyCapKm: number;
}

/**
 * Tetos por nível + meta, valendo em todos os caminhos da Criação de
 * treinos (com meta e meses, sem meta, sem feedback, base planejada
 * alta). Sem isso, aluna iniciante com meta de 5 km recebia longo de
 * 15 km do padrão antigo (relato de Jefferson em 2026-12-16): o ciclo
 * sem meta ignorava nível e objetivo, e a base do modelo era alta.
 * Avançado sem meta curta mantém os volumes de sempre.
 */
export function trainingCaps(
  level: Student["level"],
  frequency: Frequency,
  goalKm?: number | null,
): TrainingCaps {
  const goal = goalKm && goalKm > 0 ? goalKm : null;
  const weeklyByLevel = {
    iniciante: { 3: 20, 4: 24, 5: 28 },
    "intermediário": { 3: 36, 4: 48, 5: 56 },
    "avançado": { 3: 48, 4: 62, 5: 72 },
  }[level][frequency];
  const weeklyByGoal = !goal ? Infinity
    : goal <= 5 ? { iniciante: 20, "intermediário": 26, "avançado": 48 }[level]
    : goal <= 10 ? { iniciante: 24, "intermediário": 36, "avançado": 44 }[level]
    : goal <= 21 ? { iniciante: 32, "intermediário": 52, "avançado": 62 }[level]
    : Infinity;
  const baseWeeklyKm = {
    iniciante: { 3: 10, 4: 13, 5: 16 },
    "intermediário": { 3: 18, 4: 26, 5: 32 },
    "avançado": { 3: 24, 4: 36, 5: 44 },
  }[level][frequency];
  const longByLevel = level === "iniciante"
    ? (!goal ? 10 : goal <= 5 ? 8 : goal <= 10 ? 10 : goal <= 21 ? 14 : 20)
    : level === "intermediário"
      ? (!goal ? 16 : goal <= 5 ? 8 : goal <= 10 ? 12 : goal <= 21 ? 17 : 24)
      : (!goal ? 20 : goal <= 3 ? 10 : goal <= 5 ? 12 : longRunCapKm(goal));
  const longCapKm = level === "avançado" && goal && goal <= 5
    ? longByLevel
    : Math.min(longByLevel, goal ? longRunCapKm(goal) : Infinity);
  const longStartKm = Math.min(longCapKm, level === "iniciante"
    ? (!goal ? 5 : goal <= 5 ? 4 : goal <= 10 ? 5 : goal <= 21 ? 7 : 8)
    : level === "intermediário"
      ? (!goal ? 10 : goal <= 5 ? 6 : goal <= 10 ? 8 : goal <= 21 ? 11 : 13)
      : (!goal ? (frequency === 3 ? 15 : 16) : goal <= 3 ? 8 : goal <= 5 ? 8 : goal <= 10 ? 10 : goal <= 21 ? 15 : 18));
  return {
    weeklyCapKm: Math.min(weeklyByLevel, weeklyByGoal),
    baseWeeklyKm,
    longCapKm,
    longStartKm,
    strongCapKm: level === "iniciante" ? (goal && goal <= 5 ? 5 : 6) : level === "intermediário" ? 7.5 : 10,
    easyCapKm: level === "iniciante" ? 5 : level === "intermediário" ? 7 : 8,
  };
}

export function generateCycle(input: {
  student: Student;
  weeks?: number;
  longKm?: number;
  feedbackNote?: string;
  /** Prova alvo do aluno (próxima prova principal). Sem prova, ciclo como sempre. */
  race?: StudentRace | null;
  /** Início do ciclo (aaaa-mm-dd); padrão hoje. A semana 1 é a semana dessa data. */
  startsOn?: string;
  /** Maior distância que o aluno corre hoje (km): longo inicial nasce aí ou abaixo. */
  currentKm?: number | null;
  /**
   * Fim da planilha (aaaa-mm-dd), pedido de Jefferson em 2026-12-18:
   * com início e fim, gera só os treinos dentro do intervalo (ex.:
   * resto de dezembro), mantendo os dias do modelo e omitindo os
   * treinos fora do período, sem completar 4–5 semanas.
   */
  endsOn?: string;
  /** Foco distância: qualidade controlada em Z2/Z3, sem forçar pace. */
  focus?: "distancia" | "pace";
}): CycleDraft {
  const { student } = input;
  const exactStart = input.startsOn && parseRaceDate(input.startsOn) ? input.startsOn.slice(0, 10) : null;
  const exactEnd = input.endsOn && parseRaceDate(input.endsOn) ? input.endsOn.slice(0, 10) : null;
  if (input.endsOn && !exactEnd) throw new Error("Data de fim da planilha inválida: confira o dia, o mês e o ano.");
  if (exactEnd && exactStart && exactEnd < exactStart) {
    throw new Error("A data de fim da planilha está antes da data de início: ajuste as datas e gere de novo.");
  }
  const distanceFocus = input.focus === "distancia";
  const z = student.zones;

  // Prova alvo: só mira o ciclo se ainda vai acontecer. A semana da prova
  // vira semana leve (taper) com a prova como treino alvo do dia dela, sem
  // longo pesado na véspera; prova logo depois do ciclo alivia a última
  // semana; prova distante vira etapa de construção, com o longo subindo
  // de forma gradual (teto maior, progressão de 1 km/semana como sempre).
  const cycleStart = (input.startsOn && parseRaceDate(input.startsOn)) || new Date();
  const race = input.race && (daysUntilRace(input.race.raceDate, cycleStart) ?? -1) >= 0 ? input.race : null;
  const raceDate = race ? parseRaceDate(race.raceDate) : null;
  const cycleMonday = mondayOf(cycleStart);
  const weeks = exactEnd
    ? Math.max(1, Math.floor((mondayOf(parseRaceDate(exactEnd)!).getTime() - cycleMonday.getTime()) / (7 * 86_400_000)) + 1)
    : input.weeks ?? (student.frequency === 3 ? 4 : 5);
  const raceWeek = raceDate
    ? Math.floor((raceDate.getTime() - cycleMonday.getTime()) / (7 * 86_400_000)) + 1
    : 0;
  const raceWeekdayIndex = raceDate ? (raceDate.getDay() + 6) % 7 : -1;
  // Tetos por nível + meta valem também sem meta preenchida: a meta sai
  // da prova alvo ou do objetivo escrito ("fazer até 5 km"). Iniciante
  // nunca recebe o longo padrão de 15/16 km, mesmo sem feedback.
  // Objetivo escrito só limita iniciante/intermediário; avançado sem
  // prova mantém o método das planilhas (longo 15–20 km). Prova/meta
  // explícita limita todos os níveis.
  const goalKm = race?.distanceKm ??
    (student.level === "avançado" ? null : parseGoalKmFromText(student.goal));
  const caps = trainingCaps(student.level, student.frequency, goalKm);
  // "Hoje corre até X km": longo inicial nesse patamar ou abaixo.
  // Iniciante sem esse dado começa conservador, em 3 km.
  const neverRan = input.currentKm === 0;
  const currentKm = input.currentKm && input.currentKm > 0 ? input.currentKm : null;
  const longCeilingStart = neverRan ? 2 : currentKm ?? (student.level === "iniciante" ? 3 : Infinity);
  const baseLong = Math.min(input.longKm ?? caps.longStartKm, caps.longCapKm, longCeilingStart);
  if (neverRan || currentKm || student.level === "iniciante") {
    const sessionCap = neverRan ? 3 : (currentKm ?? 3) + 1;
    caps.strongCapKm = Math.min(caps.strongCapKm, sessionCap);
    caps.easyCapKm = Math.min(caps.easyCapKm, sessionCap);
  }
  const effectiveBaseLong = baseLong;
  const fmtKm = (value: number) =>
    (Math.round(value * 10) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const strongRotation = [
    {
      title: "Intervalado forte",
      type: "intervalado",
      description: strongWorkout(z, `7x1.000m Z4${zp(z, "Z4")} com [2' trote Z1${zp(z, "Z1")}].`),
      km: 9,
    },
    {
      title: "Fartlek",
      type: "fartlek",
      description: strongWorkout(z, `8x (3' Z4/Z5${zpRange(z, "Z4", "Z5")} / 2' trote Z2${zp(z, "Z2")}).`),
      km: 9,
    },
    {
      title: "Progressivo",
      type: "progressivo",
      description: strongWorkout(z, `8km: 3km Z2${zp(z, "Z2")} + 3km Z3${zp(z, "Z3")} + 2km Z4${zp(z, "Z4")}.`),
      km: 9,
    },
    {
      title: "Força em lombas",
      type: "lombas",
      description: strongWorkout(z, `10x250m Z5, lomba,${zp(z, "Z5")} com [250m descida trote Z1${zp(z, "Z1")}] + fortalecimento.`),
      km: 7,
    },
    {
      title: "Intervalado de velocidade",
      type: "intervalado",
      description: strongWorkout(z, `6x800m Z5${zp(z, "Z5")} com [2' trote Z1${zp(z, "Z1")}].`),
      km: 8,
    },
  ];
  const rhythmRotation = [
    {
      title: "Progressivo de ritmo",
      type: "progressivo",
      description: strongWorkout(z, `8km: 2km Z2${zp(z, "Z2")} + 3km Z3${zp(z, "Z3")} + 3km Z3→Z4${zpRange(z, "Z3", "Z4")}.`),
      km: 10,
    },
    {
      title: "Lombas de potência",
      type: "lombas",
      description: strongWorkout(z, `8x250m Z5, subida,${zp(z, "Z5")}, com [250m descida trote Z1${zp(z, "Z1")}] + 3km Z2${zp(z, "Z2")}.`),
      km: 9,
    },
    {
      title: "Ritmado",
      type: "ritmado",
      description: strongWorkout(z, `8km Z3${zp(z, "Z3")}, contínuo.`),
      km: 10,
    },
    {
      title: "Progressivo curto",
      type: "progressivo",
      description: strongWorkout(z, `6km: 2km Z2${zp(z, "Z2")} + 2km Z3${zp(z, "Z3")} + 2km Z4${zp(z, "Z4")}.`),
      km: 8,
    },
    {
      title: "Simulado de ritmo",
      type: "simulado",
      description: strongWorkout(z, `2x4km Z4${zp(z, "Z4")} com [3' trote Z1${zp(z, "Z1")}]. Reavaliação do ciclo.`),
      km: 10,
    },
  ];

  // Quando o teto do nível/meta corta a sessão, a descrição acompanha a
  // distância (nada de "7x1.000 m" num treino de 5 km de iniciante).
  const scaledStrong = (type: string, km: number): string => {
    const reps = Math.max(3, Math.min(10, Math.round(km - 2.4)));
    if (type === "intervalado") return strongWorkout(z, `${reps}x1.000m Z4${zp(z, "Z4")} com [2' trote Z1${zp(z, "Z1")}].`);
    if (type === "fartlek") return strongWorkout(z, `${reps}x (2' Z4${zp(z, "Z4")} / 2' trote Z2${zp(z, "Z2")}).`);
    if (type === "lombas") return strongWorkout(z, `${Math.max(4, reps)}x200m Z5, lomba,${zp(z, "Z5")} com [250m descida trote Z1${zp(z, "Z1")}] + fortalecimento leve.`);
    if (type === "ritmado") return strongWorkout(z, `${fmtKm(km)}km Z3${zp(z, "Z3")}, contínuo, sem forçar.`);
    if (type === "simulado") return strongWorkout(z, `${fmtKm(Math.max(3, km - 2.4))}km Z4${zp(z, "Z4")} como reavaliação, sem forçar.`);
    return strongWorkout(z, `${fmtKm(km)}km Z2${zp(z, "Z2")} → Z3/Z4${zpRange(z, "Z3", "Z4")}, progressivo.`);
  };
  const capSession = (session: { title: string; type: string; description: string; km: number }) => {
    const km = Math.min(session.km, caps.strongCapKm);
    return { ...session, km, description: km < session.km ? scaledStrong(session.type, km) : session.description };
  };

  const workouts: Workout[] = [];
  for (let week = 1; week <= weeks; week += 1) {
    // Período com data de fim: recorte curto (resto do mês) não força
    // semana de recuperação nem fechamento de ciclo longo.
    const recovery = exactEnd ? week % 4 === 0 && week < weeks : weeks === 4 ? week === 3 : week === 4;
    const finalWeek = week === weeks;
    const longStep = student.level === "iniciante" ? 0.5 : 1;
    const longKm = recovery
      ? Math.max(3, Math.min(caps.longCapKm, effectiveBaseLong - 1))
      : Math.min(caps.longCapKm, effectiveBaseLong + Math.max(0, week - 1) * longStep);
    let strong = capSession(strongRotation[(week - 1) % strongRotation.length]);
    let rhythm = capSession(rhythmRotation[(week - 1) % rhythmRotation.length]);
    if (distanceFocus) {
      strong = { title: "Progressivo controlado", type: "progressivo", km: strong.km,
        description: strongWorkout(z, `${fmtKm(strong.km)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")}, progressivo controlado, sem forçar o ritmo. O foco é evoluir na distância.`) };
      rhythm = { title: "Ritmado confortável", type: "ritmado", km: rhythm.km,
        description: strongWorkout(z, `${fmtKm(rhythm.km)}km Z2/Z3${zpRange(z, "Z2", "Z3")}, contínuo, ritmo confortável do começo ao fim.`) };
    } else if (exactEnd && rhythm.type === "simulado") {
      // Recorte com data de fim não vira simulado de fechamento.
      rhythm = { title: "Progressivo de ritmo", type: "progressivo", km: rhythm.km,
        description: strongWorkout(z, `${fmtKm(rhythm.km)}km: 2km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")} → Z4${zpRange(z, "Z3", "Z4")}.`) };
    }
    const easyKm = Math.min(8, caps.easyCapKm);
    const recoveryEasyKm = Math.min(6, caps.easyCapKm);

    if (student.frequency === 3) {
      workouts.push(
        workout(student.id, week, "Segunda", recovery ? "Progressivo de recuperação" : strong.title, strong.type,
          recovery ? strongWorkout(z, `${fmtKm(Math.min(8, caps.strongCapKm))}km Z2${zp(z, "Z2")} → ${distanceFocus ? `Z3${zp(z, "Z3")}` : `Z4${zp(z, "Z4")}`}, controlado, sem forçar.`) : strong.description,
          recovery ? Math.min(8, caps.strongCapKm) : strong.km),
        workout(student.id, week, "Quarta", recovery ? "Rodagem regenerativa" : "Rodagem leve", "rodagem-leve",
          recovery
            ? `${fmtKm(recoveryEasyKm)}km Z1/Z2${zpRange(z, "Z1", "Z2")} + mobilidade.`
            : `${fmtKm(easyKm)}km Z2${zp(z, "Z2")} + educativos técnicos.` +
              (student.level === "iniciante" ? " Pode alternar trote e caminhada para completar sem forçar." : ""),
            recovery ? recoveryEasyKm : easyKm),
        workout(student.id, week, "Sábado", recovery ? "Longo leve" : "Longo progressivo", "longo",
          recovery
            ? `1km Z1${zp(z, "Z1")} + ${fmtKm(longKm - 1)}km Z2${zp(z, "Z2")}. Todo confortável.`
            : distanceFocus
              ? `1km Z1${zp(z, "Z1")} + ${fmtKm(longKm - 1)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")} se estiver bem = ${fmtKm(longKm)}km. Sem se preocupar com o pace: completar a distância é o objetivo.`
              : `1km Z1${zp(z, "Z1")} + ${fmtKm(longKm - 1)}km Z2/Z3${zpRange(z, "Z2", "Z3")} → Z4${zp(z, "Z4")} = ${fmtKm(longKm)}km.`, longKm),
      );
    } else {
      workouts.push(
        workout(student.id, week, "Segunda", "Rodagem leve de regeneração", "rodagem-leve",
          `${fmtKm(easyKm)}km Z1${zp(z, "Z1")} + 4x100m acelerações progressivas${recovery ? " + mobilidade" : ""}.`, easyKm),
        workout(student.id, week, "Terça", recovery ? "Fartlek leve" : strong.title, strong.type,
          recovery ? strongWorkout(z, distanceFocus ? `6x (2' Z3${zp(z, "Z3")} / 2' trote Z1${zp(z, "Z1")}), tudo controlado.` : `${student.level === "iniciante" ? 4 : 6}x (2' Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' trote Z1${zp(z, "Z1")}).`) : strong.description,
          recovery ? Math.min(7, caps.strongCapKm) : strong.km),
      );
      if (student.frequency === 5) {
        workouts.push(
          workout(student.id, week, "Quarta", "Rodagem leve Z1/Z2", "rodagem-leve",
            `${fmtKm(recovery ? recoveryEasyKm : easyKm)}km Z1/Z2${zpRange(z, "Z1", "Z2")} + mobilidade.`,
            recovery ? recoveryEasyKm : easyKm),
        );
      }
      workouts.push(
        workout(student.id, week, "Quinta", rhythm.title, rhythm.type, rhythm.description, rhythm.km),
        workout(student.id, week, "Sábado", recovery ? "Longo leve" : finalWeek && !exactEnd ? "Longo em blocos fortes" : "Longo progressivo", "longo",
          recovery
            ? `1km Z1${zp(z, "Z1")} + ${fmtKm(longKm - 1)}km Z2${zp(z, "Z2")}. Recuo planejado.`
            : distanceFocus
              ? `1km Z1${zp(z, "Z1")} + ${fmtKm(longKm - 1)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")} se estiver bem = ${fmtKm(longKm)}km. Sem se preocupar com o pace: completar a distância é o objetivo.`
              : `1km Z1${zp(z, "Z1")} + ${fmtKm(longKm - 1)}km Z2/Z3${zpRange(z, "Z2", "Z3")} → Z4${zpRange(z, "Z3", "Z4")} nos trechos finais = ${fmtKm(longKm)}km.`, longKm),
      );
    }
  }

  if (neverRan) {
    // Quem nunca correu começa em minutos/metros, alternando trote leve
    // e caminhada, sem treino forte em Z4/Z5; a proporção de trote sobe
    // semana a semana até o trote contínuo leve.
    for (const item of workouts) {
      const ratio = item.week <= 1 ? "1 min trotando + 2 min caminhando"
        : item.week === 2 ? "2 min trotando + 1 min caminhando"
        : item.week === 3 ? "4 min trotando + 1 min caminhando"
        : "trote contínuo bem leve, caminhando só se precisar";
      const minutes = Math.round(item.distanceKm * 9);
      item.title = item.type === "longo" ? "Corre e caminha (o mais longo da semana)" : "Corre e caminha";
      item.type = "corre-caminha";
      item.description =
        `${minutes}min alternando ${ratio}, ritmo de conversa, ` +
        `total de aproximadamente ${fmtKm(item.distanceKm * 1000)}m. Sem forçar: terminar querendo voltar.`;
    }
  }

  // Ajuste da prova alvo sobre o ciclo montado pelo método.
  let raceNote = "";
  if (race && raceDate && raceWeek >= 1 && raceWeek <= weeks && (!exactEnd || race.raceDate <= exactEnd)) {
    const goalPace = goalPaceLabel(race);
    const raceWorkout = workout(
      student.id, raceWeek, WEEKDAY_NAMES[raceWeekdayIndex],
      `Prova alvo: ${race.name}`, "prova",
      [
        "Bloco 1 · Educativos: mobilidade + 3x100m acelerações progressivas, sem forçar.",
        race.distanceKm >= 21
          ? `Bloco 2 · Aquecimento: 800m Z1${zp(z, "Z1")}, só para soltar as pernas.`
          : `Bloco 2 · Aquecimento: 1km Z1${zp(z, "Z1")} + 400m Z1${zp(z, "Z1")}.`,
        `Bloco 3 · Treino alvo: PROVA ${race.name} — ${formatDistanceKm(race.distanceKm)}km` +
          `${race.location ? ` em ${race.location}` : ""}` +
          `${race.goalTime ? `, tempo alvo ${race.goalTime}${goalPace ? ` (${goalPace})` : ""}` : ""}. ` +
          "Largar controlado, guardar energia para a segunda metade e fechar forte.",
        `Bloco 4 · Desaquecimento: 10min caminhada/trote Z1${zp(z, "Z1")}, hidratar e se alimentar.`,
      ].join("\n"),
      race.distanceKm,
    );
    const taperWeek = workouts
      .filter((item) => item.week === raceWeek)
      .map((item): Workout => {
        const index = WEEKDAY_NAMES.indexOf(item.weekday);
        if (index === raceWeekdayIndex) return raceWorkout;
        if (index === raceWeekdayIndex - 1) {
          return {
            ...item, title: "Descanso ou ativação leve", type: "descanso", distanceKm: 3,
            description: `Descanso total ou, se preferir, 3km Z1${zp(z, "Z1")} + mobilidade. Amanhã é dia de prova: nada de forçar.`,
          };
        }
        if (index > raceWeekdayIndex) {
          return {
            ...item, title: "Rodagem regenerativa pós-prova", type: "rodagem-leve",
            distanceKm: Math.min(5, caps.easyCapKm),
            description: `${fmtKm(Math.min(5, caps.easyCapKm))}km Z1${zp(z, "Z1")} + mobilidade. Soltar as pernas depois da prova.`,
          };
        }
        return {
          ...item, title: "Rodagem leve pré-prova", type: "rodagem-leve",
          distanceKm: Math.min(5, caps.easyCapKm),
          description: `${fmtKm(Math.min(5, caps.easyCapKm))}km Z1/Z2${zpRange(z, "Z1", "Z2")} + educativos técnicos + 4x100m acelerações progressivas. Semana da prova: guardar energia.`,
        };
      });
    if (!taperWeek.some((item) => item.type === "prova")) taperWeek.push(raceWorkout);
    taperWeek.sort((a, b) => WEEKDAY_NAMES.indexOf(a.weekday) - WEEKDAY_NAMES.indexOf(b.weekday));
    const firstIndex = workouts.findIndex((item) => item.week === raceWeek);
    const rest = workouts.filter((item) => item.week !== raceWeek);
    workouts.splice(0, workouts.length, ...rest.slice(0, firstIndex), ...taperWeek, ...rest.slice(firstIndex));
    raceNote =
      ` A semana ${raceWeek} é a semana da prova: treinos leves (taper), sem longo pesado na véspera, ` +
      `e a prova entra como treino alvo do dia dela${raceWeek === weeks ? "; o simulado/reavaliação do fechamento vira a própria prova" : ""}.`;
  } else if (race && raceWeek === weeks + 1 && !exactEnd) {
    // Prova logo depois do ciclo: a última semana já alivia (taper).
    for (let i = 0; i < workouts.length; i += 1) {
      const item = workouts[i];
      if (item.week !== weeks) continue;
      if (item.type === "longo") {
        const km = Math.max(3, Math.min(caps.longCapKm, baseLong - (student.level === "iniciante" ? 1 : 3)));
        workouts[i] = {
          ...item, title: "Longo leve pré-prova", distanceKm: km,
          description: `1km Z1${zp(z, "Z1")} + ${fmtKm(km - 1)}km Z2${zp(z, "Z2")}. Todo confortável: a prova é na semana que vem.`,
        };
      } else if (item.type !== "rodagem-leve") {
        const km = Math.min(7, caps.strongCapKm);
        workouts[i] = {
          ...item, title: "Treino controlado pré-prova", distanceKm: km,
          description: strongWorkout(z, `${fmtKm(Math.max(3, km - 1))}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")}, controlado, sem forçar. Semana que vem tem prova.`),
        };
      }
    }
    raceNote = " A prova cai logo depois deste ciclo: a última semana já alivia (taper) para chegar descansado, sem longo pesado.";
  } else if (race && exactEnd && race.raceDate > exactEnd) {
    raceNote =
      ` ⚠️ A planilha termina antes da prova (${race.name} em ${formatRaceDate(race.raceDate)}): ` +
      "este recorte é só construção até a data de fim, sem polimento nem treino alvo da prova.";
  } else if (race) {
    raceNote =
      ` Este ciclo é etapa de construção rumo à prova, com o longo subindo de forma gradual, sem saltos; ` +
      "a semana da prova (taper) entra no ciclo em que ela cair.";
  }

  // Data prevista de cada treino (segunda da semana 1 + semana/dia):
  // alimenta o gráfico de evolução e a coluna scheduled_on ao publicar.
  for (const item of workouts) {
    const index = WEEKDAY_NAMES.indexOf(item.weekday);
    if (index < 0) continue;
    const date = new Date(cycleMonday);
    date.setDate(date.getDate() + (item.week - 1) * 7 + index);
    item.scheduledOn = toISODate(date);
  }
  // Com data de fim, só ficam os treinos dentro do intervalo: semana
  // parcial no começo/fim mantém os dias do modelo, sem deslocar.
  // Distância do treino = soma de todos os blocos (educativos,
  // aquecimento, alvo com repetições e desaquecimento), não só a
  // parte principal. Volume do período soma esses totais reais.
  for (const item of workouts) item.distanceKm = workoutTotalKm(item);
  const periodWorkouts = exactEnd
    ? workouts.filter((item) => item.scheduledOn && item.scheduledOn >= (exactStart || toISODate(cycleMonday)) && item.scheduledOn <= exactEnd)
    : workouts;
  const totalKm = periodWorkouts.reduce((sum, item) => sum + item.distanceKm, 0);
  const periodLabel = exactEnd
    ? `Planilha de ${formatRaceDate(exactStart || toISODate(cycleMonday))} a ${formatRaceDate(exactEnd)}: ${periodWorkouts.length} treino${periodWorkouts.length === 1 ? "" : "s"}. `
    : "";
  return {
    studentId: student.id,
    weeks,
    status: "rascunho",
    source: "regras-yesplay",
    startsOn: exactEnd ? exactStart || toISODate(cycleMonday) : toISODate(cycleMonday),
    ...(exactEnd ? { endsOn: exactEnd } : {}),
    ...(exactEnd
      ? { title: `Treinos de ${formatRaceDate(exactStart || toISODate(cycleMonday))} a ${formatRaceDate(exactEnd)}` }
      : race ? { title: `Ciclo mirando ${race.name}` } : {}),
    summary:
      periodLabel +
      (race ? `${raceTargetLabel(race, cycleStart)}. ` : "") +
      (exactEnd
        ? `Planilha de ${weeks} semana${weeks === 1 ? "" : "s"} para ${student.name} (${student.frequency} dias/semana), só com os treinos entre o início e o fim escolhidos. ` +
          `Volume planejado de aproximadamente ${fmtKm(totalKm)} km neste período.`
        : `Ciclo de ${weeks} semanas para ${student.name} (${student.frequency} dias/semana), foco em ${student.goal}. ` +
          `Volume planejado de aproximadamente ${fmtKm(totalKm)} km, com semana de recuperação e reavaliação ao fim do ciclo.`) +
      ` Montado para nível ${student.level}${goalKm ? ` com meta de ${fmtKm(goalKm)} km` : ""}` +
      `${neverRan ? `; nunca correu → começa corre/caminha em minutos, sessão mais longa de ${fmtKm(baseLong)} km` : currentKm ? `; hoje corre até ${fmtKm(currentKm)} km → longo inicial de ${fmtKm(baseLong)} km` : student.level === "iniciante" ? `; sem distância atual informada, longo inicial conservador de ${fmtKm(baseLong)} km` : ""}.` +
      (student.level === "iniciante" || (goalKm !== null && goalKm <= 10)
        ? ` Teto aplicado para ${student.level}${goalKm ? ` com meta de ${fmtKm(goalKm)} km` : ""}: ` +
          `longo de sábado começando em ${fmtKm(baseLong)} km e no máximo ${fmtKm(caps.longCapKm)} km neste ciclo.`
        : "") +
      raceNote +
      (input.feedbackNote ? ` Ajuste considerado a partir do feedback: ${input.feedbackNote}` : ""),
    workouts: periodWorkouts,
  };
}

export function formatPace(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60).toString().padStart(2, "0");
  return `${minutes}'${rest}/km`;
}

const demoZones: Student["zones"] = {
  Z1: { pace: "6'15–5'35", heartRate: "92–134 bpm", use: "Aquecimento e recuperação" },
  Z2: { pace: "5'30–5'05", heartRate: "110–153 bpm", use: "Base aeróbica" },
  Z3: { pace: "5'00–4'40", heartRate: "154–172 bpm", use: "Moderado e ritmo de 21 km" },
  Z4: { pace: "4'34–4'21", heartRate: "173–182 bpm", use: "Limiar e ritmo de 10 km" },
  Z5: { pace: "≤4'20", heartRate: "183–192 bpm", use: "Velocidade e ritmo de 5 km" },
};

export const demoStudents: Student[] = [
  {
    id: "aluna-demo-1", name: "Marina Alves (demo)", email: "marina@exemplo.com", phone: "5551999990001", birthDate: "1990-05-10",
    frequency: 4, goal: "baixar o pace nos 10 km", level: "avançado", paymentStatus: "pago", zones: demoZones,
    targets: [{ distance: "5 km", pace: "4'20–4'10" }, { distance: "10 km", pace: "4'34–4'21" }, { distance: "21 km", pace: "4'50–4'40" }],
    planned: 16, completed: 15, adapted: 1, streak: 11, weeklyKm: [42, 43, 47, 38, 47], paceHistory: [285, 281, 278, 276, 272],
  },
  {
    id: "aluno-demo-2", name: "Rafael Costa (demo)", email: "rafael@exemplo.com", phone: "5551999990002",
    frequency: 3, goal: "melhorar nos 5 km", level: "intermediário", paymentStatus: "pendente", zones: demoZones,
    targets: [{ distance: "5 km", pace: "5'30–4'53" }], planned: 12, completed: 10, adapted: 1, streak: 6,
    weeklyKm: [32, 34, 29, 32], paceHistory: [330, 324, 319, 315],
  },
  {
    id: "aluna-demo-3", name: "Beatriz Lima (demo)", email: "beatriz@exemplo.com", phone: "5551999990003",
    frequency: 5, goal: "preparar para 21 km", level: "avançado", paymentStatus: "atrasado", zones: demoZones,
    targets: [{ distance: "21 km", pace: "4'50–4'40" }], planned: 20, completed: 17, adapted: 2, streak: 8,
    weeklyKm: [50, 52, 55, 44, 55], paceHistory: [292, 289, 286, 284, 281],
  },
  {
    id: "aluno-demo-4", name: "Thiago Santos (demo)", email: "thiago@exemplo.com", phone: "5551999990004",
    frequency: 3, goal: "completar os primeiros 10 km", level: "iniciante", paymentStatus: "bloqueado", zones: demoZones,
    targets: [{ distance: "10 km", pace: "6'17–5'30" }], planned: 12, completed: 7, adapted: 2, streak: 2,
    weeklyKm: [24, 26, 22, 27], paceHistory: [390, 382, 378, 371],
  },
];

export const demoAlerts: CoachAlert[] = [
  { id: "a1", studentName: "Marina Alves (demo)", kind: "evolução", message: "Pace médio melhorou de 4'36 para 4'32/km no simulado.", when: "hoje" },
  { id: "a2", studentName: "Beatriz Lima (demo)", kind: "dor", message: "Relatou desconforto leve no joelho após as lombas.", when: "ontem", urgent: true },
  { id: "a3", studentName: "Rafael Costa (demo)", kind: "feedback", message: "Completou o intervalado e achou o esforço 8/10.", when: "ontem" },
  { id: "a4", studentName: "Thiago Santos (demo)", kind: "atraso", message: "Mensalidade em atraso; bloqueio automático no dia 25.", when: "hoje" },
];
