import { stravaStatusForStudent } from "@/lib/stravaServer";
import { handleUnlink } from "@/lib/unlinkRoute";

export const dynamic = "force-dynamic";

/** Desvincula corrida extra/prova do Strava de treino de outro dia. */
export async function POST(request: Request) {
  return handleUnlink(request, "strava", stravaStatusForStudent);
}
