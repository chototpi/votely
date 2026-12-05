import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";
    const boostAmount = body.boostAmount;
    if (
      !uid || uid.length > 255 ||
      !accessToken || accessToken.length > 4096 ||
      !Array.isArray(body.options) ||
      !Number.isSafeInteger(boostAmount) || boostAmount < 0 || boostAmount > 10
    ) {
      return NextResponse.json({ success: false, error: "Invalid poll request or Pi session." }, { status: 400 });
    }
    const payload = {
      accessToken,
      idempotencyKey: body.idempotencyKey,
      title: body.title,
      description: body.description,
      category: body.category,
      coverImage: body.coverImage ?? null,
      youtubeUrl: body.youtubeUrl ?? null,
      options: body.options,
      endsAt: body.endsAt,
      boostAmount,
    };
    return await forwardVotelyPaymentRequest("/api/votely/polls", payload, uid);
  } catch {
    return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
  }
}
