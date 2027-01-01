# Seguimiento y pendientes de la app GEMA

Revisión del 30/12/2026. Referencias locales del repositorio, sin verificar qué versión está instalada en cada teléfono. Actualizar esta lista al modificar inventario, checklists, permisos o cierres. Para cerrar un pendiente, anotar la versión móvil, la prueba realizada y el resultado.

## QR permanente · transición

- Con la emisión permanente activada, la ficha, las hojas y el PDF imprimen `GEMA-` seguido del UUID del activo sin guiones y en mayúsculas. El texto debajo sigue mostrando el código de inventario. Un cambio de código no requiere cambiar el QR permanente.
- La migración `20261231200000_permanent_equipment_qr.sql` conserva los códigos de inventario actuales y anteriores recuperables. Impide reasignarlos a otro ID. El técnico descarga las equivalencias junto con sus equipos. La app las consulta también sin red y valida la identidad de la unidad o de su padre permitido.
- Pruebas del 31/12/2026 con SQLite local sobre 48,091 filas. Se comprobaron 48,822 equivalencias únicas, incluidas 774 anteriores. Revisar 16 códigos ambiguos de la copia local antes de reetiquetar. No trasladar estas cifras a producción.
- Repetir con `node scripts/qa/permanent-equipment-qr.cjs` en el proyecto móvil y `scripts/local/permanent-equipment-qr.sql` en la base local de pruebas. El SQL usa transacciones con reversión.
- Samsung SM-A245M con GEMA Dev, 31/12/2026. Tras sincronizar Leuro se probaron con la cámara las etiquetas anterior y permanente de LEU-FACO-048, ambas con conexión y con el simulador sin conexión. Las cuatro abrieron el mismo activo. Tras reconectar, el formulario mostró QR verificado y bloqueó el segundo registro de la quincena del 16 al 31. Sin envíos nuevos. El envío sin red se probó después con el 057.
- Samsung SM-A245M, GEMA Dev, 01/01/2027. Con la fecha del simulador en 31/12/2026 se escaneó LEU-FACO-057 con logo y se guardó sin conexión a GEMA. El teléfono impidió repetir y el servidor local seguía sin registros. Tras reconectar se validaron un solo envío, la quincena del 16 al 31, seis preguntas, una foto en Storage y la coincidencia del ID y el QR verificado. Se procesó un segundo ciclo sin duplicar.
- Etiquetas de prueba generadas con el motor PDF. El QR del 057 sin logo (M, versión 2) y con logo (H, versión 4) se decodificaron al mismo valor. GEMA conserva equivalencias, no confirma la impresión física.
- Split LEU-SP-001 en el mismo Samsung sin conexión a GEMA. El QR del conjunto abrió ambos formularios con QR verificado. Los QR individuales identificaron al condensador CND y al evaporador EVP. Se corrigieron la frecuencia de la ficha para respetar la programación diaria de Leuro y la consulta de preguntas y excepciones sin red. No se enviaron respuestas del split. Se restauraron hora real y conexión.
- La migración de Torre Stark cambia únicamente el código de 13 copias de prueba a STARK-QA-001 hasta STARK-QA-013. No usar en pruebas etiquetas de otros inmuebles. Para comprobar los conflictos tras migrar, consultar equipment_qr_labels con ambiguous y equipment_id no nulo. El historial conserva los códigos copiados.
- Antes de migrar ejecutar `scripts/local/check-equipment-qr.sql` en destino (solo lectura). Revisar códigos ambiguos, cuartos y conflictos con el prefijo reservado. No asumir que una etiqueta se imprimió solo porque existe en el catálogo.
- Migrar la base antes de publicar clientes que consultan equivalencias. En compilaciones de producción mantener `NEXT_PUBLIC_PERMANENT_EQUIPMENT_QR` sin definir o en `false` para seguir emitiendo el código de inventario. En desarrollo se activa por defecto. Se decodificaron cinco PDF de prueba en cada modo.
- Durante la transición mantener los códigos sin cambios. Probar actualización sobre la versión anterior con pendientes sin conexión, confirmar envío único, lectura de etiquetas físicas y sincronización del inventario en todos los dispositivos. Solo entonces recompilar la web con la variable en `true` y habilitar renombrados. Volver a `false` con otra compilación solo revierte la emisión. Conservar equivalencias y lector dual.

## Seguimiento

Acuerdos de GT del 28/12 (21:12–25:59) y precisiones de Lenin del 30/12.

- Una incidencia por técnico, inmueble y fecha laborable de Lima. El calendario y la programación efectiva determinan si había diarios exigibles. No se necesita registrar turnos adicionales.
- Mientras el día sigue abierto, cero diarios significa «En curso». Al cierre, si no realizó ningún diario en ese inmueble, le corresponde justificar ese día. Dos días sin actividad requieren dos respuestas. Dos inmuebles se evalúan por separado.
- Un diario propio basta para evitar la pregunta. Los diarios del compañero, los semanales, los quincenales y las inspecciones extraordinarias no sustituyen un diario propio. La cantidad exigida al inmueble no se replica como cuota individual. Los faltantes parciales siguen visibles en Cumplimiento.
- Los inmuebles sin técnico asignado requieren revisión de asignaciones. Nunca generar una justificación a nombre de otro usuario.
- La web de superadministración muestra los inmuebles activos con diarios exigibles. En cada cierre inicial se conserva la asignación. Las revisiones posteriores no cambian el técnico. En cierres anteriores a la migración solo se pueden recuperar asignaciones que sigan registradas.
- En la base local, `my_daily_justifications()` devuelve pendientes del técnico autenticado. `submit_daily_justification(p_property, p_day, p_reason)` acepta un motivo de hasta 2000 caracteres, devuelve la fecha de recepción y admite reintentos idénticos. Si llega un diario tardío, prevalece la actividad y se conserva el motivo anterior. Una inspección agrupada de VRV cuenta una vez.
- Flujo móvil propuesto en reunión: al iniciar los diarios, solicitar el motivo pendiente al propio técnico y liberar al responder. Antes de bloquear, reconciliar las respuestas locales sin sincronizar. Guardar el motivo sin red, con reintento idempotente y aislamiento por usuario. Conservar fecha de registro, recepción y resolución. No bloquear la sincronización ni perder borradores.
- En la web local, el auditor ve solo sus inmuebles activos con asignación vigente. El superadministrador puede filtrar por varios auditores. Si comparten un inmueble, aparece una sola vez.
- Los avisos se generan al cierre sin diarios propios y al recibir el motivo. Cada auditor marca su lectura por separado. El motivo reemplaza el pendiente y un diario tardío retira el aviso. Al iniciar se toma solo el último cierre de cada inmueble. La web consulta hasta 20 avisos sin leer por vez, al recuperar el foco de la pestaña y cada minuto mientras está visible.

## Orden de implementación y pruebas

| Prioridad | Área | Situación y trabajo pendiente | Prueba para cerrar |
|---|---|---|---|
| 1 | Calendario por inmueble | services/db/sync.ts guarda excepciones sin id_property. services/db/checklist.ts busca por fecha. Migrar SQLite y respetar la excepción del inmueble, la general y los días configurados. | Dos edificios con fechas iguales y decisiones opuestas, también sin red. |
| 1 | Programación por activo | services/sync.ts descarga checklist_schedules. Falta incorporar las excepciones efectivas, su retiro y la misma regla en listado, formulario y validación local. | Cambiar frecuencia y horario de un activo, conservar sus pares y volver a heredar al quitar la excepción. |
| 1 | Quincenas | app/checklist/index.tsx y form.tsx reconocen mitades del mes. validateLocalChecklistSchedule en services/db/checklist.ts todavía usa saltos de 15 días desde una fecha base. Unificar con la regla de Supabase. | Probar 15, 16, 28/29 de febrero, 30/31 y día 1. No duplicar pendientes. |
| 1 | Seguimiento individual | El cierre y el registro de motivos están en la base local. La consulta y los avisos del auditor están en la web local. Faltan la pantalla móvil del técnico y su cola sin conexión. | Dos técnicos en Leuro con 54 y 0 diarios. Solo el segundo justifica. Probar dos inmuebles, dos días, feriado y llegada tardía después de medianoche. |
| 1 | Sincronización y stand by | Reutilizar 4d8d7bf de feat/lotes-sincronizacion-cierres y 29fda04 de dev. El primero agrega sync_batch_id y el segundo confirma la reserva. No figuran juntos en la referencia main revisada. | Un lote de varias respuestas y dos lotes parciales del mismo técnico. Reintentar sin duplicar. Cambiar de borrador sin compartir la confirmación. |
| 2 | VRV/VRF | La web ya agrupa. Falta en la app descargar la composición, distinguir plantillas de condensador y evaporador, excepciones individuales y horario del sistema. Cada unidad conserva su QR e historial. Confirmar contrato de envío móvil antes de habilitar. | Torre Stark, 1 condensador y 19 evaporadores. Recuperar borrador sin conexión, comprobar cada QR, un cumplimiento por sistema y resultados individuales. No asumir reglas nuevas de GT. |
| 2 | Bajas, reactivación y reemplazo | El catálogo filtra INACTIVO. Verificar actualización de caché, QR antiguo, borradores y respuestas pendientes al cambiar el estado. Mantener el historial individual. | Registrar sin red antes de la baja, sincronizar después. Rechazar nuevos registros posteriores y no trasladar el historial al reemplazo. |
| 2 | Borradores y edición | app/checklist/form.tsx guarda tras 500 ms y antes de ciertas salidas. Revisar interrupción inmediata y edición dentro del día permitido antes de habilitarla. | Cerrar después de responder, volver a entrar, cambiar de usuario y cruzar medianoche. Revisar versiones y cierres. |
| 2 | Plantillas, cuartos y extraordinarias | Ya existen plantillas por inmueble, exclusiones, entornos y asignaciones en SQLite. Verificar los contratos actuales, cambios de versión, desactivación y reasignación. | Sincronizar, desconectar, editar desde web y reconectar. No perder envíos ni ofrecer tareas retiradas. |
| 3 | Permisos y coherencia | Revisar accesos por inmueble, datos compartidos de avance y privacidad de los motivos al cambiar de cuenta. | Probar dos técnicos, un auditor con dos inmuebles y un superadministrador. Validar permisos de lectura y escritura en servidor. |

## Qué conservar

- Reutilizar QR, ubicación, guardado de borradores y cola de respuestas. services/sync.ts filtra pendientes por usuario y evita duplicados mediante client_submission_id.
- Conservar el avance compartido del inmueble y separar la actividad individual por autor. No deducir quién trabajó a partir del último usuario que abrió el checklist.
- Mantener en la web la gestión masiva, exportación, impresión, ponderaciones y administración de calendarios. El celular consume las reglas efectivas.
- Retirar las reglas duplicadas de períodos y calendario cuando existan pruebas de equivalencia. No retirar el modo sin conexión.

## Iteración en Android físico desde Windows

Plan de prueba pendiente de validar en teléfono. La laptop ejecuta Metro y la base local. El teléfono ejecuta la app. Con scrcpy se puede usar el mouse y teclado en la laptop o tocar el teléfono directamente.

1. Preparar un directorio móvil con las dependencias de la rama que se va a probar. El perfil development de eas.json ya genera un APK con expo-dev-client. Con APP_ENV=development, app.config.js selecciona GEMA (Dev), pe.rems.gema.dev, y desactiva las actualizaciones remotas. Confirmar el identificador antes de instalar junto a pe.rems.gema. No usar el perfil preview ni enviar a Google Play durante las iteraciones.
2. Preparar una compilación de desarrollo compatible una vez, por ejemplo en EAS Build si se dispone de capacidad. Instalar el APK en el Android de pruebas. Verificar que la compilación y Metro usan configuración de desarrollo sin credenciales productivas. El nombre Dev por sí solo no selecciona la base.
3. En la configuración móvil local, usar EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:56921 y EXPO_PUBLIC_SUPABASE_KEY con la clave pública local. Si se necesita la API REST, verificar el servicio y EXPO_PUBLIC_API_BASE_URL. No reutilizar claves privadas. Validar los puertos reales al iniciar.
4. Conectar por USB y autorizar la depuración en esta PC. Con un solo dispositivo conectado, abrir los puertos indicados y arrancar Metro desde el directorio móvil. Usar otra terminal para scrcpy si se desea controlar el dispositivo desde Windows.

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices
& $adb reverse tcp:8081 tcp:8081
& $adb reverse tcp:56921 tcp:56921
# Solo cuando la API local esté escuchando en 8000
# & $adb reverse tcp:8000 tcp:8000
$env:APP_ENV = "development"
npx expo start --dev-client --localhost --port 8081 --max-workers 2
```

```powershell
scrcpy --max-size=1024 --max-fps=30 --no-audio
```

5. Abrir GEMA (Dev) y conectar con http://127.0.0.1:8081. Probar un cambio de etiqueta, una navegación y una lectura de un inmueble de la copia local. Medir tiempo al guardar y comprobar en qué pantallas se conserva el estado. Si el teléfono se reconecta, revisar los reenvíos USB.
6. Para probar desconexión retirar solamente el reenvío de Supabase y cortar las demás rutas de datos. El modo avión por sí solo no corta el reenvío USB. Mantener Metro, registrar sin red y restaurar la conexión para verificar un único envío. Repetir sin Metro en una versión de prueba antes de publicar.

Fast Refresh sirve para interfaz y lógica JS/TS. Un cambio de arranque o migración SQLite puede exigir recargar la app. Recompilar el cliente al cambiar módulos nativos, permisos del manifiesto o configuración nativa. Las pruebas internas quedan para validar el candidato completo.

Referencias técnicas de [Expo](https://docs.expo.dev/develop/development-builds/use-development-builds/), [Fast Refresh](https://reactnative.dev/docs/fast-refresh), [reenvío por USB de Android](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server) y [scrcpy](https://github.com/Genymobile/scrcpy).

## Referencias

- Código móvil de main revisado en bd5f3a5. Rama dev en 29fda04. Rama de lotes en 4d8d7bf. Son referencias de Git locales, sin comprobación de Google Play.
- [Cumplimiento](cumplimiento.md), [programaciones](programaciones-por-activo.md), [operatividad](operatividad.md), [VRV](vrv.md), [bajas](baja-de-activos.md) y [publicación Android](publicacion-android.md).
