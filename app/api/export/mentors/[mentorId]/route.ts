import { databaseError } from "@/lib/api-errors";
import { getMentorExport } from "@/lib/export-data";

type RouteContext = {
  params: Promise<{ mentorId: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { mentorId } = await context.params;
    const data = await getMentorExport(mentorId);
    if (!data) {
      return Response.json({ error: "mentor_not_found" }, { status: 404 });
    }
    const safeName = data.mentor.name
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}_-]+/gu, "-");
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="mentor-${safeName}.json"`,
      },
    });
  } catch (error) {
    return databaseError(error);
  }
}
