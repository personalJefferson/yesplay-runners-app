/**
 * Sincronização Strava (piloto) — regras puras de casamento.
 *
 * Decisão de Jefferson em 2026-12-22 ("Sempre"): casando com o treino
 * planejado do dia, a atividade marca FEITO sozinho sempre, mesmo com
 * distância bem abaixo da planejada e sem esperar confirmação do aluno.
 * Adaptado continua existindo só para registro manual do aluno, que
 * depois completa esforço/dor/comentário no feedback existente.
 *
 * Só resumo entra no app: distância, tempo, pace médio, FC média e
 * data/hora. Sem mapa/trajeto, e dado do Strava nunca vai para IA
 * (a análise do mês da Criação de treinos segue só com o feedback
 * registrado no YesPlay).
 */

export const STRAVA_SCOPE = "activity:read_all";
export const STRAVA_SETUP_MESSAGE =
  "A sincronização com o Strava ainda não foi ativada no banco. Jefferson precisa executar o arquivo yesplay-strava.sql no Supabase; até lá, registre o treino como antes.";
export const STRAVA_NOT_CONFIGURED_MESSAGE =
  "A sincronização com o Strava ainda não foi configurada no servidor (faltam as chaves do Strava na Cloudflare).";
export const STRAVA_SPLITS_SETUP_MESSAGE =
  "As parciais por km ainda não foram ativadas no banco. Jefferson precisa executar o arquivo yesplay-strava-parciais.sql no Supabase; a sincronização segue normal sem elas.";

/** Parcial de 1 km da atividade (splits_metric do Strava), só o resumo. */
export interface StravaSplit {
  /** Número do km (1, 2, 3...); o último pode ser fração. */
  km: number;
  /** Distância do parcial em km (1, ou a fração final, ex. 0,4). */
  distanceKm: number;
  paceSeconds: number;
  movingTimeSeconds: number;
  avgHeartRate?: number;
}

export interface StravaActivitySummary {
  stravaActivityId: number;
  sportType: string;
  /** Instante de início (ISO UTC) como o Strava entrega. */
  startedAt: string;
  /** Data local da atividade (aaaa-mm-dd) em America/Sao_Paulo. */
  localDate: string;
  distanceKm: number;
  movingTimeSeconds: number;
  elapsedTimeSeconds: number;
  avgPaceSeconds?: number;
  avgHeartRate?: number;
  /** Parciais por km, quando o detalhe da atividade foi buscado. */
  splits?: StravaSplit[];
}

export interface PlannedWorkoutRef {
  id: string;
  scheduledOn?: string | null;
  /** Dia da semana como gravado no treino ("Segunda", "Terça", ...). */
  weekday?: string | null;
  plannedKm: number;
  status: string;
  hasFeedback: boolean;
}

const WEEKDAY_NAMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Nome do dia da semana de uma data aaaa-mm-dd ("Terça" para 2026-12-22). */
export function weekdayNameOfDate(localDate: string): string {
  const match = localDate.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return Number.isNaN(date.getTime()) ? "" : WEEKDAY_NAMES[date.getUTCDay()];
}

export type StravaMatchOutcome =
  | { kind: "feito"; workoutId: string }
  | { kind: "ja-registrado"; workoutId: string }
  | { kind: "avulso" };

/** Corrida, trail e esteira entram; caminhada só para iniciante (corre e caminha). */
export function isSyncableSport(sportType: string, studentLevel?: string | null): boolean {
  if (["Run", "TrailRun", "VirtualRun"].includes(sportType)) return true;
  if (sportType === "Walk") return studentLevel === "iniciante";
  return false;
}

/** Data (aaaa-mm-dd) de um instante no fuso America/Sao_Paulo. */
export function saoPauloDateOf(instantISO: string): string {
  const date = new Date(instantISO);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

interface StravaApiSplit {
  split?: number;
  distance?: number;
  moving_time?: number;
  elapsed_time?: number;
  average_speed?: number;
  average_heartrate?: number;
}

interface StravaApiActivity {
  id?: number;
  sport_type?: string;
  type?: string;
  start_date?: string;
  start_date_local?: string;
  distance?: number;
  moving_time?: number;
  elapsed_time?: number;
  average_speed?: number;
  average_heartrate?: number;
  splits_metric?: StravaApiSplit[];
}

/**
 * Parciais por km do detalhe da atividade (splits_metric): só número
 * do km, distância do parcial, pace/tempo e FC média do parcial.
 * Sem mapa/trajeto. Atividade sem parciais (esteira/manual) devolve
 * lista vazia — a tela simplesmente não mostra o bloco.
 */
export function summarizeStravaSplits(raw: StravaApiSplit[] | undefined): StravaSplit[] {
  if (!Array.isArray(raw)) return [];
  const splits: StravaSplit[] = [];
  raw.forEach((item, index) => {
    const distanceKm = Math.round((Number(item.distance || 0) / 1000) * 100) / 100;
    const moving = Math.round(Number(item.moving_time || item.elapsed_time || 0));
    const speed = Number(item.average_speed || 0);
    const pace = speed > 0 ? Math.round(1000 / speed)
      : distanceKm > 0 && moving > 0 ? Math.round(moving / distanceKm) : 0;
    if (distanceKm <= 0 || pace < 60 || pace > 3600) return;
    splits.push({
      km: Number(item.split) > 0 ? Number(item.split) : index + 1,
      distanceKm,
      paceSeconds: pace,
      movingTimeSeconds: moving,
      avgHeartRate: item.average_heartrate
        ? Math.round(Number(item.average_heartrate)) : undefined,
    });
  });
  return splits;
}

/** Parciais guardadas no banco (jsonb), validadas para a tela. */
export function parseStoredStravaSplits(value: unknown): StravaSplit[] {
  if (!Array.isArray(value)) return [];
  const splits: StravaSplit[] = [];
  for (const item of value as Record<string, unknown>[]) {
    const km = Number(item?.km);
    const distanceKm = Number(item?.distanceKm);
    const paceSeconds = Number(item?.paceSeconds);
    if (!(km > 0) || !(distanceKm > 0) || !(paceSeconds >= 60 && paceSeconds <= 3600)) continue;
    splits.push({
      km,
      distanceKm,
      paceSeconds: Math.round(paceSeconds),
      movingTimeSeconds: Math.round(Number(item.movingTimeSeconds || 0)),
      avgHeartRate: item.avgHeartRate ? Math.round(Number(item.avgHeartRate)) : undefined,
    });
  }
  return splits.sort((a, b) => a.km - b.km);
}

/** Resumo da atividade da API do Strava, sem mapa nem dado bruto. */
export function summarizeStravaActivity(raw: StravaApiActivity): StravaActivitySummary | null {
  const id = Number(raw.id);
  const startedAt = raw.start_date || "";
  if (!Number.isFinite(id) || id <= 0 || !startedAt) return null;
  const distanceKm = Math.round((Number(raw.distance || 0) / 1000) * 100) / 100;
  const moving = Math.round(Number(raw.moving_time || 0));
  const speed = Number(raw.average_speed || 0);
  const pace = speed > 0 ? Math.round(1000 / speed) : distanceKm > 0 && moving > 0
    ? Math.round(moving / distanceKm)
    : undefined;
  return {
    stravaActivityId: id,
    sportType: raw.sport_type || raw.type || "",
    startedAt,
    localDate: saoPauloDateOf(startedAt),
    distanceKm,
    movingTimeSeconds: moving,
    elapsedTimeSeconds: Math.round(Number(raw.elapsed_time || moving)),
    avgPaceSeconds: pace && pace >= 60 && pace <= 3600 ? pace : undefined,
    avgHeartRate: raw.average_heartrate ? Math.round(Number(raw.average_heartrate)) : undefined,
    // O detalhe da atividade (webhook) já traz as parciais; a lista
    // de atividades não — aí o servidor busca o detalhe uma vez.
    splits: raw.splits_metric ? summarizeStravaSplits(raw.splits_metric) : undefined,
  };
}

/**
 * Casa a atividade com o treino planejado do mesmo dia (fuso de São
 * Paulo). Regra de Jefferson: casou, marca feito sempre — a distância
 * não muda o resultado. Se o treino do dia já tem feedback (manual ou
 * arquivo), não duplica nem sobrescreve: só completa o que faltar.
 * Sem treino planejado no dia, entra avulso (evolução, sem ranking).
 * Com mais de um planejado no dia, prefere o pendente sem feedback.
 */
export function matchStravaActivity(
  activity: Pick<StravaActivitySummary, "localDate">,
  planned: PlannedWorkoutRef[],
): StravaMatchOutcome {
  const sameDay = planned.filter(
    (workout) => workout.scheduledOn && workout.scheduledOn.slice(0, 10) === activity.localDate,
  );
  if (sameDay.length) {
    const pending = sameDay.find((workout) => !workout.hasFeedback && workout.status === "pending")
      || sameDay.find((workout) => !workout.hasFeedback);
    if (pending) return { kind: "feito", workoutId: pending.id };
    return { kind: "ja-registrado", workoutId: sameDay[0].id };
  }
  // Sem treino datado no mesmo dia local, fica avulso — nunca casa com
  // treino de outro dia (amanhã incluído) nem com treino sem data pelo
  // dia da semana: sem data gravada não dá para provar que é o treino
  // daquele dia, e adivinhar marcaria o treino errado como feito
  // (prova de domingo caindo no treino de segunda, 2026-12-27).
  return { kind: "avulso" };
}

/** Texto do cartão Strava para cada desfecho, em português claro. */
export function stravaMatchLabel(matchKind: string): string {
  if (matchKind === "feito") return "Treino do dia marcado como feito ✓";
  if (matchKind === "ja-registrado") return "Treino do dia já estava registrado";
  // Treinador excluiu o treino da planilha: a atividade fica guardada,
  // mas não recasa nem marca outro treino sozinha.
  if (matchKind === "excluido") return "Treino excluído pelo treinador — atividade guardada, sem marcar outro treino";
  return "Sem treino na planilha nesse dia — entrou como avulso na evolução";
}

function daysBetween(a: string, b: string): number {
  const parse = (iso: string) => {
    const match = iso.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : NaN;
  };
  const diff = Math.abs(parse(a) - parse(b));
  return Number.isNaN(diff) ? Number.MAX_SAFE_INTEGER : Math.round(diff / 86_400_000);
}

/**
 * Treinos que o aluno pode escolher para vincular uma atividade avulsa
 * na mão (correu em dia trocado): pendentes, sem feedback, do mesmo
 * dia ou dos 7 dias anteriores à atividade — nunca treino futuro —,
 * os mais perto da data da atividade primeiro.
 */
export function manualLinkCandidateIds(
  activityLocalDate: string,
  planned: PlannedWorkoutRef[],
): string[] {
  return planned
    // Só treino do mesmo dia ou de dia passado recente (correu em dia
    // trocado): treino futuro nunca é candidato — no domingo a semana
    // visível já é a seguinte e o primeiro pendente é o de amanhã, que
    // não pode receber a corrida/prova de hoje. Sem data, fora também:
    // não dá para provar que não é futuro.
    .filter((workout) => !workout.hasFeedback && workout.status === "pending"
      && !!workout.scheduledOn
      && workout.scheduledOn.slice(0, 10) <= activityLocalDate
      && daysBetween(workout.scheduledOn, activityLocalDate) <= 7)
    .sort((a, b) =>
      daysBetween(a.scheduledOn || "", activityLocalDate)
      - daysBetween(b.scheduledOn || "", activityLocalDate))
    .map((workout) => workout.id);
}

/**
 * Vínculo manual válido: treino datado do mesmo dia da atividade ou
 * dos 7 dias anteriores. Treino futuro (amanhã em diante) ou sem data
 * nunca recebe atividade/feedback de hoje.
 */
export function isManualLinkDateValid(activityLocalDate: string, scheduledOn?: string | null): boolean {
  if (!scheduledOn) return false;
  const date = scheduledOn.slice(0, 10);
  return date <= activityLocalDate && daysBetween(date, activityLocalDate) <= 7;
}

/** Só entra atividade de hoje em diante da conexão (sem bagunçar o passado). */
export function isImportableDate(localDate: string, connectedLocalDate: string, backfillDays = 0): boolean {
  if (!localDate || !connectedLocalDate) return false;
  if (localDate >= connectedLocalDate) return true;
  if (backfillDays <= 0) return false;
  const floor = new Date(`${connectedLocalDate}T12:00:00Z`);
  floor.setUTCDate(floor.getUTCDate() - backfillDays);
  return localDate >= floor.toISOString().slice(0, 10);
}

export function isStravaSetupMissing(error: { message?: string; code?: string } | null | undefined): boolean {
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("strava_connections") ||
    message.includes("strava_activities") ||
    message.includes("strava_webhook_config") ||
    (message.includes("strava") && (message.includes("does not exist") || message.includes("schema cache")))
  );
}

/** Resumo do Strava como aparece para o treinador verificar o treino. */
export interface StravaWorkoutData {
  distanceKm: number;
  movingTimeSeconds?: number;
  avgPaceSeconds?: number;
  avgHeartRate?: number;
  /** Instante de início (ISO), quando guardado. */
  startedAt?: string;
  /** Data local (aaaa-mm-dd) em America/Sao_Paulo, quando guardada. */
  localDate?: string;
  /** Parciais por km, quando guardadas. */
  splits?: StravaSplit[];
}

/** Linha das parciais por km pronta para a tela (barrinha estilo Strava). */
export interface StravaSplitRow {
  /** "1", "2", ..., ou a fração final "0,4". */
  label: string;
  /** Pace do parcial: "6'45\"/km". */
  paceLabel: string;
  /** Largura da barra em %: parcial mais rápida = barra maior. */
  widthPercent: number;
  avgHeartRate?: number;
}

/**
 * Barrinhas das parciais como na foto do Strava: km à esquerda (o
 * último parcial mostra a fração, ex. 0,4), pace à direita e barra
 * maior quanto mais rápido o parcial. A escala abre o contraste
 * (mais lenta ~25%, mais rápida 100%) para a progressão aparecer.
 */
export function stravaSplitRows(splits: StravaSplit[] | undefined): StravaSplitRow[] {
  const valid = (splits || []).filter((split) => split.paceSeconds > 0 && split.distanceKm > 0);
  if (!valid.length) return [];
  const paces = valid.map((split) => split.paceSeconds);
  const fastest = Math.min(...paces);
  const slowest = Math.max(...paces);
  return valid.map((split) => ({
    label: split.distanceKm >= 0.95
      ? String(split.km)
      : String(Math.round(split.distanceKm * 10) / 10).replace(".", ","),
    paceLabel: formatStravaPace(split.paceSeconds),
    widthPercent: slowest === fastest
      ? 100
      : Math.round(25 + (75 * (slowest - split.paceSeconds)) / (slowest - fastest)),
    avgHeartRate: split.avgHeartRate,
  }));
}

/** Erro de coluna das parciais ainda não criada no banco (SQL não executado). */
export function isStravaSplitsSetupMissing(
  error: { message?: string; code?: string } | null | undefined,
): boolean {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("splits") && (
    message.includes("does not exist") || message.includes("schema cache")
    || message.includes("could not find")
  );
}

function kmBR(km: number): string {
  return `${String(Math.round(km * 100) / 100).replace(".", ",")} km`;
}

/** Tempo em movimento legível: "42min10s" ou "1h05min". */
export function formatStravaDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return "";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours) return `${hours}h${String(minutes).padStart(2, "0")}min`;
  return rest ? `${minutes}min${String(rest).padStart(2, "0")}s` : `${minutes}min`;
}

/** Pace médio legível: "5'12\"/km". */
export function formatStravaPace(paceSeconds?: number): string {
  if (!paceSeconds || paceSeconds <= 0) return "";
  const total = Math.round(paceSeconds);
  return `${Math.floor(total / 60)}'${String(total % 60).padStart(2, "0")}"/km`;
}

/** Data e hora da atividade em America/Sao_Paulo: "22/12 às 06:40". */
export function formatStravaStartedAt(startedAt?: string, localDate?: string): string {
  if (startedAt) {
    const date = new Date(startedAt);
    if (!Number.isNaN(date.getTime())) {
      const day = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit",
      }).format(date);
      const time = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false,
      }).format(date);
      return `${day} às ${time}`;
    }
  }
  const match = (localDate || "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}` : "";
}

/**
 * Linhas do bloco "Dados do Strava": planejado × feito num olhar, para
 * Jefferson verificar como foi o treino. Feito bem abaixo do planejado
 * aparece na comparação, mas o status continua feito (regra "sempre").
 */
export function stravaDataLines(plannedKm: number, data: StravaWorkoutData): string[] {
  const doneParts = [kmBR(data.distanceKm)];
  const duration = formatStravaDuration(data.movingTimeSeconds);
  if (duration) doneParts.push(`em ${duration}`);
  const pace = formatStravaPace(data.avgPaceSeconds);
  if (pace) doneParts.push(`pace médio ${pace}`);
  if (data.avgHeartRate) doneParts.push(`FC média ${Math.round(data.avgHeartRate)} bpm`);
  const lines = [`Feito: ${doneParts.join(" · ")}`];
  if (plannedKm > 0) {
    const percent = Math.round((data.distanceKm / plannedKm) * 100);
    lines.push(
      `Planejado: ${kmBR(plannedKm)} — fez ${percent}% do planejado`,
    );
  }
  const when = formatStravaStartedAt(data.startedAt, data.localDate);
  if (when) lines.push(`Atividade em ${when}`);
  return lines;
}

/** Resumo curto para o alerta do treinador, sem dado de saúde. */
export function stravaAlertSummary(data: StravaWorkoutData): string {
  const parts = [kmBR(data.distanceKm)];
  const pace = formatStravaPace(data.avgPaceSeconds);
  if (pace) parts.push(`pace médio ${pace}`);
  const duration = formatStravaDuration(data.movingTimeSeconds);
  if (duration) parts.push(`em ${duration}`);
  return parts.join(" · ");
}

/** Capacidade do piloto no Strava (Jefferson + 9 alunos) até a revisão. */
export const STRAVA_PILOT_CAPACITY = 10;

/**
 * Contagem de atletas conectados para o aviso ao treinador acompanhar
 * o piloto. Passando da capacidade do piloto (revisão aprovada), mostra
 * só o total, sem o "/10" que viraria mentira.
 */
export function stravaConnectedCountLabel(connectedCount: number): string {
  const count = Math.max(1, Math.round(connectedCount) || 1);
  return count <= STRAVA_PILOT_CAPACITY
    ? `${count} de ${STRAVA_PILOT_CAPACITY} atletas conectados`
    : `${count} atletas conectados`;
}

/** Alerta em Alertas quando um aluno conecta o Strava. */
export function stravaConnectedAlertMessage(studentName: string, connectedCount: number): string {
  return `🏃 ${studentName} conectou o Strava. Agora são ${stravaConnectedCountLabel(connectedCount)}.`;
}

/**
 * Chave anti-duplicação do aviso de conexão: uma por conexão nova.
 * Desconectou e conectou de novo é outra conexão (outro instante) e
 * avisa de novo; a mesma conexão repetida não gera dois avisos.
 */
export function stravaConnectedDedupeKey(studentId: string, connectedAt: string): string {
  return `strava-conectado-${studentId}-${connectedAt}`;
}

/**
 * Só avisa quando nasce uma conexão nova. Quem já estava conectado e
 * autoriza de novo (ou só renova o token) não é atleta novo no piloto
 * e não gera aviso; desconectar apaga a conexão, então reconectar
 * depois volta a avisar.
 */
export function shouldNotifyStravaConnection(existingConnection: unknown): boolean {
  return !existingConnection;
}

export function stravaScopeGranted(scope: string | null | undefined): boolean {
  return String(scope || "").split(/[,\s]+/).includes("activity:read_all");
}
