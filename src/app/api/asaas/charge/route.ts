import { NextResponse } from "next/server";
import { MONTHLY_FEE } from "@/lib/domain";
import { getSupabaseAdminClient } from "@/lib/supabase";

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
  if (!process.env.ASAAS_API_KEY) {
    return NextResponse.json(
      { configured: false, message: "Configure ASAAS_API_KEY para criar cobranças reais. Nenhuma cobrança foi criada." },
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
    const admin = getSupabaseAdminClient();
    if (admin && body.studentId) {
      const { data: studentRow } = await admin.from("students").select("monthly_fee").eq("id", body.studentId).maybeSingle();
      if (studentRow && Number(studentRow.monthly_fee) > 0) amount = Number(studentRow.monthly_fee);
    }

    const now = new Date();
    const dueDate = body.dueDate || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-10`;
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
