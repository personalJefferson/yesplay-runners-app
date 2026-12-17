import {
  daysUntilRace,
  formatDistanceKm,
  goalPaceLabel,
  parseRaceDate,
  raceTargetLabel,
  toISODate,
  type StudentRace,
} from "./races";

export type Frequency = 3 | 4 | 5;
export type WorkoutStatus = "pendente" | "feito" | "adaptado" | "nao-feito";
export type PaymentStatus = "pago" | "pendente" | "atrasado" | "bloqueado";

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
  /** Meta do período (km) e meses de preparação, quando gerado por meta. */
  goalKm?: number;
  goalMonths?: number;
  /** Resumo por semana do período (fase, datas e volume) para o rascunho. */
  weekPlans?: { week: number; phase: string; startsOn: string; endsOn: string; volumeKm: number }[];
}

export interface CoachAlert {
  id: string;
  studentId?: string;
  studentName: string;
  kind: "feedback" | "dor" | "treino-perdido" | "evolução" | "atraso" | "pagamento" | "mensagem";
  message: string;
  when: string;
  urgent?: boolean;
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

/** Contagens da adesão/ranking a partir dos treinos publicados. */
export function adherenceCounts(
  workouts: Pick<Workout, "status" | "scheduledOn">[],
  // Mantido na assinatura para a tela informar a data de referência.
  _todayISO?: string,
): Pick<Student, "planned" | "completed" | "adapted"> {
  return {
    planned: workouts.length,
    completed: workouts.filter((workout) => workout.status === "feito").length,
    adapted: workouts.filter((workout) => workout.status === "adaptado").length,
  };
}

export function adherence(student: Pick<Student, "planned" | "completed" | "adapted">): number {
  if (student.planned <= 0) return 0;
  return Math.min(100, Math.round(((student.completed + student.adapted * 0.5) / student.planned) * 100));
}

export function rankStudents<T extends Pick<Student, "planned" | "completed" | "adapted" | "streak" | "name">>(
  students: T[],
): (T & { adherence: number; position: number })[] {
  return [...students]
    .map((student) => ({ ...student, adherence: adherence(student) }))
    .sort((a, b) => b.adherence - a.adherence || b.streak - a.streak || a.name.localeCompare(b.name, "pt-BR"))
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
 * Bloco 1 aquecimento em Z1, Bloco 2 educativos, Bloco 3 treino alvo
 * (parte principal) e Bloco 4 desaquecimento em Z1. Um bloco por linha,
 * para o aluno ver separado e o rascunho seguir editável em texto livre.
 * Pace e velocidade aparecem em todas as zonas com zonas cadastradas.
 */
export function strongWorkout(zones: Student["zones"], target: string): string {
  return [
    `Bloco 1 · Aquecimento: 1 km leve em Z1${zp(zones, "Z1")} + 400 m leve em Z1${zp(zones, "Z1")}.`,
    "Bloco 2 · Educativos: educativos técnicos + mobilidade + 3 acelerações de 200 m.",
    `Bloco 3 · Treino alvo: ${target}`,
    `Bloco 4 · Desaquecimento: 1 km leve em Z1${zp(zones, "Z1")}.`,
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

export function generateCycle(input: {
  student: Student;
  weeks?: 4 | 5;
  longKm?: number;
  feedbackNote?: string;
  /** Prova alvo do aluno (próxima prova principal). Sem prova, ciclo como sempre. */
  race?: StudentRace | null;
  /** Início do ciclo (aaaa-mm-dd); padrão hoje. A semana 1 é a semana dessa data. */
  startsOn?: string;
}): CycleDraft {
  const { student } = input;
  const weeks = input.weeks ?? (student.frequency === 3 ? 4 : 5);
  const baseLong = input.longKm ?? (student.frequency === 3 ? 15 : 16);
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
  const raceWeek = raceDate
    ? Math.floor((raceDate.getTime() - cycleMonday.getTime()) / (7 * 86_400_000)) + 1
    : 0;
  const raceWeekdayIndex = raceDate ? (raceDate.getDay() + 6) % 7 : -1;
  const longCapExtra = !race ? 0 : race.distanceKm >= 30 ? 4 : race.distanceKm >= 21 ? 2 : race.distanceKm >= 15 ? 1 : 0;
  // Prova longa puxa o longo um pouco para cima (+1 km na meia, +2 km na
  // maratona), mas a progressão continua de 1 km por semana, sem salto.
  const effectiveBaseLong = baseLong + (!race ? 0 : race.distanceKm >= 30 ? 2 : race.distanceKm >= 21 ? 1 : 0);
  const strongRotation = [
    {
      title: "Intervalado forte",
      type: "intervalado",
      description: strongWorkout(z, `7x1.000 m em Z4${zp(z, "Z4")} com [2' de trote leve em Z1${zp(z, "Z1")}].`),
      km: 9,
    },
    {
      title: "Fartlek",
      type: "fartlek",
      description: strongWorkout(z, `8x (3' forte em Z4/Z5${zpRange(z, "Z4", "Z5")} / 2' leve em Z2${zp(z, "Z2")}).`),
      km: 9,
    },
    {
      title: "Progressivo",
      type: "progressivo",
      description: strongWorkout(z, `8 km progressivos: 3 km Z2${zp(z, "Z2")} + 3 km Z3${zp(z, "Z3")} + 2 km Z4${zp(z, "Z4")}.`),
      km: 9,
    },
    {
      title: "Força em lombas",
      type: "lombas",
      description: strongWorkout(z, `10x lomba de 250 m forte em Z5${zp(z, "Z5")} com [descida em trote leve em Z1${zp(z, "Z1")}] + fortalecimento.`),
      km: 7,
    },
    {
      title: "Intervalado de velocidade",
      type: "intervalado",
      description: strongWorkout(z, `6x800 m em Z5${zp(z, "Z5")} com [2' de trote leve em Z1${zp(z, "Z1")}].`),
      km: 8,
    },
  ];
  const rhythmRotation = [
    {
      title: "Progressivo de ritmo",
      type: "progressivo",
      description: strongWorkout(z, `8 km: 2 km Z2${zp(z, "Z2")} + 3 km Z3${zp(z, "Z3")} + 3 km Z3→Z4${zpRange(z, "Z3", "Z4")}.`),
      km: 10,
    },
    {
      title: "Lombas de potência",
      type: "lombas",
      description: strongWorkout(z, `8x250 m em subida, esforço Z5${zp(z, "Z5")}, com [descida em trote leve em Z1${zp(z, "Z1")}] + 3 km Z2${zp(z, "Z2")}.`),
      km: 9,
    },
    {
      title: "Ritmado",
      type: "ritmado",
      description: strongWorkout(z, `8 km contínuos em Z3${zp(z, "Z3")}.`),
      km: 10,
    },
    {
      title: "Progressivo curto",
      type: "progressivo",
      description: strongWorkout(z, `6 km: 2 km Z2${zp(z, "Z2")} + 2 km Z3${zp(z, "Z3")} + 2 km Z4${zp(z, "Z4")}.`),
      km: 8,
    },
    {
      title: "Simulado de ritmo",
      type: "simulado",
      description: strongWorkout(z, `2x4 km em Z4${zp(z, "Z4")} com [3' de trote leve em Z1${zp(z, "Z1")}]. Reavaliação do ciclo.`),
      km: 10,
    },
  ];

  const workouts: Workout[] = [];
  for (let week = 1; week <= weeks; week += 1) {
    const recovery = weeks === 4 ? week === 3 : week === 4;
    const finalWeek = week === weeks;
    const longKm = recovery
      ? Math.max(10, effectiveBaseLong - 1)
      : Math.min((student.frequency === 3 ? 15 : 20) + longCapExtra, effectiveBaseLong + Math.max(0, week - 1));
    const strong = strongRotation[(week - 1) % strongRotation.length];
    const rhythm = rhythmRotation[(week - 1) % rhythmRotation.length];

    if (student.frequency === 3) {
      workouts.push(
        workout(student.id, week, "Segunda", recovery ? "Progressivo de recuperação" : strong.title, strong.type,
          recovery ? strongWorkout(z, `8 km controlados em Z2${zp(z, "Z2")}, terminando em Z4${zp(z, "Z4")} sem forçar.`) : strong.description, strong.km),
        workout(student.id, week, "Quarta", recovery ? "Rodagem regenerativa" : "Rodagem leve", "rodagem-leve",
          recovery
            ? `6 km em Z1/Z2${zpRange(z, "Z1", "Z2")} + mobilidade.`
            : `8 km em Z2${zp(z, "Z2")} + educativos técnicos.`, recovery ? 6 : 8),
        workout(student.id, week, "Sábado", recovery ? "Longo leve" : "Longo progressivo", "longo",
          recovery
            ? `1 km Z1${zp(z, "Z1")} + ${longKm - 1} km Z2${zp(z, "Z2")}. Todo confortável.`
            : `1 km Z1${zp(z, "Z1")} + blocos em Z2/Z3${zpRange(z, "Z2", "Z3")} e fechamento em Z4${zp(z, "Z4")} = ${longKm} km.`, longKm),
      );
    } else {
      workouts.push(
        workout(student.id, week, "Segunda", "Rodagem leve de regeneração", "rodagem-leve",
          `8 km em Z1${zp(z, "Z1")} + 4 acelerações progressivas de 100 m${recovery ? " + mobilidade" : ""}.`, 8),
        workout(student.id, week, "Terça", recovery ? "Fartlek leve" : strong.title, strong.type,
          recovery ? strongWorkout(z, `6x (2' em Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' leve em Z1${zp(z, "Z1")}).`) : strong.description,
          recovery ? 7 : strong.km),
      );
      if (student.frequency === 5) {
        workouts.push(
          workout(student.id, week, "Quarta", "Rodagem leve Z1/Z2", "rodagem-leve",
            `${recovery ? 6 : 8} km bem leves em Z1/Z2${zpRange(z, "Z1", "Z2")} + mobilidade.`, recovery ? 6 : 8),
        );
      }
      workouts.push(
        workout(student.id, week, "Quinta", rhythm.title, rhythm.type, rhythm.description, rhythm.km),
        workout(student.id, week, "Sábado", recovery ? "Longo leve" : finalWeek ? "Longo em blocos fortes" : "Longo progressivo", "longo",
          recovery
            ? `1 km Z1${zp(z, "Z1")} + ${longKm - 1} km Z2${zp(z, "Z2")}. Recuo planejado.`
            : `1 km Z1${zp(z, "Z1")} + blocos em Z2/Z3${zpRange(z, "Z2", "Z3")} com trechos Z3→Z4${zpRange(z, "Z3", "Z4")} = ${longKm} km.`, longKm),
      );
    }
  }

  // Ajuste da prova alvo sobre o ciclo montado pelo método.
  let raceNote = "";
  if (race && raceDate && raceWeek >= 1 && raceWeek <= weeks) {
    const goalPace = goalPaceLabel(race);
    const raceWorkout = workout(
      student.id, raceWeek, WEEKDAY_NAMES[raceWeekdayIndex],
      `Prova alvo: ${race.name}`, "prova",
      [
        race.distanceKm >= 21
          ? `Bloco 1 · Aquecimento: 800 m bem leves em Z1${zp(z, "Z1")}, só para soltar as pernas.`
          : `Bloco 1 · Aquecimento: 1 km leve em Z1${zp(z, "Z1")} + 400 m leve em Z1${zp(z, "Z1")}.`,
        "Bloco 2 · Educativos: mobilidade + 3 acelerações progressivas de 100 m, sem forçar.",
        `Bloco 3 · Treino alvo: PROVA ${race.name} — ${formatDistanceKm(race.distanceKm)} km` +
          `${race.location ? ` em ${race.location}` : ""}` +
          `${race.goalTime ? `, tempo alvo ${race.goalTime}${goalPace ? ` (${goalPace})` : ""}` : ""}. ` +
          "Largar controlado, guardar energia para a segunda metade e fechar forte.",
        `Bloco 4 · Desaquecimento: caminhada e trote bem leve em Z1${zp(z, "Z1")} por 10 minutos, hidratar e se alimentar.`,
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
            description: `Descanso total ou, se preferir, 3 km bem leves em Z1${zp(z, "Z1")} + mobilidade. Amanhã é dia de prova: nada de forçar.`,
          };
        }
        if (index > raceWeekdayIndex) {
          return {
            ...item, title: "Rodagem regenerativa pós-prova", type: "rodagem-leve", distanceKm: 5,
            description: `5 km bem leves em Z1${zp(z, "Z1")} + mobilidade. Soltar as pernas depois da prova.`,
          };
        }
        return {
          ...item, title: "Rodagem leve pré-prova", type: "rodagem-leve", distanceKm: 5,
          description: `5 km bem leves em Z1/Z2${zpRange(z, "Z1", "Z2")} + educativos técnicos + 4 acelerações progressivas de 100 m. Semana da prova: guardar energia.`,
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
  } else if (race && raceWeek === weeks + 1) {
    // Prova logo depois do ciclo: a última semana já alivia (taper).
    for (let i = 0; i < workouts.length; i += 1) {
      const item = workouts[i];
      if (item.week !== weeks) continue;
      if (item.type === "longo") {
        const km = Math.max(10, baseLong - 3);
        workouts[i] = {
          ...item, title: "Longo leve pré-prova", distanceKm: km,
          description: `1 km Z1${zp(z, "Z1")} + ${km - 1} km Z2${zp(z, "Z2")}. Todo confortável: a prova é na semana que vem.`,
        };
      } else if (item.type !== "rodagem-leve") {
        workouts[i] = {
          ...item, title: "Treino controlado pré-prova", distanceKm: 7,
          description: strongWorkout(z, `6 km controlados em Z2${zp(z, "Z2")}, terminando em Z3${zp(z, "Z3")} sem forçar. Semana que vem tem prova.`),
        };
      }
    }
    raceNote = " A prova cai logo depois deste ciclo: a última semana já alivia (taper) para chegar descansado, sem longo pesado.";
  } else if (race) {
    raceNote =
      ` Este ciclo é etapa de construção rumo à prova${longCapExtra ? ", com o longo subindo de forma gradual, sem saltos" : ""}; ` +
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
  const totalKm = workouts.reduce((sum, item) => sum + item.distanceKm, 0);
  return {
    studentId: student.id,
    weeks,
    status: "rascunho",
    source: "regras-yesplay",
    startsOn: toISODate(cycleMonday),
    ...(race ? { title: `Ciclo mirando ${race.name}` } : {}),
    summary:
      (race ? `${raceTargetLabel(race, cycleStart)}. ` : "") +
      `Ciclo de ${weeks} semanas para ${student.name} (${student.frequency} dias/semana), foco em ${student.goal}. ` +
      `Volume planejado de aproximadamente ${totalKm} km, com semana de recuperação e reavaliação ao fim do ciclo.` +
      raceNote +
      (input.feedbackNote ? ` Ajuste considerado a partir do feedback: ${input.feedbackNote}` : ""),
    workouts,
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
    id: "aluna-demo-1", name: "Marina Alves (demo)", email: "marina@exemplo.com", phone: "5551999990001",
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
