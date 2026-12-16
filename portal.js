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

// Rate limiter persistido en sessionStorage — sobrevive recarga de página
const _reportLimiter = (()=>{
  try {
    const saved = JSON.parse(sessionStorage.getItem('sagae_rl')||'{}');
    return { count: saved.count||0, resetTime: saved.resetTime||0 };
  } catch(e) { return {count:0, resetTime:0}; }
})();
function _saveLimit(){ try{ sessionStorage.setItem('sagae_rl', JSON.stringify(_reportLimiter)); }catch(e){} }
function checkReportLimit(){
  const now = Date.now();
  if(now > _reportLimiter.resetTime){_reportLimiter.count=0;_reportLimiter.resetTime=now+5*60*1000;}
  if(_reportLimiter.count>=3){const mins=Math.ceil((_reportLimiter.resetTime-now)/60000);return`⛔ Máximo 3 reportes por sesión. Espera ${mins} min antes de enviar otro.`;}
  _reportLimiter.count++;_saveLimit();return null;
}
const API=(window.SAGAE_CONFIG&&window.SAGAE_CONFIG.API)||"https://script.google.com/macros/s/AKfycbxSA74xU_zCdMuS6GFwbwWcYwW0JxyzlPgb08TWaJPyu8AxthZVzuY9tYbwK6oXxFPU/exec"
const API_TOKEN=(window.SAGAE_CONFIG&&window.SAGAE_CONFIG.API_TOKEN)||"SAGAE-7F2A9C41E8B6D053A1C4F9082EB37A65";
// ── reCAPTCHA v3 (anti-bot del portal público) ──────────────────────────
// Dejar vacío = desactivado (el portal funciona igual que antes). Para activarlo, pegar aquí la
// CLAVE DE SITIO (pública) de https://www.google.com/recaptcha/admin y guardar la CLAVE SECRETA
// en las propiedades del script como RECAPTCHA_SECRET_KEY (nunca aquí). Cada escuela usa las suyas.
const RECAPTCHA_SITE_KEY="6LfosycuAAAAAB-f_Y3n4Vxt8ukOnXATaX5DTyCq";
(function(){ if(!RECAPTCHA_SITE_KEY) return;
  try{ const s=document.createElement('script'); s.src='https://www.google.com/recaptcha/api.js?render='+encodeURIComponent(RECAPTCHA_SITE_KEY);
       s.async=true; s.onerror=()=>{}; document.head.appendChild(s); }catch(e){} })();
// Devuelve el token, o '' si reCAPTCHA está desactivado, bloqueado o tarda más de 4 s: el reporte NUNCA
// se queda esperando (hay celulares con control parental que bloquean a Google; el servidor lo tolera).
async function _tokenRecaptcha(){
  if(!RECAPTCHA_SITE_KEY) return '';
  try{
    const obtener=(async()=>{
      for(let i=0;i<20 && !(window.grecaptcha && window.grecaptcha.ready);i++) await new Promise(r=>setTimeout(r,100));
      if(!(window.grecaptcha && window.grecaptcha.ready)) return '';
      await new Promise(r=>window.grecaptcha.ready(r));
      return await window.grecaptcha.execute(RECAPTCHA_SITE_KEY,{action:'reporte'});
    })();
    return await Promise.race([obtener,new Promise(r=>setTimeout(()=>r(''),4000))]) || '';
  }catch(e){ return ''; }
}
function _obtenerDeviceId(){
  try{
    let id = localStorage.getItem('sagae_portal_device');
    if(!id){
      id = 'dev_'+Date.now().toString(36)+'_'+_aleatorioHex(8);
      localStorage.setItem('sagae_portal_device', id);
    }
    return id;
  }catch(e){ return 'anon'; }
}
let prioridad="normal";
let departamentos=[], espacios=[];

// Identificadores impredecibles (crypto en vez de Math.random): la respuesta de cada
// solicitud se consulta por este identificador, así que no debe poder adivinarse.
function _aleatorioHex(nBytes){
  try{ const a=new Uint8Array(nBytes); crypto.getRandomValues(a); return Array.from(a,b=>b.toString(16).padStart(2,'0')).join(''); }
  catch(e){ return Math.random().toString(36).slice(2,12)+Math.random().toString(36).slice(2,12); }
}
function _generarRequestId(){
  return 'r'+Date.now().toString(36)+_aleatorioHex(12);
}

// Google Apps Script NO agrega encabezados CORS a las respuestas de
// POST (sí lo hace en GET) — confirmado en pruebas reales. Este patrón
// dispara el POST "a ciegas" (no-cors) y sondea el resultado con GET.
async function apiPostAsync(sheet, action, payload, timeoutMs=35000){
  const requestId = _generarRequestId();
  const securePayload = {...(payload||{}), _apiToken: API_TOKEN, _requestId: requestId};
  fetch(API, {
    method:'POST', mode:'no-cors',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({sheet, action, payload: securePayload})
  }).catch(()=>{});

  const inicio = Date.now();
  while(Date.now()-inicio < timeoutMs){
    await new Promise(r=>setTimeout(r,350));
    try{
      const r = await fetch(API+'?action=resultado&requestId='+requestId+'&t='+Date.now(), {mode:'cors'});
      if(r.ok){
        const d = await r.json();
        if(d && !d.pending) return d;
      }
    }catch(e){ /* seguir intentando */ }
  }
  return {ok:false, error:'TIMEOUT', message:'El servidor tardó demasiado en responder. Intenta de nuevo.'};
}

async function apiGetTimeout(sheet,ms=35000){
  try{
    const ctrl=new AbortController();
    const t=setTimeout(()=>ctrl.abort(),ms);
    const r=await fetch(API+"?sheet="+sheet+"&t="+Date.now(),{mode:"cors",signal:ctrl.signal});
    clearTimeout(t);
    if(!r.ok) return null;
    const d=await r.json();
    return Array.isArray(d)?d:null;
  }catch(e){ return null; }
}

function poblarUbicacionesPortal(depto){
  const selUbic=document.getElementById("f-ubicacion");
  if(!selUbic) return;
  const espArr=Array.isArray(espacios)?espacios:[];
  const filtradas = depto
    ? espArr.filter(e=>e.estado!=="eliminado" && e.depto===depto)
    : espArr.filter(e=>e.estado!=="eliminado");
  selUbic.innerHTML = '<option value="">— Selecciona la ubicación —</option>' +
    filtradas.map(e=>`<option value="${_escHtml(e.nombre)}">${_escHtml(e.nombre)}</option>`).join('');
}

function onChangeDeptoPortal(depto){
  poblarUbicacionesPortal(depto);
}

async function cargarCatalogosPortal(){
  try{
    const [rawDep, rawEsp] = await Promise.all([
      apiGetTimeout("departamentos"),
      apiGetTimeout("espacios")
    ]);
    departamentos = Array.isArray(rawDep) ? rawDep : [];
    espacios = Array.isArray(rawEsp) ? rawEsp : [];
    const selDep = document.getElementById("f-depto");
    if(selDep){
      selDep.innerHTML = '<option value="">— Selecciona tu departamento —</option>' +
        departamentos.filter(d=>d.estado!=="eliminado").map(d=>`<option value="${_escHtml(d.nombre)}">${_escHtml(d.nombre)}</option>`).join('');
    }
    poblarUbicacionesPortal("");
  }catch(e){
    showError("No se pudieron cargar los departamentos. Recarga la página o contacta a soporte.");
  }
}
async function cargarNombreInstitucion(){
  const badge = document.getElementById('badge-institucion');
  const footer = document.getElementById('footer-institucion');
  try{
    const r = await fetch(API+"?action=config&t="+Date.now(), {mode:"cors"});
    const d = await r.json();
    const nombre = (d && d.ok && d.nombreInstitucion) ? d.nombreInstitucion : 'tu institución';
    if(badge) badge.textContent = nombre;
    if(footer) footer.textContent = nombre;
    document.title = 'SAGAE — ' + nombre;
  }catch(e){
    // Si falla, dejamos un texto neutro — nunca un nombre de otra institución
    if(badge) badge.textContent = 'Portal de Reportes';
    if(footer) footer.textContent = '';
  }
}
cargarNombreInstitucion();
cargarCatalogosPortal();

function selectPriority(p){
  prioridad=p;
  ["normal","importante","urgente"].forEach(opt=>{
    const el=document.getElementById("opt-"+opt);
    el.className="priority-opt";
    if(opt===p)el.className+=" selected-"+opt;
  });
  document.getElementById("f-prior").value=p;
}
function genCode(n){return"TKT-"+String(n+1).padStart(4,"0");}
function ts(){return new Date().toLocaleString("es-PA",{dateStyle:"short",timeStyle:"short"});}
function showError(msg){const el=document.getElementById("msg-error");el.textContent=msg;el.classList.add("show");el.scrollIntoView({behavior:"smooth",block:"center"});}
function hideError(){document.getElementById("msg-error").classList.remove("show");}
// NOTA: el código del ticket ahora lo genera el servidor (crear_ticket_publico)
// — ya no se necesita contar tickets ni generar un código provisional aquí.
const MAX_FOTOS_PORTAL = 3;
const UMBRAL_COMPRESION = 2 * 1024 * 1024;
let _fotosPortalActuales = [];

function _renderGaleriaFotosPortal(){
  const list = document.getElementById('fotos-list');
  const fotosHTML = _fotosPortalActuales.length ? _fotosPortalActuales.map((f,i)=>`
    <div style="display:flex;align-items:center;gap:10px;background:var(--navy-l);border-left:3px solid var(--navy);border-radius:8px;padding:8px 12px;font-size:12px;color:var(--navy-d);">
      <div style="flex:1;min-width:0">
        📷 <strong style="color:var(--navy-d)">Foto ${_escHtml(i+1)} adjuntada ✓</strong>
        ${_escHtml(f.nota?' — '+f.nota:'')}
      </div>
      <button type="button" data-act="quitarFotoPortal" data-arg="${_escHtml(i)}" style="background:none;border:none;color:var(--navy-d);cursor:pointer;font-size:14px;">🗑</button>
    </div>`).join('') : '';
  list.innerHTML = sanitizeHTML(fotosHTML);
  document.getElementById('fotos-limite-note').style.display = _fotosPortalActuales.length>=MAX_FOTOS_PORTAL ? 'block' : 'none';
  document.getElementById('btn-foto').style.display = _fotosPortalActuales.length>=MAX_FOTOS_PORTAL ? 'none' : '';
}

function quitarFotoPortal(index){
  _fotosPortalActuales.splice(index,1);
  _renderGaleriaFotosPortal();
}

// Lee el archivo; si pesa más de 2 MB lo reduce a JPEG (~1600 px, calidad 0,8).
async function _prepararFotoPortal(file){
  const leer = blob => new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=()=>rej(new Error('lectura')); r.readAsDataURL(blob); });
  if(file.size <= UMBRAL_COMPRESION){
    const full = await leer(file);
    return {base64:full.split(',')[1], mimeType:file.type||'image/jpeg', nombreArchivo:file.name||'foto.jpg'};
  }
  const url = URL.createObjectURL(file);
  try{
    const img = await new Promise((res,rej)=>{ const im=new Image(); im.onload=()=>res(im); im.onerror=()=>rej(new Error('imagen')); im.src=url; });
    const k = Math.min(1, 1600/Math.max(img.naturalWidth||1, img.naturalHeight||1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth*k));
    c.height = Math.max(1, Math.round(img.naturalHeight*k));
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    const full = c.toDataURL('image/jpeg',0.8);
    const nombre = (file.name||'foto').replace(/\.[^.]+$/,'')+'.jpg';
    return {base64:full.split(',')[1], mimeType:'image/jpeg', nombreArchivo:nombre};
  } finally { URL.revokeObjectURL(url); }
}

// La foto se prepara aquí pero se SUBE después de crear el ticket (con el uploadToken).
function subirFotoPortal(){
  if(_fotosPortalActuales.length >= MAX_FOTOS_PORTAL){ showError('Ya adjuntaste el máximo de '+MAX_FOTOS_PORTAL+' fotos.'); return; }
  const input = document.createElement('input');
  input.type   = 'file';
  input.accept = 'image/*';
  input.capture= 'environment';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = async () => {
    const file = input.files[0];
    document.body.removeChild(input);
    if(!file) return;
    if(_fotosPortalActuales.length >= MAX_FOTOS_PORTAL){ showError('Ya adjuntaste el máximo de '+MAX_FOTOS_PORTAL+' fotos.'); return; }
    if(file.size > 10 * 1024 * 1024){ showError('La foto no puede superar 10MB.'); return; }
    const btn = document.getElementById('btn-foto');
    if(btn){ btn.disabled=true; btn.textContent='Preparando...'; }
    try {
      const foto = await _prepararFotoPortal(file);
      const nota = prompt('Nota corta para esta foto (opcional):','') || '';
      foto.nota = nota.trim().slice(0,200);
      _fotosPortalActuales.push(foto);
      _renderGaleriaFotosPortal();
    } catch(e){ showError('No se pudo preparar la foto. Prueba con otra imagen.'); }
    finally { if(btn){ btn.disabled=false; btn.textContent='Adjuntar foto'; } }
  };
  input.click();
}

// Mensajes en español para los errores de envío (siempre se muestran con textContent).
function _mensajeErrorPortal(data){
  const c = data && data.error;
  if(c==='UPLOAD_TOKEN_INVALIDO') return 'la autorización para adjuntar fotos venció';
  if(c==='CUPO_DIARIO') return 'se alcanzó el límite diario de fotos';
  if(c==='RATE_LIMIT_GLOBAL') return 'el sistema está recibiendo muchos reportes en este momento; intenta de nuevo en unos minutos';
  if(c==='TIMEOUT') return 'el servidor tardó demasiado en responder';
  return (data && data.message) ? String(data.message).slice(0,200) : 'no se pudo completar la operación';
}
function _mensajeCrearTicket(data){
  const c = data && data.error;
  if(c==='PORTAL_SATURADO') return (data.message ? String(data.message).slice(0,200) : 'El portal recibió muchos reportes en esta hora. Intenta de nuevo en unos minutos.');
  if(c==='RATE_LIMIT_GLOBAL') return 'El sistema está recibiendo muchos reportes en este momento. Intenta de nuevo en unos minutos.';
  if(c==='RECAPTCHA_RECHAZADO') return 'No pudimos verificar el envío. Recarga la página e inténtalo de nuevo.';
  if(c==='CONSENTIMIENTO_REQUERIDO') return 'Debes aceptar el Aviso de Privacidad para enviar el reporte. Recarga la página e inténtalo de nuevo.';
  if(c==='VALIDACION') return 'Revisa los campos del formulario e inténtalo de nuevo.';
  return (data && data.message) ? String(data.message).slice(0,200) : 'No se pudo enviar el reporte. Intenta de nuevo en unos minutos.';
}
function _esCorreoUnico(c){ return /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]+$/.test(c) && c.length<=120; }

// ── PRIVACIDAD (Ley 81 de 2019) ─────────────────────────────────
// Versión del aviso que acepta quien reporta; queda registrada en el
// historial del ticket como constancia del consentimiento. Si se cambia
// aviso-privacidad.html, subir también esta versión.
const AVISO_PRIVACIDAD_VERSION = "2.3-borrador";
function toggleAnonimoPortal(){
  const anon = document.getElementById("f-anonimo").checked;
  const bloque = document.getElementById("bloque-identidad");
  const mayor = document.getElementById("bloque-mayor");
  ["f-nombre","f-correo"].forEach(id=>{
    const el=document.getElementById(id);
    if(anon) el.value="";
    el.disabled=anon;
  });
  if(bloque) bloque.style.display = anon ? "none" : "";
  if(mayor) mayor.style.display = anon ? "none" : "";
  if(anon) document.getElementById("f-mayor").checked=false;
}
async function enviarReporte(){
  hideError();
  const anonimo=document.getElementById("f-anonimo").checked;
  const nombre=anonimo ? "Anónimo" : document.getElementById("f-nombre").value.replace(/[\r\n\t]+/g," ").replace(/\s{2,}/g," ").trim().slice(0,80);
  const correo=anonimo ? "" : document.getElementById("f-correo").value.trim();
  const depto=document.getElementById("f-depto").value.trim();
  const tipo=document.getElementById("f-tipo").value;
  const titulo=document.getElementById("f-titulo").value.trim();
  const desc=document.getElementById("f-desc").value.trim();
  const prior=prioridad;
  if(!anonimo){
    if(!nombre){showError("Por favor escribe tu nombre completo, o marca “Reportar de forma anónima”.");return;}
    if(!_esCorreoUnico(correo)){showError("Por favor escribe un correo electrónico válido, o marca “Reportar de forma anónima”.");return;}
    if(!document.getElementById("f-mayor").checked){showError("Confirma que eres mayor de edad. Si eres menor de edad, marca “Reportar de forma anónima”.");return;}
  }
  if(!document.getElementById("f-acepto").checked){showError("Para enviar el reporte debes leer y aceptar el Aviso de Privacidad.");return;}
  if(!depto){showError("Por favor indica tu departamento o área.");return;}
  if(!tipo){showError("Por favor selecciona el tipo de solicitud.");return;}
  if(!titulo){showError("Por favor escribe un título para el problema.");return;}
  if(_fotosPortalActuales.length>MAX_FOTOS_PORTAL){showError("Solo puedes adjuntar hasta "+MAX_FOTOS_PORTAL+" fotos.");return;}
  if(desc.length<20){showError("Por favor describe el problema con más detalle (mínimo 20 caracteres).");return;}
  const limitError=checkReportLimit();
  if(limitError){showError(limitError);return;}
  // ── PROTECCIÓN ANTI-DUPLICADOS — 3 capas ─────────────────────
  // Capa 1: Debounce — bloquea doble clic en menos de 600ms
  const _now = Date.now();
  if(window._lastSubmitClick && (_now - window._lastSubmitClick) < 600){
    showError("Por favor espera un momento antes de intentar de nuevo.");
    return;
  }
  window._lastSubmitClick = _now;
  // Capa 2: Flag de envío en curso — bloquea mientras el fetch está activo
  if(window._enviandoPortal){ showError("Tu reporte ya está siendo enviado, por favor espera..."); return; }
  window._enviandoPortal = true;
  const btn=document.getElementById("btn-submit");
  const spinner=document.getElementById("btn-spinner");
  const btnText=document.getElementById("btn-text");
  btn.disabled=true;spinner.style.display="block";btnText.textContent="Enviando reporte...";
  try{
    const ubicacion=document.getElementById("f-ubicacion").value.trim()||"—";
    const ticket={
      titulo,activoId:"",activoNombre:"—",
      tipo,prior,
      desc:`${desc}\n\n--- Ubicación: ${ubicacion} | Departamento: ${depto} ---`,
      reportadoPor:nombre, correoReportador:correo,
      deviceId: anonimo ? ("anon_"+_aleatorioHex(8)) : _obtenerDeviceId(),
      website:(document.getElementById("f-website")||{}).value||"",
      recaptchaToken: await _tokenRecaptcha(),
      anonimo: anonimo,
      aceptaAviso: true,          // v12 (E7): el servidor exige aceptaAviso + versionAviso y deja constancia en el historial
      aceptaPrivacidad: true,     // compatibilidad con el servidor v11
      versionAviso: AVISO_PRIVACIDAD_VERSION,
      declaraMayorEdad: !anonimo
    };
    // Antes esto leía la respuesta de un POST directo — no funciona en
    // Apps Script (no agrega encabezados CORS a las respuestas POST).
    // Usamos el mismo patrón POST-ciego + GET-resultado que el resto del sistema.
    const data = await apiPostAsync(null,"crear_ticket_publico",ticket);
    if(!data || data.ok!==true){
      window._enviandoPortal = false;
      btn.disabled=false;spinner.style.display="none";btnText.textContent="Enviar reporte";
      window._lastSubmitClick = 0;
      showError(_mensajeCrearTicket(data));
      return;
    }
    const codigo = data.codigo;
    // El ticket ya existe: ahora se suben las fotos (máx. 3) con el token, una sola vez cada una.
    const fotosFallidas = [];
    const fotosAEnviar = _fotosPortalActuales.slice(0,MAX_FOTOS_PORTAL);
    if(fotosAEnviar.length){
      btnText.textContent="Subiendo fotos...";
      for(const f of fotosAEnviar){
        try{
          const r = await apiPostAsync(null,"uploadFoto",{
            origen:"portal", uploadToken:data.uploadToken, codigoTicket:codigo,
            base64:f.base64, mimeType:f.mimeType, nombreArchivo:f.nombreArchivo, nota:f.nota||"",
            modulo:"Tickets", deviceId:ticket.deviceId
          },45000);
          if(!r || r.ok!==true) fotosFallidas.push(r||{});
        }catch(e){ fotosFallidas.push({}); }
      }
    }
    const insertOk = true;
    // Ocultar form ANTES de liberar el flag para evitar que un clic rápido lo reactive
    document.getElementById("form-card").style.display="none";
    document.getElementById("success-screen").classList.add("show");
    window._enviandoPortal = false;
    document.getElementById("success-code").textContent=codigo;
    document.getElementById("success-info").innerHTML=sanitizeHTML(`
      <div class="success-info-item"><span class="success-info-label">Reportado por</span><span class="success-info-value">${_escHtml(nombre)}</span></div>
      <div class="success-info-item"><span class="success-info-label">Correo</span><span class="success-info-value">${_escHtml(anonimo ? "— (reporte anónimo)" : correo)}</span></div>
      <div class="success-info-item"><span class="success-info-label">Tipo</span><span class="success-info-value">${_escHtml(tipo.charAt(0).toUpperCase()+tipo.slice(1))}</span></div>
      <div class="success-info-item"><span class="success-info-label">Prioridad</span><span class="success-info-value">${_escHtml(prior.charAt(0).toUpperCase()+prior.slice(1))}</span></div>
      <div class="success-info-item"><span class="success-info-label">Área</span><span class="success-info-value">${_escHtml(depto)}</span></div>
      <div class="success-info-item"><span class="success-info-label">Estado</span><span class="success-info-value">✅ Enviado al equipo técnico</span></div>`);
    const aviso = document.getElementById("success-fotos-aviso");
    if(aviso){
      if(fotosFallidas.length){
        aviso.textContent="Tu reporte se envió (código "+codigo+"), pero no se pudo adjuntar "+fotosFallidas.length+" foto(s): "+_mensajeErrorPortal(fotosFallidas[0])+".";
        aviso.style.display="block";
      } else { aviso.textContent=""; aviso.style.display="none"; }
    }
    window.scrollTo({top:0,behavior:"smooth"});
  }catch(e){
    window._enviandoPortal = false;
    window._lastSubmitClick = 0; // Resetear debounce para que pueda intentar de nuevo
    btn.disabled=false;spinner.style.display="none";
    btnText.textContent="📤 Enviar reporte al equipo técnico";
    showError("Hubo un problema al enviar el reporte. Verifica tu conexión e intenta de nuevo.");
  }
}
function nuevoReporte(){
  document.getElementById("form-card").style.display="block";
  document.getElementById("success-screen").classList.remove("show");
  ["f-nombre","f-correo","f-depto","f-ubicacion","f-titulo","f-desc"].forEach(id=>document.getElementById(id).value="");
  ["f-anonimo","f-mayor","f-acepto"].forEach(id=>{ const el=document.getElementById(id); if(el) el.checked=false; });
  toggleAnonimoPortal();
  poblarUbicacionesPortal("");
  _fotosPortalActuales = [];
  _renderGaleriaFotosPortal();
  document.getElementById("f-tipo").value="";
  selectPriority("normal");
  const btn=document.getElementById("btn-submit");
  btn.disabled=false;
  document.getElementById("btn-spinner").style.display="none";
  document.getElementById("btn-text").textContent="📤 Enviar reporte al equipo técnico";
  window.scrollTo({top:0,behavior:"smooth"});
}

// =====================================================
// Delegación de eventos (sin manejadores en línea, para poder quitar 'unsafe-inline' del CSP)
// =====================================================
const _ACCIONES_PORTAL = {
  toggleAnonimoPortal: () => toggleAnonimoPortal(),
  onChangeDeptoPortal: (el) => onChangeDeptoPortal(el.value),
  selectPriority: (el) => selectPriority(el.getAttribute('data-arg')),
  subirFotoPortal: () => subirFotoPortal(),
  quitarFotoPortal: (el) => quitarFotoPortal(parseInt(el.getAttribute('data-arg'), 10)),
  enviarReporte: () => enviarReporte(),
  nuevoReporte: () => nuevoReporte()
};
function _despacharPortal(ev){
  const el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
  if(!el) return;
  const esCambio = el.tagName === 'SELECT' || (el.tagName === 'INPUT' && el.type === 'checkbox');
  if((ev.type === 'change') !== esCambio) return;
  const fn = _ACCIONES_PORTAL[el.getAttribute('data-act')];
  if(fn) fn(el);
}
document.addEventListener('click', _despacharPortal);
document.addEventListener('change', _despacharPortal);
