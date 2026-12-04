"""Synthetic export regression test; no customer or production data."""
import io,sys,json,subprocess,pathlib,unittest
from openpyxl import load_workbook
SCRIPT=pathlib.Path(__file__).resolve().parent.parent/'scripts'/'corporate_export.py'
PAYLOAD={'company':'Demo & compañía','palette':'ocean','group':'customer','query':'','from':'2026-01-01','to':'2026-12-04','rows':[{'id':'1','name':'=1+1','documents':1,'units':3,'revenue':10001,'cost':5000,'margin':5001},{'id':'2','name':'Cliente <prueba>','documents':1,'units':1,'revenue':200,'cost':400,'margin':-200}], 'total':{'revenue':10201,'cost':5400,'margin':4801}}
def run(mode):
    code='import sys,json;sys.path.insert(0,sys.argv[1]);from corporate_export import corporate_xlsx,corporate_pdf;globals()[sys.argv[2]](json.load(sys.stdin))'
    return subprocess.run([sys.executable,'-I','-c',code,str(SCRIPT.parent),'corporate_'+mode],input=json.dumps(PAYLOAD).encode(),capture_output=True,check=True).stdout
class CorporateTest(unittest.TestCase):
    def test_xlsx(self):
        w=load_workbook(io.BytesIO(run('xlsx')));s=w.active
        self.assertEqual(s['A7'].value,'=1+1');self.assertEqual(s['A7'].data_type,'s');self.assertEqual(s['F7'].value,50.01);self.assertEqual(s['F8'].value,-2);self.assertEqual(s['F9'].value,48.01);self.assertEqual(s.freeze_panes,'B7')
    def test_pdf(self):
        p=run('pdf');self.assertTrue(p.startswith(b'%PDF-'));self.assertTrue(p.rstrip().endswith(b'%%EOF'));self.assertGreater(len(p),1000)
if __name__=='__main__':unittest.main()
