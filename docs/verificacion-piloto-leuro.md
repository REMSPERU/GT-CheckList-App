# Verificación del piloto de Leuro

Ejecuta `scripts/verificar-piloto-leuro.sql` en la base de pruebas con una cuenta Técnico asignada a Leuro. El script revierte la transacción.

```sh
psql -v tecnico=demo.operario@local.test -v equipo=LEU-FACO-001 \
  -f scripts/verificar-piloto-leuro.sql
```

## Configuración por inmueble

El QR del activo es obligatorio para los técnicos en todos los inmuebles. La migración `20261207120000_property_checklist_location_radius.sql` activa inicialmente la ubicación para Leuro con 100 m. Para habilitarla en otro inmueble, verifica sus coordenadas y asigna un radio positivo en metros a `public.properties.checklist_location_radius_m`. Para desactivarla, establece el campo en `NULL`. El teléfono usa la configuración de la última sincronización al abrir un nuevo checklist, incluso en modo avión.

Las coordenadas documentadas por inmueble se encuentran en [Ubicaciones para la verificación](datos/ubicaciones-checklist.md). Aplicar las migraciones de la rama y sincronizar antes de iniciar.

## Prueba en Android

Usa una compilación nueva de Android con los cambios de esta rama. Verifica que el Centro Empresarial Leuro (código `LEU`) tenga coordenadas correctas en `properties`. El perímetro de observación inicial es de 100 m. Incorpora el margen de error y sirve para revisión durante el piloto.

1. Inicia sesión como Técnico asignado a Leuro y sincroniza el inmueble antes de la prueba.
2. Abre el escáner general y escanea un Fan coil. Comprueba que consultar la ficha no pide ubicación. Al entrar a **Checklist**, debe pedir permiso de ubicación la primera vez y aprovechar el QR ya leído.
3. Desde **Pendientes**, abre otro activo y completa sus preguntas. Pulsa **Guardar checklist**. Una etiqueta equivocada debe mantener abierto el escáner. La correcta debe guardar las respuestas y la foto.
4. Activa el modo avión antes de abrir un checklist o usa una zona sin señal. Escanea el activo, adjunta la foto general y guarda. Comprueba que el avance local aumente y que el envío quede en cola.
5. Repite la prueba con la ubicación desactivada o sin permiso. Con el QR correcto, el checklist se debe poder guardar con **Ubicación sin confirmar**.
6. Si la etiqueta falta, pulsa **Reportar etiqueta** en el escáner de guardado. Sincroniza y comprueba que aparezca en **Alertas de etiquetas QR** en el historial web. El checklist debe seguir pendiente.
7. Recupera la conexión. Busca la respuesta en el histórico web de la rama y comprueba que llegue una sola vez, con su foto, la hora del escaneo y el resultado de ubicación.
8. En otro inmueble con el radio desactivado, verifica que el técnico deba escanear y pueda guardar sin solicitud de ubicación. El histórico debe mostrar «Ubicación no solicitada». Comprueba también que el Auditor pueda consultar sin escanear. Verifica además la fecha de cierre con el script y comprueba que la app retire el checklist vencido de Pendientes.

## Subcomponentes y dos técnicos

Cada subcomponente es una fila de `public.equipos`. Su `checklist_parent_id` referencia al activo con la etiqueta física. Deben compartir inmueble. Por ejemplo, un split puede tener un evaporador y dos condensadores, cada uno con su propio código, tipo de equipamento, plantilla, programación, estado, fotos e historial. Se vinculan filas existentes o se dan de alta los activos faltantes una vez recibido el inventario. Publicar la plantilla aprobada por inmueble y tipo de subcomponente. Programar los tipos que se inspeccionarán. No generar componentes automáticamente a partir del texto de preguntas históricas.

Entrando por el listado, abrir y rellenar el formulario con el QR pendiente. Al guardar, probar primero una etiqueta equivocada. Con el QR correcto, entrar en un componente, guardar la foto y volver a la selección. Completar el otro sin repetir escaneo. Salir al menú y volver al mismo equipo: debe pedir otra lectura. Repetir entrando por el escáner general y por la ficha del activo. Si el subcomponente tiene etiqueta propia, escanearla desde el escáner general y también desde su checklist en el listado. Debe habilitar únicamente ese subcomponente. Escanear una etiqueta cuyo código esté duplicado en el inventario local debe mostrar el aviso de ambigüedad.

Para la prueba con dos teléfonos, sincronizar ambos antes de desconectarlos. Repartir por código de activo o componente y periodo. Trabajar en modo avión y reconectar en orden inverso. Comprobar dos respuestas si inspeccionaron componentes distintos. Si ambos completaron el mismo componente con cupo uno, verificar una respuesta aceptada y el conflicto en el segundo teléfono, con sus respuestas y fotos locales conservadas.

## Prueba desde casa

Prepara una copia local de Supabase con las migraciones del PR, dos técnicos de prueba asignados al mismo inmueble, un activo y sus dos componentes con plantilla y programación. Para probar un conflicto, usa un cupo de una respuesta por componente y periodo.

En la configuración de desarrollo de Expo, asigna a `EXPO_PUBLIC_SUPABASE_URL` la URL de la API local y a `EXPO_PUBLIC_SUPABASE_KEY` su clave pública. Desde un teléfono usa la IP de la laptop en la misma red. Desde el emulador Android usa `10.0.2.2`. Instala la app de desarrollo con `npm run android`. Ejecuta el siguiente comando desde la laptop contra la base local:

```sh
psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f scripts/ubicacion-checklist-local.sql
```

El script pide el código y las coordenadas de prueba en la consola. Utiliza un inmueble de la copia local. Sincroniza antes de activar modo avión. Con el teléfono en casa, usa sus coordenadas reales como referencia y abre el checklist. Si la precisión lo permite, el resultado debe indicar que está dentro del perímetro. Para probar el caso fuera de rango sin trasladarte, cambia el punto de referencia en la base local por otro a más de 300 m, sincroniza y vuelve a abrir el checklist. Repite con el permiso denegado. Si Android identifica una lectura del emulador como simulada, el resultado esperado es «Ubicación sin confirmar». Comprueba los resultados en el histórico después de reconectar.

Al recuperar la conexión, deja abierta la app y revisa el histórico. Prueba también restaurar internet sin cambiar de Wi-Fi. Una respuesta enviada debe tener su foto, y una lectura fuera del radio debe mostrar «Requiere revisión» en el listado. Abre el detalle para ver el código del QR y la distancia registrada.

Para el piloto de campo, anota inmueble, activo, versión de la app, fecha, resultado y persona que ejecutó la prueba en el issue #11.
