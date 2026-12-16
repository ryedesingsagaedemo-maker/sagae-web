// =====================================================
// SEGURIDAD: Sanitización HTML — Prevención de XSS
// =====================================================
// Escapa texto para insertarlo en HTML o en atributos (&, <, >, comillas).
// Valor seguro dentro de un manejador onclick="fn('${...}')": escapa todo lo que no sea alfanumérico a \uXXXX
// (sin comillas, ni <, >, & en el HTML; el navegador lo vuelve a decodificar en el texto de JavaScript).
function _jsArg(v){
  return String(v==null?'':v).replace(/[^A-Za-z0-9 _.\-]/g,c=>'\\u'+('0000'+c.charCodeAt(0).toString(16)).slice(-4));
}

// Solo deja pasar direcciones http(s), data:image y blob: para href/src; cualquier otra cosa (javascript:, etc.) queda vacía.
function _safeUrl(u){
  const s=String(u==null?'':u).trim();
  return /^(https?:\/\/|data:image\/|blob:)/i.test(s)?s:'';
}

function _escHtml(s){
  return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function sanitizeHTML(htmlString) {
  if (typeof htmlString !== 'string') return '';
  try {
    return DOMPurify.sanitize(htmlString, {
      ALLOWED_TAGS: ['b', 'i', 'em', 'strong', 'a', 'br', 'p', 'span', 'div', 'button', 'img', 'ul', 'li', 'small'],
      ALLOWED_ATTR: ['href', 'target', 'src', 'alt', 'class', 'id', 'onclick', 'style', 'data-*'],
      KEEP_CONTENT: true
    });
  } catch (e) {
    console.warn('[sanitizeHTML] Error:', e);
    return '';
  }
}

function _snapshotFormularioModal_(modalEl){
  const campos = modalEl.querySelectorAll('input, textarea, select');
  const data = {};
  campos.forEach(el=>{
    if(!el.id) return;
    data[el.id] = (el.type==='checkbox'||el.type==='radio') ? el.checked : el.value;
  });
  return JSON.stringify(data);
}
window._modalSnapshots = window._modalSnapshots || {};
(function _iniciarObservadorModalesMobile_(){
  const obs = new MutationObserver(muts=>{
    muts.forEach(m=>{
      const el = m.target;
      if(!(el instanceof HTMLElement) || !el.classList || !el.classList.contains('modal-sheet') || !el.id) return;
      if(el.classList.contains('open')){
        window._modalSnapshots[el.id] = _snapshotFormularioModal_(el);
      } else {
        delete window._modalSnapshots[el.id];
      }
    });
  });
  document.addEventListener('DOMContentLoaded', ()=>{
    obs.observe(document.body, {attributes:true, attributeFilter:['class'], subtree:true});
  });
})();
function _intentarCerrarModalMobile_(modalSheetId, fnCerrar){
  const el = document.getElementById(modalSheetId);
  const snap = el ? window._modalSnapshots[modalSheetId] : undefined;
  if(el && snap!==undefined && _snapshotFormularioModal_(el) !== snap){
    if(!confirm('Tienes cambios sin guardar en este formulario.\n\n¿Deseas descartarlos y cerrar de todas formas?')) return;
  }
  fnCerrar();
}
const API=(window.SAGAE_CONFIG&&window.SAGAE_CONFIG.API)||"https://script.google.com/macros/s/AKfycbxSA74xU_zCdMuS6GFwbwWcYwW0JxyzlPgb08TWaJPyu8AxthZVzuY9tYbwK6oXxFPU/exec";
const API_TOKEN=(window.SAGAE_CONFIG&&window.SAGAE_CONFIG.API_TOKEN)||"SAGAE-7F2A9C41E8B6D053A1C4F9082EB37A65"; // gate mínimo — la autorización real es la sesión
const CACHE_KEY = "sagae_mobile_cache";
const TIPO_ICON = {
  Computadora:"🖥️", Laptop:"💻", Tablet:"📱", Móvil:"📱", Monitor:"🖥️",
  Impresora:"🖨️", Escáner:"🖨️", "Lector de Código de Barras":"📷",
  Servidor:"🗄️", Router:"🔀", "Switch / Hub":"🔌", "Access Point":"📡",
  "Antena WiFi":"📡", Firewall:"🛡️", "Cableado / Patch Panel":"🔌",
  Cámara:"📹", NVR:"📼",
  Proyector:"📽️", Televisor:"📺", "Bocina / Audio":"🔊",
  UPS:"🔋", Regulador:"⚡",
  "Teléfono IP":"☎️",
  "Red / Switch":"🔌", Software:"🔑", Vehículo:"🚗", Otro:"📦"
};
let session = null;
let tickets = [], activos = [], usuarios = [], departamentos = [], espacios = [], personas = [], responsablesLista = [], mobiliario = [];
let cntTickets = 0;
let activoDetalle = null;
let mobiliarioDetalle = null;
let filtroTkt = "todos", filtroAct = "todos";
function ts(){return new Date().toLocaleString("es-PA",{dateStyle:"short",timeStyle:"short"});}
let _inactivityTimer = null;
const _INACTIVITY_LIMIT = 30 * 60 * 1000;
function resetInactivityTimer(){
  if(!session) return;
  clearTimeout(_inactivityTimer);
  _inactivityTimer = setTimeout(()=>{
    if(session){ showToast('Sesión cerrada por inactividad',''); setTimeout(doLogout, 2000); }
  }, _INACTIVITY_LIMIT);
}
['click','touchstart','keypress'].forEach(e=>{
  document.addEventListener(e, resetInactivityTimer, {passive:true});
});
let _html5QrCode = null;
let _scannerActivo = false;
let _activoEscaneado = null;
let _tipoEscaneado = null; // 'activo' | 'mobiliario' — qué encontró el último escaneo
function mostrarBotonEscaner(){
  const btn = document.getElementById('mob-scan-btn');
  if(!btn || !session) return;
  const rolesPermitidos = ['admin','tecnico','inventario'];
  if(rolesPermitidos.includes(session.rol)){ btn.classList.add('visible'); } else { btn.classList.remove('visible'); }
}
/* v4.3: la librería del escáner (375 KB) se descarga solo al tocar "Escanear". */
let _libEscanerP = null;
function _cargarLibEscaner(){
  if(window.Html5Qrcode) return Promise.resolve();
  if(_libEscanerP) return _libEscanerP;
  _libEscanerP = new Promise((res,rej)=>{
    const sc = document.createElement('script');
    sc.src = 'vendor/html5-qrcode.min.js';
    sc.onload = ()=>res();
    sc.onerror = ()=>{ _libEscanerP = null; sc.remove(); rej(new Error('No se pudo cargar el escáner')); };
    document.head.appendChild(sc);
  });
  return _libEscanerP;
}
async function abrirEscanerQR(){
  if(!session || !['admin','tecnico','inventario'].includes(session.rol)){
    showToast('⛔ Sin permiso para usar el escáner','error');
    return;
  }
  const overlay = document.getElementById('scanner-overlay');
  const status  = document.getElementById('scanner-status');
  const card    = document.getElementById('scanner-result-card');
  if(!overlay) return;
  _activoEscaneado = null;
  _tipoEscaneado = null;
  card.classList.remove('show');
  status.className = 'scanner-status';
  status.textContent = 'Iniciando cámara...';
  overlay.classList.add('open');
  try{ await _cargarLibEscaner(); }
  catch(e){
    status.textContent = '⚠️ No se pudo cargar el escáner. Revisa tu conexión e intenta de nuevo.';
    status.className = 'scanner-status error';
    return;
  }
  await iniciarEscanerCamara();
}
async function cerrarEscanerQR(){
  const overlay = document.getElementById('scanner-overlay');
  if(overlay) overlay.classList.remove('open');
  await detenerEscanerCamara();
}
async function iniciarEscanerCamara(){
  const status = document.getElementById('scanner-status');
  try{
    if(_html5QrCode && _scannerActivo){ await _html5QrCode.stop(); _scannerActivo = false; }
    _html5QrCode = new Html5Qrcode("qr-reader");
    const config = {
      fps: 10,
      qrbox: { width: 250, height: 250 },
      aspectRatio: 1.0,
      formatsToSupport: [
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.EAN_13,
      ]
    };
    await _html5QrCode.start(
      { facingMode: "environment" },
      config,
      onCodigoDetectado,
      onErrorEscaneo
    );
    _scannerActivo = true;
    status.textContent = '✅ Cámara activa — apunta al código';
    status.className = 'scanner-status success';
  } catch(err){
    console.error('Error iniciando escáner:', err);
    status.textContent = '⚠️ No se pudo acceder a la cámara. Verifica los permisos.';
    status.className = 'scanner-status error';
  }
}
async function detenerEscanerCamara(){
  if(_html5QrCode && _scannerActivo){
    try{ await _html5QrCode.stop(); _html5QrCode.clear(); }catch(e){}
    _scannerActivo = false;
    _html5QrCode = null;
  }
}
function onCodigoDetectado(rawCodigo){
  let codigo = rawCodigo.trim().toUpperCase();
  if(navigator.vibrate) navigator.vibrate(100);
  const activo = activos.find(a =>
    a.codigo.toUpperCase() === codigo ||
    (a.serial && a.serial.toUpperCase() === codigo)
  );
  if(activo){ _activoEscaneado = activo; _tipoEscaneado = 'activo'; mostrarResultadoEscaneo(activo, 'activo'); return; }

  const mob = mobiliario.find(m => (m.codigo||'').toUpperCase() === codigo);
  if(mob){ _activoEscaneado = mob; _tipoEscaneado = 'mobiliario'; mostrarResultadoEscaneo(mob, 'mobiliario'); return; }

  mostrarErrorEscaneo('Código "' + codigo + '" no encontrado en el inventario');
}
function mostrarResultadoEscaneo(item, tipo){
  const status = document.getElementById('scanner-status');
  const card   = document.getElementById('scanner-result-card');
  status.textContent = tipo === 'mobiliario' ? '✅ ¡Mobiliario encontrado!' : '✅ ¡Activo encontrado!';
  status.className = 'scanner-status success';
  document.getElementById('scan-res-nombre').textContent = item.nombre;
  const estadoVal = tipo === 'mobiliario' ? (item.condicion||'') : item.estado;
  document.getElementById('scan-res-codigo').textContent = item.codigo + ' · ' + (item.tipo||'') + ' · ' + (tipo==='mobiliario' ? ((ite_cantMob(m.cantidad))>1 ? 'lote de '+item.cantidad+' unidades' : 'unidad individual') : (item.marca||''));
  const estadoEl = document.getElementById('scan-res-estado');
  estadoEl.textContent = estadoVal;
  estadoEl.className = 'scanner-result-estado badge b-' + estadoVal;
  card.classList.add('show');
}
function mostrarErrorEscaneo(msg){
  const status = document.getElementById('scanner-status');
  status.textContent = '⚠️ ' + msg;
  status.className = 'scanner-status error';
  setTimeout(()=>{
    if(_scannerActivo){ status.textContent = 'Buscando código...'; status.className = 'scanner-status'; }
  }, 2500);
}
function onErrorEscaneo(err){}
async function verDetalleEscaneado(){
  if(!_activoEscaneado) return;
  const codigo = _activoEscaneado.codigo;
  const tipo = _tipoEscaneado;
  await cerrarEscanerQR();
  setTimeout(()=>{
    if(tipo === 'mobiliario'){
      openMobiliarioDetalle(codigo);
    } else {
      goScreen('inventario', document.getElementById('nav-inventario'));
      setTimeout(()=>{ openActivoDetalle(codigo); }, 200);
    }
  }, 300);
}
// Detalle de un elemento de mobiliario escaneado — reutiliza el mismo
// panel deslizante ("sheet") que ya usan tickets y activos, para no
// duplicar UI. Es de solo lectura: no hay edición de mobiliario desde
// el móvil, solo consulta de ficha + historial.
function openMobiliarioDetalle(codigo){
  const m = mobiliario.find(x=>x.codigo===codigo); if(!m) return;
  m.historial = parseHist(m.historial);
  mobiliarioDetalle = m;
  document.getElementById("sheet-tkt-title").textContent = m.nombre;
  document.getElementById("sheet-tkt-code").textContent = `${m.codigo} · ${m.tipo||''}`;
  const estadoEl = document.getElementById("sheet-tkt-estado");
  estadoEl.textContent = m.condicion || '—';
  estadoEl.className = `badge b-${m.condicion||''}`;
  const campos = [
    ["Cantidad (saldo)", _cantMob(m.cantidad)===0 ? "0 (sin unidades)" : _cantMob(m.cantidad)>1 ? "Lote de "+m.cantidad+" unidades (un solo código)" : "1 unidad individual"],
    ["Ubicación", m.ubicacion||"—"],
    ["Departamento", m.depto||"—"],
    ["Material", m.material||"—"],
    ["Color", m.color||"—"],
    ["Valor unitario", `$${(m.valor||0).toLocaleString()}`]
  ];
  document.getElementById("sheet-body").innerHTML=`
    ${campos.map(([l,v])=>`<div class="det-field"><div class="det-field-label">${_escHtml(l)}</div><div class="det-field-val">${_escHtml(String(v))}</div></div>`).join("")}
    ${(_cantMob(m.cantidad))>1?`<div style="margin-top:12px;font-size:12px;color:var(--amber);background:var(--amber-l);border:1px solid var(--amber-m);border-radius:8px;padding:10px;">Este código identifica varias unidades a la vez. Para rastrear cada una por separado (condición, ubicación, etiqueta propia), divida el lote desde el portal web.</div>`:''}
    ${m.obs?`<div style="margin-top:12px;font-size:12px;color:var(--text2);background:var(--bg2);border-radius:8px;padding:10px;">${_escHtml(m.obs)}</div>`:''}
    ${(session && ['admin','tecnico','inventario'].includes(session.rol) && m.estado!=='eliminado') ? `<button class="btn-primary" id="mob-mov-btn" data-act="abrirMovimientoMob" data-arg="${_escHtml(m.codigo)}" style="margin-top:14px;width:100%">± Registrar movimiento</button>` : ''}
    <div style="margin-top:16px;font-size:11px;font-weight:600;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">Movimientos</div>
    <div id="sheet-movs" style="font-size:12px;color:var(--text3)"></div>
    <div style="margin-top:16px;font-size:11px;font-weight:600;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">Historial (${(m.historial||[]).length})</div>
    ${(m.historial||[]).map(h=>`<div class="hist-item">
      <div class="hist-dot ${_escHtml(h.color||"navy")}"></div>
      <div><div class="hist-tipo">${_escHtml(h.tipo||'')}</div><div class="hist-desc">${_escHtml(h.desc||'')}</div><div class="hist-ts">${_escHtml(fmtFechaPa(h.fecha,true))}</div></div>
    </div>`).join("")||`<div style="font-size:12px;color:var(--text3)">Sin historial</div>`}
  `;
  document.getElementById("sheet-overlay").classList.add("open");
  document.getElementById("ticket-sheet").classList.add("open");
  _movCargarLista(m.codigo,'sheet-movs');
}
function renderMantenimientos(){
  const TIPOS_M=['Preventivo','Correctivo','Actualización','Limpieza','Reparación','Inspección','Entrada a Mantenimiento','Salida de Mantenimiento'];
  const todos=[];
  activos.forEach(a=>{
    (a.historial||[]).filter(h=>TIPOS_M.includes(h.tipo)).forEach(h=>{
      todos.push({...h,activoCodigo:a.codigo,activoNombre:a.nombre,activoTipo:a.tipo||'—',activoDepto:a.depto||'Sin depto',asignado:a.asignado||'—'});
    });
  });
  todos.sort((a,b)=>(b.fecha||'').localeCompare(a.fecha||''));
  const cnt=document.getElementById('mantenimientos-content');
  if(!cnt) return;
  if(!todos.length){
    cnt.innerHTML='<div style="text-align:center;padding:32px;color:var(--text3)"><div style="font-size:36px">🔧</div><div style="font-size:14px;margin-top:8px">Aún no hay mantenimientos registrados.</div></div>';
    return;
  }
  const costoTotal=todos.reduce((s,m)=>s+(parseFloat(m.costo)||0),0);
  const porTipo={};todos.forEach(m=>{porTipo[m.tipo]=(porTipo[m.tipo]||0)+1;});
  cnt.innerHTML=`
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      <div style="background:var(--card);border-radius:12px;padding:14px;text-align:center;border:1px solid var(--border)">
        <div style="font-size:26px;font-weight:900;color:var(--navy)">${todos.length}</div>
        <div style="font-size:11px;color:var(--text3)">Total</div>
      </div>
      <div style="background:var(--card);border-radius:12px;padding:14px;text-align:center;border:1px solid var(--border)">
        <div style="font-size:22px;font-weight:900;color:#791F1F">$${_escHtml(costoTotal.toLocaleString())}</div>
        <div style="font-size:11px;color:var(--text3)">Costo total</div>
      </div>
    </div>
    <select data-change="filtrarMantenimientos"
      style="width:100%;padding:10px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text);font-size:13px;margin-bottom:12px">
      <option value="">Todos los tipos</option>
      ${['Preventivo','Correctivo','Actualización','Limpieza','Reparación','Inspección','Entrada a Mantenimiento','Salida de Mantenimiento'].map(t=>`<option value="${_escHtml(t)}">${_escHtml(t)} (${_escHtml(porTipo[t]||0)})</option>`).join('')}
    </select>
    <div id="mant-list">${renderListaMant(todos)}</div>`;
}
function renderListaMant(lista){
  if(!lista.length) return '<div style="text-align:center;color:var(--text3);padding:20px;font-size:13px">Sin resultados.</div>';
  const colorBorde=tipo=>tipo==='Entrada a Mantenimiento'?'#D97706':tipo==='Salida de Mantenimiento'?'#059669':tipo==='Correctivo'?'#DC2626':'#1B3A6B';
  return lista.map(m=>`<div style="background:var(--card);border-radius:12px;padding:14px;margin-bottom:10px;border:1px solid var(--border);border-left:4px solid ${_escHtml(colorBorde(m.tipo))}">
    <div style="display:flex;justify-content:space-between;margin-bottom:6px">
      <span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;background:${m.tipo.includes('Mantenimiento')?'#FEF3C7':'#EBF1FF'};color:${m.tipo.includes('Mantenimiento')?'#92400E':'#1B3A6B'}">${_escHtml(m.tipo)}</span>
      <span style="font-size:10px;color:var(--text3)">${_escHtml(fmtFechaPa(m.fecha,true)||'—')}</span>
    </div>
    <div style="font-size:13px;font-weight:700;color:var(--text);margin-bottom:3px">${_escHtml(m.activoCodigo)} — ${_escHtml(m.activoNombre)}</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:5px">${_escHtml(m.activoTipo)} · ${_escHtml(m.activoDepto)} · ${_escHtml(m.asignado)}</div>
    <div style="font-size:12px;color:var(--text);margin-bottom:5px">${_escHtml(m.desc||'—')}</div>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text3)">
      <span>👤 ${_escHtml(m.tec||m.usuario||'—')}</span>
      ${m.costo?`<span style="font-weight:700;color:#791F1F">$${_escHtml(parseFloat(m.costo).toLocaleString())}</span>`:''}
    </div>
  </div>`).join('');
}
function filtrarMantenimientos(tipo){
  const TIPOS_M=['Preventivo','Correctivo','Actualización','Limpieza','Reparación','Inspección','Entrada a Mantenimiento','Salida de Mantenimiento'];
  let todos=[];
  activos.forEach(a=>{
    (a.historial||[]).filter(h=>TIPOS_M.includes(h.tipo)&&(!tipo||h.tipo===tipo)).forEach(h=>{
      todos.push({...h,activoCodigo:a.codigo,activoNombre:a.nombre,activoTipo:a.tipo||'—',activoDepto:a.depto||'—',asignado:a.asignado||'—'});
    });
  });
  todos.sort((a,b)=>(b.fecha||'').localeCompare(a.fecha||''));
  const el=document.getElementById('mant-list');
  if(el) el.innerHTML=renderListaMant(todos);
}
function initials(n){
  const s=_limpiarNombre_(n);
  if(!s) return "?";
  const p=s.split(" ").filter(Boolean);
  return ((p[0]||"")[0]||"?").toUpperCase()+((p[1]||"")[0]||"").toUpperCase();
}
/* ══════════════════════════════════════════════════════════════════
   SAGAE v2.4 — IDENTIDAD CANÓNICA DEL RESPONSABLE
   ------------------------------------------------------------------
   Problema corregido: la app comparaba el responsable del ticket con
   el nombre de la sesión usando igualdad estricta de cadenas
   (t.resp === session.nombre). Cualquier diferencia invisible entre
   el nombre guardado en la hoja "usuarios" y el texto guardado en la
   columna "resp" de la hoja "tickets" — espacio doble, espacio final,
   espacio duro (NBSP), tilde compuesta (NFD vs NFC), mayúsculas o un
   tratamiento como "Licdo." — hacía que el sistema NO reconociera los
   tickets propios: métricas del dashboard en 0 y botón "Tomar este
   ticket" ofrecido sobre tickets que ya son del propio usuario.

   Esta capa NO cambia el dato almacenado (sigue siendo el nombre para
   mostrar, sin migración de la hoja): solo hace la comparación
   tolerante. La corrección definitiva —guardar el "username" en la
   columna del ticket— queda documentada como deuda técnica (R-01).
   ══════════════════════════════════════════════════════════════════ */
const _RX_TRATAMIENTO_ = /^(lic|licdo|licda|licenciad[oa]|prof|profesor[a]?|ing|ingenier[oa]|dr|dra|doctor[a]?|mgtr|mgter|magister|sr|sra|srta)\.?\s+/i;
function _limpiarNombre_(v){
  let s = String(v==null?"":v);
  s = s.replace(/[\u00A0\u2007\u202F]/g," ");
  s = s.replace(/\s+/g," ").trim();
  return s;
}
function _normId_(v){
  let s = _limpiarNombre_(v);
  try{ s = s.normalize("NFD").replace(/[\u0300-\u036f]/g,""); }catch(e){}
  while(_RX_TRATAMIENTO_.test(s)) s = s.replace(_RX_TRATAMIENTO_,"");
  return s.toLowerCase();
}
function _respLibre_(v){
  const s = _normId_(v);
  return s==="" || s==="-" || s==="—" || s==="sin asignar";
}
let _idsSesionCache = null, _idsSesionFuente = "";
function _idsSesion_(){
  if(!session) return null;
  const fuente = (session.username||"")+"|"+(session.nombre||"");
  if(_idsSesionCache && _idsSesionFuente===fuente) return _idsSesionCache;
  const ids = new Set();
  [session.nombre, session.username].forEach(v=>{
    const n = _normId_(v);
    if(n) ids.add(n);
  });
  _idsSesionFuente = fuente;
  _idsSesionCache  = ids;
  return ids;
}
let _avisoIdentidadMostrado = false;
/* Devuelve true si el ticket pertenece al usuario de la sesión. */
function esMiTicket(t){
  if(!t || !session) return false;
  const resp = t.resp;
  if(_respLibre_(resp)) return false;
  const ids = _idsSesion_();
  if(!ids || !ids.size) return false;
  const r = _normId_(resp);
  const coincide = ids.has(r);
  if(coincide && String(resp)!==String(session.nombre) && !_avisoIdentidadMostrado){
    _avisoIdentidadMostrado = true;
    console.warn("[SAGAE][identidad] El responsable del ticket y el nombre de la sesión "
      + "coinciden solo tras normalizar. Revisar datos en las hojas.",
      {ticket:t.codigo, resp:JSON.stringify(resp), sesion:JSON.stringify(session.nombre)});
  }
  return coincide;
}
/* Diagnóstico manual: escribir SAGAE_diagIdentidad() en la consola. */
function SAGAE_diagIdentidad(){
  if(!session){ console.log("Sin sesión activa"); return; }
  const filas = tickets.map(t=>({
    codigo:t.codigo, resp:JSON.stringify(t.resp),
    respNorm:_normId_(t.resp), mio:esMiTicket(t),
    estrictoIgual: t.resp===session.nombre
  }));
  console.log("session.nombre =", JSON.stringify(session.nombre),
              "| username =", JSON.stringify(session.username),
              "| normalizado =", _normId_(session.nombre));
  console.table(filas);
  return filas;
}
/* ══════════════════════════════════════════════════════════════════
   SAGAE v2.4 — ESTADO DE CONEXIÓN / SINCRONIZACIÓN
   Antes existía un solo aviso ("Sin conexión") que se encendía tanto
   por falta de red real como por un fallo o timeout del backend, y
   que solo se apagaba con el evento "online" del navegador. Si el
   dispositivo nunca perdió la red, el aviso quedaba encendido de
   forma permanente aunque los datos sí se estuvieran cargando.
   Ahora hay tres estados y el aviso se apaga con cualquier lectura
   exitosa del backend; además es tocable para reintentar.
   ══════════════════════════════════════════════════════════════════ */
let _estadoConexion = "ok";          /* ok | sin-red | desincronizado */
let _ultimaSyncOk   = null;
let _reintentandoSync = false;
function _hace_(msIni){
  if(!msIni) return "";
  const m = Math.floor((Date.now()-msIni)/60000);
  if(m<1) return "hace menos de 1 min";
  if(m<60) return "hace "+m+" min";
  const h = Math.floor(m/60);
  return "hace "+h+" h";
}
function setEstadoConexion(estado){
  if(estado==="ok") _ultimaSyncOk = Date.now();
  _estadoConexion = estado;
  const b   = document.getElementById("offline-banner");
  const txt = document.getElementById("offline-banner-txt");
  if(!b) return;
  if(estado==="ok"){ b.classList.remove("show"); return; }
  if(txt){
    txt.textContent = (estado==="sin-red")
      ? "📡 Sin conexión — mostrando datos en caché"
      : "⚠️ Datos sin actualizar"+(_ultimaSyncOk?" ("+_hace_(_ultimaSyncOk)+")":"")+" — toca para reintentar";
  }
  b.classList.add("show");
}
/* Punto único de fallo: decide el estado según haya red o no. */
function marcarFalloSync(){
  setEstadoConexion(navigator.onLine ? "desincronizado" : "sin-red");
}
async function reintentarSync(){
  if(_reintentandoSync) return;
  _reintentandoSync = true;
  const txt = document.getElementById("offline-banner-txt");
  if(txt) txt.textContent = "⏳ Reintentando sincronización...";
  try{
    if(session){
      const ok = await cargarDatosPostLogin();
      if(ok){
        renderDashboard(); renderTickets(); renderActivos(); renderReportes(); updateBadge();
        showToast("✅ Datos actualizados","success");
      }
    } else {
      await loadData();
    }
  }catch(e){
    marcarFalloSync();
  }finally{
    _reintentandoSync = false;
  }
}
function togglePass(id,btn){const el=document.getElementById(id);el.type=el.type==="password"?"text":"password";btn.textContent=el.type==="password"?"👁":"🙈";}
function parseHist(v){if(Array.isArray(v))return v;if(typeof v==="string"&&v.startsWith("["))try{return JSON.parse(v);}catch(e){}return[];}
function genCode(pre,n){return pre+"-"+String(n+1).padStart(4,"0");}
function showToast(msg, type="", dur=2800){
  const t=document.getElementById("toast");
  t.textContent=msg;t.className="toast "+(type||"");
  t.classList.add("show");
  setTimeout(()=>t.classList.remove("show"),dur);
}
function setSyncStatus(ok){
  const d=document.getElementById("sync-dot");
  d.className="sync-indicator"+(ok?"":" err");
}
/* v2.9 (Ley 81 de 2019 — seguridad y confidencialidad): la caché local
   guarda tickets y activos con nombres y correos de personas. Ahora se
   borra al cerrar sesión o al expirar la sesión, se descarta si tiene más
   de 7 días, y se marca con el usuario dueño para que otra persona que
   use el mismo celular nunca vea los datos del usuario anterior. */
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
function borrarCacheLocal(){ try{ localStorage.removeItem(CACHE_KEY); }catch(e){} }
function _descartarCacheDeOtroUsuario(){
  try{
    const c = JSON.parse(localStorage.getItem(CACHE_KEY)||"null");
    if(c && (!session || c.user !== session.username)){
      borrarCacheLocal();
      tickets=[]; activos=[]; cntTickets=0;
    }
  }catch(e){ borrarCacheLocal(); }
}
/* v4.3 (carga ligera): el historial completo y las fotos de los eventos NO se
   guardan en el celular. La copia local lleva el mismo recorte que el modo
   liviano del servidor (primer evento + últimos 4, sin fotos de eventos); el
   historial entero se pide al abrir el ticket (ticket_detail). */
const HIST_LIGERO_MAX_MOB = 5;
function _recortarHistLigero(hist){
  const h = Array.isArray(hist) ? hist : [];
  const rec = h.length > HIST_LIGERO_MAX_MOB ? [h[0]].concat(h.slice(-(HIST_LIGERO_MAX_MOB-1))) : h.slice();
  return rec.map(e=>{
    if(!e || typeof e!=='object' || e.fotos===undefined) return e;
    const c = {...e}; delete c.fotos; return c;
  });
}
function _ligeroParaCache(o){
  const c = {...o};
  ['_isTakeTicket','_respEsperado','_guardando','_errGuardado','_conflicto'].forEach(k=>delete c[k]);
  const hist = parseHist(o.historial);
  c._histTotal = (o._histLigero && o._histTotal) ? o._histTotal : hist.length;
  c.historial = _recortarHistLigero(hist);
  c._histLigero = true;
  return c;
}
function _esTemporalMob(o){ return !!(o && o._temporal); }
function saveCache(){try{
  /* v2.4: se depuran las banderas internas de "tomar ticket" antes de
     persistir, para que no revivan tras recargar la app. */
  if(!session) return; // sin sesión no se guardan datos personales en el equipo
  const tks = tickets.filter(t=>!_esTemporalMob(t)).map(_ligeroParaCache);
  const acts = activos.filter(a=>!_esTemporalMob(a)).map(_ligeroParaCache);
  localStorage.setItem(CACHE_KEY,JSON.stringify({tickets:tks,activos:acts,ts:Date.now(),user:session.username}));
}catch(e){}}
function loadCache(){try{const c=JSON.parse(localStorage.getItem(CACHE_KEY)||"null");
  if(c && (!c.ts || Date.now()-c.ts > CACHE_MAX_AGE_MS)){ borrarCacheLocal(); return false; }
  if(c && session && c.user !== session.username){ borrarCacheLocal(); return false; }
  if(c){
  tickets=(c.tickets||[]).map(t=>{ const o={...t}; delete o._isTakeTicket; delete o._respEsperado; return o; });
  activos=c.activos||[];cntTickets=tickets.length;
  if(c.ts) _ultimaSyncOk=c.ts;
  return true;}}catch(e){}return false;}
// ── R4a (E4): token de lectura. Las lecturas (GET) ya no llevan el token de sesión en la dirección:
// llevan `lect`, un token aparte que solo sirve para leer y vence a los 10 min. Vive SOLO en memoria
// (nunca en localStorage ni sessionStorage). Se renueva a los 8 min o ante LECTURA_EXPIRADA.
// Compatibilidad: si el servidor no entrega `lect` (servidor v13), se sigue usando `session=` como antes.
let _lectTok=null, _lectSes=null, _lectT=0, _lectProm=null, _lectVisto=false;
// _lectVisto: en ESTA sesión el servidor entregó `lect` al menos una vez. Si es así, nunca se vuelve a session= en la URL.
function _limpiarLecturas(conservarBorradorDe){ _fotoCache.clear(); _fotoBytes=0; _lectTok=null; _lectSes=null; _lectT=0; _lectVisto=false; try{ _g6LimpiarTodo(conservarBorradorDe); if(!conservarBorradorDe) _g7Soltar(); }catch(e){} } // al iniciar, cerrar o expirar la sesión (R4b: también borra los borradores del formulario, salvo los del mismo usuario al iniciar)
function _guardarLect(r, nueva){
  if(nueva) _limpiarLecturas(session && session.username); // al iniciar se conservan los borradores del MISMO usuario
  if(r && r.lect && session && session.token){ _lectTok=String(r.lect); _lectSes=session.token; _lectT=Date.now(); _lectVisto=true; }
}
function _renovarLect(){
  if(_lectProm) return _lectProm;
  _lectProm=(async()=>{
    try{ const d=await apiPostAsync(null,'token_lectura',{},20000); if(d && d.ok && d.lect) _guardarLect(d); }
    catch(e){ /* se reintenta en la próxima lectura */ }
    finally{ _lectProm=null; }
  })();
  return _lectProm;
}
async function _credLect(){
  if(!session || !session.token) return '';
  if(_lectVisto){
    const vigente = ()=>_lectTok && _lectSes===session.token;
    if(!vigente() || Date.now()-_lectT > 8*60*1000) await _renovarLect();
    // Si la renovación falla se sigue con el token anterior mientras no pase de 10 min; si ya no sirve, la lectura FALLA (nunca cae a session=)
    if(vigente() && Date.now()-_lectT < 10*60*1000) return '&lect='+encodeURIComponent(_lectTok);
    throw new Error('LECTURA_SIN_TOKEN');
  }
  return '&session='+encodeURIComponent(session.token); // servidor v13: nunca entregó token de lectura en esta sesión
}
// GET con credencial de lectura; si el servidor dice LECTURA_EXPIRADA pide uno nuevo y repite UNA vez.
async function _lectJson(build, opts){
  for(let vuelta=0; vuelta<2; vuelta++){
    const r = await fetch(build(await _credLect()), opts);
    if(!r.ok) return {ok:false, status:r.status, d:null};
    const d = await r.json();
    if(vuelta===0 && d && d.ok===false && d.error==='LECTURA_EXPIRADA' && _lectTok){ _lectT=0; await _renovarLect(); continue; }
    return {ok:true, status:r.status, d};
  }
}
// ── R4a (B8): fotos — caché en memoria por fileId durante la sesión y máximo 3 descargas a la vez ──
const _fotoCache=new Map(); let _fotoBytes=0, _fotoAct=0; const _fotoCola=[];
const _FOTO_MAX_TOTAL=12*1024*1024, _FOTO_MAX_UNA=1.5*1024*1024; // tope por bytes de la caché; una foto de más de 1,5 MB no se guarda en caché
function _fotoQuitar(k){ const e=_fotoCache.get(k); if(e){ _fotoBytes-=e.bytes; _fotoCache.delete(k); } }
function _fotoTomar(){ return new Promise(res=>{ if(_fotoAct<3){ _fotoAct++; res(); } else _fotoCola.push(res); }); }
function _fotoSoltar(){ const n=_fotoCola.shift(); if(n) n(); else _fotoAct--; }
function fotoBase64Cache(fileId){
  if(_fotoCache.has(fileId)) return _fotoCache.get(fileId).p;
  const p=(async()=>{
    await _fotoTomar();
    try{ const x=await _lectJson(c=>API+'?action=fotoBase64&fileId='+encodeURIComponent(fileId)+c); return x.d; }
    finally{ _fotoSoltar(); }
  })();
  const ent={p:p,bytes:0}; _fotoCache.set(fileId,ent);
  p.then(d=>{
    if(_fotoCache.get(fileId)!==ent) return; // la caché se vació (cierre de sesión) mientras bajaba
    const by = d && d.ok && typeof d.data==='string' ? d.data.length : 0;
    if(!by || by>_FOTO_MAX_UNA){ _fotoQuitar(fileId); return; }
    ent.bytes=by; _fotoBytes+=by;
    for(const [k,e] of _fotoCache){ if(_fotoBytes<=_FOTO_MAX_TOTAL) break; if(k!==fileId && e.bytes>0) _fotoQuitar(k); } // expulsa las más antiguas
  }, ()=>_fotoQuitar(fileId));
  return p;
}
// ── R4a (B3): listas largas — se dibujan 50 filas y un botón «Ver más (quedan N)» ──
// Las filas con guardado pendiente, fallido o en conflicto (R1/R3) se dibujan SIEMPRE, aunque pasen del corte.
// Al cambiar el filtro o la búsqueda (cambia la «firma») se vuelve a 50.
const _PAG_N=50, _PAG={}, _PAG_RENDER={};
function _esPendFila(x){ return _r3Pendiente(x); } // la misma regla de la R3 de cada pantalla
function _pagina(key, list, firma){
  const st=_PAG[key]||(_PAG[key]={n:_PAG_N,f:null,min:0});
  if(st.f!==firma){ st.n=_PAG_N; st.f=firma; }
  if(st.min){ st.n=Math.max(st.n,st.min); st.min=0; }
  if(list.length<=st.n) return {items:list, quedan:0};
  const items=list.slice(0,st.n);
  for(let i=st.n;i<list.length;i++){ if(_esPendFila(list[i])) items.push(list[i]); }
  return {items:items, quedan:list.length-items.length};
}
// Pide que el elemento en la posición idx (de la lista completa) quede dentro de lo dibujado.
function _pagForzar(key, idx){ const st=_PAG[key]||(_PAG[key]={n:_PAG_N,f:null,min:0}); st.min=Math.max(st.min,idx+1); }
function _verMasHTML(key, quedan, cols){
  if(!(quedan>0)) return '';
  const boton='<button type="button" class="btn ver-mas-btn" data-vermas="'+key+'">Ver más (quedan '+quedan+')</button>';
  return cols ? '<tr class="ver-mas-fila"><td colspan="'+cols+'" style="text-align:center;padding:12px">'+boton+'</td></tr>'
              : '<div class="ver-mas-fila" style="text-align:center;padding:12px 0">'+boton+'</div>';
}
document.addEventListener('click', ev=>{
  const b=ev.target && ev.target.closest ? ev.target.closest('[data-vermas]') : null;
  if(!b) return;
  const k=b.getAttribute('data-vermas'), st=_PAG[k];
  if(st){ st.n+=_PAG_N; if(_PAG_RENDER[k]) _PAG_RENDER[k](); }
});
_PAG_RENDER.tickets=()=>renderTickets(); _PAG_RENDER.activos=()=>renderActivos();
async function apiGet(sheet, intento=1, params=''){
  /* v2.9: Google a veces demora o devuelve 404 aunque el servidor ya haya
     respondido. Se reintenta hasta 3 veces con una pausa creciente. */
  const MAX_INTENTOS = 3;
  try{
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(), 30000);
    /* v4.3: los tickets se piden en modo liviano (historial recortado, sin
       fotos de eventos); el detalle completo llega al abrir el ticket. */
    const modoLigero = (sheet==='tickets') ? '&mode=light' : '';
    /* R3: la lectura completa pide también el «hasta» (un servidor viejo lo ignora); los sondeos mandan &desde=… */
    const conHasta = (_R3_HOJAS.includes(sheet) && !params.includes('desde=')) ? '&conHasta=1' : '';
    const x=await _lectJson(c=>API+"?sheet="+sheet+c+modoLigero+conHasta+params+"&t="+Date.now(),{mode:"cors", signal:controller.signal});
    clearTimeout(timer);
    if(!x.ok) throw new Error("HTTP "+x.status);
    const d=x.d;
    if(d && d.ok===false && d.error==='LECTURA_EXPIRADA') throw new Error('LECTURA_EXPIRADA'); /* R4a: se reintenta con un token nuevo; nunca se toma por lista vacía */
    if(d && d.ok===false && d.error==='SESSION_INVALID'){ _sesionExpiradaMobile(); return []; }
    if(d && d.ok===false && d.error==='CAMBIO_PASSWORD_OBLIGATORIO'){ _mostrarForzarPassMobile(); return []; }
    if(d && d.ok===false && d.error==='TERMINOS_PENDIENTES'){ _mostrarTerminosMobile(null,_refrescarTrasTerminosMobile); return []; }
    if(d && d.ok===true && Array.isArray(d.items)){ const arr=d.items.slice(); arr._hasta=d.hasta||''; arr._incr=(d.completo===false); return arr; }
    return Array.isArray(d)?d:[];
  }
  catch(e){
    if(intento<MAX_INTENTOS){
      await new Promise(res=>setTimeout(res, intento*1500));
      return apiGet(sheet, intento+1, params);
    }
    return null;
  }
}
/* v2.9: los tickets y activos nunca se borran físicamente (solo se marcan
   "eliminado"), así que una lista vacía cuando el teléfono ya tiene datos es
   siempre una falla de conexión: se trata como falla y NO se reemplaza la
   copia guardada que el técnico usa sin señal. */
function _listaVaciaSospechosa(nueva, actual){
  return Array.isArray(nueva) && nueva.length===0 && Array.isArray(actual) && actual.length>0;
}
/* v4.3: convierte la lista cruda de tickets (modo liviano) a objetos de pantalla.
   Si el ticket ya tenía el historial completo descargado y no hay eventos nuevos
   (mismo total), se conserva el completo en vez de volver al recorte. */
function _mapTicketsMob(raw, previos){
  const prev = new Map((previos||[]).map(t=>[t.codigo,t]));
  return raw.map(r=>{
    const o = {...r, id:r.codigo, avance:parseInt(r.avance)||0, historial:parseHist(r.historial)};
    const p = prev.get(o.codigo);
    if(o._histLigero && p && !p._histLigero && Array.isArray(p.historial) && p.historial.length===o._histTotal){
      o.historial = p.historial; delete o._histLigero; delete o._histTotal;
    }
    return o;
  });
}
/* Los registros con guardado pendiente o fallido (solo existen en esta sesión)
   no se pierden cuando llega una lista nueva del servidor. */
function _conservarPendientesMob(nueva, anterior){
  const pend = (anterior||[]).filter(x=>x && (x._guardando || x._errGuardado || x._conflicto));
  if(!pend.length) return nueva;
  const porCod = new Map(pend.map(x=>[x.codigo,x]));
  const usados = new Set();
  const res = nueva.map(x=>{ const p=porCod.get(x.codigo); if(p){ usados.add(x.codigo); return p; } return x; });
  pend.forEach(p=>{ if(!usados.has(p.codigo)) res.push(p); });
  return res;
}
/* Detalle completo de UN ticket (ticket_detail). Misma idea que la web. */
async function apiGetTicketDetailMob(codigo){
  let errSes=null; // R4a: un error de sesión/lectura NO es «el ticket no existe»: se lanza
  for(let intento=1; intento<=3; intento++){
    try{
      const x = await _lectJson(c=>API+'?action=ticket_detail&codigo='+encodeURIComponent(codigo)+c+'&t='+Date.now(),
                            {mode:'cors', signal:AbortSignal.timeout(20000)});
      if(x.ok){
        const d = x.d;
        if(d && d.ok && d.ticket) return d.ticket;
        if(d && d.ok===false && d.error==='SESSION_INVALID'){ _sesionExpiradaMobile(); throw new Error('SESSION_INVALID'); }
        if(d && d.ok===false && d.error==='LECTURA_EXPIRADA'){ errSes=new Error('LECTURA_EXPIRADA'); }
        else if(d && d.ok===false) return null; // respuesta real del servidor: no reintentar
      }
    }catch(e){ if(e && /^(SESSION_INVALID|LECTURA_)/.test(e.message)){ if(e.message==='SESSION_INVALID') throw e; errSes=e; } /* Google no respondió: reintentar */ }
    if(intento<3) await new Promise(res=>setTimeout(res, intento*1500));
  }
  if(errSes) throw errSes;
  return null;
}
const _detalleEnCurso = new Map();
/* Completa el historial de un ticket que llegó recortado. Devuelve true si el
   ticket ya tiene su historial entero. NUNCA se manda al servidor una copia
   recortada como si fuera completa: antes de editar se llama a esta función. */
function _completarHistorialTicketMob(t){
  if(!t || !t._histLigero) return Promise.resolve(true);
  if(_detalleEnCurso.has(t.codigo)) return _detalleEnCurso.get(t.codigo);
  const p = (async()=>{
    let d=null;
    try{ d = await apiGetTicketDetailMob(t.codigo); }catch(e){ return false; } // error de sesión/lectura: «no se pudo cargar», no «no existe»
    if(!d) return false;
    t.historial = parseHist(d.historial);
    delete t._histLigero; delete t._histTotal;
    return true;
  })().finally(()=>{ _detalleEnCurso.delete(t.codigo); });
  _detalleEnCurso.set(t.codigo, p);
  return p;
}
/* Una copia de activo recuperada de la caché local lleva el historial recortado:
   antes de editarla se descarga la lista completa de activos. */
async function _completarActivoMob(a){
  if(!a || !a._histLigero) return true;
  try{
    const raw = await apiGet('activos');
    if(!Array.isArray(raw) || raw._failed || !raw.length) return false;
    const f = raw.find(r=>r.codigo===a.codigo);
    if(!f) return false;
    a.historial = parseHist(f.historial);
    delete a._histLigero; delete a._histTotal;
    return true;
  }catch(e){ return false; }
}
/* Un registro con guardado fallido o aún provisional no se puede editar: el borrador
   de edición pisaría al de alta y el registro se perdería. Primero se reintenta o descarta. */
function _bloqueadoPorPendienteMob(o){
  if(o && (o._errGuardado || o._conflicto || o._temporal)){
    showToast('Primero reintenta o descarta el guardado pendiente (botones en la tarjeta).','error',4500);
    return true;
  }
  return false;
}
/* ════════════════════════════════════════════════════════════════════
   R3 · VARIOS TÉCNICOS A LA VEZ (móvil). Misma idea que la web:
   · cada registro lleva `_version` y `actualizado` (los pone el servidor v13) y todo update envía la `_version` leída;
   · si otra persona guardó antes, el servidor responde CONFLICTO: la tarjeta queda «⚠ Conflicto · Resolver» (hoja inferior);
   · sondeos con `desde` (lectura incremental) y recarga completa de seguridad cada 15 minutos.
   Un servidor viejo no manda `_version` ni `hasta`: todo sigue como antes. */
const _R3_HOJAS = ['activos','mobiliario','licencias','tickets','personas','espacios','departamentos'];
const _R3_COMPLETA_MS = 15*60*1000;
const _R3_NO_CAMPO = ['id','actualizado','historial','fotos','foto','instalaciones'];
const _r3Hasta = {}, _r3Completa = {}, _r3Abierto = {};
let _r3OcultoDesde = 0;
document.addEventListener('visibilitychange', ()=>{
  if(document.hidden){ _r3OcultoDesde = Date.now(); return; }
  if(_r3OcultoDesde && Date.now()-_r3OcultoDesde > _R3_COMPLETA_MS) Object.keys(_r3Hasta).forEach(k=>{ delete _r3Hasta[k]; });
  _r3OcultoDesde = 0;
});
function _r3Lista(h){
  return h==='tickets'?tickets : h==='activos'?activos : h==='mobiliario'?mobiliario
       : h==='personas'?personas : h==='espacios'?espacios : h==='departamentos'?departamentos : null;
}
function _r3Norm(h, r, previos){
  if(h==='tickets') return _mapTicketsMob([r], previos)[0];
  if(h==='activos') return _mapActivosMob([r])[0];
  if(h==='mobiliario') return {...r, cantidad:_cantMob(r.cantidad), valor:parseFloat(r.valor)||0, historial:parseHist(r.historial)};
  return {...r};
}
function _r3Buscar(h, p){
  const l = _r3Lista(h); if(!Array.isArray(l) || !p || p.codigo==null) return null;
  return l.find(x=>x && x.codigo===p.codigo) || null;
}
function _r3AplicarVersion(reg, res){
  if(!reg || !res || typeof res!=='object') return;
  if(res._version!=null) reg._version = res._version;
  if(res.actualizado) reg.actualizado = res.actualizado;
}
function _r3Pendiente(x){ return !!(x && (x._guardando || x._errGuardado || x._conflicto || x._temporal)); }
function _r3Mezclar(h, lista, items){
  const res = lista.slice();
  items.forEach(r=>{
    if(!r || !r.codigo) return;
    const i = res.findIndex(x=>x && x.codigo===r.codigo);
    if(i>=0 && _r3Pendiente(res[i])) return;
    const n = _r3Norm(h, r, lista);
    if(i>=0) res[i]=n; else res.push(n);
  });
  return res;
}
function _r3Anotar(h, raw){
  if(!_R3_HOJAS.includes(h) || !raw) return;
  if(raw._hasta){ _r3Hasta[h]=raw._hasta; _r3Completa[h]=Date.now(); }
  else { delete _r3Hasta[h]; delete _r3Completa[h]; }
}
function _r3PuedeIncremental(h){ return !!_r3Hasta[h] && (Date.now()-(_r3Completa[h]||0)) < _R3_COMPLETA_MS; }
function _r3Abrir(h, codigo){
  const r = (_r3Lista(h)||[]).find(x=>x && x.codigo===codigo);
  if(r) _r3Abierto[h+':'+codigo] = {version:r._version, base:{...r}};
}
function _r3VersionAbierta(h, codigo, reg){ const a=_r3Abierto[h+':'+codigo]; return a ? a.version : (reg&&reg._version); }
function _r3BaseAbierta(h, codigo, porDefecto){ const a=_r3Abierto[h+':'+codigo]; return a ? a.base : porDefecto; }
function _r3Cerrar(h, codigo){ delete _r3Abierto[h+':'+codigo]; }
function _r3AplicarActual(h, actual){
  const l = _r3Lista(h); if(!actual || !actual.codigo || !Array.isArray(l)) return;
  const i = l.findIndex(x=>x && x.codigo===actual.codigo);
  if(i>=0 && _r3Pendiente(l[i])) return;
  const n = _r3Norm(h, actual, l);
  if(i>=0) l[i]=n; else l.push(n);
}
function _r3PrepararEnvio(sheet, action, secure){
  /* `actualizado` lo escribe el servidor; la `_version` NO se rellena desde la lista (la de un guardado es la leída al abrir) */
  delete secure.actualizado;
}
function _r3AplicarRespuesta(sheet, action, original, res){
  if(!res || res.ok!==true || !_R3_HOJAS.includes(sheet) || (action!=='update' && action!=='insert')) return;
  _r3AplicarVersion(_r3Buscar(sheet, original), res);
  if(original && typeof original==='object') _r3AplicarVersion(original, res);
}
function _r3Igual(a,b){ const f=v=>v==null?'':(typeof v==='object'?JSON.stringify(v):String(v)); return f(a)===f(b); }
function _r3Diff(a, b){
  a=a||{}; b=b||{}; const out=[];
  new Set([...Object.keys(a),...Object.keys(b)]).forEach(k=>{
    if(k.charAt(0)==='_' || _R3_NO_CAMPO.includes(k)) return;
    if(!_r3Igual(a[k],b[k])) out.push(k);
  });
  return out;
}
function _r3UnirHist(a, b){
  const ya=parseHist(a), vistos=new Set(ya.map(x=>JSON.stringify(x)));
  return ya.concat(parseHist(b).filter(x=>!vistos.has(JSON.stringify(x))));
}
/* Update de una hoja leyendo la respuesta. `campos` (arreglo): campos que este cambio deja fijos; con CONFLICTO se
   reaplican sobre la versión actual del servidor (historial unido) y se reenvía una vez. */
async function _r3Update(h, reg, campos){
  if(typeof _mobOnline!=='undefined' && !_mobOnline) return apiPost(h,'update',_payloadMob(reg));
  let res = await apiPostAsync(h,'update',_payloadMob(reg),60000);
  if(res && res.ok===false && res.error==='CONFLICTO' && Array.isArray(campos) && res.actual){
    const act = res.actual, m = {...act};
    campos.forEach(k=>{ m[k]=reg[k]; });
    m.historial = _r3UnirHist(act.historial, reg.historial); m._version = act._version; delete m.actualizado;
    res = await apiPostAsync(h,'update',m,60000);
    if(res && res.ok){
      Object.keys(act).forEach(k=>{ if(k.charAt(0)!=='_' && !_R3_NO_CAMPO.includes(k) && !campos.includes(k)) reg[k]=act[k]; });
      reg.historial = m.historial; _r3AplicarVersion(reg, res);
    }
  }
  if(!res || res.ok===false){
    if(res && res.error==='CONFLICTO'){
      _r3AplicarActual(h, res.actual);
      showToast('⚠ Otra persona modificó '+(reg.codigo||'el registro')+' al mismo tiempo. Se cargó la versión nueva: revisa y repite tu cambio.','error',5000);
    }else showToast('⚠ No se guardó el cambio en '+(reg.codigo||h)+': '+_msgServidor(res,'sin respuesta'),'error',5000);
  }
  return res;
}
/* ── Conflicto en un guardado optimista (ticket 'tkt' o activo 'act') ── */
function _marcarConflictoMob(o, res, tipo){
  delete o._guardando; delete o._errGuardado; o._conflicto = true;
  const w = _borradoresMob.get(tipo+':'+o.codigo);
  if(w) w.conflicto = {actual:(res.actual&&typeof res.actual==='object')?res.actual:null, campos:Array.isArray(res.campos)?res.campos:[]};
  try{ renderTickets(); renderDashboard(); renderActivos(); }catch(e){}
  showToast('⚠ Otra persona modificó '+o.codigo+' mientras lo editabas. Toca «Conflicto · Resolver» en la tarjeta.','error',5000);
}
function _r3Combinar(act, payload, base, campos){
  const mios = base ? _r3Diff(payload, base) : _r3Diff(payload, act); // sin base, lo disputado lo gana la persona
  const otros = (campos && campos.length) ? campos : (base ? _r3Diff(act, base) : []);
  const m = {...payload};
  Object.keys(act).forEach(k=>{
    if(k.charAt(0)==='_' || _R3_NO_CAMPO.includes(k)) return;
    if(!mios.includes(k)) m[k] = act[k];
  });
  m._version = act._version; delete m.actualizado;
  return {payload:m, mios, otros};
}
function _r3TxtValor(v){ return (v==null||v==='') ? '—' : (typeof v==='object' ? JSON.stringify(v) : String(v)); }
async function _r3TraerActual(h, codigo){
  if(h==='tickets') return await apiGetTicketDetailMob(codigo);
  const raw = await apiGet(h);
  return Array.isArray(raw) ? (raw.find(x=>x && x.codigo===codigo)||null) : null;
}
async function resolverConflictoMob(tipo, codigo, ev){
  if(ev) ev.stopPropagation();
  const w = _borradoresMob.get(tipo+':'+codigo); if(!w) return;
  const h = tipo==='tkt' ? 'tickets' : 'activos';
  if(!w.conflicto || !w.conflicto.actual){
    const act = await _r3TraerActual(h, codigo);
    if(!act){ showToast('No se pudo traer la versión actual del servidor. Intenta de nuevo.','error'); return; }
    w.conflicto = {actual:act, campos:(w.conflicto&&w.conflicto.campos)||[]};
  }
  const act = w.conflicto.actual, c = _r3Combinar(act, w.payload, w.base||w.prev, w.conflicto.campos);
  let ov = document.getElementById('cf-overlay'), sh = document.getElementById('cf-sheet');
  if(!ov){
    ov = document.createElement('div'); ov.id='cf-overlay'; ov.className='sheet-overlay'; ov.onclick = cerrarConflictoMob;
    sh = document.createElement('div'); sh.id='cf-sheet'; sh.className='bottom-sheet';
    document.body.appendChild(ov); document.body.appendChild(sh);
  }
  const campos = [...c.mios, ...c.otros.filter(k=>!c.mios.includes(k) && !_R3_NO_CAMPO.includes(k) && k.charAt(0)!=='_')];
  const filas = campos.map(k=>{
    const otra = c.otros.includes(k);
    return '<div class="cf-fila'+(otra?' cf-otra':'')+'" style="padding:8px 10px;border-radius:8px;margin-bottom:6px;font-size:13px;'+(otra?'background:#FEF08A':'background:#F3F4F6')+'">'
      +'<div style="font-weight:700">'+_escHtml(k)+(otra?' ⚠':'')+'</div>'
      +'<div>Versión actual: <b>'+_escHtml(_r3TxtValor(act[k]))+'</b></div>'
      +'<div>Tus cambios: '+(c.mios.includes(k)?'<b>'+_escHtml(_r3TxtValor(w.payload[k]))+'</b>':'<span style="color:#6B7280">(no lo cambiaste)</span>')+'</div></div>';
  }).join('');
  sh.innerHTML = '<div class="sheet-handle"></div><div class="sheet-header"><div class="sheet-title">⚠ Otra persona modificó este registro</div><div class="sheet-code">'+_escHtml(codigo)+'</div></div>'
    +'<div class="sheet-body"><p style="font-size:13px;margin:0 0 10px">Se muestra el registro actual del servidor y tus cambios encima. Lo marcado en amarillo lo cambió la otra persona.</p>'
    +(filas || '<div style="font-size:13px;color:#6B7280;margin-bottom:8px">Solo cambia el historial o las fotos, que se unen sin perder nada.</div>')
    +'<p style="font-size:11px;color:#6B7280;margin:6px 0 12px">El historial y las fotos de ambas personas se unen: no se pierde ningún evento.</p>'
    +'<button class="btn-primary" id="cf-guardar" data-act="r3ConflictoGuardar" data-arg="'+_escHtml(tipo)+'" data-arg2="'+_escHtml(codigo)+'">Guardar mis cambios sobre la versión nueva</button>'
    +'<button class="btn-secondary" id="cf-descartar" data-act="r3ConflictoDescartar" data-arg="'+_escHtml(tipo)+'" data-arg2="'+_escHtml(codigo)+'">Descartar mis cambios</button></div>';
  ov.classList.add('open'); sh.classList.add('open');
}
function cerrarConflictoMob(){
  const ov=document.getElementById('cf-overlay'), sh=document.getElementById('cf-sheet');
  if(ov) ov.classList.remove('open'); if(sh) sh.classList.remove('open');
}
function _r3ConflictoGuardarMob(tipo, codigo){
  const w = _borradoresMob.get(tipo+':'+codigo); if(!w || !w.conflicto || !w.conflicto.actual) return;
  const h = tipo==='tkt' ? 'tickets' : 'activos', lista = _r3Lista(h);
  const o = lista.find(x=>x.codigo===codigo); if(!o) return;
  const act = w.conflicto.actual, c = _r3Combinar(act, w.payload, w.base||w.prev, w.conflicto.campos);
  c.payload._opId = _generarOpId(); w.payload = c.payload; w.conflicto = null;
  const mem = _r3Norm(h, {...c.payload, historial:_r3UnirHist(act.historial, c.payload.historial)}, lista);
  Object.keys(mem).forEach(k=>{ if(k.charAt(0)==='_' && k!=='_version') return; o[k]=mem[k]; });
  delete o._conflicto; delete o._histLigero; delete o._histTotal; o._guardando = true;
  cerrarConflictoMob();
  renderTickets(); renderDashboard(); renderActivos();
  if(tipo==='tkt') _enviarTicketMob(codigo); else _enviarActivoMob(codigo);
}
function _r3ConflictoDescartarMob(tipo, codigo){
  const w = _borradoresMob.get(tipo+':'+codigo);
  const h = tipo==='tkt' ? 'tickets' : 'activos', lista = _r3Lista(h);
  _borradoresMob.delete(tipo+':'+codigo);
  const i = lista.findIndex(x=>x.codigo===codigo);
  const act = w && w.conflicto && w.conflicto.actual;
  if(i>=0){ if(act) lista[i] = _r3Norm(h, act, lista); else { delete lista[i]._conflicto; if(w&&w.prev) lista[i]=w.prev; } }
  cerrarConflictoMob(); saveCache(); renderTickets(); renderDashboard(); renderActivos(); updateBadge();
  showToast('Se descartaron tus cambios: queda la versión de la otra persona.','');
}
/* Datos que viajan al servidor: sin banderas internas de pantalla. */
function _payloadMob(o, extra){
  const p = {...o, ...(extra||{})};
  ['_histLigero','_histTotal','_guardando','_errGuardado','_conflicto','_temporal','_isTakeTicket','_respEsperado'].forEach(k=>{ if(!(extra&&k in extra)) delete p[k]; });
  return p;
}
/* Guardado optimista: borradores en memoria (sobreviven mientras la app esté abierta). */
const _borradoresMob = new Map();
function _spinnerBtnMob(btn, on, texto){
  if(!btn) return;
  if(on){
    btn.dataset.txtOrig = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = '<span style="display:inline-block;width:14px;height:14px;border:2px solid rgba(255,255,255,.45);border-top-color:#fff;border-radius:50%;vertical-align:-2px;margin-right:8px;animation:mobsaverot .8s linear infinite"></span>';
    btn.appendChild(document.createTextNode(texto||'Guardando…'));
    if(!document.getElementById('mobsaverot-css')){
      const st=document.createElement('style'); st.id='mobsaverot-css'; st.textContent='@keyframes mobsaverot{to{transform:rotate(360deg)}}'; document.head.appendChild(st);
    }
  }else{
    btn.disabled = false;
    if(btn.dataset.txtOrig!==undefined){ btn.textContent = btn.dataset.txtOrig; delete btn.dataset.txtOrig; }
  }
}
// Identificadores impredecibles (crypto en vez de Math.random): la respuesta de cada
// solicitud se consulta por este identificador, así que no debe poder adivinarse.
function _aleatorioHex(nBytes){
  try{ const a=new Uint8Array(nBytes); crypto.getRandomValues(a); return Array.from(a,b=>b.toString(16).padStart(2,'0')).join(''); }
  catch(e){ return Math.random().toString(36).slice(2,12)+Math.random().toString(36).slice(2,12); }
}
// ── POLÍTICA DE CONTRASEÑAS (misma regla que el servidor; el servidor es la autoridad) ──
// 10 a 128 caracteres; no solo números; al menos 5 caracteres distintos; no una palabra común
// (con o sin números al final); no contener el nombre de usuario. Devuelve '' si cumple.
const _PW_COMUNES=['password','passw0rd','contrasena','clave','claves','qwerty','qwertyuiop','asdfghjkl','abcdefgh','abcdefghij','admin','administrador','administrator','sagae','sagae2026','ryedesign','rye','escuela','colegio','tecnico','soporte','panama','bienvenido','bienvenida','welcome','letmein','iloveyou','secreto','usuario','cambiame','cambiar','temporal','temporalpass'];
function _pwNorm(t){ return String(t==null?'':t).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(); }
function politicaPasswordError(p, username){
  const MSG='La contraseña debe tener al menos 10 caracteres, no ser solo números, no ser una palabra común (como «password» o «sagae») ni contener el nombre de usuario.';
  p=String(p==null?'':p);
  if(p.length<10) return MSG;
  if(p.length>128) return 'La contraseña no puede pasar de 128 caracteres.';
  if(/^[0-9\s]+$/.test(p)) return MSG;
  if(new Set(p.split('')).size<5) return MSG;
  const n=_pwNorm(p).replace(/[^a-z0-9]/g,'');
  const raiz=n.replace(/[0-9]+$/,'').replace(/^[0-9]+/,'');
  if(_PW_COMUNES.indexOf(n)>=0||_PW_COMUNES.indexOf(raiz)>=0) return MSG;
  const u=_pwNorm(username).replace(/[^a-z0-9]/g,'');
  if(u.length>=4&&n.indexOf(u)>=0) return MSG;
  return '';
}
function _generarRequestId(){
  return 'r'+Date.now().toString(36)+_aleatorioHex(12);
}
function _generarOpId(){
  return 'op'+Date.now().toString(36)+_aleatorioHex(8);
}
// ═══════════════════════════════════════════════════════════════════
// R2 "datos válidos" (v12): validación en pantalla con los ESQUEMAS que publica el servidor
// (GET ?action=config -> esquemas). Es la MISMA tabla que aplica el servidor: aquí solo se
// adelanta el aviso. Si los esquemas no llegan (servidor viejo) no se bloquea nada y el servidor decide.
// ═══════════════════════════════════════════════════════════════════
let _ESQUEMAS = null;
// Reglas solo de pantalla (no las publica el servidor): se usan únicamente cuando los esquemas sí llegaron.
const _ESQ_LOCAL = {
  tickets:{
    presupuesto:{tipo:'numero',min:0,dec:2,msg:'El presupuesto no puede ser negativo.'},
    emailCompras:{tipo:'correo',msg:'Correo no válido.'},
    emailResp:{tipo:'correo',msg:'Correo no válido.'}
  },
  mantenimiento:{
    desc:{tipo:'texto',req:true,min:3,max:2000,msg:'Describe el mantenimiento (3 a 2000 caracteres).'},
    costo:{tipo:'numero',min:0,dec:2,msg:'El costo no puede ser negativo.'},
    fecha:{tipo:'fecha',fechaMin:'1990-01-01',fechaMaxDias:1,msg:'Fecha no válida (no puede ser futura).'}, // 1 día de margen por la hora UTC del navegador
    emailResp:{tipo:'correo',msg:'Correo no válido.'},
    emailCompras:{tipo:'correo',msg:'Correo no válido.'},
    presupuesto:{tipo:'numero',min:0,dec:2,msg:'El presupuesto no puede ser negativo.'}
  }
};
function _fvRecibirConfig(d){
  if(d && d.ok && d.esquemas && typeof d.esquemas==='object' && !Array.isArray(d.esquemas)) _ESQUEMAS = d.esquemas;
}
async function _fvCargarEsquemas(){
  if(_ESQUEMAS) return;
  try{ const r = await fetch(API+'?action=config&t='+Date.now(),{mode:'cors'}); _fvRecibirConfig(await r.json()); }catch(e){}
}
function _fvLista(h){
  try{
    switch(h){
      case 'activos': return activos||[];
      case 'tickets': return tickets||[];
      case 'mobiliario': return mobiliario||[];
      case 'licencias': return licencias||[];
      case 'personas': return personas||[];
      case 'espacios': return espacios||[];
      case 'departamentos': return departamentos||[];
      case 'usuarios': return usuarios||[];
    }
  }catch(e){}
  return [];
}
function _fvNorm(v){ if(v==null) return ''; const s=String(v).trim(); return s==='—' ? '' : s; }
function _fvNum(s){ s=String(s).trim().replace(/^\+/,''); if(!/^-?\d+([.,]\d+)?$/.test(s)) return NaN; return Number(s.replace(',','.')); }
function _fvIgual(a,b){
  a=_fvNorm(a); b=_fvNorm(b);
  if(a===b) return true;
  if(a!=='' && b!==''){ const x=_fvNum(a), y=_fvNum(b); if(!isNaN(x)&&!isNaN(y)) return x===y; }
  // un 0 guardado se muestra como casilla vacía: no cuenta como cambio
  if((a==='' && _fvNum(b)===0) || (b==='' && _fvNum(a)===0)) return true;
  return false;
}
// «S/N», «N/A», «—», «0»… equivalen a "sin serie": no cuentan para la unicidad
function _fvVacioEq(r, v){
  if(!r || !Array.isArray(r.vaciosEquivalentes)) return false;
  const n=s=>String(s==null?'':s).toUpperCase().replace(/\s+/g,'');
  return r.vaciosEquivalentes.some(x=>n(x)===n(v));
}
function _fvEsFecha(s){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if(!m) return false;
  const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));
  return d.getUTCFullYear()===+m[1] && d.getUTCMonth()===+m[2]-1 && d.getUTCDate()===+m[3];
}
function _fvHoyMas(n){
  const d=new Date(); d.setDate(d.getDate()+n);
  const p=x=>String(x).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
}
function _fvReglas(hoja){
  if(!_ESQUEMAS) return null;
  return Object.assign({}, _ESQ_LOCAL[hoja]||{}, _ESQUEMAS[hoja]||{});
}
// Devuelve el mensaje de error de UN campo, o '' si está bien.
function _fvCampo(hoja, campo, r, reg){
  const v=_fvNorm(reg[campo]);
  const msg=def=>r.msg||def;
  if(v==='') return r.req ? msg('Este campo es obligatorio.') : '';
  const t=r.tipo||'texto';
  if(t==='texto' || t==='codigoRef'){
    if(r.min!=null && v.length<r.min) return msg('Escribe al menos '+r.min+' caracteres.');
    if(r.max!=null && v.length>r.max) return msg('Máximo '+r.max+' caracteres.');
  }else if(t==='entero' || t==='numero'){
    const n=_fvNum(v);
    if(isNaN(n) || (t==='entero' && !Number.isInteger(n))) return msg(t==='entero'?'Escribe un número entero.':'Escribe un número válido.');
    if(r.min!=null && n<r.min) return msg('El valor mínimo es '+r.min+'.');
    if(r.max!=null && n>r.max) return msg('El valor máximo es '+r.max+'.');
    if(r.gt!=null && !(n>r.gt)) return msg('Debe ser mayor que '+r.gt+'.');
    if(r.dec!=null){ const dec=v.replace(',','.').split('.')[1]; if(dec && dec.length>r.dec) return msg('Máximo '+r.dec+' decimales.'); }
  }else if(t==='fecha'){
    if(!_fvEsFecha(v)) return msg('Fecha no válida (use AAAA-MM-DD).');
    if(r.fechaMin && v<r.fechaMin) return msg('La fecha no puede ser anterior a '+r.fechaMin+'.');
    if(r.fechaMaxDias!=null && v>_fvHoyMas(r.fechaMaxDias)) return msg('La fecha es demasiado lejana.');
    if(r.gteCampo){ const o=_fvNorm(reg[r.gteCampo]); if(_fvEsFecha(o) && v<o) return r.msgCruce||msg('No puede ser anterior a '+r.gteCampo+'.'); }
    if(r.lteCampo){ const o=_fvNorm(reg[r.lteCampo]); if(_fvEsFecha(o) && v>o) return r.msgCruce||msg('No puede ser posterior a '+r.lteCampo+'.'); }
  }else if(t==='correo'){
    if(!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(v) || v.length>(r.max||120)) return 'Correo no válido (sin acentos ni espacios).';
  }else if(t==='telefono'){
    if(v.length<7 || v.length>20 || !/^[0-9+\-() ]+$/.test(v)) return msg('Teléfono no válido (7 a 20 caracteres: números, + - ( ) y espacios).');
  }
  if(r.patron){ let ok=true; try{ ok=new RegExp(r.patron).test(v); }catch(e){} if(!ok) return msg('Formato no válido.'); }
  if(r.valores && Array.isArray(r.valores) && !r.valores.includes(v)) return msg('Valor no permitido.');
  if(r.unico && !_fvVacioEq(r, v)){
    const norm=s=>{ s=_fvNorm(s); return r.normal==='sinEspaciosMinusculas' ? s.replace(/\s+/g,'').toLowerCase() : s.toLowerCase(); };
    const mio = hoja==='usuarios' ? '' : _fvNorm(reg.codigo);
    const dup=_fvLista(hoja).find(x=>x && (x.estado!=='eliminado' || r.unicoConEliminados) && (hoja==='usuarios' || !mio || x.codigo!==mio) && norm(x[campo])===norm(v));
    if(dup) return hoja==='usuarios' ? ((r.msgUnico||'Ese usuario ya existe')+'.') : ('Ya existe en '+(dup.codigo||'otro registro')+'.');
  }
  if(r.ref){
    const L=_fvLista(r.ref);
    if(L.length && !L.some(x=>x && x.codigo===v)) return msg('No existe ('+v+').');
  }
  return '';
}
// validarConEsquema(hoja, registro, registroAnterior) -> { campo: mensaje }
// En edición (registroAnterior) solo se valida lo que cambia. Sin esquemas no bloquea nada.
function validarConEsquema(hoja, registro, registroAnterior){
  const reglas=_fvReglas(hoja); const errs={};
  if(!reglas || !registro) return errs;
  Object.keys(reglas).forEach(campo=>{
    if(!(campo in registro)) return;                       // el formulario no tiene ese campo
    if(registroAnterior && _fvIgual(registro[campo], registroAnterior[campo])) return;
    const m=_fvCampo(hoja, campo, reglas[campo], registro);
    if(m) errs[campo]=m;
  });
  return errs;
}

// ── Interfaz: mensaje debajo del campo + borde rojo ──
const _FV = {}, _FV_ID = {};
// cfg: {hoja, campos:{campo:idInput}, etiquetas:{campo:'Nombre'}, extras:[ids a guardar en el borrador],
//       ocultos:{campo:idContenedor}, leer?:()=>extra, anterior:()=>registro|null}
function fvRegistrar(clave, cfg){
  _FV[clave]=cfg;
  Object.keys(cfg.campos).forEach(c=>{ _FV_ID[cfg.campos[c]]={clave:clave, campo:c}; });
}
function fvLeer(clave){
  const cfg=_FV[clave], o={};
  Object.keys(cfg.campos).forEach(c=>{
    const el=document.getElementById(cfg.campos[c]); if(!el) return;
    const w=cfg.ocultos&&cfg.ocultos[c] ? document.getElementById(cfg.ocultos[c]) : null;
    if(w && w.style.display!=='block') return;              // campo de un bloque que no está a la vista
    o[c]=el.value;
  });
  if(cfg.fijos) Object.assign(o, cfg.fijos());
  return o;
}
function fvExtras(clave){
  const cfg=_FV[clave], o={};
  (cfg.extras||[]).forEach(id=>{ const el=document.getElementById(id); if(el) o[id]=el.value; });
  return o;
}
function fvBorrador(clave){ return {campos:fvLeer(clave), extras:fvExtras(clave)}; }
function fvLlenar(clave, bor){
  const cfg=_FV[clave]; if(!cfg || !bor) return;
  Object.keys(cfg.campos).forEach(c=>{
    if(!bor.campos || !(c in bor.campos)) return;
    const el=document.getElementById(cfg.campos[c]); if(el) el.value=bor.campos[c];
  });
  Object.keys(bor.extras||{}).forEach(id=>{ const el=document.getElementById(id); if(el) el.value=bor.extras[id]; });
}
function _fvMarcar(id, msg){
  const el=document.getElementById(id); if(!el) return;
  let m=document.getElementById('err-'+id);
  if(msg){
    if(!m){ m=document.createElement('div'); m.id='err-'+id; m.className='f-err'; m.setAttribute('role','alert'); el.insertAdjacentElement('afterend',m); }
    m.textContent='⚠ '+msg; m.classList.add('show'); el.classList.add('fv-bad'); el.setAttribute('aria-invalid','true');
  }else{
    if(m) m.classList.remove('show');
    el.classList.remove('fv-bad'); el.classList.remove('error'); el.removeAttribute('aria-invalid');
  }
}
function _fvErrores(clave){
  const cfg=_FV[clave];
  const e=validarConEsquema(cfg.hoja, fvLeer(clave), cfg.anterior?cfg.anterior():null);
  const f={}; Object.keys(e).forEach(c=>{ if(cfg.campos[c]) f[c]=e[c]; });
  return f;
}
// Valida un campo (al salir de él) y los que dependen de él (fechas relacionadas).
function fvCampo(clave, campo){
  const cfg=_FV[clave]; if(!cfg || !_ESQUEMAS) return;
  const errs=_fvErrores(clave), reglas=_fvReglas(cfg.hoja)||{};
  const afectados=[campo];
  Object.keys(reglas).forEach(c=>{ if(cfg.campos[c] && (reglas[c].gteCampo===campo || reglas[c].lteCampo===campo)) afectados.push(c); });
  afectados.forEach(c=>{
    const id=cfg.campos[c]; if(!id) return;
    const v=_fvNorm((fvLeer(clave))[c]);
    _fvMarcar(id, (c===campo || v!=='') ? (errs[c]||'') : '');
  });
}
// Valida todo el formulario. Devuelve true si se puede guardar.
function fvTodo(clave){
  const cfg=_FV[clave]; if(!cfg) return true;
  if(!_ESQUEMAS) return true;
  const errs=_fvErrores(clave), malos=[];
  Object.keys(cfg.campos).forEach(c=>{
    const m=errs[c]||''; _fvMarcar(cfg.campos[c], m);
    if(m) malos.push(c);
  });
  if(!malos.length) return true;
  const el=document.getElementById(cfg.campos[malos[0]]); if(el && el.focus) try{ el.focus(); }catch(e){}
  const et=malos.map(c=>(cfg.etiquetas&&cfg.etiquetas[c])||c);
  showToast('Falta o corrige: '+et.join(', ')+'. '+errs[malos[0]],'error');
  return false;
}
// Marca los campos que el servidor rechazó (respuesta VALIDACION).
function fvAplicarServidor(clave, campos){
  const cfg=_FV[clave]; if(!cfg || !campos) return false;
  let primero=null; const sueltos=[];
  Object.keys(campos).forEach(c=>{
    const id=cfg.campos[c];
    if(id){ _fvMarcar(id, String(campos[c]||'Valor no válido.')); if(!primero) primero=id; }
    else sueltos.push((cfg.etiquetas&&cfg.etiquetas[c]||c)+': '+campos[c]);
  });
  if(primero){ const el=document.getElementById(primero); if(el&&el.focus) try{ el.focus(); }catch(e){} }
  if(sueltos.length) showToast('El servidor rechazó: '+sueltos.join(' · '),'error');
  return !!primero || sueltos.length>0;
}
// Cuando la ventana sigue abierta (formularios sin guardado optimista): marca según la hoja.
function fvServidorPorHoja(hoja, campos){
  const k=Object.keys(_FV).find(x=>_FV[x].hoja===hoja && _FV[x].abierto && _FV[x].abierto());
  return k ? fvAplicarServidor(k, campos) : false;
}
function fvLimpiar(clave){
  const cfg=_FV[clave]; if(!cfg) return;
  Object.keys(cfg.campos).forEach(c=>_fvMarcar(cfg.campos[c],''));
}
// Texto legible de un VALIDACION del servidor (importaciones, mensajes)
function _fvTextoCampos(campos){
  return Object.keys(campos||{}).map(k=>k+': '+campos[k]).join('; ');
}

// Valor viejo fuera de la lista (p. ej. prioridad 'alta'): se ofrece «(anterior) alta» ya elegido; el validador lo acepta mientras no cambie
function fvPrepararSelects(clave){
  const cfg=_FV[clave]; if(!cfg || !cfg.anterior) return;
  const ant=cfg.anterior(); if(!ant) return;
  ['tipo','estado','prior','condicion'].forEach(c=>{
    const el=cfg.campos[c] && document.getElementById(cfg.campos[c]);
    if(!el || el.tagName!=='SELECT') return;
    [...el.options].filter(o=>o.dataset.ant).forEach(o=>o.remove());
    const v=_fvNorm(ant[c]);
    if(v==='' || [...el.options].some(o=>o.value===v)) return;
    const o=document.createElement('option'); o.value=v; o.textContent='(anterior) '+v; o.dataset.ant='1';
    el.appendChild(o); el.value=v;
  });
}
let _fvObsT=null;
new MutationObserver(()=>{
  clearTimeout(_fvObsT);
  _fvObsT=setTimeout(()=>{ try{ Object.keys(_FV).forEach(k=>{ if(_FV[k].abierto && _FV[k].abierto()) fvPrepararSelects(k); }); }catch(e){} },150);
}).observe(document.documentElement,{attributes:true,attributeFilter:['class'],subtree:true});

// ── Eventos delegados: al salir del campo, al escribir, números sin signo, serie en vivo ──
let _fvTimer = null;
document.addEventListener('focusout', ev=>{
  const x=_FV_ID[ev.target && ev.target.id]; if(x && ev.target.offsetParent!==null) fvCampo(x.clave, x.campo); // solo si el campo está a la vista
});
document.addEventListener('change', ev=>{
  const x=_FV_ID[ev.target && ev.target.id]; if(x && ev.target.offsetParent!==null) fvCampo(x.clave, x.campo);
});
document.addEventListener('input', ev=>{
  const el=ev.target; if(!el || !el.id) return;
  if(el.dataset && el.dataset.nn!==undefined && typeof el.value==='string' && el.value.charAt(0)==='-') el.value=el.value.replace(/-/g,'');
  const x=_FV_ID[el.id]; if(!x) return;
  const cfg=_FV[x.clave]; const r=(_fvReglas(cfg.hoja)||{})[x.campo];
  if(r && r.unico){                                       // serie/usuario repetido: aviso en vivo con 400 ms de espera
    clearTimeout(_fvTimer);
    _fvTimer=setTimeout(()=>fvCampo(x.clave,x.campo),400);
  }else if(el.classList.contains('fv-bad')){              // ya tenía error: se quita en cuanto queda bien
    fvCampo(x.clave,x.campo);
  }
});
document.addEventListener('keydown', ev=>{
  const el=ev.target;
  if(!el || !el.dataset || el.dataset.nn===undefined) return;
  if(ev.key==='-'||ev.key==='+'||ev.key==='e'||ev.key==='E') ev.preventDefault();
  if(el.dataset.int!==undefined && (ev.key==='.'||ev.key===',')) ev.preventDefault();
});

// Formularios del móvil registrados (campo del esquema -> id del campo en pantalla)
fvRegistrar('mticket',{hoja:'tickets',
  campos:{titulo:'mt-titulo',activoId:'mt-activo',resp:'mt-resp',tipo:'mt-tipo',prior:'mt-prior',estado:'mt-estado',avance:'mt-avance',dead:'mt-dead',desc:'mt-desc',presupuesto:'mt-piezas-presupuesto',emailCompras:'mt-piezas-email',emailResp:'mt-recep-email'},
  etiquetas:{titulo:'título',activoId:'activo',resp:'responsable',tipo:'tipo',prior:'prioridad',estado:'estado',avance:'avance',dead:'fecha límite',desc:'descripción',presupuesto:'presupuesto',emailCompras:'correo de compras',emailResp:'correo de quien entrega'},
  ocultos:{presupuesto:'mt-piezas-form',emailCompras:'mt-piezas-form',emailResp:'mt-recep-datos'},
  extras:['mt-motivo','mt-reap-motivo','mt-piezas-desc','mt-piezas-urgencia'],
  fijos:()=>({codigo:document.getElementById('mt-id').value}),
  anterior:()=>{ const id=document.getElementById('mt-id').value; return id ? (tickets.find(x=>x.codigo===id)||null) : null; },
  abierto:()=>document.getElementById('modal-ticket').classList.contains('open')});
fvRegistrar('mmant',{hoja:'mantenimiento',
  campos:{desc:'mm-desc',costo:'mm-costo',fecha:'mm-fecha',emailResp:'mm-email-resp',emailCompras:'mm-piezas-email',presupuesto:'mm-piezas-presupuesto'},
  etiquetas:{desc:'descripción',costo:'costo',fecha:'fecha',emailResp:'correo del responsable',emailCompras:'correo de compras',presupuesto:'presupuesto'},
  ocultos:{emailCompras:'mob-piezas-form',presupuesto:'mob-piezas-form'},
  abierto:()=>document.getElementById('modal-mant').classList.contains('open')});
fvRegistrar('mactivo',{hoja:'activos', extras:['mob-ea-motivo-estado'],
  campos:{nombre:'mob-ea-nombre',tipo:'mob-ea-tipo',estado:'mob-ea-estado',marca:'mob-ea-marca',modelo:'mob-ea-modelo',serial:'mob-ea-serial',ubicacion:'mob-ea-ubicacion',depto:'mob-ea-depto',valor:'mob-ea-valor',obs:'mob-ea-obs'},
  etiquetas:{nombre:'nombre',tipo:'tipo',estado:'estado',marca:'marca',modelo:'modelo',serial:'serie',ubicacion:'ubicación',depto:'departamento',valor:'valor',obs:'observaciones'},
  fijos:()=>({codigo:(document.getElementById('mob-modal-activo')||{})._editCodigo||''}),
  anterior:()=>{ const c=(document.getElementById('mob-modal-activo')||{})._editCodigo; return c ? (activos.find(x=>x.codigo===c)||null) : null; },
  abierto:()=>document.getElementById('mob-modal-activo').classList.contains('open')});

/* ═══════════════ R4b (sw v4.8) · G6 borrador · G7 confirmar/deshacer · G8 mensajes · G9 fechas ═══════════════ */

/* ── G9: fechas y horas siempre en hora de Panamá ──
   Texto 'aaaa-mm-dd hh:mm:ss' (lo que escribe el servidor) YA está en hora de Panamá: no se desplaza.
   Fechas ISO con zona (…Z o +hh:mm) se convierten a America/Panama. Otros formatos (p. ej. los de ts()) se muestran tal cual. */
const _FPA_FMT = (typeof Intl!=='undefined') ? new Intl.DateTimeFormat('es-PA',{timeZone:'America/Panama',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}) : null;
function _fpaPartes(f, d){
  try{
    const p={}; f.formatToParts(d).forEach(x=>{ p[x.type]=x.value; });
    return p;
  }catch(e){ return null; }
}
function fmtFechaPa(valor, conHora){
  if(valor===null || valor===undefined) return '';
  const s=String(valor).trim();
  if(!s) return '';
  try{
    let m=/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(s);
    if(m){ // sin zona: ya es hora de Panamá
      const f=m[3]+'/'+m[2]+'/'+m[1];
      return (conHora && m[4]!==undefined) ? f+' '+m[4]+':'+m[5] : f;
    }
    if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(s)){ // con zona: se convierte
      const d=new Date(s); if(isNaN(d.getTime()) || !_FPA_FMT) return s;
      const p=_fpaPartes(_FPA_FMT,d); if(!p) return s;
      const hh=(p.hour==='24')?'00':p.hour;
      const f=p.day+'/'+p.month+'/'+p.year;
      return conHora ? f+' '+hh+':'+p.minute : f;
    }
  }catch(e){}
  return s;
}

/* ── G8: texto de un error del servidor (una sola tabla: _MSG_ERR_SERVIDOR) ── */
function _g8Conteos(res){
  let c=(res && (res.dependencias||res.conteos))||res||{}; if(c && c.conteos && typeof c.conteos==='object') c=c.conteos; const t=[];
  [['activos','activo(s)'],['mobiliario','mueble(s)'],['tickets','ticket(s)'],['licencias','licencia(s)'],['personas','persona(s)'],['espacios','espacio(s)'],['usuarios','usuario(s)'],['departamentos','departamento(s)']].forEach(p=>{
    const n=Number(c[p[0]]); if(isFinite(n) && n>0) t.push(n+' '+p[1]);
  });
  return t.join(', ');
}
function _textoErr(res, porDefecto){
  const gen=porDefecto||'No se pudo completar la acción. Intenta de nuevo.';
  try{
    if(!res || typeof res!=='object') return porDefecto||'No hubo respuesta del servidor. Revisa tu conexión e intenta de nuevo.';
    const c=String(res.error||'');
    if(c==='VALIDACION' && res.campos && typeof res.campos==='object' && Object.keys(res.campos).length && typeof _fvTextoCampos==='function') return _fvTextoCampos(res.campos);
    if(c==='TIMEOUT') return 'sin confirmar por tiempo agotado: revise la lista ANTES de repetir (pudo guardarse)';
    if(c && Object.prototype.hasOwnProperty.call(_MSG_ERR_SERVIDOR,c)){
      let t=_MSG_ERR_SERVIDOR[c];
      if(c==='STOCK_INSUFICIENTE' && res.disponible!==undefined && isFinite(Number(res.disponible))) t+=' Disponible: '+Number(res.disponible)+'.';
      if(c==='DEPENDENCIAS' || c==='EN_USO'){ const k=_g8Conteos(res); if(k) t+=' Lo usan: '+k+'.'; }
      return t;
    }
    if(c) return 'No se pudo completar la acción. Intenta de nuevo; si se repite, avisa al administrador (código '+c.replace(/[^A-Za-z0-9_]/g,'').slice(0,40)+').';
    return res.message ? String(res.message) : gen;
  }catch(e){ return gen; }
}

/* ── G6: borrador automático del formulario (sessionStorage; nunca contraseñas, 2FA, fotos ni base64) ──
   Clave: sagae_borrador_<formulario>_<codigo|nuevo>. Dura mientras la pestaña esté abierta y 24 h como máximo.
   Se borra al guardar, al descartar, al cerrar o expirar la sesión y en _limpiarLecturas(). */
const _G6_PREF='sagae_borrador_', _G6_TTL=24*3600*1000;
const _G6_MODAL={mticket:'modal-ticket',mactivo:'mob-modal-activo'};
const _g6Cod={}, _g6Tm={}, _g6Ids_={};
let _g6Aplicando=false;
function _g6Sub(f,cod){ return f+'_'+(cod||'nuevo'); }
function _g6Leer(f,cod){ try{ return sessionStorage.getItem(_G6_PREF+_g6Sub(f,cod)); }catch(e){ return null; } }
function _g6Poner(f,cod,v){ try{ sessionStorage.setItem(_G6_PREF+_g6Sub(f,cod), v); }catch(e){} }
function _g6Quitar(f,cod){ try{ sessionStorage.removeItem(_G6_PREF+_g6Sub(f,cod)); }catch(e){} }
function _g6Ids(f){
  if(_g6Ids_[f]) return _g6Ids_[f];
  const cfg=_FV[f], s=new Set();
  if(cfg){ Object.keys(cfg.campos).forEach(c=>s.add(cfg.campos[c])); (cfg.extras||[]).forEach(i=>s.add(i)); }
  return (_g6Ids_[f]=s);
}
function _g6Diferir(f){ try{ clearTimeout(_g6Tm[f]); _g6Tm[f]=0; }catch(e){} return _g6Cod[f]; } // R4b (G6): al encolar solo se detiene el autoguardado; el borrador se borra cuando el servidor confirma (_g6Confirmado)
function _g6Confirmado(w){ try{ if(w && w.fvClave) _g6Quitar(w.fvClave,w.g6c); }catch(e){} }
function _g6Borrar(f){ // al guardar: borra el borrador del formulario que estaba abierto
  try{ clearTimeout(_g6Tm[f]); _g6Tm[f]=0; }catch(e){}
  _g6Quitar(f,_g6Cod[f]);
}
function _g6LimpiarTodo(conservarUsuario){ // cerrar/expirar sesión y _limpiarLecturas(); al iniciar se conserva el del mismo usuario
  try{
    Object.keys(_g6Tm).forEach(f=>{ clearTimeout(_g6Tm[f]); _g6Tm[f]=0; });
    const subs=[]; for(let i=0;i<sessionStorage.length;i++){ const k=sessionStorage.key(i); if(k && k.indexOf(_G6_PREF)===0) subs.push(k.slice(_G6_PREF.length)); }
    subs.forEach(sub=>{
      if(conservarUsuario){ try{ const d=JSON.parse(sessionStorage.getItem(_G6_PREF+sub)); if(d && d.u===conservarUsuario && (Date.now()-d.t)<_G6_TTL) return; }catch(e){} }
      sessionStorage.removeItem(_G6_PREF+sub);
    });
  }catch(e){}
}
function _g6Guardar(f){
  try{
    const cfg=_FV[f]; if(!cfg || !cfg.abierto || !cfg.abierto()) return;
    const b=fvBorrador(f), limpio={campos:{},extras:{}};
    ['campos','extras'].forEach(k=>{
      Object.keys(b[k]||{}).forEach(c=>{
        const v=b[k][c];
        if(typeof v!=='string' || /pass|totp|2fa|clave|token/i.test(c)) return;
        if(/^\s*data:/i.test(v) || v.length>3000) return; // nunca base64 ni textos enormes
        limpio[k][c]=v;
      });
    });
    _g6Poner(f,_g6Cod[f], JSON.stringify({t:Date.now(), u:(typeof session!=='undefined'&&session&&session.username)||'', b:limpio}));
  }catch(e){}
}
function _g6Programar(f){ clearTimeout(_g6Tm[f]); _g6Tm[f]=setTimeout(()=>{ _g6Tm[f]=0; _g6Guardar(f); },1000); }
function _g6Evento(ev){
  try{
    if(_g6Aplicando) return;
    const id=ev.target && ev.target.id; if(!id) return;
    Object.keys(_G6_MODAL).forEach(f=>{ const cfg=_FV[f]; if(cfg && cfg.abierto && cfg.abierto() && _g6Ids(f).has(id)) _g6Programar(f); });
  }catch(e){}
}
document.addEventListener('input',_g6Evento,true);
document.addEventListener('change',_g6Evento,true);
window.addEventListener('pagehide',()=>{ try{ Object.keys(_g6Tm).forEach(f=>{ if(_g6Tm[f]){ clearTimeout(_g6Tm[f]); _g6Tm[f]=0; _g6Guardar(f); } }); }catch(e){} });
function _g6Hace(ms){
  const m=Math.floor(ms/60000);
  if(m<1) return 'menos de 1 min';
  if(m<60) return m+' min';
  const h=Math.floor(m/60); return h+' h';
}
function _g6QuitarBarra(f){ const b=document.getElementById('g6-barra-'+f); if(b) b.remove(); }
function _g6Recuperar(f, d){
  _g6Aplicando=true;
  try{
    fvLlenar(f, d.b);
    const cfg=_FV[f];
    const ids=_g6Ids(f);
    ids.forEach(id=>{ const el=document.getElementById(id); if(el){ try{ el.dispatchEvent(new Event('change',{bubbles:true})); }catch(e){} } });
    fvLlenar(f, d.b); // segunda pasada: las listas dependientes (departamento → espacio) ya tienen sus opciones
  }catch(e){}
  _g6Aplicando=false;
  _g6QuitarBarra(f);
}
function _g6Descartar(f){
  _g6Quitar(f,_g6Cod[f]);
  _g6QuitarBarra(f);
}
function _g6AlAbrir(f){
  try{
    _g6QuitarBarra(f);
    const m=document.getElementById(_G6_MODAL[f]); if(!m || !m.classList.contains('open')) return;
    let cod=''; try{ cod=String((fvLeer(f)||{}).codigo||''); }catch(e){}
    _g6Cod[f]=cod;
    const raw=_g6Leer(f,cod); if(!raw) return;
    let d=null; try{ d=JSON.parse(raw); }catch(e){}
    if(!d || !d.b || !d.t || (Date.now()-d.t)>=_G6_TTL || (d.u && typeof session!=='undefined' && session && d.u!==session.username)){ _g6Quitar(f,cod); return; }
    const bar=document.createElement('div');
    bar.id='g6-barra-'+f; bar.setAttribute('role','status');
    bar.style.cssText='background:#FFF8E6;border:1px solid #F0D58A;border-radius:6px;padding:8px 10px;margin:0 0 10px;font-size:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;color:#5C4400';
    const tx=document.createElement('span'); tx.style.flex='1 1 auto';
    tx.textContent='Hay un borrador de hace '+_g6Hace(Date.now()-d.t)+'.';
    const bR=document.createElement('button'); bR.type='button'; bR.id='g6-recuperar-'+f; bR.textContent='Recuperar';
    const bD=document.createElement('button'); bD.type='button'; bD.id='g6-descartar-'+f; bD.textContent='Descartar';
    [bR,bD].forEach(b=>{ b.style.cssText='border:1px solid #B58900;background:#fff;color:#5C4400;border-radius:5px;padding:5px 10px;font-size:12px;font-weight:600;cursor:pointer'; });
    bR.onclick=()=>_g6Recuperar(f,d); bD.onclick=()=>_g6Descartar(f);
    bar.appendChild(tx); bar.appendChild(bR); bar.appendChild(bD);
    const cuerpo=m.querySelector('.modal-body');
    if(cuerpo) cuerpo.insertBefore(bar, cuerpo.firstChild);
    else{ const mod=m.querySelector('.modal'), tit=m.querySelector('.modal-title'); if(mod) mod.insertBefore(bar, tit?tit.nextSibling:mod.firstChild); }
  }catch(e){}
}
(function _g6Observador(){
  const abiertos={};
  const rev=(el)=>{
    if(!el || !el.id) return;
    Object.keys(_G6_MODAL).forEach(f=>{
      if(_G6_MODAL[f]!==el.id) return;
      const ab=el.classList.contains('open');
      if(ab && !abiertos[f]){ abiertos[f]=true; setTimeout(()=>_g6AlAbrir(f),60); }
      else if(!ab && abiertos[f]){ abiertos[f]=false; clearTimeout(_g6Tm[f]); _g6Tm[f]=0; _g6QuitarBarra(f); }
    });
  };
  try{
    new MutationObserver(ms=>{ ms.forEach(m=>rev(m.target)); }).observe(document.body,{attributes:true,attributeFilter:['class'],subtree:true});
  }catch(e){}
})();

/* ── G7: confirmar escribiendo el código y «Deshacer» durante 10 s ── */
const _G7_MS=10000;
function _g7PedirCodigo(o){
  return new Promise(resolve=>{
    const prev=document.activeElement;
    const ov=document.createElement('div'); ov.id='g7-ov';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px';
    const box=document.createElement('div'); box.setAttribute('role','dialog'); box.setAttribute('aria-modal','true');
    box.style.cssText='background:#fff;color:#1a1a1a;border-radius:10px;max-width:420px;width:100%;padding:18px;box-shadow:0 10px 40px rgba(0,0,0,.4);font-size:14px;line-height:1.5';
    const h=document.createElement('div'); h.style.cssText='font-weight:700;font-size:16px;margin-bottom:8px'; h.textContent=o.titulo||'Confirmar acción';
    const p=document.createElement('div'); p.style.marginBottom='10px'; p.textContent=o.texto||'';
    const cod=document.createElement('div'); cod.id='g7-codigo-ref'; cod.style.cssText='font-family:monospace;font-weight:700;font-size:16px;margin:6px 0;color:#991B1B'; cod.textContent=_g7Ref(o);
    const lb=document.createElement('label'); lb.style.cssText='display:block;font-size:12px;margin-bottom:4px'; lb.setAttribute('for','g7-codigo'); lb.textContent='Para confirmar, escribe el código exacto:';
    const inp=document.createElement('input'); inp.id='g7-codigo'; inp.type='text'; inp.autocomplete='off'; inp.setAttribute('autocapitalize','characters'); inp.spellcheck=false;
    inp.style.cssText='width:100%;box-sizing:border-box;padding:9px;border:1px solid #bbb;border-radius:6px;font-size:15px;font-family:monospace';
    const ac=document.createElement('div'); ac.style.cssText='display:flex;gap:8px;justify-content:flex-end;margin-top:14px';
    const bC=document.createElement('button'); bC.type='button'; bC.id='g7-cancelar'; bC.textContent='Cancelar';
    const bK=document.createElement('button'); bK.type='button'; bK.id='g7-confirmar'; bK.textContent=o.boton||'Confirmar'; bK.disabled=true;
    bC.style.cssText='padding:9px 14px;border:1px solid #bbb;background:#fff;border-radius:6px;font-size:14px;cursor:pointer';
    bK.style.cssText='padding:9px 14px;border:0;background:#991B1B;color:#fff;border-radius:6px;font-size:14px;font-weight:600;cursor:pointer';
    const igual=()=>inp.value.trim().toUpperCase()===_g7Ref(o).toUpperCase();
    const fin=(v)=>{ document.removeEventListener('keydown',tecla,true); ov.remove(); try{ if(prev&&prev.focus) prev.focus(); }catch(e){} resolve(v); };
    const tecla=(e)=>{ if(e.key==='Escape'){ e.stopPropagation(); e.preventDefault(); fin(false); } };
    inp.addEventListener('input',()=>{ const ok=igual(); bK.disabled=!ok; bK.style.opacity=ok?'1':'.5'; });
    inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); if(igual()) fin(true); } });
    bK.style.opacity='.5';
    bC.onclick=()=>fin(false); bK.onclick=()=>{ if(igual()) fin(true); };
    document.addEventListener('keydown',tecla,true);
    ov.addEventListener('click',e=>{ if(e.target===ov) fin(false); });
    [h,p,cod,lb,inp].forEach(x=>box.appendChild(x)); ac.appendChild(bC); ac.appendChild(bK); box.appendChild(ac);
    ov.appendChild(box); document.body.appendChild(ov);
    try{ inp.focus(); }catch(e){}
  });
}
const _g7Pend=new Map(); let _g7Seq=0;
function _g7Cont(){
  let c=document.getElementById('g7-cont');
  if(!c){ c=document.createElement('div'); c.id='g7-cont'; c.setAttribute('aria-live','polite');
    c.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:76px;z-index:99999;display:flex;flex-direction:column;gap:6px;align-items:center;max-width:94vw';
    document.body.appendChild(c); }
  return c;
}
/* o: {rotulo:'Eliminado ACT-0123', revertir():void, enviar():Promise<void> (lanza Error si falla), keepalive():void, alOk():void}
   El cambio local YA está aplicado; el envío al servidor se hace a los 10 s si nadie pulsa Deshacer. */
function _g7Diferir(o){
  const id=++_g7Seq;
  const fila=document.createElement('div'); fila.className='g7-fila';
  fila.style.cssText='background:#1B3A6B;color:#fff;border-radius:8px;padding:9px 12px;font-size:13px;display:flex;gap:12px;align-items:center;box-shadow:0 4px 20px rgba(0,0,0,.3)';
  const tx=document.createElement('span'); tx.textContent=o.rotulo+' · ';
  const bt=document.createElement('button'); bt.type='button'; bt.className='g7-deshacer'; bt.textContent='Deshacer (10 s)';
  bt.style.cssText='background:#fff;color:#1B3A6B;border:0;border-radius:5px;padding:5px 10px;font-weight:700;cursor:pointer;font-size:13px';
  fila.appendChild(tx); fila.appendChild(bt); _g7Cont().appendChild(fila);
  const it={id,o,fila,tm:0,iv:0,t0:Date.now()};
  it.iv=setInterval(()=>{ const s=Math.max(0,Math.ceil((_G7_MS-(Date.now()-it.t0))/1000)); bt.textContent='Deshacer ('+s+' s)'; },500);
  bt.onclick=()=>{ if(!_g7Pend.has(id)) return; clearTimeout(it.tm); clearInterval(it.iv); _g7Pend.delete(id); fila.remove(); try{ o.revertir(); }catch(e){} showToast('Se deshizo: '+o.rotulo,''); };
  it.tm=setTimeout(()=>_g7Enviar(it),_G7_MS);
  _g7Pend.set(id,it);
  return it;
}
async function _g7Enviar(it){
  if(!_g7Pend.has(it.id)) return;
  _g7Pend.delete(it.id); clearTimeout(it.tm); clearInterval(it.iv); it.fila.remove();
  try{ await it.o.enviar(); try{ if(it.o.alOk) it.o.alOk(); }catch(e){} }
  catch(e){ try{ it.o.revertir(); }catch(e2){} showToast('⚠ No se pudo completar: '+it.o.rotulo+'. '+((e&&e.message)||'Intenta de nuevo.')+' El registro volvió a la lista.','error'); }
}
// Cerrar o recargar la página (pagehide) o cerrar sesión: se envía YA lo que esté en espera (fetch con keepalive)
function _g7Vaciar(){
  try{
    _g7Pend.forEach(it=>{ clearTimeout(it.tm); clearInterval(it.iv); try{ it.fila.remove(); }catch(e){} try{ it.o.keepalive(); }catch(e){} });
    _g7Pend.clear();
  }catch(e){}
}
async function _g7EnviarYa(){ const its=[..._g7Pend.values()]; for(const it of its) await _g7Enviar(it); } // cerrar sesión: se espera la respuesta de lo que esté en espera
function _g7Soltar(){ // sesión vencida: no hay con qué enviar. Lo que estaba en espera NO se pierde en silencio: vuelve a mostrarse y se avisa
  try{
    const perdidas=[];
    _g7Pend.forEach(it=>{ clearTimeout(it.tm); clearInterval(it.iv); try{ it.fila.remove(); }catch(e){} try{ it.o.revertir(); }catch(e){} perdidas.push(String(it.o.rotulo||'').replace(/^Eliminado\s+/,'')||'un registro'); });
    _g7Pend.clear();
    if(perdidas.length) showToast('⚠ La eliminación de '+perdidas.join(', ')+' no se envió porque la sesión venció; vuelve a eliminarla al entrar.','error');
  }catch(e){}
}
function _g7Ref(o){ const c=(o&&o.codigo!=null)?String(o.codigo).trim():''; return c||String((o&&o.nombre)||'').trim()||'ELIMINAR'; } // lo que se escribe para confirmar: el código; sin código, el nombre (nunca «undefined»)
/* ═══════════════ R4b fase 2 (sw v4.8) · F4 movimientos de mobiliario · F7 cascada ═══════════════ */
function _movRefrescar(codigo){ // F4 móvil: vuelve a dibujar la ficha abierta
  try{ if(mobiliarioDetalle && mobiliarioDetalle.codigo===codigo && document.getElementById('ticket-sheet').classList.contains('open')) openMobiliarioDetalle(codigo); }catch(e){}
}
function _cantMob(v){ const n=parseInt(v); return isNaN(n)?1:n; } // el saldo 0 es válido: no se convierte en 1
function _movTipoTxt(t){ return {inicial:'Inicial',entrada:'Entrada',salida:'Salida',ajuste:'Ajuste'}[t]||String(t||''); }
async function apiGetMovimientos(codigo){
  try{
    const x=await _lectJson(c=>API+'?action=movimientos&codigo='+encodeURIComponent(codigo)+c+'&t='+Date.now(),{mode:'cors',signal:AbortSignal.timeout(20000)});
    if(x.ok && x.d && x.d.ok) return {ok:true, movimientos:Array.isArray(x.d.movimientos)?x.d.movimientos:[], total:x.d.total};
    return {ok:false, error:(x.d&&x.d.error)||'NETWORK', message:x.d&&x.d.message};
  }catch(e){ return {ok:false, error:'NETWORK'}; }
}
// Dibuja la lista «Movimientos» (más nuevo primero) dentro del elemento con ese id
async function _movCargarLista(codigo, elId){
  const el=document.getElementById(elId); if(!el) return;
  el.textContent='Cargando movimientos…';
  const r=await apiGetMovimientos(codigo);
  const el2=document.getElementById(elId); if(!el2) return; // la pantalla cambió
  el2.textContent='';
  if(!r.ok){ el2.textContent='No se pudieron cargar los movimientos. '+_textoErr(r,'Intenta de nuevo.'); return; }
  if(!r.movimientos.length){ el2.textContent='Sin movimientos registrados todavía (el primero crea el saldo inicial).'; return; }
  r.movimientos.forEach(m=>{
    const fila=document.createElement('div'); fila.className='mov-fila';
    fila.style.cssText='border-bottom:1px solid #e5e5e5;padding:6px 0;font-size:12px;line-height:1.45';
    const d=Number(m.delta), signo=isFinite(d)?(d>0?'+'+d:String(d)):'';
    const a=document.createElement('div'); const b=document.createElement('strong'); b.textContent=_movTipoTxt(m.tipo);
    a.appendChild(b); a.appendChild(document.createTextNode(' '+signo+' → saldo '+m.saldo));
    const c=document.createElement('div'); c.style.cssText='color:#555';
    c.textContent=String(m.motivo||'')+' · '+String(m.usuario||'—')+' · '+fmtFechaPa(m.fecha,true);
    fila.appendChild(a); fila.appendChild(c); el2.appendChild(fila);
  });
}
// Ventana «Registrar movimiento»: tipo, cantidad (o conteo físico), motivo, saldo resultante a la vista
function abrirMovimientoMob(codigo){
  const m=mobiliario.find(x=>x.codigo===codigo);
  if(!m){ showToast('No se encontró el elemento.','error'); return; }
  if(!session || !['admin','tecnico','inventario'].includes(session.rol)){ showToast('Tu rol no puede registrar movimientos de mobiliario.','error'); return; }
  if(m.estado==='eliminado'){ showToast('Este elemento está eliminado: no admite movimientos.','error'); return; }
  if(m._estadoGuardado){ showToast('Este elemento tiene un guardado pendiente. Espera la confirmación.',''); return; }
  const saldo=_cantMob(m.cantidad);
  const ov=document.createElement('div'); ov.id='mov-ov';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px';
  const box=document.createElement('div'); box.setAttribute('role','dialog'); box.setAttribute('aria-modal','true');
  box.style.cssText='background:#fff;color:#1a1a1a;border-radius:10px;max-width:440px;width:100%;padding:18px;box-shadow:0 10px 40px rgba(0,0,0,.4);font-size:14px;line-height:1.5;max-height:92vh;overflow:auto';
  const mk=(t,css,txt)=>{ const e=document.createElement(t); if(css) e.style.cssText=css; if(txt!==undefined) e.textContent=txt; return e; };
  const inp='width:100%;box-sizing:border-box;padding:9px;border:1px solid #bbb;border-radius:6px;font-size:15px;margin-bottom:10px';
  const h=mk('div','font-weight:700;font-size:16px;margin-bottom:4px','Registrar movimiento · '+codigo);
  const sub=mk('div','font-size:12px;color:#555;margin-bottom:10px',String(m.nombre||''));
  const l1=mk('label','display:block;font-size:12px;margin-bottom:3px','Tipo'); l1.setAttribute('for','mov-tipo');
  const tipo=mk('select',inp); tipo.id='mov-tipo';
  [['entrada','Entrada (llegan unidades)'],['salida','Salida (se retiran unidades)'],['ajuste','Ajuste (conteo físico)']].forEach(p=>{ const o=document.createElement('option'); o.value=p[0]; o.textContent=p[1]; tipo.appendChild(o); });
  const l2=mk('label','display:block;font-size:12px;margin-bottom:3px','Cantidad'); l2.setAttribute('for','mov-cantidad'); l2.id='mov-lbl-cant';
  const cant=mk('input',inp); cant.id='mov-cantidad'; cant.type='number'; cant.min='0'; cant.step='1'; cant.setAttribute('inputmode','numeric');
  const l3=mk('label','display:block;font-size:12px;margin-bottom:3px','Motivo (obligatorio)'); l3.setAttribute('for','mov-motivo');
  const mot=mk('input',inp); mot.id='mov-motivo'; mot.type='text'; mot.maxLength=300; mot.autocomplete='off'; mot.placeholder='Ej: compra de 10 sillas, daño, conteo del inventario';
  const info=mk('div','background:#F0F4FB;border-radius:6px;padding:8px 10px;font-size:13px;margin-bottom:6px'); info.id='mov-saldo';
  const err=mk('div','color:#991B1B;font-size:12px;min-height:18px;margin-bottom:6px'); err.id='mov-err'; err.setAttribute('role','alert');
  const ac=mk('div','display:flex;gap:8px;justify-content:flex-end;margin-top:8px');
  const bC=mk('button','padding:9px 14px;border:1px solid #bbb;background:#fff;border-radius:6px;font-size:14px;cursor:pointer','Cancelar'); bC.type='button'; bC.id='mov-cancelar';
  const bK=mk('button','padding:9px 14px;border:0;background:#1B3A6B;color:#fff;border-radius:6px;font-size:14px;font-weight:600;cursor:pointer','Registrar'); bK.type='button'; bK.id='mov-confirmar';
  const calc=()=>{
    const t=tipo.value, raw=cant.value.trim(), n=raw===''?NaN:Number(raw), mt=mot.value.trim();
    l2.textContent = t==='ajuste' ? 'Conteo físico (unidades que hay realmente)' : 'Cantidad';
    let res=NaN, e='';
    if(raw===''||!Number.isInteger(n)||n<0) e='Escribe un número entero.';
    else if(t!=='ajuste' && (n<1||n>500)) e='Entre 1 y 500 unidades por movimiento.';
    else if(t==='ajuste' && n>100000) e='El conteo máximo es 100000.';
    else{
      res = t==='entrada' ? saldo+n : t==='salida' ? saldo-n : n;
      if(res<0) e='No hay unidades suficientes: el saldo actual es '+saldo+'.';
      else if(res>100000) e='El saldo máximo es 100000.';
      else if(t==='ajuste' && n===saldo) e='El conteo es igual al saldo actual: no hay nada que ajustar.';
    }
    if(!e && (mt.length<3||mt.length>300)) e='Escribe el motivo (de 3 a 300 caracteres).';
    info.textContent='Saldo actual: '+saldo+'  →  saldo resultante: '+(isNaN(res)?'—':res);
    info.style.color=(!isNaN(res)&&res<0)?'#991B1B':'#1a1a1a';
    err.textContent=e; bK.disabled=!!e; bK.style.opacity=e?'.5':'1';
    return {t,n,mt,res,e};
  };
  const fin=()=>{ document.removeEventListener('keydown',tecla,true); ov.remove(); };
  const tecla=ev=>{ if(ev.key==='Escape'){ ev.stopPropagation(); ev.preventDefault(); fin(); } };
  [tipo,cant,mot].forEach(x=>{ x.addEventListener('input',calc); x.addEventListener('change',calc); });
  bC.onclick=fin;
  bK.onclick=()=>{ const r=calc(); if(r.e) return; fin(); _movEnviar(m,{codigo,tipo:r.t,cantidad:r.n,motivo:r.mt},r.res,saldo); };
  document.addEventListener('keydown',tecla,true);
  ov.addEventListener('click',ev=>{ if(ev.target===ov) fin(); });
  [h,sub,l1,tipo,l2,cant,l3,mot,info,err].forEach(x=>box.appendChild(x)); ac.appendChild(bC); ac.appendChild(bK); box.appendChild(ac);
  ov.appendChild(box); document.body.appendChild(ov); calc();
  try{ cant.focus(); }catch(e){}
}
async function _movRecargarMob(){ // vuelve a leer el mobiliario del servidor (saldos reales)
  try{ const raw=await apiGetTimeout('mobiliario'); if(Array.isArray(raw)&&!raw._failed){ mobiliario=raw.map(r=>({...r,cantidad:_cantMob(r.cantidad),valor:parseFloat(r.valor)||0,historial:parseHist(r.historial)})); return true; } }catch(e){}
  return false;
}
// Un movimiento se manda con UN _opId creado antes de enviar: el servidor es idempotente por _opId, así que repetir la misma petición nunca duplica el movimiento
const _movIncierto=r=>!r||(r.ok===false&&(r.error==='TIMEOUT'||r.error==='NETWORK'||r.error==='NETWORK_ERROR'));
async function _movPost(op, opId){ // → {res, incierto}. Ante TIMEOUT/NETWORK repite UNA vez con el MISMO _opId
  let res=null;
  for(let i=0;i<2;i++){
    try{ res=await apiPostAsync('mobiliario','movimiento_mob',{...op,_opId:opId},60000); }
    catch(e){ res={ok:false,error:'NETWORK'}; }
    if(!_movIncierto(res)) return {res,incierto:false};
  }
  return {res,incierto:true};
}
// ¿Ya está en el libro un movimiento de ese tipo y con ese motivo exacto? true / false / null (no se pudo leer)
async function _movBuscar(codigo, tipo, motivo){
  const r=await apiGetMovimientos(codigo);
  if(!r.ok) return null;
  return r.movimientos.some(x=>x.tipo===tipo && String(x.motivo||'')===motivo);
}
// Guardado optimista: el saldo cambia al instante. Solo vuelve atrás con un rechazo EXPLÍCITO del servidor; si no hay confirmación (tiempo agotado / sin red) se muestra el saldo real del servidor
async function _movEnviar(m, op, saldoNuevo, saldoAntes){
  const codigo=m.codigo;
  m.cantidad=saldoNuevo; m._estadoGuardado='mov';
  _movRefrescar(codigo);
  const env=await _movPost(op,_generarOpId());
  const res=env.res;
  delete m._estadoGuardado;
  if(env.incierto){
    const leido=await _movRecargarMob();
    _movRefrescar(codigo);
    showToast('⚠ No se pudo confirmar el movimiento en '+codigo+'; '+(leido?'se muestra el saldo del servidor. Revisa Movimientos antes de repetirlo.':'no se pudo leer el saldo del servidor. Recarga la pantalla y revisa Movimientos antes de repetirlo.'),'error');
    return;
  }
  if(!res || res.ok===false){
    const disp=(res && res.disponible!==undefined && isFinite(Number(res.disponible)))?Number(res.disponible):null;
    m.cantidad = disp!==null ? disp : saldoAntes;
    _movRefrescar(m.codigo);
    showToast('⚠ No se registró el movimiento en '+m.codigo+': '+_textoErr(res,'sin respuesta')+' El saldo volvió a '+m.cantidad+'.','error');
    return;
  }
  m.cantidad=_cantMob(res.saldo!==undefined?res.saldo:saldoNuevo);
  _r3AplicarVersion(m,res);
  try{ const ab=_r3Abierto['mobiliario:'+m.codigo]; if(ab){ ab.version=m._version; ab.base={...ab.base,cantidad:m.cantidad,_version:m._version}; } }catch(e){}
  _movRefrescar(m.codigo);
  showToast('✅ Movimiento registrado en '+m.codigo+': saldo '+m.cantidad+(res.completado?' (se completó un registro que había quedado a medias)':''),'success');
}

/* ── F7: renombrar con cascada (solo administrador) y eliminar en uso ── */
const _F7_ROT=[['activos','activo','activos'],['mobiliario','mueble','muebles'],['tickets','ticket','tickets'],['licencias','licencia','licencias'],['personas','persona','personas'],['espacios','espacio','espacios'],['departamentos','departamento','departamentos'],['usuarios','usuario','usuarios']];
function _f7Resumen(c){
  const t=[]; c=c||{};
  _F7_ROT.forEach(r=>{ const n=Number(c[r[0]]); if(isFinite(n)&&n>0) t.push(n+' '+(n===1?r[1]:r[2])); });
  return t.join(', ').replace(/, ([^,]*)$/,' y $1');
}
async function _f7Dependencias(hoja, codigo){
  try{
    const x=await _lectJson(c=>API+'?action=dependencias&hoja='+encodeURIComponent(hoja)+'&codigo='+encodeURIComponent(codigo)+c+'&t='+Date.now(),{mode:'cors',signal:AbortSignal.timeout(20000)});
    if(x.ok && x.d && x.d.ok) return x.d;
    return {ok:false,error:(x.d&&x.d.error)||'NETWORK'};
  }catch(e){ return {ok:false,error:'NETWORK'}; }
}
function _f7Confirmar(titulo, texto, boton){ // aviso simple Aceptar/Cancelar (sin escribir código)
  return new Promise(resolve=>{
    const ov=document.createElement('div'); ov.id='f7-ov';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px';
    const box=document.createElement('div'); box.setAttribute('role','dialog'); box.setAttribute('aria-modal','true');
    box.style.cssText='background:#fff;color:#1a1a1a;border-radius:10px;max-width:440px;width:100%;padding:18px;box-shadow:0 10px 40px rgba(0,0,0,.4);font-size:14px;line-height:1.5';
    const h=document.createElement('div'); h.style.cssText='font-weight:700;font-size:16px;margin-bottom:8px'; h.textContent=titulo;
    const p=document.createElement('div'); p.id='f7-texto'; p.textContent=texto;
    const ac=document.createElement('div'); ac.style.cssText='display:flex;gap:8px;justify-content:flex-end;margin-top:14px';
    const bC=document.createElement('button'); bC.type='button'; bC.id='f7-cancelar'; bC.textContent='Cancelar'; bC.style.cssText='padding:9px 14px;border:1px solid #bbb;background:#fff;border-radius:6px;font-size:14px;cursor:pointer';
    const bK=document.createElement('button'); bK.type='button'; bK.id='f7-aceptar'; bK.textContent=boton||'Continuar'; bK.style.cssText='padding:9px 14px;border:0;background:#1B3A6B;color:#fff;border-radius:6px;font-size:14px;font-weight:600;cursor:pointer';
    const fin=v=>{ document.removeEventListener('keydown',tecla,true); ov.remove(); resolve(v); };
    const tecla=e=>{ if(e.key==='Escape'){ e.stopPropagation(); e.preventDefault(); fin(false); } };
    bC.onclick=()=>fin(false); bK.onclick=()=>fin(true); document.addEventListener('keydown',tecla,true);
    box.appendChild(h); box.appendChild(p); ac.appendChild(bC); ac.appendChild(bK); box.appendChild(ac); ov.appendChild(box); document.body.appendChild(ov);
    try{ bK.focus(); }catch(e){}
  });
}
// Antes de guardar un cambio de NOMBRE de departamento/espacio/persona: {seguir, cascada, deps}
async function _f7Preparar(hoja, codigo, nombreAnterior, nombreNuevo){
  if(!session || session.rol!=='admin') return {seguir:true,cascada:false,deps:null}; // sin permiso de cascada: el servidor responde DEPENDENCIAS si está en uso
  const d=await _f7Dependencias(hoja,codigo);
  if(!d.ok){ showToast('⚠ No se pudo revisar qué registros usan «'+nombreAnterior+'»: '+_textoErr(d,'Intenta de nuevo.'),'error'); return {seguir:false}; }
  if(!(Number(d.total)>0)) return {seguir:true,cascada:false,deps:d};
  const ok=await _f7Confirmar('Renombrar «'+nombreAnterior+'»','Se actualizarán '+_f7Resumen(d)+' para que usen «'+nombreNuevo+'». Los historiales no se modifican. ¿Continuar?','Renombrar y actualizar');
  return ok ? {seguir:true,cascada:true,deps:d} : {seguir:false};
}
// Antes de eliminar (solo admin ve los conteos): devuelve true si está en uso y ya avisó
async function _f7EnUso(hoja, codigo, nombre){
  if(!session || session.rol!=='admin') return false;
  const d=await _f7Dependencias(hoja,codigo);
  if(d.ok && Number(d.total)>0){
    await _f7Confirmar('No se puede eliminar «'+nombre+'»','Lo usan '+_f7Resumen(d)+'. Reasigna esos registros a otro valor y vuelve a intentar.','Entendido');
    return true;
  }
  return false;
}

window.addEventListener('pagehide',_g7Vaciar);

// Reapertura de un ticket cerrado: pide el motivo
function _mtActualizarReapertura(){
  const wrap=document.getElementById('mt-reap-wrap'); if(!wrap) return;
  const id=document.getElementById('mt-id').value;
  const t=id ? tickets.find(x=>x.codigo===id) : null;
  const reabre=!!(t && t.estado==='cerrado' && document.getElementById('mt-estado').value!=='cerrado');
  wrap.style.display = reabre ? 'block' : 'none';
  if(!reabre){ document.getElementById('mt-reap-motivo').value=''; _fvMarcar('mt-reap-motivo',''); }
}

/* v10: mensajes de errores nuevos del servidor */
const _MSG_ERR_SERVIDOR={
  HISTORIAL_INVALIDO:'El historial del registro no es válido. Recarga la pantalla e intenta de nuevo.',
  FOTOS_INVALIDAS:'Las fotos no son válidas. Revisa las fotos adjuntas e intenta de nuevo.',
  DEMASIADAS_FOTOS:'Un ticket admite máximo 5 fotos.',
  PASSWORD_ACTUAL_INCORRECTA:'La contraseña actual no es correcta.',
  FORBIDDEN:'No tienes permiso para esta acción.',
  RATE_LIMIT:'Demasiadas acciones seguidas. Espera un momento e intenta de nuevo.',
  CAMBIO_PASSWORD_OBLIGATORIO:'Debes cambiar tu contraseña temporal antes de continuar.',
  TERMINOS_PENDIENTES:'Debes aceptar los Términos de Uso y el Aviso de Privacidad antes de continuar.',
  VERSION_TERMINOS_INVALIDA:'La versión de los términos cambió. Cierra la sesión y vuelve a entrar para ver la vigente.',
  HISTORIAL_GUARDADO_DANADO:'El historial de este registro está dañado; avisa al administrador.',
  HISTORIAL_LLENO:'El historial de este registro llegó a su límite; avisa al administrador.',
  VALIDACION:'Revisa los campos marcados.',
  CONSENTIMIENTO_REQUERIDO:'Debes aceptar el Aviso de Privacidad para enviar el reporte.',
  CONFLICTO:'Otra persona modificó este registro mientras lo editabas. Se cargó la versión nueva: revisa y vuelve a guardar tus cambios.',
  // R4b (G8): cada mensaje dice qué pasó y qué hacer. Código que no esté aquí: mensaje genérico con el código entre paréntesis.
  STOCK_INSUFICIENTE:'No hay unidades suficientes para esa salida. Revisa el saldo y registra una cantidad menor.',
  SIN_CAMBIO:'El conteo que escribiste es igual al saldo actual: no hay nada que cambiar. Revisa la cantidad.',
  CANTIDAD_POR_MOVIMIENTO:'La cantidad no se cambia al editar el mueble. Usa «Registrar movimiento» para entradas, salidas o ajustes.',
  INCONSISTENTE:'El saldo del mueble no coincide con el libro de movimientos. Avisa al administrador; no se cambió nada.',
  TRANSICION_NO_PERMITIDA:'Ese cambio de estado no está permitido para tu rol. Pide al administrador que lo haga.',
  MOTIVO_REQUERIDO:'Falta el motivo (mínimo 3 caracteres). Escríbelo e intenta de nuevo.',
  DEPENDENCIAS:'Otros registros usan este nombre. Confirma la actualización en cascada o pide al administrador que lo revise.',
  EN_USO:'No se puede eliminar porque otros registros lo usan. Reasígnalos a otro valor y vuelve a intentar.',
  LECTURA_SIN_TOKEN:'La sesión de lectura no está lista. Recarga la pantalla; si sigue igual, cierra sesión y entra de nuevo.',
  LECTURA_EXPIRADA:'La sesión de lectura venció. Recarga la pantalla; si sigue igual, cierra sesión y entra de nuevo.',
  SESSION_INVALID:'Tu sesión expiró. Cierra la sesión e inicia de nuevo.',
  NOT_FOUND:'No se encontró el registro. Recarga la pantalla: puede que otra persona lo haya cambiado o eliminado.',
  BUSY:'El sistema está atendiendo a otras personas. Espera unos segundos e intenta de nuevo.',
  MISSING_FIELDS:'Faltan datos obligatorios. Revisa los campos del formulario.',
  TICKET_LOCKED:'Este ticket está cerrado y no admite ese cambio. Reábrelo con su motivo si hace falta.',
  TICKET_ALREADY_TAKEN:'Otra persona tomó este ticket justo antes que tú. Recarga la lista.',
  DEMASIADO_GRANDE:'El archivo o los datos son demasiado grandes. Usa uno más pequeño e intenta de nuevo.',
  NETWORK:'No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.'
};
function _msgServidor(res,pordefecto){ return _textoErr(res, pordefecto||'sin respuesta'); } // R4b (G8): una sola tabla, _MSG_ERR_SERVIDOR
async function apiPostAsync(sheet, action, payload, timeoutMs=60000, opts){
  const requestId = _generarRequestId();
  const securePayload = {...(payload||{}), _apiToken: API_TOKEN, _requestId: requestId,
                         _sessionToken: (typeof session!=='undefined'&&session)?session.token:null,
                         _opId: (payload&&payload._opId) || _generarOpId()};
  _r3PrepararEnvio(sheet,action,securePayload);
  fetch(API, {
    method:'POST', mode:'no-cors',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({sheet, action, payload: securePayload}),
    keepalive: !!(opts && opts.keepalive) // R4b (G7): al cerrar la página el navegador termina el envío
  }).catch(()=>{});
  if(opts && opts.keepalive) return {ok:true, _keepalive:true}; // sin sondeo: la página se está cerrando
  await new Promise(r=>setTimeout(r, 800));
  const inicio = Date.now();
  let intervalo = 500;
  while(Date.now()-inicio < timeoutMs){
    try{
      /* v2.9: cada consulta tiene su propio límite (si Google la deja
         colgada, se hace otra) y solo se acepta una respuesta real del
         servidor: nunca una lista, que no es una confirmación. */
      const r = await fetch(API+'?action=resultado&requestId='+requestId+'&t='+Date.now(),
                            {mode:'cors', signal:AbortSignal.timeout(10000)});
      if(r.ok){
        const d = await r.json();
        if(d && d.error==='CAMBIO_PASSWORD_OBLIGATORIO' && action!=='cambiar_mi_password') _mostrarForzarPassMobile();
        if(d && d.error==='TERMINOS_PENDIENTES' && action!=='aceptar_terminos') _mostrarTerminosMobile(null,_refrescarTrasTerminosMobile);
        if(d && typeof d==='object' && !Array.isArray(d) && !d.pending){ _r3AplicarRespuesta(sheet,action,payload,d); return d; }
      }
    }catch(e){ }
    await new Promise(r=>setTimeout(r, intervalo));
    if(intervalo < 2000) intervalo = Math.min(intervalo * 1.4, 2000);
  }
  return {ok:false, error:'TIMEOUT', message:'El servidor tardó demasiado en responder. Intenta de nuevo.'};
}
/* v10.1: Términos de Uso. El servidor deja la sesión restringida hasta aceptar la versión vigente. */
let _terminosVerMob=null, _terminosOkMob=null, _terminosPendMob=false;
async function _versionTerminosMobile(){
  if(_terminosVerMob) return _terminosVerMob;
  try{
    const r=await fetch(API+"?action=config&t="+Date.now(),{mode:"cors"});
    const d=await r.json();
    _fvRecibirConfig(d);
    if(d && d.ok && d.terminosVersion) _terminosVerMob=String(d.terminosVersion);
  }catch(e){}
  return _terminosVerMob;
}
async function _mostrarTerminosMobile(version, alExito){
  if(alExito) _terminosOkMob=alExito;
  if(version) _terminosVerMob=String(version);
  const pantalla=document.getElementById("terminos-screen");
  if(pantalla.style.display==="flex") return;
  pantalla.style.display="flex"; // se muestra ya (cubre todo); la versión se completa enseguida
  document.getElementById("login-screen").style.display="none";
  document.getElementById("app").classList.remove("visible");
  document.getElementById("force-pass-screen").style.display="none";
  document.getElementById("terminos-chk").checked=false;
  document.getElementById("terminos-btn").disabled=true;
  const err=document.getElementById("terminos-err");
  err.style.display="none";
  const ver=await _versionTerminosMobile();
  document.getElementById("terminos-ver").textContent=ver||"";
  if(!ver){ err.textContent="No se pudo consultar la versión de los términos. Cierra la sesión e inténtalo de nuevo."; err.style.display="block"; document.getElementById("terminos-chk").disabled=true; }
  else document.getElementById("terminos-chk").disabled=false;
}
async function aceptarTerminosMobile(){
  const err=document.getElementById("terminos-err"),btn=document.getElementById("terminos-btn");
  if(!document.getElementById("terminos-chk").checked||!_terminosVerMob) return;
  err.style.display="none"; btn.disabled=true; btn.textContent="Guardando...";
  let resp;
  try{ resp=await apiPostAsync(null,"aceptar_terminos",{version:_terminosVerMob}); }
  catch(e){ resp={ok:false,error:"NETWORK",message:"No se pudo conectar con el servidor. Intenta de nuevo."}; }
  btn.textContent="Aceptar"; btn.disabled=false;
  if(!resp || resp.ok!==true){
    if(resp && resp.error==="VERSION_TERMINOS_INVALIDA") _terminosVerMob=null;
    err.textContent=(resp && resp.error==="SESSION_INVALID") ? "Tu sesión expiró. Cierra la app e inicia sesión de nuevo." : _msgServidor(resp,"Sin respuesta del servidor. Intenta de nuevo.");
    err.style.display="block"; return;
  }
  document.getElementById("terminos-screen").style.display="none";
  _terminosPendMob=false;
  const cb=_terminosOkMob; _terminosOkMob=null;
  if(cb) await cb();
}
async function _refrescarTrasTerminosMobile(){
  try{
    await cargarDatosPostLogin();
    document.getElementById("app").classList.add("visible");
    renderDashboard();renderTickets();renderActivos();renderReportes();updateBadge();
  }catch(e){}
}
async function cargarNombreInstitucion(){
  const el = document.getElementById('login-institucion');
  try{
    const r = await fetch(API+"?action=config&t="+Date.now(), {mode:"cors"});
    const d = await r.json();
    _fvRecibirConfig(d);
    const nombre = (d && d.ok && d.nombreInstitucion) ? d.nombreInstitucion : '';
    if(el) el.textContent = nombre;
  }catch(e){ }
}
function _mostrarForzarPassMobile(){
  if(typeof session==='undefined' || !session) return;
  document.getElementById("login-screen").style.display="none";
  document.getElementById("app").classList.remove("visible");
  document.getElementById("force-pass-screen").style.display="flex";
}
function forzarPassSalir(){
  try{ if(session&&session.token) apiPostAsync(null,'cerrar_sesion',{_sessionToken:session.token}).catch(()=>{}); }catch(e){}
  setTimeout(()=>location.reload(),300);
}
function _sesionExpiradaMobile(){
  if(typeof session==='undefined' || !session) return;
  session=null;_limpiarLecturas();
  borrarCacheLocal(); // v2.9: la sesión venció o se abrió en otro equipo
  clearInterval(window._sesionCheck);
  clearTimeout(_inactivityTimer);
  document.getElementById("app").classList.remove("visible");
  document.getElementById("login-screen").style.display="flex";
  const err=document.getElementById("login-err");
  if(err){err.textContent="⏱ Tu sesión expiró o se inició en otro dispositivo.";err.style.display="block";}
}
const _mobQueue   = [];
let   _mobOnline  = navigator.onLine;
window.addEventListener('online',  ()=>{ _mobOnline=true;  _flushMobQueue(); setSyncStatus(true); });
window.addEventListener('offline', ()=>{ _mobOnline=false; setSyncStatus(false); });
window.addEventListener('beforeunload', e=>{
  if(_mobQueue.length>0){ e.preventDefault(); e.returnValue='Hay operaciones pendientes de sincronizar.'; }
});
async function _flushMobQueue(){
  while(_mobQueue.length>0 && _mobOnline){
    const op=_mobQueue[0];
    try{
      await fetch(API,{method:'POST',mode:'no-cors',headers:{'Content-Type':'application/json'},
        body:op.body, signal:AbortSignal.timeout(30000)});
      _mobQueue.shift();
    }catch(e){ break; }
  }
}
setInterval(()=>{ if(_mobOnline && _mobQueue.length>0) _flushMobQueue(); }, 30000);
function apiPost(sheet,action,payload){
  try{
    const securePayload = {...(payload||{}), _apiToken: API_TOKEN, _sessionToken: (typeof session!=='undefined'&&session)?session.token:null,
                           _opId: (payload&&payload._opId) || _generarOpId()};
    _r3PrepararEnvio(sheet,action,securePayload);
    const body = JSON.stringify({sheet,action,payload:securePayload});
    if(!_mobOnline){
      _mobQueue.push({body}); setSyncStatus(false); return Promise.resolve(true);
    }
    const attempt = async(n)=>{
      try{
        await fetch(API,{method:'POST',mode:'no-cors',headers:{'Content-Type':'application/json'},
          body, signal:AbortSignal.timeout(30000)});
        setSyncStatus(true);
      }catch(e){
        if(n<3){ await new Promise(r=>setTimeout(r,n*1500)); return attempt(n+1); }
        _mobQueue.push({body}); setSyncStatus(false);
      }
    };
    attempt(1);
    setSyncStatus(true); return true;
  }catch(e){ setSyncStatus(false); return false; }
}
async function apiGetTimeout(sheet, timeoutMs=35000){
  return new Promise((resolve)=>{
    const timer=setTimeout(()=>resolve(null),timeoutMs);
    apiGet(sheet).then(data=>{clearTimeout(timer);resolve(data);}).catch(()=>{clearTimeout(timer);resolve(null);});
  });
}
async function cargarResponsablesMobile(){
  try{
    const x = await _lectJson(c=>API+"?action=responsables"+c, {mode:"cors"});
    if(!x.ok) return;
    const d = x.d;
    if(Array.isArray(d)) responsablesLista = d;
  }catch(e){ }
}
async function loadData(){
  const fromCache = loadCache();
  const splash = document.getElementById("splash");
  const addMsg = (txt)=>{
    let msg = document.getElementById("splash-msg");
    if(!msg){
      msg = document.createElement("div");
      msg.id = "splash-msg";
      msg.style.cssText="color:rgba(255,255,255,.5);font-size:12px;margin-top:16px;text-align:center;";
      splash.appendChild(msg);
    }
    msg.textContent = txt;
  };
  if(fromCache){
    addMsg("Cargando desde caché...");
    setTimeout(async()=>{
      try{
        const [rawT,rawA,rawDep,rawEsp,rawPer]=await Promise.all([
          apiGetTimeout("tickets"),
          apiGetTimeout("activos"),
          apiGetTimeout("departamentos"),
          apiGetTimeout("espacios"),
          apiGetTimeout("personas")
        ]);
        const tOk = rawT && !_listaVaciaSospechosa(rawT, tickets);
        const aOk = rawA && !_listaVaciaSospechosa(rawA, activos);
        if(tOk){_r3Anotar('tickets',rawT);tickets=_conservarPendientesMob(_mapTicketsMob(rawT,tickets),tickets);}
        if(aOk){_r3Anotar('activos',rawA);activos=_conservarPendientesMob(_mapActivosMob(rawA),activos);}
        if(rawDep)departamentos=rawDep.map(r=>({...r}));
        if(rawEsp)espacios=rawEsp.map(r=>({...r}));
        if(rawPer)personas=rawPer.map(r=>({...r}));
        if(tOk||aOk){
          saveCache();cntTickets=tickets.length;
          setSyncStatus(true);
          setEstadoConexion("ok");
          if(session){renderDashboard();renderTickets();renderActivos();renderReportes();}
        }
      }catch(e){setSyncStatus(false);}
    },500);
    return;
  }
  addMsg("Listo para iniciar sesión...");
  setSyncStatus(true);
}
async function _cargarEnLotesMobile(tareas, lote=3, pausaMs=250){
  const resultados = new Array(tareas.length);
  for(let i=0; i<tareas.length; i+=lote){
    const grupo = tareas.slice(i, i+lote);
    const parciales = await Promise.all(grupo.map(fn=>fn()));
    parciales.forEach((r,j)=>{ resultados[i+j] = r; });
    if(i+lote < tareas.length) await new Promise(res=>setTimeout(res, pausaMs));
  }
  return resultados;
}
async function cargarDatosPostLogin(){
  try{
    const [rawT, rawA] = await _cargarEnLotesMobile([
      ()=> apiGetTimeout("tickets"),
      ()=> apiGetTimeout("activos"),
      ()=> cargarResponsablesMobile()
    ], 3, 100);
    const tFalla = rawT===null || _listaVaciaSospechosa(rawT, tickets);
    const aFalla = rawA===null || _listaVaciaSospechosa(rawA, activos);
    if(!tFalla){_r3Anotar('tickets',rawT);tickets=_conservarPendientesMob(_mapTicketsMob(rawT,tickets),tickets);cntTickets=tickets.length;}
    if(!aFalla){_r3Anotar('activos',rawA);activos=_conservarPendientesMob(_mapActivosMob(rawA),activos);}
    saveCache();
    const fallaron=[];
    if(tFalla) fallaron.push("tickets");
    if(aFalla) fallaron.push("activos");
    if(fallaron.length){
      setSyncStatus(false);
      marcarFalloSync();
      showToast('⚠ No se pudo cargar: '+fallaron.join(', ')+'. Desliza hacia abajo para reintentar.', 'error');
      return false;
    }
    setSyncStatus(true);
    setEstadoConexion("ok");
    _cargarDatosSecundariosMobile();
    return true;
  }catch(e){
    setSyncStatus(false);
    marcarFalloSync();
    return false;
  }
}
async function _cargarDatosSecundariosMobile(){
  try{
    const [rawDep, rawEsp, rawPer, rawMob] = await _cargarEnLotesMobile([
      ()=> apiGetTimeout("departamentos"),
      ()=> apiGetTimeout("espacios"),
      ()=> apiGetTimeout("personas"),
      ()=> apiGetTimeout("mobiliario"),
    ], 3, 300);
    if(rawDep){departamentos=rawDep.map(r=>({...r}));}
    if(rawEsp){espacios=rawEsp.map(r=>({...r}));}
    if(rawPer){personas=rawPer.map(r=>({...r}));}
    _r3Anotar('departamentos',rawDep);_r3Anotar('espacios',rawEsp);_r3Anotar('personas',rawPer);_r3Anotar('mobiliario',rawMob);
    if(rawMob){mobiliario=rawMob.map(r=>({...r,cantidad:_cantMob(r.cantidad),valor:parseFloat(r.valor)||0,historial:parseHist(r.historial)}));}
    saveCache();
  }catch(e){
    console.warn('[SAGAE] Carga secundaria móvil parcial:', e.message);
  }
}
async function initApp(){
  cargarNombreInstitucion();
  _fvCargarEsquemas(); // R2: reglas de validación del servidor (no bloquea la carga)
  const safetyTimer = setTimeout(()=>{
    console.warn("Timeout de seguridad activado");
    document.getElementById("splash").classList.add("hide");
    setTimeout(()=>{document.getElementById("splash").style.display="none";},400);
    document.getElementById("login-screen").style.display="flex";
    marcarFalloSync();
  },12000);
  try{
    await loadData();
    clearTimeout(safetyTimer);
  }catch(e){
    clearTimeout(safetyTimer);
    console.error("Error cargando datos:",e);
  }
  document.getElementById("splash").classList.add("hide");
  setTimeout(()=>{document.getElementById("splash").style.display="none";},400);
  document.getElementById("login-screen").style.display="flex";
}
const _loginAttempts = {count:0, blockedUntil:0};
let _preAuthToken = null;
async function doLogin(){
  const ahora = Date.now();
  if(_loginAttempts.blockedUntil > ahora){
    const mins = Math.ceil((_loginAttempts.blockedUntil - ahora)/60000);
    const err=document.getElementById("login-err");
    err.textContent=`⛔ Demasiados intentos fallidos. Espera ${mins} minuto${mins>1?'s':''}.`;
    err.style.display="block";
    return;
  }
  const u=document.getElementById("l-user").value.trim();
  const p=document.getElementById("l-pass").value;
  const err=document.getElementById("login-err");
  err.style.display="none";
  if(!u||!p){err.textContent="Ingresa usuario y contraseña.";err.style.display="block";return;}
  const btnLogin=document.querySelector(".btn-login");
  const _txtOriginal=btnLogin?btnLogin.textContent:"Iniciar sesión";
  if(btnLogin){ btnLogin.disabled=true; btnLogin.textContent="Verificando..."; }
  const _avisoLargo=setTimeout(()=>{ if(btnLogin) btnLogin.textContent="Esto está tardando más de lo normal..."; },8000);
  let resp;
  try{
    resp = await apiPostAsync(null,'procesarLogin',{username:u,password:p,plataforma:'mobile'}, 60000);
    if(resp && resp.error==='TIMEOUT'){
      if(btnLogin) btnLogin.textContent="Reintentando conexión...";
      await new Promise(res=>setTimeout(res, 1000 + Math.random()*1500));
      resp = await apiPostAsync(null,'procesarLogin',{username:u,password:p,plataforma:'mobile'}, 60000);
    }
  }catch(e){
    clearTimeout(_avisoLargo);
    if(btnLogin){ btnLogin.disabled=false; btnLogin.textContent=_txtOriginal; }
    err.textContent="⚠ No se pudo contactar al servidor. Verifica tu conexión.";
    err.style.display="block";
    return;
  }
  clearTimeout(_avisoLargo);
  if(btnLogin){ btnLogin.disabled=false; btnLogin.textContent=_txtOriginal; }
  if(!resp || !resp.ok){
    if(resp && resp.error==='BLOCKED'){
      err.textContent='⛔ '+(resp.message||'Demasiados intentos fallidos. Espera 5 minutos.');
    }else if(resp && (resp.error==='TIMEOUT' || resp.error==='NETWORK')){
      err.textContent='⚠ '+(resp.message||'No se pudo conectar con el servidor. Verifica tu conexión e intenta de nuevo.');
    }else if(resp && resp.error==='MISSING_FIELDS'){
      err.textContent='Ingresa usuario y contraseña.';
    }else if(resp && resp.error==='INVALID_CREDENTIALS'){
      _loginAttempts.count++;
      if(_loginAttempts.count>=5){
        _loginAttempts.blockedUntil = Date.now()+5*60*1000;
        _loginAttempts.count=0;
        err.textContent="⛔ 5 intentos fallidos. Espera 5 minutos.";
      }else{
        err.textContent=`Usuario o contraseña incorrectos. Intento ${_loginAttempts.count}/5.`;
      }
    }else{
      err.textContent='⚠ '+_textoErr(resp,'No se pudo iniciar sesión. Intenta de nuevo; si se repite, avisa al administrador.');
    }
    err.style.display="block";
    return;
  }
  _loginAttempts.count=0;_loginAttempts.blockedUntil=0;

  if(resp.requiereTOTP){
    // Contraseña correcta, falta el segundo paso — todavía no hay
    // sesión ni se sabe el rol (eso llega recién con procesarLoginTOTP).
    _preAuthToken = resp.preAuthToken;
    document.getElementById('login-pass-wrap').style.display='none';
    document.getElementById('login-totp-wrap').style.display='block';
    err.style.display='none';
    setTimeout(()=>document.getElementById('l-totp')?.focus(), 50);
    return;
  }

  await _completarLoginExitosoMobile_(resp, u, err);
}

// Segundo paso: código de 6 dígitos de la app de verificación. Igual
// patrón que doLogin() pero contra procesarLoginTOTP — si el código es
// correcto, continúa exactamente como un login sin verificación en dos
// pasos (mismo _completarLoginExitosoMobile_).
async function verificarLoginTOTP(){
  const codigo = document.getElementById('l-totp').value.trim();
  const err = document.getElementById('login-err');
  err.style.display='none';
  if(!codigo || codigo.length!==6){ err.textContent='Ingresa el código de 6 dígitos.'; err.style.display='block'; return; }
  const btnV = document.querySelector('#login-totp-wrap .btn-login');
  if(btnV){ btnV.disabled=true; btnV.textContent='Verificando...'; }
  let resp;
  try{
    resp = await apiPostAsync(null,'procesarLoginTOTP',{preAuthToken:_preAuthToken, codigo, plataforma:'mobile'}, 60000);
  }catch(e){
    if(btnV){ btnV.disabled=false; btnV.textContent='Verificar'; }
    err.textContent='⚠ No se pudo contactar al servidor. Verifica tu conexión.'; err.style.display='block';
    return;
  }
  if(btnV){ btnV.disabled=false; btnV.textContent='Verificar'; }
  if(resp && resp.ok){
    _loginAttempts.count=0; _loginAttempts.blockedUntil=0;
    await _completarLoginExitosoMobile_(resp, resp.username, err);
  }else{
    if(resp && resp.error==='PREAUTH_EXPIRADO'){
      volverLoginPassword();
      err.textContent='Demasiados códigos incorrectos. Vuelve a ingresar tu contraseña.';
    }else if(resp && resp.error==='BLOCKED'){
      volverLoginPassword();
      err.textContent='Demasiados intentos. Espera 15 minutos.';
    }else{
      err.textContent='Código incorrecto. Intenta de nuevo.';
    }
    err.style.display='block';
  }
}

function volverLoginPassword(){
  _preAuthToken = null;
  document.getElementById('l-totp').value='';
  document.getElementById('login-totp-wrap').style.display='none';
  document.getElementById('login-pass-wrap').style.display='block';
  document.getElementById('login-err').style.display='none';
}

// Continuación común a ambos caminos de login (con y sin segundo
// paso) — antes vivía dentro de doLogin(); se extrajo para no
// duplicarla.
async function _completarLoginExitosoMobile_(resp, usernameIngresado, err){
  if(!["tecnico","admin","inventario"].includes(resp.rol)){
    err.textContent="Esta app es para técnicos e inventario. Usa la versión web para tu rol.";
    err.style.display="block";
    apiPostAsync(null,'cerrar_sesion',{_sessionToken:resp.token}).catch(()=>{});
    volverLoginPassword();
    return;
  }
  if(resp.enrolar2FA){
    // 2FA obligatorio sin activar: esta app no la activa; se hace una vez desde el programa web.
    apiPostAsync(null,'cerrar_sesion',{_sessionToken:resp.token}).catch(()=>{});
    err.textContent="Tu escuela exige la verificación en dos pasos. Actívala una sola vez entrando a sagae.ryedesign.app (desde este teléfono o una computadora) con tu usuario; te guiará. Hazlo desde UN solo lugar y no abras esta app mientras tanto: cada inicio de sesión genera un código QR nuevo. Luego vuelve a entrar aquí.";
    err.style.display="block";
    volverLoginPassword();
    return;
  }
  session={username:resp.username, nombre:resp.nombre, rol:resp.rol, token:resp.token};
  _guardarLect(resp, true); // R4a: token de lectura solo en memoria
  _descartarCacheDeOtroUsuario(); // v2.9: nunca mostrar datos del usuario anterior de este celular
  mostrarBotonEscaner();
  const mustChange = resp.mustChange===true || resp.mustChange==='true' || resp.mustChange==='TRUE';
  if(mustChange){
    _terminosPendMob = resp.terminosPendiente===true; // v10.1: tras la contraseña, los términos
    if(_terminosPendMob && resp.terminosVersion) _terminosVerMob=String(resp.terminosVersion);
    document.getElementById("login-screen").style.display="none";
    document.getElementById("force-pass-screen").style.display="flex";
    return;
  }
  if(resp.terminosPendiente===true){
    // v10.1: términos sin aceptar. No se carga nada hasta que el servidor confirme la aceptación.
    document.getElementById("login-screen").style.display="none";
    _mostrarTerminosMobile(resp.terminosVersion,()=>_completarLoginExitosoMobile_({...resp, terminosPendiente:false}, usernameIngresado, err));
    return;
  }
  apiPost("auditoria","insert",{ts:ts(),usuario:usernameIngresado,nombre:resp.nombre,rol:resp.rol,accion:"LOGIN",tipo:"Sistema",codigo:"MOBILE",detalle:"Acceso desde app móvil SAGAE"});
  const btnLogin=document.querySelector(".btn-login");
  const _txtOriginal="Iniciar sesión";
  if(btnLogin){ btnLogin.disabled=true; btnLogin.textContent="Cargando datos..."; }
  const _avisoLargo2=setTimeout(()=>{ if(btnLogin) btnLogin.textContent="Esto está tardando más de lo normal..."; },8000);
  await cargarDatosPostLogin();
  clearTimeout(_avisoLargo2);
  if(btnLogin){ btnLogin.disabled=false; btnLogin.textContent=_txtOriginal; }
  iniciarControlSesionUnicaMobile();
  document.getElementById("login-screen").style.display="none";
  document.getElementById("app").classList.add("visible");
  document.getElementById("top-avatar").textContent=initials(resp.nombre);
  document.getElementById("um-name").textContent=resp.nombre;
  document.getElementById("um-role").textContent=resp.rol==="admin"?"Administrador":"Técnico";
  resetInactivityTimer();
  renderDashboard();renderTickets();renderActivos();renderReportes();updateBadge();
  iniciarPollingMobile(); pedirPermisosNotifMobile();
}
function goScreen(name, el){
  document.querySelectorAll(".screen").forEach(s=>s.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach(n=>n.classList.remove("active"));
  document.getElementById("scr-"+name).classList.add("active");
  if(el)el.classList.add("active");
  const fab=document.getElementById("fab-nuevo");
  fab.style.display=name==="tickets"||name==="dashboard"?"flex":"none";
  _mobPanelActivo = name;
  if(name==='tickets'){ _limpiarBadgeNuevosMob(); renderTickets(); }
}
let dashVistaTickets = 'mios';
function setDashVista(v){
  dashVistaTickets = v;
  const bMios = document.getElementById('dash-tab-mios');
  const bTodos = document.getElementById('dash-tab-todos');
  if(bMios)  bMios.classList.toggle('active', v==='mios');
  if(bTodos) bTodos.classList.toggle('active', v==='todos');
  renderDashboard();
}
/* v2.4: la hoja "tickets" no tiene columna "ultimaEdicion" (ver HEADERS en
   el backend), por lo que la métrica "Cerrados hoy" quedaba fija en 0. La
   fecha de cierre se deriva del último evento del historial que registre el
   cierre; si no lo hay, del último evento registrado. */
function _fechaCierre_(t){
  const h = Array.isArray(t.historial) ? t.historial : [];
  for(let i=h.length-1; i>=0; i--){
    const ev = h[i] || {};
    const txt = String(ev.tipo||"")+" "+String(ev.desc||"");
    if(/cerrad/i.test(txt)) return _fechaISO_(ev.fecha);
  }
  const ult = h.length ? h[h.length-1] : null;
  return ult ? _fechaISO_(ult.fecha) : "";
}
/* Acepta "2026-08-20 09:41", "20/8/2026, 9:41" y variantes de es-PA. */
function _fechaISO_(v){
  const s = String(v||"").trim();
  if(!s) return "";
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(iso) return iso[1]+"-"+iso[2]+"-"+iso[3];
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if(dmy) return dmy[3]+"-"+String(dmy[2]).padStart(2,"0")+"-"+String(dmy[1]).padStart(2,"0");
  const d = new Date(s);
  return isNaN(d) ? "" : d.toISOString().slice(0,10);
}
function renderDashboard(){
  const nombre=session?.nombre?.split(" ")[0]||"";
  const hora=new Date().getHours();
  const sal=hora<12?"Buenos días":hora<18?"Buenas tardes":"Buenas noches";
  document.getElementById("dash-greeting").textContent=sal+" "+nombre+" 👋";
  document.getElementById("dash-fecha").textContent=new Date().toLocaleDateString("es-PA",{weekday:"long",day:"numeric",month:"long"});
  const misTkt=tickets.filter(t=>esMiTicket(t)&&t.estado!=="eliminado"&&t.estado!=="cerrado");
  const urgentes=misTkt.filter(t=>t.prior==="urgente");
  const enProgreso=misTkt.filter(t=>t.estado==="progreso");
  const hoy=new Date().toISOString().slice(0,10);
  const cerradosHoy=tickets.filter(t=>esMiTicket(t)&&t.estado==="cerrado"&&_fechaCierre_(t).startsWith(hoy));
  document.getElementById("m-mis-tkt").textContent=misTkt.length;
  document.getElementById("m-urgentes").textContent=urgentes.length;
  document.getElementById("m-progreso").textContent=enProgreso.length;
  document.getElementById("m-cerrados").textContent=cerradosHoy.length;
  const listEl=document.getElementById("dash-tickets-list");
  const titleEl=document.getElementById("dash-tkt-title");
  const abiertos=tickets.filter(t=>['abierto','progreso','revision'].includes(t.estado));
  const fuente = dashVistaTickets==='todos' ? abiertos : misTkt;
  const rango={urgente:0,importante:1,normal:2};
  /* v2.5: CORRECCIÓN — "Todos los abiertos" ordenaba solo por prioridad. Con
     empate de prioridad (el caso normal: la mayoría de los tickets son
     "normal"), Array.sort no garantiza mantener el orden de llegada, así
     que un ticket recién creado podía terminar por debajo del corte de la
     vista (8 en "todos", 5 en "mios") y parecer "desaparecido", aunque sí
     estaba en la hoja y sí aparecía en la pestaña Tickets. Ahora, dentro de
     cada nivel de prioridad, se ordena por fecha de creación descendente
     (más reciente primero), así el corte nunca oculta lo último que entró. */
  const _msCreacion_ = (t)=>{ const d=new Date(t.fechaCreacion); return isNaN(d) ? 0 : d.getTime(); };
  const ordenados = fuente.slice().sort((a,b)=>{
    const p = (rango[a.prior]??3)-(rango[b.prior]??3);
    return p!==0 ? p : _msCreacion_(b)-_msCreacion_(a);
  });
  const LIMITE = dashVistaTickets==='todos' ? 8 : 5;
  const pending = ordenados.slice(0, LIMITE);
  const oculto = ordenados.length - pending.length;
  if(titleEl){
    /* v2.5: el título ahora indica cuántos se muestran quedando ocultos —
       antes decía "(13)" mientras la lista mostraba solo 8, sin ninguna
       señal de que faltaban 5 por ver. */
    titleEl.textContent = dashVistaTickets==='todos'
      ? (oculto>0
          ? `Todos los tickets abiertos — mostrando ${pending.length} de ${abiertos.length}`
          : `Todos los tickets abiertos (${abiertos.length})`)
      : 'Mis tickets pendientes';
  }
  if(!pending.length){
    listEl.innerHTML=sanitizeHTML(`<div class="empty"><div class="empty-icon">✅</div><div class="empty-title">${dashVistaTickets==='todos'?'¡No hay tickets abiertos!':'¡Sin tickets pendientes!'}</div></div>`);
  } else {
    const ticketsHTML = pending.map(t=>tktCardHTML(t)).join("")
      + (oculto>0
          ? `<div data-act="irTicketsNav" style="text-align:center;padding:12px;margin-top:4px;
               font-size:12px;font-weight:700;color:#1B3A6B;background:#EEF2F7;border-radius:10px;cursor:pointer">
               Ver los ${_escHtml(oculto)} restantes en la pestaña Tickets →
             </div>`
          : "");
    listEl.innerHTML=sanitizeHTML(ticketsHTML);
  }
  const dl=document.getElementById("dash-deadlines");
  const proximos=tickets.filter(t=>{
    if(!t.dead||t.dead==="—"||t.estado==="cerrado"||t.estado==="eliminado")return false;
    const dias=(new Date(t.dead)-new Date())/(24*3600*1000);
    return dias>=0&&dias<=7;
  }).sort((a,b)=>new Date(a.dead)-new Date(b.dead)).slice(0,4);
  if(!proximos.length){dl.innerHTML=`<div style="padding:8px 16px 16px;font-size:13px;color:var(--text3)">Sin deadlines próximos</div>`;return;}
  dl.innerHTML=proximos.map(t=>{
    const dias=Math.ceil((new Date(t.dead)-new Date())/(24*3600*1000));
    const color=dias<=1?"var(--red-m)":dias<=3?"var(--amber-m)":"var(--navy)";
    return`<div class="tkt-card" data-act="openTicketSheet" data-arg="${_escHtml(t.codigo)}">
      <div class="tkt-card-top">
        <div class="tkt-card-title">${_escHtml(t.titulo)}</div>
        <div class="tkt-card-meta">
          <span class="badge b-${_escHtml(t.prior)}">${_escHtml(t.prior)}</span>
          <span style="font-size:11px;color:${_escHtml(color)};font-weight:600">⏰ ${_escHtml(dias===0?"Hoy":dias===1?"Mañana":"En "+dias+" días")}</span>
        </div>
      </div>
      <div class="tkt-card-bottom"><span class="tkt-code">${_escHtml(t.codigo)}</span><span class="badge b-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span></div>
    </div>`;
  }).join("");
}
/* ══════════════════════════════════════════════════════════════════
   POLÍTICA DE REASIGNACIÓN (decisión del administrador del sistema)
   true  = un técnico puede quitarle un ticket a otro técnico (conducta
           vigente hasta v2.3, se conserva para no cambiar reglas de
           negocio dentro de una versión de estabilización).
   false = un técnico solo puede tomar tickets SIN asignar; la
           reasignación queda reservada al rol "admin".
   ══════════════════════════════════════════════════════════════════ */
const PERMITIR_REASIGNACION_TECNICOS = true;
function puedeTomar(t){
  if(!t || !session) return false;
  if(t.estado==="cerrado" || t.estado==="eliminado") return false;
  if(!["admin","tecnico"].includes(session.rol)) return false;
  if(esMiTicket(t)) return false;
  if(_respLibre_(t.resp)) return true;
  return session.rol==="admin" || PERMITIR_REASIGNACION_TECNICOS;
}
function _marcaGuardadoMob(o, tipo){
  if(o._conflicto){
    const c=_escHtml(o.codigo);
    return '<div class="marca-conflicto" style="margin-top:6px;font-size:11px;font-weight:700;color:#92400E">⚠ Conflicto · '
      +'<button data-act="resolverConflictoMob" data-arg="'+_escHtml(tipo)+'" data-arg2="'+c+'" style="background:#F59E0B;color:#fff;border:none;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:700;cursor:pointer">Resolver</button></div>';
  }
  if(o._guardando) return '<div class="marca-guardando" style="margin-top:6px;font-size:11px;font-weight:700;color:#8A6A00">⏳ Guardando…</div>';
  if(o._errGuardado){
    const c=_escHtml(o.codigo);
    return '<div class="marca-error" style="margin-top:6px;font-size:11px;font-weight:700;color:#991B1B">⚠ No se guardó · '
      +'<button data-act="reintentarGuardadoMob" data-arg="'+_escHtml(tipo)+'" data-arg2="'+c+'" style="background:#991B1B;color:#fff;border:none;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:700;cursor:pointer">'+((_borradoresMob.get(tipo+':'+o.codigo)||{}).validacion?'Corregir':'Reintentar')+'</button> '
      +'<button data-act="descartarGuardadoMob" data-arg="'+_escHtml(tipo)+'" data-arg2="'+c+'" style="background:#E5E7EB;color:#374151;border:none;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:700;cursor:pointer">Descartar</button></div>';
  }
  return '';
}
function tktCardHTML(t){
  const dias = t.dead && t.dead!=="—"
    ? Math.ceil((new Date(t.dead)-new Date())/(24*3600*1000))
    : null;
  const deadColor = dias===null?"":dias<0?"var(--red-m)":dias<=1?"var(--red-m)":dias<=3?"var(--amber-m)":"var(--navy)";
  const deadLabel = dias===null?"":dias<0?"⛔ Vencido":dias===0?"⏰ Hoy":dias===1?"⏰ Mañana":`⏰ En ${dias}d`;
  return `<div class="tkt-card" data-act="openTicketSheet" data-arg="${_escHtml(t.codigo)}">
    <div class="tkt-card-top">
      <div class="tkt-card-title">${_escHtml(t.titulo)}</div>
      <div class="tkt-card-meta">
        <span class="badge b-${_escHtml(t.prior)}">${_escHtml(t.prior)}</span>
        <span class="badge b-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span>
        ${deadLabel?`<span style="font-size:11px;color:${_escHtml(deadColor)};font-weight:600">${_escHtml(deadLabel)}</span>`:""}
      </div>
      ${t.activoNombre&&t.activoNombre!=="—"?`<div style="font-size:11px;color:var(--text3);margin-top:5px">📦 ${_escHtml(t.activoNombre)}</div>`:""}
    </div>
    <div class="tkt-card-bottom">
      <span class="tkt-code">${_escHtml(t.codigo)}</span>
      <span style="font-size:11px;color:var(--text3)">👤 ${_escHtml(t.resp||"—")}</span>
    </div>
    ${_marcaGuardadoMob(t,'tkt')}
    ${puedeTomar(t) ?
      `<button data-act="tomarTicket" data-arg="${_escHtml(t.codigo)}"
        style="width:100%;margin-top:8px;background:${_respLibre_(t.resp)?"#1B3A6B":"#8A6A00"};color:#fff;border:none;
               border-radius:8px;padding:9px;font-size:13px;font-weight:700;
               cursor:pointer;letter-spacing:.02em">
        ${_respLibre_(t.resp)?"▶ Tomar este ticket":"🔄 Reasignarme este ticket"}
      </button>` :
      (esMiTicket(t) && t.estado!=="cerrado" ?
        `<div style="text-align:center;margin-top:6px;font-size:11px;color:#1A7A4A;font-weight:600">✓ Asignado a ti</div>` : "")
    }
  </div>`;
}
function _respNormalizadoJS_(v){
  const s = String(v||'').trim();
  if(s==='' || s==='—' || s.toLowerCase()==='sin asignar') return null;
  return s;
}
async function apiPostConRespuesta(sheet, action, payload){
  if(payload && payload._isTakeTicket){
    try{
      const freshData = await apiGet('tickets');
      if(Array.isArray(freshData)){
        const tFresh = freshData.find(x => x.codigo === payload.codigo);
        if(tFresh){
          const respActualNorm = _respNormalizadoJS_(tFresh.resp);
          const respEsperadoNorm = _respNormalizadoJS_(payload._respEsperado);
          if(respEsperadoNorm === null && respActualNorm !== null){
            return {ok: false, error: 'TICKET_ALREADY_TAKEN', takenBy: respActualNorm};
          }
        }
      }
    }catch(e){ }
  }
  try{
    /* R3: apiPostAsync lee la respuesta real (ya lo tomó otra persona, CONFLICTO de versión, versión nueva) */
    if(!_mobOnline) return {ok:false, error:'OFFLINE', message:'Sin conexión.'};
    return await apiPostAsync(sheet, action, payload, 60000);
  } catch(e){
    return {ok: false, error: e.message};
  }
}
async function tomarTicket(codigo, e){
  if(e) e.stopPropagation();
  const t = tickets.find(x => x.codigo === codigo);
  if(!t) return;
  if(t.estado==='cerrado'||t.estado==='eliminado'){
    showToast('Ticket ya '+t.estado+' — no puede tomarse','error'); return;
  }
  if(esMiTicket(t)){
    showToast('Ya eres el responsable',''); return;
  }
  if(t._guardando || t._errGuardado || t._conflicto){
    showToast('Este ticket tiene un guardado pendiente. Espera o reinténtalo antes de tomarlo.',''); return;
  }
  if(!puedeTomar(t)){
    showToast('No tienes permiso para reasignar este ticket','error'); return;
  }
  const respAnterior = _limpiarNombre_(t.resp) || '—';
  const esSinAsignar = _respLibre_(t.resp);
  const msg = esSinAsignar
    ? '¿Tomar el ticket '+codigo+'?\n\n"'+t.titulo+'"\n\nQuedarás como responsable y se notificará a todos.'
    : '¿Tomar el ticket '+codigo+'?\n\n"'+t.titulo+'"\n\nResponsable actual: '+respAnterior+'\nQuedarás tú como nuevo responsable.';
  if(!confirm(msg)) return;
  if(t._histLigero && !(await _completarHistorialTicketMob(t))){
    showToast('⚠ No se pudo cargar el historial completo del ticket, así que no se guardó para no perder eventos. Intenta de nuevo.','error');
    return;
  }
  const estadoAntes = t.estado;
  const ahora = ts();
  t.resp   = _limpiarNombre_(session.nombre);   /* v2.4: se guarda normalizado */
  t.estado = (t.estado === 'abierto') ? 'progreso' : t.estado;
  t.historial = t.historial || [];
  t.historial.push({
    tipo:    '📋 Ticket tomado',
    desc:    session.nombre+' ('+session.rol+') se asignó este ticket.'
           + (esSinAsignar ? ' Estaba sin asignar.' : ' Responsable anterior: '+respAnterior+'.')
           + (estadoAntes!==t.estado ? ' Estado: '+estadoAntes+' → '+t.estado+'.' : ''),
    fecha:   ahora,
    usuario: session.nombre,
    color:   'blue'
  });
  const resultado = await apiPostConRespuesta('tickets','update',_payloadMob(t,{_isTakeTicket:true,_respEsperado:respAnterior}));
  /* v2.4: estas banderas eran de un solo uso pero quedaban pegadas al objeto
     en memoria y en la caché local; cualquier edición posterior del mismo
     ticket (estado, avance, piezas) viajaba marcada como "tomar ticket" y
     activaba en el servidor el bloqueo LockService y la validación de
     carrera con un responsable esperado ya obsoleto. */
  delete t._isTakeTicket;
  delete t._respEsperado;
  await apiPost('auditoria','insert',{
    ts:ahora, usuario:session.username, nombre:session.nombre, rol:session.rol,
    accion:'EDITAR', tipo:'Ticket', codigo:codigo,
    detalle:'Ticket tomado por '+session.nombre+'. Resp. anterior: '+respAnterior+' | App Móvil'
  });
  if(resultado.ok !== false){
    saveCache();
    renderTickets();
    renderDashboard();
    updateBadge();
    const sheet = document.getElementById('ticket-sheet');
    if(sheet && sheet.classList.contains('open')) openTicketSheet(codigo);
    showToast('✅ Ticket '+codigo+' asignado a ti. Notificando...','success');
  } else if(resultado.error === 'TICKET_ALREADY_TAKEN'){
    t.resp = respAnterior;
    t.estado = estadoAntes;
    renderTickets();
    showToast('⚠ '+resultado.takenBy+' tomó este ticket antes que tú.','error');
  } else if(resultado.error === 'CONFLICTO'){
    t.resp = respAnterior; t.estado = estadoAntes; t.historial.pop();
    _r3AplicarActual('tickets', resultado.actual);
    saveCache(); renderTickets(); renderDashboard();
    showToast('⚠ Otra persona modificó el ticket '+codigo+' al mismo tiempo. Se cargó la versión nueva: revisa y vuelve a tomarlo.','error',5000);
  } else {
    showToast('⚠ No se pudo asignar. '+_textoErr(resultado,'Verifica la conexión.'),'error');
  }
}
function renderTickets(){
  const list = document.getElementById("tickets-list");
  if(!list) return;
  let data = tickets.filter(t => t.estado !== "eliminado");
  if(filtroTkt !== "todos") data = data.filter(t => t.estado === filtroTkt);
  if(!data.length){
    list.innerHTML = sanitizeHTML(`<div class="empty"><div class="empty-icon">🎫</div><div class="empty-title">${filtroTkt==="todos"?"Sin tickets todavía":"Sin tickets en este estado"}</div></div>`);
    return;
  }
  const pg = _pagina('tickets', data, filtroTkt);
  list.innerHTML = sanitizeHTML(pg.items.map(t => tktCardHTML(t)).join("")) + _verMasHTML('tickets', pg.quedan, 0);
  updateBadge();
}
function filterTkt(f, el){
  filtroTkt = f;
  document.querySelectorAll("#tkt-filters .filter-btn").forEach(b => b.classList.remove("active"));
  if(el) el.classList.add("active");
  renderTickets();
}
function updateBadge(){
  const badge = document.getElementById("badge-tkt");
  if(!badge) return;
  const pendientes = tickets.filter(t =>
    t.estado !== "eliminado" && t.estado !== "cerrado" &&
    (session?.rol !== "tecnico" || esMiTicket(t) || _respLibre_(t.resp))
  ).length;
  badge.textContent = pendientes;
  badge.style.display = pendientes > 0 ? "flex" : "none";
}
/* v4.3: el historial de la hoja se dibuja aparte para poder reemplazarlo cuando
   llega el detalle completo (ticket_detail) sin mover el resto de la hoja. */
function _histSheetHTML(t, cargando, fallo){
  const total = (t._histLigero && t._histTotal) ? t._histTotal : (t.historial||[]).length;
  const aviso = cargando
    ? '<div id="sheet-hist-cargando" style="font-size:12px;color:#8A6A00;background:#FEF3C7;border-radius:8px;padding:8px 10px;margin-bottom:8px">⏳ Cargando el historial completo ('+_escHtml(total)+' eventos)…</div>'
    : (fallo ? '<div style="font-size:12px;color:#991B1B;background:#FEE2E2;border-radius:8px;padding:8px 10px;margin-bottom:8px">⚠ No se pudo cargar el historial completo. Se muestran los eventos más recientes.</div>' : '');
  return `
    <div style="margin-top:16px;font-size:11px;font-weight:600;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">
      Historial de seguimiento (${_escHtml(total)} eventos)
    </div>
    ${aviso}
    ${(t.historial||[]).slice().reverse().map(h=>{
      const bgColor=h.color==='green'?'#DCFCE7':h.color==='blue'?'#DBEAFE':h.color==='red'?'#FEE2E2':'#FEF3C7';
      const dotColor=h.color==='green'?'#166534':h.color==='blue'?'#1E40AF':h.color==='red'?'#991B1B':'#92400E';
      return '<div class="hist-item" style="background:'+_escHtml(bgColor)+';border-radius:8px;padding:8px 10px;margin-bottom:6px">'
        +'<div class="hist-dot '+( _escHtml(h.color||"navy"))+'" style="background:'+_escHtml(dotColor)+'"></div>'
        +'<div style="flex:1"><div class="hist-tipo" style="color:'+_escHtml(dotColor)+';font-weight:700">'+_escHtml(h.tipo||'')+'</div>'
        +'<div class="hist-desc" style="color:#374151;margin-top:2px">'+_escHtml(h.desc||'')+'</div>'
        +'<div class="hist-ts" style="color:#6B7280;margin-top:3px">'+_escHtml(fmtFechaPa(h.fecha,true))+(_escHtml(h.usuario?' · '+h.usuario:''))+'</div></div>'
        +'</div>';
    }).join("")||'<div style="font-size:12px;color:var(--text3)">Sin historial registrado</div>'}
  `;
}
function openTicketSheet(codigo){
  const t = tickets.find(x => x.codigo === codigo);
  if(!t) return;
  document.getElementById("sheet-tkt-title").textContent = t.titulo;
  document.getElementById("sheet-tkt-code").textContent = `${t.codigo} · ${t.tipo||"ticket"}`;
  const estadoEl = document.getElementById("sheet-tkt-estado");
  estadoEl.textContent = t.estado; estadoEl.className = `badge b-${t.estado}`;
  const actNombre = t.activoNombre && t.activoNombre!=="—" ? t.activoNombre : null;
  let sheetHTML = `
    ${puedeTomar(t) ?
      `<button data-act="tomarTicket" data-arg="${_escHtml(t.codigo)}"
        style="width:100%;margin-bottom:14px;background:${_respLibre_(t.resp)?"#1B3A6B":"#8A6A00"};color:#fff;border:none;
               border-radius:10px;padding:13px;font-size:14px;font-weight:700;cursor:pointer">
        ${_respLibre_(t.resp)?"▶ Tomar este ticket":"🔄 Reasignarme este ticket"}
       </button>` :
      (esMiTicket(t) && t.estado!=="cerrado" ?
        `<div style="text-align:center;margin-bottom:12px;padding:10px;background:#DCFCE7;
                     border-radius:8px;font-size:12px;color:#166534;font-weight:700">
          ✓ Este ticket está asignado a ti
         </div>` : "")
    }
    <div style="display:flex;gap:10px;margin-bottom:20px">
      <button class="action-btn" data-act="quickEstado" data-arg="${_escHtml(t.codigo)}"><span class="action-icon">🔄</span><span>Estado</span></button>
      <button class="action-btn" data-act="quickAvance" data-arg="${_escHtml(t.codigo)}"><span class="action-icon">📊</span><span>Avance</span></button>
      <button class="action-btn" data-act="quickEdit" data-arg="${_escHtml(t.codigo)}"><span class="action-icon">✏️</span><span>Editar</span></button>
      <button class="action-btn" data-act="quickPiezas" data-arg="${_escHtml(t.codigo)}"><span class="action-icon">🛒</span><span>Piezas</span></button>
    </div>
    <div class="det-field"><div class="det-field-label">Responsable</div><div class="det-field-val">${_escHtml(t.resp||"—")}</div></div>
    <div class="det-field"><div class="det-field-label">Prioridad</div><div class="det-field-val"><span class="badge b-${_escHtml(t.prior)}">${_escHtml(t.prior||'')}</span></div></div>
    <div class="det-field"><div class="det-field-label">Estado</div><div class="det-field-val"><span class="badge b-${_escHtml(t.estado)}">${_escHtml(t.estado||'')}</span></div></div>
    <div class="det-field"><div class="det-field-label">Avance</div><div class="det-field-val">${_escHtml(t.avance||0)}%</div></div>
    ${t.dead&&t.dead!=="—"?`<div class="det-field"><div class="det-field-label">Deadline</div><div class="det-field-val">${_escHtml(t.dead)}</div></div>`:""}
    ${actNombre?`<div class="det-field"><div class="det-field-label">Activo vinculado</div><div class="det-field-val">📦 ${_escHtml(actNombre)}</div></div>`:""}
    ${t.desc?`<div class="det-field"><div class="det-field-label">Descripción</div><div class="det-field-val" style="white-space:pre-wrap">${_escHtml(t.desc)}</div></div>`:""}
    <div id="sheet-hist">${_histSheetHTML(t, !!t._histLigero, false)}</div>
  `;
  document.getElementById("sheet-body").innerHTML = sanitizeHTML(sheetHTML);
  document.getElementById("sheet-overlay").classList.add("open");
  document.getElementById("ticket-sheet").classList.add("open");
  window._sheetTktCodigo = codigo;
  // v4.3: la lista trae el historial recortado; el detalle completo se pide al abrir.
  if(t._histLigero){
    _completarHistorialTicketMob(t).then(ok=>{
      const caja = document.getElementById("sheet-hist");
      const abierta = document.getElementById("ticket-sheet").classList.contains("open") && window._sheetTktCodigo===codigo;
      if(!abierta || !caja) return;
      caja.innerHTML = sanitizeHTML(_histSheetHTML(t, false, !ok));
      if(!ok) showToast('No se pudo cargar el historial completo','error');
    });
  }
}
function closeSheet(){
  window._sheetTktCodigo = null;
  document.getElementById("sheet-overlay").classList.remove("open");
  document.getElementById("ticket-sheet").classList.remove("open");
}
let _mtFotosActuales = [];
let _mtFotosQuitar = []; // urls que el admin quitó (el servidor exige _fotosQuitar)
function _fotoEstaBloqueadaMobile(foto){
  return foto && foto.usuario === 'Portal público';
}
function _renderGaleriaFotosMobile(fotosRaw, readOnly){
  let fotos = fotosRaw;
  if(typeof fotos === 'string'){ try{ fotos = JSON.parse(fotos); }catch(e){ fotos = []; } }
  if(!Array.isArray(fotos)) fotos = [];
  _mtFotosActuales = fotos;
  const list = document.getElementById('mt-fotos-list');
  let fotosHTML = fotos.length ? fotos.map((f,i)=>{
    const bloqueada = _fotoEstaBloqueadaMobile(f);
    return `<div style="display:flex;align-items:center;gap:8px;background:#EFF6FF;border-left:3px solid #1B3A6B;border-radius:8px;padding:8px 10px;font-size:12px;color:#1B3A6B;">
      <div style="flex:1;min-width:0">
        ${bloqueada?'🔒 ':'📷 '}<a href="${_escHtml(_safeUrl(f.url))}" target="_blank" style="color:#1B3A6B;font-weight:600">Ver foto ↗</a>
        ${_escHtml(f.nota?' — '+f.nota:'')}
        <div style="font-size:10px;color:#666;margin-top:2px">${_escHtml(fmtFechaPa(f.fecha,true))}${_escHtml(f.usuario?' · '+f.usuario:'')}</div>
      </div>
      ${(!readOnly && !bloqueada && session && session.rol==='admin')?`<button type="button" class="btn-secondary" data-act="quitarFotoTicketMobile" data-arg="${i}" style="padding:4px 8px;font-size:12px;width:auto;flex:none;">🗑</button>`:''}
    </div>`;
  }).join('') : '<div style="font-size:11px;color:#666;">Sin fotos todavía.</div>';
  list.innerHTML = sanitizeHTML(fotosHTML);
  document.getElementById('mt-fotos-limite-note').style.display = fotos.length>=5 ? 'block' : 'none';
  const addBtn = document.getElementById('mt-fotos-add-btn');
  if(addBtn) addBtn.style.display = (fotos.length>=5 || readOnly) ? 'none' : '';
}
function quitarFotoTicketMobile(index){
  if(_fotoEstaBloqueadaMobile(_mtFotosActuales[index])) return;
  const _q=_mtFotosActuales.splice(index,1)[0];
  if(_q && _q.url) _mtFotosQuitar.push(_q.url);
  _renderGaleriaFotosMobile(_mtFotosActuales, false);
}
let _mmFotosActuales = [];
function _renderGaleriaFotosMant(){
  const list = document.getElementById('mm-fotos-list');
  if(!list) return;
  let fotosHTML = _mmFotosActuales.length ? _mmFotosActuales.map((f,i)=>`
    <div style="display:flex;align-items:center;gap:8px;background:#FFF3D6;border-left:3px solid #B8960C;border-radius:8px;padding:8px 10px;font-size:12px;color:#7A5C0A;">
      <div style="flex:1;min-width:0">
        📷 <a href="${_escHtml(_safeUrl(f.url))}" target="_blank" style="color:#7A5C0A;font-weight:600">Ver foto ↗</a>
        ${_escHtml(f.nota?' — '+f.nota:'')}
      </div>
      <button type="button" class="btn-secondary" data-act="quitarFotoMantenimientoMobile" data-arg="${i}" style="padding:4px 8px;font-size:12px;width:auto;flex:none;">🗑</button>
    </div>`).join('') : '<div style="font-size:11px;color:#666;">Sin fotos todavía.</div>';
  list.innerHTML = sanitizeHTML(fotosHTML);
  document.getElementById('mm-fotos-limite-note').style.display = _mmFotosActuales.length>=3 ? 'block' : 'none';
  const addBtn = document.getElementById('mm-fotos-add-btn');
  if(addBtn) addBtn.style.display = _mmFotosActuales.length>=3 ? 'none' : '';
}
function quitarFotoMantenimientoMobile(index){
  _mmFotosActuales.splice(index,1);
  _renderGaleriaFotosMant();
}
function _comprimirImagenMobile(file, maxDim=1600, calidad=0.72){
  return new Promise((resolve,reject)=>{
    if(!file.type || !file.type.startsWith('image/')){
      resolve(file);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let {width, height} = img;
      if(width > maxDim || height > maxDim){
        const ratio = Math.min(maxDim/width, maxDim/height);
        width = Math.round(width*ratio);
        height = Math.round(height*ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob)=>{
        if(!blob){ resolve(file); return; }
        resolve(new File([blob], file.name.replace(/\.\w+$/, '.jpg'), {type:'image/jpeg'}));
      }, 'image/jpeg', calidad);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}
const AVISO_FOTO_PRIVACIDAD = '📷 Fotografía solo el equipo o el problema. No incluyas personas ni documentos con datos personales.';
function _avisoFotoPrivacidad(){ try{ showToast(AVISO_FOTO_PRIVACIDAD, ''); }catch(e){} }

function agregarFotoMantenimientoMobile(){
  if(_mmFotosActuales.length >= 3){ showToast('Ya hay 3 fotos en este evento, el máximo permitido.','error'); return; }
  const input = document.createElement('input');
  _avisoFotoPrivacidad();
  input.type = 'file';
  input.accept = 'image/*';
  input.capture = 'environment';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = async () => {
    const file = input.files[0];
    document.body.removeChild(input);
    if(!file) return;
    if(file.size > 10*1024*1024){ showToast('La imagen no puede superar 10MB','error'); return; }
    const btn = document.getElementById('mm-fotos-add-btn');
    if(btn){ btn.disabled=true; btn.textContent='⏳ Comprimiendo...'; }
    try{
      const fileComprimido = await _comprimirImagenMobile(file);
      if(btn) btn.textContent='⏳ Subiendo...';
      const base64full = await new Promise((res,rej)=>{
        const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=()=>rej(new Error('Error leyendo archivo')); r.readAsDataURL(fileComprimido);
      });
      const base64data = base64full.split(',')[1];
      const data = await apiPostAsync(null,'uploadFoto',{
        base64:base64data, mimeType:fileComprimido.type, nombreArchivo:fileComprimido.name,
        modulo:'Activos', codigoRegistro: activoDetalle?.codigo||'',
        _sessionToken: session?session.token:null
      }, 60000);
      if(data && data.url){
        const nota = prompt('Nota corta para esta foto (opcional):','') || '';
        _mmFotosActuales.push({ url:data.url, fecha:ts(), usuario:session.nombre, nota:nota.trim().slice(0,200) });
        _renderGaleriaFotosMant();
        showToast('✅ Foto agregada','success');
      }else if(data && data.error==='TIMEOUT'){
        showToast('⏱ La subida tardó demasiado. Verifica tu señal y vuelve a intentar.','error');
      }else{
        showToast('Error al subir: '+_msgServidor(data),'error');
      }
    }catch(e){
      showToast('Error: '+e.message,'error');
    }finally{
      if(btn){ btn.disabled=false; btn.textContent='📷 Tomar / agregar foto'; }
    }
  };
  input.click();
}
function agregarFotoTicketMobile(){
  if(_mtFotosActuales.length >= 5){ showMobToast('Ya hay 5 fotos en este ticket, el máximo permitido.'); return; }
  const input = document.createElement('input');
  _avisoFotoPrivacidad();
  input.type = 'file';
  input.accept = 'image/*';
  input.capture = 'environment';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = async () => {
    const file = input.files[0];
    document.body.removeChild(input);
    if(!file) return;
    if(file.size > 10*1024*1024){ showMobToast('La imagen no puede superar 10MB'); return; }
    const btn = document.getElementById('mt-fotos-add-btn');
    if(btn){ btn.disabled=true; btn.textContent='⏳ Comprimiendo...'; }
    try{
      const fileComprimido = await _comprimirImagenMobile(file);
      if(btn) btn.textContent='⏳ Subiendo...';
      const base64full = await new Promise((res,rej)=>{
        const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=()=>rej(new Error('Error leyendo archivo')); r.readAsDataURL(fileComprimido);
      });
      const base64data = base64full.split(',')[1];
      const data = await apiPostAsync(null,'uploadFoto',{
        base64:base64data, mimeType:fileComprimido.type, nombreArchivo:fileComprimido.name,
        modulo:'Tickets', codigoRegistro: document.getElementById('mt-id').value||'',
        _sessionToken: session?session.token:null
      }, 60000);
      if(data && data.url){
        const nota = prompt('Nota corta para esta foto (opcional):','') || '';
        _mtFotosActuales.push({
          url:data.url, fecha:ts(), usuario:session.nombre,
          estado:document.getElementById('mt-estado').value||'', nota:nota.trim().slice(0,200)
        });
        _renderGaleriaFotosMobile(_mtFotosActuales, false);
        showMobToast('✅ Foto agregada');
      }else if(data && data.error==='TIMEOUT'){
        showMobToast('⏱ La subida tardó demasiado. Verifica tu señal y vuelve a intentar.');
      }else{
        showMobToast('Error al subir: '+_msgServidor(data));
      }
    }catch(e){
      showMobToast('Error: '+e.message);
    }finally{
      if(btn){ btn.disabled=false; btn.textContent='📷 Agregar foto'; }
    }
  };
  input.click();
}
function quickEstado(codigo){
  const t=tickets.find(x=>x.codigo===codigo);if(!t)return;
  if(_bloqueadoPorPendienteMob(t)){ closeSheet(); return; }
  _completarHistorialTicketMob(t);
  closeSheet();
  const overlay=document.getElementById("modal-overlay");
  const modal=document.getElementById("modal-ticket");
  document.getElementById("modal-title").textContent="Cambiar estado";
  document.getElementById("mt-id").value=codigo;
  document.getElementById("mt-titulo").value=t.titulo;
  document.getElementById("mt-tipo").value=t.tipo||"incidencia";
  document.getElementById("mt-prior").value=t.prior||"importante";
  document.getElementById("mt-estado").value=t.estado||"abierto";
  document.getElementById("mt-avance").value=t.avance||0;
  document.getElementById("mt-avance-val").textContent=t.avance||0;
  document.getElementById("mt-dead").value=t.dead!=="—"?t.dead||"":"";
  document.getElementById("mt-desc").value=t.desc||"";
  _mtFotosQuitar=[];
  _renderGaleriaFotosMobile(t.fotos, false);
  _resetMobPiezasTicket();
  _mtLimpiarBloqueRecepcion();
  document.getElementById("mt-motivo-wrap").style.display="block";
  document.getElementById("mt-motivo").value="";
  document.getElementById("mt-save-btn").textContent="Guardar cambios";
  overlay.classList.add("open");
  modal.classList.add("open");
  _mtActualizarBloqueDevolucion();
  setTimeout(()=>document.getElementById("mt-estado").focus(),300);
}
function quickAvance(codigo){
  const t=tickets.find(x=>x.codigo===codigo);if(!t)return;
  if(_bloqueadoPorPendienteMob(t)){ closeSheet(); return; }
  _completarHistorialTicketMob(t);
  closeSheet();
  document.getElementById("modal-title").textContent="Actualizar avance";
  document.getElementById("mt-id").value=codigo;
  document.getElementById("mt-titulo").value=t.titulo;
  document.getElementById("mt-tipo").value=t.tipo||"incidencia";
  document.getElementById("mt-prior").value=t.prior||"importante";
  document.getElementById("mt-estado").value=t.estado||"abierto";
  document.getElementById("mt-avance").value=t.avance||0;
  document.getElementById("mt-avance-val").textContent=t.avance||0;
  document.getElementById("mt-dead").value=t.dead!=="—"?t.dead||"":"";
  document.getElementById("mt-desc").value=t.desc||"";
  _mtFotosQuitar=[];
  _renderGaleriaFotosMobile(t.fotos, false);
  _resetMobPiezasTicket();
  _mtLimpiarBloqueRecepcion();
  document.getElementById("mt-motivo-wrap").style.display="block";
  document.getElementById("mt-motivo").value="";
  document.getElementById("mt-save-btn").textContent="Guardar cambios";
  _mtActualizarBloqueDevolucion();
  document.getElementById("modal-overlay").classList.add("open");
  document.getElementById("modal-ticket").classList.add("open");
}
function quickEdit(codigo){
  closeSheet();
  openEditTicket(codigo);
}
function quickPiezas(codigo){
  closeSheet();
  openEditTicket(codigo);
  setTimeout(()=>{
    const chk = document.getElementById("mt-necesita-piezas");
    if(chk){ chk.checked = true; toggleMobPiezasTicket(true); }
    document.getElementById("mt-piezas-desc")?.focus();
  }, 250);
}
function openNuevoTicket(){
  document.getElementById("modal-title").textContent="Nuevo ticket";
  document.getElementById("mt-id").value="";
  document.getElementById("mt-titulo").value="";
  document.getElementById("mt-tipo").value="incidencia";
  document.getElementById("mt-prior").value="importante";
  document.getElementById("mt-estado").value="abierto";
  document.getElementById("mt-avance").value=0;
  document.getElementById("mt-avance-val").textContent=0;
  document.getElementById("mt-dead").value="";
  document.getElementById("mt-desc").value="";
  _mtFotosQuitar=[];
  _renderGaleriaFotosMobile([], false);
  _resetMobPiezasTicket();
  _mtLimpiarBloqueRecepcion();
  document.getElementById("mt-piezas-nota-activo").textContent="";
  document.getElementById("mt-motivo-wrap").style.display="none";
  document.getElementById("mt-save-btn").textContent="Crear ticket";
  const sel=document.getElementById("mt-activo");
  sel.innerHTML='<option value="">— Sin activo —</option>'+activos.filter(a=>a.estado!=="eliminado"&&!a._guardando&&!a._temporal&&!a._errGuardado).map(a=>`<option value="${_escHtml(a.codigo)}">${_escHtml(a.codigo)} — ${_escHtml(a.nombre)}</option>`).join("");
  _mtActualizarBloqueRecepcion();
  const respSel=document.getElementById("mt-resp");
  if(respSel){
    const usersActivos=responsablesLista.filter(u=>u.estado!=="inactivo");
    respSel.innerHTML='<option value="Sin asignar">— Sin asignar —</option>'+usersActivos.map(u=>`<option value="${_escHtml(u.nombre)}">${_escHtml(u.nombre)} (${u.rol==="admin"?"Admin":"Técnico"})</option>`).join("");
  }
  document.getElementById("modal-overlay").classList.add("open");
  document.getElementById("modal-ticket").classList.add("open");
}
function openEditTicket(codigo){
  const t=tickets.find(x=>x.codigo===codigo);if(!t)return;
  _r3Abrir('tickets',codigo);
  if(_bloqueadoPorPendienteMob(t)){ closeSheet(); return; }
  _completarHistorialTicketMob(t);
  document.getElementById("modal-title").textContent="Editar ticket";
  document.getElementById("mt-id").value=codigo;
  document.getElementById("mt-titulo").value=t.titulo||"";
  const respSelE=document.getElementById("mt-resp");
  if(respSelE){
    const usersActivosE=responsablesLista.filter(u=>u.estado!=="inactivo");
    respSelE.innerHTML='<option value="Sin asignar">— Sin asignar —</option>'+usersActivosE.map(u=>`<option value="${_escHtml(u.nombre)}">${_escHtml(u.nombre)} (${u.rol==="admin"?"Admin":"Técnico"})</option>`).join("");
    respSelE.value=t.resp||"Sin asignar";
  }
  document.getElementById("mt-tipo").value=t.tipo||"incidencia";
  document.getElementById("mt-prior").value=t.prior||"importante";
  document.getElementById("mt-estado").value=t.estado||"abierto";
  document.getElementById("mt-avance").value=t.avance||0;
  document.getElementById("mt-avance-val").textContent=t.avance||0;
  document.getElementById("mt-dead").value=t.dead&&t.dead!=="—"?t.dead:"";
  document.getElementById("mt-desc").value=t.desc||"";
  _mtFotosQuitar=[];
  _renderGaleriaFotosMobile(t.fotos, false);
  _resetMobPiezasTicket();
  _mtLimpiarBloqueRecepcion();
  { const notaAct = document.getElementById("mt-piezas-nota-activo"); if(notaAct) notaAct.textContent = t.activoId ? ' y también en la hoja de vida del activo vinculado ('+t.activoId+')' : ''; }
  document.getElementById("mt-motivo-wrap").style.display="block";
  document.getElementById("mt-motivo").value="";
  document.getElementById("mt-save-btn").textContent="Guardar cambios";
  const sel=document.getElementById("mt-activo");
  sel.innerHTML='<option value="">— Sin activo —</option>'+activos.filter(a=>a.estado!=="eliminado"&&!a._guardando&&!a._temporal&&!a._errGuardado).map(a=>`<option value="${_escHtml(a.codigo)}">${_escHtml(a.codigo)} — ${_escHtml(a.nombre)}</option>`).join("");
  sel.value=t.activoId||"";
  _mtActualizarBloqueRecepcion();
  _mtActualizarBloqueDevolucion();
  document.getElementById("modal-overlay").classList.add("open");
  document.getElementById("modal-ticket").classList.add("open");
}
// Recepción del equipo en el ticket. Mismos nombres de campo que en la versión
// web, para que un historial creado desde el celular se lea igual allá.
function _mtActualizarBloqueRecepcion(){
  const wrap = document.getElementById('mt-recep-wrap');
  if(!wrap) return;
  const esEdicion = !!document.getElementById('mt-id')?.value;
  const esMant    = document.getElementById('mt-tipo')?.value === 'mantenimiento';
  // Al CREAR solo aplica si el ticket es de mantenimiento. Al EDITAR, siempre.
  const mostrar = esEdicion || esMant;
  wrap.style.display = mostrar ? 'block' : 'none';
  if(!mostrar) return;

  const actCod = document.getElementById('mt-activo')?.value || '';
  const datos  = document.getElementById('mt-recep-datos');
  const sub    = document.getElementById('mt-recep-sub');
  // Sin activo vinculado el equipo no pertenece al inventario: se describe a mano.
  if(datos) datos.style.display = actCod ? 'none' : 'block';
  if(sub) sub.textContent = actCod
    ? 'Queda en el historial del equipo y en el correo de ingreso a IT.'
    : 'Este ticket no tiene activo vinculado: describa el equipo aquí. La constancia queda en el historial del ticket.';
  if(actCod){
    const a = activos.find(x=>x.codigo===actCod);
    const n = document.getElementById('mt-recep-nombre');
    const e = document.getElementById('mt-recep-email');
    if(a && n && !n.value) n.value = (a.asignado && a.asignado!=='—') ? a.asignado : '';
    if(a && e && !e.value) e.value = a.asignadoEmail || '';
  }
}

function _mtLimpiarBloqueRecepcion(){
  ['mt-recep-equipo','mt-recep-cond','mt-recep-nombre','mt-recep-email','mt-dev-nombre','mt-dev-cond']
    .forEach(id=>{const el=document.getElementById(id); if(el) el.value='';});
  const w=document.getElementById('mt-dev-wrap'); if(w) w.style.display='none';
}

// Bloque de devolución: solo al cerrar un ticket de mantenimiento cuyo equipo
// vinculado sigue en mantenimiento. Usa el ticket guardado (no el selector de
// activo), porque "Cambiar estado" no vuelve a llenar ese selector.
function _mtActualizarBloqueDevolucion(){
  const wrap = document.getElementById('mt-dev-wrap');
  if(!wrap) return;
  const t = tickets.find(x=>x.codigo===document.getElementById('mt-id')?.value);
  const act = (t && t.activoId) ? activos.find(a=>a.codigo===t.activoId) : null;
  const cierra = document.getElementById('mt-estado')?.value==='cerrado' && !!t && t.estado!=='cerrado';
  const esMant = document.getElementById('mt-tipo')?.value==='mantenimiento';
  const mostrar = cierra && esMant && !!act && act.estado==='mantenimiento';
  wrap.style.display = mostrar ? 'block' : 'none';
  if(mostrar){
    const n = document.getElementById('mt-dev-nombre');
    if(n && !n.value) n.value = (act.asignado && act.asignado!=='—') ? act.asignado : '';
  }
}

// Al cerrar un ticket de mantenimiento, el equipo vinculado sale de mantenimiento
// y queda la constancia de la devolución (el backend avisa a quien lo entregó).
// Mismos nombres de campo que en la versión web.
async function _devolverEquipoAlCerrarTicket(t, estadoAntes){
  if(t.estado!=='cerrado' || estadoAntes==='cerrado') return null;
  if(t.tipo!=='mantenimiento' || !t.activoId) return null;
  const act = activos.find(a=>a.codigo===t.activoId);
  if(!act || act.estado!=='mantenimiento') return null;
  if(!(await _completarActivoMob(act))) return {error:true};
  const otro = tickets.find(x=>x.codigo!==t.codigo && x.activoId===act.codigo && x.tipo==='mantenimiento' && !['cerrado','eliminado'].includes(x.estado));
  if(otro) return {sigue:true, otro:otro.codigo};
  const hist = parseHist(act.historial);
  const entradas = hist.filter(h=>h && h.tipo==='Entrada a Mantenimiento');
  const entrada = entradas.slice().reverse().find(h=>h.ticket===t.codigo) || entradas[entradas.length-1];
  const retira = document.getElementById('mt-dev-nombre')?.value.trim() || '';
  const cond   = document.getElementById('mt-dev-cond')?.value.trim() || '';
  const estadoPrevio = act.estado, histPrevio = act.historial;
  act.estado = 'activo';
  act.historial = [...hist, {
    tipo:'Salida de Mantenimiento',
    desc:`Equipo devuelto de mantenimiento al cerrarse el ticket ${t.codigo}. Nuevo estado: activo. Técnico: ${session.nombre} (app móvil).`
         + (retira ? ` Retirado por: ${retira}.` : '')
         + (cond   ? ` Condición al devolver: ${cond}.` : ''),
    tecnico:session.nombre, emailResp:(entrada && entrada.emailResp) || '',
    devueltoANombre:retira, condicion:cond, asignadoA:act.asignado||'—', ticket:t.codigo,
    fecha:ts(), usuario:session.nombre, color:'green'
  }];
  const res = await apiPostAsync('activos','update',_payloadMob(act),60000);
  if(!res || res.ok===false){ act.estado = estadoPrevio; act.historial = histPrevio; return {error:true}; }
  await apiPost("auditoria","insert",{ts:ts(),usuario:session.username,nombre:session.nombre,rol:session.rol,accion:"EDITAR",tipo:"Activo",codigo:act.codigo,detalle:"Salida de mantenimiento al cerrar el ticket "+t.codigo+" | App Móvil"});
  return {devuelto:true, codigo:act.codigo};
}

function _mtLeerRecepcion(){
  if(document.getElementById('mt-recep-wrap')?.style.display !== 'block') return null;
  const nombre = (document.getElementById('mt-recep-nombre')?.value||'').trim();
  const email  = (document.getElementById('mt-recep-email')?.value||'').trim();
  const equipo = (document.getElementById('mt-recep-equipo')?.value||'').trim();
  const cond   = (document.getElementById('mt-recep-cond')?.value||'').trim();
  if(!nombre && !equipo) return null;
  return {nombre, email, equipo, cond};
}

function _leerSolicitudPiezasTicket(){
  const chk = document.getElementById("mt-necesita-piezas");
  if(!chk || !chk.checked) return null;
  const piezasDesc = document.getElementById("mt-piezas-desc")?.value.trim();
  const emailCompras = document.getElementById("mt-piezas-email")?.value.trim();
  const urgencia = document.getElementById("mt-piezas-urgencia")?.value || "normal";
  const presupuesto = parseFloat(document.getElementById("mt-piezas-presupuesto")?.value)||0;
  if(!piezasDesc){ showToast("Describe las piezas necesarias","error"); return undefined; }
  if(!emailCompras){ showToast("El correo del encargado de compras es obligatorio","error"); return undefined; }
  return {
    tipo: "Solicitud de Compra",
    desc: `Piezas: ${piezasDesc}. Urgencia: ${urgencia}. Presupuesto: $${presupuesto||"TBD"}. Solicita: ${session.nombre}. Email: ${emailCompras}.`,
    fecha: ts(), usuario: session.nombre, tec: session.nombre,
    piezas: piezasDesc, urgencia, presupuesto, emailCompras,
    estado: "pendiente", color: "red"
  };
}
async function _propagarSolicitudPiezasAlActivo(activoId, entry){
  if(!activoId) return;
  const a = activos.find(x=>x.codigo===activoId);
  if(!a) return;
  if(!(await _completarActivoMob(a))) return;
  a.historial = parseHist(a.historial);
  a.historial.push({...entry});
  await _r3Update('activos',a,[]);
}
let _mobSaveOverlay = null;
function mostrarGuardandoMob(mensaje){
  if(_mobSaveOverlay) return;
  const ov=document.createElement('div');
  ov.id='mob-save-overlay';
  ov.style.cssText='position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;'
    +'background:rgba(255,255,255,.78);backdrop-filter:blur(2px);';
  ov.innerHTML='<div style="background:#fff;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,.2);'
    +'padding:22px 26px;display:flex;align-items:center;gap:14px;font-size:14px;font-weight:600;color:#1C1C1C;max-width:80vw">'
    +'<div style="width:22px;height:22px;border:3px solid #E5E7EB;border-top-color:#1B3A6B;border-radius:50%;'
    +'animation:mobsaverot .8s linear infinite;flex-shrink:0"></div><div>'+(_escHtml(mensaje||'Guardando...'))
    +'<span style="display:block;font-weight:400;font-size:11px;color:#6B7280;margin-top:3px">'
    +'No cierres la app. Los correos se envían aparte.</span></div></div>'
    +'<style>@keyframes mobsaverot{to{transform:rotate(360deg)}}</style>';
  document.body.appendChild(ov);
  _mobSaveOverlay=ov;
}
function ocultarGuardandoMob(){
  if(_mobSaveOverlay){ _mobSaveOverlay.remove(); _mobSaveOverlay=null; }
}
/* v4.3 (B1/G1): guardado optimista. El botón se deshabilita con indicador desde el
   primer clic, la hoja se cierra de inmediato, la tarjeta muestra "⏳ Guardando…" y
   la confirmación llega en segundo plano. Si falla: "⚠ No se guardó · Reintentar" y
   el borrador (con el mismo _opId) se conserva en memoria. */
async function saveTicket(){
  if(window._savingTicket){ showToast('El ticket se está guardando, espera...',''); return; }
  if(!fvTodo('mticket')) return; // R2: reglas del servidor (esquemas)
  const _borMT = fvBorrador('mticket');
  const titulo=document.getElementById("mt-titulo").value.trim();
  if(!titulo){showToast("El título es obligatorio","error");return;}
  const solicitudPiezas = _leerSolicitudPiezasTicket();
  if(solicitudPiezas === undefined) return;
  const editId=document.getElementById("mt-id").value;
  const isEdit=editId!=="";
  if(isEdit && !document.getElementById("mt-motivo").value.trim()){
    showToast("El motivo es obligatorio","error");return;
  }
  // Reapertura: un ticket cerrado que vuelve a abierto/en progreso pide el motivo
  let motivoReap="";
  if(isEdit){
    const _tR=tickets.find(x=>x.codigo===editId);
    if(_tR && _tR.estado==="cerrado" && document.getElementById("mt-estado").value!=="cerrado"){
      motivoReap=document.getElementById("mt-reap-motivo").value.trim();
      if(motivoReap.length<5){
        _mtActualizarReapertura();
        _fvMarcar("mt-reap-motivo","Indica el motivo de la reapertura (mínimo 5 caracteres).");
        showToast("Falta el motivo de la reapertura.","error");
        document.getElementById("mt-reap-motivo").focus();
        return;
      }
      // R4b (G7): reabrir pide escribir el código del ticket
      if(!(await _g7PedirCodigo({titulo:"Reabrir ticket",texto:"Vas a reabrir el ticket cerrado «"+(_tR.titulo||editId)+"».",codigo:editId,boton:"Reabrir"}))) return;
    }
  }
  window._savingTicket = true;
  const btnGuardar = document.getElementById("mt-save-btn");
  _spinnerBtnMob(btnGuardar, true, isEdit?'Guardando…':'Creando…');
  try{
  if(isEdit){
    const motivo=document.getElementById("mt-motivo").value.trim();
    const t=tickets.find(x=>x.codigo===editId);if(!t)return;
    if(t._guardando){ showToast('Este ticket aún se está guardando. Espera un momento.',''); return; }
    if(_bloqueadoPorPendienteMob(t)) return;
    // La lista llega recortada (modo liviano): se completa el historial antes de
    // editar, para no mandar al servidor una copia parcial como si fuera completa.
    if(t._histLigero && !(await _completarHistorialTicketMob(t))){
      showToast('⚠ No se pudo cargar el historial completo del ticket, así que no se guardó para no perder eventos. Intenta de nuevo en unos segundos.','error');
      return;
    }
    const estadoAntes=t.estado;
    const respAntes=t.resp;
    const prev={...t, historial:(t.historial||[]).slice()};
    /* R3: versión y estado de partida = los de cuando se abrió el formulario */
    const _verAb=_r3VersionAbierta('tickets',editId,t), _baseAb=_r3BaseAbierta('tickets',editId,prev); _r3Cerrar('tickets',editId);
    t.titulo=titulo;
    t.resp=document.getElementById("mt-resp")?.value||t.resp;
    t.tipo=document.getElementById("mt-tipo").value;
    t.prior=document.getElementById("mt-prior").value;
    t.estado=document.getElementById("mt-estado").value;
    t.avance=parseInt(document.getElementById("mt-avance").value)||0;
    t.dead=document.getElementById("mt-dead").value||"—";
    t.desc=document.getElementById("mt-desc").value.trim();
    t.foto=_mtFotosActuales.length?_mtFotosActuales[0].url:"—";
    t.fotos=JSON.stringify(_mtFotosActuales);
    t.historial=(t.historial||[]).slice();
    const eventosM = [];
    if(estadoAntes !== t.estado) eventosM.push('Estado: '+estadoAntes+' → '+t.estado);
    if(respAntes !== t.resp) eventosM.push('Responsable: '+respAntes+' → '+t.resp);
    const colorM = t.estado==='cerrado'?'green':t.estado==='progreso'?'blue':'amber';
    t.historial.push({
      tipo: t.estado==='cerrado'?'✅ Ticket cerrado':t.estado==='progreso'?'🔧 En progreso':'📝 Actualización',
      desc: 'Motivo: '+motivo+'.'+(eventosM.length?' | '+eventosM.join(' · '):''),
      fecha:ts(), usuario:session.nombre, color:colorM
    });
    if(motivoReap){
      t.historial.push({
        tipo:'Reapertura', desc:'Reabierto por '+session.nombre+': '+motivoReap,
        motivo:motivoReap, estadoAnterior:estadoAntes, estadoNuevo:t.estado,
        fecha:ts(), usuario:session.nombre, color:'amber'
      });
    }
    const recepE = _mtLeerRecepcion();
    if(recepE && !t.activoId){
      t.historial.push({
        tipo: 'Recepción de equipo externo',
        desc: `Equipo recibido en IT que no pertenece al inventario: ${recepE.equipo||'sin descripción'}.`
              + (recepE.cond   ? ` Condición al recibirlo: ${recepE.cond}.` : '')
              + (recepE.nombre ? ` Entregado por: ${recepE.nombre}.` : '')
              + (recepE.email  ? ` Correo: ${recepE.email}.` : ''),
        equipoExterno:true, equipoDesc:recepE.equipo, condicion:recepE.cond,
        entregadoPorNombre:recepE.nombre, emailResp:recepE.email, tecnico:session.nombre,
        fecha:ts(), usuario:session.nombre, color:'amber'
      });
    }
    // El pedido de piezas va de ULTIMO: el backend mira el último evento del
    // historial para decidir si manda el correo al encargado de compras.
    if(solicitudPiezas) t.historial.push(solicitudPiezas);
    const payload=_payloadMob(t,{_fotosQuitar:_mtFotosQuitar.slice(), _opId:_generarOpId(), _version:_verAb});
    _mtFotosQuitar=[];
    t._guardando=true; delete t._errGuardado;
    const _g6c=_g6Diferir('mticket'); // R4b (G6)
    _borradoresMob.set('tkt:'+t.codigo,{g6c:_g6c,tipo:'edit',codigo:t.codigo,payload,prev,base:_baseAb,estadoAntes,motivo,solicitudPiezas,fvClave:'mticket',bor:_borMT});
    closeModal();
    renderTickets(); renderDashboard();
    _enviarTicketMob(t.codigo);
    return;
  }
  // ── Ticket nuevo ──
  const _sfxM = Date.now().toString(36).toUpperCase().slice(-4)
             + Math.random().toString(36).toUpperCase().slice(2,4);
  const code = 'TKT-P'+_sfxM;
  const aId=document.getElementById("mt-activo").value;
  const aNom=aId?(activos.find(a=>a.codigo===aId)||{nombre:"—"}).nombre:"—";
  const respSelected = document.getElementById("mt-resp")?.value || session.nombre;
  const histInicial=[{tipo:"Creación",desc:"Creado desde app móvil por "+session.nombre,fecha:ts(),usuario:session.nombre,color:"green"}];
  if(solicitudPiezas) histInicial.push(solicitudPiezas);
  const t={id:code,codigo:code,titulo,activoId:aId||"",activoNombre:aNom,resp:respSelected,tipo:document.getElementById("mt-tipo").value,prior:document.getElementById("mt-prior").value,estado:document.getElementById("mt-estado").value,avance:parseInt(document.getElementById("mt-avance").value)||0,dead:document.getElementById("mt-dead").value||"—",proy:"—",desc:document.getElementById("mt-desc").value.trim(),foto:_mtFotosActuales.length?_mtFotosActuales[0].url:"—",fotos:JSON.stringify(_mtFotosActuales),historial:histInicial,fechaCreacion:ts()};
  const recepM = _mtLeerRecepcion();
  const codigosAntes = new Set(tickets.map(x=>x.codigo));
  const payload=_payloadMob(t,{_opId:_generarOpId()});
  t._guardando=true; t._temporal=true;
  tickets.push(t);
  const _g6c=_g6Diferir('mticket'); // R4b (G6)
  _borradoresMob.set('tkt:'+code,{g6c:_g6c,tipo:'insert',codigo:code,payload,solicitudPiezas,recepM,aId,titulo,respSelected,codigosAntes,fvClave:'mticket',bor:_borMT});
  closeModal();
  renderTickets(); renderDashboard();
  _enviarTicketMob(code);
  }catch(err){
    showToast("⚠ Error al guardar: "+(err&&err.message?err.message:"desconocido"),"error");
  }finally{
    window._savingTicket = false;
    _spinnerBtnMob(btnGuardar, false);
  }
}
function _marcarErrorGuardadoMob(o, res, quien){
  delete o._guardando; o._errGuardado = true;
  // R2: el servidor rechazó datos (VALIDACION): se vuelve al formulario con lo escrito y los campos marcados
  let _vTipo=null;
  if(res && res.error==='VALIDACION'){
    _vTipo = _borradoresMob.has('tkt:'+o.codigo) ? 'tkt' : (_borradoresMob.has('act:'+o.codigo) ? 'act' : null);
    const _w = _vTipo ? _borradoresMob.get(_vTipo+':'+o.codigo) : null;
    if(_w && _w.fvClave) _w.validacion = res.campos || {}; else _vTipo=null;
  }
  if(typeof renderTickets==='function') { renderTickets(); renderDashboard(); renderActivos(); }
  showToast('⚠ No se guardó '+quien+': '+String(_msgServidor(res,'sin respuesta')).replace(/[.\s]+$/,'')+'. Toca «'+(_vTipo?'Corregir':'Reintentar')+'» en la tarjeta.','error',5000);
  if(_vTipo) _reabrirMobPorValidacion(_vTipo, o.codigo, true);
}
/* R2: reabre el formulario con el borrador y marca los campos que el servidor rechazó. */
function _reabrirMobPorValidacion(tipo, codigo, auto){
  const k=tipo+':'+codigo, w=_borradoresMob.get(k);
  if(!w || !w.validacion || !w.fvClave) return;
  if(auto && document.querySelector('#modal-ticket.open,#mob-modal-activo.open,#modal-mant.open,#ticket-sheet.open')) return;
  _borradoresMob.delete(k);
  const lista = tipo==='tkt' ? tickets : activos;
  const i = lista.findIndex(x=>x.codigo===codigo);
  if(i>=0){ if(w.prev) lista[i]=w.prev; else lista.splice(i,1); }
  saveCache(); renderTickets(); renderDashboard(); renderActivos(); updateBadge();
  try{
    if(w.fvClave==='mticket'){
      if(w.tipo==='edit') openEditTicket(codigo); else openNuevoTicket();
      try{ _mtFotosQuitar=(w.payload._fotosQuitar||[]).slice(); _renderGaleriaFotosMobile(JSON.parse(w.payload.fotos||'[]'), false); }catch(e){}
    }else if(w.fvClave==='mactivo'){
      if(w.tipo==='edit') openEditActivoSheet(codigo); else abrirNuevoActivoMobile();
    }else if(w.fvClave==='mmant'){
      activoDetalle = w.prev; openMantActivo();
    }
  }catch(e){ showToast('No se pudo reabrir el formulario.','error'); return; }
  setTimeout(()=>{ fvLlenar(w.fvClave, w.bor); fvAplicarServidor(w.fvClave, w.validacion); },250);
}
/* Segundo plano: envía el ticket (alta o edición) y muestra el resultado real. */
async function _enviarTicketMob(codigo){
  const w=_borradoresMob.get('tkt:'+codigo); if(!w) return;
  const t=tickets.find(x=>x.codigo===codigo); if(!t){ _borradoresMob.delete('tkt:'+codigo); return; }
  try{
    if(w.tipo==='edit'){
      const res = await apiPostAsync('tickets','update',w.payload,60000);
      if(res && res.ok===false && res.error==='CONFLICTO'){ _marcarConflictoMob(t,res,'tkt'); return; }
      if(!res || res.ok===false){ _marcarErrorGuardadoMob(t,res,'el ticket '+codigo); return; }
      _r3AplicarVersion(t,res);
      delete t._guardando; delete t._errGuardado; _g6Confirmado(w); _borradoresMob.delete('tkt:'+codigo);
      if(w.solicitudPiezas) await _propagarSolicitudPiezasAlActivo(t.activoId, w.solicitudPiezas);
      // Si el ticket de mantenimiento se cerró, el equipo vuelve a estar disponible.
      const dev = await _devolverEquipoAlCerrarTicket(t, w.estadoAntes);
      await apiPost("auditoria","insert",{ts:ts(),usuario:session.username,nombre:session.nombre,rol:session.rol,accion:"EDITAR",tipo:"Ticket",codigo:t.codigo,detalle:`Motivo: ${w.motivo}${w.solicitudPiezas?" | Solicitud de compra":""} | App Móvil`});
      saveCache(); renderTickets(); renderDashboard(); updateBadge();
      showToast("Ticket "+t.codigo+" actualizado"+(w.solicitudPiezas?" + solicitud de compra":"")+(dev&&dev.devuelto?" · equipo devuelto de mantenimiento":"")+" ✓","success");
      if(dev && dev.sigue) showToast("ℹ El equipo sigue en mantenimiento: tiene otro ticket abierto ("+dev.otro+")","");
      else if(dev && dev.error) showToast("⚠ El ticket se cerró, pero no se pudo devolver el equipo de mantenimiento. Edítelo y cámbiele el estado.","error");
      return;
    }
    // ── alta ──
    let resM = await apiPostAsync("tickets","insert",w.payload,60000);
    if(resM && resM.ok===false && resM.error==='TIMEOUT'){
      // Se BUSCA el ticket entre los códigos que no existían antes. Si aparece, se
      // trata como creado; si no, queda el reintento (mismo _opId: no duplica).
      let hallado=null;
      for(let i=0;i<2 && !hallado;i++){
        if(i) await new Promise(r=>setTimeout(r,5000));
        try{
          const raw = await apiGet("tickets");
          if(Array.isArray(raw) && raw.length){
            hallado = raw.find(x=>x && x.codigo && !w.codigosAntes.has(x.codigo)
                                 && x.titulo===w.titulo && (x.resp||"—")===(w.payload.resp||"—")) || null;
          }
        }catch(e){}
      }
      if(hallado) resM={ok:true,codigo:hallado.codigo};
    }
    if(!resM || resM.ok===false){ _marcarErrorGuardadoMob(t,resM,'el ticket nuevo'); return; }
    const codigoRealM = (resM && resM.codigo) ? resM.codigo : codigo;
    _g6Confirmado(w); _borradoresMob.delete('tkt:'+codigo);
    // si el sondeo ya trajo el ticket con su código real, se quita la copia duplicada
    tickets = tickets.filter(x=>x===t || x.codigo!==codigoRealM);
    t.codigo = codigoRealM; t.id = codigoRealM;
    delete t._guardando; delete t._temporal; delete t._errGuardado;
    saveCache(); renderTickets(); renderDashboard(); updateBadge();
    showToast(resM && resM.duplicadoEvitado
      ? "Ya estaba registrado como "+codigoRealM+" — no se duplicó"
      : "Ticket "+codigoRealM+" creado ✓","success");
    const recepM=w.recepM, aId=w.aId, titulo=w.titulo, respSelected=w.respSelected, solicitudPiezas=w.solicitudPiezas;
    // Vincular el activo con el código real y, si el ticket es de mantenimiento,
    // dejar constancia de que el equipo entró a custodia de IT.
    if(aId){
      const act = activos.find(a=>a.codigo===aId);
      if(act && await _completarActivoMob(act)){
        act.historial = parseHist(act.historial);
        act.historial.push({tipo:'Ticket vinculado',desc:codigoRealM+': '+titulo,fecha:ts(),usuario:session.nombre,color:'blue'});
        if(t.tipo==='mantenimiento'){
          act.estado = 'mantenimiento';
          act.historial.push({
            tipo:      'Entrada a Mantenimiento',
            desc:      `Equipo ingresado a IT por el ticket ${codigoRealM}: ${titulo} (app móvil).`
                       + (recepM && recepM.nombre ? ` Entregado por: ${recepM.nombre}.` : '')
                       + ' Equipo estará en el Departamento de Tecnología hasta ser devuelto.',
            tecnico:   (respSelected && respSelected!=='Sin asignar') ? respSelected : session.nombre,
            emailResp: (recepM && recepM.email) || act.asignadoEmail || '',
            entregadoPorNombre: (recepM && recepM.nombre) || '',
            asignadoA: act.asignado||'—',
            ticket:    codigoRealM,
            fecha:     ts(), usuario: session.nombre, color: 'amber'
          });
        }
        await _r3Update('activos',act,['estado']);
      }
    }
    // Sin activo vinculado la constancia vive en el ticket. Se manda como
    // ACTUALIZACION posterior al alta: el backend solo revisa el último evento
    // al actualizar, no al insertar, así que el correo a compras no saldría.
    if(!aId){
      const evM = [];
      if(recepM){
        evM.push({
          tipo: 'Recepción de equipo externo',
          desc: `Equipo recibido en IT que no pertenece al inventario: ${recepM.equipo||'sin descripción'}.`
                + (recepM.cond   ? ` Condición al recibirlo: ${recepM.cond}.` : '')
                + (recepM.nombre ? ` Entregado por: ${recepM.nombre}.` : '')
                + (recepM.email  ? ` Correo: ${recepM.email}.` : ''),
          equipoExterno:true, equipoDesc:recepM.equipo, condicion:recepM.cond,
          entregadoPorNombre:recepM.nombre, emailResp:recepM.email, tecnico:session.nombre,
          fecha:ts(), usuario:session.nombre, color:'amber'
        });
      }
      if(solicitudPiezas){
        // Se saca del alta y se vuelve a poner de último: así no se duplica y
        // es el evento que dispara el correo a compras.
        t.historial = t.historial.filter(h=>h!==solicitudPiezas);
        evM.push(solicitudPiezas);
      }
      if(evM.length){
        t.historial = t.historial.concat(evM);
        const r2 = await apiPostAsync('tickets','update',_payloadMob(t),60000);
        if(!r2 || r2.ok===false) showToast('⚠ El ticket se creó, pero no se registró la constancia de recepción o la solicitud de compra. Edítelo y vuelva a registrarla.','error',6000);
      }
    }
    if(solicitudPiezas) await _propagarSolicitudPiezasAlActivo(t.activoId, solicitudPiezas);
    await apiPost("auditoria","insert",{ts:ts(),usuario:session.username,nombre:session.nombre,rol:session.rol,accion:"CREAR",tipo:"Ticket",codigo:codigoRealM,detalle:"Creado desde app móvil: "+titulo+(solicitudPiezas?" | Solicitud de compra":"")});
  }catch(err){
    _marcarErrorGuardadoMob(t,{message:err&&err.message},'el ticket '+codigo);
  }
}
function closeModal(){
  document.getElementById("modal-overlay").classList.remove("open");
  document.getElementById("modal-ticket").classList.remove("open");
  try{ fvLimpiar("mticket"); const w=document.getElementById("mt-reap-wrap"); if(w) w.style.display="none"; }catch(e){}
}
function renderActivos(){
  const list=document.getElementById("activos-list");
  let data=activos.filter(a=>a.estado!=="eliminado");
  if(filtroAct!=="todos") data=data.filter(a=>a.estado===filtroAct);
  if(!data.length){list.innerHTML=sanitizeHTML(`<div class="empty"><div class="empty-icon">📦</div><div class="empty-title">Sin activos</div></div>`);return;}
  const pg=_pagina('activos',data,filtroAct);
  const activosHTML=pg.items.map(a=>`
    <div class="activo-card" data-act="openActivoDetalle" data-arg="${_escHtml(a.codigo)}">
      <div class="activo-card-head">
        <div class="activo-icon">${_escHtml(TIPO_ICON[a.tipo]||"📦")}</div>
        <div style="flex:1;min-width:0">
          <div class="activo-name">${_escHtml(a.nombre)}</div>
          <div class="activo-code">${_escHtml(a.codigo)}</div>
        </div>
        <span class="badge b-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span>
      </div>
      <div class="activo-info">
        <span>📍 ${_escHtml(a.ubicacion||"—")}</span>
        <span>👤 ${_escHtml(a.asignado||"—")}</span>
        ${a.garantia&&a.garantia!=="—"?`<span>🛡️ ${_escHtml(a.garantia)}</span>`:""}
      </div>
      ${_marcaGuardadoMob(a,'act')}
    </div>`).join("");
  list.innerHTML=sanitizeHTML(activosHTML)+_verMasHTML('activos',pg.quedan,0);
}
function filterAct(f,el){
  filtroAct=f;
  document.querySelectorAll("#scr-inventario .filter-btn").forEach(b=>b.classList.remove("active"));
  el.classList.add("active");
  renderActivos();
}
function openActivoDetalle(codigo){
  const a=activos.find(x=>x.codigo===codigo);if(!a)return;
  activoDetalle=a;
  document.getElementById("sheet-tkt-title").textContent=a.nombre;
  document.getElementById("sheet-tkt-code").textContent=`${a.codigo} · ${a.tipo}`;
  const estadoEl=document.getElementById("sheet-tkt-estado");
  estadoEl.textContent=a.estado;estadoEl.className=`badge b-${a.estado}`;
  const campos=[["Marca / Modelo",`${a.marca||"—"} ${a.modelo||""}`],["N.° de serie",a.serial||"—"],["Ubicación",a.ubicacion||"—"],["Asignado a",a.asignado||"—"],["Departamento",a.depto||"—"],["Garantía hasta",a.garantia||"—"],["Valor",`$${(a.valor||0).toLocaleString()}`]];
  const tktsVinculados=tickets.filter(t=>t.activoId===codigo);
  document.getElementById("sheet-body").innerHTML=`
    <div style="display:flex;gap:10px;margin-bottom:20px">
      <button class="action-btn" data-act="openMantActivo"><span class="action-icon">🔧</span><span>Mantenimiento</span></button>
      <button class="action-btn" data-act="openEditActivoSheet" data-arg="${_escHtml(codigo)}"><span class="action-icon">✏️</span><span>Editar</span></button>
    </div>
    ${campos.map(([l,v])=>`<div class="det-field"><div class="det-field-label">${_escHtml(l)}</div><div class="det-field-val">${_escHtml(v)}</div></div>`).join("")}
    <div style="margin-top:16px;font-size:11px;font-weight:600;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">Tickets vinculados (${tktsVinculados.length})</div>
    ${tktsVinculados.length?tktsVinculados.map(t=>`<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border)">
      <span style="font-family:monospace;font-size:11px;color:var(--text3)">${_escHtml(t.codigo)}</span>
      <span style="flex:1;font-size:13px">${_escHtml(t.titulo)}</span>
      <span class="badge b-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span>
    </div>`).join(""):`<div style="font-size:12px;color:var(--text3)">Sin tickets vinculados</div>`}
    <div style="margin-top:16px;font-size:11px;font-weight:600;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">Historial (${(a.historial||[]).length})</div>
    ${(a.historial||[]).map(h=>`<div class="hist-item">
      <div class="hist-dot ${_escHtml(h.color||"navy")}"></div>
      <div><div class="hist-tipo">${_escHtml(h.tipo)}</div><div class="hist-desc">${_escHtml(h.desc)}</div><div class="hist-ts">${_escHtml(fmtFechaPa(h.fecha,true))}</div></div>
    </div>`).join("")||`<div style="font-size:12px;color:var(--text3)">Sin historial</div>`}
  `;
  document.getElementById("sheet-overlay").classList.add("open");
  document.getElementById("ticket-sheet").classList.add("open");
}
// Estado que tenía el activo al abrir la ficha, para distinguir un cruce real
// de custodia de un guardado cualquiera. Mismos nombres de campo que en la
// versión web, para que un historial creado desde el celular se lea igual allá.
let _mobEaEstadoOriginal = null;

// F6: un activo en descarte solo lo saca el administrador, con motivo (el servidor lo vuelve a comprobar)
function _mobEaActualizarDescarte(){
  const sel=document.getElementById('mob-ea-estado'); if(!sel) return;
  const enDescarte = _mobEaEstadoOriginal==='descarte' || _mobEaEstadoOriginal==='eliminado'; // v15
  const admin = !!(session && session.rol==='admin');
  ['activo','disponible','mantenimiento'].forEach(v=>{ const op=sel.querySelector('option[value="'+v+'"]'); if(op){ op.hidden=enDescarte&&!admin; op.disabled=enDescarte&&!admin; } });
  const nota=document.getElementById('mob-ea-descarte-nota'), mw=document.getElementById('mob-ea-descarte-motivo-wrap');
  const pideMotivo = enDescarte && admin && sel.value!==_mobEaEstadoOriginal;
  if(nota) nota.style.display = (enDescarte&&!admin) ? 'block' : 'none';
  if(mw) mw.style.display = pideMotivo ? 'block' : 'none';
  if(!pideMotivo){ const mi=document.getElementById('mob-ea-motivo-estado'); if(mi){ mi.value=''; try{ _fvMarcar('mob-ea-motivo-estado',''); }catch(e){} } }
}
function _mobEaActualizarBloquesMant(){
  const sel     = document.getElementById('mob-ea-estado');
  const entrada = document.getElementById('mob-ea-entrada-mant-wrap');
  const salida  = document.getElementById('mob-ea-salida-mant-wrap');
  if(!sel || !entrada || !salida) return;
  const actual = sel.value;
  const entra = _mobEaEstadoOriginal !== null && _mobEaEstadoOriginal !== 'mantenimiento' && actual === 'mantenimiento';
  const sale  = _mobEaEstadoOriginal === 'mantenimiento' && actual !== 'mantenimiento';
  entrada.style.display = entra ? 'block' : 'none';
  salida.style.display  = sale  ? 'block' : 'none';
  _mobEaActualizarDescarte();
  if(entra){
    const n = document.getElementById('mob-ea-entrega-nombre');
    const e = document.getElementById('mob-ea-entrega-email');
    const selAsig = document.getElementById('mob-ea-asignado');
    const opt = selAsig?.options[selAsig?.selectedIndex];
    if(n && !n.value) n.value = selAsig?.value || '';
    if(e && !e.value) e.value = opt?.dataset?.email || '';
  }
}

function _mobEaLimpiarBloquesMant(){
  ['mob-ea-entrega-nombre','mob-ea-entrega-email','mob-ea-devuelve-nombre','mob-ea-condicion-devuelta']
    .forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
}

function openEditActivoSheet(codigo){
  const a = activos.find(x=>x.codigo===codigo);
  if(!a){ showToast('Activo no encontrado',''); return; }
  _r3Abrir('activos',codigo);
  if(_bloqueadoPorPendienteMob(a)){ closeSheet(); return; }
  const modal = document.getElementById('mob-modal-activo');
  if(!modal) return;
  modal._editCodigo = codigo;
  document.getElementById('mob-modal-activo-title').textContent = 'Editar activo';
  document.getElementById('mob-btn-guardar-activo').textContent = '💾 Guardar cambios';
  document.getElementById('mob-ea-nombre').value = a.nombre||'';
  document.getElementById('mob-ea-tipo').value   = a.tipo||'Laptop';
  document.getElementById('mob-ea-estado').value = (a.estado==='asignado' ? 'activo' : a.estado) || 'activo';
  _mobEaEstadoOriginal = (a.estado==='asignado' ? 'activo' : a.estado) || 'activo';
  _mobEaLimpiarBloquesMant();
  document.getElementById('mob-ea-marca').value  = a.marca||'';
  document.getElementById('mob-ea-modelo').value = a.modelo||'';
  document.getElementById('mob-ea-serial').value = a.serial||'';
  document.getElementById('mob-ea-valor').value  = a.valor||'';
  document.getElementById('mob-ea-obs').value    = a.obs||'';
  document.getElementById('mob-ea-foto').value   = '';
  const selDep = document.getElementById('mob-ea-depto');
  if(selDep){
    const depArr = Array.isArray(departamentos)?departamentos:[];
    selDep.innerHTML = '<option value="">— Sin departamento —</option>' +
      depArr.filter(d=>d.estado!=='eliminado').map(d=>`<option value="${_escHtml(d.nombre)}">${_escHtml(d.nombre)}</option>`).join('');
    selDep.value = a.depto && a.depto!=='—' ? a.depto : '';
  }
  const selUbic = document.getElementById('mob-ea-ubicacion');
  if(selUbic){
    const espArr = Array.isArray(espacios)?espacios:[];
    const dep = selDep ? selDep.value : '';
    const filteredEsp = dep ? espArr.filter(e=>e.estado!=='eliminado' && e.depto===dep) : espArr.filter(e=>e.estado!=='eliminado');
    selUbic.innerHTML = '<option value="">— Sin ubicación —</option>' +
      filteredEsp.map(e=>`<option value="${_escHtml(e.nombre)}">${_escHtml(e.nombre)}</option>`).join('');
    selUbic.value = a.ubicacion && a.ubicacion!=='—' ? a.ubicacion : '';
  }
  const selAsig = document.getElementById('mob-ea-asignado');
  if(selAsig){
    const perArr = Array.isArray(personas)?personas:[];
    const dep = selDep ? selDep.value : '';
    const filteredPer = dep
      ? perArr.filter(p=>p.estado!=='eliminado'&&p.estado!=='inactivo'&&p.depto===dep)
      : perArr.filter(p=>p.estado!=='eliminado'&&p.estado!=='inactivo');
    selAsig.innerHTML = '<option value="">— Sin asignar —</option>' +
      filteredPer.map(p=>`<option value="${_escHtml(p.nombre)}" data-email="${_escHtml(p.email||'')}" data-cargo="${_escHtml(p.cargo||'')}">${_escHtml(p.nombre)}${_escHtml(p.cargo?' — '+p.cargo:'')}</option>`).join('');
    selAsig.value = a.asignado && a.asignado!=='—' ? a.asignado : '';
  }
  _mobEaActualizarBloquesMant();
  document.getElementById('mob-activo-overlay').classList.add('open');
  modal.classList.add('open');
}
function openMantActivo(){
  if(activoDetalle && _bloqueadoPorPendienteMob(activoDetalle)){ closeSheet(); return; }
  document.getElementById("mm-tipo").value="Preventivo";
  document.getElementById("mm-desc").value="";
  document.getElementById("mm-fecha").value=new Date().toISOString().slice(0,10);
  document.getElementById("mm-costo").value="";
  _mmFotosActuales = [];
  _renderGaleriaFotosMant();
  document.getElementById("mant-overlay").classList.add("open");
  document.getElementById("modal-mant").classList.add("open");
}
function toggleMobPiezas(checked){
  document.getElementById("mob-piezas-form").style.display=checked?"block":"none";
}
function toggleMobPiezasTicket(checked){
  const f = document.getElementById("mt-piezas-form");
  if(f) f.style.display = checked?"block":"none";
}
function _resetMobPiezasTicket(){
  const chk = document.getElementById("mt-necesita-piezas");
  if(chk) chk.checked = false;
  toggleMobPiezasTicket(false);
  ["mt-piezas-desc","mt-piezas-email","mt-piezas-presupuesto"].forEach(id=>{
    const el = document.getElementById(id); if(el) el.value="";
  });
  const u = document.getElementById("mt-piezas-urgencia"); if(u) u.value="normal";
}
function _mapActivosMob(raw){
  return raw.map(r=>({...r,id:r.codigo,valor:parseFloat(r.valor)||0,vida:parseInt(r.vida)||3,historial:parseHist(r.historial)}));
}
async function saveMant(){
  if(!activoDetalle) return;
  const a=activoDetalle;
  if(a._guardando){ showToast('Este activo aún se está guardando. Espera un momento.',''); return; }
  if(_bloqueadoPorPendienteMob(a)) return;
  if(!fvTodo('mmant')) return; // R2
  const _borMM = fvBorrador('mmant');
  const desc=document.getElementById("mm-desc").value.trim();
  if(!desc){showToast("La descripción es obligatoria","error");return;}
  const emailResp=(document.getElementById("mm-email-resp")?.value||"").trim();
  const necesitaPiezas=document.getElementById("mm-necesita-piezas")?.checked;
  let evPiezas=null;
  if(necesitaPiezas){
    const piezasDesc=document.getElementById("mm-piezas-desc")?.value.trim();
    const emailCompras=document.getElementById("mm-piezas-email")?.value.trim();
    const urgencia=document.getElementById("mm-piezas-urgencia")?.value||"normal";
    const presupuesto=parseFloat(document.getElementById("mm-piezas-presupuesto")?.value)||0;
    if(!piezasDesc){showToast("Describe las piezas necesarias","error");return;}
    if(!emailCompras){showToast("El correo del encargado es obligatorio","error");return;}
    evPiezas={tipo:"Solicitud de Compra",desc:`Piezas: ${piezasDesc}. Urgencia: ${urgencia}. Presupuesto: $${presupuesto||"TBD"}. Solicita: ${session.nombre}. Email: ${emailCompras}.`,fecha:ts(),usuario:session.nombre,tec:session.nombre,piezas:piezasDesc,urgencia,presupuesto,emailCompras,estado:"pendiente",color:"red"};
  }
  const btn=document.getElementById("mm-save-btn");
  _spinnerBtnMob(btn,true,'Guardando…');
  try{
    if(a._histLigero && !(await _completarActivoMob(a))){
      showToast('⚠ No se pudo cargar el historial completo del activo, así que no se guardó para no perder eventos. Intenta de nuevo.','error');
      return;
    }
    const e={tipo:document.getElementById("mm-tipo").value,desc,fecha:document.getElementById("mm-fecha").value||ts(),tec:session.nombre,costo:parseFloat(document.getElementById("mm-costo").value)||0,usuario:session.nombre,emailResp,asignadoA:a.asignado||"—",fotos:_mmFotosActuales.length?_mmFotosActuales:undefined,color:"amber"};
    const prev={...a, historial:parseHist(a.historial).slice()}; delete prev._errGuardado;
    a.historial=parseHist(a.historial).slice();
    a.historial.push(e);
    if(evPiezas) a.historial.push(evPiezas);
    const payload=_payloadMob(a,{_opId:_generarOpId()});
    a._guardando=true; delete a._errGuardado;
    _borradoresMob.set('act:'+a.codigo,{tipo:'mant',codigo:a.codigo,payload,prev,fvClave:'mmant',bor:_borMM,
      aud:{accion:"CREAR",tipo:"Mantenimiento",detalle:`${e.tipo}: ${e.desc}${necesitaPiezas?" | Solicitud de compra":""} | App Móvil`},
      okMsg:"Mantenimiento registrado"+(necesitaPiezas?" + solicitud de compra":"")+" ✓"});
    ["mm-desc","mm-fecha","mm-costo","mm-email-resp","mm-piezas-desc","mm-piezas-email","mm-piezas-presupuesto"].forEach(id=>{const el=document.getElementById(id);if(el)el.value="";});
    const chk=document.getElementById("mm-necesita-piezas");if(chk){chk.checked=false;toggleMobPiezas(false);}
    _mmFotosActuales = [];
    _renderGaleriaFotosMant();
    closeMant();closeSheet();renderActivos();
    _enviarActivoMob(a.codigo);
  }finally{
    _spinnerBtnMob(btn,false);
  }
}
/* Segundo plano: envía el activo (alta, edición o mantenimiento) y muestra el resultado real. */
async function _enviarActivoMob(codigo){
  const w=_borradoresMob.get('act:'+codigo); if(!w) return;
  const a=activos.find(x=>x.codigo===codigo); if(!a){ _borradoresMob.delete('act:'+codigo); return; }
  try{
    let res = await apiPostAsync('activos', w.tipo==='insert'?'insert':'update', w.payload, 60000);
    if(w.tipo==='insert' && res && res.ok===false && res.error==='TIMEOUT'){
      // ¿llegó a crearse? Se busca entre los códigos que no existían antes (el reintento usa el mismo _opId).
      for(let i=0;i<2 && !(res&&res.ok);i++){
        if(i) await new Promise(r=>setTimeout(r,5000));
        try{
          const raw=await apiGet('activos');
          const h=(Array.isArray(raw)&&!raw._failed)?raw.find(x=>x&&x.codigo&&!w.codigosAntes.has(x.codigo)&&x.nombre===w.payload.nombre&&x.fechaCreacion===w.payload.fechaCreacion):null;
          if(h) res={ok:true,codigo:h.codigo};
        }catch(e){}
      }
    }
    if(res && res.ok===false && res.error==='CONFLICTO'){ _marcarConflictoMob(a,res,'act'); return; }
    if(!res || res.ok===false){ _marcarErrorGuardadoMob(a,res,'el activo'); return; }
    if(w.tipo!=='insert') _r3AplicarVersion(a,res);
    _g6Confirmado(w); _borradoresMob.delete('act:'+codigo);
    delete a._guardando; delete a._errGuardado; delete a._temporal;
    const codReal = (w.tipo==='insert' && res.codigo) ? res.codigo : codigo;
    a.codigo=codReal; a.id=codReal;
    // IMPORTANTE: el historial se vuelve a convertir en arreglo con la lista del servidor.
    // Sin esto, la siguiente edición del mismo activo lo partiría en letras sueltas.
    const rawA = await apiGet('activos');
    if(Array.isArray(rawA) && !rawA._failed && !_listaVaciaSospechosa(rawA, activos)){
      _r3Anotar('activos', rawA);
      activos = _conservarPendientesMob(_mapActivosMob(rawA), activos);
    }
    saveCache(); renderActivos();
    showMobToast(w.okMsg);
    await apiPost('auditoria','insert',{
      ts:new Date().toLocaleString('es-PA'), usuario:session.username, nombre:session.nombre, rol:session.rol,
      accion:w.aud.accion, tipo:w.aud.tipo, codigo:codReal, detalle:w.aud.detalle
    });
  }catch(err){
    _marcarErrorGuardadoMob(a,{message:err&&err.message},'el activo');
  }
}
/* Reintentar / descartar un guardado que falló (ticket o activo). */
function reintentarGuardadoMob(tipo, codigo, ev){
  if(ev) ev.stopPropagation();
  const lista = tipo==='tkt' ? tickets : activos;
  const o = lista.find(x=>x.codigo===codigo); if(!o) return;
  if(!_borradoresMob.has(tipo+':'+codigo)){ showToast('No hay borrador para reintentar.','error'); return; }
  if((_borradoresMob.get(tipo+':'+codigo)||{}).validacion){ _reabrirMobPorValidacion(tipo,codigo,false); return; }
  delete o._errGuardado; o._guardando = true;
  renderTickets(); renderDashboard(); renderActivos();
  if(tipo==='tkt') _enviarTicketMob(codigo); else _enviarActivoMob(codigo);
}
function descartarGuardadoMob(tipo, codigo, ev){
  if(ev) ev.stopPropagation();
  if(!confirm('¿Descartar los cambios que no se guardaron?')) return;
  const w = _borradoresMob.get(tipo+':'+codigo);
  _borradoresMob.delete(tipo+':'+codigo);
  const quitar = (lista)=>{
    const i = lista.findIndex(x=>x.codigo===codigo); if(i<0) return lista;
    if(w && w.prev) lista[i] = w.prev; else lista.splice(i,1);
    return lista;
  };
  if(tipo==='tkt') quitar(tickets); else quitar(activos);
  saveCache(); renderTickets(); renderDashboard(); renderActivos(); updateBadge();
  showToast('Cambios descartados','');
}
function closeMant(){
  document.getElementById("mant-overlay").classList.remove("open");
  document.getElementById("modal-mant").classList.remove("open");
  try{ fvLimpiar("mmant"); }catch(e){}
}
function renderReportes(){
  const misTkt=tickets.filter(t=>esMiTicket(t)&&t.estado!=="eliminado");
  const cerrados=misTkt.filter(t=>t.estado==="cerrado").length;
  const pct=misTkt.length?Math.round(cerrados/misTkt.length*100):0;
  const tipos={};misTkt.forEach(t=>{tipos[t.tipo]=(tipos[t.tipo]||0)+1;});
  const maxT=Math.max(1,...Object.values(tipos));
  const priors={urgente:0,importante:0,normal:0};
  misTkt.forEach(t=>{priors[t.prior]=(priors[t.prior]||0)+1;});
  document.getElementById("reportes-content").innerHTML=`
    <div class="metrics-grid">
      <div class="metric-card"><div class="metric-v" style="color:var(--navy)">${misTkt.length}</div><div class="metric-l">Total mis tickets</div></div>
      <div class="metric-card"><div class="metric-v" style="color:var(--green-m)">${_escHtml(cerrados)}</div><div class="metric-l">Cerrados</div></div>
      <div class="metric-card"><div class="metric-v" style="color:var(--gold)">${misTkt.length-cerrados}</div><div class="metric-l">Pendientes</div></div>
      <div class="metric-card"><div class="metric-v" style="color:var(--argaman)">${_escHtml(pct)}%</div><div class="metric-l">Cumplimiento</div></div>
    </div>
    <div class="section-title">Por tipo</div>
    <div class="card"><div class="card-body">
      ${Object.entries(tipos).map(([tipo,cnt])=>`<div class="bar-item">
        <span class="bar-lbl">${_escHtml(tipo)}</span>
        <div class="bar-bg"><div class="bar-fill" style="width:${_escHtml(Math.round(cnt/maxT*100))}%"></div></div>
        <span class="bar-val">${_escHtml(cnt)}</span>
      </div>`).join("")||`<div style="font-size:12px;color:var(--text3)">Sin datos</div>`}
    </div></div>
    <div class="section-title">Por prioridad</div>
    <div class="metrics-grid">
      <div class="metric-card"><div class="metric-v" style="color:var(--red-m)">${_escHtml(priors.urgente)}</div><div class="metric-l">Urgentes</div></div>
      <div class="metric-card"><div class="metric-v" style="color:var(--amber-m)">${_escHtml(priors.importante)}</div><div class="metric-l">Importantes</div></div>
      <div class="metric-card"><div class="metric-v" style="color:var(--green-m)">${_escHtml(priors.normal)}</div><div class="metric-l">Normales</div></div>
      <div class="metric-card"><div class="metric-v" style="color:#185FA5">${_escHtml(Math.round(misTkt.reduce((s,t)=>s+(t.avance||0),0)/(misTkt.length||1)))}%</div><div class="metric-l">Avance prom.</div></div>
    </div>
    <div style="height:24px"></div>
  `;
}
function toggleUserMenu(){
  const menu = document.getElementById("user-menu");
  const overlay = document.getElementById("user-menu-overlay");
  const isOpen = menu.style.display === "block";
  if(isOpen){ closeUserMenu(); }
  else { menu.style.display = "block"; overlay.style.display = "block"; }
}
function closeUserMenu(){
  document.getElementById("user-menu").style.display = "none";
  document.getElementById("user-menu-overlay").style.display = "none";
}
function goToProfile(){
  closeUserMenu();
  showToast("Edita tu perfil desde la versión web de SAGAE","");
}
function confirmLogout(){
  closeUserMenu();
  setTimeout(()=>{
    if(confirm("¿Seguro que deseas cerrar sesión?")){ doLogout(); }
  },200);
}
/* v4.3 (B6): la verificación de sesión se pausa con la pantalla oculta y se
   ejecuta al volver (si pasaron al menos 15 s desde la última). */
let _ultimaVerifSesionMob = 0, _verifSesionEnCurso = false;
document.addEventListener('visibilitychange', ()=>{
  if(!document.hidden && window._sesionCheck && session && session.token && Date.now()-_ultimaVerifSesionMob > 15000){
    _verificarSesionMob();
  }
});
function iniciarControlSesionUnicaMobile(){
  clearInterval(window._sesionCheck);
  window._sesionCheck = setInterval(()=>{
    if(document.hidden) return;
    _verificarSesionMob();
  }, 30 * 1000);
}
async function _verificarSesionMob(){
    if(!session||!session.token||_verifSesionEnCurso) return;
    _verifSesionEnCurso = true; _ultimaVerifSesionMob = Date.now();
    try{
      const r = await apiPostAsync(null,'session_check',{_sessionToken:session.token});
      if(r && r.ok){
        // v10.1: el servidor subió la versión de los términos con la sesión abierta
        if(r.terminosPendiente===true) _mostrarTerminosMobile(r.terminosVersion,_refrescarTrasTerminosMobile);
        return;
      }
      if(!(r && r.error === 'SESSION_INVALID')){
        console.warn('[SAGAE] session_check sin confirmación del servidor — se reintentará.');
        return;
      }
      clearInterval(window._sesionCheck);
      clearTimeout(_inactivityTimer);
      const ov = document.createElement('div');
      ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;';
      ov.innerHTML='<div style="background:#fff;border-radius:16px;padding:28px 24px;text-align:center;max-width:320px">' +
        '<div style="font-size:44px;margin-bottom:10px">⛔</div>' +
        '<div style="font-size:17px;font-weight:700;color:#1B3A6B;margin-bottom:8px">Sesión cerrada</div>' +
        '<div style="font-size:13px;color:#555;line-height:1.5">Tu usuario inició sesión en otro dispositivo, o la sesión expiró. Por seguridad fue cerrada.</div></div>';
      document.body.appendChild(ov);
      setTimeout(()=>{ov.remove();doLogout();}, 3000);
    }catch(e){}
    finally{ _verifSesionEnCurso = false; }
}
function doLogout(){
  if(session && session.token){
    apiPostAsync(null,'cerrar_sesion',{_sessionToken:session.token}).catch(()=>{});
  }
  clearInterval(window._sesionCheck);
  clearTimeout(_inactivityTimer);
  detenerPollingMobile();
  if(session){
    apiPost("auditoria","insert",{
      ts:ts(), usuario:session.username, nombre:session.nombre,
      rol:session.rol, accion:"LOGOUT", tipo:"Sistema",
      codigo:"MOBILE", detalle:"Cierre de sesión desde app móvil"
    });
  }
  session = null; _limpiarLecturas();
  usuarios=[];activos=[];tickets=[];departamentos=[];espacios=[];personas=[];
  borrarCacheLocal(); // v2.9: no dejar datos personales en el celular tras cerrar sesión
  _borradoresMob.clear(); // v4.3: ni borradores pendientes en memoria
  document.getElementById("app").classList.remove("visible");
  document.getElementById("login-screen").style.display="flex";
  document.getElementById("l-user").value="";
  document.getElementById("l-pass").value="";
  volverLoginPassword();
  document.getElementById("login-err").style.display="none";
  document.getElementById("top-avatar").textContent="?";
  goScreen("dashboard", document.getElementById("nav-dashboard"));
}
function checkPassStrength(p){
  const bar=document.getElementById("fp-strength-bar");
  const lbl=document.getElementById("fp-strength-label");
  if(!bar)return;
  let score=0;
  if(p.length>=10)score++;
  if(p.length>=14)score++;
  if(/[A-Z]/.test(p))score++;
  if(/[0-9]/.test(p))score++;
  if(/[^A-Za-z0-9]/.test(p))score++;
  const levels=[
    {color:"#D85A30",label:"Muy débil"},
    {color:"#BA7517",label:"Débil"},
    {color:"#B8960C",label:"Regular"},
    {color:"#1D9E75",label:"Buena"},
    {color:"#085041",label:"Excelente"},
  ];
  const lvl=levels[Math.min(score,4)];
  bar.style.background=lvl.color;
  bar.style.width=((score+1)/5*100)+"%";
  lbl.textContent=lvl.label;
  lbl.style.color=lvl.color;
}
async function saveForcePass(){
  const actual=document.getElementById("fp-actual").value;
  const p1=document.getElementById("fp-pass1").value;
  const p2=document.getElementById("fp-pass2").value;
  const err=document.getElementById("fp-err");
  const fpBtn=document.getElementById("fp-btn");
  err.style.display="none";
  if(!actual){err.textContent="Escribe tu contraseña temporal (la actual).";err.style.display="block";return;}
  {const _pe=politicaPasswordError(p1,session.username);if(!p1||_pe){err.textContent=_pe||"Escribe la nueva contraseña.";err.style.display="block";return;}}
  if(p1!==p2){err.textContent="Las contraseñas no coinciden.";err.style.display="block";return;}
  /* v10: acción propia con sesión; se espera la respuesta REAL del servidor
     (antes era un envío a ciegas y mostraba éxito aunque fallara). */
  if(fpBtn){fpBtn.disabled=true;fpBtn.textContent="Guardando...";}
  let resp;
  try{ resp=await apiPostAsync(null,"cambiar_mi_password",{actual, nueva:p1}); }
  catch(e){ resp={ok:false,error:"NETWORK",message:"No se pudo conectar con el servidor. Intenta de nuevo."}; }
  if(fpBtn){fpBtn.disabled=false;fpBtn.textContent="Guardar mi contraseña";}
  if(!resp || resp.ok!==true){
    const er=resp&&resp.error;
    let m;
    if(er==="PASSWORD_ACTUAL_INCORRECTA") m="La contraseña temporal no es correcta.";
    else if(er==="PASSWORD_DEBIL") m=resp.message||"La nueva contraseña es muy débil.";
    else if(er==="MISMA_PASSWORD") m="La nueva contraseña debe ser distinta de la temporal.";
    else if(er==="BLOCKED") m=resp.message||"Demasiados intentos. Espera unos minutos e intenta de nuevo.";
    else if(er==="SESSION_INVALID") m="Tu sesión expiró. Cierra la app e inicia sesión de nuevo.";
    else if(er==="TIMEOUT"||er==="NETWORK") m=resp.message||"No se pudo conectar con el servidor. Intenta de nuevo.";
    else m=_textoErr(resp,"Sin respuesta del servidor. Intenta de nuevo.");
    err.textContent=m;err.style.display="block";
    return;
  }
  if(_terminosPendMob){
    // v10.1: contraseña lista; faltan los términos. Hasta aceptarlos el servidor rechaza todo lo demás.
    document.getElementById("force-pass-screen").style.display="none";
    _mostrarTerminosMobile(null,_finalizarForcePassMobile);
    return;
  }
  await _finalizarForcePassMobile();
}
async function _finalizarForcePassMobile(){
  await apiPost("auditoria","insert",{ts:ts(),usuario:session.username,nombre:session.nombre,rol:session.rol,accion:"EDITAR",tipo:"Usuario",codigo:session.username,detalle:"Cambio de contraseña forzado al primer acceso — App Móvil"});
  await cargarDatosPostLogin();
  document.getElementById("force-pass-screen").style.display="none";
  document.getElementById("app").classList.add("visible");
  document.getElementById("top-avatar-btn").textContent=initials(session.nombre);
  document.getElementById("top-avatar-btn").style.display="flex";
  document.getElementById("um-name").textContent=session.nombre;
  document.getElementById("um-role").textContent=session.rol==="admin"?"Administrador":"Técnico";
  renderDashboard();renderTickets();renderActivos();renderReportes();updateBadge();resetInactivityTimer();iniciarControlSesionUnicaMobile();
  iniciarPollingMobile(); pedirPermisosNotifMobile();
  showToast("¡Contraseña creada exitosamente! ✓","success");
}
window.addEventListener("online",()=>{
  /* v2.4: volver a tener red NO significa que los datos ya estén al día.
     Se marca "desincronizado" y se dispara una resincronización real; el
     aviso solo se apaga cuando el backend responde correctamente. */
  setSyncStatus(true);
  marcarFalloSync();
  reintentarSync();
});
window.addEventListener("offline",()=>{
  setEstadoConexion("sin-red");
  setSyncStatus(false);
});
if("serviceWorker" in navigator){
  navigator.serviceWorker.register("sw.js?v=4.9").then(reg=>{
    console.log("[SAGAE] SW registrado v4.5:", reg.scope);
    reg.addEventListener("updatefound", ()=>{
      const newWorker = reg.installing;
      if(!newWorker) return;
      newWorker.addEventListener("statechange", ()=>{
        if(newWorker.state === "installed" && navigator.serviceWorker.controller){
          window._pendingSW = newWorker;
          document.getElementById("update-banner").classList.add("show");
          console.log("[SAGAE] Nueva versión disponible");
        }
      });
    });
    if(reg.waiting && navigator.serviceWorker.controller){
      window._pendingSW = reg.waiting;
      document.getElementById("update-banner").classList.add("show");
    }
  }).catch(err=>console.log("[SAGAE] SW error:",err));
  let refreshing = false;
  const _teniaControlador = !!navigator.serviceWorker.controller; // primera visita: el SW toma el control sin recargar (la pagina ya esta completa)
  navigator.serviceWorker.addEventListener("controllerchange", ()=>{
    if(!refreshing && _teniaControlador){ refreshing = true; window.location.reload(); }
  });
  document.addEventListener("visibilitychange", ()=>{
    if(document.visibilityState === "visible"){
      navigator.serviceWorker.getRegistration().then(reg=>{ if(reg) reg.update(); });
      if(_estadoConexion !== "ok") setEstadoConexion(_estadoConexion); /* v2.4: refresca "hace X min" */
    }
  });
}
function aplicarActualizacion(){
  const banner = document.getElementById("update-banner");
  if(banner) banner.innerHTML = "⏳ Actualizando...";
  if(window._pendingSW){ window._pendingSW.postMessage({type:"SKIP_WAITING"}); }
  else { window.location.reload(true); }
}
async function solicitarNotificaciones(){
  if(!("Notification" in window))return;
  const perm=await Notification.requestPermission();
  if(perm==="granted"){ showToast("Notificaciones activadas ✓","success"); verificarDeadlinesMobile(); }
}
function verificarDeadlinesMobile(){
  const hoy=new Date();
  tickets.filter(t=>{
    if(!t.dead||t.dead==="—"||t.estado==="cerrado")return false;
    if(session?.rol==="tecnico"&&!esMiTicket(t))return false;
    const dias=(new Date(t.dead)-hoy)/(24*3600*1000);
    return dias>=0&&dias<=3;
  }).forEach(t=>{
    const dias=Math.ceil((new Date(t.dead)-hoy)/(24*3600*1000));
    new Notification("SAGAE — Deadline próximo",{body:`${t.codigo}: ${t.titulo} vence ${dias===0?"hoy":"en "+dias+" días"}`,icon:"icons/icon-192.png",badge:"icons/icon-96.png"});
  });
}
document.addEventListener("DOMContentLoaded",()=>{
  document.getElementById("dash-fecha").textContent=new Date().toLocaleDateString("es-PA",{weekday:"long",day:"numeric",month:"long"});
  initApp().catch(err=>{
    console.error(err);
    document.getElementById("splash").classList.add("hide");
    setTimeout(()=>document.getElementById("splash").style.display="none",400);
    document.getElementById("login-screen").style.display="flex";
    marcarFalloSync();
  });
  setTimeout(solicitarNotificaciones, 3000);
});
let _mobPollingTimer   = null;
let _mobPollingActive  = false;
let _mobPanelActivo    = 'dashboard';
let _mobTicketHash     = '';
let _mobNuevosAcum     = 0;
const _MOB_INTERVAL = {
  tickets:  45000,
  kanban:   45000,
  default:  120000
};
function _mobHash(arr){
  return arr.length+'|'+arr.map(t=>t.codigo+t.estado+(t.resp||'')+(t.avance||0)).join(',');
}
function iniciarPollingMobile(){
  if(_mobPollingActive) return;
  _mobPollingActive = true;
  _mobTicketHash = _mobHash(tickets);
  _programarPollMob();
  console.log('[SAGAE] Polling móvil activo');
}
function detenerPollingMobile(){
  _mobPollingActive = false;
  if(_mobPollingTimer){ clearTimeout(_mobPollingTimer); _mobPollingTimer=null; }
}
function _programarPollMob(){
  if(!_mobPollingActive) return;
  const base = _MOB_INTERVAL[_mobPanelActivo] || _MOB_INTERVAL.default;
  const jitter = base * 0.15 * (Math.random()*2 - 1);
  const iv = Math.round(base + jitter);
  _mobPollingTimer = setTimeout(_ejecutarPollMob, iv);
}
async function _ejecutarPollMob(){
  if(!_mobPollingActive || !session) return;
  if(document.hidden){ _programarPollMob(); return; }
  try{
    /* R3: con «hasta» guardado se pide solo lo que cambió; cada 15 min (o al volver tras 15 min oculta) y con un
       servidor viejo la lectura es completa, como siempre. */
    const incr = _r3PuedeIncremental('tickets');
    const rawT = await apiGet('tickets', 1, incr ? '&desde='+encodeURIComponent(_r3Hasta.tickets) : '');
    let ticketsNuevos, nuevoHash;
    if(incr && Array.isArray(rawT) && rawT._incr){
      setEstadoConexion("ok");
      if(rawT._hasta) _r3Hasta.tickets = rawT._hasta;
      if(!rawT.length){ _programarPollMob(); return; }   /* nada cambió */
      ticketsNuevos = _r3Mezclar('tickets', tickets, rawT);
      nuevoHash = _mobHash(ticketsNuevos);
    }else{
      if(!Array.isArray(rawT) || _listaVaciaSospechosa(rawT, tickets)){ marcarFalloSync(); _programarPollMob(); return; }
      setEstadoConexion("ok");   /* v2.4: lectura exitosa = datos al día */
      nuevoHash = _mobHash(rawT);
      if(nuevoHash === _mobTicketHash && !rawT._hasta){ _programarPollMob(); return; }
      _r3Anotar('tickets', rawT);
      ticketsNuevos = _conservarPendientesMob(_mapTicketsMob(rawT, tickets), tickets);
    }
    const codigosAnt = new Set(tickets.map(t=>t.codigo));
    const nuevos = ticketsNuevos.filter(t=>
      !codigosAnt.has(t.codigo) && t.estado!=='eliminado'
    );
    const actualizados = ticketsNuevos.filter(t=>{
      const ant = tickets.find(x=>x.codigo===t.codigo);
      if(!ant) return false;
      return ant.estado!==t.estado || ant.resp!==t.resp || ant.avance!==t.avance;
    });
    const meQuitaronTicket = ticketsNuevos.filter(t=>{
      const ant = tickets.find(x=>x.codigo===t.codigo);
      return ant && esMiTicket(ant) && !esMiTicket(t) && !_respLibre_(t.resp);
    });
    tickets = ticketsNuevos;
    _mobTicketHash = nuevoHash;
    if(_mobPanelActivo==='tickets')  renderTickets();
    if(_mobPanelActivo==='dashboard') renderDashboard();
    updateBadge();
    saveCache();
    if(nuevos.length > 0){
      const misNuevos = nuevos.filter(t=>
        session.rol==='admin' || esMiTicket(t) || _respLibre_(t.resp)
      );
      if(misNuevos.length > 0){
        const urgentes = misNuevos.filter(t=>t.prior==='urgente').length;
        const t0 = misNuevos[0];
        const toastMsg = misNuevos.length===1
          ? '🎫 Nuevo ticket: '+t0.titulo.substring(0,36)+(urgentes?' 🔴':'')
          : '🎫 '+misNuevos.length+' tickets nuevos'+(urgentes?' — '+urgentes+' urgente(s)':'');
        showToast(toastMsg, urgentes>0?'error':'success');
        _notifNativaMobile(misNuevos);
        if(navigator.vibrate){
          navigator.vibrate(urgentes>0 ? [200,100,200,100,200] : [150,80,150]);
        }
        _mobNuevosAcum += misNuevos.length;
        _mostrarBadgeNuevosMob(_mobNuevosAcum);
      }
    }
    if(actualizados.length > 0 && session.rol==='tecnico'){
      const misCambios = actualizados.filter(t=>esMiTicket(t));
      misCambios.forEach(t=>{ showToast('🔄 '+t.codigo+' actualizado: '+t.estado, ''); });
    }
    if(meQuitaronTicket.length > 0 && session.rol!=='admin'){
      meQuitaronTicket.forEach(t=>{
        showToast('⚠ '+t.resp+' tomó tu ticket '+t.codigo, 'error');
        if('Notification' in window && Notification.permission==='granted'){
          try{
            new Notification('SAGAE — Ticket reasignado', {
              body: t.codigo+': '+t.titulo+' — ahora lo atiende '+t.resp,
              icon:'icons/icon-192.png', badge:'icons/icon-96.png',
              tag:'reasignado-'+t.codigo
            });
          }catch(e){}
        }
      });
      if(navigator.vibrate) navigator.vibrate([120,60,120,60,250]);
    }
    setSyncStatus(true);
  }catch(e){
    console.warn('[SAGAE Poll Móvil]', e.message);
  }
  _programarPollMob();
}
function _notifNativaMobile(nuevos){
  if(!('Notification' in window)) return;
  if(Notification.permission !== 'granted') return;
  nuevos.slice(0,2).forEach(t=>{
    try{
      new Notification('SAGAE — Nuevo ticket', {
        body: t.titulo+(t.prior==='urgente'?' 🔴 URGENTE':'')
             +' | '+( t.resp&&t.resp!=='—'&&t.resp!=='Sin asignar'
               ? 'Asignado a: '+t.resp : 'Sin asignar'),
        icon: 'icons/icon-192.png',
        badge:'icons/icon-96.png',
        tag:   t.codigo,
        vibrate: t.prior==='urgente' ? [200,100,200] : [150]
      });
    }catch(e){}
  });
}
function _mostrarBadgeNuevosMob(count){
  let badge = document.getElementById('badge-nuevos-mob');
  if(!badge){
    badge = document.createElement('span');
    badge.id = 'badge-nuevos-mob';
    badge.style.cssText =
      'position:fixed;top:12px;right:12px;background:#D04040;color:#fff;'
      +'border-radius:50%;min-width:20px;height:20px;font-size:10px;font-weight:700;'
      +'display:flex;align-items:center;justify-content:center;z-index:9999;padding:0 4px;';
    document.body.appendChild(badge);
  }
  badge.textContent = count > 9 ? '9+' : count;
  badge.style.display = 'flex';
}
function _limpiarBadgeNuevosMob(){
  _mobNuevosAcum = 0;
  const b = document.getElementById('badge-nuevos-mob');
  if(b) b.style.display = 'none';
}
function pedirPermisosNotifMobile(){
  if(!('Notification' in window)) return;
  if(Notification.permission === 'default'){
    setTimeout(()=>{
      Notification.requestPermission().then(perm=>{
        if(perm==='granted'){ showToast('🔔 Notificaciones activadas','success'); }
      });
    }, 4000);
  }
}
document.addEventListener('visibilitychange', ()=>{
  if(!session||!_mobPollingActive) return;
  if(!document.hidden){
    clearTimeout(_mobPollingTimer);
    _ejecutarPollMob();
  }
});
function abrirNuevoActivoMobile(){
  const modal = document.getElementById('mob-modal-activo');
  if(!modal) return;
  modal._editCodigo = null;
  document.getElementById('mob-modal-activo-title').textContent = 'Nuevo activo';
  document.getElementById('mob-btn-guardar-activo').textContent = '💾 Guardar activo';
  ['mob-ea-nombre','mob-ea-modelo','mob-ea-serial','mob-ea-valor','mob-ea-obs','mob-ea-foto'].forEach(id=>{
    const el=document.getElementById(id); if(el) el.value='';
  });
  document.getElementById('mob-ea-tipo').value='Laptop';
  document.getElementById('mob-ea-estado').value='activo';
  document.getElementById('mob-ea-marca').value='';
  _mobEaEstadoOriginal = null;
  _mobEaLimpiarBloquesMant();
  _mobEaActualizarBloquesMant();
  const _selA=document.getElementById('mob-ea-asignado'); if(_selA) _selA.value='';
  const selDep = document.getElementById('mob-ea-depto');
  if(selDep){
    const depArr = Array.isArray(departamentos)?departamentos:[];
    selDep.innerHTML = '<option value="">— Sin departamento —</option>' +
      depArr.filter(d=>d.estado!=='eliminado').map(d=>`<option value="${_escHtml(d.nombre)}">${_escHtml(d.nombre)}</option>`).join('');
  }
  const selUbic = document.getElementById('mob-ea-ubicacion');
  if(selUbic){
    const espArr = Array.isArray(espacios)?espacios:[];
    selUbic.innerHTML = '<option value="">— Sin ubicación —</option>' +
      espArr.filter(e=>e.estado!=='eliminado').map(e=>`<option value="${_escHtml(e.nombre)}">${_escHtml(e.nombre)}${_escHtml(e.depto?' ('+e.depto+')':'')}</option>`).join('');
  }
  const selAsig = document.getElementById('mob-ea-asignado');
  if(selAsig){
    const perArr = Array.isArray(personas)?personas:[];
    selAsig.innerHTML = '<option value="">— Sin asignar —</option>' +
      perArr.filter(p=>p.estado!=='eliminado'&&p.estado!=='inactivo').map(p=>`<option value="${_escHtml(p.nombre)}" data-email="${_escHtml(p.email||'')}" data-cargo="${_escHtml(p.cargo||'')}">${_escHtml(p.nombre)}${_escHtml(p.cargo?' — '+p.cargo:'')}</option>`).join('');
  }
  document.getElementById('mob-activo-overlay').classList.add('open');
  modal.classList.add('open');
}
function onChangeAsignadoMobile(nombre){
}
function onChangeDeptomobile(depto){
  const selUbic = document.getElementById('mob-ea-ubicacion');
  if(selUbic){
    const espArr = Array.isArray(espacios)?espacios:[];
    const filteredEsp = depto
      ? espArr.filter(e=>e.estado!=='eliminado' && e.depto===depto)
      : espArr.filter(e=>e.estado!=='eliminado');
    selUbic.innerHTML = '<option value="">— Sin ubicación —</option>' +
      filteredEsp.map(e=>`<option value="${_escHtml(e.nombre)}">${_escHtml(e.nombre)}</option>`).join('');
  }
  const selAsig = document.getElementById('mob-ea-asignado');
  if(selAsig){
    const perArr = Array.isArray(personas)?personas:[];
    const filteredPer = depto
      ? perArr.filter(p=>p.estado!=='eliminado' && p.estado!=='inactivo' && p.depto===depto)
      : perArr.filter(p=>p.estado!=='eliminado' && p.estado!=='inactivo');
    selAsig.innerHTML = '<option value="">— Sin asignar —</option>' +
      filteredPer.map(p=>`<option value="${_escHtml(p.nombre)}" data-email="${_escHtml(p.email||'')}" data-cargo="${_escHtml(p.cargo||'')}">${_escHtml(p.nombre)}${_escHtml(p.cargo?' — '+p.cargo:'')}</option>`).join('');
  }
  if(selUbic) selUbic.value='';
  if(selAsig) selAsig.value='';
}
function cerrarNuevoActivoMobile(){
  const modal=document.getElementById('mob-modal-activo');
  if(modal){ modal.classList.remove('open'); modal._editCodigo=null; }
  const overlay=document.getElementById('mob-activo-overlay');
  if(overlay) overlay.classList.remove('open');
  try{ fvLimpiar('mactivo'); }catch(e){}
}
async function guardarNuevoActivoMobile(){
  if(!fvTodo('mactivo')) return; // R2: reglas del servidor (esquemas)
  const _borMA = fvBorrador('mactivo');
  const nombre = (document.getElementById('mob-ea-nombre')?.value||'').trim();
  if(!nombre){ showMobToast('El nombre es obligatorio'); return; }
  const btn = document.getElementById('mob-btn-guardar-activo');
  const modal = document.getElementById('mob-modal-activo');
  const editCodigo = modal?._editCodigo || null;
  const existente = editCodigo ? activos.find(x=>x.codigo===editCodigo) : null;
  // Serial único: el escáner busca equipos por código O por serial; dos equipos
  // con el mismo serial hacen que se abra el equivocado.
  {
    const _ser = (document.getElementById('mob-ea-serial')?.value||'').trim().toUpperCase();
    const _cambio = !existente || String(existente.serial||'').trim().toUpperCase() !== _ser;
    if(_ser && _ser!=='—' && _cambio && !_fvVacioEq((_ESQUEMAS&&_ESQUEMAS.activos||{}).serial,_ser)){
      const _dup = activos.find(x=>x.codigo!==editCodigo && x.estado!=='eliminado' && String(x.serial||'').trim().toUpperCase()===_ser);
      if(_dup){ showMobToast('El serial "'+_ser+'" ya está registrado en '+_dup.codigo+' ('+_dup.nombre+')'); return; }
    }
  }
  if(existente && existente._guardando){ showMobToast('Este activo aún se está guardando. Espera un momento.'); return; }
  if(_bloqueadoPorPendienteMob(existente)) return;
  // F6: salir de descarte = solo admin y con motivo (3 a 300)
  let _motEstM='';
  if(existente && ['descarte','eliminado'].includes(existente.estado||'') && (document.getElementById('mob-ea-estado')?.value||'')!==(existente.estado||'')){
    if(session.rol!=='admin'){ showMobToast('Solo el administrador puede sacar un activo de descarte.'); return; }
    _motEstM=(document.getElementById('mob-ea-motivo-estado')?.value||'').trim();
    if(_motEstM.length<3||_motEstM.length>300){ _mobEaActualizarDescarte(); _fvMarcar('mob-ea-motivo-estado','Indica el motivo de la salida de descarte (de 3 a 300 caracteres).'); showMobToast('Falta el motivo de la salida de descarte.'); return; }
  }
  _spinnerBtnMob(btn, true, editCodigo ? 'Guardando cambios…' : 'Guardando…');
  try{
    if(existente && existente._histLigero && !(await _completarActivoMob(existente))){
      showMobToast('⚠ No se pudo cargar el historial completo del activo, así que no se guardó para no perder eventos. Intenta de nuevo.');
      return;
    }
    const nuevoAsignado = document.getElementById('mob-ea-asignado')?.value||'—';
    const historialPrevio = existente?.historial || [];
    const eventosEdicion = [];
    if(existente && (existente.asignado||'—') !== nuevoAsignado){
      eventosEdicion.push({
        tipo: 'Reasignación',
        desc: `Responsable cambiado de "${existente.asignado||'Sin asignar'}" a "${nuevoAsignado==='—'?'Sin asignar':nuevoAsignado}" — ${session.nombre} (${session.rol}) desde app móvil`,
        fecha: new Date().toLocaleString('es-PA'),
        usuario: session.nombre,
        color:'blue'
      });
    } else if(existente){
      eventosEdicion.push({
        tipo: 'Edición',
        desc: `Datos del activo editados por ${session.nombre} (${session.rol}) desde app móvil`,
        fecha: new Date().toLocaleString('es-PA'),
        usuario: session.nombre,
        color:'blue'
      });
    }
    // ── Cruce de custodia: el equipo entra a IT o se devuelve ──────────
    // Mismos nombres de campo que en la versión web, para que el historial
    // se lea igual en los dos lados. El backend toma el ÚLTIMO evento del
    // historial, así que la constancia de custodia se agrega de última.
    const estadoNuevoMob = document.getElementById('mob-ea-estado')?.value || 'activo';
    const estadoAntesMob = existente
      ? ((existente.estado === 'asignado' ? 'activo' : existente.estado) || 'activo')
      : null;
    if(estadoAntesMob !== null && estadoAntesMob !== 'mantenimiento' && estadoNuevoMob === 'mantenimiento'){
      const entregaNombre = (document.getElementById('mob-ea-entrega-nombre')?.value||'').trim();
      const entregaEmail  = (document.getElementById('mob-ea-entrega-email')?.value||'').trim();
      const _selA = document.getElementById('mob-ea-asignado');
      const _optA = _selA?.options[_selA?.selectedIndex];
      eventosEdicion.push({
        tipo: 'Entrada a Mantenimiento',
        desc: `Equipo ingresado a IT para mantenimiento por ${session.nombre} desde la app móvil.`
              + (entregaNombre ? ` Entregado por: ${entregaNombre}.` : '')
              + ' Equipo estará en el Departamento de Tecnología hasta ser devuelto.',
        tecnico: session.nombre,
        emailResp: entregaEmail || _optA?.dataset?.email || existente?.asignadoEmail || '',
        entregadoPorNombre: entregaNombre,
        asignadoA: nuevoAsignado || '—',
        fecha: new Date().toLocaleString('es-PA'),
        usuario: session.nombre,
        color: 'amber'
      });
    }
    if(estadoAntesMob === 'mantenimiento' && estadoNuevoMob !== 'mantenimiento'){
      const entradaEvt = [...historialPrevio].reverse().find(h=>h && h.tipo === 'Entrada a Mantenimiento');
      const devuelveNombre = (document.getElementById('mob-ea-devuelve-nombre')?.value||'').trim();
      const condicionDev   = (document.getElementById('mob-ea-condicion-devuelta')?.value||'').trim();
      eventosEdicion.push({
        tipo: 'Salida de Mantenimiento',
        desc: `Equipo devuelto de mantenimiento. Nuevo estado: ${estadoNuevoMob}. Técnico: ${session.nombre} (app móvil).`
              + (devuelveNombre ? ` Retirado por: ${devuelveNombre}.` : '')
              + (condicionDev ? ` Condición al devolver: ${condicionDev}.` : ''),
        tecnico: session.nombre,
        emailResp: entradaEvt?.emailResp || '',
        devueltoANombre: devuelveNombre,
        condicion: condicionDev,
        asignadoA: nuevoAsignado || '—',
        fecha: new Date().toLocaleString('es-PA'),
        usuario: session.nombre,
        color: 'green'
      });
    }
    const payload = {
      codigo:    editCodigo || '',
      nombre,
      valor:     (()=>{ const v=parseFloat(document.getElementById('mob-ea-valor')?.value); return isNaN(v) ? (existente?.valor||0) : v; })(),
      tipo:      document.getElementById('mob-ea-tipo')?.value||'Laptop',
      estado:    document.getElementById('mob-ea-estado')?.value||'activo',
      marca:     (document.getElementById('mob-ea-marca')?.value||'').trim()||'—',
      modelo:    (document.getElementById('mob-ea-modelo')?.value||'').trim()||'—',
      serial:    (document.getElementById('mob-ea-serial')?.value||'').trim().toUpperCase()||'—',
      ubicacion: document.getElementById('mob-ea-ubicacion')?.value||'—',
      depto:     document.getElementById('mob-ea-depto')?.value||'—',
      asignado:  nuevoAsignado,
      asignadoEmail: (()=>{ const sel=document.getElementById('mob-ea-asignado'); const opt=sel?.options[sel?.selectedIndex]; return opt?.dataset?.email||''; })(),
      asignadoCargo: (()=>{ const sel=document.getElementById('mob-ea-asignado'); const opt=sel?.options[sel?.selectedIndex]; return opt?.dataset?.cargo||''; })(),
      obs:       (document.getElementById('mob-ea-obs')?.value||'').trim(),
      foto:      editCodigo ? (existente?.foto||'—') : (document.getElementById('mob-ea-foto')?.value.trim()||'—'),
      // Se envía como ARREGLO, no como texto. El backend lo convierte a JSON
      // al escribir en la hoja, y solo reconoce el evento de custodia si le
      // llega un arreglo — con texto, el correo de mantenimiento nunca salía.
      historial: editCodigo ? [...historialPrevio, ...eventosEdicion] : [{
        tipo:'Creación',
        desc:'Registrado desde app mobile por '+session.nombre,
        fecha: new Date().toLocaleString('es-PA'),
        usuario: session.nombre,
        color:'green'
      }],
      fechaCreacion: editCodigo ? (existente?.fechaCreacion || new Date().toLocaleString('es-PA')) : new Date().toLocaleString('es-PA')
    };
    // v4.3 (B1/G1): guardado optimista. La hoja se cierra al instante, la tarjeta
    // muestra "⏳ Guardando…" y el resultado real llega en segundo plano.
    const _antesCods = new Set(activos.map(a=>a.codigo));
    const envio = {...payload, _opId:_generarOpId()};
    if(_motEstM) envio.motivoEstado=_motEstM; // F6
    let claveLocal;
    if(editCodigo){
      const prev = {...existente, historial:parseHist(existente.historial).slice()};
      delete prev._errGuardado;
      const _verAbA=_r3VersionAbierta('activos',editCodigo,existente), _baseAbA=_r3BaseAbierta('activos',editCodigo,prev); _r3Cerrar('activos',editCodigo);
      envio._version=_verAbA;
      Object.assign(existente, payload);
      existente._guardando = true; delete existente._errGuardado;
      claveLocal = editCodigo;
      const _g6c=_g6Diferir('mactivo'); // R4b (G6)
      _borradoresMob.set('act:'+claveLocal,{g6c:_g6c,tipo:'edit',codigo:claveLocal,payload:envio,prev,base:_baseAbA,fvClave:'mactivo',bor:_borMA,
        aud:{accion:'EDITAR',tipo:'Activo',detalle:`Editado desde app móvil${eventosEdicion[0]?.tipo==='Reasignación'?' (reasignación de responsable)':''}`},
        okMsg:'✅ Activo actualizado correctamente'});
    }else{
      claveLocal = 'tmp-'+_generarOpId();
      activos.push({...payload, codigo:claveLocal, id:claveLocal, vida:3, _guardando:true, _temporal:true});
      const _g6c=_g6Diferir('mactivo'); // R4b (G6)
      _borradoresMob.set('act:'+claveLocal,{g6c:_g6c,tipo:'insert',codigo:claveLocal,payload:envio,codigosAntes:_antesCods,fvClave:'mactivo',bor:_borMA,
        aud:{accion:'CREAR',tipo:'Activo',detalle:`Registrado desde app móvil: ${nombre}`},
        okMsg:'✅ Activo registrado correctamente'});
    }
    cerrarNuevoActivoMobile();
    renderActivos();
    _enviarActivoMob(claveLocal);
  }catch(e){
    showMobToast('Error: '+e.message);
  }finally{
    _spinnerBtnMob(btn, false);
  }
}
function abrirSubidaFotoMobile(targetInputId, previewId, btnId, modulo){
  targetInputId = targetInputId || 'mob-ea-foto';
  previewId     = previewId     || 'mob-ea-foto-preview';
  btnId         = btnId         || 'mob-btn-foto';
  modulo        = modulo        || 'Activos';
  const input = document.createElement('input');
  _avisoFotoPrivacidad();
  input.type   = 'file';
  input.accept = 'image/*';
  input.capture= 'environment';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = async () => {
    const file = input.files[0];
    document.body.removeChild(input);
    if(!file) return;
    if(file.size > 10 * 1024 * 1024){ showMobToast('La imagen no puede superar 10MB'); return; }
    const btn = document.getElementById(btnId);
    if(btn){ btn.disabled=true; btn.textContent='⏳ Comprimiendo...'; }
    try {
      const fileComprimido = await _comprimirImagenMobile(file);
      if(btn) btn.textContent='⏳ Subiendo...';
      const base64full = await new Promise((res,rej)=>{
        const r = new FileReader();
        r.onload  = ()=>res(r.result);
        r.onerror = ()=>rej(new Error('Error leyendo archivo'));
        r.readAsDataURL(fileComprimido);
      });
      const base64data = base64full.split(',')[1];
      const data = await apiPostAsync(null,'uploadFoto',{
        base64:          base64data,
        mimeType:        fileComprimido.type,
        nombreArchivo:   fileComprimido.name,
        modulo:          modulo,
        codigoRegistro:  '',
        _sessionToken:   session ? session.token : null
      }, 60000);
      if(data && data.url){
        const inp  = document.getElementById(targetInputId);
        const prev = document.getElementById(previewId);
        if(inp)  inp.value = data.url;
        if(prev){
          prev.style.display = 'block';
          prev.innerHTML = `📷 <strong>${_escHtml(file.name)}</strong> — <a href="${_escHtml(_safeUrl(data.url))}" target="_blank" style="color:#1B3A6B">Ver foto ↗</a>`;
        }
        showMobToast('✅ Foto subida correctamente');
      } else if(data && data.error==='TIMEOUT'){
        showMobToast('⏱ La subida tardó demasiado. Verifica tu señal y vuelve a intentar.');
      } else {
        showMobToast('Error al subir: '+_msgServidor(data));
      }
    } catch(e){
      showMobToast('Error: '+e.message);
    } finally {
      if(btn){ btn.disabled=false; btn.textContent='📷 Subir'; }
    }
  };
  input.click();
}
function showMobToast(msg){
  if(typeof showToast==='function'){ showToast(msg,''); return; }
  const t=document.createElement('div');
  t.textContent=msg;
  t.style.cssText='position:fixed;bottom:80px;left:50%;transform:translateX(-50%);'+
    'background:#1B3A6B;color:#fff;padding:10px 20px;border-radius:8px;'+
    'font-size:13px;z-index:9999;max-width:90vw;text-align:center;';
  document.body.appendChild(t);
  setTimeout(()=>t.remove(),3000);
}

// ════════════════════════════════════════════════════════════════
// VISOR PRIVADO DE FOTOS (cumplimiento Ley 81 de 2019 — seguridad
// de los datos). Las fotos en Drive ya NO son públicas: cualquier
// enlace de Drive ("Ver foto ↗") se intercepta aquí y la foto se pide
// al backend con la sesión activa (action=fotoBase64, que ya existía
// para el expediente imprimible), mostrándola en un visor dentro de la
// app. Si algo falla, se intenta abrir el enlace original como antes,
// para no perder funcionalidad. No modifica ninguna pantalla existente.
// ════════════════════════════════════════════════════════════════
function _driveFileIdDeUrl(url){
  const u = String(url||'');
  if(!/^https:\/\/(drive|docs)\.google\.com\//.test(u)) return null;
  const m = u.match(/\/d\/([a-zA-Z0-9_-]{10,})/) || u.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  return m ? m[1] : null;
}
function _cerrarVisorFoto(){
  const v = document.getElementById('sagae-visor-foto');
  if(!v) return;
  const u = v.getAttribute('data-blob');
  if(u){ try{ URL.revokeObjectURL(u); }catch(e){} }
  v.remove();
}
async function verFotoPrivada(url){
  const fileId = _driveFileIdDeUrl(url);
  if(!fileId || typeof session==='undefined' || !session || !session.token){
    window.open(url,'_blank','noopener');
    return;
  }
  showToast('Cargando foto...','');
  try{
    const d = await fotoBase64Cache(fileId);
    if(d && d.error==='FORBIDDEN'){ showToast('🔒 Sin permiso para ver esta foto.','error'); return; }
    if(!d || !d.ok || !d.data) throw new Error((d && d.error) || 'sin datos');
    const mime = String(d.mime || 'image/jpeg');
    const bin = atob(d.data);
    const bytes = new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++) bytes[i] = bin.charCodeAt(i);
    const blobUrl = URL.createObjectURL(new Blob([bytes],{type:mime}));
    if(!mime.startsWith('image/')){
      // Documentos (PDF, etc.): se descargan en vez de mostrarse.
      const a = document.createElement('a');
      a.href = blobUrl; a.download = 'documento-'+fileId.slice(0,8);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>{ try{ URL.revokeObjectURL(blobUrl); }catch(e){} }, 60000);
      return;
    }
    _cerrarVisorFoto();
    const v = document.createElement('div');
    v.id = 'sagae-visor-foto';
    v.setAttribute('data-blob', blobUrl);
    v.setAttribute('role','dialog');
    v.setAttribute('aria-label','Foto');
    v.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;cursor:zoom-out;';
    const img = document.createElement('img');
    img.src = blobUrl; img.alt = 'Foto';
    img.style.cssText = 'max-width:100%;max-height:100%;border-radius:6px;box-shadow:0 4px 24px rgba(0,0,0,.5);';
    const x = document.createElement('button');
    x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label','Cerrar');
    x.style.cssText = 'position:fixed;top:12px;right:12px;width:40px;height:40px;border:none;border-radius:50%;background:#fff;color:#1C1C1C;font-size:18px;cursor:pointer;';
    v.appendChild(img); v.appendChild(x);
    v.addEventListener('click', _cerrarVisorFoto);
    document.body.appendChild(v);
  }catch(e){
    console.warn('[verFotoPrivada] no se pudo cargar por el backend, se intenta el enlace original:', e);
    const w = window.open(url,'_blank','noopener');
    if(!w) showToast('No se pudo cargar la foto. Intenta de nuevo.','error');
  }
}
document.addEventListener('click', function(ev){
  if(ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
  const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
  if(!a || !_driveFileIdDeUrl(a.getAttribute('href'))) return;
  ev.preventDefault();
  verFotoPrivada(a.getAttribute('href'));
}, true);
document.addEventListener('keydown', function(ev){ if(ev.key === 'Escape') _cerrarVisorFoto(); });

// =====================================================
// Delegación de eventos (sin manejadores en línea, para poder quitar 'unsafe-inline' del CSP).
// data-act = clic, data-change = cambio, data-input = escritura; data-arg / data-arg2 = argumentos (texto ya escapado).
// Se recorre desde el elemento tocado hacia arriba como lo hacía el navegador con los onclick: si una función
// llama a stopPropagation(), los ancestros ya no se ejecutan.
// =====================================================
const _CERRADORES_MOVIL = { cerrarNuevoActivoMobile: cerrarNuevoActivoMobile, closeModal: closeModal, closeMant: closeMant };
const _ACC_CLICK_MOVIL = {
  abrirEscanerQR: ()=>abrirEscanerQR(),
  abrirMovimientoMob: (el)=>abrirMovimientoMob(el.getAttribute('data-arg')),
  abrirNuevoActivoMobile: ()=>abrirNuevoActivoMobile(),
  abrirSubidaFotoMobile: ()=>abrirSubidaFotoMobile(),
  aceptarTerminosMobile: ()=>aceptarTerminosMobile(),
  agregarFotoMantenimientoMobile: ()=>agregarFotoMantenimientoMobile(),
  agregarFotoTicketMobile: ()=>agregarFotoTicketMobile(),
  aplicarActualizacion: ()=>aplicarActualizacion(),
  cerrarEscanerQR: ()=>cerrarEscanerQR(),
  cerrarNuevoActivoMobile: ()=>cerrarNuevoActivoMobile(),
  closeMant: ()=>closeMant(),
  closeModal: ()=>closeModal(),
  closeSheet: ()=>closeSheet(),
  closeUserMenu: ()=>closeUserMenu(),
  confirmLogout: ()=>confirmLogout(),
  descartarGuardadoMob: (el,ev)=>descartarGuardadoMob(el.getAttribute('data-arg'),el.getAttribute('data-arg2'),ev),
  doLogin: ()=>doLogin(),
  filterAct: (el)=>filterAct(el.getAttribute('data-arg'),el),
  filterTkt: (el)=>filterTkt(el.getAttribute('data-arg'),el),
  forzarPassSalir: ()=>forzarPassSalir(),
  goScreen: (el)=>goScreen(el.getAttribute('data-arg'),el),
  guardarNuevoActivoMobile: ()=>guardarNuevoActivoMobile(),
  intentarCerrar: (el)=>_intentarCerrarModalMobile_(el.getAttribute('data-arg'), _CERRADORES_MOVIL[el.getAttribute('data-arg2')]),
  irMantenimientos: (el)=>{ goScreen('mantenimientos',el); renderMantenimientos(); },
  irTicketsNav: ()=>goScreen('tickets',document.getElementById('nav-tickets')),
  openActivoDetalle: (el)=>openActivoDetalle(el.getAttribute('data-arg')),
  openEditActivoSheet: (el)=>openEditActivoSheet(el.getAttribute('data-arg')),
  openMantActivo: ()=>openMantActivo(),
  openNuevoTicket: ()=>openNuevoTicket(),
  openTicketSheet: (el)=>openTicketSheet(el.getAttribute('data-arg')),
  perfilWeb: ()=>{ closeUserMenu(); showToast('Edita tu perfil desde la versión web',''); },
  quickAvance: (el)=>quickAvance(el.getAttribute('data-arg')),
  quickEdit: (el)=>quickEdit(el.getAttribute('data-arg')),
  quickEstado: (el)=>quickEstado(el.getAttribute('data-arg')),
  quickPiezas: (el)=>quickPiezas(el.getAttribute('data-arg')),
  quitarFotoMantenimientoMobile: (el)=>quitarFotoMantenimientoMobile(parseInt(el.getAttribute('data-arg'),10)),
  quitarFotoTicketMobile: (el)=>quitarFotoTicketMobile(parseInt(el.getAttribute('data-arg'),10)),
  r3ConflictoDescartar: (el)=>_r3ConflictoDescartarMob(el.getAttribute('data-arg'),el.getAttribute('data-arg2')),
  r3ConflictoGuardar: (el)=>_r3ConflictoGuardarMob(el.getAttribute('data-arg'),el.getAttribute('data-arg2')),
  reintentarGuardadoMob: (el,ev)=>reintentarGuardadoMob(el.getAttribute('data-arg'),el.getAttribute('data-arg2'),ev),
  reintentarSync: ()=>reintentarSync(),
  resolverConflictoMob: (el,ev)=>resolverConflictoMob(el.getAttribute('data-arg'),el.getAttribute('data-arg2'),ev),
  saveForcePass: ()=>saveForcePass(),
  saveMant: ()=>saveMant(),
  saveTicket: ()=>saveTicket(),
  setDashVista: (el)=>setDashVista(el.getAttribute('data-arg')),
  togglePass: (el)=>togglePass(el.getAttribute('data-arg'),el),
  toggleUserMenu: ()=>toggleUserMenu(),
  tomarTicket: (el,ev)=>tomarTicket(el.getAttribute('data-arg'),ev),
  verDetalleEscaneado: ()=>verDetalleEscaneado(),
  verificarLoginTOTP: ()=>verificarLoginTOTP(),
  volverLoginPassword: ()=>volverLoginPassword()
};
const _ACC_CHANGE_MOVIL = {
  _mobEaActualizarBloquesMant: ()=>_mobEaActualizarBloquesMant(),
  _mtActualizarBloqueRecepcion: ()=>_mtActualizarBloqueRecepcion(),
  filtrarMantenimientos: (el)=>filtrarMantenimientos(el.value),
  mtDevolucionReapertura: ()=>{ _mtActualizarBloqueDevolucion(); _mtActualizarReapertura(); },
  onChangeAsignadoMobile: (el)=>onChangeAsignadoMobile(el.value),
  onChangeDeptomobile: (el)=>onChangeDeptomobile(el.value),
  terminosCheck: (el)=>{ document.getElementById('terminos-btn').disabled=!el.checked; },
  toggleMobPiezas: (el)=>toggleMobPiezas(el.checked),
  toggleMobPiezasTicket: (el)=>toggleMobPiezasTicket(el.checked)
};
const _ACC_INPUT_MOVIL = {
  avanceValor: (el)=>{ document.getElementById('mt-avance-val').textContent=el.value; },
  checkPassStrength: (el)=>checkPassStrength(el.value),
  fvMotivoEstado: (el)=>{ if(el.value.trim().length>=3)_fvMarcar('mob-ea-motivo-estado',''); },
  fvReapMotivo: (el)=>{ if(el.value.trim())_fvMarcar('mt-reap-motivo',''); }
};
function _despacharMovil(ev, attr, tabla){
  let el = ev.target && ev.target.nodeType === 1 ? ev.target : (ev.target && ev.target.parentElement);
  while(el && el !== document){
    if(el.hasAttribute && el.hasAttribute(attr) && !el.disabled){
      const fn = tabla[el.getAttribute(attr)];
      if(fn) fn(el, ev);
      if(ev.cancelBubble) return;
    }
    el = el.parentElement;
  }
}
document.addEventListener('click', ev => _despacharMovil(ev, 'data-act', _ACC_CLICK_MOVIL));
document.addEventListener('change', ev => _despacharMovil(ev, 'data-change', _ACC_CHANGE_MOVIL));
document.addEventListener('input', ev => _despacharMovil(ev, 'data-input', _ACC_INPUT_MOVIL));

