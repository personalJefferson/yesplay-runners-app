import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import { dispatchPushEvent, type PushDispatchEvent } from "@/lib/pushServer";

export const dynamic = "force-dynamic";

/**
 * Dispara o aviso push de um evento que acabou de acontecer
 * (feedback, recado, treino atualizado, já paguei, novo aluno).
 * O servidor confere o evento no banco antes de enviar: quem chama
 * só diz o tipo e o id, nunca o destinatário nem o texto do aviso.
 * Falha aqui nunca desfaz o evento já salvo no app.
 */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as Partial<PushDispatchEvent>;
  if (!body.type) {
    return NextResponse.json({ message: "Tipo de aviso não informado." }, { status: 400 });
  }
  const outcome = await dispatchPushEvent(auth.actor, { type: body.type, id: body.id });
  return NextResponse.json(
    {
      configured: outcome.configured,
      sent: outcome.sent,
      recipients: outcome.recipients,
      skipped: outcome.skipped,
      message: outcome.message,
    },
    { status: outcome.status },
  );
}
