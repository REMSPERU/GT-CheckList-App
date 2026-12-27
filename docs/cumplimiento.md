# Cumplimiento de checklists por inmueble

En **Inmuebles → Checklists → Resumen**, Hoy muestra las programaciones vigentes. Las flechas y el calendario recorren las fechas guardadas. En **Historial de cierres** se puede abrir un día desde la tabla o la gráfica. Los días no laborables sin actividad quedan fuera de la gráfica y pueden consultarse en la tabla si tenían checklists vigentes.

## Qué cuenta

- El porcentaje es el total de checklists realizados, incluidos los fuera de plazo, dividido entre todos los programados. Incluye los que aún tienen plazo.
- Cada ejecución programada cuenta una vez. Si el activo tiene subcomponentes con programación propia, cuenta cada checklist de subcomponente. Los extraordinarios no entran en este indicador.
- Al abrir un rango, un mismo checklist semanal, quincenal o mensual aparece una vez con su último estado del período consultado. Sumar cierres diarios duplicaría trabajo.
- Las quincenas van del 1 al 15 y del 16 al último día del mes, en hora de Lima. El inicio de la programación, los días laborables y el horario limitan cuándo se puede responder sin desplazar la quincena. Se usa la fecha de registro, incluso si la sincronización fue posterior.
- Cumplimiento general agrupa los registros por tipo de checklist e inmueble. Si hay un solo período, se muestran sus fechas en la fila y al abrirla se accede directamente a los activos. Si hay varios, al abrir la fila se muestran los períodos del más reciente al más antiguo. Cada período muestra sus propios activos. Si un activo se revisa en varios períodos, cada revisión cuenta por separado en el total del tipo. La fecha de vencimiento puede adelantarse por días no laborables.
- Un pendiente sigue en plazo. Un vencido terminó su plazo sin respuesta. Para distinguir «A tiempo» de «Fuera de plazo» se usa la hora de registro y la ventana de su programación.
- Si se permiten varias ejecuciones, se toman las primeras respuestas hasta el límite programado, ordenadas por registro y luego por identificador.

## Cierre y correcciones

A las 00:00 de Lima se cierra el día anterior. Se guarda la programación, los activos y componentes, sus nombres, los plazos, los días de trabajo y el resultado de cada ejecución. Cambiar el inventario, las frecuencias o el horario después no modifica ese cierre. Las excepciones de calendario para la gráfica solo cambian su visibilidad.

Una respuesta registrada antes del cierre y recibida después puede corregir cada día afectado de su ventana. Se aplica únicamente a las ejecuciones originales del mismo activo, tipo, programación y período. Una lectura posterior al día consultado nunca se adelanta a ese día. Los permisos y validaciones de ingreso de respuestas siguen vigentes.

El original se conserva. Cada cambio efectivo agrega una revisión con el motivo, la respuesta, el registro y la recepción. Resumen e Historial agrupan los cambios por técnico y envío. Si el técnico envía otra parte después, se ve otro recálculo. Las versiones sin identificador de envío se agrupan por técnico y día. Las respuestas sin autor quedan separadas. Un reintento de la misma respuesta no duplica la revisión.

## Operación

- La tarea de pg_cron `gema-compliance-daily` ejecuta `run_compliance_close()` cada minuto. Recupera días pendientes y luego procesa hasta 500 respuestas por orden de recepción. Usa una cola y un bloqueo independientes de Operatividad.
- Una edición del inventario o de la programación primero cierra los días pendientes. El calendario evita dos originales del mismo día y conserva fechas sin ejecuciones, aunque el selector solo presenta días con cierres.
- La carga inicial toma desde el 1 de diciembre de 2026 las respuestas, las fechas de alta y la configuración disponible al instalar. Las configuraciones anteriores que no se versionaron no se pueden reproducir con exactitud. Se distinguen los activos principales de los componentes según la fecha en que se dieron de alta.
- Las tablas y las tareas son internas. Las consultas por inmueble requieren superadministrador y acceso al inmueble. El cierre no copia fotos, respuestas completas ni coordenadas.
- La prueba `scripts/qa/checklist-closures.sql` usa una copia local de Supabase y revierte los casos de prueba al finalizar.
