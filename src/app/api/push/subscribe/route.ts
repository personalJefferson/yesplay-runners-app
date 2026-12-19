import { NextResponse } from "next/server";
import { getAppActor } from "@/lib/apiAuth";
import {
  deletePushSubscription,
  savePushSubscription,
  type IncomingSubscription,
} from "@/lib/pushServer";

export const dynamic = "force-dynamic";

/** Cadastra a assinatura push deste aparelho para quem está logado. */
export async function POST(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as {
    subscription?: IncomingSubscription;
  };
  const outcome = await savePushSubscription(
    auth.actor,
    body.subscription || {},
    request.headers.get("user-agent"),
  );
  return NextResponse.json(
    { configured: outcome.configured, message: outcome.message },
    { status: outcome.status },
  );
}

/** Desativa as notificações neste aparelho (só a própria assinatura). */
export async function DELETE(request: Request) {
  const auth = await getAppActor(request);
  if (!auth.ok) return NextResponse.json({ message: auth.message }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as { endpoint?: string };
  if (!body.endpoint) {
    return NextResponse.json({ message: "Assinatura não informada." }, { status: 400 });
  }
  const outcome = await deletePushSubscription(auth.actor, body.endpoint);
  return NextResponse.json(
    { configured: outcome.configured, message: outcome.message },
    { status: outcome.status },
  );
}
