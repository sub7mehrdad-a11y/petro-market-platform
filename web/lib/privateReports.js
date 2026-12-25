import fs from "fs";
import path from "path";
import { scanReportHtml } from "./brain2/domain/baking-soda/alerts";

// آرشیو «گزارش‌های محرمانه»: گزارش‌هایی که اعداد فروش، قیمت‌های واقعی فروش، هزینه‌ی تمام‌شده یا نام مشتری دارند.
//
// ⚠ مخزن گیت عمومی است. این گزارش‌ها هیچ‌وقت داخل مخزن (reports/، web/public/، data/) نمی‌روند؛ فقط روی دیسک سرور
// (مثل داده‌ی فروش): PRIVATE_REPORTS_DIR، یا زیرپوشه‌ی private-reports داخل OUTREACH_STATE_DIR (همان /app/persist لیارا).
// روی لپ‌تاپ در .local-state/ (در .gitignore). دسترسی فقط نقش «بازرگانی» است (proxy.js).
//
// ساختار: <dir>/index.json (فهرست) و <dir>/<id>/{report.html, report.docx?, map.html?}.

const REPO_ROOT = path.join(process.cwd(), "..");
export const ID_RE = /^pr-[a-z0-9]{6,24}$/;
export const MAX_FILE_BYTES = 12 * 1024 * 1024;

const KINDS = {
  html: { file: "report.html", type: "text/html; charset=utf-8", label: "گزارش (HTML)" },
  docx: { file: "report.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", label: "فایل Word" },
  map: { file: "map.html", type: "text/html; charset=utf-8", label: "نقشه‌ی تعاملی" },
};

export function getPrivateDir() {
  if (process.env.PRIVATE_REPORTS_DIR) return process.env.PRIVATE_REPORTS_DIR;
  if (process.env.OUTREACH_STATE_DIR) return path.join(process.env.OUTREACH_STATE_DIR, "private-reports");
  return path.join(REPO_ROOT, ".local-state", "private-reports");
}

/** روی سرور بدون دیسک دائمی ذخیره ممنوع است (با دیپلوی بعدی پاک می‌شود). null = آماده. */
export function privateStorageProblem() {
  if (process.env.NODE_ENV === "production" && !process.env.PRIVATE_REPORTS_DIR && !process.env.OUTREACH_STATE_DIR) {
    return "ذخیره‌ی گزارش محرمانه روی سرور نیاز به دیسک دائمی دارد: PRIVATE_REPORTS_DIR (یا OUTREACH_STATE_DIR) تنظیم نشده است.";
  }
  try {
    const dir = getPrivateDir();
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return null;
  } catch (err) {
    return `پوشه‌ی گزارش‌های محرمانه قابل‌نوشتن نیست: ${err.message}`;
  }
}

const indexFile = () => path.join(getPrivateDir(), "index.json");

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

export function listPrivateReports() {
  try {
    const parsed = JSON.parse(fs.readFileSync(indexFile(), "utf-8"));
    return Array.isArray(parsed.reports) ? [...parsed.reports].sort((a, b) => (a.uploaded_at < b.uploaded_at ? 1 : -1)) : [];
  } catch {
    return [];
  }
}

const newId = () => `pr-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * @param files { html: Buffer (لازم), docx?: Buffer, map?: Buffer }
 * @returns رکورد فهرست
 */
export function savePrivateReport({ title, subtitle, files, uploadedBy }) {
  const problem = privateStorageProblem();
  if (problem) throw new Error(problem);
  if (!title || !String(title).trim()) throw new Error("عنوان لازم است.");
  if (!files?.html?.length) throw new Error("فایل HTML گزارش لازم است.");
  for (const [k, buf] of Object.entries(files)) {
    if (!KINDS[k]) throw new Error(`نوع فایل نامعتبر: ${k}`);
    if (buf && buf.length > MAX_FILE_BYTES) throw new Error(`فایل ${KINDS[k].label} بزرگ‌تر از ${Math.round(MAX_FILE_BYTES / 1048576)} مگابایت است.`);
  }
  // مقایسه با داده‌ی پلتفرم فقط با کد و روی همین سرور؛ نتیجه کنار فهرست همین گزارش محرمانه می‌ماند و وارد حافظه‌ی مغز نمی‌شود.
  let check = null;
  try {
    const r = scanReportHtml(files.html.toString("utf-8"), { title: `${title} ${subtitle || ""}` });
    check = { figures: r.figures, conflicts: r.conflicts.slice(0, 20) };
  } catch (err) {
    console.warn(`[private-reports] مقایسه با داده‌ی پلتفرم انجام نشد: ${String(err?.message || err).slice(0, 120)}`);
  }
  const id = newId();
  const dir = path.join(getPrivateDir(), id);
  fs.mkdirSync(dir, { recursive: true });
  const sizes = {};
  for (const [k, buf] of Object.entries(files)) {
    if (!buf?.length) continue;
    writeAtomic(path.join(dir, KINDS[k].file), buf);
    sizes[k] = buf.length;
  }
  const rec = {
    id,
    title: String(title).trim().slice(0, 300),
    subtitle: String(subtitle || "").trim().slice(0, 400) || null,
    classification: "محرمانه",
    uploaded_at: new Date().toISOString(),
    uploaded_by: uploadedBy || null,
    files: sizes,
    check,
  };
  writeAtomic(indexFile(), JSON.stringify({ reports: [...listPrivateReports(), rec] }, null, 1));
  return rec;
}

/** @returns {{buffer, contentType, filename}|null} */
export function readPrivateFile(id, kind) {
  if (!ID_RE.test(String(id)) || !KINDS[kind]) return null;
  const rec = listPrivateReports().find((r) => r.id === id);
  if (!rec || !rec.files?.[kind]) return null;
  try {
    const buffer = fs.readFileSync(path.join(getPrivateDir(), id, KINDS[kind].file));
    const ext = kind === "docx" ? "docx" : "html";
    return { buffer, contentType: KINDS[kind].type, filename: `${kind === "map" ? "map" : "report"}-${id}.${ext}` };
  } catch {
    return null;
  }
}

export function deletePrivateReport(id) {
  if (!ID_RE.test(String(id))) return false;
  const reports = listPrivateReports();
  if (!reports.some((r) => r.id === id)) return false;
  fs.rmSync(path.join(getPrivateDir(), id), { recursive: true, force: true });
  writeAtomic(indexFile(), JSON.stringify({ reports: reports.filter((r) => r.id !== id) }, null, 1));
  return true;
}
