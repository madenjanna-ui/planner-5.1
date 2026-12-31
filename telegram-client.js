// MD·planner: Telegram identity and opt-in cloud sync. No bot token in frontend.
const MDP_GOOGLE_URL = "https://script.google.com/macros/s/AKfycbwykwbXC2Z0EbN-_UrwHMs1iKFHtf29u39he-gclv-nBjynYm6eXtvKjL3mVCoiaTA8/exec"; // Set to the published Apps Script /exec URL after deployment.
const MDP_ENDPOINT_KEY="mdplanner_google_endpoint_v1";
const MDP_SESSION_KEY="mdplanner_telegram_session_v1";
const MDP_SYNC_KEY="mdplanner_google_sync_v1";
let mdpState=null,mdpPair=null,mdpTimer=0,mdpBusy=false,mdpRemoteEnabled=true,mdpLastRemoteRev=0,mdpQueued=0;
const mdpEl=id=>document.getElementById(id);
function mdpRead(key){try{return JSON.parse(localStorage.getItem(key)||"null")}catch(_){return null}}
function mdpSet(key,value){if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,JSON.stringify(value))}
function mdpEndpoint(){return MDP_GOOGLE_URL||localStorage.getItem(MDP_ENDPOINT_KEY)||"";}
function mdpValidUrl(s){try{const u=new URL(s);return u.protocol==="https:"&&u.hostname==="script.google.com"&&/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(u.pathname)&&!u.search&&!u.hash}catch(_){return false}}
function mdpSession(){const s=mdpRead(MDP_SESSION_KEY);return s&&s.token&&s.user?.id?s:null}
function mdpMessage(s){const el=mdpEl("mdpTelegramStatus");if(el)el.textContent=s}
function mdpError(e){return ({unauthorized:"Войдите через Telegram заново.",telegram_expired:"Закройте и снова откройте мини-приложение.",invalid_telegram:"Не удалось подтвердить Telegram-профиль.",conflict:"Дела изменились на другом устройстве. Выберите, какую версию сохранить.",data_too_large:"Слишком много данных для облачной синхронизации.",rate_limit:"Слишком много запросов. Попробуйте позже.",busy:"Сервер занят, попробуйте ещё раз.",pair_expired:"Ссылка устарела. Начните подключение заново.",wait_one_minute:"Тест можно запускать раз в минуту.",server_error:"Ошибка Google Apps Script.",not_configured:"Сначала настройте Google Apps Script."})[e.message]||e.message||"Ошибка соединения."}
async function mdpApi(action,data={},auth=true){
  const url=mdpEndpoint();if(!mdpValidUrl(url))throw Error("Google Apps Script ещё не подключён.");
  const session=mdpSession();const payload={...data,action,...(auth&&session?{token:session.token}:{})};
  const res=await fetch(url,{method:"POST",headers:{"Content-Type":"text/plain;charset=UTF-8"},body:JSON.stringify(payload),redirect:"follow",credentials:"omit",signal:AbortSignal.timeout(45000)});
  if(!res.ok)throw Error("Google: "+res.status);
  const parsed=await res.json();if(!parsed.ok){const e=Error(parsed.error||"server_error");e.revision=parsed.revision;throw e;}return parsed;
}
function mdpSnap(){return JSON.parse(JSON.stringify({tasks:appData.tasks||{},recurrences:appData.recurrences||[]}));}
async function mdpDigest(s){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(s)));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("")}
function mdpJobs(s){const now=Date.now(),jobs=[];for(const [date,list] of Object.entries(s.tasks||{})){if(!Array.isArray(list))continue;for(const task of list){const due=reminderDue(date,task);if(due===null||due<now||due>now+400*86400000||!task.reminderId)continue;jobs.push({key:date+"|"+task.reminderId+"|"+due,due,body:(date.split("-").reverse().slice(0,2).join(".")+" "+task.time+" — "+task.text).slice(0,280)});}}return jobs.sort((a,b)=>a.due-b.due).slice(0,1000)}
function mdpSaveState(state){mdpState=state;mdpSet(MDP_SYNC_KEY,state);}
function mdpRender(){
  const session=mdpSession(),connected=!!session,enabled=!!(mdpState?.enabled&&mdpState.uid===session?.user.id);
  mdpEl("mdpTelegramLogin").hidden=connected;mdpEl("mdpTelegramLogout").hidden=!connected;
  mdpEl("mdpTelegramControls").hidden=!connected;mdpEl("mdpTelegramProfile").textContent=connected?"Telegram: "+session.user.name:"Telegram не подключён";
  mdpEl("mdpTelegramEnable").textContent=enabled?"Синхронизировать сейчас":"Подключить облако и напоминания";
  mdpEl("mdpTelegramResume").textContent=mdpRemoteEnabled?"Остановить Telegram-напоминания":"Возобновить Telegram-напоминания";
  mdpEl("mdpTelegramResolve").hidden=!enabled;mdpEl("mdpTelegramTest").disabled=!connected;
}
async function mdpAcceptSession(data){
  const prev=mdpSession();mdpSet(MDP_SESSION_KEY,{token:data.token,user:data.user});
  const saved=mdpRead(MDP_SYNC_KEY);
  mdpState=saved?.uid===data.user.id&&(!prev||prev.user.id===data.user.id)?saved:null;
  if(!mdpState)mdpSaveState({uid:data.user.id,enabled:false,revision:0,digest:""});
  mdpPair=null;mdpEl("mdpTelegramBotLink").hidden=true;mdpRender();
  const p=await mdpApi("profile");mdpRemoteEnabled=p.remindersEnabled!==false;mdpLastRemoteRev=p.revision;mdpQueued=p.queued;
  mdpMessage("Профиль подтверждён. "+(p.hasCloud?"В облаке уже есть дела.":"Дела ещё не сохранены в облаке.")+" Подключите синхронизацию, чтобы отправлять напоминания.");
  mdpRender();if(mdpState.enabled)mdpQueue();
}
async function mdpStartLogin(){
  const tg=window.Telegram?.WebApp;
  if(tg?.initData){await mdpAcceptSession(await mdpApi("telegramLogin",{initData:tg.initData},false));return;}
  const p=await mdpApi("pairCreate",{},false);mdpPair={code:p.code,expires:Date.now()+600000};
  const link=mdpEl("mdpTelegramBotLink");link.href=p.url;link.hidden=false;
  mdpMessage("Откройте бота, нажмите Start и вернитесь в планер. Подтверждение может занять минуту.");
}
async function mdpCheckPair(){if(!mdpPair||mdpBusy)return;if(Date.now()>mdpPair.expires){mdpPair=null;mdpMessage("Ссылка устарела, подключитесь снова.");return;}try{const r=await mdpApi("pairCheck",{code:mdpPair.code},false);if(!r.pending)await mdpAcceptSession(r)}catch(e){if(e.message==="pair_expired"){mdpPair=null;mdpMessage(mdpError(e));}}}
function mdpApply(s){
  appData.tasks=s.tasks||{};appData.recurrences=s.recurrences||[];
  window.tasks=appData.tasks;saveStorage();if(typeof renderWeek==="function")renderWeek();
}
async function mdpUpload(revision,s){
  const r=await mdpApi("sync",{revision,snapshot:s,jobs:mdpJobs(s)});
  mdpSaveState({uid:mdpSession().user.id,enabled:true,revision:r.revision,digest:await mdpDigest(s)});
  mdpLastRemoteRev=r.revision;mdpQueued=r.queued;
  mdpMessage("Синхронизировано. Напоминаний в очереди: "+r.queued+".");mdpRender();
}
async function mdpSync(force=false){
  if(mdpBusy||!mdpSession()||!mdpState?.enabled||mdpState.uid!==mdpSession().user.id)return;
  mdpBusy=true;
  try{
    const local=mdpSnap(),localDigest=await mdpDigest(local),remote=await mdpApi("pull");mdpRemoteEnabled=remote.remindersEnabled!==false;mdpQueued=remote.queued;mdpLastRemoteRev=remote.revision;
    if(remote.revision!==mdpState.revision){
      if(localDigest!==mdpState.digest||await mdpDigest(mdpSnap())!==localDigest){mdpMessage("Есть изменения на двух устройствах. Выберите версию в настройках.");return;}
      if(remote.snapshot){
        mdpApply(remote.snapshot);mdpSaveState({uid:mdpSession().user.id,enabled:true,revision:remote.revision,digest:await mdpDigest(remote.snapshot)});
      }
      mdpMessage("Облачные дела обновлены. Напоминаний: "+remote.queued+".");
    } else if(force||localDigest!==mdpState.digest){await mdpUpload(remote.revision,local);}
    else mdpMessage("Синхронизировано. Напоминаний в очереди: "+remote.queued+".");
  }catch(e){mdpMessage("Данные на устройстве сохранены. "+mdpError(e));}
  finally{mdpBusy=false;mdpRender();}
}
function mdpQueue(){if(!mdpState?.enabled)return;clearTimeout(mdpTimer);mdpTimer=setTimeout(()=>mdpSync(),1800);}
async function mdpEnable(){
  if(mdpBusy)return;if(mdpState?.enabled){await mdpSync(true);return;}
  mdpBusy=true;
  try{
    const remote=await mdpApi("pull");mdpRemoteEnabled=remote.remindersEnabled!==false;
    if(remote.snapshot){
      if(!confirm("Загрузить дела из вашего облака? Локальные дела и повторения будут заменены. Перед этим можно сделать резервную копию в настройках."))return;
      mdpApply(remote.snapshot);mdpSaveState({uid:mdpSession().user.id,enabled:true,revision:remote.revision,digest:await mdpDigest(remote.snapshot)});mdpMessage("Облачные дела загружены.");
    }else{
      if(!confirm("Сохранить ваши дела и повторения в личном облачном профиле Google и запланировать Telegram-напоминания?"))return;
      await mdpUpload(remote.revision,mdpSnap());
    }
    mdpRender();
  }catch(e){mdpMessage(mdpError(e));}finally{mdpBusy=false;}
}
async function mdpResolve(upload){
  if(mdpBusy)return;mdpBusy=true;
  try{
    const r=await mdpApi("pull");
    if(upload){if(!confirm("Заменить облачные дела локальными? Изменения с других устройств будут заменены."))return;await mdpUpload(r.revision,mdpSnap());}
    else{if(!r.snapshot){mdpMessage("В облаке пока нет дел.");return;}if(!confirm("Заменить локальные дела облачными? Сделайте резервную копию, если нужно сохранить местные изменения."))return;mdpApply(r.snapshot);mdpSaveState({uid:mdpSession().user.id,enabled:true,revision:r.revision,digest:await mdpDigest(r.snapshot)});mdpMessage("Облачные дела загружены.");}
  }catch(e){mdpMessage(mdpError(e));}finally{mdpBusy=false;mdpRender();}
}
function initMDPTelegram(){
  if(!mdpEl("mdpTelegramStatus"))return;
  const config=mdpEl("mdpTelegramConfig");config.hidden=!!MDP_GOOGLE_URL;
  mdpEl("mdpGoogleUrl").value=mdpEndpoint();
  mdpEl("mdpGoogleSave").onclick=()=>{const u=mdpEl("mdpGoogleUrl").value.trim();if(!mdpValidUrl(u)){mdpMessage("Нужен адрес Google Apps Script, заканчивающийся на /exec.");return;}if(u!==mdpEndpoint()){mdpSet(MDP_SESSION_KEY,null);mdpSaveState(null);localStorage.setItem(MDP_ENDPOINT_KEY,u);}mdpMessage("Адрес сохранён. Теперь можно войти.");mdpRender();};
  mdpEl("mdpTelegramLogin").onclick=()=>mdpStartLogin().catch(e=>mdpMessage(mdpError(e)));
  mdpEl("mdpTelegramEnable").onclick=mdpEnable;
  mdpEl("mdpTelegramSaveLocal").onclick=()=>mdpResolve(true);mdpEl("mdpTelegramLoadCloud").onclick=()=>mdpResolve(false);
  mdpEl("mdpTelegramLogout").onclick=async()=>{if(!confirm("Выйти из Telegram-профиля? Дела на устройстве останутся, очередь облачных напоминаний не изменится."))return;try{await mdpApi("logout")}catch(_){}mdpSet(MDP_SESSION_KEY,null);mdpSaveState(null);mdpRender();mdpMessage("Вы вышли из профиля.");};
  mdpEl("mdpTelegramTest").onclick=async()=>{try{const tg=window.Telegram?.WebApp;if(tg?.requestWriteAccess)tg.requestWriteAccess(()=>{});await mdpApi("test");mdpMessage("Тест запланирован. Закройте планер; сообщение должно прийти через 1–2 минуты или позже.");}catch(e){mdpMessage(mdpError(e));}};
  mdpEl("mdpTelegramResume").onclick=async()=>{try{if(mdpRemoteEnabled){if(!confirm("Остановить Telegram-напоминания для этого профиля на всех устройствах?"))return;await mdpApi("pause");mdpRemoteEnabled=false;mdpMessage("Telegram-напоминания остановлены.");}else{await mdpApi("resume");mdpRemoteEnabled=true;await mdpSync(true);mdpMessage("Telegram-напоминания включены.");}mdpRender();}catch(e){mdpMessage(mdpError(e));}};
  mdpState=mdpRead(MDP_SYNC_KEY);mdpRender();
  async function tryMini(){const tg=window.Telegram?.WebApp;if(tg?.initData){tg.ready();tg.expand();if(mdpValidUrl(mdpEndpoint())&&(!mdpSession()||String(mdpSession().user.id)!=="tg:"+String(tg.initDataUnsafe?.user?.id)))try{await mdpStartLogin()}catch(e){mdpMessage(mdpError(e));}}}
  setTimeout(tryMini,1200);
  if(mdpSession())mdpApi("profile").then(p=>{mdpRemoteEnabled=p.remindersEnabled!==false;mdpRender();if(mdpState?.enabled)mdpQueue();}).catch(e=>mdpMessage(mdpError(e)));
  setInterval(mdpCheckPair,5000);setInterval(()=>{if(document.visibilityState==="visible"&&mdpState?.enabled)mdpSync()},60000);
  window.addEventListener("online",mdpQueue);window.addEventListener("focus",()=>{mdpCheckPair();mdpQueue()});
}
