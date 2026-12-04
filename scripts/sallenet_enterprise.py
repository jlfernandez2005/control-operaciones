"""Strict, geometry-aware Sallenet PDF adapters. Monetary values are integer cents."""
import calendar, collections, datetime as dt, re, unicodedata, subprocess, json, base64, tempfile
from decimal import Decimal
from pathlib import Path
import pdfplumber

MONEY = r'\d[\d,]*(?:\.\d{1,2})?'
MONTHS = 'enero febrero marzo abril mayo junio julio agosto setiembre octubre noviembre diciembre'.split()
def norm(s): return ''.join(c for c in unicodedata.normalize('NFD',s.lower()) if unicodedata.category(c)!='Mn').strip()
def cents(s):
    if not re.fullmatch(MONEY,s): raise ValueError('Importe inválido')
    return int(Decimal(s.replace(',',''))*100)
def day(s): return dt.datetime.strptime(s,'%d/%m/%y').date().isoformat()
def kind_for(due,month): return 'Pensiones años anteriores' if due[:4]<month[:4] else 'Pensiones atrasadas' if due[:7]<month else 'Pensiones del mes' if due[:7]==month else 'Pensiones adelantadas'
def require(ok,msg):
    if not ok: raise ValueError(msg)
def group_total(rows,key):
    result=collections.Counter()
    for r in rows: result[r[key]]+=r['cents']
    return dict(result)
def summary_parse(text):
    h=re.search(r'DEL\s+(20\d\d-\d\d-\d\d)\s+AL\s+(20\d\d-\d\d-\d\d)',text,re.I)
    require(h,'Periodo ausente'); start,end=h.groups(); a,b=dt.date.fromisoformat(start),dt.date.fromisoformat(end); month=start[:7]
    require(a.day==1 and a.year==b.year and a.month==b.month and b.day==calendar.monthrange(b.year,b.month)[1],'Se requiere mes completo')
    names={'matricula':'Matrícula','pension':'Pensión','cuota de ingreso':'Cuota de ingreso','derecho de inscripcion':'Derecho de inscripción','mora':'Mora','otros ingresos':'Otros ingresos','prp':'PRP'}
    rows=[]; section=None; subtotal=0; sections=set(); declared=None
    for line in text.splitlines():
        s=line.strip(); key=norm(s)
        if not s or key.startswith(('resumen de ingresos','del ','pag.')):continue
        if key in names:
            require(section is None and key not in sections,'Sección duplicada o sin subtotal'); section=key;subtotal=0;sections.add(key);continue
        m=re.fullmatch(r'TOTAL GENERAL\s+('+MONEY+r')',s,re.I)
        if m:
            require(section is None and declared is None,'Total general fuera de lugar');declared=cents(m[1]);continue
        m=re.fullmatch(r'TOTAL\s+('+MONEY+r')',s,re.I)
        if m:
            require(section is not None and subtotal==cents(m[1]),'Subtotal por concepto no coincide');section=None;continue
        m=re.fullmatch(r'(.+?)\s{2,}('+MONEY+r')',s)
        require(m and section is not None and declared is None,'Fila o concepto de resumen no reconocido')
        label,raw=m.groups(); amount=cents(raw);due='';cat=names[section]
        if section=='pension':
            v=re.search(r'(\w+)\s+(20\d\d)$',norm(label));require(v,'Periodo de pensión ausente');mm=v[1].replace('septiembre','setiembre');require(mm in MONTHS,'Mes de pensión inválido');due=f'{v[2]}-{MONTHS.index(mm)+1:02}';cat=kind_for(due,month)
        rows.append(dict(date=end,concept=label,category=cat,cents=amount,due=due,reference='',source_ref=f'Fila {len(rows)+1}'));subtotal+=amount
    total=sum(r['cents'] for r in rows);require(rows and section is None and total==declared,'Total general del resumen no coincide')
    return dict(kind='income_summary',month=month,account='',bank='',total=total,rows=rows,verified=True)

def words_by_line(page):
    groups=[]
    for w in sorted(page.extract_words(x_tolerance=1.5,y_tolerance=2),key=lambda w:(w['top'],w['x0'])):
        if not groups or abs(w['top']-groups[-1][0]['top'])>2:groups.append([w])
        else:groups[-1].append(w)
    for g in groups:
        yield sorted(g,key=lambda w:w['x0'])

def collection_parse(path,text):
    rows=[];numbers=[];daily=collections.Counter();groups=collections.Counter();missing=0
    with pdfplumber.open(path) as pdf:
        for pi,p in enumerate(pdf.pages,1):
            scale=595.28/p.width
            for words in words_by_line(p):
                line=' '.join(w['text'] for w in words)
                if not re.match(r'^\d+\s+\d{2}/\d{2}/\d{2}\b',line):continue
                idx=int(words[0]['text']); date=day(words[1]['text']);middle=[];fields=[[] for _ in range(6)];code=''
                for w in words[2:]:
                    x=w['x0']*scale;mid=(w['x0']+w['x1'])/2*scale; t=w['text']
                    if x<135 and not middle and re.fullmatch(r'\d+',t):code=t
                    elif mid<347:middle.append(t)
                    else:
                        j=next((i for i,hi in enumerate([385,429,468,509,544,600]) if mid<hi),None);require(j is not None,f'Columna desconocida, fila {idx}');fields[j].append(t)
                m=re.search(r'(\d{2}/\d{2}/\d{2})$',middle[-1] if middle else '');require(m,f'Vencimiento inválido, fila {idx}')
                due=day(m[1]);prefix=middle.pop()[:m.start()];name=' '.join(middle+([prefix] if prefix else []));require(name,f'Nombre ausente, fila {idx}');v=[cents(''.join(x)) if x else 0 for x in fields];require(fields[-1] and sum(v[:5])==v[5],f'Importe inconsistente, fila {idx}')
                numbers.append(idx);daily[date]+=v[5];missing+=not bool(code)
                cats=['Matrícula',kind_for(due,date[:7]),'PRP','Otros ingresos','Mora']
                for j,amount in enumerate(v[:5]):
                    if amount:rows.append(dict(date=date,due=due,concept=cats[j],category=cats[j],reference=code,subject=name,subject_type='Postulante' if 'POSTULANTE' in name else 'Alumno',cents=amount,source_ref=f'Página {pi} · fila {idx}'));groups[cats[j]]+=amount
    require(numbers and numbers==list(range(1,len(numbers)+1)),'Numeración con omisiones o duplicados')
    total=sum(daily.values());month=next(iter(daily))[:7];require(all(d.startswith(month) for d in daily),'Pagos de más de un mes')
    declared=re.findall(r'^\s*Total\s+('+MONEY+r')\s*$',text,re.M);require(declared and cents(declared[-1])==total,'Total mensual no coincide')
    declared_days={day(d):cents(v) for d,v in re.findall(r'TOTALES DEL DÍA\s+(\d\d/\d\d/\d\d).*?('+MONEY+r')\s*$',text,re.M)};require(declared_days==dict(daily),'Totales diarios no coinciden')
    warnings=[]; prior=re.search(r'^\s*Pensiones años anteriores\s+('+MONEY+r')\s*$',text,re.M)
    if prior and cents(prior[1])!=groups['Pensiones años anteriores']:warnings.append('El subtotal impreso de pensiones de años anteriores difiere del detalle; se usan las filas verificadas.')
    return dict(kind='collection',month=month,account='',bank='',total=total,rows=rows,payment_count=len(numbers),day_count=len(daily),missing_code=missing,verified=True,warnings=warnings)

def debt_parse(path,text):
    dates=set(re.findall(r'ADEUDAN PENSIONES AL:\s*(\d{4}-\d\d-\d\d)',text));require(len(dates)==1,'Fecha de corte ausente o ambigua');cutoff=dates.pop();dt.date.fromisoformat(cutoff)
    rows=[];student_count=0;levels=collections.Counter();declared={};seen=set()
    with pdfplumber.open(path) as pdf:
        for pi,p in enumerate(pdf.pages,1):
            year=level=grade=None;in_table=False;scale=595.28/p.width
            for words in words_by_line(p):
                line=' '.join(w['text'] for w in words)
                m=re.fullmatch(r'NIVEL:\s*(.+?)\s+AÑO:\s*(20\d\d)',line)
                if m:level=m[1];year=m[2];grade=None;in_table=False;continue
                if line.startswith('NOMBRES MAR ABR'):
                    require(level and year,'Encabezado sin nivel o año');in_table=True;continue
                m=re.fullmatch(r'TOTAL DEUDA DEL NIVEL:\s*(.*?)\s*S/\s*('+MONEY+r')',line)
                if m:
                    require(level==m[1] and (year,level) not in declared,'Total de nivel ambiguo');declared[year,level]=cents(m[2]);in_table=False;continue
                if line.startswith('RESUMEN'):in_table=False;continue
                if not in_table:continue
                m=re.fullmatch(r'(.+?)\s+"([^"]+)"\s+DE\s+(.+)',line)
                if m:grade=m[1]+' '+m[2];require(m[3]==level,'Grado de otro nivel');continue
                if line.startswith('Pag.'):continue
                require(grade is not None,'Fila sin grado')
                name=[];amounts={}
                for w in words:
                    x=w['x0']*scale;mid=(w['x0']+w['x1'])/2*scale;t=w['text']
                    if mid<273:name.append(t);continue
                    require(re.fullmatch(MONEY,t),f'Columna de deuda inválida, página {pi}')
                    j=10 if mid>=532 else min(range(10),key=lambda i:abs(mid-(290+25.51*i)))
                    require(j not in amounts,'Dos importes en la misma columna');amounts[j]=cents(t)
                subject=' '.join(name);require(subject and 10 in amounts and sum(v for j,v in amounts.items() if j!=10)==amounts[10] and amounts[10]>0,f'Deuda individual inconsistente, página {pi}')
                key=(year,level,grade,norm(subject));require(key not in seen,'Alumno repetido dentro del mismo grado y año');seen.add(key);student_count+=1;levels[year,level]+=amounts[10]
                for j,amount in amounts.items():
                    if j<10 and amount:rows.append(dict(date=cutoff,due=f'{year}-{j+3:02}',level=level,grade=grade,subject=subject,cents=amount,source_ref=f'Página {pi} · alumno {student_count}'))
    require(rows and dict(levels)==declared,'Totales por nivel no coinciden')
    # The printed month summaries contain counts and amounts. Validate independently of per-student and level totals.
    summaries={};yr=None
    for line in text.splitlines():
        s=line.strip();m=re.fullmatch(r'RESUMEN\s*-\s*(20\d\d)',s)
        if m:yr=m[1];continue
        if s=='RESUMEN POR NIVELES':yr=None;continue
        if not yr:continue
        m=re.fullmatch(r'([A-Z]+)\s+(\d+)\s+('+MONEY+r')',s)
        if m and norm(m[1]) in MONTHS:summaries[f'{yr}-{MONTHS.index(norm(m[1]))+1:02}']=(int(m[2]),cents(m[3]))
    calc=collections.defaultdict(lambda:[0,0])
    for r in rows:calc[r['due']][0]+=1;calc[r['due']][1]+=r['cents']
    require({k:tuple(v) for k,v in calc.items()}==summaries,'Resumen de meses no coincide')
    return dict(kind='receivables',cutoff=cutoff,total=sum(r['cents'] for r in rows),student_count=student_count,rows=rows,verified=True)

def parse_pdf(path):
    text=subprocess.run(['pdftotext','-layout',str(path),'-'],capture_output=True,check=True,timeout=30).stdout.decode('utf8','strict');require(len(text)<4_000_000,'Texto demasiado extenso')
    if 'RESUMEN DE INGRESOS POR CONCEPTO' in text:return summary_parse(text)
    if 'PENSIONES PAGADAS' in text:return collection_parse(path,text)
    if 'LISTA DE ALUMNOS QUE ADEUDAN PENSIONES AL:' in text:return debt_parse(path,text)
    raise ValueError('Formato Sallenet no reconocido')

def debt_preview(payload):
    raw=base64.b64decode(payload['data'],validate=True);require(raw.startswith(b'%PDF-') and len(raw)<=25*1024*1024,'PDF inválido o mayor de 25 MB')
    with tempfile.TemporaryDirectory() as td:
        path=Path(td)/'source.pdf';path.write_bytes(raw)
        info=subprocess.run(['pdfinfo',str(path)],capture_output=True,check=True,timeout=10).stdout.decode();require(int(re.search(r'^Pages:\s+(\d+)',info,re.M)[1])<=100,'Máximo 100 páginas')
        d=parse_pdf(path);require(d['kind']=='receivables','Selecciona un reporte de deuda');require(len(d['rows'])<=6000,'Demasiadas obligaciones');print(json.dumps(d,ensure_ascii=False))
