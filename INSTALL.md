# 📘 Installation Guide / دليل التثبيت

> Choose your language / اختر اللغة:
> - [English](#english)
> - [العربية](#arabic)

---

<a name="english"></a>
## 🇬🇧 English Installation Guide

### Step 1: Create Your Bots

#### 1.1 Main Bot
1. Open [@BotFather](https://t.me/BotFather) on Telegram
2. Send `/newbot`
3. Choose a name (e.g. "MyStore Bot")
4. Choose a username (e.g. "mystore_bot")
5. **Copy the bot token** (you'll need it later)

#### 1.2 Support Bot (Optional)
Repeat the same process for a second bot named "MyStore Support".

---

### Step 2: Get Binance API Credentials (for USDT deposits)

1. Login to your [Binance account](https://www.binance.com)
2. Go to **Profile → API Management**
3. Create a new API key (name it "Bot")
4. **Enable only these permissions:**
   - ✅ Enable Reading
   - ❌ Disable Spot/Margin Trading
   - ❌ Disable Withdrawals
5. **Save the API Key and Secret**

---

### Step 3: Deploy on Railway (Recommended)

#### 3.1 Create Railway Account
1. Go to [railway.app](https://railway.app)
2. Sign up with GitHub

#### 3.2 Push Bot to GitHub
1. Create a new GitHub repo (private recommended)
2. Open terminal in the bot folder and run:
```bash
git init
git add .
git commit -m "initial"
git remote add origin https://github.com/YOUR_USERNAME/your-repo.git
git push origin main
```

#### 3.3 Deploy on Railway
1. Click **"New Project"** → **"Deploy from GitHub repo"**
2. Choose your repo
3. Railway will detect it's a Node.js project automatically

#### 3.4 Add Environment Variables
In Railway → Variables tab, add:

| Variable | Value | Notes |
|----------|-------|-------|
| `BOT_TOKEN` | `123:ABC...` | From BotFather |
| `SUPPORT_BOT_TOKEN` | `456:XYZ...` | From BotFather (optional) |
| `ADMIN_ID` | `5626665035` | Your Telegram user ID |
| `DB_PATH` | `/app/data/store.db` | Don't change |
| `USDT_BEP20_ADDRESS` | `0xYour...` | Your Binance BEP20 deposit address |
| `USDT_TRC20_ADDRESS` | `TYour...` | Your Binance TRC20 deposit address |
| `BINANCE_API_KEY` | `xxx...` | From Binance |
| `BINANCE_API_SECRET` | `yyy...` | From Binance |
| `CRYPTOBOT_TOKEN` | `12345:abc...` | From @CryptoBot (optional) |

#### 3.5 Add a Volume (Persistent Storage)
1. In Railway, go to your service
2. Click **Settings → Volumes**
3. Create new volume:
   - Mount path: `/app/data`
   - Size: 1 GB

#### 3.6 Get Your Telegram ID
1. Open [@userinfobot](https://t.me/userinfobot) on Telegram
2. It will reply with your numeric ID
3. Put it in `ADMIN_ID` variable

#### 3.7 Redeploy
Click **Redeploy** on Railway. Your bot is now live! 🎉

---

### Step 4: Setup the Bot

1. Open your bot in Telegram
2. Send `/start`
3. Send `/admin` (you'll see the admin panel since you're the admin)

#### 4.1 Set Channel & Group (Optional)
- Create a Telegram channel & group
- Add your bot as **admin** to both
- In `/admin → Settings`, set:
  - Channel ID
  - Group ID

#### 4.2 Add Products
- `/admin → Products → Add Product`
- Fill in: title, description, price, warranty
- Upload product image
- Add stock items (account credentials)

#### 4.3 Test
- Buy a test product with your own admin account
- Verify everything works

---

### Step 5: Going Live

✅ Make sure these are configured:
- [ ] BOT_TOKEN is correct
- [ ] ADMIN_ID is your real Telegram ID
- [ ] USDT addresses are YOUR actual deposit addresses (test with a small amount first)
- [ ] Binance API keys work (try a top-up test)
- [ ] Volume is mounted (data persists between restarts)
- [ ] Channel & Group are linked

---

<a name="arabic"></a>
## 🇸🇦 دليل التثبيت بالعربية

### الخطوة 1: إنشاء البوتات

#### 1.1 البوت الرئيسي
1. افتح [@BotFather](https://t.me/BotFather) في Telegram
2. أرسل `/newbot`
3. اختر اسماً (مثل "MyStore Bot")
4. اختر username (مثل "mystore_bot")
5. **انسخ الـ Token** (ستحتاجه لاحقاً)

#### 1.2 بوت الدعم (اختياري)
كرر نفس الخطوات لبوت ثاني باسم "MyStore Support".

---

### الخطوة 2: الحصول على Binance API

1. ادخل [حساب Binance](https://www.binance.com)
2. اذهب لـ **Profile → API Management**
3. أنشئ API key جديد (سمّه "Bot")
4. **فعّل فقط الصلاحيات التالية:**
   - ✅ Enable Reading
   - ❌ ألغِ Trading
   - ❌ ألغِ Withdrawals
5. **احفظ API Key و Secret**

---

### الخطوة 3: النشر على Railway (الموصى به)

#### 3.1 إنشاء حساب Railway
1. اذهب لـ [railway.app](https://railway.app)
2. سجل بحساب GitHub

#### 3.2 رفع البوت على GitHub
1. أنشئ مستودع GitHub جديد (يُفضّل private)
2. افتح terminal في مجلد البوت ونفذ:
```bash
git init
git add .
git commit -m "initial"
git remote add origin https://github.com/USERNAME/your-repo.git
git push origin main
```

#### 3.3 النشر على Railway
1. اضغط **"New Project"** → **"Deploy from GitHub repo"**
2. اختر مستودعك
3. Railway سيكتشف تلقائياً أنه Node.js

#### 3.4 إضافة متغيرات البيئة (Environment Variables)
في Railway → تبويب Variables، أضف:

| المتغير | القيمة | ملاحظات |
|---------|--------|---------|
| `BOT_TOKEN` | `123:ABC...` | من BotFather |
| `SUPPORT_BOT_TOKEN` | `456:XYZ...` | من BotFather (اختياري) |
| `ADMIN_ID` | `5626665035` | معرّف Telegram تبعك |
| `DB_PATH` | `/app/data/store.db` | لا تغيّره |
| `USDT_BEP20_ADDRESS` | `0xYour...` | عنوان BEP20 تبعك في Binance |
| `USDT_TRC20_ADDRESS` | `TYour...` | عنوان TRC20 تبعك في Binance |
| `BINANCE_API_KEY` | `xxx...` | من Binance |
| `BINANCE_API_SECRET` | `yyy...` | من Binance |
| `CRYPTOBOT_TOKEN` | `12345:abc...` | من @CryptoBot (اختياري) |

#### 3.5 إضافة Volume (تخزين دائم)
1. في Railway اذهب لخدمتك
2. اضغط **Settings → Volumes**
3. أنشئ volume جديد:
   - Mount path: `/app/data`
   - Size: 1 GB

#### 3.6 الحصول على Telegram ID
1. افتح [@userinfobot](https://t.me/userinfobot) في Telegram
2. سيرسل لك معرّفك الرقمي
3. ضعه في `ADMIN_ID`

#### 3.7 إعادة النشر
اضغط **Redeploy** في Railway. البوت الآن شغّال! 🎉

---

### الخطوة 4: إعداد البوت

1. افتح بوتك في Telegram
2. أرسل `/start`
3. أرسل `/admin` (ستظهر لوحة الأدمن لأنك المسؤول)

#### 4.1 ربط القناة والمجموعة (اختياري)
- أنشئ قناة ومجموعة تيليجرام
- أضف بوتك كـ **admin** فيهما
- في `/admin → Settings` ضع:
  - Channel ID
  - Group ID

#### 4.2 إضافة منتجات
- `/admin → Products → Add Product`
- املأ: العنوان، الوصف، السعر، الضمان
- ارفع صورة المنتج
- أضف عناصر المخزون (حسابات/أكواد)

#### 4.3 الاختبار
- اشترِ منتج تجريبي بحسابك
- تأكد أن كل شيء يعمل

---

### الخطوة 5: قبل الإطلاق

✅ تأكد أن:
- [ ] `BOT_TOKEN` صحيح
- [ ] `ADMIN_ID` معرّفك الحقيقي
- [ ] عناوين USDT هي عناوينك الفعلية (جرب بمبلغ صغير أولاً)
- [ ] Binance API keys تعمل (جرب top-up تجريبي)
- [ ] Volume مرفوع (البيانات تبقى بعد إعادة التشغيل)
- [ ] القناة والمجموعة مربوطتان

---

## 🔧 Local Development / التطوير المحلي

```bash
# Clone & install
git clone <your-repo>
cd your-repo
npm install

# Create .env file
cp .env.example .env
# Edit .env with your tokens

# Run
node index.js
```

---

## 📞 Support / الدعم

For setup assistance, contact the seller / للمساعدة في الإعداد، تواصل مع البائع.
