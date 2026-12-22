import { POST as createApplicationDraft } from "./draft/route.js";

export const runtime = "nodejs";

export async function POST(request) {
  return createApplicationDraft(request);
}
