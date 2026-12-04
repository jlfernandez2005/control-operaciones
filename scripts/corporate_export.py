"""R10.5: native documents from server-calculated, authorized commercial data."""
import io,sys
from xml.sax.saxutils import escape
PALETTES={'ocean':'176A83','navy':'263D70','forest':'25664D'}
GROUPS={'customer':'Cliente','product':'Producto','service':'Servicio'}
HEADERS=['Nombre','Documentos','Unidades netas','Venta neta (S/)','Costo registrado (S/)','Margen bruto (S/)','Margen %']
NOTE='Sin impuestos ni gastos indirectos. Los servicios no incluyen costos directos no registrados. Los documentos por grupo pueden repetirse.'
def data(p):
    rows=p['rows'];assert len(rows)<=1000
    return [[str(x['name']),x['documents'],x['units'],x['revenue']/100,x['cost']/100,x['margin']/100,x['margin']/x['revenue'] if x['revenue'] else None] for x in rows]
def title(p): return 'Rentabilidad comercial por '+GROUPS[p['group']].lower()
def corporate_xlsx(p):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter
    w=Workbook();s=w.active;s.title='Rentabilidad';s.sheet_view.showGridLines=False
    accent=PALETTES[p['palette']]
    for row,text in [(1,'SISFIA | '+p['company']),(2,title(p)),(3,p['from']+' al '+p['to']),(4,'Filtro: '+(p.get('query') or 'Todos')),(5,NOTE)]:
        s.merge_cells(start_row=row,start_column=1,end_row=row,end_column=7);c=s.cell(row,1,text);c.data_type='s';c.font=Font(name='Calibri',size=16 if row==1 else 11,bold=row<3,color='FFFFFF' if row==1 else '34475A');c.alignment=Alignment(wrap_text=True,vertical='center');s.row_dimensions[row].height=30 if row in (1,5) else 21
        if row==1:c.fill=PatternFill('solid',fgColor=accent)
    s.append(HEADERS)
    for c in s[6]:c.fill=PatternFill('solid',fgColor=accent);c.font=Font(bold=True,color='FFFFFF');c.alignment=Alignment(wrap_text=True,vertical='center')
    s.row_dimensions[6].height=30
    for record in data(p):
        s.append(record);r=s.max_row;s.cell(r,1).data_type='s'
        for c in s[r]:
            if r%2==0:c.fill=PatternFill('solid',fgColor='EEF4F7')
            c.alignment=Alignment(vertical='center',wrap_text=c.column==1)
        for col in (4,5,6):s.cell(r,col).number_format='#,##0.00;[Red](#,##0.00);0.00'
        s.cell(r,7).number_format='0.0%'
    last=s.max_row;s.auto_filter.ref=f'A6:G{last}';s.freeze_panes='B7'
    t=p['total'];s.append(['TOTAL FILTRADO',None,None,t['revenue']/100,t['cost']/100,t['margin']/100,t['margin']/t['revenue'] if t['revenue'] else None])
    for c in s[s.max_row]:c.font=Font(bold=True,color='FFFFFF');c.fill=PatternFill('solid',fgColor=accent)
    for col in (4,5,6):s.cell(s.max_row,col).number_format='#,##0.00;[Red](#,##0.00);0.00'
    s.cell(s.max_row,7).number_format='0.0%'
    for i,v in enumerate([46,15,17,20,22,20,14],1):s.column_dimensions[get_column_letter(i)].width=v
    s.sheet_properties.pageSetUpPr.fitToPage=True;s.page_setup.orientation='landscape';s.page_setup.fitToWidth=1;s.page_setup.fitToHeight=0;s.print_title_rows='1:6'
    out=io.BytesIO();w.save(out);sys.stdout.buffer.write(out.getvalue())
def corporate_pdf(p):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, LongTable
    accent=colors.HexColor('#'+PALETTES[p['palette']]);styles=getSampleStyleSheet();small=ParagraphStyle('cell',fontName='Helvetica',fontSize=9,leading=11,textColor=colors.HexColor('#213B50'),wordWrap='CJK');h=ParagraphStyle('head',parent=small,fontName='Helvetica-Bold',textColor=colors.white)
    para=lambda v:Paragraph(escape(str(v)),small)
    fmt=lambda v:f'{v:,.2f}'
    story=[Paragraph(escape(p['company']),styles['Heading2']),Paragraph(escape(title(p)),styles['Title']),para(p['from']+' al '+p['to']+' | Filtro: '+(p.get('query') or 'Todos')),Spacer(1,10),para(NOTE),Spacer(1,12)]
    t=p['total'];kpi=Table([[para('Venta neta'),para('Costo registrado'),para('Margen bruto')],[para('S/ '+fmt(t['revenue']/100)),para('S/ '+fmt(t['cost']/100)),para('S/ '+fmt(t['margin']/100))]],colWidths=[250,250,250]);kpi.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),colors.HexColor('#EDF5F7')),('BOX',(0,0),(-1,-1),.4,accent),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7)]));story.extend([kpi,Spacer(1,14)])
    body=[[Paragraph(escape(x),h) for x in HEADERS]]
    for row in data(p):body.append([para(row[0]),str(row[1]),str(row[2]),fmt(row[3]),fmt(row[4]),fmt(row[5]),'—' if row[6] is None else f'{row[6]:.1%}'])
    if len(body)==1:body.append([para('Sin registros'),'—','—','—','—','—','—'])
    table=LongTable(body,colWidths=[245,67,75,103,105,100,60],repeatRows=1);table.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),accent),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#F0F5F8')]),('FONTNAME',(0,1),(-1,-1),'Helvetica'),('FONTSIZE',(0,1),(-1,-1),9),('ALIGN',(1,1),(-1,-1),'RIGHT'),('VALIGN',(0,0),(-1,-1),'TOP'),('BOTTOMPADDING',(0,0),(-1,-1),7),('TOPPADDING',(0,0),(-1,-1),7)]));story.append(table)
    out=io.BytesIO()
    def footer(c,d):
        c.setStrokeColor(accent);c.line(35,34,807,34);c.setFont('Helvetica',8);c.setFillColor(accent);c.drawString(35,20,'SISFIA ERP · Intiva EDTECH | Informe interno');c.drawRightString(807,20,'Página '+str(d.page))
    SimpleDocTemplate(out,pagesize=landscape(A4),leftMargin=35,rightMargin=35,topMargin=25,bottomMargin=45,title='SISFIA | '+title(p)).build(story,onFirstPage=footer,onLaterPages=footer);sys.stdout.buffer.write(out.getvalue())
