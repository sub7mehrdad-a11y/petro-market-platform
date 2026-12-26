import { NextResponse } from "next/server";
import { getSearchIndex, relevantPassage, retrieve } from "@/lib/searchIndex";
import { askBrain, getBrainScores, resolveBrainKey } from "@/lib/brain";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";
import { salesBrainContext } from "@/lib/salesBrainContext";
import { generateGroqContent, resolveGroqApiKey } from "@/lib/groqFetch";
import { locationErrorFa } from "@/lib/aiRelay";
// موتور پشتیبان: اگر سهمیه‌ی روزانه‌ی Groq تمام شود، «پاسخ هوشمند» خاموش نمی‌شود.
import { generateContent as generateGeminiContent, resolveApiKey as resolveGeminiApiKey } from "@/lib/geminiFetch";

// «پاسخ هوشمند» عمداً از Groq استفاده می‌کنه، نه Gemini — چون Groq یک شرکت
// کاملاً جداست و سهمیه‌ی مستقل داره؛ این‌طوری مصرف انسانی این بخش هیچ‌وقت
// سهمیه‌ی روزانه‌ی Gemini (که ایجنت‌های خودکار قیمت/خبر/رصد باهاش کار می‌کنن)
// رو نمی‌خوابونه. تصمیم ۲۰۲۶-۰۸-۲۱.

const SYSTEM_PROMPT = `
تو دستیار پژوهشی بخش تحقیق و توسعه‌ی بازرگانی شرکت سپهران شیمی هستی (تولیدکننده‌ی
ایرانی جوش شیرین، برند «جوش شیرین پارس»، قیمت پایه‌ی مرجع FOB حدود ۲۵۰ دلار بر تن،
رقبای تحت رصد: ترکیه، چین و روسیه).

اصطلاح فنی: «40-foot container» یعنی «کانتینر ۴۰ فوتی» (فوت واحد طول است)، نه «۴۰ قدمی».

به تو چند «قطعه» از محتوای پلتفرم داخلی شرکت داده می‌شه (گزارش‌های بازار، بانک شرکت‌ها،
نمایشگاه‌ها، اخبار تحلیلی، تحلیل رقبا، قیمت‌ها). به سؤال کاربر فقط و فقط بر اساس همین
قطعه‌ها جواب بده.

قوانین اجباری:
1. فقط از اطلاعات داخل قطعه‌ها استفاده کن. از دانش عمومی خودت چیزی اضافه نکن.
2. اگر جواب سؤال در قطعه‌ها نبود، صادقانه بگو «این اطلاعات در پلتفرم موجود نیست» و
   اگر می‌دانی کجا باید دنبالش گشت، همان را پیشنهاد بده. چیزی از خودت نساز.
3. عددها را دقیقاً همان‌طور که در قطعه‌ها آمده نقل کن؛ عدد را گرد یا تغییر نده.
4. هر ادعا را به شماره‌ی قطعه‌ی منبعش ارجاع بده، به شکل [۱] یا [۲].
5. اگر «عملکرد فروش خودمان» داده شده، پیش از هر توصیه آن را با قطعه‌ها تطبیق بده و وضع فعلی شرکت را صریح بگو؛ اگر داده نشده، بنویس «داده‌ی فروش شرکت در این پاسخ در دسترس نبود».
5. جواب را فارسی، کوتاه و ساختاریافته بنویس (حداکثر ۲۵۰ کلمه). اگر چند مورد هست،
   فهرست کن.
6. تمایز FOB / CIF / قیمت داخلی را همیشه حفظ کن و این‌ها را با هم مقایسه نکن مگر
   اینکه صریحاً توضیح بدهی که مبناشان فرق دارد.
`;

export async function POST(request) {
  let question, history;
  try {
    ({ question, history } = await request.json());
  } catch {
    return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });
  }

  if (!question || !question.trim()) {
    return NextResponse.json({ error: "سؤالی وارد نشده." }, { status: 400 });
  }

  // --- مسیر «مغز پلتفرم»: خلاصه‌ی جامع کل داده‌ها + قطعه‌های مرتبط، با کلید اختصاصی Gemini ---
  // اگر کلید مغز نباشد یا سرویس موقتاً در دسترس نباشد، به همان پاسخ‌دهنده‌ی قدیمی (Groq) برمی‌گردیم تا بخش پرسش خاموش نشود.
  const brainKey = resolveBrainKey();
  let brainFailure = null;
  const salesFor = (req) => {
    const session = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
    if (session?.role !== "commercial") return { used: false, reason: "role", text: null };
    try { return salesBrainContext(); } catch (e) { return { used: false, reason: "error", text: null, error: String(e?.message || e).slice(0, 120) }; }
  };
  let sales = salesFor(request);
  if (brainKey) {
    try {
      const hits = retrieve(getSearchIndex(), question, 6);
      const picked = hits.map((h, i) => ({
        hit: h,
        piece: `### قطعه [${i + 1}] — ${h.typeLabel}: ${h.title}\n(${h.subtitle})\n${relevantPassage(h.body, question, 1800)}`,
      }));
      // عملکرد شرکت (محرمانه، بدون نام مشتری): فقط نقش بازرگانی و فقط با SALES_AI_ENABLED؛ وضعیتش در پاسخ می‌آید تا معلوم باشد خوانده شد یا نه
      const { answer, ungrounded } = await askBrain({
        apiKey: brainKey,
        question: question.trim(),
        history,
        retrievedContext: picked.map((p) => p.piece).join("\n\n"),
        salesContext: sales.text,
        attemptMs: 85000, // گوگل گاهی تا ~۶۰ ثانیه برای یک «ping» وقت می‌گیرد (۲۰۲۶-۱۱-۲۱)
        budgetMs: 75000, // اگر مغز نرسید، پاسخ ساده زودتر بیاید (پیش‌تر کاربر بیش از ۲ دقیقه منتظر می‌ماند)
        // با «فکر» پیش‌فرض، پاسخ ~۳۵ ثانیه طول می‌کشید و اتصال بیکار لیارا←رله با ECONNRESET قطع می‌شد؛ low همان سؤال را ~۱۲ ثانیه جواب داد (۲۰۲۶-۱۲-۲۶).
        thinkingLevel: "low",
        focused: true, // بدنه‌ی کامل (~۱۳۵ کیلوبایت) از لیارا به رله قطع می‌شود؛ فقط بخش‌های مربوط به سؤال می‌رود
      });
      return NextResponse.json({
        mode: "brain",
        sales_data: { used: sales.used, reason: sales.reason },
        answer,
        ungrounded_numbers: ungrounded,
        sources: picked.map((p, i) => ({ n: i + 1, title: p.hit.title, typeLabel: p.hit.typeLabel, url: p.hit.url })),
      });
    } catch (err) {
      brainFailure = String(err?.message || err).slice(0, 160);
      console.warn(`[ask] مغز پلتفرم پاسخ نداد (${brainFailure})؛ پاسخ‌دهنده‌ی ساده جایگزین می‌شود.`);
    }
  }

  const apiKey = resolveGroqApiKey();
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "کلید GROQ_API_KEY پیدا نشد، پس «پاسخ هوشمند» در دسترس نیست. " +
          "کلید را در فایل .env ریشه‌ی پروژه بگذارید. " +
          "جست‌وجوی کلیدواژه‌ای پایین‌تر بدون کلید هم کار می‌کند.",
      },
      { status: 503 }
    );
  }

  // قطعه‌های مرتبط را با همان جست‌وجوی کلیدواژه‌ای پیدا می‌کنیم و فقط همان‌ها را
  // به مدل می‌دهیم — هم ارزان‌تر است، هم مدل نمی‌تواند از چیزی که ندیده حرف بزند.
  const index = getSearchIndex();
  const hits = retrieve(index, question, 8);

  if (hits.length === 0) {
    return NextResponse.json({
      answer:
        "هیچ محتوای مرتبطی با این سؤال در پلتفرم پیدا نشد. شاید عبارت دیگری را امتحان کنید، " +
        "یا اگر گزارش مربوطه هنوز وارد سایت نشده، اول باید ingest شود.",
      sources: [],
    });
  }

  // بودجه‌بندی متن ارسالی به مدل.
  //
  // چرا لازم است: سرویس رایگان Groq سقف ۸۰۰۰ توکن در دقیقه دارد و «توکن پرامپت +
  // max_tokens» را پیش از اجرا با همان سقف می‌سنجد. نسخه‌ی قبلی تا ۸ قطعه × ۳۵۰۰
  // کاراکتر (~۲۸٬۰۰۰ کاراکتر ≈ بیش از ۱۱٬۰۰۰ توکن) می‌فرستاد، پس هر سؤالی که به
  // متن گزارش‌های بلند می‌خورد با خطای ۴۱۳ شکست می‌خورد — فقط سؤال‌هایی جواب
  // می‌گرفتند که قطعه‌های کوتاه (مثل یک شرکت) پیدا می‌کردند.
  const CONTEXT_CHAR_BUDGET = 10000; // ≈ ۴۰۰۰ توکن فارسی
  const PER_CHUNK_CHARS = 1600;

  const picked = [];
  let usedChars = 0;
  for (const h of hits) {
    const piece =
      `### قطعه [${picked.length + 1}] — ${h.typeLabel}: ${h.title}\n` +
      `(${h.subtitle})\n${relevantPassage(h.body, question, PER_CHUNK_CHARS)}`;
    if (usedChars + piece.length > CONTEXT_CHAR_BUDGET && picked.length > 0) break;
    picked.push({ hit: h, piece });
    usedChars += piece.length;
  }

  const context = picked.map((p) => p.piece).join("\n\n");

  // مسیر ساده هم داده‌ی فروش را می‌بیند (فشرده، تا سقف توکن Groq رد نشود)
  const salesBlock = sales.text ? `\n\n===== عملکرد فروش خودمان (محرمانه) =====\n${sales.text.slice(0, 3500)}` : "";
  const userInput = `سؤال کاربر: ${question}\n\n---\n\n${context}${salesBlock}`;

  try {
    let answer;
    try {
      answer = await generateGroqContent({
        apiKey,
        systemInstruction: SYSTEM_PROMPT,
        input: userInput,
        maxTokens: 1500,
      });
    } catch (groqErr) {
      // اگر سهمیه‌ی روزانه‌ی Groq تمام شده باشد، به‌جای پیام خطا با کلید جداگانه‌ی
      // Gemini جواب می‌دهیم. این کلید مخصوص «پاسخ هوشمند» است و سهمیه‌اش از
      // ایجنت‌های روزانه جداست (تصمیم ۲۰۲۶-۰۸-۲۱)، پس رصد روزانه را نمی‌خواباند.
      // ۴۲۹ = سهمیه تمام شده، ۴۰۳ = دسترسی از این شبکه بسته است، ۵xx = خودِ سرویس
      // بالا نیست. هر سه یعنی «Groq الان در دسترس نیست»، پس سراغ موتور دوم می‌رویم.
      // فقط خطاهای مربوط به خود درخواست (مثل ۴۱۳) نباید fallback بگیرند، چون با
      // موتور دیگر هم همان مشکل تکرار می‌شود.
      const msg = String(groqErr?.message || groqErr);
      // کلید پشتیبان: کلید «پاسخ هوشمند» Gemini، وگرنه کلید مغز (همان کلید جدید)
      const geminiKey = resolveGeminiApiKey() || brainKey;
      // خطای شبکه/تایم‌اوت (مثل UND_ERR_SOCKET که لیارا گاهی از Groq می‌گیرد) هم یعنی «Groq الان در دسترس نیست»
      const retryable = /\b(429|403|500|502|503|504)\b|rate.?limit|quota|forbidden|اتصال برقرار نشد|در مهلت مجاز نیامد|UND_ERR|ECONN|ETIMEDOUT|fetch failed/i.test(msg);
      if (!retryable || !geminiKey) throw groqErr;

      console.warn(`[ask] Groq در دسترس نبود (${msg.slice(0, 80)})؛ پاسخ با Gemini داده می‌شود.`);
      answer = await generateGeminiContent({
        apiKey: geminiKey,
        model: "gemini-3.6-flash",
        systemInstruction: SYSTEM_PROMPT,
        input: userInput,
      });
    }

    return NextResponse.json({
      mode: "basic",
      sales_data: { used: sales.used, reason: sales.reason },
      ...(brainFailure ? { brain_unavailable: brainFailure } : {}),
      answer,
      // فقط قطعه‌هایی که واقعاً به مدل داده شدند به‌عنوان منبع اعلام می‌شوند،
      // وگرنه شماره‌ی ارجاع‌های داخل جواب با فهرست منابع نمی‌خواند.
      sources: picked.map((p, i) => ({
        n: i + 1,
        title: p.hit.title,
        typeLabel: p.hit.typeLabel,
        url: p.hit.url,
      })),
    });
  } catch (err) {
    const msg = String(err?.message || err);

    const blocked = locationErrorFa(msg);
    if (blocked) return NextResponse.json({ error: blocked }, { status: 502 });

    // خطاهای رایج را به پیام فارسی قابل‌فهم تبدیل می‌کنیم، چون کاربر نهایی
    // متن انگلیسی خام Groq برایش معنایی ندارد.
    if (msg.includes("429")) {
      return NextResponse.json(
        {
          error:
            "سهمیه‌ی رایگان روزانه‌ی Groq تمام شده است. سهمیه هر روز از نو شارژ می‌شود، " +
            "پس فردا دوباره کار می‌کند. تا آن موقع از جست‌وجوی کلیدواژه‌ای پایین‌تر استفاده کنید " +
            "— آن محدودیتی ندارد و کاملاً محلی کار می‌کند.",
        },
        { status: 429 }
      );
    }

    // ۴۱۳ = حجم درخواست از سقف توکن‌در‌دقیقه‌ی Groq بیشتر بوده. با بودجه‌بندی متن
    // بالا نباید رخ بدهد، ولی اگر سؤال خیلی طولانی باشد باز ممکن است.
    if (msg.includes("413") || msg.includes("Request too large")) {
      return NextResponse.json(
        {
          error:
            "سؤال یا متن‌های مرتبط با آن، از سقف یک درخواست سرویس رایگان بزرگ‌تر شد. " +
            "سؤال را کوتاه‌تر و مشخص‌تر بپرسید (مثلاً نام یک کشور یا یک شرکت). " +
            "جست‌وجوی کلیدواژه‌ای پایین‌تر هم بدون هیچ محدودیتی کار می‌کند.",
        },
        { status: 413 }
      );
    }

    if (msg.includes("403") || msg.toLowerCase().includes("forbidden")) {
      return NextResponse.json(
        {
          error:
            "دسترسی به سرویس هوش مصنوعی مسدود شد (۴۰۳). معمولاً یعنی سرور به Groq دسترسی " +
            "مستقیم ندارد. اگر از پراکسی/VPN استفاده می‌کنید، مطمئن شوید متغیر HTTPS_PROXY " +
            "برای همین سروری که سایت را اجرا می‌کند هم تنظیم شده باشد.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json(
      { error: `خطا در ارتباط با سرویس هوش مصنوعی: ${msg.slice(0, 300)}${brainFailure ? ` | مغز پلتفرم هم پاسخ نداد: ${brainFailure}` : ""}` },
      { status: 502 }
    );
  }
}
