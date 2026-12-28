# Baja y reactivación de activos

Reglas acordadas con GT y decisiones posteriores de producto. Alcance previsto para GEMA.

## Permisos y fechas

- Solo el superadministrador puede dar de baja, programar la baja, aprobar solicitudes y reactivar activos. La restricción también se aplica en la base de datos.
- El supervisor no puede ejecutar bajas ni reactivaciones. El flujo de solicitudes de técnicos queda previsto para una etapa posterior. Una solicitud pendiente no modifica el inventario.
- Se permite la baja inmediata o futura. No se admiten bajas retroactivas. Se usa la hora de Lima.
- Una baja futura conserva el activo vigente hasta la fecha efectiva. Debe poder consultarse y cancelarse antes de entrar en vigor.

## Gestión desde Inventario

- Acceso desde el listado general, los activos del inmueble y la ficha individual. Admitir selección múltiple con motivo común y revisión del alcance antes de confirmar.
- Motivo y fecha efectiva obligatorios. Observaciones, evidencia y vínculo con el activo de reemplazo opcionales. Registrar automáticamente el responsable y la fecha y hora de la operación.
- Mostrar los subcomponentes y trabajos pendientes afectados antes de confirmar. La baja del principal incluye sus subcomponentes, previa confirmación. La de un subcomponente individual conserva el resto del conjunto.
- Conservar la ficha, el código y el QR. El reemplazo recibe identidad propia. No renumerar otros activos ni reutilizar automáticamente el código retirado.
- Mostrar por defecto los activos vigentes. Permitir consultar bajas, bajas programadas y reactivaciones por inmueble, categoría, motivo y fecha, con detalle y exportación.
- La reactivación conserva la identidad y el historial. Distinguir siempre la baja administrativa de la condición operativa del activo.

## Efectos desde la baja efectiva

- Excluir el activo de las nuevas obligaciones de checklist y del peso de operatividad. Redistribuir según las reglas de ponderación vigentes. Conservar los cierres anteriores.
- Mantener las respuestas, fotografías e intervenciones históricas. Para una sincronización tardía usar la hora de registro y las validaciones habituales. Rechazar registros realizados durante la baja.
- Cancelar las inspecciones extraordinarias pendientes dejando constancia del motivo. Advertir sobre mantenimientos pendientes y permitir su cancelación justificada.
- Al escanear el QR, indicar que el activo está dado de baja e impedir nuevas inspecciones mientras siga retirado.

## Implementación web

- La web de administración usa la sesión de Supabase. El servidor comprueba el rol y la base vuelve a validarlo en cada operación. El inventario se consulta en vivo y las ediciones antiguas se leen al abrir el historial.
- La fecha se interpreta en Lima. El proceso de pg_cron revisa las bajas cada minuto desde medianoche. Si no puede ejecutar un grupo, conserva la programación, registra el error y vuelve a intentarlo. Se puede cancelar mientras siga pendiente.
- El inventario vigente alimenta Cumplimiento y Operatividad. Los registros y cierres guardados se conservan. Una reactivación recupera el estado previo y los subcomponentes de la misma baja. No reabre trabajos cancelados.
- Para reemplazar se elige otro activo vigente del mismo inmueble o se crea uno con un código nuevo. El alta se realiza al confirmar, incluso si la baja es futura. Cancelar o reactivar mantiene el activo nuevo. El vínculo anterior sigue en el historial.
- La evidencia es opcional por movimiento. Se acepta un PDF, JPG, PNG o WebP de hasta 5 MB. El superadministrador puede descargarlo desde el historial.
- El script `scripts/local/test-equipment-lifecycle.sql` utiliza activos temporales y termina con ROLLBACK. Requiere la copia de Leuro y las migraciones de inventario del 27 de diciembre.
- La administración de bajas está disponible para superadministradores. La app móvil se publica por separado. La base valida la fecha de registro de cada respuesta incluso si llega después de la baja.

## Historial y exportación

- Vigentes y Bajas muestran el estado actual de cada activo. Historial incluye los movimientos individuales, también de inmuebles inactivos. La vista previa muestra los tres movimientos más recientes. «Ver historial» abre la ficha con los movimientos del activo desplegados y permite exportarlos sin salir de la ficha.
- Las bajas y reactivaciones se relacionan con su versión de ficha para evitar dobles registros. El historial conserva las versiones de copias consolidadas. El filtro por texto busca el código actual y los cambios de código.
- Las actividades técnicas quedan asociadas al activo cuando existe un vínculo verificable. Los registros antiguos sin autor muestran «Sin registrar». Los cambios que nunca se guardaron en origen no se pueden recuperar.
- La fecha del movimiento está en hora de Lima. En una baja programada se registran tanto su creación como la ejecución o cancelación. El adjunto se descarga desde el evento original.
- Excel, CSV y PDF permiten seleccionar columnas. La lista actual incluye todas las coincidencias de los filtros. En «Elegir activos» se cruzan los inmuebles seleccionados con las categorías o tipos marcados. Se puede empezar por cualquiera de ellos, excluir activos y pegar varios códigos. Cada activo cuenta una sola vez. El Excel añade un resumen si hay varios grupos. El PDF de inventario agrupa por inmueble cuando se incluye esa columna y el CSV conserva una tabla plana. En Historial se puede exportar la página o todas las coincidencias. Para imprimir etiquetas desde la selección, se vuelven a consultar los activos en grupos de hasta 100 por impresión.
- Pruebas locales en `scripts/local/test-asset-journal.sql` y `scripts/local/test-equipment-lifecycle.sql`. Ambos scripts se ejecutan en transacciones con reversión.

## Impresión y control de códigos

- La lista actual y las filas marcadas se abren en otra pestaña. La selección manual usa la misma lista de inmuebles, tipos y activos que Exportar. La pestaña de origen comparte los datos de selección una sola vez durante tres minutos. Si ya se cerró o pasó ese tiempo, se consulta el inventario con la sesión vigente.
- La vista previa comprueba el estado y los códigos de cada lote. Las opciones de hoja, tamaño y contenido se aplican tanto al PDF como a la impresión.
- La reserva de códigos ignora espacios exteriores y diferencias de mayúsculas, y se conserva durante la baja. Las colisiones previas requieren revisión. La consolidación de copias es una operación de datos puntual con respaldo y controles de identidad y referencias, independiente de las migraciones de esquema.
