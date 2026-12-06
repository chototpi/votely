import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";
    const pollId = typeof body.pollId === "string" ? body.pollId : String(body.pollId ?? "");
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const boostAmount = body.boostAmount;
    const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";

    if (
      !uid || uid.length > 255 || !accessToken || accessToken.length > 4096 ||
      !/^\d{1,20}$/.test(pollId) || !text || text.length > 60 ||
      !Number.isSafeInteger(boostAmount) || boostAmount < 1 || boostAmount > Number.MAX_SAFE_INTEGER ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)
    ) {
      return NextResponse.json({ success: false, error: "Enter an option and a whole-number VT contribution of at least 1." }, { status: 400 });
    }

    return await forwardVotelyPaymentRequest(
      "/api/votely/polls/options/add",
      { accessToken, pollId, text, boostAmount, idempotencyKey },
      uid,
    );
  } catch {
    return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
  }
}
