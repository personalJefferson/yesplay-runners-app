import { polarStatusForStudent } from "@/lib/polarServer";
import { handleUnlink } from "@/lib/unlinkRoute";

export const dynamic = "force-dynamic";

/** Desvincula corrida extra/prova do Polar de treino de outro dia. */
export async function POST(request: Request) {
  return handleUnlink(request, "polar", polarStatusForStudent);
}
