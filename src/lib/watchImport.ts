// Importação do treino feito exportado do relógio (Zepp/Amazfit e Garmin).
// Parse 100% no navegador, sem servidor e sem dependência nova:
// - GPX e TCX são XML, lidos com expressões regulares (também roda em teste).
// - FIT é binário; aqui há um leitor mínimo das mensagens "session" (18)
//   e "record" (20), que é onde ficam distância, tempo e FC média.

export type WatchWorkout = {
  source: "gpx" | "tcx" | "fit";
  distanceKm: number;
  durationSeconds: number;
  avgHeartRate?: number;
  paceSecondsPerKm: number;
};

const EARTH_RADIUS_M = 6_371_000;

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

function tagValues(xml: string, tag: string): string[] {
  const pattern = new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:[\\w-]+:)?${tag}>`, "gi");
  return [...xml.matchAll(pattern)].map((match) => match[1].trim());
}

function numbers(values: string[]): number[] {
  return values.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0);
}

function average(values: number[]): number | undefined {
  if (!values.length) return undefined;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function durationFromTimes(times: string[]): number {
  const stamps = times
    .map((time) => Date.parse(time))
    .filter((stamp) => Number.isFinite(stamp))
    .sort((a, b) => a - b);
  if (stamps.length < 2) return 0;
  return Math.round((stamps[stamps.length - 1] - stamps[0]) / 1000);
}

function buildWorkout(
  source: WatchWorkout["source"],
  distanceMeters: number,
  durationSeconds: number,
  avgHeartRate?: number,
): WatchWorkout {
  if (!(distanceMeters > 0)) {
    throw new Error("Não achei a distância nesse arquivo. Confira se exportou o treino completo do relógio.");
  }
  if (!(durationSeconds > 0)) {
    throw new Error("Não achei o tempo do treino nesse arquivo. Confira se exportou o treino completo do relógio.");
  }
  const distanceKm = distanceMeters / 1000;
  return {
    source,
    distanceKm,
    durationSeconds,
    avgHeartRate: avgHeartRate && avgHeartRate > 0 ? Math.round(avgHeartRate) : undefined,
    paceSecondsPerKm: Math.round(durationSeconds / distanceKm),
  };
}

export function parseGpx(xml: string): WatchWorkout {
  const pointPattern = /<(?:[\w-]+:)?trkpt\b[^>]*\blat="(-?[\d.]+)"[^>]*\blon="(-?[\d.]+)"/gi;
  const points = [...xml.matchAll(pointPattern)].map((match) => ({
    lat: Number(match[1]),
    lon: Number(match[2]),
  })).filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lon));

  let distanceMeters = 0;
  for (let index = 1; index < points.length; index += 1) {
    distanceMeters += haversineMeters(
      points[index - 1].lat, points[index - 1].lon, points[index].lat, points[index].lon,
    );
  }
  // Alguns exports trazem a distância pronta nas extensões.
  if (!(distanceMeters > 0)) {
    const declared = numbers(tagValues(xml, "distance"));
    if (declared.length) distanceMeters = Math.max(...declared);
  }
  const durationSeconds = durationFromTimes(tagValues(xml, "time"));
  // FC vem como <gpxtpx:hr>, <ns3:hr> ou <hr> nas extensões do trackpoint.
  const heartRates = numbers(tagValues(xml, "hr")).filter((hr) => hr >= 30 && hr <= 240);
  return buildWorkout("gpx", distanceMeters, durationSeconds, average(heartRates));
}

export function parseTcx(xml: string): WatchWorkout {
  const lapDistances = numbers(tagValues(xml, "DistanceMeters"));
  const distanceMeters = lapDistances.length ? Math.max(...lapDistances) : 0;

  const lapTimes = numbers(tagValues(xml, "TotalTimeSeconds"));
  let durationSeconds = lapTimes.length
    ? Math.round(lapTimes.reduce((sum, value) => sum + value, 0))
    : 0;
  if (!(durationSeconds > 0)) durationSeconds = durationFromTimes(tagValues(xml, "Time"));

  // FC: média dos trackpoints (<HeartRateBpm><Value>) ou a média da volta.
  const trackpointHr = numbers(tagValues(xml, "Value")).filter((hr) => hr >= 30 && hr <= 240);
  let avgHeartRate = average(trackpointHr);
  if (!avgHeartRate) {
    const lapHrBlocks = [...xml.matchAll(/<(?:[\w-]+:)?AverageHeartRateBpm[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?AverageHeartRateBpm>/gi)];
    const lapHr = lapHrBlocks.flatMap((block) => numbers(tagValues(block[1], "Value")));
    avgHeartRate = average(lapHr.filter((hr) => hr >= 30 && hr <= 240));
  }
  return buildWorkout("tcx", distanceMeters, durationSeconds, avgHeartRate);
}

// ---------- FIT (binário) ----------

type FitDefinition = {
  globalMessage: number;
  littleEndian: boolean;
  fields: { number: number; size: number }[];
  totalSize: number;
};

function readFitValue(bytes: Uint8Array, offset: number, size: number, littleEndian: boolean): number | null {
  if (offset + size > bytes.length || size === 0 || size > 8) return null;
  let allOnes = true;
  for (let index = 0; index < size; index += 1) {
    if (bytes[offset + index] !== 0xff) { allOnes = false; break; }
  }
  if (allOnes) return null; // valor "inválido" do FIT
  let value = 0;
  for (let index = 0; index < size; index += 1) {
    const byteIndex = littleEndian ? index : size - 1 - index;
    value += bytes[offset + byteIndex] * 2 ** (8 * index);
  }
  return value;
}

export function parseFit(data: ArrayBuffer | Uint8Array): WatchWorkout {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const signature = String.fromCharCode(...bytes.slice(8, 12));
  if (bytes.length < 14 || signature !== ".FIT") {
    throw new Error("Esse arquivo não parece um FIT válido do relógio.");
  }
  const headerSize = bytes[0] >= 12 ? bytes[0] : 12;
  const dataSize = bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24);
  const end = Math.min(bytes.length, headerSize + dataSize);

  const definitions = new Map<number, FitDefinition>();
  let sessionDistanceM = 0;
  let sessionTimerSeconds = 0;
  let sessionElapsedSeconds = 0;
  let sessionAvgHr: number | undefined;
  let recordMaxDistanceM = 0;
  const recordHeartRates: number[] = [];
  let firstTimestamp = 0;
  let lastTimestamp = 0;

  let offset = headerSize;
  while (offset < end) {
    const header = bytes[offset];
    offset += 1;
    const compressed = (header & 0x80) !== 0;
    const isDefinition = !compressed && (header & 0x40) !== 0;
    const hasDeveloperFields = !compressed && (header & 0x20) !== 0;
    const localType = compressed ? (header >> 5) & 0x03 : header & 0x0f;

    if (isDefinition) {
      if (offset + 5 > end) break;
      const littleEndian = bytes[offset + 1] === 0;
      const globalMessage = littleEndian
        ? bytes[offset + 2] | (bytes[offset + 3] << 8)
        : (bytes[offset + 2] << 8) | bytes[offset + 3];
      const fieldCount = bytes[offset + 4];
      offset += 5;
      const fields: FitDefinition["fields"] = [];
      let totalSize = 0;
      for (let index = 0; index < fieldCount && offset + 3 <= end; index += 1) {
        fields.push({ number: bytes[offset], size: bytes[offset + 1] });
        totalSize += bytes[offset + 1];
        offset += 3;
      }
      if (hasDeveloperFields && offset < end) {
        const devCount = bytes[offset];
        offset += 1;
        for (let index = 0; index < devCount && offset + 3 <= end; index += 1) {
          totalSize += bytes[offset + 1];
          offset += 3;
        }
      }
      definitions.set(localType, { globalMessage, littleEndian, fields, totalSize });
      continue;
    }

    const definition = definitions.get(localType);
    if (!definition) break; // arquivo truncado/corrompido
    const values = new Map<number, number>();
    let cursor = offset;
    for (const field of definition.fields) {
      const value = readFitValue(bytes, cursor, field.size, definition.littleEndian);
      if (value !== null) values.set(field.number, value);
      cursor += field.size;
    }
    offset += definition.totalSize;

    if (definition.globalMessage === 18) {
      // session: 2=tempo decorrido, 8=tempo em movimento, 9=distância, 16=FC média
      if (values.has(9)) sessionDistanceM = values.get(9)! / 100;
      if (values.has(8)) sessionTimerSeconds = values.get(8)! / 1000;
      if (values.has(2)) sessionElapsedSeconds = values.get(2)! / 1000;
      if (values.has(16)) sessionAvgHr = values.get(16);
    } else if (definition.globalMessage === 20) {
      // record: 253=timestamp, 3=FC, 5=distância acumulada
      if (values.has(5)) recordMaxDistanceM = Math.max(recordMaxDistanceM, values.get(5)! / 100);
      const hr = values.get(3);
      if (hr && hr >= 30 && hr <= 240) recordHeartRates.push(hr);
      const timestamp = values.get(253);
      if (timestamp) {
        if (!firstTimestamp) firstTimestamp = timestamp;
        lastTimestamp = Math.max(lastTimestamp, timestamp);
      }
    }
  }

  const distanceMeters = sessionDistanceM > 0 ? sessionDistanceM : recordMaxDistanceM;
  const durationSeconds = Math.round(
    sessionTimerSeconds > 0
      ? sessionTimerSeconds
      : sessionElapsedSeconds > 0
        ? sessionElapsedSeconds
        : lastTimestamp > firstTimestamp
          ? lastTimestamp - firstTimestamp
          : 0,
  );
  return buildWorkout("fit", distanceMeters, durationSeconds, sessionAvgHr ?? average(recordHeartRates));
}

export async function parseWatchFile(file: File): Promise<WatchWorkout> {
  const name = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  const head = new Uint8Array(buffer.slice(0, 12));
  const isFit = String.fromCharCode(...head.slice(8, 12)) === ".FIT" || name.endsWith(".fit");
  if (isFit) return parseFit(buffer);

  const text = new TextDecoder().decode(buffer);
  if (name.endsWith(".tcx") || text.includes("TrainingCenterDatabase")) return parseTcx(text);
  if (name.endsWith(".gpx") || text.includes("<gpx")) return parseGpx(text);
  throw new Error(
    "Formato não reconhecido. Exporte o treino em GPX, TCX ou FIT: no Zepp, abra o treino e use Compartilhar/Exportar; no Garmin Connect, abra a atividade e use Exportar.",
  );
}

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.round(totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const mm = hours ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(rest).padStart(2, "0");
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatWatchPace(paceSecondsPerKm: number): string {
  const minutes = Math.floor(paceSecondsPerKm / 60);
  const seconds = String(Math.round(paceSecondsPerKm % 60)).padStart(2, "0");
  return `${minutes}'${seconds}/km`;
}

/** Converte o pace digitado ("5'12/km", "5:12", "5.2") em segundos por km. */
export function parsePaceToSeconds(pace: string): number | null {
  const cleaned = pace.trim().replace(/\/km$/i, "").trim();
  const match = cleaned.match(/^(\d{1,2})[':](\d{1,2})$/);
  if (match) {
    const seconds = Number(match[1]) * 60 + Number(match[2]);
    return seconds > 0 ? seconds : null;
  }
  const decimal = Number(cleaned.replace(",", "."));
  if (Number.isFinite(decimal) && decimal > 0 && decimal < 30) return Math.round(decimal * 60);
  return null;
}
