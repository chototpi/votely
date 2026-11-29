import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";

    if (!uid || uid.length > 128 || !accessToken || accessToken.length > 4096) {
      return NextResponse.json(
        { success: false, error: "Invalid wallet request." },
        { status: 400 },
      );
    }

    return forwardVotelyPaymentRequest(
      "/api/votely/vt/wallet",
      { accessToken },
      uid,
    );
  } catch (error) {
    console.error("[Votely Wallet] Invalid request:", error);
    return NextResponse.json(
      { success: false, error: "Unable to load your Votely wallet." },
      { status: 400 },
    );
  }
}
