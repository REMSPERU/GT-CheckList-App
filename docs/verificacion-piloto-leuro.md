# Verificación del piloto de Leuro

Ejecuta `scripts/verificar-piloto-leuro.sql` en la base de pruebas con una cuenta Técnico asignada a Leuro. El script revierte la transacción.

```sh
psql -v tecnico=demo.operario@local.test -v equipo=LEU-FACO-001 \
  -f scripts/verificar-piloto-leuro.sql
```

## Configuración por inmueble

El QR del activo es obligatorio para los técnicos en todos los inmuebles. La migración `20261207120000_property_checklist_location_radius.sql` activa inicialmente la ubicación para Leuro con 100 m. Para habilitarla en otro inmueble, verifica sus coordenadas y asigna un radio positivo en metros a `public.properties.checklist_location_radius_m`. Para desactivarla, establece el campo en `NULL`. El teléfono usa la configuración de la última sincronización al abrir un nuevo checklist, incluso en modo avión.

## Prueba en Android

Usa una compilación nueva de Android con los cambios de esta rama. Verifica que el Centro Empresarial Leuro (código `LEU`) tenga coordenadas correctas en `properties`. El perímetro de observación inicial es de 100 m. Incorpora el margen de error y sirve para revisión durante el piloto.

1. Inicia sesión como Técnico asignado a Leuro y sincroniza el inmueble antes de la prueba.
2. Abre el escáner general y escanea un Fan coil. Comprueba que consultar la ficha no pide ubicación. Al entrar a **Checklist**, debe pedir permiso de ubicación la primera vez y aprovechar el QR ya leído.
3. Vuelve a **Pendientes**, abre otro activo e intenta escanear una etiqueta distinta. El formulario debe seguir bloqueado. Escanea la etiqueta correcta y comprueba que aparezcan las preguntas.
4. Activa el modo avión antes de abrir un checklist o usa una zona sin señal. Escanea el activo, adjunta la foto general y guarda. Comprueba que el avance local aumente y que el envío quede en cola.
5. Repite la prueba con la ubicación desactivada o sin permiso. Con el QR correcto, el checklist se debe poder guardar con **Ubicación sin confirmar**.
6. Si el QR falta o no se lee, comprueba que puedas abrir el menú para compartir el aviso a Gestión Técnica desde el escáner. El checklist debe quedar pendiente.
7. Recupera la conexión. Busca la respuesta en el histórico web de la rama y comprueba que llegue una sola vez, con su foto, la hora del escaneo y el resultado de ubicación.
8. En otro inmueble con el radio desactivado, verifica que el técnico deba escanear y pueda guardar sin solicitud de ubicación. El histórico debe mostrar «Ubicación no solicitada». Comprueba también que el Auditor pueda consultar sin escanear. Verifica además la fecha de cierre con el script y comprueba que la app retire el checklist vencido de Pendientes.

Para el piloto de campo, anota inmueble, activo, versión de la app, fecha, resultado y persona que ejecutó la prueba en el issue #11.
