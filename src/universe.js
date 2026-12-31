// The swing scanner's universe: large, liquid companies in each region (so spreads are tight and data is clean),
// plus gold. Symbols are Yahoo Finance's. Anything Yahoo can't find is skipped and the scan carries on.
const UK = {
  'AZN.L': 'AstraZeneca', 'SHEL.L': 'Shell', 'HSBA.L': 'HSBC', 'ULVR.L': 'Unilever', 'BP.L': 'BP', 'RR.L': 'Rolls-Royce', 'BA.L': 'BAE Systems',
  'GSK.L': 'GSK', 'LSEG.L': 'LSEG', 'BARC.L': 'Barclays', 'LLOY.L': 'Lloyds', 'VOD.L': 'Vodafone', 'RIO.L': 'Rio Tinto', 'GLEN.L': 'Glencore',
  'NG.L': 'National Grid', 'TSCO.L': 'Tesco', 'DGE.L': 'Diageo', 'REL.L': 'RELX', 'IAG.L': 'IAG', 'BT-A.L': 'BT Group', 'NWG.L': 'NatWest',
  'III.L': '3i', 'PRU.L': 'Prudential', 'AAL.L': 'Anglo American', 'EXPN.L': 'Experian', 'CPG.L': 'Compass', 'BATS.L': 'British American Tobacco',
  'AHT.L': 'Ashtead', 'IMB.L': 'Imperial Brands', 'LGEN.L': 'Legal & General', 'STAN.L': 'Standard Chartered', 'SSE.L': 'SSE', 'ABF.L': 'Associated British Foods',
  'ANTO.L': 'Antofagasta', 'AV.L': 'Aviva', 'BNZL.L': 'Bunzl', 'HLN.L': 'Haleon', 'INF.L': 'Informa', 'ITRK.L': 'Intertek', 'JD.L': 'JD Sports',
  'KGF.L': 'Kingfisher', 'MKS.L': 'Marks & Spencer', 'NXT.L': 'Next', 'PSN.L': 'Persimmon', 'RKT.L': 'Reckitt', 'SGE.L': 'Sage', 'SMIN.L': 'Smiths Group',
  'SN.L': 'Smith & Nephew', 'SPX.L': 'Spirax', 'WPP.L': 'WPP', 'AUTO.L': 'Auto Trader', 'BDEV.L': 'Barratt Redrow', 'BKG.L': 'Berkeley', 'BEZ.L': 'Beazley',
  'CNA.L': 'Centrica', 'ENT.L': 'Entain', 'FRES.L': 'Fresnillo', 'HLMA.L': 'Halma', 'HWDN.L': 'Howden Joinery', 'IHG.L': 'IHG', 'MNDI.L': 'Mondi',
  'PSON.L': 'Pearson', 'SBRY.L': 'Sainsbury\'s', 'SDR.L': 'Schroders', 'SMT.L': 'Scottish Mortgage', 'TW.L': 'Taylor Wimpey', 'UTG.L': 'Unite Group',
  'WTB.L': 'Whitbread', 'ADM.L': 'Admiral', 'BME.L': 'B&M', 'DCC.L': 'DCC', 'EZJ.L': 'easyJet', 'ICG.L': 'ICG', 'MRO.L': 'Melrose', 'SGLN.L': 'iShares Physical Gold'
};
const US = {
  AAPL: 'Apple', MSFT: 'Microsoft', NVDA: 'NVIDIA', AMZN: 'Amazon', GOOGL: 'Alphabet', META: 'Meta', TSLA: 'Tesla', AVGO: 'Broadcom', JPM: 'JPMorgan',
  NFLX: 'Netflix', AMD: 'AMD', PLTR: 'Palantir', COIN: 'Coinbase', LLY: 'Eli Lilly', V: 'Visa', 'BRK-B': 'Berkshire Hathaway', WMT: 'Walmart',
  XOM: 'ExxonMobil', ORCL: 'Oracle', UBER: 'Uber', HOOD: 'Robinhood', SHOP: 'Shopify', ARM: 'Arm', MSTR: 'Strategy', ADBE: 'Adobe', CRM: 'Salesforce',
  CSCO: 'Cisco', INTC: 'Intel', QCOM: 'Qualcomm', TXN: 'Texas Instruments', AMAT: 'Applied Materials', MU: 'Micron', LRCX: 'Lam Research', KLAC: 'KLA',
  INTU: 'Intuit', NOW: 'ServiceNow', PANW: 'Palo Alto Networks', CRWD: 'CrowdStrike', SNOW: 'Snowflake', ANET: 'Arista', MA: 'Mastercard', BAC: 'Bank of America',
  WFC: 'Wells Fargo', GS: 'Goldman Sachs', MS: 'Morgan Stanley', C: 'Citigroup', AXP: 'American Express', BLK: 'BlackRock', SCHW: 'Charles Schwab',
  UNH: 'UnitedHealth', JNJ: 'Johnson & Johnson', PFE: 'Pfizer', MRK: 'Merck', ABBV: 'AbbVie', TMO: 'Thermo Fisher', ABT: 'Abbott', ISRG: 'Intuitive Surgical',
  AMGN: 'Amgen', GILD: 'Gilead', VRTX: 'Vertex', PG: 'Procter & Gamble', KO: 'Coca-Cola', PEP: 'PepsiCo', COST: 'Costco', MCD: 'McDonald\'s', SBUX: 'Starbucks',
  NKE: 'Nike', HD: 'Home Depot', LOW: 'Lowe\'s', DIS: 'Disney', CAT: 'Caterpillar', DE: 'Deere', BA: 'Boeing', GE: 'GE Aerospace', HON: 'Honeywell',
  LMT: 'Lockheed Martin', RTX: 'RTX', UNP: 'Union Pacific', CVX: 'Chevron', COP: 'ConocoPhillips', NEE: 'NextEra Energy', LIN: 'Linde', SPGI: 'S&P Global',
  ABNB: 'Airbnb', BKNG: 'Booking', DELL: 'Dell', MELI: 'MercadoLibre', TSM: 'TSMC', ADI: 'Analog Devices', MRVL: 'Marvell', NET: 'Cloudflare',
  DDOG: 'Datadog', SNPS: 'Synopsys', CDNS: 'Cadence', GEV: 'GE Vernova', VST: 'Vistra', CEG: 'Constellation Energy', ETN: 'Eaton', APP: 'AppLovin',
  DASH: 'DoorDash', RBLX: 'Roblox', SOFI: 'SoFi', GLD: 'SPDR Gold'
};
const EU = {
  'ASML.AS': 'ASML', 'SAP.DE': 'SAP', 'MC.PA': 'LVMH', 'SIE.DE': 'Siemens', 'TTE.PA': 'TotalEnergies', 'ALV.DE': 'Allianz', 'SAN.PA': 'Sanofi',
  'OR.PA': 'L\'Oréal', 'AIR.PA': 'Airbus', 'NOVO-B.CO': 'Novo Nordisk', 'NESN.SW': 'Nestlé', 'ROG.SW': 'Roche', 'NOVN.SW': 'Novartis', 'DTE.DE': 'Deutsche Telekom',
  'SU.PA': 'Schneider Electric', 'IBE.MC': 'Iberdrola', 'ITX.MC': 'Inditex', 'ENEL.MI': 'Enel', 'UCG.MI': 'UniCredit', 'BNP.PA': 'BNP Paribas',
  'RHM.DE': 'Rheinmetall', 'ADYEN.AS': 'Adyen', 'INGA.AS': 'ING', 'SAF.PA': 'Safran', 'BAS.DE': 'BASF', 'BAYN.DE': 'Bayer', 'BMW.DE': 'BMW',
  'MBG.DE': 'Mercedes-Benz', 'VOW3.DE': 'Volkswagen', 'ADS.DE': 'Adidas', 'IFX.DE': 'Infineon', 'MUV2.DE': 'Munich Re', 'DB1.DE': 'Deutsche Börse',
  'ENR.DE': 'Siemens Energy', 'AI.PA': 'Air Liquide', 'BN.PA': 'Danone', 'CS.PA': 'AXA', 'DG.PA': 'Vinci', 'EL.PA': 'EssilorLuxottica', 'RI.PA': 'Pernod Ricard',
  'SGO.PA': 'Saint-Gobain', 'PRX.AS': 'Prosus', 'AD.AS': 'Ahold Delhaize', 'HEIA.AS': 'Heineken', 'ABI.BR': 'AB InBev', 'ISP.MI': 'Intesa Sanpaolo',
  'RACE.MI': 'Ferrari', 'BBVA.MC': 'BBVA', 'SAN.MC': 'Santander', 'UBSG.SW': 'UBS', 'ZURN.SW': 'Zurich Insurance', 'ABBN.SW': 'ABB',
  'VOLV-B.ST': 'Volvo', 'ATCO-A.ST': 'Atlas Copco', 'NOKIA.HE': 'Nokia', 'DSV.CO': 'DSV'
};
const IN = {
  'RELIANCE.NS': 'Reliance Industries', 'TCS.NS': 'Tata Consultancy', 'HDFCBANK.NS': 'HDFC Bank', 'INFY.NS': 'Infosys', 'ICICIBANK.NS': 'ICICI Bank',
  'BHARTIARTL.NS': 'Bharti Airtel', 'SBIN.NS': 'State Bank of India', 'ITC.NS': 'ITC', 'LT.NS': 'Larsen & Toubro', 'HINDUNILVR.NS': 'Hindustan Unilever',
  'BAJFINANCE.NS': 'Bajaj Finance', 'KOTAKBANK.NS': 'Kotak Mahindra Bank', 'AXISBANK.NS': 'Axis Bank', 'MARUTI.NS': 'Maruti Suzuki', 'SUNPHARMA.NS': 'Sun Pharma',
  'ADANIENT.NS': 'Adani Enterprises', 'TITAN.NS': 'Titan', 'ASIANPAINT.NS': 'Asian Paints', 'WIPRO.NS': 'Wipro', 'HCLTECH.NS': 'HCLTech', 'NTPC.NS': 'NTPC',
  'ONGC.NS': 'ONGC', 'ULTRACEMCO.NS': 'UltraTech Cement', 'M&M.NS': 'Mahindra & Mahindra', 'TATASTEEL.NS': 'Tata Steel', 'JSWSTEEL.NS': 'JSW Steel',
  'POWERGRID.NS': 'Power Grid', 'COALINDIA.NS': 'Coal India', 'BAJAJFINSV.NS': 'Bajaj Finserv', 'NESTLEIND.NS': 'Nestlé India', 'TECHM.NS': 'Tech Mahindra',
  'HDFCLIFE.NS': 'HDFC Life', 'SBILIFE.NS': 'SBI Life', 'DRREDDY.NS': 'Dr Reddy\'s', 'CIPLA.NS': 'Cipla', 'GRASIM.NS': 'Grasim', 'ADANIPORTS.NS': 'Adani Ports',
  'EICHERMOT.NS': 'Eicher Motors', 'BRITANNIA.NS': 'Britannia', 'APOLLOHOSP.NS': 'Apollo Hospitals', 'TRENT.NS': 'Trent', 'BEL.NS': 'Bharat Electronics', 'HAL.NS': 'HAL'
};
const UNIVERSE = { uk: UK, us: US, eu: EU, in: IN };
module.exports = { UNIVERSE };
