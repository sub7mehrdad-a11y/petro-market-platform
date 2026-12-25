import { NextResponse } from "next/server";
import { searchCompanies } from "@/lib/companySearch";

export async function GET(request) {
  const sp = new URL(request.url).searchParams;
  return NextResponse.json(
    searchCompanies({ query: (sp.get("q") || "").slice(0, 200), country: sp.get("country") || "", page: sp.get("page") })
  );
}
