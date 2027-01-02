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
import { workoutTotalKm } from "./workoutDistance";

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


// ---------------------------------------------------------------------
// Pedido escrito na descrição da Criação de treinos (2026-12-18)
// ---------------------------------------------------------------------

/**
 * Jefferson quer escrever o pedido, ex.: "crie novo treino para 30 dias
 * tirando base na última planilha só melhorando conforme a evolução que
 * ele teve". A interpretação é determinística, aqui no app, sem chave
 * de IA externa: reconhece duração, base na última planilha e
 * progressão conforme a evolução. O que não for reconhecido é avisado
 * na tela e registrado no resumo, nunca fingido como entendido.
 */
/** Tipo de sessão citado para um dia da semana no pedido escrito. */
export type WeekSessionKind =
  | "leve" | "forte" | "regenerativo" | "ritmo" | "intervalado"
  | "tiro" | "fartlek" | "educativos" | "longo" | "folga";

export interface CreationRequest {
  text: string;
  durationDays?: number;
  durationLabel?: string;
  useLastPlan: boolean;
  useEvolution: boolean;
  /** "sem base anterior / primeira planilha": não usar planilha nem feedback anterior. */
  noPreviousBase: boolean;
  /** Foco citado no texto ("melhorar pace" / "evoluir na distância"). */
  focus?: GoalFocus;
  /** "ajustando as zonas": recalcular zonas pela análise do mês. */
  adjustZones: boolean;
  /**
   * Piso do treino leve citado ("os leves todos acima de 8km",
   * "leve no mínimo 8 km", "distância menor 8 km"): nenhum leve
   * gerado abaixo disso, salvo teto de segurança de iniciante.
   */
  easyMinKm?: number;
  /**
   * Desenho da semana citado dia a dia (ex.: segunda leve, terça
   * forte, quarta regenerativo, quinta folga, sábado longo, domingo
   * folga). Dia não citado vira folga. Só vale com 2+ dias citados.
   */
  weekDesign?: Partial<Record<string, WeekSessionKind>>;
  recognized: boolean;
  /** Sobrou algo no texto que o app não aplica automaticamente. */
  hasUnrecognizedPart: boolean;
  /** Confere em português do que foi entendido. */
  understoodLabel: string;
}

const WEEKDAY_SHORT: Record<string, string> = {
  "Segunda": "seg", "Terça": "ter", "Quarta": "qua", "Quinta": "qui",
  "Sexta": "sex", "Sábado": "sáb", "Domingo": "dom",
};

/** "seg leve, ter forte, qua regenerativo, qui folga, sex folga, sáb longo, dom folga" */
export function weekDesignLabel(
  design: Partial<Record<string, WeekSessionKind>>,
  easyMinKm?: number,
): string {
  return WEEKDAY_NAMES
    .map((weekday) => {
      const kind = design[weekday] ?? "folga";
      const floor = kind === "leve" && easyMinKm
        ? ` (mínimo ${String(easyMinKm).replace(".", ",")} km)`
        : "";
      return `${WEEKDAY_SHORT[weekday]} ${kind}${floor}`;
    })
    .join(", ");
}

function normalizeRequestText(text: string): string {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function parseCreationRequest(text: string): CreationRequest {
  const original = String(text ?? "").trim();
  const normalized = normalizeRequestText(original);
  let rest = ` ${normalized} `;

  let durationDays: number | undefined;
  let durationLabel: string | undefined;
  const durationMatch = normalized.match(/(\d{1,3})\s*(dias?|semanas?|meses|mes)\b/);
  if (durationMatch) {
    const amount = Number(durationMatch[1]);
    const unit = durationMatch[2];
    const days = unit.startsWith("dia") ? amount : unit.startsWith("semana") ? amount * 7 : amount * 30;
    if (amount > 0 && days >= 7 && days <= 360) {
      durationDays = days;
      durationLabel = unit.startsWith("dia")
        ? `${amount} dia${amount === 1 ? "" : "s"}`
        : unit.startsWith("semana")
          ? `${amount} semana${amount === 1 ? "" : "s"} (${days} dias)`
          : `${amount} ${amount === 1 ? "mês" : "meses"} (${days} dias)`;
      rest = rest.replace(durationMatch[0], " ");
    }
  }

  // "Sem base anterior / primeira planilha" vem antes da base na
  // última planilha: "sem planilha anterior" não pode casar com ela.
  const noBasePattern =
    /(sem\s+base\s+anterior|sem\s+planilha\s+anterior|sem\s+base|primeira\s+planilha|primeiro\s+ciclo|comecando\s+do\s+zero|alun[ao]\s+nov[ao]|sem\s+historico)/;
  const noPreviousBase = noBasePattern.test(normalized);
  if (noPreviousBase) rest = rest.replace(new RegExp(noBasePattern.source, "g"), " ");

  // Piso do treino leve (2026-12-22): "os leves todos acima de 8km",
  // "leve no mínimo 8 km", "distância menor 8 km". Vem antes do
  // desenho da semana para o "leves" daqui não virar tipo de um dia.
  let easyMinKm: number | undefined;
  const kmAmount = String.raw`(\d+(?:[.,]\d+)?)\s*km\b`;
  const easyFloorPatterns = [
    new RegExp(String.raw`\b(?:os\s+)?leves?\s+(?:todos\s+)?(?:de\s+)?(?:acima\s+de|no\s+minimo|minimo\s+de|pelo\s+menos|a\s+partir\s+de)\s*${kmAmount}`),
    new RegExp(String.raw`\bnenhum\s+leve\s+abaixo\s+de\s*${kmAmount}`),
    new RegExp(String.raw`\b(?:distancia\s+menor|menor\s+distancia)\s*(?:de\s+|ser\s+|seja\s+|por\s+exemplo\s+|:\s*)*${kmAmount}`),
    new RegExp(String.raw`\b(?:minimo|piso)\s+de\s*${kmAmount}\s+(?:nos?|para\s+os?)\s+leves?\b`),
    new RegExp(String.raw`\bleve\s+minimo\s+de\s*${kmAmount}`),
  ];
  for (const pattern of easyFloorPatterns) {
    const match = rest.match(pattern);
    if (!match) continue;
    const value = Number(match[1].replace(",", "."));
    if (value >= 1 && value <= 30) {
      easyMinKm = value;
      rest = rest.replace(pattern, " ");
    }
    break;
  }

  // "progredindo do histórico de treino anterior" (2026-12-22) é base
  // no que o aluno já fez, igual a "base na última planilha".
  const historyPattern =
    /(historico\s+(?:de\s+treino\s+)?anterior|historico\s+do\s+aluno|treino\s+anterior)/;
  const lastPlanPattern =
    /(tirando\s+base\s+na\s+ultima\s+planilha|base\s+na\s+ultima\s+planilha|ultima\s+planilha|planilha\s+anterior|planilha\s+passada|ultimo\s+ciclo|base\s+na\s+ultima)/;
  const useHistoryBase = !noPreviousBase && historyPattern.test(rest);
  const useLastPlan = !noPreviousBase && (useHistoryBase || lastPlanPattern.test(rest));
  if (useLastPlan) {
    rest = rest
      .replace(new RegExp(historyPattern.source, "g"), " ")
      .replace(new RegExp(lastPlanPattern.source, "g"), " ");
  }

  // "ajustando as zonas de treino": zonas recalculadas pela análise
  // do mês (o gerador já ajusta; aqui é reconhecer e mostrar).
  const adjustZonesPattern =
    /(ajustando\s+(?:as\s+)?zonas(?:\s+de\s+treino)?|ajustar\s+(?:as\s+)?zonas|zonas\s+ajustadas|recalculando\s+(?:as\s+)?zonas|recalcular\s+(?:as\s+)?zonas)/;
  const adjustZones = !noPreviousBase && adjustZonesPattern.test(rest);
  if (adjustZones) rest = rest.replace(new RegExp(adjustZonesPattern.source, "g"), " ");

  // Foco citado: "voltado a melhorar pace", "foco no pace" ou
  // "evoluir na distância". Vem antes da evolução para "melhorar
  // pace" não virar progressão conforme evolução.
  let focus: GoalFocus | undefined;
  const paceFocusPattern =
    /((voltad[ao]\s+a\s+)?melhorar\s+(o\s+)?pace|baixar\s+(o\s+)?(pace|tempo)|foco\s+(no\s+|em\s+)?pace|melhorar\s+o\s+tempo)/;
  const distanceFocusPattern =
    /(evoluir\s+na\s+distancia|melhorar\s+(a\s+)?distancia|foco\s+(na\s+|em\s+)?distancia|aumentar\s+(a\s+)?distancia)/;
  if (paceFocusPattern.test(rest)) {
    focus = "pace";
    rest = rest.replace(new RegExp(paceFocusPattern.source, "g"), " ");
  } else if (distanceFocusPattern.test(rest)) {
    focus = "distancia";
    rest = rest.replace(new RegExp(distanceFocusPattern.source, "g"), " ");
  }

  // Desenho da semana dia a dia: "segunda leve, terça forte, quarta
  // regenerativos, quinta folga, sábado longo e domingo folga".
  // Aceita com/sem acento, "treino/de" entre o dia e o tipo e o tipo
  // antes do dia ("leve na segunda").
  // Plurais valem (2026-12-22): "terças treino fortes", "quinta leves".
  const dayNames: Record<string, string> = {
    segundas: "Segunda", segunda: "Segunda", seg: "Segunda",
    tercas: "Terça", terca: "Terça", ter: "Terça",
    quartas: "Quarta", quarta: "Quarta", qua: "Quarta",
    quintas: "Quinta", quinta: "Quinta", qui: "Quinta",
    sextas: "Sexta", sexta: "Sexta", sex: "Sexta",
    sabados: "Sábado", sabado: "Sábado", sab: "Sábado",
    domingos: "Domingo", domingo: "Domingo", dom: "Domingo",
  };
  const kindNames: Record<string, WeekSessionKind> = {
    leves: "leve", leve: "leve", rodagens: "leve", rodagem: "leve",
    fortes: "forte", forte: "forte",
    regenerativos: "regenerativo", regenerativo: "regenerativo",
    regenerativas: "regenerativo", regenerativa: "regenerativo",
    ritmos: "ritmo", ritmo: "ritmo",
    ritmados: "ritmo", ritmado: "ritmo", ritmadas: "ritmo", ritmada: "ritmo",
    intervalados: "intervalado", intervalado: "intervalado",
    tiros: "tiro", tiro: "tiro", fartleks: "fartlek", fartlek: "fartlek",
    educativos: "educativos", educativo: "educativos",
    longos: "longo", longo: "longo", longoes: "longo", longao: "longo",
    folgas: "folga", folga: "folga", descansos: "folga", descanso: "folga",
  };
  const dayAlt = Object.keys(dayNames).join("|");
  const kindAlt = Object.keys(kindNames).join("|");
  const design: Partial<Record<string, WeekSessionKind>> = {};
  // Lista de dias sem tipo colado (2026-12-22): "mudando para terça
  // quinta e sabado" — os dias citados são os dias de treino e o
  // resto é folga; o tipo de cada um pode vir depois na frase
  // ("terças treino fortes e quinta leves ao sabado logo") e manda
  // sobre o padrão pela posição na lista.
  const listedDays: string[] = [];
  const dayListPattern = new RegExp(
    String.raw`\b(?:mudando|mudar|passando|passar|trocando|trocar)\s+(?:os\s+dias\s+)?(?:para|pra)\s+` +
    String.raw`|\bagora\s+(?:treina\s+)?(?:em|na|no|para|pra)\s+` +
    String.raw`|\b(?:dias?\s+de\s+treino|treinos?)\s+(?:em|na|no|para|pra|:)\s+` +
    String.raw`|\btreinar\s+(?:em|na|no)\s+` +
    String.raw`|\btreinos?\s+(?=(?:${dayAlt})(?:-feira)?\b\s*(?:,|\be\b)\s*(?:${dayAlt})\b)`,
    "g",
  );
  let listAnchor: RegExpExecArray | null;
  while ((listAnchor = dayListPattern.exec(rest)) !== null) {
    const tail = rest.slice(dayListPattern.lastIndex);
    const listMatch = tail.match(new RegExp(
      String.raw`^((?:${dayAlt})(?:-feira)?\b(?:\s*,\s*|\s+e\s+|\s+)(?:${dayAlt})(?:-feira)?\b` +
      String.raw`(?:(?:\s*,\s*|\s+e\s+|\s+)(?:${dayAlt})(?:-feira)?\b)*)`,
    ));
    if (!listMatch) continue;
    const dayMatches = [...listMatch[1].matchAll(new RegExp(String.raw`\b(${dayAlt})(?:-feira)?\b`, "g"))];
    let days = dayMatches.map((match) => dayNames[match[1]]);
    let consumed = listMatch[1].length;
    // "...e sabado tercas treino fortes": a lista não pode engolir o
    // dia que abre a cláusula seguinte com tipo. Se o último dia da
    // lista vem seguido de tipo, ele volta para o texto e o tipo
    // dele é lido na passada dia+tipo abaixo.
    const afterList = tail.slice(consumed);
    if (days.length >= 3 &&
        new RegExp(String.raw`^\s*(?:treino\s+(?:de\s+)?)?(?:${kindAlt}|logo)\b`).test(afterList)) {
      const last = dayMatches[dayMatches.length - 1];
      consumed = last.index ?? consumed;
      days = days.slice(0, -1);
    }
    if (days.length < 2) continue;
    for (const day of days) if (!listedDays.includes(day)) listedDays.push(day);
    rest = `${rest.slice(0, listAnchor.index)} ${rest.slice(dayListPattern.lastIndex + consumed)}`;
    dayListPattern.lastIndex = 0;
  }
  const dayFirst = new RegExp(
    `\\b(${dayAlt})(?:-feira)?\\b\\s*(?:de\\s+|treino\\s+de\\s+|treino\\s+|:\\s*)?(${kindAlt})\\b`, "g");
  rest = rest.replace(dayFirst, (_match, day: string, kind: string) => {
    design[dayNames[day]] = kindNames[kind];
    return " ";
  });
  // "ao sabado logo" (2026-12-22): "logo" é o longo dele, mas só como
  // tipo colado ao dia — "logo" em outro lugar da frase não vira treino.
  const dayLogo = new RegExp(
    `\\b(${dayAlt})(?:-feira)?\\b\\s*(?:de\\s+|treino\\s+de\\s+|treino\\s+|:\\s*)?logo\\b`, "g");
  rest = rest.replace(dayLogo, (_match, day: string) => {
    design[dayNames[day]] = "longo";
    return " ";
  });
  const kindFirst = new RegExp(
    `\\b(${kindAlt})\\b\\s+(?:na|no)\\s+(${dayAlt})(?:-feira)?\\b`, "g");
  rest = rest.replace(kindFirst, (_match, kind: string, day: string) => {
    if (!design[dayNames[day]]) design[dayNames[day]] = kindNames[kind];
    return " ";
  });
  const logoFirst = new RegExp(
    `\\blogo\\b\\s+(?:na|no)\\s+(${dayAlt})(?:-feira)?\\b`, "g");
  rest = rest.replace(logoFirst, (_match, day: string) => {
    if (!design[dayNames[day]]) design[dayNames[day]] = "longo";
    return " ";
  });
  // Dia da lista sem tipo citado depois: padrão do modelo pela
  // posição (3 dias: forte, leve, longo; 4: leve, forte, ritmo, longo).
  if (listedDays.length >= 2) {
    const positional: WeekSessionKind[] =
      listedDays.length === 2 ? ["forte", "longo"]
      : listedDays.length === 3 ? ["forte", "leve", "longo"]
      : listedDays.length === 4 ? ["leve", "forte", "ritmo", "longo"]
      : ["leve", "forte", "leve", "ritmo", "longo", "leve", "folga"];
    listedDays.forEach((day, index) => {
      if (!design[day]) design[day] = positional[Math.min(index, positional.length - 1)];
    });
  }
  // Um dia solto ("sábado longo") não redesenha a semana inteira:
  // o desenho só manda com 2+ dias citados; aí o não citado é folga.
  const weekDesign = Object.keys(design).length >= 2 ? design : undefined;

  const evolutionPattern =
    /(conforme\s+a\s+evolucao|evolucao\s+que\s+(ele|ela)\s+teve|melhorando|melhorar\s+conforme|progredindo|progredir|progressao|evoluindo|evolucao)/;
  const useEvolution = !noPreviousBase && evolutionPattern.test(rest);
  if (useEvolution) rest = rest.replace(new RegExp(evolutionPattern.source, "g"), " ");

  // Palavras comuns do pedido que não são uma instrução nova.
  const filler = new Set([
    "crie", "cria", "criar", "monte", "monta", "montar", "gere", "gera", "gerar",
    "novo", "nova", "treino", "treinos", "planilha", "para", "pra", "de", "do",
    "da", "dos", "das", "o", "a", "os", "as", "um", "uma", "tirando", "base",
    "na", "no", "em", "so", "conforme", "que", "ele", "ela", "teve", "aluno",
    "aluna", "dele", "dela", "com", "e", "por", "favor", "sendo", "voltado",
    "voltada", "anterior", "primeira", "primeiro", "sem", "foco", "pace",
    "mudando", "mudar", "passando", "trocando", "historico", "ajustando",
    "ajustar", "zonas", "zona", "todos", "todas", "acima", "minimo",
  ]);
  const leftover = rest
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !filler.has(word) && !/^\d+$/.test(word));
  const recognized = Boolean(
    durationDays || useLastPlan || useEvolution || noPreviousBase || focus || weekDesign || easyMinKm,
  );
  const parts = [
    durationDays ? `${durationDays} dias de planilha` : null,
    noPreviousBase ? "primeira planilha sem base anterior" : null,
    focus === "pace" ? "foco melhorar o pace" : focus === "distancia" ? "foco evoluir na distância" : null,
    useLastPlan
      ? useHistoryBase ? "base no histórico anterior" : "base na última planilha do aluno"
      : null,
    useEvolution ? "progressão conforme a evolução do último mês" : null,
    adjustZones ? "zonas ajustadas" : null,
    weekDesign ? weekDesignLabel(weekDesign, easyMinKm) : null,
    !weekDesign && easyMinKm
      ? `leve com mínimo de ${String(easyMinKm).replace(".", ",")} km`
      : null,
  ].filter(Boolean);
  return {
    text: original,
    durationDays,
    durationLabel,
    useLastPlan,
    useEvolution,
    noPreviousBase,
    focus,
    adjustZones,
    easyMinKm,
    weekDesign,
    recognized,
    hasUnrecognizedPart: leftover.length > 0,
    understoodLabel: recognized
      ? `Entendi: ${parts.join(" · ")}.`
      : "Não reconheci duração, base, foco, dias da semana nem evolução nesse texto.",
  };
}

/** Fim da planilha a partir da duração pedida: 30 dias de 18/12 vão até 16/01. */
export function planEndFromDuration(startsOn: string, durationDays: number): string {
  return addDaysISO(startsOn.slice(0, 10), durationDays - 1);
}

export interface LastPlanStats {
  title?: string;
  startsOn?: string;
  workoutsCount: number;
  weeksCount: number;
  /** Volume semanal planejado médio da última planilha (km/semana). */
  weeklyKm: number;
  /** Maior treino planejado da última planilha (km). */
  biggestKm: number;
  /** Maior longo planejado (tipo longo); sem tipo, o maior treino. */
  longKm: number;
  /** Dias/tipos da estrutura, ex.: "Segunda forte · Quarta leve · Sábado longo". */
  structureLabel: string;
  /** Total planejado da planilha anterior (km). */
  totalKm: number;
  /** Km realmente feitos/adaptados nessa planilha, pelo feedback. */
  doneKm: number;
  doneCount: number;
  adaptedCount: number;
  missedCount: number;
  /** Treinos da planilha já vencidos até hoje (base da adesão). */
  dueCount: number;
  /** (feitos + adaptados/2) / vencidos, em %. */
  adherencePercent: number | null;
}

/**
 * Última planilha publicada do aluno: o ciclo mais recente (por
 * cycleId/cycleStartsOn quando o banco traz; senão a janela de 4
 * semanas que termina no treino publicado mais recente).
 */
export function lastPlanStats(workouts: Workout[], studentId: string, todayISO?: string): LastPlanStats | null {
  const own = workouts.filter(
    (workout) => workout.studentId === studentId && workoutDateISO(workout) && workout.distanceKm > 0,
  );
  if (!own.length) return null;
  const groups = new Map<string, Workout[]>();
  for (const workout of own) {
    const key = workout.cycleId || workout.cycleStartsOn || "";
    if (!key) continue;
    groups.set(key, [...(groups.get(key) || []), workout]);
  }
  let selected: Workout[];
  if (groups.size) {
    selected = [...groups.values()].sort((a, b) => {
      const latest = (list: Workout[]) => list.map((w) => workoutDateISO(w) || "").sort().at(-1) || "";
      return latest(b).localeCompare(latest(a));
    })[0];
  } else {
    const latestDate = own.map((w) => workoutDateISO(w)!).sort().at(-1)!;
    const from = addDaysISO(latestDate, -27);
    selected = own.filter((workout) => (workoutDateISO(workout) || "") >= from);
  }
  const dates = selected.map((w) => workoutDateISO(w)!).sort();
  const weekKeys = new Set(selected.map((w) => mondayISOOf(workoutDateISO(w)!)));
  const weeksCount = Math.max(1, weekKeys.size);
  const totalKm = selected.reduce((sum, workout) => sum + workout.distanceKm, 0);
  const biggestKm = Math.max(...selected.map((w) => w.distanceKm));
  const longs = selected.filter((w) => w.type === "longo");
  const longKm = longs.length ? Math.max(...longs.map((w) => w.distanceKm)) : biggestKm;
  const byWeekday = new Map<string, string>();
  for (const workout of [...selected].sort((a, b) => (a.scheduledOn || "").localeCompare(b.scheduledOn || ""))) {
    if (!byWeekday.has(workout.weekday)) byWeekday.set(workout.weekday, workout.title);
  }
  const structureLabel = WEEKDAY_NAMES
    .filter((weekday) => byWeekday.has(weekday))
    .map((weekday) => `${weekday} ${byWeekday.get(weekday)}`)
    .join(" · ");
  // O que foi feito nessa planilha (feedback real), não só o planejado:
  // km feitos, feitos/adaptados/não feitos e adesão dos já vencidos.
  const doneWorkouts = selected.filter((w) => w.status === "feito");
  const adaptedWorkouts = selected.filter((w) => w.status === "adaptado");
  const doneKm = [...doneWorkouts, ...adaptedWorkouts].reduce(
    (sum, workout) => sum + (workout.actualKm && workout.actualKm > 0 ? workout.actualKm : workout.distanceKm || 0),
    0,
  );
  const dueWorkouts = todayISO
    ? selected.filter((w) => (workoutDateISO(w) || "") <= todayISO.slice(0, 10))
    : selected;
  const dueDone = dueWorkouts.filter((w) => w.status === "feito").length;
  const dueAdapted = dueWorkouts.filter((w) => w.status === "adaptado").length;
  return {
    title: selected.find((w) => w.cycleTitle)?.cycleTitle,
    startsOn: selected.find((w) => w.cycleStartsOn)?.cycleStartsOn || dates[0],
    workoutsCount: selected.length,
    weeksCount,
    weeklyKm: round1(totalKm / weeksCount),
    biggestKm: round1(biggestKm),
    longKm: round1(longKm),
    structureLabel,
    totalKm: round1(totalKm),
    doneKm: round1(doneKm),
    doneCount: doneWorkouts.length,
    adaptedCount: adaptedWorkouts.length,
    missedCount: selected.filter((w) => w.status === "nao-feito").length,
    dueCount: dueWorkouts.length,
    adherencePercent: dueWorkouts.length
      ? Math.round(((dueDone + dueAdapted * 0.5) / dueWorkouts.length) * 100)
      : null,
  };
}

export interface EvolutionProgression {
  level: "boa" | "moderada" | "fraca" | "sem-feedback";
  /** Crescimento semanal do volume de carga (ex.: 0.06 = +6%/semana). */
  weeklyGrowthRate: number;
  /** Subida do longo por semana de carga (km). */
  longIncrementKm: number;
  label: string;
}

/**
 * Progressão decidida pela evolução real do último mês: evolução boa
 * com adesão alta progride; fraca/adesão baixa progride bem pouco;
 * sem feedback suficiente, mantém o patamar sem inventar evolução.
 */
export function progressionFromEvolution(
  analysis: LastMonthAnalysis,
  level: Student["level"],
): EvolutionProgression {
  if (!analysis.sufficient) {
    return {
      level: "sem-feedback",
      weeklyGrowthRate: 0,
      longIncrementKm: 0,
      label: "sem feedback suficiente do último mês para medir evolução — volume e longo mantidos no patamar da base, sem evolução inventada",
    };
  }
  const adherence = analysis.current.adherencePercent ?? 0;
  const improved = analysis.paceTrend === "melhorou" || analysis.volumeTrend === "melhorou";
  const worsened = analysis.paceTrend === "piorou" && analysis.volumeTrend !== "melhorou";
  if (adherence >= 85 && improved && !worsened) {
    return {
      level: "boa",
      weeklyGrowthRate: level === "iniciante" ? 0.04 : 0.06,
      longIncrementKm: level === "iniciante" ? 0.5 : 1,
      label: `evolução boa no último mês (adesão de ${adherence}%) — progressão gradual de volume e longo semana a semana`,
    };
  }
  if (adherence < 60 || worsened) {
    return {
      level: "fraca",
      weeklyGrowthRate: 0.01,
      longIncrementKm: level === "iniciante" ? 0.15 : 0.25,
      label: `evolução fraca/adesão baixa no último mês (adesão de ${adherence}%) — progressão bem pequena, quase mantendo o patamar`,
    };
  }
  return {
    level: "moderada",
    weeklyGrowthRate: level === "iniciante" ? 0.025 : 0.03,
    longIncrementKm: level === "iniciante" ? 0.3 : 0.5,
    label: `evolução moderada no último mês (adesão de ${adherence}%) — progressão leve de volume e longo`,
  };
}

export interface CreationRequestApplication {
  request: CreationRequest;
  lastPlan?: LastPlanStats | null;
  progression?: EvolutionProgression | null;
  /** Meta veio do campo abaixo (manda) ou foi inferida do patamar atual. */
  goalKmSource?: "campo" | "inferida";
}

// ---------------------------------------------------------------------
// Copiar treino de outro aluno (pedido de Jefferson em 2026-12-18)
// ---------------------------------------------------------------------

/**
 * Jefferson quer copiar a planilha de um aluno para outro, só com as
 * zonas do aluno de destino. Copia estrutura, títulos, dias e
 * distâncias; nunca copia feedback, ficha, mensagens, pagamentos nem
 * dados pessoais da origem. O resultado é rascunho editável.
 */
export interface StudentPlanOption {
  id: string;
  title: string;
  startsOn?: string;
  endsOn?: string;
  workoutsCount: number;
  weeksCount: number;
  weeklyKm: number;
  biggestKm: number;
  workouts: Workout[];
}

function sortPlanWorkouts(workouts: Workout[]): Workout[] {
  return [...workouts].sort((a, b) =>
    (workoutDateISO(a) || "").localeCompare(workoutDateISO(b) || "") ||
    a.week - b.week ||
    WEEKDAY_NAMES.indexOf(a.weekday) - WEEKDAY_NAMES.indexOf(b.weekday) ||
    a.title.localeCompare(b.title, "pt-BR"));
}

/** Planilhas/ciclos publicados de um aluno, da mais recente para a mais antiga. */
export function studentPlanOptions(workouts: Workout[], studentId: string): StudentPlanOption[] {
  const own = workouts.filter((workout) => workout.studentId === studentId && workout.distanceKm > 0);
  if (!own.length) return [];
  const groups = new Map<string, Workout[]>();
  for (const workout of own) {
    const key = workout.cycleId || workout.cycleStartsOn || "sem-ciclo";
    groups.set(key, [...(groups.get(key) || []), workout]);
  }
  return [...groups.entries()]
    .map(([id, list]) => {
      const sorted = sortPlanWorkouts(list);
      const dates = sorted.map((w) => workoutDateISO(w)).filter(Boolean) as string[];
      const weeksCount = Math.max(1, new Set(sorted.map((w) => {
        const date = workoutDateISO(w);
        return date ? mondayISOOf(date) : `semana-${w.week}`;
      })).size);
      const totalKm = sorted.reduce((sum, workout) => sum + workout.distanceKm, 0);
      return {
        id,
        title: sorted.find((w) => w.cycleTitle)?.cycleTitle ||
          (id === "sem-ciclo" ? "Treinos publicados" : "Planilha publicada"),
        startsOn: sorted.find((w) => w.cycleStartsOn)?.cycleStartsOn || dates[0],
        endsOn: dates.at(-1),
        workoutsCount: sorted.length,
        weeksCount,
        weeklyKm: round1(totalKm / weeksCount),
        biggestKm: round1(Math.max(...sorted.map((w) => w.distanceKm))),
        workouts: sorted,
      };
    })
    .sort((a, b) =>
      (b.endsOn || "").localeCompare(a.endsOn || "") ||
      (b.startsOn || "").localeCompare(a.startsOn || ""));
}

function hasZonePace(zones: Student["zones"], key: (typeof ZONE_KEYS)[number]): boolean {
  const pace = String(zones?.[key]?.pace ?? "").trim();
  return Boolean(pace && pace !== "—" && pace !== "-");
}

/**
 * Troca os paces/velocidades da origem pelas zonas do destino.
 * Primeiro apaga todo pace/velocidade escrito (parênteses e solto),
 * depois cola o pace+velocidade do destino em cada zona citada, no
 * formato novo "5km Z1 (pace · velocidade)". Sem zona cadastrada no
 * destino, fica só a zona — pace nunca é inventado.
 */
const LEVEL_RANK: Record<Student["level"], number> = { "iniciante": 0, "intermediário": 1, "avançado": 2 };

/**
 * Zona de qualidade ajustada ao nível de quem recebe a cópia:
 * destino um nível abaixo baixa um degrau (Z5→Z4, Z4→Z3, Z3→Z2),
 * dois abaixo baixa dois (Z5→Z3); destino acima sobe, com teto Z5.
 * Z1 (aquecimento/desaquecimento/trote) e Z2 (leve) não mudam.
 */
export function copiedZoneForLevel(zone: (typeof ZONE_KEYS)[number], levelShift: number): (typeof ZONE_KEYS)[number] {
  const index = ZONE_KEYS.indexOf(zone);
  if (index <= 1 || levelShift === 0) return zone;
  const shifted = Math.min(4, Math.max(1, index + levelShift));
  return ZONE_KEYS[shifted];
}

export function rewriteDescriptionForZones(
  description: string,
  zones: Student["zones"],
  levelShift = 0,
  mapping?: Map<string, string>,
): string {
  let text = String(description ?? "");
  // Parênteses com pace/velocidade da origem, ex.: (6'10–5'25/km · 9,7–11,1 km/h)
  text = text.replace(/\s*\([^)]*(?:\d{1,2}[':]\d{2}|km\/h)[^)]*\)/g, "");
  // Pace/velocidade soltos fora de parênteses.
  text = text
    .replace(/\b(?:pace|ritmo)\s+(?:de\s+)?\d{1,2}[':]\d{2}(?:\s*[–-]\s*\d{1,2}[':]\d{2})?\s*(?:\/km|por km)?/gi, "")
    .replace(/\d{1,2}[':]\d{2}(?:\s*[–-]\s*\d{1,2}[':]\d{2})?\s*\/km/gi, "")
    .replace(/\d+(?:[.,]\d+)?(?:\s*[–-]\s*\d+(?:[.,]\d+)?)?\s*km\/h/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;)])/g, "$1");
  // Cola as zonas do destino em cada Z1–Z5 citado (inclusive Z2/Z3 e
  // "Z5, lomba," preservando a palavra depois da zona).
  text = text.replace(
    /\bZ([1-5])(?:\s*\/\s*Z([1-5]))?(\s*,\s*[^(),\n]{1,30},)?/g,
    (_match, first: string, second: string | undefined, descriptor: string | undefined) => {
      const originFrom = `Z${first}` as (typeof ZONE_KEYS)[number];
      const originTo = second ? (`Z${second}` as (typeof ZONE_KEYS)[number]) : null;
      const from = copiedZoneForLevel(originFrom, levelShift);
      const to = originTo ? copiedZoneForLevel(originTo, levelShift) : null;
      if (mapping && levelShift !== 0) {
        if (from !== originFrom) mapping.set(originFrom, from);
        if (originTo && to && to !== originTo) mapping.set(originTo, to);
      }
      const label = to && to !== from ? `${from}/${to}` : from;
      const zoneText = to && to !== from ? zpRange(zones, from, to) : zp(zones, from);
      return descriptor ? `${label}${descriptor}${zoneText}` : `${label}${zoneText}`;
    },
  );
  return text.trim();
}

export function copyPlanToStudent(input: {
  sourceStudent: Student;
  targetStudent: Student;
  sourceWorkouts: Workout[];
  /** Data de início da planilha do destino (aaaa-mm-dd). */
  startsOn: string;
  /** Nível usado para o destino nesta criação (padrão: cadastro). */
  targetLevel?: Student["level"];
  /** Hoje corre até (km) do destino, para o aviso de distância alta. */
  currentKm?: number | null;
  /** Meta escolhida (km), quando houver, para o teto do aviso. */
  goalKm?: number | null;
}): CycleDraft {
  const { sourceStudent, targetStudent } = input;
  const source = sortPlanWorkouts(input.sourceWorkouts.filter((w) => w.distanceKm > 0));
  if (!source.length) throw new Error("A planilha de origem não tem treinos para copiar.");
  const requestedStart = input.startsOn.slice(0, 10);
  if (!parseISO(requestedStart)) throw new Error("Confira a Data de início da planilha do aluno de destino.");
  // Desloca em semanas inteiras: mantém os dias da semana e o
  // espaçamento da origem, com o primeiro treino no início pedido ou
  // no próximo dia do modelo (nunca antes da data de início).
  const firstSourceDate = workoutDateISO(source[0]);
  let shiftDays = 0;
  if (firstSourceDate) {
    const rawDiff = Math.round((parseISO(requestedStart)!.getTime() - parseISO(firstSourceDate)!.getTime()) / DAY_MS);
    shiftDays = Math.ceil(rawDiff / 7) * 7;
  }
  const firstCopiedDate = firstSourceDate ? addDaysISO(firstSourceDate, shiftDays) : requestedStart;
  const firstMonday = mondayISOOf(firstCopiedDate);
  const missingZones = ZONE_KEYS.filter((key) => !hasZonePace(targetStudent.zones, key));
  const targetLevel = input.targetLevel ?? targetStudent.level;
  const levelShift = LEVEL_RANK[targetLevel] - LEVEL_RANK[sourceStudent.level];
  const zoneMapping = new Map<string, string>();
  let withoutZoneCount = 0;
  const workouts: Workout[] = source.map((workout, index) => {
    const sourceDate = workoutDateISO(workout);
    const scheduledOn = sourceDate ? addDaysISO(sourceDate, shiftDays) : addDaysISO(firstCopiedDate, index * 2);
    const week = Math.max(1, Math.floor((parseISO(mondayISOOf(scheduledOn))!.getTime() - parseISO(firstMonday)!.getTime()) / (7 * DAY_MS)) + 1);
    const description = rewriteDescriptionForZones(workout.description, targetStudent.zones, levelShift, zoneMapping);
    if (!/\bZ[1-5]\b/.test(description)) withoutZoneCount += 1;
    return {
      id: `${targetStudent.id}-copia-${index + 1}-${scheduledOn}-${workout.type || "treino"}`,
      studentId: targetStudent.id,
      week,
      weekday: WEEKDAY_NAMES[(parseISO(scheduledOn)!.getDay() + 6) % 7],
      title: workout.title,
      type: workout.type,
      description,
      // Cópia mantém estrutura e total idênticos aos da origem,
      // somando todos os blocos da descrição copiada.
      distanceKm: workoutTotalKm(workout),
      status: "pendente" as const,
      scheduledOn,
    };
  });
  const endsOn = workouts.at(-1)?.scheduledOn || firstCopiedDate;
  const weeks = Math.max(...workouts.map((w) => w.week));
  const weekPlans = Array.from({ length: weeks }, (_, index) => {
    const week = index + 1;
    const startsOn = addDaysISO(firstMonday, index * 7);
    return {
      week,
      phase: "Cópia",
      startsOn,
      endsOn: addDaysISO(startsOn, 6),
      volumeKm: round1(workouts.filter((w) => w.week === week).reduce((sum, w) => sum + w.distanceKm, 0)),
    };
  }).filter((plan) => workouts.some((w) => w.week === plan.week));
  const biggestKm = Math.max(...workouts.map((w) => w.distanceKm));
  const totalKm = round1(workouts.reduce((sum, w) => sum + w.distanceKm, 0));
  const caps = trainingCaps(targetLevel, targetStudent.frequency, input.goalKm && input.goalKm > 0 ? input.goalKm : Math.max(biggestKm, 10));
  const currentKm = input.currentKm && input.currentKm > 0 ? input.currentKm : null;
  const tooHighForCurrent = currentKm !== null && biggestKm > Math.max(currentKm * 1.25, currentKm + 2);
  const tooHighForLevel = biggestKm > caps.longCapKm;
  const warnings: string[] = [];
  if (missingZones.length) {
    warnings.push(
      `⚠️ ${targetStudent.name} ainda não tem ${missingZones.join(", ")} cadastrada: ` +
      "as descrições copiadas mostram só a zona, sem pace inventado. Cadastre as zonas dele e copie de novo, ou edite o rascunho.",
    );
  }
  if (tooHighForCurrent || tooHighForLevel) {
    warnings.push(
      `⚠️ Confira antes de aprovar: o maior treino copiado tem ${formatKmBR(biggestKm)} km` +
      `${currentKm ? ` e hoje ${targetStudent.name} corre até ${formatKmBR(currentKm)} km` : ""}` +
      `${tooHighForLevel ? `, acima do teto de longo de ${formatKmBR(caps.longCapKm)} km para nível ${targetLevel}` : ""}. ` +
      "A cópia não foi bloqueada, porque foi o que você pediu — edite as distâncias no rascunho se precisar.",
    );
  }
  if (withoutZoneCount) {
    warnings.push(`⚠️ ${withoutZoneCount} treino(s) de origem não citavam zona na descrição; confira a zona deles no rascunho.`);
  }
  return {
    studentId: targetStudent.id,
    weeks,
    status: "rascunho",
    source: "manual",
    title: `Treinos copiados de ${sourceStudent.name}`,
    startsOn: requestedStart,
    endsOn,
    weekPlans,
    summary:
      `Cópia de treino: planilha de ${sourceStudent.name} copiada para ${targetStudent.name}, ` +
      `${workouts.length} treino${workouts.length === 1 ? "" : "s"} de ${formatRaceDate(firstCopiedDate)} a ${formatRaceDate(endsOn)} ` +
      `(início pedido: ${formatRaceDate(requestedStart)}; datas deslocadas em semanas inteiras, mantendo os dias da semana, ` +
      `a estrutura idêntica à origem — mesmos treinos, títulos, distâncias, repetições e blocos, sem escalar distância; total de ${formatKmBR(totalKm)} km, maior treino de ${formatKmBR(biggestKm)} km). ` +
      (levelShift === 0
        ? `Mesmo nível (${targetLevel}): os rótulos Z1–Z5 da estrutura foram mantidos, com pace e velocidade pelas zonas de ${targetStudent.name}. `
        : zoneMapping.size
          ? `Zonas de qualidade ajustadas ao nível de ${targetStudent.name} (${targetLevel}, ${levelShift < 0 ? "menor" : "maior"} que o de ${sourceStudent.name}, ${sourceStudent.level}): ` +
            `${[...zoneMapping.entries()].sort().map(([from, to]) => `${from} da origem virou ${to} para ${targetStudent.name}`).join("; ")}; ` +
            "aquecimento, desaquecimento e trote seguem em Z1 e o leve em Z1/Z2, com pace e velocidade pelas zonas dele. "
          : `Nível de ${targetStudent.name} (${targetLevel}) diferente do de ${sourceStudent.name} (${sourceStudent.level}), sem zona de qualidade para ajustar nesta planilha; pace e velocidade pelas zonas dele. `) +
      (missingZones.length
        ? "Os paces da origem foram removidos e, sem zonas completas do destino, as descrições mostram só a zona. "
        : `Os paces e velocidades são das zonas de ${targetStudent.name} (Z5 ${targetStudent.zones.Z5.pace}), não os de ${sourceStudent.name}. `) +
      "Não foram copiados feedback, ficha de saúde, mensagens, pagamentos nem dados pessoais da origem — só a estrutura dos treinos. " +
      "Rascunho editável: confira e só aprove para publicar; depois de publicado, o aluno continua vendo só a semana atual." +
      (warnings.length ? ` ${warnings.join(" ")}` : ""),
    workouts,
  };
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
  /** Longo inicial ancorado (ex.: maior longo da última planilha). */
  initialLongKm?: number | null;
  /** Crescimento semanal decidido pela evolução (0 = manter). */
  weeklyGrowthRate?: number;
  /** Subida do longo por semana de carga decidida pela evolução. */
  longIncrementKm?: number;
}): { weeks: GoalWeekPlan[]; baseWeeklyKm: number; peakWeeklyKm: number; longCapKm: number; shortDeadline: boolean; initialLongKm: number; currentKm: number | null } {
  const totalWeeks = input.totalWeeks ?? input.months * 4;
  const monday = mondayISOOf(input.startsOn);
  const level = input.level ?? "avançado";
  const focus = input.focus ?? "pace";
  const caps = trainingCaps(level, input.frequency, input.goalKm);
  const advancedLong = applyAdvancedLongGoalCaps(caps, level, input.frequency, input.goalKm);
  if (focus === "distancia" && level === "intermediário" && input.goalKm >= 21) {
    // Intermediária que já corre 15 km rumo aos primeiros 21km: o pico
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
    // Quem já corre 15 km no longo não tem semana de 18km: a base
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
    : input.initialLongKm && input.initialLongKm > 0
      ? clamp(
          Math.min(input.initialLongKm, longCap, currentKm ?? Infinity),
          2,
          longCap,
        )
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
  const longIncrement = input.longIncrementKm !== undefined
    ? Math.min(longStepCap, Math.max(0, input.longIncrementKm))
    : Math.min(
        longStepCap,
        Math.max(0.15, (longCap - initialLoadLong) / incrementCount),
      );
  const growthRate = input.weeklyGrowthRate !== undefined
    ? 1 + Math.max(0, input.weeklyGrowthRate)
    : focus === "distancia"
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
        loadLong = focus === "distancia" || input.longIncrementKm !== undefined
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
    focus === "distancia" || input.longIncrementKm !== undefined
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
  /** Pedido escrito na descrição, já interpretado (duração/base/evolução). */
  creationRequest?: CreationRequestApplication;
}): CycleDraft {
  const { student, goalKm, months, analysis } = input;
  const request = input.creationRequest?.request;
  // Foco citado no pedido escrito ("melhorar pace") manda sobre o botão.
  const focus = request?.focus ?? input.focus ?? "pace";
  const distanceFocus = focus === "distancia";
  // "Sem base anterior / primeira planilha": nada de planilha nem de
  // feedback anterior como base — nem volume, nem longo, nem zonas
  // recalculadas pelo mês. Vale o modelo do nível/meta e as zonas
  // cadastradas da aluna.
  const noPreviousBase = Boolean(request?.noPreviousBase);
  const weekDesign = request?.weekDesign;
  const designTrainingDays = weekDesign
    ? WEEKDAY_NAMES.filter((weekday) => weekDesign[weekday] && weekDesign[weekday] !== "folga")
    : [];
  // Frequência do desenho citado (4 dias no caso dela), para os tetos
  // e o volume combinarem com os dias que ele desenhou.
  const designFrequency = (designTrainingDays.length
    ? Math.min(5, Math.max(3, designTrainingDays.length))
    : student.frequency) as Student["frequency"];
  // Pace de cada treino sai das zonas do aluno, já ajustadas pela
  // análise do último mês (sem mutar o cadastro: só grava ao publicar).
  const zoneAdjustment = noPreviousBase
    ? {
        zones: student.zones, changed: false, shiftSeconds: 0,
        previousZ5: student.zones?.Z5?.pace?.trim() || "",
        newZ5: student.zones?.Z5?.pace?.trim() || "",
        label: "Zonas cadastradas mantidas, sem recálculo por mês anterior (primeira planilha).",
      }
    : adjustZonesFromMonth(student.zones, analysis);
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
  const caps = trainingCaps(student.level, designFrequency, goalKm);
  const advancedLong = !weekDesign && applyAdvancedLongGoalCaps(caps, student.level, student.frequency, goalKm);
  if (distanceFocus && student.level === "intermediário" && goalKm >= 21) {
    caps.longCapKm = Math.max(caps.longCapKm, Math.min(longRunCapKm(goalKm), 19));
  }
  const neverRan = input.currentKm === 0;
  const currentKm = neverRan
    ? 0
    : input.currentKm && input.currentKm > 0
      ? input.currentKm
      : noPreviousBase ? null : analysis.current.biggestKm;
  if (neverRan || student.level === "iniciante" || (currentKm && student.level !== "avançado")) {
    const sessionCap = neverRan ? 3 : (currentKm ?? 3) + 1;
    caps.strongCapKm = Math.min(caps.strongCapKm, sessionCap);
    caps.easyCapKm = Math.min(caps.easyCapKm, sessionCap);
  }
  // Piso do leve pedido por escrito ("leves todos acima de 8km",
  // 2026-12-22): intermediário/avançado obedece mesmo acima do teto
  // padrão da rodagem leve (7 km no intermediário), até o teto do
  // longo. Iniciante e nunca correu: o teto de segurança manda e o
  // resumo avisa o conflito em vez de obedecer cego.
  const easyMinKm = request?.easyMinKm;
  const easyFloorCeilingKm = neverRan
    ? 3
    : student.level === "iniciante"
      ? caps.easyCapKm
      : caps.longCapKm;
  const effectiveEasyMinKm = easyMinKm
    ? Math.min(easyMinKm, easyFloorCeilingKm)
    : undefined;
  const easyFloorHeldByCap = Boolean(easyMinKm && effectiveEasyMinKm && effectiveEasyMinKm < easyMinKm);
  const requestApp = input.creationRequest;
  const requestLastPlan = !noPreviousBase && requestApp?.request.useLastPlan ? requestApp.lastPlan ?? null : null;
  const requestProgression = !noPreviousBase && requestApp?.request.useEvolution ? requestApp.progression ?? null : null;
  const plan = planGoalWeeks({
    goalKm, months, frequency: designFrequency,
    // Base na última planilha ancora o volume; sem ela, vale a média
    // do último mês como antes. Primeira planilha sem base anterior:
    // volume padrão do nível/meta, sem média de mês nenhum.
    baseWeeklyKm: noPreviousBase ? null : requestLastPlan ? requestLastPlan.weeklyKm : analysis.baseWeeklyKm,
    startsOn: monday, level: student.level,
    currentKm, focus,
    ...(periodWeeks ? { totalWeeks: periodWeeks } : {}),
    ...(noTaper ? { noTaper: true } : {}),
    ...(requestLastPlan ? { initialLongKm: requestLastPlan.longKm } : {}),
    ...(requestProgression
      ? { weeklyGrowthRate: requestProgression.weeklyGrowthRate, longIncrementKm: requestProgression.longIncrementKm }
      : {}),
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
          description: strongWorkout(z, `${clamp(Math.round(km), 6, 12)}x600m Z5${zp(z, "Z5")} com [2' trote Z1${zp(z, "Z1")}]. Ritmo de prova curta, guiado pela sua Z5.`),
        }
      : {
          title: "Intervalado forte", type: "intervalado",
          description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x1.000m Z4${zp(z, "Z4")} com [2' trote Z1${zp(z, "Z1")}].`),
        },
    (km: number) => ({
      title: "Fartlek", type: "fartlek",
      description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x (3' Z4/Z5${zpRange(z, "Z4", "Z5")} / 2' trote Z2${zp(z, "Z2")}).`),
    }),
    (km: number) => ({
      title: "Progressivo", type: "progressivo",
      description: strongWorkout(z, `${formatKmBR(km)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")} → Z4${zp(z, "Z4")}, progressivo.`),
    }),
    (km: number) => ({
      title: "Força em lombas", type: "lombas",
      description: strongWorkout(z, `${student.level === "iniciante" ? 6 : 10}x250m Z5, lomba,${zp(z, "Z5")} com [250m descida trote Z1${zp(z, "Z1")}] + fortalecimento.`),
    }),
  ];
  const rhythmRotation = [
    (km: number) => ({
      title: "Ritmado", type: "ritmado",
      description: strongWorkout(z, `${formatKmBR(km)}km Z3${zp(z, "Z3")}, contínuo, no ritmo da meta de ${formatDistanceKm(goalKm)} km.`),
    }),
    (km: number) => ({
      title: "Progressivo de ritmo", type: "progressivo",
      description: strongWorkout(z, `${formatKmBR(km)}km: 2km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")} → Z4${zpRange(z, "Z3", "Z4")}.`),
    }),
    (km: number) => ({
      title: "Lombas de potência", type: "lombas",
      description: strongWorkout(z, `${student.level === "iniciante" ? 5 : 8}x250m Z5, subida,${zp(z, "Z5")}, com [250m descida trote Z1${zp(z, "Z1")}] + rodagem Z2${zp(z, "Z2")}.`),
    }),
    (km: number) => ({
      title: "Simulado de ritmo", type: "simulado",
      description: strongWorkout(z, `2x${formatKmBR(Math.max(2, km / 2 - 1))}km Z4${zp(z, "Z4")} com [3' trote Z1${zp(z, "Z1")}]. Reavaliação do período.`),
    }),
  ];

  // Foco distância: qualidade controlada em Z2/Z3, sem intervalado
  // pesado nem forçar zona alta — quem manda é a progressão do longo
  // e do volume, no pace que a aluna já corre (6'00, 7'00, tanto faz).
  const distanceStrongRotation = [
    (km: number) => ({
      title: "Progressivo controlado", type: "progressivo",
      description: strongWorkout(z, `${formatKmBR(km)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")}, progressivo controlado, sem forçar o ritmo. O foco é evoluir na distância.`),
    }),
    (km: number) => ({
      title: "Fartlek leve", type: "fartlek",
      description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x (3' Z3${zp(z, "Z3")} / 2' trote Z2${zp(z, "Z2")}), tudo controlado, sem sprint.`),
    }),
    (km: number) => ({
      title: "Rodagem ritmada leve", type: "ritmado",
      description: strongWorkout(z, `${formatKmBR(km)}km Z2/Z3${zpRange(z, "Z2", "Z3")}, contínuo, ritmo confortável do começo ao fim.`),
    }),
    (km: number) => ({
      title: "Lombas leves", type: "lombas",
      description: strongWorkout(z, `${student.level === "iniciante" ? 5 : 8}x250m Z3, lomba,${zp(z, "Z3")} com [250m descida caminhando/trote Z1${zp(z, "Z1")}] + rodagem Z2${zp(z, "Z2")}.`),
    }),
  ];
  const distanceRhythmRotation = [
    (km: number) => ({
      title: "Ritmado confortável", type: "ritmado",
      description: strongWorkout(z, `${formatKmBR(km)}km Z2/Z3${zpRange(z, "Z2", "Z3")}, contínuo, no ritmo que dá para sustentar rumo à meta de ${formatDistanceKm(goalKm)} km.`),
    }),
    (km: number) => ({
      title: "Progressivo de distância", type: "progressivo",
      description: strongWorkout(z, `${formatKmBR(km)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")}, progressivo, sem acelerar além do confortável.`),
    }),
    (km: number) => ({
      title: "Blocos Z3", type: "ritmado",
      description: strongWorkout(z, `3x${formatKmBR(Math.max(2, km / 3 - 0.5))}km Z3${zp(z, "Z3")} com [2' trote Z1${zp(z, "Z1")}], esforço controlado.`),
    }),
    (km: number) => ({
      title: "Rodagem longa da semana", type: "rodagem-leve",
      description: `${formatKmBR(km)}km Z2${zp(z, "Z2")} + mobilidade. Volume confortável para sustentar a evolução na distância.`,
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
          { blocks: "2x4x800m", recovery: "200m" },
          { blocks: "2x5x800m", recovery: "200m" },
          { blocks: "2x4x1.500m", recovery: "2'" },
          { blocks: "2x3x2.000m", recovery: "2'" },
          { blocks: "2x5x1.000m", recovery: "200m" },
          { blocks: "2x4x800m", recovery: "400m" },
        ][(week - 1) % 6];
        return {
          title: "Repetições em 2 blocos", type: "intervalado",
          description: strongWorkout(z,
            `${reps.blocks} Z4/Z5${zpRange(z, "Z4", "Z5")} com [${reps.recovery} trote Z1${zp(z, "Z1")}] entre as repetições ` +
            `e 4' pausa entre os blocos. À noite: regenerativo curto Z1${zp(z, "Z1")}.`),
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
            description: strongWorkout(z, `${formatKmBR(km)}km Z2/Z3${zpRange(z, "Z2", "Z3")}, contínuo, base aeróbia sem forçar.`),
          },
          {
            title: "Fartlek controlado", type: "fartlek",
            description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 8)}x (2' Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' trote Z2${zp(z, "Z2")}), sem sprint.`),
          },
          {
            title: "Progressivo controlado", type: "progressivo",
            description: strongWorkout(z, `${formatKmBR(km)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")} → Z4${zp(z, "Z4")}, progressivo, sem forçar.`),
          },
        ][(week - 1) % 3];
      }
      if (fraction > 0.7 && goalKm <= 10 && !exactEnd) {
        return {
          title: "Intervalado curto", type: "intervalado",
          description: strongWorkout(z, `${clamp(Math.round(km), 6, 8)}x500m Z5${zp(z, "Z5")} com [2' trote Z1${zp(z, "Z1")}]. Tiro curto de pico, como nas planilhas de base.`),
        };
      }
      return [
        {
          title: "Intervalado forte", type: "intervalado",
          description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x1.000m Z4${zp(z, "Z4")} com [2' trote Z1${zp(z, "Z1")}].`),
        },
        {
          title: "Fartlek", type: "fartlek",
          description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x (3' Z4${zp(z, "Z4")} / 2' trote Z2${zp(z, "Z2")}).`),
        },
        {
          title: "Progressivo", type: "progressivo",
          description: strongWorkout(z, `${formatKmBR(km)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")} → Z4${zp(z, "Z4")}, progressivo.`),
        },
      ][(week - 1) % 3];
    };
    const advancedRhythmRotation = [
      (km: number) => ({
        title: "Contínuo de ritmo", type: "ritmado",
        description: strongWorkout(z, `${formatKmBR(km)}km Z3${zp(z, "Z3")}, contínuo em ritmo, perto do ritmo da meta. À noite: regenerativo curto Z1${zp(z, "Z1")}.`),
      }),
      (km: number) => ({
        title: "Contínuo progressivo", type: "progressivo",
        description: strongWorkout(z, `${formatKmBR(km)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")} → Z3/Z4${zpRange(z, "Z3", "Z4")}, progressivo. À noite: regenerativo curto Z1${zp(z, "Z1")}.`),
      }),
      (km: number) => ({
        title: "Contínuo aero-ritmo", type: "ritmado",
        description: strongWorkout(z, `${formatKmBR(km / 2)}km Z2${zp(z, "Z2")} + ${formatKmBR(km / 2)}km Z3${zp(z, "Z3")} = ${formatKmBR(km)}km, aero-ritmo. À noite: regenerativo curto Z1${zp(z, "Z1")}.`),
      }),
    ];
    const rhythm = distanceFocus
      ? distanceRhythmRotation[(week - 1) % distanceRhythmRotation.length]
      : advancedLong
        ? advancedRhythmRotation[(week - 1) % advancedRhythmRotation.length]
        : rhythmRotation[(week - 1) % rhythmRotation.length];
    const lightKm = Math.min(weekPlan.recovery || weekPlan.taper ? 5 : 8, caps.easyCapKm);

    // Piso do leve do pedido escrito vale para todo leve, menos a
    // ativação/polimento da semana final, que continua curta.
    const flooredEasyKm = (km: number) =>
      effectiveEasyMinKm && !finalWeek && !weekPlan.taper
        ? Math.max(km, effectiveEasyMinKm)
        : km;
    const easy = (weekday: string, km: number, title = "Rodagem leve") => {
      const easyKm = flooredEasyKm(km);
      return goalWorkout(student.id, week, weekday, title, "rodagem-leve",
        `${formatKmBR(easyKm)}km Z1/Z2${zpRange(z, "Z1", "Z2")} + mobilidade.` +
        (student.level === "iniciante" ? " Pode alternar trote e caminhada para completar sem forçar." : ""),
        easyKm, dateOf(weekday));
    };
    const strongDay = (weekday: string, km: number, session: { title: string; type: string; description: string }) =>
      goalWorkout(student.id, week, weekday, session.title, session.type, session.description, km, dateOf(weekday));
    const longDay = (weekday = "Sábado") =>
      goalWorkout(student.id, week, weekday,
        weekPlan.recovery ? "Longo leve" : weekPlan.taper ? "Longo leve de polimento" : "Longo progressivo",
        "longo",
        weekPlan.recovery || weekPlan.taper
          ? `1km Z1${zp(z, "Z1")} + ${formatKmBR(Math.max(1, weekPlan.longKm - 1))}km Z2${zp(z, "Z2")}. Todo confortável.`
          : distanceFocus
            ? `1km Z1${zp(z, "Z1")} + ${formatKmBR(Math.max(1, weekPlan.longKm - 1))}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")} se estiver bem = ${formatKmBR(weekPlan.longKm)}km, rumo à meta de ${formatDistanceKm(goalKm)} km. Sem se preocupar com o pace: completar a distância é o objetivo.`
            : advancedLong
              ? `Longo específico: ${formatKmBR(Math.max(1, weekPlan.longKm - clamp(Math.round(weekPlan.longKm * 0.35), 4, goalKm >= 38 ? 12 : 10)))}km Z2${zp(z, "Z2")} + ` +
                `${formatKmBR(clamp(Math.round(weekPlan.longKm * 0.35), 4, goalKm >= 38 ? 12 : 10))}km Z3${zp(z, "Z3")}, fechamento em ritmo = ${formatKmBR(weekPlan.longKm)}km, rumo à meta de ${formatDistanceKm(goalKm)} km.`
              : student.level === "iniciante"
                ? `1km Z1${zp(z, "Z1")} + ${formatKmBR(Math.max(1, weekPlan.longKm - 1))}km Z2${zp(z, "Z2")} = ${formatKmBR(weekPlan.longKm)}km, rumo à meta de ${formatDistanceKm(goalKm)} km. Longo confortável, sem forçar o pace.`
                : `1km Z1${zp(z, "Z1")} + ${formatKmBR(Math.max(1, weekPlan.longKm - 1))}km Z2/Z3${zpRange(z, "Z2", "Z3")} → Z4${zp(z, "Z4")} = ${formatKmBR(weekPlan.longKm)}km, rumo à meta de ${formatDistanceKm(goalKm)} km.`,
        weekPlan.longKm, dateOf(weekday));

    if (weekDesign) {
      // Desenho da semana citado no pedido escrito manda nos dias e
      // nos tipos: só gera nos dias de treino citados, folga sem
      // treino e dia não citado também é folga. Volume, tetos e
      // longo continuam os do nível/meta (iniciante 5 km não ganha
      // longo alto nem forte pesado, mesmo com foco em pace).
      const weights: Record<WeekSessionKind, number> = {
        leve: 1, forte: 1.2, regenerativo: 0.7, ritmo: 1.1,
        intervalado: 1.2, tiro: 1.1, fartlek: 1.15, educativos: 0.6,
        longo: 0, folga: 0,
      };
      const nonLongDays = designTrainingDays.filter((weekday) => weekDesign[weekday] !== "longo");
      const totalWeight = nonLongDays.reduce((sum, weekday) => sum + weights[weekDesign[weekday]!], 0) || 1;
      const phaseFraction = week / Math.max(4, totalWeeks);
      const beginnerEarly = student.level === "iniciante" && phaseFraction <= 0.4;
      const kmFor = (weekday: string) => {
        const kind = weekDesign[weekday]!;
        const cap = kind === "regenerativo" ? Math.min(4, caps.easyCapKm)
          : kind === "leve" || kind === "educativos" ? caps.easyCapKm
          : caps.strongCapKm;
        return clamp(roundHalf((nonLong * weights[kind]) / totalWeight), 2, cap);
      };
      const goalDay = designTrainingDays.includes("Sábado") && weekDesign["Sábado"] === "longo"
        ? "Sábado"
        : designTrainingDays.find((weekday) => weekDesign[weekday] === "longo")
          ?? designTrainingDays.at(-1);
      for (const weekday of designTrainingDays) {
        const kind = weekDesign[weekday]!;
        const km = kmFor(weekday);
        if (finalWeek && weekday === goalDay) {
          const goalPace = race ? goalPaceLabel(race) : "";
          workouts.push(goalWorkout(student.id, week, weekday,
            raceInPeriod ? `Prova alvo: ${race!.name}` : `Treino alvo da meta: ${formatDistanceKm(goalKm)}km`,
            raceInPeriod ? "prova" : "simulado",
            [
              "Bloco 1 · Educativos: mobilidade + 3x100m acelerações progressivas, sem forçar.",
              `Bloco 2 · Aquecimento: 1km Z1${zp(z, "Z1")} + 400m Z1${zp(z, "Z1")}.`,
              `Bloco 3 · Treino alvo: ${raceInPeriod ? `PROVA ${race!.name} — ` : ""}${formatDistanceKm(goalKm)}km` +
                `${raceInPeriod && race!.location ? ` em ${race!.location}` : ""}` +
                `${raceInPeriod && race!.goalTime ? `, tempo alvo ${race!.goalTime}${goalPace ? ` (${goalPace})` : ""}` : ""}. ` +
                (distanceFocus
                  ? "Largar controlado e completar a distância no seu ritmo, sem se preocupar com o pace: chegar é a meta."
                  : "Largar controlado, guardar energia para a segunda metade e fechar forte."),
              `Bloco 4 · Desaquecimento: 10min caminhada/trote Z1${zp(z, "Z1")}, hidratar e se alimentar.`,
            ].join("\n"),
            goalKm, dateOf(weekday)));
          continue;
        }
        if (kind === "longo") { workouts.push(longDay(weekday)); continue; }
        if (finalWeek || weekPlan.taper) {
          workouts.push(easy(weekday, Math.min(km, 4, caps.easyCapKm),
            kind === "regenerativo" ? "Rodagem regenerativa" : "Ativação leve"));
          continue;
        }
        if (kind === "leve") { workouts.push(easy(weekday, km)); continue; }
        if (kind === "regenerativo") {
          workouts.push(goalWorkout(student.id, week, weekday, "Rodagem regenerativa", "rodagem-leve",
            `${formatKmBR(km)}km Z1${zp(z, "Z1")} + mobilidade. Regenerativo curto e solto, só para recuperar.`,
            km, dateOf(weekday)));
          continue;
        }
        if (kind === "educativos") {
          workouts.push(strongDay(weekday, km, {
            title: "Educativos + rodagem leve", type: "educativos",
            description: strongWorkout(z, `${formatKmBR(km)}km Z2${zp(z, "Z2")} + educativos técnicos, sem forçar o ritmo.`),
          }));
          continue;
        }
        if (weekPlan.recovery) {
          workouts.push(strongDay(weekday, km, {
            title: "Fartlek leve de recuperação", type: "fartlek",
            description: strongWorkout(z, `6x (2' Z3${zp(z, "Z3")} / 2' trote Z1${zp(z, "Z1")}), tudo controlado, semana regenerativa.`),
          }));
          continue;
        }
        if (kind === "forte") {
          workouts.push(strongDay(weekday, km, beginnerEarly
            ? {
                title: "Forte controlado", type: "fartlek",
                description: strongWorkout(z, `6x (2' Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' trote Z1${zp(z, "Z1")}), forte controlado para iniciante, sem sprint.`),
              }
            : strongFor(km)));
          continue;
        }
        if (kind === "ritmo") {
          workouts.push(strongDay(weekday, km, beginnerEarly
            ? {
                title: "Ritmado controlado", type: "ritmado",
                description: strongWorkout(z, `${formatKmBR(km)}km Z2/Z3${zpRange(z, "Z2", "Z3")}, contínuo controlado, sem forçar.`),
              }
            : rhythm(km)));
          continue;
        }
        if (kind === "intervalado") {
          workouts.push(strongDay(weekday, km, beginnerEarly
            ? {
                title: "Intervalado controlado", type: "intervalado",
                description: strongWorkout(z, `${clamp(Math.round(km - 2), 3, 8)}x (2' Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' trote Z1${zp(z, "Z1")}), controlado, sem sprint.`),
              }
            : {
                title: "Intervalado forte", type: "intervalado",
                description: strongWorkout(z, `${clamp(Math.round(km - 2.4), 3, 10)}x1.000m Z4${zp(z, "Z4")} com [2' trote Z1${zp(z, "Z1")}].`),
              }));
          continue;
        }
        if (kind === "tiro") {
          workouts.push(strongDay(weekday, km, beginnerEarly
            ? {
                title: "Tiros controlados", type: "intervalado",
                description: strongWorkout(z, `6x300m Z4${zp(z, "Z4")} com [2' trote Z1${zp(z, "Z1")}], tiro curto e controlado, sem sprint máximo.`),
              }
            : {
                title: "Tiros curtos", type: "intervalado",
                description: strongWorkout(z, `${student.level === "iniciante" ? 6 : 8}x500m Z5${zp(z, "Z5")} com [2' trote Z1${zp(z, "Z1")}].`),
              }));
          continue;
        }
        // fartlek
        workouts.push(strongDay(weekday, km, {
          title: beginnerEarly ? "Fartlek controlado" : "Fartlek", type: "fartlek",
          description: strongWorkout(z, beginnerEarly
            ? `${clamp(Math.round(km - 2.4), 3, 8)}x (2' Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' trote Z2${zp(z, "Z2")}), sem sprint.`
            : `${clamp(Math.round(km - 2.4), 3, 10)}x (3' Z4${zp(z, "Z4")} / 2' trote Z2${zp(z, "Z2")}).`),
        }));
      }
      continue;
    }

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
        raceInPeriod ? `Prova alvo: ${race!.name}` : `Treino alvo da meta: ${formatDistanceKm(goalKm)}km`,
        raceInPeriod ? "prova" : "simulado",
        [
          "Bloco 1 · Educativos: mobilidade + 3x100m acelerações progressivas, sem forçar.",
          goalKm >= 21
            ? `Bloco 2 · Aquecimento: 800m Z1${zp(z, "Z1")}, só para soltar as pernas.`
            : `Bloco 2 · Aquecimento: 1km Z1${zp(z, "Z1")} + 400m Z1${zp(z, "Z1")}.`,
          `Bloco 3 · Treino alvo: ${raceInPeriod ? `PROVA ${race!.name} — ` : ""}${formatDistanceKm(goalKm)}km` +
            `${raceInPeriod && race!.location ? ` em ${race!.location}` : ""}` +
            `${raceInPeriod && race!.goalTime ? `, tempo alvo ${race!.goalTime}${goalPace ? ` (${goalPace})` : ""}` : ""}. ` +
            (distanceFocus
              ? "Largar controlado e completar a distância no seu ritmo, sem se preocupar com o pace: chegar é a meta."
              : "Largar controlado, guardar energia para a segunda metade e fechar forte."),
          `Bloco 4 · Desaquecimento: 10min caminhada/trote Z1${zp(z, "Z1")}, hidratar e se alimentar.`,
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
              ? `${formatKmBR(strongKm)}km Z2${zp(z, "Z2")} → Z3${zp(z, "Z3")}, controlado, sem forçar.`
              : `${formatKmBR(strongKm)}km Z2${zp(z, "Z2")} → Z4${zp(z, "Z4")}, controlado, sem forçar.`),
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
              ? `6x (2' Z3${zp(z, "Z3")} / 2' trote Z1${zp(z, "Z1")}), tudo controlado.`
              : `6x (2' Z3/Z4${zpRange(z, "Z3", "Z4")} / 2' trote Z1${zp(z, "Z1")}).`),
          })
        : strongDay("Terça", strongKm, strongFor(strongKm)));
      if (student.frequency === 5) {
        // Quarta extra do modelo de 5 dias: sempre leve em Z1/Z2.
        workouts.push(easy("Quarta", share(advancedLong ? 0.14 : 0.2, caps.easyCapKm), "Rodagem leve Z1/Z2"));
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
          `${Math.round(item.distanceKm * 9)}min alternando ${ratio}, ritmo de conversa, ` +
          `total de aproximadamente ${formatKmBR(item.distanceKm * 1000)}m. ` +
          "Sem forçar: terminar querendo voltar.";
      } else {
        item.title = `Treino alvo da meta: ${formatDistanceKm(goalKm)}km (corre e caminha)`;
        item.description =
          `${formatDistanceKm(goalKm)}km alternando ${ratio}, ritmo de conversa. ` +
          `Completar a distância é a meta, sem se preocupar com o tempo.`;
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
        "Bloco 1 · Educativos: mobilidade + 3x100m acelerações progressivas, sem forçar.",
        `Bloco 2 · Aquecimento: 800m Z1${zp(z, "Z1")}, só para soltar as pernas.`,
        `Bloco 3 · Treino alvo: PROVA ${race!.name} — ${formatDistanceKm(race!.distanceKm)}km` +
          `${race!.location ? ` em ${race!.location}` : ""}` +
          `${race!.goalTime ? `, tempo alvo ${race!.goalTime}${goalPace ? ` (${goalPace})` : ""}` : ""}. Largar controlado e fechar forte.`,
        `Bloco 4 · Desaquecimento: 10min caminhada/trote Z1${zp(z, "Z1")}, hidratar e se alimentar.`,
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
      finalGoal.description = `${formatKmBR(Math.min(5, caps.easyCapKm))}km Z1${zp(z, "Z1")} + mobilidade. Soltar as pernas depois da prova.`;
    }
    workouts.sort((a, b) => (a.scheduledOn || "").localeCompare(b.scheduledOn || ""));
  }

  // Com data de fim, só ficam os treinos dentro do intervalo: semana
  // parcial mantém os dias do modelo, sem deslocar nem vazar.
  // Distância do treino = soma de todos os blocos (educativos,
  // aquecimento, alvo com repetições e desaquecimento).
  for (const workout of workouts) workout.distanceKm = workoutTotalKm(workout);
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
  // Resumo abre com o pedido escrito e como ele foi aplicado, em números.
  let requestSummary = "";
  if (requestApp?.request.text) {
    const req = requestApp.request;
    const applied: string[] = [];
    if (req.durationDays && exactEnd) {
      applied.push(
        `${req.durationDays} dias de ${formatRaceDate(exactStart)} a ${formatRaceDate(exactEnd)} ` +
        `(${periodWorkouts.length} treino${periodWorkouts.length === 1 ? "" : "s"})`,
      );
    }
    if (req.noPreviousBase) {
      applied.push(
        "primeira planilha sem base anterior: nenhuma planilha nem feedback anterior entrou na base; " +
        `volume inicial de ${formatKmBR(plan.baseWeeklyKm)} km/semana e longo inicial de ${formatKmBR(plan.initialLongKm)} km ` +
        `pelos tetos de nível ${student.level} com meta de ${formatDistanceKm(goalKm)} km, com as zonas cadastradas`,
      );
    }
    if (req.focus) {
      applied.push(req.focus === "pace"
        ? "foco melhorar o pace, com treino de qualidade nas zonas cadastradas" +
          (student.level === "iniciante" ? ", forte controlado para iniciante no começo" : "")
        : "foco evoluir na distância, com qualidade controlada em Z2/Z3");
    }
    if (req.weekDesign) {
      applied.push(
        `desenho da semana do seu pedido: ${weekDesignLabel(req.weekDesign, req.easyMinKm)} — ` +
        "só há treino nos dias citados, folga e dia não citado ficam sem treino",
      );
    }
    if (req.easyMinKm && effectiveEasyMinKm) {
      applied.push(easyFloorHeldByCap
        ? `⚠️ leve com mínimo de ${formatKmBR(req.easyMinKm)} km pedido, mas o teto de segurança ` +
          `de nível ${student.level} com meta de ${formatDistanceKm(goalKm)} km segurou o leve em ` +
          `${formatKmBR(effectiveEasyMinKm)} km — nenhum leve passa disso neste rascunho; ` +
          "confira antes de aprovar"
        : `treino leve com mínimo de ${formatKmBR(req.easyMinKm)} km, como pedido — ` +
          `nenhum leve abaixo de ${formatKmBR(req.easyMinKm)} km`);
    }
    if (req.useLastPlan) {
      applied.push(requestLastPlan
        ? `base na planilha anterior${requestLastPlan.title ? ` "${requestLastPlan.title}"` : ""}: ` +
          `${formatKmBR(requestLastPlan.weeklyKm)} km/semana planejados (${formatKmBR(requestLastPlan.totalKm)} km no total), ` +
          `maior treino de ${formatKmBR(requestLastPlan.biggestKm)} km e longo de ${formatKmBR(requestLastPlan.longKm)} km (${requestLastPlan.structureLabel}); ` +
          `o que foi feito nela: ${formatKmBR(requestLastPlan.doneKm)} km feitos, ${requestLastPlan.doneCount} feito(s)` +
          `${requestLastPlan.adaptedCount ? `, ${requestLastPlan.adaptedCount} adaptado(s)` : ""}` +
          `${requestLastPlan.missedCount ? `, ${requestLastPlan.missedCount} não feito(s)` : ""}` +
          `${requestLastPlan.adherencePercent !== null ? `, adesão de ${requestLastPlan.adherencePercent}% nos ${requestLastPlan.dueCount} treinos vencidos` : ""}; ` +
          `o rascunho começa em ${formatKmBR(plan.baseWeeklyKm)} km/semana com longo inicial de ${formatKmBR(plan.initialLongKm)} km`
        : "base na última planilha pedida, mas ainda não há planilha publicada deste aluno — a base é a média do último mês/modelo, sem inventar planilha anterior");
      if (requestLastPlan && (requestLastPlan.weeklyKm > caps.weeklyCapKm || requestLastPlan.longKm > caps.longCapKm ||
          (currentKm && currentKm > 0 && requestLastPlan.longKm > currentKm))) {
        applied.push(
          `⚠️ o teto do nível/meta segurou a base da última planilha ` +
          `(teto de ${formatKmBR(caps.weeklyCapKm)} km/semana e longo máximo de ${formatKmBR(caps.longCapKm)} km` +
          `${currentKm && currentKm > 0 ? `, hoje corre até ${formatKmBR(currentKm)} km` : ""})`,
        );
      }
    }
    if (req.useEvolution && requestProgression) {
      const evolutionNumbers = analysis.sufficient
        ? `${formatKmBR(analysis.current.totalKm)} km feitos no último mês, adesão de ${analysis.current.adherencePercent ?? 0}%, média de ${formatKmBR(analysis.current.weeklyKm)} km/semana` +
          `${analysis.current.avgPaceSeconds ? `, pace médio ${formatPace(analysis.current.avgPaceSeconds)}` : ""}` +
          `${analysis.paceTrend ? `, pace ${analysis.paceTrend}` : ""}` +
          `${analysis.volumeTrend ? `, volume ${analysis.volumeTrend}` : ""}`
        : "sem feedback suficiente no último mês";
      applied.push(
        `progressão conforme a evolução: ${evolutionNumbers}; ${requestProgression.label}; ` +
        `volume de ${formatKmBR(plan.baseWeeklyKm)} até ${formatKmBR(plan.peakWeeklyKm)} km/semana` +
        `${plan.weeks.some((week) => week.recovery) ? ", com semana regenerativa na 4ª semana (volume cai ~35%)" : ""}`,
      );
    }
    applied.push(
      requestApp.goalKmSource === "campo"
        ? `meta de ${formatDistanceKm(goalKm)} km escolhida nos campos abaixo manda no teto e na direção da progressão ` +
          `(teto de ${formatKmBR(caps.weeklyCapKm)} km/semana e longo máximo de ${formatKmBR(caps.longCapKm)} km para nível ${student.level}), junto da evolução`
        : `meta de referência de ${formatDistanceKm(goalKm)} km inferida do patamar atual (nenhuma meta preenchida abaixo) ` +
          `segura os tetos em ${formatKmBR(caps.weeklyCapKm)} km/semana e longo máximo de ${formatKmBR(caps.longCapKm)} km`,
    );
    // Zonas sempre visíveis no resumo (2026-12-22): antes → depois
    // quando ajustou pelo mês anterior; mantidas com o motivo quando
    // não ajustou. Ele pediu "ajustando as zonas" e precisa conferir.
    if (zoneAdjustment.changed) {
      const zoneChanges = ZONE_KEYS.map((key) => `${key} ${student.zones[key].pace} → ${zoneAdjustment.zones[key].pace}`).join("; ");
      const monthBasis = analysis.sufficient
        ? ` (análise do mês anterior: ${formatKmBR(analysis.current.totalKm)} km feitos, ` +
          `adesão de ${analysis.current.adherencePercent ?? 0}%, média de ${formatKmBR(analysis.current.weeklyKm)} km/semana` +
          `${analysis.current.avgPaceSeconds ? `, pace médio ${formatPace(analysis.current.avgPaceSeconds)}` : ""})`
        : "";
      applied.push(
        `zonas do mês anterior → zonas novas deste ciclo: ${zoneChanges}${monthBasis}. ` +
        "As zonas novas já valem nos treinos deste rascunho e só são gravadas no cadastro ao aprovar e publicar",
      );
    } else if (req.noPreviousBase) {
      applied.push(zoneAdjustment.label.replace(/\.$/, ""));
    } else {
      const reason = zoneAdjustment.label.replace(/^Zonas (?:cadastradas )?mantidas[:,]?\s*/i, "").replace(/\.$/, "");
      applied.push(
        `zonas do mês anterior mantidas neste ciclo` +
        `${zoneAdjustment.previousZ5 ? ` (Z5 ${zoneAdjustment.previousZ5})` : ""}: ${reason}`,
      );
    }
    if (req.hasUnrecognizedPart) {
      applied.push(
        "⚠️ parte do pedido não foi reconhecida automaticamente (são aplicados duração, base/sem base anterior, foco, dias da semana com tipo, leve mínimo em km, zonas e evolução); " +
        "o texto inteiro fica registrado aqui para você conferir e editar o rascunho",
      );
    }
    requestSummary = `Seu pedido: "${req.text}". Aplicado: ${applied.join("; ")}. `;
  }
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
        ({
          week, phase, startsOn, endsOn,
          // Volume da semana soma os totais reais dos treinos
          // (todos os blocos), não só a parte principal.
          volumeKm: round1(periodWorkouts.filter((workout) => workout.week === week)
            .reduce((sum, workout) => sum + workout.distanceKm, 0)),
        })),
    summary:
      requestSummary +
      (exactEnd
        ? `Planilha de ${formatRaceDate(exactStart)} a ${formatRaceDate(exactEnd)}: ${periodWorkouts.length} treino${periodWorkouts.length === 1 ? "" : "s"}. `
        : "") +
      `${noPreviousBase
        ? "Primeira planilha, sem base anterior: montado pelo nível, pela meta e pelas zonas cadastradas, sem média de mês anterior. "
        : `${analysis.summaryLine} `}` +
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
          `(de ${formatRaceDate(exactStart)} a ${formatRaceDate(exactEnd)}), ${weekDesign ? `desenho da semana do pedido (${weekDesignLabel(weekDesign, easyMinKm)})` : `modelo de ${student.frequency} dias/semana`}. Fases: ${phasesLine}. ` +
          `Volume de ${formatKmBR(plan.baseWeeklyKm)} km/semana até ${formatKmBR(plan.peakWeeklyKm)} km/semana neste recorte` +
          `${noTaper ? ", sem polimento nem treino alvo forçado no fim do recorte" : ", com polimento e treino alvo da meta no fim"}; ` +
          `longão de sábado com teto de ${formatKmBR(plan.longCapKm)} km. `
        : `Meta de ${formatDistanceKm(goalKm)} km em ${months} ${months === 1 ? "mês" : "meses"} ` +
          `(${totalWeeks} semanas, de ${formatRaceDate(monday)} a ${formatRaceDate(endISO)}), ` +
          `${weekDesign ? `desenho da semana do pedido (${weekDesignLabel(weekDesign, easyMinKm)})` : `modelo de ${student.frequency} dias/semana`}. Fases: ${phasesLine}. ` +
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
