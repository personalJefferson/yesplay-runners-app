import type { Frequency, Student } from "./domain";

export interface ImportedStudentInput {
  name: string;
  email: string;
  phone: string;
  cpf?: string;
  frequency: Frequency;
  level: Student["level"];
  goal: string;
  zones: Student["zones"];
  targets: Student["targets"];
}

export interface CsvImportResult {
  students: ImportedStudentInput[];
  errors: string[];
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    const next = normalized[index + 1];
    if (quoted) {
      if (char === '"' && next === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === "," || char === ";") {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n") {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function normalizeHeader(header: string): string {
  return header
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function parseStudentsCsv(text: string): CsvImportResult {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return { students: [], errors: ["CSV sem linhas de alunos."] };

  const headers = rows[0].map(normalizeHeader);
  const required = ["nome", "email", "frequencia"];
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length) {
    return { students: [], errors: [`Colunas obrigatórias faltando: ${missing.join(", ")}.`] };
  }

  const students: ImportedStudentInput[] = [];
  const errors: string[] = [];
  const seenEmails = new Set<string>();

  rows.slice(1).forEach((row, rowIndex) => {
    const line = rowIndex + 2;
    const value = (name: string) => row[headers.indexOf(name)]?.trim() || "";
    const name = value("nome");
    const email = value("email").toLowerCase();
    const phone = value("whatsapp").replace(/\D/g, "");
    const frequency = Number(value("frequencia")) as Frequency;
    const levelRaw = value("nivel").toLowerCase();
    const level: Student["level"] = levelRaw.includes("avan")
      ? "avançado"
      : levelRaw.includes("inic")
        ? "iniciante"
        : "intermediário";

    if (!name) errors.push(`Linha ${line}: nome vazio.`);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push(`Linha ${line}: e-mail inválido.`);
    if (seenEmails.has(email)) errors.push(`Linha ${line}: e-mail duplicado (${email}).`);
    seenEmails.add(email);
    if (phone && phone.length < 12) errors.push(`Linha ${line}: WhatsApp deve ter DDI + DDD + número.`);
    if (![3, 4, 5].includes(frequency)) errors.push(`Linha ${line}: frequência deve ser 3, 4 ou 5.`);
    if (!name || !email || (phone && phone.length < 12) || ![3, 4, 5].includes(frequency)) return;

    const zone = (key: string, fallback: string, use: string) => ({ pace: value(key) || fallback, use });
    const targets = [
      ["5 km", value("meta_5km")],
      ["10 km", value("meta_10km")],
      ["21 km", value("meta_21km")],
    ]
      .filter(([, pace]) => pace)
      .map(([distance, pace]) => ({ distance, pace }));

    students.push({
      name,
      email,
      phone,
      cpf: value("cpf").replace(/\D/g, "") || undefined,
      frequency,
      level,
      goal: value("objetivo") || "evoluir na corrida",
      zones: {
        Z1: zone("z1", "6'15–5'35", "Aquecimento e recuperação"),
        Z2: zone("z2", "5'30–5'05", "Base aeróbica"),
        Z3: zone("z3", "5'00–4'40", "Moderado"),
        Z4: zone("z4", "4'34–4'21", "Limiar"),
        Z5: zone("z5", "≤4'20", "Velocidade"),
      },
      targets,
    });
  });

  return { students, errors };
}
