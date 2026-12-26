# Programaciones por activo

En **Inmuebles → Checklists → Programaciones**, cada tipo de activo tiene una programación en el inmueble. El superadministrador puede abrir un activo y cambiar su frecuencia, su franja horaria o sus días laborables. Cada ajuste se guarda por separado. La hora de inicio y la de fin forman una sola franja.

Si un Fan coil pasa de quincenal a semanal y conserva las horas y los días, los cambios posteriores en esos dos campos del inmueble también le aplican. Los demás Fan coils mantienen su frecuencia. **Usar la del inmueble** restablece los tres campos.

## Alcance

- La vigencia, la cantidad de registros y la activación dependen de la programación del inmueble. Una excepción por activo solo rige mientras esa programación esté vigente.
- Una fecha marcada como no laborable sigue bloqueada. Si el activo y el tipo heredan los días, se aplica el calendario general.
- Un cambio de frecuencia toma como referencia el día del cambio en Lima, respetando el inicio de la programación. Modificar solo horas o días conserva el ciclo.
- Si el checklist corresponde a un subcomponente, se ajusta la programación de ese subcomponente.
- Las excepciones de preguntas se gestionan en Configuración. Una inspección puntual se solicita desde Extraordinarios.

## Historial y sincronización

Cada guardado o restablecimiento añade una versión en `checklist_schedule_overrides`. La web envía la última versión leída al guardar. Si alguien la modificó, hay que volver a abrir el activo para revisar los datos vigentes.

La app conserva las excepciones vigentes en SQLite. El servidor valida la respuesta según el momento de registro, incluso si se recibe después. Cumplimiento y Operatividad aplican la regla correspondiente al día del cierre. Una excepción sustituye la programación para ese activo y evita contarlo dos veces.

La prueba de integración `scripts/qa/checklist-schedule-overrides.sql` se ejecuta sobre la base local con las migraciones aplicadas y revierte los cambios al finalizar.
