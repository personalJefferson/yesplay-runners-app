import type { CycleDraft, Workout } from "./domain";

/**
 * Importação dos treinos que Jefferson já montou em PDF (ex.: dezembro).
 *
 * O PDF dele é uma tabela: cada semana tem uma linha de cabeçalho com os dias
 * (SEGUNDA ... DOMINGO) e cada treino fica na coluna do seu dia. Por isso a
 * leitura usa a posição (x, y) de cada trecho de texto extraído no navegador
 * (pdfjs), sem enviar o arquivo para nenhum serviço externo e sem IA.
 *
 * Nada é inventado: título e descrição vêm do texto do PDF. Se a tabela não
 * for reconhecida, o rascunho abre com o texto extraído inteiro para o
 * treinador ajustar na mão — nunca perde o conteúdo.
 */

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  page: number;
}

export interface PdfImportResult {
  draft: CycleDraft;
  /** Texto extraído do PDF, para conferência manual. */
  rawText: string;
  warnings: string[];
  /** Nome do atleta escrito no PDF, quando encontrado. */
  athleteName?: string;
  /** true quando semanas/dias foram reconhecidos na tabela. */
  recognized: boolean;
}

const WEEKDAYS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .trim();
}

interface Line {
  page: number;
  y: number;
  items: PdfTextItem[];
  text: string;
}

function groupLines(items: PdfTextItem[]): Line[] {
  const sorted = [...items]
    .filter((item) => item.str.trim().length > 0)
    .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const item of sorted) {
    const last = lines[lines.length - 1];
    if (last && last.page === item.page && Math.abs(last.y - item.y) <= 3) {
      last.items.push(item);
    } else {
      lines.push({ page: item.page, y: item.y, items: [item], text: "" });
    }
  }
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    line.text = line.items.map((item) => item.str.trim()).filter(Boolean).join(" ");
  }
  return lines;
}

function isDayHeader(line: Line): { weekday: string; center: number }[] | null {
  const found: { weekday: string; center: number }[] = [];
  for (const item of line.items) {
    const index = WEEKDAYS.findIndex((day) => normalize(day) === normalize(item.str));
    if (index >= 0) found.push({ weekday: WEEKDAYS[index], center: item.x + item.width / 2 });
  }
  return found.length >= 5 ? found.sort((a, b) => a.center - b.center) : null;
}

function inferType(title: string): string {
  const clean = normalize(title);
  if (clean.includes("LONGO")) return "longo";
  if (clean.includes("REGENERAT") || clean.includes("LEVE")) return "leve";
  if (clean.includes("INTERVALADO")) return "intervalado";
  if (clean.includes("FARTLEK")) return "fartlek";
  if (clean.includes("PROGRESSIVO")) return "progressivo";
  if (clean.includes("LOMBA")) return "lombas";
  if (clean.includes("RITMADO")) return "ritmado";
  if (clean.includes("SIMULADO")) return "simulado";
  if (clean.includes("RODAGEM")) return "rodagem";
  return "treino";
}

function inferDistanceKm(text: string): number {
  const explicit = text.match(/[=≈]\s*(\d+(?:[.,]\d+)?)\s*km/i);
  if (explicit) return Number(explicit[1].replace(",", "."));
  // Treino forte sem total escrito: estima pelas repetições + aquecimento +
  // desaquecimento (ex.: Aquec. 1 km + 7x1.000 m + 1 km desaquecimento ≈ 9 km).
  // Jefferson confere e ajusta a distância no rascunho.
  const reps = text.match(/(\d+)\s*x\s*(?:lomba\s*)?([\d.]+)\s*m\b/i);
  if (reps && Number(reps[2].replace(".", "")) >= 200 && /Aquec/i.test(text)) {
    const mainKm = (Number(reps[1]) * Number(reps[2].replace(".", ""))) / 1000;
    const warmup = text.match(/Aquec\.?\s*(\d+(?:[.,]\d+)?)\s*km/i);
    const cooldown = text.match(/(\d+(?:[.,]\d+)?)\s*km\s*(?:de\s*)?desaq/i);
    const total = mainKm
      + (warmup ? Number(warmup[1].replace(",", ".")) : 0)
      + (cooldown ? Number(cooldown[1].replace(",", ".")) : 0);
    return Math.round(total * 10) / 10;
  }
  const first = text.match(/(\d+(?:[.,]\d+)?)\s*km/i);
  // Se o primeiro km é só o aquecimento, a distância total não está escrita.
  if (first && /Aquec/i.test(text.slice(0, (first.index ?? 0) + first[0].length))) return 0;
  return first ? Number(first[1].replace(",", ".")) : 0;
}

interface WeekSection {
  week: number;
  title: string;
  columns: { weekday: string; center: number }[];
  cells: Map<string, { lines: string[]; date?: string }>;
}

function toISODate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Data (aaaa-mm-dd) de um treino do PDF: usa a data escrita na célula
 * (ex.: "14/12") ou calcula a partir do início do período + semana + dia.
 * O ano da célula é ajustado para o ciclo (dezembro vira janeiro do ano
 * seguinte; 30/11 num ciclo de dezembro pertence ao ano do ciclo).
 */
function workoutISODate(
  cellDate: string | undefined,
  week: number,
  weekday: string,
  startsOn: string | undefined,
  year: number,
): string | undefined {
  if (cellDate) {
    const [day, month] = cellDate.split("/").map(Number);
    let cellYear = year;
    if (startsOn) {
      const [startYear, startMonth] = startsOn.split("-").map(Number);
      cellYear = startYear + (month < startMonth && startMonth - month > 6 ? 1 : 0);
      if (month > startMonth && month - startMonth > 6) cellYear = startYear - 1;
    }
    return `${cellYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  if (!startsOn) return undefined;
  const weekdayIndex = WEEKDAYS.findIndex((day) => normalize(day) === normalize(weekday));
  if (weekdayIndex < 0) return undefined;
  const [startYear, startMonth, startDay] = startsOn.split("-").map(Number);
  const date = new Date(startYear, startMonth - 1, startDay + (week - 1) * 7 + weekdayIndex);
  return toISODate(date);
}

export function parsePdfItems(
  items: PdfTextItem[],
  studentId: string,
  todayISO: string = toISODate(new Date()),
): PdfImportResult {
  const lines = groupLines(items);
  const rawText = lines.map((line) => line.text).join("\n");
  const warnings: string[] = [];

  let athleteName: string | undefined;
  let objective = "";
  let periodLabel = "";
  let startsOn: string | undefined;
  const yearMatch = rawText.match(/\b(20\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : new Date().getFullYear();

  for (const line of lines) {
    const athlete = line.text.match(/Atleta:\s*([^]+?)(?:\s{2,}|Período:|$)/i);
    if (athlete && !athleteName) athleteName = athlete[1].trim();
    if (/^OBJETIVO DO CICLO/i.test(line.text) && !objective) objective = line.text;
    const period = line.text.match(/Período:\s*(\d{2})\/(\d{2})\s*a\s*(\d{2})\/(\d{2})\s*\((\d+)\s*semanas?\)/i);
    if (period && !periodLabel) {
      periodLabel = `${period[1]}/${period[2]} a ${period[3]}/${period[4]} (${period[5]} semanas)`;
      startsOn = `${year}-${period[2]}-${period[1]}`;
    }
  }

  const sections: WeekSection[] = [];
  let current: WeekSection | null = null;
  let pendingWeek: { week: number; title: string } | null = null;

  for (const line of lines) {
    const weekTitle = line.text.match(/^Semana\s+(\d+)\s*[—–-]\s*(.+)$/i);
    if (weekTitle) {
      pendingWeek = { week: Number(weekTitle[1]), title: line.text };
      current = null;
      continue;
    }
    const header = isDayHeader(line);
    if (header && pendingWeek) {
      current = { week: pendingWeek.week, title: pendingWeek.title, columns: header, cells: new Map() };
      sections.push(current);
      pendingWeek = null;
      continue;
    }
    if (!current) continue;
    // Fim da tabela da semana: observações gerais e tabelas de referência.
    if (/^•\s*(Como executar|Quartas|Semana do Natal|Reavaliação)/i.test(line.text) || /^Tabela de referência/i.test(line.text)) {
      current = null;
      continue;
    }

    const columns = current.columns;
    const spacing = columns.length > 1 ? columns[1].center - columns[0].center : 90;
    const minX = columns[0].center - spacing / 2;
    const maxX = columns[columns.length - 1].center + spacing / 2;

    // Linha de datas (30/11, 01/12...) logo abaixo do cabeçalho.
    const dateItems = line.items.filter((item) => /^\d{2}\/\d{2}$/.test(item.str.trim()));
    const isDateRow = dateItems.length >= 5;

    for (const item of line.items) {
      const center = item.x + item.width / 2;
      if (center < minX || center > maxX) continue; // coluna SEMANA e Km/sem
      let nearest = columns[0];
      for (const column of columns) {
        if (Math.abs(column.center - center) < Math.abs(nearest.center - center)) nearest = column;
      }
      const cell = current.cells.get(nearest.weekday) ?? { lines: [] };
      if (isDateRow && /^\d{2}\/\d{2}$/.test(item.str.trim())) {
        cell.date = item.str.trim();
      } else if (!isDateRow) {
        cell.lines.push(item.str.trim());
      }
      current.cells.set(nearest.weekday, cell);
    }
  }

  const workouts: Workout[] = [];
  let skippedPast = 0;
  for (const section of sections) {
    for (const column of section.columns) {
      const cell = section.cells.get(column.weekday);
      if (!cell || !cell.lines.length) continue;
      const cellLines = [...cell.lines];
      if (normalize(cellLines.join(" ")) === "DESCANSO") continue;

      // Ciclo importado no meio do mês (ex.: dezembro no dia 16): treino
      // que já passou não entra como pendente, senão o aluno nasce com
      // atraso no app e a adesão do ranking nunca chega a 100%.
      const workoutDate = workoutISODate(cell.date, section.week, column.weekday, startsOn, year);
      if (workoutDate && workoutDate < todayISO) {
        skippedPast += 1;
        continue;
      }

      let title = cellLines.shift() ?? "Treino";
      // Título quebrado em duas linhas no PDF (ex.: "Simulado de ritmo (10" + "km)").
      while (cellLines.length && (title.endsWith("(") || /^km\)/i.test(cellLines[0]))) {
        title = `${title} ${cellLines.shift()}`.trim();
      }
      const description = cellLines.join("\n").trim();
      workouts.push({
        id: `pdf-s${section.week}-${normalize(column.weekday).toLowerCase()}`,
        studentId,
        week: section.week,
        weekday: cell.date ? `${column.weekday} · ${cell.date}` : column.weekday,
        title,
        type: inferType(title),
        description: description || title,
        distanceKm: inferDistanceKm(`${title} ${description}`),
        scheduledOn: workoutDate,
        status: "pendente",
      });
    }
  }

  const monthMatch = rawText.match(/(Janeiro|Fevereiro|Março|Abril|Maio|Junho|Julho|Agosto|Setembro|Outubro|Novembro|Dezembro)\s*\/\s*(20\d{2})/i);
  const cycleTitle = monthMatch
    ? `Treinos de ${monthMatch[1].toLowerCase()} de ${monthMatch[2]} (PDF)`
    : "Treinos importados do PDF";

  if (!workouts.length && !skippedPast) {
    warnings.push(
      "Não reconheci a tabela de semanas e dias neste PDF. Abri o rascunho com o texto extraído inteiro: ajuste título, dia e descrição na mão antes de publicar.",
    );
    return {
      recognized: false,
      rawText,
      warnings,
      athleteName,
      draft: {
        studentId,
        weeks: 1,
        title: cycleTitle,
        startsOn,
        summary: [objective, periodLabel && `Período no PDF: ${periodLabel}.`].filter(Boolean).join("\n"),
        status: "rascunho",
        source: "manual",
        workouts: [{
          id: "pdf-texto-bruto",
          studentId,
          week: 1,
          weekday: "Segunda",
          title: "Treinos do PDF (ajustar)",
          type: "treino",
          description: rawText.slice(0, 12000),
          distanceKm: 0,
          status: "pendente",
        }],
      },
    };
  }

  const withoutDistance = workouts.filter((workout) => !workout.distanceKm);
  if (withoutDistance.length) {
    warnings.push(
      `${withoutDistance.length} treino(s) ficaram sem distância porque o total não está escrito no PDF (ex.: fartlek por tempo). Preencha a distância deles no rascunho antes de publicar.`,
    );
  }
  if (skippedPast) {
    warnings.push(
      `${skippedPast} treino(s) anteriores a hoje ficaram de fora do rascunho: o aluno começa daqui para frente, sem pendência atrasada e com a adesão do ranking contando só os treinos que ainda vêm.`,
    );
  }
  const weeks = Math.max(1, ...sections.map((section) => section.week));
  const summaryParts = [
    objective,
    periodLabel && `Período no PDF: ${periodLabel}.`,
    ...sections.map((section) => section.title),
  ].filter(Boolean);

  return {
    recognized: true,
    rawText,
    warnings,
    athleteName,
    draft: {
      studentId,
      weeks,
      title: cycleTitle,
      startsOn,
      summary: summaryParts.join("\n"),
      status: "rascunho",
      source: "manual",
      workouts,
    },
  };
}

/** Extrai o texto com posições do PDF no navegador, sem serviço externo. */
export async function extractPdfItems(file: File): Promise<PdfTextItem[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const data = new Uint8Array(await file.arrayBuffer());
  const document = await pdfjs.getDocument({ data }).promise;
  const items: PdfTextItem[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      items.push({
        str: item.str,
        x: item.transform[4],
        y: item.transform[5],
        width: item.width,
        page: pageNumber,
      });
    }
  }
  return items;
}

export async function importWorkoutsPdf(file: File, studentId: string): Promise<PdfImportResult> {
  const items = await extractPdfItems(file);
  if (!items.length) {
    throw new Error("Não encontrei texto neste PDF. Se ele for uma foto ou imagem escaneada, o app não consegue ler os treinos.");
  }
  return parsePdfItems(items, studentId);
}
