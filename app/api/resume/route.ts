import { auth } from "@clerk/nextjs/server";
import { env } from "cloudflare:workers";
import { getResume } from "@/lib/resume";
import { resumePdf } from "@/lib/resume-pdf";

/** Download your resume as a formatted PDF, generated from your current details. */
export async function GET() {
  const { userId } = await auth();
  if (!userId) return new Response("Unauthorized", { status: 401 });
  // PDF generation is CPU-heavy: same per-member cap as writes
  if (!(await env.WRITE_LIMIT.limit({ key: userId })).success)
    return new Response("Too many requests", { status: 429 });
  const r = await getResume(userId);
  if (!r) return new Response("Not found", { status: 404 });
  const file = `${r.name.replace(/[^\w -]/g, "").trim() || "Resume"} - Resume.pdf`;
  return new Response((await resumePdf(r)) as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
