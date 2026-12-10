# Pluvia v1.19 · Registro de lluvias

## Archivos
- `index.html`, `style.css`, `app.js`: la aplicación.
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
Pantalla de ingreso «Rodma Sistemas». Los usuarios se guardan en `datos/usuarios.json` del servidor (contraseñas cifradas), nunca en el repositorio. El primer usuario se crea con un código de activación de un solo uso; en `api.php` solo está su huella SHA-256.
