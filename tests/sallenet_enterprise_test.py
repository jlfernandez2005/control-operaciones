import sys, unittest, pathlib, tempfile
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts'))
from sallenet_enterprise import summary_parse, parse_pdf
class Sallenet(unittest.TestCase):
    def test_summary(self):
        t='RESUMEN DE INGRESOS POR CONCEPTO\nDEL 2026-01-01 AL 2026-01-31\nCUOTA DE INGRESO\nCuota 2026   10\nTOTAL   10.00\nPENSIÓN\nPension Marzo 2025   175\nTOTAL   175.00\nTOTAL GENERAL   185.00'
        p=summary_parse(t);self.assertEqual(p['total'],18500);self.assertEqual(p['rows'][1]['category'],'Pensiones años anteriores')
        with self.assertRaises(ValueError):summary_parse(t.replace('185.00','195.00'))
        with self.assertRaises(ValueError):summary_parse(t.replace('TOTAL   10.00','TOTAL   11.00'))
    def test_real_documents(self):
        import os
        d=os.environ.get('SALLENET_FIXTURES')
        if not d:self.skipTest('Proporcionar carpeta privada de PDFs reales para prueba de aceptación')
        a,b,c=[parse_pdf(pathlib.Path(d)/n) for n in ['en26.pdf','detalle cobranza nov26.pdf','ej deudores.pdf']]
        self.assertEqual(a['total'],11824825);self.assertEqual((b['total'],b['payment_count'],b['day_count'],b['missing_code']),(16941750,474,25,6));self.assertEqual((c['total'],c['student_count'],len(c['rows'])),(15400000,211,442))
        self.assertEqual(sum(x['cents'] for x in c['rows'] if x['due'].startswith('2026')),15260000)
        self.assertEqual(sum(x['cents'] for x in b['rows'] if x['category']=='Pensiones años anteriores'),280000)
if __name__=='__main__':unittest.main()
