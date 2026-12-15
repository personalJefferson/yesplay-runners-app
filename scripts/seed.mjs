import { createClient } from "@supabase/supabase-js";
import { loadLocalEnv, requireEnv } from "./env.mjs";

loadLocalEnv();
requireEnv([
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "COACH_NAME",
  "COACH_EMAIL",
  "COACH_PASSWORD",
]);

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const email = process.env.COACH_EMAIL.toLowerCase();
const { data: users, error: listError } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listError) throw listError;

let coach = users.users.find((user) => user.email?.toLowerCase() === email);
if (!coach) {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password: process.env.COACH_PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: process.env.COACH_NAME, role: "coach" },
  });
  if (error) throw error;
  coach = data.user;
  console.log("Usuário do treinador criado no Supabase Auth.");
} else {
  console.log("Usuário do treinador já existia; senha não foi alterada.");
}

const { error: profileError } = await supabase.from("profiles").upsert({
  id: coach.id,
  role: "coach",
  full_name: process.env.COACH_NAME,
  email,
  access_status: "active",
});
if (profileError) throw profileError;

console.log(`Treinador pronto: ${process.env.COACH_NAME} <${email}>`);
console.log("Próximo passo: importar os alunos com npm run import:students -- caminho/alunos.csv");
