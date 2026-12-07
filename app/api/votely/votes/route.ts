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
    const boostAmount = body.boostAmount ?? 0;
    const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";

    if (
      !uid || uid.length > 255 || !accessToken || accessToken.length > 4096 ||
      !/^\d{1,20}$/.test(pollId) || !optionId || optionId.length > 100 ||
      !Number.isSafeInteger(boostAmount) || boostAmount < 0 || boostAmount > 1000000000 ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid vote request or Pi session." },
        { status: 400 },
      );
    }

    return await forwardVotelyPaymentRequest(
      "/api/votely/votes",
      { accessToken, pollId, optionId, boostAmount, idempotencyKey },
      uid,
    );
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request." },
      { status: 400 },
    );
  }
}
