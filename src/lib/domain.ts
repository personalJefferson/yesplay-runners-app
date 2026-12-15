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
}

export interface CycleDraft {
  studentId: string;
  weeks: number;
  summary: string;
  workouts: Workout[];
  status: "rascunho" | "publicado";
  source: "regras-yesplay" | "ia";
}

export interface CoachAlert {
  id: string;
  studentName: string;
  kind: "feedback" | "dor" | "treino-perdido" | "evolução" | "atraso";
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

const warmup = "Aquecimento: 1 km leve + 400 m leve com 3 acelerações de 200 m + educativos.";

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

export function generateCycle(input: {
  student: Student;
  weeks?: 4 | 5;
  longKm?: number;
  feedbackNote?: string;
}): CycleDraft {
  const { student } = input;
  const weeks = input.weeks ?? (student.frequency === 3 ? 4 : 5);
  const baseLong = input.longKm ?? (student.frequency === 3 ? 15 : 16);
  const z = student.zones;
  const strongRotation = [
    {
      title: "Intervalado forte",
      type: "intervalado",
      description: `${warmup} 7x1.000 m em Z4 (${z.Z4.pace}) com [2' de trote] + 1 km de desaquecimento.`,
      km: 9,
    },
    {
      title: "Fartlek",
      type: "fartlek",
      description: `${warmup} 8x (3' forte em Z4/Z5 / 2' leve em Z2) + 1 km de desaquecimento.`,
      km: 9,
    },
    {
      title: "Progressivo",
      type: "progressivo",
      description: `${warmup} 8 km progressivos: 3 km Z2 (${z.Z2.pace}) + 3 km Z3 (${z.Z3.pace}) + 2 km Z4 (${z.Z4.pace}).`,
      km: 9,
    },
    {
      title: "Força em lombas",
      type: "lombas",
      description: `${warmup} 10x lomba de 250 m forte em Z5 com [descida em trote] + 1 km de desaquecimento + fortalecimento.`,
      km: 7,
    },
    {
      title: "Intervalado de velocidade",
      type: "intervalado",
      description: `${warmup} 6x800 m em Z5 (${z.Z5.pace}) com [2' de trote] + 1 km de desaquecimento.`,
      km: 8,
    },
  ];
  const rhythmRotation = [
    {
      title: "Progressivo de ritmo",
      type: "progressivo",
      description: `${warmup} 8 km: 2 km Z2 + 3 km Z3 (${z.Z3.pace}) + 3 km Z3→Z4 (${z.Z4.pace}) + 1 km de desaquecimento.`,
      km: 10,
    },
    {
      title: "Lombas de potência",
      type: "lombas",
      description: `${warmup} 8x250 m em subida, esforço Z5, com [descida em trote] + 3 km Z2 + 1 km de desaquecimento.`,
      km: 9,
    },
    {
      title: "Ritmado",
      type: "ritmado",
      description: `${warmup} 8 km contínuos em Z3 (${z.Z3.pace}) + 1 km de desaquecimento.`,
      km: 10,
    },
    {
      title: "Progressivo curto",
      type: "progressivo",
      description: `${warmup} 6 km: 2 km Z2 + 2 km Z3 + 2 km Z4 (${z.Z4.pace}) + 1 km de desaquecimento.`,
      km: 8,
    },
    {
      title: "Simulado de ritmo",
      type: "simulado",
      description: `${warmup} 2x4 km em Z4 (${z.Z4.pace}) com [3' de trote] + 1 km de desaquecimento. Reavaliação do ciclo.`,
      km: 10,
    },
  ];

  const workouts: Workout[] = [];
  for (let week = 1; week <= weeks; week += 1) {
    const recovery = weeks === 4 ? week === 3 : week === 4;
    const finalWeek = week === weeks;
    const longKm = recovery
      ? Math.max(10, baseLong - 1)
      : Math.min(student.frequency === 3 ? 15 : 20, baseLong + Math.max(0, week - 1) - (finalWeek && weeks === 5 ? 0 : 0));
    const strong = strongRotation[(week - 1) % strongRotation.length];
    const rhythm = rhythmRotation[(week - 1) % rhythmRotation.length];

    if (student.frequency === 3) {
      workouts.push(
        workout(student.id, week, "Segunda", recovery ? "Progressivo de recuperação" : strong.title, strong.type,
          recovery ? `${warmup} 8 km controlados, terminando em Z4 sem forçar.` : strong.description, strong.km),
        workout(student.id, week, "Quarta", recovery ? "Rodagem regenerativa" : "Rodagem leve", "rodagem-leve",
          recovery
            ? `6 km em Z1/Z2 (${z.Z1.pace} a ${z.Z2.pace}) + mobilidade.`
            : `8 km em Z2 (${z.Z2.pace}) + educativos técnicos.`, recovery ? 6 : 8),
        workout(student.id, week, "Sábado", recovery ? "Longo leve" : "Longo progressivo", "longo",
          recovery
            ? `1 km Z1 + ${longKm - 1} km Z2 (${z.Z2.pace}). Todo confortável.`
            : `1 km Z1 + blocos em Z2/Z3 e fechamento em Z4 (${z.Z4.pace}) = ${longKm} km.`, longKm),
      );
    } else {
      workouts.push(
        workout(student.id, week, "Segunda", "Rodagem leve de regeneração", "rodagem-leve",
          `8 km em Z1 (${z.Z1.pace}) + 4 acelerações progressivas de 100 m${recovery ? " + mobilidade" : ""}.`, 8),
        workout(student.id, week, "Terça", recovery ? "Fartlek leve" : strong.title, strong.type,
          recovery ? `${warmup} 6x (2' em Z3/Z4 / 2' em Z1) + 1 km de desaquecimento.` : strong.description,
          recovery ? 7 : strong.km),
      );
      if (student.frequency === 5) {
        workouts.push(
          workout(student.id, week, "Quarta", "Rodagem leve Z1/Z2", "rodagem-leve",
            `${recovery ? 6 : 8} km bem leves em Z1/Z2 (${z.Z1.pace} a ${z.Z2.pace}) + mobilidade.`, recovery ? 6 : 8),
        );
      }
      workouts.push(
        workout(student.id, week, "Quinta", rhythm.title, rhythm.type, rhythm.description, rhythm.km),
        workout(student.id, week, "Sábado", recovery ? "Longo leve" : finalWeek ? "Longo em blocos fortes" : "Longo progressivo", "longo",
          recovery
            ? `1 km Z1 + ${longKm - 1} km Z2 (${z.Z2.pace}). Recuo planejado.`
            : `1 km Z1 + blocos em Z2/Z3 com trechos Z3→Z4 (${z.Z4.pace}) = ${longKm} km.`, longKm),
      );
    }
  }

  const totalKm = workouts.reduce((sum, item) => sum + item.distanceKm, 0);
  return {
    studentId: student.id,
    weeks,
    status: "rascunho",
    source: "regras-yesplay",
    summary:
      `Ciclo de ${weeks} semanas para ${student.name} (${student.frequency} dias/semana), foco em ${student.goal}. ` +
      `Volume planejado de aproximadamente ${totalKm} km, com semana de recuperação e reavaliação ao fim do ciclo.` +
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
