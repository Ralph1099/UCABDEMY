# API

La API es REST, responde en JSON y está en `/api`, en la misma dirección que la web. Con el sistema encendido hay una versión interactiva en [/api/documentacion](http://localhost:3100/api/documentacion), y el archivo [openapi.json](openapi.json) sirve para generar clientes o importarla en herramientas como Postman.

La tabla de rutas del final la genera el sistema a partir del código con `npm run documentar`. Una prueba automática recorre todas las rutas y comprueba que cada una exija el acceso que dice la tabla.

## Convenciones

- Los nombres de los campos están en minúsculas y con guion bajo, como las columnas de la base de datos: `materia_id`, `creado_en`.
- Las fechas van en formato ISO 8601 y en UTC. La web las muestra en la hora de Venezuela.
- Las personas, los videos, los documentos, los cursos y las tutorías se identifican con un UUID. Las carreras, las materias y los temas, con un número.
- `GET` consulta, `POST` crea o ejecuta una acción, `PUT` reemplaza, `PATCH` cambia algunos campos y `DELETE` borra. Crear responde 201; las acciones sin contenido responden 204.

## Sesión

`POST /api/sesion` recibe el correo y la contraseña y devuelve la cookie `ucabdemy_sesion`, que dura 30 días. El navegador la envía solo en las siguientes peticiones y el código de la página no puede leerla. Con curl:

```bash
curl -c cookies.txt -H "content-type: application/json" \
  -d '{"correo":"estudiante@demo.test","clave":"demo-2026"}' http://localhost:3100/api/sesion
curl -b cookies.txt "http://localhost:3100/api/videos?buscar=derivada"
```

Las peticiones que cambian datos y vienen de otra dirección web se rechazan, aunque lleven la cookie.

## Errores

Todos tienen la misma forma. `mensaje` está escrito para mostrarse a la persona; `campos` aparece cuando hay que corregir un formulario.

```json
{
  "error": {
    "codigo": "datos_invalidos",
    "mensaje": "Revisa los datos marcados.",
    "campos": { "correo": "Escribe un correo válido." }
  }
}
```

| Estado | Código | Cuándo |
|---|---|---|
| 400 | `datos_invalidos`, `correo_no_institucional`, `codigo_incorrecto`, `codigo_vencido`, `nota_insuficiente`, `tipo_no_admitido`, `muy_grande` | Falta un dato o no es válido |
| 401 | `sin_sesion`, `credenciales` | No hay sesión, venció, o el correo y la contraseña no coinciden |
| 403 | `prohibido`, `correo_sin_verificar` | La cuenta no tiene permiso, falta confirmar el correo o la petición viene de otro sitio |
| 404 | `no_encontrado` | No existe, o la cuenta no puede verlo |
| 409 | `conflicto`, `repetido`, `en_uso`, `correo_registrado`, `cruce_de_horario`, `sin_cupo`, `fuera_de_horario`, `sin_espacio`, `carga_incompleta`, `pregunta_en_curso` | Choca con lo que ya hay o con el momento en que se pide |
| 429 | `limite_alcanzado` | Demasiadas peticiones, o se acabaron las preguntas del día |
| 500 | `error_interno` | Falla del sistema. El detalle queda en los registros, no en la respuesta |

## Límites

| Qué | Límite |
|---|---|
| Peticiones por sesión | 600 por minuto |
| Iniciar sesión | 10 intentos cada 5 minutos, por correo y dirección IP |
| Pedir un código por correo | 6 cada 5 minutos |
| Código de seis dígitos | 5 intentos por código |
| Registrar asistencia | 10 intentos cada 5 minutos |
| Preguntas al asistente | Las que fije la administración, por día y por persona, y una a la vez |
| Mensajes en una sala | 120 por segundo y por persona |

## Permisos por rol

La columna «Quién» de la tabla de rutas indica el requisito mínimo. Muchas acciones dependen además de quién es el autor o de en qué materia está verificado un tutor. Los tutores pueden todo lo que puede un estudiante.

| Acción | Estudiante | Tutor verificado | Administrador |
|---|---|---|---|
| Ver videos, cursos, documentos y tutorías | Sí | Sí | Sí |
| Publicar videos, cursos y documentos | Sí | Sí | Sí |
| Editar o borrar un contenido | El suyo | El suyo | Cualquiera |
| Corregir una transcripción | La de su video | La de cualquier video de su materia | Cualquiera |
| Valorar y comentar | Sí, salvo valorar lo propio | Igual | Igual |
| Inscribirse en tutorías y pedir una | Sí | Sí, salvo en la suya | Sí |
| Publicar tutorías | No | De sus materias | De cualquier materia |
| Entrar a una sala, ver su pizarra y su grabación | Si está inscrito | Si la dirige o está inscrito | Sí |
| Grabar, terminar o cancelar una tutoría | No | La suya | Cualquiera |
| Proyectar el código y corregir la asistencia | No | En la suya | En cualquiera |
| Ver reportes de asistencia | No | De sus tutorías | De todas |
| Preguntar al asistente y reportar respuestas | Sí | Sí | Sí |
| Revisar respuestas y aprobar preguntas de evaluación | No | De sus materias | De todas |
| Empezar una ronda de evaluación | No | No | Sí |
| Aprobar tutores, moderar, editar el catálogo, cambiar las reglas y ver los registros de uso | No | No | Sí |

## Subir un archivo

Los videos y los documentos se envían por partes, para que una conexión inestable no obligue a empezar de nuevo.

1. `POST /subidas` con `proposito` (`video` o `material`), `nombre`, `tipo` y `tamano` en bytes. Devuelve el `id` de la carga y `tamano_parte`, que es de 5 MB.
2. `PUT /subidas/{id}/partes/{numero}` con cada parte como `application/octet-stream`. Los números empiezan en 1 y se pueden enviar varias a la vez.
3. Si se corta la conexión, `GET /subidas/{id}` dice qué partes llegaron.
4. `POST /videos` o `POST /materiales` con `subida_id`, el título, la materia y el tema. A partir de ahí el trabajador convierte e indexa el archivo, y `GET /videos/{id}` informa el avance.

Las cargas sin terminar se borran a los dos días.

## Preguntar al asistente

`POST /asistente/preguntas` responde por partes, como `text/event-stream`:

```
event: texto
data: {"trozo":"Fíjate en cuál es la función de afuera"}

event: fin
data: {"tipo":"respuesta","texto":"…","fuentes":[…],"conversacion_id":null,"restantes":29}
```

`tipo` vale `respuesta` cuando la redactó un modelo, `fragmentos` cuando solo se muestran los pasajes encontrados y `sin_resultados` cuando no hay contenido sobre la pregunta. Cada fuente trae el título, el enlace, y el segundo del video o la página del documento. Si algo falla llega un evento `error` con su mensaje.

El campo `modo` vale `pista` para la primera respuesta y `ampliar` cuando la persona pide más detalle.

## Sala de una tutoría en línea

La sala usa WebSocket en `/ws/sala/{id}`, con la misma cookie de sesión. Los mensajes son JSON con un campo `tipo`.

| Mensaje | Quién lo envía | Contenido |
|---|---|---|
| `bienvenida` | Servidor, al entrar | Participantes, pizarra, chat, servidores STUN y TURN, y si se está grabando |
| `entra`, `sale` | Servidor | Participante que llega o se va |
| `senal` | Navegador | Oferta, respuesta o ruta de WebRTC para otro participante. El servidor la entrega sin leerla |
| `estado` | Ambos | Micrófono, cámara, mano levantada y ahorro de datos |
| `pizarra` | Ambos | Elementos de Excalidraw que cambiaron |
| `puntero` | Ambos | Posición del puntero de cada persona |
| `mensaje` | Ambos | Chat |
| `archivo` | Servidor | Imagen o ecuación nueva en la pizarra |
| `grabacion` | Servidor | Empezó o terminó la grabación |
| `terminar` | Tutor | Cierra la tutoría para todos |
| `fin` | Servidor | La tutoría terminó |

Si no se puede entrar, el servidor cierra la conexión con uno de estos códigos: 4401 sin sesión, 4403 sin inscripción, 4409 la misma persona entró desde otra ventana, 4410 la tutoría terminó, 4425 la sala todavía no abre.

El audio y el video no pasan por la API: van directo de un navegador a otro o por el servidor TURN.

## Rutas

Las rutas se escriben sin el prefijo `/api`.

<!-- generado:rutas -->

### Perfiles y roles

Cuentas, sesiones, perfiles y verificación de tutores.

| Ruta | Qué hace | Quién |
|---|---|---|
| `POST /cuentas` | Registrarse con el correo institucional | Cualquiera |
| `POST /cuentas/verificacion` | Activar la cuenta con el código del correo | Cualquiera |
| `POST /cuentas/codigo` | Pedir un código nuevo | Cualquiera |
| `POST /cuentas/clave` | Crear una contraseña nueva con el código | Cualquiera |
| `POST /sesion` | Iniciar sesión | Cualquiera |
| `GET /sesion` | Usuario con sesión abierta, o null | Cualquiera |
| `DELETE /sesion` | Cerrar sesión | Cualquiera |
| `GET /usuarios/{id}` | Perfil público: videos, valoraciones y sesiones impartidas | Con sesión |
| `GET /usuarios/{id}/foto` | Foto de perfil | Con sesión |
| `PATCH /perfil` | Cambiar los datos propios | Con sesión |
| `PUT /perfil/foto` | Subir la foto de perfil (PNG, JPG o WebP) | Con sesión |
| `DELETE /perfil/foto` | Quitar la foto de perfil | Con sesión |
| `PUT /perfil/clave` | Cambiar la contraseña. Cierra las demás sesiones | Con sesión |
| `PUT /perfil/consentimiento` | Autorizar o no que se guarden las conversaciones con el asistente. Al negarlo se borran las guardadas | Con sesión |
| `GET /perfil/materias-aprobadas` | Materias aprobadas que registró el usuario | Con sesión |
| `PUT /perfil/materias-aprobadas` | Reemplazar la lista de materias aprobadas. Si con ella se completa el semestre, la persona pasa al siguiente; si uno anterior deja de estar completo, vuelve a él | Con sesión |
| `GET /ser-tutor` | Requisitos cumplidos y solicitudes propias | Con sesión |
| `GET /ser-tutor/induccion` | Lecciones y preguntas de la inducción | Con sesión |
| `POST /ser-tutor/induccion` | Responder la inducción | Con sesión |
| `POST /ser-tutor/solicitudes` | Solicitar ser tutor de una materia. Se pide la recomendación al profesor por correo | Con sesión |
| `PUT /ser-tutor/solicitudes/{id}/constancia` | Adjuntar la constancia de notas (PDF o imagen) | Con sesión |
| `GET /recomendaciones/{token}` | Datos de la recomendación pedida a un profesor | Cualquiera |
| `POST /recomendaciones/{token}` | Confirmar o negar la recomendación | Cualquiera |
| `GET /admin/solicitudes-tutor` | Solicitudes con el estado de cada requisito | Administración |
| `GET /admin/solicitudes-tutor/{id}/constancia` | Ver la constancia de notas adjunta | Administración |
| `POST /admin/solicitudes-tutor/{id}/recomendacion` | Registrar una recomendación recibida por otro medio | Administración |
| `POST /admin/solicitudes-tutor/{id}/resolucion` | Aprobar o rechazar. Para aprobar deben estar los tres requisitos | Administración |
| `GET /admin/usuarios` | Buscar usuarios | Administración |
| `PATCH /admin/usuarios/{id}` | Dar o quitar el rol de administrador, suspender o reactivar | Administración |
| `DELETE /admin/usuarios/{id}/materias/{materia}` | Retirar la verificación de tutor en una materia | Administración |

### Catálogo

Carreras, materias, prelaciones y temas.

| Ruta | Qué hace | Quién |
|---|---|---|
| `GET /catalogo` | Todo el catálogo: carreras, materias, planes, prelaciones y temas | Cualquiera |
| `GET /admin/catalogo` | Catálogo con lo que ya no se ofrece y cuánto contenido tiene cada materia | Administración |
| `GET /admin/carreras/{id}/plan` | Plan de estudios como texto, con una materia por línea | Administración |
| `PUT /admin/carreras/{id}/plan` | Reemplazar el plan de estudios de una carrera, con el mismo formato | Administración |
| `PATCH /admin/materias/{id}` | Cambiar o desactivar una materia | Administración |
| `POST /admin/materias/{id}/temas` | Agregar un tema a una materia | Administración |
| `PATCH /admin/temas/{id}` | Renombrar un tema | Administración |
| `DELETE /admin/temas/{id}` | Quitar un tema. Sus videos quedan en la materia, sin tema | Administración |

### Videos y cursos

Carga, búsqueda, valoración, cursos y documentos.

| Ruta | Qué hace | Quién |
|---|---|---|
| `GET /espacio` | Espacio que ocupan los videos y documentos del usuario, y su límite | Con sesión |
| `POST /subidas` | Iniciar la carga de un video o un PDF | Con sesión |
| `GET /subidas/{id}` | Partes ya recibidas, para continuar una carga | Con sesión |
| `DELETE /subidas/{id}` | Cancelar una carga | Con sesión |
| `PUT /subidas/{id}/partes/{numero}` | Enviar una parte (application/octet-stream) | Con sesión |
| `GET /videos` | Buscar y listar videos. Con "buscar" también revisa lo que se dice en cada video | Con sesión |
| `POST /videos` | Publicar un video ya cargado | Con sesión |
| `GET /videos/continuar` | Videos que el usuario dejó a medias | Con sesión |
| `GET /videos/mis-materias` | Videos de las materias que el usuario está cursando o, si ya terminó el semestre, de las del siguiente | Con sesión |
| `GET /videos/{id}` | Detalle de un video | Con sesión |
| `PATCH /videos/{id}` | Cambiar los datos de un video | Con sesión |
| `DELETE /videos/{id}` | Borrar un video y sus archivos | Con sesión |
| `POST /videos/{id}/reproceso` | Reintentar la conversión o la transcripción que falló | Con sesión |
| `GET /videos/{id}/medios/{calidad}` | Archivo de video o audio. Admite Range | Con sesión |
| `GET /videos/{id}/miniatura` | Imagen de portada | Con sesión |
| `GET /videos/{id}/transcripcion` | Transcripción con el segundo de cada frase | Con sesión |
| `PUT /videos/{id}/transcripcion` | Corregir el texto de la transcripción. Vuelve a indexar el video | Con sesión |
| `GET /videos/{id}/subtitulos.vtt` | Subtítulos en WebVTT | Con sesión |
| `PUT /videos/{id}/valoracion` | Valorar un video de 1 a 5, o quitar la valoración con null | Con sesión |
| `PUT /videos/{id}/avance` | Guardar hasta dónde vio el usuario | Con sesión |
| `GET /videos/{id}/comentarios` | Comentarios de un video | Con sesión |
| `POST /videos/{id}/comentarios` | Comentar un video o responder un comentario | Con sesión |
| `DELETE /comentarios/{id}` | Borrar un comentario propio | Con sesión |
| `POST /denuncias` | Avisar de un contenido incorrecto o inapropiado | Con sesión |
| `GET /admin/denuncias` | Contenido denunciado sin resolver | Administración |
| `GET /admin/ocultos` | Contenido que ocultó la administración | Administración |
| `POST /admin/moderacion` | Ocultar, volver a mostrar o descartar las denuncias de un contenido | Administración |
| `GET /cursos` | Listar cursos | Con sesión |
| `POST /cursos` | Crear un curso | Con sesión |
| `GET /cursos/{id}` | Curso con sus videos en orden | Con sesión |
| `PUT /cursos/{id}` | Cambiar un curso y el orden de sus videos | Con sesión |
| `DELETE /cursos/{id}` | Borrar un curso. Sus videos se conservan | Con sesión |
| `GET /materiales` | Buscar y listar documentos | Con sesión |
| `POST /materiales` | Publicar un PDF ya cargado | Con sesión |
| `GET /materiales/{id}` | Datos de un documento | Con sesión |
| `PATCH /materiales/{id}` | Cambiar los datos de un documento | Con sesión |
| `DELETE /materiales/{id}` | Borrar un documento | Con sesión |
| `GET /materiales/{id}/archivo` | Abrir el PDF | Con sesión |

### Agenda

Tutorías en línea y presenciales: publicación, inscripción y solicitudes.

| Ruta | Qué hace | Quién |
|---|---|---|
| `GET /tutorias` | Agenda de tutorías | Con sesión |
| `POST /tutorias` | Publicar una tutoría, una vez o cada semana | Con sesión |
| `GET /tutorias/{id}` | Detalle de una tutoría | Con sesión |
| `PUT /tutorias/{id}` | Cambiar una tutoría. Avisa a los inscritos si cambia la hora o el lugar | Con sesión |
| `POST /tutorias/{id}/cancelacion` | Cancelar una tutoría, o esta y las siguientes de la serie. También una ya cerrada a la que no asistió nadie | Con sesión |
| `POST /tutorias/{id}/finalizacion` | Dar por terminada una tutoría | Con sesión |
| `POST /tutorias/{id}/inscripcion` | Inscribirse. Sin cupos, queda en lista de espera | Con sesión |
| `DELETE /tutorias/{id}/inscripcion` | Cancelar la inscripción. El cupo pasa a quien espera | Con sesión |
| `PUT /tutorias/{id}/valoracion` | Valorar una tutoría a la que se asistió | Con sesión |
| `GET /solicitudes-tutoria` | Solicitudes propias, o las que el tutor puede atender | Con sesión |
| `POST /solicitudes-tutoria` | Pedir una tutoría que no está en la agenda | Con sesión |
| `DELETE /solicitudes-tutoria/{id}` | Cerrar una solicitud propia | Con sesión |

### Tutorías en línea

Sala, pizarra compartida y grabaciones.

| Ruta | Qué hace | Quién |
|---|---|---|
| `GET /tutorias/{id}/recursos` | Grabaciones y pizarra que dejó una tutoría | Con sesión |
| `GET /tutorias/{id}/pizarra` | Contenido de la pizarra, para verla o exportarla a PDF | Con sesión |
| `PUT /tutorias/{id}/pizarra/archivos/{archivo}` | Guardar una imagen o ecuación de la pizarra | Con sesión |
| `GET /tutorias/{id}/pizarra/archivos/{archivo}` | Imagen de la pizarra | Con sesión |
| `POST /tutorias/{id}/grabaciones` | Empezar a grabar. Las partes se envían con PUT /subidas/{id}/partes/{numero} | Con sesión |
| `POST /grabaciones/{id}/cierre` | Terminar la grabación | Con sesión |
| `GET /grabaciones/{id}/medio` | Ver la grabación. Admite Range | Con sesión |
| `DELETE /grabaciones/{id}` | Borrar una grabación | Con sesión |
| `POST /grabaciones/{id}/publicacion` | Publicar la grabación como video de la biblioteca | Con sesión |

### Tutorías presenciales

Asistencia con QR o código y reportes.

| Ruta | Qué hace | Quién |
|---|---|---|
| `GET /tutorias/{id}/codigo` | Código vigente para proyectar en el salón. Cambia cada minuto | Con sesión |
| `POST /asistencias` | Confirmar la asistencia propia con el QR (envía tutoria_id) o escribiendo el código | Con sesión |
| `PUT /tutorias/{id}/asistencias` | El tutor marca o corrige la asistencia de alguien, por usuario o por correo | Con sesión |
| `GET /tutorias/{id}/alternativas` | Opciones para quien no pudo asistir: otras tutorías y videos del tema | Con sesión |
| `GET /reportes/asistencia` | Asistencia y demanda por materia y horario. Un tutor solo ve sus sesiones | Tutores |
| `GET /reportes/asistencia.csv` | Detalle de asistencia para una hoja de cálculo | Tutores |
| `POST /reportes/recordatorios` | Escribir a un estudiante que dejó de asistir | Tutores |

### Planificación

Materias del próximo semestre y recomendaciones.

| Ruta | Qué hace | Quién |
|---|---|---|
| `GET /planificacion` | Períodos que se pueden planificar y cuántas materias tiene cada uno | Con sesión |
| `GET /planificacion/{periodo}` | Materias y temas elegidos para un período | Con sesión |
| `PUT /planificacion/{periodo}` | Guardar las materias y los temas del período | Con sesión |
| `GET /planificacion/{periodo}/recomendaciones` | Videos introductorios de las materias que vienen, contenido para repasar ordenado por reglas y tutorías próximas | Con sesión |

### Asistente de IA

Preguntas, conversaciones, revisión y evaluación de exactitud.

| Ruta | Qué hace | Quién |
|---|---|---|
| `GET /asistente` | Estado del asistente y preguntas que quedan hoy | Con sesión |
| `POST /asistente/preguntas` | Preguntar. Responde por partes (text/event-stream) con los eventos texto, fin y error | Con sesión |
| `GET /asistente/conversaciones` | Conversaciones guardadas del usuario | Con sesión |
| `GET /asistente/conversaciones/{id}` | Mensajes de una conversación | Con sesión |
| `DELETE /asistente/conversaciones/{id}` | Borrar una conversación | Con sesión |
| `POST /asistente/reportes` | Reportar una respuesta incorrecta. Se comparte solo esa pregunta y su respuesta | Con sesión |
| `GET /asistente/reportes` | Respuestas reportadas de las materias del tutor | Tutores |
| `POST /asistente/reportes/{id}/dictamen` | Dictaminar una respuesta reportada. Avisa a quien la reportó | Tutores |
| `GET /asistente/guardadas` | Preguntas y respuestas de las conversaciones guardadas, sin decir de quién son | Tutores |
| `PUT /asistente/guardadas/{id}` | Calificar una respuesta guardada | Tutores |
| `GET /evaluacion/preguntas` | Preguntas del conjunto de evaluación | Tutores |
| `POST /evaluacion/preguntas` | Agregar una pregunta con su respuesta esperada | Tutores |
| `PUT /evaluacion/preguntas/{id}` | Corregir y aprobar una pregunta | Tutores |
| `DELETE /evaluacion/preguntas/{id}` | Quitar una pregunta. Sus resultados anteriores se conservan | Tutores |
| `GET /evaluacion/rondas` | Rondas de evaluación con su exactitud, tiempo promedio y costo | Tutores |
| `POST /evaluacion/rondas` | Hacer responder todo el conjunto a un modelo | Administración |
| `GET /evaluacion/rondas/{id}` | Respuestas de una ronda, para calificarlas | Tutores |
| `PUT /evaluacion/resultados/{id}` | Calificar una respuesta | Tutores |

### Administración

Resumen, parámetros, registros de uso y encuesta SUS.

| Ruta | Qué hace | Quién |
|---|---|---|
| `GET /notificaciones` | Notificaciones recientes | Con sesión |
| `POST /notificaciones/lectura` | Marcar como leídas algunas notificaciones, o todas si no se indican | Con sesión |
| `GET /encuesta` | Encuesta de usabilidad (SUS) | Con sesión |
| `PUT /encuesta` | Responder la encuesta. Se puede cambiar mientras siga abierta | Con sesión |
| `GET /admin/resumen` | Cifras generales, pendientes y actividad por semana | Administración |
| `GET /admin/tareas` | Qué tareas de la prueba piloto completó cada estudiante | Administración |
| `GET /admin/parametros` | Parámetros del sistema | Administración |
| `PATCH /admin/parametros` | Cambiar parámetros | Administración |
| `GET /admin/uso` | Registros de uso agrupados por tipo | Administración |
| `GET /admin/uso.csv` | Registros de uso, uno por fila y sin nombres | Administración |
| `GET /admin/busquedas` | Lo que se buscó en 90 días y no apareció en la biblioteca, sin nombres | Administración |
| `GET /admin/encuesta` | Resultados de la encuesta SUS | Administración |
| `GET /admin/encuesta.csv` | Respuestas SUS sin nombres | Administración |
| `GET /admin/bitacora` | Acciones de los administradores | Administración |

<!-- fin:rutas -->
