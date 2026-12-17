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
// Meta, prazo e progressão
// ---------------------------------------------------------------------

export const GOAL_SHORTCUTS_KM = [3, 5, 10, 21, 42] as const;

export function validateGoalInput(goalKmText: string, monthsText: string): {
  goalKm?: number;
  months?: number;
  error?: string;
} {
  const goalKm = parseDecimalInput(goalKmText);
  if (goalKm === null || !Number.isFinite(goalKm) || goalKm < 3 || goalKm > 100) {
    return { error: "Meta inválida: informe em km, por exemplo 5, 10, 21 ou 42 (aceita vírgula, ex.: 21,1)." };
  }
  const months = Number(String(monthsText ?? "").trim().replace(",", "."));
  if (!Number.isInteger(months) || months < 1 || months > 12) {
    return { error: "Preparação inválida: informe quantos meses, de 1 a 12." };
  }
  return { goalKm: Math.round(goalKm * 10) / 10, months };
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
 * Sequência de volumes do período: sobe ~6,5% nas semanas de carga,
 * recuperação a cada 4ª semana (~-20%), pico antes do polimento e
 * taper nas últimas 1–2 semanas. O longão cresce junto, com teto por meta.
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
}): { weeks: GoalWeekPlan[]; baseWeeklyKm: number; peakWeeklyKm: number; longCapKm: number; shortDeadline: boolean; initialLongKm: number; currentKm: number | null } {
  const totalWeeks = input.months * 4;
  const monday = mondayISOOf(input.startsOn);
  const level = input.level ?? "avançado";
  const caps = trainingCaps(level, input.frequency, input.goalKm);
  // Base ancorada na média do mês, mas nunca acima do teto do
  // nível/meta — nem quando o volume planejado publicado veio alto
  // (ex.: longo de 15 km já publicado para iniciante de meta 5 km).
  // Sem feedback, o padrão é o do nível (iniciante começa baixo).
  const neverRan = input.currentKm === 0;
  const base = neverRan
    ? input.frequency * 2.2
    : input.baseWeeklyKm && input.baseWeeklyKm > 0
      ? clamp(input.baseWeeklyKm, 6, caps.weeklyCapKm)
      : caps.baseWeeklyKm;
  const freqFactor = input.frequency === 3 ? 0.85 : input.frequency === 5 ? 1.08 : 1;
  const desiredPeak = Math.min(
    caps.weeklyCapKm,
    Math.max(clamp(input.goalKm * 1.55, 22, 72) * freqFactor, base * 1.05),
  );
  const longCap = caps.longCapKm;
  const taperWeeks = totalWeeks >= 12 ? 2 : 1;
  const loadWeeks = totalWeeks - taperWeeks;

  const weeks: GoalWeekPlan[] = [];
  let loadVolume = base;
  // Longo inicial proporcional: iniciante de meta 5 km começa em
  // 3–5 km mesmo se a média/base vier alta; sobe no máximo 0,5 km/semana.
  // "Hoje corre até X km" manda no longo inicial: quem faz só 3 km
  // começa com longo de ~3 km. Iniciante sem esse dado: padrão 3 km.
  const currentKm = input.currentKm && input.currentKm > 0 ? input.currentKm : null;
  const longCeilingStart = neverRan ? 2 : currentKm ?? (level === "iniciante" ? 3 : Infinity);
  let loadLong = clamp(
    Math.min(base * 0.38, caps.longStartKm + (level === "avançado" ? 2 : 1), longCeilingStart),
    2,
    longCap,
  );
  const longStepCap = level === "iniciante" ? 0.5 : 1.5;
  const growthRate = level === "iniciante" ? 1.05 : level === "intermediário" ? 1.06 : 1.065;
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
      volume = loadVolume * 0.8;
      longKm = Math.max(3, loadLong * 0.8);
    } else {
      if (week > 1) {
        loadVolume = Math.min(desiredPeak, loadVolume * growthRate);
        loadLong = Math.min(longCap, loadLong * 1.07, loadLong + longStepCap);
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
    clamp(Math.min(base * 0.38, caps.longStartKm + (level === "avançado" ? 2 : 1), longCeilingStart), 2, longCap) *
      Math.pow(1.07, Math.max(0, loadWeeks - 1)),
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
}): CycleDraft {
  const { student, goalKm, months, analysis } = input;
  const z = student.zones;
  const monday = mondayISOOf(input.startsOn);
  const caps = trainingCaps(student.level, student.frequency, goalKm);
  const neverRan = input.currentKm === 0;
  const currentKm = neverRan
    ? 0
    : input.currentKm && input.currentKm > 0
      ? input.currentKm
      : analysis.current.biggestKm;
  if (neverRan || currentKm || student.level === "iniciante") {
    const sessionCap = neverRan ? 3 : (currentKm ?? 3) + 1;
    caps.strongCapKm = Math.min(caps.strongCapKm, sessionCap);
    caps.easyCapKm = Math.min(caps.easyCapKm, sessionCap);
  }
  const plan = planGoalWeeks({
    goalKm, months, frequency: student.frequency,
    baseWeeklyKm: analysis.baseWeeklyKm, startsOn: monday, level: student.level,
    currentKm,
  });
  const totalWeeks = plan.weeks.length;
  const endISO = plan.weeks[totalWeeks - 1].endsOn;
  const race = input.race && parseISO(input.race.raceDate) ? input.race : null;
  const raceInPeriod = race !== null && race.raceDate >= monday && race.raceDate <= endISO;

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

  const workouts: Workout[] = [];
  for (const weekPlan of plan.weeks) {
    const { week } = weekPlan;
    const finalWeek = week === totalWeeks;
    const dateOf = (weekday: string) =>
      addDaysISO(weekPlan.startsOn, WEEKDAY_NAMES.indexOf(weekday));
    // Distribui o volume da semana: longão fixo no sábado e o restante
    // entre as sessões do modelo (quarta do modelo de 5 dias sempre leve).
    const nonLong = Math.max(6, weekPlan.volumeKm - weekPlan.longKm);
    // Sessão nenhuma passa do teto do nível/meta (forte, ritmo e leve).
    const share = (fraction: number, cap = caps.strongCapKm) =>
      clamp(roundHalf(nonLong * fraction), 2.5, cap);
    const strong = strongRotation[(week - 1) % strongRotation.length];
    const rhythm = rhythmRotation[(week - 1) % rhythmRotation.length];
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
            "Largar controlado, guardar energia para a segunda metade e fechar forte.",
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
            description: strongWorkout(z, `${formatKmBR(strongKm)} km controlados em Z2${zp(z, "Z2")}, terminando em Z4${zp(z, "Z4")} sem forçar.`),
          })
        : strongDay("Segunda", strongKm, strong(strongKm)));
      workouts.push(easy("Quarta", share(0.47, caps.easyCapKm), weekPlan.recovery ? "Rodagem regenerativa" : "Rodagem leve"));
      workouts.push(longDay());
    } else {
      workouts.push(easy("Segunda", share(student.frequency === 5 ? 0.2 : 0.24, caps.easyCapKm), "Rodagem leve de regeneração"));
      const strongKm = share(student.frequency === 5 ? 0.26 : 0.34);
      workouts.push(weekPlan.recovery
        ? strongDay("Terça", strongKm, {
            title: "Fartlek leve", type: "fartlek",
            description: strongWorkout(z, `6x (2' em Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' leve em Z1${zp(z, "Z1")}).`),
          })
        : strongDay("Terça", strongKm, strong(strongKm)));
      if (student.frequency === 5) {
        // Quarta extra do modelo de 5 dias: sempre leve em Z1/Z2.
        workouts.push(goalWorkout(student.id, week, "Quarta", "Rodagem leve Z1/Z2", "rodagem-leve",
          `${formatKmBR(share(0.2, caps.easyCapKm))} km bem leves em Z1/Z2${zpRange(z, "Z1", "Z2")} + mobilidade.`,
          share(0.2, caps.easyCapKm), dateOf("Quarta")));
      }
      const rhythmKm = share(student.frequency === 5 ? 0.34 : 0.42);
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
      const isGoalDay = item.week === totalWeeks && item.weekday === "Sábado";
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

  const totalKm = workouts.reduce((sum, workout) => sum + workout.distanceKm, 0);
  const phasesLine = [...new Set(plan.weeks.map((week) => week.phase))].join(" → ");
  const warning = plan.shortDeadline
    ? ` ⚠️ Prazo curto para a meta a partir da média atual (${formatKmBR(plan.baseWeeklyKm)} km/semana): ` +
      `a subida segura não alcança o pico ideal em ${months} ${months === 1 ? "mês" : "meses"}. ` +
      "Confira se vale dar mais meses de preparação ou baixar a meta antes de aprovar."
    : "";
  return {
    studentId: student.id,
    weeks: totalWeeks,
    status: "rascunho",
    source: "regras-yesplay",
    title: `Preparação ${formatDistanceKm(goalKm)} km em ${months} ${months === 1 ? "mês" : "meses"}`,
    startsOn: monday,
    goalKm,
    goalMonths: months,
    weekPlans: plan.weeks.map(({ week, phase, startsOn, endsOn, volumeKm }) =>
      ({ week, phase, startsOn, endsOn, volumeKm })),
    summary:
      `${analysis.summaryLine} ` +
      `Meta de ${formatDistanceKm(goalKm)} km em ${months} ${months === 1 ? "mês" : "meses"} ` +
      `(${totalWeeks} semanas, de ${formatRaceDate(monday)} a ${formatRaceDate(endISO)}), ` +
      `modelo de ${student.frequency} dias/semana. Fases: ${phasesLine}. ` +
      `Volume sobe de ${formatKmBR(plan.baseWeeklyKm)} km/semana até o pico de ${formatKmBR(plan.peakWeeklyKm)} km/semana, ` +
      `com recuperação a cada 4ª semana e polimento no fim; longão de sábado com teto de ${formatKmBR(plan.longCapKm)} km ` +
      `e treino alvo de ${formatDistanceKm(goalKm)} km na última semana. ` +
      `Volume total planejado de aproximadamente ${formatKmBR(totalKm)} km. ` +
      `Montado para nível ${student.level} com meta de ${formatDistanceKm(goalKm)} km` +
      `${neverRan ? `; nunca correu → começa corre/caminha em minutos/metros, sessão mais longa inicial de ${formatKmBR(plan.initialLongKm)} km` : currentKm ? `; hoje corre até ${formatKmBR(currentKm)} km → longo inicial de ${formatKmBR(plan.initialLongKm)} km` : student.level === "iniciante" ? `; sem distância atual informada, longo inicial conservador de ${formatKmBR(plan.initialLongKm)} km` : ""}: ` +
      `volume de ${formatKmBR(plan.baseWeeklyKm)} até ${formatKmBR(plan.peakWeeklyKm)} km/semana ` +
      `(teto de ${formatKmBR(caps.weeklyCapKm)} km/semana) e longo no máximo ${formatKmBR(caps.longCapKm)} km` +
      (student.level === "iniciante" ? ", começando baixo mesmo se a média do mês vier alta" : "") + ". " +
      "O aluno continua vendo só os treinos da semana atual em Minha semana." +
      warning,
    workouts,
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
