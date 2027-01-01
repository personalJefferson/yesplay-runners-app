import { NextResponse } from "next/server";
import { MONTHLY_FEE } from "@/lib/domain";
import {
  billingStartLabel,
  isBillingActive,
  loadBillingSettings,
  studentBillingCycleState,
} from "@/lib/billing";
import { todayInSaoPaulo } from "@/lib/studentWeek";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { requireAppRole } from "@/lib/apiAuth";

export const runtime = "nodejs";

interface ChargeBody {
  studentId?: string;
  customerId?: string;
  name?: string;
  email?: string;
  phone?: string;
  cpf?: string;
  dueDate?: string;
  amount?: number;
}

async function asaas(path: string, init: RequestInit) {
  const base = (process.env.ASAAS_BASE_URL || "https://api-sandbox.asaas.com").replace(/\/$/, "");
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      access_token: process.env.ASAAS_API_KEY as string,
      ...(init.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.errors?.[0]?.description || `Asaas respondeu ${response.status}`);
  return data;
}

/** Cria uma cobrança Pix nova do mês. Não usa Pix Automático. */
export async function POST(request: Request) {
  const auth = await requireAppRole(request, ["coach", "student"]);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  if (!process.env.ASAAS_API_KEY) {
    return NextResponse.json(
      { configured: false, message: "Cobrança automática não configurada; use o Pix direto do treinador." },
      { status: 501 },
    );
  }

  try {
    const body = (await request.json()) as ChargeBody;
    let customerId = body.customerId;
    if (!customerId) {
      if (!body.name || !body.cpf) {
        return NextResponse.json({ message: "Informe customerId ou nome + CPF do aluno." }, { status: 400 });
      }
      const customer = await asaas("/v3/customers", {
        method: "POST",
        body: JSON.stringify({
          name: body.name,
          cpfCnpj: body.cpf.replace(/\D/g, ""),
          email: body.email,
          mobilePhone: body.phone?.replace(/\D/g, ""),
          externalReference: body.studentId,
        }),
      });
      customerId = customer.id;
    }

    // Valor do aluno manda (students.monthly_fee); body/env/padrão são fallback.
    let amount = body.amount || Number(process.env.MONTHLY_FEE_BRL || MONTHLY_FEE);
    let studentDueDay: number | null = null;
    const admin = getSupabaseAdminClient();
    if (admin && body.studentId) {
      let studentResult = await admin.from("students").select("monthly_fee, billing_due_day").eq("id", body.studentId).maybeSingle();
      if (studentResult.error) {
        studentResult = (await admin.from("students").select("monthly_fee").eq("id", body.studentId).maybeSingle()) as typeof studentResult;
      }
      const studentRow = studentResult.data as { monthly_fee?: number | string | null; billing_due_day?: number | null } | null;
      if (studentRow && Number(studentRow.monthly_fee) > 0) amount = Number(studentRow.monthly_fee);
      studentDueDay = studentRow?.billing_due_day ?? null;
    }

    // Cobrança só a partir da data configurada (padrão: janeiro de 2027) e
    // com vencimento no dia configurado (padrão: dia 10), salvo dueDate
    // explícito de quem chamou.
    const { settings: billing } = await loadBillingSettings(admin);
    const todayISO = todayInSaoPaulo();
    if (!isBillingActive(billing, todayISO)) {
      return NextResponse.json(
        {
          configured: true,
          billingActive: false,
          message: `A mensalidade começa em ${billingStartLabel(billing)}. Ainda não há cobrança para gerar.`,
        },
        { status: 409 },
      );
    }
    const dueDate = body.dueDate || studentBillingCycleState(billing, studentDueDay, todayISO, false).dueDate;
    const payment = await asaas("/v3/payments", {
      method: "POST",
      body: JSON.stringify({
        customer: customerId,
        billingType: "PIX",
        value: amount,
        dueDate,
        description: "Mensalidade YesPlay Runners",
        externalReference: body.studentId,
      }),
    });
    const pix = await asaas(`/v3/payments/${payment.id}/pixQrCode`, { method: "GET" });

    const supabase = admin;
    if (supabase && body.studentId) {
      await supabase.from("payments").upsert(
        {
          student_id: body.studentId,
          reference_month: `${dueDate.slice(0, 7)}-01`,
          amount_brl: payment.value,
          due_date: dueDate,
          status: "pending",
          asaas_payment_id: payment.id,
          pix_copy_paste: pix.payload,
          pix_qr_code: pix.encodedImage,
        },
        { onConflict: "student_id,reference_month" },
      );
      if (customerId) await supabase.from("students").update({ asaas_customer_id: customerId }).eq("id", body.studentId);
    }

    return NextResponse.json({
      configured: true,
      paymentId: payment.id,
      customerId,
      dueDate,
      amount: payment.value,
      pixCopyPaste: pix.payload,
      pixQrCodeBase64: pix.encodedImage,
    });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Erro ao criar cobrança Pix." },
      { status: 502 },
    );
  }
}
