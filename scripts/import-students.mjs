import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { loadLocalEnv, requireEnv } from "./env.mjs";

loadLocalEnv();
requireEnv(["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "COACH_EMAIL"]);

const file = process.argv[2];
if (!file) {
  console.error("Uso: npm run import:students -- caminho/alunos.csv");
  console.error("Modelo: public/modelo-importacao-alunos.csv");
  process.exit(1);
}

function parseRows(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i], next = normalized[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === "," || char === ";") { row.push(cell.trim()); cell = ""; }
    else if (char === "\n") { row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

const rows = parseRows(readFileSync(file, "utf8"));
const headers = rows[0].map((header) => header.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_"));
const value = (row, name) => row[headers.indexOf(name)]?.trim() || "";
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: coach, error: coachError } = await supabase
  .from("profiles")
  .select("id")
  .eq("email", process.env.COACH_EMAIL.toLowerCase())
  .eq("role", "coach")
  .single();
if (coachError) throw new Error(`Treinador não encontrado. Rode npm run seed antes. ${coachError.message}`);

let imported = 0;
for (const row of rows.slice(1)) {
  const email = value(row, "email").toLowerCase();
  const frequency = Number(value(row, "frequencia"));
  if (!value(row, "nome") || !email || ![3, 4, 5].includes(frequency)) {
    console.warn(`Linha ignorada: ${row.join(",")}`);
    continue;
  }
  const zones = {
    Z1: { pace: value(row, "z1") || "6'15–5'35", use: "Aquecimento e recuperação" },
    Z2: { pace: value(row, "z2") || "5'30–5'05", use: "Base aeróbica" },
    Z3: { pace: value(row, "z3") || "5'00–4'40", use: "Moderado" },
    Z4: { pace: value(row, "z4") || "4'34–4'21", use: "Limiar" },
    Z5: { pace: value(row, "z5") || "≤4'20", use: "Velocidade" },
  };
  const targets = [["5 km", value(row, "meta_5km")], ["10 km", value(row, "meta_10km")], ["21 km", value(row, "meta_21km")]]
    .filter(([, pace]) => pace)
    .map(([distance, pace]) => ({ distance, pace }));

  const { data: student, error } = await supabase.from("students").upsert({
    coach_id: coach.id,
    full_name: value(row, "nome"),
    email,
    phone: value(row, "whatsapp").replace(/\D/g, ""),
    cpf: value(row, "cpf").replace(/\D/g, "") || null,
    frequency,
    level: value(row, "nivel") || "intermediário",
    goal: value(row, "objetivo") || "evoluir na corrida",
    zones,
    targets,
    active: true,
  }, { onConflict: "coach_id,email" }).select("id").single();
  if (error) throw error;

  const code = randomBytes(9).toString("base64url");
  const { error: inviteError } = await supabase.from("student_invites").insert({
    coach_id: coach.id,
    student_id: student.id,
    email,
    code,
  });
  if (inviteError) throw inviteError;

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
  console.log(`${value(row, "nome")} <${email}> convite: ${appUrl}/?convite=${code}`);
  imported += 1;
}
console.log(`\n${imported} aluno(s) importado(s). Envie cada link de convite somente ao aluno correspondente.`);
