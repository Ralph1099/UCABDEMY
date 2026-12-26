# Protocolo de pruebas

Este documento dice qué se prueba, cómo y con qué criterio se da por bueno cada resultado. Cubre las fases 3 y 4 del trabajo de grado: las pruebas automáticas que acompañan al código, las pruebas funcionales y de carga, la evaluación del asistente con 50 preguntas, el piloto de cuatro semanas y la escala SUS.

- [Criterios de logro](#criterios-de-logro)
- [Pruebas automáticas](#pruebas-automáticas)
- [Matriz de trazabilidad](#matriz-de-trazabilidad)
- [Casos de prueba](#casos-de-prueba)
- [Pruebas de carga](#pruebas-de-carga)
- [Evaluación del asistente](#evaluación-del-asistente)
- [Prueba piloto](#prueba-piloto)
- [Escala SUS](#escala-sus)
- [Registro de errores](#registro-de-errores)
- [Resultados hasta ahora](#resultados-hasta-ahora)

## Criterios de logro

Son los de la Tabla 3 del trabajo de grado que dependen de una prueba.

| Objetivo | Criterio | Cómo se comprueba |
|---|---|---|
| 2. Diseñar | Todos los requerimientos de prioridad alta tienen un componente de diseño y un caso de prueba | [Matriz de trazabilidad](#matriz-de-trazabilidad) |
| 3. Implementar | 100 % de las historias de prioridad alta terminadas y con pruebas aprobadas | [Pruebas automáticas](#pruebas-automáticas) y casos CP-01 a CP-13 |
| 4. Validar | Promedio SUS de 70 o más | [Escala SUS](#escala-sus) |
| 4. Validar | 80 % o más de respuestas correctas en las 50 preguntas | [Evaluación del asistente](#evaluación-del-asistente) |
| 4. Validar | Ningún error crítico abierto | [Registro de errores](#registro-de-errores) |
| 5. Documentar | Una persona ajena al equipo instala la plataforma con el manual del sistema | Caso CP-21 |

## Pruebas automáticas

Se ejecutan desde la carpeta del proyecto, con el sistema instalado como indica el [manual del sistema](manual-del-sistema.md).

| Tipo | Cantidad | Qué prueban | Comando |
|---|---:|---|---|
| Unitarias de la API | 44 | Reglas sin base de datos: código de asistencia, puntaje SUS, fragmentos, pizarra, planes de estudio. También la conexión con la API de Claude, contra un servidor local que la imita | `npm run prueba` |
| De integración de la API | 102 | Cada módulo contra una base PostgreSQL propia, que se crea y se borra sola | `npm run prueba` |
| Unitarias de la web | 14 | Ecuaciones, texto con fórmulas y reparto de la pizarra en hojas del PDF | `npm run prueba` |
| Funcionales | 31 | Las historias de usuario en un navegador, con la aplicación completa encendida | `npm run prueba:e2e` |
| De carga | 9 etapas | Cien personas a la vez | `npm run prueba:carga` |

Las pruebas funcionales necesitan los datos de ejemplo y Google Chrome. Crean sus propias cuentas y las borran al terminar. Dos de ellas se omiten si falta lo que necesitan: la revisión de conversaciones guardadas requiere un modelo de lenguaje, y la de TURN, la variable `CON_TURN=1`. Para la primera basta un modelo simulado:

```bash
npm run modelo-de-prueba        # en una ventana aparte
```

y `ASISTENTE_PROVEEDOR=abierto` en `.env` antes de encender el sistema. Ese modelo devuelve respuestas fijas, así que sirve para probar el recorrido y no para medir aciertos.

Ocho de las pruebas funcionales recorren las páginas de cada rol en computadora y en teléfono. Fallan si una página muestra un error, si se sale del ancho de la pantalla o si incumple las reglas automáticas de accesibilidad WCAG 2.1, niveles A y AA.

## Matriz de trazabilidad

Las historias son las trece de la Tabla C1. El trabajo de grado no las numera: los códigos HU se asignaron aquí, en el mismo orden de la tabla. Nueve son de prioridad alta. Los módulos están en `apps/api/src/modulos` y las tablas se describen en el [modelo de datos](modelo-de-datos.md).

| Historia | Prioridad | Módulo y páginas | Tablas principales | Pruebas automáticas | Casos |
|---|---|---|---|---|---|
| HU-01 Registrarse con el correo institucional | Alta | `perfiles`: Registro, Verificar | `usuarios`, `codigos_correo`, `sesiones` | `cuentas` | CP-01, CP-02 |
| HU-02 Aprobar o rechazar a un tutor | Alta | `perfiles`: Ser tutor, Administración | `solicitudes_tutor`, `inducciones`, `tutor_materias` | `cuentas`, `tutores` | CP-03, CP-04 |
| HU-03 Buscar videos por materia, tema o transcripción | Alta | `videos`: Biblioteca | `videos`, `transcripciones`, `fragmentos` | `videos` | CP-05 |
| HU-04 Subir un video y etiquetarlo | Alta | `videos`: Subir | `subidas`, `videos`, `video_calidades`, `temas` | `videos` | CP-06, CP-07 |
| HU-05 Valorar y comentar un video | Media | `videos`: Video | `valoraciones`, `comentarios`, `denuncias` | `videos` | CP-14 |
| HU-06 Publicar horarios para que reserven | Alta | `agenda`: Tutorías | `tutorias`, `inscripciones` | `agenda`, `presenciales` | CP-08 |
| HU-07 Escribir en la pizarra durante la videollamada | Alta | `tutorias-en-linea`: Sala | `pizarras`, `pizarra_archivos`, `mensajes_sala` | `sala`, `en-linea`, `turn` | CP-09 |
| HU-08 Ver la grabación y descargar la pizarra | Media | `tutorias-en-linea`: Tutoría | `grabaciones`, `pizarras` | `sala`, `en-linea` | CP-15 |
| HU-09 Elegir materias y recibir contenidos | Media | `planificacion`: Planificación | `planes`, `plan_materias`, `plan_temas`, `prelaciones` | `planificacion` | CP-16 |
| HU-10 Inscribirse y confirmar la asistencia con un código | Alta | `tutorias-presenciales`: Código, Registrar asistencia | `tutorias`, `inscripciones` | `agenda`, `presenciales` | CP-10 |
| HU-11 Consultar la asistencia y la demanda | Alta | `tutorias-presenciales`: Reportes | `tutorias`, `inscripciones`, `solicitudes_tutoria` | `agenda`, `presenciales` | CP-11 |
| HU-12 Preguntar y recibir el enlace al video y al minuto | Alta | `asistente`: Asistente | `fragmentos`, `conversaciones`, `mensajes_asistente` | `asistente` | CP-12, CP-13 |
| HU-13 Reportar una respuesta incorrecta | Media | `asistente`: Asistente, Revisión | `respuestas_reportadas`, `notificaciones` | `asistente` | CP-17 |

Los nombres de la columna de pruebas son los archivos de `apps/api/pruebas/integracion` y de `apps/web/pruebas/e2e`.

## Casos de prueba

Los casos se ejecutan a mano en la instalación que usará el piloto, antes de que empiece. Repiten lo que ya comprueban las pruebas automáticas, pero con personas, equipos y conexiones reales. Las cuentas de ejemplo están en el [README](../README.md); si ya se borraron, sirven dos cuentas de estudiante, una de tutor y una de administración.

Cada ejecución se anota en la [planilla](#planilla-de-ejecución). Un caso se aprueba cuando ocurre todo lo que dice «Se espera».

### Prioridad alta

#### CP-01. Registro con correo institucional (HU-01)

1. En la portada, pulsa «Crear una cuenta» y llena el formulario con un correo `@est.ucab.edu.ve` o `@ucab.edu.ve`.
2. En «Confirma tu correo», escribe 000000.
3. Escribe el código de seis dígitos que llegó al buzón.

Se espera: el primer código se rechaza con «El código no es correcto». El segundo abre la página de inicio con el nombre de la persona. El correo llega en menos de un minuto.

#### CP-02. Registro con un correo ajeno a la universidad (HU-01)

1. Repite el registro con un correo personal, por ejemplo de Gmail.

Se espera: el formulario pide usar el correo institucional y no crea la cuenta.

#### CP-03. Aprobación de un tutor (HU-02)

1. Como estudiante, abre «Quiero ser tutor» y completa la inducción.
2. Envía la solicitud con materia, nota final, constancia y el correo de un profesor.
3. Como administración, abre Administración, Tutores, e intenta aprobarla.
4. Como profesor, abre el enlace del correo y pulsa «Sí, lo recomiendo».
5. Como administración, revisa la constancia y pulsa «Aprobar».

Se espera: en el paso 3 el botón «Aprobar» está desactivado porque falta la recomendación. Después del paso 5, la persona puede publicar tutorías de esa materia y de ninguna otra.

#### CP-04. Rechazo de un tutor (HU-02)

1. Como estudiante, envía una solicitud.
2. Como administración, pulsa «Rechazar» sin escribir el motivo y después con uno.

Se espera: sin motivo no se puede rechazar. Con motivo, el estudiante lo lee en su página y sigue sin poder publicar tutorías.

#### CP-05. Búsqueda de videos (HU-03)

1. En Biblioteca, elige una materia y después un tema.
2. Busca el título de un video sin acentos y con una letra cambiada.
3. Busca una frase que se diga en un video y que no esté en su título.
4. Abre el resultado desde la frase citada.

Se espera: los filtros solo dejan videos de esa materia y ese tema. Las dos búsquedas encuentran el video, y la segunda muestra la frase y el minuto. Al abrirlo desde ahí, la reproducción empieza en ese minuto.

#### CP-06. Subida de un video (HU-04)

1. Pulsa «Subir un video» y elige una clase de 5 a 20 minutos.
2. Escribe título, materia, tema y descripción, y pulsa «Publicar».
3. Espera a que aparezca la transcripción y reproduce el video en «Alta (720p)», «Ligera (360p)» y «Solo audio».

Se espera: la página muestra el avance de la subida y de la conversión. El video se publica solo, llega un aviso y la transcripción corresponde a lo que se dice. Anota cuánto tardó cada parte.

#### CP-07. Subida interrumpida (HU-04)

1. Empieza a subir un video de más de 200 MB.
2. A la mitad, desconecta el internet durante un minuto y vuelve a conectarlo.
3. Cierra la página, ábrela otra vez y elige el mismo archivo.

Se espera: después del corte la subida sigue sola. Al elegir de nuevo el archivo, continúa desde donde iba.

#### CP-08. Publicación y reserva de un horario (HU-06)

1. Como tutor, publica una tutoría presencial con un cupo.
2. Como primer estudiante, pulsa «Reservar mi cupo».
3. Como segundo estudiante, pulsa «Entrar en la lista de espera».
4. Como primer estudiante, pulsa «No puedo ir» y confirma.
5. Como tutor, intenta publicar otra tutoría a la misma hora.

Se espera: al liberarse el cupo, el segundo estudiante lo recibe y se le avisa por correo. El paso 5 se rechaza porque los horarios chocan.

#### CP-09. Pizarra compartida durante la videollamada (HU-07)

Hace falta un tutor en computadora, un estudiante en otra computadora con otra conexión y un estudiante en un teléfono con datos móviles.

1. Los tres entran a la sala con cámara y micrófono.
2. El tutor escribe en la pizarra y pone una ecuación. Un estudiante escribe al lado.
3. Un estudiante cierra el navegador y vuelve a entrar.
4. Un estudiante activa «Ahorrar datos».

Se espera: todos se ven y se oyen, y lo que uno escribe aparece en las otras pantallas en menos de un segundo. Quien vuelve encuentra la pizarra completa. Con «Ahorrar datos» el audio y la pizarra siguen.

#### CP-10. Inscripción y asistencia con código (HU-10)

1. Como estudiante, inscríbete en una tutoría presencial que empiece dentro de los próximos 15 minutos.
2. Como tutor, abre «Mostrar el código de asistencia» y proyéctalo.
3. Un estudiante escribe un código inventado y después el que está en pantalla.
4. Otro estudiante escanea el QR con la cámara del teléfono.
5. Un tercero intenta usar una foto del código tomada cinco minutos antes.

Se espera: el código inventado y la foto vieja se rechazan. Los otros dos quedan registrados y el contador del tutor sube.

#### CP-11. Reporte de asistencia y demanda (HU-11)

1. Como tutor, termina la tutoría del caso anterior.
2. Como administración, abre Reportes y elige el período que la incluye.
3. Pulsa «Descargar en CSV» y abre el archivo en Excel.

Se espera: la tutoría aparece en su materia y en su día y hora, con los mismos inscritos y asistentes que hubo en el salón. El CSV se abre con los acentos correctos.

#### CP-12. Pregunta al asistente (HU-12)

1. En Asistente, elige la materia y pregunta por un ejercicio que se explique en un video.
2. Pulsa «Explícame más».
3. Abre una de las fuentes.

Se espera: la primera respuesta orienta sin resolver el ejercicio y la segunda amplía. Cada fuente abre el video en el minuto donde se explica lo que cita.

#### CP-13. Pregunta sin contenido en la biblioteca (HU-12)

1. Pregunta por un tema que no esté en ningún video ni documento.

Se espera: el asistente dice que no encontró nada sobre eso y ofrece pedir una tutoría. No inventa una respuesta.

### Prioridad media

#### CP-14. Valoración y comentario (HU-05)

1. Valora un video y cambia la valoración.
2. Escribe un comentario sobre un minuto concreto. Con otra cuenta, respóndelo.
3. Con la segunda cuenta, reporta un comentario. Como administración, ocúltalo.

Se espera: queda una sola valoración por persona. La respuesta genera un aviso. El comentario oculto deja de verse.

#### CP-15. Grabación y pizarra (HU-08)

1. Como tutor, graba al menos cinco minutos de una tutoría en línea y pulsa «Terminar para todos».
2. Como estudiante inscrito, abre la tutoría, descarga la pizarra en PDF y reproduce la grabación.

Se espera: la sala avisa a todos que se está grabando. El PDF contiene todo lo escrito y se lee. La grabación tiene la pizarra y las voces de tutor y estudiantes.

#### CP-16. Planificación (HU-09)

1. En Planificación, elige una materia cuya prelación no hayas marcado como aprobada.
2. Pulsa «Guardar y ver qué repasar».
3. En Ajustes, marca la prelación como aprobada y vuelve a Planificación.

Se espera: la primera vez aparecen contenidos de la prelación en «Prelaciones que te faltan». Después pasan a «Repaso de lo que ya aprobaste».

#### CP-17. Respuesta reportada (HU-13)

1. En una respuesta del asistente, pulsa «Reportar respuesta incorrecta» y explica qué está mal.
2. Como tutor de la materia, abre Revisión, corrígela y envía la revisión.

Se espera: el tutor ve la pregunta y el motivo, sin el nombre de quien reportó. El estudiante recibe la corrección como aviso.

### Requisitos generales

#### CP-18. Uso desde un teléfono

1. En un teléfono Android y en un iPhone, repite los casos CP-05, CP-08, CP-10 y CP-12.

Se espera: todo se lee sin ampliar ni desplazarse hacia los lados.

#### CP-19. Permisos

1. Con una cuenta de estudiante, abre a mano las direcciones `/admin`, `/reportes` y `/revision`.
2. Abre una tutoría en línea en la que no estés inscrito y cambia `tutorias` por `sala` en su dirección.

Se espera: ninguna muestra datos y la sala no deja entrar.

#### CP-20. Corte de electricidad y respaldo

1. Sube un video y, mientras se convierte, apaga el servidor desde el interruptor.
2. Enciéndelo y espera cinco minutos sin tocar nada.
3. Haz un respaldo y restáuralo con los pasos del [manual del sistema](manual-del-sistema.md#respaldos).

Se espera: la plataforma vuelve sola y el video termina de convertirse. Después de restaurar están las mismas cuentas, videos e inscripciones.

#### CP-21. Instalación por una persona ajena al equipo

La hace alguien que sepa usar una terminal y no haya participado en el proyecto. Recibe el código y el manual del sistema, y nadie le ayuda.

1. Instala la plataforma en su computadora con la sección 2 del manual.
2. Entra con la cuenta de administración y con la de estudiante de ejemplo.
3. Reproduce un video y publica una tutoría.

Se espera: termina sin preguntar. Se anotan el equipo, el tiempo total, los pasos donde dudó y cualquier mensaje de error. Si tuvo que preguntar algo, se corrige el manual y se repite el caso con otra persona.

### Planilla de ejecución

| Caso | Fecha | Quién lo ejecutó | Equipo y navegador | Aprobado | Error registrado |
|---|---|---|---|---|---|
| CP-01 | | | | | |
| CP-02 | | | | | |
| CP-03 | | | | | |
| CP-04 | | | | | |
| CP-05 | | | | | |
| CP-06 | | | | | |
| CP-07 | | | | | |
| CP-08 | | | | | |
| CP-09 | | | | | |
| CP-10 | | | | | |
| CP-11 | | | | | |
| CP-12 | | | | | |
| CP-13 | | | | | |
| CP-14 | | | | | |
| CP-15 | | | | | |
| CP-16 | | | | | |
| CP-17 | | | | | |
| CP-18 | | | | | |
| CP-19 | | | | | |
| CP-20 | | | | | |
| CP-21 | | | | | |

## Pruebas de carga

El piloto tendrá al menos 30 estudiantes y 5 tutores. La prueba usa cien personas, para dejar margen. El trabajo de grado no fija metas de velocidad; las de esta tabla son una propuesta del equipo:

| Situación | Meta |
|---|---|
| Uso normal: cien personas navegando, buscando y abriendo videos | 95 % de las peticiones en 1 segundo o menos, sin errores |
| Inscribirse: 59 personas por 40 cupos en el mismo instante | Exactamente 40 inscritos y 19 en espera |
| Registrar la asistencia: 40 personas en el mismo instante | 40 asistencias registradas |
| Pizarra: cinco salas de ocho personas dibujando a la vez | 95 % de los trazos en 200 milisegundos o menos |

La prueba se hace con el sistema encendido en modo de producción:

```bash
npm run compilar
npm run iniciar                       # en una ventana aparte
npm run prueba:carga -- --guardar     # tarda cerca de un minuto y escribe el informe en docs/resultados
```

En la del 24 de diciembre de 2026 se cumplieron las cuatro metas, sin errores en ninguna etapa:

| Etapa | Peticiones por segundo | Mediana | Percentil 95 |
|---|---:|---:|---:|
| Uso normal | 99 | 160 ms | 359 ms |
| Uso intenso, sin pausas entre peticiones | 395 | 230 ms | 355 ms |
| Búsqueda por significado | 123 | 700 ms | 847 ms |
| Inscribirse, 59 a la vez | 86 | 377 ms | 646 ms |
| Registrar la asistencia, 40 a la vez | 108 | 213 ms | 359 ms |
| Trazos en la pizarra | 2.555 | 7 ms | 12 ms |
| Iniciar sesión, 40 a la vez | 11 | 2.068 ms | 3.519 ms |

El servidor, la base de datos y el generador de carga corrieron en una misma computadora portátil. El [informe completo](resultados/carga-2026-12-24.md) incluye las demás etapas y el equipo. Iniciar sesión es lo más lento porque comprobar una contraseña es costoso a propósito, para frenar a quien intente adivinarlas. La prueba debe repetirse en el servidor del piloto.

La videollamada no se incluye porque el video viaja de un navegador a otro sin pasar por el servidor. Se prueba con personas, en el caso CP-09.

## Evaluación del asistente

Mide el porcentaje de respuestas correctas en 50 preguntas y se usa dos veces: en la fase 2, con un grupo corto de preguntas para elegir entre el modelo comercial y el abierto, y en la fase 4, con las 50.

### Las preguntas

1. Se escriben 25 por cada materia del piloto, después de cargar sus videos. Salen de lo que los estudiantes preguntan en las tutorías y cubren todos los temas que tengan contenido.
2. Cada pregunta lleva su respuesta esperada: lo que una buena respuesta debe decir. Se cargan desde un archivo CSV, con `npm run evaluar -- --importar preguntas.csv`, y quedan sin aprobar. Un tutor de la materia que no las haya escrito revisa cada una y pulsa «Aprobar» en Revisión, Evaluación.
3. El conjunto se cierra antes de la primera ronda. Si después se ajustan las instrucciones del asistente, se hace con otras preguntas, porque un conjunto que ya se usó para mejorar deja de medir con justicia.

Se recomienda que hasta cinco de las 50 pregunten por algo que no está en el material. En ellas la respuesta correcta es que no lo encontró. El tutor académico decide si se incluyen.

### La ronda

La administración empieza una ronda por cada modelo desde Revisión, Evaluación. El asistente responde todas las preguntas con su explicación completa, y la plataforma guarda la respuesta, las fuentes, el tiempo y el costo. Los dos modelos reciben los mismos fragmentos de los videos, de modo que la comparación mide solo al modelo. Si se corta la electricidad o la conexión, la ronda sigue después con las preguntas que faltan.

### La calificación

Los tutores de la materia comparan cada respuesta con la esperada y abren las fuentes.

| Calificación | Cuándo |
|---|---|
| Correcta | Contesta lo que se pregunta, no tiene errores de contenido y la fuente enlazada trata el tema |
| Incompleta | Lo que dice es cierto, pero le falta un paso o una condición necesarios |
| Incorrecta | Tiene un error de contenido, contesta otra cosa, enlaza una fuente que no corresponde, o dice que no encontró material cuando sí lo hay |

Solo las correctas cuentan para la meta. Las que un tutor dude en calificar las decide con otro tutor de la materia.

Administración, Validación, muestra el porcentaje de aciertos, el tiempo medio y el costo por pregunta de cada modelo. La meta se cumple con 40 respuestas correctas de 50. Como referencia, el sistema de Neumann et al. (2025) alcanzó 88 % de exactitud.

## Prueba piloto

Dura cuatro semanas, con al menos 30 estudiantes y 5 tutores de las dos materias elegidas en el diagnóstico. En el cronograma del trabajo de grado ocupa parte de las semanas 25 a 30.

### Antes de empezar

- Los casos de prioridad alta están aprobados en el servidor del piloto y no hay errores críticos abiertos.
- Los datos de ejemplo están borrados y hay un respaldo automático cada noche.
- Hay al menos 20 videos de las dos materias, con la transcripción revisada por un tutor.
- Los cinco tutores están verificados y han publicado sus horarios de las cuatro semanas.
- Cada participante aceptó por escrito, conoce qué datos se guardan y sabe que puede retirarse cuando quiera y pedir que se borren los suyos. La lista de datos está en el documento de [arquitectura](arquitectura.md#datos-personales) y el modo de borrarlos, en el [manual del sistema](manual-del-sistema.md#borrar-los-datos-de-una-persona).
- Los participantes recibieron la inducción con el [manual de usuario](manual-de-usuario.md).

### Tareas asignadas

Son las cuatro del trabajo de grado. La plataforma anota sola quién las completó, y la administración lo ve en Administración, Validación.

| Tarea | Se da por hecha cuando |
|---|---|
| Buscar un video | La persona hizo al menos una búsqueda en la biblioteca |
| Asistir a una tutoría en línea | Entró a la sala de una tutoría en la que estaba inscrita |
| Inscribirse en una presencial | Tiene al menos una inscripción en una tutoría presencial |
| Consultar al asistente | Hizo al menos una pregunta |

### Calendario

| Semana | Qué se hace |
|---|---|
| 1 | Registro e inducción. Buscar un video. Primeras tutorías en línea |
| 2 | Tutorías en línea y presenciales. Consultar al asistente |
| 3 | Uso libre. Se escribe a quienes tienen tareas pendientes |
| 4 | Fechas reservadas para repetir sesiones perdidas. Al final, escala SUS |

Cada tutor reserva además un bloque libre a la semana para repetir sesiones. Una sesión se repite si, por una falla de electricidad o de internet, duró menos de la mitad de lo previsto o no pudo entrar la mitad de los inscritos.

Si no entró nadie, el tutor abre la tutoría al volver la conexión, pulsa «No se pudo dar» y escribe el motivo. Los inscritos reciben el aviso y la sesión deja de contar como falta. Si entraron algunos, la sesión se conserva con su asistencia. En los dos casos el tutor publica otra en la fecha reservada.

### Qué se recoge

| Dato | Dónde se ve | CSV |
|---|---|---|
| Tareas completadas por estudiante | Administración, Validación | No |
| Registros de uso: entradas, búsquedas, videos vistos, preguntas, inscripciones y asistencias, con su fecha | Administración, Validación | Sí, con un código en lugar del nombre |
| Respuestas de la escala SUS | Administración, Validación | Sí, con el rol y sin el nombre |
| Asistencia y demanda por materia y horario | Reportes | Sí |
| Respuestas del asistente reportadas | Revisión, Respuestas reportadas | No |
| Búsquedas sin resultado, que muestran qué contenido falta | Administración, Contenido, Lo que falta | No |

## Escala SUS

Son diez afirmaciones que se responden de 1 (muy en desacuerdo) a 5 (muy de acuerdo). La diseñó Brooke (1996).

1. Al terminar la cuarta semana, la administración activa «Encuesta de usabilidad abierta» en Administración, Configuración.
2. Cada participante la responde una vez, solo y sin comentarla antes con el equipo. En la página de inicio aparece «Responder la encuesta».
3. A la semana, la administración la cierra.

La plataforma calcula el puntaje. A cada afirmación impar se le resta 1 y cada par se resta de 5; la suma se multiplica por 2,5 y da un número de 0 a 100, que no es un porcentaje. La meta es un promedio de 70 o más. El promedio histórico de la escala está cerca de 70 (Bangor, Kortum y Miller, 2008).

En el informe conviene presentar el promedio, la desviación estándar, la cantidad de respuestas y los resultados de estudiantes y tutores por separado. Con una treintena de participantes el resultado describe a este grupo y no se puede generalizar a toda la universidad, como ya advierte el trabajo de grado.

La redacción en español que trae la plataforma es una traducción propia del original. Antes del piloto hay que compararla con una versión validada en español y corregirla si hace falta, en `apps/api/src/modulos/administracion/sus.ts`.

## Registro de errores

Cada error se anota en cuanto aparece, lo encuentre quien lo encuentre.

| Gravedad | Qué significa | Cuándo se corrige |
|---|---|---|
| Crítica | Impide completar una historia de prioridad alta, pierde datos, los muestra a quien no debe verlos o deja la plataforma fuera de servicio | De inmediato. La función se suspende hasta corregirla |
| Alta | Falla una función importante, pero hay otra manera de hacerlo | En la misma semana |
| Media | Confunde o molesta, sin impedir la tarea | Antes del informe de validación |
| Baja | Detalle de aspecto o de redacción | Queda anotado para después |

La corrección de un error crítico o alto se acompaña de una prueba automática que lo reproduzca, para que no vuelva.

| N.º | Fecha | Página | Qué pasó y qué se esperaba | Gravedad | Corregido el | Prueba que lo cubre |
|---|---|---|---|---|---|---|
| | | | | | | |

## Resultados hasta ahora

Al 24 de diciembre de 2026:

| Prueba | Resultado |
|---|---|
| Unitarias y de integración | 146 de la API y 14 de la web, todas aprobadas |
| Funcionales | 29 de 31 aprobadas en la última corrida. Las otras dos (revisión de conversaciones y TURN) se aprobaron en la anterior, con el modelo simulado y TURN en una red local |
| De carga | Cuatro metas cumplidas, sin errores |
| Respaldo y restauración | Con 23 MB de datos, 14 segundos en respaldar y 28 en restaurar, con los mismos registros antes y después |
| Corte de electricidad, simulado al detener el trabajador a la mitad de una conversión y de una transcripción | Las dos se retomaron solas, entre dos y tres minutos después de encenderlo |

Falta todo lo que depende de personas o de un modelo contratado: los casos CP-01 a CP-21 en el servidor del piloto, la instalación por una persona ajena al equipo, las 50 preguntas con los dos modelos, el piloto y la escala SUS.
