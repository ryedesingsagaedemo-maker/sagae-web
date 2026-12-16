// Oyentes de la delegación de eventos: se registran primero para que, si una acción llama a stopPropagation(), los demás oyentes de document no la vean (igual que con onclick en línea). Las tablas _ACC_* están al final de este archivo.
function _despachar(ev, attr, tabla){
  let el = ev.target && ev.target.nodeType === 1 ? ev.target : (ev.target && ev.target.parentElement);
  while(el && el !== document){
    if(el.hasAttribute && el.hasAttribute(attr) && !el.disabled){
      const fn = tabla[el.getAttribute(attr)];
      if(fn) fn(el, ev);
      if(ev.cancelBubble){ ev.stopImmediatePropagation(); return; }
    }
    el = el.parentElement;
  }
}
document.addEventListener('click', ev => _despachar(ev, 'data-act', _ACC_CLICK));
document.addEventListener('change', ev => _despachar(ev, 'data-change', _ACC_CHANGE));
document.addEventListener('input', ev => _despachar(ev, 'data-input', _ACC_INPUT));
document.addEventListener('focusout', ev => _despachar(ev, 'data-blur', _ACC_BLUR));
document.addEventListener('keydown', ev => _despachar(ev, 'data-keydown', _ACC_KEYDOWN));
document.addEventListener('error', ev => { const el = ev.target; if(el && el.nodeType === 1 && el.hasAttribute('data-error')){ const fn = _ACC_ERROR[el.getAttribute('data-error')]; if(fn) fn(el, ev); } }, true);
const API=(window.SAGAE_CONFIG&&window.SAGAE_CONFIG.API)||"https://script.google.com/macros/s/AKfycbxSA74xU_zCdMuS6GFwbwWcYwW0JxyzlPgb08TWaJPyu8AxthZVzuY9tYbwK6oXxFPU/exec"
// ── TOKEN DE API — debe coincidir con SAGAE_API_TOKEN en Script Properties ──
// Cambiar este valor y configurar el mismo en Apps Script > Propiedades del proyecto
const API_TOKEN=(window.SAGAE_CONFIG&&window.SAGAE_CONFIG.API_TOKEN)||"SAGAE-7F2A9C41E8B6D053A1C4F9082EB37A65"; // gate mínimo — la autorización real es la sesión (ver nota en el backend)

const ROL_LABELS={admin:'Administrador',tecnico:'Técnico',consultor:'Consultor',inventario:'Inventario'};
const ROL_CLASS={admin:'s-admin',tecnico:'s-tecnico',consultor:'s-consultor',inventario:'s-inventario'};
const TIPO_ICON={
  Computadora:'🖥️',Laptop:'💻',Tablet:'📱',Móvil:'📱',Monitor:'🖥️',
  Impresora:'🖨️',Escáner:'🖨️','Lector de Código de Barras':'📷',
  Servidor:'🗄️',Router:'🔀','Switch / Hub':'🔌','Access Point':'📡',
  'Antena WiFi':'📡',Firewall:'🛡️','Cableado / Patch Panel':'🔌',
  Cámara:'📹',NVR:'📼',
  Proyector:'📽️',Televisor:'📺','Bocina / Audio':'🔊',
  UPS:'🔋',Regulador:'⚡',
  'Teléfono IP':'☎️',
  'Red / Switch':'🔌',Software:'🔑',Vehículo:'🚗',Otro:'📦'
};
const PERMS={admin:{departamentos:true,personas:true,espacios:true,activos:true,tickets:true,kanban:true,auditoria:true,usuarios:true,mobiliario:true,licencias:true,edit:true,delete:true},tecnico:{departamentos:false,personas:true,espacios:true,activos:true,tickets:true,kanban:true,auditoria:false,usuarios:false,mobiliario:true,licencias:true,edit:true,delete:false},consultor:{departamentos:false,personas:true,espacios:true,activos:true,tickets:true,kanban:true,auditoria:true,usuarios:false,mobiliario:true,licencias:true,edit:false,delete:false},inventario:{departamentos:false,personas:true,espacios:true,mobiliario:true,activos:true,tickets:false,kanban:false,auditoria:false,usuarios:false,licencias:true,edit:true,delete:false}};
let session=null,activos=[],tickets=[],auditLog=[],usuarios=[],activoActual=null,mobiliarioActual=null;
let cntActivos=0,cntTickets=0,filtroA='todos',filtroT='todos',filtroAud='todos',filtroTipo='todos';
let mobiliario=[];
let licencias=[];
let responsablesLista=[];
let departamentos=[];
let personas=[];
let espacios=[];
let pendingDelete={type:null,id:null};

// =====================================================
// SEGURIDAD: Sanitización HTML — Prevención de XSS
// =====================================================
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

function ts(){return new Date().toLocaleString('es-PA',{dateStyle:'short',timeStyle:'short'});}

// ── PARSEO ROBUSTO DE FECHAS DE REGISTRO (corrección filtro de reportes) ──
// El sistema ha guardado fechaCreacion / fecha de historial en DOS formatos
// distintos según el origen del registro:
//  1) Cliente (ts()): "MM/DD/YY, h:mm a. m./p. m." (formato que produce el
//     motor JS del navegador para el locale 'es-PA', en orden mes/día).
//  2) Servidor (Apps Script, tickets creados desde el portal público):
//     "yyyy-MM-dd HH:mm:ss" (formato ISO).
// El filtro de fechas anterior comparaba estos valores como texto plano
// (">=" / "<=") contra un valor "yyyy-MM-dd" del <input type="date">, lo
// cual solo puede funcionar quando el dato ya está en formato ISO. Con el
// formato de cliente, la comparación de texto no tiene ningún sentido y
// el filtro no devolvía resultados fiables. Esta función normaliza ambos
// formatos a un objeto Date real para que la comparación sea correcta
// sin importar el origen del registro.
function parseFechaRegistro(str){
  if(!str) return null;
  const s = String(str).trim();
  // Formato ISO del servidor: "yyyy-MM-dd HH:mm:ss" o "yyyy-MM-dd"
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if(m){
    const d = new Date(+m[1], +m[2]-1, +m[3], +(m[4]||0), +(m[5]||0), +(m[6]||0));
    return isNaN(d) ? null : d;
  }
  // Formato de cliente: "MM/DD/YY, h:mm a. m./p. m." (o variantes sin coma/espacios)
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if(m){
    const mm = parseInt(m[1],10), dd = parseInt(m[2],10);
    let yy = parseInt(m[3],10); if(yy < 100) yy += 2000;
    let hh = 0, min = 0;
    const th = s.match(/(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/i);
    if(th){
      hh = parseInt(th[1],10) % 12;
      if(/p/i.test(th[3])) hh += 12;
      min = parseInt(th[2],10);
    }
    const d = new Date(yy, mm-1, dd, hh, min);
    return isNaN(d) ? null : d;
  }
  // Último recurso: dejar que el motor lo intente interpretar
  const d = new Date(s);
  return isNaN(d) ? null : d;
}
// Compara una fecha de registro contra un rango "desde"/"hasta" (yyyy-MM-dd
// provenientes de <input type="date">), inclusive en ambos extremos.
function fechaEnRango(fechaRegistro, desdeISO, hastaISO){
  const f = parseFechaRegistro(fechaRegistro);
  if(!f) return !desdeISO && !hastaISO; // sin fecha registrada: solo pasa si no hay filtro
  if(desdeISO){
    const d = new Date(desdeISO+'T00:00:00');
    if(f < d) return false;
  }
  if(hastaISO){
    const h = new Date(hastaISO+'T23:59:59');
    if(f > h) return false;
  }
  return true;
}
function genCode(pre,n){return pre+'-'+String(n+1).padStart(4,'0');}
function parseHist(v){if(Array.isArray(v))return v;if(typeof v==='string'&&v.startsWith('['))try{return JSON.parse(v);}catch(e){}return[];}
function initials(n){if(!n)return '?';const p=n.trim().split(' ');return(p[0][0]+(p[1]?p[1][0]:'')).toUpperCase();}
// ════════════════════════════════════════════════════════════════
// NOTA DE SEGURIDAD: el hashing y la verificación de contraseñas ya
// NO ocurren en el cliente. Viven exclusivamente en Apps Script
// (hashPassSeguro_/verificarPassword_ en SAGAE_apps_script.js).
// El cliente solo envía la contraseña en texto plano por HTTPS.
// ════════════════════════════════════════════════════════════════
function togglePass(id,btn){const el=document.getElementById(id);el.type=el.type==='password'?'text':'password';btn.textContent=el.type==='password'?'👁':'🙈';}
function setSyncStatus(ok,msg){const b=document.getElementById('sync-bar'),d=document.getElementById('sync-dot');b.className='sync-bar'+(ok?'':' err');d.className='sync-dot'+(ok?'':' err');document.getElementById('sync-msg').textContent=msg;}

// ── COLA DE OPERACIONES PENDIENTES (resiliencia de red) ──────────
const _opQueue   = [];   // operaciones pendientes
let   _queueProc = false; // procesando cola
let   _isOnline  = navigator.onLine;

// Detectar cambios de conectividad
window.addEventListener('online',  ()=>{ _isOnline=true;  _flushQueue(); setSyncStatus(true,'Conexión restaurada'); });
window.addEventListener('offline', ()=>{ _isOnline=false; setSyncStatus(false,'Sin conexión — operaciones en cola'); });

// Advertir al usuario si hay pendientes al cerrar
window.addEventListener('beforeunload', e=>{
  if(_opQueue.length > 0){
    e.preventDefault();
    e.returnValue = 'Hay '+_opQueue.length+' operación(es) pendiente(s) de sincronizar. ¿Seguro que deseas salir?';
  }
});

// Identificador único de OPERACIÓN. Se genera UNA sola vez por llamada y
// se reutiliza en los 3 reintentos y en la cola de pendientes. El servidor
// recuerda el resultado durante 10 minutos: si el mismo _opId vuelve a
// llegar, NO vuelve a escribir. Sin esto, un reintento por tiempo agotado
// creaba un segundo ticket (el servidor había terminado igual, el cliente
// no podía saberlo porque la respuesta de un POST no-cors es ilegible).
// Identificadores impredecibles (crypto en vez de Math.random): la respuesta de cada
// solicitud se consulta por este identificador, así que no debe poder adivinarse.
function _aleatorioHex(nBytes){
  try{ const a=new Uint8Array(nBytes); crypto.getRandomValues(a); return Array.from(a,b=>b.toString(16).padStart(2,'0')).join(''); }
  catch(e){ return Math.random().toString(36).slice(2,12)+Math.random().toString(36).slice(2,12); }
}
function _generarOpId(){
  return 'op'+Date.now().toString(36)+_aleatorioHex(8);
}

// ════════════════════════════════════════════════════════════════════
// R3 · VARIOS TÉCNICOS A LA VEZ (versión por registro, conflictos, lectura incremental)
//  · Cada registro en memoria lleva `_version` y `actualizado` (los pone el servidor v13). Todo update
//    viaja con la `_version` que la persona leyó; si otra persona guardó antes, el servidor responde
//    CONFLICTO con el registro actual y la fila pasa a «⚠ Conflicto · Resolver».
//  · Lectura incremental: la primera carga pide &conHasta=1 y los sondeos piden &desde=<hasta>.
//    Un servidor viejo no manda `_version` ni `hasta`: todo sigue como antes (lectura completa, sin control).
// ════════════════════════════════════════════════════════════════════
const _R3_HOJAS = ['activos','mobiliario','licencias','tickets','personas','espacios','departamentos'];
const _R3_COMPLETA_MS = 15*60*1000;               // recarga completa de seguridad
const _R3_NO_CAMPO = ['id','actualizado','historial','fotos','foto','instalaciones']; // historial y fotos se unen en el servidor
const _r3Hasta = {};      // hoja → «hasta» que devolvió el servidor en la última lectura aplicada
const _r3Completa = {};   // hoja → ms de la última lectura completa aplicada
const _r3Abierto = {};    // 'hoja:codigo' → {version, base} al abrir el formulario de edición
let _r3OcultoDesde = 0;
document.addEventListener('visibilitychange', ()=>{
  if(document.hidden){ _r3OcultoDesde = Date.now(); return; }
  // volver a la pestaña tras más de 15 min oculta: el próximo sondeo es completo
  if(_r3OcultoDesde && Date.now()-_r3OcultoDesde > _R3_COMPLETA_MS) Object.keys(_r3Hasta).forEach(k=>{ delete _r3Hasta[k]; });
  _r3OcultoDesde = 0;
});
function _r3Lista(h){
  return h==='tickets'?tickets : h==='activos'?activos : h==='mobiliario'?mobiliario : h==='licencias'?licencias
       : h==='personas'?personas : h==='espacios'?espacios : h==='departamentos'?departamentos : null;
}
// Misma conversión que hace la carga inicial de cada hoja
function _r3Norm(h, r){
  const o = {...r};
  if(h==='activos'){ o.id=r.codigo; o.valor=parseFloat(r.valor)||0; o.vida=parseInt(r.vida)||3; o.historial=parseHist(r.historial); }
  else if(h==='tickets'){ o.id=r.codigo; o.avance=parseInt(r.avance)||0; o.historial=parseHist(r.historial); }
  else if(h==='mobiliario'){ o.cantidad=_cantMob(r.cantidad); o.valor=parseFloat(r.valor)||0; o.historial=parseHist(r.historial); }
  else if(h==='licencias'){ o.costoAnual=parseFloat(r.costoAnual)||0; o.cantidadTotal=parseInt(r.cantidadTotal)||0; o.instalaciones=parseHist(r.instalaciones); o.historial=parseHist(r.historial); }
  return o;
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
// Registro con envío sin confirmar (guardando, error o conflicto): una lectura del servidor no lo pisa
function _r3Pendiente(x){ return !!(x && (x._estadoGuardado || (x._pendKey && _pend.has(x._pendKey)))); }
// Aplica los `items` de una lectura incremental sobre la lista y devuelve una lista NUEVA
function _r3Mezclar(h, lista, items){
  const res = lista.slice();
  items.forEach(r=>{
    if(!r || !r.codigo) return;
    const i = res.findIndex(x=>x && x.codigo===r.codigo);
    if(i>=0 && _r3Pendiente(res[i])) return;
    const n = _r3Norm(h, r);
    if(i>=0) res[i]=n; else res.push(n);
  });
  return res;
}
// Guarda el «hasta» de una lectura completa que YA se aplicó a la lista (si el servidor es viejo no hay hasta)
function _r3Anotar(h, raw){
  if(!_R3_HOJAS.includes(h) || !raw) return;
  if(raw._hasta){ _r3Hasta[h]=raw._hasta; _r3Completa[h]=Date.now(); }
  else { delete _r3Hasta[h]; delete _r3Completa[h]; }
}
function _r3PuedeIncremental(h){ return !!_r3Hasta[h] && (Date.now()-(_r3Completa[h]||0)) < _R3_COMPLETA_MS; }
// Al abrir un formulario de edición se recuerda la versión y el estado de partida
function _r3Abrir(h, codigo){
  const r = (_r3Lista(h)||[]).find(x=>x && x.codigo===codigo);
  if(r) _r3Abierto[h+':'+codigo] = {version:r._version, base:{...r}};
}
function _r3VersionAbierta(h, codigo, reg){ const a=_r3Abierto[h+':'+codigo]; return a ? a.version : (reg&&reg._version); }
function _r3BaseAbierta(h, codigo, porDefecto){ const a=_r3Abierto[h+':'+codigo]; return a ? a.base : porDefecto; }
function _r3Cerrar(h, codigo){ delete _r3Abierto[h+':'+codigo]; }
// Pone la versión nueva del servidor en lugar del registro de la lista (si no tiene envío pendiente)
function _r3AplicarActual(h, actual){
  const l = _r3Lista(h); if(!actual || !actual.codigo || !Array.isArray(l)) return;
  const i = l.findIndex(x=>x && x.codigo===actual.codigo);
  if(i>=0 && _r3Pendiente(l[i])) return;
  const n = _r3Norm(h, actual);
  if(i>=0) l[i]=n; else l.push(n);
}
// Update de una hoja con versión, leyendo la respuesta (aplica la versión nueva, avisa si falla).
// `campos` (arreglo) = campos que este cambio quiere dejar fijos: si hay CONFLICTO se reaplican sobre la versión
// actual del servidor (el historial se une) y se reenvía una vez. Sin `campos` el conflicto solo se avisa.
async function _r3Update(h, reg, campos){
  if(!_isOnline) return apiPost(h,'update',reg);
  let res = await apiPostAsync(h,'update',reg,60000);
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
      showToast('⚠ Otra persona modificó '+(reg.codigo||'el registro')+' al mismo tiempo. Se cargó la versión nueva: revisa y repite tu cambio.','error');
    }else showToast('⚠ No se guardó el cambio en '+(reg.codigo||h)+': '+_impMotivo(res),'error');
  }
  return res;
}
async function _r3UpdateLote(pares){ // [[hoja, registro, campos], …] de 3 en 3, para no saturar el servidor
  for(let i=0;i<pares.length;i+=3) await Promise.all(pares.slice(i,i+3).map(p=>_r3Update(p[0],p[1],p[2])));
}
// Campos (no internos) cuyo valor difiere entre dos copias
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
// Instalaciones de una licencia: las del servidor + lo que esta persona añadió − lo que quitó (contra la base que leyó;
// sin base, contra la intención de la acción: {agregar:[…], quitar:[códigos de activo]}). Sin ninguna de las dos: null.
function _r3InstalacionesMias(act, payload, base, intencion){
  const clave = i=>String(i && i.activoCodigo!=null ? i.activoCodigo : JSON.stringify(i));
  let agrega=[], quita=new Set();
  if(base && base.instalaciones!==undefined){
    const b=parseHist(base.instalaciones), p=parseHist(payload.instalaciones), bk=new Set(b.map(clave)), pk=new Set(p.map(clave));
    agrega=p.filter(i=>!bk.has(clave(i))); b.forEach(i=>{ if(!pk.has(clave(i))) quita.add(clave(i)); });
  }else if(intencion){
    agrega=(intencion.agregar||[]).slice(); (intencion.quitar||[]).forEach(c=>quita.add(String(c)));
  }else return null;
  const lista=parseHist(act.instalaciones).filter(i=>!quita.has(clave(i))), ya=new Set(lista.map(clave));
  agrega.forEach(i=>{ if(!ya.has(clave(i))){ lista.push(i); ya.add(clave(i)); } });
  return {lista, agrega, quita:[...quita]};
}
// Cambios de la persona (contra lo que leyó) sobre la versión actual del servidor
function _r3Combinar(e){
  const act = e.conflicto.actual, payload = e.payload || _limpiarReg(e.registro);
  const base = (e.op && e.op.base) || null;
  const mios = base ? _r3Diff(payload, base) : _r3Diff(payload, act); // sin base, lo disputado lo gana la persona
  const otros = (e.conflicto.campos && e.conflicto.campos.length) ? e.conflicto.campos : (base ? _r3Diff(act, base) : []);
  const m = {...payload};
  Object.keys(act).forEach(k=>{
    if(k.charAt(0)==='_' || _R3_NO_CAMPO.includes(k)) return;
    if(!mios.includes(k)) m[k] = act[k];
  });
  // historial: UNIÓN de lo del servidor y lo propio (nunca la copia local sola)
  if('historial' in payload && act.historial!==undefined){ const u=_r3UnirHist(act.historial, payload.historial); m.historial=(typeof payload.historial==='string')?JSON.stringify(u):u; }
  // instalaciones (licencias): sobre las del servidor solo MI diferencia: lo que añadí se agrega y lo que quité se quita
  if('instalaciones' in payload && act.instalaciones!==undefined){
    const r = _r3InstalacionesMias(act, payload, base, e.op && e.op.intencion);
    const lista = r ? r.lista : parseHist(act.instalaciones);
    m.instalaciones = (typeof payload.instalaciones==='string') ? JSON.stringify(lista) : lista;
    if(r && (r.agrega.length||r.quita.length) && !mios.includes('instalaciones')) mios.push('instalaciones');
  }
  m._version = act._version; delete m.actualizado;
  return {payload:m, mios, otros};
}
async function _r3TraerActual(h, codigo){
  if(h==='tickets') return await apiGetTicketDetail(codigo);
  const raw = await apiGet(h);
  return (Array.isArray(raw) && !raw._failed) ? (raw.find(x=>x && x.codigo===codigo)||null) : null;
}
function _r3TxtValor(v){ return (v==null||v==='') ? '—' : (typeof v==='object' ? JSON.stringify(v) : String(v)); }
async function resolverConflicto(key){
  const e = _pend.get(key); if(!e || e.estado!=='conflicto') return;
  if(!e.conflicto || !e.conflicto.actual){
    const act = await _r3TraerActual(e.hoja, e.registro.codigo);
    if(!act){
      // sin la versión actual no hay nada que comparar: se avisa y se recarga la hoja (un formulario o acción queda descartado)
      showToast('Recarga para ver la versión actual: no se pudo traer el registro del servidor.','error');
      if(e.op.formulario){ _pend.delete(key); e.registros.forEach(r=>{ delete r._estadoGuardado; delete r._pendKey; }); _r3Cerrar(e.hoja, e.registro.codigo); closeModals(); }
      await _r3RecargarHoja(e.hoja);
      return;
    }
    e.conflicto = {actual:act, campos:(e.conflicto&&e.conflicto.campos)||[]};
  }
  const c = _r3Combinar(e), act = e.conflicto.actual;
  let bg = document.getElementById('mod-conflicto');
  if(!bg){ bg = document.createElement('div'); bg.className='modal-bg'; bg.id='mod-conflicto'; document.body.appendChild(bg); }
  const campos = [...c.mios, ...c.otros.filter(k=>!c.mios.includes(k) && !_R3_NO_CAMPO.includes(k) && k.charAt(0)!=='_')];
  const filas = campos.map(k=>{
    const otra = c.otros.includes(k);
    return '<tr'+(otra?' style="background:#FEF08A" class="cf-otra"':'')+'><td style="padding:5px 8px;font-weight:700">'+_escHtml(k)+(otra?' ⚠':'')+'</td>'
      +'<td style="padding:5px 8px">'+_escHtml(_r3TxtValor(act[k]))+'</td>'
      +'<td style="padding:5px 8px">'+(c.mios.includes(k)?_escHtml(_r3TxtValor((e.payload||e.registro)[k])):'<span style="color:var(--text3)">(no lo cambiaste)</span>')+'</td></tr>';
  }).join('');
  bg.innerHTML = '<div class="modal" style="max-width:680px;" role="dialog" aria-label="Conflicto de edición">'
    +'<div class="modal-title"><span>⚠ Otra persona modificó este registro</span><button class="modal-close" data-act="_r3ConflictoCerrar" data-arg="'+_escHtml(key)+'">✕</button></div>'
    +'<p style="font-size:12px;margin:0 0 8px">Mientras editabas <b>'+_escHtml(e.registro.codigo||'')+'</b> otra persona guardó cambios. Abajo está el registro actual del servidor y, a la derecha, tus cambios. '
    +'Los campos en amarillo son los que la otra persona cambió.</p>'
    +'<div style="max-height:46vh;overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr style="text-align:left;border-bottom:1px solid var(--border,#ddd)"><th style="padding:5px 8px">Campo</th><th style="padding:5px 8px">Versión actual (servidor)</th><th style="padding:5px 8px">Tus cambios</th></tr></thead><tbody>'
    +(filas || '<tr><td colspan="3" style="padding:8px;color:var(--text3)">Solo cambia el historial o las fotos, que se unen sin perder nada.</td></tr>')
    +'</tbody></table></div>'
    +'<p style="font-size:11px;color:var(--text3);margin:8px 0 0">El historial y las fotos de ambas personas se unen: no se pierde ningún evento.</p>'
    +'<div class="modal-actions"><button class="btn" id="cf-descartar" data-act="_r3ConflictoDescartar" data-arg="'+_escHtml(key)+'">Descartar mis cambios</button>'
    +'<button class="btn btn-p" id="cf-guardar" data-act="_r3ConflictoGuardar" data-arg="'+_escHtml(key)+'">Guardar mis cambios sobre la versión nueva</button></div></div>';
  bg.classList.add('open');
}
// ✕ en la ventana: en un formulario o acción (que no tiene fila para volver a abrirla) equivale a «Descartar mis cambios»
function _r3ConflictoCerrar(key){
  const e=_pend.get(key);
  if(e && e.op && e.op.formulario) _r3ConflictoDescartar(key); else closeModals();
}
// Recarga completa de una hoja (conserva las filas con envío pendiente)
async function _r3RecargarHoja(h){
  const raw = await apiGet(h);
  if(!Array.isArray(raw) || raw._failed) return false;
  const n = raw.map(r=>_r3Norm(h,r));
  if(h==='tickets') tickets=n; else if(h==='activos') activos=n; else if(h==='mobiliario') mobiliario=n;
  else if(h==='licencias') licencias=n; else if(h==='personas') personas=n; else if(h==='espacios') espacios=n; else if(h==='departamentos') departamentos=n;
  else return false;
  _r3Anotar(h, raw);
  if(h==='tickets'||h==='activos'||h==='mobiliario') _reinyectarPendientes(h);
  try{ renderAll(); }catch(e){}
  _r3RenderForm(h);
  return true;
}
const _R3_RENDER_FORM = {licencias:'renderLicencias', personas:'renderPersonas', espacios:'renderEspacios', departamentos:'renderDepartamentos'};
function _r3RenderForm(h){ try{ if(_R3_RENDER_FORM[h]) window[_R3_RENDER_FORM[h]](); buildDataLists(); }catch(e){} }
// Conflicto de un formulario de personas, espacios, departamentos o licencias (se guarda con _guardarConfirmado)
function _r3AbrirConflictoForm(h, obj, res, opts){
  opts = opts||{};
  const reg = _r3Buscar(h, obj) || obj, key = 'form-'+h+'-'+obj.codigo;
  _pend.set(key, {key, hoja:h, registro:reg, registros:[reg], op:{vistas:[], base:opts.base||_r3BaseAbierta(h,obj.codigo,null), intencion:opts.intencion||null, formulario:true},
    estado:'conflicto', payload:{...obj}, opId:null,
    conflicto:{actual:(res.actual&&typeof res.actual==='object')?res.actual:null, campos:Array.isArray(res.campos)?res.campos:[]}});
  reg._pendKey = key; // el registro queda protegido del sondeo mientras la ventana esté abierta
  resolverConflicto(key);
}
function _r3ConflictoGuardar(key){
  const e = _pend.get(key); if(!e || e.estado!=='conflicto' || !e.conflicto || !e.conflicto.actual) return;
  const c = _r3Combinar(e), act = e.conflicto.actual, reg = e.registro;
  if(e.op.formulario){
    e.estado = 'enviando'; // la entrada (y la protección del registro) siguen hasta terminar
    (async()=>{
      try{
        await _guardarConfirmado(e.hoja, 'update', c.payload, {base:e.op.base, intencion:e.op.intencion}); // lleva la _version del servidor: si hay otro cambio, otra ventana
        const mem = _r3Norm(e.hoja, c.payload);
        Object.keys(mem).forEach(k=>{ if(k.charAt(0)==='_' && k!=='_version') return; reg[k]=mem[k]; });
        closeModals(); _r3RenderForm(e.hoja);
        showToast('✅ Tus cambios se guardaron sobre la versión nueva','success');
      }catch(err){ if(!err.conflicto) showToast('Error: '+err.message,''); }
      finally{ if(_pend.get(key)===e){ _pend.delete(key); e.registros.forEach(r=>{ delete r._pendKey; }); } }
    })();
    return;
  }
  e.payload = c.payload; e.opId = _generarOpId(); e.conflicto = null;
  // lo que se ve en pantalla: la versión nueva con los cambios de la persona encima y los historiales unidos
  const mem = _r3Norm(e.hoja, {...c.payload, historial:_r3UnirHist(act.historial, c.payload.historial)});
  Object.keys(mem).forEach(k=>{ if(k==='_estadoGuardado'||k==='_pendKey') return; if(k.charAt(0)==='_' && k!=='_version') return; reg[k]=mem[k]; });
  closeModals();
  _enviarPend(e);
}
function _r3ConflictoDescartar(key){
  const e = _pend.get(key); if(!e) return;
  const act = e.conflicto && e.conflicto.actual;
  _pend.delete(key);
  e.registros.forEach(r=>{ delete r._estadoGuardado; delete r._pendKey; });
  if(act){
    const l = _r3Lista(e.hoja), n = _r3Norm(e.hoja, act);
    let i = l.indexOf(e.registro); if(i<0) i = l.findIndex(x=>x && x.codigo===e.registro.codigo);
    if(i>=0) l[i]=n; else l.push(n);
    if(e.hoja==='activos' && activoActual && activoActual.codigo===n.codigo) activoActual = n;
  }
  closeModals(); _pendBarra(); renderSolo(e.op.vistas);
  if(e.op.formulario){ _r3Cerrar(e.hoja, e.registro.codigo); _r3RenderForm(e.hoja); }
  showToast('Se descartaron tus cambios: queda la versión de la otra persona.','');
}

// Antes de enviar: nunca se manda `actualizado` (lo escribe el servidor). La `_version` NO se rellena desde la lista:
// en un formulario es la de cuando se abrió (si no, un conflicto resuelto a medias pisaría lo de la otra persona);
// las acciones automáticas (_r3Update) usan la del registro en memoria porque se arman con él.
function _r3PrepararEnvio(sheet, action, secure, original){
  delete secure.actualizado;
}
// Respuesta de un insert/update confirmado: la versión nueva queda en el registro en memoria
function _r3AplicarRespuesta(sheet, action, original, res){
  if(!res || res.ok!==true || !_R3_HOJAS.includes(sheet) || (action!=='update' && action!=='insert')) return;
  _r3AplicarVersion(_r3Buscar(sheet, original), res);
  if(original && typeof original==='object') _r3AplicarVersion(original, res);
}
async function apiPost(sheet,action,payload){
  // uploadFoto no necesita sheet
  const securePayload = {...(payload||{}), _apiToken: API_TOKEN, _sessionToken: session?session.token:null,
                         _opId: (payload&&payload._opId) || _generarOpId()};
  _r3PrepararEnvio(sheet,action,securePayload,payload);
  const body = JSON.stringify({sheet,action,payload:securePayload});
  try{

    if(!_isOnline){
      // Sin conexión: encolar y mostrar indicador
      _opQueue.push({sheet,action,payload,body,ts:Date.now(),intentos:0});
      _updateQueueBadge();
      setSyncStatus(false,'Sin conexión — '+_opQueue.length+' operación(es) en cola');
      return true; // no interrumpir el flujo del usuario
    }

    // Con conexión: intentar enviar con retry automático (3 intentos)
    for(let intento=1; intento<=3; intento++){
      try{
        await fetch(API,{
          method:'POST', mode:'no-cors',
          headers:{'Content-Type':'application/json'},
          body,
          // 30 s: Apps Script puede tardar más que 12 s en un arranque en
          // frío. Antes se abortaba a los 12 s aunque el servidor hubiera
          // guardado bien, y el reintento duplicaba la fila. Ahora el
          // reintento es inofensivo porque viaja con el mismo _opId.
          signal: AbortSignal.timeout(30000)
        });
        setSyncStatus(true,'Guardado · '+ts());
        return true;
      }catch(err){
        if(intento===3) throw err;
        await new Promise(r=>setTimeout(r, intento*1500)); // backoff: 1.5s, 3s
      }
    }
    return true;
  }catch(e){
    // Fallo definitivo: encolar para reintento posterior
    _opQueue.push({sheet,action,payload,body,ts:Date.now(),intentos:3});
    _updateQueueBadge();
    setSyncStatus(false,'Error de red — operación guardada en cola');
    return false;
  }
}

async function _flushQueue(){
  if(_queueProc || _opQueue.length===0 || !_isOnline) return;
  _queueProc=true;
  setSyncStatus(true,'Sincronizando '+_opQueue.length+' operación(es)...');
  while(_opQueue.length > 0 && _isOnline){
    const op = _opQueue[0];
    try{
      await fetch(API,{method:'POST',mode:'no-cors',
        headers:{'Content-Type':'application/json'},
        body:op.body,
        signal:AbortSignal.timeout(12000)
      });
      _opQueue.shift(); // éxito: sacar de la cola
      _updateQueueBadge();
    }catch(e){
      op.intentos++;
      if(op.intentos >= 5){ _opQueue.shift(); } // descartar si falló 5+ veces
      break; // esperar antes del siguiente intento
    }
  }
  _queueProc=false;
  if(_opQueue.length===0){
    setSyncStatus(true,'Todo sincronizado · '+ts());
  } else {
    setSyncStatus(false,_opQueue.length+' operación(es) pendiente(s)');
  }
}

// Intentar vaciar cola cada 30 segundos
setInterval(()=>{ if(_isOnline && _opQueue.length>0) _flushQueue(); }, 30000);

function _updateQueueBadge(){
  const badge = document.getElementById('queue-badge');
  if(!badge) return;
  if(_opQueue.length > 0){
    badge.textContent = _opQueue.length;
    badge.style.display='inline-flex';
  } else {
    badge.style.display='none';
  }
}
// ── R4a (E4): token de lectura. Las lecturas (GET) ya no llevan el token de sesión en la dirección:
// llevan `lect`, un token aparte que solo sirve para leer y vence a los 10 min. Vive SOLO en memoria
// (nunca en localStorage ni sessionStorage). Se renueva a los 8 min o ante LECTURA_EXPIRADA.
// Compatibilidad: si el servidor no entrega `lect` (servidor v13), se sigue usando `session=` como antes.
let _lectTok=null, _lectSes=null, _lectT=0, _lectProm=null, _lectVisto=false;
// _lectVisto: en ESTA sesión el servidor entregó `lect` al menos una vez. Si es así, nunca se vuelve a session= en la URL.
function _limpiarLecturas(conservarBorradorDe){ _fotoCache.clear(); _fotoBytes=0; _lectTok=null; _lectSes=null; _lectT=0; _lectVisto=false; try{ _g6LimpiarTodo(conservarBorradorDe); if(!conservarBorradorDe) _g7Soltar(); }catch(e){} } // al iniciar, cerrar o expirar la sesión (R4b: también borra los borradores del formulario, salvo los del mismo usuario al iniciar)
function _guardarLect(r, nueva){
  if(nueva) _limpiarLecturas(session && session.username); // al iniciar se conservan los borradores del MISMO usuario (recargar la página no los pierde)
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
const _FOTO_MAX_TOTAL=25*1024*1024, _FOTO_MAX_UNA=1.5*1024*1024; // tope por bytes de la caché; una foto de más de 1,5 MB no se guarda en caché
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
// ── R4a (B4): espera de 250 ms y texto normalizado (minúsculas, sin acentos) calculado una vez por registro ──
function _deb(fn, ms){ let t=null; const f=function(){ const a=arguments; clearTimeout(t); t=setTimeout(()=>fn.apply(null,a), ms||250); }; f.cancelar=()=>clearTimeout(t); return f; }
function _normTxt(s){ return String(s==null?'':s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase(); }
const _NORM_CACHE={};
// Texto de búsqueda de un registro. Se guarda junto con el texto crudo del que salió: si el registro
// cambia (edición, sondeo) el crudo ya no coincide y se recalcula; si no cambió, no se normaliza otra vez.
function _busqTxt(tipo, o, campos){
  const wm=_NORM_CACHE[tipo]||(_NORM_CACHE[tipo]=new WeakMap());
  let raw=''; for(let i=0;i<campos.length;i++){ const v=o[campos[i]]; raw+=(v==null?'':v)+'\u0001'; }
  const c=wm.get(o);
  if(c && c.raw===raw) return c.n;
  const n=_normTxt(raw); wm.set(o,{raw:raw,n:n}); return n;
}
window._busqCuenta=0; // pruebas: cuántas veces se ejecutó un filtrado de texto
_PAG_RENDER.activos=()=>renderActivos(); _PAG_RENDER.tickets=()=>renderTickets(); _PAG_RENDER.mob=()=>renderMobiliario();
_PAG_RENDER.lic=()=>renderLicencias(); _PAG_RENDER.per=()=>renderPersonas();
// Filtros de texto con espera de 250 ms (se escribe seguido: se filtra una sola vez al terminar)
const renderMobiliarioDeb=_deb(()=>renderMobiliario()), renderLicenciasDeb=_deb(()=>renderLicencias()), renderPersonasDeb=_deb(()=>renderPersonas());
const renderEspaciosDeb=_deb(()=>renderEspacios()), renderUsuariosDeb=_deb(()=>renderUsuarios());
// ── R4a (B7): carga de librerías solo cuando se usan (una vez) ──
const _libsP={};
function _cargarLibJS(src, yaEsta){
  if(yaEsta && yaEsta()) return Promise.resolve();
  if(_libsP[src]) return _libsP[src];
  return _libsP[src]=new Promise((res,rej)=>{
    const sc=document.createElement('script'); sc.src=src;
    sc.onload=()=>res();
    sc.onerror=()=>{ delete _libsP[src]; sc.remove(); rej(new Error('No se pudo cargar '+src)); };
    document.head.appendChild(sc);
  });
}

// Devuelve el arreglo de datos normalmente. Si la petición falla o expira
// por tiempo, devuelve un arreglo vacío CON una marca (_failed=true) para
// que quien llama pueda distinguir "no hay datos" de "no se pudo cargar" —
// antes ambos casos se veían idénticos en pantalla (ceros/"Sin datos"),
// lo cual confundía una falla de red con una ausencia real de información.
// La hoja "usuarios" completa solo la puede leer admin (trae correo,
// usuario, etc. — ver PERMS_SERVER/puedeLeerHoja_ en el backend). Para
// que técnico/consultor/inventario también puedan elegir un responsable
// al crear o editar un ticket, se usa este endpoint aparte que solo trae
// nombre y rol de los usuarios activos — nada sensible.
async function cargarResponsablesLista(){
  try{
    const x = await _lectJson(c=>API+'?action=responsables'+c, {mode:'cors'});
    if(!x.ok) return;
    const d = x.d;
    if(Array.isArray(d)) responsablesLista = d;
  }catch(e){ /* silencioso: el select queda solo con "Sin asignar" si falla */ }
}

async function apiGet(sheet, intento=1, params=''){
  // Google a veces devuelve 404 o se queda sin responder aunque el script
  // haya terminado. Se reintenta hasta 3 veces, con una pausa creciente.
  const MAX_INTENTOS = 3;
  try{
    // Tickets en modo ligero: historial recortado (primer evento + últimos 4)
    // y sin las fotos de los eventos. El detalle se pide al abrir el ticket.
    const modoLigero = (sheet === 'tickets' && !params.includes('mode=')) ? '&mode=light' : '';
    // R3: la lectura completa pide también el «hasta» del servidor (un servidor viejo lo ignora y manda el arreglo de siempre)
    const conHasta = (_R3_HOJAS.includes(sheet) && !params.includes('desde=')) ? '&conHasta=1' : '';
    const controller = new AbortController();
    const timeoutMs = 25000;
    const timer = setTimeout(()=>controller.abort(), timeoutMs);
    const x = await _lectJson(c=>API+'?sheet='+sheet+c+modoLigero+conHasta+params+'&t='+Date.now(), {mode:'cors', signal:controller.signal});
    clearTimeout(timer);
    if(!x.ok) throw new Error('HTTP '+x.status);
    const d = x.d;
    if(d && d.ok===false && d.error==='LECTURA_EXPIRADA') throw new Error('LECTURA_EXPIRADA'); // R4a: se reintenta con un token nuevo; nunca se toma por lista vacía
    if(d && d.ok===false && d.error==='SESSION_INVALID'){
      _sesionExpirada();
      return [];
    }
    if(d && d.ok===false && d.error==='CAMBIO_PASSWORD_OBLIGATORIO'){
      _forzarCambioPass(()=>{ loadFromSheets().then(()=>{ try{renderAll();}catch(e){} }); });
      return [];
    }
    if(d && d.ok===false && d.error==='TERMINOS_PENDIENTES'){
      _mostrarTerminos(null,()=>{ loadFromSheets().then(()=>{ try{renderAll();}catch(e){} }); });
      return [];
    }
    // R3: respuesta nueva {ok, items, hasta, completo}: se devuelve la lista con marcas (_hasta, _incr)
    if(d && d.ok===true && Array.isArray(d.items)){
      const arr = d.items.slice(); arr._hasta = d.hasta||''; arr._incr = (d.completo===false); return arr;
    }
    return Array.isArray(d) ? d : [];
  }
  catch(e){
    if(e.name==='AbortError') console.warn('Timeout cargando '+sheet+' (intento '+intento+')');
    if(intento < MAX_INTENTOS){
      await new Promise(res=>setTimeout(res, intento*1500));
      return apiGet(sheet, intento+1, params);
    }
    const fallo=[]; fallo._failed=true; return fallo;
  }
}

// Carga el detalle completo de UN ticket (con fotos e historial).
// Se usa al abrir el modal de edición/visualización de un ticket.
async function apiGetTicketDetail(codigo){
  let errSes=null; // R4a: un error de sesión/lectura NO es «el ticket no existe»: se lanza
  for(let intento=1; intento<=3; intento++){
    try{
      const x = await _lectJson(c=>API+'?action=ticket_detail&codigo='+encodeURIComponent(codigo)+c+'&t='+Date.now(),
                            {mode:'cors', signal:AbortSignal.timeout(20000)});
      if(x.ok){
        const d = x.d;
        if(d && d.ok && d.ticket) return d.ticket;
        if(d && d.ok===false && d.error==='SESSION_INVALID'){ _sesionExpirada(); throw new Error('SESSION_INVALID'); }
        if(d && d.ok===false && d.error==='LECTURA_EXPIRADA'){ errSes=new Error('LECTURA_EXPIRADA'); }
        else if(d && d.ok===false) return null; // respuesta real del servidor: no reintentar
      }
    }catch(e){ if(e && /^(SESSION_INVALID|LECTURA_)/.test(e.message)){ if(e.message==='SESSION_INVALID') throw e; errSes=e; } /* Google no respondió: reintentar */ }
    if(intento<3) await new Promise(res=>setTimeout(res, intento*1500));
  }
  if(errSes) throw errSes;
  return null;
}

// La lista de tickets llega en modo ligero. Antes de mostrar el historial
// completo o generar el expediente, se trae el ticket entero del servidor.
async function _completarHistorialTicket(t){
  if(!t || !t._histLigero) return true;
  let d=null;
  try{ d = await apiGetTicketDetail(t.codigo); }catch(e){ return false; } // error de sesión/lectura: se avisa «no se pudo cargar», no «no existe»
  if(!d) return false;
  t.historial = parseHist(d.historial);
  delete t._histLigero; delete t._histTotal;
  return true;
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

// Google Apps Script NO agrega encabezados CORS a las respuestas de
// POST (sí lo hace en GET) — confirmado en pruebas reales. Por eso este
// patrón dispara el POST "a ciegas" (modo no-cors, sin poder leer la
// respuesta) y luego pregunta el resultado real con un GET, que sí es
// legible. El servidor guarda el resultado bajo el mismo _requestId
// durante 60 segundos (ver enviarRespuesta_ en el backend).
async function apiPostAsync(sheet, action, payload, timeoutMs=60000, opts){
  const requestId = _generarRequestId();
  // _sessionToken: sin él, cualquier acción autenticada (insert/update) era
  // rechazada con SESSION_INVALID. _opId: hace que un reintento del usuario
  // no pueda crear un segundo registro.
  const securePayload = {...(payload||{}), _apiToken: API_TOKEN, _requestId: requestId,
                         _sessionToken: session?session.token:null,
                         _opId: (payload&&payload._opId) || _generarOpId()};
  _r3PrepararEnvio(sheet,action,securePayload,payload);
  fetch(API, {
    method:'POST', mode:'no-cors',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({sheet, action, payload: securePayload}),
    keepalive: !!(opts && opts.keepalive) // R4b (G7): al cerrar la página el navegador termina el envío
  }).catch(()=>{});
  if(opts && opts.keepalive && !(timeoutMs>0)) return {ok:true, _keepalive:true}; // sin sondeo (timeoutMs 0): la página se está cerrando. Con timeoutMs>0 el envío sigue sobreviviendo al cierre (keepalive) y SÍ se espera el resultado

  // Espera inicial: el servidor necesita al menos ~1s para procesar.
  // Sondear antes solo genera ejecuciones que devuelven "pending".
  await new Promise(r=>setTimeout(r, 800));

  const inicio = Date.now();
  let intervalo = 500;
  while(Date.now()-inicio < timeoutMs){
    try{
      // Límite por sondeo: si Google deja colgada una consulta, se abandona
      // y se hace otra, en vez de esperar sin fin a esa sola.
      const r = await fetch(API+'?action=resultado&requestId='+requestId+'&t='+Date.now(),
                            {mode:'cors', signal:AbortSignal.timeout(10000)});
      if(r.ok){
        const d = await r.json();
        if(d && d.error==='CAMBIO_PASSWORD_OBLIGATORIO' && action!=='cambiar_mi_password') _forzarCambioPass();
        if(d && d.error==='TERMINOS_PENDIENTES' && action!=='aceptar_terminos') _mostrarTerminos();
        if(d && !d.pending){ _r3AplicarRespuesta(sheet,action,payload,d); return d; }
      }
    }catch(e){ /* seguir intentando hasta agotar el tiempo */ }
    await new Promise(r=>setTimeout(r, intervalo));
    if(intervalo < 2000) intervalo = Math.min(intervalo * 1.4, 2000);
  }
  return {ok:false, error:'TIMEOUT', message:'El servidor tardó demasiado en responder. Intenta de nuevo.'};
}

function _sesionExpirada(){
  if(!session) return;
  session=null;_limpiarLecturas();
  clearTimeout(_inactivityTimer);
  detenerPolling();
  document.getElementById('app-screen').classList.remove('visible');
  document.getElementById('login-screen').style.display='flex';
  const err=document.getElementById('login-err');
  if(err){err.textContent='⏱ Tu sesión expiró o se inició en otro dispositivo. Vuelve a iniciar sesión.';err.style.display='block';}
}

function audit(accion,tipo,codigo,detalle){
  const e={ts:ts(),usuario:session.username,nombre:session.nombre,rol:session.rol,accion,tipo,codigo,detalle};
  auditLog.unshift(e);apiPost('auditoria','insert',e);
}


// ════════════════════════════════════════════════════════════════════
// CÓDIGOS DE BARRA — Generación, Visualización e Impresión
// ════════════════════════════════════════════════════════════════════

// Genera el SVG del Code128 en un elemento <svg> dado su id
// R4a (B7): JsBarcode y qrcode se descargan solo cuando se necesitan (etiquetas, ficha, QR del 2FA).
function _cargarBarcodeLib(){ return _cargarLibJS('vendor/JsBarcode.all.min.js', ()=>typeof JsBarcode!=='undefined'); }
function _cargarQRLib(){ return _cargarLibJS('vendor/qrcode.js', ()=>typeof QRCode!=='undefined'); }
async function generarBarcode(svgId, codigo){
  try{
    await _cargarBarcodeLib();
    if(typeof JsBarcode === 'undefined') return;
    JsBarcode('#'+svgId, codigo, {
      format:"CODE128",
      width:2,
      height:50,
      displayValue:true,
      fontOptions:"bold",
      fontSize:12,
      margin:4,
      background:"#FFFFFF",
      lineColor:"#000000"
    });
  }catch(e){ console.warn('Barcode error:',e); }
}

// ── HISTORIAL DE CÓDIGO DE BARRAS — creación (impresión) y lectura ──
// Registra el evento en el historial del propio registro (activo o
// mobiliario) y en la auditoría general, igual que cualquier otra
// acción del sistema (edición, reasignación, etc.)
function _pushHistorialItem(tipo, codigo, evento){
  const src = tipo==='mobiliario' ? mobiliario : activos;
  const item = src.find(x=>x.codigo===codigo);
  if(!item) return;
  item.historial = parseHist(item.historial);
  item.historial.push(evento);
  _r3Update(tipo==='mobiliario'?'mobiliario':'activos', item, []).catch(()=>{});
}

function registrarEventoEtiqueta(tipo, codigo){
  _pushHistorialItem(tipo, codigo, {
    tipo:'Etiqueta impresa',
    desc:`Etiqueta de código de barras (Code128) impresa por ${session.nombre}`,
    fecha:ts(), usuario:session.nombre, color:'blue'
  });
  audit('CREAR', tipo==='mobiliario'?'Mobiliario':'Activo', codigo, 'Etiqueta de código de barras impresa');
}

function registrarEventoLectura(tipo, codigo){
  _pushHistorialItem(tipo, codigo, {
    tipo:'Lectura de código',
    desc:`Código escaneado con lector físico por ${session.nombre}`,
    fecha:ts(), usuario:session.nombre, color:'green'
  });
  audit('CONSULTAR', tipo==='mobiliario'?'Mobiliario':'Activo', codigo, 'Código de barras leído con lector físico');
}

// Abrir el modal de impresión de etiqueta — sirve tanto para activos
// como para mobiliario según el parámetro "tipo"
function abrirEtiqueta(codigo, tipo){
  tipo = tipo || 'activo';
  const src = tipo==='mobiliario' ? mobiliario : activos;
  const a = src.find(x=>x.codigo===codigo);
  if(!a) return;
  const modal = document.getElementById('modal-etiqueta');
  if(!modal) return;
  modal._tipo = tipo;
  modal._codigo = codigo;
  // Nombre + código en PREVIEW del modal
  const nombreText = a.nombre;
  const codigoText = a.codigo + (a.tipo?' · '+a.tipo:'');
  document.getElementById('prev-nombre').textContent = nombreText;
  document.getElementById('prev-codigo').textContent = codigoText;
  // Nombre + código en ÁREA DE IMPRESIÓN
  document.getElementById('print-nombre').textContent = nombreText;
  document.getElementById('print-codigo').textContent = codigoText;
  modal.classList.add('open');
  setTimeout(()=>{
    generarBarcode('prev-barcode-svg', a.codigo);
    generarBarcode('print-barcode-svg', a.codigo);
  }, 150);
  modal._codigoBarras = a.codigo; // imprimirEtiqueta espera la librería y vuelve a dibujar antes de imprimir
}

// Cerrar modal de etiqueta
function cerrarEtiqueta(){
  const modal = document.getElementById('modal-etiqueta');
  if(modal) modal.classList.remove('open');
}

// Imprimir etiqueta — y registrar el evento en el historial del
// activo o mobiliario correspondiente
async function imprimirEtiqueta(){
  const modal = document.getElementById('modal-etiqueta');
  // R4a (B7): esperar la carga de JsBarcode y que el código de barras esté dibujado ANTES de imprimir
  try{
    await _cargarBarcodeLib();
    if(modal && modal._codigoBarras){ await generarBarcode('prev-barcode-svg', modal._codigoBarras); await generarBarcode('print-barcode-svg', modal._codigoBarras); }
  }catch(e){ showToast('No se pudo cargar la librería de códigos de barras. Revisa la conexión.','error'); return; }
  const area = document.getElementById('print-etiqueta-area');
  if(area) area.style.display = 'flex';
  // Agregar clase al body para activar el CSS de impresión de etiqueta
  document.body.classList.add('printing-label');
  setTimeout(()=>{
    window.print();
    // Quitar la clase y ocultar el área después de imprimir
    setTimeout(()=>{
      document.body.classList.remove('printing-label');
      if(area) area.style.display = 'none';
    }, 500);
  }, 100);
  if(modal && modal._codigo){
    registrarEventoEtiqueta(modal._tipo||'activo', modal._codigo);
  }
}

// ── BÚSQUEDA POR ESCÁNER ──────────────────────────────────────────
// Un lector USB actúa como teclado — escribe el código + Enter
// Detectamos secuencias rápidas (velocidad de escáner > 50 chars/seg)
// y las redirigimos a la búsqueda de activos

let _scanBuffer = '';
let _scanTimer = null;
const _SCAN_SPEED = 50;   // ms máximo entre teclas para considerar que es un escáner
const _SCAN_MIN_LEN = 6;  // longitud mínima para procesar (ACT-0001 = 8 chars)

document.addEventListener('keydown', function(e){
  // Solo procesar si no hay un input/textarea enfocado (excepto el buscador)
  const active = document.activeElement;
  const isInput = active && (active.tagName==='INPUT'||active.tagName==='TEXTAREA'||active.tagName==='SELECT');
  const isSearchBar = active && (active.id==='global-search'||active.id==='main-search'||active.id==='search-bar'||active.classList.contains('search-inp'));

  // Si el Enter llega después de un buffer rápido — procesar como escáner
  if(e.key==='Enter' && _scanBuffer.length >= _SCAN_MIN_LEN){
    e.preventDefault();
    const codigo = _scanBuffer.trim().toUpperCase();
    _scanBuffer = '';
    clearTimeout(_scanTimer);
    procesarCodigoEscaneado(codigo);
    return;
  }

  // Si hay un input enfocado que no es el buscador, no interceptar
  if(isInput && !isSearchBar) return;

  // Acumular caracteres al buffer del escáner
  if(e.key.length === 1){
    _scanBuffer += e.key;
    clearTimeout(_scanTimer);
    _scanTimer = setTimeout(()=>{ _scanBuffer=''; }, _SCAN_SPEED);
  }
});

// Procesar el código escaneado — buscar en activos y abrir el detalle
function procesarCodigoEscaneado(rawCodigo){
  if(!rawCodigo) return;
  let codigo = rawCodigo.trim().toUpperCase();

  // ── Buscar por código exacto (ACT-XXXX) o número de serie ─────
  const activo = activos.find(a=>
    a.codigo.toUpperCase()===codigo ||
    (a.serial && a.serial.toUpperCase()===codigo)
  );
  if(activo){
    // Verificar que el rol puede ver el detalle del activo
    const per = PERMS[session.rol]||{};
    if(!per.activos){
      showToast('⛔ Sin permiso para ver activos','');
      return;
    }
    registrarEventoLectura('activo', activo.codigo);
    showDetalle(activo.codigo);
    showToast('✅ '+activo.codigo+' — '+activo.nombre,'success');
    return;
  }

  // ── Buscar como mobiliario ──────────────────────────────────────
  const mob = mobiliario.find(m=>m.codigo && m.codigo.toUpperCase()===codigo);
  if(mob){
    const per = PERMS[session.rol]||{};
    if(!per.mobiliario){
      showToast('⛔ Sin permiso para ver mobiliario','');
      return;
    }
    registrarEventoLectura('mobiliario', mob.codigo);
    showDetalleMob(mob.codigo);
    showToast('✅ '+mob.codigo+' — '+mob.nombre,'success');
    return;
  }

  // ── Buscar como ticket ────────────────────────────────────────
  const ticket = tickets.find(t=>t.codigo.toUpperCase()===codigo);
  if(ticket){
    const per = PERMS[session.rol]||{};
    if(per.tickets){
      go('tickets', document.getElementById('nav-tickets'));
      showToast('🎫 Ticket encontrado: '+ticket.titulo,'');
    } else {
      showToast('⛔ Sin permiso para ver tickets','');
    }
    return;
  }

  showToast('⚠️ Código "'+codigo+'" no encontrado','');
}


// ── MODO ESCÁNER ─────────────────────────────────────────────────
function activarModoEscaneo(){
  const input = document.getElementById('global-search');
  if(!input) return;
  input.value = '';
  input.focus();
  input.placeholder = '📷 Listo — escanea el código de barras o QR...';
  input.style.borderColor = 'var(--gold, #C9A84C)';
  input.style.boxShadow = '0 0 0 2px rgba(201,168,76,0.3)';
  showToast('📷 Modo escaneo activo — apunta el lector al código','');
  // Restaurar placeholder después de 8 segundos
  setTimeout(()=>{
    input.placeholder = 'Buscar o escanear código...';
    input.style.borderColor = '';
    input.style.boxShadow = '';
  }, 8000);
  // Al presionar Enter en modo escaneo → buscar activo
  input.onkeydown = function(e){
    if(e.key === 'Enter'){
      e.preventDefault();
      const codigo = input.value.trim().toUpperCase();
      input.value = '';
      input.placeholder = 'Buscar o escanear código...';
      input.style.borderColor = '';
      input.style.boxShadow = '';
      if(codigo) procesarCodigoEscaneado(codigo);
    }
  };
}

// ── CARGA INICIAL DE PANTALLA (SIN DATOS) ──────────────────────────
// Antes, esta función descargaba TODAS las hojas (incluida "usuarios",
// con passHash) al navegador ANTES de que la persona iniciara sesión.
// Ahora el login se resuelve enteramente en el servidor (procesarLogin)
// y los datos solo se cargan DESPUÉS de obtener una sesión válida.
function mostrarPantallaLogin(){
  document.getElementById('loading-overlay').style.display='none';
  document.getElementById('login-screen').style.display='flex';
  cargarNombreInstitucion();
}

async function cargarNombreInstitucion(){
  const el = document.getElementById('login-institucion');
  try{
    const r = await fetch(API+"?action=config&t="+Date.now(), {mode:"cors"});
    const d = await r.json();
    _fvRecibirConfig(d);
    const nombre = (d && d.ok && d.nombreInstitucion) ? d.nombreInstitucion : '';
    if(el) el.textContent = nombre;
    if(nombre) document.title = 'SAGAE — ' + nombre;
  }catch(e){ /* si falla, se deja el título genérico de SAGAE */ }
}

// Ejecuta un arreglo de funciones (cada una debe devolver una Promise) en
// lotes de tamaño "lote", con una pausa de "pausaMs" entre cada lote, en
// vez de disparar todas a la vez. Devuelve los resultados en el mismo
// orden que las tareas recibidas. Reduce el número de ejecuciones
// simultáneas que llegan a Apps Script en un mismo instante.
async function _cargarEnLotes(tareas, lote=3, pausaMs=250){
  const resultados = new Array(tareas.length);
  for(let i=0; i<tareas.length; i+=lote){
    const grupo = tareas.slice(i, i+lote);
    const parciales = await Promise.all(grupo.map(fn=>fn()));
    parciales.forEach((r,j)=>{ resultados[i+j] = r; });
    if(i+lote < tareas.length) await new Promise(res=>setTimeout(res, pausaMs));
  }
  return resultados;
}

async function loadFromSheets(){
  const lt=document.getElementById('loading-text'),ls=document.getElementById('loading-sub');
  const cancelBtn=document.getElementById('loading-cancel-btn');
  cancelBtn.style.display='none';
  _fvCargarEsquemas(); // R2: reglas de validación del servidor (no bloquea la carga)
  if(_cargaInicial){ // esqueleto en vez de tabla vacía mientras llegan los datos
    const ta=document.getElementById('tb-activos'),tt=document.getElementById('tb-tickets');
    if(ta) ta.innerHTML=_esqueletoFilas(10);
    if(tt) tt.innerHTML=_esqueletoFilas(9);
  }
  const _avisoLargo = setTimeout(()=>{ ls.textContent='Esto está tardando más de lo normal, seguimos intentando...'; }, 8000);
  const _avisoCancelar = setTimeout(()=>{ cancelBtn.style.display='inline-block'; }, 20000);
  try{
  // ═══════════════════════════════════════════════════════════════════
  // CARGA DIFERIDA EN DOS FASES
  // ═══════════════════════════════════════════════════════════════════
  // ANTES: se descargaban 9 hojas en lotes de 3 ANTES de mostrar algo.
  // Con 139+ tickets y todo su historial+fotos en JSON, la descarga
  // podía tardar 30-60 s y el técnico pensaba que el sistema no entraba.
  //
  // AHORA:
  //   Fase 1 (bloqueante): activos + tickets + responsables (~2-4 s)
  //          → se cierra el overlay, se renderiza el dashboard
  //   Fase 2 (background): usuarios, auditoría, mobiliario, licencias,
  //          personas, espacios, departamentos → se cargan sin bloquear
  //          la pantalla. Si el técnico navega a esos módulos antes de
  //          que terminen, los encuentra vacíos temporalmente.
  // ═══════════════════════════════════════════════════════════════════

  // ── FASE 1: lo mínimo para que el dashboard sea útil ──────────────
  lt.textContent='Cargando datos esenciales...';
  ls.textContent='Activos y tickets...';

  const [rawA, rawT] = await _cargarEnLotes([
    ()=> apiGet('activos'),
    ()=> apiGet('tickets'),
    ()=> cargarResponsablesLista()
  ], 3, 100);

  activos  = rawA.map(r=>({...r,id:r.codigo,valor:parseFloat(r.valor)||0,vida:parseInt(r.vida)||3,historial:parseHist(r.historial)}));
  cntActivos = activos.length;
  tickets  = rawT.map(r=>({...r,id:r.codigo,avance:parseInt(r.avance)||0,historial:parseHist(r.historial)}));
  _r3Anotar('activos',rawA); _r3Anotar('tickets',rawT);
  _reinyectarPendientes('activos'); _reinyectarPendientes('tickets'); // una fila «Guardando…»/«No se guardó» no desaparece con una recarga
  cntTickets = tickets.length;
  _cargaInicial = false;

  // Avisar si hubo falla parcial en lo esencial
  const hojasFallidas = [];
  if(rawA._failed) hojasFallidas.push('Activos');
  if(rawT._failed) hojasFallidas.push('Tickets');
  if(hojasFallidas.length){
    setSyncStatus(false, '⚠ No se pudo cargar: '+hojasFallidas.join(', ')+'. Toca para reintentar.');
    setTimeout(()=>showToast('⚠ Algunos datos no cargaron ('+hojasFallidas.join(', ')+'). Usa el botón de sincronizar para reintentar.', 'error'), 800);
  } else {
    setSyncStatus(true,'Conectado a Google Sheets');
  }

  // Renderizar el dashboard inmediatamente con lo que ya hay
  lt.textContent='¡Sistema listo!';
  ls.textContent=`✅ ${activos.length} activos · ${tickets.length} tickets`;
  if(typeof buildDataLists === 'function') buildDataLists();
  if(session) renderAll();

  clearTimeout(_avisoLargo); clearTimeout(_avisoCancelar); cancelBtn.style.display='none';

  // ── FASE 2: el resto en segundo plano, sin bloquear ───────────────
  // Se ejecuta DESPUÉS de que el overlay se cierra y el dashboard
  // es visible. Los módulos que dependen de estos datos (auditoría,
  // mobiliario, licencias, etc.) se renderizan al completar.
  if(session) _cargarDatosSecundarios();

  return true;
  }catch(err){
    clearTimeout(_avisoLargo); clearTimeout(_avisoCancelar); cancelBtn.style.display='none';
    console.error('Error cargando datos:',err);
    if(_cargaInicial){ _cargaInicial=false; try{ renderActivos(); renderTickets(); }catch(e2){} }
    lt.textContent='⚠️ Error de conexión';
    ls.textContent='Verifica tu conexión e intenta de nuevo.';
    setSyncStatus(false,'Error de conexión');
    return false;
  }
}

// Carga datos que NO son necesarios para el dashboard inicial.
// No bloquea la pantalla. Se ejecuta en segundo plano.
async function _cargarDatosSecundarios(){
  try{
    const [rawU, rawAud, rawMob0, rawLic0, rawPer0, rawEsp0, rawDep0] = await _cargarEnLotes([
      ()=> (session && session.rol==='admin') ? apiGet('usuarios') : Promise.resolve([]),
      ()=> apiGet('auditoria').catch(()=>[]),
      ()=> apiGet('mobiliario').catch(()=>[]),
      ()=> apiGet('licencias').catch(()=>[]),
      ()=> apiGet('personas').catch(()=>[]),
      ()=> apiGet('espacios').catch(()=>[]),
      ()=> apiGet('departamentos').catch(()=>[]),
    ], 3, 300);

    usuarios = rawU.map(r=>({...r}));
    auditLog = rawAud.slice().reverse();
    mobiliario = Array.isArray(rawMob0) ? rawMob0.map(r=>({
      ...r, cantidad:_cantMob(r.cantidad), valor:parseFloat(r.valor)||0, historial:parseHist(r.historial)
    })) : [];
    _reinyectarPendientes('mobiliario');
    _r3Anotar('mobiliario',rawMob0); _r3Anotar('licencias',rawLic0); _r3Anotar('personas',rawPer0); _r3Anotar('espacios',rawEsp0); _r3Anotar('departamentos',rawDep0);
    licencias = Array.isArray(rawLic0) ? rawLic0.map(r=>({
      ...r, costoAnual:parseFloat(r.costoAnual)||0, cantidadTotal:parseInt(r.cantidadTotal)||0,
      instalaciones: parseHist(r.instalaciones), historial: parseHist(r.historial)
    })) : [];
    personas     = Array.isArray(rawPer0) ? rawPer0.map(r=>({...r})) : [];
    espacios     = Array.isArray(rawEsp0) ? rawEsp0.map(r=>({...r})) : [];
    departamentos= Array.isArray(rawDep0) ? rawDep0.map(r=>({...r})) : [];

    if(typeof _depreCache !== 'undefined') _depreCache.clear();
    if(typeof buildDataLists === 'function') buildDataLists();
    // Re-renderizar ahora que hay datos completos (auditoría, kanban, etc.)
    // Proteger contra sesión expirada durante la carga en background
    if(session) renderAll();
  }catch(e){
    console.warn('[SAGAE] Carga secundaria parcial:',e.message);
    // No bloquear nada: el dashboard ya está visible y funcional
  }
}

// Escape manual si la carga inicial de datos se cuelga de verdad — regresa
// al login sin dejar a la persona atrapada mirando el spinner sin salida.
function _cancelarCargaYVolver(){
  document.getElementById('loading-overlay').style.display='none';
  document.getElementById('loading-cancel-btn').style.display='none';
  if(session){ apiPostAsync(null,'cerrar_sesion',{_sessionToken:session.token}).catch(()=>{}); }
  session=null;_limpiarLecturas();
  document.getElementById('login-screen').style.display='flex';
  const err=document.getElementById('login-err');
  if(err){ err.textContent='La carga se canceló. Intenta iniciar sesión de nuevo.'; err.style.display='block'; }
}

// Rate limiting — máximo 5 intentos, bloqueo de 5 minutos
const _loginAttempts = {count:0, blockedUntil:0};
let _preAuthToken = null; // token temporal entre el paso de contraseña y el de verificación en dos pasos

async function doLogin(){
  const ahora = Date.now();
  if(_loginAttempts.blockedUntil > ahora){
    const segs = Math.ceil((_loginAttempts.blockedUntil - ahora)/1000);
    const mins = Math.ceil(segs/60);
    const err=document.getElementById('login-err');
    err.textContent=`⛔ Demasiados intentos fallidos. Espera ${mins} minuto${mins>1?'s':''} antes de intentar de nuevo.`;
    err.style.display='block';
    return;
  }
  const u=document.getElementById('l-user').value.trim(),p=document.getElementById('l-pass').value;
  const err=document.getElementById('login-err'),ll=document.getElementById('login-loading');
  err.style.display='none';
  if(!u||!p){err.textContent='Ingresa usuario y contraseña.';err.style.display='block';return;}
  ll.style.display='block';
  ll.textContent='Verificando credenciales...';
  // Si la espera se alarga, avisar que sigue trabajando en vez de dejar
  // el mismo texto estático — así no parece que la pantalla se congeló.
  const _avisoLargo = setTimeout(()=>{
    ll.textContent='Esto está tardando más de lo normal, seguimos intentando...';
  }, 8000);

  // La verificación de contraseña ocurre ENTERAMENTE en el servidor.
  // El cliente nunca ve ni calcula passHash de nadie.
  let resp;
  try{
    resp = await apiPostAsync(null,'procesarLogin',{username:u,password:p,plataforma:'web'});
    // Reintento automático y silencioso si fue por tiempo agotado (puede ser
    // un "cold start" de Apps Script, o la cuota de ejecuciones simultáneas
    // saturada por otras sesiones activas en ese instante). En el segundo
    // caso, reintentar de inmediato golpea al servidor en el mismo momento
    // de congestión — por eso se espera un lapso corto y aleatorio (1-2.5s)
    // antes de reintentar, dando tiempo a que la cuota se libere.
    if(resp && resp.error==='TIMEOUT'){
      ll.textContent='Seguimos intentando conectar con el servidor...';
      await new Promise(res=>setTimeout(res, 1000 + Math.random()*1500));
      resp = await apiPostAsync(null,'procesarLogin',{username:u,password:p,plataforma:'web'});
    }
  }catch(e){
    clearTimeout(_avisoLargo);
    ll.style.display='none';
    err.textContent='⚠ No se pudo contactar al servidor. Verifica tu conexión.';
    err.style.display='block';
    return;
  }
  clearTimeout(_avisoLargo);

  if(resp && resp.ok && resp.requiereTOTP){
    // La contraseña era correcta, pero este usuario tiene activada la
    // verificación en dos pasos — todavía no hay sesión. Se guarda el
    // preAuthToken (de un solo uso, expira en minutos) y se muestra
    // el paso del código en vez de terminar el login aquí.
    ll.style.display='none';
    _preAuthToken = resp.preAuthToken;
    document.getElementById('login-pass-wrap').style.display='none';
    document.getElementById('login-totp-wrap').style.display='block';
    err.style.display='none';
    setTimeout(()=>document.getElementById('l-totp')?.focus(), 50);
  }else if(resp && resp.ok){
    ll.style.display='none';
    _loginAttempts.count=0;_loginAttempts.blockedUntil=0;
    await _completarLoginExitoso_(resp, err);
  }else{
    ll.style.display='none';
    if(resp && resp.error==='BLOCKED'){
      err.textContent='⛔ '+(resp.message||'Demasiados intentos fallidos. Espera 5 minutos.');
    }else if(resp && (resp.error==='TIMEOUT' || resp.error==='NETWORK')){
      // No es un fallo de credenciales — no debe acusar a la contraseña
      // ni contar como intento fallido, porque nunca se llegó a verificar.
      err.textContent='⚠ '+(resp.message||'No se pudo conectar con el servidor. Verifica tu conexión e intenta de nuevo.');
    }else if(resp && resp.error==='MISSING_FIELDS'){
      err.textContent='Ingresa usuario y contraseña.';
    }else if(resp && resp.error==='INVALID_CREDENTIALS'){
      // Este es el ÚNICO caso que realmente significa "clave equivocada"
      // y el único que debe contar como intento fallido.
      _loginAttempts.count++;
      if(_loginAttempts.count >= 5){
        _loginAttempts.blockedUntil = Date.now() + 5*60*1000;
        _loginAttempts.count = 0;
        err.textContent='⛔ 5 intentos fallidos. Espera 5 minutos.';
      } else {
        err.textContent=`Usuario o contraseña incorrectos. Intento ${_loginAttempts.count}/5.`;
      }
    }else{
      // Cualquier otro código de error es INESPERADO (bug de servidor,
      // hoja mal formada, etc.) — NO es un problema de credenciales y
      // NO debe contarse como intento fallido. Se muestra tal cual para
      // poder diagnosticarlo, en vez de ocultarlo detrás de "clave incorrecta".
      err.textContent='⚠ '+_textoErr(resp,'No se pudo iniciar sesión. Intenta de nuevo; si se repite, avisa al administrador.');
    }
    err.style.display='block';
  }
}

// Segundo paso del login: el usuario ya escribió su código de 6
// dígitos. Se envía junto con el preAuthToken (nunca la contraseña de
// nuevo) — si coincide, el servidor entrega la sesión real y se
// continúa exactamente igual que un login sin verificación en dos pasos.
async function verificarLoginTOTP(){
  const codigo = document.getElementById('l-totp').value.trim();
  const err = document.getElementById('login-err');
  const ll  = document.getElementById('login-loading');
  err.style.display='none';
  if(!codigo || codigo.length!==6){ err.textContent='Ingresa el código de 6 dígitos.'; err.style.display='block'; return; }
  ll.style.display='block'; ll.textContent='Verificando código...';

  let resp;
  try{
    resp = await apiPostAsync(null,'procesarLoginTOTP',{preAuthToken:_preAuthToken, codigo, plataforma:'web'});
  }catch(e){
    ll.style.display='none';
    err.textContent='⚠ No se pudo contactar al servidor. Verifica tu conexión.'; err.style.display='block';
    return;
  }

  if(resp && resp.ok){
    ll.style.display='none';
    _loginAttempts.count=0; _loginAttempts.blockedUntil=0;
    await _completarLoginExitoso_(resp, err);
  }else{
    ll.style.display='none';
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

// Volver del paso de código de verificación al de usuario/contraseña
// (por ejemplo si el usuario se equivocó de cuenta).
function volverLoginPassword(){
  _preAuthToken = null;
  document.getElementById('l-totp').value='';
  document.getElementById('login-totp-wrap').style.display='none';
  document.getElementById('login-pass-wrap').style.display='block';
  document.getElementById('login-err').style.display='none';
}

// Continuación común tras un login completamente exitoso (con o sin
// verificación en dos pasos) — antes vivía dentro de doLogin(); se
// extrajo para no duplicarla entre los dos caminos.
async function _completarLoginExitoso_(resp, err){
  session={username:resp.username, nombre:resp.nombre, rol:resp.rol, token:resp.token};
  _guardarLect(resp, true); // R4a: token de lectura solo en memoria

  // 2FA obligatorio: la sesión es restringida; solo sirve para activar la verificación en dos pasos.
  if(resp.enrolar2FA){ _mostrarEnrolar2FA(); return; }

  // Contraseña temporal: el servidor deja la sesión restringida, así que NO se carga
  // nada hasta que el cambio salga bien; entonces se continúa con la carga normal.
  if(resp.mustChange===true||resp.mustChange==='true'||resp.mustChange==='TRUE'){
    document.getElementById('login-screen').style.display='none';
    _forzarCambioPass(()=>{ _completarLoginExitoso_({...resp, mustChange:false}, err); });
    return;
  }

  // Términos de Uso sin aceptar (después de la contraseña): tampoco se carga nada hasta aceptar.
  if(resp.terminosPendiente===true){
    document.getElementById('login-screen').style.display='none';
    _mostrarTerminos(resp.terminosVersion,()=>{ _completarLoginExitoso_({...resp, terminosPendiente:false}, err); });
    return;
  }

  document.getElementById('loading-overlay').style.display='flex';
  document.getElementById('login-screen').style.display='none';
  const cargado = await loadFromSheets();
  document.getElementById('loading-overlay').style.display='none';
  if(!cargado){
    // Si falla la carga de datos, no dejamos a la persona a medias:
    // cerramos la sesión recién creada y la devolvemos al login.
    apiPostAsync(null,'cerrar_sesion',{_sessionToken:session.token}).catch(()=>{});
    session=null;_limpiarLecturas();
    document.getElementById('login-screen').style.display='flex';
    volverLoginPassword();
    err.textContent='⚠ No se pudieron cargar los datos. Intenta de nuevo.';
    err.style.display='block';
    return;
  }

  const scanBtn = document.getElementById('scan-mode-btn');
  if(scanBtn){
    scanBtn.style.display = ['admin','tecnico','inventario'].includes(session.rol) ? 'inline-flex' : 'none';
  }
  document.getElementById('app-screen').classList.add('visible');
  document.getElementById('sb-username').textContent=session.username;
  document.getElementById('sb-avatar').textContent=initials(session.nombre);
  document.getElementById('sb-profile-name').textContent=session.nombre;
  document.getElementById('sb-profile-role').textContent=ROL_LABELS[session.rol]||session.rol;
  const rb=document.getElementById('sb-role-badge');rb.textContent=ROL_LABELS[session.rol]||session.rol;rb.className='sb-role role-'+session.rol;
  applyPerms();audit('LOGIN','Sistema','—','Inicio de sesión exitoso');renderDash();
  _pollingPanel='dashboard'; iniciarPolling(); _pedirPermisosNotif();
  resetInactivityTimer();
  iniciarControlSesionUnica(); // ahora solo hace session_check periódico
}

async function doLogout(){
  try{ if(_g7Pend.size) await _g7EnviarYa(); }catch(e){} // R4b (G7): lo que esté en espera (eliminar + Deshacer) se envía ANTES de cerrar la sesión
  if(session && session.token){
    apiPostAsync(null,'cerrar_sesion',{_sessionToken:session.token}).catch(()=>{});
  }
  audit('LOGOUT','Sistema','—','Cierre de sesión');session=null;_limpiarLecturas();activoActual=null;
  clearTimeout(_inactivityTimer);
  document.getElementById('app-screen').classList.remove('visible');document.getElementById('login-screen').style.display='flex';
  detenerPolling();
  document.getElementById('l-user').value='';document.getElementById('l-pass').value='';
  volverLoginPassword();
  document.querySelectorAll('.pnl').forEach(p=>p.classList.remove('on'));document.getElementById('pnl-dashboard').classList.add('on');
  document.querySelectorAll('.sb-item').forEach(i=>i.classList.remove('on'));document.getElementById('nav-dashboard').classList.add('on');
  document.getElementById('nav-detalle').style.display='none';document.getElementById('nav-miperfil').style.display='none';
  // Limpiar datos en memoria — ya no deben quedar en el navegador
  usuarios=[];activos=[];tickets=[];auditLog=[];mobiliario=[];personas=[];espacios=[];departamentos=[];
}

function applyPerms(){
  const p=PERMS[session.rol]||{};
  ['activos','tickets','kanban','auditoria','usuarios','mobiliario','personas','espacios','departamentos'].forEach(m=>{const el=document.getElementById('nav-'+m);if(el)el.classList.toggle('locked',!p[m]);});
  const repEl=document.getElementById('nav-reportes');
  if(repEl) repEl.classList.toggle('locked', session.rol==='inventario');
  document.getElementById('nav-miperfil').style.display='flex';
  // Respaldo y alertas: solo administrador (el servidor también lo exige)
  ['backup-admin-bar','alertas-admin-bar'].forEach(i=>{const b=document.getElementById(i);if(b)b.style.display=session.rol==='admin'?'flex':'none';});
}

function go(panel,el){
  document.querySelectorAll('.sb-item').forEach(i=>i.classList.remove('on'));
  document.querySelectorAll('.pnl').forEach(i=>i.classList.remove('on'));
  if(el&&!el.classList.contains('locked'))el.classList.add('on');
  document.getElementById('pnl-'+panel).classList.add('on');
  // Smart polling — actualizar panel activo y limpiar badge
  _pollingPanel = panel;
  if(panel==='tickets'||panel==='kanban') _limpiarBadgeNav();
  const titles={dashboard:'Dashboard',activos:'Inventario de activos',detalle:'Detalle del activo',tickets:'Gestión de tickets',kanban:'Kanban de tickets',usuarios:'Gestión de usuarios',auditoria:'Registro de auditoría',miperfil:'Mi perfil',reportes:'Reportes',mobiliario:'Inventario de Mobiliario','detalle-mob':'Detalle del mobiliario',personas:'Personas y Beneficiarios',espacios:'Espacios y Aulas',departamentos:'Catálogo de Departamentos',licencias:'Licencias de software'};
  document.getElementById('tb-title').textContent=titles[panel]||panel;
  renderTopbarBtns(panel);
  if(panel==='dashboard')renderDash();if(panel==='activos')renderActivos();if(panel==='tickets')renderTickets();if(panel==='mobiliario')renderMobiliario();if(panel==='licencias')renderLicencias();if(panel==='personas')renderPersonas();if(panel==='espacios')renderEspacios();if(panel==='departamentos')renderDepartamentos();
  if(panel==='kanban')renderKanban();if(panel==='usuarios')renderUsuarios();if(panel==='auditoria')renderAudit();
  if(panel==='miperfil')renderMiPerfil();if(panel==='reportes')initReportes();
}

function renderTopbarBtns(p){
  const c=document.getElementById('tb-buttons'),per=PERMS[session.rol]||{};
  let btnsHTML='';
  if(p==='activos'){
    if(per.edit)btnsHTML+='<button class="btn btn-p" data-act="openActivo">+ Nuevo activo</button>';
    if(['admin','inventario'].includes(session.rol)){
      btnsHTML+='<button class="btn" data-act="abrirModalImportarActivos" style="margin-left:6px" title="Importar activos desde CSV o Excel">⬆ Importar Excel</button>';
      btnsHTML+='<button class="btn" data-act="descargarPlantillaActivos" style="margin-left:4px" title="Descargar plantilla de carga masiva">⬇ Plantilla</button>';
    }
    if(['admin','tecnico','inventario'].includes(session.rol)){
      btnsHTML+='<button class="btn" data-act="abrirModalEtiquetasGrupo" data-arg="activo" style="margin-left:6px">🏷️ Etiquetas</button>';
    }
  }
  if(p==='departamentos'){
    if(per.edit)btnsHTML+='<button class="btn btn-p" data-act="openDepartamento">+ Nuevo departamento</button>';
    if(session.rol==='admin'){
      btnsHTML+='<button class="btn" data-act="abrirModalImportarDep" style="margin-left:6px" title="Importar departamentos desde CSV o Excel">⬆ Importar Excel</button>';
      btnsHTML+='<button class="btn" data-act="descargarPlantillaDep" style="margin-left:4px" title="Descargar plantilla de carga masiva">⬇ Plantilla</button>';
    }
  }
  if(p==='personas'){
    if(per.edit)btnsHTML+='<button class="btn btn-p" data-act="openPersona">+ Nueva persona</button>';
    if(['admin','inventario'].includes(session.rol)){
      btnsHTML+='<button class="btn" data-act="abrirModalImportarPer" style="margin-left:6px" title="Importar personas desde CSV o Excel">⬆ Importar Excel</button>';
      btnsHTML+='<button class="btn" data-act="descargarPlantillaPer" style="margin-left:4px" title="Descargar plantilla de carga masiva">⬇ Plantilla</button>';
    }
  }
  if(p==='espacios'){
    if(per.edit)btnsHTML+='<button class="btn btn-p" data-act="openEspacio">+ Nuevo espacio</button>';
    if(['admin','inventario'].includes(session.rol)){
      btnsHTML+='<button class="btn" data-act="abrirModalImportarEsp" style="margin-left:6px" title="Importar espacios desde CSV o Excel">⬆ Importar Excel</button>';
      btnsHTML+='<button class="btn" data-act="descargarPlantillaEsp" style="margin-left:4px" title="Descargar plantilla de carga masiva">⬇ Plantilla</button>';
    }
  }
  if(p==='mobiliario'){
    if(per.edit)btnsHTML+='<button class="btn btn-p" data-act="openMob">+ Nuevo elemento</button>';
    if(['admin','inventario'].includes(session.rol)){
      btnsHTML+='<button class="btn" data-act="abrirModalImportarMob" style="margin-left:6px" title="Importar mobiliario desde CSV o Excel">⬆ Importar Excel</button>';
      btnsHTML+='<button class="btn" data-act="descargarPlantillaMob" style="margin-left:4px" title="Descargar plantilla de carga masiva">⬇ Plantilla</button>';
      btnsHTML+='<button class="btn" data-act="exportarMobiliarioCSV" style="margin-left:6px">⬇ Exportar CSV</button>';
    }
    if(['admin','tecnico','inventario'].includes(session.rol)){
      btnsHTML+='<button class="btn" data-act="abrirModalEtiquetasGrupo" data-arg="mobiliario" style="margin-left:6px">🏷️ Etiquetas</button>';
    }
  }
  if(p==='licencias'){
    if(per.edit)btnsHTML+='<button class="btn btn-p" data-act="openLicencia">+ Nuevo paquete de licencia</button>';
  }
  if(p==='tickets'&&per.edit)btnsHTML+='<button class="btn btn-p" data-act="openTicket">+ Nuevo ticket</button>';
  if(p==='usuarios'&&per.usuarios){
    btnsHTML+='<button class="btn btn-p" data-act="openUsuario">+ Nuevo usuario</button>';
    if(session.rol==='admin') btnsHTML+='<button class="btn" data-act="abrirModalImportarUsuarios" style="margin-left:6px" title="Importar usuarios desde CSV o Excel">⬆ Importar Excel</button>';
  }
  if(p==='detalle'&&activoActual){
    if(per.edit)btnsHTML+='<button class="btn btn-p" data-act="openActivoActual" style="margin-right:6px">✎ Editar</button><button class="btn" data-act="openMant" style="margin-right:6px">+ Mantenimiento</button>';
    btnsHTML+='<button class="btn" data-act="imprimirExpedienteActivoActual" style="margin-right:6px" title="Historial completo con fotos, listo para imprimir o guardar como PDF"><span class="nav-ico" style="width:12px;height:12px"><svg viewBox="0 0 24 24"><path d="M6 2h9l5 5v15H6z"/><path d="M15 2v5h5"/></svg></span> Expediente</button>';
    if(per.delete&&activoActual.estado!=='eliminado')btnsHTML+='<button class="btn btn-warn" data-act="openDeleteActivoActual">Eliminar</button>';
  }
  if(p==='detalle-mob'&&mobiliarioActual){
    if(per.edit)btnsHTML+='<button class="btn btn-p" data-act="openMobActual" style="margin-right:6px">✎ Editar</button>';
    if(per.delete)btnsHTML+='<button class="btn btn-warn" data-act="eliminarMobActual">Eliminar</button>';
  }
  c.innerHTML=btnsHTML;
}

function openUsuario(id){
  buildDataLists();
  const isEdit=id!=null;
  document.getElementById('mod-usuario-title').textContent=isEdit?'Editar usuario':'Nuevo usuario';
  document.getElementById('eu-save-btn').textContent=isEdit?'Guardar cambios':'Crear usuario';
  document.getElementById('eu-id').value=id||'';
  if(isEdit){
    const u=usuarios.find(x=>x.username===id);if(!u)return;
    document.getElementById('eu-username').value=u.username;document.getElementById('eu-username').disabled=true;
    document.getElementById('eu-rol').value=u.rol;document.getElementById('eu-pass').value='';
    document.getElementById('eu-pass').placeholder='Dejar vacío para no cambiar';
    document.getElementById('eu-nombre').value=u.nombre||'';document.getElementById('eu-email').value=u.email||'';
    document.getElementById('eu-tel').value=u.tel||'';document.getElementById('eu-depto').value=u.depto||'';
    document.getElementById('eu-cargo').value=u.cargo||'';document.getElementById('eu-estado').value=u.estado||'activo';
    document.getElementById('eu-2fa-reset-wrap').style.display = (u.totpEnabled===true||u.totpEnabled==='true'||u.totpEnabled==='TRUE') ? 'block' : 'none';
  }else{
    ['eu-username','eu-pass','eu-nombre','eu-email','eu-tel','eu-depto','eu-cargo'].forEach(i=>document.getElementById(i).value='');
    document.getElementById('eu-username').disabled=false;document.getElementById('eu-pass').placeholder='Mínimo 10 caracteres';
    document.getElementById('eu-rol').value='tecnico';document.getElementById('eu-estado').value='activo';
    document.getElementById('eu-2fa-reset-wrap').style.display='none';
  }
  document.getElementById('mod-usuario').classList.add('open');
}

// El admin puede desactivarle la verificación en dos pasos a OTRA
// persona (por ejemplo si perdió el celular) con la acción propia
// 'totp_restablecer' (solo admin, se confirma con la respuesta real del
// servidor). No hace falta que sepa el código de esa persona.
async function adminResetear2FA(){
  const username = document.getElementById('eu-username').value.trim();
  if(!username) return;
  if(!confirm(`¿Restablecer la verificación en dos pasos de "${username}"? La próxima vez que active esta opción, tendrá que escanear un código nuevo.`)) return;
  let resp;
  try{ resp = await apiPostAsync(null,'totp_restablecer',{username}); }catch(e){ showToast('⚠ No se pudo restablecer: '+e.message,'error'); return; }
  if(!resp || resp.ok!==true){
    const er = resp && resp.error;
    const msg = er==='FORBIDDEN' ? 'Solo un administrador puede restablecer la verificación en dos pasos.'
              : er==='NOT_FOUND' ? 'No se encontró ese usuario.'
              : _textoErr(resp,'Sin respuesta del servidor. Intenta de nuevo.');
    showToast('⚠ No se pudo restablecer: '+msg,'error');
    return;
  }
  const idx = usuarios.findIndex(x=>x.username===username);
  if(idx>=0) usuarios[idx].totpEnabled=false;
  audit('EDITAR','Usuario',username,`Verificación en dos pasos restablecida por ${session.nombre}`);
  document.getElementById('eu-2fa-reset-wrap').style.display='none';
  showToast('Verificación en dos pasos restablecida','success');
}

async function saveUsuario(){
  if(!fvTodo('usuario')) return; // R2
  const isEdit=document.getElementById('eu-id').value!=='';
  const username=document.getElementById('eu-username').value.trim();
  const pass=document.getElementById('eu-pass').value;
  const nombre=document.getElementById('eu-nombre').value.trim();
  if(!username){alert('El nombre de usuario es obligatorio.');return;}
  if(!nombre){alert('El nombre completo es obligatorio.');return;}
  if(!isEdit&&!pass){alert('La contraseña es obligatoria para nuevos usuarios.');return;}
  if(pass){const _pe=politicaPasswordError(pass,username);if(_pe){alert(_pe);return;}}
  if(!isEdit&&usuarios.find(x=>x.username===username)){alert('Ya existe un usuario con ese nombre.');return;}
  const u={username,rol:document.getElementById('eu-rol').value,nombre,email:document.getElementById('eu-email').value.trim(),tel:document.getElementById('eu-tel').value.trim(),depto:document.getElementById('eu-depto').value.trim(),cargo:document.getElementById('eu-cargo').value.trim(),estado:document.getElementById('eu-estado').value};
  // La contraseña viaja en texto plano solo por HTTPS y se hashea en el
  // servidor (procesarLogin/doPost) — el cliente nunca calcula passHash.
  if(pass)u.passwordPlano=pass;
  const _usrAntes=usuarios.slice().map(x=>({...x}));
  if(isEdit){
    const idx=usuarios.findIndex(x=>x.username===username);
    if(idx>=0){u.fechaCreacion=usuarios[idx].fechaCreacion;u.ultimoAcceso=usuarios[idx].ultimoAcceso;usuarios[idx]={...usuarios[idx],...u,passHash:usuarios[idx].passHash};delete usuarios[idx].passwordPlano;}
    try{await _guardarConfirmado('usuarios','update',u);}catch(e){usuarios=_usrAntes;alert('No se pudo guardar el usuario: '+e.message);return;}audit('EDITAR','Usuario',username,`Editado por ${session.nombre}`);
  }else{
    u.fechaCreacion=ts();u.ultimoAcceso='Nunca';usuarios.push(u);
    try{await _guardarConfirmado('usuarios','insert',u);}catch(e){usuarios=_usrAntes;alert('No se pudo crear el usuario: '+e.message);return;}audit('CREAR','Usuario',username,`Creado por ${session.nombre}. Rol: ${u.rol}`);
  }
  closeModals();renderUsuarios();
}

function renderUsuarios(){
  const grid=document.getElementById('user-grid'),per=PERMS[session.rol]||{};
  if(!usuarios.length){grid.innerHTML='<div class="empty-c">Sin usuarios.</div>';return;}
  // ── Aplicar filtros ──
  const q         = (document.getElementById('fil-usr-q')?.value||'').toLowerCase();
  const rolFil    = document.getElementById('fil-usr-rol')?.value||'';
  const verInact  = document.getElementById('fil-usr-inactivos')?.checked||false;
  let lista = usuarios.filter(u=>{
    if(!verInact && u.estado==='inactivo') return false;
    if(rolFil && u.rol!==rolFil) return false;
    if(q && !(
      (u.nombre||'').toLowerCase().includes(q) ||
      (u.username||'').toLowerCase().includes(q) ||
      (u.email||'').toLowerCase().includes(q) ||
      (u.depto||'').toLowerCase().includes(q)
    )) return false;
    return true;
  });
  // Contador
  const contador = document.getElementById('usr-contador');
  if(contador){
    const total   = usuarios.length;
    const activos = usuarios.filter(u=>u.estado==='activo').length;
    const inact   = usuarios.filter(u=>u.estado==='inactivo').length;
    contador.textContent = `${lista.length} mostrado(s) · ${activos} activo(s) · ${inact} inactivo(s)`;
  }
  if(!lista.length){
    grid.innerHTML='<div class="empty-c">Sin usuarios con esos filtros.</div>';return;
  }
  grid.innerHTML=lista.map(u=>{
    const sNombre   = sanitizeHTML(u.nombre||'—');
    const sCargo    = sanitizeHTML(u.cargo||'—');
    const sEmail    = sanitizeHTML(u.email||'Sin correo');
    const sTel      = sanitizeHTML(u.tel||'Sin teléfono');
    const sDepto    = sanitizeHTML(u.depto||'Sin departamento');
    const sUsername = sanitizeHTML(u.username||'');
    return `<div class="user-card" style="${u.estado==='inactivo'?'opacity:0.6;':''}">
    <div class="user-card-head">
      <div class="sb-avatar" style="width:40px;height:40px;font-size:14px">${_escHtml(initials(u.nombre))}</div>
      <div><div class="user-name">${_escHtml(sNombre)}</div><div class="user-cargo">${_escHtml(sCargo)}</div></div>
    </div>
    <div style="display:flex;gap:5px;flex-wrap:wrap"><span class="badge ${_escHtml(ROL_CLASS[u.rol]||'')}">${_escHtml(ROL_LABELS[u.rol]||u.rol)}</span><span class="badge ${u.estado==='activo'?'s-activo':'s-inactivo'}">${_escHtml(u.estado||'activo')}</span></div>
    <div class="user-detail">
      <span>✉ ${_escHtml(sEmail)}</span><span>📞 ${_escHtml(sTel)}</span>
      <span>🏢 ${_escHtml(sDepto)}</span>
      <span style="color:var(--text3);font-size:10px">Usuario: <strong>${_escHtml(sUsername)}</strong></span>
      <span style="color:var(--text3);font-size:10px">Último acceso: ${_escHtml(fmtFechaPa(u.ultimoAcceso,true)||'Nunca')}</span>
    </div>
    ${per.usuarios?`<div style="display:flex;gap:6px;margin-top:4px">
      <button class="btn btn-p" style="flex:1;font-size:11px" data-act="openUsuario" data-arg="${_escHtml(sUsername)}">✎ Editar</button>
      ${u.username!==session.username?`<button class="btn ${u.estado==='activo'?'btn-warn':''}" style="font-size:11px" data-act="toggleUsuarioEstado" data-arg="${_escHtml(sUsername)}">${u.estado==='activo'?'Desactivar':'Activar'}</button>`:''}
    </div>`:''}
  </div>`;}).join('');
}

async function toggleUsuarioEstado(username){
  const u=usuarios.find(x=>x.username===username);if(!u)return;
  const nuevo=u.estado==='activo'?'inactivo':'activo';
  if(!confirm(`¿${nuevo==='inactivo'?'Desactivar':'Activar'} al usuario "${username}"?`))return;
  const _estUsrAntes=u.estado;u.estado=nuevo;try{await _guardarConfirmado('usuarios','update',u);}catch(e){u.estado=_estUsrAntes;showToast('⚠ No se pudo cambiar el estado: '+e.message,'error');renderUsuarios();return;}
  audit('EDITAR','Usuario',username,`Estado cambiado a ${nuevo} por ${session.nombre}`);renderUsuarios();
}

async function renderMiPerfil(){
  const cont=document.getElementById('mi-perfil-content');
  cont.innerHTML='<div style="padding:24px;color:var(--text3);font-size:12px">Cargando tu perfil…</div>';
  // La hoja "usuarios" completa solo la puede leer un admin (server-side),
  // así que el arreglo usuarios[] del cliente queda vacío para técnico/
  // consultor/inventario — por eso "Mi perfil" pide su propia ficha con
  // una acción dedicada (mi_perfil) en vez de buscar en ese arreglo.
  const resp=await apiPostAsync(null,'mi_perfil',{});
  const u=(resp&&resp.ok&&resp.usuario)?resp.usuario:(usuarios.find(x=>x.username===session.username)||{username:session.username,nombre:session.nombre,rol:session.rol});
  cont.innerHTML=`<div style="max-width:500px">
    <div class="det-header">
      <div class="sb-avatar" style="width:56px;height:56px;font-size:20px;border-radius:50%">${_escHtml(initials(u.nombre))}</div>
      <div><div class="det-title">${_escHtml(u.nombre||'—')}</div><div class="det-code">${_escHtml(u.username||'')} · ${_escHtml(u.cargo||'Sin cargo')}</div>
      <div style="margin-top:5px"><span class="badge ${_escHtml(ROL_CLASS[u.rol]||'')}">${_escHtml(ROL_LABELS[u.rol]||u.rol)}</span></div></div>
    </div>
    <div class="det-grid">
      <div class="det-field"><div class="det-fl">Correo</div><div class="det-fv">${_escHtml(u.email||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Teléfono</div><div class="det-fv">${_escHtml(u.tel||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Departamento</div><div class="det-fv">${_escHtml(u.depto||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Último acceso</div><div class="det-fv">${_escHtml(fmtFechaPa(u.ultimoAcceso,true)||'—')}</div></div>
    </div>
    <div><div class="sec-title">Cambiar mi contraseña</div>
      <div class="f-row"><div class="f-lbl">Contraseña actual</div>
        <div class="pass-wrap"><input class="f-inp" type="password" id="perfil-pass-actual" autocomplete="current-password" placeholder="Tu contraseña de hoy">
        <button class="pass-toggle" data-act="togglePass" data-arg="perfil-pass-actual" type="button">👁</button></div>
      </div>
      <div class="f-row"><div class="f-lbl">Nueva contraseña</div>
        <div class="pass-wrap"><input class="f-inp" type="password" id="perfil-pass" placeholder="Mínimo 10 caracteres">
        <button class="pass-toggle" data-act="togglePass" data-arg="perfil-pass" type="button">👁</button></div>
      </div>
      <div class="f-row"><div class="f-lbl">Confirmar contraseña</div>
        <div class="pass-wrap"><input class="f-inp" type="password" id="perfil-pass2" placeholder="Repite la contraseña">
        <button class="pass-toggle" data-act="togglePass" data-arg="perfil-pass2" type="button">👁</button></div>
      </div>
      <button class="btn btn-p" data-act="cambiarMiPass">Actualizar contraseña</button>
    </div>
    <div style="margin-top:20px"><div class="sec-title">Verificación en dos pasos</div>
      <div id="perfil-2fa-content"></div>
    </div>
  </div>`;
  _render2FASeccion_(u.totpEnabled===true || u.totpEnabled==='true' || u.totpEnabled==='TRUE');
}

// ── VERIFICACIÓN EN DOS PASOS (TOTP) — activar/desactivar desde Mi perfil ──
function _render2FASeccion_(activo){
  const el = document.getElementById('perfil-2fa-content');
  if(!el) return;
  if(activo){
    el.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;background:var(--green-l);border:1px solid var(--green-m);border-radius:var(--r-md);padding:10px 14px;">
        <span style="font-size:18px">✅</span>
        <div style="flex:1;font-size:12px;color:var(--green)"><strong>Activada</strong> — te pedirá el código de tu app cada vez que inicies sesión.</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn" data-act="iniciarActivacion2FACambio">📱 Cambiar de teléfono</button>
        <button class="btn" style="color:var(--red)" data-act="desactivar2FA">Desactivar verificación en dos pasos</button>
      </div>
      <div id="perfil-2fa-pass" style="margin-top:10px"></div>`;
  } else {
    el.innerHTML = `
      <div style="font-size:12px;color:var(--text2);margin-bottom:10px">
        Cuando la actives, además de tu contraseña vas a necesitar un código de 6 dígitos generado por una app como Google Authenticator, Microsoft Authenticator o Authy. Así, aunque alguien más llegue a saber tu contraseña, no podrá entrar sin tu celular.
      </div>
      <button class="btn btn-p" data-act="iniciarActivacion2FA">🔒 Activar verificación en dos pasos</button>`;
  }
}

// ── 2FA: etiqueta con fecha y mensajes claros (v4.6) ──
// Cada inicio de sesión sin 2FA genera una clave nueva en el servidor; para que la app de verificación no junte
// varias entradas iguales, la etiqueta lleva la fecha y hora. Solo se reescribe la ruta de la URL otpauth.
function _etiqueta2FA_(username){
  const d=new Date(), M=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  const dos=n=>String(n).padStart(2,'0');
  return {usuario:String(username||''), fecha:dos(d.getDate())+'-'+M[d.getMonth()]+' '+dos(d.getHours())+':'+dos(d.getMinutes())};
}
function _otpauthConEtiqueta_(url, et){
  const m=/^(otpauth:\/\/totp\/)([^?]*)(\?.*)?$/.exec(String(url||''));
  if(!m) return '';
  const nueva=m[1]+encodeURIComponent('SAGAE:'+et.usuario+' '+et.fecha)+(m[3]||'');
  return /^otpauth:\/\/totp\//.test(nueva)?nueva:'';
}
function _textoEtiqueta2FA_(et){ return 'SAGAE · '+et.usuario+' '+et.fecha; }
function _textoBajoQR2FA_(et){ return 'En tu app aparecerá como: '+_textoEtiqueta2FA_(et)+'. Si ya tienes entradas anteriores de SAGAE para este usuario, bórralas: solo sirve esta.'; }
// ENROLAR_2FA: el servidor lo devuelve cuando la sesión restringida fue reemplazada por otro inicio de sesión del mismo usuario.
// Devuelve {tipo, texto}: tipo = 'invalido' | 'expirado' | 'sesion' | 'servidor' | 'bloqueado' | 'otro'
function _msg2FAError_(resp, et){
  const e=(resp&&resp.error)||'';
  if(e==='INVALID_TOTP') return {tipo:'invalido', texto:'El código no coincide con este código QR. Usa la entrada «'+(et?_textoEtiqueta2FA_(et):'SAGAE')+'» de tu app (la más nueva) y borra las anteriores. Si es la correcta, revisa que la hora del teléfono sea automática.'};
  if(e==='TOTP_EXPIRADO') return {tipo:'expirado', texto:'Este código QR ya no sirve (venció o se inició sesión con este usuario en otro lugar). Se generó uno nuevo: borra la entrada anterior de tu app y escanea este.'};
  if(e==='SESSION_INVALID' || e==='SESSION_EXPIRED' || e==='NO_SESSION' || e==='ENROLAR_2FA') return {tipo:'sesion', texto:'Se inició sesión con este usuario en otro lugar y esta pantalla quedó cerrada. Vuelve a iniciar sesión en UN solo lugar y escanea el código nuevo.'};
  if(e==='TIMEOUT' || e==='BUSY' || e==='NETWORK') return {tipo:'servidor', texto:'El servidor no respondió a tiempo. Intenta de nuevo.'};
  if(e==='BLOCKED') return {tipo:'bloqueado', texto:(resp&&resp.message)||'Demasiados intentos. Espera 15 minutos e intenta de nuevo.'};
  return {tipo:'otro', texto:'No se pudo activar ('+(e||'sin código')+'). Intenta de nuevo.'};
}

let _2faCambio = false; // true = la cuenta ya tiene 2FA y se está cambiando de teléfono (pide contraseña)
async function iniciarActivacion2FA(cambio){
  _2faCambio = (cambio===true);
  const el = document.getElementById('perfil-2fa-content');
  el.innerHTML = `<div style="font-size:12px;color:var(--text3)">Generando código secreto...</div>`;
  const resp = await apiPostAsync(null,'totp_generar',{});
  if(!resp || !resp.ok){
    showToast('⚠ No se pudo generar el código. Intenta de nuevo.','error');
    _render2FASeccion_(_2faCambio);
    return;
  }
  const _et = _etiqueta2FA_(session.username);
  const _urlOtp = _otpauthConEtiqueta_(resp.otpauthUrl, _et);
  if(!_urlOtp){ showToast('⚠ No se pudo generar el código. Intenta de nuevo.','error'); _render2FASeccion_(_2faCambio); return; }
  _2faPendiente = {secret:resp.secret, otpauthUrl:_urlOtp, etiqueta:_et}; // todavía no está guardado en el servidor
  el.innerHTML = `
    <div style="font-size:12px;color:var(--text2);margin-bottom:10px">
      1. Abre tu app de verificación (Google Authenticator u otra) y escanea este código:
    </div>
    <div id="qr-2fa" style="display:flex;justify-content:center;margin-bottom:10px;background:#fff;padding:10px;border-radius:var(--r-md);border:1px solid var(--border);width:fit-content"></div>
    <div id="qr-2fa-etiqueta" style="font-size:11.5px;color:var(--text2);margin-bottom:8px;max-width:340px"></div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:14px;text-align:center">
      ¿No puedes escanear? Ingresa este código manualmente en tu app:<br>
      <strong style="font-family:monospace;letter-spacing:1px;font-size:13px;color:var(--text)">${_escHtml(resp.secret)}</strong>
    </div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px">2. Escribe el código de 6 dígitos que te muestra la app para confirmar:</div>
    <div class="f-row"><input class="f-inp" id="confirmar-2fa-codigo" maxlength="6" inputmode="numeric" placeholder="000000" style="letter-spacing:4px;font-size:18px;text-align:center;max-width:180px"></div>
    ${_2faCambio?`<div class="f-row" style="margin-top:10px"><label class="f-lbl">3. Tu contraseña actual (para confirmar el cambio)</label><input class="f-inp" id="confirmar-2fa-pass" type="password" autocomplete="current-password" style="max-width:260px"></div>`:''}
    <div style="display:flex;gap:8px;margin-top:10px">
      <button class="btn" data-act="cancelar2faPendiente">Cancelar</button>
      <button class="btn btn-p" data-act="confirmarActivacion2FA">Confirmar y activar</button>
    </div>`;
  try{ await _cargarQRLib(); }catch(e){ /* sin la librería no se dibuja el QR: queda la clave escrita */ }
  if(typeof QRCode !== 'undefined' && document.getElementById('qr-2fa')){
    new QRCode(document.getElementById('qr-2fa'), {text: _urlOtp, width:160, height:160});
  }
  document.getElementById('qr-2fa-etiqueta').textContent = _textoBajoQR2FA_(_et);
}

async function confirmarActivacion2FA(){
  const codigo = document.getElementById('confirmar-2fa-codigo').value.trim();
  if(!codigo || codigo.length!==6 || !_2faPendiente){ showToast('Ingresa el código de 6 dígitos.','error'); return; }
  const datos = {secret:_2faPendiente.secret, codigo};
  if(_2faCambio){
    const pw = (document.getElementById('confirmar-2fa-pass')||{}).value||'';
    if(!pw){ showToast('Escribe tu contraseña actual.','error'); return; }
    datos.password = pw;
  }
  const resp = await apiPostAsync(null,'totp_activar',datos);
  if(resp && resp.ok){
    const idx = usuarios.findIndex(x=>x.username===session.username);
    if(idx>=0){ usuarios[idx].totpEnabled=true; }
    _2faPendiente = null;
    showToast('✅ Verificación en dos pasos activada','success');
    _render2FASeccion_(true);
  }else if(resp && resp.error==='PASSWORD_ACTUAL_INCORRECTA'){
    showToast('⚠ '+_msgPass2FA(resp),'error');
  }else{
    const m = _msg2FAError_(resp, _2faPendiente&&_2faPendiente.etiqueta);
    if(m.tipo==='expirado'){
      _2faPendiente = null;
      await iniciarActivacion2FA(_2faCambio);   // genera un código nuevo
      showToast('⚠ '+m.texto,'error');
    }else if(m.tipo==='sesion'){
      _2faPendiente = null;
      const el = document.getElementById('perfil-2fa-content');
      el.innerHTML = '<div style="font-size:12px;color:var(--red);margin-bottom:10px" id="perfil-2fa-sesion-msg"></div><button class="btn btn-p" data-act="enr2faSalir">Volver a iniciar sesión</button>';
      document.getElementById('perfil-2fa-sesion-msg').textContent = m.texto;
      showToast('⚠ '+m.texto,'error');
    }else{
      showToast('⚠ '+m.texto,'error');
    }
  }
}

// ── 2FA OBLIGATORIO: activación forzada tras el login (sesión restringida del servidor) ──
let _enr2fa = null;
async function _mostrarEnrolar2FA(){
  document.getElementById('login-screen').style.display='none';
  document.getElementById('loading-overlay').style.display='none';
  const ov=document.getElementById('enrolar-2fa'); ov.style.display='flex';
  const err=document.getElementById('enr2fa-err'); err.style.display='none';
  const resp = await apiPostAsync(null,'totp_generar',{});
  if(!resp || !resp.ok || !resp.secret){ err.textContent='No se pudo preparar el código. Cierra sesión e intenta de nuevo.'; err.style.display='block'; return; }
  const et=_etiqueta2FA_(session&&session.username);
  const urlOtp=_otpauthConEtiqueta_(resp.otpauthUrl, et);
  _enr2fa = { secret: resp.secret, etiqueta: et };
  document.getElementById('enr2fa-secret').textContent = resp.secret;
  document.getElementById('enr2fa-etiqueta').textContent = _textoBajoQR2FA_(et);
  const qr=document.getElementById('enr2fa-qr'); qr.innerHTML='';
  try{ await _cargarQRLib(); }catch(e){ /* sin la librería no se dibuja el QR: queda la clave escrita */ }
  if(urlOtp && typeof QRCode !== 'undefined'){ new QRCode(qr, {text: urlOtp, width:160, height:160}); }
  const a=document.getElementById('enr2fa-link'); a.innerHTML='';
  if(urlOtp){
    const l=document.createElement('a'); l.href=urlOtp; l.textContent='Abrir en mi app de verificación'; l.style.cssText='font-size:12px;color:#1f3a63'; a.appendChild(l);
  }
  setTimeout(()=>document.getElementById('enr2fa-codigo')?.focus(),100);
}
async function enr2faConfirmar(){
  const err=document.getElementById('enr2fa-err'); err.style.display='none';
  const codigo=document.getElementById('enr2fa-codigo').value.trim();
  if(!/^[0-9]{6}$/.test(codigo) || !_enr2fa){ err.textContent='Escribe el código de 6 dígitos.'; err.style.display='block'; return; }
  const resp = await apiPostAsync(null,'totp_activar',{secret:_enr2fa.secret, codigo});
  if(resp && resp.ok){
    _enr2fa=null; session=null;_limpiarLecturas();
    document.getElementById('enr2fa-paso1').style.display='none';
    document.getElementById('enr2fa-ok').style.display='block';
  }else{
    const m=_msg2FAError_(resp, _enr2fa&&_enr2fa.etiqueta);
    if(m.tipo==='expirado'){
      _enr2fa=null; document.getElementById('enr2fa-codigo').value='';
      await _mostrarEnrolar2FA();   // genera un código nuevo
    }
    err.textContent=m.texto; err.style.display='block';
    if(m.tipo==='sesion'){
      _enr2fa=null;
      const b=document.createElement('button'); b.className='btn btn-p'; b.style.cssText='display:block;margin:8px auto 0'; b.textContent='Volver a iniciar sesión'; b.onclick=enr2faSalir;
      err.appendChild(b);
      const ba=document.getElementById('enr2fa-btn-activar'); if(ba) ba.disabled=true;
    }
  }
}
function enr2faSalir(){
  try{ if(session&&session.token) apiPostAsync(null,'cerrar_sesion',{_sessionToken:session.token}).catch(()=>{}); }catch(e){}
  setTimeout(()=>location.reload(),300);
}

function _msgPass2FA(resp){
  if(resp && resp.error==='PASSWORD_ACTUAL_INCORRECTA') return 'La contraseña actual no es correcta.';
  if(resp && resp.error==='BLOCKED') return resp.message || 'Demasiados intentos. Espera 15 minutos e intenta de nuevo.';
  return _textoErr(resp,'No se pudo completar. Intenta de nuevo.');
}
function desactivar2FA(){
  const el = document.getElementById('perfil-2fa-pass');
  if(!el) return;
  el.innerHTML = `
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px">Para desactivar, escribe tu contraseña actual. Tu contraseña sola volverá a ser suficiente para entrar.</div>
    <div class="f-row"><input class="f-inp" id="desactivar-2fa-pass" type="password" autocomplete="current-password" placeholder="Contraseña actual" style="max-width:260px"></div>
    <div style="display:flex;gap:8px;margin-top:10px">
      <button class="btn" data-act="limpiarPerfil2faPass">Cancelar</button>
      <button class="btn btn-p" id="desactivar-2fa-ok" data-act="confirmarDesactivar2FA">Confirmar</button>
    </div>`;
  document.getElementById('desactivar-2fa-pass').focus();
}
async function confirmarDesactivar2FA(){
  const pw = (document.getElementById('desactivar-2fa-pass')||{}).value||'';
  if(!pw){ showToast('Escribe tu contraseña actual.','error'); return; }
  const resp = await apiPostAsync(null,'totp_desactivar',{password:pw});
  if(resp && resp.ok===true){
    const idx = usuarios.findIndex(x=>x.username===session.username);
    if(idx>=0){ usuarios[idx].totpEnabled=false; }
    showToast('Verificación en dos pasos desactivada','');
    _render2FASeccion_(false);
  }else{
    showToast('⚠ '+_msgPass2FA(resp),'error');
    const i=document.getElementById('desactivar-2fa-pass'); if(i){ i.value=''; i.focus(); }
  }
}
let _2faPendiente = null;

// Cambio de contraseña propio: acción 'cambiar_mi_password' (pide la actual).
// Devuelve '' si salió bien o el mensaje de error en español.
function _msgErrCambioPass(resp){
  const er = resp && resp.error;
  if(er==='PASSWORD_ACTUAL_INCORRECTA') return 'La contraseña actual no es correcta.';
  if(er==='PASSWORD_DEBIL') return (resp.message) || 'La nueva contraseña es muy débil.';
  if(er==='MISMA_PASSWORD') return 'La nueva contraseña debe ser distinta de la actual.';
  if(er==='BLOCKED') return (resp.message) || 'Demasiados intentos. Espera unos minutos e intenta de nuevo.';
  if(er==='TIMEOUT'||er==='NETWORK') return (resp.message) || 'No se pudo conectar con el servidor. Intenta de nuevo.';
  if(er==='SESSION_INVALID') return 'Tu sesión expiró. Vuelve a iniciar sesión.';
  return _textoErr(resp,'Sin respuesta del servidor. Intenta de nuevo.');
}
async function _enviarCambioPass(actual,p1,p2){
  if(!actual) return 'Escribe tu contraseña actual.';
  const _pe=politicaPasswordError(p1,session.username);
  if(!p1||_pe) return _pe||'Escribe la nueva contraseña.';
  if(p1!==p2) return 'Las contraseñas no coinciden.';
  let resp;
  try{ resp = await apiPostAsync(null,'cambiar_mi_password',{actual, nueva:p1}); }
  catch(e){ return 'No se pudo cambiar la contraseña: '+e.message; }
  if(!resp || resp.ok!==true) return _msgErrCambioPass(resp);
  return '';
}
async function cambiarMiPass(){
  const a=document.getElementById('perfil-pass-actual').value,p1=document.getElementById('perfil-pass').value,p2=document.getElementById('perfil-pass2').value;
  const e=await _enviarCambioPass(a,p1,p2);
  if(e){alert(e);return;}
  audit('EDITAR','Usuario',session.username,'Cambio de contraseña propio');
  alert('Contraseña actualizada.');
  ['perfil-pass-actual','perfil-pass','perfil-pass2'].forEach(i=>{const el=document.getElementById(i);if(el)el.value='';});
}

// Cambio obligatorio (el login devolvió mustChange): ventana que no se puede
// cerrar; reutiliza _enviarCambioPass. Hasta que salga bien no se usa el sistema.
let _forzarCambioPassOk=null;
function _forzarCambioPass(alExito){
  if(alExito) _forzarCambioPassOk=alExito;
  if(document.getElementById('force-pass-ov')) return;
  const ov=document.createElement('div');
  ov.id='force-pass-ov';
  ov.style.cssText='position:fixed;inset:0;background:rgba(15,23,42,.85);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;';
  ov.innerHTML=`<div style="background:#fff;border-radius:10px;padding:22px;max-width:380px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.4);">
    <div style="font-size:16px;font-weight:700;margin-bottom:6px;">Crea tu contraseña nueva</div>
    <div style="font-size:12px;color:#64748b;margin-bottom:12px;">Tu contraseña es temporal. Debes cambiarla para poder usar el sistema.</div>
    <input class="f-inp" type="password" id="fp-actual" autocomplete="current-password" placeholder="Contraseña temporal (la actual)" style="margin-bottom:8px;width:100%;">
    <input class="f-inp" type="password" id="fp-nueva" autocomplete="new-password" placeholder="Nueva contraseña (mínimo 10 caracteres)" style="margin-bottom:8px;width:100%;">
    <input class="f-inp" type="password" id="fp-nueva2" autocomplete="new-password" placeholder="Repite la nueva contraseña" style="margin-bottom:8px;width:100%;">
    <div id="fp-err" style="display:none;color:#b91c1c;font-size:12px;margin-bottom:8px;"></div>
    <button class="btn btn-p" id="fp-btn" style="width:100%;" data-act="_guardarCambioForzado">Guardar contraseña</button>
    <button class="btn" style="width:100%;margin-top:8px;" data-act="_forzarSalir">Cerrar sesión</button>
  </div>`;
  document.body.appendChild(ov);
  setTimeout(()=>document.getElementById('fp-actual')?.focus(),50);
}
function _forzarSalir(){
  try{ if(session&&session.token) apiPostAsync(null,'cerrar_sesion',{_sessionToken:session.token}).catch(()=>{}); }catch(e){}
  setTimeout(()=>location.reload(),300);
}
// ── TÉRMINOS DE USO (v10.1) ─────────────────────────────────────────────────────────────────────
// El servidor deja la sesión restringida (terminosPendiente) hasta que la persona acepte la versión vigente.
// Ventana que no se puede cerrar: solo "Aceptar" (con la casilla marcada) o "Cerrar sesión".
let _terminosVer=null, _terminosOk=null;
async function _versionTerminos(){
  if(_terminosVer) return _terminosVer;
  try{
    const r=await fetch(API+'?action=config&t='+Date.now(),{mode:'cors'});
    const d=await r.json();
    _fvRecibirConfig(d);
    if(d && d.ok && d.terminosVersion) _terminosVer=String(d.terminosVersion);
  }catch(e){}
  return _terminosVer;
}
async function _mostrarTerminos(version, alExito){
  if(alExito) _terminosOk=alExito;
  if(version) _terminosVer=String(version);
  if(document.getElementById('terminos-ov')) return;
  const ver=await _versionTerminos();
  if(document.getElementById('terminos-ov')) return;
  const ov=document.createElement('div');
  ov.id='terminos-ov';
  ov.style.cssText='position:fixed;inset:0;background:rgba(15,23,42,.85);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;';
  ov.innerHTML=`<div role="dialog" aria-modal="true" aria-labelledby="tm-titulo" style="background:#fff;border-radius:10px;padding:22px;max-width:420px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.4);">
    <div id="tm-titulo" style="font-size:16px;font-weight:700;margin-bottom:6px;">Términos de Uso</div>
    <div style="font-size:12px;color:#475569;margin-bottom:12px;line-height:1.5;">Para usar SAGAE debes leer y aceptar los Términos de Uso y el Aviso de Privacidad. Se te pedirá de nuevo solo si cambian.</div>
    <div style="font-size:13px;margin-bottom:12px;">
      <a href="terminos-de-uso.html" target="_blank" rel="noopener">Términos de Uso</a> &nbsp;·&nbsp;
      <a href="aviso-privacidad.html" target="_blank" rel="noopener">Aviso de Privacidad</a>
    </div>
    <label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;margin-bottom:12px;cursor:pointer;">
      <input type="checkbox" id="tm-chk" data-change="terminosCheckWeb" style="margin-top:3px;">
      <span>He leído y acepto los Términos de Uso (versión <b id="tm-ver"></b>) y el Aviso de Privacidad</span>
    </label>
    <div id="tm-err" style="display:none;color:#b91c1c;font-size:12px;margin-bottom:8px;"></div>
    <button class="btn btn-p" id="tm-btn" style="width:100%;" disabled data-act="_aceptarTerminosWeb">Aceptar</button>
    <button class="btn" style="width:100%;margin-top:8px;" data-act="_forzarSalir">Cerrar sesión</button>
  </div>`;
  document.body.appendChild(ov);
  document.getElementById('tm-ver').textContent=ver||'';
  if(!ver){ const e=document.getElementById('tm-err'); e.textContent='No se pudo consultar la versión de los términos. Cierra la sesión e inténtalo de nuevo.'; e.style.display='block'; document.getElementById('tm-chk').disabled=true; }
}
async function _aceptarTerminosWeb(){
  const err=document.getElementById('tm-err'),btn=document.getElementById('tm-btn');
  if(!document.getElementById('tm-chk').checked||!_terminosVer) return;
  err.style.display='none'; btn.disabled=true; btn.textContent='Guardando...';
  let resp;
  try{ resp=await apiPostAsync(null,'aceptar_terminos',{version:_terminosVer}); }
  catch(e){ resp={ok:false,error:'NETWORK',message:'No se pudo conectar con el servidor. Intenta de nuevo.'}; }
  btn.textContent='Aceptar'; btn.disabled=false;
  if(!resp || resp.ok!==true){
    if(resp && resp.error==='VERSION_TERMINOS_INVALIDA') _terminosVer=null; // la versión cambió: se consulta de nuevo
    err.textContent=_msgErrTerminos(resp); err.style.display='block'; return;
  }
  document.getElementById('terminos-ov')?.remove();
  const cb=_terminosOk; _terminosOk=null;
  if(cb) cb();
}
function _msgErrTerminos(resp){
  if(!resp) return 'Sin respuesta del servidor. Intenta de nuevo.';
  if(resp.error==='SESSION_INVALID') return 'Tu sesión expiró. Cierra la sesión e inicia de nuevo.';
  return _textoErr(resp,'Sin respuesta del servidor. Intenta de nuevo.');
}
async function _guardarCambioForzado(){
  const err=document.getElementById('fp-err'),btn=document.getElementById('fp-btn');
  err.style.display='none'; btn.disabled=true; btn.textContent='Guardando...';
  const e=await _enviarCambioPass(document.getElementById('fp-actual').value,document.getElementById('fp-nueva').value,document.getElementById('fp-nueva2').value);
  btn.disabled=false; btn.textContent='Guardar contraseña';
  if(e){ err.textContent=e; err.style.display='block'; return; }
  document.getElementById('force-pass-ov')?.remove();
  showToast('Contraseña actualizada','success');
  const cb=_forzarCambioPassOk; _forzarCambioPassOk=null;
  if(cb) cb();
}

// Estado que tenía el activo al abrir el formulario. Sirve para distinguir
// un cruce real de custodia (entra a IT / se devuelve) de un simple guardado
// sin cambio de estado.
let _eaEstadoOriginal = null;

// Los bloques de constancia aparecen solo en ese cruce. Lo que se escribe
// aquí viaja en el evento del historial, que es de donde el backend saca las
// filas "Entregado por" y "Devuelto a" del correo de aviso.
// F6: un activo en descarte solo lo saca el administrador, con motivo (el servidor lo vuelve a comprobar)
function _eaActualizarDescarte(){
  const sel=document.getElementById('ea-estado'); if(!sel) return;
  const enDescarte = _eaEstadoOriginal==='descarte' || _eaEstadoOriginal==='eliminado'; // v15: restaurar un eliminado sigue la misma regla
  const admin = !!(session && session.rol==='admin');
  ['activo','disponible','mantenimiento'].forEach(v=>{ const op=sel.querySelector('option[value="'+v+'"]'); if(op){ op.hidden=enDescarte&&!admin; op.disabled=enDescarte&&!admin; } });
  const wrap=document.getElementById('ea-descarte-wrap'), nota=document.getElementById('ea-descarte-nota'), mw=document.getElementById('ea-descarte-motivo-wrap');
  const pideMotivo = enDescarte && admin && sel.value!==_eaEstadoOriginal;
  if(nota) nota.style.display = (enDescarte&&!admin) ? 'block' : 'none';
  if(mw) mw.style.display = pideMotivo ? 'block' : 'none';
  if(wrap) wrap.style.display = ((enDescarte&&!admin)||pideMotivo) ? 'block' : 'none';
  if(!pideMotivo){ const mi=document.getElementById('ea-motivo-estado'); if(mi){ mi.value=''; try{ _fvMarcar('ea-motivo-estado',''); }catch(e){} } }
}
function _eaActualizarBloquesMant(){
  const sel     = document.getElementById('ea-estado');
  const entrada = document.getElementById('ea-entrada-mant-wrap');
  const salida  = document.getElementById('ea-salida-mant-wrap');
  if(!sel || !entrada || !salida) return;
  const actual = sel.value;
  const entra = _eaEstadoOriginal !== null && _eaEstadoOriginal !== 'mantenimiento' && actual === 'mantenimiento';
  const sale  = _eaEstadoOriginal === 'mantenimiento' && actual !== 'mantenimiento';
  entrada.style.display = entra ? 'block' : 'none';
  salida.style.display  = sale  ? 'block' : 'none';
  _eaActualizarDescarte();
  if(entra){
    const n = document.getElementById('ea-entrega-nombre');
    const e = document.getElementById('ea-entrega-email');
    if(n && !n.value) n.value = document.getElementById('ea-asignado')?.value || '';
    if(e && !e.value) e.value = document.getElementById('ea-asignado-email')?.value || '';
  }
}

function openActivo(id){
  const isEdit=id!=null;
  if(isEdit) _r3Abrir('activos',id);
  // Poblar todos los selects (depto, espacios, personas)
  buildDataLists();
  // Poblar select de personas
  const selAsig = document.getElementById('ea-asignado');
  if(selAsig){
    selAsig.innerHTML = '<option value="">— Sin asignar —</option>' +
      personas.filter(p=>p.estado!=='inactivo').map(p=>`<option value="${_escHtml(p.nombre)}"
        data-email="${_escHtml(p.email||'')}"
        data-cargo="${_escHtml(p.cargo||'')}"
        data-depto="${_escHtml(p.depto||'')}"
      >${_escHtml(p.nombre)}${_escHtml(p.cargo?' — '+p.cargo:'')}</option>`).join('');
  }
  // Poblar select de espacios (todos inicialmente, se filtra al cambiar depto)
  const selUbic = document.getElementById('ea-ubicacion');
  if(selUbic){
    selUbic.innerHTML = '<option value="">— Sin ubicación —</option>' +
      espacios.filter(e=>e.estado!=='inactivo').map(e=>`<option value="${_escHtml(e.nombre)}"
        data-responsable="${_escHtml(e.responsableNombre||'')}"
        data-email="${_escHtml(e.responsableEmail||'')}"
        data-depto="${_escHtml(e.depto||'')}"
      >${_escHtml(e.nombre)}${_escHtml(e.depto?' ('+e.depto+')':'')}</option>`).join('');
  }
  document.getElementById('mod-activo-title').textContent=isEdit?'Editar activo':'Nuevo activo';
  document.getElementById('ea-save-btn').textContent=isEdit?'Guardar cambios':'Guardar activo';
  document.getElementById('ea-motivo-wrap').style.display=isEdit?'block':'none';
  document.getElementById('ea-motivo').value='';document.getElementById('ea-id').value=id||'';
  ['ea-entrega-nombre','ea-entrega-email','ea-devuelve-nombre','ea-condicion-devuelta']
    .forEach(fid=>{const el=document.getElementById(fid);if(el)el.value='';});
  _eaEstadoOriginal = null;
  _eaActualizarBloquesMant();
  if(isEdit){
    const a=activos.find(x=>x.codigo===id);if(!a)return;
    // Migración silenciosa de datos legados: "asignado" ya no es un valor
    // válido de estado (era redundante con el campo "Asignado a" — ver
    // auditoría). Si un activo antiguo quedó guardado con estado="asignado",
    // se trata como "activo" al abrir el formulario, para no dejar el
    // select en blanco. El campo Asignado a (persona) no se toca.
    const estadoNormalizado = a.estado==='asignado' ? 'activo' : a.estado;
    const fs={nombre:'ea-nombre',tipo:'ea-tipo',estado:'ea-estado',marca:'ea-marca',modelo:'ea-modelo',serial:'ea-serial',obs:'ea-obs',asignadoEmail:'ea-asignado-email',asignadoCargo:'ea-asignado-cargo'};
    Object.entries(fs).forEach(([k,fid])=>document.getElementById(fid).value=(k==='estado'?estadoNormalizado:a[k])||'');
    _eaEstadoOriginal = estadoNormalizado || 'activo';
    _eaActualizarBloquesMant();
    // Selects que se pueblan con buildDataLists necesitan timeout
    setTimeout(()=>{
      const selUbic = document.getElementById('ea-ubicacion');
      if(selUbic) selUbic.value = a.ubicacion||'';
      const selAsig = document.getElementById('ea-asignado');
      if(selAsig) selAsig.value = a.asignado||'';
      const selDep  = document.getElementById('ea-depto');
      if(selDep)  selDep.value  = a.depto||'';
      if(a.depto && a.depto!=='—') onChangeDeptoActivo(a.depto);
      if(a.ubicacion && a.ubicacion!=='—'){
        // Restaurar ubicacion tras filtrar por depto
        setTimeout(()=>{ selUbic.value=a.ubicacion; onChangeUbicacion(a.ubicacion); },10);
      }
      if(a.asignado  && a.asignado !=='—') onChangeAsignado(a.asignado);
    }, 50);
    document.getElementById('ea-compra').value=a.compra!=='—'?a.compra:'';document.getElementById('ea-garantia').value=a.garantia!=='—'?a.garantia:'';
    document.getElementById('ea-valor').value=a.valor||'';document.getElementById('ea-vida').value=a.vida||3;
    onChangeTipoActivo(a.tipo||'');

  }else{
    ['ea-nombre','ea-marca','ea-modelo','ea-serial','ea-ubicacion','ea-asignado','ea-depto','ea-obs','ea-foto','ea-asignado-email','ea-asignado-cargo'].forEach(i=>document.getElementById(i).value='');
    document.getElementById('ea-valor').value='';document.getElementById('ea-vida').value=3;
    document.getElementById('ea-compra').value='';document.getElementById('ea-garantia').value='';document.getElementById('ea-estado').value='activo';
    document.getElementById('ea-tipo').selectedIndex=0;
    onChangeTipoActivo(document.getElementById('ea-tipo').value);
  }
  _fvHintCompra();
  document.getElementById('mod-activo').classList.add('open');
}

async function saveActivo(){
  // R2: reglas del servidor (esquemas), mensaje debajo de cada campo
  if(!fvTodo('activo')) return;
  const _borAct = fvBorrador('activo');
  // ── VALIDACIÓN COMPLETA ANTES DE GUARDAR ──────────────────────
  let formOk = true;
  const nombre = document.getElementById('ea-nombre').value.trim();
  const valor = document.getElementById('ea-valor').value;
  const vida = document.getElementById('ea-vida').value;

  // Nombre obligatorio
  if(!nombre){
    const el=document.getElementById('ea-nombre');
    el.classList.add('error');
    const err=document.getElementById('err-ea-nombre');
    if(err){err.textContent='⚠ El nombre del activo es obligatorio';err.classList.add('show');}
    el.focus(); formOk=false;
  }
  // Valor — solo números
  if(valor && isNaN(parseFloat(valor))){
    const el=document.getElementById('ea-valor');
    el.classList.add('error');
    const err=document.getElementById('err-ea-valor');
    if(err){err.textContent='⚠ El valor debe ser un número. Ej: 350.00';err.classList.add('show');}
    formOk=false;
  }
  // Vida útil — número entero
  if(vida && (isNaN(parseInt(vida)) || parseInt(vida)<1 || parseInt(vida)>30)){
    const el=document.getElementById('ea-vida');
    el.classList.add('error');
    const err=document.getElementById('err-ea-vida');
    if(err){err.textContent='⚠ Vida útil debe ser un número entre 1 y 30 años';err.classList.add('show');}
    formOk=false;
  }
  // Fechas — validación de formato y rango de año
  const compraEl=document.getElementById('ea-compra');
  const garantiaEl=document.getElementById('ea-garantia');
  if(compraEl.value && !validateDateField(compraEl)) formOk=false;
  if(garantiaEl.value && !validateDateField(garantiaEl)) formOk=false;
  // Garantía posterior a compra
  if(!validateFechas()) formOk=false;
  // Serial único: el escáner del móvil busca equipos por código O por serial, así
  // que dos equipos con el mismo serial hacen que se abra el equivocado.
  {
    const _ser = (document.getElementById('ea-serial')?.value||'').trim().toUpperCase();
    const _idEd = document.getElementById('ea-id').value;
    const _prev = _idEd ? activos.find(x=>x.codigo===_idEd) : null;
    const _cambio = !_prev || String(_prev.serial||'').trim().toUpperCase() !== _ser;
    if(_ser && _ser!=='—' && _cambio && !_fvVacioEq((_ESQUEMAS&&_ESQUEMAS.activos||{}).serial,_ser)){
      const _dup = activos.find(x=>x.codigo!==_idEd && x.estado!=='eliminado' && String(x.serial||'').trim().toUpperCase()===_ser);
      if(_dup){
        document.getElementById('ea-serial').classList.add('error');
        showToast('El serial "'+_ser+'" ya está registrado en '+_dup.codigo+' ('+_dup.nombre+'). Cada equipo debe tener un serial único.','error');
        document.getElementById('ea-serial').focus();
        return;
      }
    }
  }

  if(!formOk){
    showToast('Corrige los errores marcados en rojo antes de guardar','error');
    return;
  }
  const editId=document.getElementById('ea-id').value,isEdit=editId!=='';
  if(isEdit){
    const motivo=document.getElementById('ea-motivo').value.trim();if(!motivo){alert('El motivo es obligatorio.');return;}
    const a=activos.find(x=>x.codigo===editId);if(!a)return;
    if(a._estadoGuardado){showToast('Este activo tiene un guardado pendiente. Espera la confirmación o usa «Reintentar» en su fila.','');return;}
    // F6: salir de descarte = solo admin y con motivo (3 a 300)
    let _motEst='';
    if(((a.estado||'')==='descarte'||(a.estado||'')==='eliminado') && document.getElementById('ea-estado').value!==(a.estado||'')){
      if(session.rol!=='admin'){ showToast('Solo el administrador puede sacar un activo de descarte.','error'); return; }
      _motEst=document.getElementById('ea-motivo-estado').value.trim();
      if(_motEst.length<3||_motEst.length>300){ _eaActualizarDescarte(); _fvMarcar('ea-motivo-estado','Indica el motivo de la salida de descarte (de 3 a 300 caracteres).'); showToast('Falta el motivo de la salida de descarte.','error'); document.getElementById('ea-motivo-estado').focus(); return; }
    }
    const _snapAct={...a, historial:(a.historial||[]).slice()};
    const _verAbA=_r3VersionAbierta('activos',editId,a), _baseAbA=_r3BaseAbierta('activos',editId,_snapAct); _r3Cerrar('activos',editId);
    const cambios=[];
    // Guardar asignado y depto ANTES de aplicar cambios para detectar reasignación
    const _asignadoAntes = a.asignado||'—';
    const _deptoAntes = a.depto||'—';
    const _estadoAntes = a.estado||'activo';  // ← capturar estado ANTES de cambios
    const fs={nombre:'ea-nombre',tipo:'ea-tipo',estado:'ea-estado',marca:'ea-marca',modelo:'ea-modelo',serial:'ea-serial',ubicacion:'ea-ubicacion',asignado:'ea-asignado',depto:'ea-depto',obs:'ea-obs',foto:'ea-foto',asignadoEmail:'ea-asignado-email',asignadoCargo:'ea-asignado-cargo'};
    Object.entries(fs).forEach(([k,fid])=>{const nv=document.getElementById(fid).value.trim();
    // Actualizar email del responsable del espacio
    a.responsableEspacioEmail = document.getElementById('ea-responsable-espacio-email')?.value||'';if((a[k]||'')!==nv){cambios.push(`${k}:"${a[k]||''}"→"${nv}"`);a[k]=nv;}});
    a.compra=document.getElementById('ea-compra').value||'—';a.garantia=document.getElementById('ea-garantia').value||'—';
    a.valor=parseFloat(document.getElementById('ea-valor').value)||0;a.vida=parseInt(document.getElementById('ea-vida').value)||3;
    const det=`Motivo: ${motivo}. Cambios: ${cambios.length?cambios.join('; '):'Sin cambios'}`;
    a.historial=a.historial||[];
    // Si cambió el asignado registrar evento específico de REASIGNACIÓN
    const _asignadoNuevo = a.asignado||'—';
    if(_asignadoAntes !== _asignadoNuevo){
      a.historial.push({
        tipo:'Reasignación',
        desc:`Equipo reasignado de "${_asignadoAntes}" → "${_asignadoNuevo}". Dpto anterior: ${_deptoAntes}. Dpto nuevo: ${sanitizeHTML(a.depto||'—')}. Motivo: ${motivo}.`,
        asignadoAntes:_asignadoAntes,
        asignadoNuevo:_asignadoNuevo,
        deptoAntes:_deptoAntes,
        deptoNuevo:a.depto||'—',
        fecha:ts(),
        usuario:session.nombre,
        color:'blue'
      });
    }
    a.historial.push({tipo:'Edición',desc:det,fecha:ts(),usuario:session.nombre,color:'amber'});

    // ── DETECTAR ENTRADA A MANTENIMIENTO ────────────────────────
    const _estadoNuevo = a.estado||'activo';
    if(_estadoAntes !== 'mantenimiento' && _estadoNuevo === 'mantenimiento'){
      const motivoMant = motivo || 'Sin especificar';
      // Capturar el correo del responsable desde el modal
      // Email del responsable: primero el campo manual, si no el del activo
    const emailRespManual = document.getElementById('mm-email-resp')?.value.trim() || '';
      // Quien entrega físicamente el equipo puede no ser la persona asignada.
      // Su correo tiene prioridad: es quien espera el aviso de devolución.
      const entregaNombre = document.getElementById('ea-entrega-nombre')?.value.trim() || '';
      const entregaEmail  = document.getElementById('ea-entrega-email')?.value.trim() || '';
    const emailResp = entregaEmail || emailRespManual || activoActual?.asignadoEmail || '';
      a.historial.push({
        tipo:        'Entrada a Mantenimiento',
        desc:        `Equipo ingresado a IT para mantenimiento por ${session.nombre}. Motivo: ${motivoMant}.`
                     + (entregaNombre ? ` Entregado por: ${entregaNombre}.` : '')
                     + ' Equipo estará en el Departamento de Tecnología hasta ser devuelto.',
        tecnico:     session.nombre,
        emailResp:   emailResp,   // ← correo capturado al momento del retiro
        entregadoPorNombre: entregaNombre,
        asignadoA:   a.asignado||'—',
        fecha:       ts(),
        usuario:     session.nombre,
        color:       'amber'
      });
      showToast('🔧 Equipo marcado en mantenimiento' + (emailResp?' — se notificará a '+emailResp:''),'');
    }
    // ── DETECTAR SALIDA DE MANTENIMIENTO ────────────────────────
    if(_estadoAntes === 'mantenimiento' && _estadoNuevo !== 'mantenimiento'){
      // Recuperar el correo del responsable del evento de entrada en historial
      const entradaEvt = (a.historial||[]).slice().reverse().find(h=>h.tipo==='Entrada a Mantenimiento');
      const emailRespSalida = entradaEvt?.emailResp || '';
      // Quien retira el equipo tampoco tiene que ser la persona asignada.
      const devuelveNombre = document.getElementById('ea-devuelve-nombre')?.value.trim() || '';
      const condicionDev   = document.getElementById('ea-condicion-devuelta')?.value.trim() || '';
      a.historial.push({
        tipo:        'Salida de Mantenimiento',
        desc:        `Equipo devuelto de mantenimiento. Nuevo estado: ${_estadoNuevo}. Técnico: ${session.nombre}. Motivo: ${motivo||'Mantenimiento completado'}.`
                     + (devuelveNombre ? ` Retirado por: ${devuelveNombre}.` : '')
                     + (condicionDev ? ` Condición al devolver: ${condicionDev}.` : ''),
        tecnico:     session.nombre,
        emailResp:   emailRespSalida,
        devueltoANombre: devuelveNombre,
        condicion:   condicionDev,
        asignadoA:   a.asignado||'—',
        fecha:       ts(),
        usuario:     session.nombre,
        color:       'green'
      });
      showToast('✅ Equipo devuelto de mantenimiento' + (emailRespSalida?' — se notificará a '+emailRespSalida:''),'success');
    }

    // Guardado optimista: los cambios ya están aplicados en memoria; la fila muestra "Guardando…"
    guardarOptimista('activos', a, {
      accion:'update', nombre:a.codigo, key:'edit-act-'+a.codigo, vistas:['activos','dashboard'], base:_baseAbA,
      fvClave:'activo', borrador:_borAct, revertir:()=>Object.assign(a,_snapAct), reabrir:()=>openActivo(a.codigo),
      payload:()=>({..._limpiarReg(a), _version:_verAbA, ...(_motEst?{motivoEstado:_motEst}:{})}),
      alConfirmar: async(res)=>{
        audit('EDITAR','Activo',a.codigo,det);
        if(res && res._cola) showToast('⚠ Sin conexión: los cambios de '+a.codigo+' quedaron en cola y se enviarán solos.','error');
        else showToast('✅ Activo '+a.codigo+' guardado','success');
        if(activoActual && activoActual.codigo===a.codigo) showDetalle(a.codigo);
      }
    });
  }else{
    // Guardado optimista: el activo entra a la lista con código provisional y la marca "Guardando…";
    // el servidor asigna el código real (LockService) y el _opId evita duplicados al reintentar.
    // Ya no se descarga la hoja entera solo para contar filas (bloqueaba la ventana).
    const _asfx = Date.now().toString(36).toUpperCase().slice(-4)
                + Math.random().toString(36).toUpperCase().slice(2,4);
    const code = 'ACT-P' + _asfx;
    const a={id:code,codigo:code,nombre,tipo:document.getElementById('ea-tipo').value,estado:document.getElementById('ea-estado').value,marca:document.getElementById('ea-marca').value.trim()||'—',modelo:document.getElementById('ea-modelo').value.trim()||'—',serial:document.getElementById('ea-serial').value.trim()||'—',ubicacion:document.getElementById('ea-ubicacion').value.trim()||'—',asignado:document.getElementById('ea-asignado').value||'—',
    asignadoEmail:(()=>{const sel=document.getElementById('ea-asignado');const opt=sel?.options[sel?.selectedIndex];return opt?.dataset?.email||document.getElementById('ea-asignado-email')?.value||'';})(),
    asignadoCargo:(()=>{const sel=document.getElementById('ea-asignado');const opt=sel?.options[sel?.selectedIndex];return opt?.dataset?.cargo||document.getElementById('ea-asignado-cargo')?.value||'';})(),
    responsableEspacioEmail:document.getElementById('ea-responsable-espacio-email')?.value||'',
    responsableEspacioEmail:document.getElementById('ea-responsable-espacio-email')?.value||'',depto:document.getElementById('ea-depto').value.trim()||'—',compra:document.getElementById('ea-compra').value||'—',garantia:document.getElementById('ea-garantia').value||'—',valor:parseFloat(document.getElementById('ea-valor').value)||0,vida:parseInt(document.getElementById('ea-vida').value)||3,obs:document.getElementById('ea-obs').value.trim(),foto:document.getElementById('ea-foto')?.value.trim()||'—',historial:[{tipo:'Creación',desc:'Registrado por '+session.nombre,fecha:ts(),usuario:session.nombre,color:'green'}],fechaCreacion:ts()};
    activos.push(a); cntActivos = activos.length;
    const _recargarActivos = async(conservarPend=true)=>{
      try{
        const raw = await apiGet('activos');
        if(Array.isArray(raw) && !raw._failed){
          activos = raw.map(r=>({...r,id:r.codigo,valor:parseFloat(r.valor)||0,vida:parseInt(r.vida)||3,historial:parseHist(r.historial)}));
          _r3Anotar('activos',raw);
          if(conservarPend) _reinyectarPendientes('activos');
          cntActivos = activos.length;
          return true;
        }
      }catch(e){}
      return false;
    };
    guardarOptimista('activos', a, {
      accion:'insert', nombre:'el activo', key:code, vistas:['activos','dashboard'],
      fvClave:'activo', borrador:_borAct, reabrir:()=>{ activos=activos.filter(x=>x!==a); cntActivos=activos.length; openActivo(null); },
      payload:()=>_limpiarReg(a),
      alTimeout: async()=>{
        // Sin confirmación NO se reintenta a ciegas: se recarga para ver si entró.
        activos = activos.filter(x=>x!==a);
        await _recargarActivos(false); // sin reinyectar: el borrador provisional no debe contarse como hallado
        const h = activos.find(x=>x.nombre===nombre && x.fechaCreacion===a.fechaCreacion);
        if(h) activos = activos.filter(x=>x!==h);
        _reinyectarPendientes('activos');
        return h ? {ok:true, codigo:h.codigo} : null;
      },
      alConfirmar: async(res)=>{
        // Adoptar el código REAL: con el provisional, editar este activo antes de
        // recargar buscaría una fila que no existe y el cambio se perdería.
        let _codReal = (res && res.codigo) || '';
        if(!_codReal){
          await _recargarActivos();
          _codReal = (activos.find(x=>x.nombre===nombre && x.fechaCreacion===a.fechaCreacion)||{}).codigo || '';
        } else { a.codigo = _codReal; a.id = _codReal; }
        showToast('✅ Activo '+(_codReal||'')+' creado correctamente','success');
        audit('CREAR','Activo',_codReal||code,'Registrado: '+nombre);
        renderSolo(['activos','dashboard']);
      }
    });
  }
  { const _b=document.getElementById('ea-save-btn'),_lib=_btnGuardando(_b);
    closeModals(); setTimeout(_lib,300); }
  if(isEdit&&activoActual)showDetalle(activoActual.codigo);
}



// Debe coincidir exactamente con _respNormalizado_ del backend.
function _respNormalizadoJS_(v){
  const s = String(v||'').trim();
  if(s==='' || s==='—' || s.toLowerCase()==='sin asignar') return null;
  return s;
}

// ── API POST con respuesta legible — para tomar tickets ──────────
async function apiPostConRespuesta(sheet, action, payload){
  // Para tomar tickets: verificar ANTES vía GET si el responsable sigue
  // siendo el mismo que el usuario vio al pulsar "Tomar". Antes esto
  // bloqueaba CUALQUIER ticket que ya tuviera un responsable, lo cual
  // impedía la reasignación intencional (un técnico no puede seguir,
  // otro —desde web o mobile— lo toma). La comparación correcta es
  // contra el responsable ESPERADO (payload._respEsperado), no contra
  // "¿está vacío?".
  if(payload && payload._isTakeTicket){
    try{
      const freshData = await apiGet('tickets');
      if(Array.isArray(freshData)){
        const tFresh = freshData.find(x => x.codigo === payload.codigo);
        if(tFresh){
          const respActualNorm = _respNormalizadoJS_(tFresh.resp);
          const respEsperadoNorm = _respNormalizadoJS_(payload._respEsperado);
          // Solo bloquear la carrera real: ticket que el usuario creía LIBRE
          // pero que alguien más acaba de tomar. Si el usuario ya sabía que
          // tenía responsable (aunque su vista esté desactualizada sobre
          // quién exactamente), es una reasignación intencional — permitir.
          if(respEsperadoNorm === null && respActualNorm !== null){
            return {ok: false, error: 'TICKET_ALREADY_TAKEN', takenBy: respActualNorm};
          }
        }
      }
    }catch(e){ /* si falla el check, continuar — el servidor valida igual */ }
  }
  // R3: se envía con apiPostAsync (POST + consulta del resultado por GET) para LEER la respuesta real:
  // «ya lo tomó otra persona», CONFLICTO de versión y la versión nueva del registro.
  try{
    if(!_isOnline) return {ok:false, error:'OFFLINE', message:'Sin conexión.'};
    return await apiPostAsync(sheet, action, payload, 60000);
  } catch(e){
    return {ok: false, error: e.message};
  }
}

// ════════════════════════════════════════════════════════════════════
// TOMAR TICKET — técnico se auto-asigna desde web o mobile
// El Apps Script detecta el cambio de resp y dispara:
//   notificarCambioResponsable → admins + técnico nuevo + técnico anterior + reportador (portal)
// ════════════════════════════════════════════════════════════════════
async function tomarTicket(codigo){
  const t = tickets.find(x=>x.codigo===codigo);
  if(!t) return;

  // Validaciones previas
  if(t.estado==='cerrado'||t.estado==='eliminado'){
    showToast('Este ticket ya está '+t.estado+' — no puede ser tomado','error');
    return;
  }
  if(t.resp===session.nombre){
    showToast('Ya eres el responsable de este ticket','');
    return;
  }

  const respAnterior = t.resp || '—';
  const esSinAsignar = respAnterior==='—';
  const msg = esSinAsignar
    ? `¿Tomar el ticket ${codigo}?\n\n"${t.titulo}"\n\nQuedarás como responsable y se notificará a todos los técnicos.`
    : `¿Tomar el ticket ${codigo}?\n\n"${t.titulo}"\n\nEl responsable actual es: ${respAnterior}\nQuedarás tú como nuevo responsable y se notificará a todos.`;
  if(!confirm(msg)) return;

  const ahora = ts();

  // Guardar estado anterior para el historial
  const estadoAntes = t.estado;

  // Actualizar datos del ticket
  t.resp   = session.nombre;
  t.estado = (t.estado === 'abierto') ? 'progreso' : t.estado;
  t.historial = t.historial || [];

  // Evento de historial completo — visible para todos
  t.historial.push({
    tipo:    '📋 Ticket tomado',
    desc:    `${session.nombre} (${session.rol}) se asignó este ticket.`
           + (esSinAsignar ? ' Estaba sin asignar.' : ` Responsable anterior: ${respAnterior}.`)
           + (estadoAntes!==t.estado ? ` Estado: ${estadoAntes} → ${t.estado}.` : ''),
    fecha:   ahora,
    usuario: session.nombre,
    color:   'blue'
  });

  // Marcar como operación de tomar ticket para que el servidor valide, e
  // indicar quién era el responsable esperado (visto por este usuario justo
  // antes de pulsar "Tomar") — es contra ESE valor que se detecta la carrera,
  // no contra "¿está vacío?" (eso bloqueaba la reasignación intencional).
  t._isTakeTicket = true;
  t._respEsperado = respAnterior;

  // Usar POST con respuesta para detectar si alguien llegó primero
  const resultado = await apiPostConRespuesta('tickets','update',t);
  delete t._isTakeTicket; delete t._respEsperado; // banderas de un solo uso
  audit('EDITAR','Ticket',codigo,
    `Ticket tomado por ${session.nombre}. Resp. anterior: ${respAnterior}. Estado: ${estadoAntes}→${t.estado}`);

  if(resultado.ok !== false){
    renderAll();
    if(activoActual) showDetalle(activoActual.codigo);
    showToast('✅ Ticket '+codigo+' asignado a ti. Se notificó a todos los técnicos.','success');
  } else if(resultado.error === 'TICKET_ALREADY_TAKEN'){
    // Revertir cambio local — alguien más llegó primero
    t.resp = respAnterior;
    t.estado = estadoAntes;
    renderAll();
    showToast('⚠ '+resultado.takenBy+' tomó este ticket justo antes que tú.','error');
  } else if(resultado.error === 'CONFLICTO'){
    // R3: otra persona cambió el ticket mientras tanto — se muestra la versión nueva y se deja decidir de nuevo
    t.resp = respAnterior; t.estado = estadoAntes; t.historial.pop();
    _r3AplicarActual('tickets', resultado.actual);
    renderAll();
    showToast('⚠ Otra persona modificó el ticket '+codigo+' al mismo tiempo. Se cargó la versión nueva: revisa y vuelve a tomarlo.','error');
  } else {
    showToast('⚠ No se pudo guardar. '+_textoErr(resultado,'Verifica tu conexión.'),'error');
  }
}

// Campos del formulario de ticket que deben bloquearse en modo solo-lectura
const ET_CAMPOS_FORM=['et-titulo','et-activo','et-resp','et-tipo','et-prior','et-estado','et-avance','et-dead','et-proy','et-desc'];

function renderTicketHistorial(t){
  const wrap=document.getElementById('et-hist-wrap'),list=document.getElementById('et-hist-list'),count=document.getElementById('et-hist-count');
  const hist=(t&&t.historial)||[];
  count.textContent=(t&&t._histLigero&&t._histTotal)?t._histTotal:hist.length;
  list.innerHTML = hist.length ? hist.slice().reverse().map(h=>{
    const color=['red','green','amber','blue'].includes(h.color)?h.color:'navy';
    return `<div class="hist-item">
      <div class="hist-dot ${_escHtml(color)}"></div>
      <div style="flex:1">
        <div style="font-size:12px;font-weight:700;color:#1B3A6B">${_escHtml(h.tipo||'Evento')}</div>
        <div style="font-size:11px;color:var(--text2);margin-top:2px;white-space:pre-wrap">${_escHtml(h.desc||'')}</div>
        <div style="font-size:10px;color:var(--text3);margin-top:3px">${_escHtml(fmtFechaPa(h.fecha,true))}${_escHtml(h.usuario?' · '+h.usuario:'')}</div>
      </div>
    </div>`;
  }).join('') : '<div style="font-size:12px;color:var(--text3);padding:8px 0">Sin eventos registrados todavía.</div>';
  if(t && t._histLigero && (t._histTotal||0) > hist.length){
    list.innerHTML = '<div style="font-size:11px;color:var(--text3);padding:6px 0">Cargando el historial completo ('
      + _escHtml(t._histTotal) + ' eventos)…</div>' + _escHtml(list.innerHTML);
  }
  wrap.style.display='block';
}

// Bloques de recepción de equipo externo y de solicitud de piezas. Solo tienen
// sentido sobre un ticket ya creado y editable — la misma condición que el
// bloque de motivo, así que se apoyan en ella en vez de repetir la regla.
// Bloque de devolución: solo al cerrar un ticket de mantenimiento cuyo equipo
// vinculado sigue en mantenimiento.
function _etActualizarBloqueDevolucion(){
  const wrap = document.getElementById('et-devolucion-wrap');
  if(!wrap) return;
  const puedeEditar = document.getElementById('et-save-btn')?.style.display !== 'none';
  const t = tickets.find(x=>x.codigo===document.getElementById('et-id')?.value);
  const act = activos.find(a=>a.codigo===(document.getElementById('et-activo')?.value||''));
  const cierra = document.getElementById('et-estado')?.value==='cerrado' && !!t && t.estado!=='cerrado';
  const esMant = document.getElementById('et-tipo')?.value==='mantenimiento';
  const mostrar = puedeEditar && cierra && esMant && !!act && act.estado==='mantenimiento';
  wrap.style.display = mostrar ? 'block' : 'none';
  if(mostrar){
    const n = document.getElementById('et-dev-nombre');
    if(n && !n.value) n.value = (act.asignado && act.asignado!=='—') ? act.asignado : '';
  }
}

// Al cerrar un ticket de mantenimiento, el equipo vinculado sale de mantenimiento.
// Hasta ahora esto solo ocurría editando el equipo a mano, así que un ticket
// cerrado podía dejar el equipo "en mantenimiento" para siempre y sin constancia
// de la devolución ni aviso a quien lo entregó.
async function _devolverEquipoAlCerrarTicket(t, estadoAntes, datosDev){
  if(t.estado!=='cerrado' || estadoAntes==='cerrado') return null;
  if(t.tipo!=='mantenimiento' || !t.activoId) return null;
  const act = activos.find(a=>a.codigo===t.activoId);
  if(!act || act.estado!=='mantenimiento') return null;
  // Si el mismo equipo tiene OTRO ticket de mantenimiento abierto, sigue en IT.
  const otro = tickets.find(x=>x.codigo!==t.codigo && x.activoId===act.codigo && x.tipo==='mantenimiento' && !['cerrado','eliminado'].includes(x.estado));
  if(otro) return {sigue:true, otro:otro.codigo};
  const hist = parseHist(act.historial);
  const entradas = hist.filter(h=>h && h.tipo==='Entrada a Mantenimiento');
  const entrada = entradas.slice().reverse().find(h=>h.ticket===t.codigo) || entradas[entradas.length-1];
  // Con el guardado optimista la ventana ya está cerrada: los datos vienen capturados al pulsar Guardar.
  const retira = datosDev ? (datosDev.nombre||'') : (document.getElementById('et-dev-nombre')?.value.trim() || '');
  const cond   = datosDev ? (datosDev.cond||'')   : (document.getElementById('et-dev-cond')?.value.trim() || '');
  const estadoPrevio = act.estado, histPrevio = act.historial;
  act.estado = 'activo';
  act.historial = [...hist, {
    tipo:'Salida de Mantenimiento',
    desc:`Equipo devuelto de mantenimiento al cerrarse el ticket ${t.codigo}. Nuevo estado: activo. Técnico: ${session.nombre}.`
         + (retira ? ` Retirado por: ${retira}.` : '')
         + (cond   ? ` Condición al devolver: ${cond}.` : ''),
    tecnico:session.nombre, emailResp:(entrada && entrada.emailResp) || '',
    devueltoANombre:retira, condicion:cond, asignadoA:act.asignado||'—', ticket:t.codigo,
    fecha:ts(), usuario:session.nombre, color:'green'
  }];
  const res = await _r3Update('activos',act,['estado']); // R3: lleva la versión leída y reaplica si hubo conflicto
  if(!res || res.ok===false){
    act.estado = estadoPrevio; act.historial = histPrevio;
    return {error:true};
  }
  audit('EDITAR','Activo',act.codigo,`Salida de mantenimiento al cerrar el ticket ${t.codigo}`);
  return {devuelto:true, codigo:act.codigo};
}

function _etActualizarBloquesRecepcion(){
  const ext = document.getElementById('et-externo-wrap');
  const pzs = document.getElementById('et-piezas-wrap');
  if(!ext || !pzs) return;
  _etActualizarBloqueDevolucion();
  const puedeEditar = document.getElementById('et-save-btn')?.style.display !== 'none';
  const esEdicion   = !!document.getElementById('et-id')?.value;
  const esMant      = document.getElementById('et-tipo')?.value === 'mantenimiento';
  // Al CREAR solo aplican si el ticket es de mantenimiento: es el único caso
  // en que el equipo entra a IT. Al EDITAR aplican siempre.
  const mostrar = puedeEditar && (esEdicion || esMant);
  ext.style.display = mostrar ? 'block' : 'none';
  pzs.style.display = mostrar ? 'block' : 'none';
  if(!mostrar) return;

  const actCod = document.getElementById('et-activo')?.value || '';
  const datos  = document.getElementById('et-externo-datos');
  const sub    = document.getElementById('et-externo-sub');
  // Sin activo vinculado el equipo no pertenece al inventario: se describe a mano.
  if(datos) datos.style.display = actCod ? 'none' : 'block';
  if(sub) sub.textContent = actCod
    ? 'Queda en el historial del equipo y en el correo de ingreso a IT.'
    : 'Este ticket no tiene un activo vinculado: describa el equipo aquí. La constancia queda en el historial del ticket.';
  if(actCod){
    const a = activos.find(x=>x.codigo===actCod);
    const n = document.getElementById('et-ext-nombre');
    const e = document.getElementById('et-ext-email');
    if(a && n && !n.value) n.value = (a.asignado && a.asignado!=='—') ? a.asignado : '';
    if(a && e && !e.value) e.value = a.asignadoEmail || '';
  }
}

function _etLimpiarBloquesRecepcion(){
  ['et-ext-equipo','et-ext-cond','et-ext-nombre','et-ext-email',
   'et-dev-nombre','et-dev-cond',
   'et-piezas-desc','et-piezas-email','et-piezas-presupuesto']
    .forEach(id=>{const el=document.getElementById(id); if(el) el.value='';});
  const u=document.getElementById('et-piezas-urgencia'); if(u) u.value='normal';
  const c=document.getElementById('et-necesita-piezas'); if(c) c.checked=false;
  const f=document.getElementById('et-piezas-form');     if(f) f.style.display='none';
}

function toggleSolicitudPiezasTicket(checked){
  const f=document.getElementById('et-piezas-form');
  if(f) f.style.display = checked ? 'block' : 'none';
}

function openTicket(id,forceReadOnly){
  const isEdit=id!=null;
  if(isEdit && !forceReadOnly) _r3Abrir('tickets',id);
  const per=PERMS[session.rol]||{};
  // Defensa en profundidad: aunque el botón de edición esté oculto en la UI para roles sin
  // permiso, la función también rechaza abrir en modo edición si el rol no puede editar.
  const readOnly=isEdit&&(!!forceReadOnly||!per.edit);
  document.getElementById('mod-ticket-title').textContent=isEdit?(readOnly?'Detalle del ticket':'Editar ticket'):'Nuevo ticket';
  document.getElementById('et-expediente-btn').style.display=isEdit?'inline-block':'none';
  document.getElementById('et-save-btn').textContent=isEdit?'Guardar cambios':'Guardar ticket';
  document.getElementById('et-save-btn').style.display=readOnly?'none':'';
  document.getElementById('et-motivo-wrap').style.display=(isEdit&&!readOnly)?'block':'none';
  _etLimpiarBloquesRecepcion();
  _etActualizarBloquesRecepcion();
  document.getElementById('et-readonly-note').style.display=readOnly?'block':'none';
  if(readOnly){
    document.getElementById('et-readonly-msg').textContent = per.edit
      ? 'Estás viendo este ticket en modo solo lectura. Toca ✎ en la lista si quieres editarlo.'
      : 'Estás viendo este ticket en modo solo lectura. Tu rol no tiene permiso de edición.';
  }
  document.getElementById('et-motivo').value='';document.getElementById('et-id').value=id||'';
  const sel=document.getElementById('et-activo');
  sel.innerHTML='<option value="">— Sin activo —</option>'+activos.filter(a=>a.estado!=='eliminado'&&!a._estadoGuardado&&!a._temporal).map(a=>`<option value="${_escHtml(a.codigo)}">${_escHtml(a.codigo)} — ${_escHtml(a.nombre||'')}</option>`).join('');
  // Poblar select de responsables con usuarios activos
  const respSel=document.getElementById('et-resp');
  const usuariosActivos=responsablesLista.filter(u=>u.estado==='activo'||u.estado!=='inactivo');
  respSel.innerHTML='<option value="">— Selecciona responsable —</option>'+usuariosActivos.map(u=>`<option value="${_escHtml(u.nombre)}">${_escHtml(u.nombre)} (${u.rol==='admin'?'Admin':u.rol==='tecnico'?'Técnico':u.rol==='consultor'?'Consultor':'Inventario'})</option>`).join('');
  if(isEdit){
    const t=tickets.find(x=>x.codigo===id);if(!t)return;
    document.getElementById('et-titulo').value=t.titulo||'';document.getElementById('et-activo').value=t.activoId||'';
    _etActualizarBloquesRecepcion();
    document.getElementById('et-resp').value=t.resp||''; // selectdocument.getElementById('et-tipo').value=t.tipo||'incidencia';
    document.getElementById('et-prior').value=t.prior||'importante';document.getElementById('et-estado').value=t.estado||'abierto';
    document.getElementById('et-avance').value=t.avance||0;document.getElementById('et-dead').value=t.dead!=='—'?t.dead:'';
    document.getElementById('et-proy').value=t.proy!=='—'?t.proy:'';document.getElementById('et-desc').value=t.desc||'';
    _etFotosQuitar=[];
    _renderGaleriaFotosAdmin(t.fotos);
    renderTicketHistorial(t);
    if(t._histLigero){
      _completarHistorialTicket(t).then(ok=>{
        const sigueAbierto = document.getElementById('mod-ticket').classList.contains('open')
                          && document.getElementById('et-id').value===id;
        if(!sigueAbierto) return;
        if(ok) renderTicketHistorial(t);
        else showToast('No se pudo cargar el historial completo. Se muestran los eventos más recientes.','error');
      });
    }
  }else{
    ['et-titulo','et-proy','et-desc'].forEach(i=>document.getElementById(i).value=''); document.getElementById('et-resp').value='';
    document.getElementById('et-avance').value=0;document.getElementById('et-estado').value='abierto';document.getElementById('et-dead').value='';document.getElementById('et-prior').value='importante';
    _etFotosQuitar=[];
    _renderGaleriaFotosAdmin([]);
    document.getElementById('et-hist-wrap').style.display='none';
  }
  // Bloquear/desbloquear los campos del formulario según el modo
  ET_CAMPOS_FORM.forEach(fid=>{
    const el=document.getElementById(fid);if(!el)return;
    if(el.tagName==='SELECT')el.disabled=readOnly; else el.readOnly=readOnly;
    el.style.background=readOnly?'#F1F5F9':'';
    el.style.cursor=readOnly?'not-allowed':'';
  });
  document.getElementById('et-fotos-add-btn').style.display=readOnly?'none':'';
  _etActualizarReapertura();
  document.getElementById('mod-ticket').classList.add('open');
}

// ══════════════════════════════════════════════════════════════════
// GALERÍA DE FOTOS DEL TICKET — hasta 5 fotos, con nota y seguimiento
// ══════════════════════════════════════════════════════════════════
let _etFotosActuales = [];
let _etFotosQuitar = []; // urls que el admin quitó (el servidor exige _fotosQuitar para aceptarlo)

// Una foto individual queda bloqueada (no se puede quitar) si la subió
// alguien reportando desde el Portal Público — preserva la evidencia
// original. Fotos agregadas por técnicos/admin sí se pueden quitar.
function _fotoEstaBloqueada(foto){
  return foto && foto.usuario === 'Portal público';
}

function _renderGaleriaFotosAdmin(fotosRaw){
  let fotos = fotosRaw;
  if(typeof fotos === 'string'){ try{ fotos = JSON.parse(fotos); }catch(e){ fotos = []; } }
  if(!Array.isArray(fotos)) fotos = [];
  _etFotosActuales = fotos;
  const readOnly = document.getElementById('et-save-btn').style.display === 'none';
  const list = document.getElementById('et-fotos-list');
  list.innerHTML = fotos.length ? fotos.map((f,i)=>{
    const bloqueada = _fotoEstaBloqueada(f);
    return `<div style="display:flex;align-items:center;gap:8px;background:var(--blue-l);border-left:3px solid var(--navy);border-radius:6px;padding:6px 10px;font-size:11px;color:var(--navy);">
      <div style="flex:1;min-width:0">
        ${bloqueada?'🔒 ':'📷 '}<a href="${_escHtml(_safeUrl(f.url))}" target="_blank" style="color:var(--navy);font-weight:600">Ver foto ↗</a>
        ${_escHtml(f.nota?' — '+f.nota:'')}
        <div style="font-size:10px;color:var(--text3);margin-top:2px">${_escHtml(fmtFechaPa(f.fecha,true))}${_escHtml(f.usuario?' · '+f.usuario:'')}${_escHtml(f.estado?' · '+f.estado:'')}</div>
      </div>
      ${(!readOnly && !bloqueada && session && session.rol==='admin')?`<button type="button" class="btn" data-act="quitarFotoTicketAdmin" data-arg="${i}" style="padding:4px 8px;font-size:11px;white-space:nowrap;">🗑</button>`:''}
    </div>`;
  }).join('') : '<div style="font-size:11px;color:var(--text3);">Sin fotos todavía.</div>';
  document.getElementById('et-fotos-limite-note').style.display = fotos.length>=5 ? 'block' : 'none';
  const addBtn = document.getElementById('et-fotos-add-btn');
  if(addBtn) addBtn.style.display = (fotos.length>=5 || readOnly) ? 'none' : '';
}

function quitarFotoTicketAdmin(index){
  if(_fotoEstaBloqueada(_etFotosActuales[index])) return; // defensa extra, el botón ya no debería estar visible
  const _q=_etFotosActuales.splice(index,1)[0];
  if(_q && _q.url) _etFotosQuitar.push(_q.url);
  _renderGaleriaFotosAdmin(_etFotosActuales);
}

const AVISO_FOTO_PRIVACIDAD = '📷 Fotografía solo el equipo o el problema. No incluyas personas ni documentos con datos personales.';
function _avisoFotoPrivacidad(){ try{ showToast(AVISO_FOTO_PRIVACIDAD, ''); }catch(e){} }

function agregarFotoTicketAdmin(){
  if(_etFotosActuales.length >= 5){ showToast('Ya hay 5 fotos en este ticket, el máximo permitido.','error'); return; }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*,application/pdf';
  _avisoFotoPrivacidad();
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = async () => {
    const file = input.files[0];
    document.body.removeChild(input);
    if(!file) return;
    if(file.size > 10*1024*1024){ showToast('El archivo no puede superar 10MB','error'); return; }

    const btn = document.getElementById('et-fotos-add-btn');
    if(btn){ btn.disabled=true; btn.textContent='⏳ Subiendo...'; }
    try{
      const fileC = await _comprimirImagenWeb(file);
      const base64full = await _fileToBase64(fileC);
      const base64data = base64full.split(',')[1];
      const data = await apiPostAsync(null,'uploadFoto',{
        base64:base64data, mimeType:fileC.type, nombreArchivo:fileC.name,
        modulo:'Tickets', codigoRegistro: document.getElementById('et-id').value||'',
        _sessionToken: session?session.token:null
      }, 25000);
      if(data && data.url){
        const nota = prompt('Nota corta para esta foto (opcional):','') || '';
        _etFotosActuales.push({
          url:data.url, fecha:ts(), usuario:session.nombre,
          estado:document.getElementById('et-estado').value||'', nota:nota.trim().slice(0,200)
        });
        _renderGaleriaFotosAdmin(_etFotosActuales);
        showToast('Foto agregada ✓','success');
      }else{
        showToast('No se pudo subir la foto: '+_impMotivo(data),'error');
      }
    }catch(e){
      showToast('Error al subir la foto: '+e.message,'error');
    }finally{
      if(btn){ btn.disabled=false; btn.textContent='📂 Agregar foto'; }
    }
  };
  input.click();
}

// NOTA: la protección de integridad para fotos del Portal Público ahora
// se aplica por-foto dentro de _fotoEstaBloqueada() / _renderGaleriaFotosAdmin(),
// ver la sección "GALERÍA DE FOTOS DEL TICKET" más arriba.

// ══════════════════════════════════════════════════════════════════
// FOTOS POR EVENTO DE MANTENIMIENTO — hasta 3 fotos, asociadas al
// evento específico que se está registrando (entrega, daño, etc.), no
// al activo en general. Mismo mecanismo de subida que en tickets.
// ══════════════════════════════════════════════════════════════════
let _mmFotosActuales = [];

function _renderGaleriaFotosMant(){
  const list = document.getElementById('mm-fotos-list');
  if(!list) return;
  list.innerHTML = _mmFotosActuales.length ? _mmFotosActuales.map((f,i)=>`
    <div style="display:flex;align-items:center;gap:8px;background:#FFF9EC;border-left:3px solid #B8960C;border-radius:6px;padding:6px 10px;font-size:11px;color:#7A5C0A;">
      <div style="flex:1;min-width:0">
        📷 <a href="${_escHtml(_safeUrl(f.url))}" target="_blank" style="color:#7A5C0A;font-weight:600">Ver foto ↗</a>
        ${_escHtml(f.nota?' — '+f.nota:'')}
      </div>
      <button type="button" class="btn" data-act="quitarFotoMantenimiento" data-arg="${i}" style="padding:4px 8px;font-size:11px;white-space:nowrap;">🗑</button>
    </div>`).join('') : '<div style="font-size:11px;color:var(--text3);">Sin fotos todavía.</div>';
  document.getElementById('mm-fotos-limite-note').style.display = _mmFotosActuales.length>=3 ? 'block' : 'none';
  const addBtn = document.getElementById('mm-fotos-add-btn');
  if(addBtn) addBtn.style.display = _mmFotosActuales.length>=3 ? 'none' : '';
}

function quitarFotoMantenimiento(index){
  _mmFotosActuales.splice(index,1);
  _renderGaleriaFotosMant();
}

function agregarFotoMantenimiento(){
  if(_mmFotosActuales.length >= 3){ showToast('Ya hay 3 fotos en este evento, el máximo permitido.','error'); return; }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  _avisoFotoPrivacidad();
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = async () => {
    const file = input.files[0];
    document.body.removeChild(input);
    if(!file) return;
    if(file.size > 10*1024*1024){ showToast('El archivo no puede superar 10MB','error'); return; }

    const btn = document.getElementById('mm-fotos-add-btn');
    if(btn){ btn.disabled=true; btn.textContent='⏳ Subiendo...'; }
    try{
      const fileC = await _comprimirImagenWeb(file);
      const base64full = await _fileToBase64(fileC);
      const base64data = base64full.split(',')[1];
      const data = await apiPostAsync(null,'uploadFoto',{
        base64:base64data, mimeType:fileC.type, nombreArchivo:fileC.name,
        modulo:'Activos', codigoRegistro: activoActual?.codigo||'',
        _sessionToken: session?session.token:null
      }, 25000);
      if(data && data.url){
        const nota = prompt('Nota corta para esta foto (opcional):','') || '';
        _mmFotosActuales.push({ url:data.url, fecha:ts(), usuario:session.nombre, nota:nota.trim().slice(0,200) });
        _renderGaleriaFotosMant();
        showToast('Foto agregada ✓','success');
      }else{
        showToast('No se pudo subir la foto: '+_impMotivo(data),'error');
      }
    }catch(e){
      showToast('Error al subir la foto: '+e.message,'error');
    }finally{
      if(btn){ btn.disabled=false; btn.textContent='📂 Agregar foto'; }
    }
  };
  input.click();
}

// ════════════════════════════════════════════════════════════════════
// BLOQUEO VISUAL DE GUARDADO
// ════════════════════════════════════════════════════════════════════
// Cubre la pantalla completa mientras la operación está en curso: el
// usuario ve que el sistema está trabajando, no puede volver a pulsar
// Guardar ni Cancelar, y recibe una confirmación explícita al terminar.
// Esta es la corrección directa de la causa de los tickets duplicados.
let _saveOverlayEl = null;
let _pausarPollingPorGuardado = false;

function mostrarGuardando(mensaje, submensaje){
  if(_saveOverlayEl) return;
  const ov = document.createElement('div');
  ov.className = 'save-overlay';
  ov.id = 'save-overlay';
  ov.innerHTML = '<div class="save-overlay-box"><div class="save-spin"></div><div>'
    + _escHtml(mensaje||'Guardando...')
    + (submensaje?'<span class="save-overlay-sub">'+_escHtml(submensaje)+'</span>':'')
    + '</div></div>';
  document.body.appendChild(ov);
  _saveOverlayEl = ov;
  // Bloquear también los botones del modal por si el overlay no alcanzara
  document.querySelectorAll('.modal-bg.open .modal-actions .btn, .modal-bg.open .modal-close')
    .forEach(b=>{ b.disabled = true; });
  // Evitar que el sondeo periódico reescriba la lista justo mientras se guarda
  _pausarPollingPorGuardado = true;
}

function ocultarGuardando(){
  if(_saveOverlayEl){ _saveOverlayEl.remove(); _saveOverlayEl = null; }
  document.querySelectorAll('.modal-actions .btn, .modal-close').forEach(b=>{ b.disabled = false; });
  _pausarPollingPorGuardado = false;
}

// ═══════════════════════════════════════════════════════════════════
// GUARDADO OPTIMISTA (tanda R1: B1 / B2 / B9 / G1)
// ═══════════════════════════════════════════════════════════════════
// Al pulsar Guardar la ventana se cierra de inmediato; el registro aparece
// en la lista con la marca "⏳ Guardando…" y el envío sigue en segundo plano.
// Si el servidor lo rechaza, la fila pasa a "⚠ No se guardó · Reintentar" y el
// borrador (el propio registro, en memoria) se conserva: un clic lo reenvía con
// el mismo _opId, así que un reintento nunca crea un segundo registro.
// B9a: mientras Activos y Tickets cargan por primera vez se muestran filas grises animadas
let _cargaInicial = true;
function _esqueletoFilas(cols){
  const fila = '<tr class="sk-row" aria-hidden="true">'+'<td><div class="sk-bar"></div></td>'.repeat(cols)+'</tr>';
  return fila.repeat(6);
}
const _pend = new Map();   // clave → envío en curso o fallido
let _pendSeq = 0;

function _pendCuenta(){ let n=0; _pend.forEach(e=>{ if(e.estado==='guardando') n++; }); return n; }

// Barra fija discreta "Sincronizando…" mientras haya envíos pendientes (B9b)
function _pendBarra(){
  // Elemento PROPIO (#pend-bar): #sync-bar es el indicador de conexión de la barra superior (setSyncStatus).
  let b = document.getElementById('pend-bar');
  const n = _pendCuenta();
  if(!n){ if(b) b.style.display='none'; return; }
  if(!b){
    b = document.createElement('div'); b.id='pend-bar'; b.className='pend-bar'; b.setAttribute('role','status');
    document.body.appendChild(b);
  }
  b.textContent = '⏳ Sincronizando… ('+n+' pendiente'+(n!==1?'s':'')+')';
  b.style.display = 'block';
}

// Marca visible dentro de una fila o tarjeta
function _marcaGuardado(it){
  if(!it || !it._estadoGuardado) return '';
  if(it._estadoGuardado==='conflicto')
    return '<span class="gd-marca gd-conf" role="button" tabindex="0" title="Otra persona modificó este registro. Toca para resolver." data-act="resolverConflictoStop" data-arg="'+_escHtml(it._pendKey)+'">⚠ Conflicto · Resolver</span>';
  if(it._estadoGuardado==='error')
    return '<span class="gd-marca gd-err" role="button" tabindex="0" title="El borrador se conserva. Toca para reintentar." data-act="reintentarGuardadoStop" data-arg="'+_escHtml(it._pendKey)+'">⚠ No se guardó · '+((_pend.get(it._pendKey)||{}).ultimoError==='VALIDACION'?'Corregir':'Reintentar')+'</span>';
  return '<span class="gd-marca gd-ok">⏳ Guardando…</span>';
}

// B2: redibuja solo las vistas afectadas (en vez de renderAll)
function renderSolo(vistas){
  const m = {tickets:renderTickets, kanban:renderKanban, dashboard:renderDash, activos:renderActivos,
             mobiliario:renderMobiliario, auditoria:renderAudit};
  (vistas||[]).forEach(v=>{ try{ if(m[v]) m[v](); }catch(e){ console.warn('[renderSolo] '+v+':',e.message); } });
}

function _listaDe(hoja){ return hoja==='tickets'?tickets : hoja==='activos'?activos : hoja==='mobiliario'?mobiliario : []; }
function _limpiarReg(o){ const c={...o}; delete c._estadoGuardado; delete c._pendKey; return c; }

// Devuelve a la lista los registros que aún no están confirmados (tras una recarga o sondeo)
function _reinyectarPendientes(hoja){
  _pend.forEach(e=>{
    if(e.hoja!==hoja) return;
    const lista = _listaDe(hoja);
    e.registros.forEach(r=>{
      const i = lista.findIndex(x=>x && x.codigo===r.codigo);
      if(i>=0) lista[i]=r; else lista.push(r);
    });
  });
}

function _pendMarcar(e, estado){ e.estado=estado; e.registros.forEach(r=>{ r._estadoGuardado=estado; r._pendKey=e.key; }); }

// guardarOptimista(hoja, registro, opciones)
//  registro: objeto que YA está en la lista en memoria (para crear, con código provisional)
//  opciones: {accion:'insert'|'update', key, vistas:[...], registros:[...] (si son varios),
//             nombre, preparar:async(e)=>({ok})|{ok:false,motivo}, payload:(e)=>obj,
//             enviar:async(e)=>res (envío propio), alTimeout:async(e,res)=>res|null,
//             alConfirmar:async(res,e)}
function guardarOptimista(hoja, registro, op){
  op = op||{};
  // R4b (G6): el borrador NO se borra al encolar sino cuando el servidor confirma (si rechaza, sigue disponible). Aquí solo se detiene su guardado automático.
  let _g6k=null; if(op.fvClave){ try{ clearTimeout(_g6Tm[op.fvClave]); _g6Tm[op.fvClave]=0; }catch(e){} _g6k={f:op.fvClave,c:_g6Cod[op.fvClave]}; }
  const regs = op.registros || [registro];
  const key = op.key || ('g'+Date.now().toString(36)+(++_pendSeq));
  const e = {key, hoja, registro:regs[0], registros:regs, op, estado:'guardando', enviando:false,
             prep:false, payload:null, opId:_generarOpId(), ultimoError:'', g6:_g6k};
  _pend.set(key, e);
  _pendMarcar(e,'guardando');
  _pendBarra();
  renderSolo(op.vistas);
  setTimeout(()=>_enviarPend(e), 0);
  return e;
}

async function _enviarPend(e){
  if(e.enviando) return;
  e.enviando = true;
  _pendMarcar(e,'guardando'); _pendBarra(); renderSolo(e.op.vistas);
  let res = null;
  try{
    if(e.op.preparar && !e.prep){
      const p = await e.op.preparar(e);
      if(p && p.ok===false){ res = {ok:false, message:p.motivo}; }
      else e.prep = true;
    }
    if(!res){
      if(!e.payload && e.op.payload) e.payload = e.op.payload(e);
      if(e.op.enviar) res = await e.op.enviar(e);
      else if(!_isOnline && e.op.accion==='update'){
        await apiPost(e.hoja,'update',{...e.payload,_opId:e.opId}); res = {ok:true,_cola:true};
      }
      else if(!_isOnline) res = {ok:false, message:'Sin conexión. El borrador se conserva: toca «Reintentar» cuando vuelva la red.'};
      else res = await apiPostAsync(e.hoja, e.op.accion, {...e.payload,_opId:e.opId}, 60000);
      if(res && res.ok===false && res.error==='TIMEOUT' && e.op.alTimeout){
        const r2 = await e.op.alTimeout(e,res); if(r2) res = r2;
      }
    }
  }catch(err){ res = {ok:false, message:(err&&err.message)||'error inesperado'}; }
  e.enviando = false;
  if(res && res.ok===false && res.error==='CONFLICTO'){
    // R3: otra persona guardó antes. No se reintenta a ciegas: la fila queda «Conflicto · Resolver».
    e.ultimoError = 'CONFLICTO';
    e.conflicto = {actual:(res.actual&&typeof res.actual==='object')?res.actual:null, campos:Array.isArray(res.campos)?res.campos:[]};
    _pendMarcar(e,'conflicto');
    showToast('⚠ Otra persona modificó '+(e.op.nombre||'este registro')+' mientras lo editabas. Toca «Conflicto · Resolver» en la fila.','error');
    _pendBarra(); renderSolo(e.op.vistas);
    return;
  }
  if(!res || res.ok===false){
    e.ultimoError = (res&&res.error)||'';
    _pendMarcar(e,'error');
    if(e.ultimoError==='VALIDACION' && e.op.reabrir){
      // El servidor rechazó datos: se vuelve al formulario con lo escrito y los campos marcados
      e.validacion = (res&&res.campos)||{};
      showToast('⚠ No se guardó'+(e.op.nombre?' '+e.op.nombre:'')+': '+_MSG_ERR_SERVIDOR.VALIDACION,'error');
      _pendBarra(); renderSolo(e.op.vistas);
      _reabrirPorValidacion(e,true);
      return;
    }
    showToast('⚠ No se guardó'+(e.op.nombre?' '+e.op.nombre:'')+': '+_impMotivo(res)+' Toca «Reintentar» en la fila.','error');
    _pendBarra(); renderSolo(e.op.vistas);
    return;
  }
  _pend.delete(e.key);
  e.registros.forEach(r=>{ delete r._estadoGuardado; delete r._pendKey; });
  if(e.registros.length===1) _r3AplicarVersion(e.registros[0], res); // R3: versión nueva del servidor
  e.estado = 'ok';
  if(e.g6){ try{ _g6Quitar(e.g6.f,e.g6.c); }catch(err){} } // R4b (G6): confirmado por el servidor: el borrador ya no hace falta
  _pendBarra();
  try{ if(e.op.alConfirmar) await e.op.alConfirmar(res,e); }
  catch(err){ showToast('⚠ Se guardó, pero falló un paso posterior: '+((err&&err.message)||'desconocido'),'error'); }
  renderSolo(e.op.vistas);
}

// Un clic en la marca de error reenvía el MISMO borrador (un solo envío a la vez)
function reintentarGuardado(key){
  const e = _pend.get(key);
  if(!e || e.estado!=='error' || e.enviando) return;
  // SIEMPRE el mismo _opId. Decisión (revisado en Code.gs, recordarOperacion_ / OP_TTL_SEGUNDOS=600):
  // el servidor recuerda SOLO las operaciones EXITOSAS, nunca los errores. Así, si el primer envío sí
  // se guardó (tiempo agotado al confirmar), el reintento recibe el resultado anterior sin escribir
  // otra fila; y si fue rechazado, el mismo _opId no tiene nada recordado y se procesa normal.
  if(e.ultimoError==='VALIDACION' && e.op.reabrir){ _reabrirPorValidacion(e,false); return; }
  _enviarPend(e);
}

// R2: el servidor devolvió VALIDACION. Se quita el borrador de la lista y se reabre el formulario con
// lo que la persona escribió, marcando los campos que el servidor señaló (no se reintenta a ciegas).
function _reabrirPorValidacion(e, auto){
  const op=e.op;
  if(!op.reabrir || e.estado!=='error') return;
  if(auto && document.querySelector('.modal-bg.open')) return; // hay otra ventana abierta: queda la fila para tocarla
  _pend.delete(e.key);
  e.registros.forEach(r=>{ delete r._estadoGuardado; delete r._pendKey; });
  try{ if(op.revertir) op.revertir(e); }catch(err){}
  _pendBarra();
  try{ op.reabrir(e); }catch(err){ showToast('No se pudo reabrir el formulario: '+((err&&err.message)||''),'error'); }
  const campos=e.validacion||{};
  setTimeout(()=>{ if(op.fvClave){ fvLlenar(op.fvClave, op.borrador); fvAplicarServidor(op.fvClave, campos); } },200);
  renderSolo(op.vistas);
}

// Con envíos sin confirmar, avisar antes de cerrar la pestaña
window.addEventListener('beforeunload', ev=>{ if([..._pend.values()].some(e=>!(e.op&&e.op.formulario))){ ev.preventDefault(); ev.returnValue=''; } });

// Botón Guardar: deshabilitado e indicador desde el primer clic; se libera al cerrarse la ventana
function _btnGuardando(btn){
  if(!btn) return ()=>{};
  const txt = btn.textContent;
  btn.disabled = true; btn.textContent = '⏳ Guardando…';
  return ()=>{ btn.disabled=false; btn.textContent=txt; };
}

function saveTicket(){
  // Defensa en profundidad: si el rol activo no tiene permiso de edición, se bloquea
  // el guardado aunque el botón esté oculto y aunque alguien manipule el formulario.
  if(!(PERMS[session.rol]||{}).edit){showToast('Tu rol no tiene permiso para editar tickets.','error');return;}
  // Candado contra doble envío (creación y edición): la captura del formulario y el
  // cierre de la ventana son inmediatos; el envío corre después, en segundo plano.
  if(window._savingTicket){
    showToast('El ticket se está guardando, espera un momento...','');
    return;
  }
  if(!fvTodo('ticket')) return; // R2: reglas del servidor (esquemas)
  const titulo=document.getElementById('et-titulo').value.trim();if(!titulo){alert('El título es obligatorio.');return;}
  const editId=document.getElementById('et-id').value,isEdit=editId!=='';
  // ── Validaciones ANTES de cerrar la ventana (igual que siempre) ──
  let motivo='', motivoReap='';
  if(isEdit){
    motivo=document.getElementById('et-motivo').value.trim();
    if(!motivo){alert('El motivo es obligatorio.');return;}
    const _t0=tickets.find(x=>x.codigo===editId);
    if(!_t0){showToast('No se encontró el ticket a editar.','error');return;}
    if(_t0._estadoGuardado){showToast('Este ticket tiene un guardado pendiente. Espera la confirmación o usa «Reintentar» en su fila.','');return;}
    // Reapertura: un ticket cerrado que vuelve a abierto/en progreso pide el motivo
    if(_t0.estado==='cerrado' && document.getElementById('et-estado').value!=='cerrado'){
      motivoReap=document.getElementById('et-reap-motivo').value.trim();
      if(motivoReap.length<5){
        _etActualizarReapertura();
        _fvMarcar('et-reap-motivo','Indica el motivo de la reapertura (mínimo 5 caracteres).');
        showToast('Falta el motivo de la reapertura.','error');
        document.getElementById('et-reap-motivo').focus();
        return;
      }
      // R4b (G7): reabrir pide escribir el código del ticket
      if(window._g7ReabOk!==editId){
        _g7PedirCodigo({titulo:'Reabrir ticket',texto:'Vas a reabrir el ticket cerrado «'+(_t0.titulo||editId)+'».',codigo:editId,boton:'Reabrir'}).then(ok=>{
          if(ok){ window._g7ReabOk=editId; try{ saveTicket(); }finally{ window._g7ReabOk=null; } }
        });
        return;
      }
    }
  }
  // Si se pidieron piezas, los dos campos son obligatorios — al crear y al editar.
  if(document.getElementById('et-necesita-piezas')?.checked
     && document.getElementById('et-piezas-wrap')?.style.display === 'block'){
    if(!document.getElementById('et-piezas-desc')?.value.trim()){
      alert('Describe las piezas o repuestos necesarios.');return;
    }
    if(!document.getElementById('et-piezas-email')?.value.trim()){
      alert('El correo del encargado de compras es obligatorio.');return;
    }
  }

  window._savingTicket = true;
  const liberarBtn = _btnGuardando(document.getElementById('et-save-btn'));
  try{
    // ── Captura del formulario: la ventana se cierra y el borrador queda en memoria ──
    const q = id=>{ const el=document.getElementById(id); return el?el.value:''; };
    const f = {
      resp:q('et-resp')||'—', tipo:q('et-tipo'), prior:q('et-prior'), estado:q('et-estado'),
      avance:Math.min(100,Math.max(0,parseInt(q('et-avance'))||0)),
      dead:q('et-dead')||'—', proy:q('et-proy').trim()||'—', desc:q('et-desc').trim(),
      fotosJson:JSON.stringify(_etFotosActuales), foto:_etFotosActuales.length?_etFotosActuales[0].url:'—',
      quitar:_etFotosQuitar.slice(),
      extVisible: document.getElementById('et-externo-wrap')?.style.display==='block',
      extEquipo:q('et-ext-equipo').trim(), extCond:q('et-ext-cond').trim(),
      extNombre:q('et-ext-nombre').trim(), extEmail:q('et-ext-email').trim(),
      piezasOn: !!document.getElementById('et-necesita-piezas')?.checked,
      piezasVisible: document.getElementById('et-piezas-wrap')?.style.display==='block',
      pDesc:q('et-piezas-desc').trim(), pMail:q('et-piezas-email').trim(), pUrg:q('et-piezas-urgencia')||'normal',
      pPres:parseFloat(q('et-piezas-presupuesto'))||0,
      devNombre:q('et-dev-nombre').trim(), devCond:q('et-dev-cond').trim(),
      activoId:q('et-activo')
    };
    const _borT=fvBorrador('ticket'), _fotosBor=_etFotosActuales.slice(), _quitarBor=f.quitar.slice();
    _etFotosQuitar=[];

    if(isEdit){
      const t=tickets.find(x=>x.codigo===editId);
      // Valores ANTES del cambio, para el historial
      const ant = {estado:t.estado, avance:t.avance||0, resp:t.resp||'—'};
      const _snapT={...t, historial:Array.isArray(t.historial)?t.historial.slice():t.historial};
      // R3: versión y estado de partida = los de cuando se abrió el formulario (un sondeo pudo traer una versión más nueva)
      const _verAb=_r3VersionAbierta('tickets',editId,t), _baseAb=_r3BaseAbierta('tickets',editId,_snapT); _r3Cerrar('tickets',editId);
      const cambios=[];
      if(t.titulo!==titulo)cambios.push(`Título:"${t.titulo}"→"${titulo}"`);if(t.resp!==f.resp)cambios.push(`Responsable:"${t.resp}"→"${f.resp}"`);
      // Se aplica en memoria ya: la fila muestra el cambio con la marca "Guardando…"
      t.titulo=titulo;t.resp=f.resp;t.tipo=f.tipo;t.prior=f.prior;t.estado=f.estado;t.avance=f.avance;
      t.dead=f.dead;t.proy=f.proy;t.desc=f.desc;t.fotos=f.fotosJson;t.foto=f.foto;
      const det=`Motivo: ${motivo}. ${cambios.length?'Cambios: '+cambios.join('; '):''}`;
      guardarOptimista('tickets', t, {
        accion:'update', nombre:t.codigo, key:'edit-'+t.codigo, vistas:['tickets','kanban','dashboard'], base:_baseAb,
        fvClave:'ticket', borrador:_borT, revertir:()=>{ Object.assign(t,_snapT); },
        reabrir:()=>{ openTicket(t.codigo); _etFotosQuitar=_quitarBor.slice(); _renderGaleriaFotosAdmin(_fotosBor); },
        preparar: async()=>{
          // La lista llega en modo ligero (historial recortado). Guardar así borraría
          // los eventos que no se descargaron: primero se trae el historial completo.
          if(t._histLigero && !(await _completarHistorialTicket(t)))
            return {ok:false, motivo:'No se pudo cargar el historial completo del ticket, así que no se guardó para no perder eventos. Intenta de nuevo en unos segundos.'};
          t.historial = parseHist(t.historial);
          const eventosDetalle = [];
          if(t.estado !== ant.estado) eventosDetalle.push('Estado: '+ant.estado+' → '+t.estado);
          if(t.avance !== ant.avance) eventosDetalle.push('Avance: '+ant.avance+'% → '+t.avance+'%');
          if(t.resp !== ant.resp)     eventosDetalle.push('Responsable: '+ant.resp+' → '+t.resp);
          const colorEvento = t.estado==='cerrado'?'green':t.estado==='progreso'?'blue':'amber';
          t.historial.push({
            tipo: t.estado==='cerrado'?'✅ Ticket cerrado':t.estado==='progreso'?'🔧 En progreso':'📝 Actualización',
            desc: det+(eventosDetalle.length?' | '+eventosDetalle.join(' · '):''),
            fecha:ts(),usuario:session.nombre,color:colorEvento
          });
          // ── Reapertura de un ticket cerrado: evento propio con el motivo ──
          if(motivoReap){
            t.historial.push({
              tipo:'Reapertura', desc:'Reabierto por '+session.nombre+': '+motivoReap,
              motivo:motivoReap, estadoAnterior:ant.estado, estadoNuevo:t.estado,
              fecha:ts(), usuario:session.nombre, color:'amber'
            });
          }
          // ── Recepción de un equipo que no está en el inventario ──
          if(!t.activoId && f.extVisible && (f.extEquipo || f.extNombre)){
            t.historial.push({
              tipo: 'Recepción de equipo externo',
              desc: `Equipo recibido en IT que no pertenece al inventario: ${f.extEquipo||'sin descripción'}.`
                    + (f.extCond   ? ` Condición al recibirlo: ${f.extCond}.` : '')
                    + (f.extNombre ? ` Entregado por: ${f.extNombre}.` : '')
                    + (f.extEmail  ? ` Correo: ${f.extEmail}.` : ''),
              equipoExterno: true, equipoDesc: f.extEquipo, condicion: f.extCond,
              entregadoPorNombre: f.extNombre, emailResp: f.extEmail, tecnico: session.nombre,
              fecha: ts(), usuario: session.nombre, color: 'amber'
            });
          }
          // ── Solicitud de piezas: va de ÚLTIMA a propósito (el backend mira el último evento) ──
          if(f.piezasOn){
            t.historial.push({
              tipo: 'Solicitud de Compra',
              desc: `Piezas: ${f.pDesc}. Urgencia: ${f.pUrg}. Presupuesto: $${f.pPres||'TBD'}. Solicita: ${session.nombre}. Email: ${f.pMail}.`,
              fecha: ts(), usuario: session.nombre, tec: session.nombre,
              piezas: f.pDesc, urgencia: f.pUrg, presupuesto: f.pPres, emailCompras: f.pMail,
              estado: 'pendiente', color: 'red'
            });
          }
          return {ok:true};
        },
        payload: ()=>({..._limpiarReg(t), _fotosQuitar:f.quitar, _version:_verAb}),
        alConfirmar: async(res)=>{
          audit('EDITAR','Ticket',t.codigo,det);
          if(res && res._cola) showToast('⚠ Sin conexión: los cambios de '+t.codigo+' quedaron en cola y se enviarán solos.','error');
          else showToast('✅ Cambios guardados en '+t.codigo,'success');
          // Si el ticket de mantenimiento se cerró, el equipo vuelve a estar disponible.
          const dev = await _devolverEquipoAlCerrarTicket(t, ant.estado, {nombre:f.devNombre, cond:f.devCond});
          if(dev && dev.devuelto){ showToast('🔧 El equipo '+dev.codigo+' salió de mantenimiento y quedó registrada su devolución.','success'); renderSolo(['activos','dashboard']); }
          else if(dev && dev.sigue) showToast('ℹ El equipo sigue en mantenimiento: tiene otro ticket de mantenimiento abierto ('+dev.otro+').','');
          else if(dev && dev.error) showToast('⚠ El ticket se cerró, pero no se pudo devolver el equipo de mantenimiento. Edite el equipo y cámbiele el estado.','error');
        }
      });
    }else{
      // ── CREACIÓN DE TICKET ────────────────────────────────────────
      // Se agrega a la lista con un código provisional y la marca "Guardando…";
      // el servidor asigna el consecutivo real (LockService). apiPostAsync (POST +
      // consulta del resultado por GET) permite SABER si se creó y con qué código.
      // El _opId evita que un envío repetido cree un segundo ticket.
      const _tsuffix = Date.now().toString(36).toUpperCase().slice(-4)
                     + Math.random().toString(36).toUpperCase().slice(2,4);
      const code = 'TKT-P' + _tsuffix; // código provisional — el servidor asigna el real
      const aId = f.activoId;
      const aNom=aId?(activos.find(a=>a.codigo===aId)||{nombre:'—'}).nombre:'—';
      const t={id:code,codigo:code,titulo,activoId:aId||'',activoNombre:aNom,resp:f.resp,tipo:f.tipo,prior:f.prior,estado:f.estado,avance:f.avance,dead:f.dead,proy:f.proy,desc:f.desc,fotos:f.fotosJson,foto:f.foto,historial:[{tipo:'Creación',desc:'Creado por '+session.nombre,fecha:ts(),usuario:session.nombre,color:'green'}],fechaCreacion:ts()};
      const codigosAntes = new Set(tickets.map(x=>x.codigo));
      tickets.push(t);
      guardarOptimista('tickets', t, {
        accion:'insert', nombre:'el ticket', key:code, vistas:['tickets','kanban','dashboard'],
        fvClave:'ticket', borrador:_borT,
        reabrir:()=>{ tickets=tickets.filter(x=>x!==t); openTicket(null); _etFotosQuitar=_quitarBor.slice(); _renderGaleriaFotosAdmin(_fotosBor); },
        payload: ()=>_limpiarReg(t),
        alTimeout: async()=>{
          // No se pudo confirmar. NO se reintenta a ciegas (eso duplicaba filas): se recarga
          // la lista y se BUSCA el ticket entre los códigos que no existían antes.
          showToast('⏱ El servidor tardó en confirmar. Verificando si el ticket se creó...','error');
          let hallado = await _buscarTicketCreado(codigosAntes, t);
          if(!hallado){ await new Promise(r=>setTimeout(r,5000)); hallado = await _buscarTicketCreado(codigosAntes, t); }
          if(hallado) tickets = tickets.filter(x=>x.codigo!==hallado.codigo);
          _reinyectarPendientes('tickets');
          return hallado ? {ok:true, codigo:hallado.codigo} : null;
        },
        alConfirmar: async(res)=>{
          // Adoptar el código REAL asignado por el servidor
          const codigoReal = (res && res.codigo) ? res.codigo : code;
          // R3: si un sondeo incremental ya trajo el ticket con su código real, se quita la copia duplicada
          tickets = tickets.filter(x=>x===t || x.codigo!==codigoReal);
          t.codigo = codigoReal; t.id = codigoReal;
          if(res && res.duplicadoEvitado) showToast('ℹ Este ticket ya se había registrado como '+codigoReal+'. No se creó un duplicado.','');
          else showToast('✅ Ticket '+codigoReal+' creado correctamente','success');
          renderSolo(['tickets','kanban','dashboard']);

          // Vincular el activo DESPUÉS de conocer el código real, para que su
          // hoja de vida no quede apuntando a un código provisional inexistente.
          if(aId){
            const act=activos.find(a=>a.codigo===aId);
            if(act){
              act.historial=act.historial||[];
              act.historial.push({tipo:'Ticket vinculado',desc:codigoReal+': '+titulo,fecha:ts(),usuario:session.nombre,color:'blue'});
              if(t.tipo==='mantenimiento'){
                act.estado='mantenimiento';
                // El equipo entra a custodia de IT: se registra la entrada para que haya
                // constancia de quién lo entregó y la devolución sepa a quién avisar.
                act.historial.push({
                  tipo:      'Entrada a Mantenimiento',
                  desc:      `Equipo ingresado a IT por el ticket ${codigoReal}: ${titulo}.`
                             + (f.extNombre ? ` Entregado por: ${f.extNombre}.` : '')
                             + ' Equipo estará en el Departamento de Tecnología hasta ser devuelto.',
                  tecnico:   (t.resp && t.resp!=='—') ? t.resp : session.nombre,
                  emailResp: f.extEmail || act.asignadoEmail || '',
                  entregadoPorNombre: f.extNombre,
                  asignadoA: act.asignado||'—',
                  ticket:    codigoReal,
                  fecha:     ts(), usuario: session.nombre, color: 'amber'
                });
              }
              await _r3Update('activos',act,['estado']);
              renderSolo(['activos','dashboard']);
            }
          }

          // Constancia de recepción y pedido de piezas: se mandan como ACTUALIZACIÓN
          // posterior al alta a propósito (el backend solo revisa el último evento al
          // ACTUALIZAR, no al insertar, así que un pedido en el alta nunca mandaría el correo).
          const evTicket = [];
          if(!aId && f.extVisible && (f.extEquipo || f.extNombre)){
            evTicket.push({
              tipo: 'Recepción de equipo externo',
              desc: `Equipo recibido en IT que no pertenece al inventario: ${f.extEquipo||'sin descripción'}.`
                    + (f.extCond   ? ` Condición al recibirlo: ${f.extCond}.` : '')
                    + (f.extNombre ? ` Entregado por: ${f.extNombre}.` : '')
                    + (f.extEmail  ? ` Correo: ${f.extEmail}.` : ''),
              equipoExterno: true, equipoDesc: f.extEquipo, condicion: f.extCond,
              entregadoPorNombre: f.extNombre, emailResp: f.extEmail, tecnico: session.nombre,
              fecha: ts(), usuario: session.nombre, color: 'amber'
            });
          }
          if(f.piezasOn && f.piezasVisible){
            evTicket.push({
              tipo: 'Solicitud de Compra',
              desc: `Piezas: ${f.pDesc}. Urgencia: ${f.pUrg}. Presupuesto: $${f.pPres||'TBD'}. Solicita: ${session.nombre}. Email: ${f.pMail}.`,
              fecha: ts(), usuario: session.nombre, tec: session.nombre,
              piezas: f.pDesc, urgencia: f.pUrg, presupuesto: f.pPres, emailCompras: f.pMail,
              estado: 'pendiente', color: 'red'
            });
          }
          if(evTicket.length){
            t.historial = (t.historial||[]).concat(evTicket);
            await _r3Update('tickets',_limpiarReg(t),[]);
          }
          audit('CREAR','Ticket',codigoReal,'Creado: '+titulo);
        }
      });
    }
    closeModals();
  }catch(err){
    liberarBtn();
    showToast('⚠ Error al guardar: '+(err&&err.message?err.message:'desconocido'),'error');
  }finally{
    window._savingTicket = false;
  }
  // La ventana ya está cerrada: se libera el botón para la próxima vez que se abra
  setTimeout(liberarBtn, 300);
}

// Recarga la lista de tickets desde el servidor. Se usa cuando una
// operación no pudo confirmarse, para que el usuario vea el estado real
// en vez de tener que adivinar si guardó o no.
// Busca en la lista recién descargada un ticket que NO existía antes de guardar
// y que coincide con el que se acaba de enviar (mismo título y responsable).
async function _buscarTicketCreado(codigosAntes, t){
  await recargarTickets(false); // sin reinyectar: el borrador provisional no debe contarse como "hallado"
  return tickets.find(x=>x && x.codigo && !codigosAntes.has(x.codigo)
                          && x.titulo===t.titulo && (x.resp||'—')===(t.resp||'—')) || null;
}
async function recargarTickets(conservarPend=true){
  try{
    const raw = await apiGet('tickets');
    if(Array.isArray(raw) && !raw._failed){
      tickets = raw.map(r=>({...r, id:r.codigo, avance:parseInt(r.avance)||0, historial:parseHist(r.historial)}));
      _r3Anotar('tickets',raw);
      if(conservarPend) _reinyectarPendientes('tickets');
      renderAll();
    }
  }catch(e){ /* si falla, el sondeo periódico lo corregirá */ }
}

// Código real que el servidor asignó a un registro recién creado: el que no estaba antes.
function _codigoNuevo(antes, lista, nombre){
  const n = (lista||[]).filter(x=>x && x.codigo && !antes.has(x.codigo));
  return (n.find(x=>x.nombre===nombre) || n[n.length-1] || {}).codigo || '';
}
// Escapa texto para usarlo dentro de un atributo HTML (title="...", etc.).
function escAttr(v){
  return String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function openDelete(type,id){
  pendingDelete={type,id};const obj=type==='activo'?activos.find(a=>a.codigo===id):type==='mobiliario'?mobiliario.find(m=>m.codigo===id):tickets.find(t=>t.codigo===id);
  document.getElementById('del-code').textContent=obj?obj.codigo:'';document.getElementById('del-motivo').value='';
  document.getElementById('mod-delete').classList.add('open');
}

// R4b (G7): eliminar = escribir el código + «Deshacer» 10 s. El cambio se ve al instante en la lista; el envío al servidor
// se hace a los 10 s (o de inmediato si se cierra/recarga la página: fetch con keepalive). Si el envío falla, el registro vuelve a la lista.
// o: {reg, hoja, titulo, texto, evento?, payload?(reg), render(), alSalir?(), alOk?()}
async function _g7Eliminar(o){
  const reg=o.reg; if(!reg) return false;
  const ok=await _g7PedirCodigo({titulo:o.titulo||'Eliminar registro',texto:o.texto||'',codigo:reg.codigo,nombre:reg.nombre,boton:'Eliminar'});
  if(!ok) return false;
  const copia=(r)=>{ const c={...r}; ['historial','instalaciones'].forEach(k=>{ if(Array.isArray(c[k])) c[k]=c[k].slice(); }); return c; };
  const base=copia(reg), estPrev=reg.estado, histPrev=reg.historial;
  reg.estado='eliminado';
  if(o.evento) reg.historial=[...parseHist(reg.historial),o.evento];
  reg._estadoGuardado='g7'; // la lectura incremental no lo pisa mientras espera
  const cuerpo=()=>{ const p=o.payload?o.payload(reg):reg; return p; };
  closeModals(); o.render(); if(o.alSalir) o.alSalir();
  _g7Diferir({
    rotulo:'Eliminado '+(reg.codigo||reg.nombre||'registro'),
    revertir:()=>{ reg.estado=estPrev; reg.historial=histPrev; delete reg._estadoGuardado; o.render(); },
    enviar:async()=>{ delete reg._estadoGuardado; await _guardarConfirmado(o.hoja,'update',cuerpo(),{base,keepalive:true}); },
    keepalive:()=>{ const p={...cuerpo()}; delete p._pendKey; delete p._estadoGuardado; apiPostAsync(o.hoja,'update',p,0,{keepalive:true}); },
    alOk:()=>{ if(o.alOk) o.alOk(); }
  });
  return true;
}
async function confirmDelete(){
  const motivo=document.getElementById('del-motivo').value.trim();if(!motivo){alert('El motivo es obligatorio.');return;}
  const{type,id}=pendingDelete;
  const evento=()=>({tipo:'Eliminación lógica',desc:`Eliminado por ${session.nombre}. Motivo: ${motivo}`,fecha:ts(),usuario:session.nombre,color:'red'});
  if(type==='activo'){
    const a=activos.find(x=>x.codigo===id);if(!a)return;
    await _g7Eliminar({reg:a,hoja:'activos',titulo:'Eliminar activo',texto:'«'+(a.nombre||a.codigo)+'». Podrás deshacerlo durante 10 segundos.',evento:evento(),
      render:()=>renderAll(),alSalir:()=>go('activos',document.getElementById('nav-activos')),
      alOk:()=>{ audit('ELIMINAR','Activo',a.codigo,`Por ${session.nombre}. Motivo: ${motivo}`); showToast('Activo eliminado','success'); }});
  }else if(type==='mobiliario'){
    const m=mobiliario.find(x=>x.codigo===id);if(!m)return;
    await _g7Eliminar({reg:m,hoja:'mobiliario',titulo:'Eliminar mobiliario',texto:'«'+(m.nombre||m.codigo)+'». Podrás deshacerlo durante 10 segundos.',evento:evento(),
      render:()=>{ renderMobiliario(); renderDash(); },alSalir:()=>go('mobiliario',document.getElementById('nav-mobiliario')),
      alOk:()=>{ audit('ELIMINAR','Mobiliario',m.codigo,`Por ${session.nombre}. Motivo: ${motivo} — ${m.nombre}`); showToast('Elemento eliminado','success'); }});
  }else{
    const t=tickets.find(x=>x.codigo===id);if(!t)return;
    await _g7Eliminar({reg:t,hoja:'tickets',titulo:'Eliminar ticket',texto:'«'+(t.titulo||t.codigo)+'». Podrás deshacerlo durante 10 segundos.',evento:evento(),
      render:()=>renderAll(),
      alOk:()=>{ audit('ELIMINAR','Ticket',t.codigo,`Por ${session.nombre}. Motivo: ${motivo}`); showToast('Ticket eliminado','success'); }});
  }
}

function openMant(){
  // Poblar select de técnicos con usuarios activos que sean admin o tecnico
  const tecSel = document.getElementById('mm-tec');
  const tecnicos = responsablesLista.filter(u=>(u.estado==='activo'||!u.estado||u.estado!=='inactivo') && ['admin','tecnico'].includes(u.rol));
  tecSel.innerHTML = '<option value="">— Selecciona técnico —</option>' +
    tecnicos.map(u=>`<option value="${_escHtml(u.nombre)}">${_escHtml(u.nombre)} (${u.rol==='admin'?'Admin':'Técnico'})</option>`).join('');
  // Pre-seleccionar al usuario actual si es técnico o admin
  if(['admin','tecnico'].includes(session.rol)){
    tecSel.value = session.nombre;
    if(!tecSel.value){ // si el nombre no está en la lista, agregar como opción extra
      tecSel.innerHTML += `<option value="${_escHtml(session.nombre)}" selected>${_escHtml(session.nombre)} (sesión actual)</option>`;
      tecSel.value = session.nombre;
    }
  }
  // Establecer la fecha de hoy por defecto
  const hoyInput = document.getElementById('mm-fecha');
  if(hoyInput && !hoyInput.value){
    const hoy = new Date();
    hoyInput.value = hoy.toISOString().split('T')[0];
  }
  // ── AUTO-FILL email del asignado + responsable del espacio ─────────
  const emailField = document.getElementById('mm-email-resp');
  const infoEl     = document.getElementById('mm-email-resp-info');
  if(emailField && activoActual) {
    const emailAsig    = activoActual.asignadoEmail    || '';
    const emailEspacio = activoActual.responsableEspacioEmail || '';
    const espArr = Array.isArray(espacios) ? espacios : [];
    const espObj = espArr.find(e=>e.nombre===(activoActual.ubicacion||''));
    const emailEspCalc = emailEspacio || (espObj?.responsableEmail||'');
    const msgs = [];
    if(activoActual.asignado && activoActual.asignado!=='—')
      msgs.push('Asignado: '+activoActual.asignado+(emailAsig?' ('+emailAsig+')':' ⚠ sin correo'));
    if(emailEspCalc && emailEspCalc!==emailAsig)
      msgs.push('Resp. espacio: '+(espObj?.responsableNombre||activoActual.ubicacion||'')+'('+emailEspCalc+')');
    if(infoEl){
      infoEl.textContent = msgs.length ? '📧 '+msgs.join(' | ') : '';
      infoEl.style.display = msgs.length ? 'block' : 'none';
    }
    emailField.value = emailAsig || emailEspCalc || '';
  }
  document.getElementById('mod-mant').classList.add('open');
  // Resetear fotos del evento — son propias de CADA registro, no se
  // arrastran del anterior
  _mmFotosActuales = [];
  _renderGaleriaFotosMant();
}
async function toggleSolicitudPiezas(checked){
  document.getElementById('mm-piezas-form').style.display = checked ? 'block' : 'none';
}

async function saveMant(){
  if(!activoActual) return;
  if(!fvTodo('mant')) return; // R2
  const desc = document.getElementById('mm-desc').value.trim();
  if(!desc){ showToast('La descripción es obligatoria','error'); return; }

  const emailRespManual = document.getElementById('mm-email-resp')?.value.trim() || '';
  const emailResp = emailRespManual || activoActual?.asignadoEmail || activoActual?.responsableEspacioEmail || '';
  const e = {
    tipo:     document.getElementById('mm-tipo').value,
    desc,
    fecha:    document.getElementById('mm-fecha').value || ts(),
    tec:      document.getElementById('mm-tec').value.trim() || session.nombre,
    costo:    parseFloat(document.getElementById('mm-costo').value) || 0,
    usuario:  session.nombre,
    emailResp,
    fotos:    _mmFotosActuales.length ? _mmFotosActuales : undefined,
    color:    'amber'
  };

  // ── SOLICITUD DE COMPRA DE PIEZAS ────────────────────────────
  const necesitaPiezas = document.getElementById('mm-necesita-piezas')?.checked;
  if(necesitaPiezas){
    const piezasDesc    = document.getElementById('mm-piezas-desc')?.value.trim();
    const emailCompras  = document.getElementById('mm-piezas-email')?.value.trim();
    const urgencia      = document.getElementById('mm-piezas-urgencia')?.value || 'normal';
    const presupuesto   = parseFloat(document.getElementById('mm-piezas-presupuesto')?.value) || 0;

    if(!piezasDesc){ showToast('Describe las piezas necesarias','error'); return; }
    if(!emailCompras){ showToast('El correo del encargado de compras es obligatorio','error'); return; }

    // Registro de la solicitud en el historial del activo
    const solicitud = {
      tipo:        'Solicitud de Compra',
      desc:        `Piezas solicitadas: ${piezasDesc}. Urgencia: ${urgencia}. Presupuesto estimado: $${presupuesto||'Por definir'}. Solicita: ${session.nombre}. Correo enviado a: ${emailCompras}.`,
      fecha:       ts(),
      usuario:     session.nombre,
      tec:         session.nombre,
      piezas:      piezasDesc,
      urgencia,
      presupuesto,
      emailCompras,
      estado:      'pendiente',
      color:       'red'
    };

    e.solicitudPiezas = solicitud; // Adjuntar la solicitud al evento de mantenimiento
    activoActual.historial = activoActual.historial || [];
    activoActual.historial.push(e);
    activoActual.historial.push(solicitud); // También como evento independiente

  } else {
    activoActual.historial = activoActual.historial || [];
    activoActual.historial.push(e);
  }

  await _r3Update('activos',activoActual,['estado']);
  audit('CREAR','Mantenimiento',activoActual.codigo,`${e.tipo}: ${e.desc} | Técnico: ${e.tec}`);

  // Resetear campos del modal
  ['mm-desc','mm-costo','mm-email-resp','mm-piezas-desc','mm-piezas-email','mm-piezas-presupuesto'].forEach(id=>{
    const el = document.getElementById(id); if(el) el.value='';
  });
  // Resetear fecha y técnico
  const mmFecha = document.getElementById('mm-fecha'); if(mmFecha) mmFecha.value='';
  const mmTec = document.getElementById('mm-tec'); if(mmTec) mmTec.value='';
  const chk = document.getElementById('mm-necesita-piezas');
  if(chk){ chk.checked=false; toggleSolicitudPiezas(false); }
  _mmFotosActuales = [];
  _renderGaleriaFotosMant();

  closeModals();
  showDetalle(activoActual.codigo);
  showToast('✅ Mantenimiento registrado' + (necesitaPiezas?' — Solicitud de compra enviada':''),'success');
}

function closeModals(){document.querySelectorAll('.modal-bg').forEach(m=>m.classList.remove('open'));try{Object.keys(_FV).forEach(fvLimpiar);}catch(e){}}



// ════════════════════════════════════════════════════════════════════
// VALIDACIONES DE FORMULARIO
// ════════════════════════════════════════════════════════════════════



// ── SEGURIDAD: Sanitizar texto antes de insertar en HTML ─────────

// ── SEGURIDAD: Timeout de sesión por inactividad (30 minutos) ────
let _inactivityTimer = null;
const _INACTIVITY_LIMIT = 30 * 60 * 1000; // 30 minutos

function resetInactivityTimer(){
  if(!session) return;
  clearTimeout(_inactivityTimer);
  _inactivityTimer = setTimeout(()=>{
    if(session){
      showToast('Sesión cerrada por inactividad (30 min)','');
      setTimeout(()=>{ doLogout(); }, 2000);
    }
  }, _INACTIVITY_LIMIT);
}

// Resetear timer en cualquier interacción del usuario
['click','keypress','mousemove','touchstart'].forEach(evt=>{
  document.addEventListener(evt, resetInactivityTimer, {passive:true});
});

// ── CONTROL DE SESIÓN ÚNICA ─────────────────────────────────────────
// Cada 2 minutos verifica que el token de sesión en Sheets siga siendo
// el mismo que el de esta pestaña. Si alguien inició sesión en otro lugar
// el token cambiará y esta sesión se cierra automáticamente.
let _sessionCheckInterval = null;
let _sesionCheckPendiente = false, _chequearSesionFn = null, _visSesionListener = false;
function iniciarControlSesionUnica(){
  clearInterval(_sessionCheckInterval);

  // Verificar cada 2 minutos contra el servidor (CacheService). Esto
  // detecta tanto sesión reemplazada en otro dispositivo como expiración
  // por inactividad, y de paso refresca el TTL deslizante de 30 min.
  // Antes era cada 30s, pero cada verificación es un doPost+doGet que
  // compite por la cuota de ejecuciones concurrentes de Apps Script,
  // afectando el login de otros usuarios.
  // B6: con la pestaña oculta no se consulta al servidor; se verifica al volver a verla.
  const _chequearSesion = async()=>{
    if(!session || !session.token) return;
    if(document.hidden){ _sesionCheckPendiente = true; return; }
    _sesionCheckPendiente = false;
    try{
      const r = await apiPostAsync(null,'session_check',{_sessionToken:session.token});
      if(r && r.ok){
        // v10.1: el servidor subió la versión de los términos con la sesión abierta
        if(r.terminosPendiente===true) _mostrarTerminos(r.terminosVersion,()=>{ loadFromSheets().then(()=>{ try{renderAll();}catch(e){} }); });
        return; // sesión sigue válida, nada más que hacer
      }
      // ── NO cerrar sesión por una simple falla de red o timeout ──────
      // Antes, cualquier resultado que no fuera "ok:true" se trataba como
      // sesión inválida — incluyendo cuando el servidor simplemente no
      // respondió a tiempo (mismo tipo de demora ocasional de Apps
      // Script ya visto en login/carga de datos). Eso expulsaba a
      // personas que seguían trabajando activamente, sin ninguna sesión
      // duplicada ni inactividad real de por medio. Solo se cierra la
      // sesión cuando el servidor CONFIRMA explícitamente que ya no es
      // válida (SESSION_INVALID) — cualquier otro caso (timeout, error
      // de red, respuesta inesperada) se ignora y se reintenta en el
      // siguiente ciclo, 30 segundos después.
      if(!(r && r.error === 'SESSION_INVALID')){
        console.warn('[SAGAE] session_check sin confirmación del servidor (posible timeout) — se reintentará, no se cierra la sesión.');
        return;
      }
      clearInterval(_sessionCheckInterval);
      clearTimeout(_inactivityTimer);
      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:99999;display:flex;align-items:center;justify-content:center;';
      overlay.innerHTML = '<div style="background:#fff;border-radius:12px;padding:32px 40px;text-align:center;max-width:380px">' +
        '<div style="font-size:48px;margin-bottom:12px">⛔</div>' +
        '<div style="font-size:18px;font-weight:700;color:#1B3A6B;margin-bottom:8px">Sesión cerrada</div>' +
        '<div style="font-size:14px;color:#444;margin-bottom:20px">Tu usuario inició sesión en otro dispositivo, o la sesión expiró por inactividad. Por seguridad fue cerrada.</div>' +
        '<div style="font-size:12px;color:#888">Redirigiendo al login...</div></div>';
      document.body.appendChild(overlay);
      setTimeout(()=>{ overlay.remove(); doLogout(); }, 3000);
    }catch(e){
      // Error de red — no hacer nada, esperar siguiente ciclo
    }
  };
  _chequearSesionFn = _chequearSesion;
  _sessionCheckInterval = setInterval(_chequearSesion, 120 * 1000);
  if(!_visSesionListener){
    _visSesionListener = true;
    document.addEventListener('visibilitychange', ()=>{
      if(!document.hidden && _sesionCheckPendiente && _chequearSesionFn && session && session.token) _chequearSesionFn();
    });
  }
}

function validateDateField(input){
  if(!input.value) return true;
  const val = input.value; // formato YYYY-MM-DD del browser
  const parts = val.split('-');
  if(parts.length !== 3) return false;
  const anio = parseInt(parts[0]);
  const mes  = parseInt(parts[1]);
  const dia  = parseInt(parts[2]);
  const ANIO_MIN = 1990;
  const ANIO_MAX = 2046;
  const ANIO_ACTUAL = new Date().getFullYear();
  let isValid = true;
  let msg = '';

  // Validar año — entre 1990 y año actual + 20
  if(isNaN(anio) || String(parts[0]).length !== 4){
    isValid = false;
    msg = `⚠ El año debe tener exactamente 4 dígitos. Ingresaste: ${parts[0]}`;
  }
  else if(anio < ANIO_MIN){
    isValid = false;
    msg = `⚠ El año no puede ser anterior a ${ANIO_MIN}. Ingresaste: ${anio}`;
  }
  else if(anio > ANIO_MAX){
    isValid = false;
    msg = `⚠ El año no puede ser mayor a ${ANIO_MAX} (${ANIO_ACTUAL} + 20 años). Ingresaste: ${anio}`;
  }
  // Validar mes
  else if(mes < 1 || mes > 12){
    isValid = false;
    msg = '⚠ El mes debe estar entre 01 y 12';
  }
  // Validar día
  else if(dia < 1 || dia > 31){
    isValid = false;
    msg = '⚠ El día debe estar entre 01 y 31';
  }

  const errId = 'err-' + input.id;
  const errEl = document.getElementById(errId);
  if(errEl){
    errEl.textContent = msg;
    errEl.classList.toggle('show', !isValid);
  }
  input.classList.toggle('error', !isValid);
  input.classList.toggle('valid', isValid);

  // Limpiar el campo automáticamente si el año es inválido
  if(!isValid){
    setTimeout(()=>{
      input.value = '';
      input.classList.remove('valid');
      input.classList.add('error');
    }, 800);
  }
  return isValid;
}

function validateField(input, tipo, hint){
  const errId = 'err-' + input.id;
  const errEl = document.getElementById(errId);
  let isValid = true;
  let msg = '';
  const val = input.value.trim();

  if(tipo === 'text'){
    // Campo texto — no puede estar vacío si es requerido
    isValid = val.length >= 2;
    msg = val.length === 0 ? '⚠ Este campo es obligatorio' : '⚠ Mínimo 2 caracteres. ' + hint;
  }
  else if(tipo === 'number'){
    // Solo números — no texto
    const n = parseFloat(val);
    isValid = val === '' || (!isNaN(n) && n >= 0);
    msg = '⚠ Solo se permiten números. ' + hint;
  }
  else if(tipo === 'integer'){
    // Número entero en rango
    const n = parseInt(val);
    isValid = val === '' || (!isNaN(n) && n >= 1 && n <= 30 && String(n) === String(Math.round(n)));
    msg = '⚠ ' + hint;
  }
  else if(tipo === 'email'){
    isValid = val === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val);
    msg = '⚠ Ingresa un correo válido. Ej: nombre@dominio.com';
  }
  else if(tipo === 'phone'){
    isValid = val === '' || /^[0-9\-\+\s\(\)]{7,15}$/.test(val);
    msg = '⚠ Solo números, guiones y paréntesis. Ej: 6000-0000';
  }
  else if(tipo === 'serial'){
    isValid = true; // No obligatorio pero uppercase
  }

  if(errEl){
    errEl.textContent = msg;
    errEl.classList.toggle('show', !isValid && val !== '');
  }
  input.classList.toggle('error', !isValid && val !== '');
  input.classList.toggle('valid', isValid && val !== '');
  return isValid;
}

function validateFechas(){
  const compra = document.getElementById('ea-compra')?.value;
  const garantia = document.getElementById('ea-garantia')?.value;
  const errG = document.getElementById('err-ea-garantia');
  const inpG = document.getElementById('ea-garantia');
  if(compra && garantia && garantia <= compra){
    if(errG){ errG.textContent='⚠ La fecha de garantía debe ser posterior a la fecha de compra'; errG.classList.add('show'); }
    if(inpG){ inpG.classList.add('error'); inpG.classList.remove('valid'); }
    return false;
  } else {
    if(errG) errG.classList.remove('show');
    if(inpG){ inpG.classList.remove('error'); if(garantia) inpG.classList.add('valid'); }
    return true;
  }
}

// ── RELABELING DINÁMICO DEL FORMULARIO SEGÚN TIPO DE ACTIVO ──────
// Cuando el tipo es "Licencia de Software" (value interno "Software",
// se conserva por compatibilidad con datos ya guardados), el formulario
// reutiliza los mismos campos de siempre pero con etiquetas propias de
// una licencia, en vez de agregar columnas nuevas a la hoja de cálculo.
function onChangeTipoActivo(tipo){
  const esLicencia = tipo === 'Software';
  const set = (id, texto) => { const el = document.getElementById(id); if(el) el.textContent = texto; };
  const placeholder = (id, texto) => { const el = document.getElementById(id); if(el) el.placeholder = texto; };

  if(esLicencia){
    set('lbl-ea-marca', 'Proveedor');
    placeholder('ea-marca', 'Microsoft, Adobe, Google...');
    set('lbl-ea-modelo', 'Plan / Versión');
    placeholder('ea-modelo', 'Microsoft 365 Business Standard...');
    set('lbl-ea-serial', 'Clave / N° de licencia o suscripción');
    placeholder('ea-serial', 'Clave de producto o ID de suscripción');
    document.getElementById('hint-ea-serial').textContent = '💡 Número de licencia, clave de producto o ID de la suscripción.';
    set('lbl-ea-compra', 'Inicio de vigencia');
    set('lbl-ea-garantia', 'Vence / debe renovarse');
    const hg = document.getElementById('hint-ea-garantia'); if(hg) hg.style.display = '';
    set('lbl-ea-valor', 'Costo anual ($)');
    document.getElementById('hint-ea-valor').textContent = '💡 Costo de la renovación anual (o del período de la licencia)';
    const rowVida = document.getElementById('row-ea-vida'); if(rowVida) rowVida.style.display = 'none';
  } else {
    set('lbl-ea-marca', 'Marca');
    placeholder('ea-marca', 'Dell, HP...');
    set('lbl-ea-modelo', 'Modelo');
    placeholder('ea-modelo', 'Inspiron 15...');
    set('lbl-ea-serial', 'Número de serie');
    placeholder('ea-serial', 'SN-XXXX');
    document.getElementById('hint-ea-serial').textContent = '💡 Se convierte a mayúsculas automáticamente. Búscalo en la etiqueta del equipo.';
    set('lbl-ea-compra', 'Fecha de compra');
    set('lbl-ea-garantia', 'Garantía hasta');
    const hg = document.getElementById('hint-ea-garantia'); if(hg) hg.style.display = 'none';
    set('lbl-ea-valor', 'Valor ($)');
    document.getElementById('hint-ea-valor').textContent = '💡 Precio de compra en dólares';
    const rowVida = document.getElementById('row-ea-vida'); if(rowVida) rowVida.style.display = '';
  }
}

function populateSuggestions(){
  // Llenar datalists dinámicamente desde los datos del sistema
  if(!activos || !activos.length) return;
  // Departamentos únicos
  const deptos=[...new Set([
    ...activos.map(a=>a.depto).filter(Boolean),
    ...usuarios.map(u=>u.depto).filter(Boolean)
  ])].sort();
  const dlDeptos=document.getElementById('dl-deptos');
  if(dlDeptos){
    // Agregar solo los que no estén ya en la lista fija
    const existing=new Set([...dlDeptos.options].map(o=>o.value));
    const nuevos=deptos.filter(d=>!existing.has(d));
    dlDeptos.innerHTML += nuevos.map(d=>`<option value="${_escHtml(d)}">`).join('');
  }
  // Ubicaciones únicas
  const ubics=[...new Set(activos.map(a=>a.ubicacion).filter(Boolean))].sort();
  const dlUbics=document.getElementById('dl-ubicaciones');
  if(dlUbics){
    const existingU=new Set([...dlUbics.options].map(o=>o.value));
    const nuevosU=ubics.filter(u=>!existingU.has(u));
    dlUbics.innerHTML += nuevosU.map(u=>`<option value="${_escHtml(u)}">`).join('');
  }
  // Personas asignadas únicas (activos + usuarios)
  const asignados=[...new Set([
    ...activos.map(a=>a.asignado).filter(Boolean),
    ...usuarios.filter(u=>u.estado==='activo').map(u=>u.nombre).filter(Boolean)
  ])].sort();
  const dlAsig=document.getElementById('dl-asignados');
  if(dlAsig) dlAsig.innerHTML=asignados.map(a=>`<option value="${_escHtml(a)}">`).join('');
}

// ── AUTO-FILL EMAIL al escribir nombre del asignado ────────────────
function autoFillEmailAsignado(nombre){
  if(!nombre || nombre.length < 2) return;
  const emailField = document.getElementById('ea-asignado-email');
  const cargoField = document.getElementById('ea-asignado-cargo');
  if(!emailField) return;
  // Si ya tiene email escrito no sobreescribir
  if(emailField.value && emailField.value.includes('@')) return;
  // Buscar en usuarios del sistema por nombre
  const usuMatch = usuarios.find(u =>
    u.nombre && u.nombre.toLowerCase() === nombre.toLowerCase()
  );
  if(usuMatch && usuMatch.email) {
    emailField.value = usuMatch.email;
    if(cargoField && !cargoField.value && usuMatch.cargo) {
      cargoField.value = usuMatch.cargo;
    }
    // Pequeña animación visual para indicar auto-fill
    emailField.style.background = '#EFF6FF';
    setTimeout(()=>{ emailField.style.background=''; }, 1200);
  }
}


// ── DEADLINE — color y formato según proximidad ──────────────────
function deadStyle(dead){
  if(!dead || dead==='—') return {color:'var(--text3)', icon:'', label:dead||'—'};
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const fecha = new Date(dead); fecha.setHours(0,0,0,0);
  const dias = Math.round((fecha-hoy)/(1000*60*60*24));
  const label = fmtFecha(dead);
  if(dias < 0)  return {color:'#D85A30', icon:'⛔', label, badge:'VENCIDO', bgColor:'#FEF2F2'};
  if(dias === 0) return {color:'#D85A30', icon:'🚨', label, badge:'HOY', bgColor:'#FEF2F2'};
  if(dias <= 3)  return {color:'#BA7517', icon:'⚠️', label, badge:`${dias}d`, bgColor:'#FFFBEB'};
  if(dias <= 7)  return {color:'#185FA5', icon:'📅', label, badge:`${dias}d`, bgColor:'#EFF6FF'};
  return {color:'var(--text2)', icon:'', label, badge:'', bgColor:'transparent'};
}

function renderDead(dead){
  if(!dead || dead==='—') return '<span style="color:var(--text3)">—</span>';
  const s = deadStyle(dead);
  return `<span style="color:${_escHtml(s.color)};white-space:nowrap;font-size:11px">
    ${_escHtml(s.icon)} ${_escHtml(s.label)}
    ${s.badge?`<span style="background:${_escHtml(s.bgColor)};color:${_escHtml(s.color)};border:1px solid ${_escHtml(s.color)};border-radius:3px;padding:0 4px;font-size:10px;font-weight:700;margin-left:3px">${_escHtml(s.badge)}</span>`:''}
  </span>`;
}

// ── FORMATO DE FECHAS ────────────────────────────────────────────────
function fmtFecha(v){
  if(!v||v==='—'||v===''||v===null)return '—';
  try{
    const s=String(v).trim();
    // Si ya es dd/mm/aaaa devolverlo igual
    if(/^\d{2}\/\d{2}\/\d{4}$/.test(s))return s;
    // Parsear ISO o yyyy-mm-dd
    const d=new Date(s);
    if(isNaN(d.getTime()))return s;
    const dd=String(d.getDate()).padStart(2,'0');
    const mm=String(d.getMonth()+1).padStart(2,'0');
    const aaaa=d.getFullYear();
    return `${dd}/${mm}/${aaaa}`;
  }catch(e){return String(v);}
}

const _depreCache = new Map();
function calcDepre(a){
  if(!a.valor||!a.compra||a.compra==='—') return a.valor||0;
  const key = a.codigo+'|'+a.compra+'|'+a.valor+'|'+a.vida;
  if(_depreCache.has(key)) return _depreCache.get(key);const y=(new Date()-new Date(a.compra))/(365.25*24*3600*1000);const result = Math.max(0,Math.round(a.valor-(a.valor*(y/(a.vida||3)))));
  _depreCache.set(key,result);
  return result;}

function showDetalle(id){
  activoActual=activos.find(a=>a.codigo===id);if(!activoActual)return;
  document.getElementById('nav-detalle').style.display='flex';
  const tks=tickets.filter(t=>t.activoId===id),vd=calcDepre(activoActual);
  document.getElementById('det-content').innerHTML=`
    <div class="det-header">
      <div class="det-icon">${_escHtml(TIPO_ICON[activoActual.tipo]||'📦')}</div>
      <div style="flex:1"><div class="det-title">${_escHtml(activoActual.nombre)}</div>
        <div class="det-code">${_escHtml(activoActual.codigo)} · ${_escHtml(activoActual.marca||'')} ${_escHtml(activoActual.modelo||'')} · S/N: ${_escHtml(activoActual.serial||'—')}</div>
        <div style="margin-top:6px;display:flex;gap:5px;flex-wrap:wrap"><span class="badge s-${_escHtml(activoActual.estado)}">${_escHtml(activoActual.estado)}</span><span class="badge" style="background:var(--bg2);color:var(--text2)">${_escHtml(activoActual.tipo)}</span><span class="badge" style="background:var(--bg2);color:var(--text2)">${_escHtml(activoActual.depto||'Sin depto')}</span></div>
      </div>
    </div>
    <div class="det-grid">
      <div class="det-field"><div class="det-fl">Asignado a</div><div class="det-fv">${_escHtml(activoActual.asignado||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Departamento</div><div class="det-fv">${_escHtml(activoActual.depto||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Ubicación</div><div class="det-fv">${_escHtml(activoActual.ubicacion||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Fecha de compra</div><div class="det-fv">${_escHtml(fmtFecha(activoActual.compra))}</div></div>
      <div class="det-field"><div class="det-fl">Garantía hasta</div><div class="det-fv">${_escHtml(fmtFecha(activoActual.garantia))}</div></div>
      <div class="det-field"><div class="det-fl">Valor de compra</div><div class="det-fv">$${_escHtml((activoActual.valor||0).toLocaleString())}</div></div>
      <div class="det-field">
        <div class="det-fl">Valor depreciado</div>
        <div class="det-fv" style="color:#3B6D11;font-weight:700">
          $${_escHtml(vd.toLocaleString())}
          <span style="font-size:10px;font-weight:400;color:var(--text3);margin-left:6px">al ${_escHtml(new Date().toLocaleDateString('es-PA'))}</span>
          ${activoActual.valor&&vd<activoActual.valor?`<div style="font-size:10px;color:var(--text3);margin-top:2px">Deprecia $${_escHtml(((activoActual.valor-vd)).toLocaleString())} desde la compra · Lineal ${_escHtml(activoActual.vida||3)} años</div>`:''}
        </div>
      </div>
      <div class="det-field"><div class="det-fl">Vida útil</div><div class="det-fv">${_escHtml(activoActual.vida||3)} años</div></div>
      ${activoActual.foto && activoActual.foto!=='—' ? `
      <div class="det-field" style="grid-column:1/-1">
        <div class="det-fl">📎 Foto / Documento</div>
        <div class="det-fv">
          <a href="${_escHtml(_safeUrl(activoActual.foto))}" target="_blank"
            style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;
            background:var(--blue-l);border:1px solid var(--blue-m);border-radius:6px;
            color:var(--navy);font-size:12px;font-weight:600;text-decoration:none;">
            📂 Ver foto / documento en Drive
          </a>
        </div>
      </div>` : ''}
    </div>
    ${activoActual.obs?`<div style="background:var(--bg2);border-radius:var(--r-md);padding:9px 12px;font-size:12px;color:var(--text2);margin-bottom:14px;border:1px solid var(--border)">${_escHtml(activoActual.obs)}</div>`:''}
    <div style="margin-bottom:14px"><div class="sec-title">Tickets vinculados (${tks.length})</div>
      ${tks.length?tks.map(t=>`<div style="display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid var(--border);border-radius:var(--r-md);margin-bottom:5px">
        <span class="code-cell">${_escHtml(t.codigo)}</span><span class="badge s-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span>
        <span style="flex:1;font-size:12px;font-weight:500">${_escHtml(t.titulo)}</span><span style="font-size:11px;color:var(--text3)">${_escHtml(t.resp)} · ${renderDead(t.dead)}</span>
      </div>`).join(''):'<div style="font-size:12px;color:var(--text3);padding:8px 0">Sin tickets vinculados.</div>'}
    </div>
    <div><div class="sec-title">Historial completo (${(activoActual.historial||[]).length} eventos)</div>
      ${(activoActual.historial||[]).map(h=>{
        if(h.tipo==='Reasignación'){
          return '<div class="hist-item">' +
            '<div class="hist-dot blue"></div>' +
            '<div style="flex:1">' +
              '<div style="font-size:12px;font-weight:700;color:#0C447C;margin-bottom:4px">🔄 Reasignación de equipo</div>' +
              '<div style="display:flex;align-items:center;gap:8px;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:6px;padding:6px 10px;font-size:12px;flex-wrap:wrap;">' +
                '<span style="color:#64748B">De:</span>' +
                '<strong style="color:#1A1A1A">'+(_escHtml(h.asignadoAntes||'—'))+'</strong>' +
                '<span style="color:#0C447C;font-size:16px">→</span>' +
                '<span style="color:#64748B">A:</span>' +
                '<strong style="color:#1D9E75">'+(_escHtml(h.asignadoNuevo||'—'))+'</strong>' +
              '</div>' +
              (h.deptoAntes!==h.deptoNuevo?'<div style="font-size:11px;color:#64748B;margin-top:3px">Departamento: '+(_escHtml(h.deptoAntes||'—'))+' → '+(_escHtml(h.deptoNuevo||'—'))+'</div>':'') +
              '<div style="font-size:10px;color:var(--text3);margin-top:3px">'+(_escHtml(fmtFechaPa(h.fecha,true)))+' · Registrado por: '+(_escHtml(h.usuario||'—'))+'</div>' +
            '</div>' +
          '</div>';
        }
        return '<div class="hist-item"><div class="hist-dot '+(_escHtml(h.color||''))+'"></div>' +
          '<div><div style="font-size:12px;color:var(--text)"><strong>'+_escHtml(h.tipo)+'</strong> — '+_escHtml(h.desc)+'</div>' +
          '<div style="font-size:10px;color:var(--text3);margin-top:2px">'+(_escHtml(fmtFechaPa(h.fecha,true)))+' · '+(_escHtml(h.usuario||'—'))+(_escHtml(h.tec&&h.tec!==h.usuario?' · Técnico: '+h.tec:''))+(_escHtml(h.costo?' · $'+h.costo:''))+'</div></div>' +
          '</div>';
      }).join('')}
    </div>
    ${['admin','tecnico','inventario'].includes(session.rol)?`
    <div class="det-barcode-section">
      <div class="det-barcode-title">Código de Barras del Activo</div>
      <div class="det-barcode-row">
        <div class="det-barcode-item">
          <svg id="det-barcode-svg" class="det-barcode-svg"></svg>
          <div class="det-barcode-label">Code 128 — Lector físico USB</div>
        </div>

      </div>
      <div style="margin-top:12px;text-align:center">
        <button class="btn btn-p" data-act="abrirEtiqueta" data-arg="${_escHtml(activoActual.codigo)}" style="font-size:12px;padding:6px 18px">
          🏷️ Imprimir etiqueta
        </button>
      </div>
    </div>`:''}`;
  go('detalle',document.getElementById('nav-detalle'));
  // Generar barcode y QR después de que el DOM esté listo
  if(['admin','tecnico','inventario'].includes(session.rol)){
    setTimeout(()=>{
      generarBarcode('det-barcode-svg', activoActual.codigo);
    }, 120);
  }
}

// Detalle de un elemento de mobiliario — misma lógica de trazabilidad
// que showDetalle() para activos: ficha completa + historial + código
// de barras con impresión de etiqueta.
function showDetalleMob(codigo){
  mobiliarioActual = mobiliario.find(m=>m.codigo===codigo); if(!mobiliarioActual) return;
  mobiliarioActual.historial = parseHist(mobiliarioActual.historial);
  document.getElementById('nav-detalle-mob').style.display='flex';
  document.getElementById('det-mob-content').innerHTML=`
    <div class="det-header">
      <div class="det-icon">${_escHtml(TIPO_ICON[mobiliarioActual.tipo]||'📦')}</div>
      <div style="flex:1"><div class="det-title">${_escHtml(mobiliarioActual.nombre)}</div>
        <div class="det-code">${_escHtml(mobiliarioActual.codigo)} · ${_escHtml(mobiliarioActual.tipo||'')} · ${_escHtml((_cantMob(mobiliarioActual.cantidad))>1 ? 'Lote de '+mobiliarioActual.cantidad+' unidades' : 'Unidad individual')}</div>
        <div style="margin-top:6px;display:flex;gap:5px;flex-wrap:wrap"><span class="badge" style="background:var(--bg2);color:var(--text2)">${_escHtml(mobiliarioActual.condicion||'—')}</span><span class="badge" style="background:var(--bg2);color:var(--text2)">${_escHtml(mobiliarioActual.depto||'Sin depto')}</span></div>
      </div>
    </div>
    <div class="det-grid">
      <div class="det-field"><div class="det-fl">Ubicación / Aula</div><div class="det-fv">${_escHtml(mobiliarioActual.ubicacion||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Departamento</div><div class="det-fv">${_escHtml(mobiliarioActual.depto||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Material</div><div class="det-fv">${_escHtml(mobiliarioActual.material||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Color</div><div class="det-fv">${_escHtml(mobiliarioActual.color||'—')}</div></div>
      <div class="det-field"><div class="det-fl">Fecha de adquisición</div><div class="det-fv">${_escHtml(fmtFecha(mobiliarioActual.fecha))}</div></div>
      <div class="det-field"><div class="det-fl">Valor unitario</div><div class="det-fv">$${_escHtml((mobiliarioActual.valor||0).toLocaleString())}</div></div>
      <div class="det-field"><div class="det-fl">Valor total</div><div class="det-fv" style="color:#3B6D11;font-weight:700">$${_escHtml(((mobiliarioActual.valor||0)*(_cantMob(mobiliarioActual.cantidad))).toLocaleString())}</div></div>
      ${mobiliarioActual.foto ? `
      <div class="det-field" style="grid-column:1/-1">
        <div class="det-fl">📎 Foto / Documento</div>
        <div class="det-fv">
          <a href="${_escHtml(_safeUrl(sanitizeHTML(mobiliarioActual.foto)))}" target="_blank"
            style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;
            background:var(--blue-l);border:1px solid var(--blue-m);border-radius:6px;
            color:var(--navy);font-size:12px;font-weight:600;text-decoration:none;">
            📂 Ver foto / documento en Drive
          </a>
        </div>
      </div>` : ''}
    </div>
    ${mobiliarioActual.obs?`<div style="background:var(--bg2);border-radius:var(--r-md);padding:9px 12px;font-size:12px;color:var(--text2);margin-bottom:14px;border:1px solid var(--border)">${_escHtml(mobiliarioActual.obs)}</div>`:''}
    <div style="margin-bottom:14px"><div class="sec-title" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span>Movimientos (saldo: ${_escHtml(_cantMob(mobiliarioActual.cantidad))})</span>${(['admin','tecnico','inventario'].includes(session.rol)&&mobiliarioActual.estado!=='eliminado')?`<button class="btn" id="det-mob-mov-btn" data-act="abrirMovimientoMob" data-arg="${_escHtml(mobiliarioActual.codigo)}" style="font-size:12px;padding:4px 12px">± Registrar movimiento</button>`:''}</div><div id="det-mob-movs" style="font-size:12px;color:var(--text3)"></div></div>
    <div><div class="sec-title">Historial completo (${(mobiliarioActual.historial||[]).length} eventos)</div>
      ${(mobiliarioActual.historial||[]).map(h=>
        '<div class="hist-item"><div class="hist-dot '+(_escHtml(h.color||''))+'"></div>' +
        '<div><div style="font-size:12px;color:var(--text)"><strong>'+_escHtml(h.tipo||'')+'</strong> — '+_escHtml(h.desc||'')+'</div>' +
        '<div style="font-size:10px;color:var(--text3);margin-top:2px">'+(_escHtml(fmtFechaPa(h.fecha,true)))+' · '+_escHtml(h.usuario||'—')+'</div></div>' +
        '</div>'
      ).join('') || '<div style="font-size:12px;color:var(--text3);padding:8px 0">Sin eventos registrados.</div>'}
    </div>
    ${['admin','tecnico','inventario'].includes(session.rol)?`
    <div class="det-barcode-section">
      <div class="det-barcode-title">Código de Barras del Mobiliario</div>
      <div class="det-barcode-row">
        <div class="det-barcode-item">
          <svg id="det-mob-barcode-svg" class="det-barcode-svg"></svg>
          <div class="det-barcode-label">Code 128 — Lector físico USB</div>
        </div>
      </div>
      <div style="margin-top:12px;text-align:center">
        <button class="btn btn-p" data-act="abrirEtiquetaTipo" data-arg="${_escHtml(mobiliarioActual.codigo)}" data-arg2="mobiliario" style="font-size:12px;padding:6px 18px">
          🏷️ Imprimir etiqueta
        </button>
      </div>
      ${(_cantMob(mobiliarioActual.cantidad))>1?`<div style="margin-top:12px;background:var(--amber-l);border:1px solid var(--amber-m);border-radius:8px;padding:10px 12px;font-size:12px;color:var(--amber);line-height:1.5">
        Este código identifica un <strong>lote de ${_escHtml(mobiliarioActual.cantidad)} unidades</strong>: una sola etiqueta para todas.
        ${(PERMS[session.rol]||{}).edit?`<div style="margin-top:8px;text-align:center"><button class="btn" data-act="dividirLoteMobiliario" data-arg="${_escHtml(mobiliarioActual.codigo)}" style="font-size:12px;padding:6px 14px">✂ Dividir en registros individuales</button></div>`:''}
      </div>`:''}
    </div>`:''}`;
  go('detalle-mob',document.getElementById('nav-detalle-mob'));
  _movCargarLista(mobiliarioActual.codigo,'det-mob-movs');
  if(['admin','tecnico','inventario'].includes(session.rol)){
    setTimeout(()=>{
      generarBarcode('det-mob-barcode-svg', mobiliarioActual.codigo);
    }, 120);
  }
}

function renderActivos(){
  const tb=document.getElementById('tb-activos'),per=PERMS[session.rol]||{};
  // Filtrar por estado. Caso especial "asignado": ya no es un valor del
  // campo estado (se eliminó del dropdown por ser redundante) — ahora
  // significa "tiene una persona en el campo Asignado a", sin importar
  // el estado real del ciclo de vida del activo.
  let list = filtroA==='todos' ? activos
    : filtroA==='asignado' ? activos.filter(a=>a.asignado && a.asignado!=='—')
    : activos.filter(a=>a.estado===filtroA);
  // Filtrar por tipo (combinado con estado)
  if(filtroTipo!=='todos') list = list.filter(a=>a.tipo===filtroTipo);
  if(!list.length && _cargaInicial){tb.innerHTML=_esqueletoFilas(10);return;}
  if(!list.length){tb.innerHTML=`<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--text3);font-size:12px">Sin activos${filtroA!=='todos'?' en este estado':'. Usa "+ Nuevo activo"'}.</td></tr>`;return;}
  const pg=_pagina('activos',list,filtroA+'|'+filtroTipo);
  tb.innerHTML=pg.items.map(a=>`<tr class="clickable ${a.estado==='eliminado'?'del-row':''}${a._estadoGuardado?' gd-pend':''}" data-act="showDetalle" data-arg="${_escHtml(a.codigo)}">
    <td class="code-cell">${_escHtml(a.codigo)}</td>
    <td><div style="font-weight:600;font-size:12px">${_escHtml(a.nombre||'')}</div><div style="font-size:10px;color:var(--text3)">${_escHtml(a.marca||'')} ${_escHtml(a.modelo||'')}</div>${_marcaGuardado(a)}</td>
    <td>${_escHtml(a.tipo||'')}</td><td><div title="${_escHtml(escAttr(a.asignadoEmail?'📧 '+a.asignadoEmail:''))}">${_escHtml(a.asignado||'—')}${a.asignadoEmail?'<span style="font-size:9px;color:var(--navy);margin-left:3px">📧</span>':''}</div><div style="font-size:10px;color:var(--text3)">${_escHtml(a.depto||'')}</div></td>
    <td style="font-size:11px">${_escHtml(a.ubicacion||'—')}</td><td><span class="badge s-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span></td>
    <td style="text-align:center">${a.foto && a.foto!=='—' ? `<a href="${_escHtml(_safeUrl(sanitizeHTML(a.foto)))}" target="_blank" title="Ver foto/doc" style="font-size:16px;text-decoration:none">📎</a>` : '<span style="color:var(--text3);font-size:11px">—</span>'}</td>
    <td style="font-size:11px;color:var(--text3)">${_escHtml(fmtFecha(a.garantia))}</td><td>
      <div style="font-size:10px;color:var(--text3)">Original: $${_escHtml((a.valor||0).toLocaleString())}</div>
      <div style="font-weight:700;color:#3B6D11;font-size:13px">$${_escHtml(calcDepre(a).toLocaleString())}</div>
      <div style="font-size:9px;color:var(--text3)">depreciado</div>
    </td>
    <td data-act="stop">
      ${per.edit&&a.estado!=='eliminado'?`<button class="act-btn" data-act="openActivo" data-arg="${_escHtml(a.codigo)}">✎</button>`:''}
      ${per.delete&&a.estado!=='eliminado'?`<button class="act-btn" data-act="openDelete" data-arg="activo" data-arg2="${_escHtml(a.codigo)}" style="color:var(--red)">×</button>`:''}
    </td></tr>`).join('')+_verMasHTML('activos',pg.quedan,10);
}

function renderTickets(){
  const tb=document.getElementById('tb-tickets'),per=PERMS[session.rol]||{};
  // "Abiertos" es una vista agregada: agrupa todo lo que sigue activo (abierto+progreso+revisión).
  // Se decidió así para que ningún ticket "desaparezca" de la vista de seguimiento activo
  // solo por haber sido tomado o avanzado — sigue el mismo criterio que Jira/Zendesk.
  // El resto de pestañas (progreso, revisión, cerrado, eliminado) siguen siendo filtros exactos por estado.
  const list = filtroT==='todos' ? tickets
    : filtroT==='abierto' ? tickets.filter(t=>['abierto','progreso','revision'].includes(t.estado))
    : tickets.filter(t=>t.estado===filtroT);
  if(!list.length && _cargaInicial){tb.innerHTML=_esqueletoFilas(9);return;}
  if(!list.length){tb.innerHTML=`<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text3);font-size:12px">Sin tickets.</td></tr>`;return;}
  const pg=_pagina('tickets',list,filtroT);
  tb.innerHTML=pg.items.map(t=>`<tr class="${t.estado==='eliminado'?'del-row':''}${t._estadoGuardado?' gd-pend':''}">
    <td class="code-cell">${_escHtml(t.codigo)}</td>
    <td><div style="font-weight:600;font-size:12px">${_escHtml(t.titulo)}</div><div style="font-size:10px;color:var(--text3)">${_escHtml(t.tipo||'')} · ${_escHtml(t.proy||'—')}</div>${_marcaGuardado(t)}</td>
    <td style="font-size:11px">${_escHtml(t.activoNombre||'—')}</td>
    <td>
      ${t.resp&&t.resp!=='—'
        ? `<span style="font-size:11px;font-weight:${t.resp===session.nombre?'700':'400'};color:${t.resp===session.nombre?'#1A7A4A':'var(--text)'}">${_escHtml(t.resp)}</span>`
        : '<span style="font-size:10px;background:#FEF3C7;color:#92400E;padding:2px 6px;border-radius:3px;font-weight:600">Sin asignar</span>'}
    </td>
    <td><span class="badge s-${_escHtml(t.prior)}">${_escHtml(t.prior)}</span></td><td><span class="badge s-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span></td>
    <td><div class="prog-wrap"><div class="prog-bg"><div class="prog-f" style="width:${_escHtml(t.avance||0)}%"></div></div><span class="prog-t">${_escHtml(t.avance||0)}%</span></div></td>
    <td style="font-size:11px;color:var(--text3)">${renderDead(t.dead)}</td>
    <td style="text-align:center">${t.foto && t.foto!=='—' ? `<a href="${_escHtml(_safeUrl(sanitizeHTML(t.foto)))}" target="_blank" title="Ver foto/doc" style="font-size:16px;text-decoration:none">📎</a>` : '<span style="color:var(--text3);font-size:11px">—</span>'}</td>
    <td style="white-space:nowrap">
      ${(t.estado!=='cerrado'&&t.estado!=='eliminado'&&['admin','tecnico'].includes(session.rol)&&t.resp!==session.nombre)?
        `<button class="act-btn" style="background:#1B3A6B;color:#fff;padding:2px 8px;border-radius:4px;font-size:10px;font-weight:600" data-act="tomarTicket" data-arg="${_escHtml(t.codigo)}">Tomar</button>`:
        (t.resp===session.nombre&&t.estado!=='cerrado'?`<span style="font-size:9px;color:#1A7A4A;font-weight:600">✓ Tuyo</span>`:'')}
      <button class="act-btn" data-act="openTicketLectura" data-arg="${_escHtml(t.codigo)}" title="Ver historial y trazabilidad (solo lectura)">👁</button>
      <button class="act-btn" data-act="imprimirExpedienteTicket" data-arg="${_escHtml(t.codigo)}" title="Generar expediente completo (historial + fotos, para imprimir o guardar como PDF)"><span class="nav-ico" style="width:12px;height:12px;display:inline-flex;vertical-align:middle"><svg viewBox="0 0 24 24"><path d="M6 2h9l5 5v15H6z"/><path d="M15 2v5h5"/></svg></span></button>
      ${per.edit&&t.estado!=='eliminado'?`<button class="act-btn" data-act="openTicket" data-arg="${_escHtml(t.codigo)}" title="Editar">✎</button>`:''}
      ${per.delete&&t.estado!=='eliminado'?`<button class="act-btn" data-act="openDelete" data-arg="ticket" data-arg2="${_escHtml(t.codigo)}" style="color:var(--red)">×</button>`:''}
    </td></tr>`).join('')+_verMasHTML('tickets',pg.quedan,10);
}

function renderKanban(){
  ['abierto','progreso','revision','cerrado'].forEach(col=>{
    const items=tickets.filter(t=>t.estado===col);document.getElementById('kc-'+col).textContent=items.length;
    document.getElementById('k-'+col).innerHTML=items.length?items.map(t=>`<div class="k-card${t._estadoGuardado?' gd-pend':''}" style="cursor:pointer;position:relative" data-act="openTicketLectura" data-arg="${_escHtml(t.codigo)}" title="Ver historial y trazabilidad (solo lectura)">
      ${((PERMS[session.rol]||{}).edit)?`<button data-act="openTicketStop" data-arg="${_escHtml(t.codigo)}" title="Editar" style="position:absolute;top:6px;right:6px;background:none;border:none;cursor:pointer;font-size:12px;color:var(--text3);padding:2px">✎</button>`:''}
      <button data-act="imprimirExpedienteTicketStop" data-arg="${_escHtml(t.codigo)}" title="Generar expediente completo" style="position:absolute;top:6px;right:${((PERMS[session.rol]||{}).edit)?'24':'6'}px;background:none;border:none;cursor:pointer;font-size:12px;color:var(--text3);padding:2px"><span class="nav-ico" style="width:12px;height:12px;display:inline-flex;vertical-align:middle"><svg viewBox="0 0 24 24"><path d="M6 2h9l5 5v15H6z"/><path d="M15 2v5h5"/></svg></span></button>
      <div class="k-card-accent ${t.prior==='urgente'?'pri-alta':t.prior==='importante'?'pri-media':'pri-baja'}"></div>
      <div class="code-cell" style="font-size:9px;margin-bottom:3px">${_escHtml(t.codigo)}</div>
      <div class="k-card-t">${_escHtml(t.titulo)}</div>${_marcaGuardado(t)}
      <div class="k-card-m"><span>${_escHtml(t.activoNombre&&t.activoNombre!=='—'?t.activoNombre:t.proy||'—')}</span><span class="badge s-${_escHtml(t.prior)}" style="font-size:9px">${_escHtml(t.prior)}</span></div>
      <div class="k-card-m">
        <span style="${t.resp===session.nombre?'color:#1A7A4A;font-weight:600':''}">${_escHtml(t.resp||'Sin asignar')}</span>
        <span>${renderDead(t.dead)}</span>
      </div>
      <div class="k-prog"><div class="k-pf" style="width:${_escHtml(t.avance||0)}%"></div></div>
      ${(col!=='cerrado'&&col!=='eliminado'&&['admin','tecnico'].includes(session.rol)&&t.resp!==session.nombre)?
        `<div style="margin-top:6px"><button data-act="tomarTicketStop" data-arg="${_escHtml(t.codigo)}" style="width:100%;background:#1B3A6B;color:#fff;border:none;border-radius:4px;padding:4px;font-size:10px;font-weight:600;cursor:pointer">▶ Tomar este ticket</button></div>`:
        (t.resp===session.nombre&&col!=='cerrado'?`<div style="margin-top:4px;font-size:9px;color:#1A7A4A;font-weight:600;text-align:center">✓ Asignado a ti</div>`:'')}
    </div>`).join(''):'<div style="font-size:11px;color:var(--text3);text-align:center;padding:12px 0">Vacío</div>';
  });
}

function renderAudit(){
  const tb=document.getElementById('tb-audit'),list=filtroAud==='todos'?auditLog:auditLog.filter(a=>a.accion===filtroAud);
  if(!list.length){tb.innerHTML='<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text3);font-size:12px">Sin registros.</td></tr>';return;}
  tb.innerHTML=list.map(a=>`<tr>
    <td style="font-size:10px;white-space:nowrap;color:var(--text3)">${_escHtml(a.ts)}</td>
    <td><div style="font-size:12px;font-weight:600">${_escHtml(a.nombre||a.usuario)}</div><div style="font-size:10px;color:var(--text3)">${_escHtml(a.username||a.usuario)}</div></td>
    <td><span class="badge ${_escHtml(ROL_CLASS[a.rol]||'')}">${_escHtml(ROL_LABELS[a.rol]||a.rol)}</span></td>
    <td><span class="badge s-${_escHtml(a.accion)}">${_escHtml(a.accion)}</span></td>
    <td style="font-size:11px">${_escHtml(a.tipo)}</td><td class="code-cell">${_escHtml(a.codigo)}</td>
    <td style="font-size:11px;max-width:200px;color:var(--text2)">${_escHtml(a.detalle)}</td></tr>`).join('');
}

function renderDash(){
  const hoy=new Date();
  const av=activos.filter(a=>a.estado!=='eliminado');
  const tktV=tickets.filter(t=>t.estado!=='cerrado'&&t.estado!=='eliminado');
  const tktC=tickets.filter(t=>t.estado==='cerrado');
  const cntAct=av.length, cntTkt=tktV.length;
  const cntMnt=activos.filter(a=>a.estado==='mantenimiento').length;
  const cntDescarte=activos.filter(a=>a.estado==='descarte').length;
  const cntOk=activos.filter(a=>a.estado==='activo').length;
  const cntUrg=tktV.filter(t=>t.prior==='urgente').length;
  const cntCerr=tktC.length;
  const valTot=av.reduce((s,a)=>s+calcDepre(a),0);
  const resolucion=tickets.length?Math.round(tktC.length/tickets.filter(t=>t.estado!=='eliminado').length*100):0;
  const el=id=>document.getElementById(id);

  // KPIs
  if(el('d-act'))    el('d-act').textContent=cntAct;
  if(el('d-tkt'))    el('d-tkt').textContent=cntTkt;
  if(el('d-mnt'))    el('d-mnt').textContent=cntMnt;
  if(el('d-val'))    el('d-val').textContent='$'+valTot.toLocaleString();
  if(el('d-cerrados'))el('d-cerrados').textContent=cntCerr;
  if(el('d-act-ok')) el('d-act-ok').textContent=cntOk;
  if(el('d-tkt-urg'))el('d-tkt-urg').textContent=cntUrg;
  if(el('d-mnt-descarte'))el('d-mnt-descarte').textContent=cntDescarte;
  if(el('d-resolucion'))el('d-resolucion').textContent=resolucion+'%';
  if(el('pbi-total-act'))el('pbi-total-act').textContent='Total: '+cntAct+' activos';

  const C=['#00B4B4','#1B3A6B','#E07B39','#E8A800','#6B48CC','#1A7A4A','#D04040','#2563EB','#9CA3AF','#059669'];

  // ── DONUT tipos ──────────────────────────────────────────────
  const tm={};av.forEach(a=>{const t=a.tipo||'Otro';tm[t]=(tm[t]||0)+1;});
  const tmE=Object.entries(tm).sort((a,b)=>b[1]-a[1]).slice(0,8);
  const totD=tmE.reduce((s,[,v])=>s+v,0)||1;
  const svg=el('pbi-donut');
  if(svg&&tmE.length){
    let ang=-Math.PI/2,p='';const cx=45,cy=45,ro=40,ri=24;
    tmE.forEach(([,v],i)=>{
      const sw=2*Math.PI*v/totD,g=0.018;
      const a1=ang+g,a2=ang+sw-g;
      const f=(r,a)=>[cx+r*Math.cos(a),cy+r*Math.sin(a)];
      const [x1,y1]=f(ro,a1),[x2,y2]=f(ro,a2);
      const [xi1,yi1]=f(ri,a1),[xi2,yi2]=f(ri,a2);
      const lg=sw>Math.PI?1:0;
      p+=`<path d="M${_escHtml(xi1.toFixed(1))},${_escHtml(yi1.toFixed(1))} L${_escHtml(x1.toFixed(1))},${_escHtml(y1.toFixed(1))} A${_escHtml(ro)},${_escHtml(ro)} 0 ${_escHtml(lg)},1 ${_escHtml(x2.toFixed(1))},${_escHtml(y2.toFixed(1))} L${_escHtml(xi2.toFixed(1))},${_escHtml(yi2.toFixed(1))} A${_escHtml(ri)},${_escHtml(ri)} 0 ${_escHtml(lg)},0 ${_escHtml(xi1.toFixed(1))},${_escHtml(yi1.toFixed(1))} Z" fill="${_escHtml(C[i])}"/>`;
      ang+=sw;
    });
    svg.innerHTML=p+`<text x="45" y="43" text-anchor="middle" fill="#111827" font-size="14" font-weight="800">${_escHtml(totD)}</text><text x="45" y="54" text-anchor="middle" fill="#9CA3AF" font-size="8">activos</text>`;
  } else if(svg) svg.innerHTML='';
  const legEl=el('pbi-leg-tipos');
  if(legEl) legEl.innerHTML=tmE.length
    ? tmE.map(([t,v],i)=>`<div class="pbi-donut-leg-row"><div class="pbi-donut-leg-left"><div class="pbi-donut-leg-dot" style="background:${_escHtml(C[i])}"></div>${_escHtml(t)}</div><div><span class="pbi-donut-leg-val">${_escHtml(v)}</span><span class="pbi-donut-leg-pct">${_escHtml(Math.round(v/totD*100))}%</span></div></div>`).join('')
    : '<div class="pbi-empty">Sin activos</div>';

  // ── BARRAS H departamentos ──────────────────────────────────
  const dm={};av.forEach(a=>{const d=a.depto||'Sin depto';dm[d]=(dm[d]||0)+1;});
  const dE=Object.entries(dm).sort((a,b)=>b[1]-a[1]).slice(0,7);
  const mxD=dE.length?dE[0][1]||1:1;
  const dEl=el('pbi-deptos');
  if(dEl) dEl.innerHTML=dE.length
    ? dE.map(([d,v],i)=>`<div class="pbi-hbar-row">
        <div class="pbi-hbar-label" title="${_escHtml(d)}">${_escHtml(d.substring(0,14))}</div>
        <div class="pbi-hbar-track">
          <div class="pbi-hbar-fill" style="width:${_escHtml(Math.round(v/mxD*100))}%;background:${_escHtml(C[i%C.length])}">
            <span class="pbi-hbar-fill-label">${_escHtml(v>1?v:'')}</span>
          </div>
        </div>
        <div class="pbi-hbar-val">${_escHtml(v)}</div>
      </div>`).join('')
    : '<div class="pbi-empty">Sin datos</div>';

  // ── TABLA técnicos ──────────────────────────────────────────
  const tecMap={};
  tickets.filter(t=>t.resp&&t.resp!=='—'&&t.estado!=='eliminado').forEach(t=>{
    if(!tecMap[t.resp])tecMap[t.resp]={total:0,cerrados:0};
    tecMap[t.resp].total++;
    if(t.estado==='cerrado')tecMap[t.resp].cerrados++;
  });
  const tecE=Object.entries(tecMap).sort((a,b)=>b[1].total-a[1].total).slice(0,8);
  const tecEl=el('pbi-tbl-tec');
  if(tecEl) tecEl.innerHTML=tecE.length
    ? tecE.map(([n,d],i)=>{
        const pct=d.total?Math.round(d.cerrados/d.total*100):0;
        const color=pct>=80?'#1A7A4A':pct>=50?'#E8A800':'#D04040';
        return`<tr>
          <td class="bold">${_escHtml(n.substring(0,20))}</td>
          <td style="text-align:center;font-weight:700">${_escHtml(d.total)}</td>
          <td style="text-align:center;color:#1A7A4A;font-weight:700">${_escHtml(d.cerrados)}</td>
          <td>
            <div class="pbi-prog">
              <div class="pbi-prog-bg"><div class="pbi-prog-f" style="width:${_escHtml(pct)}%;background:${_escHtml(color)}"></div></div>
              <span class="pbi-prog-t" style="color:${_escHtml(color)};font-weight:700">${_escHtml(pct)}%</span>
            </div>
          </td>
        </tr>`;}).join('')
    : '<tr><td colspan="4" class="pbi-empty">Sin tickets</td></tr>';

  // ── CANVAS: tickets por hora + usuario ──────────────────────
  // Contar tickets por hora
  const horasCount=new Array(24).fill(0);
  // Por usuario (top 3)
  const userHoras={};
  tickets.filter(t=>t.fechaCreacion&&t.estado!=='eliminado').forEach(t=>{
    const m=String(t.fechaCreacion).match(/(\d{1,2}):(\d{2})/);
    if(m){
      const h=parseInt(m[1]);
      if(h>=0&&h<24){
        horasCount[h]++;
        // Track by user (from audit or from resp field - use quien creó = primer historial)
        const creator=t.historial&&t.historial.length?t.historial[0].usuario:t.resp||'Sistema';
        if(!userHoras[creator])userHoras[creator]=new Array(24).fill(0);
        userHoras[creator][h]++;
      }
    }
  });
  // Agrupar en bloques de 2h para mejor visibilidad
  const hG=[], hL=[];
  for(let i=0;i<24;i+=2){
    hG.push(horasCount[i]+(horasCount[i+1]||0));
    hL.push(String(i).padStart(2,'0')+'h');
  }
  // Top 3 usuarios
  const topUsers=Object.entries(userHoras)
    .map(([u,arr])=>({u, total:arr.reduce((s,v)=>s+v,0), horas:arr}))
    .sort((a,b)=>b.total-a.total).slice(0,3);
  const userColors=['#1B3A6B','#E07B39','#00B4B4'];
  // Legend
  const legendEl=el('pbi-hora-legend');
  if(legendEl) legendEl.innerHTML=
    `<div class="pbi-leg-item"><div class="pbi-leg-dot" style="background:#E5E7EB"></div>Total tickets</div>`+
    topUsers.map((u,i)=>`<div class="pbi-leg-item"><div class="pbi-leg-dot" style="background:${_escHtml(userColors[i])}"></div>${_escHtml(u.u.split(' ')[0])}</div>`).join('');
  // Draw
  pbiDrawHoras('pbi-hora-canvas', hG, hL, topUsers, userColors);

  // Top usuarios tabla mini
  const topUsrEl=el('pbi-top-usuarios');
  if(topUsrEl){
    const allUsers=Object.entries(userHoras)
      .map(([u,arr])=>({u,total:arr.reduce((s,v)=>s+v,0)}))
      .sort((a,b)=>b.total-a.total).slice(0,5);
    const mxU=allUsers.length?allUsers[0].total||1:1;
    topUsrEl.innerHTML=allUsers.length
      ? allUsers.map(({u,total},i)=>`<div class="pbi-hbar-row" style="margin-bottom:4px">
          <div class="pbi-hbar-label" style="width:110px;font-size:10px">${_escHtml(u.substring(0,16))}</div>
          <div class="pbi-hbar-track" style="height:14px">
            <div class="pbi-hbar-fill" style="width:${_escHtml(Math.round(total/mxU*100))}%;background:${_escHtml(userColors[i]||'#9CA3AF')}">
              <span class="pbi-hbar-fill-label">${_escHtml(total>1?total:'')}</span>
            </div>
          </div>
          <div class="pbi-hbar-val">${_escHtml(total)}</div>
        </div>`).join('')
      : '<div class="pbi-empty">Sin datos de creadores</div>';
  }

  // ── TABLA tickets activos ────────────────────────────────────
  const tktS=tickets.filter(t=>t.estado!=='cerrado'&&t.estado!=='eliminado')
    .sort((a,b)=>{const o={urgente:0,importante:1,normal:2};return(o[a.prior]||2)-(o[b.prior]||2);})
    .slice(0,14);
  const tktEl=el('pbi-tbl-tkt');
  if(tktEl) tktEl.innerHTML=tktS.length
    ? tktS.map(t=>`<tr>
        <td class="mono">${_escHtml(t.codigo)}</td>
        <td class="bold" style="max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${_escHtml(t.titulo)}</td>
        <td style="font-size:9.5px">${_escHtml((t.resp||'—').split(' ')[0])}</td>
        <td><span class="pbi-b pbi-b-${_escHtml(t.prior)}">${_escHtml(t.prior)}</span></td>
        <td><span class="pbi-b pbi-b-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span></td>
        <td>
          <div class="pbi-prog">
            <div class="pbi-prog-bg"><div class="pbi-prog-f" style="width:${_escHtml(t.avance||0)}%;background:${(t.avance||0)>=80?'#1A7A4A':(t.avance||0)>=40?'#E8A800':'#00B4B4'}"></div></div>
            <span class="pbi-prog-t">${_escHtml(t.avance||0)}%</span>
          </div>
        </td>
      </tr>`).join('')
    : '<tr><td colspan="6" class="pbi-empty">Sin tickets activos</td></tr>';

  // ── CANVAS distribución tickets agrupado ─────────────────────
  const distLegEl=el('pbi-dist-legend');
  const cats=['abierto','progreso','revision','cerrado'];
  const catColors=['#2563EB','#E8A800','#6B48CC','#1A7A4A'];
  const prios2=['urgente','importante','normal'];
  const prioColors=['#D04040','#E07B39','#00B4B4'];
  if(distLegEl) distLegEl.innerHTML=
    catColors.map((c,i)=>`<div class="pbi-leg-item"><div class="pbi-leg-dot" style="background:${_escHtml(c)}"></div>${_escHtml(cats[i])}</div>`).join('')+
    '<span style="margin:0 8px;color:#E5E7EB">|</span>'+
    prioColors.map((c,i)=>`<div class="pbi-leg-item"><div class="pbi-leg-dot" style="background:${_escHtml(c)};border-radius:50%"></div>${_escHtml(prios2[i])}</div>`).join('');
  pbiDrawDist('pbi-dist-canvas', cats, catColors, prios2, prioColors);

  // ── TABLA últimos activos ────────────────────────────────────
  const ultA=av.slice(-10).reverse();
  const actEl=el('pbi-tbl-act');
  if(actEl) actEl.innerHTML=ultA.length
    ? ultA.map(a=>`<tr>
        <td class="mono">${_escHtml(a.codigo)}</td>
        <td class="bold">${_escHtml(a.nombre||'')}</td>
        <td style="font-size:9.5px;color:#6B7280">${_escHtml(a.tipo)}</td>
        <td><span class="pbi-b pbi-b-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span></td>
        <td style="font-weight:700;color:#1A7A4A">$${_escHtml(calcDepre(a).toLocaleString())}</td>
      </tr>`).join('')
    : '<tr><td colspan="5" class="pbi-empty">Sin activos</td></tr>';

  // ── MOBILIARIO en Dashboard ──────────────────────────────────
  const mob = Array.isArray(mobiliario) ? mobiliario.filter(m=>m.estado!=='eliminado') : [];
  const mobTotal    = mob.length;
  const mobUnidades = mob.reduce((s,m)=>s+(_cantMob(m.cantidad)),0);
  const mobVal      = mob.reduce((s,m)=>s+(parseFloat(m.valor)||0)*(_cantMob(m.cantidad)),0);
  const mobBueno    = _mobUnidades(mob,'bueno');
  const mobRegular  = _mobUnidades(mob,'regular');
  const mobDeteri   = _mobUnidades(mob,'deteriorado');
  const mobBaja     = _mobUnidades(mob,'baja');

  if(el('d-mob-total'))    el('d-mob-total').textContent    = mobTotal;
  if(el('d-mob-unidades')) el('d-mob-unidades').textContent = mobUnidades;
  if(el('d-mob-val'))      el('d-mob-val').textContent      = '$'+mobVal.toLocaleString();

  // Barras de condición
  const condEl = el('dash-mob-condicion');
  if(condEl && mobUnidades > 0){
    const barras = [
      {label:'Bueno',     val:mobBueno,  color:'#1A7A4A'},
      {label:'Regular',   val:mobRegular,color:'#E8A800'},
      {label:'Deteriorado',val:mobDeteri,color:'#E07B39'},
      {label:'Dado de baja',val:mobBaja, color:'#9CA3AF'},
    ];
    condEl.innerHTML = barras.map(b=>{
      const pct = mobUnidades ? Math.round(b.val/mobUnidades*100) : 0;
      return `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
        <span style="font-size:10px;color:#6B7280;width:80px;flex-shrink:0">${_escHtml(b.label)}</span>
        <div style="flex:1;background:#F3F4F6;border-radius:4px;height:10px;">
          <div style="width:${_escHtml(pct)}%;background:${_escHtml(b.color)};border-radius:4px;height:10px;transition:width .4s"></div>
        </div>
        <span style="font-size:10px;font-weight:700;color:${_escHtml(b.color)};width:36px;text-align:right">${_escHtml(b.val)} <span style="color:#9CA3AF;font-weight:400">(${_escHtml(pct)}%)</span></span>
      </div>`;
    }).join('');
  } else if(condEl){
    condEl.innerHTML = '<div class="pbi-empty" style="font-size:11px">Sin mobiliario registrado</div>';
  }

  // Tabla mobiliario que requiere atención (regular + deteriorado + baja)
  const mobAtenc = mob
    .filter(m=>m.condicion==='regular'||m.condicion==='deteriorado'||m.condicion==='baja')
    .sort((a,b)=>{
      const ord={baja:0,deteriorado:1,regular:2};
      return (ord[a.condicion]||3)-(ord[b.condicion]||3);
    });
  const tblMob = el('pbi-tbl-mob');
  if(tblMob){
    tblMob.innerHTML = mobAtenc.length
      ? mobAtenc.slice(0,10).map(m=>`<tr>
          <td class="pbi-code">${_escHtml(m.codigo||'—')}</td>
          <td style="font-weight:600;font-size:11px">${_escHtml(m.nombre||'')}</td>
          <td style="font-size:11px">${_escHtml(m.tipo||'—')}</td>
          <td><span class="badge" style="background:${m.condicion==='deteriorado'?'#E07B3922':m.condicion==='baja'?'#9CA3AF22':'#E8A80022'};color:${m.condicion==='deteriorado'?'#E07B39':m.condicion==='baja'?'#6B7280':'#E8A800'}">${_escHtml(m.condicion)}</span></td>
          <td style="font-size:11px">${_escHtml(m.ubicacion||'—')}</td>
        </tr>`).join('')
      : '<tr><td colspan="5" class="pbi-empty">Todo el mobiliario está en buen estado ✅</td></tr>';
  }
}

// ── Canvas: barras horas con líneas por usuario ──────────────
function pbiDrawHoras(id, data, labels, topUsers, uColors){
  const canvas=document.getElementById(id);if(!canvas)return;
  const W=canvas.parentElement?canvas.parentElement.offsetWidth:500,H=140;
  canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');ctx.clearRect(0,0,W,H);
  if(!data||!data.length)return;
  const max=Math.max(...data,...(topUsers.flatMap(u=>{const g=[];for(let i=0;i<24;i+=2)g.push(u.horas[i]+(u.horas[i+1]||0));return g;})),1);
  const n=data.length;
  const padL=8,padR=8,padT=10,padB=20;
  const slotW=(W-padL-padR)/n;
  const barW=Math.max(6,slotW*.55);
  const getY=v=>H-padB-Math.round((v/max)*(H-padT-padB));
  // Grid lines
  ctx.strokeStyle='#E5E7EB';ctx.lineWidth=.7;
  [.25,.5,.75,1].forEach(f=>{
    const y=H-padB-Math.round(f*(H-padT-padB));
    ctx.beginPath();ctx.moveTo(padL,y);ctx.lineTo(W-padR,y);ctx.stroke();
    ctx.fillStyle='#9CA3AF';ctx.font='8px Arial';ctx.textAlign='right';
    ctx.fillText(Math.round(f*max),padL-1,y+3);
  });
  // Bars (total)
  const peakIdx=data.indexOf(Math.max(...data));
  data.forEach((v,i)=>{
    if(!v)return;
    const x=padL+i*slotW+(slotW-barW)/2;
    const bh=Math.max(2,Math.round((v/max)*(H-padT-padB)));
    const y=H-padB-bh;
    ctx.fillStyle=i===peakIdx?'#1B3A6B':'#D1D5DB';
    ctx.fillRect(x,y,barW,bh);
    if(i===peakIdx&&v>0){
      ctx.fillStyle='#1B3A6B';ctx.font='bold 9px Arial';ctx.textAlign='center';
      ctx.fillText(v,x+barW/2,y-2);
    }
  });
  // Lines per top user
  topUsers.forEach((u,ui)=>{
    const userG=[];for(let i=0;i<24;i+=2)userG.push(u.horas[i]+(u.horas[i+1]||0));
    ctx.strokeStyle=uColors[ui];ctx.lineWidth=2;ctx.setLineDash([]);
    ctx.beginPath();let started=false;
    userG.forEach((v,i)=>{
      const x=padL+i*slotW+slotW/2;
      const y=getY(v);
      if(!started){ctx.moveTo(x,y);started=true;}else ctx.lineTo(x,y);
    });
    ctx.stroke();
    // Dots
    userG.forEach((v,i)=>{
      if(!v)return;
      const x=padL+i*slotW+slotW/2;
      ctx.beginPath();ctx.arc(x,getY(v),3,0,Math.PI*2);
      ctx.fillStyle=uColors[ui];ctx.fill();
    });
  });
  // Labels
  data.forEach((v,i)=>{
    const x=padL+i*slotW+slotW/2;
    ctx.fillStyle='#9CA3AF';ctx.font='8px Arial';ctx.textAlign='center';
    ctx.fillText(labels[i],x,H-4);
  });
}

// ── Canvas: distribución barras agrupadas ────────────────────
function pbiDrawDist(id, cats, catColors, prios, prioColors){
  const canvas=document.getElementById(id);if(!canvas)return;
  const W=canvas.parentElement?canvas.parentElement.offsetWidth:500,H=140;
  canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');ctx.clearRect(0,0,W,H);
  const padL=8,padR=8,padT=10,padB=22;
  // Two groups: estados + prioridades
  const vals1=cats.map(e=>tickets.filter(t=>t.estado===e).length);
  const vals2=prios.map(p=>tickets.filter(t=>t.prior===p&&t.estado!=='eliminado').length);
  const allVals=[...vals1,...vals2];
  const max=Math.max(...allVals,1);
  const getY=v=>H-padB-Math.round((v/max)*(H-padT-padB));
  // Grid
  ctx.strokeStyle='#E5E7EB';ctx.lineWidth=.7;
  [.5,1].forEach(f=>{
    const y=H-padB-Math.round(f*(H-padT-padB));
    ctx.beginPath();ctx.moveTo(padL,y);ctx.lineTo(W-padR,y);ctx.stroke();
  });
  const totalBars=cats.length+prios.length+1;// +1 gap
  const barW=Math.max(14,((W-padL-padR)/totalBars)*.8);
  const gap=(W-padL-padR)/totalBars;
  // Group 1: estados
  cats.forEach((e,i)=>{
    const v=vals1[i];
    const x=padL+i*gap;
    const bh=Math.max(2,Math.round((v/max)*(H-padT-padB)));
    const y=H-padB-bh;
    ctx.fillStyle=catColors[i];
    ctx.fillRect(x,y,barW,bh);
    ctx.fillStyle='#374151';ctx.font='bold 9px Arial';ctx.textAlign='center';
    if(v>0)ctx.fillText(v,x+barW/2,y-2);
    ctx.fillStyle='#9CA3AF';ctx.font='8px Arial';
    ctx.fillText(e.substring(0,7),x+barW/2,H-5);
  });
  // Gap separator
  const gapX=padL+cats.length*gap+gap*.4;
  ctx.strokeStyle='#E5E7EB';ctx.setLineDash([3,3]);ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(gapX,padT);ctx.lineTo(gapX,H-padB);ctx.stroke();
  ctx.setLineDash([]);
  // Group 2: prioridades
  prios.forEach((p,i)=>{
    const v=vals2[i];
    const x=padL+(cats.length+1+i)*gap;
    const bh=Math.max(2,Math.round((v/max)*(H-padT-padB)));
    const y=H-padB-bh;
    ctx.fillStyle=prioColors[i];
    ctx.fillRect(x,y,barW,bh);
    ctx.fillStyle='#374151';ctx.font='bold 9px Arial';ctx.textAlign='center';
    if(v>0)ctx.fillText(v,x+barW/2,y-2);
    ctx.fillStyle='#9CA3AF';ctx.font='8px Arial';
    ctx.fillText(p.substring(0,7),x+barW/2,H-5);
  });
}


function filterA(f,el){filtroA=f;document.querySelectorAll('#filter-row-estado .tab-btn').forEach(b=>b.classList.remove('on'));el.classList.add('on');renderActivos();}
function filterTipo(f,el){filtroTipo=f;document.querySelectorAll('#filter-row-tipo .tab-btn').forEach(b=>b.classList.remove('on'));el.classList.add('on');renderActivos();}
function filterT(f,el){filtroT=f;document.querySelectorAll('#pnl-tickets .tab-btn').forEach(b=>b.classList.remove('on'));el.classList.add('on');renderTickets();}
function filterAud(f,el){filtroAud=f;document.querySelectorAll('#pnl-auditoria .tab-btn').forEach(b=>b.classList.remove('on'));el.classList.add('on');renderAudit();}
function renderAll(){renderDash();renderActivos();renderTickets();populateSuggestions();renderKanban();renderAudit();}


// ═══════════════════════════════════════════════════════════════════════
// MÓDULO DE REPORTES
// ═══════════════════════════════════════════════════════════════════════
let repActual = '';
let repDatosActuales = [];

function initReportes(){
  document.getElementById('rep-tipo').value='';
  document.getElementById('rep-filtros').innerHTML='';
  document.getElementById('btn-csv').style.display='none';
  document.getElementById('btn-pdf').style.display='none';
  document.getElementById('rep-content').innerHTML=`
    <div style="text-align:center;padding:60px 20px;color:var(--text3);">
      <div style="font-size:40px;margin-bottom:12px;">📊</div>
      <div style="font-size:14px;font-weight:600;color:var(--text2);margin-bottom:6px;">Selecciona un tipo de reporte</div>
      <div style="font-size:12px;">Los reportes se generan en tiempo real desde Google Sheets</div>
    </div>`;
}

function cambiarReporte(tipo){
  repActual=tipo;
  const filtros=document.getElementById('rep-filtros');
  filtros.innerHTML='';
  document.getElementById('btn-csv').style.display='none';
  document.getElementById('btn-pdf').style.display='none';
  if(!tipo){initReportes();return;}

  // Filtros dinámicos por tipo de reporte
  if(tipo==='mobiliario_inv'){
    // Generar opciones dinámicas desde los datos actuales
    const deptosMob = [...new Set(mobiliario.filter(m=>m.estado!=='eliminado').map(m=>m.depto).filter(Boolean))].sort();
    const ubicsMob  = [...new Set(mobiliario.filter(m=>m.estado!=='eliminado').map(m=>m.ubicacion).filter(Boolean))].sort();
    filtros.innerHTML = `
      <select class="f-sel" id="fil-mob-rep-condicion" data-change="generarReporte" style="min-width:160px;">
        <option value="">Todas las condiciones</option>
        <option value="bueno">✅ Bueno</option>
        <option value="regular">🟡 Regular</option>
        <option value="deteriorado">🔴 Deteriorado</option>
        <option value="baja">⬛ Dado de baja</option>
      </select>
      <select class="f-sel" id="fil-mob-rep-tipo" data-change="generarReporte" style="min-width:140px;">
        <option value="">Todos los tipos</option>
        <option>Silla</option><option>Escritorio</option><option>Mesa</option>
        <option>Pizarra</option><option>Locker</option><option>Estante</option>
        <option>Armario</option><option>Otro</option>
      </select>
      <select class="f-sel" id="fil-mob-rep-depto" data-change="generarReporte" style="min-width:160px;">
        <option value="">Todos los departamentos</option>
        ${deptosMob.map(d=>`<option value="${_escHtml(d)}">${_escHtml(d)}</option>`).join('')}
      </select>
      <select class="f-sel" id="fil-mob-rep-ubic" data-change="generarReporte" style="min-width:160px;">
        <option value="">Todas las ubicaciones</option>
        ${ubicsMob.map(u=>`<option value="${_escHtml(u)}">${_escHtml(u)}</option>`).join('')}
      </select>`;
    document.getElementById('btn-csv').style.display='inline-flex';
    document.getElementById('btn-pdf').style.display='inline-flex';
    generarReporte();
    return;
  }
  if(tipo==='inventario'){
    // Generar opciones de tipo dinámicamente desde los datos
    const tiposEnUso=[...new Set(activos.filter(a=>a.estado!=='eliminado').map(a=>a.tipo||'Otro'))].sort();
    filtros.innerHTML=`
      <select class="f-sel" id="fil-tipo-inv" data-change="generarReporte" style="max-width:200px">
        <option value="">Todos los tipos</option>
        ${tiposEnUso.map(t=>`<option value="${_escHtml(t)}">${_escHtml(TIPO_ICON[t]||'📦')} ${_escHtml(t)}</option>`).join('')}
      </select>
      <select class="f-sel" id="fil-depto-inv" data-change="generarReporte" style="max-width:200px">
        <option value="">Todos los departamentos</option>
        ${[...new Set(activos.map(a=>a.depto||'Sin departamento'))].sort().map(d=>`<option>${_escHtml(d)}</option>`).join('')}
      </select>`;
  }
  if(tipo==='garantia'){
    filtros.innerHTML=`<select class="f-sel" id="fil-dias" data-change="generarReporte" style="max-width:200px"><option value="30">Vence en 30 días</option><option value="60">Vence en 60 días</option><option value="90" selected>Vence en 90 días</option><option value="180">Vence en 180 días</option><option value="365">Vence en 1 año</option></select>
      <select class="f-sel" id="fil-garantia-cat" data-change="generarReporte" style="max-width:200px">
        <option value="todos">Equipos y licencias</option>
        <option value="licencias">🔑 Solo licencias registradas como activo individual</option>
        <option value="equipos">Solo equipos (hardware)</option>
      </select>`;
  }
  if(tipo==='depto'){
    const deptos=[...new Set(activos.map(a=>a.depto||'Sin departamento'))].filter(Boolean).sort();
    filtros.innerHTML=`<select class="f-sel" id="fil-depto" data-change="generarReporte" style="max-width:200px"><option value="">Todos los departamentos</option>${deptos.map(d=>`<option>${_escHtml(d)}</option>`).join('')}</select>`;
  }
  if(tipo==='hojavida'){
    const opts=activos.filter(a=>a.estado!=='eliminado').map(a=>`<option value="${_escHtml(a.codigo)}">${_escHtml(a.codigo)} — ${_escHtml(a.nombre||'')}</option>`).join('');
    filtros.innerHTML=`<select class="f-sel" id="fil-activo" data-change="generarReporte" style="max-width:280px"><option value="">— Selecciona un activo —</option>${opts}</select>`;
  }
  if(tipo==='tickets'||tipo==='tickets_supervision'){
    // Áreas únicas desde activos (para trazabilidad área → tickets)
    const areasUnicas=[...new Set(activos.map(a=>a.depto||'Sin departamento'))].sort();
    filtros.innerHTML=`
      <input class="f-inp" type="date" id="fil-desde" data-change="generarReporte" style="max-width:150px" placeholder="Desde">
      <input class="f-inp" type="date" id="fil-hasta" data-change="generarReporte" style="max-width:150px" placeholder="Hasta">
      <select class="f-sel" id="fil-resp" data-change="generarReporte" style="max-width:180px">
        <option value="">Todos los responsables</option>
        ${[...new Set(tickets.map(t=>t.resp||'—'))].sort().map(r=>`<option>${_escHtml(r)}</option>`).join('')}
      </select>
      <select class="f-sel" id="fil-area" data-change="generarReporte" style="max-width:180px">
        <option value="">Todas las áreas</option>
        ${areasUnicas.map(a=>`<option>${_escHtml(a)}</option>`).join('')}
      </select>
      <select class="f-sel" id="fil-tipo-tkt" data-change="generarReporte" style="max-width:160px">
        <option value="">Todos los tipos</option>
        <option value="incidencia">Incidencia</option>
        <option value="mantenimiento">Mantenimiento</option>
        <option value="solicitud">Solicitud</option>
        <option value="tarea">Tarea</option>
      </select>`;
  }
  if(tipo==='trazabilidad'){
    const personasUnicas=[...new Set([
      ...activos.map(a=>a.asignado||'Sin asignar'),
      ...activos.flatMap(a=>(a.historial||[]).filter(h=>h.tipo==='Reasignación').flatMap(h=>[h.asignadoAntes,h.asignadoNuevo]))
    ].filter(Boolean))].sort();
    filtros.innerHTML=`
      <select class="f-sel" id="fil-persona" data-change="generarReporte" style="max-width:220px">
        <option value="">— Selecciona una persona —</option>
        ${personasUnicas.map(p=>`<option value="${_escHtml(p)}">${_escHtml(p)}</option>`).join('')}
      </select>`;
  }
  if(tipo==='mantenimientos'){
    const deptosMant=[...new Set(activos.map(a=>a.depto||'Sin departamento'))].sort();
    filtros.innerHTML=`
      <input type="date" class="f-inp" id="fil-desde" data-change="generarReporte" style="max-width:148px" title="Desde">
      <input type="date" class="f-inp" id="fil-hasta" data-change="generarReporte" style="max-width:148px" title="Hasta">
      <select class="f-sel" id="fil-area-mant" data-change="generarReporte" style="max-width:200px">
        <option value="">Todos los departamentos</option>
        ${deptosMant.map(d=>`<option value="${_escHtml(d)}">${_escHtml(d)}</option>`).join('')}
      </select>
      <select class="f-sel" id="fil-tipo-mant" data-change="generarReporte" style="max-width:180px">
        <option value="">Todos los tipos</option>
        <option>Entrega de equipo</option>
        <option>Preventivo</option><option>Correctivo</option>
        <option>Daño reportado</option>
        <option>Actualización</option><option>Limpieza</option>
        <option>Reparación</option><option>Inspección</option>
        <option>Entrada a Mantenimiento</option><option>Salida de Mantenimiento</option>
      </select>`;
  }
  generarReporte();
}

function generarReporte(){
  const tipo=repActual;
  if(!tipo)return;
  document.getElementById('btn-csv').style.display='inline-block';
  document.getElementById('btn-pdf').style.display='inline-block';
  const content=document.getElementById('rep-content');
  const ahora=new Date().toLocaleString('es-PA',{dateStyle:'short',timeStyle:'short'});

  if(tipo==='inventario') repInventarioGeneral(content, ahora);
  else if(tipo==='depto') repPorDepartamento(content, ahora);
  else if(tipo==='garantia') repGarantias(content, ahora);
  else if(tipo==='hojavida') repHojaVida(content, ahora);
  else if(tipo==='tickets') repTickets(content, ahora);
  else if(tipo==='tickets_supervision') repTicketsSupervision(content, ahora);
  else if(tipo==='mantenimientos') repMantenimientos(content, ahora);
  else if(tipo==='trazabilidad') repTrazabilidad(content, ahora);
  else if(tipo==='mobiliario_inv') repMobiliarioInventario(content, ahora);
  else if(tipo==='activos_espacio') repActivosPorEspacio(content, ahora);
  else if(tipo==='activos_persona') repActivosPorPersona(content, ahora);
  else if(tipo==='danos') repDanos(content, ahora);
}

// ── REPORTE 1: INVENTARIO GENERAL ──────────────────────────────────
function repInventarioGeneral(el, ts){
  // Aplicar filtros de tipo y departamento si están activos
  const filTipo = document.getElementById('fil-tipo-inv')?.value || '';
  const filDepto = document.getElementById('fil-depto-inv')?.value || '';
  let lista = activos.filter(a=>a.estado!=='eliminado');
  if(filTipo) lista = lista.filter(a=>a.tipo===filTipo);
  if(filDepto) lista = lista.filter(a=>(a.depto||'Sin departamento')===filDepto);
  const valTotal=lista.reduce((s,a)=>s+calcDepre(a),0);
  const porEstado=s=>lista.filter(a=>a.estado===s).length;
  repDatosActuales=lista;
  el.innerHTML=`
    <div class="rep-header">
      <div><div class="rep-title">Reporte general de inventario</div><div class="rep-meta">Generado: ${_escHtml(ts)} · Total: ${lista.length} activos</div></div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v">${lista.length}</div><div class="rep-kpi-l">Total activos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#3B6D11">$${_escHtml(valTotal.toLocaleString())}</div><div class="rep-kpi-l">Valor depreciado total</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#BA7517">${_escHtml(porEstado('mantenimiento'))}</div><div class="rep-kpi-l">En mantenimiento</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#791F1F">${_escHtml(porEstado('baja'))}</div><div class="rep-kpi-l">En descarte</div></div>
    </div>
    <div class="rep-section">
      <div class="rep-sec-title">Detalle de activos</div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Marca / Modelo</th><th>S/N</th><th>Asignado a</th><th>Departamento</th><th>Ubicación</th><th>Estado</th><th>Compra</th><th>Garantía</th><th>Valor original</th><th>Valor actual</th></tr></thead>
        <tbody>${lista.map(a=>`<tr>
          <td class="code-cell">${_escHtml(a.codigo)}</td>
          <td style="font-weight:600">${_escHtml(a.nombre||'')}</td>
          <td>${_escHtml(a.tipo)}</td>
          <td>${_escHtml(a.marca||'—')} ${_escHtml(a.modelo||'')}</td>
          <td class="code-cell">${_escHtml(a.serial||'—')}</td>
          <td>${_escHtml(a.asignado||'—')}</td>
          <td>${_escHtml(a.depto||'—')}</td>
          <td>${_escHtml(a.ubicacion||'—')}</td>
          <td><span class="badge s-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span></td>
          <td style="font-size:10px">${_escHtml(fmtFecha(a.compra))}</td>
          <td style="font-size:10px;color:${_escHtml(garantiaColor(a.garantia))}">${_escHtml(fmtFecha(a.garantia))}</td>
          <td style="color:var(--text2)">$${_escHtml((a.valor||0).toLocaleString())}</td>
          <td>
            <span style="font-weight:700;color:#3B6D11">$${_escHtml(calcDepre(a).toLocaleString())}</span>
            ${a.valor&&calcDepre(a)<a.valor?`<div style="font-size:9px;color:var(--text3)">-$${_escHtml(((a.valor||0)-calcDepre(a)).toLocaleString())} deprec.</div>`:''}
          </td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
}

// ── REPORTE 2: POR DEPARTAMENTO ────────────────────────────────────
function repPorDepartamento(el, ts){
  const filDepto=document.getElementById('fil-depto')?.value||'';
  let lista=activos.filter(a=>a.estado!=='eliminado');
  if(filDepto) lista=lista.filter(a=>(a.depto||'Sin departamento')===filDepto);
  const deptos={};
  lista.forEach(a=>{const d=a.depto||'Sin departamento';if(!deptos[d])deptos[d]=[];deptos[d].push(a);});
  repDatosActuales=lista;
  el.innerHTML=`
    <div class="rep-header">
      <div><div class="rep-title">Activos por departamento${_escHtml(filDepto?' — '+filDepto:'')}</div><div class="rep-meta">Generado: ${_escHtml(ts)} · ${lista.length} activos</div></div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v">${Object.keys(deptos).length}</div><div class="rep-kpi-l">Departamentos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${lista.length}</div><div class="rep-kpi-l">Total activos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#3B6D11">$${_escHtml(lista.reduce((s,a)=>s+calcDepre(a),0).toLocaleString())}</div><div class="rep-kpi-l">Valor total</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${lista.filter(a=>a.estado==='mantenimiento').length}</div><div class="rep-kpi-l">En mantenimiento</div></div>
    </div>
    ${Object.entries(deptos).map(([dept,items])=>`
      <div class="rep-section">
        <div class="rep-sec-title">${_escHtml(dept)} (${items.length} activos · $${_escHtml(items.reduce((s,a)=>s+calcDepre(a),0).toLocaleString())} valor actual)</div>
        <div class="tbl-wrap"><table>
          <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Asignado a</th><th>Estado</th><th>Garantía</th><th>Valor actual</th></tr></thead>
          <tbody>${items.map(a=>`<tr>
            <td class="code-cell">${_escHtml(a.codigo)}</td>
            <td style="font-weight:600">${_escHtml(a.nombre||'')}</td>
            <td>${_escHtml(a.tipo)}</td>
            <td>${_escHtml(a.asignado||'—')}</td>
            <td><span class="badge s-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span></td>
            <td style="color:${_escHtml(garantiaColor(a.garantia))};font-size:10px">${_escHtml(fmtFecha(a.garantia))}</td>
            <td>
              <span style="font-weight:700;color:#3B6D11">$${_escHtml(calcDepre(a).toLocaleString())}</span>
              <div style="font-size:9px;color:var(--text3)">orig: $${_escHtml((a.valor||0).toLocaleString())}</div>
            </td>
          </tr>`).join('')}</tbody>
        </table></div>
      </div>`).join('')}`;
}

// ── REPORTE 3: GARANTÍAS ───────────────────────────────────────────
function repGarantias(el, ts){
  const dias=parseInt(document.getElementById('fil-dias')?.value||90);
  const cat=document.getElementById('fil-garantia-cat')?.value||'todos';
  const filtroCat = a => cat==='licencias' ? a.tipo==='Software' : cat==='equipos' ? a.tipo!=='Software' : true;
  const hoy=new Date();
  const limite=new Date(hoy.getTime()+dias*24*3600*1000);
  const lista=activos.filter(a=>{
    if(a.estado==='eliminado'||!a.garantia||a.garantia==='—')return false;
    if(!filtroCat(a))return false;
    const g=new Date(a.garantia);
    return g>=hoy && g<=limite;
  }).sort((a,b)=>new Date(a.garantia)-new Date(b.garantia));
  const vencidas=activos.filter(a=>{
    if(!a.garantia||a.garantia==='—')return false;
    if(!filtroCat(a))return false;
    return new Date(a.garantia)<hoy && a.estado!=='eliminado';
  });
  const tituloRep = cat==='licencias' ? '🔑 Licencias de software próximas a vencer' : cat==='equipos' ? 'Garantías de equipos próximas a vencer' : 'Garantías y licencias próximas a vencer';
  repDatosActuales=[...vencidas,...lista];
  el.innerHTML=`
    <div class="rep-header">
      <div><div class="rep-title">${_escHtml(tituloRep)} — ${_escHtml(dias)} días</div><div class="rep-meta">Generado: ${_escHtml(ts)} · 📧 Alertas automáticas activas si el administrador activó el envío diario en Configuración</div></div>
    </div>
    <div style="background:#FFFBEB;border:1px solid #FDE68A;border-radius:6px;padding:8px 12px;font-size:11px;color:#92400E;margin-bottom:12px;">
      💡 Este reporte muestra garantías de equipos. Si compraste licencias <b>por paquete</b> (una licencia instalada en varios equipos), regístralas y consulta sus vencimientos en <span style="cursor:pointer;text-decoration:underline;font-weight:600" data-act="goNav" data-arg="licencias">🔑 Licencias</span> — ese módulo también envía las alertas automáticas por correo.
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#791F1F">${vencidas.length}</div><div class="rep-kpi-l">Ya vencidas</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#BA7517">${lista.length}</div><div class="rep-kpi-l">Vencen en ${_escHtml(dias)} días</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${activos.filter(a=>filtroCat(a)&&a.garantia&&a.garantia!=='—'&&new Date(a.garantia)>limite&&a.estado!=='eliminado').length}</div><div class="rep-kpi-l">Vigentes</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${activos.filter(a=>filtroCat(a)&&(!a.garantia||a.garantia==='—')&&a.estado!=='eliminado').length}</div><div class="rep-kpi-l">Sin fecha registrada</div></div>
    </div>
    ${vencidas.length?`<div class="rep-section">
      <div class="rep-sec-title" style="color:#791F1F">⚠ Garantías ya vencidas (${vencidas.length})</div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Asignado a</th><th>Depto</th><th>Garantía venció</th><th>Días vencida</th></tr></thead>
        <tbody>${vencidas.map(a=>{const dias=Math.floor((hoy-new Date(a.garantia))/(24*3600*1000));return`<tr>
          <td class="code-cell">${_escHtml(a.codigo)}</td><td style="font-weight:600">${_escHtml(a.nombre||'')}</td><td>${_escHtml(a.tipo)}</td>
          <td>${_escHtml(a.asignado||'—')}</td><td>${_escHtml(a.depto||'—')}</td>
          <td style="color:#791F1F;font-weight:600">${_escHtml(fmtFecha(a.garantia))}</td>
          <td style="color:#791F1F">Hace ${_escHtml(dias)} días</td>
        </tr>`;}).join('')}</tbody>
      </table></div>
    </div>`:''}
    <div class="rep-section">
      <div class="rep-sec-title">Vencen en los próximos ${_escHtml(dias)} días (${lista.length})</div>
      ${lista.length?`<div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Asignado a</th><th>Depto</th><th>Garantía hasta</th><th>Días restantes</th></tr></thead>
        <tbody>${lista.map(a=>{const dr=Math.floor((new Date(a.garantia)-hoy)/(24*3600*1000));return`<tr>
          <td class="code-cell">${_escHtml(a.codigo)}</td><td style="font-weight:600">${_escHtml(a.nombre||'')}</td><td>${_escHtml(a.tipo)}</td>
          <td>${_escHtml(a.asignado||'—')}</td><td>${_escHtml(a.depto||'—')}</td>
          <td style="color:#BA7517;font-weight:600">${_escHtml(fmtFecha(a.garantia))}</td>
          <td style="color:${dr<=30?'#791F1F':'#BA7517'};font-weight:600">${_escHtml(dr)} días</td>
        </tr>`;}).join('')}</tbody>
      </table></div>`:'<div class="empty-c">No hay garantías próximas a vencer en este período.</div>'}
    </div>`;
}

// ── REPORTE 4: HOJA DE VIDA ────────────────────────────────────────
function repHojaVida(el, ts){
  const cod=document.getElementById('fil-activo')?.value||'';
  if(!cod){el.innerHTML='<div class="empty-c" style="padding:40px">Selecciona un activo para ver su hoja de vida completa.</div>';return;}
  const a=activos.find(x=>x.codigo===cod);
  if(!a){el.innerHTML='<div class="empty-c">Activo no encontrado.</div>';return;}
  const tks=tickets.filter(t=>t.activoId===cod||t.activoId===a.id);
  const mants=(a.historial||[]).filter(h=>h.tipo!=='Creación'&&h.tipo!=='Ticket vinculado'&&h.tipo!=='Edición'&&h.tipo!=='Eliminación lógica');
  const costTotal=mants.reduce((s,m)=>s+(parseFloat(m.costo)||0),0);
  repDatosActuales=[a];
  el.innerHTML=`
    <div class="rep-header">
      <div><div class="rep-title">Hoja de vida — ${_escHtml(a.codigo)}: ${_escHtml(a.nombre||'')}</div><div class="rep-meta">Generado: ${_escHtml(ts)} · ${_escHtml(a.tipo)} · ${_escHtml(a.marca||'')} ${_escHtml(a.modelo||'')}</div></div>
      <span class="badge s-${_escHtml(a.estado)}" style="font-size:12px;padding:4px 12px">${_escHtml(a.estado)}</span>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v">$${_escHtml((a.valor||0).toLocaleString())}</div><div class="rep-kpi-l">Valor de compra</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#3B6D11">$${_escHtml(calcDepre(a).toLocaleString())}</div>
          <div class="rep-kpi-l">Valor actual</div>
          <div style="font-size:9px;color:var(--text3);margin-top:2px">Dep. lineal · ${_escHtml(a.vida||3)} años</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#BA7517">$${_escHtml(costTotal.toLocaleString())}</div><div class="rep-kpi-l">Costo mantenimientos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${tks.length}</div><div class="rep-kpi-l">Tickets generados</div></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
      <div class="rep-section">
        <div class="rep-sec-title">Información del activo</div>
        ${[['Código',a.codigo],['Tipo',a.tipo],['Marca / Modelo',(a.marca||'—')+' '+(a.modelo||'')],['Número de serie',a.serial||'—'],['Ubicación física',a.ubicacion||'—'],['Asignado a',(a.asignado||'—')+(a.asignadoEmail?' — 📧 '+a.asignadoEmail:'')+(a.asignadoCargo?' ('+a.asignadoCargo+')':'')],['Departamento',a.depto||'—'],['Fecha de compra',a.compra||'—'],['Garantía hasta',fmtFecha(a.garantia)],['Vida útil',(a.vida||3)+' años'],['Observaciones',a.obs||'—']].map(([k,v])=>`
          <div style="display:flex;gap:8px;padding:5px 0;border-bottom:1px solid var(--border);font-size:12px">
            <span style="color:var(--text3);width:140px;flex-shrink:0">${_escHtml(k)}</span>
            <span style="font-weight:500;color:var(--text)">${_escHtml(v)}</span>
          </div>`).join('')}
      </div>
      <div class="rep-section">
        <div class="rep-sec-title">Tickets vinculados (${tks.length})</div>
        ${tks.length?tks.map(t=>`<div style="padding:6px 0;border-bottom:1px solid var(--border);font-size:12px">
          <div style="display:flex;gap:6px;align-items:center;margin-bottom:3px">
            <span class="code-cell">${_escHtml(t.codigo)}</span>
            <span class="badge s-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span>
            <span class="badge s-${_escHtml(t.prior)}">${_escHtml(t.prior)}</span>
          </div>
          <div style="font-weight:500">${_escHtml(t.titulo)}</div>
          <div style="color:var(--text3);font-size:10px">${_escHtml(t.resp||'—')} · ${renderDead(t.dead)} · Avance: ${_escHtml(t.avance||0)}%</div>
        </div>`).join(''):'<div class="empty-c">Sin tickets vinculados</div>'}
      </div>
    </div>
    <div class="rep-section" style="margin-bottom:12px">
      <div class="rep-sec-title">🔑 Licencias de software instaladas en este equipo (${(typeof licenciasDeActivo==='function'?licenciasDeActivo(a.codigo):[]).length})</div>
      ${(()=>{
        const lics = typeof licenciasDeActivo==='function' ? licenciasDeActivo(a.codigo) : [];
        if(!lics.length) return '<div class="empty-c">Sin licencias registradas para este equipo. Se registran desde el módulo 🔑 Licencias.</div>';
        return `<div class="tbl-wrap"><table>
          <thead><tr><th>Código</th><th>Licencia</th><th>Proveedor</th><th>Vence</th><th>Estado</th></tr></thead>
          <tbody>${lics.map(l=>{
            const vc = l.estado==='cancelada'?'cancelada':_licVencComputado(l);
            const vcLabel = {activo:'Vigente',vencida:'⛔ Vencida',sin_fecha:'Sin fecha',cancelada:'Cancelada'}[vc];
            return `<tr>
              <td class="code-cell">${_escHtml(l.codigo)}</td>
              <td style="font-weight:600">${_escHtml(l.nombre||'')}</td>
              <td>${_escHtml(l.proveedor||'—')}</td>
              <td style="font-size:11px">${_escHtml(l.fechaVencimiento||'—')}</td>
              <td><span class="badge">${_escHtml(vcLabel)}</span></td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>`;
      })()}
    </div>
    <div class="rep-section">
      <div class="rep-sec-title">Historial completo del activo (${(a.historial||[]).length} eventos)</div>
      <div class="vida-timeline">
        ${(a.historial||[]).map(h=>`<div class="vida-event">
          <div class="vida-dot ${_escHtml(h.color||'purple')}"></div>
          <div style="flex:1">
            <div style="font-size:12px;font-weight:600;color:var(--text)">${_escHtml(h.tipo||"")}</div>
            <div style="font-size:12px;color:var(--text2);margin-top:2px">${_escHtml(h.desc||"")}</div>
            <div style="font-size:10px;color:var(--text3);margin-top:2px">${_escHtml(fmtFechaPa(h.fecha,true))} · ${_escHtml(h.usuario||'—')}${_escHtml(h.tec&&h.tec!==h.usuario?' · Técnico: '+h.tec:'')}${_escHtml(h.costo?' · Costo: $'+h.costo:'')}</div>
          </div>
        </div>`).join('')}
      </div>
    </div>`;
}

// ── REPORTE 5: TICKETS ─────────────────────────────────────────────
function repTickets(el, ts){
  const desde=document.getElementById('fil-desde')?.value||'';
  const hasta=document.getElementById('fil-hasta')?.value||'';
  const resp=document.getElementById('fil-resp')?.value||'';
  const area=document.getElementById('fil-area')?.value||'';
  const tipoTkt=document.getElementById('fil-tipo-tkt')?.value||'';
  let lista=tickets.filter(t=>t.estado!=='eliminado');
  if(desde||hasta) lista=lista.filter(t=>fechaEnRango(t.fechaCreacion,desde,hasta));
  if(resp) lista=lista.filter(t=>t.resp===resp);
  if(tipoTkt) lista=lista.filter(t=>t.tipo===tipoTkt);
  // Filtrar por área — busca activos del área y filtra tickets vinculados a esos activos
  if(area){
    const activosDeArea=new Set(activos.filter(a=>(a.depto||'Sin departamento')===area).map(a=>a.codigo));
    // Incluir tickets vinculados a activos del área O cuyo activo asignado esté en el área
    lista=lista.filter(t=>{
      if(t.activoId && activosDeArea.has(t.activoId)) return true;
      // También buscar por nombre de activo vinculado
      const act=activos.find(a=>a.codigo===t.activoId);
      return act && (act.depto||'Sin departamento')===area;
    });
  }
  const cerrados=lista.filter(t=>t.estado==='cerrado').length;
  const abiertos=lista.filter(t=>t.estado!=='cerrado').length;
  const porResp={};lista.forEach(t=>{const r=t.resp||'—';if(!porResp[r])porResp[r]={total:0,cerrado:0,avance:0};porResp[r].total++;if(t.estado==='cerrado')porResp[r].cerrado++;porResp[r].avance+=t.avance||0;});
  repDatosActuales=lista;
  el.innerHTML=`
    <div class="rep-header">
      <div><div class="rep-title">Reporte de tickets${_escHtml(resp?' — '+resp:'')}</div><div class="rep-meta">Generado: ${_escHtml(ts)}${_escHtml(desde?' · Desde: '+desde:'')}${_escHtml(hasta?' · Hasta: '+hasta:'')}</div></div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v">${lista.length}</div><div class="rep-kpi-l">Total tickets</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#3B6D11">${_escHtml(cerrados)}</div><div class="rep-kpi-l">Cerrados</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#BA7517">${_escHtml(abiertos)}</div><div class="rep-kpi-l">Pendientes</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${_escHtml(lista.length?Math.round(lista.reduce((s,t)=>s+(t.avance||0),0)/lista.length):0)}%</div><div class="rep-kpi-l">Avance promedio</div></div>
    </div>
    <div class="rep-section" style="margin-bottom:12px">
      <div class="rep-sec-title">Resumen por responsable</div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Responsable</th><th>Total</th><th>Cerrados</th><th>Pendientes</th><th>Avance promedio</th><th>Cumplimiento</th></tr></thead>
        <tbody>${Object.entries(porResp).sort((a,b)=>b[1].total-a[1].total).map(([r,d])=>{
          const pct=Math.round(d.avance/d.total);
          const cum=Math.round(d.cerrado/d.total*100);
          return`<tr><td style="font-weight:600">${_escHtml(r)}</td><td>${_escHtml(d.total)}</td><td style="color:#3B6D11">${_escHtml(d.cerrado)}</td><td style="color:#BA7517">${d.total-d.cerrado}</td>
          <td><div class="prog-wrap"><div class="prog-bg"><div class="prog-f" style="width:${_escHtml(pct)}%"></div></div><span class="prog-t">${_escHtml(pct)}%</span></div></td>
          <td><span class="badge ${cum>=80?'s-activo':cum>=50?'s-importante':'s-urgente'}">${_escHtml(cum)}%</span></td></tr>`;}).join('')}
        </tbody>
      </table></div>
    </div>
    <div class="rep-section">
      <div class="rep-sec-title">Detalle de tickets (${lista.length})</div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Título</th><th>Activo</th><th>Responsable</th><th>Tipo</th><th>Prioridad</th><th>Estado</th><th>Avance</th><th>Deadline</th><th>Trazabilidad</th></tr></thead>
        <tbody>${lista.map(t=>`<tr>
          <td class="code-cell">${_escHtml(t.codigo)}</td>
          <td style="font-weight:600;max-width:160px">${_escHtml(t.titulo)}</td>
          <td style="font-size:10px">${_escHtml(t.activoNombre||'—')}</td>
          <td>${_escHtml(t.resp||'—')}</td>
          <td>${_escHtml(t.tipo||'—')}</td>
          <td><span class="badge s-${_escHtml(t.prior)}">${_escHtml(t.prior)}</span></td>
          <td><span class="badge s-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span></td>
          <td><div class="prog-wrap"><div class="prog-bg"><div class="prog-f" style="width:${_escHtml(t.avance||0)}%"></div></div><span class="prog-t">${_escHtml(t.avance||0)}%</span></div></td>
          <td style="font-size:10px;color:var(--text3)">${renderDead(t.dead)}</td>
          <td style="text-align:center;white-space:nowrap">
            <button class="act-btn" data-act="openTicketLectura" data-arg="${_escHtml(t.codigo)}" title="Ver historial completo (${_escHtml(t._histTotal||(t.historial||[]).length)} eventos)">
              👁 ${_escHtml(t._histTotal||(t.historial||[]).length)}
            </button>
            <button class="act-btn" data-act="imprimirExpedienteTicket" data-arg="${_escHtml(t.codigo)}" title="Generar expediente completo (historial + fotos)"><span class="nav-ico" style="width:12px;height:12px;display:inline-flex;vertical-align:middle"><svg viewBox="0 0 24 24"><path d="M6 2h9l5 5v15H6z"/><path d="M15 2v5h5"/></svg></span></button>
          </td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
}

// ── REPORTE 5b: TICKETS — SUPERVISIÓN (solo columnas de gestión) ────
// Reporte pensado para entregar a supervisión: sin gráficos ni resumen
// interno, solo el detalle completo de cada ticket (incluye descripción
// completa, sin truncar) para que quede constancia de lo atendido.
// Reutiliza los mismos filtros que "tickets" (fil-desde, fil-hasta,
// fil-resp, fil-area, fil-tipo-tkt) para no duplicar controles en la UI.

// El portal público de reportes le agrega al final de t.desc un bloque
// "--- Reportado por: Nombre (correo) | Ubicación: X | Departamento: Y ---"
// (ver SAGAE_portal_reportes.html). Ese bloque es necesario para que el
// backend identifique al reportador (getReportadorEmail/getReportadorNombre
// en Apps Script), así que NO se borra del dato guardado — solo se oculta
// aquí, al mostrar/exportar este reporte, porque supervisión pidió ver
// únicamente la descripción del problema.
function limpiarDescTicket(desc){
  if(!desc) return '—';
  return String(desc).replace(/\s*---\s*Reportado por:[\s\S]*?---\s*$/i,'').trim() || '—';
}

function repTicketsSupervision(el, ts){
  const desde=document.getElementById('fil-desde')?.value||'';
  const hasta=document.getElementById('fil-hasta')?.value||'';
  const resp=document.getElementById('fil-resp')?.value||'';
  const area=document.getElementById('fil-area')?.value||'';
  const tipoTkt=document.getElementById('fil-tipo-tkt')?.value||'';
  let lista=tickets.filter(t=>t.estado!=='eliminado');
  if(desde||hasta) lista=lista.filter(t=>fechaEnRango(t.fechaCreacion,desde,hasta));
  if(resp) lista=lista.filter(t=>t.resp===resp);
  if(tipoTkt) lista=lista.filter(t=>t.tipo===tipoTkt);
  if(area){
    const activosDeArea=new Set(activos.filter(a=>(a.depto||'Sin departamento')===area).map(a=>a.codigo));
    lista=lista.filter(t=>{
      if(t.activoId && activosDeArea.has(t.activoId)) return true;
      const act=activos.find(a=>a.codigo===t.activoId);
      return act && (act.depto||'Sin departamento')===area;
    });
  }
  repDatosActuales=lista;
  el.innerHTML=`
    <div class="rep-header">
      <div><div class="rep-title">Tickets — Reporte de supervisión${_escHtml(resp?' — '+resp:'')}</div>
      <div class="rep-meta">Generado: ${_escHtml(ts)}${_escHtml(desde?' · Desde: '+desde:'')}${_escHtml(hasta?' · Hasta: '+hasta:'')}${_escHtml(area?' · Área: '+area:'')}${_escHtml(tipoTkt?' · Tipo: '+tipoTkt:'')} · Total: ${lista.length} tickets</div></div>
    </div>
    <div class="rep-section">
      <div class="rep-sec-title">Detalle de tickets atendidos (${lista.length})</div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Título</th><th>Responsable</th><th>Tipo</th><th>Prioridad</th><th>Estado</th><th>Avance</th><th>Proyecto / Responsable</th><th>Descripción</th><th>Foto</th><th>Fecha de creación</th></tr></thead>
        <tbody>${lista.map(t=>`<tr>
          <td class="code-cell">${_escHtml(t.codigo)}</td>
          <td style="font-weight:600;max-width:160px">${_escHtml(t.titulo||'')}</td>
          <td>${_escHtml(t.resp||'—')}</td>
          <td>${_escHtml(t.tipo||'—')}</td>
          <td><span class="badge s-${_escHtml(t.prior)}">${_escHtml(t.prior)}</span></td>
          <td><span class="badge s-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span></td>
          <td><div class="prog-wrap"><div class="prog-bg"><div class="prog-f" style="width:${_escHtml(t.avance||0)}%"></div></div><span class="prog-t">${_escHtml(t.avance||0)}%</span></div></td>
          <td style="font-size:11px">${_escHtml(t.proy||'—')}</td>
          <td style="font-size:11px;max-width:260px;white-space:pre-wrap">${_escHtml(limpiarDescTicket(t.desc))}</td>
          <td>${t.foto&&t.foto!=='—'?`<a href="${_escHtml(_safeUrl(sanitizeHTML(t.foto)))}" target="_blank" title="Ver foto/doc" style="text-decoration:none">📎</a>`:'<span style="color:var(--text3);font-size:11px">—</span>'}</td>
          <td style="font-size:10px;color:var(--text3);white-space:nowrap">${_escHtml(t.fechaCreacion||'—')}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
}

// ── EXPORTAR — TICKETS SUPERVISIÓN A EXCEL REAL (.xlsx, no CSV) ─────
// A diferencia de exportCSV() (que genera un .csv de texto separado por
// comas), aquí se usa SheetJS para generar un libro .xlsx verdadero, con
// cada dato en su propia celda/columna, y una fila de encabezado con el
// filtro aplicado (responsable e institución/proyecto si corresponde).
function exportTicketsSupervisionExcel(){
  if(!repDatosActuales.length){alert('No hay datos para exportar.');return;}
  cargarSheetJS(()=>{
    const desde=document.getElementById('fil-desde')?.value||'';
    const hasta=document.getElementById('fil-hasta')?.value||'';
    const resp=document.getElementById('fil-resp')?.value||'';
    const area=document.getElementById('fil-area')?.value||'';
    const tipoTkt=document.getElementById('fil-tipo-tkt')?.value||'';
    const lista=repDatosActuales;

    // Institución/proyecto del encabezado: si el filtro está por un solo
    // responsable y todos sus tickets comparten el mismo proyecto, se
    // muestra ese valor; si hay varios, se indica "Varios".
    let institucionHdr='—';
    if(lista.length){
      const proys=[...new Set(lista.map(t=>t.proy||'—'))];
      institucionHdr = proys.length===1 ? proys[0] : 'Varios';
    }

    const filtrosTxt = [
      desde?('Desde: '+desde):null,
      hasta?('Hasta: '+hasta):null,
      area?('Área: '+area):null,
      tipoTkt?('Tipo: '+tipoTkt):null
    ].filter(Boolean).join('  ·  ') || 'Sin filtros adicionales';

    const encabezado = [
      ['SAGAE — Reporte de tickets para supervisión'],
      ['Responsable filtrado:', resp || 'Todos'],
      ['Proyecto / Institución:', institucionHdr],
      ['Filtros aplicados:', filtrosTxt],
      ['Generado:', new Date().toLocaleString('es-PA')],
      ['Total de tickets:', lista.length],
      [] // fila en blanco antes de la tabla
    ];

    const columnas=['CÓDIGO','TÍTULO','RESPONSABLE','TIPO','PRIORIDAD','ESTADO','AVANCE','PROYECTO / RESPONSABLE','DESCRIPCIÓN','FOTO','FECHA DE CREACIÓN'];
    const filas = lista.map(t=>[
      t.codigo||'',
      t.titulo||'',
      t.resp||'—',
      t.tipo||'',
      t.prior||'',
      t.estado||'',
      (t.avance||0)+'%',
      t.proy||'—',
      limpiarDescTicket(t.desc),
      t.foto&&t.foto!=='—'?t.foto:'',
      t.fechaCreacion||''
    ]);

    const aoa=[...encabezado, columnas, ...filas];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // Ancho de columnas legible — Descripción y Foto más anchas
    ws['!cols']=[{wch:12},{wch:28},{wch:18},{wch:14},{wch:12},{wch:12},{wch:9},{wch:22},{wch:50},{wch:30},{wch:18}];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tickets supervisión');
    const wbout = XLSX.write(wb, {bookType:'xlsx', type:'array'});
    const blob  = new Blob([wbout], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url   = URL.createObjectURL(blob);
    const a     = document.createElement('a');
    a.href=url; a.download=`SAGAE_tickets_supervision_${new Date().toISOString().slice(0,10)}.xlsx`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });
}

// Dispatcher del botón "⬇ CSV / Excel": envía cada reporte a su exportador
function exportReporte(){
  if(repActual==='tickets_supervision') exportTicketsSupervisionExcel();
  else exportCSV();
}

// ── REPORTE 6: MANTENIMIENTOS ──────────────────────────────────────

// ════════════════════════════════════════════════════════════════════
// REPORTE DE TRAZABILIDAD POR PERSONA ASIGNADA
// ════════════════════════════════════════════════════════════════════
function repTrazabilidad(el, ts){
  const persona = document.getElementById('fil-persona')?.value||'';
  if(!persona){
    el.innerHTML=`<div style="text-align:center;padding:60px 20px;color:var(--text3);">
      <div style="font-size:40px;margin-bottom:12px">👤</div>
      <div style="font-size:14px;font-weight:600;color:var(--text2);margin-bottom:6px">Selecciona una persona</div>
      <div style="font-size:12px">Ver todos los activos asignados y sus incidencias</div>
    </div>`;
    return;
  }
  repDatosActuales=[];

  // Activos ACTUALMENTE asignados a esta persona
  const activosActuales = activos.filter(a=>
    (a.asignado||'Sin asignar')===persona && a.estado!=='eliminado'
  );

  // Activos que ALGUNA VEZ estuvieron asignados a esta persona (historial de reasignaciones)
  const activosHistoricos = activos.filter(a=>
    a.estado!=='eliminado' &&
    (a.historial||[]).some(h=>h.tipo==='Reasignación' &&
      (h.asignadoAntes===persona || h.asignadoNuevo===persona))
  ).filter(a=>(a.asignado||'Sin asignar')!==persona); // excluir los que ya están en actuales

  const totalActivos = activosActuales.length + activosHistoricos.length;

  // Para cada activo — buscar tickets vinculados
  const getTicketsActivo = (cod) => tickets.filter(t=>t.activoId===cod && t.estado!=='eliminado');

  // Construir HTML de tarjeta por activo
  const renderActivoCard = (a, esActual) => {
    const tksVinculados = getTicketsActivo(a.codigo);
    const incidencias = tksVinculados.filter(t=>t.tipo==='incidencia');
    const cerrados = tksVinculados.filter(t=>t.estado==='cerrado');
    // Historial de reasignaciones de este activo
    const reasig = (a.historial||[]).filter(h=>h.tipo==='Reasignación');
    // Período en que estuvo con esta persona
    const reasigPersona = reasig.filter(h=>h.asignadoAntes===persona||h.asignadoNuevo===persona);
    const periodoHTML = reasigPersona.length > 0
      ? reasigPersona.map(r=>`<span style="font-size:10px;color:var(--text3)">${_escHtml(r.fecha||'')}: ${_escHtml(r.asignadoAntes)}→${_escHtml(r.asignadoNuevo)}</span>`).join('<br>')
      : (esActual?'<span style="font-size:10px;color:#1D9E75">Actualmente asignado</span>':'<span style="font-size:10px;color:var(--text3)">Sin datos de período</span>');

    return `<tr style="${esActual?'background:#F0FDF4':''}">
      <td class="code-cell">${_escHtml(a.codigo)}</td>
      <td style="font-weight:600">${_escHtml(a.nombre||'')}<div style="font-size:10px;color:var(--text3)">${_escHtml(a.marca||'')} ${_escHtml(a.modelo||'')}</div></td>
      <td>${_escHtml(TIPO_ICON[a.tipo]||'📦')} ${_escHtml(a.tipo)}</td>
      <td>${_escHtml(a.depto||'—')}</td>
      <td style="text-align:center">
        <span class="badge s-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span>
        ${esActual?'<div style="font-size:9px;color:#1D9E75;margin-top:2px">✓ Actual</div>':'<div style="font-size:9px;color:var(--text3);margin-top:2px">Histórico</div>'}
      </td>
      <td style="text-align:center">
        <span style="font-weight:700;font-size:14px;color:${tksVinculados.length>0?'#D85A30':'#64748B'}">${tksVinculados.length}</span>
        <div style="font-size:10px;color:var(--text3)">${incidencias.length} incid.</div>
      </td>
      <td style="text-align:center">
        <span style="font-weight:700;font-size:14px;color:#1D9E75">${cerrados.length}</span>
        <div style="font-size:10px;color:var(--text3)">${_escHtml(tksVinculados.length>0?Math.round(cerrados.length/tksVinculados.length*100)+'%':'—')}</div>
      </td>
      <td style="font-size:10px">${periodoHTML}</td>
    </tr>
    ${tksVinculados.length>0?`<tr style="background:#FAFBFD"><td colspan="8" style="padding:4px 16px 12px">
      <div style="font-size:11px;font-weight:600;color:var(--text2);margin-bottom:4px">Tickets vinculados a este activo:</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px">
        ${tksVinculados.map(t=>`<span style="background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:2px 8px;font-size:10px;color:var(--text2)">
          ${_escHtml(t.codigo)} · ${_escHtml(t.titulo.substring(0,40))}${t.titulo.length>40?'...':''} · <span class="badge s-${_escHtml(t.estado)}" style="font-size:9px">${_escHtml(t.estado)}</span>
        </span>`).join('')}
      </div>
    </td></tr>`:''}`;
  };

  el.innerHTML=`
    <div class="rep-header">
      <div>
        <div class="rep-title">👤 Trazabilidad — ${_escHtml(persona)}</div>
        <div class="rep-meta">Generado: ${_escHtml(ts)} · ${activosActuales.length} activos actuales · ${activosHistoricos.length} activos históricos${_escHtml((()=>{const p=Array.isArray(personas)?personas.find(x=>x.nombre===persona):null;return p?.email?' · 📧 '+p.email+(p.cargo?' · '+p.cargo:''):'';})())}</div>
      </div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#1D9E75">${activosActuales.length}</div><div class="rep-kpi-l">Activos actuales</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#64748B">${activosHistoricos.length}</div><div class="rep-kpi-l">Activos históricos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#D85A30">${_escHtml([...activosActuales,...activosHistoricos].reduce((s,a)=>s+getTicketsActivo(a.codigo).length,0))}</div><div class="rep-kpi-l">Total incidencias</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#1D9E75">${_escHtml([...activosActuales,...activosHistoricos].reduce((s,a)=>s+getTicketsActivo(a.codigo).filter(t=>t.estado==='cerrado').length,0))}</div><div class="rep-kpi-l">Resueltas</div></div>
    </div>
    ${activosActuales.length>0?`
    <div class="rep-section">
      <div class="rep-sec-title">✅ Activos actualmente asignados a ${_escHtml(persona)}</div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Departamento</th><th>Estado</th><th>Tickets</th><th>Resueltos</th><th>Período</th></tr></thead>
        <tbody>${activosActuales.map(a=>renderActivoCard(a,true)).join('')}</tbody>
      </table></div>
    </div>`:''}
    ${activosHistoricos.length>0?`
    <div class="rep-section">
      <div class="rep-sec-title">📋 Activos que estuvieron asignados a ${_escHtml(persona)} (historial)</div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Departamento</th><th>Estado</th><th>Tickets</th><th>Resueltos</th><th>Período</th></tr></thead>
        <tbody>${activosHistoricos.map(a=>renderActivoCard(a,false)).join('')}</tbody>
      </table></div>
    </div>`:''}
    ${totalActivos===0?`<div style="text-align:center;padding:40px;color:var(--text3)">
      <div style="font-size:30px;margin-bottom:8px">🔍</div>
      <div>No se encontraron activos asignados a <strong>${_escHtml(persona)}</strong></div>
    </div>`:''}`;
}

function repMantenimientos(el, ts){
  const desde=document.getElementById('fil-desde')?.value||'';
  const hasta=document.getElementById('fil-hasta')?.value||'';
  const areaMant=document.getElementById('fil-area-mant')?.value||'';
  const tipoMant=document.getElementById('fil-tipo-mant')?.value||'';
  const todos=[];
  activos.forEach(a=>{
    // Filtrar por área si está seleccionada
    if(areaMant && (a.depto||'Sin departamento')!==areaMant) return;
    (a.historial||[]).filter(h=>['Entrega de equipo','Preventivo','Correctivo','Daño reportado','Actualización','Limpieza','Reparación','Inspección','Entrada a Mantenimiento','Salida de Mantenimiento'].includes(h.tipo)).forEach(h=>{
      if((desde||hasta)&&!fechaEnRango(h.fecha,desde,hasta))return;
      if(tipoMant&&h.tipo!==tipoMant)return;
      todos.push({...h,activoCodigo:a.codigo,activoNombre:a.nombre,activoTipo:a.tipo,activoDepto:a.depto||'—'});
    });
  });
  todos.sort((a,b)=>(parseFechaRegistro(b.fecha)||0)-(parseFechaRegistro(a.fecha)||0));
  const costTotal=todos.reduce((s,m)=>s+(parseFloat(m.costo)||0),0);
  const porTipo={};todos.forEach(m=>{porTipo[m.tipo]=(porTipo[m.tipo]||0)+1;});
  repDatosActuales=todos;
  el.innerHTML=`
    <div class="rep-header">
      <div><div class="rep-title">Reporte de mantenimientos y costos</div><div class="rep-meta">Generado: ${_escHtml(ts)}${_escHtml(desde?' · Desde: '+desde:'')}${_escHtml(hasta?' · Hasta: '+hasta:'')}</div></div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v">${todos.length}</div><div class="rep-kpi-l">Total mantenimientos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#791F1F">$${_escHtml(costTotal.toLocaleString())}</div><div class="rep-kpi-l">Costo total</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${_escHtml(todos.length?Math.round(costTotal/todos.length).toLocaleString():0)}</div><div class="rep-kpi-l">Costo promedio ($)</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${_escHtml(porTipo['Correctivo']||0)}</div><div class="rep-kpi-l">Correctivos</div></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
      <div class="rep-section">
        <div class="rep-sec-title">Por tipo de mantenimiento</div>
        ${Object.entries(porTipo).map(([t,c])=>`<div class="bar-row"><span class="bar-lbl">${_escHtml(t)}</span><div class="bar-bg"><div class="bar-f" style="width:${_escHtml(Math.round(c/todos.length*100))}%;background:#1B3A6B"></div></div><span class="bar-v">${_escHtml(c)}</span></div>`).join('')}
      </div>
      <div class="rep-section">
        <div class="rep-sec-title">Activos con más mantenimientos</div>
        ${(()=>{const m={};todos.forEach(x=>{if(!m[x.activoCodigo])m[x.activoCodigo]={n:x.activoNombre,c:0,cost:0};m[x.activoCodigo].c++;m[x.activoCodigo].cost+=parseFloat(x.costo)||0;});return Object.entries(m).sort((a,b)=>b[1].c-a[1].c).slice(0,5).map(([cod,d])=>`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--border);font-size:12px"><span class="code-cell">${_escHtml(cod)} ${_escHtml(d.n.substring(0,18))}</span><span style="font-weight:600">${_escHtml(d.c)} · $${_escHtml(d.cost.toLocaleString())}</span></div>`).join('')||'<div class="empty-c">Sin datos</div>';})()}
      </div>
    </div>
    <div class="rep-section">
      <div class="rep-sec-title">Detalle de mantenimientos (${todos.length})</div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Fecha</th><th>Activo</th><th>Tipo activo</th><th>Depto</th><th>Tipo mant.</th><th>Descripción</th><th>Técnico</th><th>Costo</th></tr></thead>
        <tbody>${todos.map(m=>`<tr>
          <td style="font-size:10px;white-space:nowrap">${_escHtml(fmtFechaPa(m.fecha,true)||'—')}</td>
          <td><div class="code-cell">${_escHtml(m.activoCodigo)}</div><div style="font-size:11px;font-weight:600">${_escHtml(m.activoNombre)}</div></td>
          <td style="font-size:10px">${_escHtml(m.activoTipo)}</td>
          <td style="font-size:10px">${_escHtml(m.activoDepto)}</td>
          <td><span class="badge" style="background:#E8F0FB;color:#1B3A6B">${_escHtml(m.tipo)}</span></td>
          <td style="font-size:11px;max-width:180px">${_escHtml(m.desc)}</td>
          <td style="font-size:11px">${_escHtml(m.tec||'—')}</td>
          <td style="font-weight:600;color:#791F1F">${_escHtml(m.costo?'$'+parseFloat(m.costo).toLocaleString():'—')}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
}

// ── REPORTE 7: DAÑOS / BAJAS ───────────────────────────────────────
function repDanos(el, ts){
  const danos=activos.filter(a=>a.estado==='descarte'||a.estado==='eliminado');
  const ticketsDano=tickets.filter(t=>t.tipo==='incidencia'&&t.estado!=='eliminado');
  repDatosActuales=danos;
  el.innerHTML=`
    <div class="rep-header">
      <div><div class="rep-title">Reporte de daños y descartes</div><div class="rep-meta">Generado: ${_escHtml(ts)}</div></div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#791F1F">${activos.filter(a=>a.estado==='descarte').length}</div><div class="rep-kpi-l">Activos en descarte</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#5F5E5A">${activos.filter(a=>a.estado==='eliminado').length}</div><div class="rep-kpi-l">Activos eliminados</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#BA7517">${ticketsDano.length}</div><div class="rep-kpi-l">Incidencias registradas</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#791F1F">$${_escHtml(danos.reduce((s,a)=>s+(a.valor||0),0).toLocaleString())}</div><div class="rep-kpi-l">Valor original perdido</div></div>
    </div>
    <div class="rep-section" style="margin-bottom:12px">
      <div class="rep-sec-title">Activos en descarte o eliminados (${danos.length})</div>
      ${danos.length?`<div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Depto</th><th>Estado</th><th>Valor original</th><th>Motivo / Último evento</th></tr></thead>
        <tbody>${danos.map(a=>{
          const ult=(a.historial||[]).slice(-1)[0];
          return`<tr>
            <td class="code-cell">${_escHtml(a.codigo)}</td>
            <td style="font-weight:600">${_escHtml(a.nombre||'')}</td>
            <td>${_escHtml(a.tipo)}</td>
            <td>${_escHtml(a.depto||'—')}</td>
            <td><span class="badge s-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span></td>
            <td style="font-weight:600;color:#791F1F">$${_escHtml((a.valor||0).toLocaleString())}</td>
            <td style="font-size:11px;max-width:200px">${_escHtml(ult?ult.desc:'—')}</td>
          </tr>`;}).join('')}</tbody>
      </table></div>`:'<div class="empty-c">No hay activos en descarte o eliminados.</div>'}
    </div>
    <div class="rep-section">
      <div class="rep-sec-title">Incidencias registradas (${ticketsDano.length})</div>
      ${ticketsDano.length?`<div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Título</th><th>Activo afectado</th><th>Responsable</th><th>Prioridad</th><th>Estado</th><th>Deadline</th></tr></thead>
        <tbody>${ticketsDano.map(t=>`<tr>
          <td class="code-cell">${_escHtml(t.codigo)}</td>
          <td style="font-weight:600">${_escHtml(t.titulo)}</td>
          <td style="font-size:11px">${_escHtml(t.activoNombre||'—')}</td>
          <td>${_escHtml(t.resp||'—')}</td>
          <td><span class="badge s-${_escHtml(t.prior)}">${_escHtml(t.prior)}</span></td>
          <td><span class="badge s-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span></td>
          <td style="font-size:10px;color:var(--text3)">${renderDead(t.dead)}</td>
        </tr>`).join('')}</tbody>
      </table></div>`:'<div class="empty-c">No hay incidencias registradas.</div>'}
    </div>`;
}

// ── UTILIDAD: COLOR DE GARANTÍA ────────────────────────────────────
function garantiaColor(g){
  if(!g||g==='—')return 'var(--text3)';
  const d=(new Date(g)-new Date())/(24*3600*1000);
  if(d<0)return '#791F1F';
  if(d<30)return '#D85A30';
  if(d<90)return '#BA7517';
  return '#3B6D11';
}

// ── EXPORTAR CSV ───────────────────────────────────────────────────
// Celda CSV segura: un texto que empieza por = + - @ (o tab/CR) se ejecutaría como fórmula al abrirlo en Excel; se antepone ' para que se vea como texto.
function _csvCelda(c){
  let s=String(c==null?'':c);
  if(/^[\t\r]/.test(s)||(/^[=+\-@]/.test(s)&&!/^[+\-]?\d+([.,]\d+)?$/.test(s))) s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
function exportCSV(){
  if(!repDatosActuales.length){alert('No hay datos para exportar.');return;}
  const tipo=repActual;
  let rows=[], headers=[];

  if(tipo==='inventario'||tipo==='depto'||tipo==='garantia'||tipo==='danos'){
    headers=['Código','Nombre','Tipo','Marca','Modelo','Serial','Asignado a','Departamento','Ubicación','Estado','Fecha compra','Garantía hasta','Valor original','Valor actual','Depreciación'];
    rows=repDatosActuales.map(a=>[a.codigo,a.nombre,a.tipo,a.marca||'',a.modelo||'',a.serial||'',a.asignado||'',a.depto||'',a.ubicacion||'',a.estado,a.compra||'',a.garantia||'',a.valor||0,calcDepre(a),(a.valor||0)-calcDepre(a)]);
  } else if(tipo==='hojavida'){
    const a=repDatosActuales[0];
    headers=['Evento','Descripción','Fecha','Usuario','Técnico','Costo'];
    rows=(a.historial||[]).map(h=>[h.tipo,h.desc,h.fecha||'',h.usuario||'',h.tec||'',h.costo||0]);
  } else if(tipo==='tickets'){
    headers=['Código','Título','Activo','Responsable','Tipo','Prioridad','Estado','Avance %','Deadline','Proyecto'];
    rows=repDatosActuales.map(t=>[t.codigo,t.titulo,t.activoNombre||'',t.resp||'',t.tipo,t.prior,t.estado,t.avance||0,t.dead||'',t.proy||'']);
  } else if(tipo==='mantenimientos'){
    headers=['Fecha','Activo código','Activo nombre','Tipo activo','Depto','Tipo mantenimiento','Descripción','Técnico','Costo'];
    rows=repDatosActuales.map(m=>[m.fecha||'',m.activoCodigo,m.activoNombre,m.activoTipo,m.activoDepto,m.tipo,m.desc,m.tec||'',m.costo||0]);
  }

  const csv=[headers,...rows].map(r=>r.map(_csvCelda).join(',')).join('\n');
  const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;a.download=`SAGAE_${tipo}_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();URL.revokeObjectURL(url);
}

// ── EXPEDIENTE COMPLETO DE TICKET ───────────────────────────────────
// Combina el historial de seguimiento y las fotos adjuntas en UNA sola
// línea de tiempo cronológica (en vez de dos listas separadas), pensado
// para servir como evidencia documentada: auditorías, reclamos, casos
// disciplinarios, etc. Reutiliza el mismo mecanismo de impresión que
// ya usan los reportes y las etiquetas (clase en <body> + @media print).
const COLOR_DOT={green:'#3B6D11',red:'#B91C1C',blue:'#1B3A6B',yellow:'#BA7517',gray:'#6B7280'};

// NOTA: se intentó una conversión de URL de Drive para incrustar fotos
// directamente como <img src>, pero Google restringe ese método según
// el archivo/cuenta (confirmado en pruebas reales). Se reemplazó por el
// endpoint "fotoBase64" del backend — ver imprimirExpedienteTicket.

async function imprimirExpedienteTicket(codigo){
  const t = tickets.find(x=>x.codigo===codigo);
  if(!t){ showToast('No se encontró el ticket.','error'); return; }
  if(t._histLigero){
    showToast('Cargando el historial completo del ticket...','');
    if(!(await _completarHistorialTicket(t))){
      showToast('No se pudo cargar el historial completo. Intenta de nuevo en unos segundos.','error');
      return;
    }
  }

  const historial = Array.isArray(t.historial) ? t.historial : parseHist(t.historial);
  const fotos = parseHist(t.fotos); // fotos se guarda como string JSON, igual que historial

  if(fotos.length) showToast('Preparando expediente (cargando '+fotos.length+' foto'+(fotos.length>1?'s':'')+')...','');

  // Obtener cada foto en base64 directamente del backend, que sí tiene
  // acceso autorizado al archivo (lo creó el propio script). Esto evita
  // por completo depender de un enlace público de Drive incrustado como
  // <img src>, que Google puede bloquear según el archivo o la cuenta —
  // como se confirmó al ver el aviso de "no se pudo cargar" en la prueba.
  const fotosConDatos = await Promise.all(fotos.map(async f=>{
    const m = (f.url||'').match(/\/d\/([a-zA-Z0-9_-]+)/) || (f.url||'').match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if(!m) return {...f, dataUrl:null};
    try{
      const j = await fotoBase64Cache(m[1]);
      if(j && j.ok) return {...f, dataUrl:'data:'+j.mime+';base64,'+j.data};
      return {...f, dataUrl:null, sinPermiso:!!(j && j.error==='FORBIDDEN')};
    }catch(e){ return {...f, dataUrl:null}; }
  }));

  // Unificar historial + fotos en una sola lista, cada elemento con su
  // fecha real (Date) para poder ordenarlos cronológicamente juntos.
  const eventos = [];
  historial.forEach(h=>{
    eventos.push({
      _fecha: parseFechaRegistro(h.fecha),
      tipo: h.tipo||'Evento', desc: h.desc||'', fecha: h.fecha||'',
      usuario: h.usuario||h.tec||'—', color: COLOR_DOT[h.color]||COLOR_DOT.gray,
      foto: null
    });
  });
  fotosConDatos.forEach((f,i)=>{
    eventos.push({
      _fecha: parseFechaRegistro(f.fecha),
      tipo: '📷 Foto adjunta', desc: f.nota||'', fecha: f.fecha||'',
      usuario: f.usuario||'—', color: '#7C3AED',
      foto: f.dataUrl, fotoOriginal: f.url, sinPermiso: !!f.sinPermiso
    });
  });
  eventos.sort((a,b)=>(a._fecha||0)-(b._fecha||0));

  const itemsHTML = eventos.length ? eventos.map(e=>`
    <div class="exp-item">
      <div class="exp-item-dot" style="background:${_escHtml(e.color)}"></div>
      <div class="exp-item-body">
        <div class="exp-item-tipo">${_escHtml(e.tipo)}</div>
        <div class="exp-item-meta">${_escHtml(fmtFechaPa(e.fecha,true))} · ${_escHtml(e.usuario)}</div>
        ${e.desc?`<div class="exp-item-desc">${_escHtml(e.desc)}</div>`:''}
        ${(!e.foto && e.sinPermiso)?`<div style="font-size:8pt;color:#6B7280;">🔒 Foto sin permiso: tu cuenta no puede ver las fotos de este módulo.</div>`:''}
        ${e.foto?`<img class="exp-item-foto" src="${_escHtml(_safeUrl(e.foto))}" data-error="ocultarFotoRota"><div style="display:none;font-size:8pt;color:#B91C1C;">⚠ La foto no se pudo cargar. Ábrela directamente: <a href="${_escHtml(_safeUrl(e.fotoOriginal))}">${_escHtml(e.fotoOriginal)}</a></div>`:''}
      </div>
    </div>`).join('') : '<div style="padding:6mm 0;color:#888;font-size:9pt">Sin eventos registrados.</div>';

  document.getElementById('print-expediente-area').innerHTML = `
    <div class="exp-header">
      <div class="exp-title">Expediente de ticket — ${_escHtml(t.codigo)}</div>
      <div class="exp-meta-grid">
        <div><b>Título:</b> ${_escHtml(t.titulo||'—')}</div>
        <div><b>Activo:</b> ${_escHtml(t.activoNombre||'—')}</div>
        <div><b>Responsable:</b> ${_escHtml(t.resp||'—')}</div>
        <div><b>Tipo:</b> ${_escHtml(t.tipo||'—')}</div>
        <div><b>Prioridad:</b> ${_escHtml(t.prior||'—')}</div>
        <div><b>Estado:</b> ${_escHtml(t.estado||'—')}</div>
        <div><b>Creado:</b> ${_escHtml(t.fechaCreacion||'—')}</div>
        <div><b>Deadline:</b> ${_escHtml(t.dead||'—')}</div>
      </div>
    </div>
    <div class="exp-timeline">${itemsHTML}</div>
    <div class="exp-footer">Expediente generado el ${_escHtml(ts())} por ${_escHtml(session.nombre)} desde SAGAE. Documento de uso interno.</div>
  `;

  const orig = document.title;
  document.title = 'Expediente ' + t.codigo + ' — SAGAE';
  document.body.classList.add('printing-expediente');

  // ── SEGURIDAD ADICIONAL: confirmar que las imágenes (ya embebidas como
  // datos, no como enlaces externos) están listas antes de imprimir. Con
  // datos embebidos esto se resuelve casi al instante; se deja como red
  // de seguridad por si el navegador tarda en decodificar una imagen
  // grande.
  const areaImgs = Array.from(document.querySelectorAll('#print-expediente-area img'));
  const esperarImagenes = areaImgs.map(img=>new Promise(resolve=>{
    if(img.complete){ resolve(); return; } // ya resuelta (cargada o ya falló)
    img.addEventListener('load', resolve, {once:true});
    img.addEventListener('error', ()=>{
      // Dispara el aviso de respaldo ya definido en el onerror inline
      // y resuelve de todas formas, para no bloquear la impresión
      // indefinidamente si una sola foto falla.
      resolve();
    }, {once:true});
    setTimeout(resolve, 10000); // límite de seguridad por si Drive tarda demasiado
  }));

  Promise.all(esperarImagenes).then(()=>{
    setTimeout(()=>{
      window.print();
      setTimeout(()=>{
        document.body.classList.remove('printing-expediente');
        document.title = orig;
      }, 500);
    }, 150);
  });
}

// ── EXPEDIENTE COMPLETO DE ACTIVO ───────────────────────────────────
// Equivalente al expediente de ticket, pero para la vida completa de un
// equipo: desde la entrega (con foto de constancia del estado inicial)
// hasta cualquier daño o mantenimiento posterior, cada uno con sus
// propias fotos. Pensado para servir como respaldo documentado de "todo
// lo que ese equipo ha vivido".
async function imprimirExpedienteActivo(codigo){
  const a = activos.find(x=>x.codigo===codigo);
  if(!a){ showToast('No se encontró el activo.','error'); return; }

  const historial = Array.isArray(a.historial) ? a.historial : parseHist(a.historial);
  const totalFotos = historial.reduce((n,h)=>n+((Array.isArray(h.fotos)?h.fotos:parseHist(h.fotos)).length),0);
  if(totalFotos) showToast('Preparando expediente (cargando '+totalFotos+' foto'+(totalFotos>1?'s':'')+')...','');

  // Cada evento del historial puede traer sus propias fotos (por ejemplo,
  // la foto de constancia al entregar el equipo, o la foto del daño
  // reportado). Se obtienen todas en base64 desde el backend, igual que
  // en el expediente de ticket.
  const eventosConFotos = await Promise.all(historial.map(async h=>{
    const fotosRaw = Array.isArray(h.fotos) ? h.fotos : parseHist(h.fotos);
    const fotos = await Promise.all(fotosRaw.map(async f=>{
      const m = (f.url||'').match(/\/d\/([a-zA-Z0-9_-]+)/) || (f.url||'').match(/[?&]id=([a-zA-Z0-9_-]+)/);
      if(!m) return {...f, dataUrl:null};
      try{
        const j = await fotoBase64Cache(m[1]);
        return j && j.ok ? {...f, dataUrl:'data:'+j.mime+';base64,'+j.data} : {...f, dataUrl:null, sinPermiso:!!(j && j.error==='FORBIDDEN')};
      }catch(e){ return {...f, dataUrl:null}; }
    }));
    return {...h, _fotosConDatos: fotos};
  }));
  eventosConFotos.sort((x,y)=>(parseFechaRegistro(x.fecha)||0)-(parseFechaRegistro(y.fecha)||0));

  const itemsHTML = eventosConFotos.length ? eventosConFotos.map(h=>`
    <div class="exp-item">
      <div class="exp-item-dot" style="background:${_escHtml(COLOR_DOT[h.color]||COLOR_DOT.gray)}"></div>
      <div class="exp-item-body">
        <div class="exp-item-tipo">${_escHtml(h.tipo||'Evento')}</div>
        <div class="exp-item-meta">${_escHtml(fmtFechaPa(h.fecha,true))} · ${_escHtml(h.usuario||h.tec||'—')}</div>
        ${h.desc?`<div class="exp-item-desc">${_escHtml(h.desc)}</div>`:''}
        ${(h._fotosConDatos||[]).map(f=>
          f.dataUrl
            ? `<img class="exp-item-foto" src="${_escHtml(_safeUrl(f.dataUrl))}">${f.nota?`<div style="font-size:8pt;color:#666;margin-top:1mm">${_escHtml(f.nota)}</div>`:''}`
            : f.sinPermiso ? `<div style="font-size:8pt;color:#6B7280;">🔒 Foto sin permiso: tu cuenta no puede ver las fotos de este módulo.</div>`
            : `<div style="font-size:8pt;color:#B91C1C;">⚠ Una foto de este evento no se pudo cargar. Ábrela directamente: <a href="${_escHtml(_safeUrl(f.url))}">${_escHtml(f.url)}</a></div>`
        ).join('')}
      </div>
    </div>`).join('') : '<div style="padding:6mm 0;color:#888;font-size:9pt">Sin eventos registrados.</div>';

  document.getElementById('print-expediente-area').innerHTML = `
    <div class="exp-header">
      <div class="exp-title">Expediente de activo — ${_escHtml(a.codigo)}</div>
      <div class="exp-meta-grid">
        <div><b>Nombre:</b> ${_escHtml(a.nombre||'—')}</div>
        <div><b>Tipo:</b> ${_escHtml(a.tipo||'—')}</div>
        <div><b>Marca / Modelo:</b> ${_escHtml((a.marca||'—')+' '+(a.modelo||''))}</div>
        <div><b>Serial:</b> ${_escHtml(a.serial||'—')}</div>
        <div><b>Asignado a:</b> ${_escHtml(a.asignado||'Sin asignar')}</div>
        <div><b>Ubicación:</b> ${_escHtml(a.ubicacion||'—')}</div>
        <div><b>Estado actual:</b> ${_escHtml(a.estado||'—')}</div>
        <div><b>Departamento:</b> ${_escHtml(a.depto||'—')}</div>
      </div>
    </div>
    <div class="exp-timeline">${itemsHTML}</div>
    <div class="exp-footer">Expediente generado el ${_escHtml(ts())} por ${_escHtml(session.nombre)} desde SAGAE. Documento de uso interno.</div>
  `;

  const origA = document.title;
  document.title = 'Expediente ' + a.codigo + ' — SAGAE';
  document.body.classList.add('printing-expediente');

  const areaImgsA = Array.from(document.querySelectorAll('#print-expediente-area img'));
  const esperarImagenesA = areaImgsA.map(img=>new Promise(resolve=>{
    if(img.complete){ resolve(); return; }
    img.addEventListener('load', resolve, {once:true});
    img.addEventListener('error', resolve, {once:true});
    setTimeout(resolve, 10000);
  }));
  Promise.all(esperarImagenesA).then(()=>{
    setTimeout(()=>{
      window.print();
      setTimeout(()=>{
        document.body.classList.remove('printing-expediente');
        document.title = origA;
      }, 500);
    }, 150);
  });
}

// ── EXPORTAR PDF (PRINT) ───────────────────────────────────────────
function exportPDF(){
  const titulo = document.querySelector('#rep-content .rep-title')?.textContent || 'Reporte SAGAE';
  const orig = document.title;
  document.title = titulo + ' — SAGAE';
  document.body.classList.add('printing-report');
  setTimeout(()=>{
    window.print();
    setTimeout(()=>{
      document.body.classList.remove('printing-report');
      document.title = orig;
    }, 500);
  }, 100);
}


// ══════════════════════════════════════════════════════════════════
// BUSCADOR GLOBAL
// ══════════════════════════════════════════════════════════════════
let searchIdx = -1;

// R4a (B4): el buscador espera 250 ms después de la última tecla y compara contra texto normalizado
// (minúsculas, sin acentos) calculado una sola vez por registro.
let _gsTimer = null;
function globalSearch(q) {
  clearTimeout(_gsTimer);
  _gsTimer = setTimeout(()=>_globalSearchDo(q), 250);
}
function _globalSearchDo(q) {
  const res = document.getElementById('search-results');
  q = String(q||'').trim();
  if (!q || q.length < 2) { res.classList.remove('open'); return; }
  const qn = _normTxt(q);
  window._busqCuenta++;

  // Buscar en activos
  const matchActivos = activos.filter(a => _busqTxt('gA', a, ['codigo','nombre','serial','asignado']).includes(qn)).slice(0, 5);

  // Buscar en tickets
  const matchTickets = tickets.filter(t => _busqTxt('gT', t, ['codigo','titulo','resp','activoNombre']).includes(qn)).slice(0, 5);

  // Buscar en auditoría
  const matchAudit = auditLog.filter(a => _busqTxt('gU', a, ['codigo','detalle','usuario']).includes(qn)).slice(0, 3);

  if (!matchActivos.length && !matchTickets.length && !matchAudit.length) {
    res.innerHTML = '<div class="sr-empty">Sin resultados para "' + _escHtml(q) + '"</div>';
    res.classList.add('open');
    return;
  }

  let html = '';
  
  if (matchTickets.length) {
    html += '<div class="sr-group">🎫 Tickets</div>';
    html += matchTickets.map(t => `
      <div class="sr-item" data-act="searchGoTicket" data-arg="${_escHtml(t.codigo)}">
        <span class="sr-code">${_escHtml(t.codigo)}</span>
        <span class="sr-name">${_escHtml(t.titulo)}</span>
        <span class="sr-badge s-${_escHtml(t.estado)}">${_escHtml(t.estado)}</span>
        <span class="sr-badge s-${_escHtml(t.prior)}" style="margin-left:3px">${_escHtml(t.prior)}</span>
      </div>`).join('');
  }

  if (matchActivos.length) {
    html += '<div class="sr-group">📦 Activos</div>';
    html += matchActivos.map(a => `
      <div class="sr-item" data-act="searchGoActivo" data-arg="${_escHtml(a.codigo)}">
        <span class="sr-code">${_escHtml(a.codigo)}</span>
        <span class="sr-name">${_escHtml(a.nombre||'')}</span>
        <span class="sr-badge s-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span>
      </div>`).join('');
  }

  if (matchAudit.length) {
    html += '<div class="sr-group">📋 Auditoría</div>';
    html += matchAudit.map(a => `
      <div class="sr-item" data-act="searchGoAudit" data-arg="${_escHtml(a.codigo)}">
        <span class="sr-code">${_escHtml(a.codigo)}</span>
        <span class="sr-name">${_escHtml(a.detalle)}</span>
        <span style="font-size:10px;color:var(--text3);flex-shrink:0">${_escHtml(a.ts)}</span>
      </div>`).join('');
  }

  res.innerHTML = html;
  res.classList.add('open');
  searchIdx = -1;
}

function searchKeyNav(e) {
  const items = document.querySelectorAll('.sr-item');
  if (e.key === 'ArrowDown') { searchIdx = Math.min(searchIdx+1, items.length-1); items[searchIdx]?.focus(); e.preventDefault(); }
  if (e.key === 'ArrowUp')   { searchIdx = Math.max(searchIdx-1, 0); items[searchIdx]?.focus(); e.preventDefault(); }
  if (e.key === 'Escape')    { closeSearch(); document.getElementById('global-search').blur(); }
}

function closeSearch() {
  clearTimeout(_gsTimer);
  document.getElementById('search-results').classList.remove('open');
  document.getElementById('global-search').value = '';
}

function searchGoTicket(codigo) {
  closeSearch();
  const t = tickets.find(x => x.codigo === codigo);
  if (!t) return;
  go('tickets', document.getElementById('nav-tickets'));
  filtroT = 'todos';
  _pagForzar('tickets', tickets.indexOf(t)); // R4a: que el ticket buscado quede dentro de las filas dibujadas
  document.querySelectorAll('#pnl-tickets .tab-btn').forEach(b => b.classList.remove('on'));
  document.querySelector('#pnl-tickets .tab-btn')?.classList.add('on');
  renderTickets();
  // Highlight the row
  setTimeout(() => {
    const rows = document.querySelectorAll('#tb-tickets tr');
    rows.forEach(row => {
      if (row.textContent.includes(codigo)) {
        row.style.background = '#E8F0FB';
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => row.style.background = '', 2500);
      }
    });
  }, 200);
}

function searchGoActivo(codigo) {
  closeSearch();
  showDetalle(codigo);
}

function searchGoAudit(codigo) {
  closeSearch();
  go('auditoria', document.getElementById('nav-auditoria'));
  filtroAud = 'todos';
  renderAudit();
  setTimeout(() => {
    const rows = document.querySelectorAll('#tb-audit tr');
    rows.forEach(row => {
      if (row.textContent.includes(codigo)) {
        row.style.background = '#E8F0FB';
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => row.style.background = '', 2500);
      }
    });
  }, 200);
}

// Cerrar búsqueda al hacer clic fuera
document.addEventListener('click', e => {
  if (!document.getElementById('search-wrap')?.contains(e.target)) closeSearch();
});

// ══════════════════════════════════════════════════════════════════
// PROTECCIÓN CONTRA PÉRDIDA DE DATOS AL CERRAR UN MODAL POR ACCIDENTE
// ══════════════════════════════════════════════════════════════════
// Antes, un clic fuera del recuadro (o Escape) cerraba el modal sin
// preguntar nada, perdiendo todo lo escrito en el formulario — muy fácil
// de disparar sin querer. Ahora se toma una "foto" de los valores del
// formulario justo cuando el modal termina de abrirse (y de poblarse),
// y si al intentar cerrarlo por fuera del recuadro los valores ya no
// coinciden con esa foto, se pide confirmación antes de descartar.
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
(function _iniciarObservadorModales_(){
  const obs = new MutationObserver(muts=>{
    muts.forEach(m=>{
      const el = m.target;
      if(!(el instanceof HTMLElement) || !el.classList || !el.classList.contains('modal-bg') || !el.id) return;
      if(el.classList.contains('open')){
        // Se abrió: guardar foto del estado ya poblado (el observer corre
        // después de que la función de apertura terminó de llenar campos).
        window._modalSnapshots[el.id] = _snapshotFormularioModal_(el);
      } else {
        delete window._modalSnapshots[el.id];
      }
    });
  });
  obs.observe(document.body, {attributes:true, attributeFilter:['class'], subtree:true});
})();
function _hayModalConCambiosSinGuardar_(){
  let hayCambios = false;
  document.querySelectorAll('.modal-bg.open').forEach(el=>{
    const snap = window._modalSnapshots[el.id];
    if(snap===undefined) return; // no se pudo tomar foto (no debería pasar) — no bloquear el cierre
    if(_snapshotFormularioModal_(el) !== snap) hayCambios = true;
  });
  return hayCambios;
}
function _confirmarCierreSiHayCambios_(){
  if(_hayModalConCambiosSinGuardar_()){
    return confirm('Tienes cambios sin guardar en este formulario.\n\n¿Deseas descartarlos y cerrar de todas formas?');
  }
  return true;
}

document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(_confirmarCierreSiHayCambios_()) closeModals();
  }
});
// Cierre de modales con delegación — funciona para TODOS los modal-bg
// incluyendo los que se añadan después (como mod-etiq-grupo)
document.addEventListener('click', e=>{
  if(e.target && e.target.classList.contains('modal-bg')){
    if(_confirmarCierreSiHayCambios_()) closeModals();
  }
});
mostrarPantallaLogin();

// ════════════════════════════════════════════════════════════════════
// ETIQUETAS MASIVAS — fusionado en script principal para acceso
// correcto a TIPO_ICON, activos, filtroA, filtroTipo, closeModals
// ════════════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════════════
// ETIQUETAS MASIVAS — Tareas 3, 4 y 5
// ════════════════════════════════════════════════════════════════════

let _etiqCodigosActuales = []; // lista de códigos seleccionados para imprimir
let _etiqGrupoTipo = 'activo'; // 'activo' | 'mobiliario' — qué inventario se está etiquetando

// Abre el modal de impresión masiva de etiquetas — sirve tanto para
// activos como para mobiliario según el parámetro "tipo"
let _etiqListaForzada = null; // códigos concretos (p. ej. los recién creados al dividir un lote)
function abrirModalEtiquetasGrupo(tipo, codigosForzados){
  _etiqGrupoTipo = tipo || 'activo';
  _etiqListaForzada = (Array.isArray(codigosForzados) && codigosForzados.length) ? codigosForzados.slice() : null;
  const optLista = document.querySelector('#eg-modo option[value="lista"]');
  if(optLista){ optLista.hidden = !_etiqListaForzada; optLista.disabled = !_etiqListaForzada; }
  const esMob = _etiqGrupoTipo === 'mobiliario';
  const src = esMob ? mobiliario : activos;
  document.getElementById('eg-titulo').textContent = esMob
    ? '🏷️ Impresión masiva de etiquetas — Mobiliario'
    : '🏷️ Impresión masiva de etiquetas — Activos';

  // Poblar select de tipos con los que hay en el inventario correspondiente
  const tiposSel = document.getElementById('eg-tipo-sel');
  const tiposEnUso = [...new Set(
    src.filter(x=>x.estado!=='eliminado').map(x=>x.tipo||'Otro')
  )].sort();
  tiposSel.innerHTML = '<option value="">— Selecciona un tipo —</option>' +
    tiposEnUso.map(t=>`<option value="${_escHtml(t)}">${_escHtml(TIPO_ICON[t]||'📦')} ${_escHtml(t)}</option>`).join('');

  // Modo inicial: vista actual (o la lista concreta recién creada)
  document.getElementById('eg-modo').value = _etiqListaForzada ? 'lista' : 'filtro';
  actualizarModoEtiq();
  document.getElementById('mod-etiq-grupo').classList.add('open');
}

function actualizarModoEtiq(){
  const modo = document.getElementById('eg-modo').value;
  document.getElementById('eg-panel-tipo').style.display  = modo==='tipo'  ? 'block' : 'none';
  document.getElementById('eg-panel-rango').style.display = modo==='rango' ? 'block' : 'none';
  actualizarPreviewEtiq();
}

function actualizarPreviewEtiq(){
  const esMob = _etiqGrupoTipo === 'mobiliario';
  const src = esMob ? mobiliario : activos;
  const pref = esMob ? 'MOB' : 'ACT';
  const modo = document.getElementById('eg-modo').value;
  let lista = [];

  if(modo === 'filtro'){
    if(esMob){
      // Igual que renderMobiliario: lee los filtros del panel de Mobiliario
      const estFil  = document.getElementById('fil-mob-estado')?.value||'todos';
      const tipoFil = document.getElementById('fil-mob-tipo')?.value||'todos';
      lista = src.filter(m=>m.estado!=='eliminado');
      if(estFil  !== 'todos') lista = lista.filter(m=>m.condicion===estFil);
      if(tipoFil !== 'todos') lista = lista.filter(m=>m.tipo===tipoFil);
    } else {
      // Igual que renderActivos: estado + tipo filtrados
      lista = filtroA==='todos' ? activos
        : filtroA==='asignado' ? activos.filter(a=>a.asignado && a.asignado!=='—')
        : activos.filter(a=>a.estado===filtroA);
      if(filtroTipo!=='todos') lista = lista.filter(a=>a.tipo===filtroTipo);
      lista = lista.filter(a=>a.estado!=='eliminado');
    }
  }
  else if(modo === 'tipo'){
    const t = document.getElementById('eg-tipo-sel').value;
    if(!t){ lista = []; }
    else lista = src.filter(x=>x.tipo===t && x.estado!=='eliminado');
  }
  else if(modo === 'rango'){
    const desde = parseInt(document.getElementById('eg-desde').value)||0;
    const hasta  = parseInt(document.getElementById('eg-hasta').value)||0;
    if(desde>0 && hasta>=desde){
      lista = src.filter(x=>{
        if(x.estado==='eliminado') return false;
        const m = (x.codigo||'').match(/(\d+)$/);
        if(!m) return false;
        const n = parseInt(m[1]);
        return n>=desde && n<=hasta;
      });
    }
  }
  else if(modo === 'todos'){
    lista = src.filter(x=>x.estado!=='eliminado');
  }
  else if(modo === 'lista'){
    lista = _etiqListaForzada ? src.filter(x=>_etiqListaForzada.includes(x.codigo) && x.estado!=='eliminado') : [];
  }

  _etiqCodigosActuales = lista.map(x=>x.codigo);
  const res = document.getElementById('eg-resumen');
  const btn = document.getElementById('eg-btn-imprimir');

  if(!_etiqCodigosActuales.length){
    res.innerHTML = `<span style="color:var(--red)">⚠ Sin ${esMob?'elementos de mobiliario':'activos'} que coincidan con los criterios seleccionados.</span>`;
    btn.disabled = true;
  } else {
    const desc = modo==='filtro'
      ? (esMob
          ? `Vista actual del inventario de Mobiliario`
          : `Vista actual: Estado "<strong>${_escHtml(filtroA)}</strong>" · Tipo "<strong>${_escHtml(filtroTipo==='todos'?'Todos':filtroTipo)}</strong>"`)
      : modo==='tipo'
      ? `Tipo: <strong>${_escHtml(document.getElementById('eg-tipo-sel').value)}</strong>`
      : modo==='rango'
      ? `Rango ${pref}-${String(document.getElementById('eg-desde').value||'?').padStart(4,'0')} → ${pref}-${String(document.getElementById('eg-hasta').value||'?').padStart(4,'0')}`
      : modo==='lista'
      ? `Registros recién creados: <strong>${_escHtml(_etiqCodigosActuales.join(', '))}</strong>`
      : `Todos los ${esMob?'elementos de mobiliario':'activos'} activos`;
    res.innerHTML = `${desc}<br><span style="color:var(--green);font-weight:700">${_etiqCodigosActuales.length} etiqueta${_etiqCodigosActuales.length!==1?'s':''}</span> listas para imprimir`;
    btn.disabled = false;
  }
}

async function imprimirGrupoEtiquetas(){
  const esMob = _etiqGrupoTipo === 'mobiliario';
  const src = esMob ? mobiliario : activos;

  if(!_etiqCodigosActuales.length){
    showToast('No hay etiquetas seleccionadas','');
    return;
  }

  // R4a (B7): la librería de códigos de barras se descarga ahora (una sola vez) y se espera antes de dibujar
  try{ await _cargarBarcodeLib(); }catch(e){ showToast('No se pudo cargar la librería de códigos de barras. Revisa la conexión.','error'); return; }

  // 1. Cerrar modal PRIMERO
  closeModals();

  // Constancia de la impresión: en el historial de cada registro si son pocos;
  // si son muchos, una sola línea en la auditoría (evita cientos de peticiones).
  const _tipoEtiq = esMob ? 'mobiliario' : 'activo';
  if(_etiqCodigosActuales.length <= 10){
    _etiqCodigosActuales.forEach(c=>registrarEventoEtiqueta(_tipoEtiq, c));
  } else {
    audit('CREAR', esMob?'Mobiliario':'Activo', _etiqCodigosActuales[0]+' … '+_etiqCodigosActuales[_etiqCodigosActuales.length-1],
          'Impresión masiva de '+_etiqCodigosActuales.length+' etiquetas de código de barras');
  }

  // 2. Preparar el área de impresión
  const area = document.getElementById('print-multi-area');
  area.innerHTML = '';
  // Visible pero fuera de pantalla hasta imprimir — NO usar display:none
  // porque JsBarcode necesita que el SVG esté en el DOM visible
  area.style.cssText = 'display:grid;grid-template-columns:repeat(4,38mm);gap:4mm;padding:0;background:#fff;box-sizing:border-box;position:fixed;top:-9999px;left:0;width:190mm;visibility:hidden;';

  // 3. Construir HTML de etiquetas
  _etiqCodigosActuales.forEach(cod=>{
    const a = src.find(x=>x.codigo===cod);
    if(!a) return;
    const nom = a.nombre.length>42 ? a.nombre.substring(0,40)+'...' : a.nombre;
    const cod2 = a.codigo + (a.tipo ? ' - '+a.tipo : '');
    const svgId = 'ms_'+cod.replace(/[^a-zA-Z0-9]/g,'_');
    // El nombre es texto libre: se inserta como TEXTO, nunca como HTML.
    const div = document.createElement('div');
    div.className = 'etiq-multi';
    const dNom = document.createElement('div'); dNom.className = 'etiq-multi-nom'; dNom.textContent = nom;
    const dBc  = document.createElement('div'); dBc.className  = 'etiq-multi-bc';
    dBc.innerHTML = '<svg id="'+_escHtml(svgId)+'" xmlns="http://www.w3.org/2000/svg"></svg>';
    const dCod = document.createElement('div'); dCod.className = 'etiq-multi-cod'; dCod.textContent = cod2;
    div.appendChild(dNom); div.appendChild(dBc); div.appendChild(dCod);
    area.appendChild(div);
  });

  // 4. Generar barcodes DESPUÉS de insertar en DOM
  _etiqCodigosActuales.forEach(cod=>{
    const svgId = 'ms_'+cod.replace(/[^a-zA-Z0-9]/g,'_');
    const el = document.getElementById(svgId);
    if(!el){ console.warn('[SAGAE] SVG no encontrado:', svgId); return; }
    try{
      JsBarcode(el, cod, {
        format:'CODE128', width:1.3, height:28,
        displayValue:false, margin:1,
        background:'#FFFFFF', lineColor:'#000000'
      });
    }catch(e){ console.error('[SAGAE] JsBarcode error:', cod, e); }
  });

  // 5. Imprimir — mismo patrón exacto que imprimirEtiqueta()
  setTimeout(()=>{
    // Mover área a posición 0,0 visible para impresión
    area.style.cssText = 'display:grid;grid-template-columns:repeat(4,38mm);gap:4mm;padding:0;background:#fff;box-sizing:border-box;position:fixed;top:0;left:0;width:190mm;visibility:visible;';
    document.body.classList.add('printing-multi');
    setTimeout(()=>{
      window.print();
      setTimeout(()=>{
        document.body.classList.remove('printing-multi');
        area.style.cssText = 'display:none;';
        area.innerHTML = '';
      }, 800);
    }, 150);
  }, 200);

  // 6. Registrar en el historial de cada elemento y en la auditoría —
  // igual que la impresión individual de una sola etiqueta
  const tipoEvento = esMob ? 'mobiliario' : 'activo';
  _etiqCodigosActuales.forEach(cod=>registrarEventoEtiqueta(tipoEvento, cod));
}



// ════════════════════════════════════════════════════════════════════
// IMPORTACIÓN MASIVA DESDE EXCEL (SheetJS)
// ════════════════════════════════════════════════════════════════════

// SheetJS se carga dinámicamente solo cuando se necesita
let _sheetJSLoaded = false;

function cargarSheetJS(callback){
  if(_sheetJSLoaded){ callback(); return; }
  const script = document.createElement('script');
  script.src = 'vendor/xlsx.full.min.js';
  script.onload = ()=>{ _sheetJSLoaded=true; callback(); };
  script.onerror = ()=>{ showToast('Error cargando librería de importación. Verifica tu conexión.',''); };
  document.head.appendChild(script);
}

// ── DESCARGAR PLANTILLA DE ACTIVOS ───────────────────────────────
function descargarPlantillaActivos(){
  // Generar XLSX con SheetJS — con colores, instrucciones y desplegables
  cargarSheetJS(()=>{
    const wb = XLSX.utils.book_new();

    // ── HOJA 1: INSTRUCCIONES ──────────────────────────────────
    const inst = [
      ['SAGAE — Plantilla de Carga Masiva de Activos'],
      ['Sistema de Activos y Gestión Administrativa Educativa  ·  Desarrollado por RYE Design'],
      [''],
      ['PASOS PARA COMPLETAR ESTA PLANTILLA'],
      ['PASO 1', 'Ir a la hoja "DATOS ACTIVOS" (pestaña en la parte inferior)'],
      ['PASO 2', 'Llenar cada fila desde la fila 5 (la fila 4 es un ejemplo: reemplácela o bórrela)'],
      ['PASO 3', 'NO modificar las filas 1, 2 y 3 (son los encabezados del sistema)'],
      ['PASO 4', 'Usar los desplegables en columnas TIPO y ESTADO'],
      ['PASO 5', 'Guardar el archivo y entregarlo al administrador de SAGAE'],
      [''],
      ['REGLAS IMPORTANTES'],
      ['⚠ NO modificar', 'Las filas 1, 2 y 3 de la hoja de datos'],
      ['⚠ NO agregar', 'Columnas nuevas ni cambiar el orden de las columnas'],
      ['✅ Campos con *', 'Son OBLIGATORIOS — no dejarlos vacíos'],
      ['✅ Fechas', 'Formato DD/MM/AAAA  (ejemplo: 21/03/2026)'],
      ['✅ Valores numéricos', 'Solo el número, sin $ ni comas  (ejemplo: 375)'],
      ['✅ Columna CÓDIGO', 'Dejarla VACÍA — el sistema la asigna automáticamente'],
      [''],
      ['VALORES VÁLIDOS PARA COLUMNA TIPO'],
      ['Computadora', 'Laptop', 'Tablet', 'Móvil', 'Monitor', 'Impresora', 'Escáner'],
      ['Lector de Código de Barras', 'Servidor', 'Router', 'Switch / Hub', 'Access Point', 'Antena WiFi', 'Firewall'],
      ['Cableado / Patch Panel', 'Cámara', 'NVR', 'Proyector', 'Televisor', 'Bocina / Audio', 'UPS'],
      ['Regulador', 'Teléfono IP', 'Red / Switch', 'Software', 'Vehículo', 'Otro'],
      [''],
      ['VALORES VÁLIDOS PARA COLUMNA ESTADO'],
      ['activo', 'mantenimiento', 'descarte'],
      [''],
      ['¿Dudas? Contacta a RYE Design: corpas84@hotmail.com  ·  (507) 6225-1042'],
    ];
    const wsInst = XLSX.utils.aoa_to_sheet(inst);
    wsInst['!cols'] = [{wch:22},{wch:65}];
    XLSX.utils.book_append_sheet(wb, wsInst, '📋 INSTRUCCIONES');

    // ── HOJA 2: DATOS ACTIVOS ──────────────────────────────────
    const HEADERS = ['codigo','nombre','tipo','estado','marca','modelo','serial','ubicacion','asignado','depto','compra','garantia','valor','vida','obs'];
    const LABELS  = ['CÓDIGO','NOMBRE *','TIPO *','ESTADO *','MARCA','MODELO','SERIAL / N° SERIE','UBICACIÓN','ASIGNADO A','DEPARTAMENTO','FECHA COMPRA','GARANTÍA HASTA','VALOR ($)','VIDA ÚTIL (años)','OBSERVACIONES'];
    const HINTS   = ['Dejar VACÍO\n(auto-asignado)','Nombre descriptivo\ndel activo','Usar desplegable','Usar desplegable','Marca del fabricante','Modelo específico','Número de serie del equipo','Dónde está el equipo','Persona responsable','Área o departamento','Formato: DD/MM/AAAA','Formato: DD/MM/AAAA','Solo número (ej: 375)','Años (ej: 5)','Notas adicionales'];
    const EJEMPLO = ['','LABROBO01','Laptop','activo','HP','15-fd0012nr','2A-D0-46-8D-47-66','LAB DE ROBÓTICA','Docentes Informática','Informática','21/03/2026','21/03/2027',375,5,'Equipo nuevo en perfectas condiciones'];
    const WIDTHS  = [14,28,16,14,16,22,22,22,24,20,16,16,14,12,32];

    // Fila 1: banner
    // Fila 2: labels
    // Fila 3: hints
    // Fila 4: ejemplo
    // Filas 5-204: datos

    const wsData = XLSX.utils.aoa_to_sheet([
      ['SAGAE — DATOS DE ACTIVOS  ·  Complete desde la fila 5  ·  NO modificar filas 1, 2, 3 y 4'],
      LABELS,
      HINTS,
      EJEMPLO,
    ]);

    // Agregar 200 filas vacías
    for(let r=4; r<204; r++){
      for(let c=0; c<HEADERS.length; c++){
        const ref = XLSX.utils.encode_cell({r, c});
        if(!wsData[ref]) wsData[ref] = {v:'', t:'s'};
      }
    }

    wsData['!ref'] = XLSX.utils.encode_range({s:{r:0,c:0}, e:{r:203,c:HEADERS.length-1}});
    wsData['!cols'] = WIDTHS.map(w=>({wch:w}));

    // Filas de alto
    wsData['!rows'] = [{hpt:20},{hpt:22},{hpt:40},{hpt:18}];

    // Validaciones de datos (desplegables)
    if(!wsData['!dataValidation']) wsData['!dataValidation'] = [];
    // TIPO — columna C (index 2), filas 5-204
    wsData['!dataValidation'].push({
      type:'list', sqref:'C5:C204', allowBlank:true,
      formula1:'"Laptop,Computadora,Impresora,Monitor,Proyector,Tablet,Teléfono,Servidor,Switch,Router,Cámara,UPS,Escáner,Otro"',
      showDropDown:false, showErrorMessage:true,
      errorTitle:'Tipo inválido', error:'Use el desplegable: Laptop, Computadora, Impresora...'
    });
    // ESTADO — columna D (index 3), filas 5-204
    wsData['!dataValidation'].push({
      type:'list', sqref:'D5:D204', allowBlank:true,
      formula1:'"activo,mantenimiento,descarte"',
      showDropDown:false, showErrorMessage:true,
      errorTitle:'Estado inválido', error:'Use: activo, mantenimiento o descarte'
    });

    XLSX.utils.book_append_sheet(wb, wsData, '📥 DATOS ACTIVOS');

    // ── Generar y descargar ──────────────────────────────────
    const wbout = XLSX.write(wb, {bookType:'xlsx', type:'array'});
    const blob  = new Blob([wbout], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url   = URL.createObjectURL(blob);
    const a     = document.createElement('a');
    a.href=url; a.download='SAGAE_Plantilla_Activos.xlsx';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('✅ Plantilla XLSX descargada. Ábrela en Excel, llénala y súbela con ⬆ Importar Excel','success');
  });
}

// ── MODAL IMPORTAR ACTIVOS ────────────────────────────────────────
function abrirModalImportarActivos(){
  document.getElementById('mod-importar-activos').classList.add('open');
  document.getElementById('import-activos-preview').innerHTML = '';
  document.getElementById('import-activos-file').value = '';
  document.getElementById('import-activos-status').textContent = 'Selecciona un archivo CSV o Excel (.xlsx) para importar.';
  document.getElementById('import-activos-btn').disabled = true;
  window._importActivosData = [];
}

function cerrarImportarActivos(){
  document.getElementById('mod-importar-activos').classList.remove('open');
}

// ── LECTOR GENÉRICO DE PLANTILLAS (xlsx/csv) ─────────────────────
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

// Formularios registrados (campo del esquema -> id del campo en pantalla)
fvRegistrar('activo',{hoja:'activos',
  campos:{nombre:'ea-nombre',tipo:'ea-tipo',estado:'ea-estado',marca:'ea-marca',modelo:'ea-modelo',serial:'ea-serial',ubicacion:'ea-ubicacion',depto:'ea-depto',asignadoEmail:'ea-asignado-email',compra:'ea-compra',garantia:'ea-garantia',valor:'ea-valor',vida:'ea-vida',obs:'ea-obs'},
  etiquetas:{nombre:'nombre',tipo:'tipo',estado:'estado',marca:'marca',modelo:'modelo',serial:'serie',ubicacion:'ubicación',depto:'departamento',asignadoEmail:'correo',compra:'fecha de compra',garantia:'garantía',valor:'valor',vida:'vida útil',obs:'observaciones'},
  extras:['ea-motivo','ea-motivo-estado'],
  fijos:()=>({codigo:document.getElementById('ea-id').value}),
  anterior:()=>{ const id=document.getElementById('ea-id').value; return id ? (activos.find(x=>x.codigo===id)||null) : null; },
  abierto:()=>document.getElementById('mod-activo').classList.contains('open')});
fvRegistrar('ticket',{hoja:'tickets',
  campos:{titulo:'et-titulo',activoId:'et-activo',resp:'et-resp',tipo:'et-tipo',prior:'et-prior',estado:'et-estado',avance:'et-avance',dead:'et-dead',proy:'et-proy',desc:'et-desc',presupuesto:'et-piezas-presupuesto',emailCompras:'et-piezas-email',emailResp:'et-ext-email'},
  etiquetas:{titulo:'título',activoId:'activo',resp:'responsable',tipo:'tipo',prior:'prioridad',estado:'estado',avance:'avance',dead:'fecha límite',proy:'proyecto',desc:'descripción',presupuesto:'presupuesto',emailCompras:'correo de compras',emailResp:'correo de quien entrega'},
  ocultos:{presupuesto:'et-piezas-wrap',emailCompras:'et-piezas-wrap',emailResp:'et-externo-wrap'},
  extras:['et-motivo','et-reap-motivo','et-piezas-desc','et-piezas-urgencia','et-ext-equipo','et-ext-cond','et-ext-nombre','et-dev-nombre','et-dev-cond'],
  fijos:()=>({codigo:document.getElementById('et-id').value}),
  anterior:()=>{ const id=document.getElementById('et-id').value; return id ? (tickets.find(x=>x.codigo===id)||null) : null; },
  abierto:()=>document.getElementById('mod-ticket').classList.contains('open')});
fvRegistrar('mant',{hoja:'mantenimiento',
  campos:{desc:'mm-desc',costo:'mm-costo',fecha:'mm-fecha',emailResp:'mm-email-resp',emailCompras:'mm-piezas-email',presupuesto:'mm-piezas-presupuesto'},
  etiquetas:{desc:'descripción',costo:'costo',fecha:'fecha',emailResp:'correo del responsable',emailCompras:'correo de compras',presupuesto:'presupuesto'},
  ocultos:{emailCompras:'mm-piezas-form',presupuesto:'mm-piezas-form'},
  abierto:()=>document.getElementById('mod-mant').classList.contains('open')});
fvRegistrar('mob',{hoja:'mobiliario',
  campos:{nombre:'mob-nombre',tipo:'mob-tipo',cantidad:'mob-cantidad',condicion:'mob-condicion',ubicacion:'mob-ubicacion',depto:'mob-depto',material:'mob-material',color:'mob-color',valor:'mob-valor',obs:'mob-obs'},
  etiquetas:{nombre:'nombre',tipo:'tipo',cantidad:'cantidad',condicion:'condición',ubicacion:'ubicación',depto:'departamento',material:'material',color:'color',valor:'valor',obs:'observaciones'},
  extras:['mob-motivo','mob-modo'],
  fijos:()=>{ const c=document.getElementById('mod-mob')._editCodigo||''; const o={codigo:c}; if(!c && !(parseInt(document.getElementById('mob-cantidad').value)>0)) o.cantidad=document.getElementById('mob-cantidad').value; return o; },
  anterior:()=>{ const c=document.getElementById('mod-mob')._editCodigo; return c ? (mobiliario.find(x=>x.codigo===c)||null) : null; },
  abierto:()=>document.getElementById('mod-mob').classList.contains('open')});
fvRegistrar('lic',{hoja:'licencias',
  campos:{nombre:'lic-nombre',proveedor:'lic-proveedor',planVersion:'lic-plan',fechaInicio:'lic-inicio',fechaVencimiento:'lic-venc',costoAnual:'lic-costo',cantidadTotal:'lic-cupos',estado:'lic-estado',obs:'lic-obs'},
  etiquetas:{nombre:'nombre',proveedor:'proveedor',planVersion:'plan',fechaInicio:'inicio',fechaVencimiento:'vencimiento',costoAnual:'costo',cantidadTotal:'cupos',estado:'estado',obs:'observaciones'},
  fijos:()=>({codigo:document.getElementById('mod-licencia')._editCodigo||''}),
  anterior:()=>{ const c=document.getElementById('mod-licencia')._editCodigo; return c ? (licencias.find(x=>x.codigo===c)||null) : null; },
  abierto:()=>document.getElementById('mod-licencia').classList.contains('open')});
fvRegistrar('persona',{hoja:'personas',
  campos:{nombre:'per-nombre',cargo:'per-cargo',depto:'per-depto',email:'per-email',tel:'per-tel',espacioResponsable:'per-espacio',obs:'per-obs',estado:'per-estado'},
  etiquetas:{nombre:'nombre',cargo:'cargo',depto:'departamento',email:'correo',tel:'teléfono',espacioResponsable:'espacio',obs:'observaciones',estado:'estado'},
  fijos:()=>({codigo:document.getElementById('mod-persona')._editCodigo||''}),
  anterior:()=>{ const c=document.getElementById('mod-persona')._editCodigo; return c ? (personas.find(x=>x.codigo===c)||null) : null; },
  abierto:()=>document.getElementById('mod-persona').classList.contains('open')});
fvRegistrar('espacio',{hoja:'espacios',
  campos:{nombre:'esp-nombre',tipo:'esp-tipo',depto:'esp-depto',ubicacion:'esp-ubicacion',responsableNombre:'esp-responsable',capacidad:'esp-capacidad',obs:'esp-obs',estado:'esp-estado'},
  etiquetas:{nombre:'nombre',tipo:'tipo',depto:'departamento',ubicacion:'ubicación',responsableNombre:'responsable',capacidad:'capacidad',obs:'observaciones',estado:'estado'},
  fijos:()=>({codigo:document.getElementById('mod-espacio')._editCodigo||''}),
  anterior:()=>{ const c=document.getElementById('mod-espacio')._editCodigo; return c ? (espacios.find(x=>x.codigo===c)||null) : null; },
  abierto:()=>document.getElementById('mod-espacio').classList.contains('open')});
fvRegistrar('depto',{hoja:'departamentos',
  campos:{nombre:'dep-nombre',desc:'dep-desc',responsable:'dep-responsable',estado:'dep-estado'},
  etiquetas:{nombre:'nombre',desc:'descripción',responsable:'responsable',estado:'estado'},
  fijos:()=>({codigo:document.getElementById('mod-departamento')._editCodigo||''}),
  anterior:()=>{ const c=document.getElementById('mod-departamento')._editCodigo; return c ? (departamentos.find(x=>x.codigo===c)||null) : null; },
  abierto:()=>document.getElementById('mod-departamento').classList.contains('open')});
fvRegistrar('usuario',{hoja:'usuarios',
  campos:{username:'eu-username',rol:'eu-rol',nombre:'eu-nombre',email:'eu-email',tel:'eu-tel',depto:'eu-depto',cargo:'eu-cargo',estado:'eu-estado'},
  etiquetas:{username:'usuario',rol:'rol',nombre:'nombre',email:'correo',tel:'teléfono',depto:'departamento',cargo:'cargo',estado:'estado'},
  anterior:()=>{ const id=document.getElementById('eu-id').value; return id ? (usuarios.find(x=>x.username===id)||null) : null; },
  abierto:()=>document.getElementById('mod-usuario').classList.contains('open')});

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
const _G6_MODAL={activo:'mod-activo',ticket:'mod-ticket',mob:'mod-mob',lic:'mod-licencia',persona:'mod-persona',espacio:'mod-espacio',depto:'mod-departamento'};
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
function _movRefrescar(codigo){ // F4 web: lista, detalle abierto y formulario de edición abierto
  try{ renderMobiliario(); renderDash(); }catch(e){}
  try{ if(mobiliarioActual && mobiliarioActual.codigo===codigo && document.getElementById('pnl-detalle-mob').classList.contains('on')) showDetalleMob(codigo); }catch(e){}
  try{ const mod=document.getElementById('mod-mob'); if(mod && mod.classList.contains('open') && mod._editCodigo===codigo){ const m=mobiliario.find(x=>x.codigo===codigo); if(m){ document.getElementById('mob-cantidad').value=_cantMob(m.cantidad); _mobActualizarModo(); } } }catch(e){}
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
    const leido=await _mobRecargar();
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
// Conteo con los datos que ya están en pantalla (para quien no es administrador y no puede pedir «dependencias»)
function _f7ConteoLocal(hoja, nombre){
  const k=s=>String(s==null?'':s).trim().toLowerCase().replace(/\s+/g,' '), n=k(nombre), c={activos:0,mobiliario:0,personas:0,espacios:0,departamentos:0,usuarios:0,tickets:0,licencias:0};
  if(!n) return c;
  const viv=(l,campo,dest)=>{ (Array.isArray(l)?l:[]).forEach(r=>{ if(r && r.estado!=='eliminado' && k(r[campo])===n) c[dest]++; }); };
  if(hoja==='departamentos'){ viv(activos,'depto','activos'); viv(mobiliario,'depto','mobiliario'); viv(personas,'depto','personas'); viv(espacios,'depto','espacios'); viv(usuarios,'depto','usuarios'); }
  else if(hoja==='espacios'){ viv(activos,'ubicacion','activos'); viv(mobiliario,'ubicacion','mobiliario'); viv(personas,'espacioResponsable','personas'); }
  else if(hoja==='personas'){ viv(activos,'asignado','activos'); viv(espacios,'responsableNombre','espacios'); viv(departamentos,'responsable','departamentos'); }
  return c;
}
async function _f7EnUso(hoja, codigo, nombre){
  if(!session || session.rol!=='admin'){ // sin permiso de consultar al servidor: se avisa con lo que hay en pantalla ANTES de ocultar la fila (el servidor lo vuelve a comprobar)
    const c=_f7ConteoLocal(hoja,nombre), t=_f7Resumen(c);
    if(t){ await _f7Confirmar('No se puede eliminar «'+nombre+'»','Lo usan '+t+'. Pide al administrador que los reasigne a otro valor y vuelve a intentar.','Entendido'); return true; }
    return false;
  }
  const d=await _f7Dependencias(hoja,codigo);
  if(d.ok && Number(d.total)>0){
    await _f7Confirmar('No se puede eliminar «'+nombre+'»','Lo usan '+_f7Resumen(d)+'. Reasigna esos registros a otro valor y vuelve a intentar.','Entendido');
    return true;
  }
  return false;
}

window.addEventListener('pagehide',_g7Vaciar);

// Aviso suave: compra futura = compra programada
function _fvHintCompra(){
  const c=document.getElementById('ea-compra'), h=document.getElementById('hint-ea-compra');
  if(!c || !h) return;
  h.style.display = (c.value && c.value>_fvHoyMas(0)) ? 'block' : 'none';
}
document.addEventListener('input', ev=>{ if(ev.target && ev.target.id==='ea-compra') _fvHintCompra(); });
document.addEventListener('change', ev=>{ if(ev.target && ev.target.id==='ea-compra') _fvHintCompra(); });

// Reapertura de un ticket cerrado: pide el motivo
function _etActualizarReapertura(){
  const wrap=document.getElementById('et-reap-wrap'); if(!wrap) return;
  const id=document.getElementById('et-id').value;
  const t=id ? tickets.find(x=>x.codigo===id) : null;
  const reabre=!!(t && t.estado==='cerrado' && document.getElementById('et-estado').value!=='cerrado');
  wrap.style.display = reabre ? 'block' : 'none';
  if(!reabre){ document.getElementById('et-reap-motivo').value=''; _fvMarcar('et-reap-motivo',''); }
}

// Importación: errores del esquema por fila y lista de filas que el servidor rechazó
function _impEsq(errs, hoja, reg){
  if(errs.length) return;
  const e=validarConEsquema(hoja, reg, null);
  Object.keys(e).forEach(k=>errs.push(k+': '+e[k]));
}
function _impMostrarRech(previewId, rech){
  if(!rech.length) return false;
  const el=document.getElementById(previewId); if(!el) return false;
  let h='<div style="background:var(--red-l);border:1px solid var(--red-m);border-radius:6px;padding:10px;margin-top:10px;font-size:12px;">'
       +'<strong style="color:var(--red)">⚠ '+_escHtml(rech.length)+' fila(s) rechazadas por el servidor (no se guardaron):</strong><br>';
  rech.slice(0,20).forEach(r=>{ h+='<em>'+_escHtml(r.nombre||'(sin nombre)')+'</em> — '+_escHtml(r.motivo)+'<br>'; });
  if(rech.length>20) h+='...y '+_escHtml(rech.length-20)+' más.';
  el.innerHTML=h+'</div>';
  return true;
}

// Motivo legible de un fallo de escritura. TIMEOUT es ambiguo: la fila pudo guardarse.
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
function _impMotivo(res){ return _textoErr(res,'sin respuesta del servidor'); } // R4b (G8): una sola tabla, _MSG_ERR_SERVIDOR

// Guardado de formularios con confirmación real del servidor. Sin conexión usa la cola
// de siempre (apiPost); con conexión espera la respuesta y, si el servidor rechaza el
// registro, lanza un Error con su mensaje para que el formulario no diga "guardado".
// F7: tras una cascada del servidor se vuelven a leer las hojas tocadas (traen _version nueva)
async function _f7Recargar(deps, propia){
  const c=deps||{}; const hojas=[]; if(propia) hojas.push(propia);
  ['activos','mobiliario','licencias','personas','espacios','departamentos','usuarios'].forEach(h=>{ if(Number(c[h])>0 && !hojas.includes(h)) hojas.push(h); });
  for(const h of hojas){
    try{
      if(h==='usuarios' && !(session&&session.rol==='admin')) continue;
      const raw=await apiGet(h); if(!Array.isArray(raw)||raw._failed) continue;
      if(h==='activos'){ activos=raw.map(r=>({...r,id:r.codigo,valor:parseFloat(r.valor)||0,vida:parseInt(r.vida)||3,historial:parseHist(r.historial)})); cntActivos=activos.length; }
      else if(h==='mobiliario'){ mobiliario=raw.map(r=>({...r,cantidad:_cantMob(r.cantidad),valor:parseFloat(r.valor)||0,historial:parseHist(r.historial)})); }
      else if(h==='licencias'){ licencias=raw.map(r=>({...r,costoAnual:parseFloat(r.costoAnual)||0,cantidadTotal:parseInt(r.cantidadTotal)||0,instalaciones:parseHist(r.instalaciones),historial:parseHist(r.historial)})); }
      else if(h==='personas'){ personas=raw.map(r=>({...r})); }
      else if(h==='espacios'){ espacios=raw.map(r=>({...r})); }
      else if(h==='departamentos'){ departamentos=raw.map(r=>({...r})); }
      else if(h==='usuarios'){ usuarios=raw.map(r=>({...r})); }
      try{ _r3Anotar(h,raw); _reinyectarPendientes(h); }catch(e){}
    }catch(e){}
  }
  if(Number(c.tickets)>0){ try{ await recargarTickets(); }catch(e){} }
}
async function _guardarConfirmado(sheet, action, obj, opts){
  if(obj){ delete obj._pendKey; delete obj._estadoGuardado; } // marcas de pantalla: no viajan al servidor
  // R3: un formulario de edición manda la versión de cuando se abrió (_r3Abrir), no la que haya ahora en la lista
  const ab = (action==='update' && obj && obj.codigo && _R3_HOJAS.includes(sheet)) ? _r3Abierto[sheet+':'+obj.codigo] : null;
  if(ab && obj._version===undefined && ab.version!==undefined) obj._version = ab.version;
  if(!_isOnline) return apiPost(sheet, action, obj);
  const res = await apiPostAsync(sheet, action, obj, 60000, (opts&&opts.keepalive)?{keepalive:true}:undefined);
  if(res && res.error==='VALIDACION' && fvServidorPorHoja(sheet, res.campos)) throw new Error(_MSG_ERR_SERVIDOR.VALIDACION);
  if(res && res.error==='CONFLICTO'){
    // R3: se abre la ventana de conflicto (guardar mis cambios sobre la versión nueva / descartar); la lista no se toca
    _r3AbrirConflictoForm(sheet, obj, res, opts);
    const er = new Error(_MSG_ERR_SERVIDOR.CONFLICTO); er.conflicto = true; throw er;
  }
  if(!res || !res.ok) throw new Error(_impMotivo(res));
  if(ab) _r3Cerrar(sheet, obj.codigo);
  return res;
}

// Celdas de un archivo cargado que no deben entrar al sistema: fórmulas de
// hoja de cálculo (= + - @) y etiquetas HTML. Devuelve el motivo o ''.
function _impCeldaPeligrosa(v){
  const raw = String(v==null?'':v);
  const s = raw.trim();
  if(!s) return '';
  if(/^[\t\r]/.test(raw) || /^[=@]/.test(s) || (/^[+\-]/.test(s) && !/^[+\-]?[\d\s().,\-]+$/.test(s))) return 'empieza con un carácter de fórmula (= + - @)';
  if(/<\s*\/?\s*[a-zA-Z!]/.test(s)) return 'contiene etiquetas HTML';
  return '';
}

function _impNorm(s){
  return String(s==null?'':s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
}

function _impParseCSV(text){
  text = text.replace(/^﻿/,'');
  const muestra = text.slice(0,2000);
  const sep = (muestra.split(';').length > muestra.split(',').length) ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for(let i=0;i<text.length;i++){
    const ch = text[i];
    if(q){
      if(ch === '"'){ if(text[i+1] === '"'){ cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if(ch === '"') q = true;
    else if(ch === sep){ row.push(cell); cell = ''; }
    else if(ch === '\n' || ch === '\r'){
      if(ch === '\r' && text[i+1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if(cell !== '' || row.length){ row.push(cell); rows.push(row); }
  return rows.filter(r=>!String(r[0]||'').startsWith('#'));
}

function _impLeerArchivo(file, cb, onErr){
  const ext = file.name.split('.').pop().toLowerCase();
  if(ext === 'csv'){
    const leer = enc => {
      const reader = new FileReader();
      reader.onload = e => {
        const txt = e.target.result;
        if(enc === 'UTF-8' && txt.indexOf('�') !== -1) return leer('windows-1252');
        cb([{nombre:'CSV', filas:_impParseCSV(txt)}]);
      };
      reader.readAsText(file, enc);
    };
    leer('UTF-8');
  } else if(ext === 'xlsx' || ext === 'xls'){
    cargarSheetJS(()=>{
      const reader = new FileReader();
      reader.onload = e => {
        try{
          const wb = XLSX.read(e.target.result, {type:'array', cellDates:true, dateNF:'dd/mm/yyyy'});
          const hojas = wb.SheetNames.map(n=>({
            nombre:n,
            filas:XLSX.utils.sheet_to_json(wb.Sheets[n], {header:1, raw:false, defval:'', dateNF:'dd/mm/yyyy'})
          }));
          cb(hojas);
        }catch(err){ onErr('❌ No se pudo leer el archivo Excel: '+err.message); }
      };
      reader.readAsArrayBuffer(file);
    });
  } else {
    showToast('Formato no soportado. Usar .csv o .xlsx','');
  }
}

function _impCampo(celda, alias){
  const n = _impNorm(celda);
  if(!n) return null;
  for(const [campo, pref] of alias){
    if(pref.some(p=>n === p || n.startsWith(p))) return campo;
  }
  return null;
}

// Busca la fila de encabezados (la plantilla trae un banner arriba) en cualquier hoja.
function _impBuscarEncabezado(hojas, alias, requeridos){
  const ordenadas = hojas.slice().sort((a,b)=>
    (/datos/i.test(b.nombre)?1:0) - (/datos/i.test(a.nombre)?1:0));
  for(const hoja of ordenadas){
    const limite = Math.min(hoja.filas.length, 25);
    for(let r=0; r<limite; r++){
      const idx = {};
      (hoja.filas[r]||[]).forEach((celda, c)=>{
        const campo = _impCampo(celda, alias);
        if(campo && idx[campo] == null) idx[campo] = c;
      });
      if(requeridos.every(k=>idx[k] != null)){
        return {idx, filas:hoja.filas.slice(r+1), filaEnc:r+1, hoja:hoja.nombre};
      }
    }
  }
  return null;
}

const _IMP_ACT_ALIAS = [
  ['codigo',['codigo','cod']],
  ['nombre',['nombre']],
  ['tipo',['tipo']],
  ['estado',['estado']],
  ['marca',['marca']],
  ['modelo',['modelo']],
  ['serial',['serial','nserie','numerodeserie','numserie','serie']],
  ['ubicacion',['ubicacion']],
  ['asignado',['asignado']],
  ['depto',['depto','departamento']],
  ['compra',['fechacompra','fechadecompra','compra']],
  ['garantia',['garantia']],
  ['valor',['valor']],
  ['vida',['vida']],
  ['obs',['obs','observacion']]
];

const _IMP_TIPO_ALIAS = {
  telefono:'Teléfono IP', switch:'Switch / Hub', hub:'Switch / Hub', bocina:'Bocina / Audio',
  audio:'Bocina / Audio', celular:'Móvil', licencia:'Software', licenciadesoftware:'Software',
  antena:'Antena WiFi', tv:'Televisor', television:'Televisor', webcam:'Cámara', microfono:'Bocina / Audio',
  lector:'Lector de Código de Barras',
  patchpanel:'Cableado / Patch Panel', cableado:'Cableado / Patch Panel', ap:'Access Point'
};
const _IMP_ESTADO_ALIAS = {
  activo:'activo', mantenimiento:'mantenimiento', enmantenimiento:'mantenimiento',
  descarte:'descarte', baja:'descarte', dadodebaja:'descarte'
};

function _impTipoCanonico(txt){
  const n = _impNorm(txt);
  const clave = Object.keys(TIPO_ICON).find(k=>_impNorm(k) === n);
  return clave || _IMP_TIPO_ALIAS[n] || null;
}

function leerArchivoActivos(input){
  const file = input.files[0];
  if(!file) return;
  _impLeerArchivo(file, procesarArchivoActivos, msg=>{
    document.getElementById('import-activos-status').textContent = msg;
  });
}

function procesarArchivoActivos(hojas){
  const st = document.getElementById('import-activos-status');
  const enc = _impBuscarEncabezado(hojas, _IMP_ACT_ALIAS, ['nombre','tipo','estado']);
  if(!enc){
    window._importActivosData = [];
    document.getElementById('import-activos-preview').innerHTML = '';
    document.getElementById('import-activos-btn').disabled = true;
    st.textContent = '❌ No se encontró una fila de encabezados con las columnas NOMBRE, TIPO y ESTADO. Descarga la plantilla con el botón ⬇ Plantilla y no cambies los nombres de las columnas.';
    return;
  }

  let registros = [], errores = [];
  const vacio = v => String(v==null?'':v).trim() === '';

  enc.filas.forEach((cols, i)=>{
    if(cols.every(vacio)) return;
    const get = k => enc.idx[k]==null ? '' : String(cols[enc.idx[k]]==null?'':cols[enc.idx[k]]).trim();
    if(_impNorm(get('tipo')) === 'usardesplegable' || _impNorm(get('codigo')).startsWith('dejarvacio')) return;

    const obj = {};
    Object.keys(enc.idx).forEach(k=>{ obj[k] = get(k); });
    const filaNum = enc.filaEnc + 1 + i;
    const errs = [];
    Object.keys(obj).forEach(k=>{ const mot=_impCeldaPeligrosa(obj[k]); if(mot) errs.push(`${k}: ${mot}`); });

    if(!obj.nombre) errs.push('nombre vacío');

    const tipo = obj.tipo ? _impTipoCanonico(obj.tipo) : null;
    if(!obj.tipo) errs.push('tipo vacío');
    else if(!tipo) errs.push(`tipo inválido: "${obj.tipo}" (use uno de la hoja INSTRUCCIONES; el mobiliario va en el módulo Mobiliario)`);

    const estado = obj.estado ? _IMP_ESTADO_ALIAS[_impNorm(obj.estado)] : null;
    if(!obj.estado) errs.push('estado vacío');
    else if(!estado) errs.push(`estado inválido: "${obj.estado}" (use activo, mantenimiento o descarte)`);

    const valorNum = obj.valor ? parseFloat(String(obj.valor).replace(/[$\s,]/g,'')) : 0;
    if(obj.valor && isNaN(valorNum)) errs.push('valor no es número');
    const vidaNum = obj.vida ? parseInt(obj.vida,10) : 0;
    if(obj.vida && isNaN(vidaNum)) errs.push('vida útil no es número');

    _impEsq(errs,'activos',{nombre:obj.nombre,tipo:tipo||'',estado:estado||'',marca:obj.marca,modelo:obj.modelo,serial:obj.serial,ubicacion:obj.ubicacion,depto:obj.depto,compra:obj.compra,garantia:obj.garantia,valor:obj.valor?valorNum:'',vida:vidaNum||3,obs:obj.obs}); // se valida el valor FINAL que se enviará (sin vida = 3, igual que el formulario)
    if(errs.length){
      errores.push({fila:filaNum, nombre:obj.nombre||'(sin nombre)', errores:errs});
    } else {
      obj.tipo   = tipo;
      obj.estado = estado;
      obj.valor  = valorNum || 0;
      obj.vida   = vidaNum || 3;
      obj.codigo = '';
      registros.push(obj);
    }
  });

  window._importActivosData = registros;

  // Mostrar preview
  const statusEl = document.getElementById('import-activos-status');
  const previewEl = document.getElementById('import-activos-preview');

  let html = '';
  if(errores.length){
    html += `<div style="background:var(--red-l);border:1px solid var(--red-m);border-radius:6px;padding:10px;margin-bottom:10px;font-size:12px;">`;
    html += `<strong style="color:var(--red)">⚠ ${errores.length} fila(s) con errores (serán omitidas):</strong><br>`;
    errores.slice(0,5).forEach(e=>{
      html += `Fila ${_escHtml(e.fila)}: <em>${_escHtml(e.nombre)}</em> — ${_escHtml(e.errores.join(', '))}<br>`;
    });
    if(errores.length>5) html += `...y ${errores.length-5} más.`;
    html += `</div>`;
  }

  if(registros.length){
    html += `<div style="font-size:11px;margin-bottom:8px;color:var(--text2)"><strong>${registros.length} activo(s) listos para importar</strong> — Preview de los primeros 5:</div>`;
    html += `<div style="overflow-x:auto"><table style="width:100%;font-size:11px;border-collapse:collapse">`;
    html += `<thead><tr>`;
    ['Nombre','Tipo','Estado','Marca','Modelo','Ubicación'].forEach(h=>{
      html += `<th style="background:var(--navy);color:#fff;padding:4px 8px;text-align:left">${_escHtml(h)}</th>`;
    });
    html += '</tr></thead><tbody>';
    registros.slice(0,5).forEach((r,i)=>{
      const bg = i%2===0 ? '#fff' : '#f8f9fa';
      html += `<tr style="background:${_escHtml(bg)}">`;
      [r.nombre,r.tipo,r.estado,r.marca||'—',r.modelo||'—',r.ubicacion||'—'].forEach(v=>{
        html += `<td style="padding:4px 8px;border-bottom:1px solid #eee">${_escHtml(v)}</td>`;
      });
      html += '</tr>';
    });
    if(registros.length>5) html += `<tr><td colspan="6" style="padding:4px 8px;color:var(--text3);font-size:10px">...y ${registros.length-5} más</td></tr>`;
    html += '</tbody></table></div>';
  }

  previewEl.innerHTML = html;

  if(registros.length > 0){
    statusEl.textContent = `✅ ${registros.length} activo(s) válidos para importar${errores.length?` (${errores.length} con errores serán omitidos)`:''}`;
    document.getElementById('import-activos-btn').disabled = false;
  } else {
    statusEl.textContent = `❌ No hay registros válidos para importar. Corrige los ${errores.length} errores e intenta de nuevo.`;
    document.getElementById('import-activos-btn').disabled = true;
  }
}

async function ejecutarImportarActivos(){
  const registros = window._importActivosData || [];
  if(!registros.length) return;

  const btn = document.getElementById('import-activos-btn');
  btn.disabled = true;
  btn.textContent = 'Importando...';

  const statusEl = document.getElementById('import-activos-status');
  let ok=0, fail=0, primerError='';
  const _impRech = [];

  // Obtener el contador actual de activos para asignar códigos
  let cntBase = 0;
  try{
    const raw = await apiGet('activos');
    cntBase = Array.isArray(raw) ? raw.length : activos.length;
  }catch(e){ cntBase = activos.length; }

  for(let i=0; i<registros.length; i++){
    const r = registros[i];
    const codigo = 'ACT-'+String(cntBase+i+1).padStart(4,'0');
    const activo = {
      codigo, nombre:r.nombre, tipo:r.tipo, estado:r.estado,
      marca:r.marca||'', modelo:r.modelo||'', serial:r.serial||'',
      ubicacion:r.ubicacion||'', asignado:r.asignado||'',
      depto:r.depto||'', compra:r.compra||'', garantia:r.garantia||'',
      valor:r.valor||0, vida:r.vida||3, obs:r.obs||'',
      historial:JSON.stringify([{
        tipo:'Creación',
        desc:`Importado masivamente desde Excel por ${session.nombre}`,
        fecha:ts(), usuario:session.nombre, color:'blue'
      }]),
      fechaCreacion:ts()
    };
    // apiPostAsync lee la respuesta REAL del servidor (apiPost es "a ciegas")
    const res = await apiPostAsync('activos','insert',activo);
    if(res && res.ok){
      activos.push({...activo, historial:[{tipo:'Creación',desc:'Importado',fecha:ts(),usuario:session.nombre,color:'blue'}]});
      ok++;
    } else {
      fail++; _impRech.push({nombre:r.nombre||r.username, motivo:_impMotivo(res)});
      if(!primerError) primerError = _impMotivo(res);
    }

    statusEl.textContent = `Importando... ${i+1}/${registros.length} (${ok} confirmados, ${fail} errores)`;
  }

  // Registrar en auditoría
  audit('CREAR','Activos','MASIVO',`Importación masiva: ${ok} activos importados desde Excel`);

  statusEl.textContent = `✅ Importación completada: ${ok} activos importados correctamente${fail?` | ${fail} fallaron`:''}`;
  btn.textContent = 'Importar activos';
  btn.disabled = true;

  // Recargar datos
  await loadFromSheets();
  showToast(fail ? `⚠ ${ok} activos importados, ${fail} fallaron (${primerError}). Revisa e intenta con los restantes.` : `✅ ${ok} activos importados y confirmados por el servidor`, fail ? '' : 'success');
  if(!_impMostrarRech('import-activos-preview',_impRech)) cerrarImportarActivos();
}

// ── MODAL IMPORTAR USUARIOS ───────────────────────────────────────
function abrirModalImportarUsuarios(){
  document.getElementById('mod-importar-usuarios').classList.add('open');
  document.getElementById('import-usuarios-preview').innerHTML='';
  document.getElementById('import-usuarios-file').value='';
  document.getElementById('import-usuarios-status').textContent='Selecciona un archivo CSV o Excel para importar.';
  document.getElementById('import-usuarios-btn').disabled=true;
  window._importUsuariosData=[];
}

function cerrarImportarUsuarios(){
  document.getElementById('mod-importar-usuarios').classList.remove('open');
}

const _IMP_USR_ALIAS = [
  ['username',['username','usuario','user']],
  ['pass_temp',['passtemp','passwordtemp','contrasenatemp','contrasena','password','pass','clave']],
  ['rol',['rol']],
  ['nombre',['nombre']],
  ['email',['email','correo']],
  ['tel',['tel','telefono']],
  ['depto',['depto','departamento']],
  ['cargo',['cargo']],
  ['estado',['estado']]
];

function leerArchivoUsuarios(input){
  const file = input.files[0]; if(!file) return;
  _impLeerArchivo(file, procesarArchivoUsuarios, msg=>{
    document.getElementById('import-usuarios-status').textContent = msg;
  });
}

function procesarArchivoUsuarios(hojas){
  const st = document.getElementById('import-usuarios-status');
  const enc = _impBuscarEncabezado(hojas, _IMP_USR_ALIAS, ['username','rol','nombre','email']);
  if(!enc){
    window._importUsuariosData = [];
    document.getElementById('import-usuarios-preview').innerHTML = '';
    document.getElementById('import-usuarios-btn').disabled = true;
    st.textContent = '❌ No se encontró una fila de encabezados con las columnas username, rol, nombre y email.';
    return;
  }
  const ROLES = ['admin','tecnico','inventario','consultor'];
  let registros = [], errores = [];
  const vacio = v => String(v==null?'':v).trim() === '';

  enc.filas.forEach((cols, i)=>{
    if(cols.every(vacio)) return;
    const get = k => enc.idx[k]==null ? '' : String(cols[enc.idx[k]]==null?'':cols[enc.idx[k]]).trim();
    const primera = get('username');
    if(_impNorm(primera) === 'usuario' || primera.indexOf('←') !== -1) return;

    const obj = {};
    Object.keys(enc.idx).forEach(k=>{ obj[k] = get(k); });
    const errs = [];
    Object.keys(obj).forEach(k=>{ if(k==='pass_temp') return; const mot=_impCeldaPeligrosa(obj[k]); if(mot) errs.push(`${k}: ${mot}`); });
    if(!obj.username) errs.push('username vacío');
    else if(/\s/.test(obj.username)) errs.push('username con espacios');
    if(!obj.pass_temp) errs.push('contraseña vacía');
    else if(politicaPasswordError(obj.pass_temp,obj.username)) errs.push('la contraseña no cumple la política (mínimo 10 caracteres, no común)');
    if(!obj.rol) errs.push('rol vacío');
    else if(!ROLES.includes(_impNorm(obj.rol))) errs.push(`rol inválido: ${obj.rol}`);
    if(!obj.nombre) errs.push('nombre vacío');
    if(!obj.email || !obj.email.includes('@')) errs.push('email inválido');
    _impEsq(errs,'usuarios',{username:(obj.username||'').toLowerCase(),rol:_impNorm(obj.rol),nombre:obj.nombre,email:obj.email,tel:obj.tel,depto:obj.depto,cargo:obj.cargo,estado:(obj.estado||'activo').toLowerCase()});
    if(errs.length){
      errores.push({fila:enc.filaEnc + 1 + i, nombre:obj.username||'?', errores:errs});
    } else {
      registros.push({
        username:obj.username.toLowerCase(),
        passwordPlano:obj.pass_temp,
        mustChange:'true', rol:_impNorm(obj.rol),
        nombre:obj.nombre, email:obj.email,
        tel:obj.tel||'', depto:obj.depto||'', cargo:obj.cargo||'',
        estado:(obj.estado||'activo').toLowerCase(),
        fechaCreacion:ts(), ultimoAcceso:'Nunca'
      });
    }
  });

  window._importUsuariosData=registros;
  const statusEl=document.getElementById('import-usuarios-status');
  const previewEl=document.getElementById('import-usuarios-preview');
  let html='';
  if(errores.length){
    html+=`<div style="background:var(--red-l);border:1px solid var(--red-m);border-radius:6px;padding:10px;margin-bottom:10px;font-size:12px;"><strong style="color:var(--red)">⚠ ${errores.length} fila(s) con errores:</strong><br>`;
    errores.slice(0,5).forEach(e=>{html+=`Fila ${_escHtml(e.fila)}: ${_escHtml(e.nombre)} — ${_escHtml(e.errores.join(', '))}<br>`;});
    html+='</div>';
  }
  if(registros.length){
    html+=`<div style="font-size:11px;margin-bottom:8px;color:var(--text2)"><strong>${registros.length} usuario(s) listos para importar</strong></div>`;
    html+=`<table style="width:100%;font-size:11px;border-collapse:collapse"><thead><tr>`;
    ['Usuario','Rol','Nombre','Email','Estado'].forEach(h=>{html+=`<th style="background:var(--navy);color:#fff;padding:4px 8px;text-align:left">${_escHtml(h)}</th>`;});
    html+='</tr></thead><tbody>';
    registros.slice(0,5).forEach((r,i)=>{
      html+=`<tr style="background:${i%2===0?'#fff':'#f8f9fa'}">`;
      [r.username,r.rol,r.nombre,r.email,r.estado].forEach(v=>{html+=`<td style="padding:4px 8px;border-bottom:1px solid #eee">${_escHtml(v)}</td>`;});
      html+='</tr>';
    });
    if(registros.length>5) html+=`<tr><td colspan="5" style="padding:4px 8px;color:var(--text3);font-size:10px">...y ${registros.length-5} más</td></tr>`;
    html+='</tbody></table>';
  }
  previewEl.innerHTML=html;
  if(registros.length>0){
    statusEl.textContent=`✅ ${registros.length} usuario(s) válidos para importar`;
    document.getElementById('import-usuarios-btn').disabled=false;
  } else {
    statusEl.textContent=`❌ No hay registros válidos.`;
    document.getElementById('import-usuarios-btn').disabled=true;
  }
}

async function ejecutarImportarUsuarios(){
  const registros=window._importUsuariosData||[];
  if(!registros.length) return;
  const btn=document.getElementById('import-usuarios-btn');
  btn.disabled=true; btn.textContent='Importando...';
  let ok=0,fail=0,primerError='';
  const _impRech = [];
  for(const r of registros){
    // Verificar si ya existe
    if(usuarios.find(u=>u.username===r.username)){ fail++; if(!primerError) primerError='el usuario ya existe'; continue; }
    const res = await apiPostAsync('usuarios','insert',r);
    if(res && res.ok){ usuarios.push(r); ok++; }
    else { fail++; _impRech.push({nombre:r.nombre||r.username, motivo:_impMotivo(res)}); if(!primerError) primerError = _impMotivo(res); }
  }
  audit('CREAR','Usuarios','MASIVO',`Importación masiva: ${ok} usuarios importados`);
  document.getElementById('import-usuarios-status').textContent=
    `✅ ${ok} usuarios importados${fail?` | ${fail} fallaron (${primerError})`:''}`;
  btn.textContent='Importar usuarios';
  showToast(fail ? `⚠ ${ok} usuarios importados, ${fail} fallaron (${primerError})` : `✅ ${ok} usuarios importados y confirmados`, fail ? '' : 'success');
  if(!_impMostrarRech('import-usuarios-preview',_impRech)) cerrarImportarUsuarios();
  await loadFromSheets();
}


// ── IMPORTAR / PLANTILLA MOBILIARIO ───────────────────────────────
const _IMP_MOB_ALIAS = [
  ['codigo',['codigo','cod']],
  ['nombre',['descripcion','nombre']],
  ['tipo',['tipo']],
  ['cantidad',['cantidad','cant']],
  ['condicion',['condicion','estado']],
  ['ubicacion',['ubicacion','aula']],
  ['depto',['depto','departamento']],
  ['material',['material']],
  ['color',['color']],
  ['valor',['valorunitario','valor']],
  ['obs',['obs','observacion']]
];
const _IMP_MOB_TIPOS = ['Silla','Escritorio','Mesa','Pizarra','Locker','Estante','Armario','Otro'];
const _IMP_MOB_MATERIALES = ['Madera','Metal','Plástico','Mixto'];
const _IMP_MOB_COND = {
  bueno:'bueno', buena:'bueno', regular:'regular',
  deteriorado:'deteriorado', deteriorada:'deteriorado', baja:'baja', dadodebaja:'baja'
};

function _impEnLista(lista, txt){
  const n = _impNorm(txt), n2 = n.replace(/s$/,'');
  return lista.find(x=>{ const k=_impNorm(x); return k===n || k===n2; }) || null;
}

function descargarPlantillaMob(){
  cargarSheetJS(()=>{
    const wb = XLSX.utils.book_new();
    const inst = [
      ['SAGAE — Plantilla de Carga Masiva de Mobiliario'],
      ['Sistema de Activos y Gestión Administrativa Educativa  ·  Desarrollado por RYE Design'],
      [''],
      ['PASOS PARA COMPLETAR ESTA PLANTILLA'],
      ['PASO 1', 'Ir a la hoja "DATOS MOBILIARIO" (pestaña en la parte inferior)'],
      ['PASO 2', 'Llenar cada fila desde la fila 5 (la fila 4 es un ejemplo: reemplácela o bórrela)'],
      ['PASO 3', 'NO modificar las filas 1, 2 y 3 (son los encabezados del sistema)'],
      ['PASO 4', 'Guardar el archivo y subirlo con ⬆ Importar Excel en el módulo Mobiliario'],
      [''],
      ['REGLAS IMPORTANTES'],
      ['⚠ NO modificar', 'Las filas 1, 2 y 3 de la hoja de datos'],
      ['⚠ NO agregar', 'Columnas nuevas ni cambiar los nombres de las columnas'],
      ['✅ Campos con *', 'Son OBLIGATORIOS — no dejarlos vacíos'],
      ['✅ Cantidad', 'Número entero desde 1 (si se deja vacío se toma 1)'],
      ['✅ Valor unitario', 'Solo el número, sin $ ni comas  (ejemplo: 45)'],
      ['✅ Columna CÓDIGO', 'Dejarla VACÍA — el sistema la asigna automáticamente (MOB-0001...)'],
      [''],
      ['VALORES VÁLIDOS PARA COLUMNA TIPO'],
      _IMP_MOB_TIPOS,
      [''],
      ['VALORES VÁLIDOS PARA COLUMNA CONDICIÓN'],
      ['bueno', 'regular', 'deteriorado', 'baja'],
      [''],
      ['VALORES VÁLIDOS PARA COLUMNA MATERIAL (opcional)'],
      _IMP_MOB_MATERIALES,
      [''],
      ['¿Dudas? Contacta a RYE Design: corpas84@hotmail.com  ·  (507) 6225-1042']
    ];
    const wsInst = XLSX.utils.aoa_to_sheet(inst);
    wsInst['!cols'] = [{wch:22},{wch:65}];
    XLSX.utils.book_append_sheet(wb, wsInst, '📋 INSTRUCCIONES');

    const LABELS  = ['CÓDIGO','DESCRIPCIÓN *','TIPO *','CANTIDAD *','CONDICIÓN *','UBICACIÓN / AULA','DEPARTAMENTO','MATERIAL','COLOR','VALOR UNITARIO ($)','OBSERVACIONES'];
    const HINTS   = ['Dejar VACÍO\n(auto-asignado)','Nombre descriptivo\ndel elemento','Usar valores de\nla hoja INSTRUCCIONES','Número entero\n(ej: 30)','bueno, regular,\ndeteriorado o baja','Aula o espacio','Área o departamento','Madera, Metal,\nPlástico o Mixto','Ej: Negro','Solo número (ej: 45)','Notas adicionales'];
    const EJEMPLO = ['','Silla de estudiante','Silla',30,'bueno','Aula 101','Primaria','Plástico','Azul',45,'Lote entregado en 2026'];
    const wsData = XLSX.utils.aoa_to_sheet([
      ['SAGAE — DATOS DE MOBILIARIO  ·  Complete desde la fila 5  ·  NO modificar filas 1, 2, 3 y 4'],
      LABELS, HINTS, EJEMPLO
    ]);
    wsData['!cols'] = [14,30,16,12,18,22,20,14,14,18,32].map(w=>({wch:w}));
    wsData['!rows'] = [{hpt:20},{hpt:22},{hpt:40},{hpt:18}];
    XLSX.utils.book_append_sheet(wb, wsData, '📥 DATOS MOBILIARIO');

    const wbout = XLSX.write(wb, {bookType:'xlsx', type:'array'});
    const blob = new Blob([wbout], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'SAGAE_Plantilla_Mobiliario.xlsx';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('✅ Plantilla de mobiliario descargada. Llénala y súbela con ⬆ Importar Excel','success');
  });
}

function abrirModalImportarMob(){
  document.getElementById('mod-importar-mob').classList.add('open');
  document.getElementById('import-mob-preview').innerHTML = '';
  document.getElementById('import-mob-file').value = '';
  document.getElementById('import-mob-status').textContent = 'Selecciona un archivo CSV o Excel (.xlsx) para importar.';
  document.getElementById('import-mob-btn').disabled = true;
  window._importMobData = [];
}

function cerrarImportarMob(){
  document.getElementById('mod-importar-mob').classList.remove('open');
}

function leerArchivoMob(input){
  const file = input.files[0];
  if(!file) return;
  _impLeerArchivo(file, procesarArchivoMob, msg=>{
    document.getElementById('import-mob-status').textContent = msg;
  });
}

function procesarArchivoMob(hojas){
  const st = document.getElementById('import-mob-status');
  const prev = document.getElementById('import-mob-preview');
  const btn = document.getElementById('import-mob-btn');
  const enc = _impBuscarEncabezado(hojas, _IMP_MOB_ALIAS, ['nombre','tipo']);
  if(!enc){
    window._importMobData = [];
    prev.innerHTML = '';
    btn.disabled = true;
    st.textContent = '❌ No se encontró una fila de encabezados con las columnas DESCRIPCIÓN y TIPO. Descarga la plantilla con el botón ⬇ Plantilla y no cambies los nombres de las columnas.';
    return;
  }

  let registros = [], errores = [];
  const vacio = v => String(v==null?'':v).trim() === '';

  enc.filas.forEach((cols, i)=>{
    if(cols.every(vacio)) return;
    const get = k => enc.idx[k]==null ? '' : String(cols[enc.idx[k]]==null?'':cols[enc.idx[k]]).trim();
    if(_impNorm(get('tipo')) === 'usardesplegable' || _impNorm(get('codigo')).startsWith('dejarvacio') || _impNorm(get('tipo')).startsWith('usarvalores')) return;

    const obj = {};
    Object.keys(enc.idx).forEach(k=>{ obj[k] = get(k); });
    const errs = [];
    Object.keys(obj).forEach(k=>{ const mot=_impCeldaPeligrosa(obj[k]); if(mot) errs.push(`${k}: ${mot}`); });

    if(!obj.nombre) errs.push('descripción vacía');

    const tipo = obj.tipo ? _impEnLista(_IMP_MOB_TIPOS, obj.tipo) : null;
    if(!obj.tipo) errs.push('tipo vacío');
    else if(!tipo) errs.push(`tipo inválido: "${obj.tipo}" (use: ${_IMP_MOB_TIPOS.join(', ')})`);

    let cantidad = 1;
    if(obj.cantidad){
      cantidad = parseInt(String(obj.cantidad).replace(/[\s,]/g,''),10);
      if(isNaN(cantidad) || cantidad < 1) errs.push(`cantidad inválida: "${obj.cantidad}"`);
    }

    let condicion = 'bueno';
    if(obj.condicion){
      condicion = _IMP_MOB_COND[_impNorm(obj.condicion)];
      if(!condicion) errs.push(`condición inválida: "${obj.condicion}" (use bueno, regular, deteriorado o baja)`);
    }

    let material = '';
    if(obj.material){
      material = _impEnLista(_IMP_MOB_MATERIALES, obj.material);
      if(!material) errs.push(`material inválido: "${obj.material}" (use ${_IMP_MOB_MATERIALES.join(', ')})`);
    }

    const valorNum = obj.valor ? parseFloat(String(obj.valor).replace(/[$\s,]/g,'')) : 0;
    if(obj.valor && isNaN(valorNum)) errs.push('valor no es número');

    _impEsq(errs,'mobiliario',{nombre:obj.nombre,tipo:tipo||'',cantidad:cantidad,condicion,material,ubicacion:obj.ubicacion,depto:obj.depto,color:obj.color,valor:obj.valor?valorNum:'',obs:obj.obs});
    if(errs.length){
      errores.push({fila:enc.filaEnc + 1 + i, nombre:obj.nombre||'(sin descripción)', errores:errs});
    } else {
      registros.push({
        nombre:obj.nombre, tipo, cantidad, condicion, material,
        ubicacion:obj.ubicacion||'', depto:obj.depto||'', color:obj.color||'',
        valor:valorNum||0, obs:obj.obs||''
      });
    }
  });

  window._importMobData = registros;

  let html = '';
  if(errores.length){
    html += `<div style="background:var(--red-l);border:1px solid var(--red-m);border-radius:6px;padding:10px;margin-bottom:10px;font-size:12px;">`;
    html += `<strong style="color:var(--red)">⚠ ${errores.length} fila(s) con errores (serán omitidas):</strong><br>`;
    errores.slice(0,5).forEach(e=>{
      html += `Fila ${_escHtml(e.fila)}: <em>${_escHtml(e.nombre)}</em> — ${_escHtml(e.errores.join(', '))}<br>`;
    });
    if(errores.length>5) html += `...y ${errores.length-5} más.`;
    html += `</div>`;
  }
  if(registros.length){
    const totalUnid = registros.reduce((s,r)=>s+r.cantidad,0);
    html += `<div style="font-size:11px;margin-bottom:8px;color:var(--text2)"><strong>${registros.length} elemento(s) listos para importar</strong> (${_escHtml(totalUnid)} unidades) — Preview de los primeros 5:</div>`;
    html += `<div style="overflow-x:auto"><table style="width:100%;font-size:11px;border-collapse:collapse"><thead><tr>`;
    ['Descripción','Tipo','Cant.','Condición','Ubicación','Valor'].forEach(h=>{
      html += `<th style="background:var(--navy);color:#fff;padding:4px 8px;text-align:left">${_escHtml(h)}</th>`;
    });
    html += '</tr></thead><tbody>';
    registros.slice(0,5).forEach((r,i)=>{
      html += `<tr style="background:${i%2===0?'#fff':'#f8f9fa'}">`;
      [r.nombre,r.tipo,r.cantidad,r.condicion,r.ubicacion||'—',r.valor?('$'+r.valor):'—'].forEach(v=>{
        html += `<td style="padding:4px 8px;border-bottom:1px solid #eee">${_escHtml(v)}</td>`;
      });
      html += '</tr>';
    });
    if(registros.length>5) html += `<tr><td colspan="6" style="padding:4px 8px;color:var(--text3);font-size:10px">...y ${registros.length-5} más</td></tr>`;
    html += '</tbody></table></div>';
  }
  prev.innerHTML = html;

  if(registros.length > 0){
    st.textContent = `✅ ${registros.length} elemento(s) válidos para importar${errores.length?` (${errores.length} con errores serán omitidos)`:''}`;
    btn.disabled = false;
  } else {
    st.textContent = `❌ No hay registros válidos para importar. Corrige los ${errores.length} errores e intenta de nuevo.`;
    btn.disabled = true;
  }
}

async function ejecutarImportarMob(){
  const registros = window._importMobData || [];
  if(!registros.length) return;
  const btn = document.getElementById('import-mob-btn');
  const st = document.getElementById('import-mob-status');
  btn.disabled = true; btn.textContent = 'Importando...';
  let ok = 0, fail = 0, primerError = '';
  const _impRech = [];

  for(let i=0; i<registros.length; i++){
    const r = registros[i];
    const obj = {
      codigo:'', nombre:r.nombre, tipo:r.tipo, condicion:r.condicion, cantidad:r.cantidad,
      ubicacion:r.ubicacion, depto:r.depto, material:r.material, color:r.color,
      valor:r.valor, foto:'', obs:r.obs, estado:'activo',
      historial:JSON.stringify([{
        tipo:'Creación', desc:`Importado masivamente desde Excel por ${session.nombre}`,
        fecha:ts(), usuario:session.nombre, color:'blue'
      }]),
      fechaCreacion:ts()
    };
    const res = await apiPostAsync('mobiliario','insert',obj);
    if(res && res.ok) ok++;
    else { fail++; _impRech.push({nombre:r.nombre||r.username, motivo:_impMotivo(res)}); if(!primerError) primerError = _impMotivo(res); }
    st.textContent = `Importando... ${i+1}/${registros.length} (${ok} confirmados, ${fail} errores)`;
  }

  audit('CREAR','Mobiliario','MASIVO',`Importación masiva: ${ok} elementos de mobiliario importados desde Excel`);
  try{
    const raw = await apiGet('mobiliario');
    mobiliario = raw.map(r=>({...r,cantidad:_cantMob(r.cantidad),valor:parseFloat(r.valor)||0,historial:parseHist(r.historial)}));
    _reinyectarPendientes('mobiliario');
  }catch(e){ /* la lista se refresca al recargar */ }

  btn.textContent = 'Importar mobiliario';
  if(!_impMostrarRech('import-mob-preview',_impRech)) cerrarImportarMob();
  renderMobiliario();
  showToast(fail ? `⚠ ${ok} elementos importados, ${fail} fallaron (${primerError}). Revisa e intenta con los restantes.` : `✅ ${ok} elementos de mobiliario importados y confirmados`, fail ? '' : 'success');
}

// ── IMPORTAR / PLANTILLA DEPARTAMENTOS ────────────────────────────
const _IMP_DEP_ALIAS = [
  ['codigo',['codigo','cod']],
  ['nombre',['nombredeldepartamento','nombre','departamento']],
  ['desc',['descripcion','desc']],
  ['responsable',['responsable']],
  ['estado',['estado']]
];
const _IMP_DEP_ESTADO = { activo:'activo', activa:'activo', inactivo:'inactivo', inactiva:'inactivo' };

function descargarPlantillaDep(){
  cargarSheetJS(()=>{
    const wb = XLSX.utils.book_new();
    const inst = [
      ['SAGAE — Plantilla de Carga Masiva de Departamentos'],
      ['Sistema de Activos y Gestión Administrativa Educativa  ·  Desarrollado por RYE Design'],
      [''],
      ['PASOS PARA COMPLETAR ESTA PLANTILLA'],
      ['PASO 1', 'Ir a la hoja "DATOS DEPARTAMENTOS" (pestaña en la parte inferior)'],
      ['PASO 2', 'Llenar cada fila desde la fila 5 (la fila 4 es un ejemplo: reemplácela o bórrela)'],
      ['PASO 3', 'NO modificar las filas 1, 2 y 3 (son los encabezados del sistema)'],
      ['PASO 4', 'Guardar el archivo y subirlo con ⬆ Importar Excel en el módulo Departamentos'],
      [''],
      ['REGLAS IMPORTANTES'],
      ['⚠ NO modificar', 'Las filas 1, 2 y 3 de la hoja de datos'],
      ['⚠ NO agregar', 'Columnas nuevas ni cambiar los nombres de las columnas'],
      ['✅ Campos con *', 'Son OBLIGATORIOS — no dejarlos vacíos'],
      ['✅ Nombre', 'Escríbalo exactamente como debe verse en todo el sistema. Si ya existe un departamento con ese nombre, la fila se omite (no se modifica el existente)'],
      ['✅ Columna CÓDIGO', 'Dejarla VACÍA — el sistema la asigna automáticamente (DEP-001...)'],
      ['✅ Responsable', 'Opcional. Debe ser una persona ya registrada en el módulo Personas. Si todavía no las ha cargado, déjelo vacío y asígnelo después'],
      ['✅ Estado', 'activo o inactivo. Si se deja vacío se toma activo'],
      [''],
      ['¿Dudas? Contacta a RYE Design: corpas84@hotmail.com  ·  (507) 6225-1042']
    ];
    const wsInst = XLSX.utils.aoa_to_sheet(inst);
    wsInst['!cols'] = [{wch:22},{wch:75}];
    XLSX.utils.book_append_sheet(wb, wsInst, '📋 INSTRUCCIONES');

    const LABELS  = ['CÓDIGO','NOMBRE DEL DEPARTAMENTO *','DESCRIPCIÓN','RESPONSABLE','ESTADO'];
    const HINTS   = ['Dejar VACÍO\n(auto-asignado)','Escríbalo exactamente\ncomo debe verse','Opcional','Opcional: persona ya\nregistrada en Personas','activo o inactivo\n(vacío = activo)'];
    const EJEMPLO = ['','Informática','Tecnología e informática','','activo'];
    const wsData = XLSX.utils.aoa_to_sheet([
      ['SAGAE — DATOS DE DEPARTAMENTOS  ·  Complete desde la fila 5  ·  NO modificar filas 1, 2, 3 y 4'],
      LABELS, HINTS, EJEMPLO
    ]);
    wsData['!cols'] = [14,32,40,28,18].map(w=>({wch:w}));
    wsData['!rows'] = [{hpt:20},{hpt:22},{hpt:40},{hpt:18}];
    XLSX.utils.book_append_sheet(wb, wsData, '📥 DATOS DEPARTAMENTOS');

    const wbout = XLSX.write(wb, {bookType:'xlsx', type:'array'});
    const blob = new Blob([wbout], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'SAGAE_Plantilla_Departamentos.xlsx';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('✅ Plantilla de departamentos descargada. Llénala y súbela con ⬆ Importar Excel','success');
  });
}

function abrirModalImportarDep(){
  if(!session || session.rol !== 'admin'){ showToast('Solo un administrador puede importar departamentos',''); return; }
  document.getElementById('mod-importar-dep').classList.add('open');
  document.getElementById('import-dep-preview').innerHTML = '';
  document.getElementById('import-dep-file').value = '';
  document.getElementById('import-dep-status').textContent = 'Selecciona un archivo CSV o Excel (.xlsx) para importar.';
  document.getElementById('import-dep-btn').disabled = true;
  window._importDepData = [];
}

function cerrarImportarDep(){
  document.getElementById('mod-importar-dep').classList.remove('open');
}

function leerArchivoDep(input){
  const file = input.files[0];
  if(!file) return;
  _impLeerArchivo(file, procesarArchivoDep, msg=>{
    document.getElementById('import-dep-status').textContent = msg;
  });
}

function procesarArchivoDep(hojas){
  const st = document.getElementById('import-dep-status');
  const prev = document.getElementById('import-dep-preview');
  const btn = document.getElementById('import-dep-btn');
  const enc = _impBuscarEncabezado(hojas, _IMP_DEP_ALIAS, ['nombre']);
  if(!enc){
    window._importDepData = [];
    prev.innerHTML = '';
    btn.disabled = true;
    st.textContent = '❌ No se encontró una fila de encabezados con la columna NOMBRE DEL DEPARTAMENTO. Descarga la plantilla con el botón ⬇ Plantilla y no cambies los nombres de las columnas.';
    return;
  }

  const existentes = new Map();
  (Array.isArray(departamentos) ? departamentos : []).forEach(d=>{ existentes.set(_impNorm(d.nombre), d.estado === 'eliminado'); });
  const personasOk = new Map();
  (Array.isArray(personas) ? personas : []).filter(p=>p.estado !== 'eliminado').forEach(p=>{ personasOk.set(_impNorm(p.nombre), p.nombre); });
  const vistos = new Map();
  let registros = [], errores = [];
  const vacio = v => String(v==null?'':v).trim() === '';

  enc.filas.forEach((cols, i)=>{
    if(cols.every(vacio)) return;
    const get = k => enc.idx[k]==null ? '' : String(cols[enc.idx[k]]==null?'':cols[enc.idx[k]]).trim();
    if(_impNorm(get('codigo')).startsWith('dejarvacio')) return;

    const obj = {};
    Object.keys(enc.idx).forEach(k=>{ obj[k] = get(k); });
    const filaNum = enc.filaEnc + 1 + i;
    const errs = [];
    Object.keys(obj).forEach(k=>{ const mot=_impCeldaPeligrosa(obj[k]); if(mot) errs.push(`${k}: ${mot}`); });

    if(!obj.nombre) errs.push('nombre vacío');
    else if(obj.nombre.length > 100) errs.push('nombre demasiado largo (máximo 100 caracteres)');
    if(obj.desc && obj.desc.length > 300) errs.push('descripción demasiado larga (máximo 300 caracteres)');

    let estado = 'activo';
    if(obj.estado){
      estado = _IMP_DEP_ESTADO[_impNorm(obj.estado)];
      if(!estado) errs.push(`estado inválido: "${obj.estado}" (use activo o inactivo)`);
    }

    let responsable = '';
    if(obj.responsable){
      responsable = personasOk.get(_impNorm(obj.responsable)) || '';
      if(!responsable) errs.push(`responsable "${obj.responsable}" no está registrado en Personas (déjelo vacío y asígnelo después)`);
    }

    if(obj.nombre){
      const n = _impNorm(obj.nombre);
      if(existentes.has(n)) errs.push(existentes.get(n) ? 'ya existe y está eliminado (restáurelo desde el sistema)' : 'ya existe en el sistema (se omite, no se modifica)');
      else if(vistos.has(n)) errs.push(`repetido en el archivo (ya aparece en la fila ${vistos.get(n)})`);
    }

    _impEsq(errs,'departamentos',{nombre:obj.nombre,desc:obj.desc,responsable,estado});
    if(errs.length){
      errores.push({fila:filaNum, nombre:obj.nombre||'(sin nombre)', errores:errs});
    } else {
      vistos.set(_impNorm(obj.nombre), filaNum);
      registros.push({ nombre:obj.nombre, desc:obj.desc||'', responsable, estado });
    }
  });

  window._importDepData = registros;

  let html = '';
  if(errores.length){
    html += `<div style="background:var(--red-l);border:1px solid var(--red-m);border-radius:6px;padding:10px;margin-bottom:10px;font-size:12px;">`;
    html += `<strong style="color:var(--red)">⚠ ${errores.length} fila(s) con errores u omitidas:</strong><br>`;
    errores.slice(0,6).forEach(e=>{
      html += `Fila ${_escHtml(e.fila)}: <em>${_escHtml(e.nombre)}</em> — ${_escHtml(e.errores.join(', '))}<br>`;
    });
    if(errores.length>6) html += `...y ${errores.length-6} más.`;
    html += `</div>`;
  }
  if(registros.length){
    html += `<div style="font-size:11px;margin-bottom:8px;color:var(--text2)"><strong>${registros.length} departamento(s) listos para importar</strong> — Preview de los primeros 8:</div>`;
    html += `<div style="overflow-x:auto"><table style="width:100%;font-size:11px;border-collapse:collapse"><thead><tr>`;
    ['Nombre','Descripción','Responsable','Estado'].forEach(h=>{
      html += `<th style="background:var(--navy);color:#fff;padding:4px 8px;text-align:left">${_escHtml(h)}</th>`;
    });
    html += '</tr></thead><tbody>';
    registros.slice(0,8).forEach((r,i)=>{
      html += `<tr style="background:${i%2===0?'#fff':'#f8f9fa'}">`;
      [r.nombre,r.desc||'—',r.responsable||'—',r.estado].forEach(v=>{
        html += `<td style="padding:4px 8px;border-bottom:1px solid #eee">${_escHtml(v)}</td>`;
      });
      html += '</tr>';
    });
    if(registros.length>8) html += `<tr><td colspan="4" style="padding:4px 8px;color:var(--text3);font-size:10px">...y ${registros.length-8} más</td></tr>`;
    html += '</tbody></table></div>';
  }
  prev.innerHTML = html;

  if(registros.length > 0){
    st.textContent = `✅ ${registros.length} departamento(s) válidos para importar${errores.length?` (${errores.length} omitidos)`:''}`;
    btn.disabled = false;
  } else {
    st.textContent = `❌ No hay registros válidos para importar. Revisa los ${errores.length} motivos de arriba e intenta de nuevo.`;
    btn.disabled = true;
  }
}

async function ejecutarImportarDep(){
  if(!session || session.rol !== 'admin'){ showToast('Solo un administrador puede importar departamentos',''); return; }
  const registros = window._importDepData || [];
  if(!registros.length) return;
  const btn = document.getElementById('import-dep-btn');
  const st = document.getElementById('import-dep-status');
  btn.disabled = true; btn.textContent = 'Importando...';
  let ok = 0, fail = 0, primerError = '';
  const _impRech = [];

  for(let i=0; i<registros.length; i++){
    const r = registros[i];
    const obj = { codigo:'', nombre:r.nombre, desc:r.desc, responsable:r.responsable, estado:r.estado, fechaCreacion:ts() };
    const res = await apiPostAsync('departamentos','insert',obj);
    if(res && res.ok) ok++;
    else { fail++; _impRech.push({nombre:r.nombre||r.username, motivo:_impMotivo(res)}); if(!primerError) primerError = _impMotivo(res); }
    st.textContent = `Importando... ${i+1}/${registros.length} (${ok} confirmados, ${fail} errores)`;
  }

  audit('CREAR','Departamentos','MASIVO',`Importación masiva: ${ok} departamentos importados desde Excel`);
  try{
    const raw = await apiGet('departamentos');
    if(Array.isArray(raw)) departamentos = raw.map(r=>({...r}));
  }catch(e){ /* la lista se refresca al recargar */ }

  btn.textContent = 'Importar departamentos';
  if(!_impMostrarRech('import-dep-preview',_impRech)) cerrarImportarDep();
  buildDataLists();
  renderDepartamentos();
  showToast(fail ? `⚠ ${ok} departamentos importados, ${fail} fallaron (${primerError}). Revisa e intenta con los restantes.` : `✅ ${ok} departamentos importados y confirmados`, fail ? '' : 'success');
}

// ── IMPORTAR / PLANTILLA PERSONAS ─────────────────────────────────
const _IMP_PER_ALIAS = [
  ['codigo',['codigo','cod']],
  ['nombre',['nombrecompleto','nombre']],
  ['cargo',['cargo','funcion']],
  ['depto',['departamento','depto']],
  ['email',['correoelectronico','correo','email']],
  ['tel',['telefono','tel']],
  ['obs',['observaciones','observacion','obs']],
  ['estado',['estado']]
];
const _IMP_PER_ESTADO = { activo:'activo', activa:'activo', inactivo:'inactivo', inactiva:'inactivo' };

function _impPuedeImportarPersonas(){
  return !!session && ['admin','inventario'].includes(session.rol);
}

function descargarPlantillaPer(){
  cargarSheetJS(()=>{
    const wb = XLSX.utils.book_new();
    const inst = [
      ['SAGAE — Plantilla de Carga Masiva de Personas'],
      ['Sistema de Activos y Gestión Administrativa Educativa  ·  Desarrollado por RYE Design'],
      [''],
      ['PASOS PARA COMPLETAR ESTA PLANTILLA'],
      ['PASO 1', 'Cargue primero los DEPARTAMENTOS en SAGAE: la columna Departamento solo acepta departamentos ya registrados'],
      ['PASO 2', 'Ir a la hoja "DATOS PERSONAS" (pestaña en la parte inferior)'],
      ['PASO 3', 'Llenar cada fila desde la fila 5 (la fila 4 es un ejemplo: reemplácela o bórrela)'],
      ['PASO 4', 'NO modificar las filas 1, 2 y 3 (son los encabezados del sistema)'],
      ['PASO 5', 'Guardar el archivo y subirlo con ⬆ Importar Excel en el módulo Personas'],
      [''],
      ['REGLAS IMPORTANTES'],
      ['⚠ NO modificar', 'Las filas 1, 2 y 3 de la hoja de datos'],
      ['⚠ NO agregar', 'Columnas nuevas ni cambiar los nombres de las columnas'],
      ['✅ Campos con *', 'Son OBLIGATORIOS — no dejarlos vacíos'],
      ['✅ Nombre', 'Nombre y apellido completos. Si ya existe una persona con ese nombre, la fila se omite (no se modifica la existente)'],
      ['✅ Departamento', 'Debe estar ya registrado y activo en el módulo Departamentos. Opcional'],
      ['✅ Correo', 'Formato nombre@dominio.com. Es el que recibe los avisos de equipos asignados. Opcional'],
      ['✅ Columna CÓDIGO', 'Dejarla VACÍA — el sistema la asigna automáticamente (PER-0001...)'],
      ['✅ Estado', 'activo o inactivo. Si se deja vacío se toma activo'],
      ['ℹ Espacio responsable', 'No se carga aquí. Se asigna después, desde el módulo Espacios'],
      [''],
      ['PRIVACIDAD (Ley 81 de 2019)', 'Este archivo contiene datos personales. Guárdelo en un lugar seguro y bórrelo cuando termine la carga. SAGAE procesa el archivo en su navegador y no lo conserva'],
      [''],
      ['¿Dudas? Contacta a RYE Design: corpas84@hotmail.com  ·  (507) 6225-1042']
    ];
    const wsInst = XLSX.utils.aoa_to_sheet(inst);
    wsInst['!cols'] = [{wch:26},{wch:80}];
    XLSX.utils.book_append_sheet(wb, wsInst, '📋 INSTRUCCIONES');

    const LABELS  = ['CÓDIGO','NOMBRE COMPLETO *','CARGO / FUNCIÓN','DEPARTAMENTO','CORREO ELECTRÓNICO','TELÉFONO','OBSERVACIONES','ESTADO'];
    const HINTS   = ['Dejar VACÍO\n(auto-asignado)','Nombre y apellido','Ej: Docente de\nInformática','Departamento ya\nregistrado','nombre@dominio.com','Ej: 6123-4567','Notas adicionales','activo o inactivo\n(vacío = activo)'];
    const EJEMPLO = ['','María González Herrera','Docente de Informática','','maria.gonzalez@ejemplo.edu.pa','6123-4567','','activo'];
    const wsData = XLSX.utils.aoa_to_sheet([
      ['SAGAE — DATOS DE PERSONAS  ·  Complete desde la fila 5  ·  NO modificar filas 1, 2, 3 y 4'],
      LABELS, HINTS, EJEMPLO
    ]);
    wsData['!cols'] = [14,30,28,24,32,16,30,18].map(w=>({wch:w}));
    wsData['!rows'] = [{hpt:20},{hpt:22},{hpt:40},{hpt:18}];
    XLSX.utils.book_append_sheet(wb, wsData, '📥 DATOS PERSONAS');

    const wbout = XLSX.write(wb, {bookType:'xlsx', type:'array'});
    const blob = new Blob([wbout], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'SAGAE_Plantilla_Personas.xlsx';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('✅ Plantilla de personas descargada. Llénala y súbela con ⬆ Importar Excel','success');
  });
}

function abrirModalImportarPer(){
  if(!_impPuedeImportarPersonas()){ showToast('Solo administración o inventario pueden importar personas',''); return; }
  document.getElementById('mod-importar-per').classList.add('open');
  document.getElementById('import-per-preview').innerHTML = '';
  document.getElementById('import-per-file').value = '';
  document.getElementById('import-per-status').textContent = 'Selecciona un archivo CSV o Excel (.xlsx) para importar.';
  document.getElementById('import-per-btn').disabled = true;
  window._importPerData = [];
}

function cerrarImportarPer(){
  document.getElementById('mod-importar-per').classList.remove('open');
  document.getElementById('import-per-preview').innerHTML = '';
  window._importPerData = [];
}

function leerArchivoPer(input){
  const file = input.files[0];
  if(!file) return;
  _impLeerArchivo(file, procesarArchivoPer, msg=>{
    document.getElementById('import-per-status').textContent = msg;
  });
}

function procesarArchivoPer(hojas){
  const st = document.getElementById('import-per-status');
  const prev = document.getElementById('import-per-preview');
  const btn = document.getElementById('import-per-btn');
  const enc = _impBuscarEncabezado(hojas, _IMP_PER_ALIAS, ['nombre']);
  if(!enc){
    window._importPerData = [];
    prev.innerHTML = '';
    btn.disabled = true;
    st.textContent = '❌ No se encontró una fila de encabezados con la columna NOMBRE COMPLETO. Descarga la plantilla con el botón ⬇ Plantilla y no cambies los nombres de las columnas.';
    return;
  }

  const existentes = new Map();
  (Array.isArray(personas) ? personas : []).forEach(p=>{ existentes.set(_impNorm(p.nombre), p.estado === 'eliminado'); });
  const deptosOk = new Map(), deptosInactivos = new Set();
  (Array.isArray(departamentos) ? departamentos : []).forEach(d=>{
    if(d.estado === 'eliminado') return;
    if(d.estado === 'inactivo') deptosInactivos.add(_impNorm(d.nombre));
    else deptosOk.set(_impNorm(d.nombre), d.nombre);
  });
  const vistos = new Map();
  let registros = [], errores = [];
  const vacio = v => String(v==null?'':v).trim() === '';
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  enc.filas.forEach((cols, i)=>{
    if(cols.every(vacio)) return;
    const get = k => enc.idx[k]==null ? '' : String(cols[enc.idx[k]]==null?'':cols[enc.idx[k]]).trim();
    if(_impNorm(get('codigo')).startsWith('dejarvacio')) return;

    const obj = {};
    Object.keys(enc.idx).forEach(k=>{ obj[k] = get(k); });
    const filaNum = enc.filaEnc + 1 + i;
    const errs = [];
    Object.keys(obj).forEach(k=>{ const mot=_impCeldaPeligrosa(obj[k]); if(mot) errs.push(`${k}: ${mot}`); });

    if(!obj.nombre) errs.push('nombre vacío');
    else if(obj.nombre.length > 100) errs.push('nombre demasiado largo (máximo 100 caracteres)');
    if(obj.cargo && obj.cargo.length > 100) errs.push('cargo demasiado largo (máximo 100 caracteres)');
    if(obj.tel && obj.tel.length > 30) errs.push('teléfono demasiado largo (máximo 30 caracteres)');
    if(obj.obs && obj.obs.length > 300) errs.push('observaciones demasiado largas (máximo 300 caracteres)');

    if(obj.email && (obj.email.length > 120 || !EMAIL.test(obj.email))) errs.push(`correo inválido: "${obj.email.slice(0,40)}"`);

    let estado = 'activo';
    if(obj.estado){
      estado = _IMP_PER_ESTADO[_impNorm(obj.estado)];
      if(!estado) errs.push(`estado inválido: "${obj.estado}" (use activo o inactivo)`);
    }

    let depto = '';
    if(obj.depto){
      const nd = _impNorm(obj.depto);
      depto = deptosOk.get(nd) || '';
      if(!depto) errs.push(deptosInactivos.has(nd)
        ? `departamento "${obj.depto}" está inactivo`
        : `departamento "${obj.depto}" no está registrado (cárguelo primero en Departamentos)`);
    }

    if(obj.nombre){
      const n = _impNorm(obj.nombre);
      if(existentes.has(n)) errs.push(existentes.get(n) ? 'ya existe y está eliminada (restáurela desde el sistema)' : 'ya existe en el sistema (se omite, no se modifica)');
      else if(vistos.has(n)) errs.push(`repetida en el archivo (ya aparece en la fila ${vistos.get(n)})`);
    }

    _impEsq(errs,'personas',{nombre:obj.nombre,cargo:obj.cargo,depto,email:obj.email,tel:obj.tel,obs:obj.obs,estado});
    if(errs.length){
      errores.push({fila:filaNum, nombre:obj.nombre||'(sin nombre)', errores:errs});
    } else {
      vistos.set(_impNorm(obj.nombre), filaNum);
      registros.push({ nombre:obj.nombre, cargo:obj.cargo||'', depto, email:obj.email||'', tel:obj.tel||'', obs:obj.obs||'', estado });
    }
  });

  window._importPerData = registros;

  let html = '';
  if(errores.length){
    html += `<div style="background:var(--red-l);border:1px solid var(--red-m);border-radius:6px;padding:10px;margin-bottom:10px;font-size:12px;">`;
    html += `<strong style="color:var(--red)">⚠ ${errores.length} fila(s) con errores u omitidas:</strong><br>`;
    errores.slice(0,6).forEach(e=>{
      html += `Fila ${_escHtml(e.fila)}: <em>${_escHtml(e.nombre)}</em> — ${_escHtml(e.errores.join(', '))}<br>`;
    });
    if(errores.length>6) html += `...y ${errores.length-6} más.`;
    html += `</div>`;
  }
  if(registros.length){
    html += `<div style="font-size:11px;margin-bottom:8px;color:var(--text2)"><strong>${registros.length} persona(s) listas para importar</strong> — Preview de las primeras 8:</div>`;
    html += `<div style="overflow-x:auto"><table style="width:100%;font-size:11px;border-collapse:collapse"><thead><tr>`;
    ['Nombre','Cargo','Departamento','Correo','Estado'].forEach(h=>{
      html += `<th style="background:var(--navy);color:#fff;padding:4px 8px;text-align:left">${_escHtml(h)}</th>`;
    });
    html += '</tr></thead><tbody>';
    registros.slice(0,8).forEach((r,i)=>{
      html += `<tr style="background:${i%2===0?'#fff':'#f8f9fa'}">`;
      [r.nombre,r.cargo||'—',r.depto||'—',r.email||'—',r.estado].forEach(v=>{
        html += `<td style="padding:4px 8px;border-bottom:1px solid #eee">${_escHtml(v)}</td>`;
      });
      html += '</tr>';
    });
    if(registros.length>8) html += `<tr><td colspan="5" style="padding:4px 8px;color:var(--text3);font-size:10px">...y ${registros.length-8} más</td></tr>`;
    html += '</tbody></table></div>';
  }
  prev.innerHTML = html;

  if(registros.length > 0){
    st.textContent = `✅ ${registros.length} persona(s) válidas para importar${errores.length?` (${errores.length} omitidas)`:''}`;
    btn.disabled = false;
  } else {
    st.textContent = `❌ No hay registros válidos para importar. Revisa los ${errores.length} motivos de arriba e intenta de nuevo.`;
    btn.disabled = true;
  }
}

async function ejecutarImportarPer(){
  if(!_impPuedeImportarPersonas()){ showToast('Solo administración o inventario pueden importar personas',''); return; }
  const registros = window._importPerData || [];
  if(!registros.length) return;
  const btn = document.getElementById('import-per-btn');
  const st = document.getElementById('import-per-status');
  btn.disabled = true; btn.textContent = 'Importando...';
  let ok = 0, fail = 0, primerError = '';
  const _impRech = [];

  for(let i=0; i<registros.length; i++){
    const r = registros[i];
    const obj = { codigo:'', nombre:r.nombre, cargo:r.cargo, depto:r.depto, email:r.email, tel:r.tel,
                  espacioResponsable:'', obs:r.obs, estado:r.estado, fechaCreacion:ts() };
    const res = await apiPostAsync('personas','insert',obj);
    if(res && res.ok) ok++;
    else { fail++; _impRech.push({nombre:r.nombre||r.username, motivo:_impMotivo(res)}); if(!primerError) primerError = _impMotivo(res); }
    st.textContent = `Importando... ${i+1}/${registros.length} (${ok} confirmadas, ${fail} errores)`;
  }

  audit('CREAR','Personas','MASIVO',`Importación masiva: ${ok} personas importadas desde Excel`);
  try{
    const raw = await apiGet('personas');
    if(Array.isArray(raw)) personas = raw.map(r=>({...r}));
  }catch(e){ /* la lista se refresca al recargar */ }

  btn.textContent = 'Importar personas';
  if(!_impMostrarRech('import-per-preview',_impRech)) cerrarImportarPer();
  buildDataLists();
  renderPersonas();
  showToast(fail ? `⚠ ${ok} personas importadas, ${fail} fallaron (${primerError}). Revisa e intenta con las restantes.` : `✅ ${ok} personas importadas y confirmadas`, fail ? '' : 'success');
}

// ── IMPORTAR / PLANTILLA ESPACIOS ─────────────────────────────────
const _IMP_ESP_ALIAS = [
  ['codigo',['codigo','cod']],
  ['nombre',['nombredelespacio','nombre','espacio']],
  ['tipo',['tipo']],
  ['depto',['departamento','depto']],
  ['ubicacion',['edificio','ubicacion']],
  ['responsable',['responsable']],
  ['capacidad',['capacidad']],
  ['estado',['estado']],
  ['obs',['observaciones','observacion','obs']]
];
const _IMP_ESP_TIPOS = ['Laboratorio','Aula','Oficina','Sala de reuniones','Biblioteca','Dirección','Secretaría','Otro'];
const _IMP_ESP_ESTADO = { activo:'activo', activa:'activo', inactivo:'inactivo', inactiva:'inactivo' };

function _impPuedeImportarEspacios(){
  return !!session && ['admin','inventario'].includes(session.rol);
}

function descargarPlantillaEsp(){
  cargarSheetJS(()=>{
    const wb = XLSX.utils.book_new();
    const inst = [
      ['SAGAE — Plantilla de Carga Masiva de Espacios y Aulas'],
      ['Sistema de Activos y Gestión Administrativa Educativa  ·  Desarrollado por RYE Design'],
      [''],
      ['PASOS PARA COMPLETAR ESTA PLANTILLA'],
      ['PASO 1', 'Cargue primero en SAGAE los DEPARTAMENTOS y luego las PERSONAS: las columnas Departamento y Responsable solo aceptan registros ya existentes'],
      ['PASO 2', 'Ir a la hoja "DATOS ESPACIOS" (pestaña en la parte inferior)'],
      ['PASO 3', 'Llenar cada fila desde la fila 5 (la fila 4 es un ejemplo: reemplácela o bórrela)'],
      ['PASO 4', 'NO modificar las filas 1, 2 y 3 (son los encabezados del sistema)'],
      ['PASO 5', 'Guardar el archivo y subirlo con ⬆ Importar Excel en el módulo Espacios'],
      [''],
      ['REGLAS IMPORTANTES'],
      ['⚠ NO modificar', 'Las filas 1, 2 y 3 de la hoja de datos'],
      ['⚠ NO agregar', 'Columnas nuevas ni cambiar los nombres de las columnas'],
      ['✅ Campos con *', 'Son OBLIGATORIOS — no dejarlos vacíos'],
      ['✅ Nombre', 'Si ya existe un espacio con ese nombre, la fila se omite (no se modifica el existente)'],
      ['✅ Departamento', 'Debe estar ya registrado y activo en el módulo Departamentos. Opcional'],
      ['✅ Responsable', 'Debe ser una persona ya registrada y activa en el módulo Personas. Recibirá los avisos de los equipos del espacio. Opcional'],
      ['✅ Capacidad', 'Número entero de equipos (0 o más). Si se deja vacío se toma 0'],
      ['✅ Columna CÓDIGO', 'Dejarla VACÍA — el sistema la asigna automáticamente (ESP-0001...)'],
      ['✅ Estado', 'activo o inactivo. Si se deja vacío se toma activo'],
      [''],
      ['VALORES VÁLIDOS PARA LA COLUMNA TIPO'],
      _IMP_ESP_TIPOS.slice(0,4),
      _IMP_ESP_TIPOS.slice(4),
      [''],
      ['¿Dudas? Contacta a RYE Design: corpas84@hotmail.com  ·  (507) 6225-1042']
    ];
    const wsInst = XLSX.utils.aoa_to_sheet(inst);
    wsInst['!cols'] = [{wch:22},{wch:80},{wch:18},{wch:18}];
    XLSX.utils.book_append_sheet(wb, wsInst, '📋 INSTRUCCIONES');

    const LABELS  = ['CÓDIGO','NOMBRE DEL ESPACIO *','TIPO *','DEPARTAMENTO','EDIFICIO / PISO / UBICACIÓN','RESPONSABLE','CAPACIDAD (EQUIPOS)','ESTADO','OBSERVACIONES'];
    const HINTS   = ['Dejar VACÍO\n(auto-asignado)','Ej: Laboratorio\nde Informática','Ver valores válidos\nen INSTRUCCIONES','Departamento ya\nregistrado','Ej: Edificio A, Piso 2','Persona ya\nregistrada','Número entero\n(ej: 30)','activo o inactivo\n(vacío = activo)','Notas adicionales'];
    const EJEMPLO = ['','Laboratorio de Informática','Laboratorio','','Edificio A, Piso 2','',30,'activo',''];
    const wsData = XLSX.utils.aoa_to_sheet([
      ['SAGAE — DATOS DE ESPACIOS  ·  Complete desde la fila 5  ·  NO modificar filas 1, 2, 3 y 4'],
      LABELS, HINTS, EJEMPLO
    ]);
    wsData['!cols'] = [14,32,20,24,30,26,20,18,30].map(w=>({wch:w}));
    wsData['!rows'] = [{hpt:20},{hpt:22},{hpt:40},{hpt:18}];
    XLSX.utils.book_append_sheet(wb, wsData, '📥 DATOS ESPACIOS');

    const wbout = XLSX.write(wb, {bookType:'xlsx', type:'array'});
    const blob = new Blob([wbout], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'SAGAE_Plantilla_Espacios.xlsx';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('✅ Plantilla de espacios descargada. Llénala y súbela con ⬆ Importar Excel','success');
  });
}

function abrirModalImportarEsp(){
  if(!_impPuedeImportarEspacios()){ showToast('Solo administración o inventario pueden importar espacios',''); return; }
  document.getElementById('mod-importar-esp').classList.add('open');
  document.getElementById('import-esp-preview').innerHTML = '';
  document.getElementById('import-esp-file').value = '';
  document.getElementById('import-esp-status').textContent = 'Selecciona un archivo CSV o Excel (.xlsx) para importar.';
  document.getElementById('import-esp-btn').disabled = true;
  window._importEspData = [];
}

function cerrarImportarEsp(){
  document.getElementById('mod-importar-esp').classList.remove('open');
  document.getElementById('import-esp-preview').innerHTML = '';
  window._importEspData = [];
}

function leerArchivoEsp(input){
  const file = input.files[0];
  if(!file) return;
  _impLeerArchivo(file, procesarArchivoEsp, msg=>{
    document.getElementById('import-esp-status').textContent = msg;
  });
}

function procesarArchivoEsp(hojas){
  const st = document.getElementById('import-esp-status');
  const prev = document.getElementById('import-esp-preview');
  const btn = document.getElementById('import-esp-btn');
  const enc = _impBuscarEncabezado(hojas, _IMP_ESP_ALIAS, ['nombre','tipo']);
  if(!enc){
    window._importEspData = [];
    prev.innerHTML = '';
    btn.disabled = true;
    st.textContent = '❌ No se encontró una fila de encabezados con las columnas NOMBRE DEL ESPACIO y TIPO. Descarga la plantilla con el botón ⬇ Plantilla y no cambies los nombres de las columnas.';
    return;
  }

  const existentes = new Map();
  (Array.isArray(espacios) ? espacios : []).forEach(e=>{ existentes.set(_impNorm(e.nombre), e.estado === 'eliminado'); });
  const deptosOk = new Map(), deptosInactivos = new Set();
  (Array.isArray(departamentos) ? departamentos : []).forEach(d=>{
    if(d.estado === 'eliminado') return;
    if(d.estado === 'inactivo') deptosInactivos.add(_impNorm(d.nombre));
    else deptosOk.set(_impNorm(d.nombre), d.nombre);
  });
  const personasOk = new Map(), personasInactivas = new Set();
  (Array.isArray(personas) ? personas : []).forEach(p=>{
    if(p.estado === 'eliminado') return;
    if(p.estado === 'inactivo') personasInactivas.add(_impNorm(p.nombre));
    else personasOk.set(_impNorm(p.nombre), p);
  });
  const vistos = new Map();
  let registros = [], errores = [];
  const vacio = v => String(v==null?'':v).trim() === '';

  enc.filas.forEach((cols, i)=>{
    if(cols.every(vacio)) return;
    const get = k => enc.idx[k]==null ? '' : String(cols[enc.idx[k]]==null?'':cols[enc.idx[k]]).trim();
    if(_impNorm(get('codigo')).startsWith('dejarvacio')) return;

    const obj = {};
    Object.keys(enc.idx).forEach(k=>{ obj[k] = get(k); });
    const filaNum = enc.filaEnc + 1 + i;
    const errs = [];
    Object.keys(obj).forEach(k=>{ const mot=_impCeldaPeligrosa(obj[k]); if(mot) errs.push(`${k}: ${mot}`); });

    if(!obj.nombre) errs.push('nombre vacío');
    else if(obj.nombre.length > 100) errs.push('nombre demasiado largo (máximo 100 caracteres)');
    if(obj.ubicacion && obj.ubicacion.length > 100) errs.push('ubicación demasiado larga (máximo 100 caracteres)');
    if(obj.obs && obj.obs.length > 300) errs.push('observaciones demasiado largas (máximo 300 caracteres)');

    const tipo = obj.tipo ? _impEnLista(_IMP_ESP_TIPOS, obj.tipo) : null;
    if(!obj.tipo) errs.push('tipo vacío');
    else if(!tipo) errs.push(`tipo inválido: "${obj.tipo}" (use: ${_IMP_ESP_TIPOS.join(', ')})`);

    let capacidad = 0;
    if(obj.capacidad){
      if(/^\d{1,5}$/.test(obj.capacidad)) capacidad = parseInt(obj.capacidad, 10);
      else errs.push(`capacidad inválida: "${obj.capacidad.slice(0,20)}" (use un número entero, 0 o más)`);
    }

    let estado = 'activo';
    if(obj.estado){
      estado = _IMP_ESP_ESTADO[_impNorm(obj.estado)];
      if(!estado) errs.push(`estado inválido: "${obj.estado}" (use activo o inactivo)`);
    }

    let depto = '';
    if(obj.depto){
      const nd = _impNorm(obj.depto);
      depto = deptosOk.get(nd) || '';
      if(!depto) errs.push(deptosInactivos.has(nd)
        ? `departamento "${obj.depto}" está inactivo`
        : `departamento "${obj.depto}" no está registrado (cárguelo primero en Departamentos)`);
    }

    let responsableNombre = '', responsableEmail = '';
    if(obj.responsable){
      const nr = _impNorm(obj.responsable);
      const per = personasOk.get(nr);
      if(per){ responsableNombre = per.nombre; responsableEmail = per.email || ''; }
      else errs.push(personasInactivas.has(nr)
        ? `responsable "${obj.responsable}" está inactivo en Personas`
        : `responsable "${obj.responsable}" no está registrado (cárguelo primero en Personas)`);
    }

    if(obj.nombre){
      const n = _impNorm(obj.nombre);
      if(existentes.has(n)) errs.push(existentes.get(n) ? 'ya existe y está eliminado (restáurelo desde el sistema)' : 'ya existe en el sistema (se omite, no se modifica)');
      else if(vistos.has(n)) errs.push(`repetido en el archivo (ya aparece en la fila ${vistos.get(n)})`);
    }

    _impEsq(errs,'espacios',{nombre:obj.nombre,tipo,depto,ubicacion:obj.ubicacion,responsableNombre,responsableEmail,capacidad,obs:obj.obs,estado});
    if(errs.length){
      errores.push({fila:filaNum, nombre:obj.nombre||'(sin nombre)', errores:errs});
    } else {
      vistos.set(_impNorm(obj.nombre), filaNum);
      registros.push({ nombre:obj.nombre, tipo, depto, ubicacion:obj.ubicacion||'', responsableNombre, responsableEmail, capacidad, obs:obj.obs||'', estado });
    }
  });

  window._importEspData = registros;

  let html = '';
  if(errores.length){
    html += `<div style="background:var(--red-l);border:1px solid var(--red-m);border-radius:6px;padding:10px;margin-bottom:10px;font-size:12px;">`;
    html += `<strong style="color:var(--red)">⚠ ${errores.length} fila(s) con errores u omitidas:</strong><br>`;
    errores.slice(0,6).forEach(e=>{
      html += `Fila ${_escHtml(e.fila)}: <em>${_escHtml(e.nombre)}</em> — ${_escHtml(e.errores.join(', '))}<br>`;
    });
    if(errores.length>6) html += `...y ${errores.length-6} más.`;
    html += `</div>`;
  }
  if(registros.length){
    html += `<div style="font-size:11px;margin-bottom:8px;color:var(--text2)"><strong>${registros.length} espacio(s) listos para importar</strong> — Preview de los primeros 8:</div>`;
    html += `<div style="overflow-x:auto"><table style="width:100%;font-size:11px;border-collapse:collapse"><thead><tr>`;
    ['Nombre','Tipo','Departamento','Responsable','Capac.','Estado'].forEach(h=>{
      html += `<th style="background:var(--navy);color:#fff;padding:4px 8px;text-align:left">${_escHtml(h)}</th>`;
    });
    html += '</tr></thead><tbody>';
    registros.slice(0,8).forEach((r,i)=>{
      html += `<tr style="background:${i%2===0?'#fff':'#f8f9fa'}">`;
      [r.nombre,r.tipo,r.depto||'—',r.responsableNombre||'—',r.capacidad,r.estado].forEach(v=>{
        html += `<td style="padding:4px 8px;border-bottom:1px solid #eee">${_escHtml(v)}</td>`;
      });
      html += '</tr>';
    });
    if(registros.length>8) html += `<tr><td colspan="6" style="padding:4px 8px;color:var(--text3);font-size:10px">...y ${registros.length-8} más</td></tr>`;
    html += '</tbody></table></div>';
  }
  prev.innerHTML = html;

  if(registros.length > 0){
    st.textContent = `✅ ${registros.length} espacio(s) válidos para importar${errores.length?` (${errores.length} omitidos)`:''}`;
    btn.disabled = false;
  } else {
    st.textContent = `❌ No hay registros válidos para importar. Revisa los ${errores.length} motivos de arriba e intenta de nuevo.`;
    btn.disabled = true;
  }
}

async function ejecutarImportarEsp(){
  if(!_impPuedeImportarEspacios()){ showToast('Solo administración o inventario pueden importar espacios',''); return; }
  const registros = window._importEspData || [];
  if(!registros.length) return;
  const btn = document.getElementById('import-esp-btn');
  const st = document.getElementById('import-esp-status');
  btn.disabled = true; btn.textContent = 'Importando...';
  let ok = 0, fail = 0, primerError = '';
  const _impRech = [];

  for(let i=0; i<registros.length; i++){
    const r = registros[i];
    const obj = { codigo:'', nombre:r.nombre, tipo:r.tipo, depto:r.depto, ubicacion:r.ubicacion,
                  responsableNombre:r.responsableNombre, responsableEmail:r.responsableEmail,
                  capacidad:r.capacidad, obs:r.obs, estado:r.estado, fechaCreacion:ts() };
    const res = await apiPostAsync('espacios','insert',obj);
    if(res && res.ok) ok++;
    else { fail++; _impRech.push({nombre:r.nombre||r.username, motivo:_impMotivo(res)}); if(!primerError) primerError = _impMotivo(res); }
    st.textContent = `Importando... ${i+1}/${registros.length} (${ok} confirmados, ${fail} errores)`;
  }

  audit('CREAR','Espacios','MASIVO',`Importación masiva: ${ok} espacios importados desde Excel`);
  try{
    const raw = await apiGet('espacios');
    if(Array.isArray(raw)) espacios = raw.map(r=>({...r}));
  }catch(e){ /* la lista se refresca al recargar */ }

  btn.textContent = 'Importar espacios';
  if(!_impMostrarRech('import-esp-preview',_impRech)) cerrarImportarEsp();
  buildDataLists();
  renderEspacios();
  showToast(fail ? `⚠ ${ok} espacios importados, ${fail} fallaron (${primerError}). Revisa e intenta con los restantes.` : `✅ ${ok} espacios importados y confirmados`, fail ? '' : 'success');
}

function showToast(msg,tipo){
  let t=document.getElementById('_toast');
  if(!t){t=document.createElement('div');t.id='_toast';
    t.style.cssText='position:fixed;bottom:20px;right:20px;z-index:9999;padding:10px 18px;border-radius:8px;font-size:12px;font-weight:500;box-shadow:0 4px 20px rgba(0,0,0,.25);opacity:0;transform:translateY(8px);transition:opacity .25s,transform .25s;pointer-events:none;color:#fff;max-width:320px;';
    document.body.appendChild(t);}
  t.textContent=msg;
  t.style.background=tipo==='success'?'#1A7A4A':tipo==='error'?'#991B1B':'#1B3A6B';
  clearTimeout(t._tmr);
  t.style.opacity='1';t.style.transform='translateY(0)';
  t._tmr=setTimeout(()=>{t.style.opacity='0';t.style.transform='translateY(8px)';},3200);
}


// ════════════════════════════════════════════════════════════════════
// SMART POLLING — actualización en vivo de tickets
// Solo consulta en los paneles relevantes y cuando el documento es visible
// ════════════════════════════════════════════════════════════════════
let _pollingTimer      = null;
let _pollingPanel      = '';      // panel activo al momento de iniciar
let _lastTicketCount   = 0;       // cantidad de tickets al último poll
let _lastTicketHash    = '';      // hash simple para detectar cambios
let _pollingActive     = false;

// Paneles donde vale la pena actualizar
const _POLLING_PANELS  = ['tickets','kanban','dashboard'];
// Intervalo según panel
const _POLL_INTERVAL   = { tickets:20000, kanban:20000, dashboard:60000, default:60000 };

function _ticketHash(tktArr){
  // Hash simple: cantidad + códigos + estados concatenados
  return tktArr.length + '|' + tktArr.map(t=>t.codigo+t.estado+t.resp+(t.avance||0)).join(',');
}

function iniciarPolling(){
  if(_pollingActive) return;
  _pollingActive = true;
  _lastTicketCount = tickets.length;
  _lastTicketHash  = _ticketHash(tickets);
  _programarSiguientePoll();
}

function detenerPolling(){
  _pollingActive = false;
  if(_pollingTimer){ clearTimeout(_pollingTimer); _pollingTimer = null; }
}

function _programarSiguientePoll(){
  if(!_pollingActive) return;
  const base = _POLL_INTERVAL[_pollingPanel] || _POLL_INTERVAL.default;
  // Jitter de ±15%: si varias sesiones abren el mismo panel a la vez,
  // esto evita que todas consulten al servidor en el mismo instante
  // exacto cada vez, lo cual contribuye a saturar la cuota de Apps Script.
  const jitter = base * 0.15 * (Math.random()*2 - 1);
  _pollingTimer = setTimeout(_ejecutarPoll, Math.round(base + jitter));
}

async function _ejecutarPoll(){
  if(!_pollingActive || !session) return;
  // No consultar si la pestaña está oculta o en paneles no relevantes
  if(document.hidden){ _programarSiguientePoll(); return; }
  if(!_POLLING_PANELS.includes(_pollingPanel)){ _programarSiguientePoll(); return; }
  // No consultar mientras se está guardando: la respuesta del sondeo podía
  // reemplazar el arreglo de tickets justo en medio de la operación y
  // competir por la cuota de ejecución de Apps Script, alargando la espera.
  if(_pausarPollingPorGuardado || _pendCuenta()>0){ _programarSiguientePoll(); return; }

  try{
    // Solo consultar tickets — es el dato más dinámico
    // R3: con «hasta» guardado se pide solo lo que cambió desde entonces; cada 15 min (o al volver tras
    // 15 min oculta) y con un servidor viejo la lectura es completa, como siempre.
    const incr = _r3PuedeIncremental('tickets');
    const rawT = await apiGet('tickets', 1, incr ? '&desde='+encodeURIComponent(_r3Hasta.tickets) : '');
    if(rawT._failed){ _programarSiguientePoll(); return; }
    let newTickets, newHash;
    if(incr && rawT._incr){
      if(rawT._hasta) _r3Hasta.tickets = rawT._hasta;
      if(!rawT.length){ _programarSiguientePoll(); return; } // nada cambió
      newTickets = _r3Mezclar('tickets', tickets, rawT);
      newHash = _ticketHash(newTickets);
    }else{
      if(!Array.isArray(rawT) || !rawT.length){ _programarSiguientePoll(); return; }
      newHash = _ticketHash(rawT);
      if(newHash === _lastTicketHash && !rawT._hasta){
        // Sin cambios — reprogramar
        _programarSiguientePoll();
        return;
      }
      _r3Anotar('tickets', rawT);
      newTickets = rawT.map(r=>({...r, id:r.codigo,
        avance:parseInt(r.avance)||0, historial:parseHist(r.historial)}));
    }

    // ── HAY CAMBIOS ──────────────────────────────────────────────

    // Detectar tickets verdaderamente nuevos (no en la lista actual)
    const codigosActuales = new Set(tickets.map(t=>t.codigo));
    const nuevos = newTickets.filter(t=>!codigosActuales.has(t.codigo)
      && t.estado!=='eliminado');

    // Detectar tickets actualizados (estado o responsable cambió)
    const actualizados = newTickets.filter(t=>{
      const anterior = tickets.find(x=>x.codigo===t.codigo);
      if(!anterior) return false;
      return anterior.estado!==t.estado || anterior.resp!==t.resp || anterior.avance!==t.avance;
    });

    // Actualizar arrays en memoria
    tickets = newTickets;
    _reinyectarPendientes('tickets'); // los envíos sin confirmar no desaparecen con el sondeo
    _lastTicketHash  = newHash;
    _lastTicketCount = newTickets.length;

    // Re-renderizar el panel activo sin interrumpir al usuario
    if(_pollingPanel==='tickets')  renderTickets();
    if(_pollingPanel==='kanban')   renderKanban();
    if(_pollingPanel==='dashboard') renderDash();

    // Notificar según el tipo de cambio
    if(nuevos.length > 0){
      const urgentes = nuevos.filter(t=>t.prior==='urgente').length;
      const msg = nuevos.length===1
        ? '🎫 Nuevo ticket: ' + nuevos[0].titulo.substring(0,40)
        : '🎫 ' + nuevos.length + ' tickets nuevos';
      const tipo = urgentes > 0 ? 'error' : 'success';
      showToast(msg + (urgentes?' — ⚠ '+urgentes+' URGENTE':''), tipo);
      // Actualizar badge en nav
      _actualizarBadgeNav(nuevos.length);
      // Notificación del navegador si está permitida
      _notifNavegador(nuevos);
    } else if(actualizados.length > 0){
      // Cambios silenciosos — solo actualizar la pantalla, sin toast
      // a menos que el responsable sea el usuario actual
      const misCambios = actualizados.filter(t=>t.resp===session.nombre);
      if(misCambios.length > 0){
        const t = misCambios[0];
        showToast('🔄 Ticket '+t.codigo+' actualizado: '+t.estado, '');
      }
    }

    setSyncStatus(true, 'Actualizado · ' + new Date().toLocaleTimeString('es-PA',{hour:'2-digit',minute:'2-digit'}));

  } catch(e){
    // Error silencioso — no molestar al usuario, solo registrar
    console.warn('[SAGAE Polling] Error:', e.message);
  }

  _programarSiguientePoll();
}

// Badge visual en el nav de tickets
function _actualizarBadgeNav(count){
  const navEl = document.getElementById('nav-tickets');
  if(!navEl) return;
  let badge = navEl.querySelector('._poll-badge');
  if(!badge){
    badge = document.createElement('span');
    badge.className = '_poll-badge';
    badge.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;'
      +'background:#D04040;color:#fff;border-radius:50%;width:16px;height:16px;'
      +'font-size:9px;font-weight:700;margin-left:6px;flex-shrink:0;';
    navEl.appendChild(badge);
  }
  badge.textContent = count > 9 ? '9+' : count;
  badge.style.display = 'inline-flex';
  // Auto-ocultar al navegar a tickets
}

function _limpiarBadgeNav(){
  const badge = document.getElementById('nav-tickets')?.querySelector('._poll-badge');
  if(badge) badge.style.display = 'none';
}

// Notificación del navegador (si el usuario dio permiso)
function _notifNavegador(nuevos){
  if(!('Notification' in window) || Notification.permission !== 'granted') return;
  nuevos.slice(0,3).forEach(t=>{
    try{
      new Notification('SAGAE — Nuevo ticket', {
        body: t.titulo + (t.prior==='urgente'?' 🔴 URGENTE':''),
        icon: 'icons/icon-192.png',
        tag:  t.codigo
      });
    }catch(e){}
  });
}

// Solicitar permiso de notificaciones del navegador (una sola vez)
function _pedirPermisosNotif(){
  if(!('Notification' in window)) return;
  if(Notification.permission === 'default'){
    setTimeout(()=>{
      Notification.requestPermission().then(perm=>{
        if(perm==='granted'){
          showToast('🔔 Notificaciones activadas — recibirás alertas de tickets nuevos','success');
        }
      });
    }, 3000); // pedir 3 segundos después del login
  }
}

// Pausar/reanudar cuando la pestaña se oculta/muestra
document.addEventListener('visibilitychange', ()=>{
  if(!session || !_pollingActive) return;
  if(!document.hidden && _POLLING_PANELS.includes(_pollingPanel)){
    // Al volver a la pestaña, ejecutar poll inmediato
    clearTimeout(_pollingTimer);
    _ejecutarPoll();
  }
});


// ════════════════════════════════════════════════════════════════
// MÓDULO MOBILIARIO
// ════════════════════════════════════════════════════════════════

// ── RENDER TABLA ─────────────────────────────────────────────────
function renderMobiliario(){
  const tb  = document.getElementById('tb-mobiliario');
  const kpi = document.getElementById('mob-kpis');
  if(!tb) return;

  const qRaw    = _normTxt(document.getElementById('fil-mob-q')?.value||'');
  const estFil  = document.getElementById('fil-mob-estado')?.value||'todos';
  const tipoFil = document.getElementById('fil-mob-tipo')?.value||'todos';
  const per = PERMS[session.rol]||{};

  let list = mobiliario.filter(m => m.estado !== 'eliminado');
  if(estFil  !== 'todos') list = list.filter(m=>m.condicion===estFil);
  if(tipoFil !== 'todos') list = list.filter(m=>m.tipo===tipoFil);
  if(qRaw){ window._busqCuenta++; list = list.filter(m=>_busqTxt('mob',m,['nombre','ubicacion','codigo']).includes(qRaw)); }

  // KPIs
  // Las tarjetas cuentan UNIDADES (un lote de 2 mesas son 2), igual que el
  // valor total, el dashboard y el reporte. Antes contaban registros y el
  // valor multiplicaba por cantidad: la misma pantalla mezclaba dos medidas.
  const total   = mobiliario.filter(m=>m.estado!=='eliminado');
  const uTotal  = _mobUnidades(total);
  const buenos  = _mobUnidades(total,'bueno');
  const regular = _mobUnidades(total,'regular');
  const deterio = _mobUnidades(total,'deteriorado');
  const baja    = _mobUnidades(total,'baja');
  const valTotal = total.reduce((s,m)=>(s+(m.valor||0)*(_cantMob(m.cantidad))),0);
  kpi.innerHTML=`
    <div class="rep-kpi-card"><div class="rep-kpi-v">${_escHtml(uTotal)}</div><div class="rep-kpi-l">Total unidades · ${total.length} registro${total.length!==1?'s':''}</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#1D9E75">${_escHtml(buenos)}</div><div class="rep-kpi-l">En buen estado</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#BA7517">${_escHtml(regular)}</div><div class="rep-kpi-l">Estado regular</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#D85A30">${_escHtml(deterio)}</div><div class="rep-kpi-l">Deteriorado</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#888">${_escHtml(baja)}</div><div class="rep-kpi-l">Dado de baja</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v">$${_escHtml(valTotal.toLocaleString())}</div><div class="rep-kpi-l">Valor total inventario</div></div>
  `;

  if(!list.length){
    tb.innerHTML=`<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text3);font-size:12px">
      Sin elementos${estFil!=='todos'||tipoFil!=='todos'?' con los filtros seleccionados':'. Usa "+ Nuevo elemento" para registrar mobiliario.'}</td></tr>`;
    return;
  }

  const condColor = {bueno:'#1D9E75',regular:'#BA7517',deteriorado:'#D85A30',baja:'#888'};
  const pg = _pagina('mob',list,estFil+'|'+tipoFil+'|'+qRaw);
  tb.innerHTML = pg.items.map(m=>`
    <tr class="clickable${m._estadoGuardado?' gd-pend':''}" data-act="showDetalleMob" data-arg="${_escHtml(m.codigo)}">
      <td class="code-cell">${_escHtml(m.codigo||'—')}</td>
      <td>
        <div style="font-weight:600;font-size:12px">${_escHtml(m.nombre||'')}</div>${_marcaGuardado(m)}
        <div style="font-size:10px;color:var(--text3)">${_escHtml((m.material||'')+' '+(m.color?'· '+m.color:''))}</div>
      </td>
      <td>${_escHtml(m.tipo||'—')}</td>
      <td style="text-align:center;font-weight:700">${_escHtml(_cantMob(m.cantidad))}${(_cantMob(m.cantidad))>1?'<div style="font-size:9px;font-weight:600;color:var(--amber)" title="Un solo código para varias unidades">LOTE</div>':''}</td>
      <td>
        <div style="font-size:11px">${_escHtml(m.ubicacion||'—')}</div>
        <div style="font-size:10px;color:var(--text3)">${_escHtml(m.depto||'')}</div>
      </td>
      <td><span class="badge" style="background:${_escHtml(condColor[m.condicion]||'#888')}22;color:${_escHtml(condColor[m.condicion]||'#888')};border:1px solid ${_escHtml(condColor[m.condicion]||'#888')}44">${_escHtml(m.condicion||'—')}</span></td>
      <td style="text-align:center">
        ${m.foto ? `<a href="${_escHtml(_safeUrl(sanitizeHTML(m.foto)))}" target="_blank" style="color:var(--navy);font-size:11px">🔗 Ver</a>` : '<span style="color:var(--text3);font-size:11px">—</span>'}
      </td>
      <td style="font-size:11px">
        <div style="color:var(--text3)">Unit: $${_escHtml((m.valor||0).toLocaleString())}</div>
        <div style="font-weight:700;color:#3B6D11">Total: $${_escHtml(((m.valor||0)*(_cantMob(m.cantidad))).toLocaleString())}</div>
      </td>
      <td data-act="stop">
        ${per.edit?`<button class="act-btn" data-act="openMob" data-arg="${_escHtml(m.codigo)}">✎</button>`:''}
        ${per.delete?`<button class="act-btn" data-act="eliminarMob" data-arg="${_escHtml(m.codigo)}" style="color:var(--red)">×</button>`:''}
      </td>
    </tr>`).join('')+_verMasHTML('mob',pg.quedan,9);
}

// ── UNIDADES ──────────────────────────────────────────────────────
// Un registro puede agrupar varias piezas (lote). "Elementos" cuenta
// registros; "unidades" suma sus cantidades. Todas las tarjetas, el
// dashboard y el reporte usan esta misma función para no contradecirse.
function _mobUnidades(lista, condicion){
  return (lista||[]).filter(m=>!condicion || m.condicion===condicion)
                    .reduce((s,m)=>s+(_cantMob(m.cantidad)),0);
}

// Recarga la hoja de mobiliario desde el servidor. Si la lectura falla se
// conserva lo que ya hay en pantalla: nunca se reemplaza por una lista vacía.
async function _mobRecargar(conservarPend=true){
  try{
    const raw = await apiGet('mobiliario');
    if(Array.isArray(raw) && !raw._failed){
      mobiliario = raw.map(r=>({...r,cantidad:_cantMob(r.cantidad),valor:parseFloat(r.valor)||0,historial:parseHist(r.historial)}));
      _r3Anotar('mobiliario',raw);
      if(conservarPend) _reinyectarPendientes('mobiliario');
      return true;
    }
  }catch(e){}
  return false;
}

// ── ABRIR MODAL ───────────────────────────────────────────────────
function openMob(codigo){
  buildDataLists();
  const isEdit = !!codigo;
  if(isEdit) _r3Abrir('mobiliario',codigo);
  document.getElementById('mod-mob-title').textContent = isEdit ? 'Editar elemento' : 'Nuevo elemento de mobiliario';
  const m = isEdit ? mobiliario.find(x=>x.codigo===codigo) : {};
  document.getElementById('mob-nombre').value    = m.nombre||'';
  document.getElementById('mob-tipo').value      = m.tipo||'';
  document.getElementById('mob-cantidad').value  = isEdit ? _cantMob(m.cantidad) : 1;
  document.getElementById('mob-condicion').value = m.condicion||'bueno';
  // Selects poblados por buildDataLists() — asignar valor después de poblar
  setTimeout(()=>{
    const selUbic = document.getElementById('mob-ubicacion');
    if(selUbic) selUbic.value = m.ubicacion||'';
    const selDep = document.getElementById('mob-depto');
    if(selDep) selDep.value = m.depto||'';
  }, 50);
  document.getElementById('mob-material').value  = m.material||'';
  document.getElementById('mob-color').value     = m.color||'';
  document.getElementById('mob-fecha').value     = m.fecha||'';
  document.getElementById('mob-valor').value     = m.valor||'';
  document.getElementById('mob-foto').value      = m.foto||'';
  document.getElementById('mob-obs').value       = m.obs||'';
  document.getElementById('mob-motivo').value    = '';
  document.getElementById('mob-modo').value      = 'individual';
  document.getElementById('mob-motivo-wrap').style.display = isEdit ? 'block' : 'none';
  document.getElementById('mod-mob')._editCodigo = isEdit ? codigo : null;
  { const _ci=document.getElementById('mob-cantidad'); _ci.readOnly=isEdit; // F4: la cantidad se cambia con movimientos
    const _mw=document.getElementById('mob-mov-wrap'); if(_mw) _mw.style.display=(isEdit && session && ['admin','tecnico','inventario'].includes(session.rol))?'block':'none'; }
  _mobActualizarModo();
  document.getElementById('mod-mob').classList.add('open');
}

// Muestra u oculta los avisos del modal según lo que se esté haciendo.
function _mobActualizarModo(){
  const modal = document.getElementById('mod-mob');
  if(!modal) return;
  const editCodigo = modal._editCodigo;
  const n = parseInt(document.getElementById('mob-cantidad').value)||1;
  document.getElementById('mob-modo-wrap').style.display = (!editCodigo && n>1) ? 'block' : 'none';
  const m = editCodigo ? mobiliario.find(x=>x.codigo===editCodigo) : null;
  const esLote = !!m && (_cantMob(m.cantidad)) > 1;
  const wrap = document.getElementById('mob-lote-wrap');
  wrap.style.display = esLote ? 'block' : 'none';
  if(esLote){
    document.getElementById('mob-lote-txt').textContent =
      'Este registro agrupa '+m.cantidad+' unidades bajo un solo código y una sola etiqueta: no se puede saber cuál es cuál ni darle a cada una su propia condición o ubicación. Si necesita rastrearlas por separado, divídalo.';
    document.getElementById('mob-lote-btn').onclick = ()=>{ closeModals(); dividirLoteMobiliario(editCodigo); };
  }
}

// ── GUARDAR ───────────────────────────────────────────────────────
async function guardarMobiliario(){
  if(window._guardandoMob){ showToast('Ya se está guardando, espera un momento...',''); return; }
  if(!fvTodo('mob')) return; // R2: reglas del servidor (esquemas)
  const _borMob = fvBorrador('mob');
  const nombre    = document.getElementById('mob-nombre').value.trim();
  const tipo      = document.getElementById('mob-tipo').value;
  const condicion = document.getElementById('mob-condicion').value;
  if(!nombre){ showToast('El nombre/descripción es obligatorio',''); return; }
  if(!tipo)  { showToast('El tipo es obligatorio',''); return; }
  // F4 (servidor v15): al editar, la cantidad es la guardada (solo cambia con «Registrar movimiento»); el alta pide 1 a 500
  const _edCodQ = document.getElementById('mod-mob')._editCodigo;
  const _prevQ  = _edCodQ ? mobiliario.find(x=>x.codigo===_edCodQ) : null;
  const cantidad = _prevQ ? _cantMob(_prevQ.cantidad) : (parseInt(document.getElementById('mob-cantidad').value)||1);
  if(!_prevQ && (cantidad < 1 || cantidad > 500)){ showToast('La cantidad debe estar entre 1 y 500',''); return; }

  const editCodigo = document.getElementById('mod-mob')._editCodigo;
  const isEdit     = !!editCodigo;
  const campos = {
    nombre, tipo, condicion, cantidad,
    ubicacion:  document.getElementById('mob-ubicacion').value.trim(),
    depto:      document.getElementById('mob-depto').value.trim(),
    material:   document.getElementById('mob-material').value,
    color:      document.getElementById('mob-color').value.trim(),
    fecha:      document.getElementById('mob-fecha').value.trim(),
    valor:      parseFloat(document.getElementById('mob-valor').value)||0,
    foto:       document.getElementById('mob-foto').value.trim(),
    obs:        document.getElementById('mob-obs').value.trim()
  };

  // ── Validaciones de edición ANTES de bloquear la pantalla ───────
  let prev = null, motivo = '';
  if(isEdit){
    prev = mobiliario.find(m=>m.codigo===editCodigo);
    if(!prev){ showToast('No se encontró el elemento a editar.','error'); return; }
    motivo = document.getElementById('mob-motivo').value.trim();
    if(!motivo){ showToast('El motivo del cambio es obligatorio',''); document.getElementById('mob-motivo').focus(); return; }
    if((_cantMob(prev.cantidad)) === 1 && cantidad > 1){
      showToast('Un registro individual no puede pasar a varias unidades. Para agregar piezas, cree registros nuevos.','error'); return;
    }
  }

  // ── Creación: ¿un registro por unidad o un lote? ────────────────
  const modo = (!isEdit && cantidad > 1) ? document.getElementById('mob-modo').value : 'individual';
  const nRegistros = (!isEdit && modo==='individual') ? cantidad : 1;
  if(nRegistros > 20 && !confirm('Se crearán '+nRegistros+' registros individuales, cada uno con su propio código. ¿Continuar?')) return;

  // ── Guardado optimista: la ventana se cierra al instante; el envío sigue en segundo plano ──
  const _libMob = _btnGuardando(document.querySelector('#mod-mob .modal-actions .btn-p'));
  try{
    if(isEdit){
      if(prev._estadoGuardado){ _libMob(); showToast('Este elemento tiene un guardado pendiente. Espera la confirmación o usa «Reintentar» en su fila.',''); return; }
      // ── EDICIÓN: el historial se ACUMULA y viaja como arreglo ───────
      // Antes se enviaba un texto con un solo evento y el servidor lo
      // escribía tal cual, borrando todo el historial anterior.
      const nombresCampos = {nombre:'nombre',tipo:'tipo',condicion:'condición',cantidad:'cantidad',ubicacion:'ubicación',depto:'departamento',material:'material',color:'color',fecha:'fecha',valor:'valor',foto:'foto',obs:'observaciones'};
      const cambios = [];
      Object.keys(nombresCampos).forEach(k=>{
        const a = (prev[k]===undefined||prev[k]===null) ? '' : String(prev[k]);
        const b = String(campos[k]);
        if(a !== b) cambios.push(`${nombresCampos[k]}: "${a}" → "${b}"`);
      });
      const det = `Motivo: ${motivo}. Cambios: ${cambios.length ? cambios.join('; ') : 'Sin cambios'}`;
      const historial = [...parseHist(prev.historial), {tipo:'Edición', desc:det, fecha:ts(), usuario:session.nombre, color:'amber'}];
      const obj = {...prev, ...campos, codigo:editCodigo, historial};
      const nuevoReg = {...obj, cantidad:cantidad, valor:campos.valor, historial};
      const _verAbM=_r3VersionAbierta('mobiliario',editCodigo,prev), _baseAbM=_r3BaseAbierta('mobiliario',editCodigo,prev); _r3Cerrar('mobiliario',editCodigo);
      const idx = mobiliario.findIndex(m=>m.codigo===editCodigo);
      if(idx>=0) mobiliario[idx] = nuevoReg;
      guardarOptimista('mobiliario', nuevoReg, {
        accion:'update', nombre:editCodigo, key:'edit-mob-'+editCodigo, vistas:['mobiliario','dashboard'], base:_baseAbM,
        fvClave:'mob', borrador:_borMob, revertir:()=>{ const i=mobiliario.indexOf(nuevoReg); if(i>=0) mobiliario[i]=prev; }, reabrir:()=>openMob(editCodigo),
        payload:()=>({..._limpiarReg(nuevoReg), _version:_verAbM}),
        alConfirmar: async()=>{ audit('EDITAR','Mobiliario',editCodigo,det); showToast('✅ Elemento actualizado','success'); }
      });
      closeModals(); setTimeout(_libMob,300);
      return;
    }

    // ── CREACIÓN ───────────────────────────────────────────────────
    // Cada registro entra a la lista con código provisional y su propio _opId (un reintento
    // no duplica los que ya se crearon). Los códigos REALES llegan al recargar la hoja.
    const antes = new Set(mobiliario.map(m=>m.codigo));
    const sfx = Date.now().toString(36).toUpperCase().slice(-4);
    const temps = [];
    for(let i=0;i<nRegistros;i++){
      const desc = modo==='lote'
        ? `Registrado por ${session.nombre} como lote de ${cantidad} unidades`
        : (nRegistros>1 ? `Registrado por ${session.nombre} — unidad ${i+1} de ${nRegistros}` : `Registrado por ${session.nombre}`);
      temps.push({codigo:'MOB-P'+sfx+(i+1), ...campos, cantidad: modo==='lote' ? cantidad : 1, estado:'activo',
                  historial:[{tipo:'Creación', desc, fecha:ts(), usuario:session.nombre, color:'blue'}],
                  fechaCreacion: ts(), _opId:_generarOpId()});
    }
    temps.forEach(o=>mobiliario.push(o));
    const hechos = new Set(); // los ya confirmados no se vuelven a enviar al reintentar
    const previos = [];       // códigos reales de los confirmados en un intento anterior que falló a medias
    guardarOptimista('mobiliario', temps[0], {
      registros:temps, accion:'insert', nombre:(nRegistros>1?'los '+nRegistros+' registros':'el elemento'), key:temps[0].codigo,
      vistas:['mobiliario','dashboard'],
      fvClave:'mob', borrador:_borMob, reabrir:()=>{ mobiliario=mobiliario.filter(m=>!temps.includes(m)); openMob(null); },
      enviar: async(e)=>{
        let falla = null;
        for(const o of temps){
          if(hechos.has(o)) continue;
          const res = await apiPostAsync('mobiliario','insert',{..._limpiarReg(o), codigo:'', _opId:o._opId},60000);
          if(!res || res.ok===false){ falla = res || {ok:false}; break; }
          hechos.add(o);
        }
        if(falla){
          // Falla a medias: los confirmados quedan como registros normales (con su código real) y solo
          // los NO confirmados siguen marcados «No se guardó · Reintentar».
          const pend = temps.filter(o=>!hechos.has(o));
          const confirmados = temps.filter(o=>hechos.has(o));
          confirmados.forEach(o=>{ delete o._estadoGuardado; delete o._pendKey; });
          e.registros = pend;
          mobiliario = mobiliario.filter(m=>!confirmados.includes(m));
          await _mobRecargar(); // trae los confirmados con su código real y reinyecta los pendientes
          const reales = mobiliario.filter(m=>!antes.has(m.codigo) && !m._estadoGuardado).map(m=>m.codigo);
          reales.forEach(c=>{ audit('CREAR','Mobiliario',c,'Registrado por '+session.nombre+': '+nombre+(modo==='lote'?' (lote de '+cantidad+')':'')); antes.add(c); previos.push(c); });
          return {ok:false, error:falla.error, campos:falla.campos, message:'Solo se confirmaron '+hechos.size+' de '+temps.length+' registros ('+((falla.message||falla.error)||'sin respuesta')+'); los demás siguen marcados para reintentar'};
        }
        return {ok:true};
      },
      alConfirmar: async()=>{
        mobiliario = mobiliario.filter(m=>!temps.includes(m));
        await _mobRecargar();           // conocer los códigos REALES que asignó el servidor
        _reinyectarPendientes('mobiliario');
        const nuevos0 = mobiliario.filter(m=>!antes.has(m.codigo) && !m._estadoGuardado).map(m=>m.codigo);
        nuevos0.forEach(c=>audit('CREAR','Mobiliario',c,'Registrado por '+session.nombre+': '+nombre+(modo==='lote'?' (lote de '+cantidad+')':'')));
        const nuevos = previos.concat(nuevos0);
        renderSolo(['mobiliario','dashboard']);
        showToast(nRegistros>1 ? '✅ '+nRegistros+' registros creados: '+nuevos[0]+' a '+nuevos[nuevos.length-1] : '✅ Elemento registrado'+(nuevos[0]?' ('+nuevos[0]+')':''),'success');
        if(nuevos.length>1 && modo==='individual' && confirm('¿Imprimir ahora las '+nuevos.length+' etiquetas de los registros creados?')){
          abrirModalEtiquetasGrupo('mobiliario', nuevos);
        }
      }
    });
    closeModals(); setTimeout(_libMob,300);
  }catch(e){
    _libMob();
    showToast('Error guardando: '+e.message,'');
  }
}

// ── DIVIDIR UN LOTE EN REGISTROS INDIVIDUALES ─────────────────────
// Un registro con cantidad N pasa a ser N registros de cantidad 1: el
// original queda como la unidad 1 y se crean N-1 nuevos, cada uno con su
// propio código. Primero se crean los nuevos y solo si todos se confirman
// se modifica el original; si algo falla, lo creado se anula.
async function dividirLoteMobiliario(codigo){
  if(!(PERMS[session.rol]||{}).edit){ showToast('Tu rol no tiene permiso para editar mobiliario.','error'); return; }
  const m = mobiliario.find(x=>x.codigo===codigo);
  if(!m){ showToast('No se encontró el elemento.','error'); return; }
  const n = _cantMob(m.cantidad);
  if(n < 2){ showToast('Este registro ya es una sola unidad.',''); return; }
  if(window._guardandoMob){ showToast('Ya se está guardando, espera un momento...',''); return; }
  if(!confirm(`El lote ${codigo} agrupa ${n} unidades.\n\nSe dividirá en ${n} registros individuales: ${codigo} quedará como la unidad 1 y se crearán ${n-1} registros nuevos con su propio código.\n\nDespués deberá imprimir las etiquetas nuevas (la etiqueta actual solo identificará a la unidad 1).\n\n¿Continuar?`)) return;
  window._guardandoMob = true;
  mostrarGuardando('Dividiendo el lote en '+n+' registros...','No cierres esta ventana.');
  try{
    const antes = new Set(mobiliario.map(x=>x.codigo));
    let creados = 0, falla = null;
    for(let i=2;i<=n;i++){
      const obj = {codigo:'', nombre:m.nombre, tipo:m.tipo, cantidad:1, condicion:m.condicion, ubicacion:m.ubicacion, depto:m.depto,
                   material:m.material, color:m.color, fecha:m.fecha, valor:m.valor, foto:m.foto, obs:m.obs, estado:'activo',
                   historial:[{tipo:'Creación', desc:`Dividido del lote ${codigo} (${n} unidades) por ${session.nombre}: unidad ${i} de ${n}`, fecha:ts(), usuario:session.nombre, color:'blue'}],
                   fechaCreacion: ts()};
      const res = await apiPostAsync('mobiliario','insert',obj,60000);
      if(!res || res.ok===false){ falla = res; break; }
      creados++;
    }
    await _mobRecargar();
    const nuevos = mobiliario.filter(x=>!antes.has(x.codigo)).map(x=>x.codigo);
    if(falla || creados !== n-1){
      // Deshacer: anular lo que sí se alcanzó a crear. El lote original no se tocó.
      for(const c of nuevos){
        const r = mobiliario.find(x=>x.codigo===c); if(!r) continue;
        const h = [...parseHist(r.historial), {tipo:'Eliminación lógica', desc:'Anulado: la división del lote '+codigo+' no se completó', fecha:ts(), usuario:session.nombre, color:'red'}];
        await apiPostAsync('mobiliario','update',{...r, estado:'eliminado', historial:h},60000);
      }
      await _mobRecargar();
      renderMobiliario();
      showToast('⚠ No se pudo dividir el lote (se confirmaron '+creados+' de '+(n-1)+' registros). El lote '+codigo+' quedó como estaba.','error');
      return;
    }
    // F4 (servidor v15): el lote baja a 1 unidad con un movimiento «salida» de n-1 (ya no se puede con update de cantidad)
    const _anular = async()=>{
      for(const c of nuevos){
        const r = mobiliario.find(x=>x.codigo===c); if(!r) continue;
        const h = [...parseHist(r.historial), {tipo:'Eliminación lógica', desc:'Anulado: la división del lote '+codigo+' no se completó', fecha:ts(), usuario:session.nombre, color:'red'}];
        await apiPostAsync('mobiliario','update',{...r, estado:'eliminado', historial:h},60000);
      }
    };
    let _lista = [codigo, ...nuevos].join(', ');
    if(_lista.length > 220) _lista = [codigo, ...nuevos].slice(0,12).join(', ')+' … ('+(nuevos.length+1)+' registros)';
    // La salida lleva un _opId FIJO: repetirla nunca baja el lote dos veces. Solo se anulan los registros nuevos con un rechazo EXPLÍCITO del servidor.
    const motivoSalida = 'Dividido en registros individuales: '+_lista;
    const opSalida = {codigo, tipo:'salida', cantidad:n-1, motivo:motivoSalida};
    const opIdSalida = _generarOpId();
    const envS = await _movPost(opSalida, opIdSalida); // repite UNA vez con el mismo _opId si no hubo respuesta
    let resMov = envS.res;
    if(envS.incierto){
      // Sin confirmación: se mira el libro de movimientos por si la salida sí quedó registrada. Si no se puede confirmar, NO se anula nada.
      const hay = await _movBuscar(codigo,'salida',motivoSalida);
      if(hay===true) resMov = {ok:true};
      else{
        await _mobRecargar(); renderMobiliario();
        showToast('⚠ No se pudo confirmar la división; revisa Movimientos de '+codigo+' antes de reintentar. Los registros nuevos ('+nuevos.join(', ')+') NO se anularon.','error');
        return;
      }
    }
    if(!resMov || resMov.ok===false){
      await _anular(); await _mobRecargar(); renderMobiliario();
      showToast('⚠ No se pudo dividir el lote: '+_textoErr(resMov,'sin respuesta')+' Se anularon los registros nuevos; el lote '+codigo+' quedó como estaba.','error');
      return;
    }
    await _mobRecargar();
    const orig = mobiliario.find(x=>x.codigo===codigo) || m;
    const historial = [...parseHist(orig.historial), {tipo:'División de lote',
      desc:`El lote de ${n} unidades se dividió en ${n} registros individuales por ${session.nombre}. Este código es ahora la unidad 1; las demás son: ${nuevos.join(', ')}.`,
      fecha:ts(), usuario:session.nombre, color:'blue'}];
    const res2 = await apiPostAsync('mobiliario','update',{...orig, cantidad:1, historial},60000);
    if(!res2 || res2.ok===false){
      // la salida ya se registró: se devuelve con una entrada (con su propio _opId fijo, repetido una vez si no hay respuesta) para que el lote conserve sus unidades
      const motivoRev = 'Se revierte la división del lote '+codigo+' (no se completó)';
      const envE = await _movPost({codigo, tipo:'entrada', cantidad:n-1, motivo:motivoRev}, _generarOpId());
      let revOk = !envE.incierto && envE.res && envE.res.ok!==false;
      if(envE.incierto){ const hayE = await _movBuscar(codigo,'entrada',motivoRev); revOk = hayE===true; }
      await _mobRecargar(); renderMobiliario();
      if(!revOk){
        showToast('⚠ La división quedó a medias: el lote '+codigo+' registró la salida de '+(n-1)+' unidades y la devolución NO se pudo confirmar. Los registros nuevos ('+nuevos.join(', ')+') se conservaron para no perder unidades. Revisa Movimientos de '+codigo+' y corrígelo con un movimiento antes de seguir.','error');
        return;
      }
      await _anular(); await _mobRecargar(); renderMobiliario();
      showToast('⚠ No se pudo actualizar el lote original; se devolvieron sus unidades y se anularon los registros nuevos. Revisa Movimientos de '+codigo+': deben verse la salida y su devolución.','error');
      return;
    }
    await _mobRecargar();
    audit('EDITAR','Mobiliario',codigo,`Lote de ${n} unidades dividido en registros individuales: ${codigo}, ${nuevos.join(', ')}`);
    renderMobiliario(); renderDash();
    go('mobiliario',document.getElementById('nav-mobiliario'));
    showToast('✅ Lote dividido en '+n+' registros: '+codigo+' y '+nuevos.join(', '),'success');
    if(confirm('¿Imprimir ahora las etiquetas de los '+nuevos.length+' registros nuevos?\n\n(La etiqueta de '+codigo+' ya impresa seguirá sirviendo para la unidad 1.)')){
      abrirModalEtiquetasGrupo('mobiliario', nuevos);
    }
  }catch(e){
    showToast('Error dividiendo el lote: '+e.message,'');
  }finally{
    window._guardandoMob = false;
    ocultarGuardando();
  }
}

// ── ELIMINAR ──────────────────────────────────────────────────────
// Igual que Activos y Tickets: pide un motivo y lo deja en el historial.
function eliminarMob(codigo){
  openDelete('mobiliario', codigo);
}

// ── EXPORTAR CSV ──────────────────────────────────────────────────
// ════════════════════════════════════════════════════════════════
// MÓDULO LICENCIAS DE SOFTWARE (paquetes instalables en varios equipos)
// ════════════════════════════════════════════════════════════════
function _licVencComputado(l){
  if(!l.fechaVencimiento) return 'sin_fecha';
  const hoy=new Date(); hoy.setHours(0,0,0,0);
  const v=new Date(l.fechaVencimiento);
  if(isNaN(v.getTime())) return 'sin_fecha';
  return v<hoy ? 'vencida' : 'activo';
}

function renderLicencias(){
  const tb  = document.getElementById('tb-licencias');
  const kpi = document.getElementById('lic-kpis');
  if(!tb) return;

  const qRaw   = _normTxt(document.getElementById('fil-lic-q')?.value||'');
  const estFil = document.getElementById('fil-lic-estado')?.value||'todos';
  const per = PERMS[session.rol]||{};

  let list = licencias.filter(l => l.estado !== 'eliminado');
  if(estFil !== 'todos'){
    list = list.filter(l => estFil==='cancelada' ? l.estado==='cancelada' : (l.estado!=='cancelada' && _licVencComputado(l)===estFil));
  }
  if(qRaw){ window._busqCuenta++; list = list.filter(l=>_busqTxt('lic',l,['nombre','proveedor','codigo']).includes(qRaw)); }
  list = list.slice().sort((a,b)=>new Date(a.fechaVencimiento||'2999-01-01')-new Date(b.fechaVencimiento||'2999-01-01'));

  // KPIs
  const total = licencias.filter(l=>l.estado!=='eliminado' && l.estado!=='cancelada');
  const vencidas = total.filter(l=>_licVencComputado(l)==='vencida').length;
  const proximas30 = total.filter(l=>{
    if(!l.fechaVencimiento) return false;
    const dias=Math.floor((new Date(l.fechaVencimiento)-new Date())/(24*3600*1000));
    return dias>=0 && dias<=30;
  }).length;
  const costoTotal = total.reduce((s,l)=>s+(l.costoAnual||0),0);
  const equiposCubiertos = new Set(total.flatMap(l=>(l.instalaciones||[]).map(i=>i.activoCodigo))).size;
  kpi.innerHTML=`
    <div class="rep-kpi-card"><div class="rep-kpi-v">${total.length}</div><div class="rep-kpi-l">Paquetes activos</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#791F1F">${_escHtml(vencidas)}</div><div class="rep-kpi-l">Vencidas</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#BA7517">${_escHtml(proximas30)}</div><div class="rep-kpi-l">Vencen en 30 días</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v">${_escHtml(equiposCubiertos)}</div><div class="rep-kpi-l">Equipos con licencia instalada</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v">$${_escHtml(costoTotal.toLocaleString())}</div><div class="rep-kpi-l">Costo anual total</div></div>
  `;

  if(!list.length){
    tb.innerHTML=`<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text3);font-size:12px">
      Sin licencias${estFil!=='todos'?' con los filtros seleccionados':'. Usa "+ Nuevo paquete de licencia" para registrar una.'}</td></tr>`;
    return;
  }

  const estColor = {activo:'#1D9E75',vencida:'#791F1F',sin_fecha:'#888'};
  const pg = _pagina('lic',list,estFil+'|'+qRaw);
  tb.innerHTML = pg.items.map(l=>{
    const vc = l.estado==='cancelada' ? 'cancelada' : _licVencComputado(l);
    const vcLabel = {activo:'Vigente',vencida:'⛔ Vencida',sin_fecha:'Sin fecha',cancelada:'Cancelada'}[vc];
    const usadas = (l.instalaciones||[]).length;
    const cupoColor = l.cantidadTotal && usadas>l.cantidadTotal ? '#791F1F' : (l.cantidadTotal && usadas===l.cantidadTotal ? '#BA7517' : 'var(--text2)');
    return `
    <tr>
      <td class="code-cell">${_escHtml(l.codigo||'—')}</td>
      <td>
        <div style="font-weight:600;font-size:12px">${_escHtml(l.nombre||'')}</div>
        <div style="font-size:10px;color:var(--text3)">${_escHtml(l.planVersion||'')}</div>
      </td>
      <td>${_escHtml(l.proveedor||'—')}</td>
      <td style="text-align:center;cursor:pointer;color:var(--navy);font-weight:700" data-act="abrirDetalleLicencia" data-arg="${_escHtml(l.codigo)}" title="Ver / asignar equipos">
        ${_escHtml(usadas)}${_escHtml(l.cantidadTotal?' / '+l.cantidadTotal:'')} 🖥️
        <div style="font-size:9px;font-weight:400;color:${_escHtml(cupoColor)}">${l.cantidadTotal && usadas>l.cantidadTotal ? '⚠ excede cupos' : 'Ver equipos'}</div>
      </td>
      <td style="font-size:11px">${_escHtml(fmtFecha ? fmtFecha(l.fechaVencimiento) : (l.fechaVencimiento||'—'))}</td>
      <td style="font-weight:600;color:#3B6D11">${_escHtml(l.costoAnual?'$'+l.costoAnual.toLocaleString():'—')}</td>
      <td><span class="badge" style="background:${_escHtml(estColor[vc]||'#888')}22;color:${_escHtml(estColor[vc]||'#888')};border:1px solid ${_escHtml(estColor[vc]||'#888')}44">${_escHtml(vcLabel)}</span></td>
      <td data-act="stop">
        <button class="act-btn" data-act="abrirDetalleLicencia" data-arg="${_escHtml(l.codigo)}" title="Ver equipos">👁</button>
        ${per.edit?`<button class="act-btn" data-act="openLicencia" data-arg="${_escHtml(l.codigo)}">✎</button>`:''}
        ${per.delete?`<button class="act-btn" data-act="eliminarLicencia" data-arg="${_escHtml(l.codigo)}" style="color:var(--red)">×</button>`:''}
      </td>
    </tr>`;
  }).join('')+_verMasHTML('lic',pg.quedan,8);
}

// ── ABRIR MODAL DE PAQUETE ──────────────────────────────────────
function openLicencia(codigo){
  const isEdit = !!codigo;
  if(isEdit) _r3Abrir('licencias',codigo);
  document.getElementById('mod-licencia-title').textContent = isEdit ? 'Editar paquete de licencia' : 'Nuevo paquete de licencia';
  const l = isEdit ? licencias.find(x=>x.codigo===codigo) : {};
  document.getElementById('lic-nombre').value    = l.nombre||'';
  document.getElementById('lic-proveedor').value = l.proveedor||'';
  document.getElementById('lic-plan').value      = l.planVersion||'';
  document.getElementById('lic-clave').value     = l.claveLicencia||'';
  document.getElementById('lic-inicio').value    = l.fechaInicio||'';
  document.getElementById('lic-venc').value      = l.fechaVencimiento||'';
  document.getElementById('lic-costo').value     = l.costoAnual||'';
  document.getElementById('lic-cupos').value     = l.cantidadTotal||'';
  document.getElementById('lic-estado').value    = l.estado==='cancelada' ? 'cancelada' : 'activo';
  document.getElementById('lic-obs').value       = l.obs||'';
  // Sugerencias de proveedores ya usados
  const dl = document.getElementById('dl-lic-proveedores');
  if(dl){
    const provs = [...new Set(licencias.map(x=>x.proveedor).filter(Boolean))];
    dl.innerHTML = provs.map(p=>`<option value="${_escHtml(p)}">`).join('');
  }
  document.getElementById('mod-licencia')._editCodigo = isEdit ? codigo : null;
  document.getElementById('mod-licencia').classList.add('open');
}

// ── GUARDAR ───────────────────────────────────────────────────────
async function guardarLicencia(){
  if(!fvTodo('lic')) return; // R2: reglas del servidor (esquemas)
  const nombre    = document.getElementById('lic-nombre').value.trim();
  const proveedor = document.getElementById('lic-proveedor').value.trim();
  const venc      = document.getElementById('lic-venc').value;
  if(!nombre)    { showToast('El nombre del paquete es obligatorio',''); return; }
  if(!proveedor) { showToast('El proveedor es obligatorio',''); return; }
  if(!venc)      { showToast('La fecha de vencimiento/renovación es obligatoria — de ahí salen las alertas',''); return; }

  const editCodigo = document.getElementById('mod-licencia')._editCodigo;
  const isEdit     = !!editCodigo;
  const existente  = isEdit ? licencias.find(l=>l.codigo===editCodigo) : null;
  const obj = {
    codigo:     isEdit ? editCodigo : '',
    nombre, proveedor,
    planVersion:    document.getElementById('lic-plan').value.trim(),
    claveLicencia:  document.getElementById('lic-clave').value.trim(),
    fechaInicio:    document.getElementById('lic-inicio').value||'—',
    fechaVencimiento: venc,
    costoAnual:     parseFloat(document.getElementById('lic-costo').value)||0,
    cantidadTotal:  parseInt(document.getElementById('lic-cupos').value)||0,
    estado:         document.getElementById('lic-estado').value,
    obs:            document.getElementById('lic-obs').value.trim(),
    instalaciones:  JSON.stringify(existente?.instalaciones||[]),
    historial:      JSON.stringify([
      ...(existente?.historial||[]),
      { tipo: isEdit?'Edición':'Creación', desc: isEdit?`Editado por ${session.nombre}`:`Registrado por ${session.nombre}`, fecha: ts(), usuario: session.nombre, color:'blue' }
    ]),
    fechaCreacion: isEdit ? (existente?.fechaCreacion||ts()) : ts()
  };

  const btn = document.querySelector('#mod-licencia .btn-p');
  btn.disabled = true; btn.textContent = 'Guardando...';
  try{
    const _antesLic = new Set(licencias.map(l=>l.codigo));
    await _guardarConfirmado('licencias', isEdit?'update':'insert', obj);
    _g6Borrar('lic'); // R4b (G6)
    if(isEdit){
      const idx = licencias.findIndex(l=>l.codigo===editCodigo);
      if(idx>=0) licencias[idx] = {...obj, costoAnual:parseFloat(obj.costoAnual)||0, cantidadTotal:parseInt(obj.cantidadTotal)||0, instalaciones:existente?.instalaciones||[], historial:parseHist(obj.historial)};
    } else {
      const raw = await apiGet('licencias');
      licencias = raw.map(r=>({...r, costoAnual:parseFloat(r.costoAnual)||0, cantidadTotal:parseInt(r.cantidadTotal)||0, instalaciones:parseHist(r.instalaciones), historial:parseHist(r.historial)}));
    }
    audit(isEdit?'EDITAR':'CREAR','Licencia',isEdit?obj.codigo:(_codigoNuevo(_antesLic,licencias,obj.nombre)||'NUEVO'),(isEdit?'Editado':'Registrado')+' por '+session.nombre+': '+obj.nombre);
    closeModals();
    renderLicencias();
    showToast(isEdit?'✅ Licencia actualizada':'✅ Licencia registrada','success');
  }catch(e){
    showToast('Error guardando: '+e.message,'');
  }finally{
    btn.disabled=false; btn.textContent='Guardar';
  }
}

// ── ELIMINAR ──────────────────────────────────────────────────────
async function eliminarLicencia(codigo){
  const l = licencias.find(x=>x.codigo===codigo);
  if(!l) return;
  await _g7Eliminar({reg:l,hoja:'licencias',titulo:'Eliminar paquete de licencia',
    texto:'«'+(l.nombre||l.codigo)+'». Esto no desinstala nada de los equipos, solo deja de rastrearse en SAGAE. Podrás deshacerlo durante 10 segundos.',
    payload:r=>({...r, instalaciones:JSON.stringify(r.instalaciones||[]), historial:JSON.stringify(r.historial||[])}),
    render:()=>renderLicencias(),
    alOk:()=>{ audit('ELIMINAR','Licencia',codigo,`Eliminado: ${l.nombre}`); showToast('Licencia eliminada','success'); }});
}

// ── DETALLE: EQUIPOS CON ESTA LICENCIA INSTALADA ────────────────
function abrirDetalleLicencia(codigo){
  const l = licencias.find(x=>x.codigo===codigo);
  if(!l) return;
  document.getElementById('mod-lic-det-title').textContent = `${l.nombre} — Equipos con licencia instalada`;
  const usadas = (l.instalaciones||[]).length;
  document.getElementById('lic-det-info').innerHTML =
    `Código: <b>${_escHtml(l.codigo)}</b> · Proveedor: <b>${_escHtml(l.proveedor||'—')}</b> · Vence: <b>${_escHtml(l.fechaVencimiento||'—')}</b> · ` +
    `Cupos usados: <b style="color:${l.cantidadTotal && usadas>l.cantidadTotal?'#791F1F':'inherit'}">${_escHtml(usadas)}${_escHtml(l.cantidadTotal?' / '+l.cantidadTotal:'')}</b>`;

  // Selector de activos que AÚN NO tienen esta licencia instalada
  const yaInstalados = new Set((l.instalaciones||[]).map(i=>i.activoCodigo));
  const sel = document.getElementById('lic-asignar-activo');
  sel.innerHTML = '<option value="">— Seleccionar activo —</option>' +
    activos.filter(a=>a.estado!=='eliminado' && !yaInstalados.has(a.codigo))
      .sort((a,b)=>(a.nombre||'').localeCompare(b.nombre||''))
      .map(a=>`<option value="${_escHtml(a.codigo)}">${_escHtml(a.codigo)} — ${_escHtml(a.nombre||'')}</option>`).join('');

  const tb = document.getElementById('tb-lic-instalaciones');
  const instalaciones = l.instalaciones||[];
  tb.innerHTML = instalaciones.length ? instalaciones.map((i,idx)=>`
    <tr>
      <td class="code-cell">${_escHtml(i.activoCodigo||'—')}</td>
      <td>${_escHtml(i.activoNombre||'—')}</td>
      <td style="font-size:11px">${_escHtml(fmtFechaPa(i.fecha,true)||'—')}</td>
      <td style="font-size:11px">${_escHtml(i.usuario||'—')}</td>
      <td><button class="act-btn" data-act="quitarInstalacionLicencia" data-arg="${_escHtml(l.codigo)}" data-arg2="${idx}" style="color:var(--red)" title="Quitar de este equipo">×</button></td>
    </tr>`).join('') : `<tr><td colspan="5" style="text-align:center;padding:16px;color:var(--text3);font-size:12px">Aún no está instalada en ningún equipo registrado</td></tr>`;

  document.getElementById('mod-licencia-detalle')._codigo = codigo;
  document.getElementById('mod-licencia-detalle').classList.add('open');
}

async function asignarLicenciaAEquipo(){
  const codigo = document.getElementById('mod-licencia-detalle')._codigo;
  const l = licencias.find(x=>x.codigo===codigo);
  if(!l) return;
  const activoCodigo = document.getElementById('lic-asignar-activo').value;
  if(!activoCodigo){ showToast('Selecciona un equipo primero',''); return; }
  const activo = activos.find(a=>a.codigo===activoCodigo);
  const nuevaInstalacion = { activoCodigo, activoNombre: activo?.nombre||'—', fecha: ts(), usuario: session.nombre };
  const instalacionesNuevas = [...(l.instalaciones||[]), nuevaInstalacion];

  if(l.cantidadTotal && instalacionesNuevas.length > l.cantidadTotal){
    if(!confirm(`⚠ Esta licencia tiene ${l.cantidadTotal} cupo(s) contratado(s) y ya se usarían ${instalacionesNuevas.length}. ¿Registrar de todos modos? (puede indicar que hace falta comprar más cupos)`)) return;
  }

  try{
    await _guardarConfirmado('licencias','update',{
      ...l, instalaciones: JSON.stringify(instalacionesNuevas), historial: JSON.stringify(l.historial||[]),
      costoAnual:l.costoAnual, cantidadTotal:l.cantidadTotal
    },{base:{...l,instalaciones:(l.instalaciones||[]).slice()}, intencion:{agregar:[nuevaInstalacion]}});
    l.instalaciones = instalacionesNuevas;
    audit('EDITAR','Licencia',codigo,`Instalada en equipo ${activoCodigo} por ${session.nombre}`);
    abrirDetalleLicencia(codigo);
    renderLicencias();
    showToast('✅ Instalación registrada','success');
  }catch(e){ showToast('Error: '+e.message,''); }
}

async function quitarInstalacionLicencia(codigo, idx){
  const l = licencias.find(x=>x.codigo===codigo);
  if(!l) return;
  if(!confirm('¿Quitar este equipo de la lista de instalaciones de la licencia?')) return;
  const instalacionesNuevas = (l.instalaciones||[]).filter((_,i)=>i!==idx);
  try{
    const _quitada = (l.instalaciones||[])[idx];
    await _guardarConfirmado('licencias','update',{...l, instalaciones: JSON.stringify(instalacionesNuevas), historial: JSON.stringify(l.historial||[])},
      {base:{...l,instalaciones:(l.instalaciones||[]).slice()}, intencion:{quitar:_quitada?[_quitada.activoCodigo]:[]}});
    l.instalaciones = instalacionesNuevas;
    audit('EDITAR','Licencia',codigo,`Instalación removida por ${session.nombre}`);
    abrirDetalleLicencia(codigo);
    renderLicencias();
    showToast('Instalación removida','success');
  }catch(e){ showToast('Error: '+e.message,''); }
}

// Licencias instaladas en un activo específico — usado en la hoja de vida del activo
function licenciasDeActivo(codigoActivo){
  return licencias.filter(l=>l.estado!=='eliminado' && (l.instalaciones||[]).some(i=>i.activoCodigo===codigoActivo));
}

// ── EXPORTAR CSV ──────────────────────────────────────────────────
function exportarMobiliarioCSV(){
  const headers=['codigo','nombre','tipo','cantidad','condicion','ubicacion','depto','material','color','valor','valorTotal','fecha','obs'];
  const rows = mobiliario.filter(m=>m.estado!=='eliminado').map(m=>[
    m.codigo,m.nombre,m.tipo,m.cantidad,m.condicion,
    m.ubicacion,m.depto,m.material,m.color,
    m.valor,(m.valor||0)*(_cantMob(m.cantidad)),m.fecha,m.obs
  ]);
  const csv=[headers,...rows].map(r=>r.map(_csvCelda).join(',')).join('\n');
  const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url; a.download='SAGAE_Mobiliario_'+new Date().toISOString().slice(0,10)+'.csv';
  document.body.appendChild(a);a.click();document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('✅ CSV de mobiliario exportado','success');
}

// ── go() hook — llamar renderMobiliario al navegar al panel ───────
const _goOriginal = go;
// Se inyecta directamente en el go() existente — ver bloque de navegación


// ════════════════════════════════════════════════════════════════════
// MÓDULO PERSONAS Y ESPACIOS
// ════════════════════════════════════════════════════════════════════

// ── HELPERS para poblar selects de personas/espacios ─────────────
function buildDataLists(){
  // ── Fuente ÚNICA de departamentos: solo el catálogo maestro ──
  // Si no hay departamentos creados, los selects quedan vacíos.
  // No se usan fallbacks de otros módulos para evitar inconsistencias.
  const deptos = departamentos
    .filter(d=>d.estado!=='inactivo' && d.estado!=='eliminado')
    .map(d=>d.nombre)
    .sort();

  // Función helper para poblar cualquier select de departamentos
  function poblarSelectDepto(id){
    const el = document.getElementById(id);
    if(!el) return;
    const cur = el.value;
    el.innerHTML = '<option value="">— Seleccionar departamento —</option>' +
      deptos.map(d=>`<option value="${_escHtml(d)}">${_escHtml(d)}</option>`).join('');
    if(cur) el.value = cur;
  }

  // Poblar TODOS los selects de departamento
  ['ea-depto','eu-depto','per-depto','mob-depto'].forEach(poblarSelectDepto);

  // Poblar filtros de departamento (selects de reportes e inventario)
  ['fil-per-depto','fil-depto-inv','fil-depto','fil-area','fil-area-mant','fil-esp-depto'].forEach(id=>{
    const el = document.getElementById(id);
    if(!el) return;
    const cur = el.value;
    const first = el.options[0]?.textContent || 'Todos';
    el.innerHTML = `<option value="">${_escHtml(first)}</option>` +
      deptos.map(d=>`<option value="${_escHtml(d)}">${_escHtml(d)}</option>`).join('');
    if(cur) el.value = cur;
  });

  // ── Poblar selects de Espacios ──
  const espActivos = (Array.isArray(espacios)?espacios:[]).filter(e=>e.estado!=='inactivo');
  function poblarSelectEspacio(id, placeholder='— Seleccionar espacio —'){
    const el = document.getElementById(id);
    if(!el) return;
    const cur = el.value;
    el.innerHTML = `<option value="">${_escHtml(placeholder)}</option>` +
      espActivos.map(e=>`<option value="${_escHtml(e.nombre)}"
        data-responsable="${_escHtml(e.responsableNombre||'')}"
        data-email="${_escHtml(e.responsableEmail||'')}"
      >${_escHtml(e.nombre)}${e.tipo?' ('+_escHtml(e.tipo)+')':''}</option>`).join('');
    if(cur) el.value = cur;
  }
  poblarSelectEspacio('mob-ubicacion');

  // ── Poblar selects de Personas ──
  const persActivas = (Array.isArray(personas)?personas:[]).filter(p=>p.estado!=='inactivo');
  function poblarSelectPersona(id, placeholder='— Sin asignar —'){
    const el = document.getElementById(id);
    if(!el) return;
    const cur = el.value;
    el.innerHTML = `<option value="">${_escHtml(placeholder)}</option>` +
      persActivas.map(p=>`<option value="${_escHtml(p.nombre)}"
        data-email="${_escHtml(p.email||'')}"
        data-cargo="${_escHtml(p.cargo||'')}"
        data-depto="${_escHtml(p.depto||'')}"
      >${_escHtml(p.nombre)}${p.cargo?' — '+_escHtml(p.cargo):''}</option>`).join('');
    if(cur) el.value = cur;
  }
  poblarSelectPersona('dep-responsable','— Sin responsable —');

  // ── Poblar select de responsable en Departamentos modal ──
  const selDepResp = document.getElementById('dep-responsable');
  if(selDepResp){
    const cur = selDepResp.value;
    selDepResp.innerHTML = '<option value="">— Sin responsable —</option>' +
      persActivas.map(p=>`<option value="${_escHtml(p.nombre)}">${_escHtml(p.nombre)}${p.cargo?' — '+_escHtml(p.cargo):''}</option>`).join('');
    if(cur) selDepResp.value = cur;
  }

  // ── Sugerencias de Marca (datalist) ─────────────────────────────
  // Antes el campo "Marca" ya apuntaba a una lista de sugerencias que
  // nunca llegó a crearse — el <input list="dl-marcas"> no tenía ningún
  // <datalist> real detrás, así que en la práctica era texto libre sin
  // ninguna ayuda. Se construye aquí a partir de las marcas que ya
  // existen en el inventario, para reducir variantes del mismo
  // fabricante ("Dell" / "DELL" / "Dell Inc.") sin bloquear marcas
  // nuevas que aún no se hayan registrado.
  const dlMarcas = document.getElementById('dl-marcas');
  if(dlMarcas){
    const marcas = [...new Set(
      (Array.isArray(activos)?activos:[])
        .map(a=>(a.marca||'').trim())
        .filter(Boolean)
    )].sort((a,b)=>a.localeCompare(b,'es'));
    dlMarcas.innerHTML = marcas.map(m=>`<option value="${_escHtml(m)}">`).join('');
  }

  // ── Sugerencias de Cargo/Rol (datalist) ──────────────────────────
  // Misma idea que Marca: se sugieren los cargos ya registrados en el
  // módulo de Personas, sin obligar a elegir de una lista cerrada —
  // así "Docente" no termina escrito de 5 formas distintas entre
  // activos, pero tampoco se bloquea un cargo legítimo que aún no
  // exista en el catálogo.
  const dlCargos = document.getElementById('dl-cargos');
  if(dlCargos){
    const cargos = [...new Set(
      persActivas.map(p=>(p.cargo||'').trim()).filter(Boolean)
    )].sort((a,b)=>a.localeCompare(b,'es'));
    dlCargos.innerHTML = cargos.map(c=>`<option value="${_escHtml(c)}">`).join('');
  }
}

// ── ON CHANGE MOB UBICACION ──────────────────────────────────────
function onChangeMobUbicacion(nombre){
  // Cuando se selecciona un espacio en mobiliario, auto-llenar depto
  if(!nombre) return;
  const esp = Array.isArray(espacios) ? espacios.find(e=>e.nombre===nombre) : null;
  const deptoEl = document.getElementById('mob-depto');
  if(esp && deptoEl && !deptoEl.value && esp.depto){
    deptoEl.value = esp.depto;
  }
}

// ── ON CHANGE ASIGNADO ────────────────────────────────────────────
function onChangeAsignado(nombre){
  const emailField  = document.getElementById('ea-asignado-email');
  const cargoField  = document.getElementById('ea-asignado-cargo');
  if(!nombre){ return; }
  // Buscar en personas primero, luego en usuarios
  const per = personas.find(p=>p.nombre===nombre);
  const usu = usuarios.find(u=>u.nombre===nombre);
  const found = per || usu;
  if(found){
    if(emailField && !emailField.value) emailField.value = found.email||'';
    if(cargoField && !cargoField.value) cargoField.value = found.cargo||'';
    if(emailField) {
      emailField.style.background = found.email ? '#EFF6FF' : '';
      setTimeout(()=>{ if(emailField) emailField.style.background=''; }, 1200);
    }
  }
}

// ── ON CHANGE UBICACION ───────────────────────────────────────────

// ══════════════════════════════════════════════════════════════
// SUBIDA DE FOTOS A GOOGLE DRIVE (vía Apps Script)
// ══════════════════════════════════════════════════════════════

// Abre selector de archivo y sube al Drive via Apps Script
function abrirDrivePicker(targetInputId, modulo){
  const targetEl = document.getElementById(targetInputId);
  if(targetEl && targetEl.dataset && targetEl.dataset.locked==='true'){
    showToast('Este adjunto fue subido por quien reportó el problema y no puede reemplazarse.','');
    return;
  }
  // Crear input file oculto
  const input = document.createElement('input');
  input.type  = 'file';
  input.accept= 'image/*,application/pdf,.doc,.docx';
  _avisoFotoPrivacidad();
  input.style.display = 'none';
  document.body.appendChild(input);

  input.onchange = async () => {
    const file = input.files[0];
    document.body.removeChild(input);
    if(!file) return;

    // Validar tamaño máximo 10MB
    if(file.size > 10 * 1024 * 1024){
      showToast('El archivo no puede superar 10MB','');
      return;
    }

    await _subirArchivoADrive(file, targetInputId, modulo || _detectarModulo(targetInputId));
  };
  input.click();
}

function _detectarModulo(inputId){
  if(inputId.startsWith('ea-')) return 'Activos';
  if(inputId.startsWith('et-')) return 'Tickets';
  if(inputId.startsWith('mob-')) return 'Mobiliario';
  return 'General';
}

async function _subirArchivoADrive(file, targetInputId, modulo){
  const prevId= targetInputId + '-preview';

  // Mostrar estado de carga en el botón
  const btns = document.querySelectorAll(`button[data-act="abrirDrivePicker"][data-arg="${targetInputId}"]`);
  btns.forEach(b=>{ b.disabled=true; b.textContent='⏳ Subiendo...'; });

  try {
    // Leer archivo como base64
    const fileC = await _comprimirImagenWeb(file); // R4a (B8)
    const base64 = await _fileToBase64(fileC);
    const base64data = base64.split(',')[1];

    // Antes esto intentaba leer la respuesta de un POST directo — no
    // funciona en Apps Script (no agrega encabezados CORS a POST).
    // Usamos el mismo patrón POST-ciego + GET-resultado que login/sesión.
    const result = await apiPostAsync(null,'uploadFoto',{
      base64:          base64data,
      mimeType:        fileC.type,
      nombreArchivo:   fileC.name,
      modulo:          modulo,
      codigoRegistro:  '',
      _sessionToken:   session ? session.token : null
    }, 25000); // las fotos pueden tardar más que una acción normal

    if(result && result.url){
      const inp = document.getElementById(targetInputId);
      if(inp) inp.value = result.url;

      const prev = document.getElementById(prevId);
      if(prev){
        const isImg = file.type.startsWith('image/');
        prev.style.display = 'block';
        prev.innerHTML = isImg
          ? `📷 <strong>${_escHtml(file.name)}</strong> — <a href="${_escHtml(_safeUrl(result.url))}" target="_blank" style="color:var(--navy)">Ver imagen ↗</a>`
          : `📄 <strong>${_escHtml(file.name)}</strong> — <a href="${_escHtml(_safeUrl(result.url))}" target="_blank" style="color:var(--navy)">Abrir documento ↗</a>`;
      }
      showToast('✅ Archivo subido correctamente','success');
    } else {
      showToast('Error al subir: '+_impMotivo(result),'');
    }
  } catch(e) {
    showToast('Error al subir archivo: '+e.message,'');
  } finally {
    btns.forEach(b=>{ b.disabled=false; b.textContent='📂 Subir'; });
  }
}

// R4a (B8): las fotos se comprimen al subir (máx. 1600 px, JPEG calidad 0.72, igual que el móvil). Solo imágenes de más de 400 KB;
// si el resultado no es más chico, se sube el original. PDF y demás documentos no se tocan. El límite de 10 MB no cambia.
function _comprimirImagenWeb(file, maxDim=1600, calidad=0.72){
  return new Promise(resolve=>{
    if(!file || !file.type || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400*1024){ resolve(file); return; }
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = ()=>{
      URL.revokeObjectURL(url);
      let w=img.width, h=img.height;
      if(w>maxDim || h>maxDim){ const k=Math.min(maxDim/w, maxDim/h); w=Math.round(w*k); h=Math.round(h*k); }
      const c=document.createElement('canvas'); c.width=w; c.height=h;
      const x=c.getContext('2d'); x.fillStyle='#fff'; x.fillRect(0,0,w,h); x.drawImage(img,0,0,w,h);
      c.toBlob(b=>{
        if(!b || b.size>=file.size){ resolve(file); return; }
        resolve(new File([b], file.name.replace(/\.\w+$/,'')+'.jpg', {type:'image/jpeg'}));
      }, 'image/jpeg', calidad);
    };
    img.onerror = ()=>{ URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}
function _fileToBase64(file){
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Error leyendo archivo'));
    reader.readAsDataURL(file);
  });
}
// ══════════════════════════════════════════════════════════════

function onChangeDeptoActivo(depto){
  // Filtrar el select de espacios según el departamento seleccionado
  const selUbic = document.getElementById('ea-ubicacion');
  if(!selUbic) return;
  const espArr = Array.isArray(espacios) ? espacios : [];
  const filtered = depto
    ? espArr.filter(e=>e.estado!=='eliminado' && e.depto===depto)
    : espArr.filter(e=>e.estado!=='eliminado');
  const cur = selUbic.value;
  selUbic.innerHTML = '<option value="">— Sin ubicación —</option>' +
    filtered.map(e=>`<option value="${_escHtml(e.nombre)}">${_escHtml(e.nombre)}</option>`).join('');
  // Restaurar valor si sigue siendo válido
  if(cur && filtered.find(e=>e.nombre===cur)) selUbic.value = cur;
  else onChangeUbicacion(''); // limpiar info de espacio
}

function onChangeUbicacion(nombre){
  const infoEl   = document.getElementById('ea-espacio-info');
  const hiddenEl = document.getElementById('ea-responsable-espacio-email');
  if(!nombre){
    if(infoEl){ infoEl.style.display='none'; }
    if(hiddenEl) hiddenEl.value='';
    return;
  }
  const espArr = Array.isArray(espacios) ? espacios : [];
  const esp = espArr.find(e=>e.nombre===nombre);
  if(esp){
    // Mostrar info del responsable
    if(infoEl){
      infoEl.textContent = esp.responsableNombre
        ? '🏫 Responsable: '+esp.responsableNombre+(esp.responsableEmail?' — 📧 '+esp.responsableEmail:' ⚠ sin correo')
        : '⚠ Espacio sin responsable asignado — puedes asignarlo en el módulo Espacios';
      infoEl.style.display='block';
    }
    if(hiddenEl) hiddenEl.value = esp.responsableEmail||'';
    // Auto-llenar depto desde el espacio (siempre, no solo si está vacío)
    const deptoEl = document.getElementById('ea-depto');
    if(deptoEl && esp.depto) deptoEl.value = esp.depto;
  } else {
    if(infoEl){ infoEl.style.display='none'; }
    if(hiddenEl) hiddenEl.value='';
  }
}

function renderPersonas(){
  const tb   = document.getElementById('tb-personas');
  const kpi  = document.getElementById('per-kpis');
  const per  = PERMS[session.rol]||{};
  if(!tb) return;

  const q     = _normTxt(document.getElementById('fil-per-q')?.value||'');
  const depto = document.getElementById('fil-per-depto')?.value||'';

  let list = personas.filter(p=>p.estado!=='eliminado');
  if(depto) list = list.filter(p=>p.depto===depto);
  if(q){ window._busqCuenta++; list = list.filter(p=>_busqTxt('per',p,['nombre','email','cargo']).includes(q)); }

  // KPIs
  const total   = personas.filter(p=>p.estado!=='eliminado');
  const activos_p = total.filter(p=>p.estado==='activo').length;
  const conEspacio = total.filter(p=>p.espacioResponsable).length;
  const sinEmail   = total.filter(p=>!p.email).length;
  if(kpi) kpi.innerHTML = `
    <div class="rep-kpi-card"><div class="rep-kpi-v">${total.length}</div><div class="rep-kpi-l">Total personas</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#1D9E75">${_escHtml(activos_p)}</div><div class="rep-kpi-l">Activas</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#185FA5">${_escHtml(conEspacio)}</div><div class="rep-kpi-l">Responsables de espacio</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:${sinEmail>0?'#D85A30':'#1D9E75'}">${_escHtml(sinEmail)}</div><div class="rep-kpi-l">${sinEmail>0?'Sin correo ⚠':'Todos con correo ✅'}</div></div>
  `;

  if(!list.length){
    tb.innerHTML=`<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text3);font-size:12px">
      Sin personas registradas${q||depto?' con esos filtros':'. Usa "+ Nueva persona" para comenzar.'}</td></tr>`;
    return;
  }

  // Calcular equipos asignados por persona
  const pg = _pagina('per',list,depto+'|'+q);
  tb.innerHTML = pg.items.map(p=>{
    const equipos = activos.filter(a=>a.asignado===p.nombre && a.estado!=='eliminado');
    const espNombre = p.espacioResponsable || '';
    const espObj = espacios.find(e=>e.nombre===espNombre);
    const equiposEspacio = espNombre
      ? activos.filter(a=>a.ubicacion===espNombre && a.estado!=='eliminado').length
      : 0;
    return `<tr class="clickable" data-act="verPersona" data-arg="${_escHtml(p.codigo)}">
      <td><div style="font-weight:600;font-size:12px">${_escHtml(p.nombre||'')}</div>
          <div style="font-size:10px;color:var(--text3)">${_escHtml(p.cargo||'')}</div></td>
      <td style="font-size:11px">${_escHtml(p.cargo||'—')}</td>
      <td style="font-size:11px">${_escHtml(p.depto||'—')}</td>
      <td style="font-size:11px">${p.email
        ? `<a href="mailto:${_escHtml(p.email)}" data-act="stop" style="color:var(--navy)">${_escHtml(p.email)}</a>`
        : '<span style="color:var(--red);font-size:10px">⚠ Sin correo</span>'}</td>
      <td style="font-size:11px">${espNombre
        ? `<span style="color:var(--navy);font-weight:600">${_escHtml(espNombre)}</span><div style="font-size:10px;color:var(--text3)">${_escHtml(equiposEspacio)} equipos en el espacio</div>`
        : '—'}</td>
      <td style="text-align:center">
        <span style="font-weight:700;color:var(--navy)">${equipos.length}</span>
        ${equipos.length?`<div style="font-size:9px;color:var(--text3)">${_escHtml(equipos.slice(0,2).map(a=>a.codigo).join(', '))}${equipos.length>2?'...':''}</div>`:''}
      </td>
      <td><span class="badge s-${_escHtml(p.estado||'activo')}">${_escHtml(p.estado||'activo')}</span></td>
      <td data-act="stop">
        ${per.edit?`<button class="act-btn" data-act="openPersona" data-arg="${_escHtml(p.codigo)}">✎</button>`:''}
        ${per.delete?`<button class="act-btn" data-act="eliminarPersona" data-arg="${_escHtml(p.codigo)}" style="color:var(--red)">×</button>`:''}
      </td>
    </tr>`;
  }).join('')+_verMasHTML('per',pg.quedan,8);
}

// ── ABRIR MODAL PERSONA ───────────────────────────────────────────
function openPersona(codigo){
  buildDataLists();
  const isEdit = !!codigo;
  if(isEdit) _r3Abrir('personas',codigo);
  document.getElementById('mod-persona-title').textContent = isEdit ? 'Editar persona' : 'Nueva persona';
  const p = isEdit ? personas.find(x=>x.codigo===codigo) : {};
  document.getElementById('per-nombre').value   = p.nombre||'';
  document.getElementById('per-cargo').value    = p.cargo||'';
  document.getElementById('per-depto').value    = p.depto||'';
  document.getElementById('per-email').value    = p.email||'';
  document.getElementById('per-tel').value      = p.tel||'';
  document.getElementById('per-obs').value      = p.obs||'';
  document.getElementById('per-estado').value   = p.estado||'activo';
  // Poblar select de espacios
  const selEsp = document.getElementById('per-espacio');
  selEsp.innerHTML = '<option value="">— No es responsable de ningún espacio —</option>' +
    espacios.filter(e=>e.estado!=='inactivo').map(e=>
      `<option value="${_escHtml(e.nombre)}">${_escHtml(e.nombre)} (${_escHtml(e.tipo||'Espacio')})</option>`
    ).join('');
  selEsp.value = p.espacioResponsable||'';
  document.getElementById('mod-persona')._editCodigo = isEdit ? codigo : null;
  document.getElementById('mod-persona').classList.add('open');
}

// ── GUARDAR PERSONA ───────────────────────────────────────────────
async function guardarPersona(){
  if(!fvTodo('persona')) return; // R2
  const nombre = document.getElementById('per-nombre').value.trim();
  const email  = document.getElementById('per-email').value.trim();
  if(!nombre){ showToast('El nombre es obligatorio',''); return; }
  // Verificar nombre duplicado
  const editCod = document.getElementById('mod-persona')._editCodigo;
  const isEdit  = !!editCod;
  if(!isEdit && personas.find(p=>p.nombre.toLowerCase()===nombre.toLowerCase())){
    showToast('Ya existe una persona con ese nombre',''); return;
  }
  const obj = {
    codigo: isEdit ? editCod : '',
    nombre,
    cargo:            document.getElementById('per-cargo').value.trim(),
    depto:            document.getElementById('per-depto').value.trim(),
    email,
    tel:              document.getElementById('per-tel').value.trim(),
    espacioResponsable: document.getElementById('per-espacio').value,
    obs:              document.getElementById('per-obs').value.trim(),
    estado:           document.getElementById('per-estado').value,
    fechaCreacion:    isEdit ? (personas.find(p=>p.codigo===editCod)?.fechaCreacion||ts()) : ts()
  };
  let _f7=null; // F7: renombrar una persona en uso pide confirmar la cascada (solo admin)
  if(isEdit){ const _pa=(personas.find(p=>p.codigo===editCod)||{}).nombre; if(_pa && _pa!==nombre){ _f7=await _f7Preparar('personas',editCod,_pa,nombre); if(!_f7.seguir) return; if(_f7.cascada) obj.cascada=true; } }
  const btn = document.querySelector('#mod-persona .btn-p');
  btn.disabled=true; btn.textContent='Guardando...';
  try{
    await _guardarConfirmado('personas', isEdit?'update':'insert', obj);
    _g6Borrar('persona'); // R4b (G6)
    if(obj.cascada){ delete obj.cascada; await _f7Recargar(_f7.deps,'personas'); audit('EDITAR','Personas',editCod,`Renombrada (cascada del servidor): ${_f7Resumen(_f7.deps)}`); }
    if(isEdit){
      const idx = personas.findIndex(p=>p.codigo===editCod);
      if(idx>=0) personas[idx]={...obj};
      // Actualizar email en activos vinculados — memoria Y Sheets
    const activosAfectados = activos.filter(a=>a.asignado===nombre && a.estado!=='eliminado');
    activosAfectados.forEach(a=>{ a.asignadoEmail=email; a.asignadoCargo=obj.cargo; });
    if(activosAfectados.length > 0){
      await _r3UpdateLote(activosAfectados.map(a=>['activos',a,['asignadoEmail','asignadoCargo']]));
    }
    } else {
      const raw = await apiGet('personas');
      personas = Array.isArray(raw) ? raw.map(r=>({...r})) : personas;
    }
    // Si tiene espacio responsable, actualizar el espacio
    if(obj.espacioResponsable){
      const esp = espacios.find(e=>e.nombre===obj.espacioResponsable);
      if(esp){ esp.responsableNombre=nombre; esp.responsableEmail=email; }
    }
    if(isEdit){
      audit('EDITAR','Personas',obj.codigo,`Editada por ${session.nombre}: ${nombre}`);
    } else {
      audit('CREAR','Personas',obj.codigo||'NUEVA',`Registrada por ${session.nombre}: ${nombre}`);
    }
    closeModals();
    renderPersonas();
    buildDataLists();
    showToast(isEdit?'✅ Persona actualizada':'✅ Persona registrada','success');
  }catch(e){ showToast('Error: '+e.message,''); }
  finally{ btn.disabled=false; btn.textContent='Guardar persona'; }
}

// ── ELIMINAR PERSONA ──────────────────────────────────────────────
async function eliminarPersona(codigo){
  const p = personas.find(x=>x.codigo===codigo);
  if(!p) return;
  if(await _f7EnUso('personas',codigo,p.nombre||codigo)) return;
  await _g7Eliminar({reg:p,hoja:'personas',titulo:'Eliminar persona',
    texto:'«'+(p.nombre||p.codigo)+'». Los equipos que tenga asignados quedarán sin asignado. Podrás deshacerlo durante 10 segundos.',
    render:()=>renderPersonas(),
    alOk:()=>{ audit('ELIMINAR','Personas',codigo,`Eliminada: ${p.nombre}`); showToast('Persona eliminada','success'); }});
}

// ── VER DETALLE PERSONA ───────────────────────────────────────────
function verPersona(codigo){
  const p = personas.find(x=>x.codigo===codigo);
  if(!p) return;
  const equiposDirect = activos.filter(a=>a.asignado===p.nombre && a.estado!=='eliminado');
  const equiposEsp = p.espacioResponsable
    ? activos.filter(a=>a.ubicacion===p.espacioResponsable && a.estado!=='eliminado')
    : [];
  const msg = p.nombre + '\n\n'
    + 'Cargo: '+(p.cargo||'—')+'\n'
    + 'Depto: '+(p.depto||'—')+'\n'
    + 'Email: '+(p.email||'Sin correo')+'\n'
    + 'Equipos asignados: '+equiposDirect.length+'\n'
    + 'Responsable de: '+(p.espacioResponsable||'Ningún espacio')+'\n'
    + 'Equipos en ese espacio: '+equiposEsp.length;
  alert(msg);
}

// ═══════════════════════════════════════════════════════════════════
// MÓDULO ESPACIOS
// ═══════════════════════════════════════════════════════════════════

function renderEspacios(){
  const tb  = document.getElementById('tb-espacios');
  const kpi = document.getElementById('esp-kpis');
  const per = PERMS[session.rol]||{};
  if(!tb) return;

  const q     = (document.getElementById('fil-esp-q')?.value||'').toLowerCase();
  const fDepto= (document.getElementById('fil-esp-depto')?.value||'');
  let list = espacios.filter(e=>e.estado!=='eliminado');
  if(fDepto) list = list.filter(e=>e.depto===fDepto);
  if(q) list = list.filter(e=>
    (e.nombre||'').toLowerCase().includes(q) ||
    (e.responsableNombre||'').toLowerCase().includes(q) ||
    (e.tipo||'').toLowerCase().includes(q) ||
    (e.depto||'').toLowerCase().includes(q)
  );

  // KPIs
  const total = espacios.filter(e=>e.estado!=='eliminado');
  const conResp = total.filter(e=>e.responsableNombre).length;
  const sinResp = total.length - conResp;
  const totalEquipos = total.reduce((s,e)=>
    s + activos.filter(a=>a.ubicacion===e.nombre && a.estado!=='eliminado').length, 0);
  if(kpi) kpi.innerHTML = `
    <div class="rep-kpi-card"><div class="rep-kpi-v">${total.length}</div><div class="rep-kpi-l">Total espacios</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#1D9E75">${_escHtml(conResp)}</div><div class="rep-kpi-l">Con responsable</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:${sinResp>0?'#D85A30':'#1D9E75'}">${_escHtml(sinResp)}</div><div class="rep-kpi-l">${sinResp>0?'Sin responsable ⚠':'Todos cubiertos ✅'}</div></div>
    <div class="rep-kpi-card"><div class="rep-kpi-v">${_escHtml(totalEquipos)}</div><div class="rep-kpi-l">Equipos en espacios</div></div>
  `;

  if(!list.length){
    tb.innerHTML=`<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text3);font-size:12px">
      Sin espacios registrados. Usa "+ Nuevo espacio" para crear aulas y laboratorios.</td></tr>`;
    return;
  }

  tb.innerHTML = list.map(e=>{
    const equipos = activos.filter(a=>a.ubicacion===e.nombre && a.estado!=='eliminado');
    return `<tr>
      <td class="code-cell">${_escHtml(e.codigo||'—')}</td>
      <td><div style="font-weight:600;font-size:12px">${_escHtml(e.nombre||'')}</div></td>
      <td style="font-size:11px"><span class="badge s-activo" style="font-size:10px">${_escHtml(e.depto||'—')}</span></td>
      <td style="font-size:11px">${_escHtml(e.tipo||'—')}</td>
      <td style="font-size:11px">${e.responsableNombre
        ? `<span style="font-weight:600">${_escHtml(e.responsableNombre)}</span>`
        : '<span style="color:var(--red);font-size:10px">⚠ Sin responsable</span>'}</td>
      <td style="font-size:11px">${e.responsableEmail
        ? `<a href="mailto:${_escHtml(e.responsableEmail)}" style="color:var(--navy)">${_escHtml(e.responsableEmail)}</a>`
        : '—'}</td>
      <td style="text-align:center">
        <span style="font-weight:700;color:var(--navy)">${equipos.length}</span>
        ${e.capacidad?`<div style="font-size:9px;color:var(--text3)">Capacidad: ${_escHtml(e.capacidad)}</div>`:''}
      </td>
      <td style="font-size:11px">${_escHtml(e.ubicacion||'—')}</td>
      <td data-act="stop">
        ${per.edit?`<button class="act-btn" data-act="openEspacio" data-arg="${_escHtml(e.codigo)}">✎</button>`:''}
        ${per.delete?`<button class="act-btn" data-act="eliminarEspacio" data-arg="${_escHtml(e.codigo)}" style="color:var(--red)">×</button>`:''}
      </td>
    </tr>`;
  }).join('');
}

// ── ABRIR MODAL ESPACIO ───────────────────────────────────────────
function openEspacio(codigo){
  buildDataLists();
  const isEdit = !!codigo;
  if(isEdit) _r3Abrir('espacios',codigo);
  document.getElementById('mod-espacio-title').textContent = isEdit ? 'Editar espacio' : 'Nuevo espacio';
  const e = isEdit ? espacios.find(x=>x.codigo===codigo) : {};
  document.getElementById('esp-nombre').value    = e.nombre||'';
  document.getElementById('esp-tipo').value      = e.tipo||'Laboratorio';
  document.getElementById('esp-ubicacion').value = e.ubicacion||'';
  document.getElementById('esp-capacidad').value = e.capacidad||'';
  document.getElementById('esp-obs').value       = e.obs||'';
  document.getElementById('esp-estado').value    = e.estado||'activo';
  // Poblar select de departamentos
  const selDep = document.getElementById('esp-depto');
  selDep.innerHTML = '<option value="">— Seleccionar departamento —</option>' +
    departamentos.filter(d=>d.estado!=='eliminado').map(d=>
      `<option value="${_escHtml(d.nombre)}">${_escHtml(d.nombre)}</option>`
    ).join('');
  selDep.value = e.depto||'';
  // Poblar select de responsables (personas activas)
  const selResp = document.getElementById('esp-responsable');
  selResp.innerHTML = '<option value="">— Sin responsable asignado —</option>' +
    personas.filter(p=>p.estado==='activo').map(p=>
      `<option value="${_escHtml(p.nombre)}" data-email="${_escHtml(p.email||'')}">${_escHtml(p.nombre)}${_escHtml(p.cargo?' — '+p.cargo:'')}</option>`
    ).join('');
  selResp.value = e.responsableNombre||'';
  document.getElementById('mod-espacio')._editCodigo = isEdit ? codigo : null;
  document.getElementById('mod-espacio').classList.add('open');
}

// ── GUARDAR ESPACIO ───────────────────────────────────────────────
async function guardarEspacio(){
  if(!fvTodo('espacio')) return; // R2
  const nombre = document.getElementById('esp-nombre').value.trim();
  if(!nombre){ showToast('El nombre del espacio es obligatorio',''); return; }
  const editCod = document.getElementById('mod-espacio')._editCodigo;
  const isEdit  = !!editCod;
  // Obtener email del responsable desde el select
  const selResp = document.getElementById('esp-responsable');
  const respNombre = selResp.value;
  const respOpt = selResp.options[selResp.selectedIndex];
  const respEmail = respOpt?.dataset?.email || '';
  const obj = {
    codigo:             isEdit ? editCod : '',
    nombre,
    tipo:               document.getElementById('esp-tipo').value,
    depto:              document.getElementById('esp-depto').value,
    ubicacion:          document.getElementById('esp-ubicacion').value.trim(),
    responsableNombre:  respNombre,
    responsableEmail:   respEmail,
    capacidad:          parseInt(document.getElementById('esp-capacidad').value)||0,
    obs:                document.getElementById('esp-obs').value.trim(),
    estado:             document.getElementById('esp-estado').value,
    fechaCreacion:      isEdit ? (espacios.find(e=>e.codigo===editCod)?.fechaCreacion||ts()) : ts()
  };
  let _f7=null; // F7: renombrar un espacio en uso pide confirmar la cascada (solo admin)
  if(isEdit){ const _ea=(espacios.find(e=>e.codigo===editCod)||{}).nombre; if(_ea && _ea!==nombre){ _f7=await _f7Preparar('espacios',editCod,_ea,nombre); if(!_f7.seguir) return; if(_f7.cascada) obj.cascada=true; } }
  const btn = document.querySelector('#mod-espacio .btn-p');
  btn.disabled=true; btn.textContent='Guardando...';
  try{
    const _antesEsp = new Set(espacios.map(e=>e.codigo));
    await _guardarConfirmado('espacios', isEdit?'update':'insert', obj);
    _g6Borrar('espacio'); // R4b (G6)
    if(obj.cascada){ delete obj.cascada; await _f7Recargar(_f7.deps,'espacios'); audit('EDITAR','Espacios',editCod,`Renombrado (cascada del servidor): ${_f7Resumen(_f7.deps)}`); }
    if(isEdit){
      const idx = espacios.findIndex(e=>e.codigo===editCod);
      const nombreAnterior = (idx>=0 && espacios[idx].nombre && espacios[idx].nombre!==nombre) ? espacios[idx].nombre : null;
      if(idx>=0) espacios[idx]={...obj};
      // Equipos y mobiliario que ya apuntan a este espacio. Antes se buscaba por el
      // nombre NUEVO: tras renombrar no encontraba ninguno y quedaban huérfanos.
      const refNombre = nombreAnterior || nombre;
      const activosEspacio = activos.filter(a=>a.ubicacion===refNombre && a.estado!=='eliminado');
      activosEspacio.forEach(a=>{ a.responsableEspacioEmail = respEmail; if(nombreAnterior) a.ubicacion = nombre; });
      const _ps = [...activosEspacio.map(a=>['activos',a,['responsableEspacioEmail','ubicacion']])];
      let _movidos = activosEspacio.length;
      if(nombreAnterior){
        mobiliario.filter(m=>m.ubicacion===nombreAnterior && m.estado!=='eliminado').forEach(m=>{ m.ubicacion=nombre; _ps.push(['mobiliario',m,['ubicacion']]); _movidos++; });
        if(Array.isArray(personas)) personas.filter(p=>p.espacioResponsable===nombreAnterior).forEach(p=>{ p.espacioResponsable=nombre; _ps.push(['personas',p,['espacioResponsable']]); _movidos++; });
        audit('EDITAR','Espacios',editCod,`Renombrado: "${nombreAnterior}" → "${nombre}". Cascada: ${_movidos} registro(s) actualizados`);
      }
      if(_ps.length) await _r3UpdateLote(_ps);
    } else {
      const raw = await apiGet('espacios');
      espacios = Array.isArray(raw) ? raw.map(r=>({...r})) : espacios;
    }
    // Actualizar la persona como responsable del espacio
    if(respNombre){
      const per = personas.find(p=>p.nombre===respNombre);
      if(per) per.espacioResponsable = nombre;
    }
    audit(isEdit?'EDITAR':'CREAR','Espacios',isEdit?obj.codigo:(_codigoNuevo(_antesEsp,espacios,nombre)||'NUEVO'),isEdit?`Espacio editado: ${nombre}`:`Espacio registrado: ${nombre}`);
    closeModals();
    renderEspacios();
    buildDataLists();
    showToast(isEdit?'✅ Espacio actualizado':'✅ Espacio registrado','success');
  }catch(e){ showToast('Error: '+e.message,''); }
  finally{ btn.disabled=false; btn.textContent='Guardar espacio'; }
}

// ── ELIMINAR ESPACIO ──────────────────────────────────────────────
async function eliminarEspacio(codigo){
  const e0 = espacios.find(x=>x.codigo===codigo);
  if(!e0) return;
  const equiposEnEspacio = activos.filter(a=>a.ubicacion===e0.nombre && a.estado!=='eliminado').length
                         + mobiliario.filter(m=>m.ubicacion===e0.nombre && m.estado!=='eliminado').length;
  const persResponsable  = Array.isArray(personas) ? personas.filter(p=>p.espacioResponsable===e0.nombre && p.estado!=='inactivo').length : 0;
  if(await _f7EnUso('espacios',codigo,e0.nombre||codigo)) return;
  const msg = [];
  if(equiposEnEspacio > 0) msg.push(`${equiposEnEspacio} equipo(s) o mueble(s) tienen este espacio como ubicación`);
  if(persResponsable  > 0) msg.push(`${persResponsable} persona(s) son responsables de este espacio`);
  const aviso = msg.length ? ('Atención: '+msg.join('; ')+'. Esos registros conservarán el nombre del espacio como texto, pero el espacio dejará de aparecer en las listas. ') : '';
  await _g7Eliminar({reg:e0,hoja:'espacios',titulo:'Eliminar espacio',
    texto:'«'+(e0.nombre||e0.codigo)+'». '+aviso+'Podrás deshacerlo durante 10 segundos.',
    render:()=>renderEspacios(),
    alOk:()=>{ audit('ELIMINAR','Espacios',codigo,`Eliminado: ${e0.nombre}`); showToast('Espacio eliminado','success'); }});
}


// ════════════════════════════════════════════════════════════════════
// MÓDULO DEPARTAMENTOS
// ════════════════════════════════════════════════════════════════════
function renderDepartamentos(){
  const tb  = document.getElementById('tb-departamentos');
  const per = PERMS[session.rol]||{};
  if(!tb) return;
  const list = departamentos.filter(d=>d.estado!=='eliminado');
  if(!list.length){
    tb.innerHTML=`<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text3);font-size:12px">
      Sin departamentos. Usa "+ Nuevo departamento" para crear el catálogo.</td></tr>`;
    return;
  }
  tb.innerHTML = list.map(d=>{
    const activos_d  = activos.filter(a=>a.depto===d.nombre && a.estado!=='eliminado').length;
    const personas_d = Array.isArray(personas) ? personas.filter(p=>p.depto===d.nombre && p.estado!=='inactivo').length : 0;
    const espacios_d = Array.isArray(espacios) ? espacios.filter(e=>e.depto===d.nombre && e.estado!=='eliminado').length : 0;
    return `<tr>
      <td class="code-cell">${_escHtml(d.codigo||'—')}</td>
      <td><strong>${_escHtml(d.nombre||'')}</strong></td>
      <td style="font-size:11px;color:var(--text3)">${_escHtml(d.desc||'—')}</td>
      <td style="font-size:11px">${_escHtml(d.responsable||'—')}</td>
      <td><span class="badge s-${_escHtml(d.estado||'activo')}">${_escHtml(d.estado||'activo')}</span>
        <div style="font-size:10px;color:var(--text3);margin-top:2px">${_escHtml(activos_d)} activos · ${_escHtml(espacios_d)} espacios · ${_escHtml(personas_d)} personas</div></td>
      <td data-act="stop">
        ${per.edit?`<button class="act-btn" data-act="openDepartamento" data-arg="${_escHtml(d.codigo)}">✎</button>`:''}
        ${per.delete?`<button class="act-btn" data-act="eliminarDepartamento" data-arg="${_escHtml(d.codigo)}" style="color:var(--red)">×</button>`:''}
      </td>
    </tr>`;
  }).join('');
}

function openDepartamento(codigo){
  buildDataLists();
  const isEdit = !!codigo;
  if(isEdit) _r3Abrir('departamentos',codigo);
  document.getElementById('mod-dep-title').textContent = isEdit ? 'Editar departamento' : 'Nuevo departamento';
  const d = isEdit ? departamentos.find(x=>x.codigo===codigo) : {};
  document.getElementById('dep-nombre').value = d.nombre||'';
  document.getElementById('dep-desc').value   = d.desc||'';
  document.getElementById('dep-estado').value = d.estado||'activo';
  setTimeout(()=>{
    const selR = document.getElementById('dep-responsable');
    if(selR) selR.value = d.responsable||'';
  }, 60);
  document.getElementById('mod-departamento')._editCodigo = isEdit ? codigo : null;
  document.getElementById('mod-departamento').classList.add('open');
}

async function guardarDepartamento(){
  if(!fvTodo('depto')) return; // R2
  const nombre = document.getElementById('dep-nombre').value.trim();
  if(!nombre){ showToast('El nombre es obligatorio',''); return; }
  const editCod = document.getElementById('mod-departamento')._editCodigo;
  const isEdit  = !!editCod;
  const depExiste = departamentos.find(d=>d.nombre.toLowerCase()===nombre.toLowerCase() && d.codigo!==editCod);
  if(depExiste){ showToast('Ya existe un departamento con ese nombre',''); return; }

  // Detectar renombrado para propagar en cascada
  let nombreAnterior = null;
  if(isEdit){
    const depActual = departamentos.find(d=>d.codigo===editCod);
    if(depActual && depActual.nombre !== nombre){
      nombreAnterior = depActual.nombre;
    }
  }
  const obj = {
    codigo:      isEdit ? editCod : '',
    nombre,
    desc:        document.getElementById('dep-desc').value.trim(),
    responsable: document.getElementById('dep-responsable').value,
    estado:      document.getElementById('dep-estado').value,
    fechaCreacion: isEdit ? (departamentos.find(d=>d.codigo===editCod)?.fechaCreacion||ts()) : ts()
  };
  let _f7=null; // F7: renombrar un departamento en uso pide confirmar la cascada (solo admin)
  if(nombreAnterior){ _f7=await _f7Preparar('departamentos',editCod,nombreAnterior,nombre); if(!_f7.seguir) return; if(_f7.cascada) obj.cascada=true; }
  const btn = document.querySelector('#mod-departamento .btn-p');
  btn.disabled=true; btn.textContent='Guardando...';
  try{
    const _antesDep = new Set(departamentos.map(d=>d.codigo));
    await _guardarConfirmado('departamentos', isEdit?'update':'insert', obj);
    _g6Borrar('depto'); // R4b (G6)
    if(isEdit){
      delete obj.cascada;
      const idx = departamentos.findIndex(d=>d.codigo===editCod);
      if(idx>=0) departamentos[idx]={...obj};
    } else {
      const raw = await apiGet('departamentos');
      departamentos = Array.isArray(raw) ? raw.map(r=>({...r})) : departamentos;
    }
    if(isEdit){
      audit('EDITAR','Departamentos',obj.codigo,nombreAnterior ? `Renombrado por ${session.nombre}: "${nombreAnterior}" → "${nombre}"` : `Editado por ${session.nombre}: ${nombre}`);
    } else {
      audit('CREAR','Departamentos',_codigoNuevo(_antesDep,departamentos,nombre)||'NUEVO',`Creado por ${session.nombre}: ${nombre}`);
    }
    // F7: la cascada la hace el servidor (v15) bajo candado; aquí solo se vuelven a leer las hojas tocadas
    if(obj.cascada){
      await _f7Recargar(_f7.deps,'departamentos');
      showToast('✅ Departamento renombrado. Se actualizaron '+_f7Resumen(_f7.deps)+'.','success');
      audit('EDITAR','Departamentos',obj.codigo,`Cascada (servidor): ${_f7Resumen(_f7.deps)} de "${nombreAnterior}" a "${nombre}"`);
    } else {
      showToast(isEdit?'✅ Departamento actualizado':'✅ Departamento creado','success');
    }
    closeModals();
    renderDepartamentos();
    buildDataLists();
  }catch(e){ showToast('Error: '+e.message,''); }
  finally{ btn.disabled=false; btn.textContent='Guardar departamento'; }
}

async function eliminarDepartamento(codigo){
  const d = departamentos.find(x=>x.codigo===codigo);
  if(!d) return;
  const usos = [];
  const _nA = activos.filter(a=>a.depto===d.nombre).length;
  const _nP = Array.isArray(personas)?personas.filter(p=>p.depto===d.nombre).length:0;
  const _nM = mobiliario.filter(m=>m.depto===d.nombre && m.estado!=='eliminado').length;
  const _nE = espacios.filter(e=>e.depto===d.nombre && e.estado!=='eliminado').length;
  const _nU = usuarios.filter(u=>u.depto===d.nombre && u.estado!=='inactivo' && u.estado!=='eliminado').length;
  if(_nA) usos.push(_nA+' activo(s)'); if(_nP) usos.push(_nP+' persona(s)'); if(_nM) usos.push(_nM+' de mobiliario');
  if(_nE) usos.push(_nE+' espacio(s)'); if(_nU) usos.push(_nU+' usuario(s)');
  if(usos.length){
    showToast(`No se puede eliminar: lo usan ${usos.join(', ')}`,'');
    return;
  }
  if(await _f7EnUso('departamentos',codigo,d.nombre||codigo)) return;
  await _g7Eliminar({reg:d,hoja:'departamentos',titulo:'Eliminar departamento',
    texto:'«'+(d.nombre||d.codigo)+'». Podrás deshacerlo durante 10 segundos.',
    render:()=>{ renderDepartamentos(); buildDataLists(); },
    alOk:()=>{ audit('ELIMINAR','Departamentos',codigo,`Eliminado: ${d.nombre}`); showToast('Departamento eliminado','success'); }});
}

// ════════════════════════════════════════════════════════════════════
// NUEVOS REPORTES
// ════════════════════════════════════════════════════════════════════

// ── REPORTE: INVENTARIO DE MOBILIARIO ────────────────────────────
function repMobiliarioInventario(el, tsStr){
  // Leer filtros activos
  const filCondicion = document.getElementById('fil-mob-rep-condicion')?.value||'';
  const filTipo      = document.getElementById('fil-mob-rep-tipo')?.value||'';
  const filDepto     = document.getElementById('fil-mob-rep-depto')?.value||'';
  const filUbic      = document.getElementById('fil-mob-rep-ubic')?.value||'';

  let list = mobiliario.filter(m=>m.estado!=='eliminado');
  if(filCondicion) list = list.filter(m=>m.condicion===filCondicion);
  if(filTipo)      list = list.filter(m=>m.tipo===filTipo);
  if(filDepto)     list = list.filter(m=>m.depto===filDepto);
  if(filUbic)      list = list.filter(m=>m.ubicacion===filUbic);

  repDatosActuales = list;

  // KPIs del subconjunto filtrado
  const valTotal     = list.reduce((s,m)=>(s+(m.valor||0)*(_cantMob(m.cantidad))),0);
  const buenos       = _mobUnidades(list,'bueno');
  const regulares    = _mobUnidades(list,'regular');
  const deteriorados = _mobUnidades(list,'deteriorado');
  const baja         = _mobUnidades(list,'baja');
  const cantTotal    = list.reduce((s,m)=>s+(_cantMob(m.cantidad)),0);

  // Etiqueta de filtros activos
  const filtrosActivos = [
    filCondicion ? `Condición: ${filCondicion}` : '',
    filTipo      ? `Tipo: ${filTipo}` : '',
    filDepto     ? `Depto: ${filDepto}` : '',
    filUbic      ? `Ubicación: ${filUbic}` : '',
  ].filter(Boolean).join(' · ');

  el.innerHTML = `
    <div class="rep-header">
      <div>
        <div class="rep-title">Inventario de Mobiliario${filCondicion||filTipo||filDepto||filUbic?' — Filtrado':''}</div>
        <div class="rep-meta">Generado: ${_escHtml(tsStr)} · ${list.length} elemento(s) · ${_escHtml(cantTotal)} unidad(es) en total${_escHtml(filtrosActivos?' · Filtros: '+filtrosActivos:'')}</div>
      </div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v">${list.length}</div><div class="rep-kpi-l">Elementos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${_escHtml(cantTotal)}</div><div class="rep-kpi-l">Unidades totales</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#1D9E75">${_escHtml(buenos)}</div><div class="rep-kpi-l">Bueno</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#BA7517">${_escHtml(regulares)}</div><div class="rep-kpi-l">Regular</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#D85A30">${_escHtml(deteriorados)}</div><div class="rep-kpi-l">Deteriorado</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#888">${_escHtml(baja)}</div><div class="rep-kpi-l">Dado de baja</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">$${_escHtml(valTotal.toLocaleString())}</div><div class="rep-kpi-l">Valor total</div></div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v">${list.length}</div><div class="rep-kpi-l">Total elementos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#1D9E75">${_escHtml(buenos)}</div><div class="rep-kpi-l">En buen estado</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v" style="color:#D85A30">${_escHtml(deteriorados)}</div><div class="rep-kpi-l">Deteriorados</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">$${_escHtml(valTotal.toLocaleString())}</div><div class="rep-kpi-l">Valor total</div></div>
    </div>
    <div class="rep-section">
      <div class="rep-sec-title">Detalle de mobiliario</div>
      <div class="tbl-wrap"><table>
        <thead><tr>
          <th>Código</th><th>Descripción</th><th>Tipo</th><th>Cantidad</th>
          <th>Condición</th><th>Ubicación</th><th>Departamento</th>
          <th>Valor unit.</th><th>Valor total</th>
        </tr></thead>
        <tbody>${list.map(m=>`<tr>
          <td class="code-cell">${_escHtml(m.codigo||'—')}</td>
          <td style="font-weight:600">${_escHtml(m.nombre||'')}</td>
          <td>${_escHtml(m.tipo||'—')}</td>
          <td style="text-align:center;font-weight:700">${_escHtml(_cantMob(m.cantidad))}</td>
          <td><span class="badge" style="background:${m.condicion==='bueno'?'#1D9E7522':m.condicion==='deteriorado'?'#D85A3022':'#BA751722'};color:${m.condicion==='bueno'?'#1D9E75':m.condicion==='deteriorado'?'#D85A30':'#BA7517'}">${_escHtml(m.condicion||'—')}</span></td>
          <td style="font-size:11px">${_escHtml(m.ubicacion||'—')}</td>
          <td style="font-size:11px">${_escHtml(m.depto||'—')}</td>
          <td style="font-size:11px">$${_escHtml((m.valor||0).toLocaleString())}</td>
          <td style="font-weight:700;color:#3B6D11">$${_escHtml(((m.valor||0)*(_cantMob(m.cantidad))).toLocaleString())}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
}

// ── REPORTE: ACTIVOS POR ESPACIO ─────────────────────────────────
function repActivosPorEspacio(el, tsStr){
  const lista = activos.filter(a=>a.estado!=='eliminado');
  const espMap = {};
  lista.forEach(a=>{
    const k = a.ubicacion||'Sin espacio definido';
    if(!espMap[k]) espMap[k]=[];
    espMap[k].push(a);
  });
  repDatosActuales = lista;
  let html = `
    <div class="rep-header">
      <div><div class="rep-title">Activos por Espacio</div>
      <div class="rep-meta">Generado: ${_escHtml(tsStr)} · ${Object.keys(espMap).length} espacios · ${lista.length} activos</div></div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v">${Object.keys(espMap).length}</div><div class="rep-kpi-l">Espacios con equipos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${lista.length}</div><div class="rep-kpi-l">Total activos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">$${_escHtml(lista.reduce((s,a)=>s+calcDepre(a),0).toLocaleString())}</div><div class="rep-kpi-l">Valor depreciado total</div></div>
    </div>`;
  Object.entries(espMap).sort((a,b)=>a[0].localeCompare(b[0])).forEach(([espNom, items])=>{
    const espObj = Array.isArray(espacios) ? espacios.find(e=>e.nombre===espNom) : null;
    const valEsp = items.reduce((s,a)=>s+calcDepre(a),0);
    html += `<div class="rep-section">
      <div class="rep-sec-title">${_escHtml(espNom)}
        ${_escHtml(espObj?.responsableNombre?` — Responsable: ${espObj.responsableNombre}`:'')}
        <span style="float:right;font-weight:400">${items.length} equipos · $${_escHtml(valEsp.toLocaleString())}</span>
      </div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Asignado a</th><th>Estado</th><th>Valor dep.</th></tr></thead>
        <tbody>${items.map(a=>`<tr>
          <td class="code-cell">${_escHtml(a.codigo)}</td>
          <td style="font-weight:600">${_escHtml(a.nombre||'')}</td>
          <td>${_escHtml(a.tipo||'—')}</td>
          <td style="font-size:11px">${_escHtml(a.asignado||'—')}</td>
          <td><span class="badge s-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span></td>
          <td style="font-weight:700;color:#3B6D11">$${_escHtml(calcDepre(a).toLocaleString())}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
  });
  el.innerHTML = html;
}

// ── REPORTE: ACTIVOS POR PERSONA ─────────────────────────────────
function repActivosPorPersona(el, tsStr){
  const lista = activos.filter(a=>a.estado!=='eliminado' && a.asignado && a.asignado!=='—');
  const perMap = {};
  lista.forEach(a=>{
    const k = a.asignado;
    if(!perMap[k]) perMap[k]=[];
    perMap[k].push(a);
  });
  repDatosActuales = lista;
  let html = `
    <div class="rep-header">
      <div><div class="rep-title">Activos por Persona</div>
      <div class="rep-meta">Generado: ${_escHtml(tsStr)} · ${Object.keys(perMap).length} personas con equipos asignados</div></div>
    </div>
    <div class="rep-kpi">
      <div class="rep-kpi-card"><div class="rep-kpi-v">${Object.keys(perMap).length}</div><div class="rep-kpi-l">Personas con equipos</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${lista.length}</div><div class="rep-kpi-l">Activos asignados</div></div>
      <div class="rep-kpi-card"><div class="rep-kpi-v">${activos.filter(a=>a.estado!=='eliminado'&&(!a.asignado||a.asignado==='—')).length}</div><div class="rep-kpi-l">Sin asignar</div></div>
    </div>`;
  Object.entries(perMap).sort((a,b)=>a[0].localeCompare(b[0])).forEach(([perNom, items])=>{
    const perObj = Array.isArray(personas) ? personas.find(p=>p.nombre===perNom) : null;
    html += `<div class="rep-section">
      <div class="rep-sec-title">${_escHtml(perNom)}
        ${_escHtml(perObj?.cargo?' — '+perObj.cargo:'')}
        ${_escHtml(perObj?.email?` · 📧 ${perObj.email}`:'')}
        <span style="float:right;font-weight:400">${items.length} equipo(s)</span>
      </div>
      <div class="tbl-wrap"><table>
        <thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Ubicación</th><th>Estado</th><th>Garantía</th></tr></thead>
        <tbody>${items.map(a=>`<tr>
          <td class="code-cell">${_escHtml(a.codigo)}</td>
          <td style="font-weight:600">${_escHtml(a.nombre||'')}</td>
          <td>${_escHtml(a.tipo||'—')}</td>
          <td style="font-size:11px">${_escHtml(a.ubicacion||'—')}</td>
          <td><span class="badge s-${_escHtml(a.estado)}">${_escHtml(a.estado)}</span></td>
          <td style="font-size:11px;color:${_escHtml(garantiaColor(a.garantia))}">${_escHtml(fmtFecha(a.garantia))}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
  });
  el.innerHTML = html;
}


// ── BACKUP MANUAL ──────────────────────────────────────────────
async function ejecutarBackupManual(){
  const btn = document.getElementById('btn-backup');
  const status = document.getElementById('backup-status');
  if(btn){ btn.disabled=true; btn.textContent='💾 Generando backup...'; }
  if(status) status.textContent = 'Conectando con Google Drive...';
  try{
    const r = await apiPostAsync('sistema','backup',{},120000);
    if(r && r.ok===true){
      if(status) status.textContent = '✅ Backup completado — revisa la carpeta SAGAE_Backups en Google Drive';
      audit('CREAR','Backup','MANUAL','Backup manual ejecutado por '+session.nombre);
      showToast('✅ Backup guardado en Google Drive','success');
    }else{
      const m = _msgErrSistema(r);
      if(status) status.textContent = '❌ '+m;
      showToast('⚠ No se pudo generar el backup: '+m,'error');
    }
  }catch(e){
    if(status) status.textContent = '❌ Error: '+e.message;
    showToast('Error al generar backup: '+e.message,'error');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent='💾 Backup manual ahora'; }
  }
}

// Mensaje de error legible para las acciones de sistema (respaldo, alertas)
function _msgErrSistema(r){
  const er = r && r.error;
  if(er==='FORBIDDEN') return 'Solo un administrador puede hacer esto.';
  if(er==='SESSION_INVALID') return 'Tu sesión expiró. Vuelve a iniciar sesión.';
  return _textoErr(r,'Sin respuesta del servidor. Intenta de nuevo.');
}

async function instalarTriggerBackup(){
  const btn = document.getElementById('btn-trigger');
  const status = document.getElementById('backup-status');
  if(btn){ btn.disabled=true; btn.textContent='⏰ Instalando...'; }
  try{
    const r = await apiPostAsync('sistema','install_backup_trigger',{},60000);
    if(r && r.ok===true){
      if(status) status.textContent = '✅ Backup automático activado — se ejecutará diariamente a las 2am';
      showToast('✅ Backup automático activado','success');
    }else{
      const m = _msgErrSistema(r);
      if(status) status.textContent = '❌ '+m;
      showToast('⚠ No se pudo activar el backup automático: '+m,'error');
    }
  }catch(e){
    showToast('Error: '+e.message,'error');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent='⏰ Activar backup automático diario'; }
  }
}

// ── ALERTAS DE GARANTÍAS/LICENCIAS Y DEADLINES ──────────────────
async function ejecutarAlertasManualUI(){
  const btn = document.getElementById('btn-alertas-ahora');
  const status = document.getElementById('alertas-status');
  if(btn){ btn.disabled=true; btn.textContent='Enviando...'; }
  if(status) status.textContent = 'Revisando garantías, licencias y deadlines...';
  try{
    const r = await apiPostAsync('sistema','run_alertas_ahora',{},120000);
    if(r && r.ok===true){
      if(status) status.textContent = '✅ Revisión ejecutada — se enviaron los correos que correspondían hoy';
      showToast('✅ Alertas revisadas y enviadas','success');
    }else{
      const m = _msgErrSistema(r);
      if(status) status.textContent = '❌ '+m;
      showToast('⚠ No se pudieron enviar las alertas: '+m,'error');
    }
  }catch(e){
    if(status) status.textContent = '❌ Error: '+e.message;
    showToast('Error al enviar alertas: '+e.message,'error');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent='Enviar alertas ahora (prueba)'; }
  }
}

async function instalarTriggerAlertasUI(){
  const btn = document.getElementById('btn-alertas-trigger');
  const status = document.getElementById('alertas-status');
  if(btn){ btn.disabled=true; btn.textContent='⏰ Instalando...'; }
  try{
    const r = await apiPostAsync('sistema','install_alertas_trigger',{},60000);
    if(r && r.ok===true){
      if(status) status.textContent = '✅ Alertas automáticas activadas — se revisarán diariamente a las 8:00am (Panamá)';
      showToast('✅ Alertas automáticas de vencimiento activadas','success');
    }else{
      const m = _msgErrSistema(r);
      if(status) status.textContent = '❌ '+m;
      showToast('⚠ No se pudieron activar las alertas automáticas: '+m,'error');
    }
  }catch(e){
    showToast('Error: '+e.message,'error');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent='⏰ Activar alertas automáticas diarias'; }
  }
}

// ── Cola de notificaciones (correos asíncronos) ──────────────────────
async function instalarTriggerNotifUI(){
  const btn = document.getElementById('btn-notif-trigger');
  const status = document.getElementById('notif-queue-status');
  if(btn){ btn.disabled=true; btn.textContent='📬 Instalando...'; }
  try{
    const res = await apiPostAsync('sistema','install_notif_trigger',{},35000);
    if(res && res.ok){
      if(status) status.textContent = '✅ Trigger instalado — los correos se envían cada 1 minuto';
      showToast('✅ Cola de notificaciones activada','success');
    }else{
      showToast('⚠ '+_textoErr(res,'No se pudo instalar'),'error');
    }
  }catch(e){
    showToast('Error: '+e.message,'error');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent='📬 Activar cola de notificaciones'; }
  }
}

async function verificarColaNotifUI(){
  const btn = document.getElementById('btn-notif-check');
  const status = document.getElementById('notif-queue-status');
  if(btn){ btn.disabled=true; btn.textContent='🔍 Consultando...'; }
  try{
    const res = await apiPostAsync('sistema','estado_cola_notif',{},35000);
    if(res && res.ok!==undefined){
      const ico = res.triggerInstalado ? '✅' : '⚠️';
      const trig = res.triggerInstalado ? 'Trigger activo' : 'Trigger NO instalado';
      const pend = res.pendientes || 0;
      const modo = res.asincrono ? 'asíncrono' : 'síncrono';
      if(status) status.textContent = ico+' '+trig+' | '+pend+' correo(s) pendiente(s) | Modo: '+modo;
      showToast(trig+' — '+pend+' pendiente(s)','success');
    }else{
      showToast('⚠ No se pudo consultar','error');
    }
  }catch(e){
    showToast('Error: '+e.message,'error');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent='🔍 Verificar estado de la cola'; }
  }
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
// Delegación de eventos (sin manejadores en línea, para poder quitar 'unsafe-inline' del CSP de script-src).
// data-act = clic, data-change = cambio, data-input = escritura, data-blur = al salir del campo, data-keydown = tecla,
// data-error = imagen que no carga; data-arg / data-arg2 = argumentos (texto ya escapado con _escHtml).
// Solo se ejecutan las acciones de estas tablas (lista blanca): un nombre que no esté aquí no hace nada.
// Se recorre desde el elemento tocado hacia arriba como lo hacía el navegador con los onclick: si una acción
// llama a stopPropagation(), los ancestros ya no se ejecutan ni los demás oyentes de document (como antes).
// =====================================================
const _ACC_CLICK = {
  _aceptarTerminosWeb: ()=>_aceptarTerminosWeb(),
  _cancelarCargaYVolver: ()=>_cancelarCargaYVolver(),
  _forzarSalir: ()=>_forzarSalir(),
  _guardarCambioForzado: ()=>_guardarCambioForzado(),
  _r3ConflictoCerrar: (el)=>_r3ConflictoCerrar(el.getAttribute('data-arg')),
  _r3ConflictoDescartar: (el)=>_r3ConflictoDescartar(el.getAttribute('data-arg')),
  _r3ConflictoGuardar: (el)=>_r3ConflictoGuardar(el.getAttribute('data-arg')),
  abrirDetalleLicencia: (el)=>abrirDetalleLicencia(el.getAttribute('data-arg')),
  abrirDrivePicker: (el)=>abrirDrivePicker(el.getAttribute('data-arg')),
  abrirEtiqueta: (el)=>abrirEtiqueta(el.getAttribute('data-arg')),
  abrirEtiquetaTipo: (el)=>abrirEtiqueta(el.getAttribute('data-arg'),el.getAttribute('data-arg2')),
  abrirModalEtiquetasGrupo: (el)=>abrirModalEtiquetasGrupo(el.getAttribute('data-arg')),
  abrirModalImportarActivos: ()=>abrirModalImportarActivos(),
  abrirModalImportarDep: ()=>abrirModalImportarDep(),
  abrirModalImportarEsp: ()=>abrirModalImportarEsp(),
  abrirModalImportarMob: ()=>abrirModalImportarMob(),
  abrirModalImportarPer: ()=>abrirModalImportarPer(),
  abrirModalImportarUsuarios: ()=>abrirModalImportarUsuarios(),
  abrirMovimientoMob: (el)=>abrirMovimientoMob(el.getAttribute('data-arg')),
  abrirMovimientoMobEdicion: ()=>abrirMovimientoMob(document.getElementById('mod-mob')._editCodigo),
  activarModoEscaneo: ()=>activarModoEscaneo(),
  adminResetear2FA: ()=>adminResetear2FA(),
  agregarFotoMantenimiento: ()=>agregarFotoMantenimiento(),
  agregarFotoTicketAdmin: ()=>agregarFotoTicketAdmin(),
  asignarLicenciaAEquipo: ()=>asignarLicenciaAEquipo(),
  cambiarMiPass: ()=>cambiarMiPass(),
  cancelar2faPendiente: ()=>{ _2faPendiente=null; _render2FASeccion_(_2faCambio); },
  cerrarEtiqueta: ()=>cerrarEtiqueta(),
  cerrarImportarActivos: ()=>cerrarImportarActivos(),
  cerrarImportarDep: ()=>cerrarImportarDep(),
  cerrarImportarEsp: ()=>cerrarImportarEsp(),
  cerrarImportarMob: ()=>cerrarImportarMob(),
  cerrarImportarPer: ()=>cerrarImportarPer(),
  cerrarImportarUsuarios: ()=>cerrarImportarUsuarios(),
  closeModals: ()=>closeModals(),
  confirmarActivacion2FA: ()=>confirmarActivacion2FA(),
  confirmarDesactivar2FA: ()=>confirmarDesactivar2FA(),
  confirmDelete: ()=>confirmDelete(),
  desactivar2FA: ()=>desactivar2FA(),
  descargarPlantillaActivos: ()=>descargarPlantillaActivos(),
  descargarPlantillaDep: ()=>descargarPlantillaDep(),
  descargarPlantillaEsp: ()=>descargarPlantillaEsp(),
  descargarPlantillaMob: ()=>descargarPlantillaMob(),
  descargarPlantillaPer: ()=>descargarPlantillaPer(),
  dividirLoteMobiliario: (el)=>dividirLoteMobiliario(el.getAttribute('data-arg')),
  doLogin: ()=>doLogin(),
  doLogout: ()=>doLogout(),
  ejecutarAlertasManualUI: ()=>ejecutarAlertasManualUI(),
  ejecutarBackupManual: ()=>ejecutarBackupManual(),
  ejecutarImportarActivos: ()=>ejecutarImportarActivos(),
  ejecutarImportarDep: ()=>ejecutarImportarDep(),
  ejecutarImportarEsp: ()=>ejecutarImportarEsp(),
  ejecutarImportarMob: ()=>ejecutarImportarMob(),
  ejecutarImportarPer: ()=>ejecutarImportarPer(),
  ejecutarImportarUsuarios: ()=>ejecutarImportarUsuarios(),
  eliminarDepartamento: (el)=>eliminarDepartamento(el.getAttribute('data-arg')),
  eliminarEspacio: (el)=>eliminarEspacio(el.getAttribute('data-arg')),
  eliminarLicencia: (el)=>eliminarLicencia(el.getAttribute('data-arg')),
  eliminarMob: (el)=>eliminarMob(el.getAttribute('data-arg')),
  eliminarMobActual: ()=>eliminarMob(mobiliarioActual.codigo),
  eliminarPersona: (el)=>eliminarPersona(el.getAttribute('data-arg')),
  enr2faConfirmar: ()=>enr2faConfirmar(),
  enr2faSalir: ()=>enr2faSalir(),
  exportarMobiliarioCSV: ()=>exportarMobiliarioCSV(),
  exportPDF: ()=>exportPDF(),
  exportReporte: ()=>exportReporte(),
  filterA: (el)=>filterA(el.getAttribute('data-arg'),el),
  filterAud: (el)=>filterAud(el.getAttribute('data-arg'),el),
  filterT: (el)=>filterT(el.getAttribute('data-arg'),el),
  filterTipo: (el)=>filterTipo(el.getAttribute('data-arg'),el),
  go: (el)=>go(el.getAttribute('data-arg'),el),
  goNav: (el)=>go(el.getAttribute('data-arg'),document.getElementById('nav-'+el.getAttribute('data-arg'))),
  guardarDepartamento: ()=>guardarDepartamento(),
  guardarEspacio: ()=>guardarEspacio(),
  guardarLicencia: ()=>guardarLicencia(),
  guardarMobiliario: ()=>guardarMobiliario(),
  guardarPersona: ()=>guardarPersona(),
  imprimirEtiqueta: ()=>imprimirEtiqueta(),
  imprimirExpedienteActivoActual: ()=>imprimirExpedienteActivo(activoActual.codigo),
  imprimirExpedienteTicket: (el)=>imprimirExpedienteTicket(el.getAttribute('data-arg')),
  imprimirExpedienteTicketEdicion: ()=>imprimirExpedienteTicket(document.getElementById('et-id').value),
  imprimirExpedienteTicketStop: (el,ev)=>{ ev.stopPropagation(); imprimirExpedienteTicket(el.getAttribute('data-arg')); },
  imprimirGrupoEtiquetas: ()=>imprimirGrupoEtiquetas(),
  iniciarActivacion2FACambio: ()=>iniciarActivacion2FA(true),
  iniciarActivacion2FA: ()=>iniciarActivacion2FA(),
  instalarTriggerAlertasUI: ()=>instalarTriggerAlertasUI(),
  instalarTriggerBackup: ()=>instalarTriggerBackup(),
  instalarTriggerNotifUI: ()=>instalarTriggerNotifUI(),
  limpiarPerfil2faPass: ()=>{ document.getElementById('perfil-2fa-pass').innerHTML=''; },
  openActivo: (el)=>openActivo(el.getAttribute('data-arg')),
  openActivoActual: ()=>openActivo(activoActual.codigo),
  openDelete: (el)=>openDelete(el.getAttribute('data-arg'),el.getAttribute('data-arg2')),
  openDeleteActivoActual: ()=>openDelete('activo',activoActual.codigo),
  openDepartamento: (el)=>openDepartamento(el.getAttribute('data-arg')),
  openEspacio: (el)=>openEspacio(el.getAttribute('data-arg')),
  openLicencia: (el)=>openLicencia(el.getAttribute('data-arg')),
  openMant: ()=>openMant(),
  openMob: (el)=>openMob(el.getAttribute('data-arg')),
  openMobActual: ()=>openMob(mobiliarioActual.codigo),
  openPersona: (el)=>openPersona(el.getAttribute('data-arg')),
  openTicket: (el)=>openTicket(el.getAttribute('data-arg')),
  openTicketLectura: (el)=>openTicket(el.getAttribute('data-arg'),true),
  openTicketStop: (el,ev)=>{ ev.stopPropagation(); openTicket(el.getAttribute('data-arg')); },
  openUsuario: (el)=>openUsuario(el.getAttribute('data-arg')),
  quitarFotoMantenimiento: (el)=>quitarFotoMantenimiento(parseInt(el.getAttribute('data-arg'),10)),
  quitarFotoTicketAdmin: (el)=>quitarFotoTicketAdmin(parseInt(el.getAttribute('data-arg'),10)),
  quitarInstalacionLicencia: (el)=>quitarInstalacionLicencia(el.getAttribute('data-arg'),parseInt(el.getAttribute('data-arg2'),10)),
  recargarPagina: ()=>location.reload(),
  reintentarGuardadoStop: (el,ev)=>{ ev.stopPropagation(); reintentarGuardado(el.getAttribute('data-arg')); },
  resolverConflictoStop: (el,ev)=>{ ev.stopPropagation(); resolverConflicto(el.getAttribute('data-arg')); },
  saveActivo: ()=>saveActivo(),
  saveMant: ()=>saveMant(),
  saveTicket: ()=>saveTicket(),
  saveUsuario: ()=>saveUsuario(),
  searchGoActivo: (el)=>searchGoActivo(el.getAttribute('data-arg')),
  searchGoAudit: (el)=>searchGoAudit(el.getAttribute('data-arg')),
  searchGoTicket: (el)=>searchGoTicket(el.getAttribute('data-arg')),
  showDetalle: (el)=>showDetalle(el.getAttribute('data-arg')),
  showDetalleMob: (el)=>showDetalleMob(el.getAttribute('data-arg')),
  stop: (el,ev)=>{ ev.stopPropagation(); },
  togglePass: (el)=>togglePass(el.getAttribute('data-arg'),el),
  toggleUsuarioEstado: (el)=>toggleUsuarioEstado(el.getAttribute('data-arg')),
  tomarTicket: (el)=>tomarTicket(el.getAttribute('data-arg')),
  tomarTicketStop: (el,ev)=>{ ev.stopPropagation(); tomarTicket(el.getAttribute('data-arg')); },
  verificarColaNotifUI: ()=>verificarColaNotifUI(),
  verificarLoginTOTP: ()=>verificarLoginTOTP(),
  verPersona: (el)=>verPersona(el.getAttribute('data-arg')),
  volverLoginPassword: ()=>volverLoginPassword()
};
const _ACC_CHANGE = {
  _eaActualizarBloquesMant: ()=>_eaActualizarBloquesMant(),
  _etActualizarBloqueDevolucion__etActualizarReapertura: ()=>{ _etActualizarBloqueDevolucion(); _etActualizarReapertura(); },
  _etActualizarBloquesRecepcion: ()=>_etActualizarBloquesRecepcion(),
  actualizarModoEtiq: ()=>actualizarModoEtiq(),
  actualizarPreviewEtiq: ()=>actualizarPreviewEtiq(),
  cambiarReporte: (el)=>cambiarReporte(el.value),
  generarReporte: ()=>generarReporte(),
  leerArchivoActivos: (el)=>leerArchivoActivos(el),
  leerArchivoDep: (el)=>leerArchivoDep(el),
  leerArchivoEsp: (el)=>leerArchivoEsp(el),
  leerArchivoMob: (el)=>leerArchivoMob(el),
  leerArchivoPer: (el)=>leerArchivoPer(el),
  leerArchivoUsuarios: (el)=>leerArchivoUsuarios(el),
  onChangeAsignado: (el)=>onChangeAsignado(el.value),
  onChangeDeptoActivo: (el)=>onChangeDeptoActivo(el.value),
  onChangeMobUbicacion: (el)=>onChangeMobUbicacion(el.value),
  onChangeTipoActivo: (el)=>onChangeTipoActivo(el.value),
  onChangeUbicacion: (el)=>onChangeUbicacion(el.value),
  renderEspacios: ()=>renderEspacios(),
  renderLicencias: ()=>renderLicencias(),
  renderMobiliario: ()=>renderMobiliario(),
  renderPersonas: ()=>renderPersonas(),
  renderUsuarios: ()=>renderUsuarios(),
  terminosCheckWeb: (el)=>{ document.getElementById('tm-btn').disabled=!el.checked; },
  toggleSolicitudPiezas: (el)=>toggleSolicitudPiezas(el.checked),
  toggleSolicitudPiezasTicket: (el)=>toggleSolicitudPiezasTicket(el.checked),
  validateDateField: (el)=>validateDateField(el),
  validateFechas_validateDateField: (el)=>{ validateFechas(); validateDateField(el); }
};
const _ACC_INPUT = {
  _mobActualizarModo: ()=>_mobActualizarModo(),
  actualizarPreviewEtiq: ()=>actualizarPreviewEtiq(),
  fvMotivoEstado: (el)=>{ if(el.value.trim().length>=3)_fvMarcar('ea-motivo-estado',''); },
  fvReapMotivo: (el)=>{ if(el.value.trim())_fvMarcar('et-reap-motivo',''); },
  globalSearch: (el)=>globalSearch(el.value),
  mayusculas: (el)=>{ el.value=el.value.toUpperCase(); },
  renderEspaciosDeb: ()=>renderEspaciosDeb(),
  renderLicenciasDeb: ()=>renderLicenciasDeb(),
  renderMobiliarioDeb: ()=>renderMobiliarioDeb(),
  renderPersonasDeb: ()=>renderPersonasDeb(),
  renderUsuariosDeb: ()=>renderUsuariosDeb(),
  validateField: (el)=>validateField(el,el.getAttribute('data-arg'),el.getAttribute('data-arg2'))
};
const _ACC_BLUR = {
  cerrarBusquedaTarde: ()=>setTimeout(()=>closeSearch(),200),
  validateField: (el)=>validateField(el,el.getAttribute('data-arg'),el.getAttribute('data-arg2'))
};
const _ACC_KEYDOWN = {
  enter_doLogin: (el,ev)=>{ if(ev.key==='Enter'){ doLogin(); } },
  enter_verificarLoginTOTP: (el,ev)=>{ if(ev.key==='Enter'){ verificarLoginTOTP(); } },
  searchKeyNav: (el,ev)=>searchKeyNav(ev)
};
const _ACC_ERROR = {
  ocultarFotoRota: (el)=>{ el.style.display='none'; el.nextElementSibling.style.display='block'; }
};
