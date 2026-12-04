#!/usr/bin/env python3
"""Offline SQLite rehearsal. Never writes to source or uploads data."""
import argparse, sqlite3, pathlib, hashlib, json, datetime, os, base64
EPHEMERAL={'auth_sessions','auth_attempts'}
def stop(message): raise ValueError(message)
def source(p):
 p=p.resolve(strict=True)
 if not p.is_file() or any(pathlib.Path(str(p)+s).exists() for s in ('-wal','-shm','-journal')):stop('Se requiere una copia SQLite cerrada y consistente, sin archivos de diario.')
 c=sqlite3.connect(p.as_uri()+'?mode=ro&immutable=1',uri=True);c.execute('PRAGMA query_only=ON');return c

def integrity(c):
 if list(c.execute('PRAGMA integrity_check'))!=[('ok',)]:stop('Integridad SQLite fallida.')
 if c.execute('PRAGMA foreign_key_check').fetchone():stop('Integridad referencial fallida.')
def ident(s):return '"'+s.replace('"','""')+'"'
def tables(c):return {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_libsql_%'")}
def columns(c,t):return [r[1] for r in c.execute('PRAGMA table_info('+ident(t)+')')]
def encode(x):
 if isinstance(x,bytes):return ['blob',base64.b64encode(x).decode('ascii')]
 return [type(x).__name__,x]
def fingerprint(c,t,cols):
 hashes=[]
 for row in c.execute('SELECT '+','.join(map(ident,cols))+' FROM '+ident(t)):
  hashes.append(hashlib.sha256(json.dumps([encode(x) for x in row],ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()).digest())
 h=hashlib.sha256(json.dumps(cols,ensure_ascii=False).encode())
 for x in sorted(hashes):h.update(x)
 return len(hashes),h.hexdigest()
def compare(a,b,migration=False):
 integrity(a);integrity(b);ta,tb=tables(a),tables(b)
 if not {'companies','users','ops'}<=ta or not {'companies','users','ops'}<=tb:stop('No se reconoce el esquema SISFIA.')
 if migration:ta-=EPHEMERAL;tb-=EPHEMERAL
 results=[]
 for t in sorted(ta|tb):
  if t not in ta:
   n=b.execute('SELECT count(*) FROM '+ident(t)).fetchone()[0];results.append(dict(table=t,status='new_empty' if n==0 else 'new_with_rows',targetRows=n));continue
  if t not in tb:results.append(dict(table=t,status='missing'));continue
  ca,cb=columns(a,t),columns(b,t)
  if not set(ca)<=set(cb) or (not migration and ca!=cb):results.append(dict(table=t,status='schema_mismatch'));continue
  x,y=fingerprint(a,t,ca),fingerprint(b,t,ca)
  results.append(dict(table=t,status='equal' if x==y else 'different',sourceRows=x[0],targetRows=y[0],addedColumns=sorted(set(cb)-set(ca))))
 # No missing/different/new nonempty allowed in automatic pass; new columns not validated.
 ok=all(r['status'] in ('equal','new_empty') and (migration or r['status']=='equal') for r in results)
 # Compare retained AUTOINCREMENT high water marks; new sequences may exist after migration, not silently accepted for existing tables.
 def seq(c):return dict(c.execute('SELECT name,seq FROM sqlite_sequence')) if c.execute("SELECT 1 FROM sqlite_master WHERE name='sqlite_sequence'").fetchone() else {}
 sa,sb=seq(a),seq(b);seq_ok=all(sb.get(k)==v for k,v in sa.items() if not migration or k not in EPHEMERAL) and (migration or sa==sb)
 return dict(kind='sisfia-recovery-comparison',schema=1,createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),mode='migration' if migration else 'exact',matches=ok and seq_ok,integrity='ok',sequencesMatch=seq_ok,tables=results,limitations=['Compara filas por contenido y multiplicidad, no claves criptográficas de campos cifrados.','Modo migración omite sesiones e intentos; las nuevas columnas no se certifican.','No acredita que el origen sea el respaldo más reciente ni que la aplicación funcione.'])
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=pathlib.Path);g=p.add_mutually_exclusive_group(required=True);g.add_argument('--copy',type=pathlib.Path);g.add_argument('--compare',type=pathlib.Path);p.add_argument('--migration',action='store_true');p.add_argument('--output',type=pathlib.Path,required=True);a=p.parse_args();out=a.output.resolve();src=a.source.resolve(strict=True);dst=(a.copy or a.compare).resolve()
 if src==dst or out in (src,dst) or out.exists():stop('Usa origen, destino y evidencia independientes; la evidencia debe ser nueva.')
 if a.copy and (a.migration or dst.exists() or any(pathlib.Path(str(dst)+s).exists() for s in ('-wal','-shm','-journal'))):stop('El destino de ensayo debe ser nuevo, sin archivos auxiliares.')
 os.umask(0o077)
 with source(src) as c:
  integrity(c)
  if a.copy:
   fd=os.open(dst,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600);os.close(fd)
   d=sqlite3.connect(dst)
   try:c.backup(d);d.execute('PRAGMA journal_mode=DELETE');d.commit()
   finally:d.close()
  with source(dst) as d:report=compare(c,d,a.migration)
 with out.open('x',encoding='utf-8') as f:json.dump(report,f,indent=2,ensure_ascii=False)
 print('Coincidencia de registros:',report['matches'],'· Tablas:',len(report['tables']));return 0 if report['matches'] else 2
if __name__=='__main__':
 try:raise SystemExit(main())
 except (OSError,sqlite3.Error,ValueError) as e:raise SystemExit('DETENIDO: '+str(e))
