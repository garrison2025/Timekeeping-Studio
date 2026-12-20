"""Build the four reviewed, dependency-free-at-runtime Timekeeping Studio PDFs."""
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import sys
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

DEST = Path(sys.argv[1] if len(sys.argv) > 1 else 'out')
DEST.mkdir(exist_ok=True, parents=True)
W, H = letter
L, R = 42, 570
INK = colors.HexColor('#12223a')
MUTED = colors.HexColor('#465773')
RULE = colors.HexColor('#8a97a8')
LIGHT = colors.HexColor('#edf1f6')
WEEK = ('Mon','Tue','Wed','Thu','Fri','Sat','Sun')

def line(c, x, y, ex, ey, color=RULE, width=.5):
    c.setStrokeColor(color); c.setLineWidth(width); c.line(x,y,ex,ey)

def txt(c, s, x, y, size=9, bold=False, color=INK):
    c.setFont('Helvetica-Bold' if bold else 'Helvetica',size)
    c.setFillColor(color); c.drawString(x,y,s)

def panel(c, y, h):
    c.setFillColor(LIGHT); c.rect(L,y-h,R-L,h,stroke=0,fill=1)

def top(c, title, label, subtitle):
    c.setTitle(title); c.setSubject(label); c.setAuthor('')
    txt(c, label.upper(),L,744,9,True,MUTED)
    txt(c,title,L,710,29,True)
    txt(c,subtitle,L,688,9.5,False,MUTED)
    line(c,L,675,R,675,INK,1.1)

def pair(c,y,a,b):
    for x,t,end in ((L,a,290),(322,b,R)):
        txt(c,t,x,y,8,True,MUTED); line(c,x,y-17,end,y-17)

def table(c, top_y, columns, items, height, font=9):
    x=[L]
    for _, width in columns: x.append(x[-1]+width)
    assert x[-1]==R
    panel(c,top_y,height)
    y=top_y-height
    for (label,_), left in zip(columns,x): txt(c,label,left+7,y+(height-font)/2+1,font,True)
    for row in items:
        line(c,L,y,R,y); y -= height
        for i,value in enumerate(row):
            if value: txt(c,value,x[i]+7,y+(height-font)/2+1,font)
    line(c,L,top_y,R,top_y)
    line(c,L,y,R,y)
    for vx in x: line(c,vx,top_y,vx,y)
    return y

def note_lines(c,y,n):
    txt(c,'Notes',L,y,8,True,MUTED)
    for i in range(n):
        line(c,L,y-19*(i+1),R,y-19*(i+1))

def sign(c,y):
    for x,end,label in [(L,252,'Employee signature'),(270,482,'Supervisor signature'),(500,R,'Date')]:
        line(c,x,y,end,y)
        txt(c,label,x,y-13,8,False,MUTED)

def footer(c,n,total):
    line(c,L,49,R,49)
    c.setFillColor(MUTED); c.setFont('Helvetica',8)
    c.drawRightString(R,36,f'{n} / {total}')

def create(name):
    return canvas.Canvas(str(DEST/name),pagesize=letter,pageCompression=1,invariant=1)

def shift_form(kind):
    is_two=kind=='biweekly'
    name=f'printable-{kind}-timesheet-blank.pdf'
    c=create(name)
    top(c,'Biweekly timesheet' if is_two else 'Weekly timesheet','Blank work record',
        'Keep each workweek separate when totaling hours.' if is_two else
        'Enter your actual start, end and unpaid meal minutes for each date.')
    pair(c,651,'Company','Employee')
    pair(c,610,'Department','Pay period start / end')
    cols=[('Day',51),('Date',68),('Time in',65),('Time out',65),('Unpaid meal',82),
          ('Hours',67),('Project / client',130)]
    if is_two:
        txt(c,'Week 1',L,568,11,True)
        y=table(c,554,cols,[(d,) for d in WEEK]+[('Total',)],20,8.5)
        txt(c,'Week 2',L,y-20,11,True)
        y=table(c,y-30,cols,[(d,) for d in WEEK]+[('Total',)],20,8.5)
        pair(c,y-21,'Total hours for the two weeks','Unpaid meal total (optional)')
        sign(c,98)
    else:
        y=table(c,567,cols,[(d,) for d in WEEK]+[('Total',)],35,9)
        note_lines(c,y-29,3)
        txt(c,'For overnight shifts, use the start date and note the following-day finish.',L,145,9,False,MUTED)
        sign(c,92)
    footer(c,1,1); c.showPage(); c.save()

def month():
    c=create('printable-monthly-timesheet-blank.pdf')
    top(c,'Monthly timesheet','Blank work record',
        'Record one daily total. Leave dates that do not occur this month blank.')
    pair(c,654,'Company','Employee')
    pair(c,618,'Department','Month / year')
    cols=[('Day',36),('Time in',69),('Time out',72),('Unpaid meal',89),('Hours',67),('Project / notes',195)]
    y=table(c,590,cols,[(str(n),) for n in range(1,32)]+[('Total',)],14.5,8)
    assert y>105
    sign(c,83); footer(c,1,1); c.showPage(); c.save()

def chart():
    c=create('payroll-minutes-to-decimal-conversion-chart.pdf')
    top(c,'Minutes to decimal hours','Quick reference',
        'Divide minutes by 60, then display to two decimals. Keep original minutes in the time record.')
    cols=[('Min',58),('Hours',74)]*4
    def dec(n): return str((Decimal(n)/Decimal(60)).quantize(Decimal('0.00'),rounding=ROUND_HALF_UP))
    rows=[]
    for i in range(1,16):
        values=[]
        for n in (i,i+15,i+30,i+45): values.extend([str(n),dec(n)])
        rows.append(values)
    y=table(c,645,cols,rows,22,9.5)
    txt(c,'Reading the chart',L,y-36,12,True)
    txt(c,'Example: 8 hours and 15 minutes = 8 + 0.25 = 8.25 hours.',L,y-59,10)
    txt(c,'Rounding to an increment is a separate choice:',L,y-85,10,True)
    txt(c,'5 minutes = 0.0833... h    |    6 minutes = 0.10 h    |    15 minutes = 0.25 h',L,y-106,10)
    txt(c,'This chart is a conversion reference, not a rounding or workplace pay policy.',L,y-130,9,False,MUTED)
    footer(c,1,1); c.showPage(); c.save()

if __name__=='__main__':
    shift_form('weekly'); shift_form('biweekly'); month(); chart()
