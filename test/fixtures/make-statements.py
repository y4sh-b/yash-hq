from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
def doc(path, lines):
    c = canvas.Canvas(path, pagesize=A4); y = 800
    for ln in lines:
        if ln == 'PAGE': c.showPage(); y = 800; continue
        x = 40
        for cell in ln:
            if isinstance(cell, tuple): x, cell = cell
            c.setFont('Helvetica', 9); c.drawString(x, y, cell); x += max(70, len(cell)*5+20)
        y -= 16
    c.save()
doc('t212.pdf', [
 [(40,'Trading 212 UK Ltd')], [(40,'Monthly statement · SIPP')], [(40,'Statement period: 01/11/2026 to 30/11/2026')], [],
 [(40,'Account summary')],
 [(40,'Opening value'),(400,'£2,910.20')], [(40,'Closing value'),(400,'£3,240.50')], [(40,'Cash'),(400,'£135.50')], [],
 [(40,'Holdings as at 30/11/2026')],
 [(40,'Instrument'),(230,'ISIN'),(330,'Quantity'),(400,'Price'),(470,'Value')],
 [(40,'Rolls-Royce Holdings'),(230,'GB00B63H8491'),(330,'150'),(400,'812.00 GBX'),(470,'£1,218.00')],
 [(40,'Vanguard S&P 500 UCITS ETF'),(230,'IE00B3XXRP09'),(330,'12.5'),(400,'£94.10'),(470,'£1,176.25')],
 [(40,'NVIDIA'),(230,'US67066G1040'),(330,'4.2'),(400,'$185.00'),(470,'£710.75')],
 [(40,'Total holdings'),(470,'£3,105.00')], [],
 [(40,'Transactions')],
 [(40,'Date'),(120,'Type'),(330,'Amount')],
 [(40,'03/11/2026'),(120,'Contribution'),(330,'£200.00')],
 [(40,'03/11/2026'),(120,'Tax relief'),(330,'£50.00')],
 [(40,'10/11/2026'),(120,'Market buy NVIDIA'),(330,'£150.00')],
 [(40,'21/11/2026'),(120,'Dividend Realty Income'),(330,'£1.20')],
])
doc('nutmeg.pdf', [
 [(40,'J.P. Morgan Personal Investing (formerly Nutmeg)')], [(40,'Lifetime ISA quarterly statement')], [(40,'Valuation date 30 September 2026')], [],
 [(40,'Portfolio value'),(400,'£21,480.12')],
 [(40,'Total contributions'),(400,'£16,000.00')],
 [(40,'Government bonus'),(400,'£4,000.00')], [],
 [(40,'Your investments'),(300,'Weight'),(400,'Value')],
 [(40,'Vanguard FTSE All-World ETF'),(300,'62.0%'),(400,'£13,317.67')],
 [(40,'iShares Core UK Gilts'),(300,'18.0%'),(400,'£3,866.42')],
 [(40,'Total'),(400,'£17,184.09')], [],
 [(40,'Your payments')],
 [(40,'01 Jul 2026'),(140,'Direct debit contribution'),(400,'£333.33')],
 [(40,'01 Aug 2026'),(140,'Direct debit contribution'),(400,'£333.33')],
 [(40,'28 Aug 2026'),(140,'Government bonus'),(400,'£250.00')],
 [(40,'01 Sep 2026'),(140,'Direct debit contribution'),(400,'£333.33')],
 [(40,'30 Sep 2026'),(140,'Management fee'),(400,'(£11.20)')],
])

# Combined Nutmeg statement: ISA and Lifetime ISA in one PDF.
doc('/tmp/pdft/nutmeg-combined.pdf', [
 [(40,'Nutmeg · Your ISA and Lifetime ISA statement')], [(40,'Statement period 1 July 2026 to 30 September 2026')], [],
 [(40,'Summary')],
 [(40,'Stocks & Shares ISA'),(400,'£12,310.55')],
 [(40,'Lifetime ISA'),(400,'£21,480.12')],
 [(40,'Total'),(400,'£33,790.67')],
 [(40,'ISA allowance used this tax year'),(400,'£6,000.00')],
 'PAGE',
 [(40,'Nutmeg · Your ISA and Lifetime ISA statement')],
 [(40,'Stocks & Shares ISA · Pot: Long term')],
 [(40,'Pot value'),(400,'£12,310.55')],
 [(40,'Your investments'),(300,'Weight'),(400,'Value')],
 [(40,'Vanguard FTSE All-World ETF'),(300,'70.0%'),(400,'£8,617.39')],
 [(40,'iShares Core S&P 500'),(300,'30.0%'),(400,'£3,693.16')],
 [(40,'Total'),(400,'£12,310.55')],
 [(40,'Your payments')],
 [(40,'05 Jul 2026'),(140,'Bank transfer contribution'),(400,'£500.00')],
 [(40,'05 Aug 2026'),(140,'Bank transfer contribution'),(400,'£500.00')],
 [(40,'20 Sep 2026'),(140,'Withdrawal'),(400,'£200.00')],
 [(40,'30 Sep 2026'),(140,'Management fee'),(400,'(£8.10)')],
 [(40,'Page 2 of 3')],
 'PAGE',
 [(40,'Nutmeg · Your ISA and Lifetime ISA statement')],
 [(40,'Lifetime ISA · Pot: First home')],
 [(40,'Pot value'),(400,'£21,480.12')],
 [(40,'Your investments'),(300,'Weight'),(400,'Value')],
 [(40,'Vanguard FTSE All-World ETF'),(300,'62.0%'),(400,'£13,317.67')],
 [(40,'iShares Core UK Gilts'),(300,'38.0%'),(400,'£8,162.45')],
 [(40,'Total'),(400,'£21,480.12')],
 [(40,'Your payments')],
 [(40,'01 Jul 2026'),(140,'Direct debit contribution'),(400,'£333.33')],
 [(40,'01 Aug 2026'),(140,'Direct debit contribution'),(400,'£333.33')],
 [(40,'28 Aug 2026'),(140,'Government bonus'),(400,'£250.00')],
 [(40,'30 Sep 2026'),(140,'Management fee'),(400,'(£11.20)')],
 [(40,'Page 3 of 3')],
])
