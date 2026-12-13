import { fail, ok } from "@/lib/http";
import { loadProfile, saveProfile } from "@/lib/brain";
import { partialStyle } from "@/lib/edit";
import type { BrandProfile } from "@/lib/brand";

/** "Make this my default": save the editor's caption style (and optional look) to the Brand Brain. */
export async function POST(req: Request, ctx: RouteContext<"/api/clients/[id]/brain/style">) {
  try {
    const { id } = await ctx.params;
    const body = await req.json();
    const s = partialStyle(body.style ?? {});
    const profile = await loadProfile(id);
    const next: BrandProfile = {
      ...profile,
      text_style: {
        ...profile.text_style,
        ...(s.font ? { font: s.font } : {}),
        ...(s.case ? { case: s.case } : {}),
        ...(s.color ? { color: s.color } : {}),
        ...(s.highlight ? { highlight: s.highlight } : {}),
        ...(s.background ? { background: s.background } : {}),
        ...(s.position != null ? { position: s.position } : {}),
        ...(s.animation ? { animation: s.animation } : {}),
      },
    };
    if (typeof body.color_look === "string" && body.color_look) next.editing = { ...next.editing, color_look: body.color_look.slice(0, 60) };
    if (typeof body.transitions === "string" && body.transitions) next.editing = { ...next.editing, transitions: body.transitions.slice(0, 60) };
    await saveProfile(id, next);
    return ok({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
