import { fail, ok } from "@/lib/http";
import { interviewTurn } from "@/lib/brain";

export const maxDuration = 120;

export async function POST(req: Request, ctx: RouteContext<"/api/clients/[id]/brain/message">) {
  try {
    const { id } = await ctx.params;
    const { text, source_ids } = await req.json().catch(() => ({}));
    const ids = Array.isArray(source_ids) ? source_ids.map(String).slice(0, 20) : [];
    return ok(await interviewTurn(id, String(text ?? "").slice(0, 8000), ids));
  } catch (e) {
    return fail(e);
  }
}
