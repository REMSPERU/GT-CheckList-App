# Operatividad del inmueble

Acuerdos de Gestión Técnica · 16 de diciembre de 2026

**Inmuebles** abre la galería de inmuebles activos de mayor a menor operatividad. Los que aún no tienen resultado aparecen al final. La foto abre la ficha del inmueble y el círculo abre el resumen del cierre. También se puede elegir la vista de lista.

El círculo muestra el porcentaje y la fecha del cierre. El superadministrador puede desplegar los equipos inoperativos y los operativos con observaciones. El aviso rojo de la tarjeta abre directamente los inoperativos con su código, tipo y ubicación actual. Cada equipo enlaza a su ficha. Las ubicaciones se consultan solo al abrir el aviso.

**Ver operatividad** abre el detalle del inmueble con el impacto por subcategoría, los activos evaluados y el detalle de las ponderaciones. En **Ponderaciones** se configuran los pesos del próximo cierre. **Checklists → Cumplimiento** sigue el trabajo programado durante el día.

### Resumen de Operatividad

La galería, la lista y el resumen muestran el último cierre con porcentaje de cada inmueble, incluido un 0 %. Si el resultado es anterior al cierre esperado se muestra su fecha en la tarjeta. Solo se considera la última revisión de cada día. Si nunca hubo un porcentaje, se muestra el cierre más reciente sin evaluación o una raya si todavía no hay cierre.

El historial conserva todos los días cerrados. Una fecha elegida expresamente muestra ese día, incluso si no hubo evaluación. Recuperar un porcentaje anterior no suma respuestas a otro período ni modifica Cumplimiento.
 El superadministrador puede seleccionar una fecha anterior. Cada fecha muestra la última revisión de ese día. El historial conserva las revisiones previas. El selector de fecha solo cambia el informe, no la configuración de ponderaciones ni los requisitos de respaldo.

En **Activos por categoría**, el filtro **Por revisar** reúne los inoperativos y los operativos con observaciones. Se puede filtrar por cada estado y buscar una subcategoría. Las cantidades del selector reflejan los filtros activos. Al abrir una fila se consulta el checklist usado en el cierre y se muestran sus observaciones, preguntas y evidencias. El motivo de inoperatividad se presenta una sola vez, aunque la app lo guarde en cada pregunta. Si el equipo tiene subcomponentes, se distinguen sus respuestas por código. La fecha del registro puede ser anterior al cierre cuando la frecuencia abarca varios días. **Volver a Operatividad** conserva la fecha consultada.

El detalle por subcategoría distingue las que tienen resultados, las que aún no tienen evaluación y las que no tienen peso. El informe del superadministrador se obtiene con `get_operation_report`. Los demás perfiles conservan la consulta de indicadores agregados.

### Filtros de Inmuebles

**Estado** distingue inmuebles activos y dados de baja. **Operatividad** se refiere al último cierre con resultado de cada inmueble. En la vista de todos los inmuebles, los filtros de resultado solo consideran los activos.

- **Con evaluación** incluye inmuebles con al menos un equipo de peso positivo y resultado válido. Un resultado del 0 % cuenta. No exige que todos hayan completado su checklist.
- **Sin evaluación** incluye inmuebles sin cierre o sin equipos con resultado válido y peso positivo. El círculo muestra una raya.
- **Con equipos inoperativos** incluye los inmuebles con al menos un equipo marcado como inoperativo. El superadministrador puede consultar el detalle. Un resultado inferior al 100 % por observaciones no basta para declarar un equipo inoperativo.

### Inventario de referencia de Leuro

El Excel de GT distribuye el peso HVAC entre 137 activos de 10 familias. Sus pesos base suman 87 %. UMA y Extracción general no tienen activos incluidos. Ventilación mecánica se mantiene sin peso para evitar contar dos veces los códigos de inyección. Los cuatro chillers se reparten por igual según la regla vigente, independientemente de su capacidad.

Para los activos que GT asignó expresamente a una familia y cuyo tipo carece de sistema, solo se hereda la categoría si todos los activos clasificados del plan pertenecen a la misma categoría del inmueble. Si hay ambigüedad se conserva el catálogo. El reparto no altera las fichas ni los códigos QR.

## Cómo leer el detalle

Los resultados de checklist, los pesos y el impacto sobre la operatividad se expresan siempre en porcentajes. Los recuentos de equipos se muestran por separado.

En **Activos por categoría**, abrir una categoría muestra directamente los activos por subcategoría. Las vistas reducidas priorizan los inoperativos y los operativos con observaciones. El botón con la cantidad restante amplía la lista. **Todos** incluye los activos sin evaluación y sin peso, mientras que el gráfico cuenta los evaluados con peso. Al buscar o filtrar por estado se accede directamente a los resultados. Las flechas del detalle permiten recorrerlos sin cerrar el panel.

Cada tipo muestra hasta diez activos. Si hay más, se muestran los primeros nueve y un botón para ver el resto. Los inoperativos y los operativos con observaciones aparecen primero dentro de cada tipo. Se puede ampliar cada fila por separado.

Las filas dentro de cada subcategoría usan el nombre actual del tipo de activo del catálogo y el prefijo del código del cierre. El nombre puede cambiar al actualizar el catálogo. Los activos, los códigos, los pesos y los resultados corresponden al cierre seleccionado. Un nuevo tipo aparece cuando un activo de ese tipo entra en un cierre. Si ya no hay vínculo con el catálogo, se conserva el código disponible.

En **Operatividad por categoría** se puede abrir una categoría o seleccionar **Subcategorías** para compararlas entre sí. El orden inicial es por mayor impacto. También se puede ordenar por menor o mayor operatividad. Los resultados sin evaluación quedan al final al incluirlos. El detalle de cada subcategoría permite revisar sus activos.

**Peso en el inmueble** muestra el peso asignado a la subcategoría y cuánto de ese peso corresponde a sus activos evaluados. Ambos porcentajes se refieren al peso total del inmueble. El historial conserva la cobertura de cada revisión.

**Operativo** es el estado del equipo. El filtro **Operativos con observaciones** muestra los operativos con un resultado inferior al 100 %, aunque no tengan un comentario escrito. **Inoperativos** se consulta por separado. Los filtros solo cambian la lista y mantienen los porcentajes del cierre.

En **Operatividad por categoría**, el recuento bajo cada nombre incluye activos con peso positivo y resultado. **Operatividad** es el promedio ponderado de esos activos dentro de la categoría o subcategoría. **Impacto** muestra la reducción respecto del máximo del inmueble (100 %). Al desplegar una subcategoría se accede a sus activos y sus resultados individuales.

Una bomba que alcanza el 80 % y representa el 10 % del peso evaluado tiene un impacto de −2 % en el inmueble. Si los demás equipos evaluados están al 100 %, el resultado del cierre es 98 %. El impacto de cada activo se calcula como `(resultado del activo − 100 %) × peso del activo / peso evaluado del inmueble`. Solo se consideran los equipos evaluados con peso positivo. Una subcategoría sin resultados muestra «Sin evaluar». El orden y las sumas usan valores sin redondear.

## Qué representa cada cifra

| Indicador | Cálculo |
| --- | --- |
| Operatividad evaluada | Suma de los porcentajes de operatividad de cada equipo multiplicados por su peso, dividida entre la suma de los pesos evaluados. Sin evaluaciones se muestra «—». |
| Peso evaluado | Porcentaje del peso total del inmueble que tiene resultado válido en el período. Con activos ponderados y ninguna evaluación vale 0 %. |
| Activos evaluados | Cantidad de equipos físicos con resultado y peso positivo sobre el total con peso positivo. Cada equipo se cuenta una sola vez. Junto al conteo aparece su porcentaje por cantidad. Por ejemplo, 89 de 137 equivale al 64,96 % de los activos. |
| Cumplimiento | Cuenta las tareas programadas, incluso las pendientes. Mantiene las estadísticas de entregas a tiempo, fuera de plazo, pendientes y vencidas. Un activo puede tener varias tareas. |

Si dos equipos pesan 80 % y 20 % y solo se evaluó el segundo con un resultado del 90 %, la operatividad evaluada es **90 %**, el peso evaluado es **20 %** y hay **1 de 2** activos evaluados. Queda pendiente el 80 % del peso del inmueble. Los pendientes no se califican como fallas. El desglose por subcategoría indica cuántos activos se evaluaron y cuánto peso suman dentro del inmueble.

## Distribución del peso

1. El inmueble representa 100 %. Una categoría corresponde al sistema o especialidad del catálogo. Cada subcategoría corresponde al tipo de equipo o a una familia ya agrupada por GT.
2. El superadministrador puede asignar porcentajes de categoría y subcategoría por inmueble. En cada nivel se divide cada porcentaje positivo por la suma de los positivos del mismo grupo. Ejemplo con 40 %, 30 %, 10 % y un campo vacío, los pesos efectivos quedan en 50 %, 37,5 %, 12,5 % y 0 %.
3. Si todos los campos están vacíos, el reparto es equitativo. Un cero explícito excluye esa entrada. Cuando solo hay ceros y vacíos se reparte entre los vacíos. Si se excluye todo, el grupo queda sin peso.
4. Una categoría sin equipos activos queda fuera. La baja de un equipo redistribuye su peso y el alta lo incorpora a partir del siguiente cierre. Si el tipo del activo tiene una única familia GT identificable en ese inmueble, el activo nuevo la hereda. Si hay varias se usa su tipo hasta revisar la asignación.
5. Los activos de la misma subcategoría reciben el mismo porcentaje. Su peso en el inmueble es el peso efectivo de la categoría multiplicado por la proporción de la subcategoría y dividido entre sus activos. Un equipo sin evaluación conserva ese peso para medir la cobertura y queda fuera del promedio. Los pesos efectivos se redondean solo para presentación.
6. Se mantienen los porcentajes y agrupaciones GT existentes. La capacidad física en TR se utiliza únicamente en el informe técnico de demanda. No modifica la distribución equitativa.
7. La alternativa **Personalizada** queda bloqueada en la web y las funciones anteriores de escritura por activo quedan cerradas a los usuarios. La [configuración de referencia](operability.example.json) está desconectada. El cálculo de referencia en [assetShares](../web/lib/operation-weights.ts) admite factores positivos por ID. Activarla requeriría una nueva versión del cálculo de cierre y permisos de escritura.

## Resultado y estado

| Situación | Resultado |
| --- | --- |
| Operativo | Peso de respuestas conformes dividido por el peso de preguntas aplicables. Al retirar una pregunta, el resto se normaliza proporcionalmente. |
| Todas las preguntas excluidas o sin peso aplicable | Sin evaluación. |
| Standby registrado | 100 %. Es un equipo de respaldo. Basta registrar el estado con las evidencias habituales, sin contestar las preguntas ni exigir otra confirmación. La ausencia de respuesta por sí sola nunca se interpreta como standby. |
| Inoperativo | 0 % evaluado. Su peso sí reduce el promedio. |
| Equipo dado de baja | Se excluye. |
| Equipo con subcomponentes | Cada componente activo tiene el mismo peso en el promedio. Se omite la ficha padre. Si falta un resultado, el equipo queda pendiente, salvo que algún componente esté inoperativo. En ese caso todo el equipo vale 0 %. |
| Pregunta con respuesta negativa | Descuenta su peso. La posibilidad de preguntas críticas queda como propuesta. |

La existencia de una reserva no borra la falla de otro equipo. Con tres bombas iguales, una operativa al 100 %, una en standby y otra inoperativa, la operatividad de los equipos es **66,67 %**. Si bastan dos para atender la demanda, el servicio puede seguir cubierto al 100 %. Ese indicador técnico se mantiene separado.

## Cierre diario y períodos

- Rige la hora de Lima. A las 00:00 del 13 se cierra el 12 y ese resultado se muestra durante el 13. Un registro exactamente a las 00:00 ya pertenece al día nuevo.
- Cada equipo o componente aporta su última respuesta ordinaria del período vigente al finalizar el día evaluado. Se respetan la programación y su fecha de inicio. La ventana para llenar el checklist puede ser más corta que su frecuencia.
- Salvo en las quincenas, la fecha de inicio de la programación determina el primer día de cada período. Un período semanal dura siete días y solo comienza en lunes si la programación también comienza en lunes. Las quincenas van del 1 al 15 y del 16 al último día del mes. La fecha de inicio determina desde cuándo se admite el registro.
- En una semana, 15 de 30 registrados al tercer día y dos más el cuarto dan 17 de 30 al cierre del cuarto día. En la nueva semana se empieza de nuevo. Si el lunes se hacen dos, el martes se muestran los resultados de esos dos. Se conserva el historial anterior.
- Se aplica el mismo principio a las frecuencias diaria, interdiaria, quincenal y mensual. Los meses cortos respetan el último día posible del mes. El cambio de período no habilita el llenado retroactivo.
- Los checklists extraordinarios y las inspecciones del ambiente se registran por separado. La operatividad usa las programaciones ordinarias de equipos y componentes.

## Sincronizaciones posteriores al cierre

El detalle de la respuesta conserva la hora de **registro** en el dispositivo y la de **sincronización** en el servidor. El cierre también guarda la hora del cálculo, su versión de ponderaciones, el inventario, la composición y los resultados utilizados.

Si un técnico registra el 12 a las 23:50 y sincroniza el 13 a las 00:10, se revisa el cierre del 12. Se agrega una revisión cuando la respuesta pasa a ser la última válida para ese cierre. Si se sincroniza varios días después, se revisan todos los cierres afectados del mismo período, hasta que una respuesta posterior la sustituya. El proceso conserva los pesos e integrantes originales. Reintentar el envío o recibir una respuesta más antigua que la ya utilizada no duplica el resultado.

En el cierre inicial, si dos registros del mismo equipo y período tienen la misma hora de registro, se toma el último recibido y, ante otro empate, el de mayor identificador. En una revisión por sincronización tardía, la implementación actual desempata directamente por identificador. Falta unificar ese caso. Los cambios de ponderación posteriores al cierre no alteran las revisiones de ese día.

**Historial de cierres** muestra el original y las revisiones, con el motivo, el equipo, el vínculo a la respuesta, los horarios y el resultado. La consulta detallada está reservada al superadministrador. El resto de usuarios autorizados ve el indicador de recálculo del inmueble.

## Verificación técnica

Las migraciones del 16 de diciembre separan la distribución, el cierre y la tarea programada. El primer cierre se genera en la siguiente medianoche. La tarea de pg_cron se ejecuta cada minuto para revisar sincronizaciones y reintentar un cierre pendiente, con una sola ejecución simultánea y un único original por día. Si se retrasa, la web conserva la última fecha disponible y señala el cierre pendiente. Se recuperan los días faltantes en orden. Si antes de esa recuperación se cambia el inventario, una programación o un peso, primero se cierran los días pendientes con la configuración anterior.

### Recuperación del historial de diciembre de 2026

- Al activar los cierres se guardó el último resultado disponible de cada inmueble. La recuperación adicional abarca solo registros de diciembre, desde el día 1 hasta el inicio del calendario automático. Conserva los cierres existentes y todas sus revisiones.
- Se toma la respuesta ordinaria más reciente de cada activo o subcomponente desde la fecha de registro en Lima. Su vigencia termina al vencer el período guardado o al empezar el siguiente según la frecuencia original, lo que ocurra primero. Sin evaluación válida no se crea un cierre. Un 0 % sí se conserva.
- Las altas, bajas, códigos, tipos e inmuebles se consultan en el historial de activos al final de cada día. Para las relaciones entre subcomponentes, la clasificación y las ponderaciones se usa la configuración disponible al recuperar los datos, ya que no hay versiones históricas completas de esos campos.
- El historial muestra **Original** para la primera versión y la cantidad de recálculos para las revisiones siguientes. En los cierres recuperados se muestra la fecha evaluada. El origen, la hora de recuperación y las referencias a las respuestas se conservan internamente. Los días sin cierre quedan sin completar. El gráfico separa los tramos si hay una semana o más entre resultados visibles.

La prueba local `node scripts/qa/operability-daily.cjs` necesita `@electric-sql/pglite` disponible en Node. Crea una base temporal sin credenciales. Ejercita los cálculos, los cambios de semana, las revisiones y los permisos. La activación de pg_cron se comprueba por separado en el entorno de destino.

## Historial de cierres por inmueble

El historial muestra una fecha por día de trabajo y usa su última revisión. Al abrir el registro se pueden consultar el resultado original y los recálculos. La gráfica muestra la operatividad, mientras que la tabla incluye también el peso evaluado y la cantidad de equipos evaluados de cada cierre.

- El rango incluye ambas fechas. Los accesos de 7, 15, 30 y 90 días terminan en el cierre más reciente del inmueble. Por defecto se muestran 30 días.
- El gráfico muestra los cierres con resultado vigente, incluido 0 %. En días laborables no se necesitan registros nuevos. Solo se omiten los días no laborables sin actividad. La actividad se determina por la fecha de registro en Lima, incluso si se sincroniza después.
- En **Historial de cierres → Calendario del inmueble**, el superadministrador puede marcar excepciones por fecha. Prevalece la excepción del inmueble, luego la excepción general y después los días de cualquiera de sus programaciones activas vigentes para la fecha. Si no hay programación se usa el calendario general. Los cambios afectan al gráfico incluso para fechas pasadas, sin modificar los cierres ni la programación de checklists.
- La tabla conserva todos los cierres y sus revisiones. La fila y el gráfico despliegan el detalle dentro del historial. «Abrir cierre» abre el resumen completo y permite volver a la misma fecha.
- Se muestra un recálculo por cierre, técnico y envío. La app genera un identificador por intento de subir pendientes (respuestas_json.sync_batch_id). Si una parte queda pendiente y llega en otro intento, aparece un segundo recálculo. Se conserva el identificador original de cada respuesta para evitar duplicados. En versiones anteriores sin identificador de envío se agrupa por técnico y fecha de cierre. Cada respuesta conserva sus horas de registro y recepción en Lima. Se cuentan activos distintos por identificador. Si falta el identificador del técnico, cada revisión sin autor se mantiene separada. El cambio de porcentaje es el del cierre original al último, sin atribuir variaciones intermedias a un técnico.
- La gráfica conserva los cierres diarios del rango. El eje horizontal adapta la cantidad de fechas al ancho disponible y mantiene visibles la primera y la última.
- La fecha y el rango personalizado se conservan en la dirección de la página.
