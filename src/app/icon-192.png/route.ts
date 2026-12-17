import { ICON_192_BASE64, iconResponse } from "@/lib/appIcons";

export function GET() {
  return iconResponse(ICON_192_BASE64);
}
