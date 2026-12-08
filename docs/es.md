# Switches NETGEAR Plus

Sigue sus **switches NETGEAR Plus** (Smart Managed Plus, antes ProSAFE Plus)
en su red local, a través de su interfaz web: el enlace y el tráfico de cada
puerto, la potencia de cada puerto PoE y, si usted lo permite, el PoE de un
puerto encendido, apagado o reiniciado.

> **Desarrollada sin el hardware: sus comentarios son bienvenidos.** La
> integración se probó contra un switch simulado que sirve páginas capturadas
> en switches reales (del proyecto py-netgear-plus), no contra un switch real.
> Informe de lo que observe en las
> [issues](https://github.com/guim31/gladys-netgear-plus/issues) o en el foro
> de Gladys.

Esta integración no está afiliada a NETGEAR.

## Lo que necesita

- Gladys Assistant 5.2.0 o posterior.
- Uno o varios switches NETGEAR Plus de las dos familias de firmware
  compatibles:
  - la familia «cgi»: GS305EP, GS305EPP, GS308EP, GS308EPP, GS108Ev4,
    GS308Ev4;
  - la familia «iss»: GS316EP, GS316EPP (probablemente también el MS108EUP).
- La contraseña de su interfaz web (impresa debajo del switch hasta que la
  cambie), y una dirección fija para cada switch en su router.

El firmware antiguo (GS105E, GS108Ev3, GS308E hasta la v3, páginas `*.htm`),
la familia JGS516PE/JGS524 y los MS305E/MS308E (API JSON) no son compatibles:
la prueba de conexión lo indica.

## Configuración

### Los ajustes

- **Direcciones de los switches**: las direcciones IP de los switches,
  separadas por comas (`192.168.1.20, 192.168.1.21`). HTTP simple, puerto 80
  salvo que escriba otro (`192.168.1.20:8080`).
- **Contraseña**: la contraseña de la interfaz web de estos switches.
- **Direcciones de los switches (2)** y **Contraseña (2)**: opcionales, un
  segundo grupo de switches con otra contraseña.
- **Intervalo de actualización**: con qué frecuencia se lee cada switch,
  1 minuto por defecto.
- **Permitir el control del PoE**: desactivado por defecto. Marcado, Gladys
  puede encender o apagar el PoE de un puerto y reiniciar un puerto: una
  cámara o un punto de acceso alimentado por el switch pierde su
  alimentación. Desmárquelo para quedarse en solo lectura.
- **Idioma de los nombres**: el idioma de los nombres de las funciones,
  fijados al añadir un switch a Gladys.

Use después **Probar la conexión**: vuelve a conectarse a cada switch e
indica, para cada uno, su modelo, su firmware y sus puertos activos, o lo que
falla.

### Añadir los switches

Cada switch que responde aparece en la pestaña **Descubrir** de la
integración. Añádalo: sus funciones reciben sus valores en la lectura
siguiente.

## Los dispositivos

Un dispositivo por switch, con el nombre de su interfaz web (o de su modelo).
Se identifica por su número de serie: cambiar su dirección conserva su
historial.

### El switch

- **En línea**: 1 mientras el switch responde.
- **Potencia PoE (total)**: la potencia entregada por todos los puertos PoE,
  en vatios.

### Los puertos

Para cada puerto (los nombres dicen «Puerto 3 enlace», «Puerto 3
velocidad»…):

- **enlace**: 1 cuando hay un cable conectado y el enlace está activo;
- **velocidad**: la velocidad del enlace en Mbit/s, 0 sin enlace;
- **recibido** y **enviado**: el tráfico del puerto en Mbit/s, promediado
  sobre el intervalo de actualización (a partir de los contadores de bytes de
  dos lecturas);
- en un puerto PoE, **PoE**: 1 cuando su PoE está activado (un interruptor
  utilizable solo si el control del PoE está permitido), y **potencia PoE**:
  lo que entrega, en vatios.

Tras marcar o desmarcar **Permitir el control del PoE**, use **Actualizar** en
el switch en la pestaña Descubrir para que las funciones PoE se adapten.

## Panel

El widget **Switch NETGEAR** muestra un switch (el elegido en sus ajustes, si
no el primero): los puertos activos, la potencia PoE total y una línea por
puerto conectado con su velocidad y su potencia PoE («Todos los puertos» en
**Puertos mostrados** lista cada puerto, 10 como máximo). **Mostrar la
potencia PoE** oculta las cifras del PoE. Cuando el control del PoE está
permitido, un botón **Reiniciar un puerto PoE** pide el puerto y luego una
confirmación; **Mostrar el botón de reinicio** lo
oculta.

## Escenas

### Disparadores

- **Puerto de switch caído**: un puerto con enlace en la lectura anterior lo
  ha perdido (cable desconectado, dispositivo apagado o bloqueado). Filtros:
  el switch y el puerto, vacíos para cualquiera. Variables: el switch, el
  puerto y su nombre. Un comando PoE de la integración nunca lo dispara para
  su puerto durante unos minutos.
- **Switch inaccesible**: un switch ya no responde, dos lecturas seguidas.
  Variables: el switch y el motivo.
- **Switch accesible de nuevo**: vuelve a responder, con la duración del corte
  en minutos.

### Acciones

Ambas se rechazan (la escena lo registra y continúa) salvo que **Permitir el
control del PoE** esté marcado:

- **Encender o apagar el PoE de un puerto**: el switch, el número de puerto,
  encendido o apagado.
- **Reiniciar un puerto PoE**: corta el PoE del puerto un momento; el
  dispositivo que alimenta se reinicia.

### Ideas de escenas

- «Puerto de switch caído» en el puerto de una cámara → una notificación con
  `{{triggerEvent.data.port_name}}`.
- Cada noche a la 1, **Encender o apagar el PoE de un puerto** en apagado en
  el puerto de un punto de acceso, encendido de nuevo a las 7.
- Un punto de acceso ya no responde al ping → **Reiniciar un puerto PoE**.

## Frecuencia de lectura de los switches

En cada intervalo se lee cada switch: su página de inicio, sus estadísticas de
puertos y, en un modelo PoE, sus dos páginas PoE. La sesión se conserva entre
dos lecturas. Solo los valores que cambian se envían a Gladys.

## Solución de problemas

- **Contraseña rechazada por el switch**: compruebe la contraseña en la
  interfaz web del switch. Tras un rechazo, la integración espera 5 minutos
  antes de reintentar (un switch puede bloquear su interfaz tras varios
  fallos).
- **Demasiadas sesiones abiertas**: estos switches mantienen muy pocas
  sesiones. Cierre la sesión de la interfaz web en su navegador, o espere a
  que caduque.
- **Modelo o firmware no compatible**: el switch responde, pero no con las
  páginas de las dos familias compatibles (vea «Lo que necesita»).
- **El switch no responde en esta dirección**: compruebe la dirección y que
  Gladys alcanza la red del switch.
- Con `LOG_LEVEL=debug`, los registros muestran cada lectura.

## Límites

- La interfaz web de un switch NETGEAR Plus solo admite una sesión a la vez en
  algunos modelos: conectarse desde su navegador puede desconectar la
  integración, y al revés. La integración se vuelve a conectar en la lectura
  siguiente.
- La contraseña circula por su red como hash MD5 y la sesión en HTTP simple:
  así funciona el switch.
- El tráfico es una media sobre el intervalo, no un valor instantáneo.
- Se leen puertos, PoE y nombres; las VLAN, los ajustes de puertos, los LED y
  el reinicio del switch no se gestionan.
- Créditos: el protocolo y las páginas capturadas proceden de
  [py-netgear-plus](https://github.com/foxey/py-netgear-plus) (Apache 2.0), la
  biblioteca de la integración «NETGEAR Plus» de Home Assistant.
