import {
  formatPace,
  longRunCapKm,
  parseDecimalInput,
  strongWorkout,
  trainingCaps,
  zp,
  zpRange,
  type CycleDraft,
  type Student,
  type Workout,
} from "./domain";
import { formatDistanceKm, formatRaceDate, goalPaceLabel, parseRaceDate, toISODate, type StudentRace } from "./races";

/**
 * Criação de treinos por meta e prazo, em cima do último mês do aluno.
 *
 * Pedido de Jefferson (2026-12-16): analisar os treinos do mês, fazer a
 * média do que evoluiu e montar a nova preparação em cima disso; ele
 * coloca a meta (5, 10, 21, 42 km ou outro valor) e em quantos meses o
 * aluno vai se preparar, e o app gera os treinos de todo o período.
 * Para o aluno continua aparecendo só a semana atual (Minha semana não
 * muda): o período inteiro fica no rascunho/painel do treinador.
 *
 * Método preservado: 3 dias seg forte/qua leve/sáb longo; 4 dias seg
 * leve/ter forte/qui ritmo/sáb longo; 5 dias = 4 + qua leve Z1/Z2
 * (nunca forte). Treino forte em 4 blocos, pace+velocidade em todas as
 * zonas, rascunho editável e publicação só com aprovação do treinador.
 */

export { longRunCapKm };

const DAY_MS = 86_400_000;
const WEEKDAY_NAMES = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

function parseISO(iso: string): Date | null {
  return parseRaceDate(String(iso ?? "").slice(0, 10));
}

function addDaysISO(iso: string, days: number): string {
  const date = parseISO(iso)!;
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

function mondayISOOf(iso: string): string {
  const date = parseISO(iso) || new Date();
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return toISODate(monday);
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const roundHalf = (value: number) => Math.round(value * 2) / 2;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function formatKmBR(value: number): string {
  return round1(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

// ---------------------------------------------------------------------
// Análise do último mês (feedback real, sem inventar evolução)
// ---------------------------------------------------------------------

export interface MonthWindowStats {
  /** Treinos com data vencida na janela. */
  dueTotal: number;
  done: number;
  adapted: number;
  missed: number;
  /** (feitos + adaptados/2) / vencidos, em %. */
  adherencePercent: number | null;
  /** Distância real registrada (feitos/adaptados). */
  totalKm: number;
  /** Média de km por semana na janela de 30 dias. */
  weeklyKm: number;
  /** Pace médio ponderado pela distância (s/km), quando há pace. */
  avgPaceSeconds: number | null;
  /** Melhor pace registrado na janela (s/km), quando há pace. */
  bestPaceSeconds: number | null;
  biggestKm: number | null;
}

export interface LastMonthAnalysis {
  current: MonthWindowStats;
  previous: MonthWindowStats;
  /** Feedback suficiente para falar de média/evolução (≥4 registros). */
  sufficient: boolean;
  /** Pace: segundos/km a menos que o mês anterior (positivo = melhorou). */
  paceDeltaSeconds: number | null;
  paceTrend: "melhorou" | "piorou" | "estável" | null;
  /** Volume semanal: variação % vs mês anterior. */
  volumeDeltaPercent: number | null;
  volumeTrend: "melhorou" | "piorou" | "estável" | null;
  /** Média semanal planejada dos treinos publicados nos últimos 30 dias. */
  plannedWeeklyKm: number | null;
  /**
   * Base semanal para montar a progressão: média real quando há
   * feedback suficiente; senão a média planejada publicada; senão null
   * (o gerador usa o piso do modelo, sem inventar evolução).
   */
  baseWeeklyKm: number | null;
  baseSource: "feedback" | "planejado" | "modelo";
  /** Frase pronta para o cartão e para o resumo do rascunho. */
  summaryLine: string;
}

function workoutDateISO(workout: Workout): string | null {
  if (workout.scheduledOn && parseISO(workout.scheduledOn)) return workout.scheduledOn.slice(0, 10);
  if (workout.feedbackAt && parseISO(workout.feedbackAt)) return workout.feedbackAt.slice(0, 10);
  return null;
}

function windowStats(workouts: Workout[], fromISO: string, toISO: string): MonthWindowStats {
  const inWindow = workouts.filter((workout) => {
    const date = workoutDateISO(workout);
    return date !== null && date >= fromISO && date <= toISO;
  });
  const done = inWindow.filter((workout) => workout.status === "feito");
  const adapted = inWindow.filter((workout) => workout.status === "adaptado");
  const registered = [...done, ...adapted];
  const kmOf = (workout: Workout) =>
    workout.actualKm && workout.actualKm > 0 ? workout.actualKm : workout.distanceKm || 0;
  const totalKm = registered.reduce((sum, workout) => sum + kmOf(workout), 0);
  let paceWeighted = 0;
  let paceKm = 0;
  for (const workout of registered) {
    if (workout.actualPaceSeconds && workout.actualPaceSeconds > 0 && kmOf(workout) > 0) {
      paceWeighted += workout.actualPaceSeconds * kmOf(workout);
      paceKm += kmOf(workout);
    }
  }
  return {
    dueTotal: inWindow.length,
    done: done.length,
    adapted: adapted.length,
    missed: inWindow.filter((workout) => workout.status === "nao-feito").length,
    adherencePercent: inWindow.length
      ? Math.round(((done.length + adapted.length * 0.5) / inWindow.length) * 100)
      : null,
    totalKm: round1(totalKm),
    weeklyKm: round1((totalKm * 7) / 30),
    avgPaceSeconds: paceKm > 0 ? Math.round(paceWeighted / paceKm) : null,
    bestPaceSeconds: registered.some((w) => w.actualPaceSeconds && w.actualPaceSeconds > 0)
      ? Math.min(...registered.filter((w) => w.actualPaceSeconds && w.actualPaceSeconds > 0).map((w) => w.actualPaceSeconds!))
      : null,
    biggestKm: registered.length ? round1(Math.max(...registered.map(kmOf))) : null,
  };
}

/**
 * "Como foi o último mês": últimos 30 dias vs 30 dias anteriores, só com
 * feedback real. Sem registro suficiente, diz isso claramente e a base
 * da progressão cai para o volume planejado publicado (ou o modelo).
 */
export function analyzeLastMonth(
  workouts: Workout[],
  studentId: string,
  todayISO: string,
): LastMonthAnalysis {
  const own = workouts.filter((workout) => workout.studentId === studentId);
  const current = windowStats(own, addDaysISO(todayISO, -29), todayISO);
  const previous = windowStats(own, addDaysISO(todayISO, -59), addDaysISO(todayISO, -30));
  const sufficient = current.done + current.adapted >= 4;

  const paceDeltaSeconds =
    current.avgPaceSeconds !== null && previous.avgPaceSeconds !== null
      ? previous.avgPaceSeconds - current.avgPaceSeconds
      : null;
  const paceTrend =
    paceDeltaSeconds === null ? null : paceDeltaSeconds >= 3 ? "melhorou" : paceDeltaSeconds <= -3 ? "piorou" : "estável";
  const volumeDeltaPercent =
    previous.weeklyKm > 0 ? Math.round(((current.weeklyKm - previous.weeklyKm) / previous.weeklyKm) * 100) : null;
  const volumeTrend =
    volumeDeltaPercent === null ? null : volumeDeltaPercent >= 5 ? "melhorou" : volumeDeltaPercent <= -5 ? "piorou" : "estável";

  const plannedKm = own
    .filter((workout) => {
      const date = workoutDateISO(workout);
      return date !== null && date >= addDaysISO(todayISO, -29) && date <= todayISO;
    })
    .reduce((sum, workout) => sum + (workout.distanceKm || 0), 0);
  const plannedWeeklyKm = plannedKm > 0 ? round1((plannedKm * 7) / 30) : null;

  const baseWeeklyKm = sufficient && current.weeklyKm > 0
    ? current.weeklyKm
    : plannedWeeklyKm;
  const baseSource: LastMonthAnalysis["baseSource"] =
    sufficient && current.weeklyKm > 0 ? "feedback" : plannedWeeklyKm ? "planejado" : "modelo";

  let summaryLine: string;
  if (sufficient) {
    const parts = [
      `média de ${formatKmBR(current.weeklyKm)} km/semana`,
      current.avgPaceSeconds ? `pace médio ${formatPace(current.avgPaceSeconds)}` : null,
      current.adherencePercent !== null
        ? `adesão de ${current.adherencePercent}% (${current.done} de ${current.dueTotal} treinos feitos)`
        : null,
      current.biggestKm ? `maior treino de ${formatKmBR(current.biggestKm)} km` : null,
    ].filter(Boolean);
    const evolution = [
      paceDeltaSeconds !== null && paceTrend
        ? `pace ${paceTrend}${paceDeltaSeconds !== 0 ? ` (${paceDeltaSeconds > 0 ? "-" : "+"}${Math.abs(paceDeltaSeconds)} s/km vs mês anterior)` : ""}`
        : null,
      volumeDeltaPercent !== null && volumeTrend
        ? `volume ${volumeTrend} (${volumeDeltaPercent > 0 ? "+" : ""}${volumeDeltaPercent}%)`
        : null,
    ].filter(Boolean);
    summaryLine = `Montado em cima do último mês: ${parts.join(", ")}${evolution.length ? `; evolução: ${evolution.join(", ")}` : ""}.`;
  } else if (plannedWeeklyKm) {
    summaryLine =
      `Ainda não há feedback suficiente do último mês para medir evolução; ` +
      `a base é o volume planejado publicado, média de ${formatKmBR(plannedWeeklyKm)} km/semana.`;
  } else {
    summaryLine =
      "Ainda não há feedback nem treinos publicados suficientes do último mês; " +
      "a base é o volume padrão do modelo de treino, sem evolução inventada.";
  }

  return {
    current, previous, sufficient,
    paceDeltaSeconds, paceTrend, volumeDeltaPercent, volumeTrend,
    plannedWeeklyKm, baseWeeklyKm, baseSource, summaryLine,
  };
}

// ---------------------------------------------------------------------
// Zonas ajustadas pela análise do mês
// ---------------------------------------------------------------------

export interface ZoneAdjustment {
  zones: Student["zones"];
  changed: boolean;
  /** Segundos/km deslocados: positivo = zonas mais rápidas. */
  shiftSeconds: number;
  previousZ5: string;
  newZ5: string;
  label: string;
}

const ZONE_KEYS = ["Z1", "Z2", "Z3", "Z4", "Z5"] as const;

function parseZonePaces(pace: string): number[] {
  return [...String(pace ?? "").matchAll(/(\d{1,2})['':](\d{2})/g)]
    .map((m) => Number(m[1]) * 60 + Number(m[2]))
    .filter((value) => value >= 120 && value <= 900);
}

function formatPaceSeconds(total: number): string {
  return `${Math.floor(total / 60)}'${String(Math.round(total % 60)).padStart(2, "0")}`;
}

const roundDownTo5 = (value: number) => Math.floor(value / 5) * 5;

/**
 * Recalcula as zonas a partir da evolução real do último mês
 * (pedido de Jefferson: o pace de cada treino sai da zona do aluno e,
 * conforme evolui, a análise do mês ajusta as zonas e os treinos do
 * mês seguinte). Conservador: desloca metade da melhora observada no
 * pace médio ponderado e no melhor treino, teto de 15 s/km por mês,
 * arredondando para baixo a 5 s e mantendo o espaçamento entre zonas.
 * Piorou muito, alivia só 5 s/km; sem evolução ou sem dados, mantém.
 * No foco distância vale igual: ajusta pelo que ela realmente correu,
 * sem transformar em cobrança de velocidade.
 */
export function adjustZonesFromMonth(
  zones: Student["zones"],
  analysis: LastMonthAnalysis,
): ZoneAdjustment {
  const previousZ5 = zones?.Z5?.pace?.trim() || "";
  const unchanged = (label: string): ZoneAdjustment => ({
    zones, changed: false, shiftSeconds: 0, previousZ5, newZ5: previousZ5, label,
  });
  const parsed = ZONE_KEYS.map((key) => parseZonePaces(zones?.[key]?.pace ?? ""));
  if (parsed.some((paces) => !paces.length)) {
    return unchanged("Zonas mantidas: ainda faltam zonas cadastradas para ajustar pela análise do mês.");
  }
  if (!analysis.sufficient || analysis.paceDeltaSeconds === null) {
    return unchanged("Zonas mantidas: ainda não há feedback suficiente do último mês para ajustar as zonas sem inventar evolução.");
  }
  const bestDelta =
    analysis.current.bestPaceSeconds !== null && analysis.previous.bestPaceSeconds !== null
      ? analysis.previous.bestPaceSeconds - analysis.current.bestPaceSeconds
      : null;
  const observedDelta = bestDelta === null
    ? analysis.paceDeltaSeconds
    : Math.round((analysis.paceDeltaSeconds + bestDelta) / 2);
  let shift = 0;
  if (observedDelta > 0) shift = Math.min(15, roundDownTo5(observedDelta / 2));
  else if (observedDelta <= -20) shift = -5;
  if (shift === 0) {
    return unchanged(
      `Zonas mantidas: pace do último mês ${analysis.paceTrend ?? "estável"} ` +
      `(${analysis.paceDeltaSeconds > 0 ? "-" : "+"}${Math.abs(analysis.paceDeltaSeconds)} s/km vs mês anterior), sem ajuste por enquanto.`,
    );
  }
  const adjusted = { ...zones } as Student["zones"];
  ZONE_KEYS.forEach((key, index) => {
    const paces = parsed[index].map((pace) => Math.max(120, Math.round((pace - shift) / 5) * 5));
    const prefix = String(zones[key].pace).trim().startsWith("≤") ? "≤" : "";
    adjusted[key] = {
      ...zones[key],
      pace: prefix + paces.map(formatPaceSeconds).join("–"),
    };
  });
  const newZ5 = adjusted.Z5.pace;
  return {
    zones: adjusted,
    changed: true,
    shiftSeconds: shift,
    previousZ5,
    newZ5,
    label: shift > 0
      ? `Zonas ajustadas pela análise do mês: Z5 de ${previousZ5} para ${newZ5} ` +
        `(pace médio melhorou ${analysis.paceDeltaSeconds} s/km; ajuste conservador de ${shift} s/km, ` +
        "mantendo o espaçamento entre as zonas). O rascunho já usa as zonas novas; " +
        "ao aprovar e publicar, elas ficam gravadas no cadastro do aluno."
      : `Zonas aliviadas pela análise do mês: Z5 de ${previousZ5} para ${newZ5} ` +
        `(pace médio piorou ${Math.abs(analysis.paceDeltaSeconds)} s/km; alívio leve de 5 s/km, sem punir). ` +
        "Ao aprovar e publicar, as zonas novas ficam gravadas no cadastro do aluno.",
  };
}

/**
 * Zonas que devem ser gravadas no cadastro: só na publicação do
 * rascunho aprovado. Gerar o rascunho e não publicar não altera nada.
 */
export function zonesToSaveOnPublish(draft: CycleDraft): Student["zones"] | null {
  return draft.status === "publicado" && draft.adjustedZones ? draft.adjustedZones : null;
}

// ---------------------------------------------------------------------
// Meta, prazo e progressão
// ---------------------------------------------------------------------

export const GOAL_SHORTCUTS_KM = [3, 5, 10, 21, 42] as const;

/**
 * Foco da preparação (pedido de Jefferson em 2026-12-16): há aluno que
 * não liga para pace e quer só correr e evoluir nas distâncias — ex.:
 * aluna que hoje corre 15 km no pace 6'00 (outra no pace 7'00) e quer
 * os primeiros 21 km em junho. No foco distância, a progressão do
 * longo e do volume manda e o treino forte fica controlado em Z2/Z3,
 * sem intervalado pesado; no foco pace, vale a qualidade nas zonas
 * como antes (avançado de prova curta rápida continua rápido).
 */
export type GoalFocus = "distancia" | "pace";

export const GOAL_FOCUS_LABEL: Record<GoalFocus, string> = {
  distancia: "Evoluir na distância",
  pace: "Melhorar o pace",
};

/**
 * Modelo avançado de meia maratona que Jefferson mandou em 2026-12-17
 * (13 semanas, 5 dias de corrida, volume de 52 até 72 km/semana,
 * longão de sábado de 14 até 20 km com final em ritmo, repetições em
 * 2 blocos na terça, contínuo de ritmo na quinta, recuperação nas
 * semanas 4 e 8 e polimento nas 2 últimas; base pressuposta de quem
 * já corre ~14 km no longo e ~52 km/semana). O avançado de 42 km
 * deriva dele (pedido dele no mesmo dia): mesma estrutura e
 * qualidade, volume e longo escalados (pico de 92 km/semana e longo
 * de 32 km em 5 dias) e prazo maior — sem copiar os volumes extremos
 * da planilha de maratona iniciante (105 km/semana).
 */
export function isAdvancedLongGoal(level: Student["level"], goalKm: number): boolean {
  return level === "avançado" && ((goalKm >= 18 && goalKm <= 24) || (goalKm >= 38 && goalKm <= 45));
}

function applyAdvancedLongGoalCaps(
  caps: ReturnType<typeof trainingCaps>,
  level: Student["level"],
  frequency: Student["frequency"],
  goalKm: number,
): boolean {
  if (!isAdvancedLongGoal(level, goalKm)) return false;
  const marathon = goalKm >= 38;
  caps.weeklyCapKm = marathon ? { 3: 64, 4: 80, 5: 92 }[frequency] : { 3: 52, 4: 64, 5: 72 }[frequency];
  caps.baseWeeklyKm = marathon ? { 3: 44, 4: 54, 5: 62 }[frequency] : { 3: 36, 4: 44, 5: 52 }[frequency];
  caps.longCapKm = marathon ? 32 : 20;
  caps.longStartKm = marathon ? 18 : 14;
  // Terça/quinta do modelo somam manhã forte + regenerativo à noite
  // (14–19 km no dia), por isso o teto da sessão é maior.
  caps.strongCapKm = marathon ? 19 : 17;
  caps.easyCapKm = marathon ? 10 : 8;
  return true;
}

const MONTH_NAMES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** "2027-06" ou "2027-06-15" -> "junho de 2027". */
export function formatGoalDateLabel(goalDate: string): string {
  const match = String(goalDate ?? "").match(/^(\d{4})-(\d{2})/);
  if (!match) return goalDate;
  const month = MONTH_NAMES[Number(match[2]) - 1];
  return month ? `${month} de ${match[1]}` : goalDate;
}

/**
 * Meses de preparação a partir da data da meta (mês/ano ou data).
 * Dezembro/2026 -> junho/2027 são ~6 meses (24 semanas). Retorna null
 * quando a data é inválida, já passou ou passa de 12 meses.
 */
export function monthsFromGoalDate(startsOn: string, goalDateText: string): number | null {
  const start = parseISO(startsOn);
  const text = String(goalDateText ?? "").trim();
  const match = text.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!start || !match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = match[3] ? Number(match[3]) : 15;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const target = new Date(year, month - 1, day, 12);
  if (target.getTime() < start.getTime() && !(year === start.getFullYear() && month === start.getMonth() + 1)) {
    return null;
  }
  const calendarMonths = (year - start.getFullYear()) * 12 + (month - (start.getMonth() + 1));
  const byDays = Math.round((target.getTime() - start.getTime()) / (30.44 * DAY_MS));
  const months = Math.max(1, calendarMonths, byDays);
  return months <= 12 ? months : null;
}

export function validateGoalInput(
  goalKmText: string,
  monthsText: string,
  goalDateText?: string,
  startsOn?: string,
): {
  goalKm?: number;
  months?: number;
  goalDate?: string;
  /** True quando o prazo veio da data da meta (ela manda nos meses). */
  monthsFromDate?: boolean;
  error?: string;
} {
  const goalKm = parseDecimalInput(goalKmText);
  if (goalKm === null || !Number.isFinite(goalKm) || goalKm < 3 || goalKm > 100) {
    return { error: "Meta inválida: informe em km, por exemplo 5, 10, 21 ou 42 (aceita vírgula, ex.: 21,1)." };
  }
  const goalDate = String(goalDateText ?? "").trim();
  if (goalDate) {
    // Data da meta preenchida manda no prazo: os meses são calculados
    // dela e o campo de meses é ignorado, para os dois não brigarem.
    const months = monthsFromGoalDate(startsOn || toISODate(new Date()), goalDate);
    if (months === null) {
      return { error: "Data da meta inválida: escolha um mês/ano daqui para frente, em até 12 meses (ex.: junho de 2027)." };
    }
    return { goalKm: Math.round(goalKm * 10) / 10, months, goalDate, monthsFromDate: true };
  }
  const months = Number(String(monthsText ?? "").trim().replace(",", "."));
  if (!Number.isInteger(months) || months < 1 || months > 12) {
    return { error: "Preparação inválida: informe quantos meses, de 1 a 12, ou a data da meta." };
  }
  return { goalKm: Math.round(goalKm * 10) / 10, months };
}


/**
 * Período da planilha com data de início e de fim (pedido de Jefferson
 * em 2026-12-18, ex.: criar só para o resto de dezembro). Com o fim
 * preenchido, ele manda no período: gera somente treinos entre o
 * início e o fim, inclusive, mantendo os dias do modelo.
 */
export function validatePlanPeriod(
  startsOn: string,
  endsOn?: string,
): { days?: number; calendarWeeks?: number; error?: string } {
  const endText = String(endsOn ?? "").trim();
  if (!endText) return {};
  const start = parseISO(startsOn);
  const end = parseISO(endText);
  if (!start) return { error: "Data de início da planilha inválida: confira o dia, o mês e o ano." };
  if (!end) return { error: "Data de fim da planilha inválida: confira o dia, o mês e o ano." };
  if (endText.slice(0, 10) < startsOn.slice(0, 10)) {
    return { error: "A data de fim da planilha está antes da data de início: ajuste as datas e gere de novo." };
  }
  const days = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
  const calendarWeeks =
    Math.floor((parseISO(mondayISOOf(endText))!.getTime() - parseISO(mondayISOOf(startsOn))!.getTime()) / (7 * DAY_MS)) + 1;
  return { days, calendarWeeks };
}

export interface GoalWeekPlan {
  week: number;
  phase: string;
  startsOn: string;
  endsOn: string;
  volumeKm: number;
  longKm: number;
  recovery: boolean;
  taper: boolean;
}

/**
 * Sequência de volumes do período: sobe 5–10% nas semanas de carga
 * (regra escrita nas planilhas de base que Jefferson mandou em
 * 2026-12-17: 5 km/16 sem, 10 km/24 sem, meia e maratona/24 sem),
 * recuperação a cada 4ª semana com queda forte de volume (~-35%,
 * como nas planilhas: ex. meia 44→30 km, maratona 50→40 km), pico
 * antes do polimento e taper nas últimas 1–2 semanas. O longão
 * cresce junto, com teto por nível/meta — os tetos de volume das
 * planilhas de meia/maratona (80/105 km/semana, 5–6 dias, com teste
 * de 10/21 km de entrada) não foram copiados: os alunos dele treinam
 * 3–5 dias e iniciante não recebe carga de outro nível.
 */
export function planGoalWeeks(input: {
  goalKm: number;
  months: number;
  frequency: Student["frequency"];
  baseWeeklyKm: number | null;
  startsOn: string;
  /** Nível do aluno: iniciante tem teto de volume/longo bem menor. */
  level?: Student["level"];
  /** Maior distância que o aluno corre hoje (km). */
  currentKm?: number | null;
  /** Foco distância: subida mais gradual do volume e do longo. */
  focus?: GoalFocus;
  /** Semanas exatas do período início/fim (manda sobre meses × 4). */
  totalWeeks?: number;
  /** Recorte que termina antes da meta: sem polimento nem treino alvo. */
  noTaper?: boolean;
}): { weeks: GoalWeekPlan[]; baseWeeklyKm: number; peakWeeklyKm: number; longCapKm: number; shortDeadline: boolean; initialLongKm: number; currentKm: number | null } {
  const totalWeeks = input.totalWeeks ?? input.months * 4;
  const monday = mondayISOOf(input.startsOn);
  const level = input.level ?? "avançado";
  const focus = input.focus ?? "pace";
  const caps = trainingCaps(level, input.frequency, input.goalKm);
  const advancedLong = applyAdvancedLongGoalCaps(caps, level, input.frequency, input.goalKm);
  if (focus === "distancia" && level === "intermediário" && input.goalKm >= 21) {
    // Intermediária que já corre 15 km rumo aos primeiros 21 km: o pico
    // do longo chega a ~18,5 km, como no teto geral da meta.
    caps.longCapKm = Math.max(caps.longCapKm, Math.min(longRunCapKm(input.goalKm), 19));
  }
  // Base ancorada na média do mês, mas nunca acima do teto do
  // nível/meta — nem quando o volume planejado publicado veio alto
  // (ex.: longo de 15 km já publicado para iniciante de meta 5 km).
  // Sem feedback, o padrão é o do nível (iniciante começa baixo).
  const neverRan = input.currentKm === 0;
  const currentKmEarly = input.currentKm && input.currentKm > 0 ? input.currentKm : null;
  let base = neverRan
    ? input.frequency * 2.2
    : input.baseWeeklyKm && input.baseWeeklyKm > 0
      ? clamp(input.baseWeeklyKm, 6, caps.weeklyCapKm)
      : caps.baseWeeklyKm;
  if (currentKmEarly && !neverRan) {
    // Quem já corre 15 km no longo não tem semana de 18 km: a base
    // comporta o longo atual mais as outras sessões, sem pular volume.
    base = Math.max(base, Math.min(caps.weeklyCapKm, currentKmEarly * 1.6));
  }
  const freqFactor = input.frequency === 3 ? 0.85 : input.frequency === 5 ? 1.08 : 1;
  const desiredPeak = advancedLong
    ? caps.weeklyCapKm
    : Math.min(
    caps.weeklyCapKm,
    focus === "distancia"
      ? Math.max(clamp(input.goalKm * 1.6, 22, 72) * freqFactor, base * 1.12)
      : Math.max(clamp(input.goalKm * 1.55, 22, 72) * freqFactor, base * 1.05),
    );
  const longCap = caps.longCapKm;
  const taperWeeks = input.noTaper ? 0 : advancedLong && input.goalKm >= 38 && totalWeeks >= 16 ? 3 : totalWeeks >= 12 ? 2 : 1;
  const loadWeeks = totalWeeks - taperWeeks;

  const weeks: GoalWeekPlan[] = [];
  let loadVolume = base;
  // Longo inicial proporcional: iniciante de meta 5 km começa em
  // 3–5 km mesmo se a média/base vier alta; sobe no máximo 0,5 km/semana.
  // "Hoje corre até X km" manda no longo inicial: quem faz só 3 km
  // começa com longo de ~3 km. Iniciante sem esse dado: padrão 3 km.
  const currentKm = currentKmEarly;
  const longCeilingStart = neverRan ? 2 : currentKm ?? (level === "iniciante" ? 3 : Infinity);
  // Longo inicial ancorado no que o aluno já corre: hoje 15 km -> longo
  // inicial de ~15 km (não recomeça baixo nem pula); hoje 3 km -> 3 km.
  // Sem esse dado, vale o padrão do nível/meta.
  let loadLong = neverRan
    ? 2
    : currentKm
      ? clamp(Math.min(currentKm, longCap), 2, longCap)
      : clamp(
          Math.min(base * 0.38, caps.longStartKm + (level === "avançado" ? 2 : 1), longCeilingStart),
          2,
          longCap,
        );
  const initialLoadLong = loadLong;
  const longStepCap = level === "iniciante" ? 0.5 : advancedLong && input.goalKm >= 38 ? 2 : 1.5;
  // O longo sobe espalhado pelo período até o teto (15 -> 18,5 km em
  // ~6 meses é subida gradual), sem passar do passo seguro da semana.
  const taperWeekCount = taperWeeks;
  const loadWeekTotal = totalWeeks - taperWeekCount;
  const recoveryWeekCount = Math.floor((loadWeekTotal - 1) / 4);
  const incrementCount = Math.max(1, loadWeekTotal - 1 - recoveryWeekCount);
  const longIncrement = Math.min(
    longStepCap,
    Math.max(0.15, (longCap - initialLoadLong) / incrementCount),
  );
  const growthRate = focus === "distancia"
    ? level === "iniciante" ? 1.03 : level === "intermediário" ? 1.03 : 1.035
    : level === "iniciante" ? 1.05 : level === "intermediário" ? 1.06 : 1.065;
  let peak = base;
  for (let week = 1; week <= totalWeeks; week += 1) {
    const taper = week > loadWeeks;
    const recovery = !taper && week % 4 === 0 && week < loadWeeks;
    let volume: number;
    let longKm: number;
    if (taper) {
      const isFinal = week === totalWeeks;
      // Semana final leve: sessões curtas + treino alvo da meta no sábado.
      volume = isFinal
        ? Math.min(caps.weeklyCapKm, Math.max(input.goalKm + 6, peak * 0.45))
        : peak * 0.65;
      longKm = isFinal ? input.goalKm : Math.min(longCap, Math.max(3, loadLong * 0.7));
    } else if (recovery) {
      // Semana regenerativa das planilhas de base: queda forte, não
      // só um respiro — volume ~-35% e longo ~-30% vs semana de carga.
      volume = loadVolume * 0.65;
      longKm = Math.max(3, loadLong * 0.7);
    } else {
      if (week > 1) {
        loadVolume = Math.min(desiredPeak, loadVolume * growthRate);
        loadLong = focus === "distancia"
          ? Math.min(longCap, loadLong + longIncrement)
          : Math.min(longCap, loadLong * 1.07, loadLong + longStepCap);
      }
      volume = loadVolume;
      longKm = loadLong;
      peak = Math.max(peak, volume);
    }
    const phase = taper
      ? "Polimento"
      : recovery
        ? "Recuperação"
        : week <= Math.max(1, Math.round(loadWeeks * 0.4))
          ? "Base"
          : week >= loadWeeks - 1
            ? "Pico"
            : "Construção";
    weeks.push({
      week,
      phase,
      startsOn: addDaysISO(monday, (week - 1) * 7),
      endsOn: addDaysISO(monday, (week - 1) * 7 + 6),
      volumeKm: roundHalf(volume),
      longKm: roundHalf(longKm),
      recovery,
      taper,
    });
  }
  // Prazo curto: a subida segura não alcança o pico/longão da meta.
  const reachablePeak = base * Math.pow(growthRate, Math.max(0, loadWeeks - 1));
  const reachableLong = Math.min(
    longCap,
    focus === "distancia"
      ? initialLoadLong + longIncrement * incrementCount
      : initialLoadLong * Math.pow(1.07, Math.max(0, loadWeeks - 1)),
  );
  const shortDeadline =
    reachablePeak < desiredPeak * 0.92 || reachableLong < longCap * 0.9;
  return {
    weeks, baseWeeklyKm: round1(base), peakWeeklyKm: roundHalf(peak), longCapKm: longCap,
    shortDeadline, initialLongKm: weeks[0]?.longKm ?? roundHalf(loadLong),
    currentKm: neverRan ? 0 : currentKm,
  };
}

function goalWorkout(
  studentId: string, week: number, weekday: string, title: string, type: string,
  description: string, distanceKm: number, scheduledOn: string,
): Workout {
  return {
    id: `${studentId}-meta-s${week}-${weekday.toLowerCase()}-${type}`,
    studentId, week, weekday, title, type, description,
    distanceKm: roundHalf(distanceKm), status: "pendente", scheduledOn,
  };
}

/**
 * Prazo das planilhas de base de Jefferson (2026-12-17): iniciante
 * 5 km em 4 meses (16 semanas), 10 km em 6 meses (24), meia e
 * maratona em 6 meses (24) — e meia/maratona pressupõem base de
 * entrada (teste de 10 km / 21 km na primeira semana). Prazo menor
 * que isso não bloqueia, mas o rascunho avisa antes da aprovação.
 */
export function recommendedMonths(level: Student["level"], goalKm: number): number {
  if (level === "iniciante") return goalKm <= 5 ? 4 : 6;
  if (level === "intermediário") return goalKm >= 42 ? 6 : goalKm >= 21 ? 4 : 3;
  // Avançado: modelo de 21 km em 13 semanas (~3 meses); o de 42 km
  // derivado dele pede ~4 meses (16 semanas, polimento de 3).
  if (goalKm >= 38) return 4;
  if (goalKm >= 18) return 3;
  return 2;
}

/** Distância de entrada que a planilha da meta pressupõe (km). */
export function basePrerequisiteKm(level: Student["level"], goalKm: number): number | null {
  // Avançado 21/42 do modelo pressupõe longo de entrada de 14/21 km.
  if (level === "avançado") return goalKm >= 38 && goalKm <= 45 ? 21 : goalKm >= 18 && goalKm <= 24 ? 14 : null;
  if (level !== "iniciante") return null;
  if (goalKm >= 42) return 21;
  if (goalKm >= 21) return 10;
  return null;
}

/**
 * Gera o rascunho do período inteiro (meses × 4 semanas) mirando a meta,
 * ancorado na média do último mês. Nada publica sozinho: Jefferson
 * revisa semana a semana e aprova; o aluno só vê a semana atual.
 */
export function generateGoalPlan(input: {
  student: Student;
  goalKm: number;
  months: number;
  startsOn: string;
  analysis: LastMonthAnalysis;
  race?: StudentRace | null;
  /** Maior distância atual (km); sem preencher, usa o maior treino do mês. */
  currentKm?: number | null;
  /** Foco da preparação; padrão "pace" (comportamento anterior). */
  focus?: GoalFocus;
  /** Data da meta (aaaa-mm ou aaaa-mm-dd), quando Jefferson informou. */
  goalDate?: string;
  /**
   * Fim da planilha (aaaa-mm-dd): com ele, o período gerado é só do
   * início ao fim, sem treino fora do intervalo e sem completar meses.
   */
  endsOn?: string;
}): CycleDraft {
  const { student, goalKm, months, analysis } = input;
  const focus = input.focus ?? "pace";
  const distanceFocus = focus === "distancia";
  // Pace de cada treino sai das zonas do aluno, já ajustadas pela
  // análise do último mês (sem mutar o cadastro: só grava ao publicar).
  const zoneAdjustment = adjustZonesFromMonth(student.zones, analysis);
  const z = zoneAdjustment.zones;
  const monday = mondayISOOf(input.startsOn);
  const exactStart = input.startsOn.slice(0, 10);
  const exactEnd = input.endsOn?.trim() ? input.endsOn.trim().slice(0, 10) : null;
  if (exactEnd) {
    const periodCheck = validatePlanPeriod(exactStart, exactEnd);
    if (periodCheck.error) throw new Error(periodCheck.error);
  }
  const periodWeeks = exactEnd ? validatePlanPeriod(exactStart, exactEnd).calendarWeeks! : null;
  // Meta/prova depois do fim: o recorte é construção, sem polimento
  // nem treino alvo forçado no último sábado.
  const goalDateAfterPeriod = exactEnd && input.goalDate
    ? input.goalDate.length > 7
      ? input.goalDate.slice(0, 10) > exactEnd
      : input.goalDate.slice(0, 7) > exactEnd.slice(0, 7)
    : false;
  const raceAfterPeriod = exactEnd && input.race ? input.race.raceDate > exactEnd : false;
  const metaWithinPeriod = exactEnd !== null && !goalDateAfterPeriod && !raceAfterPeriod &&
    (Boolean(input.race && input.race.raceDate >= exactStart) || Boolean(input.goalDate));
  const noTaper = exactEnd !== null && !metaWithinPeriod;
  const caps = trainingCaps(student.level, student.frequency, goalKm);
  const advancedLong = applyAdvancedLongGoalCaps(caps, student.level, student.frequency, goalKm);
  if (distanceFocus && student.level === "intermediário" && goalKm >= 21) {
    caps.longCapKm = Math.max(caps.longCapKm, Math.min(longRunCapKm(goalKm), 19));
  }
  const neverRan = input.currentKm === 0;
  const currentKm = neverRan
    ? 0
    : input.currentKm && input.currentKm > 0
      ? input.currentKm
      : analysis.current.biggestKm;
  if (neverRan || student.level === "iniciante" || (currentKm && student.level !== "avançado")) {
    const sessionCap = neverRan ? 3 : (currentKm ?? 3) + 1;
    caps.strongCapKm = Math.min(caps.strongCapKm, sessionCap);
    caps.easyCapKm = Math.min(caps.easyCapKm, sessionCap);
  }
  const plan = planGoalWeeks({
    goalKm, months, frequency: student.frequency,
    baseWeeklyKm: analysis.baseWeeklyKm, startsOn: monday, level: student.level,
    currentKm, focus,
    ...(periodWeeks ? { totalWeeks: periodWeeks } : {}),
    ...(noTaper ? { noTaper: true } : {}),
  });
  const totalWeeks = plan.weeks.length;
  const endISO = exactEnd ?? plan.weeks[totalWeeks - 1].endsOn;
  const race = input.race && parseISO(input.race.raceDate) ? input.race : null;
  const raceInPeriod = race !== null && race.raceDate >= (exactEnd ? exactStart : monday) && race.raceDate <= endISO;

  const advancedShortGoal = student.level === "avançado" && goalKm <= 10;
  const strongRotation = [
    (km: number) => advancedShortGoal
      ? {
          title: "Intervalado rápido", type: "intervalado",
          description: strongWorkout(z, `${clamp(Math.round(km), 6, 12)}x600 m em Z5${zp(z, "Z5")} com [2' de trote leve em Z1${zp(z, "Z1")}]. Ritmo de prova curta, guiado pela sua Z5.`),
        }
      : {
          title: "Intervalado forte", type: "intervalado",
          description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x1.000 m em Z4${zp(z, "Z4")} com [2' de trote leve em Z1${zp(z, "Z1")}].`),
        },
    (km: number) => ({
      title: "Fartlek", type: "fartlek",
      description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x (3' forte em Z4/Z5${zpRange(z, "Z4", "Z5")} / 2' leve em Z2${zp(z, "Z2")}).`),
    }),
    (km: number) => ({
      title: "Progressivo", type: "progressivo",
      description: strongWorkout(z, `${formatKmBR(km)} km progressivos: começo em Z2${zp(z, "Z2")}, meio em Z3${zp(z, "Z3")} e fechamento em Z4${zp(z, "Z4")}.`),
    }),
    (km: number) => ({
      title: "Força em lombas", type: "lombas",
      description: strongWorkout(z, `${student.level === "iniciante" ? 6 : 10}x lomba de 250 m forte em Z5${zp(z, "Z5")} com [descida em trote leve em Z1${zp(z, "Z1")}] + fortalecimento.`),
    }),
  ];
  const rhythmRotation = [
    (km: number) => ({
      title: "Ritmado", type: "ritmado",
      description: strongWorkout(z, `${formatKmBR(km)} km contínuos em Z3${zp(z, "Z3")}, no ritmo da meta de ${formatDistanceKm(goalKm)} km.`),
    }),
    (km: number) => ({
      title: "Progressivo de ritmo", type: "progressivo",
      description: strongWorkout(z, `${formatKmBR(km)} km: 2 km Z2${zp(z, "Z2")} + meio em Z3${zp(z, "Z3")} + fechamento Z3→Z4${zpRange(z, "Z3", "Z4")}.`),
    }),
    (km: number) => ({
      title: "Lombas de potência", type: "lombas",
      description: strongWorkout(z, `${student.level === "iniciante" ? 5 : 8}x250 m em subida, esforço Z5${zp(z, "Z5")}, com [descida em trote leve em Z1${zp(z, "Z1")}] + rodagem em Z2${zp(z, "Z2")}.`),
    }),
    (km: number) => ({
      title: "Simulado de ritmo", type: "simulado",
      description: strongWorkout(z, `2x${formatKmBR(Math.max(2, km / 2 - 1))} km em Z4${zp(z, "Z4")} com [3' de trote leve em Z1${zp(z, "Z1")}]. Reavaliação do período.`),
    }),
  ];

  // Foco distância: qualidade controlada em Z2/Z3, sem intervalado
  // pesado nem forçar zona alta — quem manda é a progressão do longo
  // e do volume, no pace que a aluna já corre (6'00, 7'00, tanto faz).
  const distanceStrongRotation = [
    (km: number) => ({
      title: "Progressivo controlado", type: "progressivo",
      description: strongWorkout(z, `${formatKmBR(km)} km progressivos e controlados: começo em Z2${zp(z, "Z2")} e fechamento em Z3${zp(z, "Z3")}, sem forçar o ritmo. O foco é evoluir na distância.`),
    }),
    (km: number) => ({
      title: "Fartlek leve", type: "fartlek",
      description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x (3' em Z3${zp(z, "Z3")} / 2' leve em Z2${zp(z, "Z2")}), tudo controlado, sem sprint.`),
    }),
    (km: number) => ({
      title: "Rodagem ritmada leve", type: "ritmado",
      description: strongWorkout(z, `${formatKmBR(km)} km contínuos entre Z2 e Z3${zpRange(z, "Z2", "Z3")}, ritmo confortável do começo ao fim.`),
    }),
    (km: number) => ({
      title: "Lombas leves", type: "lombas",
      description: strongWorkout(z, `${student.level === "iniciante" ? 5 : 8}x lomba de 250 m em esforço controlado Z3${zp(z, "Z3")} com [descida caminhando ou em trote leve em Z1${zp(z, "Z1")}] + rodagem em Z2${zp(z, "Z2")}.`),
    }),
  ];
  const distanceRhythmRotation = [
    (km: number) => ({
      title: "Ritmado confortável", type: "ritmado",
      description: strongWorkout(z, `${formatKmBR(km)} km contínuos em Z2/Z3${zpRange(z, "Z2", "Z3")}, no ritmo que dá para sustentar rumo à meta de ${formatDistanceKm(goalKm)} km.`),
    }),
    (km: number) => ({
      title: "Progressivo de distância", type: "progressivo",
      description: strongWorkout(z, `${formatKmBR(km)} km: começo em Z2${zp(z, "Z2")} e segunda metade em Z3${zp(z, "Z3")}, sem acelerar além do confortável.`),
    }),
    (km: number) => ({
      title: "Blocos em Z3", type: "ritmado",
      description: strongWorkout(z, `3x${formatKmBR(Math.max(2, km / 3 - 0.5))} km em Z3${zp(z, "Z3")} com [2' de trote leve em Z1${zp(z, "Z1")}], esforço controlado.`),
    }),
    (km: number) => ({
      title: "Rodagem longa da semana", type: "rodagem-leve",
      description: `${formatKmBR(km)} km em Z2${zp(z, "Z2")} + mobilidade. Volume confortável para sustentar a evolução na distância.`,
    }),
  ];

  const workouts: Workout[] = [];
  for (const weekPlan of plan.weeks) {
    const { week } = weekPlan;
    const finalWeek = week === totalWeeks && !noTaper;
    const dateOf = (weekday: string) =>
      addDaysISO(weekPlan.startsOn, WEEKDAY_NAMES.indexOf(weekday));
    // Distribui o volume da semana: longão fixo no sábado e o restante
    // entre as sessões do modelo (quarta do modelo de 5 dias sempre leve).
    const nonLong = Math.max(6, weekPlan.volumeKm - weekPlan.longKm);
    // Sessão nenhuma passa do teto do nível/meta (forte, ritmo e leve).
    const share = (fraction: number, cap = caps.strongCapKm) =>
      clamp(roundHalf(nonLong * fraction), 2.5, cap);
    // Qualidade por fase, como nas planilhas de base: primeiras
    // semanas só contínuo/fartlek controlado (sem Z5), construção com
    // intervalado de 1.000 m em Z4 e, no pico de meta curta, tiros
    // curtos de 500 m em Z5. Meta longa não ganha Z5: intervalado
    // longo em Z4. Avançado mantém a rotação rápida de sempre.
    const strongFor = (km: number) => {
      if (distanceFocus) return distanceStrongRotation[(week - 1) % distanceStrongRotation.length](km);
      if (advancedLong) {
        // Modelo avançado: repetições em 2 blocos (800–2.000 m) de
        // manhã, regenerativo curto e solto à noite.
        const reps = [
          { blocks: "2x 4x 800 m", recovery: "[200 m de trote leve]" },
          { blocks: "2x 5x 800 m", recovery: "[200 m de trote leve]" },
          { blocks: "2x 4x 1.500 m", recovery: "[2' de trote leve]" },
          { blocks: "2x 3x 2.000 m", recovery: "[2' de trote leve]" },
          { blocks: "2x 5x 1.000 m", recovery: "[200 m de trote leve]" },
          { blocks: "2x 4x 800 m", recovery: "[400 m de trote leve]" },
        ][(week - 1) % 6];
        return {
          title: "Repetições em 2 blocos", type: "intervalado",
          description: strongWorkout(z,
            `${reps.blocks} em Z4/Z5${zpRange(z, "Z4", "Z5")} com ${reps.recovery} entre as repetições ` +
            `e pausa de 4' entre os blocos (EB). À noite, regenerativo curto e solto em Z1${zp(z, "Z1")}.`),
        };
      }
      if (student.level === "avançado") return strongRotation[(week - 1) % strongRotation.length](km);
      // Recorte curto com data de fim não acelera a fase: qualidade
      // continua como começo de preparação, sem tiro em Z5.
      const loadTotal = exactEnd ? Math.max(4, totalWeeks) : Math.max(1, totalWeeks - (totalWeeks >= 12 ? 2 : 1));
      const fraction = week / loadTotal;
      if (fraction <= 0.3) {
        return [
          {
            title: "Contínuo ritmado", type: "ritmado",
            description: strongWorkout(z, `${formatKmBR(km)} km contínuos entre Z2 e Z3${zpRange(z, "Z2", "Z3")}, base aeróbia sem forçar.`),
          },
          {
            title: "Fartlek controlado", type: "fartlek",
            description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 8)}x (2' em Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' leve em Z2${zp(z, "Z2")}), sem sprint.`),
          },
          {
            title: "Progressivo controlado", type: "progressivo",
            description: strongWorkout(z, `${formatKmBR(km)} km progressivos: começo em Z2${zp(z, "Z2")}, meio em Z3${zp(z, "Z3")} e fechamento em Z4${zp(z, "Z4")} sem forçar.`),
          },
        ][(week - 1) % 3];
      }
      if (fraction > 0.7 && goalKm <= 10 && !exactEnd) {
        return {
          title: "Intervalado curto", type: "intervalado",
          description: strongWorkout(z, `${clamp(Math.round(km), 6, 8)}x500 m em Z5${zp(z, "Z5")} com [2' de trote leve em Z1${zp(z, "Z1")}]. Tiro curto de pico, como nas planilhas de base.`),
        };
      }
      return [
        {
          title: "Intervalado forte", type: "intervalado",
          description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x1.000 m em Z4${zp(z, "Z4")} com [2' de trote leve em Z1${zp(z, "Z1")}].`),
        },
        {
          title: "Fartlek", type: "fartlek",
          description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x (3' forte em Z4${zp(z, "Z4")} / 2' leve em Z2${zp(z, "Z2")}).`),
        },
        {
          title: "Progressivo", type: "progressivo",
          description: strongWorkout(z, `${formatKmBR(km)} km progressivos: começo em Z2${zp(z, "Z2")}, meio em Z3${zp(z, "Z3")} e fechamento em Z4${zp(z, "Z4")}.`),
        },
      ][(week - 1) % 3];
    };
    const advancedRhythmRotation = [
      (km: number) => ({
        title: "Contínuo de ritmo", type: "ritmado",
        description: strongWorkout(z, `${formatKmBR(km)} km contínuos em ritmo Z3${zp(z, "Z3")}, perto do ritmo da meta. À noite, regenerativo curto e solto em Z1${zp(z, "Z1")}.`),
      }),
      (km: number) => ({
        title: "Contínuo progressivo", type: "progressivo",
        description: strongWorkout(z, `${formatKmBR(km)} km progressivos: começo em Z2${zp(z, "Z2")}, meio em Z3${zp(z, "Z3")} e fechamento em Z3/Z4${zpRange(z, "Z3", "Z4")}. À noite, regenerativo curto e solto em Z1${zp(z, "Z1")}.`),
      }),
      (km: number) => ({
        title: "Contínuo aero-ritmo", type: "ritmado",
        description: strongWorkout(z, `metade em Z2${zp(z, "Z2")} + metade em ritmo Z3${zp(z, "Z3")} = ${formatKmBR(km)} km. À noite, regenerativo curto e solto em Z1${zp(z, "Z1")}.`),
      }),
    ];
    const rhythm = distanceFocus
      ? distanceRhythmRotation[(week - 1) % distanceRhythmRotation.length]
      : advancedLong
        ? advancedRhythmRotation[(week - 1) % advancedRhythmRotation.length]
        : rhythmRotation[(week - 1) % rhythmRotation.length];
    const lightKm = Math.min(weekPlan.recovery || weekPlan.taper ? 5 : 8, caps.easyCapKm);

    const easy = (weekday: string, km: number, title = "Rodagem leve") =>
      goalWorkout(student.id, week, weekday, title, "rodagem-leve",
        `${formatKmBR(km)} km em Z1/Z2${zpRange(z, "Z1", "Z2")} + mobilidade.` +
        (student.level === "iniciante" ? " Pode alternar trote e caminhada para completar sem forçar." : ""),
        km, dateOf(weekday));
    const strongDay = (weekday: string, km: number, session: { title: string; type: string; description: string }) =>
      goalWorkout(student.id, week, weekday, session.title, session.type, session.description, km, dateOf(weekday));
    const longDay = () =>
      goalWorkout(student.id, week, "Sábado",
        weekPlan.recovery ? "Longo leve" : weekPlan.taper ? "Longo leve de polimento" : "Longo progressivo",
        "longo",
        weekPlan.recovery || weekPlan.taper
          ? `1 km Z1${zp(z, "Z1")} + ${formatKmBR(Math.max(1, weekPlan.longKm - 1))} km Z2${zp(z, "Z2")}. Todo confortável.`
          : distanceFocus
            ? `1 km Z1${zp(z, "Z1")} + restante em Z2${zp(z, "Z2")}, com fechamento controlado em Z3${zp(z, "Z3")} se estiver bem = ${formatKmBR(weekPlan.longKm)} km, rumo à meta de ${formatDistanceKm(goalKm)} km. Sem se preocupar com o pace: completar a distância é o objetivo.`
            : advancedLong
              ? `Longo específico: ${formatKmBR(Math.max(1, weekPlan.longKm - clamp(Math.round(weekPlan.longKm * 0.35), 4, goalKm >= 38 ? 12 : 10)))} km leves em Z2${zp(z, "Z2")} + ` +
                `últimos ${formatKmBR(clamp(Math.round(weekPlan.longKm * 0.35), 4, goalKm >= 38 ? 12 : 10))} km em ritmo Z3${zp(z, "Z3")} = ${formatKmBR(weekPlan.longKm)} km, rumo à meta de ${formatDistanceKm(goalKm)} km.`
              : `1 km Z1${zp(z, "Z1")} + blocos em Z2/Z3${zpRange(z, "Z2", "Z3")} e fechamento em Z4${zp(z, "Z4")} = ${formatKmBR(weekPlan.longKm)} km, rumo à meta de ${formatDistanceKm(goalKm)} km.`,
        weekPlan.longKm, dateOf("Sábado"));

    if (finalWeek) {
      // Última semana leve, com o treino alvo/simulado da meta no fim.
      if (student.frequency === 3) {
        workouts.push(easy("Segunda", lightKm, "Rodagem leve pré-meta"));
        workouts.push(easy("Quarta", Math.min(4, caps.easyCapKm), "Ativação leve"));
      } else {
        workouts.push(easy("Segunda", lightKm, "Rodagem leve de regeneração"));
        workouts.push(easy("Terça", Math.min(5, caps.easyCapKm), "Rodagem leve pré-meta"));
        if (student.frequency === 5) workouts.push(easy("Quarta", Math.min(4, caps.easyCapKm), "Rodagem leve Z1/Z2"));
        workouts.push(easy("Quinta", Math.min(4, caps.easyCapKm), "Ativação leve"));
      }
      const goalPace = race ? goalPaceLabel(race) : "";
      workouts.push(goalWorkout(student.id, week, "Sábado",
        raceInPeriod ? `Prova alvo: ${race!.name}` : `Treino alvo da meta: ${formatDistanceKm(goalKm)} km`,
        raceInPeriod ? "prova" : "simulado",
        [
          goalKm >= 21
            ? `Bloco 1 · Aquecimento: 800 m bem leves em Z1${zp(z, "Z1")}, só para soltar as pernas.`
            : `Bloco 1 · Aquecimento: 1 km leve em Z1${zp(z, "Z1")} + 400 m leve em Z1${zp(z, "Z1")}.`,
          "Bloco 2 · Educativos: mobilidade + 3 acelerações progressivas de 100 m, sem forçar.",
          `Bloco 3 · Treino alvo: ${raceInPeriod ? `PROVA ${race!.name} — ` : ""}${formatDistanceKm(goalKm)} km` +
            `${raceInPeriod && race!.location ? ` em ${race!.location}` : ""}` +
            `${raceInPeriod && race!.goalTime ? `, tempo alvo ${race!.goalTime}${goalPace ? ` (${goalPace})` : ""}` : ""}. ` +
            (distanceFocus
              ? "Largar controlado e completar a distância no seu ritmo, sem se preocupar com o pace: chegar é a meta."
              : "Largar controlado, guardar energia para a segunda metade e fechar forte."),
          `Bloco 4 · Desaquecimento: caminhada e trote bem leve em Z1${zp(z, "Z1")} por 10 minutos, hidratar e se alimentar.`,
        ].join("\n"),
        goalKm, dateOf("Sábado")));
      continue;
    }

    if (student.frequency === 3) {
      const strongKm = share(0.53);
      workouts.push(weekPlan.recovery
        ? strongDay("Segunda", strongKm, {
            title: "Progressivo de recuperação", type: "progressivo",
            description: strongWorkout(z, distanceFocus
              ? `${formatKmBR(strongKm)} km controlados em Z2${zp(z, "Z2")}, terminando em Z3${zp(z, "Z3")} sem forçar.`
              : `${formatKmBR(strongKm)} km controlados em Z2${zp(z, "Z2")}, terminando em Z4${zp(z, "Z4")} sem forçar.`),
          })
        : strongDay("Segunda", strongKm, strongFor(strongKm)));
      workouts.push(easy("Quarta", share(0.47, caps.easyCapKm), weekPlan.recovery ? "Rodagem regenerativa" : "Rodagem leve"));
      workouts.push(longDay());
    } else {
      workouts.push(easy("Segunda", share(student.frequency === 5 ? (advancedLong ? 0.14 : 0.2) : 0.24, caps.easyCapKm), "Rodagem leve de regeneração"));
      const strongKm = share(student.frequency === 5 ? (advancedLong ? 0.36 : 0.26) : 0.34);
      workouts.push(weekPlan.recovery
        ? strongDay("Terça", strongKm, {
            title: "Fartlek leve", type: "fartlek",
            description: strongWorkout(z, distanceFocus
              ? `6x (2' em Z3${zp(z, "Z3")} / 2' leve em Z1${zp(z, "Z1")}), tudo controlado.`
              : `6x (2' em Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' leve em Z1${zp(z, "Z1")}).`),
          })
        : strongDay("Terça", strongKm, strongFor(strongKm)));
      if (student.frequency === 5) {
        // Quarta extra do modelo de 5 dias: sempre leve em Z1/Z2.
        workouts.push(goalWorkout(student.id, week, "Quarta", "Rodagem leve Z1/Z2", "rodagem-leve",
          `${formatKmBR(share(advancedLong ? 0.14 : 0.2, caps.easyCapKm))} km bem leves em Z1/Z2${zpRange(z, "Z1", "Z2")} + mobilidade.`,
          share(advancedLong ? 0.14 : 0.2, caps.easyCapKm), dateOf("Quarta")));
      }
      const rhythmKm = share(student.frequency === 5 ? (advancedLong ? 0.36 : 0.34) : 0.42);
      workouts.push(strongDay("Quinta", rhythmKm, rhythm(rhythmKm)));
      workouts.push(longDay());
    }
  }

  if (neverRan) {
    // Nunca correu: sessões em minutos/metros alternando trote e
    // caminhada, proporção de trote subindo até o contínuo; sem
    // treino forte em Z4/Z5 e sem longo alto. A última semana fecha
    // na meta, corre/caminha conforme conseguir.
    for (const item of workouts) {
      const fraction = totalWeeks <= 1 ? 1 : (item.week - 1) / (totalWeeks - 1);
      const ratio = fraction < 0.25 ? "1 min trotando + 2 min caminhando"
        : fraction < 0.5 ? "2 min trotando + 1 min caminhando"
        : fraction < 0.75 ? "4 min trotando + 1 min caminhando"
        : "trote contínuo bem leve, caminhando só se precisar";
      const isGoalDay = !noTaper && item.week === totalWeeks && item.weekday === "Sábado";
      if (!isGoalDay) {
        item.distanceKm = Math.min(item.distanceKm, item.weekday === "Sábado" ? 2 + (item.week - 1) * 0.4 : 3);
        item.title = item.weekday === "Sábado" ? "Corre e caminha (o mais longo da semana)" : "Corre e caminha";
        item.type = "corre-caminha";
        item.description =
          `${Math.round(item.distanceKm * 9)} min alternando ${ratio}, em ritmo de conversa ` +
          `(Z1/Z2${zpRange(z, "Z1", "Z2")}), total de aproximadamente ${formatKmBR(item.distanceKm * 1000)} m. ` +
          "Sem forçar: terminar querendo voltar.";
      } else {
        item.title = `Treino alvo da meta: ${formatDistanceKm(goalKm)} km (corre e caminha)`;
        item.description =
          `${formatDistanceKm(goalKm)} km alternando ${ratio}, em ritmo de conversa ` +
          `(Z1/Z2${zpRange(z, "Z1", "Z2")}). Completar a distância é a meta, sem se preocupar com o tempo.`;
      }
    }
  }

  // Prova dentro do período fora do sábado final: a prova entra no dia
  // dela (substituindo a sessão daquele dia) e o sábado final vira
  // regenerativo, sem duplicar o esforço alvo.
  if (raceInPeriod && race!.raceDate !== workouts[workouts.length - 1].scheduledOn) {
    const raceWeekday = WEEKDAY_NAMES[(parseISO(race!.raceDate)!.getDay() + 6) % 7];
    const raceWeek = Math.floor((parseISO(race!.raceDate)!.getTime() - parseISO(monday)!.getTime()) / (7 * DAY_MS)) + 1;
    const goalPace = goalPaceLabel(race!);
    const raceWorkout = goalWorkout(student.id, raceWeek, raceWeekday,
      `Prova alvo: ${race!.name}`, "prova",
      [
        `Bloco 1 · Aquecimento: 800 m bem leves em Z1${zp(z, "Z1")}, só para soltar as pernas.`,
        "Bloco 2 · Educativos: mobilidade + 3 acelerações progressivas de 100 m, sem forçar.",
        `Bloco 3 · Treino alvo: PROVA ${race!.name} — ${formatDistanceKm(race!.distanceKm)} km` +
          `${race!.location ? ` em ${race!.location}` : ""}` +
          `${race!.goalTime ? `, tempo alvo ${race!.goalTime}${goalPace ? ` (${goalPace})` : ""}` : ""}. Largar controlado e fechar forte.`,
        `Bloco 4 · Desaquecimento: caminhada e trote bem leve em Z1${zp(z, "Z1")} por 10 minutos, hidratar e se alimentar.`,
      ].join("\n"),
      race!.distanceKm, race!.raceDate);
    const sameDay = workouts.findIndex((workout) => workout.scheduledOn === race!.raceDate);
    if (sameDay >= 0) workouts.splice(sameDay, 1, raceWorkout);
    else workouts.push(raceWorkout);
    const finalGoal = workouts.find((workout) => workout.type === "simulado" && workout.week === totalWeeks);
    if (finalGoal) {
      finalGoal.title = "Rodagem regenerativa pós-meta";
      finalGoal.type = "rodagem-leve";
      finalGoal.distanceKm = Math.min(5, caps.easyCapKm);
      finalGoal.description = `${formatKmBR(Math.min(5, caps.easyCapKm))} km bem leves em Z1${zp(z, "Z1")} + mobilidade. Soltar as pernas depois da prova.`;
    }
    workouts.sort((a, b) => (a.scheduledOn || "").localeCompare(b.scheduledOn || ""));
  }

  // Com data de fim, só ficam os treinos dentro do intervalo: semana
  // parcial mantém os dias do modelo, sem deslocar nem vazar.
  const periodWorkouts = exactEnd
    ? workouts.filter((workout) => workout.scheduledOn && workout.scheduledOn >= exactStart && workout.scheduledOn <= exactEnd)
    : workouts;
  const totalKm = periodWorkouts.reduce((sum, workout) => sum + workout.distanceKm, 0);
  const phasesLine = [...new Set(plan.weeks.map((week) => week.phase))].join(" → ");
  const recMonths = recommendedMonths(student.level, goalKm);
  const prerequisiteKm = basePrerequisiteKm(student.level, goalKm);
  const warnings: string[] = [];
  if (exactEnd && (goalDateAfterPeriod || raceAfterPeriod)) {
    warnings.push(
      `⚠️ A planilha termina antes da meta: ela vai só até ${formatRaceDate(exactEnd)}` +
      `${raceAfterPeriod && race ? ` e a prova ${race.name} é em ${formatRaceDate(race.raceDate)}` : input.goalDate ? ` e a meta é em ${formatGoalDateLabel(input.goalDate)}` : ""}. ` +
      "Este recorte é construção até a data de fim, sem polimento nem treino alvo da meta.",
    );
  }
  if (!exactEnd && (plan.shortDeadline || months < recMonths)) {
    warnings.push(
      `⚠️ Prazo curto para a meta a partir da média atual (${formatKmBR(plan.baseWeeklyKm)} km/semana): ` +
      `a planilha de base de ${student.level} para ${formatDistanceKm(goalKm)} km leva ${recMonths} meses ` +
      `(${recMonths * 4} semanas) e aqui são ${months} ${months === 1 ? "mês" : "meses"}. ` +
      "Confira se vale dar mais meses de preparação ou baixar a meta antes de aprovar.",
    );
  }
  if (prerequisiteKm && !neverRan && (currentKm ?? 0) < prerequisiteKm) {
    warnings.push(
      `⚠️ A planilha de base de ${student.level} para ${formatDistanceKm(goalKm)} km pressupõe já correr ` +
      `${formatKmBR(prerequisiteKm)} km (teste de entrada); hoje ${currentKm ? `corre até ${formatKmBR(currentKm)} km` : "a distância atual não foi informada"}. ` +
      "O rascunho nasce a partir do que o aluno corre hoje — confira a progressão antes de aprovar.",
    );
  }
  const warning = warnings.length ? ` ${warnings.join(" ")}` : "";
  return {
    studentId: student.id,
    weeks: totalWeeks,
    status: "rascunho",
    source: "regras-yesplay",
    title: exactEnd
      ? `Treinos de ${formatRaceDate(exactStart)} a ${formatRaceDate(exactEnd)}`
      : `Preparação ${formatDistanceKm(goalKm)} km em ${months} ${months === 1 ? "mês" : "meses"}`,
    startsOn: exactEnd ? exactStart : monday,
    ...(exactEnd ? { endsOn: exactEnd } : {}),
    goalKm,
    goalMonths: months,
    goalFocus: focus,
    goalDate: input.goalDate || undefined,
    adjustedZones: zoneAdjustment.changed ? zoneAdjustment.zones : undefined,
    zoneAdjustmentLabel: zoneAdjustment.label,
    weekPlans: plan.weeks
      .filter((weekPlan) => !exactEnd || periodWorkouts.some((workout) => workout.week === weekPlan.week))
      .map(({ week, phase, startsOn, endsOn, volumeKm }) =>
        ({ week, phase, startsOn, endsOn, volumeKm })),
    summary:
      (exactEnd
        ? `Planilha de ${formatRaceDate(exactStart)} a ${formatRaceDate(exactEnd)}: ${periodWorkouts.length} treino${periodWorkouts.length === 1 ? "" : "s"}. `
        : "") +
      `${analysis.summaryLine} ` +
      (distanceFocus
        ? "Foco: evoluir na distância, não no pace — a progressão do longo e do volume manda, " +
          "o treino forte fica controlado em Z2/Z3, sem intervalado pesado, e o ritmo é o que a aluna já corre. "
        : "Foco: melhorar o pace, com treino de qualidade nas zonas. ") +
      (input.goalDate && !exactEnd
        ? `Data da meta: ${formatGoalDateLabel(input.goalDate)} — a data manda no prazo ` +
          `(~${months} ${months === 1 ? "mês" : "meses"}, ${totalWeeks} semanas de preparação). `
        : input.goalDate && exactEnd
          ? `Data da meta: ${formatGoalDateLabel(input.goalDate)}; a data de fim manda no período desta planilha. `
          : "") +
      `${zoneAdjustment.label} ` +
      (exactEnd
        ? `Meta de ${formatDistanceKm(goalKm)} km; esta planilha cobre ${totalWeeks} semana${totalWeeks === 1 ? "" : "s"} ` +
          `(de ${formatRaceDate(exactStart)} a ${formatRaceDate(exactEnd)}), modelo de ${student.frequency} dias/semana. Fases: ${phasesLine}. ` +
          `Volume de ${formatKmBR(plan.baseWeeklyKm)} km/semana até ${formatKmBR(plan.peakWeeklyKm)} km/semana neste recorte` +
          `${noTaper ? ", sem polimento nem treino alvo forçado no fim do recorte" : ", com polimento e treino alvo da meta no fim"}; ` +
          `longão de sábado com teto de ${formatKmBR(plan.longCapKm)} km. `
        : `Meta de ${formatDistanceKm(goalKm)} km em ${months} ${months === 1 ? "mês" : "meses"} ` +
          `(${totalWeeks} semanas, de ${formatRaceDate(monday)} a ${formatRaceDate(endISO)}), ` +
          `modelo de ${student.frequency} dias/semana. Fases: ${phasesLine}. ` +
          `Volume sobe de ${formatKmBR(plan.baseWeeklyKm)} km/semana até o pico de ${formatKmBR(plan.peakWeeklyKm)} km/semana, ` +
          `com semana regenerativa a cada 4ª semana (volume cai ~35%) e polimento no fim; longão de sábado com teto de ${formatKmBR(plan.longCapKm)} km ` +
          `e treino alvo de ${formatDistanceKm(goalKm)} km na última semana. `) +
      `Volume total planejado de aproximadamente ${formatKmBR(totalKm)} km. ` +
      `Montado para nível ${student.level} com meta de ${formatDistanceKm(goalKm)} km` +
      `${neverRan ? `; nunca correu → começa corre/caminha em minutos/metros, sessão mais longa inicial de ${formatKmBR(plan.initialLongKm)} km` : currentKm ? `; hoje corre até ${formatKmBR(currentKm)} km → longo inicial de ${formatKmBR(plan.initialLongKm)} km` : student.level === "iniciante" ? `; sem distância atual informada, longo inicial conservador de ${formatKmBR(plan.initialLongKm)} km` : ""}: ` +
      `volume de ${formatKmBR(plan.baseWeeklyKm)} até ${formatKmBR(plan.peakWeeklyKm)} km/semana ` +
      `(teto de ${formatKmBR(caps.weeklyCapKm)} km/semana) e longo no máximo ${formatKmBR(caps.longCapKm)} km` +
      (student.level === "iniciante" ? ", começando baixo mesmo se a média do mês vier alta" : "") + ". " +
      (advancedLong
        ? `Modelo avançado de ${formatDistanceKm(goalKm)} km: repetições em 2 blocos e contínuo de ritmo como treinos fortes ` +
          `(manhã forte, regenerativo curto à noite), longão de sábado específico com final em ritmo, ` +
          `funcional de força + core na quarta e domingo de folga. `
        : "") +
      "Complemento das planilhas de base: musculação/resistência de força 2–3x por semana nos dias sem treino forte " +
      "e flexibilidade (3 séries de 30 segundos) 2x por semana, fora dos dias de corrida do modelo. " +
      "O aluno continua vendo só os treinos da semana atual em Minha semana." +
      warning,
    workouts: periodWorkouts,
  };
}

/** Meses de preparação sugeridos a partir da prova alvo (1–12). */
export function monthsUntilRace(raceDate: string, todayISO: string): number {
  const race = parseISO(raceDate);
  const today = parseISO(todayISO);
  if (!race || !today) return 3;
  const weeks = Math.max(1, Math.ceil((race.getTime() - today.getTime()) / (7 * DAY_MS)));
  return clamp(Math.ceil(weeks / 4), 1, 12);
}
