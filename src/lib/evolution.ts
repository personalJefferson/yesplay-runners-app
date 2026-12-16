import type { Student, Workout } from "./domain";

/**
 * Evolução do aluno a partir dos feedbacks reais registrados
 * (workout_feedback: actual_km + avg_pace_seconds).
 *
 * Nada é inventado: só entra treino marcado como feito/adaptado com
 * distância real e/ou pace médio preenchidos pelo aluno (manual ou
 * importado do relógio). Treino sem esses dados fica fora do gráfico.
 */

export interface EvolutionRecord {
  id: string;
  /** Data do treino (aaaa-mm-dd): prevista, ou a do feedback quando não há prevista. */
  dateISO?: string;
  /** Rótulo curto do eixo (dd/mm ou "Semana N"). */
  label: string;
  title: string;
  km?: number;
  paceSeconds?: number;
}

export interface EvolutionSummary {
  records: EvolutionRecord[];
  sessions: number;
  totalKm: number;
  longestKm?: number;
  averageKm?: number;
  bestPaceSeconds?: number;
  firstPaceSeconds?: number;
  latestPaceSeconds?: number;
  /** Último pace menos o primeiro: negativo = ficou mais rápido. */
  paceDeltaSeconds?: number;
}

function validKm(value?: number): number | undefined {
  const km = Number(value);
  return Number.isFinite(km) && km > 0 ? km : undefined;
}

function validPace(value?: number): number | undefined {
  const pace = Number(value);
  // Faixa plausível de corrida: 2'00/km a 15'00/km.
  return Number.isFinite(pace) && pace >= 120 && pace <= 900 ? Math.round(pace) : undefined;
}

/** "5'12/km", "5:12" ou "5'12" -> segundos por km. */
export function parsePaceLabel(value?: string): number | undefined {
  const match = String(value ?? "").match(/(\d{1,2})\s*[':]\s*(\d{2})/);
  if (!match) return undefined;
  return validPace(Number(match[1]) * 60 + Number(match[2]));
}

export function formatEvolutionDate(dateISO?: string): string {
  if (!dateISO) return "";
  const match = dateISO.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}` : "";
}

export function formatKm(km: number): string {
  return `${km.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
}

/**
 * Registros de evolução do aluno, do mais antigo para o mais novo.
 * Sem treinos com feedback (ex.: demonstração), cai para os históricos
 * já agregados do aluno (volume semanal e pace), sem misturar os dois.
 */
export function evolutionRecords(student: Student, workouts: Workout[]): EvolutionRecord[] {
  const records = workouts
    .filter((workout) => workout.studentId === student.id)
    .filter((workout) => workout.status === "feito" || workout.status === "adaptado")
    .map((workout): EvolutionRecord | null => {
      const km = validKm(workout.actualKm);
      const paceSeconds = validPace(workout.actualPaceSeconds) ?? parsePaceLabel(workout.actualPace);
      if (!km && !paceSeconds) return null;
      const dateISO = (workout.scheduledOn || workout.feedbackAt || "").slice(0, 10) || undefined;
      return {
        id: workout.id,
        dateISO,
        label: formatEvolutionDate(dateISO) || `Sem. ${workout.week}`,
        title: workout.title,
        km,
        paceSeconds,
      };
    })
    .filter((record): record is EvolutionRecord => record !== null)
    .sort((a, b) => (a.dateISO || "").localeCompare(b.dateISO || ""));

  if (records.length) return records;

  // Demonstração / histórico agregado: volume por semana + pace registrado.
  const length = Math.max(student.weeklyKm.length, student.paceHistory.length);
  return Array.from({ length }, (_, index) => ({
    id: `historico-${index}`,
    label: student.weeklyKm.length ? `Sem. ${index + 1}` : `Reg. ${index + 1}`,
    title: student.weeklyKm.length ? `Semana ${index + 1}` : `Registro ${index + 1}`,
    km: validKm(student.weeklyKm[index]),
    paceSeconds: validPace(student.paceHistory[index]),
  })).filter((record) => record.km || record.paceSeconds);
}

export function summarizeEvolution(student: Student, workouts: Workout[]): EvolutionSummary {
  const records = evolutionRecords(student, workouts);
  const kms = records.map((record) => record.km).filter((km): km is number => Boolean(km));
  const paces = records
    .map((record) => record.paceSeconds)
    .filter((pace): pace is number => Boolean(pace));
  const totalKm = Math.round(kms.reduce((sum, km) => sum + km, 0) * 10) / 10;
  return {
    records,
    sessions: records.length,
    totalKm,
    longestKm: kms.length ? Math.max(...kms) : undefined,
    averageKm: kms.length ? Math.round((totalKm / kms.length) * 10) / 10 : undefined,
    bestPaceSeconds: paces.length ? Math.min(...paces) : undefined,
    firstPaceSeconds: paces[0],
    latestPaceSeconds: paces[paces.length - 1],
    paceDeltaSeconds: paces.length >= 2 ? paces[paces.length - 1] - paces[0] : undefined,
  };
}

export interface ChartPoint { x: number; y: number }

/**
 * Pontos de um gráfico de linha num viewBox 0..100 x 0..100
 * (y cresce para baixo, como no SVG). Com `invert`, valor menor
 * fica mais alto — é o caso do pace: menor = mais rápido = melhor,
 * então a linha subindo mostra evolução.
 */
export function chartPoints(values: number[], invert = false): ChartPoint[] {
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  return values.map((value, index) => {
    const x = values.length === 1 ? 50 : 4 + (index / (values.length - 1)) * 92;
    const ratio = range === 0 ? 0.5 : (value - min) / range;
    const y = invert ? 88 - (1 - ratio) * 76 : 88 - ratio * 76;
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  });
}

export type EvolutionPeriod = "semana" | "mes";

const MONTH_LABELS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Segunda-feira (aaaa-mm-dd) da semana de uma data aaaa-mm-dd. */
export function weekStartISO(dateISO: string): string {
  const [year, month, day] = dateISO.slice(0, 10).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

/**
 * Agrupa os registros por semana (segunda a domingo) ou por mês:
 * distância somada do período e pace médio ponderado pela distância
 * (treino mais longo pesa mais; sem distância, média simples dos paces).
 * Registro sem data fica fora da agregação — não dá para saber o período.
 */
export function aggregateEvolution(records: EvolutionRecord[], period: EvolutionPeriod): EvolutionRecord[] {
  const groups = new Map<string, EvolutionRecord[]>();
  for (const record of records) {
    if (!record.dateISO) continue;
    const key = period === "semana" ? weekStartISO(record.dateISO) : record.dateISO.slice(0, 7);
    groups.set(key, [...(groups.get(key) || []), record]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, items]) => {
    const kms = items.map((item) => item.km).filter((km): km is number => Boolean(km));
    const paceItems = items.filter((item) => item.paceSeconds);
    const weighted = paceItems.filter((item) => item.km);
    const paceSeconds = !paceItems.length
      ? undefined
      : weighted.length
        ? Math.round(
            weighted.reduce((sum, item) => sum + (item.paceSeconds || 0) * (item.km || 0), 0) /
              weighted.reduce((sum, item) => sum + (item.km || 0), 0),
          )
        : Math.round(paceItems.reduce((sum, item) => sum + (item.paceSeconds || 0), 0) / paceItems.length);
    const label = period === "semana"
      ? `sem. ${formatEvolutionDate(key)}`
      : `${MONTH_LABELS[Number(key.slice(5, 7)) - 1]}/${key.slice(2, 4)}`;
    return {
      id: `${period}-${key}`,
      dateISO: period === "semana" ? key : `${key}-01`,
      label,
      title: `${period === "semana" ? "Semana de" : "Mês"} ${label} · ${items.length} treino(s)`,
      km: kms.length ? Math.round(kms.reduce((sum, km) => sum + km, 0) * 10) / 10 : undefined,
      paceSeconds,
    };
  });
}
