# Manual del sistema

Explica cómo instalar, configurar y mantener UCABDEMY. Para seguirlo basta con saber abrir una terminal y copiar comandos.

- [1. Qué se instala](#1-qué-se-instala)
- [2. Instalación en una computadora](#2-instalación-en-una-computadora)
- [3. Instalación en un servidor](#3-instalación-en-un-servidor)
- [4. Primeros pasos después de instalar](#4-primeros-pasos-después-de-instalar)
- [5. El asistente de IA](#5-el-asistente-de-ia)
- [6. Configuración](#6-configuración)
- [7. Mantenimiento](#7-mantenimiento)
- [8. Problemas frecuentes](#8-problemas-frecuentes)
- [9. Arquitectura y API](#9-arquitectura-y-api)

Hay dos formas de instalar. La de la sección 2 sirve para probar el sistema o modificar el código en una computadora con Windows, macOS o Linux. La de la sección 3 es la que se usa en el piloto: deja el sistema en un servidor con dominio propio y HTTPS.

## 1. Qué se instala

| Parte | Qué hace | Puerto |
|---|---|---|
| Web | Las páginas que ve la gente | 3100 |
| API | Atiende las peticiones de la web y las salas de tutoría, y envía los correos | 4000 |
| Trabajador | Convierte y transcribe videos, prepara grabaciones, crea los recordatorios y cierra las tutorías que ya pasaron | ninguno |
| PostgreSQL con pgvector | Guarda los datos y hace las búsquedas | 5433 |
| SeaweedFS | Guarda los videos, los documentos y las fotos | 8333 |
| Mailpit | Buzón de prueba que muestra los correos sin enviarlos | 8025 |
| coturn (TURN) | Retransmite el audio y el video cuando la red no deja conectar a dos personas directamente | 3478 y 49160 a 49200 |
| Caddy | Solo en el servidor. Pone HTTPS y reparte las peticiones | 80 y 443 |

En una computadora, la web, la API y el trabajador corren con Node.js, y el resto en Docker. En un servidor todo corre en Docker.

## 2. Instalación en una computadora

### Requisitos

- Node.js 22.12 o más reciente: https://nodejs.org
- Docker Desktop en Windows y macOS, o Docker Engine con Compose en Linux: https://docs.docker.com/get-started/get-docker/
- 8 GB de memoria y unos 5 GB libres en el disco.
- Conexión a internet durante la instalación. Se descargan cerca de 2 GB.
- Chrome, Edge, Firefox o Safari al día. El mínimo es Chrome 111 o Safari 16.4.

### Pasos

1. Abre Docker Desktop y espera a que indique que está encendido.
2. Abre una terminal en la carpeta del proyecto, la que contiene `package.json`.
3. Instala:

   ```bash
   npm run instalar -- --demo
   ```

   El programa revisa los requisitos, crea el archivo `.env` con la configuración, instala las dependencias, enciende los servicios, descarga los modelos de transcripción y búsqueda, crea las tablas y carga el plan de estudios. Con `--demo` carga además personas, videos y tutorías de ejemplo. Al terminar muestra «UCABDEMY está listo». Si algo falla, dice qué hacer, y el comando se puede repetir: conserva lo que ya estaba hecho.

4. Enciende el sistema:

   ```bash
   npm run dev
   ```

5. Abre http://localhost:3100 y entra con `estudiante@demo.test` y la contraseña `demo-2026`. Las demás cuentas de ejemplo están en el [README](../README.md).

La terminal muestra lo que hace cada parte, con las marcas `[api]`, `[trabajador]` y `[web]`. Los primeros minutos el trabajador convierte y transcribe los videos de ejemplo; mientras tanto la biblioteca los muestra con su porcentaje.

Para apagar el sistema se pulsa Ctrl+C en esa terminal y luego `npm run infra:parar`. Para encenderlo otro día: `npm run infra` y `npm run dev`.

`npm run dev` recarga las páginas cuando cambia el código y por eso es más lento. Para probarlo como en el servidor se usan `npm run compilar` una vez y después `npm run iniciar`.

### Sin datos de ejemplo

Si se instala con `npm run instalar`, sin `--demo`, la base de datos queda solo con el plan de estudios y los temas. La primera cuenta se crea con:

```bash
npm run crear-admin
```

Pide el correo, el nombre, el apellido y la contraseña. Los códigos de registro de las demás cuentas llegan al buzón de prueba, en http://localhost:8025.

### Probar desde un teléfono

El teléfono debe estar en la misma red wifi. Los navegadores solo dan acceso a la cámara y al micrófono en páginas con HTTPS, así que hace falta un certificado de prueba:

1. Averigua la dirección de la computadora en la red, por ejemplo `192.168.1.20`. En Windows la muestra `ipconfig`, y en Linux `hostname -I`.
2. En `.env`, cambia estas líneas con esa dirección:

   ```bash
   URL_WEB=https://192.168.1.20:3100
   STUN_URLS=stun:192.168.1.20:3478
   TURN_URLS=turn:192.168.1.20:3478?transport=udp,turn:192.168.1.20:3478?transport=tcp
   TURN_IP_EXTERNA=192.168.1.20
   ```

3. Vuelve a encender los servicios con `npm run infra`.
4. Abre tres terminales y ejecuta un comando en cada una: `npm run dev:api`, `npm run dev:trabajador` y `npm run dev:https -w apps/web`. La primera vez, Next.js descarga el programa mkcert y crea con él una autoridad de certificación que solo vale en esa computadora. Windows y macOS piden permiso para instalarla. Si la respuesta es que no, la página arranca sin HTTPS y la cámara del teléfono no funcionará.
5. En el teléfono abre `https://192.168.1.20:3100` y acepta la advertencia del certificado, que en este caso es la esperada.

Si el teléfono no carga la página, el cortafuegos de la computadora está bloqueando el puerto 3100. Al terminar, deja `.env` como estaba y vuelve a ejecutar `npm run infra`. Para quitar la autoridad de certificación, ejecuta `mkcert -uninstall` con el programa que Next.js guardó en su carpeta de caché (en Windows, `%LOCALAPPDATA%\mkcert`).

## 3. Instalación en un servidor

### Requisitos

- Un servidor Linux de 64 bits (x86-64) con 4 núcleos, 8 GB de memoria y 80 GB de disco. En la instalación de prueba, el sistema completo ocupó 3,3 GB de memoria mientras transcribía. Los videos ocupan la mayor parte del disco. Para calcularlo, cuenta 1 GB por cada hora de clase filmada; los de láminas o pantalla ocupan mucho menos (los de ejemplo, 136 MB por hora).
- Docker Engine con Compose: https://docs.docker.com/engine/install/
- Un dominio o subdominio que apunte a la dirección IP del servidor. Sin dominio no hay HTTPS, y sin HTTPS el navegador no da acceso a la cámara ni al micrófono.
- Una cuenta de correo con acceso SMTP para enviar los códigos y los avisos. Con Gmail hay que crear una [contraseña de aplicación](https://support.google.com/accounts/answer/185833). Antes del piloto conviene revisar cuántos correos diarios admite el proveedor: cada registro envía uno y cada tutoría avisa a todos sus inscritos.

Estos puertos deben estar abiertos en el cortafuegos del servidor y en el panel del proveedor:

| Puerto | Protocolo | Para qué |
|---|---|---|
| 80 | TCP | Obtener el certificado y pasar a HTTPS |
| 443 | TCP y UDP | La aplicación |
| 3478 | TCP y UDP | STUN y TURN, para conectar las videollamadas |
| 49160 a 49200 | UDP | Audio y video retransmitidos |

La base de datos, el almacenamiento y la API solo aceptan conexiones desde el propio servidor.

### Pasos

1. Copia el proyecto al servidor, por ejemplo a `/opt/ucabdemy`, sin la carpeta `node_modules`.
2. Entra en la carpeta y ejecuta el instalador:

   ```bash
   cd /opt/ucabdemy
   sh infra/instalar-servidor.sh
   ```

3. Responde lo que pregunta: el dominio, la IP pública del servidor y los datos de la cuenta de correo. Si el servidor está detrás de un router o de la red privada de un proveedor, la IP que propone puede ser la interna; escribe la pública.
4. Espera a que construya y encienda el sistema. La primera vez tarda entre 10 y 20 minutos, según la conexión.
5. Cuando lo pida, escribe los datos de la primera cuenta de administración.

Al terminar muestra la dirección del sitio. El instalador genera al azar las contraseñas de la base de datos, del almacenamiento y de TURN, y las guarda en `.env`. Ese archivo es necesario para restaurar un respaldo, así que conviene guardar una copia fuera del servidor.

### Comprobar la instalación

1. `docker compose ps` muestra siete servicios encendidos: `api`, `trabajador`, `web`, `caddy`, `postgres`, `almacen` y `turn`.
2. `https://TU-DOMINIO/api/salud` responde `{"estado":"bien","entorno":"produccion"}`.
3. El navegador muestra el sitio como seguro, sin advertencias.
4. Al registrar una cuenta con un correo institucional llega el código.
5. Al subir un video corto, termina publicado y con transcripción.
6. Dos personas en redes distintas, por ejemplo una con wifi y otra con datos del teléfono, entran a la sala de una tutoría de prueba, se ven y se oyen. Esto comprueba el servidor TURN.

## 4. Primeros pasos después de instalar

Desde la cuenta de administración:

1. En Administración, Configuración, revisa las reglas: nota mínima para ser tutor, preguntas diarias al asistente, cupo en línea y espacio por persona. Los valores iniciales son una propuesta y los decide la institución.
2. En Administración, Catálogo, comprueba el plan de estudios. Viene cargada la malla de Ingeniería Informática de septiembre de 2023 (265 UC). La malla deja como variable el código de las electivas; los que empiezan por `ELEC` son propios de la plataforma. Los temas de cada materia son una propuesta inicial que los tutores deben revisar.
3. Si se cargaron datos de ejemplo, bórralos antes del piloto. En una computadora: `npm run bd:demo -- --quitar`. En el servidor: `docker compose exec api npm run bd:demo -- --quitar`.
4. Pide a los tutores del piloto que hagan su solicitud en «Quiero ser tutor» y apruébalas en Administración, Tutores.

## 5. El asistente de IA

El asistente busca en las transcripciones y los documentos publicados. Esa búsqueda funciona siempre, sin conexión a servicios externos. Para redactar la respuesta necesita un modelo de lenguaje, que se elige con `ASISTENTE_PROVEEDOR` en `.env`:

| Valor | Qué hace | Costo |
|---|---|---|
| `ninguno` | Muestra hasta tres fragmentos donde se habla del tema, sin redactar | Ninguno |
| `anthropic` | Redacta con la API de Claude | Por uso. En `claude-opus-5-6`, 4 USD por millón de tokens de entrada y 20 USD por millón de salida |
| `abierto` | Redacta con un modelo abierto, en Ollama u otro servidor compatible | Ninguno por respuesta. Sin tarjeta gráfica, cada respuesta puede tardar minutos |

Si el modelo falla o se queda sin saldo, el asistente vuelve a mostrar fragmentos en vez de dar un error.

### Con la API de Claude

1. Crea una cuenta en https://platform.claude.com y agrega saldo.
2. Da la credencial al sistema. En una computadora, lo más sencillo es iniciar sesión con la herramienta `ant`; en un servidor se usa una clave.

   ```bash
   ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
   ```

   En el servidor: `ANTHROPIC_API_KEY=` seguida de la clave, en `.env`.
3. En `.env` pon `ASISTENTE_PROVEEDOR=anthropic`.
4. Reinicia: Ctrl+C y `npm run dev` en una computadora, o `docker compose up -d` en el servidor.

`ANTHROPIC_MODELO` cambia el modelo y `ANTHROPIC_ESFUERZO` cuánto razona antes de responder. Conviene fijar un límite de gasto mensual en la consola de Anthropic, además del límite de preguntas diarias por persona.

### Con un modelo abierto

En una computadora:

```bash
docker compose --profile ia up -d ollama
docker compose exec ollama ollama pull qwen3:4b
```

y en `.env`: `ASISTENTE_PROVEEDOR=abierto`. El modelo ocupa unos 2,5 GB en el disco y 4 GB de memoria. En el servidor se usan los mismos dos comandos y, además, `ABIERTO_URL=http://ollama:11434/v1`.

También sirve cualquier servicio que ofrezca `/v1/chat/completions`: se indican su dirección, el nombre del modelo y la clave en `ABIERTO_URL`, `ABIERTO_MODELO` y `ABIERTO_CLAVE`. Si cobra por uso, `PRECIO_ENTRADA_USD` y `PRECIO_SALIDA_USD` permiten calcular el costo.

### Comparar los dos modelos

La comparación de la fase 2 y la meta de 80 % de respuestas correctas se miden con el mismo conjunto de preguntas:

1. Los tutores agregan las preguntas en Revisión, Evaluación. También se pueden importar de un archivo CSV con tres columnas separadas por punto y coma (código de la materia, pregunta y respuesta esperada), y entonces un tutor de la materia debe aprobarlas en esa página. Si una fila tiene un error no entra ninguna, y las que ya estaban no se repiten, así que se puede volver a importar el mismo archivo con más preguntas. En una computadora:

   ```bash
   npm run evaluar -- --importar preguntas.csv
   ```

   En el servidor:

   ```bash
   docker compose cp preguntas.csv api:/tmp/preguntas.csv
   docker compose exec api npm run evaluar -- --importar /tmp/preguntas.csv
   ```

2. La administración empieza una ronda con cada modelo, desde la misma página. Los dos deben estar configurados en `.env`.
3. Los tutores califican cada respuesta.
4. Administración, Validación, muestra los aciertos, el tiempo medio y el costo por pregunta de cada modelo.

### Qué datos salen del servidor

Con `anthropic` se envían a la API la pregunta, los últimos turnos de esa conversación y los fragmentos encontrados. No se envían el nombre, el correo ni ningún otro dato de quien pregunta. Anthropic conserva durante 30 días los datos que recibe el modelo `claude-opus-5-6`. Con `abierto` en el mismo servidor no sale nada. La transcripción y la búsqueda siempre se hacen en el servidor.

## 6. Configuración

La configuración está en el archivo `.env`. Después de cambiarlo hay que reiniciar: en una computadora, Ctrl+C y `npm run dev`; en el servidor, `docker compose up -d`.

| Variable | Para qué sirve |
|---|---|
| `URL_WEB` | Dirección con la que se abre la aplicación. Se usa en los enlaces de los correos y para rechazar peticiones de otros sitios |
| `DOMINIOS_CORREO` | Dominios que pueden registrarse, separados por coma |
| `ORIGENES_PERMITIDOS` | Otras direcciones desde las que se puede usar la API. Normalmente vacía |
| `DATABASE_URL` | Conexión con PostgreSQL. En el servidor se arma sola con `POSTGRES_CLAVE` |
| `S3_URL`, `S3_REGION`, `S3_CONTENEDOR`, `S3_CLAVE_ACCESO`, `S3_CLAVE_SECRETA` | Almacenamiento de archivos. Sirve cualquier servicio compatible con S3 |
| `S3_ENLACES_DIRECTOS` | Con `true`, el navegador descarga los videos directo del almacenamiento. Solo si el almacenamiento está en la nube y es accesible desde internet |
| `CORREO_SERVIDOR`, `CORREO_PUERTO`, `CORREO_USUARIO`, `CORREO_CLAVE`, `CORREO_REMITENTE` | Cuenta desde la que se envían los correos |
| `STUN_URLS`, `TURN_URLS`, `TURN_SECRETO`, `TURN_IP_EXTERNA` | Servidor de apoyo de las videollamadas |
| `ASISTENTE_PROVEEDOR` y las que empiezan por `ANTHROPIC_`, `ABIERTO_` y `PRECIO_` | Modelo de lenguaje, sección 5 |
| `MODELO_WHISPER` | Modelo de transcripción. `onnx-community/whisper-base` tarda menos y se equivoca más que `onnx-community/whisper-small` |
| `MAX_MB_VIDEO`, `MAX_MINUTOS_VIDEO`, `MAX_MB_MATERIAL` | Tamaño y duración máximos de cada archivo |
| `DOMINIO`, `POSTGRES_CLAVE`, `COMPOSE_FILE` | Solo en el servidor. Las escribe el instalador |

Las reglas que dependen de la institución (nota mínima, preguntas diarias, cupo, espacio por persona y encuesta) se cambian en Administración, Configuración, sin reiniciar.

Para usar un almacenamiento en la nube, como Amazon S3, Cloudflare R2 o Backblaze B2, se crea un contenedor privado y se ponen su dirección y sus claves en las variables `S3_`. Si ya hay archivos subidos, hay que copiarlos antes al contenedor nuevo con las mismas rutas.

## 7. Mantenimiento

Los comandos de esta sección se ejecutan en el servidor, en la carpeta del proyecto.

### Encender, apagar y ver qué pasa

```bash
docker compose ps                      # estado de cada parte
docker compose logs -f api             # mensajes de la API; también trabajador, web, caddy, postgres, turn
docker compose restart trabajador      # reinicia una parte
docker compose stop                    # apaga todo
docker compose up -d                   # enciende todo
```

El sistema se enciende solo cuando el servidor se reinicia, por ejemplo después de una falla de electricidad. Los videos que se estaban convirtiendo o transcribiendo vuelven a empezar solos unos dos minutos después, y una ronda de evaluación del asistente sigue con las preguntas que faltaban.

Para vigilarlo desde fuera, un servicio de monitoreo puede consultar `https://TU-DOMINIO/api/salud` cada pocos minutos.

### Respaldos

```bash
sh infra/respaldar.sh
```

Crea una carpeta en `respaldos/` con la base de datos, los archivos y la configuración. Mientras copia los archivos no se pueden abrir los videos ni los documentos, así que conviene hacerlo de madrugada. Esta línea, agregada con `crontab -e`, lo hace todos los días a las 3:00 y borra los de más de 14 días:

```
0 3 * * * cd /opt/ucabdemy && sh infra/respaldar.sh >> respaldos.log 2>&1 && find respaldos -mindepth 1 -maxdepth 1 -mtime +14 -exec rm -r {} +
```

Un respaldo guardado en el mismo servidor se pierde si falla el disco. Hay que copiar la carpeta a otra máquina, por ejemplo con `rsync -a servidor:/opt/ucabdemy/respaldos/ ./respaldos/`. Contiene datos personales y contraseñas del sistema: debe quedar en un lugar de acceso restringido.

### Restaurar un respaldo

```bash
sh infra/restaurar.sh respaldos/2027-01-15-030000
```

Reemplaza la base de datos y los archivos actuales por los del respaldo, después de pedir confirmación. En un servidor nuevo, primero se copia el proyecto, se guarda el archivo `env` del respaldo con el nombre `.env`, se ejecuta `docker compose up -d --build --wait` y después se restaura.

Durante el piloto conviene ensayar una restauración antes de necesitarla.

### Actualizar a una versión nueva

```bash
sh infra/respaldar.sh
# copiar los archivos de la versión nueva sobre los anteriores, sin tocar .env ni respaldos/
docker compose up -d --build --wait
```

Los cambios de la base de datos se aplican solos al encender. Las tutorías en curso se interrumpen unos segundos y las personas vuelven a entrar.

### Borrar los datos de una persona

Si alguien se retira del piloto y pide que se borren sus datos:

```bash
docker compose exec api npm run borrar-cuenta -- ana@est.ucab.edu.ve
```

El comando dice qué se borraría: videos, comentarios, inscripciones, preguntas y respuestas a la encuesta. Para borrarlo se repite con `--confirmar` al final, y no se puede deshacer. En una computadora se usa `npm run borrar-cuenta -- ana@est.ucab.edu.ve`. Los respaldos anteriores conservan los datos hasta que se borran.

Para impedir que una persona entre, sin perder nada, basta con suspender su cuenta en Administración, Usuarios.

### Espacio en disco

`df -h` muestra el espacio libre. Los videos originales se borran después de convertirlos; quedan las versiones de 720p y 360p y el audio. Las cargas que nadie terminó o publicó se borran a los dos días. Si falta espacio, `docker image prune` borra versiones anteriores de las imágenes. El límite por persona se baja en Administración, Configuración, y no afecta lo que ya está publicado.

### Borrar el sistema

`docker compose down` apaga y quita los contenedores, y conserva los datos. `docker compose down -v` borra también la base de datos y los archivos, sin posibilidad de recuperarlos.

## 8. Problemas frecuentes

| Qué pasa | Por qué y qué hacer |
|---|---|
| `port is already allocated` al instalar | Otro programa usa ese puerto. Ciérralo, o cambia el primer número en la línea `ports` de `docker-compose.yml` y el mismo puerto en `.env` |
| `Cannot connect to the Docker daemon` o Docker no responde | Docker Desktop está cerrado. Ábrelo y espera a que termine de encender |
| La instalación se detiene por falta de espacio | Hacen falta unos 5 GB. `docker system df` muestra cuánto ocupa Docker |
| La página dice que no se pudo conectar | La API está apagada. En una computadora, revisa la terminal de `npm run dev`; en el servidor, `docker compose logs api` |
| No llega el código de registro | En una computadora los correos están en http://localhost:8025. En el servidor, `docker compose logs api` muestra si el proveedor los rechazó; lo habitual es una contraseña SMTP equivocada |
| El navegador no da acceso a la cámara o al micrófono | La página no se abrió con HTTPS, o la persona negó el permiso. En Chrome se cambia en el icono a la izquierda de la dirección |
| En la sala dos personas no se ven ni se oyen, pero la pizarra funciona | La videollamada no logra conectarse. Revisa que los puertos 3478 y 49160 a 49200 estén abiertos y que `TURN_IP_EXTERNA` sea la IP pública |
| Un video se queda en «Convirtiendo» | El trabajador está apagado o atiende otro video, porque los procesa de uno en uno. `docker compose logs trabajador` lo muestra |
| La transcripción tarda mucho | Usa el procesador. En la computadora de desarrollo, un video de un minuto tardó entre 15 y 30 segundos. Con `MODELO_WHISPER=onnx-community/whisper-base` tarda menos |
| «Demasiadas peticiones seguidas» | Es el límite contra abusos. Se quita solo en un minuto, o en cinco si fue al iniciar sesión |
| El certificado no se crea en el servidor | El dominio todavía no apunta al servidor o el puerto 80 está cerrado. `docker compose logs caddy` dice cuál de los dos |
| El asistente solo muestra fragmentos | No hay un modelo configurado, o falló. `docker compose logs api` muestra el motivo |
| Se perdió la contraseña de la única cuenta de administración | Se cambia con `docker compose exec api npm run crear-admin -- --correo admin@ucab.edu.ve --clave "la contraseña nueva"`, poniendo el correo de esa cuenta |

## 9. Arquitectura y API

- [Arquitectura](arquitectura.md): capas, módulos, flujos principales, decisiones de diseño y seguridad.
- [Modelo de datos](modelo-de-datos.md): diagramas entidad-relación y descripción de las tablas.
- [API](api.md): rutas, permisos y formato de los errores. Con el sistema encendido hay una versión interactiva en `/api/documentacion`.
- [Protocolo de pruebas](protocolo-de-pruebas.md): cómo ejecutar las pruebas y qué comprueba cada una.
