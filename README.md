# Pluvia v1.72 · Registro de lluvias

## Archivos
- `inicio.html`, `inicio.css`, `inicio.js`: página de inicio pública en `/` (mapa del clima de Argentina, alertas, compartir). Incluye línea de tiempo de 48 h, observaciones METAR de aeropuertos (NOAA AWC, dominio público), confianza entre modelos y verificación contra lo medido. `geo/` tiene las provincias (INDEC simplificado) y los puntos de la grilla nacional.
- `index.html`, `style.css`, `app.js`: la aplicación de cuentas, en `/login` y `/dashboard` (rutas en `.htaccess`).
- `terminos.html`: términos y condiciones en `/terminos`.
- `api.php`: guarda los datos en `datos/pluvia.json` (la carpeta se crea sola y queda bloqueada al acceso web). Hace un respaldo diario y los conserva 60 días.

## Publicar en Hostinger
1. Subí los 4 archivos a una carpeta del hosting (o al repo conectado por Git).
2. Abrí la dirección: la app carga un campo de ejemplo con lluvias simuladas.
3. Tocá **Importar KML** (o arrastrá el KML/KMZ sobre el mapa). Cada KML es un campo: los polígonos son lotes y los puntos se toman como pluviómetros. Al importar el primero se quita el ejemplo.
4. Opcional: escribí una clave en `const CLAVE = '';` dentro de `api.php`. La app la pide una vez por dispositivo.

Si se abre sin servidor (doble clic en el archivo), funciona igual y guarda en ese navegador.

## Uso
- **Agregar pluviómetro** (botón azul sobre el mapa): tocá el lugar en el mapa o usá **Usar mi GPS** parado al lado del pluviómetro. Se asigna solo al campo y lote donde cae.
- **Editar**: arrastrá los marcadores para moverlos, renombralos o trazá su área.
- **Todos los campos** (en el selector de campo): muestra todos los campos juntos en el mapa; el gráfico y el ranking suman a todos, ponderando por superficie.
- **Capas › Mostrar**: contornos de lotes, nombres de lotes, y perímetro y caminos del KML. Un polígono que encierra a varios lotes se toma como perímetro del campo; las líneas abiertas, como caminos o cortinas.
- Cada pluviómetro representa el área de los lotes más cercana a él (polígonos de Thiessen, recortados por lote). En la ficha, **Dibujar área** permite trazarla a mano; los demás se recalculan solos.
- Tocá un pluviómetro para cargar los mm del día o de otra fecha. Si ya había un dato ese día, se reemplaza.
- El promedio del campo pondera cada pluviómetro por las hectáreas que representa. Los días sin registro cuentan como 0 mm.
- **Capas**: color por área de pluviómetro o por lote, e imágenes satelitales superpuestas (nubes GOES e IMERG de NASA GIBS), más un enlace al satélite del SMN.
- El clima se actualiza cada 20 minutos (Open-Meteo) con la ubicación del GPS o el centro del campo que elijas.
- **Exportar**: CSV de registros (Excel) y copia de seguridad JSON, que se puede restaurar.

## Versiones
La versión visible sale de `VERSION` en `app.js`. Al publicar una versión nueva se actualizan juntos `VERSION`, los `?v=` de `index.html` y `version.json`; la app consulta `version.json` cada 5 minutos y al volver a la pestaña, y avisa con el botón **Actualizar**.

## Relieve 3D
Botón del cubo en la barra del mapa. El relieve sale de AWS Terrain Tiles (formato terrarium, ~30 m en Argentina) y la superficie de Esri World Imagery; el motor 3D (Three.js) y `vista3d.js` se cargan solo al abrir la vista. La exageración vertical se elige entre ×10 y ×100.

## Acceso
Pantalla de ingreso «rodma.dev». Los usuarios se guardan en `datos/usuarios.json` del servidor (contraseñas cifradas), nunca en el repositorio. El primer usuario se crea con un código de activación de un solo uso; en `api.php` solo está su huella SHA-256.

## Alertas meteorológicas

- **SMN (oficial):** alertas del Sistema de Alerta Temprana y avisos a muy corto plazo, del feed CAP del SMN (licencia CC BY 4.0). El servidor lee el feed cada 10 minutos, guarda cada aviso en `datos/cap/` y avisa solo si el polígono de la alerta cubre un campo o el equipo.
- **Modelos:** ECMWF, GFS, ICON y GEM vía Open-Meteo, próximas 48 h. Se avisa cuando al menos 2 de los 4 superan el umbral.
- **Umbrales (región pampeana):** ráfagas 65 / 90 / 120 km/h; viento 50 / 75 / 100 km/h; lluvia 30 / 60 mm en 12 h y 100 mm en 24 h; tormenta con granizo o ráfagas de 90 km/h = naranja; helada 0 / -3 / -6 °C; calor 38 / 40 / 42 °C.
- **Notificaciones:** con la app abierta o en segundo plano (service worker `sw.js`). En el celular se pide la ubicación al abrir y el permiso de notificaciones con el primer toque.
