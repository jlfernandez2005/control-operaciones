import unittest,sys,io,os,base64,json,subprocess,csv
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from bank_tabular import parse_tabular
from treasury_io import bank_category,parse
class BankTabular(unittest.TestCase):
    def setUp(self):self.data=Path('public/plantilla-eecc.csv').read_bytes()
    def test_csv(self):
        d=parse_tabular(self.data,'test.csv',bank_category);self.assertEqual((d['opening'],d['inflow'],d['outflow'],d['closing']),(10000,5000,2000,13000));self.assertEqual(len(d['rows']),2)
    def test_corrupt(self):
        for a,b in [(b'130.00',b'131.00'),(b'PEN',b'USD'),(b'2026-07-02',b'2026-08-02'),(b'50.00,0.00',b'50.00,2.00')]:
            with self.assertRaises(ValueError):parse_tabular(self.data.replace(a,b,1),'test.csv',bank_category)
    def test_xlsx(self):
        from openpyxl import Workbook
        w=Workbook();s=w.active
        for r in csv.reader(io.StringIO(self.data.decode())):s.append(r)
        buf=io.BytesIO();w.save(buf);d=parse_tabular(buf.getvalue(),'test.xlsx',bank_category);self.assertEqual(d['closing'],13000)
        s['D11']='=50';buf=io.BytesIO();w.save(buf)
        with self.assertRaises(ValueError):parse_tabular(buf.getvalue(),'test.xlsx',bank_category)
    def test_worker(self):
        p={'name':'test.csv','data':base64.b64encode(self.data).decode()};r=subprocess.run([sys.executable,'scripts/finance_io.py','treasury-preview'],input=json.dumps(p).encode(),capture_output=True,check=True);self.assertEqual(json.loads(r.stdout)['closing'],13000)
    def test_original_bank_pdfs(self):
        root=os.environ.get('SISFIA_BANK_TEST_DIR')
        if not root:self.skipTest('Estados reales no incluidos en repositorio')
        for name,totals in [('EECC INTERBANK JULIO2026.pdf',(2364405,1417401,2016093,1765713,60)),('EECC NOE ZEVALLOS JULIO.pdf',(15449409,11247900,8024778,18672531,113))]:
            d=parse(Path(root)/name);self.assertEqual((d['opening'],d['inflow'],d['outflow'],d['closing'],len(d['rows'])),totals)
if __name__=='__main__':unittest.main()
