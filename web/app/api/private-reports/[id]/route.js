import { NextResponse } from "next/server";
import { deletePrivateReport, readPrivateFile } from "@/lib/privateReports";

// نمایش/دانلود یک فایل گزارش محرمانه: ?file=html (پیش‌فرض، برای iframe)، docx، map. فقط نقش بازرگانی (proxy.js).
export const dynamic = "force-dynamic";

const headers = (extra = {}) => ({ "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", ...extra });

export async function GET(request, { params }) {
  const { id } = await params;
  const kind = request.nextUrl.searchParams.get("file") || "html";
  const f = readPrivateFile(id, kind);
  if (!f) return NextResponse.json({ error: "پیدا نشد." }, { status: 404 });
  const download = request.nextUrl.searchParams.get("download") === "1" || kind === "docx";
  return new NextResponse(f.buffer, {
    headers: headers({
      "Content-Type": f.contentType,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${f.filename}"`,
    }),
  });
}

export async function DELETE(_request, { params }) {
  const { id } = await params;
  const ok = deletePrivateReport(id);
  return NextResponse.json(ok ? { ok: true } : { error: "پیدا نشد." }, { status: ok ? 200 : 404, headers: headers() });
}
