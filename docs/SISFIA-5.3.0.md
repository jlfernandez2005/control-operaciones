# SISFIA 5.3.0 | Inteligencia financiera y presupuestaria

Actualización incremental sobre SISFIA 5.2.2, con Zod 4.6.7, Vitest 5.1.2 y Vite 8.4.0. No hay cambios al esquema SQL, ni nuevas claves, ni cambios de conexión. No sustituir la base, no eliminar `data`, `.git`, `.env`, ni `package-lock.json`. El ZIP es un parche, no un proyecto autónomo.

## Instalación segura (Windows y Render)

1. En GitHub Desktop confirma que `control-operaciones` no tiene cambios pendientes. Actualiza `main` con Fetch/Pull. Cambia a la rama de pruebas `ssisfia-pruebas-v5`, actualízala y fusiona `main` en esa rama si está atrasada. NO trabajes directamente en `main`. Si hay conflictos, no los resuelvas a ciegas.
2. Confirma que `package.json` indique 5.2.2. Descomprime este ZIP en otra carpeta y copia el contenido conservando sus subcarpetas, incluidas `.github`, `docs`, `public`, `scripts`, `server`, `tests`. Acepta reemplazar solo archivos incluidos en el parche. Conserva el lock existente del repositorio.
3. Desde PowerShell abierto en el repositorio, restaura Node.js 22 y el entorno Python que ya utilizaste para 5.2.2:

```powershell
$env:Path = "C:\node-v22.23.5-win-x64;" + $env:Path
Remove-Item Env:PYTHONHOME -ErrorAction SilentlyContinue
Remove-Item Env:PYTHONPATH -ErrorAction SilentlyContinue
$env:FINANCE_PYTHON = "$env:LOCALAPPDATA\SISFIA\python313-clean\Scripts\python.exe"
node --version
& $env:FINANCE_PYTHON --version
npm.cmd install --package-lock-only --ignore-scripts
npm.cmd ci
```

Si alguna instalación falla, no hagas `npm audit fix --force`. A continuación, prueba en una base desechable. Las pruebas de integración incluidas fuerzan SQLite de prueba y eliminan las variables Turso de sus procesos. No ejecutes `npm start`, `db:init`, ni cambios de datos manuales sobre producción para validar el parche.

```powershell
npm.cmd run test:validation
npm.cmd test
npm.cmd audit
& $env:FINANCE_PYTHON -m pip_audit -r scripts/requirements-finance.txt
```

El script `test:intelligence` utiliza `python3` como los scripts históricos (Linux/CI); en Windows puedes ejecutar los dos componentes así:

```powershell
node --test tests/intelligence.test.cjs
& $env:FINANCE_PYTHON tests/bank_tabular_test.py
```

La prueba de exportación del primer comando usa `FINANCE_PYTHON` si está definido. Los PDF reales no se incluyen en el repositorio. Para probarlos localmente, colócalos en una carpeta privada fuera de GitHub y define `SISFIA_BANK_TEST_DIR` con esa ruta. Los nombres esperados son `EECC INTERBANK JULIO2026.pdf` y `EECC NOE ZEVALLOS JULIO.pdf`.

4. En GitHub Desktop confirma los archivos, incluido `package-lock.json` regenerado; no publiques credenciales, archivos bancarios ni bases. Commit y Push origin en la rama de pruebas. Comprueba GitHub Actions, incluido el nuevo test de API.
5. En Render verifica que `sisfia-pruebas-v5` se mantenga conectado a una base de pruebas separada y no a `colegio-lasalle`. Despliega esa rama. Usa datos ficticios para validar accesos, matriz, descargas, impresión y reclasificación/reversión. El servicio de producción permanece intacto.
6. Solo después de aprobar las pruebas, descarga respaldo SQLite de producción, conserva las claves de cifrado, desactiva Auto-Deploy si estuviese activado y abre el Pull Request hacia `main`. Cuando los checks estén en verde, fusiona y despliega manualmente `control-operaciones-1`. Verifica los importes, registros, acceso y módulos. Mantén la rama de pruebas. No cambies las variables Turso.

## Reportes

Abre **Rubros y reportes** desde el buscador lateral. El nuevo centro aparece al principio; los reportes anteriores permanecen debajo. Elige año, mes, trimestre, semestre, año completo o fechas personalizadas. Los botones rápidos ajustan el cruce; puedes seleccionar filas y columnas distintas de las 12 dimensiones disponibles. Los campos de mes, día, familia, rubro, subrubro, proveedor, centro, origen, estado, banco destino, naturaleza y rubro original se cruzan según el filtro. El límite de 60 columnas y 1000 grupos evita informes excesivos. El informe en pantalla muestra todos los grupos y detalle paginado; pulsar una celda permite examinar el subconjunto, no cambia los filtros de descarga. Para exportar solo un subconjunto, aplica filtros y consulta de nuevo. Los botones PDF, Excel e Imprimir usan los filtros de la última consulta; los archivos se regeneran con datos vigentes. Excel incluye la matriz, hojas de meses del rango, anexos de cobertura y, opcionalmente, detalle. PDF divide matrices extensas en bandas; incluye anexos, logos y detalle mensual opcional. Un guion indica ausencia de registros, no prueba que no haya gastos.

### Clasificación y conciliación

- Se mantienen importes en céntimos. El consolidado reproduce el total de operaciones registradas, distribuye únicamente fondos de caja válidamente vinculados (en fecha efectiva de la operación) y conserva el saldo residual. Las cajas no vinculadas se muestran aparte, nunca se agregan al consolidado. Los resúmenes mensuales son referencias, no nuevos egresos. Las fechas originales del comprobante/operación permanecen visibles.
- Los subrubros de servicios distinguen electricidad, agua, gas, internet, telefonía fija/móvil, datos y paquetes. Las reglas conservan rubros específicos registrados; cuando no hay desglose o aparecen conceptos mixtos se marca revisión. No se inventan repartos de facturas combinadas. Las categorías refinadas también están disponibles en el catálogo de rubros anterior.
- La naturaleza recurrente/variable es orientativa, no una constatación contractual. La sugerencia analítica no modifica la base. El botón Reclasificar permite elegir/editar un rubro y justificarlo; solo administrador/editor puede confirmar. El historial permite revertir el último cambio del módulo si no cambió la huella del registro ni hay otro cambio posterior. Las restricciones de cierre existentes siguen aplicando. El catálogo libre existente permite crear rubros, pero no existe un editor autónomo de jerarquías arbitrarias; la familia y el subrubro analíticos siguen reglas del código.
- Comparación del año anterior, cobertura, flujo, presupuesto y cajas se muestran separadamente. Los anexos institucionales de flujo, cobertura, presupuesto y cajas no aplican los filtros de rubro/proveedor; flujo y presupuesto son mensuales, no cortes diarios. Ingresos: solo partidas incorporadas al flujo de caja, no abonos bancarios automáticos. El historial guarda metadatos de auditoría; conserva PDF/XLSX descargado si necesitas una instantánea inalterable.
- Proyección: selecciona únicamente meses completos verificados; usa pagos del consolidado, anualiza cada subrubro con porcentaje editable y calcula ingresos potenciales con matrícula, alumnos, pensiones y cobranza. No se aprueba ni guarda un presupuesto automáticamente. Para distribuir por mes y modificar partidas utiliza Presupuesto por rubros y el módulo de flujo institucional La Salle existentes. El generador de proyección es referencial, no considera por sí solo estacionalidad, becas ni obligaciones laborales no registradas.

## Estados de cuenta

En **Bancos e ingresos / Importar documentos**, arrastra uno o varios PDF de Scotiabank, Interbank, Sallenet o resumen de ingresos, o CSV/XLSX con formato `SISFIA EECC v1`. La plantilla está en la pantalla y en `public/plantilla-eecc.csv` (datos ficticios). Usa un archivo por banco, cuenta y mes completo. CSV UTF-8 con coma y punto decimal; para Excel conserva una sola hoja, los campos y encabezados exactos, sin fórmulas, y guarda la cuenta como texto para preservar ceros. Moneda PEN. No admite automáticamente todos los diseños Excel/PDF ni estados escaneados sin texto. Los cargos y abonos se comprueban contra el saldo de cada fila y los totales de apertura y cierre. Límites: 25 MB, 100 páginas PDF, máximo 6000 movimientos y límite de almacenamiento vigente. Los archivos originales no se guardan; conserva una copia privada. Los duplicados exactos no se vuelven a registrar; reemplazos requieren confirmación y revisión, con permisos existentes. Encripta el detalle mediante las claves de SISFIA 5.2.2; la vista cruzada de EECC exige autorización de Tesorería. Los cargos de banco no se suman a las operaciones. La conciliación individual permanece en Tesorería y Administración integral.

## Verificaciones locales realizadas

- 103 pruebas anteriores (97 Node + 6 Python) y 12 nuevas (7 Node + 5 Python) superadas: 115 en total. Sintaxis de JavaScript y scripts Python comprobada.
- Dos PDF históricos comprobados: Interbank, 60 movimientos, saldo inicial S/ 23,644.05, abonos S/ 14,174.01, cargos S/ 20,160.93, saldo final S/ 17,657.13. Scotiabank, 113 movimientos, saldo inicial S/ 154,494.09, abonos S/ 112,479.00, cargos S/ 80,247.78, saldo final S/ 186,725.31. No se incluyen los PDF reales en el ZIP.
- Se generaron PDF y XLSX de prueba con datos sintéticos; el PDF fue renderizado e inspeccionado. Se verificaron los cruces, importes, caja vinculada, filtros, fórmulas maliciosas en importación y saldos inconsistentes.
- No se ejecutaron pruebas Vitest/API de esta versión, ni auditorías npm/Python nuevas, por falta de dependencias Node instaladas en el entorno de preparación. La prueba `intelligence-api.test.js` se integra a CI para validar autenticación, importes y reversión. La validación en navegador y contra Turso de pruebas sigue pendiente. No se ha publicado ni desplegado, ni consultado o modificado la base real.
