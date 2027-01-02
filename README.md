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
| **Banks & cards (HSBC, Chase, Amex…)** | Settings → Connections → Banks & cards walks you through 3 steps: **Create key** (made on your PC; a certificate is saved to Downloads), register YASH HQ on enablebanking.com and upload that certificate, paste the application ID, then **Choose a bank** and sign in on your bank's own page. Renew every ~90 days | 10 min once |
| **Brokers & Coinbase (Hargreaves Lansdown, Robinhood, Coinbase…)** | Free SnapTrade personal keys (dashboard.snaptrade.com), then **Link a broker** once per provider. Brings in balances, holdings and full transaction history, so they get the same gains, logos and themes as Trading 212 | 5 min |
| **Starling** | Personal access token from developer.starlingbank.com (`account:read`, `balance:read`) | 5 min |
| **iCloud Calendar** | App-specific password from account.apple.com | 3 min |
| **Outlook** | Publish your calendar on outlook.com and paste the ICS link | 3 min |
| **Crypto.com Exchange** | Read-only API key from the Exchange | 3 min |
| **Spotify** | An app at developer.spotify.com (needs Premium), redirect URI `http://127.0.0.1:43117/callback` | 5 min |
| **Google Calendar + Gmail** | Your own Google Cloud OAuth "Desktop app" client | 10 min |
| **Daily Claude briefing** | Anthropic API key from console.anthropic.com | 3 min |

**Google tip:** after adding yourself as a test user, press **Publish app** on the OAuth consent screen. If you don't, Google signs you out every 7 days. Google then warns that the app is unverified. That's expected for a personal app you made yourself; continue past it.

---

## 3. Accounts with no connection

Once HSBC, Chase and Amex are connected through open banking, and Hargreaves Lansdown and Robinhood through SnapTrade, their manual rows in **Settings → Accounts** are greyed out and ignored, so nothing is counted twice.

Still manual: your **Nutmeg** ISA and Lifetime ISA (no free service supports Nutmeg — type the pot value, and on each Nutmeg account page press **Import statement (CSV)** with the transaction export from nutmeg.com; YASH HQ reads your contributions, withdrawals, fees and the Lifetime ISA bonus, and shows the real gain = value − what you paid in), your **Trading 212 CFD** account (the API only covers Invest and Stocks ISA) and coins held in the **Crypto.com App**. Credit cards go in as negative numbers. For the CFD account, enter equity as the balance and the position's **notional exposure** separately. Net worth counts the equity only.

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
| Spotify now-playing | every 15 s, only while the Command Centre is on screen |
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

## Accounts with no API

Trading 212's API covers only the Invest and Stocks ISA accounts (not the Cash ISA, SIPP or CFD account), and Nutmeg only shares data with partner apps. **Settings → Connections → Your accounts** shows every account, how it's connected, and a **Connect** button for any that can be automated. For the rest, **Update manual balances** opens one panel to update them all in a minute; a reminder appears on the Command Centre when one is over a month old. Give a Cash ISA its interest rate and its balance grows automatically between updates.

## 7. Command Centre and Net Worth

**Command Centre** is laid out like a trading terminal: live session status for London (LSE), New York (NYSE), Nasdaq, Frankfurt, Tokyo and crypto, with UK time, countdowns to open/close, pre-market, after-hours, holidays and half days; a markets monitor (FTSE 100/250, S&P 500, Nasdaq, Dow, DAX, Nikkei, US 10-year, VIX, gold, Brent, GBP/USD, GBP/EUR, Bitcoin); your portfolio gains vs the S&P 500; your biggest movers today; net worth; top news; and your day, priorities, habits, focus timer, Spotify (now playing, controls and playlists) and the day's verse. Press **1–5** to jump between sections, **/** or **Ctrl K** to search.

**How gains are calculated (from 1.5.0).** YASH HQ downloads your Trading 212 trades, dividends and deposits, rebuilds what you held on each date, and values it with that day's market price in pounds. For each period:

- **Gain** = value now − value at the start − money you put in during the period + dividends. Deposits and withdrawals never count as profit.
- **Return %** is money-weighted (Modified Dietz), so a deposit made yesterday isn't treated as if it was invested all month.
- **All time** = account value − net deposits.
- "Today" means since midnight; at the weekend it shows Friday's session. Year to date starts on 1 January.
- The S&P 500 is measured over exactly the same dates; the chart uses a time-weighted index so money in and out doesn't move your line.

Brokers connected through SnapTrade (HL, Robinhood, Coinbase) use the same method from their transaction history, converted to pounds at each day's exchange rate. Banks and manual accounts show **balance change**, which is labelled as such.

**Command Centre** also shows your **recent trades** across Trading 212, HL and Robinhood (with how the price has moved since each trade), **market movers** among the largest UK and US companies (marked HELD if you own them), and your **goals**.

**Progress** (Net Worth → Progress) is for reflecting on how your wealth is growing: net worth over time, this month and this year, investment gains vs money you added, months you beat the S&P 500, best and worst months, and goals (house deposit, ISA, net-worth milestones) with the monthly amount needed and whether you're on track.

**Compare** (Net Worth → Compare) answers "are my holdings performing?": pick a period (today to all time) and a benchmark; a side-by-side table shows you against every benchmark over every period, and a growth-of-£100 chart plots them together; (S&P 500, FTSE All-World, FTSE 100, Nasdaq, gold — all measured in pounds over the same dates). You see your portfolio vs the benchmark, how many holdings are beating it, each account and theme against it, and every holding's return, gap to the benchmark and £ contribution, biggest first, including holdings you sold during the period.

**Show the workings** under any gains figure lists, for each period, holdings at the start, money bought minus sold, dividends and interest, holdings now and the gain, so you can check it against your broker. Stock splits, shares transferred in (e.g. an ISA transfer) and interest on cash are handled; if trades look missing for a holding, YASH HQ says so.

**Holdings table:** search by name, ticker, account or theme; sort by value, name, today, 1 week, 1 month, YTD, 1 year or total return (click a column heading, or use the Sort menu, and switch High → low / Low → high); show only holdings in profit, in loss, or moving more than 1% today. Your sort choice is remembered.

Logos are each company's own website icon. Change or add one under Settings → Accounts → Logo website.

---

## 8. How new versions are released

When the version number in `package.json` changes on `main`, `.github/workflows/release.yml` builds the Windows installer on GitHub and publishes it as a Release (v1.2.0, v1.3.0…). Installed copies of YASH HQ pick it up automatically.

## What's new in 1.24.0

- **Investment recommendations in the Recap tab** — a model portfolio of 10 UK, European and US companies, re-ranked after every scan:
  - **Price model (backtested):** 12-month momentum excluding the last month (35%), 6-month momentum (20%), trend against the 10-month average (20%), low volatility (20%) and 1-month reversal (5%), compared across about 230 large companies.
  - **Walk-forward backtest** over five years of monthly prices, after 0.2% trading costs: growth of £1 against holding every stock equally and the S&P 500, a version with a trend filter (cash when the S&P 500 is below its 10-month average), yearly returns, worst fall, Sharpe ratio, how often it beat the market, and which factors have been working.
  - **Fundamental check of the 40 leaders:** value (forward P/E, free-cash-flow yield, PEG), quality (return on equity, margins, debt), growth, analysts (target upside, rating, forecast revisions) and ownership (big holders adding, directors buying). Final score: 60% price model, 40% fundamentals.
  - Each pick shows why it ranks, price, a 12-month target (analysts' average or the usual range), the model's exit level, a suggested weight (steadier stocks get more, 15% cap), volatility and worst recent fall. Click one for full research and to track it with “Have you invested?”.
  - Where your own shares sit in the ranking, the next ten in line, the lowest-ranked companies, the market regime, and a plain-English method and limits section (including survivorship bias).
  - A warning appears when the model has been lagging the market or the market is in a downtrend.

## What's new in 1.23.0

- **New Recap tab** (press 2): the last trading session in plain English — how US, UK, European and Asian markets closed (day, week, month and year), which US sectors led and lagged, what moved alongside prices (bond yields, the dollar and pound, oil, gold, copper, Bitcoin, the VIX, risk-on vs risk-off rotation, data releases that day), the biggest moves among the largest companies, the stories that mattered, how your portfolio did, what's coming up, and the swing scanner's top-rated setups for the next session with their entry, stop, target and backtested odds.
- **AUM profit & loss fixed.** Trading 212 statements list each purchase on its own line with the trading session (“Regular hours”, “Pre-market”); these were being read as holdings. The reader now understands purchase lots: units, average cost, first purchase date, unrealised profit, and realised profit from closed positions (kept across every statement you import). Statements read by the old version are flagged — import the PDF again to fix them.
- **Live prices for statement holdings.** Each holding is matched to its market listing (by ISIN), so its value, today's move and 1-year return use live prices instead of the statement date. For accounts with a trade history (CSV or API), realised profit and purchase dates come from the trades.
- **Crypto panel:** price in dollars and pounds with 24-hour, 7-day and 30-day change, market cap, volume and distance from the all-time high, plus the whole crypto market's size, Bitcoin's share and the Fear & Greed index (CoinGecko and alternative.me, falling back to Yahoo).
- **Period figures on holidays and weekends:** “today” is now the last trading session (e.g. 31 December on 2 January) rather than a flat zero. Week = last 7 days, month = last 30 days, year to date = since the last close of the previous year.

## What's new in 1.22.0

- **AUM tab rebuilt around the accounts you manage for other people.** Client cards for each person (Mum, and anyone you add) with value, today's move, all-time gain and 1-year return per account; headline tiles for money managed, 1-year return and the gap to the S&P 500.
- **Performance against the markets.** A time-weighted chart of the managed accounts (all together or one at a time) against the S&P 500, FTSE All-World, FTSE 100 and Nasdaq in pounds (3M / 6M / 1Y / All, each index switchable), a returns table for today, 1 week, 1 month, year to date, 1 year and since start, and month-by-month bars against the S&P 500.
- **What they hold.** Thematic split (donut) with 1-month and 1-year returns per theme, largest holdings with weights and concentration, and the full combined view (by account, asset type, every holding, net-worth reconciliation) under “Everything incl. yours”.
- **Adding accounts you'll manage.** “Add a managed account” creates a Stocks & Shares ISA, SIPP, Lifetime ISA, Junior ISA or general account for a named person, kept out of your net worth. Trading 212 API connections now have a “Whose account?” field, so a family member's ISA connected by API is tracked the same way, with live holdings and returns.
- **Economic calendar fixed and expanded.** It now always shows the official 2027 dates — every Bank of England, Federal Reserve and ECB rate decision, US CPI and jobs reports, and UK CPI — merged with the live weekly calendar (forecasts and previous figures) for this week and next. The next BoE, Fed and ECB decisions are pinned at the top with a countdown.
- **Company results in the calendar.** Results dates for the companies you hold (including managed accounts), tracked trades and your watchlist, with how much you hold. Filter by Central banks, Economic data or Company results, and by currency.
- Fixed: long windows (sector deep-dive, research) could squash sections into each other instead of scrolling.

## What's new in 1.21.0

- **Themes panel — long term and swing.** A new Command Centre panel rates 14 themes (defence, power grids, AI & chips, drug innovation, renewables, infrastructure, cybersecurity, property & housebuilding, travel, cost of living, banks, telecoms, mining, oil & gas) twice: a **long-term** view (months to years) and a **swing** view (days to weeks), each from −100 to +100 with the evidence behind it. Refreshes every 6 hours.
- **Many more news sources, weighted by credibility.** GOV.UK announcements (Ministry of Defence, Treasury, Energy, Housing and more), the FT, Reuters, Bloomberg, Sky News, BBC, the Guardian, CNBC, MarketWatch, the Bank of England and the US Department of Defense, plus a Google News search per theme. Stories are weighted: official ×3, FT/Reuters/Bloomberg/WSJ ×2, Sky/BBC/Guardian/CNBC ×1.5, company press releases ×0.5, government policy ×1.5, the same story in several outlets counts more, older stories fade. Headline direction (rising spending vs cuts) sets the tone — a lot of coverage alone doesn't. The sector deep-dive themes now use this too.
- **Trading volume and money flow.** For every theme stock and theme fund: volume against its 100-day norm, volume on up days vs down days, Chaikin money flow, on-balance volume, RSI and how many are above their 20, 50 and 200-day averages — compared with world shares. The stock research window gains a volume & money flow card.
- **What banks and funds are buying or selling in each theme.** Aggregated from the latest filings across each theme's companies: top holders adding vs cutting, which named investors (Vanguard, BlackRock, banks…) added or cut and where, director buying and selling, and analyst forecast raises and cuts.
- **Swing section:** each idea shows the themes it belongs to, a "Theme tailwind" filter, and a theme backdrop in the setup window. The backdrop is context and doesn't change the backtested odds.
- Click any theme for the breakdown, the stories (official and policy items marked), the funds, and every theme stock. Click a stock to research it and answer "Have you invested?" to track it.

## What's new in 1.20.0

- **Analysts, big investors and insiders.** Click any swing setup or any company in a sector deep-dive to see what analysts expect (rating spread, lowest / average / highest target, EPS and sales forecasts for this year and next, forecast raises and cuts in the last 30 days, recent upgrades and downgrades, beat record), who owns it (institutions and insiders as a % of shares, the largest banks, funds and asset managers with their stake and last change, how many top holders added or cut), and insider buying and selling over six months. Holdings come from quarterly filings (13F and shareholder notices), so they can be up to three months old — this is shown on screen.
- **Price ranges from the data.** For the swing holding period or 12 months: the usual (2 in 3) and wide (19 in 20) range from the stock's own volatility, what happened over every past spell of the same length in five years of prices, and where the analyst average sits against that. Labelled as estimates, not predictions.
- **"Have you invested?"** Each recommended stock asks. Enter shares, price paid and date and it goes into a new **Tracked trades** panel on the Command Centre with live price, profit or loss in £ and %, distance to the sell target and stop (swing) or review level (long term, using the analyst average when 3+ analysts cover it), days held against the plan, next results date, and a status. Alerts when a target or stop is hit, the plan runs out of time, or results are due within a week. Record a sale to see realised profit and your win rate. Stored only on this PC.
- **Real estate fixed, every sector fuller.** Sector deep-dives now compare about 480 UK, European and US companies (was 230), including property (Landsec, British Land, Segro, Vonovia, Prologis, American Tower, Equinix and more), utilities, telecoms, energy, materials and staples. Missing sector data is filled in automatically before a deep-dive.
- **More themes:** renewables, infrastructure and reshoring, metal prices (copper and gold), mortgage and bond yields for property, plus news-watch themes for cybersecurity, property values, travel, cost of living, bank credit quality and telecoms. News-only themes show as "In the news" and no longer count as a tailwind — a lot of headlines isn't the same as good news.
- Your holdings research panel shows institution stakes and insider activity under each company.

## What's new in 1.19.0

- **Sector deep-dive** — click any sector on the Command Centre. It ranks the sector's large UK, European and US companies (nothing else), with a **Refresh with latest data** button:
  - **Sector falling → best turnaround candidates**: good businesses, cheap against their peers, starting to recover. Likely value traps (losses, heavy debt with cash burn, shrinking sales) are flagged and ranked down.
  - **Sector rising → strongest companies**: leaders with solid finances at reasonable prices.
  - **Value vs peers** (Undervalued / Fair / Overvalued) from forward and trailing P/E, EV/EBITDA, price/book, free-cash-flow and dividend yields, each ranked against the sector; quality (return on equity, margins, debt, cash flow), growth and analyst targets from company reports via Yahoo Finance.
  - **Themes & economy**: defence spending, power grids & electrification, AI & chips, drug innovation — judged from recent news — and interest rates, oil and the yield curve from market data, shown as tailwinds or headwinds with the stories behind them.
  - Click a company for the reasons, its key report figures next to the sector median, recent headlines and links to TradingView.

## What's new in 1.18.0

- **Sectors, rebuilt** (full width on the Command Centre). For each of the 11 sectors: return over your chosen period, 3-month and 12-month (excluding the latest month) strength against the S&P 500, trend (200-day average), valuation and a signal — Favour, Hold (leading but stretched), Watch (weak but turning or oversold), Neutral (including fading leaders) or Avoid.
- **Valuation**: each sector's P/E against the S&P 500's, and — once 60 days of readings are saved — against its own history (Cheap / Fair / Expensive).
- **Your split by sector** next to the S&P 500's, with over/underweight in points. Funds are divided by their real sector mix (Nutmeg funds known only by name use a similar index fund); crypto, gold, bonds and anything unclassified are listed separately so every pound is accounted for.
- A one-line summary: which sectors lead and lag, and where you're most over- and underweight.

## What's new in 1.17.0

- **Investments tab covers every account**: your Trading 212 SIPP (from its CSV), both Nutmeg accounts (holdings from your latest statement, marked “statement”), and Mum's SIPP with her own chip. “All your accounts” is yours only (matches net worth); “Everything incl. Mum's” shows all holdings together.
- The same holding in several accounts is bundled into one row — including across Nutmeg ISA and Lifetime ISA, and across yours and Mum's.
- **Today's profit and loss** per holding now shows £ and %; Mum's holdings get their daily figures too.
- **Fixed:** theme totals ignored holdings held in more than one account; each theme's return is now worked out from the £ change of all its priced holdings, with today's £ shown.
- **Command Centre** key numbers start with Net worth, AUM and Cash.

## What's new in 1.16.1

- **AUM tile at the top of the Command Centre**, next to Net worth: everything you look after including Mum's SIPP, split into yours and Mum's. Click it for the full AUM breakdown.
- The key numbers, markets tape and verse stay full width on smaller windows.

## What's new in 1.16.0

- **Combined Nutmeg statements**: one PDF covering your Stocks & Shares ISA and Lifetime ISA is split by account — each gets its own value, holdings, payments, fees and (for the Lifetime ISA) government bonus. You see both before anything is saved.
- **New AUM tab** (key 3): everything you look after, including Mum's SIPP — by account and owner, by asset type, and every holding across all accounts added up. Each total is checked on screen: holdings + cash + not itemised = AUM, and AUM − Mum's SIPP + cash − debts = your net worth, matching the Net Worth page exactly.
- Keyboard shortcuts: 1 Command Centre · 2 Net Worth · 3 AUM · 4 Businesses · 5 Dharma · 6 Settings.

## What's new in 1.15.0

- **Trading 212 SIPP restored** if its row was removed — under its old id, so everything imported for it reconnects. A Restore button appears in Settings → Accounts if it's ever missing again.
- **Clearer Accounts tab**: the Trading 212 SIPPs are marked "Updated from spreadsheet", show their value from your CSV and can't be removed by accident. Removing any other account, or clearing imports, now asks first.
- **VIX** at the top of World indices, labelled calm / normal / nervous / stressed.
- **More markets on the map**: Dow Jones and Nasdaq beside the S&P in New York, Sensex beside the Nifty in Mumbai, plus Zurich (SMI), Madrid (IBEX 35), Amsterdam (AEX) and Seoul (KOSPI). World indices lists them too.

## What's new in 1.14.0

- **Swing setups rebuilt.** About 270 large UK, European, US and Indian companies plus gold (and your own shares), four setups (Pullback, Breakout, Squeeze, RSI-2 dip), each replayed over five years as it would really have been traded: bought at the next open, stop counted first, gaps filled at the open. Every idea now shows win odds (the stock's record blended with the rule across all stocks), average R per trade, an estimated holding period, and warnings for results due inside the holding window, a market below its 200-day average or a wide stop. Filters for high probability, short holds, region and your own shares.
- **Setup detail**: chart with entry, stop and target, the track record, a position-size calculator, analyst view and next results date, links to TradingView and your watchlist.
- **New Command Centre panels**: your holdings' research (results dates, analyst ratings and targets, P/E, 1-year range), the economic calendar (US, UK, euro area), sector performance, and a macro check (US yield curve, Bank Rate and gilt yields, VIX, dollar index, market trends).
- **Alerts**: a notification for new high-probability setups and the evening before a holding reports results (switch off in Settings).

## What's new in 1.13.0

- **PDF statements**: the Trading 212 SIPP, Mum's SIPP, Nutmeg ISA and Lifetime ISA rows now take a PDF as well as a CSV. The app reads the statement on your computer, shows the date, value, cash, holdings and payments it found, and updates the account only after you confirm.
- **Mumbai clock** next to London and New York in the top bar.
- **Fixed: amounts disappearing.** Privacy mode (press H) blurs every amount; it now shows an "Amounts hidden · Show" button in the top bar so it can't be on by accident without you knowing.
- **Fixed:** your appearance settings (colour, background, size) were reset by the 1.12 layout update; they're kept again.

## What's new in 1.12.0

- **Command Centre redesigned** into clear rows that line up: key numbers → top news, your positions today and recent trades → markets tape → world map with world indices beside it → performance, market movers and crypto → swing setups and gold desk → daily verse.
- Goals moved off the Command Centre (they live on Progress). Allocation and Businesses panels are hidden by default; a Businesses figure sits in the key numbers instead of a repeated crypto total. Anything can be brought back with Customise.
- Saved layouts from older versions reset once to the new order.

## What's new in 1.11.0

- **CSV imports** for accounts with no live connection: Trading 212 SIPP, a separate **Mum SIPP** (shown under Family, kept out of your net worth), Nutmeg ISA and Lifetime ISA. Re-importing a newer file merges rather than duplicating.
- **Merged holdings**: the same share held in several accounts (e.g. Rolls-Royce) is added up into one row, with the day's change worked out from the combined value.
- **"Your stocks today"** on the Command Centre now shows stocks only; crypto has its own panel with your coins plus BTC, ETH, SOL and XRP.
- **Businesses** section: one page per online shop with a roadmap, goals, products, costs, sales and notes. Read-only sales sync from Etsy, Shopify, Gumroad and Stripe, or CSV and manual entry. Includes a tracker for the £1,000 trading allowance.
- **Gold trading** desk: live gold levels (pivots, previous day, week range, ATR), this week's big US releases, a position-size calculator, a daily rules checklist with loss limit, and a trade journal with equity curve.
- Fixed: prices in pence (GBp) from imports are no longer read as pounds.

## What's new in 1.10.0
- **Command Centre rebuilt as a terminal**: key-numbers band, commodities/FX/crypto tape, live **world map** (indices coloured by today's move, pulsing markers on open exchanges; switch to *My exposure* to see where your money is by country), world indices for the Americas, Europe and Asia-Pacific including India, performance vs the S&P 500, **today by holding**, allocation, market movers, recent trades, news, goals and the daily verse. Still fully customisable.
- **Today's gain fixed**: now measured the way brokers do it — each holding from its previous close. Markets that haven't opened today count as unchanged; pence/pound mix-ups in Yahoo data are corrected; any impossible one-day move on a share is ignored and flagged.
- **Market movers** for the UK, Europe, US and India, with intraday sparklines, correct risers/fallers, proper currency units (p, $, €, ₹) and whether the market is open.
- **Swing setups**: a rules-based screen of ~100 large UK, European, US and Indian companies plus your own shares (pullbacks in uptrends and volume breakouts), with stop, target and each rule's own two-year hit rate on that stock. Not advice.
- London and New York clocks with open/closed status in the top bar; Work tab removed.
- Logos for crypto (bundled icons) and for funds by issuer, with fallbacks for missing company logos.
- Bundled fonts: Inter and JetBrains Mono (SIL Open Font License). Crypto icons: cryptocurrency-icons (CC0). Map: Natural Earth via world-atlas (public domain).

## What's new in 1.9.0
- **Customisable Command Centre** — press *Customise* to drag widgets around, set each one's width (S, M, L, XL, Full), hide what you don't use, or reset. Saved on your PC.
- **Appearance** (Settings → Appearance) — accent colour, background, density, text size, square or rounded corners, and a privacy blur for amounts (press **H**).
- **Robinhood crypto** now counts towards Crypto in net worth and holdings themes.
- **Income & tax** tab — dividend income, this tax year's realised gains against the £3,000 capital gains allowance and dividends against the £500 dividend allowance (taxable accounts only), plus the ISA/LISA/pension bars.
- **Allocation** and **Dividend income** widgets — asset class, region, currency exposure and concentration warnings.

