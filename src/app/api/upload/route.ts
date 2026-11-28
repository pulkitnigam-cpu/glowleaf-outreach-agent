import { NextResponse } from "next/server";
import { processUpload } from "@/lib/campaign";
import { MAX_BYTES } from "@/lib/excel";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ ok: false, errors: ["File: no file was attached"] }, { status: 400 });
  if (file.size > MAX_BYTES * 2) return NextResponse.json({ ok: false, errors: ["File: over the 5 MB limit"] }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await processUpload(file.name, bytes);
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
