# Yash's Command Centre — setup guide

A Windows app that sits in your tray, syncs in the background and brings your money, work, markets, music and daily verse into one place. Five sections: **Command Centre, Net Worth, Work, Dharma, Settings**.

---

## 1. Install (once)

1. Go to **https://github.com/y4sh-b/yash-hq/releases** and download the newest **YASH HQ Setup x.y.z.exe**.
2. Run it. Windows may show *"Windows protected your PC"* because the app isn't code-signed. Click **More info → Run anyway**.

YASH HQ starts with Windows, hidden in the tray. Open it from the tray icon, the Start menu, or **Ctrl + Shift + Y** from anywhere. Closing the window keeps it running; quit from the tray icon.

**Updates are automatic.** The app checks GitHub every hour and downloads new versions quietly. With *Install updates automatically when I'm away* on (Settings → General, on by default), it installs them itself while the app is in the tray or the PC has been idle for 10 minutes, then comes back as it was. Otherwise it shows *Update · Restart* at the top right. Your keys and data are always kept.

<details><summary>Building it yourself instead</summary>

Install Node.js LTS from nodejs.org, then double-click `setup.bat` in this folder. It builds the installer in `dist`. `run-without-installing.bat` starts it straight from source.
</details>

---

## 2. Connect your accounts

Open **Settings → Connections**. Each card has a "How to get this" section with the exact steps. Every connection is **read-only**. Keys are stored only on your PC, encrypted with your Windows login.

Suggested order (quickest wins first):

| Connection | What you need | Time |
|---|---|---|
| **Trading 212** | One API key + secret **per account** (Stocks ISA and each Invest account): in the app, switch account → Settings → API (Beta). Read permissions only. Add more accounts with "Add account" | 3 min each |
| **Starling** | Personal access token from developer.starlingbank.com (`account:read`, `balance:read`) | 5 min |
| **iCloud Calendar** | App-specific password from account.apple.com | 3 min |
| **Outlook** | Publish your calendar on outlook.com and paste the ICS link | 3 min |
| **Crypto.com Exchange** | Read-only API key from the Exchange | 3 min |
| **Spotify** | An app at developer.spotify.com (needs Premium), redirect URI `http://127.0.0.1:43117/callback` | 5 min |
| **Google Calendar + Gmail** | Your own Google Cloud OAuth "Desktop app" client | 10 min |
| **Daily Claude briefing** | Anthropic API key from console.anthropic.com | 3 min |

**Google tip:** after adding yourself as a test user, press **Publish app** on the OAuth consent screen. If you don't, Google signs you out every 7 days. Google then warns that the app is unverified. That's expected for a personal app you made yourself; continue past it.

---

## 3. Accounts with no personal API

HSBC, Chase, Amex, your Nutmeg ISA and Lifetime ISA, your Hargreaves Lansdown ISA, Robinhood, your **Trading 212 CFD** account (the Trading 212 API only covers Invest and Stocks ISA) and coins held in the **Crypto.com App** have no API for personal use. Enter those balances in **Settings → Accounts** whenever you check them. Credit cards go in as negative numbers. For the CFD account, enter equity as the balance and the position's **notional exposure** separately. Net worth counts the equity only.

Also in Settings → Accounts: enter your ISA, Lifetime ISA and pension contributions to fill in the Tax wrappers view.

---

## 4. What it costs (Claude credits)

- **One** Claude briefing a day, at the time you choose (default 07:00, or when the PC first wakes after that). It uses a small, cheap model with a short prompt, typically well under a cent a day.
- A **monthly cap** (default US$1) stops all Claude calls once reached. You can also regenerate the briefing manually, up to 3 times a day.
- The assistant, search, insights and everything else run **on your PC for free**.
- The Anthropic API is billed separately from a Claude.ai subscription. Set a spend limit in the Anthropic console as a second safety net.

---

## 5. Background behaviour

| What | How often |
|---|---|
| Calendars + Gmail | every 15 min (change in Settings → General) |
| Bank and broker balances | every 30 min |
| Market prices | every 20 min (stays within Twelve Data's free limits) |
| Spotify now-playing | every 15 s, only while the window is visible |
| Net-worth snapshot | once a day, which builds your history chart |
| Event reminders | 10 minutes before each event |

---

## 6. Good to know

- Calendars are read-only: edit events in Apple Calendar, Google Calendar or Outlook.
- Market data, holding price history and the S&P 500 baseline come from Yahoo Finance's public chart data (free, no key, may be delayed). Company logos are by [Parqet](https://parqet.com). Headlines come from FT and BBC public RSS feeds; add more in Settings → Connections → News.
- Want festivals in the Dharma page? Add a Hindu festival calendar (.ics link) under Other calendar links.
- Your data lives in `%APPDATA%\YASH HQ` (Settings → General → Open data folder). Uninstalling the app keeps it.
- Nothing in YASH HQ is financial advice.

---

## 7. Net Worth

- **Overview:** net worth with its change today, this week, this month, this year and all time, plus history, allocation and largest accounts.
- **Accounts:** every account grouped by type, with logos and its 1-day, 1-week, 1-month and 1-year change. Click one for its own page with full history, details and holdings.
- **Investments:** today, 1 week, 1 month, year to date, 1 year and all time — your return against the S&P 500 for each, a chart of your holdings vs the S&P 500, and every holding with its company logo and returns.
- **Themes:** your holdings split into AI & tech, Robotics & automation, Defence, Broad-market ETFs, Commodities, Real estate, Energy, Healthcare, Financials, Consumer, Industrials, Crypto and your own themes — each with its value, share and returns. Themes are set automatically; change any holding's theme from the table.
- **Markets:** watchlist, candlestick charts and FT/BBC headlines (headlines about your holdings are tagged).
- **Tax wrappers:** ISA, Lifetime ISA and pension allowances, plus a list of all your ISAs.

Changes build up from the day you install: YASH HQ saves a snapshot of every account each day. Trading 212 accounts show their all-time investment return straight away.

Logos are each company's own website icon. Change or add one under Settings → Accounts → Logo website.

---

## 8. How new versions are released

When the version number in `package.json` changes on `main`, `.github/workflows/release.yml` builds the Windows installer on GitHub and publishes it as a Release (v1.2.0, v1.3.0…). Installed copies of YASH HQ pick it up automatically.
