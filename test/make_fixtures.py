"""Generates made-up bank statements in several layouts. Needs: pip install reportlab"""
import os
from reportlab.pdfgen import canvas
from reportlab.lib.pdfencrypt import StandardEncryption

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures")

def new(name, **kw):
    c = canvas.Canvas(os.path.join(OUT, name), pagesize=(595, 842), invariant=1, **kw)
    c.setFont("Helvetica", 8)
    return c

def row(c, y, cells):
    for x, s, *a in cells:
        (c.drawRightString if a else c.drawString)(x, 842 - y, s)

def debit_credit():  # Separate columns, wrapped narration below the row, two pages, wrapped header
    c = new("debit_credit.pdf")
    row(c, 40, [(40, "MEEZAN BANK LIMITED")]); row(c, 55, [(40, "Account No: 0123 4567 8901 2345"), (300, "Currency: PKR")])
    row(c, 70, [(40, "Statement period 01/03/2025 to 31/03/2025")])
    def head(y):
        row(c, y, [(40, "Date"), (100, "Value Date"), (160, "Particulars"), (330, "Cheque"), (440, "Withdrawal", 1), (500, "Deposit", 1), (560, "Balance", 1)])
        row(c, y + 9, [(330, "No."), (440, "Amount", 1), (500, "Amount", 1)])
    head(100)
    row(c, 130, [(160, "OPENING BALANCE"), (560, "50,000.00", 1)])
    data = [("03/03/2025", ["POS PURCHASE IMTIAZ SUPER", "MARKET KARACHI 4412 05/03/2025"], "", "4,250.50", "", "45,749.50"),
            ("05/03/2025", ["SALARY MARCH ACME PVT LTD"], "", "", "180,000.00", "225,749.50"),
            ("07/03/2025", ["K-ELECTRIC BILL PAYMENT", "REF 99887766"], "", "12,340.00", "", "213,409.50"),
            ("11/03/2025", ["CHEQUE CLEARING"], "10023345", "25,000.00", "", "188,409.50")]
    y = 145
    def put(d):
        nonlocal y
        row(c, y, [(40, d[0]), (100, d[0]), (160, d[1][0]), (330, d[2]), (440, d[3], 1), (500, d[4], 1), (560, d[5], 1)])
        for t in d[1][1:]:
            y += 10; row(c, y, [(160, t)])
        y += 16
    for d in data: put(d)
    row(c, 800, [(40, "Page 1 of 2")])
    c.showPage(); c.setFont("Helvetica", 8); head(60); y = 90
    put(("12/03/2025", ["ATM WITHDRAWAL GULSHAN"], "", "20,000.00", "", "168,409.50"))
    put(("30/03/2025", ["IBFT FROM ALI RAZA"], "", "", "7,500.00", "175,909.50"))
    row(c, y, [(160, "Total"), (440, "61,590.50", 1), (500, "187,500.00", 1)])
    row(c, y + 16, [(160, "Closing Balance"), (560, "175,909.50", 1)])
    c.save()

def uk_grouped():  # Date once per day, description first and amount on its last line, balance once per day
    c = new("uk_grouped.pdf")
    row(c, 40, [(40, "HSBC UK"), (300, "15 December 2024 to 14 January 2025")])
    row(c, 100, [(40, "Date"), (100, "Payment type and details"), (420, "Paid out", 1), (490, "Paid in", 1), (560, "Balance", 1)])
    row(c, 115, [(40, "14 Dec 24"), (100, "BALANCE BROUGHT FORWARD"), (560, "1,000.00", 1)])
    row(c, 130, [(40, "28 Dec 24"), (100, "VIS TESCO STORES 3021")])
    row(c, 141, [(100, "LONDON"), (420, "35.20", 1)])
    row(c, 152, [(100, "DD NETFLIX.COM"), (420, "10.99", 1), (560, "953.81", 1)])
    row(c, 163, [(40, "03 Jan 25"), (100, "CR ACME LTD")])
    row(c, 174, [(100, "WAGES"), (490, "2,100.00", 1)])
    row(c, 185, [(100, "VIS TFL TRAVEL"), (420, "8.10", 1), (560, "3,045.71", 1)])
    row(c, 196, [(100, "BALANCE CARRIED FORWARD"), (560, "3,045.71", 1)])
    c.save()

def us_sections():  # Unsigned amounts under section titles, no year in dates
    c = new("us_sections.pdf")
    row(c, 40, [(40, "CHASE"), (300, "December 14, 2024 through January 15, 2025")]); row(c, 55, [(40, "Account Number: 000000123456789")])
    row(c, 90, [(40, "DEPOSITS AND ADDITIONS")]); row(c, 105, [(40, "DATE"), (100, "DESCRIPTION"), (560, "AMOUNT", 1)])
    row(c, 120, [(40, "12/20"), (100, "Acme Corp Payroll PPD ID: 12345"), (560, "$2,400.00", 1)])
    row(c, 135, [(40, "01/03"), (100, "Zelle Payment Sam"), (560, "75.00", 1)])
    row(c, 150, [(40, "Total Deposits and Additions"), (560, "$2,475.00", 1)])
    row(c, 180, [(40, "ATM & DEBIT CARD WITHDRAWALS")]); row(c, 195, [(40, "DATE"), (100, "DESCRIPTION"), (560, "AMOUNT", 1)])
    row(c, 210, [(40, "12/22"), (100, "Card Purchase Walmart Supercenter"), (560, "$84.12", 1)])
    row(c, 225, [(40, "01/10"), (100, "Card Purchase Shell Oil"), (560, "41.00", 1)])
    c.save()

def newest_first():  # One unsigned amount column, reverse order, text centred around the row, password
    c = new("newest_first_password.pdf", encrypt=StandardEncryption("secret123", canPrint=1))
    row(c, 40, [(40, "ICICI Bank  A/c No XXXXXXXX4321  INR")])
    row(c, 80, [(40, "S No."), (80, "Transaction Date"), (170, "Transaction Remarks"), (460, "Amount (INR)", 1), (560, "Balance (INR)", 1)])
    data = [("1", "09-Apr-2025", "SWIGGY", "450.00", "10,050.00"), ("2", "05-Apr-2025", "RAHUL K", "1,500.00", "10,500.00"), ("3", "02-Apr-2025", "AIRTEL", "1,000.00", "9,000.00")]
    y = 105
    for n, d, who, a, b in data:
        row(c, y, [(170, "UPI/%s/" % who)]); row(c, y + 9, [(40, n), (80, d), (170, "payment/HDFC"), (460, a, 1), (560, b, 1)]); row(c, y + 18, [(170, "end%s" % n)])
        y += 34
    c.save()

def credit_card():
    c = new("credit_card.pdf")
    row(c, 40, [(40, "Visa Platinum   Card number 4111 **** **** 9876")]); row(c, 55, [(40, "Minimum payment £25.00   Credit limit £5,000.00   Statement date 20 May 2025")])
    row(c, 90, [(40, "Transaction date"), (130, "Posted"), (200, "Description"), (560, "Amount (£)", 1)])
    row(c, 105, [(40, "02 May"), (130, "03 May"), (200, "AMAZON UK MARKETPLACE"), (560, "23.99", 1)])
    row(c, 120, [(40, "10 May"), (130, "11 May"), (200, "PAYMENT THANK YOU"), (560, "150.00 CR", 1)])
    c.save()

def european():  # Decimal commas, no header row, signed amounts
    c = new("european.pdf")
    row(c, 40, [(40, "Kontoauszug 01.02.2025 - 28.02.2025   EUR")])
    row(c, 100, [(40, "03.02.2025"), (120, "REWE MARKT BERLIN"), (480, "-54,30", 1), (560, "1.945,70", 1)])
    row(c, 115, [(40, "14.02.2025"), (120, "GEHALT ACME GMBH"), (480, "+2.500,00", 1), (560, "4.445,70", 1)])
    c.save()

def summary_box():  # Address and totals beside each other above the table, like Monzo
    c = new("summary_box.pdf")
    row(c, 40, [(560, "01/05/2025 - 31/05/2025", 1)])
    row(c, 60, [(40, "Jo Example"), (560, "£0.00", 1)]); row(c, 75, [(560, "Total outgoings", 1)]); row(c, 68, [(560, "-£20.00", 1)])
    row(c, 120, [(40, "Date"), (120, "Description"), (460, "(GBP) Amount", 1), (560, "(GBP) Balance", 1)])
    row(c, 135, [(120, "Sam Sample (Bank Transfer)")]); row(c, 140, [(40, "09/05/2025"), (460, "-20.00", 1), (560, "5.00", 1)]); row(c, 145, [(120, "Reference: lunch")])
    row(c, 165, [(40, "08/05/2025"), (120, "TESCO"), (460, "-5.00", 1), (560, "25.00", 1)])
    c.save()

def scanned():
    c = new("scanned.pdf"); c.rect(50, 50, 400, 600, fill=1); c.save()

for f in (debit_credit, uk_grouped, us_sections, newest_first, credit_card, european, summary_box, scanned): f()
