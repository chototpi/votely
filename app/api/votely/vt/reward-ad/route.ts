import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";
    const adId = typeof body.adId === "string" ? body.adId.trim() : "";

    if (!uid || uid.length > 128 || !accessToken || accessToken.length > 4096 || !adId || adId.length > 191) {
      return NextResponse.json(
        { success: false, error: "Invalid rewarded ad request." },
        { status: 400 },
      );
    }

    return forwardVotelyPaymentRequest(
      "/api/votely/vt/reward-ad",
      { accessToken, adId },
      uid,
    );
  } catch (error) {
    console.error("[Votely Ads] Invalid reward request:", error);
    return NextResponse.json(
      { success: false, error: "Unable to verify the rewarded ad." },
      { status: 400 },
    );
  }
}
