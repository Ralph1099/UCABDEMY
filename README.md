# UCABDEMY

Plataforma web de acompañamiento académico para los estudiantes de la UCAB Guayana. Tiene videos y cursos con búsqueda por lo que se dice en ellos, tutorías en línea con videollamada y pizarra compartida, tutorías presenciales con asistencia por código QR, planificación del próximo semestre y un asistente de inteligencia artificial que responde con el contenido publicado y enlaza el video en el minuto exacto.

Es el sistema del trabajo de grado de Ralph Antar y Emilio Falconi, de Ingeniería Informática.

## Instalación rápida

Hace falta [Node.js 22.12 o más reciente](https://nodejs.org), [Docker](https://docs.docker.com/get-started/get-docker/) encendido, 8 GB de memoria y unos 5 GB libres en el disco. En la carpeta del proyecto:

```bash
npm run instalar -- --demo
npm run dev
```

El primer comando instala las dependencias, enciende la base de datos y los demás servicios, descarga los modelos de transcripción y búsqueda, y carga datos de ejemplo. El segundo enciende el sistema en http://localhost:3100.

Todas las cuentas de ejemplo usan la contraseña `demo-2026`:

| Correo | Qué puede hacer |
|---|---|
| `estudiante@demo.test` | Estudiante con tutorías reservadas y un plan de semestre |
| `tutora@demo.test` | Tutora verificada, con videos y tutorías publicadas |
| `tutor@demo.test` | Tutor verificado de otras materias |
| `aspirante@demo.test` | Estudiante con una solicitud para ser tutor en espera |
| `admin@demo.test` | Administración |

Los correos que envía el sistema se leen en http://localhost:8025. Los videos de ejemplo se convierten y transcriben al arrancar; tardan unos cinco minutos en estar completos.

Las tutorías de ejemplo se programan a partir del momento en que se cargan los datos, y dos de ellas quedan en curso durante tres horas. Para volver a tenerlas en curso otro día, por ejemplo antes de una demostración, se ejecuta `npm run bd:demo -- --rehacer` con el sistema encendido. Los videos se transcriben de nuevo, así que conviene hacerlo unos minutos antes.

Para empezar con la base de datos vacía se omite `-- --demo` y se crea la primera cuenta con `npm run crear-admin`. La instalación en un servidor, con dominio y HTTPS, está en el [manual del sistema](docs/manual-del-sistema.md).

## El asistente de IA

Recién instalado, el asistente muestra los fragmentos de video y de documento donde se habla de lo que se pregunta, sin redactar una respuesta. Para que redacte hace falta un modelo de lenguaje, que se elige en el archivo `.env`:

```bash
# Claude, de pago por uso. Crea la credencial con:
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
# y en .env:
ASISTENTE_PROVEEDOR=anthropic
```

```bash
# Modelo abierto en la misma máquina, sin costo por uso:
docker compose --profile ia up -d ollama
docker compose exec ollama ollama pull qwen3:4b
# y en .env:
ASISTENTE_PROVEEDOR=abierto
```

El manual del sistema explica las dos opciones y cómo compararlas en exactitud, tiempo y costo.

## Documentación

| Documento | Para quién |
|---|---|
| [Manual de usuario](docs/manual-de-usuario.md) | Estudiantes, tutores, administración y profesores que recomiendan |
| [Manual del sistema](docs/manual-del-sistema.md) | Quien instala y mantiene la plataforma |
| [Arquitectura](docs/arquitectura.md) | Quien va a modificar el código o evaluar el diseño |
| [Modelo de datos](docs/modelo-de-datos.md) | Diagramas entidad-relación y las 47 tablas |
| [API](docs/api.md) | Las 140 rutas, con lo que hace cada una y quién puede usarla |
| [Protocolo de pruebas](docs/protocolo-de-pruebas.md) | Casos de prueba por historia de usuario, carga, piloto y evaluación del asistente |

## Tecnologías

Next.js y React en la web; Node.js con Fastify en la API; PostgreSQL con pgvector para los datos, la búsqueda y la cola de trabajos; Excalidraw en la pizarra, sincronizada por WebSocket; WebRTC en la videollamada; Whisper en la transcripción; SeaweedFS como almacenamiento de objetos compatible con S3. El asistente trabaja con la API de Claude o con un modelo abierto.

## Estructura

```
apps/api          API REST, salas por WebSocket y trabajador en segundo plano
  src/modulos     un módulo por cada fila de la tabla de módulos del trabajo de grado
  src/comun       base de datos, sesiones, almacenamiento, cola, búsqueda
  migraciones     esquema de la base de datos, un archivo por módulo
  semillas        planes de estudio de Ingeniería Informática y datos de ejemplo
  herramientas    comandos de instalación, evaluación y documentación
  pruebas         unitarias, de integración y de carga
apps/web          aplicación web
  src/app         una carpeta por página
  src/componentes piezas compartidas, reproductor y sala de tutorías
  pruebas         unitarias y funcionales (Playwright)
docs              documentación, con sus capturas y diagramas en PNG
infra             instaladores, respaldos y configuración del servidor web
```

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Enciende la API, el trabajador y la web, y los recarga al cambiar el código |
| `npm run compilar` y `npm run iniciar` | Prepara la web y enciende todo en modo de producción |
| `npm run infra` / `npm run infra:parar` | Enciende o detiene PostgreSQL, el almacenamiento, el correo de prueba y TURN |
| `npm run bd:migrar` | Aplica los cambios pendientes de la base de datos |
| `npm run bd:semilla` | Carga la malla de Ingeniería Informática y los temas |
| `npm run bd:demo` | Carga los datos de ejemplo. Con `-- --quitar` los borra; con `-- --rehacer` los carga de nuevo |
| `npm run crear-admin` | Crea una cuenta de administración |
| `npm run borrar-cuenta -- correo` | Muestra qué guarda la plataforma de una persona; con `--confirmar`, lo borra |
| `npm run evaluar` | Mide el asistente con el conjunto de preguntas |
| `npm run medir-busqueda` | Mide si la búsqueda encuentra el pasaje que responde cada pregunta |
| `npm run prueba` | Pruebas unitarias y de integración |
| `npm run prueba:e2e` | Pruebas funcionales en el navegador, con el sistema encendido |
| `npm run prueba:carga` | Pruebas de carga |
| `npm run tipos` y `npm run lint` | Revisan el código sin ejecutarlo |
| `npm run documentar` | Actualiza la referencia de la API y del modelo de datos |
| `npm run diagramas` | Convierte los diagramas de la documentación en imágenes, en `docs/diagramas` |
| `npm run capturas` | Vuelve a tomar las imágenes del manual de usuario, con el sistema encendido y los datos de ejemplo |
