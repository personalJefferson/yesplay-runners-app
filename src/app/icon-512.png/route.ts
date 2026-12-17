import { ICON_512_BASE64, iconResponse } from "@/lib/appIcons";

export function GET() {
  return iconResponse(ICON_512_BASE64);
}
