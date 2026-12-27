import { proxyStatusRequest } from "@/lib/status-proxy";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ slug: string }>;
};

export async function GET(
  request: Request,
  { params }: RouteContext,
): Promise<Response> {
  const { slug } = await params;
  if (slug !== "core-api") {
    return Response.json(
      {
        error: {
          type: "public_service_not_found",
          message: "Public service not found.",
        },
      },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const period = new URL(request.url).searchParams.get("period") ?? "30d";
  if (!["7d", "30d", "90d"].includes(period)) {
    return Response.json(
      {
        error: {
          type: "invalid_period",
          message: "Choose an uptime period of 7d, 30d, or 90d.",
        },
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  return proxyStatusRequest(
    `/api/v1/status/services/${slug}/uptime`,
    period,
  );
}
