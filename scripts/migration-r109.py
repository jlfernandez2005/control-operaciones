#!/usr/bin/env python3
"""Create and validate an isolated SQLite migration candidate; never connect to Turso."""
import argparse, pathlib, sqlite3, os, sys, json, subprocess, shutil
from importlib.util import spec_from_file_location,module_from_spec
from contextlib import closing
sys.dont_write_bytecode=True
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=spec_from_file_location('recovery_r108',ROOT/'scripts/recovery-r108.py');rec=module_from_spec(spec);spec.loader.exec_module(rec)
def run(a):
 src=a.source.resolve(strict=True);dst=a.destination.resolve();out=a.evidence.resolve()
 if len({src,dst,out})!=3 or dst.suffix!='.db' or out.suffix!='.json' or dst.is_relative_to(ROOT) or out.is_relative_to(ROOT):raise ValueError('Origen, destino .db y evidencia .json distintos; destino y evidencia fuera del repositorio.')
 if dst.exists() or out.exists() or any(pathlib.Path(str(dst)+s).exists() for s in ('-wal','-shm','-journal')):raise ValueError('El destino y la evidencia deben ser nuevos.')
 if (ROOT/'.env').exists():raise ValueError('Retira la configuración .env del clon de ensayo antes de continuar.')
 if any(os.environ.get(k) for k in ('TURSO_DATABASE_URL','TURSO_AUTH_TOKEN','RENDER','RENDER_SERVICE_ID')):raise ValueError('Utiliza una sesión local sin variables de producción.')
 node=shutil.which('node');
 if not node:raise ValueError('Node.js 22 no está disponible.')
 # Minimal environment; no secrets, dotenv override or Node preload options.
 env={k:v for k,v in os.environ.items() if k.upper() in {'PATH','SYSTEMROOT','WINDIR','SYSTEMDRIVE','TEMP','TMP','TMPDIR','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','COMSPEC','PATHEXT','LANG','LC_ALL'}}
 if subprocess.check_output([node,'-p','process.versions.node.split(".")[0]'],text=True,env=env).strip()!='22':raise ValueError('Se requiere Node.js 22.')
 if json.loads((ROOT/'package.json').read_text(encoding='utf-8'))['version']!='6.2.0-pilot.10':raise ValueError('Instala R10.9 primero.')
 os.umask(0o077)
 with closing(rec.source(src)) as c:
  rec.integrity(c)
  fd=os.open(dst,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600);os.close(fd)
  d=sqlite3.connect(dst)
  try:c.backup(d);d.execute('PRAGMA journal_mode=DELETE');d.commit()
  finally:d.close()
 env['DB_PATH']=str(dst)
 p=subprocess.run([node,'server/db.js','--init'],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180)
 if p.returncode:raise ValueError('La inicialización de la copia falló. No utilices el destino parcial; el origen no se escribió.')
 # Normalize journal mode only on the new candidate after Node has closed it.
 d=sqlite3.connect(dst)
 try:d.execute('PRAGMA journal_mode=DELETE');d.commit()
 finally:d.close()
 with closing(rec.source(src)) as c,closing(rec.source(dst)) as d:report=rec.compare(c,d,True)
 report['candidateOnly']=True;report['limitations'].append('No despliega ni restaura en Turso; no verifica claves ni pruebas funcionales sobre la copia.')
 with out.open('x',encoding='utf-8') as f:json.dump(report,f,indent=2,ensure_ascii=False)
 print('Ensayo local:', 'COINCIDE' if report['matches'] else 'DIFERENCIAS: revisar', '· tablas:',len(report['tables']))
 return 0 if report['matches'] else 2
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=pathlib.Path);p.add_argument('destination',type=pathlib.Path);p.add_argument('evidence',type=pathlib.Path);a=p.parse_args()
 try:sys.exit(run(a))
 except (OSError,ValueError,sqlite3.Error,subprocess.SubprocessError) as e:sys.exit('DETENIDO: '+str(e))
