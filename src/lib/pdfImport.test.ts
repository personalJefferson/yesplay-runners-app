import { describe, expect, it } from "vitest";
import { parsePdfItems, type PdfTextItem } from "./pdfImport";

// Itens sintéticos no mesmo formato das planilhas reais de dezembro:
// tabela em paisagem, colunas SEGUNDA..DOMINGO espaçadas de 95 em 95,
// coluna SEMANA à esquerda e Km/sem à direita.
function item(x: number, y: number, str: string, page = 1): PdfTextItem {
  return { str, x, y, width: Math.max(10, str.length * 4), page };
}
function centered(center: number, y: number, str: string, page = 1): PdfTextItem {
  const width = Math.max(10, str.length * 4);
  return { str, x: center - width / 2, y, width, page };
}
const CENTERS = [145, 240, 335, 430, 525, 620, 715];
const DAYS = ["SEGUNDA", "TERÇA", "QUARTA", "QUINTA", "Sexta".toUpperCase(), "SÁBADO", "DOMINGO"];
function header(y: number, page = 1): PdfTextItem[] {
  return [...DAYS.map((day, i) => centered(CENTERS[i], y, day, page)), centered(788, y, "Km/sem", page)];
}

describe("importação de treinos do PDF", () => {
  it("reconhece semana do modelo de 3 dias e ignora descanso e Km/sem", () => {
    const items: PdfTextItem[] = [
      item(28, 551, "PLANEJAMENTO DE TREINOS DE CORRIDA"),
      item(28, 533, "Dezembro / 2026 — Foco em performance"),
      item(33, 487, "Atleta: Aluna Teste"),
      item(183, 487, "Período: 07/12 a 03/01 (4 semanas)"),
      item(28, 331, "Semana 1 — Intensidade: intervalado forte"),
      item(36, 314, "SEMANA 1 07/12 a"),
      ...header(309),
      centered(145, 280, "Intervalado forte"),
      centered(145, 270, "Aquec. 1 km +"),
      centered(145, 260, "7x1.000 m Z4 (5'30-4'53)"),
      centered(145, 250, "c/ [2'] trote +"),
      centered(145, 240, "1 km desaquecimento"),
      centered(240, 265, "DESCANSO"),
      centered(335, 280, "Rodagem leve"),
      centered(335, 270, "8 km Z2 (7'20-6'17)"),
      centered(335, 260, "+ educativos técnicos"),
      centered(430, 265, "DESCANSO"),
      centered(525, 265, "DESCANSO"),
      centered(620, 280, "Longo progressivo"),
      centered(620, 270, "1 km Z1 + 6 km Z2"),
      centered(620, 260, "+ 7 km Z3 (6'17-5'30)"),
      centered(620, 250, "+ 1 km Z4 (5'30-4'53)"),
      centered(620, 240, "= 15 km"),
      centered(715, 265, "DESCANSO"),
      centered(788, 265, "≈ 32 km"),
    ];
    const result = parsePdfItems(items, "aluno-1", "2026-12-01");
    expect(result.recognized).toBe(true);
    expect(result.athleteName).toBe("Aluna Teste");
    expect(result.draft.title).toContain("dezembro de 2026");
    expect(result.draft.startsOn).toBe("2026-12-07");
    expect(result.draft.source).toBe("manual");
    expect(result.draft.workouts).toHaveLength(3);
    const [segunda, quarta, sabado] = result.draft.workouts;
    expect(segunda.weekday).toBe("Segunda");
    expect(segunda.title).toBe("Intervalado forte");
    expect(segunda.description).toContain("7x1.000 m Z4 (5'30-4'53)");
    expect(quarta.title).toBe("Rodagem leve");
    expect(quarta.distanceKm).toBe(8);
    expect(quarta.type).toBe("leve");
    expect(sabado.weekday).toBe("Sábado");
    expect(sabado.distanceKm).toBe(15);
    expect(sabado.type).toBe("longo");
  });

  it("reconhece modelo de 4 dias com linha de datas e várias semanas", () => {
    const items: PdfTextItem[] = [
      item(28, 544, "Dezembro / 2026 — Foco: performance"),
      item(34, 456, "Atleta: Aluna B"),
      item(223, 456, "Período: 30/11 a 03/01 (5 semanas)"),
      item(28, 400, "Semana 1 — Retomada pós-prova"),
      ...header(380),
      ...["30/11", "01/12", "02/12", "03/12", "04/12", "05/12", "06/12"].map((d, i) => centered(CENTERS[i], 368, d)),
      centered(145, 340, "Rodagem leve"),
      centered(145, 330, "8 km Z1 (6'15-5'35)"),
      centered(240, 340, "Intervalado curto (5 km)"),
      centered(240, 330, "Aquec. 1 km + 10x400 m Z5"),
      centered(240, 320, "(4'15-4'05) c/ [1'00 trote]"),
      centered(240, 310, "≈ 8 km"),
      centered(335, 330, "DESCANSO"),
      centered(430, 340, "Progressivo"),
      centered(430, 330, "Aquec. 1 km + 8 km: 2 km Z2"),
      centered(430, 320, "= 10 km"),
      centered(620, 340, "Longo leve"),
      centered(620, 330, "1 km Z1 + 15 km Z2 (5'30-5'10)"),
      centered(620, 320, "= 16 km"),
      item(28, 551, "Semana 5 — Consolidação + simulado de ritmo", 2),
      ...header(529, 2),
      centered(430, 500, "Simulado de ritmo (10", 2),
      centered(430, 490, "km)", 2),
      centered(430, 480, "Aquec. 1 km + 2x4 km Z4", 2),
      centered(430, 470, "≈ 10 km", 2),
    ];
    const result = parsePdfItems(items, "aluno-2", "2026-11-01");
    expect(result.recognized).toBe(true);
    expect(result.draft.weeks).toBe(5);
    expect(result.draft.workouts).toHaveLength(5);
    expect(result.draft.workouts[0].weekday).toBe("Segunda · 30/11");
    expect(result.draft.workouts[1].distanceKm).toBe(8);
    const simulado = result.draft.workouts[4];
    expect(simulado.week).toBe(5);
    expect(simulado.title).toBe("Simulado de ritmo (10 km)");
    expect(simulado.type).toBe("simulado");
  });

  it("importando no meio do ciclo, treinos que já passaram ficam de fora", () => {
    // Ciclo de dezembro começando 07/12, importado em 16/12: a semana 1
    // inteira e a segunda da semana 2 já passaram; entra só de hoje em diante.
    const week = (n: number, y: number, page = 1): PdfTextItem[] => [
      item(28, y + 30, `Semana ${n} — Teste`, page),
      ...header(y, page),
      centered(145, y - 30, "Intervalado forte", page),
      centered(145, y - 40, "7x1.000 m Z4", page),
      centered(335, y - 30, "Rodagem leve", page),
      centered(335, y - 40, "8 km Z2", page),
      centered(620, y - 30, "Longo progressivo", page),
      centered(620, y - 40, "= 15 km", page),
    ];
    const items: PdfTextItem[] = [
      item(28, 551, "Dezembro / 2026 — Foco em performance"),
      item(33, 487, "Atleta: Aluna Teste"),
      item(183, 487, "Período: 07/12 a 03/01 (4 semanas)"),
      ...week(1, 430),
      ...week(2, 300),
    ];
    const result = parsePdfItems(items, "aluno-1", "2026-12-16");
    expect(result.recognized).toBe(true);
    expect(result.draft.workouts.map((w) => `${w.week}-${w.weekday}`)).toEqual([
      "2-Quarta",
      "2-Sábado",
    ]);
    expect(result.warnings.join(" ")).toContain("4 treino(s) anteriores a hoje ficaram de fora");
  });

  it("sem tabela reconhecida, abre rascunho com o texto inteiro e aviso", () => {
    const items = [
      item(28, 500, "Treinos de dezembro"),
      item(28, 480, "Segunda: 8 km leve"),
      item(28, 460, "Sábado: longo de 15 km"),
    ];
    const result = parsePdfItems(items, "aluno-3", "2026-12-01");
    expect(result.recognized).toBe(false);
    expect(result.warnings.join(" ")).toContain("Não reconheci a tabela");
    expect(result.draft.workouts).toHaveLength(1);
    expect(result.draft.workouts[0].description).toContain("Sábado: longo de 15 km");
    expect(result.rawText).toContain("Segunda: 8 km leve");
  });
});
