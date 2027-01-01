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

// Extra large companies used by the sector deep-dives (not the twice-daily swing scan), so every sector —
// property, utilities, telecoms, materials, staples — has plenty of UK, European and US peers to compare.
const UK_X = {
  'LAND.L': 'Landsec', 'BLND.L': 'British Land', 'SGRO.L': 'Segro', 'LMP.L': 'LondonMetric', 'DLN.L': 'Derwent London', 'BBOX.L': 'Tritax Big Box', 'GPE.L': 'Great Portland Estates',
  'SAFE.L': 'Safestore', 'BYG.L': 'Big Yellow', 'PHP.L': 'Primary Health Properties', 'SHC.L': 'Shaftesbury Capital', 'UU.L': 'United Utilities', 'SVT.L': 'Severn Trent', 'DRX.L': 'Drax',
  'PNN.L': 'Pennon', 'ITV.L': 'ITV', 'RMV.L': 'Rightmove', 'AAF.L': 'Airtel Africa', 'HBR.L': 'Harbour Energy', 'CRDA.L': 'Croda', 'JMAT.L': 'Johnson Matthey', 'EDV.L': 'Endeavour Mining',
  'TATE.L': 'Tate & Lyle', 'GRG.L': 'Greggs', 'BRBY.L': 'Burberry', 'GAW.L': 'Games Workshop', 'HIK.L': 'Hikma', 'CTEC.L': 'ConvaTec', 'QQ.L': 'QinetiQ', 'CHG.L': 'Chemring', 'BAB.L': 'Babcock',
  'WEIR.L': 'Weir', 'RTO.L': 'Rentokil', 'IMI.L': 'IMI', 'HSX.L': 'Hiscox', 'PHNX.L': 'Phoenix', 'MNG.L': 'M&G', 'LSEG.L': 'LSEG'
};
const EU_X = {
  'VNA.DE': 'Vonovia', 'URW.PA': 'Unibail-Rodamco-Westfield', 'LEG.DE': 'LEG Immobilien', 'GFC.PA': 'Gecina', 'LI.PA': 'Klépierre', 'MRL.MC': 'Merlin Properties', 'COL.MC': 'Colonial',
  'WDP.BR': 'WDP', 'AED.BR': 'Aedifica', 'CAST.ST': 'Castellum', 'EOAN.DE': 'E.ON', 'RWE.DE': 'RWE', 'ENGI.PA': 'Engie', 'EDP.LS': 'EDP', 'ORSTED.CO': 'Ørsted', 'ELE.MC': 'Endesa',
  'VIE.PA': 'Veolia', 'RED.MC': 'Redeia', 'TRN.MI': 'Terna', 'SRG.MI': 'Snam', 'ORA.PA': 'Orange', 'TEF.MC': 'Telefónica', 'KPN.AS': 'KPN', 'TELIA.ST': 'Telia', 'UMG.AS': 'Universal Music',
  'ENI.MI': 'Eni', 'EQNR.OL': 'Equinor', 'REP.MC': 'Repsol', 'GALP.LS': 'Galp', 'HEI.DE': 'Heidelberg Materials', 'SIKA.SW': 'Sika', 'HOLN.SW': 'Holcim', 'UPM.HE': 'UPM', 'AKZA.AS': 'Akzo Nobel',
  'GIVN.SW': 'Givaudan', 'NHY.OL': 'Norsk Hydro', 'BOL.ST': 'Boliden', 'CA.PA': 'Carrefour', 'BEI.DE': 'Beiersdorf', 'HEN3.DE': 'Henkel', 'CARL-B.CO': 'Carlsberg', 'KRZ.IR': 'Kerry',
  'ALC.SW': 'Alcon', 'LONN.SW': 'Lonza', 'SHL.DE': 'Siemens Healthineers', 'FRE.DE': 'Fresenius', 'UCB.BR': 'UCB', 'GMAB.CO': 'Genmab', 'ARGX.BR': 'argenx', 'COLO-B.CO': 'Coloplast',
  'CAP.PA': 'Capgemini', 'STMPA.PA': 'STMicroelectronics', 'DSY.PA': 'Dassault Systèmes', 'NEM.DE': 'Nemetschek', 'ERIC-B.ST': 'Ericsson', 'BESI.AS': 'BE Semiconductor',
  'DBK.DE': 'Deutsche Bank', 'CBK.DE': 'Commerzbank', 'ACA.PA': 'Crédit Agricole', 'GLE.PA': 'Société Générale', 'NDA-FI.HE': 'Nordea', 'DANSKE.CO': 'Danske Bank', 'KBC.BR': 'KBC',
  'ABN.AS': 'ABN AMRO', 'G.MI': 'Generali', 'HNR1.DE': 'Hannover Re', 'SREN.SW': 'Swiss Re', 'SAND.ST': 'Sandvik', 'KNEBV.HE': 'Kone', 'LR.PA': 'Legrand', 'PRY.MI': 'Prysmian',
  'VWS.CO': 'Vestas', 'WRT1V.HE': 'Wärtsilä', 'ASSA-B.ST': 'Assa Abloy', 'MTX.DE': 'MTU Aero Engines', 'HO.PA': 'Thales', 'LDO.MI': 'Leonardo', 'SAAB-B.ST': 'Saab', 'AM.PA': 'Dassault Aviation',
  'KOG.OL': 'Kongsberg', 'HAG.DE': 'Hensoldt', 'RMS.PA': 'Hermès', 'KER.PA': 'Kering', 'PUM.DE': 'Puma', 'P911.DE': 'Porsche', 'RNO.PA': 'Renault', 'CON.DE': 'Continental', 'ZAL.DE': 'Zalando',
  'HM-B.ST': 'H&M', 'MONC.MI': 'Moncler', 'AC.PA': 'Accor'
};
const US_X = {
  PLD: 'Prologis', AMT: 'American Tower', EQIX: 'Equinix', O: 'Realty Income', SPG: 'Simon Property', PSA: 'Public Storage', WELL: 'Welltower', DLR: 'Digital Realty', CCI: 'Crown Castle',
  VICI: 'VICI Properties', AVB: 'AvalonBay', EQR: 'Equity Residential', CBRE: 'CBRE', EXR: 'Extra Space Storage', INVH: 'Invitation Homes', DUK: 'Duke Energy', SO: 'Southern Company',
  D: 'Dominion Energy', AEP: 'American Electric Power', SRE: 'Sempra', EXC: 'Exelon', XEL: 'Xcel Energy', PCG: 'PG&E', ED: 'Con Edison', PEG: 'PSEG', T: 'AT&T', VZ: 'Verizon',
  TMUS: 'T-Mobile US', CMCSA: 'Comcast', CHTR: 'Charter', EA: 'Electronic Arts', TTWO: 'Take-Two', SLB: 'SLB', OXY: 'Occidental', EOG: 'EOG Resources', PSX: 'Phillips 66',
  MPC: 'Marathon Petroleum', KMI: 'Kinder Morgan', WMB: 'Williams', HAL: 'Halliburton', SHW: 'Sherwin-Williams', FCX: 'Freeport-McMoRan', NEM: 'Newmont', APD: 'Air Products', ECL: 'Ecolab',
  DOW: 'Dow', NUE: 'Nucor', VMC: 'Vulcan Materials', MLM: 'Martin Marietta', CTVA: 'Corteva', PM: 'Philip Morris', MO: 'Altria', MDLZ: 'Mondelez', CL: 'Colgate-Palmolive',
  KMB: 'Kimberly-Clark', GIS: 'General Mills', KHC: 'Kraft Heinz', TGT: 'Target', KR: 'Kroger', BMY: 'Bristol-Myers Squibb', CVS: 'CVS Health', CI: 'Cigna', ELV: 'Elevance Health',
  MDT: 'Medtronic', SYK: 'Stryker', BSX: 'Boston Scientific', ZTS: 'Zoetis', HCA: 'HCA Healthcare', DHR: 'Danaher', PGR: 'Progressive', CB: 'Chubb', MMC: 'Marsh McLennan', ICE: 'ICE',
  CME: 'CME Group', PNC: 'PNC', USB: 'U.S. Bancorp', KKR: 'KKR', BX: 'Blackstone', APO: 'Apollo', NOC: 'Northrop Grumman', GD: 'General Dynamics', LHX: 'L3Harris', HII: 'Huntington Ingalls',
  TDG: 'TransDigm', WM: 'Waste Management', RSG: 'Republic Services', PWR: 'Quanta Services', EMR: 'Emerson', ITW: 'Illinois Tool Works', MMM: '3M', FDX: 'FedEx', CSX: 'CSX', NSC: 'Norfolk Southern',
  URI: 'United Rentals', JCI: 'Johnson Controls', CARR: 'Carrier', TT: 'Trane', HWM: 'Howmet', IBM: 'IBM', ACN: 'Accenture', WDAY: 'Workday', FTNT: 'Fortinet', ZS: 'Zscaler', HPQ: 'HP',
  ON: 'ON Semiconductor', NXPI: 'NXP', MCHP: 'Microchip', TER: 'Teradyne', TJX: 'TJX', ROST: 'Ross Stores', CMG: 'Chipotle', MAR: 'Marriott', HLT: 'Hilton', RCL: 'Royal Caribbean',
  CCL: 'Carnival', GM: 'General Motors', F: 'Ford', ORLY: "O'Reilly Automotive", AZO: 'AutoZone', LULU: 'Lululemon', YUM: 'Yum! Brands'
};
const SECTOR_UNIVERSE = { uk: { ...UK, ...UK_X }, eu: { ...EU, ...EU_X }, us: { ...US, ...US_X } };
delete SECTOR_UNIVERSE.uk['SGLN.L']; delete SECTOR_UNIVERSE.us.GLD;   // funds, not companies
const UNIVERSE = { uk: UK, us: US, eu: EU, in: IN };
module.exports = { UNIVERSE, SECTOR_UNIVERSE };
