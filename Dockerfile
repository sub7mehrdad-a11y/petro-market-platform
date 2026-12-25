# این Dockerfile کل ریپو رو (نه فقط پوشه‌ی web) داخل ایمیج می‌بره، چون سایت با
# fs.readFileSync مستقیم از ../data و ../reports (بیرون از web/) می‌خونه.
# برای Liara (یا هر PaaS دیگه‌ای که از Docker پشتیبانی کنه) استفاده می‌شه.

FROM node:22-alpine

WORKDIR /app

# اول فقط package.json رو کپی می‌کنیم تا لایه‌ی npm install کش بشه و دفعات بعد
# دیپلوی سریع‌تر باشه (تا وقتی وابستگی‌ها عوض نشدن).
COPY web/package.json web/package-lock.json ./web/
RUN cd web && npm ci

# حالا بقیه‌ی ریپو (data/، reports/، web/app و ...).
COPY . .

# کش ساخت فقط برای build بعدی است و در اجرا لازم نیست؛ حذفش در همین لایه حجم ایمیج را کم می‌کند.
# (۲۰۲۶-۱۲-۲۴: آپلود ایمیج ۱٫۱۳ گیگابایتی از مهلت ۱۵ دقیقه‌ای لیارا رد شد و داده‌ی روز به سایت نرسید.)
RUN cd web && npm run build && rm -rf .next/cache

# محل دیسک دائمی Liara (لاگ ایمیل‌های ارسال‌شده — نگاه کن OUTREACH_STATE_DIR در
# .env.example). دیسک «persist» رو توی پنل Liara می‌سازیم و مسیر mount اون توی liara.json
# (بخش disks) تعریف شده؛ بدون اون بخش دیسک به برنامه وصل نمی‌شه.
RUN mkdir -p /app/persist

ENV NODE_ENV=production
EXPOSE 3000

WORKDIR /app/web
CMD ["npm", "run", "start", "--", "-p", "3000"]
