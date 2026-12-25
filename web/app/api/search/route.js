import { NextResponse } from "next/server";
import { getSearchIndex, searchIndex, searchSnippet } from "@/lib/searchIndex";

// جست‌وجوی فوری «مغز پلتفرم»: روی متن کامل، بدون مدل هوش مصنوعی.
export async function GET(request) {
  const q = (new URL(request.url).searchParams.get("q") || "").slice(0, 300);
  const results = searchIndex(getSearchIndex(), q, 30).map((it) => ({
    id: it.id, type: it.type, typeLabel: it.typeLabel, title: it.title, subtitle: it.subtitle, url: it.url,
    snippet: searchSnippet(it.body, q),
  }));
  return NextResponse.json({ results });
}
