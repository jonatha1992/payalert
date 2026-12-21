import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    {
      version: process.env.NEXT_PUBLIC_APP_SEMVER || "dev",
      sha: process.env.NEXT_PUBLIC_APP_VERSION || "dev",
      buildTime: process.env.NEXT_PUBLIC_BUILD_TIME || "",
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
