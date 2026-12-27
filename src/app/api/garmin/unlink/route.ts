import { garminStatusForStudent } from "@/lib/garminServer";
import { handleUnlink } from "@/lib/unlinkRoute";

export const dynamic = "force-dynamic";

/** Desvincula corrida extra/prova do Garmin de treino de outro dia. */
export async function POST(request: Request) {
  return handleUnlink(request, "garmin", garminStatusForStudent);
}
