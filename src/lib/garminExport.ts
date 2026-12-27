/**
 * Exportação de treinos planejados para o Garmin Connect (Training API v2).
 *
 * Conversão fiel ao método de Jefferson: o treino forte vai em blocos
 * (educativos como passo livre com nota, aquecimento Z1, treino alvo com
 * repetições quando a descrição é estruturada, desaquecimento), o leve/
 * longo/regenerativo vira passo contínuo (ou segmentos quando a descrição
 * traz) e o corre-caminha vira repetições trote/caminhada. O pace alvo
 * sai da zona cadastrada do aluno — sem zona, passo sem alvo, nunca pace
 * inventado. Quando a descrição não dá para interpretar com segurança,
 * o passo vai livre (OPEN, encerra no botão lap) com o texto original na
 * descrição: o relógio guia sem mudar o treino prescrito.
 *
 * Formato conforme a Training API v2 da Garmin (workout com segments/
 * steps, intensidades WARMUP/ACTIVE/RECOVERY/COOLDOWN/REST, duração por
 * TIME/DISTANCE/OPEN, alvo PACE em m/s com low = mais lento).
 */

export const GARMIN_WORKOUT_PERMISSION = "WORKOUT_IMPORT";
export const GARMIN_EXPORT_SETUP_MESSAGE =
  "A exportação para o Garmin ainda não foi ativada no banco. Jefferson precisa executar o arquivo yesplay-garmin-exportacao.sql no Supabase; até lá, os treinos feitos continuam entrando normalmente.";
export const GARMIN_EXPORT_PERMISSION_MESSAGE =
  "Para enviar os treinos para o relógio, falta autorizar a permissão de treinos no Garmin. Toque em Reconectar Garmin e deixe marcadas as permissões de atividades e de treinos (Workout Import). A sincronização dos treinos feitos continua funcionando.";

export type GarminIntensity = "WARMUP" | "ACTIVE" | "RECOVERY" | "COOLDOWN" | "REST";

export interface GarminExportStep {
  type: "WorkoutStep";
  stepOrder: number;
  intensity: GarminIntensity;
  description: string;
  durationType: "TIME" | "DISTANCE" | "OPEN" | "FIXED_REST";
  durationValue: number | null;
  durationValueType: "METER" | null;
  targetType: "PACE" | "OPEN";
  targetValue: null;
  targetValueLow: number | null;
  targetValueHigh: number | null;
  targetValueType: null;
  secondaryTargetType: null;
  secondaryTargetValue: null;
  secondaryTargetValueLow: null;
  secondaryTargetValueHigh: null;
  secondaryTargetValueType: null;
}

export interface GarminExportRepeat {
  type: "WorkoutRepeatStep";
  stepOrder: number;
  repeatType: "REPEAT_UNTIL_STEPS_CMPLT";
  repeatValue: number;
  skipLastRestStep: boolean;
  steps: GarminExportStep[];
}

export type GarminExportNode = GarminExportStep | GarminExportRepeat;

export interface GarminExportPayload {
  workoutName: string;
  description: string;
  sport: "RUNNING";
  workoutProvider: "YesPlay Runners";
  workoutSourceId: "YesPlay Runners";
  isSessionTransitionEnabled: false;
  segments: [{
    segmentOrder: 1;
    sport: "RUNNING";
    poolLength: null;
    poolLengthUnit: null;
    steps: GarminExportNode[];
  }];
}

export interface PlannedWorkoutForExport {
  title: string;
  type?: string;
  description: string;
  distanceKm: number;
  scheduledOn: string; // aaaa-mm-dd
  weekday?: string;
}

/** Zonas do aluno como guardadas no cadastro: { Z1: { pace: "6'15–5'35" }, ... }. */
export type ExportZones = Record<string, { pace?: string } | undefined> | null | undefined;

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Remove só os parênteses de pace/velocidade, preservando os do fartlek. */
function stripPaceParens(text: string): string {
  return text.replace(/\([^()]*?(?:\/km|km\/h)[^()]*?\)/g, " ");
}

function truncate(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join("");
}

function parseNumber(raw: string): number {
  // "1.000" é mil metros no formato do Jefferson; "4,5" é decimal.
  const cleaned = raw.includes(",")
    ? raw.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(raw) ? raw.replace(/\./g, "") : raw;
  return Number(cleaned);
}

/** Paces (seg/km) escritos num texto de zona: "6'15–5'35" -> [375, 335]. */
function pacesIn(text: string): number[] {
  const found: number[] = [];
  for (const match of String(text || "").matchAll(/(\d{1,2})[':](\d{2})/g)) {
    const pace = Number(match[1]) * 60 + Number(match[2]);
    if (pace >= 120 && pace <= 900) found.push(pace);
  }
  return found;
}

/**
 * Faixa de pace alvo (m/s, low = mais lento) da zona do aluno.
 * Zona com faixa usa a faixa cadastrada; pace único ganha ±10s/km;
 * Z5 com "≤" vai do limite até 20s/km mais rápido. Sem zona, sem alvo.
 */
export function paceTargetForZones(
  zones: ExportZones,
  zoneKeys: string[],
): { low: number; high: number } | null {
  const paces: number[] = [];
  let onlyCeiling = true;
  for (const key of zoneKeys) {
    const paceText = String(zones?.[key]?.pace ?? "").trim();
    if (!paceText || paceText === "—" || paceText === "-") continue;
    const found = pacesIn(paceText);
    if (!found.length) continue;
    paces.push(...found);
    if (!paceText.includes("≤") && !paceText.includes("<")) onlyCeiling = false;
  }
  if (!paces.length) return null;
  let slow = Math.max(...paces);
  let fast = Math.min(...paces);
  if (slow === fast) {
    if (onlyCeiling) fast = Math.max(120, slow - 20);
    else { slow += 10; fast = Math.max(120, fast - 10); }
  }
  return {
    low: Math.round((1000 / slow) * 1000) / 1000,
    high: Math.round((1000 / fast) * 1000) / 1000,
  };
}

interface SegmentSpec {
  durationType: "TIME" | "DISTANCE";
  durationValue: number; // segundos ou metros
  zones: string[];
  label: string;
}

/**
 * Um trecho escrito do treino: "1km Z1", "400m Z1", "2' trote Z1",
 * "3km Z2/Z3", "10min caminhada/trote Z1". Parênteses (pace/velocidade)
 * são removidos antes para não confundir a leitura.
 */
export function parseSegment(text: string): SegmentSpec | null {
  const clean = stripPaceParens(text).replace(/\s+/g, " ").trim();
  const match = clean.match(/(\d+(?:[.,]\d+)?)\s*(km|m|min|')(?![a-z])/i);
  if (!match) return null;
  const amount = parseNumber(match[1]);
  if (!(amount > 0)) return null;
  const unit = match[2].toLowerCase();
  const after = clean.slice((match.index ?? 0) + match[0].length);
  const zoneText = after.match(/Z[1-5](?:\s*(?:\/|→|->)\s*Z[1-5])?/i)?.[0] ?? "";
  const zones = [...zoneText.toUpperCase().matchAll(/Z[1-5]/g)].map((m) => m[0]);
  if (unit === "km" || unit === "m") {
    const meters = unit === "km" ? amount * 1000 : amount;
    if (meters < 50 || meters > 60000) return null;
    return { durationType: "DISTANCE", durationValue: Math.round(meters), zones, label: clean };
  }
  const seconds = amount * 60;
  if (seconds < 20 || seconds > 4 * 3600) return null;
  return { durationType: "TIME", durationValue: Math.round(seconds), zones, label: clean };
}

/** Trechos separados por "+" ("1km Z1 + 400m Z1"), ignorando o que não lê. */
function parseSegments(text: string): SegmentSpec[] {
  return text
    .split("+")
    .map((part) => parseSegment(part))
    .filter((segment): segment is SegmentSpec => Boolean(segment));
}

function stepFromSegment(
  segment: SegmentSpec,
  intensity: GarminIntensity,
  zones: ExportZones,
  description: string,
): Omit<GarminExportStep, "stepOrder"> {
  const target = paceTargetForZones(zones, segment.zones);
  return {
    type: "WorkoutStep",
    intensity,
    description: truncate(description, 200),
    durationType: segment.durationType,
    durationValue: segment.durationValue,
    durationValueType: segment.durationType === "DISTANCE" ? "METER" : null,
    targetType: target ? "PACE" : "OPEN",
    targetValue: null,
    targetValueLow: target?.low ?? null,
    targetValueHigh: target?.high ?? null,
    targetValueType: null,
    secondaryTargetType: null,
    secondaryTargetValue: null,
    secondaryTargetValueLow: null,
    secondaryTargetValueHigh: null,
    secondaryTargetValueType: null,
  };
}

function openStep(
  intensity: GarminIntensity,
  description: string,
): Omit<GarminExportStep, "stepOrder"> {
  return {
    type: "WorkoutStep",
    intensity,
    description: truncate(description, 200),
    durationType: "OPEN",
    durationValue: null,
    durationValueType: null,
    targetType: "OPEN",
    targetValue: null,
    targetValueLow: null,
    targetValueHigh: null,
    targetValueType: null,
    secondaryTargetType: null,
    secondaryTargetValue: null,
    secondaryTargetValueLow: null,
    secondaryTargetValueHigh: null,
    secondaryTargetValueType: null,
  };
}

type NodeDraft =
  | { kind: "step"; step: Omit<GarminExportStep, "stepOrder"> }
  | { kind: "repeat"; count: number; steps: Omit<GarminExportStep, "stepOrder">[] };

function zoneLabel(segment: SegmentSpec): string {
  return segment.zones.length ? ` ${segment.zones.join("/")}` : "";
}

function segmentDescription(prefix: string, segment: SegmentSpec): string {
  const amount = segment.durationType === "DISTANCE"
    ? segment.durationValue >= 1000
      ? `${String(segment.durationValue / 1000).replace(".", ",")}km`
      : `${segment.durationValue}m`
    : `${Math.round(segment.durationValue / 60)}min`;
  return `${prefix} ${amount}${zoneLabel(segment)}`.trim();
}

/**
 * Treino alvo do bloco 3: repetições estruturadas quando a descrição
 * segue os formatos do método; contínuo/segmentos quando é rodagem;
 * passo livre com o texto quando não dá para ler com segurança.
 */
function targetNodes(text: string, zones: ExportZones): NodeDraft[] {
  const clean = stripPaceParens(text).replace(/\s+/g, " ").trim();

  // 8x (3' Z4/Z5 / 2' trote Z2) — fartlek/intervalado por tempo.
  const parenRepeat = clean.match(/(\d+)\s*x\s*\(\s*(.+?)\s*\/\s*(\d[^)]*?)\)/i);
  if (parenRepeat) {
    const count = Number(parenRepeat[1]);
    const work = parseSegment(parenRepeat[2]);
    const recovery = parseSegment(parenRepeat[3]);
    if (count >= 2 && count <= 50 && work && recovery) {
      const nodes: NodeDraft[] = [{
        kind: "repeat",
        count,
        steps: [
          stepFromSegment(work, "ACTIVE", zones, segmentDescription("Treino alvo", work)),
          stepFromSegment(recovery, "RECOVERY", zones, segmentDescription("Trote", recovery)),
        ],
      }];
      const rest = clean.slice((parenRepeat.index ?? 0) + parenRepeat[0].length);
      for (const extra of parseSegments(rest.replace(/^[^+]*\+/, ""))) {
        if (rest.includes("+")) {
          nodes.push({ kind: "step", step: stepFromSegment(extra, "ACTIVE", zones, segmentDescription("Rodagem", extra)) });
        }
      }
      return nodes;
    }
  }

  // 7x1.000m Z4 com [2' trote Z1] (+ rodagem depois, quando houver).
  const bracketRepeat = clean.match(
    /(\d+)\s*x\s*(\d+(?:[.,]\d+)?\s*(?:km|m|min|')\s*(?:,?\s*(?:lomba|subida|descida))?\s*,?\s*(?:Z[1-5](?:\s*(?:\/|→)\s*Z[1-5])?)?)\s*(?:,?\s*(?:lomba|subida))?\s*com\s*\[([^\]]+)\]/i,
  );
  if (bracketRepeat) {
    const count = Number(bracketRepeat[1]);
    const work = parseSegment(bracketRepeat[2]);
    const recovery = parseSegment(bracketRepeat[3]);
    if (count >= 2 && count <= 50 && work && recovery) {
      const hill = /lomba|subida/i.test(clean) ? " (lomba)" : "";
      const nodes: NodeDraft[] = [{
        kind: "repeat",
        count,
        steps: [
          stepFromSegment(work, "ACTIVE", zones, `${segmentDescription("Treino alvo", work)}${hill}`),
          stepFromSegment(recovery, "RECOVERY", zones, segmentDescription("Recuperação", recovery)),
        ],
      }];
      const rest = clean.slice((bracketRepeat.index ?? 0) + bracketRepeat[0].length);
      if (rest.includes("+")) {
        for (const extra of parseSegments(rest.slice(rest.indexOf("+") + 1))) {
          nodes.push({ kind: "step", step: stepFromSegment(extra, "ACTIVE", zones, segmentDescription("Rodagem", extra)) });
        }
      }
      return nodes;
    }
  }

  // Repetições sem recuperação escrita: 6x800m Z5 — repete o passo, sem inventar pausa.
  const plainRepeat = clean.match(/^(\d+)\s*x\s*(\d+(?:[.,]\d+)?\s*(?:km|m|min|')\s*(?:Z[1-5](?:\s*(?:\/|→)\s*Z[1-5])?)?)/i);
  if (plainRepeat) {
    const count = Number(plainRepeat[1]);
    const work = parseSegment(plainRepeat[2]);
    if (count >= 2 && count <= 50 && work) {
      return [{
        kind: "repeat",
        count,
        steps: [stepFromSegment(work, "ACTIVE", zones, segmentDescription("Treino alvo", work))],
      }];
    }
  }

  // Contínuo ou segmentos: "8km Z3, contínuo", "3km Z2 + 3km Z3 + 2km Z4",
  // "PROVA X — 21km ... pace alvo ...".
  const segments = parseSegments(clean.replace(/^[^:]*:\s*/, ""));
  const useful = segments.filter((segment) => segment.zones.length > 0 || segments.length === 1);
  if (useful.length) {
    return useful.map((segment) => ({
      kind: "step" as const,
      step: stepFromSegment(segment, "ACTIVE", zones, segmentDescription("Treino alvo", segment)),
    }));
  }

  return [{ kind: "step", step: openStep("ACTIVE", `Treino alvo: ${text.trim()}`) }];
}

/** Corre-caminha: "27min alternando 1 min trotando + 2 min caminhando". */
function runWalkNodes(description: string): NodeDraft[] | null {
  const clean = stripPaceParens(description);
  const match = clean.match(
    /(\d+)\s*min[^.]*?alternando\s*(\d+(?:[.,]\d+)?)\s*min\s*trotando\s*\+\s*(\d+(?:[.,]\d+)?)\s*min\s*caminhando/i,
  );
  if (!match) return null;
  const totalMinutes = Number(match[1]);
  const runMinutes = parseNumber(match[2]);
  const walkMinutes = parseNumber(match[3]);
  if (!(totalMinutes > 0 && runMinutes > 0 && walkMinutes > 0)) return null;
  const cycle = runMinutes + walkMinutes;
  const count = Math.floor(totalMinutes / cycle);
  if (count < 1 || count > 60) return null;
  const nodes: NodeDraft[] = [{
    kind: "repeat",
    count,
    steps: [
      stepFromSegment(
        { durationType: "TIME", durationValue: Math.round(runMinutes * 60), zones: [], label: "" },
        "ACTIVE", null, "Trote leve, ritmo de conversa",
      ),
      stepFromSegment(
        { durationType: "TIME", durationValue: Math.round(walkMinutes * 60), zones: [], label: "" },
        "RECOVERY", null, "Caminhada",
      ),
    ],
  }];
  const remainder = totalMinutes - count * cycle;
  if (remainder >= 1) {
    nodes.push({
      kind: "step",
      step: stepFromSegment(
        { durationType: "TIME", durationValue: Math.round(remainder * 60), zones: [], label: "" },
        "ACTIVE", null, "Trote leve para completar",
      ),
    });
  }
  return nodes;
}

function blockText(description: string, block: number): string | null {
  const pattern = new RegExp(`Bloco\\s*${block}\\s*·[^:]*:\\s*([^\\n]+)`, "i");
  const match = description.match(pattern);
  return match ? match[1].trim() : null;
}

function assignOrders(drafts: NodeDraft[]): GarminExportNode[] {
  let order = 0;
  return drafts.map((draft) => {
    order += 1;
    if (draft.kind === "step") return { ...draft.step, stepOrder: order };
    const repeatOrder = order;
    const steps = draft.steps.map((step) => {
      order += 1;
      return { ...step, stepOrder: order };
    });
    const last = steps[steps.length - 1];
    return {
      type: "WorkoutRepeatStep" as const,
      stepOrder: repeatOrder,
      repeatType: "REPEAT_UNTIL_STEPS_CMPLT" as const,
      repeatValue: draft.count,
      // A recuperação é entre as repetições; não sobra trote depois da última.
      skipLastRestStep: Boolean(last && (last.intensity === "RECOVERY" || last.intensity === "REST")),
      steps,
    };
  });
}

export function garminExportWorkoutName(workout: PlannedWorkoutForExport): string {
  const [, month, day] = workout.scheduledOn.split("-");
  const date = new Date(`${workout.scheduledOn}T12:00:00Z`);
  const weekday = workout.weekday || WEEKDAYS[date.getUTCDay()];
  return truncate(`YesPlay · ${weekday} ${day}/${month} · ${workout.title}`, 80);
}

/** Converte um treino publicado do app no workout estruturado da Garmin. */
export function buildGarminExportPayload(
  workout: PlannedWorkoutForExport,
  zones: ExportZones,
): GarminExportPayload {
  const description = String(workout.description || "").trim();
  const drafts: NodeDraft[] = [];

  const educativos = blockText(description, 1);
  const aquecimento = blockText(description, 2);
  const alvo = blockText(description, 3);
  const desaquecimento = blockText(description, 4);

  if (alvo || aquecimento) {
    if (educativos) {
      drafts.push({ kind: "step", step: openStep("WARMUP", `Educativos: ${educativos}`) });
    }
    if (aquecimento) {
      const segments = parseSegments(aquecimento);
      if (segments.length) {
        for (const segment of segments) {
          drafts.push({
            kind: "step",
            step: stepFromSegment(segment, "WARMUP", zones, segmentDescription("Aquecimento", segment)),
          });
        }
      } else {
        drafts.push({ kind: "step", step: openStep("WARMUP", `Aquecimento: ${aquecimento}`) });
      }
    }
    if (alvo) drafts.push(...targetNodes(alvo, zones));
    if (desaquecimento) {
      const segments = parseSegments(desaquecimento);
      if (segments.length) {
        for (const segment of segments) {
          drafts.push({
            kind: "step",
            step: stepFromSegment(segment, "COOLDOWN", zones, segmentDescription("Desaquecimento", segment)),
          });
        }
      } else {
        drafts.push({ kind: "step", step: openStep("COOLDOWN", `Desaquecimento: ${desaquecimento}`) });
      }
    }
  } else {
    const runWalk = runWalkNodes(description);
    if (runWalk) {
      drafts.push(...runWalk);
    } else {
      // Leve, longo, regenerativo, ritmo: segmentos da descrição quando
      // houver; senão contínuo na distância planejada, com a zona citada.
      const segments = parseSegments(description.replace(/^[^:]*:\s*/, ""));
      const withZone = segments.filter((segment) => segment.zones.length > 0);
      if (withZone.length && (segments.length > 1 || withZone[0].durationType === "DISTANCE")) {
        for (const segment of withZone) {
          drafts.push({
            kind: "step",
            step: stepFromSegment(segment, "ACTIVE", zones, segmentDescription(workout.title, segment)),
          });
        }
      } else if (workout.distanceKm > 0) {
        const zoneMatch = description.match(/Z[1-5](?:\s*(?:\/|→)\s*Z[1-5])?/i);
        const zoneKeys = zoneMatch
          ? [...zoneMatch[0].toUpperCase().matchAll(/Z[1-5]/g)].map((m) => m[0])
          : [];
        drafts.push({
          kind: "step",
          step: stepFromSegment(
            {
              durationType: "DISTANCE",
              durationValue: Math.round(workout.distanceKm * 1000),
              zones: zoneKeys,
              label: "",
            },
            "ACTIVE", zones, workout.title,
          ),
        });
      } else {
        drafts.push({ kind: "step", step: openStep("ACTIVE", description || workout.title) });
      }
    }
  }

  return {
    workoutName: garminExportWorkoutName(workout),
    description: truncate(description || workout.title, 1024),
    sport: "RUNNING",
    workoutProvider: "YesPlay Runners",
    workoutSourceId: "YesPlay Runners",
    isSessionTransitionEnabled: false,
    segments: [{
      segmentOrder: 1,
      sport: "RUNNING",
      poolLength: null,
      poolLengthUnit: null,
      steps: assignOrders(drafts),
    }],
  };
}

export interface GarminExportResultLine {
  workoutId: string;
  date: string;
  title: string;
  status: "enviado" | "atualizado" | "ja-estava" | "removido" | "erro";
  message: string;
}

export function garminExportResultLabel(result: GarminExportResultLine): string {
  const [, month, day] = result.date.split("-");
  const icon = result.status === "erro" ? "⚠️" : result.status === "removido" ? "🗑️" : "⌚";
  return `${icon} ${day}/${month} · ${result.title} — ${result.message}`;
}

export function isGarminExportSetupMissing(
  error: { message?: string; code?: string } | null | undefined,
): boolean {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("garmin_workout_exports")
    && (message.includes("does not exist") || message.includes("schema cache") || message.includes("relation"));
}
