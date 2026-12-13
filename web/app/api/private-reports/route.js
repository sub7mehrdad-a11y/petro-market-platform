import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";
import { MAX_FILE_BYTES, listPrivateReports, privateStorageProblem, savePrivateReport } from "@/lib/privateReports";

// فهرست و بارگذاری «گزارش‌های محرمانه» — فقط نقش بازرگانی (proxy.js روی /api/private-reports).
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET() {
  return NextResponse.json(listPrivateReports(), { headers: noStore });
}

export async function POST(request) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "درخواست نامعتبر است (فایل ارسال نشد)." }, { status: 400 });
  }
  const read = async (name, re, hint) => {
    const f = form.get(name);
    if (!f || typeof f === "string" || !f.size) return null;
    if (!re.test(f.name || "")) throw new Error(`فایل «${name}» باید ${hint} باشد.`);
    if (f.size > MAX_FILE_BYTES) throw new Error(`حجم فایل «${name}» بیش از ${Math.round(MAX_FILE_BYTES / 1048576)} مگابایت است.`);
    return Buffer.from(await f.arrayBuffer());
  };
  try {
    const html = await read("html", /\.html?$/i, ".html");
    if (!html) return NextResponse.json({ error: "فایل HTML گزارش انتخاب نشده." }, { status: 400 });
    const files = { html };
    const docx = await read("docx", /\.docx$/i, ".docx");
    const map = await read("map", /\.html?$/i, ".html");
    if (docx) files.docx = docx;
    if (map) files.map = map;
    const problem = privateStorageProblem();
    if (problem) return NextResponse.json({ error: problem }, { status: 500 });
    const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    const rec = savePrivateReport({ title: form.get("title"), subtitle: form.get("subtitle"), files, uploadedBy: session?.username });
    return NextResponse.json({ ok: true, report: rec }, { headers: noStore });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
