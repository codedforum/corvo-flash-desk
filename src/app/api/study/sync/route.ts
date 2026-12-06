import { NextRequest, NextResponse } from "next/server";
import {
  StudySnapshotSchema,
  verifyStudySyncToken,
  writeStudySnapshotAtomic,
} from "@/lib/study-sync";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const token = request.headers.get("x-study-sync-token");
  if (!verifyStudySyncToken(token)) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Missing or invalid sync token" },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const parsed = StudySnapshotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "VALIDATION_ERROR",
          message: "Invalid study snapshot payload",
          issues: parsed.error.issues.slice(0, 6),
        },
        { status: 400 }
      );
    }

    const summary = writeStudySnapshotAtomic(parsed.data);
    return NextResponse.json({ ok: true, ...summary }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to sync study snapshot";
    return NextResponse.json({ error: "SYNC_ERROR", message }, { status: 500 });
  }
}
