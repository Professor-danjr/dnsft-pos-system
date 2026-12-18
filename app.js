/* Resto Bar (POS-SYSTEM) — app logic (classic script) */
(function(){
"use strict";
var APP_VERSION="v1.19.0"; /* bump on EVERY release; keep the fallback text in index.html (#appVersionEl) in sync */
var $ = function(id){ return document.getElementById(id); };
var $$ = function(sel, root){ return Array.prototype.slice.call((root||document).querySelectorAll(sel)); };
function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
function money(n){ var c=(state.settings&&state.settings.currency)||"₱"; n=Number(n)||0; return c+n.toLocaleString("en-PH",{minimumFractionDigits:2,maximumFractionDigits:2}); }
function todayStr(ts){ var d=new Date(ts); return d.toLocaleDateString()+" "+d.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}); }
function dayKey(ts){ var d=new Date(ts); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function toast(msg, kind){ var c=$("toastCtn"); if(!c) return; var t=document.createElement("div"); t.className="toast "+(kind||""); t.textContent=msg; c.appendChild(t); setTimeout(function(){ t.remove(); },2600); }
function beep(ok){ try{ var ctx=beep._c||(beep._c=new (window.AudioContext||window.webkitAudioContext)()); var o=ctx.createOscillator(), g=ctx.createGain(); o.connect(g); g.connect(ctx.destination); o.frequency.value=ok===false?220:880; g.gain.value=0.12; o.start(); setTimeout(function(){o.stop();},140);}catch(e){} }
function openOv(id){ $(id).classList.add("open"); }
function closeOv(id){ $(id).classList.remove("open"); stopCamera(); }

/* ---------- storage (localStorage primary + kv-plugin sync) ---------- */
var LS = { products:"fm_products_v1", sales:"fm_sales_v1", settings:"fm_settings_v1", holds:"fm_holds_v1", seq:"fm_seq_v1", shifts:"fm_shifts_v1", seedver:"fm_seedver_v1" };
var Store = {
  readLocal:function(k, fb){ try{ var v=localStorage.getItem(k); return v==null?fb:JSON.parse(v); }catch(e){ return fb; } },
  writeLocal:function(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} },
  kvFolder:function(){ try{ var r=(typeof root!=="undefined"&&root.kv)?root.kv:(window.root&&window.root.kv); return r?r.store:null; }catch(e){ return null; } },
  async pullKv(){ var f=this.kvFolder(); if(!f) return; try{
    var _ku=cloudUid(); var prods=await f.get("products"); if(_ku&&Array.isArray(prods)&&prods.length&&!this.readLocal(acctProductsKey(_ku),null)) this.writeLocal(acctProductsKey(_ku),prods);
    var sales=await f.get("sales"); if(Array.isArray(sales)&&!this.readLocal(LS.sales,null)) this.writeLocal(LS.sales,sales);
    var settings=await f.get("settings"); if(settings&&!this.readLocal(LS.settings,null)) this.writeLocal(LS.settings,settings);
    var shifts=await f.get("shifts"); if(shifts&&!this.readLocal(LS.shifts,null)) this.writeLocal(LS.shifts,shifts);
  }catch(e){} },
  async pushKv(){ var f=this.kvFolder(); if(!f) return; try{
    var _ku2=cloudUid(); if(_ku2) await f.set("products", Store.readLocal(acctProductsKey(_ku2),[]));
    await f.set("sales", Store.readLocal(LS.sales,[]));
    await f.set("settings", Store.readLocal(LS.settings,null));
    await f.set("holds", Store.readLocal(LS.holds,[]));
    await f.set("shifts", Store.readLocal(LS.shifts,null));
  }catch(e){} }
};

/* ---------- cloud account backend (Cloudflare Pages Functions + KV + R2, optional) ---------- */
/* Pilot: register/login (email+password or Google) via /api/auth/*, per-user POS
   data sync via /api/data, product photos via /api/upload -> /api/img?key=... served
   from R2. Registration is unlimited/open (USER # cap removed in v1.14.0).
   Token is a JWT stored in localStorage (fm_cloudtoken_v1). No backend secrets
   in the browser. If the API is unreachable, the POS keeps working local/offline. */
var BAKED_API_BASE="https://dnsft-pos-system.dansoftware.workers.dev"; /* Cloudflare Worker backend origin (same-origin "" also works on Pages) */
var backendOk=false, cloudUser=null, cloudPushTimer=null, cloudSyncing=false;
var lastLoggedIn=false, nicknamePrompted=false; /* cashier-nickname popup: once per page load, on signed-out->signed-in transition (v1.9.0) */
function backendCfg(){
  try{ var c=JSON.parse(localStorage.getItem("fm_backendcfg_v1")||"null"); if(c&&typeof c.apiBase==="string") return {apiBase:c.apiBase.replace(/\/+$/,"")}; }catch(e){}
  return {apiBase:String(BAKED_API_BASE||"").replace(/\/+$/,"")};
}
function apiBase(){ return backendCfg().apiBase||""; }
function backendReady(){ return backendOk; }
function cloudToken(){ try{ return localStorage.getItem("fm_cloudtoken_v1")||""; }catch(e){ return ""; } }
function setCloudToken(t){ try{ if(t) localStorage.setItem("fm_cloudtoken_v1",t); else localStorage.removeItem("fm_cloudtoken_v1"); }catch(e){} }
function isLoggedIn(){ return !!cloudUser||!!cloudToken(); }
/* Per-account products: the catalogue lives ONLY under the signed-in account
   (cloud envelope data:<uid> + this device's per-account cache). Signed out =
   no products at all. The old shared key (fm_products_v1) is a legacy
   catalogue: the first account that logs in on this device claims it into
   its own cache, so another account never inherits it. */
function cloudUid(){
  if(!cloudToken()&&!cloudUser) return "";
  try{
    if(cloudUser&&cloudUser.id!=null&&cloudUser.id!=="") return String(cloudUser.id);
    var s=localStorage.getItem("fm_clouduser_v1"); if(s){ var o=JSON.parse(s); if(o&&o.id!=null&&o.id!=="") return String(o.id); }
  }catch(e){}
  return "";
}
function acctProductsKey(uid){ return "fm_products_acct_"+uid; }
function loadAccountProducts(uid){
  if(!uid) return null;
  try{
    var raw=localStorage.getItem(acctProductsKey(uid));
    if(raw!=null){ var a=JSON.parse(raw); if(Array.isArray(a)) return a; }
    var legacy=localStorage.getItem(LS.products);
    if(legacy!=null){ var b=JSON.parse(legacy); if(Array.isArray(b)&&b.length){ localStorage.setItem(acctProductsKey(uid),legacy); localStorage.removeItem(LS.products); return b; } }
  }catch(e){}
  return null;
}
function persistProductsLocal(){
  var uid=cloudUid(); if(!uid) return; /* signed out: never write products to a shared key */
  Store.writeLocal(acctProductsKey(uid),state.products);
}
function loadProductsForCurrentAccount(){
  var uid=cloudUid();
  if(!uid){ state.products=[]; return; }
  state.products=loadAccountProducts(uid)||[];
}
function requireLoginForProducts(){
  if(isLoggedIn()) return true;
  toast("Please log in first to manage products.","err");
  try{ syncAccountUI(); }catch(e){}
  openOv("overlayAccountModal");
  return false;
}
/* Developer tools (backend config) are hidden from regular users: enable via the
   developer link (?dev=1) or tapping the header version 5 times. Stored per device. */
/* Developer tools (backend config) are hidden from regular users: visible only
   when this page load's URL is the developer link (?dev=1). Never stored on the
   device; the Hide button hides them again for the current page only. */
var devExplicitOff=false;
function devParamOn(){ try{ return new URLSearchParams(location.search).get("dev")==="1"; }catch(e){ return false; } }
function devModeOn(){ return !devExplicitOff&&devParamOn(); }
function applyDevMode(){ var s=$("accDevSection"); if(s) s.hidden=!devModeOn(); }
function setDevMode(on){ devExplicitOff=!on; applyDevMode(); }
async function apiFetch(path,opts){
  opts=opts||{}; var headers={};
  if(opts.body!==undefined&&opts.body!==null) headers["Content-Type"]="application/json";
  var tk=cloudToken(); if(tk) headers["Authorization"]="Bearer "+tk;
  var r=await fetch(apiBase()+path,{method:opts.method||"GET",headers:headers,body:opts.body!==undefined?JSON.stringify(opts.body):undefined});
  var txt=await r.text(); var data=null; try{ data=txt?JSON.parse(txt):null; }catch(e){}
  if(r.status<200||r.status>=300){ var err=new Error((data&&data.error)||("Request failed ("+r.status+")")); err.status=r.status; err.data=data; throw err; }
  return data;
}
function cloudMeta(){ try{ return JSON.parse(localStorage.getItem("fm_cloudmeta_v1")||"{}"); }catch(e){ return {}; } }
function cloudData(){ return {products:state.products,sales:state.sales,settings:state.settings,holds:state.holds,seq:state.seq,shifts:state.shifts}; }
function scheduleCloudPush(){ if(!cloudUser||cloudSyncing) return; if(cloudPushTimer) clearTimeout(cloudPushTimer); cloudPushTimer=setTimeout(function(){ pushCloud(); },900); }
async function pushCloud(){
  if(!cloudUser||cloudSyncing) return;
  try{
    var r=await apiFetch("/api/data",{method:"PUT",body:{data:cloudData()}});
    var now=(r&&r.updated_at)||new Date().toISOString(); var cm=cloudMeta();
    try{ localStorage.setItem("fm_cloudmeta_v1",JSON.stringify({lastPush:now,lastPull:cm.lastPull||null})); }catch(e){}
    syncAccountUI("Cloud synced "+new Date(now).toLocaleTimeString());
  }catch(e){ console.warn("cloud push failed",e); }
}
async function pullCloud(force){
  if(!cloudUser) return false;
  try{
    var r=await apiFetch("/api/data");
    if(!r||!r.data){ await pushCloud(); return true; }
    var cm=cloudMeta(); var localNewer=false;
    try{ localNewer=!!(cm.lastPush&&r.updated_at&&new Date(cm.lastPush)>new Date(r.updated_at)); }catch(e){}
    if(force||!localNewer){
      var d=r.data||{}; cloudSyncing=true;
      if(Array.isArray(d.products)) state.products=d.products;
      if(Array.isArray(d.sales)) state.sales=d.sales;
      if(d.settings) state.settings=d.settings;
      if(Array.isArray(d.holds)) state.holds=d.holds;
      if(d.seq) state.seq=d.seq;
      if(d.shifts) state.shifts=d.shifts;
      try{ localStorage.setItem("fm_cloudmeta_v1",JSON.stringify({lastPush:cm.lastPush||null,lastPull:new Date().toISOString()})); }catch(e){}
      saveAll(); renderAll(); cloudSyncing=false;
      if($("storeNameEl")) $("storeNameEl").textContent=state.settings.storeName;
    }
    return true;
  }catch(e){ cloudSyncing=false; console.warn("cloud pull failed",e); return false; }
}
function syncAccountUI(extra){
  var b=$("accountBtn"); if(b) b.textContent=cloudUser?("👤 "+String(cloudUser.email||"Account").split("@")[0]):"👤 Login";
  var st=$("accountStatusEl");
  if(st){ st.textContent=extra||(cloudUser?("Logged in as "+cloudUser.email+" • cloud sync on"):(backendOk?"Backend ready — register or login. (Not logged in: local mode on this device.)":"Backend API not reachable yet — POS works locally. (After the Cloudflare backend is deployed, refresh this page.)")); }
  var lg=$("accLoggedInEl"), lf=$("accLoginFormEl");
  if(lg) lg.style.display=cloudUser?"block":"none";
  if(lf) lf.style.display=cloudUser?"none":"block";
  var em=$("accUserEmailEl"); if(em&&cloudUser) em.textContent=cloudUser.email||"";
  try{ if(window.setAdsEnabled) window.setAdsEnabled(!isLoggedIn()); }catch(e){} /* Adsterra rules: no ad scripts on authenticated sessions (v1.8.7) */
  var nowIn=isLoggedIn();
  if(nowIn&&!lastLoggedIn&&!nicknamePrompted){ nicknamePrompted=true; setTimeout(maybePromptNickname,350); }
  lastLoggedIn=nowIn;
  var dtBtn=$("devTabBtn"); if(dtBtn) dtBtn.hidden=!isDeveloper(); /* Developer tab: owner account (or ?dev=1) only (v1.10.0) */
  var devView=$("view-dev"); if(devView&&devView.classList.contains("active")&&!isDeveloper()) switchTab("pos");
}
function maybePromptNickname(){
  var nick=String((state.settings&&state.settings.cashierNickname)||"").trim();
  if(!isLoggedIn()||nick||!state.settings) return;
  var inp=$("nicknameInput"); if(inp) inp.value="";
  openOv("overlayNicknameModal");
  setTimeout(function(){ try{ $("nicknameInput").focus(); }catch(e){} },60);
}
function saveCashierNickname(){
  var nick=String($("nicknameInput").value||"").trim().slice(0,24);
  if(!nick){ closeOv("overlayNicknameModal"); return; }
  if(!state.settings) state.settings=defaultSettings();
  state.settings.cashierNickname=nick;
  if(!Array.isArray(state.settings.cashiers)||!state.settings.cashiers.length) state.settings.cashiers=["Cashier"];
  if(state.settings.cashiers.indexOf(nick)<0) state.settings.cashiers.unshift(nick);
  state.settings.cashier=nick;
  saveAll(); populateCashiers(); closeOv("overlayNicknameModal");
  toast("Cashier nickname saved — it will appear on receipts","ok");
}
function isDeveloper(){ return !!((cloudUser&&cloudUser.admin)||devModeOn()); }
function isAdminAccount(){
  if(cloudUser&&cloudUser.admin) return true;
  if(cloudToken()){ try{ var su=JSON.parse(localStorage.getItem("fm_clouduser_v1")||"null"); if(su&&su.admin) return true; }catch(e){} }
  return false;
}
var broadcastShown=false, pendingBroadcast=null, broadcastRetry=0, bcDeploying=false;
async function checkBroadcastPopup(){
  if(broadcastShown) return;
  try{
    var r=await apiFetch("/api/broadcast");
    if(!r||!r.active) return;
    if(r.mode==="one-time"){ var seen=""; try{ seen=localStorage.getItem("fm_broadcast_seen_"+r.id)||""; }catch(e){} if(seen) return; }
    if(r.nonCancelable&&(isDeveloper()||isAdminAccount())) return; /* never lock the developer out with their own no-button pop-up — preview it logged-out */
    pendingBroadcast=r; broadcastRetry=0;
    tryShowPendingBroadcast();
  }catch(e){}
}
function tryShowPendingBroadcast(){
  if(!pendingBroadcast||broadcastShown) return;
  var busy=false, ovs=document.querySelectorAll(".overlay.open");
  for(var i=0;i<ovs.length;i++){ if(ovs[i].id!=="overlayBroadcastModal"){ busy=true; break; } }
  if(busy){ /* another dialog is open (payment/scanner/settings…) — wait for it instead of interrupting that transaction */
    broadcastRetry++;
    if(broadcastRetry<30){ setTimeout(tryShowPendingBroadcast,2000); return; }
    /* still busy after ~60s: show anyway so the message is not lost */
  }
  broadcastShown=true;
  var b=pendingBroadcast; pendingBroadcast=null;
  showBroadcastPopup(b);
}
function syncBcModeGroup(src){
  /* Push Pop-up Message show-mode: exactly ONE of the three checkboxes stays checked.
     One time -> mode one-time; Every open -> every-open; Non-cancelable -> every-open + nonCancelable. */
  var oc=$("bcModeOnceCheck"), oe=$("bcModeEveryCheck"), nc=$("bcNonCancelCheck");
  if(src&&(src===oc||src===oe||src===nc)&&src.checked){ if(oc&&src!==oc)oc.checked=false; if(oe&&src!==oe)oe.checked=false; if(nc&&src!==nc)nc.checked=false; return; }
  if(!((oc&&oc.checked)||(oe&&oe.checked)||(nc&&nc.checked))){ if(oe) oe.checked=true; }
}
function showBroadcastPopup(b){
  var t=$("broadcastTitleEl"), m=$("broadcastMessageEl"), b1=$("broadcastBtn1El"), b2=$("broadcastBtn2El"), x=$("broadcastXBtn");
  if(t) t.textContent=b.title||"Notice";
  if(m) m.textContent=b.message||"";
  if(b.nonCancelable){ /* Non-cancelable = NO buttons at all (no ✕, no Button 1/2) — it disappears only when cleared from Developer Controls.
     Hide via style.display too: .btn{display:inline-flex} overrides the [hidden] attribute, so hidden=true alone would stay visible (v1.10.4 fix, owner screenshot). */
    if(b1){ b1.hidden=true; b1.style.display="none"; }
    if(b2){ b2.hidden=true; b2.style.display="none"; }
  }else{
    if(b1){ b1.textContent=b.btn1||"OK"; b1.hidden=false; b1.style.display=""; b1.onclick=function(){ finishBroadcast(b); }; }
    if(b2){ if(b.btn2){ b2.textContent=b.btn2; b2.hidden=false; b2.style.display=""; } else { b2.hidden=true; b2.style.display="none"; } b2.onclick=function(){ finishBroadcast(b); }; }
  }
  if(x){ x.style.display=b.nonCancelable?"none":""; x.onclick=function(){ finishBroadcast(b); }; }
  openOv("overlayBroadcastModal");
  /* one-time: mark seen as soon as it is actually shown — navigating away without dismissing still counts as the one time */
  if(b&&b.mode==="one-time"){ try{ localStorage.setItem("fm_broadcast_seen_"+b.id,"1"); }catch(e){} }
}
function finishBroadcast(b){
  closeOv("overlayBroadcastModal");
  if(b&&b.mode==="one-time"){ try{ localStorage.setItem("fm_broadcast_seen_"+b.id,"1"); }catch(e){} }
}
var accessRetry=0;
function showAccessPopup(kind,accessAt){
  var t=$("accessTitleEl"), m=$("accessMessageEl"), b1=$("accessBtn1El"), b2=$("accessBtn2El"), x=$("accessXBtn");
  var blocking=(kind==="ended"||kind==="revoked");
  if(kind==="ended"){ if(t) t.textContent="Subscription Ended"; if(m) m.textContent="Your access to DANSOFT POS-SYSTEM has ended.\n\nPlease pay the developer to continue using the services. Once your payment is received and confirmed, your full access will be restored.\n\nThank you for your support."; }
  else if(kind==="revoked"){ if(t) t.textContent="Your Account Has Been Revoked"; if(m) m.textContent="Your account access has been revoked.\n\nPlease reach out to the developer and complete your payment to regain access and continue using the website.\n\nThank you for your understanding."; }
  else { if(t) t.textContent="Payment Successfully Received"; if(m) m.textContent="Thank you! Your payment has been confirmed.\n\nYou now have full access to DANSOFT POS-SYSTEM. Enjoy using the app!"; }
  if(blocking){ /* ended/revoked: NO buttons at all — hide via style.display too (.btn display overrides [hidden]) */
    if(b1){ b1.hidden=true; b1.style.display="none"; b1.onclick=null; }
    if(b2){ b2.hidden=true; b2.style.display="none"; b2.onclick=null; }
    if(x){ x.style.display="none"; x.onclick=null; }
  }else{
    if(b1){ b1.textContent="OK"; b1.hidden=false; b1.style.display=""; b1.onclick=function(){ closeOv("overlayAccessModal"); }; }
    if(b2){ b2.hidden=true; b2.style.display="none"; b2.onclick=null; }
    if(x){ x.style.display=""; x.onclick=function(){ closeOv("overlayAccessModal"); }; }
  }
  openOv("overlayAccessModal");
  if(kind==="paid"){ try{ localStorage.setItem("fm_access_paid_seen",String(accessAt||"paid")); }catch(e){} }
}
function showAccessPopupDeferred(kind,accessAt){
  var busy=false, ovs=document.querySelectorAll(".overlay.open");
  for(var i=0;i<ovs.length;i++){ if(ovs[i].id!=="overlayAccessModal"){ busy=true; break; } }
  if(busy){ accessRetry++; if(accessRetry<15){ setTimeout(function(){ showAccessPopupDeferred(kind,accessAt); },2000); return; } }
  accessRetry=0; showAccessPopup(kind,accessAt);
}
async function checkAccessPopup(){
  if(previewMode||!cloudToken()) return;
  if(isAdminAccount()||(cloudUser&&cloudUser.admin)) return; /* developer account is never blocked */
  try{
    var me=await apiFetch("/api/auth/me"); var u=me&&me.user; if(!u) return;
    cloudUser=u; try{ localStorage.setItem("fm_clouduser_v1",JSON.stringify(u)); }catch(e){}
  }catch(e){ return; }
  var st=u.access||"pending";
  if(st==="pending") return; /* Pending / Testing: full app use, no pop-up */
  if(st==="paid"){
    var seen=""; try{ seen=localStorage.getItem("fm_access_paid_seen")||""; }catch(e){}
    if(seen===String(u.accessAt||"paid")) return; /* already thanked for this payment */
    showAccessPopupDeferred("paid",u.accessAt); return;
  }
  showAccessPopupDeferred(st,u.accessAt);
}
async function setUserAccess(email,access){
  if(access==="revoked"&&!window.confirm("Revoke access for "+email+"? They will be blocked until you mark them PAID.")) return;
  try{
    var r=await apiFetch("/api/admin/user-access",{method:"POST",body:{email:email,access:access}});
    toast("Access updated: "+email+" → "+access,"ok"); loadDevUsersIntoPanel();
  }catch(e){ toast("Access update failed: "+((e&&e.message)||e),"err"); }
}
async function loadDevControls(){
  var h=$("devHealthEl"); if(h) h.textContent="Checking backend…";
  try{ var r=await apiFetch("/api/health"); if(h) h.textContent="Backend OK • users: "+(r&&r.users!==undefined?r.users:"—")+"/"+((r&&r.limit)||"—")+" • registerOpen="+((r&&r.registerOpen)?"yes":"no"); }catch(e){ if(h) h.textContent="Backend check failed: "+((e&&e.message)||e); }
  refreshBroadcastStatus();
}
var cdTimer=null, cdReloadBusy=false;
/* Live HH:MM:SS countdowns in Developer -> Users: pending counts down to the
   24h auto-End, ended counts down to the 60-min auto-Revoke. When a visible
   countdown hits zero the list reloads once so the pill flips to the new
   status (server-side transition is authoritative). */
function fmtCountdown(ms){
  if(!(ms>0)) ms=0;
  var t=Math.floor(ms/1000), h=Math.floor(t/3600), m=Math.floor((t%3600)/60), s=t%60;
  var p=function(n){ return (n<10?"0":"")+n; };
  return p(h)+":"+p(m)+":"+p(s);
}
function tickCountdowns(){
  var spans=document.querySelectorAll("[data-cd-target]");
  var now=Date.now(), expired=false;
  for(var i=0;i<spans.length;i++){
    var sp=spans[i], target=Number(sp.getAttribute("data-cd-target"))||0;
    var rem=target-now;
    sp.textContent=(sp.getAttribute("data-cd-label")||"")+fmtCountdown(rem);
    if(rem<=0&&sp.offsetParent!==null) expired=true;
  }
  if(expired&&!cdReloadBusy){
    cdReloadBusy=true;
    setTimeout(function(){ cdReloadBusy=false; loadDevUsersIntoPanel(); },1500);
  }
}
function startCountdownTicker(){
  tickCountdowns();
  if(!cdTimer) cdTimer=setInterval(tickCountdowns,1000);
}
/* Countdown base for a user row: the server-stamped accessAt when present;
   otherwise createdAt for accounts registered <24h ago; otherwise (legacy
   pre-access accounts the backend has not stamped yet) a device-local
   first-seen stamp — mirrors the backend legacy rule (full 24h from first
   post-upgrade read) so a countdown is always shown for pending accounts. */
function cdBaseMs(u){
  if(typeof u.accessAt==="number"&&u.accessAt>0) return u.accessAt;
  var c=u.createdAt?Date.parse(u.createdAt)||0:0;
  if(c>0&&c+86400000>Date.now()) return c;
  if(c>0){
    try{
      var m=JSON.parse(localStorage.getItem("fm_cd_firstseen_v1")||"{}");
      var em=String(u.email||"").toLowerCase();
      if(em&&!m[em]){ m[em]=Date.now(); localStorage.setItem("fm_cd_firstseen_v1",JSON.stringify(m)); }
      if(em&&m[em]) return m[em];
    }catch(e){}
  }
  return c;
}
async function loadDevUsersIntoPanel(){
  var el=$("devUsersListEl"); if(!el) return;
  el.innerHTML="<div class='mut'>Loading users…</div>";
  try{
    var r=await apiFetch("/api/admin/users");
    var rows=((r&&r.users)||[]).map(function(u){
      var ago=u.lastSeen?fmtAgo(u.lastSeen,u.online):"never";
      var nick=u.nickname?(" • “"+esc(u.nickname)+"”"):"";
      var store=u.storeName?(" • "+esc(u.storeName)):"";
      var dot=u.online?"":"⚪ "; /* fmtAgo already prefixes 🟢 when online */
      var acc=u.access||"pending";
      var pill=acc==="paid"?"<span style='padding:1px 7px;border-radius:999px;font-size:11px;font-weight:700;background:#dcfce7;color:#166534'>✅ Paid</span>"
        :acc==="ended"?"<span style='padding:1px 7px;border-radius:999px;font-size:11px;font-weight:700;background:#fef3c7;color:#92400e'>⏸ Ended</span>"
        :acc==="revoked"?"<span style='padding:1px 7px;border-radius:999px;font-size:11px;font-weight:700;background:#fee2e2;color:#991b1b'>🚫 Revoked</span>"
        :"<span style='padding:1px 7px;border-radius:999px;font-size:11px;font-weight:700;background:#e0e7ff;color:#3730a3'>🧪 Pending / Testing</span>";
      var em=esc(u.email||"");
      var cd="";
      /* the developer/admin account is exempt from the access lifecycle — never show a countdown on its row */
      var isDevRow=u.admin||(cloudUser&&cloudUser.admin&&u.email&&String(u.email).toLowerCase()===String(cloudUser.email||"").toLowerCase());
      if(!isDevRow&&acc==="pending"){ var pb=cdBaseMs(u); if(pb&&pb+86400000>Date.now()) cd=" <span class='mut' data-cd-target='"+(pb+86400000)+"' data-cd-label='⏳ Ends in '></span>"; }
      else if(!isDevRow&&acc==="ended"){ var ea=(typeof u.endedAt==="number"&&u.endedAt>0)?u.endedAt:((typeof u.accessAt==="number"&&u.accessAt>0)?u.accessAt:(u.createdAt?Date.parse(u.createdAt)||0:0)); if(ea&&ea+3600000>Date.now()) cd=" <span class='mut' data-cd-target='"+(ea+3600000)+"' data-cd-label='⏳ Revokes in '></span>"; }
      else if(!isDevRow&&acc==="paid"){ cd=" <span class='mut'>⏳ No expiry</span>"; }
      var btns=" <button type='button' class='btn ghost' data-access-btn='paid' data-email='"+em+"' style='padding:2px 8px;font-size:11px'>PAID</button> <button type='button' class='btn ghost' data-access-btn='ended' data-email='"+em+"' style='padding:2px 8px;font-size:11px'>END</button> <button type='button' class='btn ghost' data-access-btn='revoked' data-email='"+em+"' style='padding:2px 8px;font-size:11px'>REMOVE</button>";
      return "<div data-email='"+em+"' style='padding:8px 4px;border-bottom:1px solid #f0f2f5;cursor:pointer' title='I-click para ma-preview'><b>"+esc(u.email||"?")+"</b>"+nick+" <span class='mut'>("+esc(u.provider||"email")+")</span><br><span class='mut'>"+dot+" "+esc(ago)+store+"</span><br>"+pill+cd+btns+"</div>";
    }).join("");
    el.innerHTML="<b>Registered accounts ("+((r&&r.users)?r.users.length:0)+")</b> <span class='mut'>— i-click ang user para ma-preview ang POS niya (parang naka-login sa account niya)</span>"+(rows||"<div class='mut'>No accounts yet.</div>");
    startCountdownTicker();
  }catch(e){ el.innerHTML="<span class='mut'>Users load failed: "+esc((e&&e.message)||String(e))+"</span>"; }
}
var previewMode=null, previewBackup=null;
async function enterUserPreview(email){
  try{
    var r=await apiFetch("/api/admin/user-detail?full=1&email="+encodeURIComponent(email));
    var d=r.full||{};
    if(previewMode) exitUserPreview(true);
    previewBackup={products:state.products,sales:state.sales,settings:state.settings,holds:state.holds,seq:state.seq,shifts:state.shifts,cart:state.cart,discount:state.discount,customer:state.customer};
    previewMode=email;
    state.products=Array.isArray(d.products)?d.products:[];
    state.sales=Array.isArray(d.sales)?d.sales:[];
    state.settings=Object.assign(defaultSettings(), d.settings||{});
    state.holds=Array.isArray(d.holds)?d.holds:[];
    state.shifts=(d.shifts&&typeof d.shifts==="object")?d.shifts:{current:null,history:[]};
    state.seq=(typeof d.seq==="number")?d.seq:state.seq;
    state.cart=[]; state.discount={type:"pct",value:0}; state.customer="";
    var bn=$("previewBannerEl"), be=$("previewEmailEl");
    if(be) be.textContent=email+(d.salesTruncated?" (latest 500 sales shown)":"");
    if(bn) bn.hidden=false;
    if($("storeNameEl")) $("storeNameEl").textContent=state.settings.storeName||"";
    renderAll(); populateCashiers();
    switchTab("pos");
    toast("Previewing "+email+" (read-only)","ok");
  }catch(e){ toast("Preview load failed: "+((e&&e.message)||e),"err"); }
}
function exitUserPreview(silent){
  if(!previewBackup) return;
  state.products=previewBackup.products; state.sales=previewBackup.sales; state.settings=previewBackup.settings;
  state.holds=previewBackup.holds; state.seq=previewBackup.seq; state.shifts=previewBackup.shifts;
  state.cart=previewBackup.cart||[]; state.discount=previewBackup.discount||{type:"pct",value:0}; state.customer=previewBackup.customer||"";
  previewBackup=null; previewMode=null;
  var bn=$("previewBannerEl"); if(bn) bn.hidden=true;
  if($("storeNameEl")&&state.settings) $("storeNameEl").textContent=state.settings.storeName||"";
  saveAll(); renderAll(); populateCashiers();
  if(!silent){ switchTab("dev"); loadDevUsersIntoPanel(); }
}
async function refreshBroadcastStatus(){
  var el=$("devBroadcastNowEl"); if(!el) return;
  try{
    var r=await apiFetch("/api/broadcast");
    el.textContent=(r&&r.active)?("ACTIVE — “"+(r.title||"(no title)")+"” • mode="+(r.mode||"every-open")+" • non-cancelable="+(r.nonCancelable?"yes":"no")+" • deployed "+(r.updatedAt?new Date(r.updatedAt).toLocaleString():"—")):"No active pop-up.";
  }catch(e){ el.textContent="Could not fetch broadcast (backend route not deployed yet?)"; }
}
async function deployBroadcast(){
  var st=$("bcStatusEl"); if(!st) return;
  if(bcDeploying) return; /* double-click guard: one deploy at a time */
  syncBcModeGroup(null);
  /* single-choice mapping (priority if the DOM were ever inconsistent): Non-cancelable > One time > Every open */
  var mode="every-open", nonCancel=false;
  if($("bcNonCancelCheck")&&$("bcNonCancelCheck").checked){ mode="every-open"; nonCancel=true; }
  else if($("bcModeOnceCheck")&&$("bcModeOnceCheck").checked){ mode="one-time"; }
  var payload={title:$("bcTitleInput").value.trim(),message:$("bcMessageInput").value.trim(),btn1:$("bcBtn1Input").value.trim(),btn2:$("bcBtn2Input").value.trim(),mode:mode,nonCancelable:nonCancel};
  if(!payload.title&&!payload.message){ st.textContent="Maglagay muna ng Title o Message."; return; }
  var btn=$("bcDeployBtn"); bcDeploying=true; if(btn) btn.disabled=true;
  st.textContent="Deploying…";
  try{
    var r=await apiFetch("/api/broadcast",{method:"POST",body:payload});
    st.textContent="✅ Pop-up deployed! id="+(r.id||"")+" • mode="+mode+" • non-cancelable="+(nonCancel?"yes":"no");
    broadcastShown=false; pendingBroadcast=null; broadcastRetry=0; refreshBroadcastStatus();
    toast("Broadcast pop-up deployed","ok");
  }catch(e){ st.textContent="❌ Deploy failed: "+((e&&e.message)||e); }
  bcDeploying=false; if(btn) btn.disabled=false;
}
async function clearBroadcast(){
  var st=$("devControlsStatusEl"); if(st) st.textContent="Clearing…";
  try{ await apiFetch("/api/broadcast",{method:"DELETE"}); if(st) st.textContent="✅ Pop-up cleared — wala nang lalabas."; refreshBroadcastStatus(); }
  catch(e){ if(st) st.textContent="❌ Clear failed: "+((e&&e.message)||e); }
}
async function applyAuthResult(r){
  if(r&&r.token) setCloudToken(r.token);
  if(r&&r.user){ cloudUser=r.user; try{ localStorage.setItem("fm_clouduser_v1",JSON.stringify(r.user)); }catch(e){} }
  loadProductsForCurrentAccount(); /* this account's catalogue only (cache or claimed legacy) — before cloud pull/push */
  syncAccountUI();
  startHeartbeat();
  if(cloudUser) await pullCloud(false);
  try{ checkAccessPopup(); }catch(e){}
}
async function cloudSignUp(email,pass){
  if(!email||!pass||pass.length<6){ toast("Enter email and a password of at least 6 characters","err"); return; }
  try{
    var r=await apiFetch("/api/auth/register",{method:"POST",body:{email:email,password:pass}});
    backendOk=true; await applyAuthResult(r); toast("Welcome! Account created and signed in","ok");
  }catch(e){ toast((e&&e.message)||"Register failed","err"); }
}
async function cloudLogin(email,pass){
  if(!email||!pass){ toast("Enter email and password","err"); return; }
  try{
    var r=await apiFetch("/api/auth/login",{method:"POST",body:{email:email,password:pass}});
    backendOk=true; await applyAuthResult(r); toast("Logged in as "+email,"ok");
  }catch(e){ toast((e&&e.message)||"Login failed","err"); }
}
function cloudGoogle(){
  window.location.href=apiBase()+"/api/auth/google?origin="+encodeURIComponent(window.location.origin+window.location.pathname);
}
async function cloudLogout(){
  if(hbTimer){ clearInterval(hbTimer); hbTimer=null; }
  setCloudToken(""); cloudUser=null;
  try{ localStorage.removeItem("fm_clouduser_v1"); }catch(e){}
  state.products=[]; state.cart=[]; state.prodSearch=""; state.invSearch=""; state.catFilter="All"; state.invCat="All"; state.invStock="All"; /* signed out = no products (per-account cache stays for that account's next login) */
  syncAccountUI(); try{ renderAll(); }catch(e){} try{ renderProdGrid(); renderInv(); }catch(e){} /* empty states (incl. "+ Add your first product") must come back after logout */
  toast("Logged out — products hidden until you log in (saved under your account)","ok");
}
async function initCloudAuth(){
  try{
    var m=String(location.hash||"").match(/cloudtoken=([^&]+)/);
    if(m){ setCloudToken(decodeURIComponent(m[1])); try{ history.replaceState(null,"",location.pathname+location.search); }catch(e){} }
    var em=String(location.hash||"").match(/cloudloginerror=([^&]+)/);
    if(em){ var emsg=decodeURIComponent(em[1]); toast(emsg,"err"); try{ history.replaceState(null,"",location.pathname+location.search); }catch(e){} }
  }catch(e){}
  try{ var h=await apiFetch("/api/health"); backendOk=!!(h&&h.ok); }catch(e){ backendOk=false; }
  syncAccountUI();
  if(!backendOk) return;
  if(cloudToken()){
    try{ var me=await apiFetch("/api/auth/me"); cloudUser=me.user; try{ localStorage.setItem("fm_clouduser_v1",JSON.stringify(me.user)); }catch(e){} loadProductsForCurrentAccount(); syncAccountUI(); startHeartbeat(); await pullCloud(false); try{ checkAccessPopup(); }catch(e){} }
    catch(e){ setCloudToken(""); cloudUser=null; try{ localStorage.removeItem("fm_clouduser_v1"); }catch(_e){} state.products=[]; state.cart=[]; syncAccountUI(); try{ renderAll(); }catch(_e2){} }
  }
}
function dataUrlToBlob(du){
  var m=String(du).match(/^data:([^;]+);base64,(.*)$/); if(!m) return null;
  try{ var bin=atob(m[2]); var arr=new Uint8Array(bin.length); for(var i=0;i<bin.length;i++) arr[i]=bin.charCodeAt(i); return new Blob([arr],{type:m[1]}); }catch(e){ return null; }
}
async function uploadProductPhoto(du){
  if(!cloudUser||String(du).indexOf("data:")!==0) return du;
  try{
    var r=await apiFetch("/api/upload",{method:"POST",body:{dataUrl:du}});
    if(r&&r.url) return r.url;
    return du;
  }catch(e){ console.warn("photo upload failed, keeping local copy",e); toast("Cloud photo upload failed — photo saved on this device only","err"); return du; }
}
async function migratePhotosToCloud(){
  if(!cloudUser){ toast("Login first","err"); return; }
  var total=0; state.products.forEach(function(p){ if(p.photo&&String(p.photo).indexOf("data:")===0) total++; });
  if(!total){ toast("No local photos to migrate","ok"); return; }
  toast("Uploading "+total+" photo(s) to cloud…");
  var n=0;
  for(var i=0;i<state.products.length;i++){ var p=state.products[i]; if(p.photo&&String(p.photo).indexOf("data:")===0){ p.photo=await uploadProductPhoto(p.photo); n++; } }
  saveAll(); renderAll(); toast("Migrated "+n+" photo(s) to cloud storage","ok"); syncAccountUI("Photos migrated to cloud: "+n);
}
/* Presence heartbeat: while signed in, ping /api/auth/me every minute so the
   server records last-seen (shown as online / "N min ago" in developer tools). */
var hbTimer=null;
function startHeartbeat(){
  if(hbTimer) return;
  hbTimer=setInterval(function(){ if(cloudToken()){ apiFetch("/api/auth/me").catch(function(){}); } },60000);
}
function fmtAgo(ts,online){
  if(!ts) return "never seen";
  if(online) return "🟢 online now";
  var s=Math.max(0,Math.floor((Date.now()-ts)/1000));
  if(s<90) return "🟢 online now";
  var m=Math.floor(s/60); if(m<60) return m+" min ago";
  var h=Math.floor(m/60); if(h<24) return h+" h ago";
  return Math.floor(h/24)+" d ago";
}
async function loadDevUsers(){
  var el=$("accDevUsersEl"); if(!el) return;
  if(!isLoggedIn()){ el.innerHTML='<span class="mut">Log in first with the developer/owner account.</span>'; return; }
  el.innerHTML='<span class="mut">Loading…</span>';
  try{
    var r=await apiFetch("/api/admin/users");
    var list=(r&&r.users)||[];
    if(!list.length){ el.innerHTML='<span class="mut">No registered users yet.</span>'; return; }
    el.innerHTML=list.map(function(u){
      var when=u.createdAt?(" • joined "+String(u.createdAt).slice(0,10)):"";
      return '<div style="padding:4px 0;border-bottom:1px solid #f0f2f5"><b>'+esc(u.email||"?")+'</b> <span class="mut">('+esc(u.provider||"email")+')</span><br><span class="mut">'+fmtAgo(u.lastSeen,u.online)+when+"</span></div>";
    }).join("");
  }catch(e){ el.innerHTML='<span style="color:#b91c1c">⚠ '+esc((e&&e.message)||"Failed to load")+"</span>"; }
}

/* seed catalogue (store defaults for fresh devices) */
var SEED_PHOTOS={};
function seedProducts(){
  return [];
}

/* bump when seedProducts() gains items: existing installs auto-receive missing SKUs */
var SEED_VERSION=4;
function mergeSeedProducts(){
  if(!cloudUid()) return; /* signed out: no products, no seeding */
  try{
    var v=null; try{v=JSON.parse(localStorage.getItem(LS.seedver));}catch(e){}
    if(v>=SEED_VERSION) return;
    var seeds=seedProducts(), have={}, added=0;
    state.products.forEach(function(p){ have[String(p.sku)]=true; });
    seeds.forEach(function(p){ if(!have[String(p.sku)]){ state.products.push(p); added++; } });
    try{localStorage.setItem(LS.seedver,JSON.stringify(SEED_VERSION));}catch(e){}
    if(added>0){ saveAll(); try{toast("Catalogue updated: "+added+" new product"+(added>1?"s":"")+" added","ok");}catch(e){} }
  }catch(e){}
}
function defaultSettings(){
  var r=(typeof root!=="undefined")?root:(window.root||{});
  return {
    storeName:(r.storeName&&String(r.storeName.evaluateItem||r.storeName))||"DANSOFT",
    address:"123 Rizal Avenue, Quezon City, Metro Manila",
    phone:"(02) 8123-4567",
    taxRate:0, currency:"₱", // 0 = tax OFF by default (set a rate in Settings to enable)
    footer:"Thank you for shopping with us!\nNo refund without receipt • 7 days",
    cashiers:["Cashier"], cashier:"Cashier", cashierNickname:"", voidPin:"", qrImage:""
  };
}

/* ---------- state ---------- */
var state={ products:[], sales:[], settings:null, holds:[], seq:1001,
  cart:[], discount:{type:"pct",value:0}, payMethod:"Cash", customer:"",
  catFilter:"All", prodSearch:"", invSearch:"", invCat:"All", invStock:"All",
  editingId:null, labelQty:{}, receiptFilter:"", quickScan:true, scanLog:[], scanMode:"camera", cameraFacing:"user", viewMode:"desktop",
  shifts:{current:null,history:[]} };
function saveAll(){ if(previewMode) return; /* developer UI preview: preview data is never persisted (local, kv, or cloud) */ persistProductsLocal(); Store.writeLocal(LS.sales,state.sales); Store.writeLocal(LS.settings,state.settings); Store.writeLocal(LS.holds,state.holds); Store.writeLocal(LS.seq,state.seq); Store.writeLocal(LS.shifts,state.shifts); Store.pushKv(); scheduleCloudPush(); }

/* ---------- view mode (mobile / desktop / auto) ---------- */
function readViewMode(){
  try{
    if(window.__FORCE_VIEW==="mobile"||window.__FORCE_VIEW==="desktop") return window.__FORCE_VIEW;
    var m=String(location.search||"").match(/[?&]view=(mobile|desktop)\b/);
    if(m){ try{localStorage.setItem("fm_viewmode_v1",m[1]);}catch(e){} return m[1]; }
    var s=null; try{s=localStorage.getItem("fm_viewmode_v1");}catch(e){}
    try{
      /* one-time migration: desktop is the default view — devices stuck on an
         old stored mobile/auto preference switch back to desktop once.
         Explicit choices made afterwards (Settings chips / ?view=) still persist. */
      if(localStorage.getItem("fm_viewmode_default_v2")==null){
        localStorage.setItem("fm_viewmode_default_v2","1");
        localStorage.setItem("fm_viewmode_v1","desktop");
        return "desktop";
      }
    }catch(e){}
    return (s==="mobile"||s==="auto")?s:"desktop";
  }catch(e){ return "desktop"; }
}
function applyViewMode(m){
  state.viewMode=(m==="mobile"||m==="auto")?m:"desktop";
  try{ document.body.setAttribute("data-view",state.viewMode); }catch(e){}
  syncViewButtons();
  fitDesktopZoom();
}
function setViewMode(m){
  var v=(m==="mobile"||m==="auto")?m:"desktop";
  try{localStorage.setItem("fm_viewmode_v1",v);}catch(e){}
  applyViewMode(v);
}
function syncViewButtons(){
  var m=state.viewMode||"desktop";
  [["viewAutoBtn","auto"],["viewMobileBtn","mobile"],["viewDesktopBtn","desktop"]].forEach(function(p){
    var b=$(p[0]); if(b) b.classList.toggle("active",m===p[1]);
  });
}
/* shrink the wide desktop layout to fit narrow screens (phones) so the
   whole desktop view fits centered with no sideways scrolling; pinch-zoom still works */
function fitDesktopZoom(){
  try{
    var desk=(state.viewMode||"desktop")==="desktop";
    var w=window.innerWidth||0;
    var z=(desk&&w>0&&w<1100)?(w/1100):1;
    z=Math.max(0.25,Math.min(1,z));
    document.body.style.zoom=(z===1?"":String(Math.round(z*1000)/1000));
  }catch(e){}
}
/* mobile bottom-sheet cart (mobile file / ?view=mobile only) */
function isMobileView(){ return (state.viewMode||"desktop")==="mobile"; }
function setSheet(open){
  var want=(open===undefined)?!document.body.classList.contains("sheet-open"):!!open;
  document.body.classList.toggle("sheet-open",want);
  var a=$("cartBarActionEl"); if(a) a.textContent=want?"Close":"View sale \u2192";
}

/* ---------- tabs ---------- */
function switchTab(name){ $$(".tabBtn").forEach(function(b){ b.classList.toggle("active", b.dataset.tab===name); }); $$(".view").forEach(function(v){ v.classList.toggle("active", v.id==="view-"+name); }); var cb=$("cartBarEl"); if(cb) cb.classList.toggle("show", name==="pos"); if(name==="dash") renderDash(); if(name==="receipts") renderReceipts(); if(name==="barcodes") renderBarcodeTab(); if(name==="reports") renderReports(); try{setSheet(false);}catch(e){} window.scrollTo({top:0}); }

/* ---------- POS ---------- */
function findBySku(sku){ sku=String(sku).trim(); return state.products.find(function(p){ return p.sku===sku; })||null; }
function soldQty(sku){ var n=0; state.sales.forEach(function(s){ if(s.voided) return; s.items.forEach(function(it){ if(it.sku===sku) n+=it.qty; }); }); return n; }
function cartQty(sku){ var l=state.cart.find(function(c){return c.sku===sku;}); return l?l.qty:0; }
function badgeDefaults(){ return {text:"NEW", color:"#ec4899"}; }
function badgeColor(p){
  var c=String((p&&p.badgeColor)||"").trim();
  if(/^#[0-9a-fA-F]{3}$/.test(c)) c="#"+c[1]+c[1]+c[2]+c[2]+c[3]+c[3];
  return /^#[0-9a-fA-F]{6}$/.test(c)?c:badgeDefaults().color;
}
/* Font color for a badge: black text on light badge colors, white on dark ones */
function badgeFontColor(p){
  var c=badgeColor(p);
  var r=parseInt(c.slice(1,3),16), g=parseInt(c.slice(3,5),16), b=parseInt(c.slice(5,7),16);
  var lum=(299*r+587*g+114*b)/1000;
  return lum>165?"#111827":"#ffffff";
}
function badgeText(p){
  var t=String((p&&p.badgeText)||"").trim().slice(0,12);
  return t||badgeDefaults().text;
}
function showBadge(p, sold){
  if(!p||p.noBadge) return false; /* explicit "No badge" — never shown */
  if(p.stock<=0||p.stock<=p.low) return false;
  if(sold<=0) return true;
  return String(p.badgeText||"").trim().length>0;
}
function iconHTML(p, style, emPx){
  if(p&&p.photo) return '<img src="'+p.photo+'" alt="" style="'+(style||"width:34px;height:34px;object-fit:cover;border-radius:9px;vertical-align:middle")+'">';
  return '<span style="font-size:'+(emPx||30)+'px;line-height:1">🛒</span>';
}
function fileToPhotoDataURL(file, cb){
  if(!file||!file.type||file.type.indexOf("image/")!==0){ toast("Please choose an image file","err"); cb(null); return; }
  var rd=new FileReader();
  rd.onload=function(){
    var img=new Image();
    img.onload=function(){
      try{
        var max=384, w=img.width, h=img.height, s=Math.min(1, max/Math.max(w,h));
        w=Math.max(1,Math.round(w*s)); h=Math.max(1,Math.round(h*s));
        var c=document.createElement("canvas"); c.width=w; c.height=h;
        c.getContext("2d").drawImage(img,0,0,w,h);
        cb(c.toDataURL("image/jpeg",0.78));
      }catch(e){ toast("Could not read that image","err"); cb(null); }
    };
    img.onerror=function(){ toast("Could not read that image","err"); cb(null); };
    img.src=rd.result;
  };
  rd.onerror=function(){ toast("Could not read that image","err"); cb(null); };
  rd.readAsDataURL(file);
}
/* QR PH payment image: kept sharp (up to 1000px, PNG stays PNG) so customer
   wallet apps can scan it; uploaded to cloud storage when signed in. */
function fileToQrImageDataURL(file, cb){
  if(!file||!file.type||file.type.indexOf("image/")!==0){ toast("Please choose an image file","err"); cb(null); return; }
  var rd=new FileReader();
  rd.onload=function(){
    var img=new Image();
    img.onload=function(){
      try{
        var max=1000, w=img.width, h=img.height, s=Math.min(1,max/Math.max(w,h));
        w=Math.max(1,Math.round(w*s)); h=Math.max(1,Math.round(h*s));
        var c=document.createElement("canvas"); c.width=w; c.height=h;
        var ctx=c.getContext("2d"); ctx.fillStyle="#ffffff"; ctx.fillRect(0,0,w,h); ctx.drawImage(img,0,0,w,h);
        cb(file.type.indexOf("png")>=0?c.toDataURL("image/png"):c.toDataURL("image/jpeg",0.92));
      }catch(e){ toast("Could not read that image","err"); cb(null); }
    };
    img.onerror=function(){ toast("Could not read that image","err"); cb(null); };
    img.src=rd.result;
  };
  rd.onerror=function(){ toast("Could not read that image","err"); cb(null); };
  rd.readAsDataURL(file);
}
function processQrFile(file, done){
  fileToQrImageDataURL(file,function(du){
    if(!du){ done(null); return; }
    uploadProductPhoto(du).then(function(v){ done(v||du); });
  });
}
var qrDraftValue="", qrDraftDirty=false;
function syncSettingsQrPreview(){
  var im=$("sQrImgEl"); if(!im) return;
  if(qrDraftValue){ im.src=qrDraftValue; im.style.display="block"; } else { im.removeAttribute("src"); im.style.display="none"; }
}
var pendingPhoto=null;
function addToCart(sku, qty){
  qty=qty||1; var p=findBySku(sku);
  if(!p){ toast("No product with barcode "+sku,"err"); beep(false); return false; }
  if(p.stock<=0){ toast(p.name+" is out of stock","err"); beep(false); return false; }
  var line=state.cart.find(function(c){return c.sku===sku;});
  var cur=line?line.qty:0;
  if(cur+qty>p.stock){ toast("Only "+p.stock+" in stock","err"); beep(false); return false; }
  if(line) line.qty+=qty; else state.cart.push({sku:p.sku,qty:qty});
  renderCart(); beep(true); return true;
}
function calcTotals(){
  var sub=0; state.cart.forEach(function(c){ var p=findBySku(c.sku); if(p) sub+=p.price*c.qty; });
  sub=Math.round(sub*100)/100;
  var d=0, noTax=false;
  if(state.discount.type==="scpwd"){ d=sub*0.20; d=Math.min(d,sub); noTax=true; }
  else if(state.discount.value>0){ d = state.discount.type==="pct" ? sub*(Number(state.discount.value)/100) : Number(state.discount.value); d=Math.min(d,sub); }
  d=Math.round(d*100)/100;
  var taxable=sub-d; var tax=noTax?0:Math.round(taxable*((Number(state.settings.taxRate)||0)/100)*100)/100;
  return {sub:sub, disc:d, tax:tax, total:Math.round((taxable+tax)*100)/100};
}
function renderCats(){
  var cats=["All"].concat(Array.from(new Set(state.products.map(function(p){return p.cat;}))));
  var ctn=$("catChipsCtn"); ctn.innerHTML="";
  cats.forEach(function(c){
    var b=document.createElement("button"); b.className="chip"+(state.catFilter===c?" active":""); b.textContent=c;
    b.onclick=function(){ state.catFilter=c; renderCats(); renderProdGrid(); }; ctn.appendChild(b);
  });
}
function renderProdGrid(){
  var q=state.prodSearch.toLowerCase();
  var list=state.products.filter(function(p){
    var okC=state.catFilter==="All"||p.cat===state.catFilter;
    var okQ=!q||p.name.toLowerCase().indexOf(q)>=0||p.sku.indexOf(q)>=0;
    return okC&&okQ;
  });
  $("prodCountEl").textContent=list.length+" items";
  var g=$("prodGridEl"); g.innerHTML="";
  if(!list.length){
    if(!state.products.length){
      g.innerHTML='<div style="grid-column:1/-1;width:100%;padding:32px 18px;text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:center"><b>No products yet</b><div class="mut small" style="margin:6px 0 12px">Add your own products to start selling.<br>Tip: you can also import them via Inventory → Import CSV.</div><button class="btn" id="emptyAddBtn" type="button">＋ Add your first product</button></div>';
      var eb=$("emptyAddBtn"); if(eb) eb.onclick=function(){ openProductModal(null); };
    } else {
      g.innerHTML='<div class="mut small" style="grid-column:1/-1;width:100%;padding:32px 18px;text-align:center">No products match. Try another search or add it in Inventory.</div>';
    }
    return;
  }
  list.forEach(function(p){
    var sold=soldQty(p.sku);
    var d=document.createElement("div"); d.className="prod";
    var badge=p.stock<=0?'<div class="pSoldOut">SOLD OUT</div>'
      :(p.stock<=p.low?'<span class="pBadge">LOW STOCK</span>'
      :(showBadge(p,sold)?'<span class="pBadge new" style="background:'+esc(badgeColor(p))+';color:'+badgeFontColor(p)+'">'+esc(badgeText(p))+'</span>':""));
    d.innerHTML='<div class="pImg">'+(p.photo?'<img class="phImg" src="'+p.photo+'" alt="">':"🛒")+badge+'</div>'+
      '<div class="pBody"><div class="pName">'+esc(p.name)+'</div>'+
      '<div class="pRow"><span><span class="pPrice">'+esc(money(p.price))+'</span> <span class="pUnit">/'+esc(p.unit)+'</span></span><button class="pAdd" aria-label="Add to cart">+</button></div>'+
      '<div class="pMeta"><span class="pSold">'+(sold>0?('🔥 '+sold+' sold'):'✨ New')+'</span><span>'+p.stock+' left</span></div>'+
      '<div class="pSku mono">'+esc(p.sku)+'</div></div>';
    d.onclick=function(){ addToCart(p.sku,1); };
    d.querySelector(".pAdd").onclick=function(e){ e.stopPropagation(); addToCart(p.sku,1); };
    g.appendChild(d);
  });
}
function renderCart(){
  var box=$("cartItemsEl"); box.innerHTML="";
  $("cartEmptyEl").style.display=state.cart.length?"none":"block";
  state.cart.forEach(function(c){
    var p=findBySku(c.sku); if(!p) return;
    var row=document.createElement("div"); row.className="cartRow";
    row.innerHTML='<div style="display:flex;gap:8px;align-items:center">'+iconHTML(p)+'<div><div class="t">'+esc(p.name)+'</div><div class="u">'+esc(money(p.price))+' each • <span class="mono">'+esc(p.sku)+'</span></div></div></div>';
    var right=document.createElement("div"); right.className="row";
    var q=document.createElement("div"); q.className="qty";
    var minus=document.createElement("button"); minus.textContent="−";
    minus.onclick=function(){ c.qty--; if(c.qty<=0) state.cart=state.cart.filter(function(x){return x!==c;}); renderCart(); };
    var qb=document.createElement("b"); qb.textContent=c.qty;
    var plus=document.createElement("button"); plus.textContent="+";
    plus.onclick=function(){ if(c.qty+1>p.stock){toast("Only "+p.stock+" in stock","err");return;} c.qty++; renderCart(); };
    var lt=document.createElement("b"); lt.textContent=money(p.price*c.qty); lt.style.minWidth="64px"; lt.style.textAlign="right";
    var rm=document.createElement("button"); rm.className="iconBtn"; rm.textContent="✕";
    rm.onclick=function(){ state.cart=state.cart.filter(function(x){return x!==c;}); renderCart(); };
    q.appendChild(minus); q.appendChild(qb); q.appendChild(plus);
    right.appendChild(q); right.appendChild(lt); right.appendChild(rm);
    row.appendChild(right); box.appendChild(row);
  });
  var t=calcTotals();
  $("subtotalEl").textContent=money(t.sub);
  $("discountEl").textContent="−"+money(t.disc);
  var isSc=state.discount.type==="scpwd";
  $("taxLabelEl").textContent=isSc?"Tax (SC/PWD exempt)":"Tax ("+((Number(state.settings.taxRate)||0))+"%)";
  var dv=$("discValInput"); if(dv) dv.disabled=isSc;
  $("taxEl").textContent=money(t.tax);
  $("totalEl").textContent=money(t.total);
  $("chargeBtn").textContent="Charge "+money(t.total);
  var tendered=Number($("tenderedInput").value)||0;
  var ch=tendered-t.total;
  $("changeEl").textContent=tendered>0?money(Math.max(0,ch)):"—";
  $("changeEl").style.color=ch<0?"#b91c1c":"#9d174d";
  renderHolds(); syncPayButtons();
  var cc=$("cartBarCountEl"); if(cc){ var cqn=cartLineQty(); cc.textContent=cqn+(cqn===1?" item":" items"); }
  var cbt=$("cartBarTotalEl"); if(cbt) cbt.textContent=money(t.total);
}
function renderHolds(){
  var c=$("holdsRowCtn"); if(!c) return; c.innerHTML="";
  if(!state.holds.length){ c.innerHTML='<span class="mut small">No held orders.</span>'; return; }
  state.holds.forEach(function(h){
    var b=document.createElement("button"); b.className="iconBtn";
    b.textContent="▶ "+(h.customer||"Order")+" ("+h.cart.length+" lines)";
    b.onclick=function(){ if(state.cart.length&&!confirm("Replace current cart with held order?")) return;
      state.cart=h.cart; state.discount=h.discount||{type:"pct",value:0}; state.customer=h.customer||"";
      $("cartCustomerInput").value=state.customer; state.holds=state.holds.filter(function(x){return x.id!==h.id;});
      saveAll(); renderCart(); toast("Held order resumed"); };
    var del=document.createElement("button"); del.className="iconBtn"; del.textContent="✕";
    del.onclick=function(){ state.holds=state.holds.filter(function(x){return x.id!==h.id;}); saveAll(); renderHolds(); };
    var s=document.createElement("span"); s.className="row"; s.appendChild(b); s.appendChild(del); c.appendChild(s);
  });
}
function holdCart(){
  if(!state.cart.length){ toast("Cart is empty","err"); return; }
  state.holds.push({id:"H"+Date.now(), time:Date.now(), cart:JSON.parse(JSON.stringify(state.cart)), discount:Object.assign({},state.discount), customer:state.customer});
  state.cart=[]; state.discount={type:"pct",value:0}; $("discTypeSelect").value="pct"; $("discValInput").value="0"; $("discValInput").disabled=false; saveAll(); renderCart(); toast("Order held");
}
function completeSale(){
  if(previewMode){ toast("Preview mode (read-only) — makikita lang ang POS ng user dito, hindi puwedeng magbenta","err"); return; }
  if(!state.cart.length){ toast("Cart is empty","err"); return; }
  if(state.cart.some(function(c){ return !findBySku(c.sku); })){ state.cart=state.cart.filter(function(c){ return !!findBySku(c.sku); }); renderCart(); toast("Some cart items are not in the current catalogue — removed. Please log in to see your products.","err"); return; }
  var t=calcTotals();
  var tendered=state.payMethod==="Cash"?(Number($("tenderedInput").value)||0):t.total;
  if(state.payMethod==="Cash"&&tendered<t.total-0.001){ toast("Tendered amount is short","err"); beep(false); return; }
  var id="FM-"+(state.seq++);
  var items=state.cart.map(function(c){ var p=findBySku(c.sku); return {sku:p.sku,name:p.name,price:p.price,cost:p.cost||0,qty:c.qty,emoji:p.emoji}; });
  items.forEach(function(it){ var p=findBySku(it.sku); if(p) p.stock=Math.max(0,p.stock-it.qty); });
  var sale={id:id,ts:Date.now(),items:items,subtotal:t.sub,discount:t.disc,discType:state.discount.type,tax:t.tax,total:t.total,
    payMethod:state.payMethod,tendered:tendered,change:Math.max(0,tendered-t.total),customer:state.customer,cashier:state.settings.cashier||"Cashier",payRef:state.pendingPayRef||"",
    shiftId:(state.shifts.current&&state.shifts.current.id)||""};
  state.pendingPayRef="";
  state.sales.unshift(sale);
  state.cart=[]; state.discount={type:"pct",value:0}; $("discTypeSelect").value="pct"; $("discValInput").value="0"; $("discValInput").disabled=false; $("tenderedInput").value="";
  saveAll(); renderCart(); renderProdGrid(); renderInv(); renderDash(); renderReports();
  showReceipt(sale, true);
  try{setSheet(false);}catch(e){}
  toast("Sale "+id+" complete","ok");
}

/* ---------- receipts ---------- */
function receiptHTML(s){
  var st=state.settings;
  var rows=s.items.map(function(it){
    return '<tr><td>'+esc(it.name)+'<br><span style="opacity:.7">'+it.qty+' × '+esc(money(it.price))+'</span></td><td class="r">'+esc(money(it.price*it.qty))+'</td></tr>';
  }).join("");
  return '<div class="receipt"><div class="c"><div style="font-size:17px;font-weight:900">'+esc(st.storeName)+'</div>'+
    '<div>'+esc(st.address)+'</div><div>'+esc(st.phone)+'</div></div><hr>'+
    '<div>Receipt: <b>'+esc(s.id)+'</b><br>'+esc(todayStr(s.ts))+'<br>'+(s.customer?('Customer: '+esc(s.customer)+'<br>'):"")+'Cashier: '+esc(s.cashier)+'</div><hr>'+
    '<table>'+rows+'</table><hr>'+
    '<table><tr><td>Subtotal</td><td class="r">'+esc(money(s.subtotal))+'</td></tr>'+
    '<tr><td>'+(s.discType==="scpwd"?"SC/PWD 20%":"Discount")+'</td><td class="r">−'+esc(money(s.discount))+'</td></tr>'+
    '<tr><td>Tax ('+esc(String(st.taxRate))+'%)</td><td class="r">'+esc(money(s.tax))+'</td></tr>'+
    '<tr><td style="font-size:16px;font-weight:900">TOTAL</td><td class="r" style="font-size:16px;font-weight:900">'+esc(money(s.total))+'</td></tr>'+
    '<tr><td>Paid ('+esc(s.payMethod)+')</td><td class="r">'+esc(money(s.tendered))+'</td></tr>'+
    (s.payRef?'<tr><td>Ref</td><td class="r">'+esc(s.payRef)+'</td></tr>':'')+
    '<tr><td>Change</td><td class="r">'+esc(money(s.change))+'</td></tr></table><hr>'+
    '<div class="c"><svg id="__rcpt_bar"></svg><div>'+esc(s.id)+'</div><div style="white-space:pre-line;margin-top:6px">'+esc(st.footer)+'</div></div></div>';
}
function drawReceiptBarcode(){
  try{ var svg=document.querySelector("#receiptViewEl svg, #successReceiptEl svg, #printAreaEl svg");
    if(svg&&window.JsBarcode){ window.JsBarcode(svg, (window._lastReceiptId||"FM-1001"), {format:"CODE128",width:1.6,height:44,displayValue:false,margin:4}); }
  }catch(e){}
}
function showReceipt(sale, isSuccess){
  window._lastReceiptId=sale.id;
  var html=receiptHTML(sale);
  if(isSuccess){ $("successReceiptEl").innerHTML=html; openOv("overlaySuccessModal"); }
  else { $("receiptViewEl").innerHTML=html; openOv("overlayReceiptModal"); }
  drawReceiptBarcode();
  setTimeout(drawReceiptBarcode,60);
}
function printCurrentReceipt(){
  var html=window._lastReceiptHTML||$("receiptViewEl").innerHTML||$("successReceiptEl").innerHTML;
  window._lastReceiptHTML=html;
  $("printAreaEl").innerHTML=html;
  setTimeout(function(){ drawReceiptBarcode(); },30);
  setTimeout(function(){ window.print(); },180);
}
function doVoid(s){
  if(previewMode){ toast("Preview mode (read-only)","err"); return; }
  s.voided=true; s.items.forEach(function(it){ var p=findBySku(it.sku); if(p) p.stock+=it.qty; });
  saveAll(); renderReceipts(); renderProdGrid(); renderInv(); renderDash(); renderReports(); toast("Sale voided + restocked");
}
var pinResolve=null;
function askPin(reason){
  return new Promise(function(res){
    pinResolve=res;
    $("pinPromptEl").textContent=reason||"Enter the manager PIN to continue.";
    $("pinInput").value=""; $("pinErrEl").hidden=true;
    openOv("overlayPinModal");
    setTimeout(function(){ $("pinInput").focus(); },120);
  });
}
function closePin(ok){ $("overlayPinModal").classList.remove("open"); var r=pinResolve; pinResolve=null; if(r) r(!!ok); }
function renderReceipts(){
  var q=(state.receiptFilter||"").toLowerCase();
  var list=state.sales.filter(function(s){ return !q||s.id.toLowerCase().indexOf(q)>=0||(s.customer||"").toLowerCase().indexOf(q)>=0; });
  var today=dayKey(Date.now());
  var tSales=state.sales.filter(function(s){return dayKey(s.ts)===today;});
  var tSum=tSales.reduce(function(a,s){return a+s.total;},0);
  $("receiptSummaryEl").innerHTML='<span class="tag green">Today: '+esc(money(tSum))+' • '+tSales.length+' sales</span> <span class="tag grey">All time: '+state.sales.length+' receipts</span>';
  var box=$("receiptListEl"); box.innerHTML="";
  if(!list.length){ box.innerHTML='<div class="mut small pad">No receipts yet. Complete a sale in Checkout.</div>'; return; }
  list.slice(0,120).forEach(function(s){
    var d=document.createElement("div"); d.className="card pad"; d.style.marginBottom="8px";
    d.innerHTML='<div class="row"><b class="mono">'+esc(s.id)+'</b><span class="tag blue">'+esc(s.payMethod)+'</span>'+(s.voided?'<span class="tag red">VOIDED</span>':'<span class="tag green">'+esc(money(s.total))+'</span>')+'<span class="mut small">'+esc(todayStr(s.ts))+(s.customer?" • "+esc(s.customer):"")+'</span><span style="margin-left:auto" class="row"></span></div>'+
      '<div class="mut small">'+s.items.map(function(i){return esc(i.qty+"× "+i.name);}).join(" • ")+'</div>';
    var act=d.querySelector(".row .row");
    var vb=document.createElement("button"); vb.className="iconBtn"; vb.textContent="🧾 View";
    vb.onclick=function(){ window._lastReceiptId=s.id; window._lastReceiptHTML=receiptHTML(s); $("receiptViewEl").innerHTML=window._lastReceiptHTML; openOv("overlayReceiptModal"); drawReceiptBarcode(); setTimeout(drawReceiptBarcode,60); };
    var vd=document.createElement("button"); vd.className="iconBtn"; vd.textContent="↩ Void"; vd.disabled=!!s.voided;
    vd.onclick=function(){
      if(!confirm("Void "+s.id+" and restock items?")) return;
      if(state.settings.voidPin){ askPin("Enter the void PIN to void "+s.id+".").then(function(ok){ if(ok) doVoid(s); }); }
      else doVoid(s);
    };
    act.appendChild(vb); act.appendChild(vd);
    box.appendChild(d);
  });
}

/* ---------- inventory ---------- */
function invCats(){ return ["All"].concat(Array.from(new Set(state.products.map(function(p){return p.cat;})))); }
/* drag reorder: starts immediately on the handle; row floats with the pointer/finger */
var invDragInfo=null;
function attachInvDrag(hd,tr){
  hd.addEventListener("pointerdown",function(e){
    e.preventDefault();
    var tb=$("invTableBodyEl"); if(!tb) return;
    var sibs=Array.prototype.slice.call(tb.querySelectorAll("tr[data-sku]")).filter(function(r){return r!==tr;});
    invDragInfo={hd:hd,tr:tr,id:e.pointerId,startY:e.clientY,moved:false,sibs:sibs,idx:-1};
    try{ hd.setPointerCapture(e.pointerId); }catch(err){}
    tr.classList.add("invDragging");
    if(e.pointerType&&e.pointerType!=="mouse"){ try{ if(navigator.vibrate) navigator.vibrate(15); }catch(err2){} }
  });
  hd.addEventListener("pointermove",function(e){
    var d=invDragInfo; if(!d||d.id!==e.pointerId) return;
    var dy=e.clientY-d.startY;
    if(Math.abs(dy)>4) d.moved=true;
    if(!d.moved) return;
    d.tr.style.position="relative"; d.tr.style.zIndex="5";
    d.tr.style.transform="translateY("+dy+"px)";
    d.tr.style.boxShadow="0 10px 24px rgba(0,0,0,.25)";
    var idx=d.sibs.length, over=null;
    for(var i=0;i<d.sibs.length;i++){ var r=d.sibs[i].getBoundingClientRect(); if(e.clientY<r.top+r.height/2){ idx=i; over=d.sibs[i]; break; } }
    d.idx=idx;
    d.sibs.forEach(function(r){ r.classList.toggle("invDragOver",r===over); });
    d.hd.classList.add("ready");
  });
  function endDrag(e,cancelled){
    var d=invDragInfo; if(!d||(e&&d.id!==e.pointerId)) return;
    var trEl=d.tr, sibs=d.sibs, idx=d.idx;
    d.hd.classList.remove("ready"); trEl.classList.remove("invDragging");
    sibs.forEach(function(r){ r.classList.remove("invDragOver"); });
    trEl.style.transform=""; trEl.style.position=""; trEl.style.zIndex=""; trEl.style.boxShadow="";
    var doApply=d.moved&&!cancelled&&idx>=0;
    invDragInfo=null;
    if(doApply){
      var tb=$("invTableBodyEl");
      if(tb){ if(idx>=sibs.length) tb.appendChild(trEl); else tb.insertBefore(trEl,sibs[idx]); }
      applyInvDomOrder();
    }
  }
  hd.addEventListener("pointerup",function(e){ endDrag(e,false); });
  hd.addEventListener("pointercancel",function(e){ endDrag(e,true); });
}
function applyInvDomOrder(){
  var tb=$("invTableBodyEl"); if(!tb) return;
  var order=Array.prototype.slice.call(tb.querySelectorAll("tr[data-sku]")).map(function(r){return String(r.getAttribute("data-sku"));});
  if(order.length<2) return;
  var bySku={}; state.products.forEach(function(p){ bySku[String(p.sku)]=p; });
  var visible={}; order.forEach(function(s){ visible[s]=true; });
  var queue=order.slice(), next=[];
  state.products.forEach(function(p){ next.push(visible[String(p.sku)]&&queue.length?bySku[String(queue.shift())]:p); });
  state.products=next;
  saveAll();
  renderInv(); renderProdGrid(); renderLabelPicker();
  toast("Order saved","ok");
}
function renderInv(){
  var sel=$("invCatSelect"); var cur=state.invCat;
  var tx=$("invTaxInput"); if(tx&&document.activeElement!==tx) tx.value=state.settings.taxRate;
  sel.innerHTML=""; invCats().forEach(function(c){ var o=document.createElement("option"); o.value=c; o.textContent=c; sel.appendChild(o); }); sel.value=cur;
  var q=state.invSearch.toLowerCase();
  var list=state.products.filter(function(p){
    var okC=state.invCat==="All"||p.cat===state.invCat;
    var okS=state.invStock==="All"||(state.invStock==="Low"&&p.stock>0&&p.stock<=p.low)||(state.invStock==="Out"&&p.stock<=0)||(state.invStock==="OK"&&p.stock>p.low);
    var okQ=!q||p.name.toLowerCase().indexOf(q)>=0||p.sku.indexOf(q)>=0||p.cat.toLowerCase().indexOf(q)>=0;
    return okC&&okS&&okQ;
  });
  var val=state.products.reduce(function(a,p){return a+p.cost*p.stock;},0);
  var low=state.products.filter(function(p){return p.stock<=p.low;}).length;
  $("invStatsEl").innerHTML='<span class="tag grey">'+state.products.length+' SKUs</span> <span class="tag blue">Stock value (cost): '+esc(money(val))+'</span> <span class="tag '+(low?'amber':'green')+'">'+low+' low/out</span>';
  var tb=$("invTableBodyEl"); tb.innerHTML="";
  list.forEach(function(p){
    var tr=document.createElement("tr"); tr.setAttribute("data-sku",p.sku);
    var status=p.stock<=0?'<span class="tag red">OUT</span>':(p.stock<=p.low?'<span class="tag amber">LOW</span>':'<span class="tag green">OK</span>');
    tr.innerHTML='<td><div style="display:flex;align-items:center;justify-content:center"><span class="invDrag" title="Drag to reorder">⋮⋮</span><span class="invMoveBtns"><button type="button" class="iconBtn" data-mv="-1" title="Move up">▲</button><button type="button" class="iconBtn" data-mv="1" title="Move down">▼</button></span></div></td><td><div style="display:flex;gap:8px;align-items:center">'+iconHTML(p,"width:40px;height:40px;object-fit:cover;border-radius:10px",30)+'<div><b>'+esc(p.name)+'</b><br><span class="mut small mono">'+esc(p.sku)+'</span></div></div></td><td>'+esc(p.cat)+'</td>'+
      '<td><b>'+esc(money(p.price))+'</b><br><span class="mut small">'+esc(money(p.cost))+' cost</span></td>'+
      '<td><div class="row"><button class="iconBtn" data-a="dec">−</button><b>'+p.stock+' '+esc(p.unit)+'</b><button class="iconBtn" data-a="inc">+</button></div><span class="mut small">min '+p.low+'</span></td>'+
      '<td>'+status+'</td>';
    var td=document.createElement("td");
    [["Edit",function(){openProductModal(p.id);}],["🏷 Label",function(){printSingleLabel(p.sku);}],["✕",function(){ if(!requireLoginForProducts())return; if(confirm("Delete "+p.name+"?")){ state.products=state.products.filter(function(x){return x.id!==p.id;}); saveAll(); renderAll(); toast("Deleted"); } }]].forEach(function(pair){
      var b=document.createElement("button"); b.className="iconBtn"; b.textContent=pair[0]; b.style.marginRight="4px"; b.onclick=pair[1]; td.appendChild(b);
    });
    tr.appendChild(td);
    var btns=tr.querySelectorAll("button[data-a]");
    btns[0].onclick=function(){ p.stock=Math.max(0,p.stock-1); saveAll(); renderAll(); };
    btns[1].onclick=function(){ p.stock++; saveAll(); renderAll(); };
    var hd=tr.querySelector(".invDrag"); if(hd) attachInvDrag(hd,tr);
    tr.querySelectorAll("button[data-mv]").forEach(function(b){
      b.onclick=function(){
        var dir=Number(b.getAttribute("data-mv"))||0;
        var li=list.indexOf(p), tg=list[li+dir];
        if(!tg) return;
        var i=state.products.indexOf(p), j=state.products.indexOf(tg);
        if(i<0||j<0) return;
        var tmp=state.products[i]; state.products[i]=state.products[j]; state.products[j]=tmp;
        saveAll(); renderInv(); renderProdGrid(); renderLabelPicker();
      };
    });
    tb.appendChild(tr);
  });
  if(!list.length){ var tr2=document.createElement("tr"); var td2=document.createElement("td"); td2.colSpan=7; td2.className="mut"; if(state.products.length){ td2.textContent="No products match filters."; } else { td2.innerHTML='<div style="text-align:center;padding:28px 12px"><b>No products yet</b><div class="small" style="margin:6px 0 12px">Add your own products to start selling.<br>Tip: you can also import them via Inventory → Import CSV.</div><button class="btn" id="invEmptyAddBtn" type="button">＋ Add your first product</button></div>'; } tr2.appendChild(td2); tb.appendChild(tr2); var ib=$("invEmptyAddBtn"); if(ib) ib.onclick=function(){ openProductModal(null); }; }
}
function syncBadgeInputState(){
  var sel=$("pBadgeSel"), inp=$("pBadgeInput"); if(!sel||!inp) return;
  var m=sel.value;
  inp.disabled=(m!=="custom");
  if(m==="new") inp.value="NEW";
  if(m==="none") inp.value="";
}
function openProductModal(id){
  if(previewMode){ toast("Preview mode (read-only)","err"); return; }
  if(!requireLoginForProducts()) return;
  state.editingId=id||null;
  var p=id?state.products.find(function(x){return x.id===id;}):null;
  $("productModalTitle").textContent=p?"Edit product":"Add product";
  $("pNameInput").value=p?p.name:""; $("pSkuInput").value=p?p.sku:genSku();
  $("pCatInput").value=p?p.cat:"Produce"; $("pPriceInput").value=p?p.price:"";
  $("pCostInput").value=p?p.cost:""; $("pStockInput").value=p?p.stock:0;
  $("pUnitSelect").value=p?p.unit:"pcs"; $("pLowInput").value=p?p.low:10;
  var bt=p?String(p.badgeText||"").trim():"";
  var bmode=!p?"new":(p.noBadge?"none":(bt.toUpperCase()==="NEW"||bt===""?"new":"custom"));
  $("pBadgeSel").value=bmode;
  $("pBadgeInput").value=bmode==="custom"?bt:(bmode==="new"?"NEW":"");
  syncBadgeInputState();
  $("pBadgeColorInput").value=badgeColor(p);
  pendingPhoto=(p&&p.photo)?p.photo:null;
  var pv=$("pPhotoPreviewEl");
  if(pendingPhoto){ pv.src=pendingPhoto; pv.style.display="block"; } else { pv.removeAttribute("src"); pv.style.display="none"; }
  $("pPhotoInput").value="";
  openOv("overlayProductModal");
}
function genSku(){ var max=0; state.products.forEach(function(p){ var n=Number(String(p.sku).slice(-6))||0; if(n>max)max=n; }); return "600100"+String(100000+max+1).slice(-6); }
function saveProduct(){
  if(previewMode){ toast("Preview mode (read-only)","err"); return; }
  if(!requireLoginForProducts()){ closeOv("overlayProductModal"); return; }
  var name=$("pNameInput").value.trim(); if(!name){toast("Name required","err");return;}
  var sku=$("pSkuInput").value.replace(/\D/g,"").slice(0,13)||genSku();
  var isNew=!state.editingId;
  if(isNew&&findBySku(sku)){toast("SKU already exists","err");return;}
  var existing=state.editingId?(function(){ var ex=state.products.find(function(x){return x.id===state.editingId;}); return ex?ex:null; })():null;
  var keepEmoji=existing&&existing.emoji?existing.emoji:"🛒";
  var bMode=$("pBadgeSel")?$("pBadgeSel").value:"custom";
  var bTxt=bMode==="none"?"":(bMode==="new"?"NEW":$("pBadgeInput").value.trim().slice(0,12));
  var data={name:name,sku:sku,cat:$("pCatInput").value.trim()||"General",
    price:Math.max(0,Number($("pPriceInput").value)||0),cost:Math.max(0,Number($("pCostInput").value)||0),
    stock:Math.max(0,Math.floor(Number($("pStockInput").value)||0)),unit:$("pUnitSelect").value,
    low:Math.max(0,Math.floor(Number($("pLowInput").value)||0)),emoji:keepEmoji,photo:pendingPhoto,
    badgeText:bTxt,noBadge:bMode==="none",badgeColor:badgeColor({badgeColor:$("pBadgeColorInput").value})};
  var finish=function(photo){
    data.photo=photo;
    if(existing){ Object.assign(existing,data); toast("Product updated","ok"); }
    else { data.id="p"+Date.now(); state.products.push(data); toast("Product added","ok"); }
    saveAll(); closeOv("overlayProductModal"); renderAll();
  };
  var isNewPhoto=pendingPhoto&&String(pendingPhoto).indexOf("data:")===0&&(!existing||pendingPhoto!==existing.photo);
  if(isNewPhoto&&cloudUser){ toast("Uploading photo to cloud…"); uploadProductPhoto(pendingPhoto).then(function(u){ finish(u); },function(){ finish(pendingPhoto); }); }
  else finish(pendingPhoto);
}

/* ---------- barcodes ---------- */
function ean13Check(d12){ var s=0; for(var i=0;i<12;i++){ s+=Number(d12[i])*(i%2===0?1:3);} return String((10-(s%10))%10); }
function drawBarcodeInto(svgEl, value, format){
  format=format||"CODE128";
  if(window.JsBarcode&&svgEl){
    try{ window.JsBarcode(svgEl, value, {format:format, width:format==="CODE128"?1.8:1.4, height:64, displayValue:true, fontSize:12, margin:6}); return true; }catch(e){ /* fall through */ }
  }
  // fallback: pseudo bars on canvas→svg placeholder
  try{
    var c=document.createElement("canvas"); c.width=260; c.height=80; var g=c.getContext("2d");
    g.fillStyle="#fff"; g.fillRect(0,0,260,80); g.fillStyle="#000";
    var x=10; for(var i=0;i<value.length*4;i++){ var w=1+((value.charCodeAt(i%value.length)+i)%3); if((i+value.charCodeAt(i%value.length))%2===0) g.fillRect(x,6,w,52); x+=w+1; if(x>248)break; }
    g.font="12px monospace"; g.textAlign="center"; g.fillText(value,130,74);
    svgEl.innerHTML=""; var img=document.createElement("img"); img.src=c.toDataURL(); img.style.width="100%"; svgEl.appendChild(img); return true;
  }catch(e){ return false; }
}
function renderBarcodeTab(){
  var sel=$("bcProductSelect");
  if(!sel.options.length||sel.options.length!==state.products.length+1){
    sel.innerHTML='<option value="__custom">Custom value…</option>';
    state.products.forEach(function(p){ var o=document.createElement("option"); o.value=p.sku; o.textContent=p.name+" • "+p.sku; sel.appendChild(o); });
  }
  updateBarcodePreview(); renderLabelPicker();
}
function currentBarcodeValue(){
  var sel=$("bcProductSelect").value;
  if(sel==="__custom") return $("bcValueInput").value.trim()||"600100100001";
  return sel;
}
function updateBarcodePreview(){
  var v=currentBarcodeValue(); var fmt=$("bcFormatSelect").value||"CODE128";
  if(fmt==="EAN13"){ var d=v.replace(/\D/g,"").padStart(12,"0").slice(0,12); v=d+ean13Check(d); }
  if(fmt==="UPC"){ v=v.replace(/\D/g,"").padStart(11,"0").slice(0,11); }
  $("bcValueInput").value=v;
  var svg=$("bcPreviewSvg"); svg.innerHTML="";
  var p=findBySku(v);
  $("bcPreviewNameEl").textContent=p?(p.name+" • "+money(p.price)):"Custom value";
  drawBarcodeInto(svg, v, fmt);
  schedulePngCache();
}
function previewSvgEl(){
  var el=$("bcPreviewSvg");
  if(el&&el.tagName&&el.tagName.toLowerCase()==="svg"&&el.innerHTML&&el.innerHTML.trim()) return el;
  return null;
}
function downloadSVG(){
  var svg=previewSvgEl(); var v=($("bcValueInput").value.trim()||"barcode");
  if(!svg){ if(document.querySelector("#bcPreviewCtn img")) toast("Barcode is a fallback image — SVG unavailable","err"); else toast("Nothing to download yet","err"); return; }
  try{
    var clone=svg.cloneNode(true);
    clone.setAttribute("xmlns","http://www.w3.org/2000/svg");
    var blob=new Blob([new XMLSerializer().serializeToString(clone)],{type:"image/svg+xml"});
    var a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download="barcode-"+v+".svg";
    document.body.appendChild(a); a.click(); setTimeout(function(){ try{URL.revokeObjectURL(a.href);}catch(e){} a.remove(); },800);
    toast("SVG downloaded","ok");
  }catch(e){ toast("SVG export failed","err"); }
}
/* PNG cache: browsers only allow a download when the link click happens
   synchronously inside the user's click (user activation). Rasterizing the
   SVG is async, so we pre-render the PNG in the background on every preview
   update and serve the button click from cache. */
var pngCache={key:null,dataUrl:null,busy:false}, pngCacheT=null;
function barcodeCacheKey(){ return ($("bcFormatSelect").value||"CODE128")+"|"+($("bcValueInput").value.trim()||""); }
function rasterizePreview(cb){
  var svg=previewSvgEl(); if(!svg){ cb(null); return; }
  try{
    var clone=svg.cloneNode(true);
    clone.setAttribute("xmlns","http://www.w3.org/2000/svg");
    var str=new XMLSerializer().serializeToString(clone);
    var blob=new Blob([str],{type:"image/svg+xml;charset=utf-8"});
    var url=URL.createObjectURL(blob);
    var w=parseInt(svg.getAttribute("width"),10)||0, h=parseInt(svg.getAttribute("height"),10)||0;
    if(!w||!h){ try{ var vb=svg.viewBox.baseVal; if(vb&&vb.width){ w=vb.width; h=vb.height; } }catch(e2){} }
    if(!w||!h){ w=300; h=130; }
    var scale=3, img=new Image();
    img.onload=function(){
      try{
        var c=document.createElement("canvas"); c.width=Math.round(w*scale); c.height=Math.round(h*scale);
        var g=c.getContext("2d"); g.fillStyle="#ffffff"; g.fillRect(0,0,c.width,c.height);
        g.drawImage(img,0,0,c.width,c.height);
        try{URL.revokeObjectURL(url);}catch(e3){}
        cb(c.toDataURL("image/png"));
      }catch(e4){ cb(null); }
    };
    img.onerror=function(){ try{URL.revokeObjectURL(url);}catch(e5){} cb(null); };
    img.src=url;
  }catch(e){ cb(null); }
}
function schedulePngCache(){
  var svg=previewSvgEl(); if(!svg) return;
  var key=barcodeCacheKey();
  if(pngCache.key===key&&(pngCache.dataUrl||pngCache.busy)) return;
  pngCache.key=key; pngCache.dataUrl=null; pngCache.busy=true;
  rasterizePreview(function(du){ if(barcodeCacheKey()!==pngCache.key) return; pngCache.dataUrl=du; pngCache.busy=false; });
}
function schedulePngCacheSoon(){ clearTimeout(pngCacheT); pngCacheT=setTimeout(schedulePngCache,350); }
function downloadPNG(){
  var v=($("bcValueInput").value.trim()||"barcode");
  var key=barcodeCacheKey();
  var fbImg=document.querySelector("#bcPreviewCtn img");
  if(!previewSvgEl()&&fbImg){ var fa=document.createElement("a"); fa.href=fbImg.src; fa.download="barcode-"+v+".png"; document.body.appendChild(fa); fa.click(); setTimeout(function(){fa.remove();},800); return; }
  if(!previewSvgEl()){ toast("Nothing to download yet","err"); return; }
  if(pngCache.key===key&&pngCache.dataUrl){
    var a=document.createElement("a"); a.href=pngCache.dataUrl; a.download="barcode-"+v+".png";
    document.body.appendChild(a); a.click(); setTimeout(function(){a.remove();},800);
    toast("PNG downloaded","ok"); return;
  }
  schedulePngCache();
  rasterizePreview(function(du){
    if(!du){ toast("PNG export failed","err"); return; }
    var b=document.createElement("a"); b.href=du; b.download="barcode-"+v+".png";
    document.body.appendChild(b); b.click(); setTimeout(function(){b.remove();},800);
    toast("PNG downloaded","ok");
  });
}
function printSingleLabel(sku){
  var p=findBySku(sku); if(!p) return;
  var html='<div class="label-sheet-print"><div class="label-print"><div style="font-weight:900">'+esc(p.name)+'</div><svg data-bc="'+esc(p.sku)+'"></svg><div>'+esc(p.sku)+' • '+esc(money(p.price))+'</div></div></div>';
  $("printAreaEl").innerHTML=html;
  $$("#printAreaEl svg").forEach(function(s){ drawBarcodeInto(s, s.getAttribute("data-bc"), "CODE128"); });
  setTimeout(function(){window.print();},200);
}
function renderLabelPicker(){
  var c=$("labelQtyCtn"); if(!c) return; c.innerHTML="";
  state.products.slice(0,40).forEach(function(p){
    if(state.labelQty[p.sku]==null) state.labelQty[p.sku]=0;
    var d=document.createElement("div"); d.className="row"; d.style.justifyContent="space-between"; d.style.borderBottom="1px dashed var(--line)"; d.style.padding="4px 0";
    d.innerHTML='<span class="small"><b>'+esc(p.name)+'</b> <span class="mut mono">'+esc(p.sku)+'</span></span>';
    var q=document.createElement("input"); q.type="checkbox"; q.checked=(state.labelQty[p.sku]||0)>0; q.style.width="18px"; q.style.height="18px"; q.style.cursor="pointer"; q.title="One barcode label for this item";
    q.onchange=function(){ state.labelQty[p.sku]=q.checked?1:0; renderLabelPreview(); };
    d.appendChild(q); c.appendChild(d);
  });
  renderLabelPreview();
}
function renderLabelPreview(){
  var box=$("labelSheetPreviewEl"); box.innerHTML="";
  var any=false;
  Object.keys(state.labelQty).forEach(function(sku){
    var n=state.labelQty[sku]||0; if(n<=0) return; any=true;
    var p=findBySku(sku); if(!p) return;
    // exactly one barcode label per item, regardless of quantity
    var d=document.createElement("div"); d.className="plabel";
    d.innerHTML='<div class="small"><b>'+esc(p.name)+'</b></div><svg></svg><div class="small mono">'+esc(p.sku)+' • '+esc(money(p.price))+'</div>';
    box.appendChild(d);
    drawBarcodeInto(d.querySelector("svg"), p.sku, "CODE128");
  });
  if(!any) box.innerHTML='<div class="mut small">Tick items above to preview the sheet (one barcode per item).</div>';
}
function printLabelSheet(){
  var cells="";
  Object.keys(state.labelQty).forEach(function(sku){
    var n=state.labelQty[sku]||0; var p=findBySku(sku); if(!p||n<=0) return;
    // exactly one printed barcode per item
    cells+='<div class="label-print"><div style="font-weight:900;font-size:12px">'+esc(p.name)+'</div><svg data-bc="'+esc(p.sku)+'"></svg><div style="font-size:11px">'+esc(p.sku)+' • '+esc(money(p.price))+'</div></div>';
  });
  if(!cells){ toast("No labels selected","err"); return; }
  $("printAreaEl").innerHTML='<div class="label-sheet-print">'+cells+'</div>';
  $$("#printAreaEl svg").forEach(function(s){ drawBarcodeInto(s, s.getAttribute("data-bc"), "CODE128"); });
  setTimeout(function(){window.print();},250);
}

/* ---------- camera scanner ---------- */
var qrObj=null, scanning=false, lastScanAt=0, scanResumeAt=0, scanDialogOpen=false;
/* ---- scanner mode: Camera Scanner vs Barcode Device Scanner ---- */
var devPaired=false, devKeyTimes=[];
function setScanMode(m){
  state.scanMode=(m==="device")?"device":"camera";
  try{ localStorage.setItem("fm_scanmode_v1", state.scanMode); }catch(e){}
  syncScanModeUI();
}
function syncScanModeUI(){
  var cam=(state.scanMode!=="device");
  [["scanModeCamBtn1",cam],["scanModeDevBtn1",!cam],["scanModeCamBtn2",cam],["scanModeDevBtn2",!cam]].forEach(function(pair){
    var b=$(pair[0]); if(b) b.classList.toggle("active", !!pair[1]);
  });
}
function openScanChoice(){ setScanMode(state.scanMode||"camera"); openOv("overlayScanChoiceModal"); }
function openScanner(){ setScanMode("camera"); scanDialogOpen=false; closeOv("overlayScanChoiceModal"); $("overlayDeviceModal").classList.remove("open"); openOv("overlayScannerModal"); var q=$("quickScanModalCheck"); if(q) q.checked=!!state.quickScan; $("scannerStatusEl").textContent="Starting camera…"; syncCamFacingUI(); startCamera(); }
function openDeviceScanner(){
  setScanMode("device"); scanDialogOpen=false;
  closeOv("overlayScanChoiceModal"); closeOv("overlayScannerModal");
  openOv("overlayDeviceModal");
  var q=$("quickScanDevCheck"); if(q) q.checked=!!state.quickScan;
  updateDeviceStatus();
  setTimeout(function(){ var i=$("scanDevInput"); if(i) i.focus(); },120);
}
function updateDeviceStatus(){
  var el=$("deviceStatusEl"); if(!el) return;
  if(devPaired){ el.textContent="Connected — ready to scan"; el.classList.add("connected"); }
  else { el.textContent="Not connected — scan once to pair"; el.classList.remove("connected"); }
}
function handleDeviceEntry(raw){
  var v=String(raw||"").trim();
  if(!v){ toast("Enter a barcode first","err"); return; }
  var times=devKeyTimes.slice(); devKeyTimes=[];
  if(times.length>=4){
    var span=times[times.length-1]-times[0];
    var avg=span/Math.max(1,times.length-1);
    if(v.length>=4&&avg<120&&!devPaired){ devPaired=true; updateDeviceStatus(); toast("Barcode device paired","ok"); }
    var hint=$("deviceHintEl");
    if(hint&&times.length>=4) hint.textContent=(avg<120?"Device scan detected":"Typed manually")+" • "+times.length+" keys, avg "+Math.round(avg)+"ms/key. "+(devPaired?"Paired and ready.":"Scan with your handheld device to pair.");
  }
  onScanText(v);
  var inp=$("scanDevInput"); if(inp){ inp.value=""; setTimeout(function(){ inp.focus(); },60); }
}
function openScannerLegacy(){ return openScanner(); }
function stopCamera(){ try{ if(qrObj&&scanning){ qrObj.stop().catch(function(){}); } }catch(e){} try{ if(qrObj){ qrObj.clear(); } }catch(e){} scanning=false; qrObj=null; }
function camFacingLabel(){ return state.cameraFacing==="environment"?"Rear camera":"Front camera"; }
function syncCamFacingUI(){
  var isRear=state.cameraFacing==="environment";
  [["camFrontBtn",!isRear],["camBackBtn",isRear]].forEach(function(p){ var b=$(p[0]); if(b) b.classList.toggle("active",p[1]); });
  var lab=$("camFacingEl"); if(lab) lab.textContent="Using: "+camFacingLabel();
  var reg=$("qrReaderEl"); if(reg) reg.style.transform=isRear?"":"scaleX(-1)";
}
function setCamFacing(mode){
  state.cameraFacing=(mode==="environment")?"environment":"user";
  try{ localStorage.setItem("fm_camfacing_v1",state.cameraFacing); }catch(e){}
  syncCamFacingUI();
  var m=$("overlayScannerModal");
  if(m&&m.classList.contains("open")){ $("scannerStatusEl").textContent="Switching to "+camFacingLabel().toLowerCase()+"…"; startCamera(); }
  else toast(camFacingLabel()+" selected","ok");
}
function startCamera(){ startCameraFacing(state.cameraFacing==="environment"?"environment":"user",false); }
function startCameraFacing(mode,isFallback){
  stopCamera();
  var region=$("qrReaderEl"); region.innerHTML="";
  state.cameraFacing=mode; syncCamFacingUI();
  if(!window.Html5Qrcode){ $("scannerStatusEl").textContent="Camera library failed to load (offline?). Use manual entry below."; return; }
  qrObj=null; try{ qrObj=new window.Html5Qrcode("qrReaderEl"); }
  catch(e){ qrObj=null; scanning=false; $("scannerStatusEl").textContent="Camera unavailable — use manual/USB entry below."; return; }
  var cfg={fps:12, qrbox:{width:250,height:140}, aspectRatio:1.6};
  scanning=true;
  var other=(mode==="environment")?"user":"environment";
  qrObj.start({facingMode:mode}, cfg, function(text){
    var now=Date.now(); if(now-lastScanAt<1500||now<scanResumeAt) return; lastScanAt=now;
    onScanText(String(text).trim());
  }, function(){}).then(function(){
    if(isFallback){ try{ localStorage.setItem("fm_camfacing_v1",mode); }catch(e){} }
    $("scannerStatusEl").textContent="Point the "+(mode==="environment"?"rear":"front")+" camera at a barcode. Scans add to cart automatically.";
  })
  .catch(function(err){
    if(!isFallback){ $("scannerStatusEl").textContent="That camera is unavailable — trying the other camera…"; startCameraFacing(other,true); return; }
    scanning=false; $("scannerStatusEl").textContent="Camera blocked: "+err+". Allow camera permission or use manual/USB entry.";
  });
}
function setQuickScan(v){
  state.quickScan=!!v;
  try{ localStorage.setItem("fm_quickscan_v2", JSON.stringify(state.quickScan)); }catch(e){}
  var a=$("quickScanCheck"), b=$("quickScanModalCheck"), c=$("quickScanDevCheck");
  if(a) a.checked=state.quickScan; if(b) b.checked=state.quickScan; if(c) c.checked=state.quickScan;
}
function cartLineQty(){ return state.cart.reduce(function(a,c){return a+c.qty;},0); }
function populateCashiers(){
  var sel=$("cashierSelect"); if(!sel) return;
  var list=(state.settings&&Array.isArray(state.settings.cashiers)&&state.settings.cashiers.length)?state.settings.cashiers:["Cashier"];
  var nickN=state.settings&&String(state.settings.cashierNickname||"").trim(); if(nickN&&list.indexOf(nickN)<0) list=[nickN].concat(list);
  sel.innerHTML="";
  list.forEach(function(c){ var o=document.createElement("option"); o.value=c; o.textContent=c; sel.appendChild(o); });
  sel.value=state.settings.cashier||list[0];
  if(sel.selectedIndex<0) sel.selectedIndex=0;
}
/* ---------- backup & restore ---------- */
function exportBackup(){
  var d=new Date(), pad=function(n){ return String(n).padStart(2,"0"); };
  var payload={app:"resto-pos",version:1,exportedAt:d.toISOString(),data:{
    products:state.products,sales:state.sales,settings:state.settings,holds:state.holds,seq:state.seq,shifts:state.shifts,
    quickScan:state.quickScan,scanMode:state.scanMode,cameraFacing:state.cameraFacing
  }};
  dl("resto-backup-"+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+"-"+pad(d.getHours())+pad(d.getMinutes())+".json",JSON.stringify(payload),"application/json");
  toast("Backup downloaded","ok");
}
function importBackup(file){
  var rd=new FileReader();
  rd.onload=function(){
    var obj;
    try{ obj=JSON.parse(String(rd.result)); }catch(e){ toast("Not a valid backup file","err"); return; }
    var d=obj&&obj.data;
    if(!d||!Array.isArray(d.products)||!Array.isArray(d.sales)||!d.settings){ toast("Not a valid backup file","err"); return; }
    if(!cloudUid()){ toast("Please log in first to restore a backup — products are saved per account.","err"); return; }
    if(!confirm("Restore backup from "+(obj.exportedAt?new Date(obj.exportedAt).toLocaleString():"unknown date")+"? This replaces ALL current data.")) return;
    try{
      Store.writeLocal(acctProductsKey(cloudUid()),d.products); Store.writeLocal(LS.sales,d.sales);
      Store.writeLocal(LS.settings,d.settings); Store.writeLocal(LS.holds,Array.isArray(d.holds)?d.holds:[]);
      Store.writeLocal(LS.seq,Number(d.seq)||1001); Store.writeLocal(LS.shifts,d.shifts||{current:null,history:[]});
      try{ localStorage.setItem("fm_quickscan_v2",JSON.stringify(d.quickScan!==false)); }catch(e){}
      try{ if(d.scanMode) localStorage.setItem("fm_scanmode_v1",d.scanMode); }catch(e){}
      try{ localStorage.setItem("fm_camfacing_v1",(d.cameraFacing==="environment")?"environment":"user"); }catch(e){}
      Store.pushKv();
    }catch(e){ toast("Restore failed: storage full?","err"); return; }
    toast("Backup restored — reloading","ok");
    setTimeout(function(){ location.reload(); },600);
  };
  rd.onerror=function(){ toast("Could not read that file","err"); };
  rd.readAsText(file);
}
/* ---- scan tape: every scan lines up, total updates automatically ---- */
function scanLogTotal(){ return state.scanLog.reduce(function(a,l){ return a+(l.ok?l.price*(l.qty||1):0); },0); }
function logScan(p, code, ok){
  // one tape line per item/barcode — repeated scans just increase its qty
  for(var i=0;i<state.scanLog.length;i++){
    var l=state.scanLog[i];
    if(l.sku===code&&l.ok===ok){ l.qty=(l.qty||1)+1; renderScanLog(); return; }
  }
  state.scanLog.push({sku:code, name:ok?p.name:"Unknown barcode", price:ok?p.price:0, emoji:ok?"🛒":"⚠️", ok:ok, qty:1, ts:Date.now()});
  if(state.scanLog.length>200) state.scanLog=state.scanLog.slice(-200);
  renderScanLog();
}
function renderScanLog(){
  var pairs=[["scanLogEl","scanCountEl","scanTotalEl"],["scanLogTabEl","scanCountTabEl","scanTotalTabEl"],["scanLogDevEl","scanCountDevEl","scanTotalDevEl"]];
  var total=scanLogTotal();
  var totalQty=state.scanLog.reduce(function(a,l){ return a+(l.qty||1); },0);
  pairs.forEach(function(ids){
    var box=$(ids[0]); if(!box) return;
    box.innerHTML="";
    if(!state.scanLog.length){ box.innerHTML='<div class="mut small" style="padding:10px">No scans yet — scan a barcode to line up items here.</div>'; }
    state.scanLog.forEach(function(l,i){
      var d=document.createElement("div"); d.className="topRow";
      if(!l.ok) d.style.background="#fef2f2";
      d.innerHTML='<span>'+(i+1)+'. '+esc(l.emoji+" "+l.name)+((l.qty||1)>1?' <b>×'+(l.qty||1)+'</b>':'')+'<br><span class="mut mono small">'+esc(l.sku)+'</span></span><b>'+(l.ok?esc(money(l.price*(l.qty||1))):"—")+'</b>';
      box.appendChild(d);
    });
    box.scrollTop=box.scrollHeight;
    var c=$(ids[1]); if(c) c.textContent=String(totalQty);
    var t=$(ids[2]); if(t) t.textContent=money(total);
  });
  var ct=calcTotals().total;
  syncPayButtons(ct);
}
function syncPayButtons(ct){
  if(ct===undefined){ try{ ct=calcTotals().total; }catch(e){ ct=0; } }
  [["scanPayNowBtn"],["scanPayNowTabBtn"],["scanPayNowDevBtn"]].forEach(function(pair){
    var b=$(pair[0]); if(b){ b.textContent="💵 Pay "+money(ct); b.disabled=!state.cart.length; }
  });
}
function setPayMethod(m){
  state.payMethod=m;
  $$(".payM").forEach(function(x){ x.classList.toggle("active", x.dataset.pay===m); });
  $$(".payOpt").forEach(function(x){ x.classList.toggle("active", x.dataset.pay===m); });
  var ti=$("tenderedInput"); if(ti) ti.disabled=(m!=="Cash");
  renderCart();
}
/* ---- payment dialog: Cash / Card / QR PH / Credit Card ---- */
function openPayDialog(){
  if(!state.cart.length){ toast("Cart is empty","err"); return; }
  if(["Cash","Card","QR PH","Credit Card"].indexOf(state.payMethod)<0) state.payMethod="Cash";
  setPayMethod(state.payMethod);
  var t=calcTotals();
  $("payLinesEl").textContent=state.cart.length+" lines • "+cartLineQty()+" items";
  $("payTotalEl").textContent=money(t.total);
  var cur=Number($("tenderedInput").value)||0;
  $("payTenderedInput").value=cur>0?cur.toFixed(2):"";
  $("payCardRefInput").value="";
  renderPayDialog();
  openOv("overlayPayModal");
}
function renderPayDialog(){
  var t=calcTotals(), m=state.payMethod;
  $$(".payOpt").forEach(function(x){ x.classList.toggle("active", x.dataset.pay===m); });
  $("payCashBox").hidden=(m!=="Cash");
  $("payQRBox").hidden=(m!=="QR PH");
  $("payCardBox").hidden=(m!=="Card"&&m!=="Credit Card");
  $("payCardTitleEl").textContent=(m==="Credit Card")?"Credit card payment":"Card payment";
  var ten=Number($("payTenderedInput").value)||0;
  $("payChangeEl").textContent=ten>0?money(Math.max(0,ten-t.total)):"—";
  $("payConfirmBtn").textContent="✅ Confirm • "+money(t.total);
  if(m==="QR PH") renderPayQR(t);
}
function renderPayQR(t){
  var ref="FM-"+state.seq+"-QR";
  $("payQRRefEl").textContent=ref;
  var el=$("payQREl"); if(el){ el.innerHTML=""; el.hidden=true; } /* generated demo QR retired */
  var qrImg=(state.settings&&state.settings.qrImage)||"";
  var imgEl=$("payQRImgEl"), addBox=$("payQRAddBox"), chRow=$("payQRChangeRow"), hint=$("payQRHintEl");
  if(qrImg){
    if(imgEl){ imgEl.src=qrImg; imgEl.hidden=false; }
    if(addBox) addBox.hidden=true;
    if(chRow) chRow.hidden=false;
    if(hint) hint.textContent="Customer scans this QR with any QRPh / bank / e-wallet app, then tap Confirm.";
  } else {
    if(imgEl){ imgEl.removeAttribute("src"); imgEl.hidden=true; }
    if(addBox) addBox.hidden=false;
    if(chRow) chRow.hidden=true;
    if(hint) hint.textContent="Add your QR PH / GCash / bank QR image so customers can scan it here.";
  }
}
function scanGoPay(){
  scanDialogOpen=false; closeOv("overlayScanResultModal"); closeOv("overlayScannerModal");
  $("overlayDeviceModal").classList.remove("open"); $("overlayScanChoiceModal").classList.remove("open");
  openPayDialog();
}
function openScanDialog(p, code){
  scanDialogOpen=true;
  var t=calcTotals(), qty=cartLineQty();
  var payBtn=$("scanPayBtn");
  if(p){
    $("scanResultTitleEl").textContent="✅ Added to cart — checkout?";
    $("scanResultBodyEl").innerHTML='<div class="row">'+iconHTML(p,"width:56px;height:56px;object-fit:cover;border-radius:14px",42)+'<div style="display:none">'+esc(p.emoji||"🛒")+'</div>'+
      '<div><div style="font-weight:900;font-size:16px">'+esc(p.name)+'</div>'+
      '<div class="mut small">'+esc(money(p.price))+' each • <span class="mono">'+esc(p.sku)+'</span></div>'+
      '<div class="small">This item in cart: <b>'+cartQty(p.sku)+'</b></div></div></div>'+
      '<div class="tot"><div class="r"><span class="mut">Cart ('+qty+' items)</span><b>'+esc(money(t.total))+'</b></div></div>';
  } else {
    $("scanResultTitleEl").textContent="⚠️ Unknown barcode — checkout?";
    $("scanResultBodyEl").innerHTML='<div class="scanResult" style="border-color:#fecaca;background:#fef2f2">⚠️ Barcode <b class="mono">'+esc(code)+'</b> is not in inventory.</div>'+
      '<div class="mut small" style="margin-top:8px">Add it in Inventory first — or pay for the '+qty+' item(s) already in cart ('+esc(money(t.total))+').</div>';
  }
  payBtn.textContent="💵 Pay "+money(t.total);
  payBtn.disabled=!state.cart.length;
  $("quickScanCheck").checked=!!state.quickScan;
  openOv("overlayScanResultModal");
}
function closeScanDialog(){
  // NOTE: do NOT use closeOv() here — it stops the camera. The scanner
  // session must keep running behind this dialog for "Add more" to work.
  $("overlayScanResultModal").classList.remove("open"); scanDialogOpen=false;
  scanResumeAt=Date.now()+2500; lastScanAt=Date.now();
  if($("overlayScannerModal").classList.contains("open")&&!scanning) startCamera();
}
function onScanText(text){
  if(!text||scanDialogOpen) return;
  var p=findBySku(text);
  var boxes=[$("scannerResultInlineEl"),$("scannerResultDevEl")];
  function showInline(html){ boxes.forEach(function(b){ if(b) b.innerHTML=html; }); }
  if(p){
    addToCart(p.sku,1);
    logScan(p, p.sku, true);
    showInline('<div class="scanResult">✅ <b>'+esc(p.name)+'</b> added • '+esc(money(p.price))+' <span class="mono mut">'+esc(p.sku)+'</span></div>');
    beep(true);
    if(state.quickScan) return;
    openScanDialog(p, null);
  }
  else {
    logScan(null, text, false);
    showInline('<div class="scanResult" style="border-color:#fecaca;background:#fef2f2">⚠️ Unknown barcode <b class="mono">'+esc(text)+'</b> — add it in Inventory first.</div>');
    beep(false);
    if(state.quickScan) return;
    openScanDialog(null, text);
  }
}

/* ---------- payment reports (Cash / Card / QR PH / Credit Card) ---------- */
/* ---------- shifts (open/close + cash drawer count) ---------- */
function shiftCashTotal(shiftId){
  return state.sales.reduce(function(a,s){ return (!s.voided&&s.payMethod==="Cash"&&s.shiftId===shiftId)?a+s.total:a; },0);
}
function shiftExpected(){
  var c=state.shifts.current; if(!c) return 0;
  return Math.round(((Number(c.opening)||0)+shiftCashTotal(c.id))*100)/100;
}
function updateShiftDiff(){
  var inp=$("shiftCountInput"); if(!inp) return;
  if(inp.value===""){ $("shiftDiffEl").textContent=""; return; }
  var d=Math.round(((Number(inp.value)||0)-shiftExpected())*100)/100;
  $("shiftDiffEl").textContent="Difference (counted − expected): "+money(d)+(d===0?" — balanced":(d<0?" — SHORT":" — OVER"));
}
function renderShift(){
  if(!$("shiftStatusEl")) return;
  var c=state.shifts.current;
  $("shiftOpenBox").hidden=!!c;
  $("shiftCloseBox").hidden=!c;
  if(!c){
    $("shiftStatusEl").textContent="No open shift — sales still record normally.";
    var last=state.shifts.history[0];
    $("shiftLastEl").textContent=last?("Last shift closed "+todayStr(last.closedAt)+" • "+(last.cashier||"")+" — expected "+money(last.expected)+", counted "+money(last.counted)+", diff "+money(last.diff)+"."):"No shifts recorded yet.";
    $("shiftDiffEl").textContent="";
  } else {
    $("shiftStatusEl").textContent="Open since "+todayStr(c.openedAt)+" • "+(c.cashier||"")+" • opening "+money(c.opening);
    $("shiftExpectedEl").textContent="Expected in drawer: "+money(shiftExpected());
    $("shiftLastEl").textContent="";
    updateShiftDiff();
  }
}
function openShift(){
  if(state.shifts.current){ toast("A shift is already open","err"); return; }
  var opening=Math.max(0,Number($("shiftOpenInput").value)||0);
  state.shifts.current={id:"S"+Date.now(),openedAt:Date.now(),opening:opening,cashier:state.settings.cashier||"Cashier"};
  $("shiftCountInput").value="";
  saveAll(); renderShift(); toast("Shift opened","ok");
}
function closeShift(){
  var c=state.shifts.current; if(!c){ toast("No open shift","err"); return; }
  var exp=shiftExpected(), counted=Math.max(0,Number($("shiftCountInput").value)||0);
  var rec={id:c.id,cashier:c.cashier,openedAt:c.openedAt,closedAt:Date.now(),opening:c.opening,
    cashSales:Math.round((exp-c.opening)*100)/100,expected:exp,counted:counted,diff:Math.round((counted-exp)*100)/100};
  state.shifts.history.unshift(rec); state.shifts.history=state.shifts.history.slice(0,100);
  state.shifts.current=null;
  saveAll(); renderShift(); renderReports();
  toast("Shift closed • diff "+money(rec.diff), rec.diff===0?"ok":"err");
}
function repRangeSales(){
  var mode="today"; try{ mode=$("repRangeSelect").value||"today"; }catch(e){}
  var list=state.sales.filter(function(s){ return !s.voided; });
  if(mode==="today"){ var t=dayKey(Date.now()); list=list.filter(function(s){ return dayKey(s.ts)===t; }); }
  else if(mode==="7d"){ var cut=Date.now()-7*864e5; list=list.filter(function(s){ return s.ts>=cut; }); }
  return list;
}
function renderReports(){
  if(!$("view-reports")) return;
  var list=repRangeSales();
  var methods=["Cash","Card","QR PH","Credit Card"];
  list.forEach(function(s){ if(s.payMethod&&methods.indexOf(s.payMethod)<0) methods.push(s.payMethod); });
  var per=methods.map(function(m){
    var ms=list.filter(function(s){ return s.payMethod===m; });
    var tot=ms.reduce(function(a,s){ return a+s.total; },0);
    return {method:m, n:ms.length, total:Math.round(tot*100)/100, avg:ms.length?Math.round(tot/ms.length*100)/100:0};
  });
  var grand=per.reduce(function(a,p){ return a+p.total; },0);
  var top=per.slice().sort(function(a,b){ return b.total-a.total; })[0]||{method:"—",total:0};
  var kp=$("repKpisEl");
  kp.innerHTML=
    '<div class="card kpi"><div class="l">Collected</div><div class="v">'+esc(money(grand))+'</div></div>'+
    '<div class="card kpi"><div class="l">Transactions</div><div class="v">'+list.length+'</div></div>'+
    '<div class="card kpi"><div class="l">Avg ticket</div><div class="v">'+esc(money(list.length?grand/list.length:0))+'</div></div>'+
    '<div class="card kpi"><div class="l">Top method</div><div class="v" style="font-size:19px">'+esc(top.method)+'</div></div>';
  var rev=0, cogs=0, byProd={}, byCash={};
  list.forEach(function(s){
    (s.items||[]).forEach(function(it){
      var cost=(it.cost!==undefined&&it.cost!==null)?Number(it.cost):(((findBySku(it.sku)||{}).cost)||0);
      rev+=it.price*it.qty; cogs+=cost*it.qty;
      var bp=byProd[it.sku]||(byProd[it.sku]={name:it.name,qty:0,rev:0,cost:0});
      bp.qty+=it.qty; bp.rev+=it.price*it.qty; bp.cost+=cost*it.qty;
    });
    var cn=s.cashier||"Cashier";
    var bc=byCash[cn]||(byCash[cn]={n:0,total:0});
    bc.n++; bc.total+=s.total;
  });
  rev=Math.round(rev*100)/100; cogs=Math.round(cogs*100)/100;
  var profit=Math.round((rev-cogs)*100)/100, margin=rev>0?Math.round(profit/rev*1000)/10:0;
  kp.innerHTML+=
    '<div class="card kpi"><div class="l">Gross profit</div><div class="v">'+esc(money(profit))+'</div></div>'+
    '<div class="card kpi"><div class="l">Margin</div><div class="v">'+margin+'%</div></div>';
  var pe=$("repProfitEl");
  var parr=Object.keys(byProd).map(function(k){ return Object.assign({sku:k},byProd[k]); });
  parr.forEach(function(r){ r.profit=Math.round((r.rev-r.cost)*100)/100; });
  parr.sort(function(a,b){ return b.profit-a.profit; });
  if(!parr.length){ pe.innerHTML='<div class="mut small">No item sales in this period yet.</div>'; }
  else {
    var ph='<table class="tbl"><thead><tr><th>Product</th><th>Qty</th><th>Profit</th></tr></thead><tbody>';
    parr.slice(0,8).forEach(function(r){
      ph+='<tr><td><b>'+esc(r.name)+'</b><br><span class="mut small">'+esc(money(r.rev))+' rev • '+esc(money(r.cost))+' cost</span></td><td>'+r.qty+'</td><td><b>'+esc(money(r.profit))+'</b></td></tr>';
    });
    pe.innerHTML=ph+'</tbody></table>';
  }
  var ce=$("repCashierEl");
  var carr=Object.keys(byCash).map(function(k){ return {name:k,n:byCash[k].n,total:byCash[k].total}; }).sort(function(a,b){ return b.total-a.total; });
  if(!carr.length){ ce.innerHTML='<div class="mut small">No sales in this period yet.</div>'; }
  else {
    var ch='<table class="tbl"><thead><tr><th>Cashier</th><th>Txns</th><th>Total</th></tr></thead><tbody>';
    carr.forEach(function(r){ ch+='<tr><td><b>'+esc(r.name)+'</b></td><td>'+r.n+'</td><td><b>'+esc(money(r.total))+'</b></td></tr>'; });
    ce.innerHTML=ch+'</tbody></table>';
  }
  renderShift();
  var bars=$("repBarsEl"); bars.innerHTML="";
  per.forEach(function(p){
    var b=document.createElement("div"); b.className="bar";
    var h=p.total>0?Math.max(4,Math.round(p.total/grand*120)):4;
    var share=grand>0?Math.round(p.total/grand*100):0;
    b.innerHTML='<div class="a">'+share+'%</div><div class="col" style="height:'+h+'px"></div><div class="d">'+esc(p.method)+'</div>';
    bars.appendChild(b);
  });
  var tb=$("repTableEl");
  if(!list.length){ tb.innerHTML='<div class="mut small">No sales in this period yet.</div>'; }
  else {
    var html='<table class="tbl"><thead><tr><th>Method</th><th>Txns</th><th>Total</th><th>Share</th></tr></thead><tbody>';
    per.forEach(function(p){
      var share=grand>0?Math.round(p.total/grand*100):0;
      html+='<tr><td><b>'+esc(p.method)+'</b><br><span class="mut small">avg '+esc(money(p.avg))+'</span></td><td>'+p.n+'</td><td><b>'+esc(money(p.total))+'</b></td><td>'+share+'%</td></tr>';
    });
    html+='</tbody></table>';
    tb.innerHTML=html;
  }
  var voided=state.sales.filter(function(s){ return s.voided; }).length;
  $("repNoteEl").textContent="Voided receipts are excluded from all figures"+(voided?(" ("+voided+" voided)"):"")+". Switch the period above for Today / 7 days / All time.";
}
function exportReportCSV(){
  var list=repRangeSales();
  var methods=["Cash","Card","QR PH","Credit Card"];
  list.forEach(function(s){ if(s.payMethod&&methods.indexOf(s.payMethod)<0) methods.push(s.payMethod); });
  var grand=list.reduce(function(a,s){ return a+s.total; },0);
  var rows=[["payment_method","transactions","total","share_pct","avg_ticket"]];
  methods.forEach(function(m){
    var ms=list.filter(function(s){ return s.payMethod===m; });
    var tot=ms.reduce(function(a,s){ return a+s.total; },0);
    rows.push([m, ms.length, tot.toFixed(2), grand>0?Math.round(tot/grand*100):0, ms.length?(tot/ms.length).toFixed(2):"0.00"]);
  });
  rows.push(["TOTAL", list.length, grand.toFixed(2), 100, list.length?(grand/list.length).toFixed(2):"0.00"]);
  dl("ming-payment-report.csv", rows.map(function(r){ return r.join(","); }).join("\n"), "text/csv");
}

/* ---------- dashboard ---------- */
function renderDash(){
  var today=dayKey(Date.now());
  var tSales=state.sales.filter(function(s){return !s.voided&&dayKey(s.ts)===today;});
  var tSum=tSales.reduce(function(a,s){return a+s.total;},0);
  var allValid=state.sales.filter(function(s){return !s.voided;});
  var avg=allValid.length?allValid.reduce(function(a,s){return a+s.total;},0)/allValid.length:0;
  var low=state.products.filter(function(p){return p.stock<=p.low;});
  $("kpiSalesEl").textContent=money(tSum); $("kpiTxEl").textContent=String(tSales.length);
  $("kpiAvgEl").textContent=money(avg); $("kpiLowEl").textContent=String(low.length);
  // 7-day chart
  var days=[]; for(var i=6;i>=0;i--){ var d=new Date(Date.now()-i*864e5); days.push(d); }
  var max=1;
  var vals=days.map(function(d){ var k=dayKey(d.getTime()); var s=allValid.filter(function(x){return dayKey(x.ts)===k;}).reduce(function(a,x){return a+x.total;},0); if(s>max)max=s; return s; });
  var ch=$("chart7El"); ch.innerHTML="";
  days.forEach(function(d,i){
    var b=document.createElement("div"); b.className="bar";
    var h=Math.max(4,Math.round(vals[i]/max*120));
    b.innerHTML='<div class="a">'+esc(money(vals[i]).replace("$","$"))+'</div><div class="col" style="height:'+h+'px"></div><div class="d">'+["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][d.getDay()]+'</div>';
    ch.appendChild(b);
  });
  // top items
  var counts={}; allValid.forEach(function(s){ s.items.forEach(function(it){ counts[it.sku]=counts[it.sku]||{qty:0,rev:0,name:it.name,emoji:it.emoji}; counts[it.sku].qty+=it.qty; counts[it.sku].rev+=it.qty*it.price; }); });
  var top=Object.keys(counts).map(function(k){return Object.assign({sku:k},counts[k]);}).sort(function(a,b){return b.qty-a.qty;}).slice(0,6);
  var te=$("topItemsEl"); te.innerHTML=top.length?"":"<div class='mut small'>No sales yet.</div>";
  top.forEach(function(t){ var d=document.createElement("div"); d.className="topRow"; d.innerHTML='<span>'+esc("\u{1F6D2}"+" "+t.name)+'</span><b>'+t.qty+' sold • '+esc(money(t.rev))+'</b>'; te.appendChild(d); });
  var le=$("lowStockEl"); le.innerHTML=low.length?"":"<div class='mut small'>All stocked. 🎉</div>";
  low.slice(0,8).forEach(function(p){ var d=document.createElement("div"); d.className="topRow"; d.innerHTML='<span>'+esc("\u{1F6D2} "+p.name)+' <span class="mut mono">'+esc(p.sku)+'</span></span><b>'+p.stock+' left</b>'; le.appendChild(d); });
}

/* ---------- CSV ---------- */
function exportInventoryCSV(){
  var rows=[["sku","name","category","price","cost","stock","unit","low","emoji","badgeText","badgeColor","noBadge"]];
  state.products.forEach(function(p){ rows.push([p.sku,'"'+String(p.name).replace(/"/g,'""')+'"',p.cat,p.price,p.cost,p.stock,p.unit,p.low,p.emoji,'"'+String(p.badgeText||"").replace(/"/g,'""')+'"',badgeColor(p),p.noBadge?"1":"0"]); });
  dl("ming-inventory.csv", rows.map(function(r){return r.join(",");}).join("\n"), "text/csv");
}
function exportSalesCSV(){
  var rows=[["id","date","items","subtotal","discount","tax","total","payMethod","customer"]];
  state.sales.forEach(function(s){ rows.push([s.id,new Date(s.ts).toISOString(),'"'+s.items.map(function(i){return i.qty+"x "+i.name;}).join("; ").replace(/"/g,'""')+'"',s.subtotal.toFixed(2),s.discount.toFixed(2),s.tax.toFixed(2),s.total.toFixed(2),s.payMethod,'"'+String(s.customer||"").replace(/"/g,'""')+'"']); });
  dl("ming-sales.csv", rows.map(function(r){return r.join(",");}).join("\n"), "text/csv");
}
function dl(name, text, type){ var b=new Blob([text],{type:type||"text/plain"}); var a=document.createElement("a"); a.href=URL.createObjectURL(b); a.download=name; a.click(); }
function importInventoryCSV(file){
  if(!requireLoginForProducts()) return;
  var rd=new FileReader();
  rd.onload=function(){
    try{
      var lines=String(rd.result).split(/\r?\n/).filter(function(l){return l.trim();});
      lines.shift();
      var added=0;
      lines.forEach(function(ln){
        var parts=ln.match(/(".*?"|[^,]+)(?=,|$)/g)||[]; parts=parts.map(function(x){return x.replace(/^"|"$/g,"").replace(/""/g,'"').trim();});
        if(parts.length<6) return;
        var sku=(parts[0]||"").replace(/\D/g,""); if(!sku||findBySku(sku)) return;
        state.products.push({id:"p"+Date.now()+added,sku:sku,name:parts[1]||sku,cat:parts[2]||"General",price:Number(parts[3])||0,cost:Number(parts[4])||0,stock:Number(parts[5])||0,unit:parts[6]||"pcs",low:Number(parts[7])||10,emoji:parts[8]||"🛒",badgeText:String(parts[9]||"").slice(0,12),badgeColor:badgeColor({badgeColor:parts[10]||""}),noBadge:parts[11]==="1"||parts[11]==="true"});
        added++;
      });
      saveAll(); renderAll(); toast("Imported "+added+" products","ok");
    }catch(e){ toast("Import failed","err"); }
  };
  rd.readAsText(file);
}

/* ---------- render all / init ---------- */
function renderAll(){ renderCats(); renderProdGrid(); renderCart(); renderInv(); renderReceipts(); renderDash(); renderReports(); renderScanLog(); populateCashiers(); if($("view-barcodes").classList.contains("active")) renderBarcodeTab();
  var amtOpt=document.querySelector('#discTypeSelect option[value="amt"]'); if(amtOpt) amtOpt.textContent=((state.settings&&state.settings.currency)||"₱")+" off";
}

function bind(){
  $$(".tabBtn").forEach(function(b){ b.onclick=function(){ switchTab(b.dataset.tab); }; });
  $("prodSearchInput").oninput=function(e){ state.prodSearch=e.target.value; renderProdGrid(); };
  $("barcodeInput").addEventListener("keydown",function(e){ if(e.key==="Enter"){ var v=e.target.value.trim(); if(v){ if(addToCart(v,1)){ e.target.value=""; e.target.focus(); } } } });
  $("scanCamBtn").onclick=openScanChoice;
  $("accountBtn").onclick=function(){ syncAccountUI(); var cu=$("accCfgUrlInput"); if(cu){ cu.value=backendCfg().apiBase||""; } openOv("overlayAccountModal"); };
  try{ localStorage.removeItem("fm_dev_v1"); }catch(e){} /* clear legacy sticky dev flag from earlier builds */
  applyDevMode();
  var devHideBtn=$("accDevHideBtn"); if(devHideBtn) devHideBtn.onclick=function(){ setDevMode(false); toast("Developer tools hidden","ok"); };
  var devUsersBtn=$("accDevUsersBtn"); if(devUsersBtn) devUsersBtn.onclick=function(){ loadDevUsers(); };
  var dcBtn=$("devControlsBtn"); if(dcBtn) dcBtn.onclick=function(){ var p=$("devControlsPanel"); p.hidden=!p.hidden; $("devPushPanel").hidden=true; $("devUsersPanel").hidden=true; if(!p.hidden) loadDevControls(); };
  var dpBtn=$("devPushBtn"); if(dpBtn) dpBtn.onclick=function(){ var p=$("devPushPanel"); p.hidden=!p.hidden; $("devControlsPanel").hidden=true; $("devUsersPanel").hidden=true; if(!p.hidden) refreshBroadcastStatus(); };
  var duTabBtn=$("devUsersTabBtn"); if(duTabBtn) duTabBtn.onclick=function(){ var p=$("devUsersPanel"); p.hidden=!p.hidden; $("devControlsPanel").hidden=true; $("devPushPanel").hidden=true; if(!p.hidden) loadDevUsersIntoPanel(); };
  var oc=$("bcModeOnceCheck"), oe=$("bcModeEveryCheck"), nc=$("bcNonCancelCheck");
  if(oc) oc.onchange=function(){ syncBcModeGroup(oc); };
  if(oe) oe.onchange=function(){ syncBcModeGroup(oe); };
  if(nc) nc.onchange=function(){ syncBcModeGroup(nc); };
  syncBcModeGroup(null); /* exactly one mode selected at all times (v1.10.2) */
  var dhb=$("devHealthBtn"); if(dhb) dhb.onclick=loadDevControls;
  var durb=$("devUsersRefreshBtn"); if(durb) durb.onclick=loadDevUsersIntoPanel;
  var dul=$("devUsersListEl"); if(dul) dul.addEventListener("click",function(e){ var ab=(e.target&&e.target.closest)?e.target.closest("[data-access-btn]"):null; if(ab){ setUserAccess(ab.getAttribute("data-email"),ab.getAttribute("data-access-btn")); return; } var t=(e.target&&e.target.closest)?e.target.closest("[data-email]"):null; if(t) enterUserPreview(t.getAttribute("data-email")); });
  var pxb=$("previewExitBtn"); if(pxb) pxb.onclick=function(){ exitUserPreview(false); };
  var dbr=$("devBroadcastRefreshBtn"); if(dbr) dbr.onclick=refreshBroadcastStatus;
  var dbcc=$("devBroadcastClearBtn"); if(dbcc) dbcc.onclick=clearBroadcast;
  var bdep=$("bcDeployBtn"); if(bdep) bdep.onclick=deployBroadcast;
  /* (developer mode is enabled only by the ?dev=1 link — see devModeOn above) */
  $("accLoginBtn").onclick=function(){ cloudLogin($("accEmailInput").value.trim(),$("accPassInput").value); };
  $("accRegisterBtn").onclick=function(){ cloudSignUp($("accEmailInput").value.trim(),$("accPassInput").value); };
  $("accGoogleBtn").onclick=function(){ cloudGoogle(); };
  $("accLogoutBtn").onclick=function(){ cloudLogout(); };
  $("accSyncBtn").onclick=function(){ pushCloud(); };
  $("accPullBtn").onclick=function(){ if(window.confirm("Replace data on this device with the latest cloud copy?")) pullCloud(true); };
  $("accMigrateBtn").onclick=function(){ migratePhotosToCloud(); };
  $("accSaveCfgBtn").onclick=function(){ try{ localStorage.setItem("fm_backendcfg_v1",JSON.stringify({apiBase:$("accCfgUrlInput").value.trim()})); }catch(e){} toast("Backend API URL saved on this device","ok"); initCloudAuth(); };
  $("scannerCloseBtn").onclick=function(){ closeOv("overlayScannerModal"); };
  $("camFrontBtn").onclick=function(){ setCamFacing("user"); };
  $("camBackBtn").onclick=function(){ setCamFacing("environment"); };
  $("scanAddMoreBtn").onclick=function(){ setQuickScan($("quickScanCheck").checked); closeScanDialog(); if($("overlayDeviceModal").classList.contains("open")){ var dv=$("scanDevInput"); if(dv) setTimeout(function(){ dv.focus(); },120); } else if($("overlayScannerModal").classList.contains("open")){ var mi=$("scanManualInput"); if(mi) setTimeout(function(){ mi.focus(); },120); } };
  $("scanPayBtn").onclick=function(){ setQuickScan($("quickScanCheck").checked); scanGoPay(); };
  $("scanResultXBtn").onclick=function(){ setQuickScan($("quickScanCheck").checked); closeScanDialog(); };
  $("quickScanCheck").onchange=function(e){ setQuickScan(e.target.checked); };
  $("quickScanModalCheck").onchange=function(e){ setQuickScan(e.target.checked); if(e.target.checked) toast("Quick-scan on — popups off"); };
  $("scanClearBtn").onclick=function(){ state.scanLog=[]; renderScanLog(); };
  $("scanClearTabBtn").onclick=function(){ state.scanLog=[]; renderScanLog(); };
  $("scanPayNowBtn").onclick=function(){ scanGoPay(); };
  $("scanPayNowTabBtn").onclick=function(){ scanGoPay(); };
  $("scanPayNowDevBtn").onclick=function(){ scanGoPay(); };
  $("scanClearDevBtn").onclick=function(){ state.scanLog=[]; renderScanLog(); };
  $("scanCamBtn2").onclick=openScanner;
  $("scanDevBtn2").onclick=openDeviceScanner;
  $("choiceCamBtn").onclick=openScanner;
  $("choiceDevBtn").onclick=openDeviceScanner;
  $("scanModeCamBtn1").onclick=openScanner;
  $("scanModeDevBtn1").onclick=openDeviceScanner;
  $("scanModeCamBtn2").onclick=openScanner;
  $("scanModeDevBtn2").onclick=openDeviceScanner;
  $("deviceCloseBtn").onclick=function(){ $("overlayDeviceModal").classList.remove("open"); var dv=$("scanDevInput"); if(dv) dv.value=""; devKeyTimes=[]; };
  $("deviceFocusBtn").onclick=function(){ var i=$("scanDevInput"); if(i) i.focus(); toast("Capture field focused — scan now"); };
  $("scanDevAddBtn").onclick=function(){ handleDeviceEntry($("scanDevInput").value); };
  $("scanDevTestBtn").onclick=function(){ var list=state.products; if(list.length){ handleDeviceEntry(list[0].sku); toast("Test scan sent"); } else toast("No products to test","err"); };
  $("scanDevInput").addEventListener("keydown",function(e){ devKeyTimes.push(Date.now()); if(devKeyTimes.length>40) devKeyTimes=devKeyTimes.slice(-40); if(e.key==="Enter"){ e.preventDefault(); handleDeviceEntry(e.target.value); } });
  $("scanDevInput").addEventListener("input",function(){ if(devKeyTimes.length>40) devKeyTimes=devKeyTimes.slice(-40); });
  $("quickScanDevCheck").onchange=function(e){ setQuickScan(e.target.checked); };
  $("scanLookupBtn").onclick=function(){ onScanText($("scanManualInput").value.trim()); };
  $("scanManualInput").addEventListener("keydown",function(e){ if(e.key==="Enter") onScanText(e.target.value.trim()); });
  $("discTypeSelect").onchange=function(e){ state.discount.type=e.target.value; renderCart(); };
  $("discValInput").oninput=function(e){ state.discount.value=Math.max(0,Number(e.target.value)||0); renderCart(); };
  $$(".payM").forEach(function(b){ b.onclick=function(){ setPayMethod(b.dataset.pay); }; });
  $$(".payOpt").forEach(function(b){ b.onclick=function(){ setPayMethod(b.dataset.pay); renderPayDialog(); }; });
  $("payTenderedInput").oninput=renderPayDialog;
  $$("#payQuickCtn button").forEach(function(b){ b.onclick=function(){ if(b.dataset.exact==="1"){ $("payTenderedInput").value=calcTotals().total.toFixed(2);} else { $("payTenderedInput").value=((Number($("payTenderedInput").value)||0)+Number(b.dataset.amt)).toFixed(2);} renderPayDialog(); }; });
  $("payConfirmBtn").onclick=function(){
    var t=calcTotals(), m=state.payMethod;
    if(m==="Cash"){
      var ten=Number($("payTenderedInput").value)||0;
      if(ten<t.total-0.001){ toast("Tendered amount is short","err"); beep(false); return; }
      $("tenderedInput").value=ten.toFixed(2); state.pendingPayRef="";
    } else {
      $("tenderedInput").value="";
      state.pendingPayRef=(m==="QR PH")?$("payQRRefEl").textContent:$("payCardRefInput").value.trim();
    }
    closeOv("overlayPayModal");
    completeSale();
  };
  $("tenderedInput").oninput=renderCart;
  $$("#quickCashCtn button").forEach(function(b){ b.onclick=function(){ if(b.dataset.exact==="1"){ $("tenderedInput").value=calcTotals().total.toFixed(2);} else { $("tenderedInput").value=( (Number($("tenderedInput").value)||0)+Number(b.dataset.amt) ).toFixed(2);} renderCart(); }; });
  $("cartCustomerInput").oninput=function(e){ state.customer=e.target.value; };
  $("clearCartBtn").onclick=function(){ if(!state.cart.length) return; if(confirm("Clear cart?")){ state.cart=[]; renderCart(); } };
  $("cartBarEl").onclick=function(){ if(isMobileView()){ setSheet(); return; } var c=$("cartCardEl"); if(c) c.scrollIntoView({behavior:"smooth",block:"center"}); };
  var scrim=document.createElement("div"); scrim.id="sheetScrimEl"; scrim.onclick=function(){ setSheet(false); }; document.body.appendChild(scrim);
  $("holdBtn").onclick=holdCart;
  $("chargeBtn").onclick=openPayDialog;
  $("successPrintBtn").onclick=function(){ window._lastReceiptHTML=$("successReceiptEl").innerHTML; printCurrentReceipt(); };
  $("successNewBtn").onclick=function(){ closeOv("overlaySuccessModal"); };
  $("printReceiptBtn").onclick=function(){ window._lastReceiptHTML=$("receiptViewEl").innerHTML; printCurrentReceipt(); };
  // inventory
  $("invSearchInput").oninput=function(e){ state.invSearch=e.target.value; renderInv(); };
  $("invCatSelect").onchange=function(e){ state.invCat=e.target.value; renderInv(); };
  $("invStockSelect").onchange=function(e){ state.invStock=e.target.value; renderInv(); };
  $("invTaxInput").onchange=function(e){ state.settings.taxRate=Math.max(0,Number(e.target.value)||0); saveAll(); renderAll(); toast("Tax set to "+state.settings.taxRate+"%","ok"); };
  $("addProductBtn").onclick=function(){ openProductModal(null); };
  $("saveProductBtn").onclick=saveProduct;
  if($("pBadgeSel")) $("pBadgeSel").onchange=syncBadgeInputState;
  $("genSkuBtn").onclick=function(){ $("pSkuInput").value=genSku(); };
  $("pPhotoInput").onchange=function(e){ var f=e.target.files&&e.target.files[0]; if(!f) return; fileToPhotoDataURL(f,function(du){ if(!du) return; pendingPhoto=du; var pv=$("pPhotoPreviewEl"); pv.src=du; pv.style.display="block"; toast("Photo attached","ok"); }); };
  $("pPhotoClearBtn").onclick=function(){ pendingPhoto=null; var pv=$("pPhotoPreviewEl"); pv.removeAttribute("src"); pv.style.display="none"; $("pPhotoInput").value=""; };
  $("exportInvBtn").onclick=exportInventoryCSV;
  $("importInvInput").onchange=function(e){ if(e.target.files[0]) importInventoryCSV(e.target.files[0]); e.target.value=""; };
  $("resetDemoBtn").onclick=function(){ if(!requireLoginForProducts())return; if(confirm("Reset catalogue to default products? (sales kept)")){ state.products=seedProducts(); saveAll(); renderAll(); toast("Catalogue restored to defaults"); } };
  // barcodes
  $("bcProductSelect").onchange=function(){ var v=$("bcProductSelect").value; if(v!=="__custom") $("bcValueInput").value=v; updateBarcodePreview(); };
  $("bcFormatSelect").onchange=updateBarcodePreview;
  $("bcValueInput").oninput=function(){ if($("bcFormatSelect").value==="CODE128") updateBarcodePreviewSoft(); };
  $("bcPrintOneBtn").onclick=function(){ printSingleLabel(currentBarcodeValue()); };
  $("bcDownloadSvgBtn").onclick=downloadSVG;
  $("bcDownloadPngBtn").onclick=downloadPNG;
  $("printLabelsBtn").onclick=printLabelSheet;
  // receipts
  $("receiptSearchInput").oninput=function(e){ state.receiptFilter=e.target.value; renderReceipts(); };
  $("exportSalesBtn").onclick=exportSalesCSV;
  $("repRangeSelect").onchange=renderReports;
  $("exportRepBtn").onclick=exportReportCSV;
  $("cashierSelect").onchange=function(e){ state.settings.cashier=e.target.value; saveAll(); renderCart(); };
  $("pinOkBtn").onclick=function(){ if($("pinInput").value===state.settings.voidPin&&$("pinInput").value!=="") closePin(true); else { $("pinErrEl").hidden=false; beep(false); } };
  $("pinCancelBtn").onclick=function(){ closePin(false); };
  $("pinCancelXBtn").onclick=function(){ closePin(false); };
  $("pinInput").addEventListener("keydown",function(e){ if(e.key==="Enter") $("pinOkBtn").click(); });
  $("exportBackupBtn").onclick=exportBackup;
  $("viewAutoBtn").onclick=function(){ setViewMode("auto"); };
  $("viewMobileBtn").onclick=function(){ setViewMode("mobile"); };
  $("viewDesktopBtn").onclick=function(){ setViewMode("desktop"); };
  window.addEventListener("resize",fitDesktopZoom);
  window.addEventListener("orientationchange",function(){ setTimeout(fitDesktopZoom,300); });  $("importBackupInput").onchange=function(e){ if(e.target.files[0]) importBackup(e.target.files[0]); e.target.value=""; };
  $("shiftOpenBtn").onclick=openShift;
  $("shiftCloseBtn").onclick=closeShift;
  $("shiftCountInput").oninput=updateShiftDiff;
  // settings
  $("settingsBtn").onclick=function(){ var s=state.settings; $("sNameInput").value=s.storeName; $("sAddrInput").value=s.address; $("sPhoneInput").value=s.phone; $("sTaxInput").value=s.taxRate; $("sCurrInput").value=s.currency; $("sFooterInput").value=s.footer; $("sCashiersInput").value=(s.cashiers||["Cashier"]).join(", "); $("sNicknameInput").value=s.cashierNickname||""; $("sPinInput").value=s.voidPin||""; qrDraftValue=s.qrImage||""; qrDraftDirty=false; syncSettingsQrPreview(); syncViewButtons(); openOv("overlaySettingsModal"); };
  $("saveSettingsBtn").onclick=function(){
    if(previewMode){ toast("Preview mode (read-only) — hindi puwedeng mag-save ng settings","err"); return; }
    var cl=String($("sCashiersInput").value||"").split(",").map(function(x){ return x.trim().slice(0,24); }).filter(function(x){ return x; });
    if(!cl.length) cl=["Cashier"];
    var nickS=String($("sNicknameInput").value||"").trim().slice(0,24);
    if(nickS&&cl.indexOf(nickS)<0) cl.unshift(nickS);
    state.settings={storeName:$("sNameInput").value.trim()||"DANSOFT",address:$("sAddrInput").value.trim(),phone:$("sPhoneInput").value.trim(),taxRate:Math.max(0,Number($("sTaxInput").value)||0),currency:$("sCurrInput").value.trim()||"₱",footer:$("sFooterInput").value,
      cashiers:cl,cashier:(nickS||(cl.indexOf(state.settings.cashier)>=0?state.settings.cashier:cl[0])),cashierNickname:nickS,voidPin:String($("sPinInput").value||"").replace(/\D/g,"").slice(0,6),qrImage:qrDraftDirty?qrDraftValue:(state.settings.qrImage||"")};
    $("storeNameEl").textContent=state.settings.storeName; saveAll(); closeOv("overlaySettingsModal"); renderAll(); populateCashiers(); toast("Settings saved","ok"); };
  /* QR PH image: settings draft (upload/remove apply on Save) + payment-dialog quick add */
  $("sQrUploadBtn").onclick=function(){ if(previewMode){ toast("Preview mode (read-only)","err"); return; } $("sQrFileInput").click(); };
  $("sQrFileInput").onchange=function(e){ var f=e.target.files&&e.target.files[0]; e.target.value=""; if(!f) return; toast("Processing QR image…"); processQrFile(f,function(v){ if(!v) return; qrDraftValue=v; qrDraftDirty=true; syncSettingsQrPreview(); toast("QR image ready — tap Save","ok"); }); };
  $("sQrRemoveBtn").onclick=function(){ if(previewMode){ toast("Preview mode (read-only)","err"); return; } qrDraftValue=""; qrDraftDirty=true; syncSettingsQrPreview(); };
  var pickQrFromPayment=function(){ if(previewMode){ toast("Preview mode (read-only)","err"); return; } $("payQRFileInput").click(); };
  $("payQRAddBtn").onclick=pickQrFromPayment;
  $("payQRChangeBtn").onclick=pickQrFromPayment;
  $("payQRFileInput").onchange=function(e){ var f=e.target.files&&e.target.files[0]; e.target.value=""; if(!f) return; toast("Processing QR image…"); processQrFile(f,function(v){ if(!v) return; state.settings.qrImage=v; saveAll(); renderPayDialog(); toast("QR image saved","ok"); }); };
  $("nicknameSaveBtn").onclick=saveCashierNickname;
  $("nicknameSkipBtn").onclick=function(){ closeOv("overlayNicknameModal"); };
  $("nicknameXBtn").onclick=function(){ closeOv("overlayNicknameModal"); };
  $("nicknameInput").addEventListener("keydown",function(e){ if(e.key==="Enter"){ e.preventDefault(); saveCashierNickname(); } });
  // modal closes
  $$("[data-close]").forEach(function(b){ b.onclick=function(){ closeOv(b.getAttribute("data-close")); }; });
  // global USB-wedge: fast digits + Enter anywhere routes through the scan pipeline
  // (works even without any scanner panel open; pairs the device mode on first detection)
  var buf="", lastT=0;
  document.addEventListener("keydown",function(e){
    if(e.key==="Enter"&&buf.length>=4){ var v=buf; buf=""; var tag=(document.activeElement&&document.activeElement.tagName)||""; if(tag!=="INPUT"&&tag!=="TEXTAREA"&&tag!=="SELECT"){ e.preventDefault(); if(!devPaired&&v.length>=4){ devPaired=true; updateDeviceStatus(); } switchTab("pos"); onScanText(v); } return; }
    if(/^[0-9]$/.test(e.key)){ var now=Date.now(); if(now-lastT>120) buf=e.key; else buf+=e.key; lastT=now; }
    else if(e.key!=="Enter"){ /* keep buffer only for digits */ }
  });
}
function updateBarcodePreviewSoft(){ var v=$("bcValueInput").value.trim()||"0"; var svg=$("bcPreviewSvg"); svg.innerHTML=""; drawBarcodeInto(svg,v,$("bcFormatSelect").value); schedulePngCacheSoon(); }

function initSplash(){
  var splash=$("dansoftSplash"); if(!splash) return;
  var timer=null;
  function buildOrbs(){
    splash.querySelectorAll(".orb").forEach(function(p){ p.remove(); });
    for(var i=0;i<22;i++){
      var p=document.createElement("i"); p.className="orb";
      p.style.setProperty("--x",(Math.random()*100)+"%");
      p.style.setProperty("--d",(Math.random()*1.8)+"s");
      p.style.setProperty("--t",(2.8+Math.random()*2.5)+"s");
      splash.appendChild(p);
    }
  }
  function hideSplash(){
    if(splash.classList.contains("leaving")) return;
    splash.classList.add("leaving");
    splash.setAttribute("aria-hidden","true");
    if(timer) clearTimeout(timer);
  }
  function showSplash(){
    splash.classList.remove("leaving");
    splash.setAttribute("aria-hidden","false");
    var animated=splash.querySelectorAll(".splash-content,.logo,.wordmark,.wordline,.caption");
    animated.forEach(function(el){ el.style.animation="none"; });
    void splash.offsetWidth;
    animated.forEach(function(el){ el.style.animation=""; });
    buildOrbs();
    if(timer) clearTimeout(timer);
    timer=setTimeout(hideSplash,3200);
  }
  splash.addEventListener("click",hideSplash);
  splash.addEventListener("keydown",function(e){ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); hideSplash(); } });
  window.showDansoftSplash=showSplash;
  buildOrbs();
  timer=setTimeout(hideSplash,3200);
}

async function init(){
  initSplash();
  bind();
  var _uid1=cloudUid(); var _p1=_uid1?loadAccountProducts(_uid1):null; state.products=_p1||[]; /* signed out = no products */
  state.sales=Store.readLocal(LS.sales,[]);
  state.settings=Store.readLocal(LS.settings,null);
  state.holds=Store.readLocal(LS.holds,[]);
  state.seq=Store.readLocal(LS.seq,1001);
  state.shifts=Store.readLocal(LS.shifts,null)||{current:null,history:[]};
  try{ var qstored=JSON.parse(localStorage.getItem("fm_quickscan_v2")); state.quickScan=(qstored===null||qstored===undefined)?true:qstored===true; }catch(qe){ state.quickScan=true; }
  try{ var sm=localStorage.getItem("fm_scanmode_v1"); state.scanMode=(sm==="device")?"device":"camera"; }catch(sme){ state.scanMode="camera"; }
  try{ var cf=localStorage.getItem("fm_camfacing_v1"); state.cameraFacing=(cf==="environment")?"environment":"user"; }catch(cfe){ state.cameraFacing="user"; }
  state.viewMode=readViewMode();
  await Store.pullKv();
  // re-read after kv pull (kv only fills missing)
  var _uid2=cloudUid(); var _p2=_uid2?loadAccountProducts(_uid2):null; state.products=_p2||[];
  state.sales=Store.readLocal(LS.sales,[])||state.sales;
  state.shifts=Store.readLocal(LS.shifts,null)||state.shifts||{current:null,history:[]};
  if(cloudUid()&&(!state.products||!state.products.length)){ state.products=seedProducts(); }
  if(!state.settings){ state.settings=defaultSettings(); }
  else { var d0=defaultSettings(); ["cashiers","cashier","cashierNickname","voidPin"].forEach(function(k){ if(state.settings[k]===undefined) state.settings[k]=d0[k]; });
    if(!Array.isArray(state.settings.cashiers)||!state.settings.cashiers.length) state.settings.cashiers=["Cashier"];
    if(state.settings.cashiers.indexOf(state.settings.cashier)<0) state.settings.cashier=state.settings.cashiers[0]; }
  // one-time migration: old installs stored in USD ($) → convert to PHP (₱)
  if(state.settings.currency==="$"){
    state.settings.currency="₱";
    state.products.forEach(function(p){
      p.price=Math.round((p.price*58)*100)/100;
      p.cost=Math.round((p.cost*58)*100)/100;
    });
  }
  // one-time rebrand: old installs stored "FreshMart Grocery", "MING GROCERY", "Resto Bar" or "Dansoft" → "DANSOFT"
  // (custom names are left untouched)
  if(state.settings.storeName==="FreshMart Grocery"){ state.settings.storeName="DANSOFT"; }
  if(state.settings.storeName==="MING GROCERY"){ state.settings.storeName="DANSOFT"; }
  if(state.settings.storeName==="Resto Bar"){ state.settings.storeName="DANSOFT"; }
  if(state.settings.storeName==="Dansoft"){ state.settings.storeName="DANSOFT"; }
  if(!Array.isArray(state.sales)) state.sales=[];
  if(!state.shifts||typeof state.shifts!=="object") state.shifts={current:null,history:[]};
  if(!Array.isArray(state.shifts.history)) state.shifts.history=[];
  mergeSeedProducts();
  saveAll();
  $("storeNameEl").textContent=state.settings.storeName;
  var _ve=$("appVersionEl"); if(_ve) _ve.textContent=APP_VERSION;
  try{ initCloudAuth(); }catch(e){}
  try{ setTimeout(checkBroadcastPopup,700); }catch(e){} /* developer broadcast pop-up (v1.10.0) */
  renderAll();
  try{ syncScanModeUI(); updateDeviceStatus(); }catch(sui){}
  try{ applyViewMode(state.viewMode); }catch(svi){}
  setInterval(function(){ var d=new Date(); var el=$("clockEl"); if(el) el.textContent=d.toLocaleDateString([],{weekday:"short",month:"short",day:"numeric"})+" • "+d.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"}); },1000);
  switchTab("pos");
  window.FreshMart={version:APP_VERSION,cloudUser:function(){return cloudUser;},backendReady:function(){return backendOk;},state:state,addToCart:addToCart,findBySku:findBySku,onScanText:onScanText,openScanChoice:openScanChoice,openScanner:openScanner,openDeviceScanner:openDeviceScanner,seedProducts:seedProducts,setViewMode:setViewMode,readViewMode:readViewMode,applyViewMode:applyViewMode,fitDesktopZoom:fitDesktopZoom};
}
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",init); else init();
})();
