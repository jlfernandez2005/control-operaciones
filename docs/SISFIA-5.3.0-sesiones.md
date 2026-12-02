# SISFIA 5.3.0 — Corrección de sesiones (r1)

Base: producción 5.3.0, commit a75d8c6. Aplicar en una rama de pruebas actualizada desde main. No se cambia package.json, package-lock.json, esquema, usuarios, MFA, claves ni datos de Turso.

- Las solicitudes fetch a la API, incluyendo exportaciones, detectan HTTP 401 de una sesión previamente autenticada. Login y MFA incorrectos conservan sus mensajes. HTTP 403 no causa un cierre automático.
- El servidor informa el tiempo restante de la sesión mediante X-SISFIA-Session-Remaining. Se conserva la política de 30 minutos desde la actividad registrada en servidor y máximo 8 horas. No hay sondeos automáticos que mantengan viva una sesión. Al alcanzar el plazo conocido, la pestaña oculta la información y regresa al acceso. Otra pestaña con actividad puede haber extendido la sesión del servidor; esta pestaña exige autenticación explícita de nuevo. No se sincroniza el cierre entre pestañas; las demás detectarán la revocación en su siguiente solicitud protegida o al vencer su plazo conocido.
- Salir solicita la revocación real al servidor. Una sesión ya inválida obtiene un cierre idempotente y eliminación de cookie. Si falla la conexión o el servidor, se bloquea la vista local y se informa que la revocación remota no pudo confirmarse. No se guardan datos financieros ni credenciales en sessionStorage; solo el marcador de salida. Las operaciones o archivos no guardados se descartan al volver al acceso. No se reenvían solicitudes automáticamente.
- El encabezado permite envolver el nombre institucional en pantallas de escritorio y tablet; en móviles estrechos se conserva el encabezado compacto anterior.

## Instalación y validación

1. Actualiza la rama ssisfia-pruebas-v5 con main antes de aplicar el ZIP. Comprueba que no haya cambios locales pendientes.
2. Copia el contenido de este parche sobre el repositorio. No reemplaces otros archivos.
3. Ejecuta `node --test tests/session-ui.test.cjs`, `npm.cmd test`, `npm.cmd run test:validation` y, si el entorno Python está configurado, `npm.cmd run test:intelligence`. La prueba real de API se añadió a tests/api.test.js; CI también ejecuta las nuevas pruebas unitarias.
4. En el entorno web de pruebas, inicia sesión y verifica Salir; repite tras dejar vencer la sesión por inactividad. Verifica que el acceso con código MFA incorrecto mantenga su mensaje y que el formulario de acceso aparezca al expirar una sesión. Comprueba el nombre en escritorio, exportaciones, importación en Tesorería y acceso tras recargar. No usar información privada en sandbox.
5. Revisa GitHub Actions; respalda producción; fusiona y despliega manualmente conservando las variables de Render. Ctrl+F5 para cargar los archivos actualizados. Comprueba los datos de producción antes de registrar operaciones.

Validación local en entorno de preparación: nueve pruebas unitarias simuladas del navegador y 45 pruebas estáticas aprobadas. La prueba real de API y la validación web quedan pendientes. No se desplegó ni se accedió a Turso.
