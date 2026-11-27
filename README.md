# METRON · Suite de instrumentos de medición

Aplicación web progresiva (PWA) instalable en Android, iOS y escritorio. Funciona **sin conexión**, sin anuncios y sin dependencias externas.
Diseño propio "instrumento moderno" con 4 temas: **Titanio**, **Neón**, **Latón clásico** y **Claro**.

## Instrumentos

| Instrumento | Funciones |
|---|---|
| **Regla** | Doble escala (cm/mm en un borde, pulgadas a 1/16" en el otro), dos marcadores A‑B, fijar origen en 0, invertir origen, ajuste a 1 mm, lectura en mm, cm, pulgadas decimales y fraccionarias. Se orienta sola al lado largo de la pantalla. |
| **Cinta métrica** | Cinta amarilla con gancho, marcas rojas cada 10 cm, medición **por tramos ilimitados** (mide objetos más largos que el teléfono), deshacer tramo. |
| **Calibre digital** | Calibre Vernier en pantalla con mordazas, escala nonio (0.1 mm), pantalla LCD con resolución de 0.05 mm, **ZERO/INC** (medición incremental), **HOLD**, mm/in y ajuste fino ±0.05 mm. |
| **Transportador** | Modo 180° y 360°, dos brazos extendidos hasta el borde, suplemento/reflejo y radianes, ajuste a 1°, **Cámara AR** (transportador sobre la imagen de la cámara). |
| **Nivel de burbuja** | Ojo de buey + 2 viales lineales, alerta háptica y sonora al nivelar (±0.5°), calibración de cero (para fundas), bloqueo de lectura. |
| **Inclinómetro** | Teléfono apoyado sobre su canto: ángulo, **% de pendiente** y relación 1:N (rampas, techos, escaleras). |
| **Brújula** | Rosa de los vientos de 16 puntos, fijar rumbo y desviación hacia él. |
| **Sonómetro** | dB aproximados con medidor de zonas (seguro/precaución/peligro), mín/prom/máx, gráfica en vivo y clasificación (susurro, conversación, tráfico…). |
| **Foto‑medida** | Mide distancias y **áreas** en fotos a partir de un objeto de referencia (tarjeta, hoja carta, A4, moneda…), con **lupa de precisión** al arrastrar y foto de ejemplo incluida. |
| **Calculadora** | Rectángulo, círculo, triángulo (Herón), caja, cilindro, esfera, cono y **habitación/pintura** (litros y cubetas). |
| **Conversor** | Longitud, área, volumen, ángulo (incl. % de pendiente), masa y temperatura, con tabla de equivalencias. |
| **Ejemplos** | Objetos reales a tamaño real (tarjeta, monedas MXN/€/USD, pila AA, microSD, nano SIM…) y 8 guías paso a paso con resultados de ejemplo. |
| **Historial** | Guarda cada medición, exportación a CSV y compartir. |

Extras: vibración háptica en cada centímetro, pantalla siempre encendida mientras mides, accesos directos en el ícono de la app, modo demostración de sensores en equipos sin giroscopio.

## Calibración (importante)
Cada pantalla tiene densidad distinta. Ve a **Ajustes → Calibración de pantalla**, apoya una tarjeta bancaria o una moneda en la esquina amarilla y mueve el control hasta que el borde coincida. También puedes escribir el **PPI físico** de tu teléfono (aparece en su ficha técnica).

## Probar en tu PC
```powershell
node serve.js
```
Abre http://localhost:8090. Usa las herramientas de desarrollo del navegador (modo dispositivo) para simular un teléfono.

## Instalar en el teléfono
Los sensores, la cámara y el micrófono requieren **HTTPS**. Publica la carpeta `Metron` en cualquier hosting estático gratuito (GitHub Pages, Netlify, Cloudflare Pages, Vercel), ábrela en el teléfono y elige **"Instalar app"** (Android/Chrome) o **Compartir → Añadir a pantalla de inicio** (iPhone/Safari).

## Publicar en Google Play
1. Publica la PWA en HTTPS.
2. Entra a https://www.pwabuilder.com, pega la URL y genera el paquete **Android (TWA)**; obtendrás el `.aab` firmado para subir a Play Console.
3. Alternativa: envolverla con **Capacitor** (`npx cap add android`) si quieres acceso nativo adicional.
4. Para Play Store convendrá añadir íconos PNG de 192 y 512 px (exportados desde `icons/icon.svg`).

## Estructura
```
Metron/
├── index.html            Interfaz y vistas
├── css/app.css           Estilos y temas
├── js/app.js             Lógica de todos los instrumentos
├── manifest.webmanifest  Configuración de app instalable
├── sw.js                 Service worker (modo sin conexión)
├── icons/icon.svg        Ícono
└── serve.js              Servidor local de pruebas
```

## Privacidad
Todo se procesa en el dispositivo. Fotos, audio y mediciones nunca se envían a ningún servidor; el historial se guarda en el almacenamiento local del navegador.

## Limitaciones
- La precisión de la regla y el calibre depende de la calibración (≈ ±0.2 mm calibrado).
- El sonómetro usa el micrófono del teléfono: valores orientativos, no certificados (ajusta el desfase en Ajustes si comparas con un sonómetro real).
- La brújula requiere magnetómetro; algunos navegadores de escritorio no lo exponen.
- Foto‑medida asume que la referencia y el objeto están en el mismo plano y la foto se toma de frente.
