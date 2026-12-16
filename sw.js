// ════════════════════════════════════════════════════════════════════
// SAGAE — Service Worker v4.9
// v4.9: CSP del movil sin 'unsafe-inline' en script-src: el codigo pasa de la pagina a app-movil.js y los manejadores onclick/onchange/oninput a delegacion de eventos (data-act). app-movil.js se guarda en cache.
// v4.8: tanda R4b "pulido" (fase 1): borrador automatico del formulario en la sesion del navegador, confirmacion escribiendo el codigo y Deshacer 10 s al eliminar, mensajes del servidor con la accion a seguir y fechas en hora de Panama.
// v4.7: tanda R4a "seguridad y escala": la lectura ya no lleva el token de sesion en la URL (token de lectura en memoria), listas de 50 filas con "Ver mas", busquedas con espera de 250 ms, librerias de codigos cargadas al usarse, cache de fotos, DOMPurify 3.2.7 y SheetJS 0.20.3, CSP con object-src/base-uri/form-action.
// v4.6: activación del 2FA con mensajes claros y etiqueta con fecha.
// v4.5: tanda R3 "varios tecnicos a la vez": version por registro, conflictos con resolucion y sondeos incrementales (desde/hasta).
// Sistema de Activos y Gestión Administrativa Educativa
// Desarrollado por RYE Design
// ════════════════════════════════════════════════════════════════════

// v4.4: tanda R2 "datos validos": validacion en pantalla con los esquemas del servidor (mensaje bajo cada campo), reapertura de tickets con motivo, importacion con filas rechazadas.
// v4.3: tanda R1 "sin pantalla en blanco": guardado optimista de tickets/activos/mobiliario, barra Sincronizando, esqueleto de carga, session_check pausado con la pestana oculta.
// v4.2: pantallas del servidor v10.3 (2FA pide contrasena al desactivar/cambiar telefono; fotos sin permiso).
const CACHE_NAME   = 'sagae-mobile-v4.9';
const CACHE_STATIC = 'sagae-static-v4.9';

// Recursos a cachear para funcionamiento offline
// (Corrección histórica v1.7: antes apuntaba a index.html —panel de
// escritorio—, por eso el técnico veía el panel web dentro del "shell"
// de la PWA. El módulo de técnico vive en SAGAE_index_mobile.html.)
// v2.0: corrección del selector de responsable vacío al crear tickets
// desde el móvil (nuevo endpoint "responsables" en el backend), edición
// de activos existentes (incluye reasignar responsable) y verificación
// proactiva de actualización al volver la app a primer plano.
// v2.1: corrección de login lento/intermitente (503 de Apps Script por
// saturación de la cuota de ejecuciones simultáneas) — carga de datos
// post-login por lotes en vez de en paralelo, jitter en el polling de
// fondo, y pausa aleatoria antes de reintentar un login con timeout.
// v2.2: se fuerza la renovación de la caché para que los técnicos reciban
// la app móvil con el bloqueo visual de guardado y la protección contra
// tickets duplicados. Sin este cambio de versión, el navegador seguiría
// sirviendo la versión anterior desde la caché.
// v2.3: CORRECCIÓN — el archivo publicado en GitHub Pages como
// SAGAE_index_mobile.html estaba desactualizado (versión sin el polling
// de tickets cada 20s ni la detección de nuevos tickets por hash), por lo
// que los técnicos no veían tickets recientes. Se reemplaza el archivo
// publicado por la versión vigente y se sube este número de caché para
// forzar que TODOS los dispositivos descarten la app vieja de inmediato,
// incluidos los que ya tenían la PWA instalada.
// v2.5: CORRECCIONES DEL MODULO MOVIL —
//   (1) identidad canonica del responsable: el reconocimiento de "mis
//       tickets" ya no depende de una igualdad exacta de cadenas entre
//       usuarios.nombre y tickets.resp (metricas en 0 y boton "Tomar
//       este ticket" mostrado sobre tickets propios);
//   (2) el aviso "Sin conexion" ya no queda encendido de forma
//       permanente cuando el fallo fue del backend y no de la red: se
//       distingue "sin red" de "datos sin actualizar" y el aviso se
//       apaga con cualquier lectura exitosa;
//   (3) la metrica "Cerrados hoy" deja de leer una columna inexistente;
//   (4) las banderas internas de "tomar ticket" ya no quedan pegadas al
//       ticket en memoria ni en la cache local.
//   Se sube el numero de cache para que todos los dispositivos —incluidos
//   los que ya tienen la PWA instalada— descarten la version anterior.
// v2.5: CORRECCIÓN DEL PANEL PRINCIPAL MÓVIL — "Todos los abiertos"
//   ordenaba únicamente por prioridad; con varios tickets "normal"
//   empatados, el orden de llegada no estaba garantizado y un ticket
//   recién creado podía caer por debajo del corte de 8 tarjetas visibles,
//   pareciendo "desaparecido" aunque sí existía en la hoja y en la
//   pestaña Tickets. Ahora se ordena por prioridad y, dentro de cada
//   prioridad, por fecha de creación descendente. El título del panel
//   también indica cuántos se muestran cuando quedan ocultos, con un
//   atajo a la pestaña Tickets para ver el resto.
// v2.6: CONSTANCIA DE CUSTODIA EN EL MODULO MOVIL — al marcar un equipo
//   en mantenimiento o al devolverlo, la app pide ahora quien entrega y
//   quien retira el equipo, con la condicion en que se devuelve. Ademas se
//   corrige que el historial se enviaba como texto y no como arreglo, por lo
//   que el backend nunca reconocia el evento y el correo de mantenimiento no
//   salia desde el celular. Se sube el numero de cache para que todos los
//   dispositivos —incluidos los que ya tienen la PWA instalada— reciban la
//   version nueva sin volver a instalar nada.
// v2.7: RECEPCION DE EQUIPO EN EL TICKET MOVIL — al crear un ticket de
//   mantenimiento desde el celular, la app pide ahora quien entrega el equipo
//   y, si el equipo no esta en el inventario (personal del usuario, prestado),
//   permite describirlo a mano. Ademas, crear un ticket de mantenimiento con
//   activo vinculado registra la Entrada a Mantenimiento en la hoja de vida
//   del equipo: antes el movil no tocaba el activo y la custodia quedaba sin
//   constancia. Se sube el numero de cache para que los dispositivos con la
//   PWA instalada reciban la version nueva sin volver a instalar nada.
// v2.8: IDENTIDAD VISUAL — se incorpora el logo oficial de SAGAE (la S con
//   la llama) en el inicio de sesion, la pantalla de bienvenida, la barra
//   superior, el portal publico y la cabecera de todos los reportes y
//   expedientes. Los iconos de la PWA se regeneran con la marca nueva. Se
//   sube el numero de cache para que los dispositivos con la app instalada
//   reciban la imagen nueva sin volver a instalar nada.
// v2.9: SIN SENAL YA NO BORRA DATOS — si fallaba la conexion con Google, este
//   archivo respondia "lista vacia" como si todo estuviera bien: la app
//   reemplazaba los tickets guardados en el telefono por nada, podia decir
//   "Ticket creado" sin haberlo creado y no guardaba en la cola sin conexion
//   lo que el tecnico registraba. Ahora la falla llega como falla y la app usa
//   sus reintentos, su cola y su copia guardada. Se sube el numero de cache
//   para que todos los telefonos reciban la version nueva automaticamente.
//   Ademas, la pagina se pide siempre al servidor ('no-cache') para que la
//   recarga automatica traiga de inmediato la version publicada.
// v3.0: MOBILIARIO POR UNIDAD, CIERRE DE TICKET QUE DEVUELVE EL EQUIPO Y
//   CORRECCION DE HISTORIAL — al cerrar un ticket de mantenimiento el equipo sale
//   de mantenimiento y queda quien lo retira (antes quedaba "en mantenimiento"
//   para siempre). Se corrige que, tras guardar un activo, la lista en memoria
//   guardaba su historial como texto y la siguiente edicion lo partia en letras
//   sueltas. El alta de activos ahora confirma el codigo real y el escaner avisa
//   si un mueble es un lote. Se sube el numero de cache para que todos los
//   telefonos reciban la version nueva automaticamente, sin reinstalar nada.
// v3.1: PRIVACIDAD (Ley 81 de 2019) — enlace al Aviso de Privacidad en el
//   inicio de sesion, fotos privadas que se ven con la sesion del tecnico,
//   y la copia de datos del telefono se borra al cerrar sesion, al vencer la
//   sesion o si otro usuario entra en el mismo celular. Se sube el numero de
//   cache para que todos los telefonos reciban la version nueva solos.
// v3.2: AVISOS DE PRIVACIDAD EN CONTEXTO — al subir fotos (entrega de equipos y
//   tickets) se avisa de no fotografiar personas ni documentos con datos personales,
//   y el inicio de sesion muestra la titularidad del software (RYE Design, uso
//   licenciado). Se sube el numero de cache para que todos los telefonos reciban
//   la version nueva automaticamente.
// v3.3: ESCAPADO DE DATOS EN PANTALLA — todos los datos guardados (nombres, observaciones,
//   descripciones, codigos, enlaces de fotos) se escapan antes de dibujarse, para que un texto
//   malicioso no pueda ejecutarse en la sesion del tecnico. Se sube el numero de cache para que
//   todos los telefonos reciban la version nueva automaticamente.
// v3.4: ARREGLOS DE REVISION — al crear un ticket cuyo guardado tarda en confirmarse, la pantalla
//   comprueba sola si se creo (evita duplicados); el Aviso de Privacidad tambien abre sin conexion.
//   Se sube el numero de cache para que todos los telefonos reciban la version nueva automaticamente.
// v3.9: SEGURIDAD — los identificadores de cada solicitud al servidor ahora son impredecibles
//   (antes se generaban con Math.random). Se sube el numero de cache para que todos los telefonos
//   reciban la version nueva automaticamente.
// v4.1: TERMINOS DE USO - el programa pide aceptar los Terminos de Uso y el Aviso de Privacidad en el primer
//   ingreso (y cuando cambia su version); ambos documentos abren tambien sin conexion. Se sube el numero de cache.
const STATIC_ASSETS = [
  './',
  './SAGAE_index_mobile.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './logo/sagae-simbolo.png',
  './logo/sagae-simbolo-blanco.png',
  './config.js',
  './app-movil.js',
  './vendor/purify.min.js'
];

// Recursos OPCIONALES: se guardan uno por uno y, si alguno falta, no se pierde el resto
// (cache.addAll es de todo o nada). El Aviso de Privacidad debe abrir aun sin señal.
const OPTIONAL_ASSETS = [
  './aviso-privacidad.html',
  './terminos-de-uso.html'
];

// ── INSTALL — cachear recursos estáticos ─────────────────────────
self.addEventListener('install', event => {
  console.log('[SAGAE SW] Instalando v4.9...');
  event.waitUntil(
    caches.open(CACHE_STATIC).then(cache => {
      return cache.addAll(STATIC_ASSETS).catch(err => {
        console.warn('[SAGAE SW] Error cacheando assets:', err);
      }).then(() => Promise.all(OPTIONAL_ASSETS.map(u =>
        cache.add(u).catch(err => console.warn('[SAGAE SW] Recurso opcional no disponible:', u, err))
      )));
    }).then(() => {
      console.log('[SAGAE SW] Assets cacheados correctamente');
      return self.skipWaiting();
    })
  );
});

// ── ACTIVATE — limpiar caches viejos ─────────────────────────────
self.addEventListener('activate', event => {
  console.log('[SAGAE SW] Activando v4.9...');
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames
          .filter(name => name !== CACHE_STATIC && name !== CACHE_NAME)
          .map(name => {
            console.log('[SAGAE SW] Eliminando cache obsoleto:', name);
            return caches.delete(name);
          })
      );
    }).then(() => {
      console.log('[SAGAE SW] Activado. Tomando control de clientes.');
      return self.clients.claim();
    })
  );
});

// ── FETCH — Network First para HTML/JS, Cache First para íconos ──
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // API de Google — siempre red, nunca cachear
  if (url.hostname.includes('script.google.com') ||
      url.hostname.includes('googleapis.com') ||
      url.hostname.includes('google.com')) {
    // Si no hay conexión, la falla se entrega como falla (igual que si no
    // existiera este Service Worker). Nunca inventar una respuesta vacía.
    event.respondWith(
      fetch(event.request).catch(() => Response.error())
    );
    return;
  }

  // CDN externas — Cache First
  if (url.hostname.includes('cdnjs.cloudflare.com') ||
      url.hostname.includes('cdn.jsdelivr.net')) {
    event.respondWith(
      caches.match(event.request).then(cached => {
        if (cached) return cached;
        return fetch(event.request).then(response => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_STATIC).then(cache => cache.put(event.request, clone));
          }
          return response;
        }).catch(() => cached);
      })
    );
    return;
  }

  // HTML, JS, CSS propios — Network First (garantiza actualizaciones automáticas)
  // v2.9: se pide siempre la versión al servidor ('no-cache' = preguntar si
  // cambió; si no cambió, GitHub responde 304 sin volver a enviarla). Sin
  // esto, el navegador podía reutilizar la página vieja hasta 10 minutos
  // después de publicar una actualización.
  const pedido = event.request.method === 'GET'
    ? fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin' })
    : fetch(event.request);
  event.respondWith(
    pedido
      .then(response => {
        if (response && response.status === 200 && event.request.method === 'GET') {
          const clone = response.clone();
          caches.open(CACHE_STATIC).then(cache => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request).then(cached => {
          if (cached) {
            console.log('[SAGAE SW] Sirviendo desde cache:', event.request.url);
            return cached;
          }
          if (event.request.mode === 'navigate') {
            return caches.match('./SAGAE_index_mobile.html');
          }
          return new Response('Sin conexión', { status: 503 });
        });
      })
  );
});

// ── PUSH NOTIFICATIONS ────────────────────────────────────────────
self.addEventListener('push', event => {
  if (!event.data) return;
  const data = event.data.json();
  const options = {
    body:    data.body || 'Nueva notificación de SAGAE',
    icon:    './icons/icon-192.png',
    badge:   './icons/icon-96.png',
    vibrate: [200, 100, 200],
    data:    { url: data.url || '/' },
    actions: [
      { action: 'ver',    title: 'Ver ticket' },
      { action: 'cerrar', title: 'Cerrar'     }
    ]
  };
  event.waitUntil(
    self.registration.showNotification(data.title || 'SAGAE', options)
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  if (event.action === 'ver') {
    event.waitUntil(clients.openWindow(event.notification.data.url));
  }
});

// ── MENSAJE — forzar actualización desde el cliente ──────────────
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    console.log('[SAGAE SW] Forzando activación inmediata...');
    self.skipWaiting();
  }
  if (event.data && event.data.type === 'CLEAR_CACHE') {
    caches.keys().then(names => Promise.all(names.map(n => caches.delete(n))))
      .then(() => console.log('[SAGAE SW] Cache limpiado por solicitud del cliente'));
  }
});

console.log('[SAGAE SW] Service Worker v4.9 cargado correctamente');
