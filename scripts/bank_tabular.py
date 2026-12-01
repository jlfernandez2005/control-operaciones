"""Strict normalized bank statement import (not a generic guesser). PEN, one account and month."""
import csv,io,re,datetime,calendar,zipfile
from decimal import Decimal,InvalidOperation

def text(v):return '' if v is None else str(v).strip()
def amount(v,nonnegative=False):
    if isinstance(v,bool) or not re.fullmatch(r'-?\d+(?:\.\d{1,2})?',text(v)):raise ValueError('Importe inválido: usa soles, punto decimal y hasta dos decimales.')
    d=Decimal(text(v));n=int(d*100)
    if abs(n)>99999999999 or nonnegative and n<0:raise ValueError('Importe fuera de rango.')
    return n

def extract(data,name):
    if name.lower().endswith('.csv'):
        s=data.decode('utf-8-sig');out=[]
        for r in csv.reader(io.StringIO(s)):
            if len(out)>=6011 or len(r)>8:raise ValueError('CSV fuera de límites.')
            out.append(r)
        return out
    if not name.lower().endswith('.xlsx'):raise ValueError('Formato bancario no reconocido.')
    from openpyxl import load_workbook
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entries=z.infolist()
        if len(entries)>500 or sum(i.file_size for i in entries)>60_000_000 or any(i.file_size>30_000_000 for i in entries):raise ValueError('Excel demasiado extenso.')
    w=load_workbook(io.BytesIO(data),read_only=True,data_only=False,keep_links=False)
    try:
        if len(w.sheetnames)!=1:raise ValueError('Usa una sola hoja por estado de cuenta.')
        ws=w.active
        if ws.max_row is None or ws.max_column is None or ws.max_row>6011 or ws.max_column>8:raise ValueError('Dimensiones de Excel no admitidas.')
        out=[]
        for row in ws.iter_rows():
            if any(c.data_type=='f' for c in row):raise ValueError('Convierte las fórmulas del estado a valores.')
            out.append([c.value for c in row])
        return out
    finally:w.close()

def parse_tabular(data,name,category):
    rows=extract(data,name)
    if len(rows)>6011 or len(rows)<11 or any(len(r)>8 or any(len(text(v))>500 for v in r) for r in rows):raise ValueError('Estado tabular fuera de límites.')
    def trim(row):
        row=list(map(text,row))
        while row and not row[-1]:row.pop()
        return row
    rows=[trim(r) for r in rows]
    fields=['Banco','Cuenta','Periodo','Moneda','Saldo inicial','Total abonos','Total cargos','Saldo final']
    if rows[0]!=['SISFIA EECC v1'] or any(len(rows[i])!=2 or rows[i][0]!=k for i,k in enumerate(fields,1)):raise ValueError('Usa la plantilla SISFIA EECC v1.')
    bank,account,month,currency,opening,ins,outs,closing=[rows[i][1] for i in range(1,9)]
    if not re.fullmatch(r'[\w .-]{2,60}',bank) or not re.fullmatch(r'[\d-]{4,40}',account) or currency!='PEN' or not re.fullmatch(r'20\d\d-(0[1-9]|1[0-2])',month):raise ValueError('Banco, cuenta, mes o moneda inválidos. Solo PEN.')
    opening=amount(opening);ins=amount(ins,True);outs=amount(outs,True);closing=amount(closing)
    if rows[9]!=['Fecha','Concepto','Referencia','Abono','Cargo','Saldo']:raise ValueError('Encabezados de movimientos inválidos.')
    out=[];prev=opening;prevdate='';sum_in=sum_out=0
    for i,r in enumerate(rows[10:],11):
        if not r:continue
        if len(r)!=6:raise ValueError(f'Fila {i}: faltan columnas.')
        dt,concept,ref,a,b,s=r
        if re.fullmatch(r'\d{4}-\d{2}-\d{2} 00:00:00',dt):dt=dt[:10]
        if datetime.date.fromisoformat(dt).isoformat()!=dt or not dt.startswith(month+'-') or dt<prevdate or not concept:raise ValueError(f'Fila {i}: fecha o concepto inválido.')
        a=amount(a or '0',True);b=amount(b or '0',True);s=amount(s)
        if bool(a)==bool(b) or s!=prev+a-b:raise ValueError(f'Fila {i}: abono/cargo o saldo inconsistente.')
        out.append(dict(date=dt,value_date=dt,concept=concept,reference=ref,category=category(concept,a-b),cents=a-b,balance=s,source_ref=f'Fila {i}'));prev=s;prevdate=dt;sum_in+=a;sum_out+=b
    if not out or len(out)>6000 or (sum_in,sum_out,prev)!=(ins,outs,closing):raise ValueError('El estado no cuadra con los totales declarados.')
    return dict(kind='bank',month=month,account=account,bank=bank,opening=opening,closing=closing,inflow=ins,outflow=outs,total=ins-outs,rows=out,verified=True)
