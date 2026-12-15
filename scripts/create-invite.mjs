import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { loadLocalEnv, requireEnv } from "./env.mjs";

loadLocalEnv();
requireEnv(["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);

const email = process.argv[2]?.toLowerCase();
if (!email) {
  console.error("Uso: npm run invite:create -- aluno@email.com");
  process.exit(1);
}

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data: student, error } = await supabase
  .from("students")
  .select("id, coach_id, full_name")
  .eq("email", email)
  .single();
if (error) throw new Error(`Aluno não encontrado: ${error.message}`);

const code = randomBytes(9).toString("base64url");
const { error: inviteError } = await supabase.from("student_invites").insert({
  coach_id: student.coach_id,
  student_id: student.id,
  email,
  code,
});
if (inviteError) throw inviteError;

const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
console.log(`Convite de ${student.full_name}: ${appUrl}/?convite=${code}`);
