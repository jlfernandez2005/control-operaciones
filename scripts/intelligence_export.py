"""Institutional analytical reports, separate evidence ledgers and draft projections."""
import io,sys
from xml.sax.saxutils import escape
from report_style import polish_workbook,page_frame,report_table

def sol(v):return None if v is None else v/100
def money(v):return '—' if v is None else f'{v:,.2f}'
DETAIL=[('date','Fecha efectiva'),('originalDate','Fecha original'),('source','Origen'),('id','ID origen'),('opId','Operación vinculada'),('concept','Concepto'),('provider','Proveedor'),('receipt','Comprobante'),('original','Rubro registrado'),('family','Familia'),('rubro','Rubro analítico'),('sub','Subrubro'),('center','Centro de costos'),('status','Estado'),('nature','Naturaleza orientativa'),('review','Por revisar'),('reference','Documento de origen'),('cents','Monto S/')]
def matrix(p):
    headers=[p['dimensions'][p['filters']['row']],*p['columns'],'Total','Pagado','Pendiente']
    rows=[[g['label'],*[sol(g['cells'].get(c)) for c in p['columns']],sol(g['cents']),sol(g['paid']),sol(g['pending'])] for g in p['groups']]
    t=p['total'];rows.append(['TOTAL',*[sol(p['totalsByColumn'].get(c)) for c in p['columns']],sol(t['cents']),sol(t['paid']),sol(t['pending'])]);return headers,rows

def detail(r):return [sol(r[k]) if k=='cents' else ('Sí' if r[k] else 'No') if k=='review' else r.get(k,'') for k,_ in DETAIL]
def supporting(p):
    if p.get('flow') is not None:yield 'Flujo mensual registrado',['Mes','Ingresos','Egresos clasificados','Resultado','Sin clasificar','Confirmado'],[[r['month'],sol(r['inflow']),sol(r['outflow']),sol(r['net']),sol(r['unclassified']),'Sí' if r['complete'] else 'No'] for r in p['flow']],{2,3,4,5}
    if p.get('incomeParts') is not None:yield 'Ingresos por partida',['Partida','Mes','Ingresos registrados'],[[r['label'],m['month'],sol(m['cents'])] for r in p['incomeParts'] for m in r['months']],{3}
    yield 'Cobertura',['Mes','Registrado','Resumen de referencia','Diferencia'],[[r['month'],r['registered'],r['reference'],r['difference']] for r in p['coverage']],{2,3,4}
    yield 'Presupuesto original',['Mes','Rubro registrado','Plan','Registrado','Disponible'],[[r['month'],r['category'],r['planned'],r['registered'],r['balance']] for r in p['plan']],{3,4,5}
    yield 'Cajas por conciliar',['Caja','Periodo','Estado','Fondo','Gastos'],[[r['num'],r['period'],r['state'],r['fund'],r['spent']] for r in p['cashReview']],{4,5}
    if p.get('comparison') is not None:yield 'Comparación anual',['Grupo','Actual','Anterior','Variación'],[[r['label'],sol(r['current']),sol(r['previous']),sol(r['difference'])] for r in p['comparison']],{2,3,4}
    if p.get('banks') is not None:yield 'EECC no acumulables',['Mes','Banco','Cuenta','Saldo inicial mes','Abonos periodo','Cargos periodo','Saldo final mes'],[[r['month'],r['bank'],r['account'],sol(r['opening']),sol(r['inflow']),sol(r['outflow']),sol(r['closing'])] for r in p['banks']],{4,5,6,7}
    if p.get('projection'):
        d=p['projection'];yield 'Proyección anual borrador',['Subrubro','Histórico meses seleccionados','Propuesta anual'],[[r['sub'],sol(r['cents']),sol(r['annual'])] for r in d['lines']]+[['EGRESOS',None,sol(d['expense'])],['INGRESOS',None,sol(d['income'])],['RESULTADO',None,sol(d['balance'])]],{2,3}
        yield 'Supuestos proyección',['Indicador','Valor'],[['Meses completos confirmados',', '.join(d['months'])],['Incremento (%)',d['growth']],['Alumnos',d['students']],['Pensión',d['fee']],['Matrícula',d['enrollment']],['Pensiones',d['payments']],['Cobranza (%)',d['collection']]],set()

def selected_months(p):
    f=p['filters'];return [f"{f['year']}-{i:02}" for i in range(1,13) if f['from'][:7]<=f"{f['year']}-{i:02}"<=f['to'][:7]]

def context(p):
    f=p['filters'];return f"{p['company']} | {f['from']} al {f['to']} | Origen: {f['source']} | {f['status'] or 'Todos los estados'} | Familia: {f['family'] or 'Todas'} | Rubro: {f['rubro'] or 'Todos'} | Búsqueda: {f['q'] or 'Todas'} | Por revisar: {f['review']} | {p['context']}"

def xlsx(p):
    from openpyxl import Workbook
    from openpyxl.styles import Font,PatternFill
    from openpyxl.utils import get_column_letter
    from openpyxl.drawing.image import Image
    from pathlib import Path
    w=Workbook();w.remove(w.active)
    def sheet(name,headers,rows,numeric,wide=False):
        s=w.create_sheet(name);n=len(headers);s.append(['SISFIA | '+name]);s.merge_cells(start_row=1,start_column=1,end_row=1,end_column=n);s.append([context(p)]);s.merge_cells(start_row=2,start_column=1,end_row=2,end_column=n);s.append(headers)
        for row in rows:
            s.append(row)
            for c in s[s.max_row]:
                if isinstance(c.value,str):c.data_type='s'
                if c.column in numeric:c.number_format='#,##0.00;[Red](#,##0.00)'
        # Set text explicitly, including title and filters (formula injection protection).
        for row in s.iter_rows(min_row=1,max_row=3):
            for c in row:
                if isinstance(c.value,str):c.data_type='s'
        s.freeze_panes='B4' if wide else 'A4';s.auto_filter.ref=f'A3:{get_column_letter(n)}{max(3,s.max_row)}';
        for i,h in enumerate(headers,1):s.column_dimensions[get_column_letter(i)].width=18 if i in numeric else 46 if h in ('Concepto','Proveedor','Rubro registrado','Subrubro') or i==1 else 24
        return s
    h,rows=matrix(p);sheet('Matriz cruzada',h,rows,set(range(2,len(h)+1)),True)
    if p['filters']['detail']=='1':
        sheet('Detalle',[v for _,v in DETAIL],[detail(r) for r in p['rows']],{18})
    # A sheet per selected month, summaries are independent of selected cross columns.
    for m in selected_months(p):
        rr=[r for r in p['rows'] if r['month']==m];groups={}
        for r in rr:
            k=(r['family'],r['rubro'],r['sub']);g=groups.setdefault(k,[0,0,0]);g[0]+=r['cents'];g[1]+=r['cents'] if r['status']=='Pagado' else 0;g[2]+=r['cents'] if r['status']=='Pendiente' else 0
        sheet(m,['Familia','Rubro','Subrubro','Total','Pagado','Pendiente'],[[*k,*map(sol,v)] for k,v in sorted(groups.items())] or [['Sin registros en los filtros',None,None,None,None,None]],{4,5,6})
    for name,h,rows,numeric in supporting(p):sheet(name,h,rows,numeric)
    polish_workbook(w)
    for s in w.worksheets:s.row_dimensions[2].height=70
    output=io.BytesIO();w.save(output);sys.stdout.buffer.write(output.getvalue())

def pdf(p):
    from reportlab.lib.pagesizes import landscape,A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer,PageBreak
    styles=getSampleStyleSheet(); story=[Paragraph('SISFIA | Informe financiero cruzado',styles['Heading1']),Paragraph(escape(context(p)),styles['BodyText']),Spacer(1,8)]
    t=p['total'];story.append(Paragraph(f"Total S/ {money(sol(t['cents']))} | Pagado S/ {money(sol(t['paid']))} | Pendiente S/ {money(sol(t['pending']))} | {t['count']} líneas",styles['Heading3']))
    # Split broad matrices into bands so figures remain readable on A4.
    cols=p['columns'];bands=[cols[i:i+6] for i in range(0,len(cols),6)] or [[]]
    for band in bands:
        heads=[p['dimensions'][p['filters']['row']],*band,'Total del periodo'];rows=[[g['label'],*[money(sol(g['cells'].get(c))) for c in band],money(sol(g['cents']))] for g in p['groups']];rows.append(['TOTAL',*[money(sol(p['totalsByColumn'].get(c))) for c in band],money(sol(t['cents']))]); widths=[175]+[(750-175)/(len(heads)-1)]*(len(heads)-1);story.append(report_table(heads,rows,widths,set(range(1,len(heads)))));story.append(Spacer(1,8))
    for name,heads,rows,numeric in supporting(p):
        story.append(PageBreak());story.append(Paragraph(escape(name),styles['Heading2']));story.append(report_table(heads,[[money(v) if i+1 in numeric else v for i,v in enumerate(row)] for row in rows],[750/len(heads)]*len(heads),{i-1 for i in numeric}));
    if p['filters']['detail']=='1':
        for m in selected_months(p):
            story.append(PageBreak());story.append(Paragraph('Detalle mensual | '+escape(m),styles['Heading2']));rr=[r for r in p['rows'] if r['month']==m];
            if not rr:story.append(Paragraph('Sin registros para el mes y los filtros seleccionados.',styles['BodyText']));continue
            story.append(report_table(['Fecha','Concepto / comprobante','Proveedor','Subrubro / origen','Estado','Monto S/'],[[r['date'],r['concept']+' | '+r['receipt'],r['provider'],r['sub']+' / '+r['source']+' #'+str(r['id']),r['status'],money(sol(r['cents']))] for r in rr],[75,235,125,165,65,85],{5}))
    buf=io.BytesIO();SimpleDocTemplate(buf,pagesize=landscape(A4),leftMargin=35,rightMargin=35,topMargin=80,bottomMargin=42,title='SISFIA | Informe financiero').build(story,onFirstPage=page_frame,onLaterPages=page_frame);sys.stdout.buffer.write(buf.getvalue())
