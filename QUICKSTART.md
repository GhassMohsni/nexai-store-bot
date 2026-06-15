# ⚡ Quick Start (5 minutes)

## 1️⃣ Get a Telegram Bot Token
- DM [@BotFather](https://t.me/BotFather) → `/newbot` → copy the token

## 2️⃣ Deploy on Railway
- Go to [railway.app](https://railway.app)
- New Project → Deploy from GitHub repo
- Add Environment Variables:
  ```
  BOT_TOKEN=<your-token>
  ADMIN_ID=<your-telegram-id>
  DB_PATH=/app/data/store.db
  ```
- Add a Volume mounted to `/app/data`
- Deploy ✅

## 3️⃣ Setup
- Open your bot → `/start`
- Send `/admin` → start adding products

## 4️⃣ Read INSTALL.md for full setup
For payments, channels, support bot, etc.
