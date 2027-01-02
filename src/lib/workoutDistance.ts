/**
 * Distância total do treino: soma TODOS os blocos com distância escrita —
 * educativos (acelerações), aquecimento, parte principal com repetições
 * (3x200m = 0,6 km) e desaquecimento. Pedido de Jefferson em 2027-01-02:
 * 1 km aquecimento + 3x200m + 6 km progressivo + 1 km desaquecimento
 * tem que aparecer 8,6 km, não só os 6 km da parte principal.
 *
 * Não conta pace/velocidade (parênteses, km/h, '/km), zona, tempo sem
 * distância (minutos) nem número de bloco. Total explícito escrito
 * ("= 15 km", "≈ 8 km", "total de aproximadamente 3000m") manda e não
 * soma de novo com os pedaços. Cabeçalho de quebra ("6km: 2km + 2km +
 * 2km") não dobra: vale a soma da quebra.
 */

function parseNumber(raw: string): number {
  // "1.000" é milhar (1.000m); "8,6" e "8.6" são decimal.
  const clean = raw.trim();
  if (/^\d{1,3}(\.\d{3})+$/.test(clean)) return Number(clean.replace(/\./g, ""));
  return Number(clean.replace(",", "."));
}

const NUM = String.raw`\d+(?:[.,]\d+)?`;
const UNIT = String.raw`(?:km|metros?|m)\b`;

function toKm(value: number, unit: string): number {
  return unit.toLowerCase().startsWith("k") ? value : value / 1000;
}

/** Soma das distâncias escritas na descrição, em km (0 se nenhuma). */
export function parseWorkoutDistanceKm(description: string): number {
  let text = String(description ?? "");
  if (!text.trim()) return 0;

  // Total explícito manda: "= 15 km", "≈ 8 km", "total ... 3000m".
  const explicit = text.match(new RegExp(String.raw`[=≈]\s*(${NUM})\s*(${UNIT})`, "i"));
  if (explicit) return roundKm(toKm(parseNumber(explicit[1]), explicit[2]));
  const explicitTotal = text.match(
    new RegExp(String.raw`total[^.\n]*?(${NUM})\s*(${UNIT})`, "i"),
  );
  if (explicitTotal) return roundKm(toKm(parseNumber(explicitTotal[1]), explicitTotal[2]));

  let total = 0;

  // Repetições com parênteses: "10x(100m corre + 100m caminha)".
  text = text.replace(/(\d+)\s*x\s*\(([^)]*)\)/gi, (_match, reps: string, inner: string) => {
    total += Number(reps) * parseWorkoutDistanceKm(inner);
    return " ";
  });

  // Fora pace/velocidade: parênteses inteiros e km/h solto.
  text = text.replace(/\([^)]*\)/g, " ");
  text = text.replace(new RegExp(String.raw`${NUM}(?:\s*[–—-]\s*${NUM})?\s*km\/h`, "gi"), " ");
  // "rumo à meta de 21 km" não é distância do treino.
  text = text.replace(new RegExp(String.raw`meta\s+de\s+${NUM}\s*km`, "gi"), " ");
  // Cabeçalho de quebra: "6km: 2km + 2km + 2km" — o 6 é o total da quebra.
  text = text.replace(new RegExp(String.raw`\b${NUM}\s*km\s*:`, "gi"), " ");

  // Repetições em blocos: 2x4x800m = 2 blocos de 4x800m.
  const chainedPattern = new RegExp(
    String.raw`(\d+)\s*x\s*(\d+)\s*x\s*(${NUM})\s*(${UNIT})`,
    "gi",
  );
  text = text.replace(
    chainedPattern,
    (_match, blocks: string, reps: string, value: string, unit: string) => {
      total += Number(blocks) * Number(reps) * toKm(parseNumber(value), unit);
      return " ";
    },
  );

  // Repetições simples: 3x200m, 3x200 metros, 6x1km, 7x1.000 m, 2x4 km.
  const repsPattern = new RegExp(
    String.raw`(\d+)\s*x\s*(?:lomba\s*)?(${NUM})\s*(${UNIT})`,
    "gi",
  );
  text = text.replace(repsPattern, (_match, reps: string, value: string, unit: string) => {
    total += Number(reps) * toKm(parseNumber(value), unit);
    return " ";
  });

  // Distâncias soltas de cada bloco: 1km, 400m, 6 km, 800 metros.
  const plainPattern = new RegExp(String.raw`\b(${NUM})\s*(${UNIT})`, "gi");
  for (const match of text.matchAll(plainPattern)) {
    total += toKm(parseNumber(match[1]), match[2]);
  }

  return roundKm(total);
}

function roundKm(km: number): number {
  return Math.round(km * 1000) / 1000;
}

/**
 * Total do treino para mostrar/guardar: a soma dos blocos da descrição,
 * sem nunca ficar abaixo da distância já guardada (treino por tempo,
 * ex.: fartlek em minutos, guarda a estimativa no campo e a descrição
 * só tem os blocos de aquecimento/desaquecimento mensuráveis).
 * Treino já publicado com o campo só da parte principal passa a mostrar
 * a soma certa sem mexer na prescrição.
 */
export function workoutTotalKm(workout: {
  description?: string | null;
  distanceKm?: number | null;
}): number {
  const parsed = parseWorkoutDistanceKm(workout.description ?? "");
  const stored = Number(workout.distanceKm) || 0;
  return roundKm(Math.max(parsed, stored));
}

/** "8,6 km" / "15 km" — vírgula, sem casa desnecessária. */
export function formatWorkoutKmBR(km: number): string {
  const value = roundKm(Number(km) || 0);
  const text = Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace(/0$/, "").replace(".", ",");
  return `${text} km`;
}
