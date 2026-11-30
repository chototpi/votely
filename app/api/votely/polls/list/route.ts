import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";

    if (uid.length > 255 || accessToken.length > 4096 || (accessToken && !uid)) {
      return NextResponse.json(
        { success: false, error: "Invalid Pi session." },
        { status: 400 },
      );
    }

    const limit = Number.isInteger(body.limit) ? Math.min(100, Math.max(1, body.limit)) : 50;
    const offset = Number.isInteger(body.offset) ? Math.max(0, body.offset) : 0;

    return await forwardVotelyPaymentRequest(
      "/api/votely/polls/list",
      { accessToken, limit, offset },
      uid,
    );
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request." },
      { status: 400 },
    );
  }
}
