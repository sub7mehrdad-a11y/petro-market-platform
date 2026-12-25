import { getCompanies } from "@/lib/data";
import { companyCountries, searchCompanies } from "@/lib/companySearch";
import CompaniesClient from "./CompaniesClient";

export default function CompaniesPage() {
  const companies = getCompanies();
  // فقط صفحه‌ی اول همراه HTML می‌آید؛ بقیه از /api/companies
  return <CompaniesClient initial={searchCompanies({}, companies)} countries={companyCountries(companies)} />;
}
