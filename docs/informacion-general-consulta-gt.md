# Información general del inmueble · Consulta a GT

**Pendiente de validación.** Revisamos las 67 fichas de [Rutas territoriales de GT](https://gt-rutas-territoriales-3d.vercel.app/), sus carteras, mapas y criterios de distribución. La [ficha de Leuro](https://gema-panel-web.vercel.app/admin/inmuebles/6b9a771f-1280-4f05-9d1f-91edf33fddd5?tab=info) incluye datos importados de GT. Los datos adicionales se editan desde la ficha con perfil de superadministrador.

## Alcance de la revisión

La pestaña Información general usa la misma ficha para los 81 inmuebles de la copia local con superadministrador. Se cruzaron 65 registros territoriales con GEMA. Petrex y Grupo Silva carecen de ficha equivalente en esta copia. Se conserva la separación de las dos direcciones de AENZA. No se distribuyeron los datos conjuntos de Panorama entre sus torres y estacionamiento.

- [Polo Hunt II](https://gema-panel-web.vercel.app/admin/inmuebles/2b7ccb30-da9d-4773-ab93-4d7e88c3ab4f?tab=info) comparte supervisor y cobertura técnica con Vitra y Metrópolis. [Nacional](https://gema-panel-web.vercel.app/admin/inmuebles/7c0f5a40-367c-4ecc-b7dc-03dce0c0d01a?tab=info) permite comprobar también un técnico compartido por asignación de GEMA.
- Abril, Corporativo Arona y La Habana diferencian medio turno, supervisor sin nombre y ausencia confirmada. Las notas operativas se muestran en Supervisión.
- El Excel aporta seis ceses válidos. En Alberto del Campo 409 y Centro Empresarial San Isidro figura 31/04/2026, que se muestra como «Fecha inválida». No se cambió el estado en GEMA.
- Se oculta la barra de distribución si faltan áreas o no cuadran. Se mantienen pendientes el criterio de conciliación y las demás decisiones de GT.

Para regenerar la copia local desde web, con Supabase local en ejecución, usar `python -X utf8 scripts/build-local-property-info.py RUTA_DEL_ZIP` con el archivo privado `GEMA-Datos-rutas-134.zip`. Aplicar la migración local de property_information y añadir la opción `--seed` para importar las fichas nuevas en Supabase local. La importación respeta fichas existentes. No se publican contactos en el repositorio. Aplicar también la migración property_directory antes de importar. Los contactos de Administración y Supervisión comparten un identificador y una revisión entre los inmuebles indicados. Desvincular conserva el contacto en los demás. El último vínculo se elimina con el contacto. Se consolidan datos idénticos con teléfono móvil o correo. Los homónimos sin identificador quedan pendientes.

Equipo GEMA consulta las asignaciones de cuentas activas. Asignar, reemplazar o quitar actualiza la asignación y el historial en una transacción, solo para el inmueble abierto. Las asignaciones principales se guardan en `user_properties`. Un superadministrador o supervisor puede tener un perfil adicional de auditor mediante `web_audit_assignments`. Para ello se aplica también la migración `20270201122000_web_audit_profiles.sql`. Se excluyen cuentas locales de prueba de gema.test y example.com. Las referencias territoriales sin cuenta de auditor vinculada no conceden acceso. Las coordenadas de la ficha no modifican la validación de la app.

### Edición local

- Editar inmueble mantiene la gestión de nombre, dirección, ciudad, código, pisos y sótanos. Los lápices permiten cambiar los demás datos de la ficha, incluidas las observaciones y la cobertura de cada contacto.
- Las secciones propias y los contactos permiten creación, consulta, edición y eliminación. Las secciones base conservan su estructura. Cada inmueble mantiene una revisión independiente.
- Las áreas se comparan en centésimas de m². Cuando la suma difiere se indica el exceso o faltante. No equivale a una certificación. Las fechas imposibles se identifican como inválidas hasta corregirlas.

## Para preguntar en la reunión

- [ ] ¿Les sirve la ficha de Leuro tal como está? ¿Falta algún dato de uso diario o sobra alguno?
- [ ] ¿El auditor que figura en Rutas sigue a cargo de cada edificio? ¿Quién actualizará los cambios y las suplencias en GEMA?
- [ ] ¿Mostramos cuándo un supervisor o técnico atiende varios edificios, cuáles atiende y si trabaja medio turno?
- [ ] ¿Qué roles pueden ver teléfonos, correos y WhatsApp? ¿Incluimos también contactos de auditores y técnicos cuando estén autorizados?
- [ ] ¿Quieren ver el grupo de visita, el edificio bandera o la prioridad en la ficha? ¿Alguno de los demás datos de la tabla de pendientes debería aparecer aquí?
- [ ] ¿Quién valida las ubicaciones, las áreas y la fecha de cese? ¿Se necesita conservar el historial de cambios de responsables y empresas?

## Qué se ve en Leuro

| Sección | Datos visibles | Procedencia |
| --- | --- | --- |
| Cabecera | Nombre, foto y dirección | GEMA |
| Características | Categoría, clase, certificación LEED, tipo de propietario, pisos y sótanos | Maestro de Rutas y GEMA |
| Ubicación | Distrito, ciudad, dirección, mapa y cómo llegar | Rutas y GEMA |
| Operación | Estado en GEMA, empresa, servicio, inicio de operaciones, SAP, código GEMA, zona y cuadrante | GEMA, Rutas y registro de operaciones |
| Superficies | Área construida, ocupada y común en m² y distribución porcentual | Maestro de Rutas |
| Directorio · Administración | Administrador, Property Manager y gerente de servicios. Celular, correo y líneas fijas disponibles | Maestro de Rutas |
| Directorio · Supervisión | Supervisores de mantenimiento, cargo y celular disponible | Supervisión de Rutas |
| Directorio · Equipo GEMA | Auditor primero y técnicos después, con el rol bajo cada nombre | Auditor territorial de GT y técnicos asignados en GEMA |

En Leuro, **Josemaría** figura como auditor en Rutas. Las cuentas locales de auditor asignadas eran de prueba. Se excluyeron las cuentas de prueba. Mostrar un responsable territorial no concede acceso al edificio. Confirmar la cuenta por identificador antes de vincularla. No unir por nombre a personas de distintas fuentes.

## Decisiones pendientes de GT, incluidas las que ya se pueden probar

| Dato o función | Recomendación para GT |
| --- | --- |
| Cobertura del supervisor y del técnico, otros edificios atendidos y enlaces a sus fichas | Incorporar al directorio solo cuando corresponda y respetar los permisos por inmueble. Distinguir medio turno, ausencia confirmada, nombre pendiente y dato desconocido. |
| Notas de GT y correcciones de cobertura | Mostrar la nota operativa vigente junto al dato afectado. Conservar la fuente y la fecha de confirmación. |
| Cese de operaciones y cambios de empresa | Mostrar fecha de cese si existe. Separar vigencia contractual del estado activo en GEMA. Revisar qué representan CMG y JDP en el maestro antes de automatizar el cruce. |
| Nombre corto, nombre original del Excel, identificadores de origen y variantes | Conservar para el cruce. Mostrar un alias solo si ayuda a identificar el inmueble. Revisar AENZA antes de consolidar registros. |
| Calidad de la ubicación, método, coordenadas y referencia geográfica | Usar el marcador de Google Maps o las coordenadas manuales. El centro visible del mapa no es un marcador. |
| Foto territorial, origen, licencia y carga de imágenes | Mantener la foto y el cambio de foto de GEMA. Validar uso y atribución antes de reutilizar imágenes externas. Hay 64 fichas territoriales con foto y 3 sin ella. |
| Grupo de visita, zona del auditor, edificio bandera, ranking por color | Dejar en planificación salvo que GT los use a diario. Leuro es bandera de Josemaría, grupo Leuro y Reducto, prioridad máxima (morado). La zona del auditor es distinta de la zona del maestro. La prioridad no indica una falla. |
| Mapas 2D y 3D, recorridos, orden de visita, enlaces de rutas y traslados | Mantener en Rutas. En la ficha basta la ubicación individual. Validar tiempos antes de utilizarlos para programar visitas. |
| Cartera, organigrama, distribución de edificios, carga por auditor, pesos, cobertura equivalente, criterios y decisiones de redistribución | Revisar en planificación global. El porcentaje de carga es un índice de planificación, no horas trabajadas ni cumplimiento. |
| Alexperto, demanda total, reciente, seguimiento y CAPEX | Consultar en el módulo correspondiente con período y fecha de corte. Evitar cifras estáticas en la ficha. |
| Trello, listas, tarjetas abiertas, archivadas y atribuciones pendientes | Mantener como apoyo a planificación. La revisión territorial indica 02/12/2026. No sumar con Alexperto sin descartar duplicados. |
| Fuentes, fecha de actualización, discrepancias y responsable de edición | Conservar para revisión interna y mostrar alertas puntuales si afectan una decisión. |

## Casos que hay que probar antes de extender la ficha

- **Cobertura.** 11 inmuebles tienen cobertura compartida. Polo Hunt II, Vitra y Metrópolis comparten además un técnico. Abril tiene medio turno. Corporativo Arona tiene supervisor sin nombre registrado. La Habana y Petrex tienen ausencia confirmada. Hay otros 8 sin supervisor identificado que requieren validación.
- **Mapa.** 29 puntos con coincidencia, 27 aproximados y 11 sin coordenadas en Rutas. Contrastar primero con GEMA.
- **Superficies.** En Leuro las áreas cuadran. Si faltan datos o la suma no coincide, mostrar los m² registrados y omitir la barra proporcional hasta validar el criterio. No completar áreas por diferencia.
- **Fuentes.** El archivo recibido `Data inmueblesd.xlsx`, hoja `Hoja1`, contiene inmueble, empresa, inicio y cese. La web cita otro maestro, `Data_Inmuebles_GT_actualizado.xlsx`, hoja `General`. Confirmar cuál se mantendrá actualizado y si SAP equivale al centro de costo. No asumir que el archivo de cuatro columnas contiene los datos técnicos.
- **Permisos.** Validar el directorio por rol y la asignación vigente. Las 67 fichas corresponden a la cartera territorial revisada y no acreditan por sí solas el inventario activo de GEMA.

### Áreas por validar

Diferencia en m² calculada como construida menos ocupada menos común, con los valores publicados en Rutas. Una diferencia puede responder a otra definición de superficie.

| Inmueble | Diferencia (m²) |
| --- | ---: |
| Umayuq | −96,59 |
| Corporativo Arona | +903,32 |
| Forum | +0,20 |
| Convenciones Camino Real | +17.442,59 |
| Esquilache | +3.866,17 |

## Comprobación local de perfiles

| Perfil activo | Información general | Asignaciones y contactos compartidos |
| --- | --- | --- |
| Superadministrador | Todos los inmuebles, ficha y secciones | Gestiona |
| Supervisor | Consulta y edición de datos generales | Solo consulta |
| Auditor | Consulta y edición de datos generales en sus inmuebles | Solo consulta |
| Técnico | Acceso web a Checklists | Sin acceso a la ficha |

Para un perfil adicional de auditor, solo cuentan las asignaciones expresas como auditor. La preferencia de entrada a la web se recuerda por usuario. Cada sesión conserva su perfil activo. Las sesiones móviles siguen usando el rol principal. Si se retira la última asignación mientras el perfil de auditor está abierto, se pierde el acceso a los inmuebles y el usuario puede volver manualmente a su perfil principal.

Las pruebas de `web/scripts/test-local-property-directory.sql` y `web/scripts/test-local-web-profiles.sql` usan transacciones con reversión. La segunda requiere el caso de José María con Leuro como único inmueble de auditoría en la copia local. El directorio territorial no otorga permisos. Las asignaciones del segundo perfil se registran desde Usuarios o Equipo GEMA.

## Ubicación compartida con la app · validación local

La ficha lee y actualiza `properties.latitude` y `properties.longitude`. El orden del par en la web es [longitud, latitud]. La ficha no habilita ni modifica el radio de visitas. Con un radio activo se requiere un punto válido y el cambio se aplica a la siguiente sincronización del catálogo. Si la configuración se actualiza durante un checklist, Android 1.0.133 puede pedir reintentar el guardado.

La migración `20270201123000_property_location.sql` prioriza el catálogo. En la copia local completó únicamente PAN, sin activar GPS. Se compararon los 81 inmuebles con las funciones de sincronización y permisos de la versión publicada en el commit `b62b5ae` y una base SQLite temporal. Se mantuvo el punto y radio de 100 m de Leuro. Se probó la edición desde el navegador con un inmueble temporal. La prueba no incluye el teléfono físico ni la base de producción.
