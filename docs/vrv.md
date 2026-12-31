# Sistemas VRV/VRF en la web

## Identidad e inventario

- Cada unidad física tiene ficha, código, QR, respuestas e historial propios. El sistema agrupa las unidades del mismo inmueble. Cada unidad puede estar vinculada a un solo sistema a la vez.
- El sistema conserva su código, por ejemplo STARK-AA-VRV-04. Las unidades siguen series separadas por inmueble y tipo, como STARK-VRV-COND-001 y STARK-VRV-EVA-001. No contienen el número del sistema. Crear, trasladar o desvincular un sistema no renumera sus activos.
- La creación general, la creación en grupo y los reemplazos toman el siguiente número de cada serie, incluyendo unidades de baja y sin asignar. El Excel muestra el código de activo y el del sistema por separado. Para trasladar una unidad se escribe el código de destino en Sistema. Se aceptan también los nombres anteriores. Un mismo texto nuevo agrupa varias filas bajo el próximo código disponible. La vista previa muestra los cambios antes de guardarlos.
- Las migraciones no cambian códigos existentes. Solo se recodificaron las 42 copias de prueba de Torre Stark en local. Las inspecciones y los movimientos anteriores conservan los códigos del momento del registro.
- El lector web de QR se evaluará en Inventario general. Cada unidad requiere su propio QR y su propia lectura al revisarla. El sistema agrupa el checklist y cada activo conserva su historial individual.

## Creación en la web

- El código del sistema se genera al crear y se guarda también como nombre para el historial y los checklists. Los nombres anteriores se mantienen.
- Al crear unidades desde el sistema, cada fila tiene código automático, nivel obligatorio, zona y número de serie. Copiar la ubicación replica solo nivel y zona. Los evaporadores comparten una ficha inicial. Se pueden ajustar campos de una unidad o de varias a la vez y volver a la ficha común. El condensador usa su propia ficha.
- Añadir al sistema mantiene las unidades en el borrador. Crear sistema guarda en una sola transacción las fichas y los vínculos.
- Desde Nuevo activo se puede crear el sistema completo o registrar una unidad independiente.

## Edición de fichas

- El lápiz edita una unidad. Para editar en grupo, selecciona los evaporadores y pulsa Editar fichas. Solo se aplican los campos modificados. Si hay diferentes unidades de capacidad, elige una al cambiar la capacidad. El número de serie se edita individualmente.
- Aplica los cambios al borrador, revisa cada ficha y guarda el conjunto. Deshacer recupera el estado previo. Si se retira una unidad se descartan sus cambios de ficha pendientes. Para editar una unidad trasladada, guarda primero su asignación.
- La operación comprueba la versión del inventario y registra los cambios por activo. Si falla una validación, se revierte el conjunto.

## Operatividad por sistema

- En el resumen, abre Climatización y HVAC y después Sistemas VRV/VRF. La pertenencia de cada activo es la del cierre consultado. Los cambios posteriores de sistema no mueven sus resultados históricos.
- Las unidades mantienen su peso individual. El porcentaje del sistema usa el peso de las unidades evaluadas. El impacto suma sus pérdidas sobre el total evaluado del inmueble. El sistema no recibe peso adicional.
- El control Por revisar identifica las unidades que reducen la operatividad. Ver checklist lleva a la respuesta del cierre. Si el condensador principal está inoperativo se distingue la evaluación individual del efecto de la dependencia.

## Cumplimiento

- Por cada turno se cuenta una obligación por sistema. El desglose de Climatización y HVAC muestra los sistemas programados, el estado y la hora de registro o límite en Lima.
- Ver checklist abre las unidades del envío seleccionado. Se identifica cada respuesta por su ID y se muestran ambos códigos si cambió la numeración. Las observaciones afectan a la operatividad y el envío sigue contando como realizado.
- Los pendientes de hoy muestran la composición actual. Los cierres con respuesta conservan la composición del envío. Para un vencido sin respuesta se omite el número de unidades si no existe una composición histórica.

## Consulta del checklist en la web

- La cabecera muestra el período programado y su avance. El resumen y los colores de las unidades corresponden al último envío, identificado con fecha y hora de Lima. Una unidad nueva sin resultado queda sin color.
- La respuesta se vincula por el ID del activo. Para registros antiguos se recupera ese ID desde la respuesta original. El historial conserva los códigos anteriores.
- Cada inmueble tiene una plantilla de condensadores y otra de evaporadores. Se eligen por el tipo registrado de cada unidad, sin depender del código o del sistema. Una versión publicada afecta a esa clase en todos los sistemas del inmueble. Si no tiene versión propia, se usa la plantilla VRV previa del inmueble o el catálogo general.
- La migración conserva las preguntas y sus identificadores al iniciar ambas series. Las exclusiones se guardan por activo y los porcentajes se redistribuyen entre las preguntas aplicables. No se admite dejar un activo vigente sin preguntas aplicables. La programación sigue siendo una por sistema.
- En Configuración del sistema, Editar publica una versión para el inmueble. Excepciones muestra las unidades del sistema y guarda cada cambio en el activo elegido. También se pueden editar las dos plantillas desde Checklists del inmueble. El historial de respuestas conserva el código y las preguntas del registro original.

## Registro y resultados

- La programación del inmueble se hereda salvo excepción del sistema. Se requiere un condensador principal y al menos un evaporador.
- En Programaciones, busca el código del sistema o de una de sus unidades. La agenda semanal cuenta cada sistema una sola vez. Los sistemas incompletos aparecen en la configuración con el requisito pendiente.
- Ajustar horario permite cambiar la frecuencia, las horas y los días del sistema. Al quitar la excepción vuelve a aplicar la programación vigente del inmueble. La excepción permanece en el sistema al trasladar, sustituir o cambiar el condensador principal. Si queda incompleto, se suspende hasta completarlo. El condensador trasladado sigue la programación de destino.
- En la web se consultan las preguntas de cada unidad y el historial. El superadministrador puede gestionar plantillas y programación. La función pública de la web rechaza borradores y envíos de respuestas.
- El registro corresponde exclusivamente a la app. La integración móvil del checklist agrupado está pendiente. El motor interno se prueba en transacciones locales con una respuesta por unidad y un cumplimiento por sistema.
- En nuevas revisiones el condensador representa el 60 % y los evaporadores se reparten el 40 % por igual. Con un condensador operativo, 18 evaporadores al 100 % y uno inoperativo, el sistema queda en 97.89 %.
- Si el condensador está inoperativo, el sistema queda en 0 %. Se registra un cumplimiento con la revisión del condensador y se omiten los evaporadores, sin asignarles fallas ni generar respuestas ficticias.
- Un condensador y uno o más evaporadores por sistema. GT volverá a inventariar los inmuebles. No deducir relaciones por siglas o correlativos, ni eliminar códigos, QR o historiales existentes.

## Reemplazo desde el sistema

1. Seleccionar la unidad y pulsar Reemplazar como superadministrador.
2. Elegir una unidad disponible del mismo tipo e inmueble o crear una nueva.
3. Revisar códigos y confirmar. La baja se ejecuta hoy, con hora de Lima. La baja, el vínculo con el reemplazo y el cambio de unidad se guardan juntos. Un borrador vigente impide el reemplazo.
4. La ficha anterior conserva sus respuestas y QR. El reemplazo tiene su propia identidad. Si reemplaza al principal hereda la excepción de programación del sistema. Reactivar la unidad anterior no vuelve a vincularla automáticamente.

Las bajas realizadas por el flujo general conservan la sugerencia de vinculación posterior.

## Verificación en Torre Stark

Los scripts de scripts/local/test-vrf-*.sql usan la copia local con sesión web activa y revierten sus movimientos. Los casos cubren inventario, cierres, reemplazos y dos sistemas temporales de 1 + 19.
