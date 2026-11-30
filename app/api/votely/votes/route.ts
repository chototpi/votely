import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";
    const pollId = String(body.pollId ?? "");
    const optionId = typeof body.optionId === "string" ? body.optionId.trim() : "";

    if (
      !uid || uid.length > 255 || !accessToken || accessToken.length > 4096 ||
      !/^\d{1,20}$/.test(pollId) || !optionId || optionId.length > 100
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid vote request or Pi session." },
        { status: 400 },
      );
    }

    return await forwardVotelyPaymentRequest(
      "/api/votely/votes",
      { accessToken, pollId, optionId },
      uid,
    );
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request." },
      { status: 400 },
    );
  }
}
