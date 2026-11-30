import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";

    if (action === "list") {
      if (!/^\d{1,20}$/.test(String(body.pollId || ""))) {
        return NextResponse.json({ success: false, error: "Invalid poll ID." }, { status: 400 });
      }
      return await forwardVotelyPaymentRequest(
        "/api/votely/comments/list",
        { pollId: String(body.pollId) },
        uid,
      );
    }

    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";
    if (!uid || uid.length > 255 || !accessToken || accessToken.length > 4096) {
      return NextResponse.json({ success: false, error: "Please sign in with Pi first." }, { status: 401 });
    }

    if (action === "create") {
      const content = typeof body.content === "string" ? body.content.trim() : "";
      if (!/^\d{1,20}$/.test(String(body.pollId || "")) || !content || content.length > 280) {
        return NextResponse.json({ success: false, error: "Invalid comment." }, { status: 400 });
      }
      return await forwardVotelyPaymentRequest(
        "/api/votely/comments/create",
        { accessToken, pollId: String(body.pollId), content, parentId: body.parentId ?? null },
        uid,
      );
    }

    if (action === "delete") {
      if (!/^\d{1,20}$/.test(String(body.commentId || ""))) {
        return NextResponse.json({ success: false, error: "Invalid comment." }, { status: 400 });
      }
      return await forwardVotelyPaymentRequest(
        "/api/votely/comments/delete",
        { accessToken, commentId: String(body.commentId) },
        uid,
      );
    }

    return NextResponse.json({ success: false, error: "Unsupported comment action." }, { status: 400 });
  } catch {
    return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
  }
}
