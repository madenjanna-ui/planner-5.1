// Experimental isolated background notifications. Tasks remain local; only scheduled reminders are uploaded.
const MF_PUSH_URL="https://md-linkup-server.onrender.com/api/madenflow/";
const MF_PUSH_TOKEN="MaDenFlow_push_device_v1";
const MF_PUSH_ENABLED="MaDenFlow_push_enabled_v1";
let mfPushTimer,mfPushChain=Promise.resolve(),mfPushReady=false,mfPushCount=0;
function mfEnabled(){return localStorage.getItem(MF_PUSH_ENABLED)==="1";}
function mfToken(){
  let key=localStorage.getItem(MF_PUSH_TOKEN);
  if(!/^[a-f0-9]{64}$/.test(key||"")){key=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");localStorage.setItem(MF_PUSH_TOKEN,key)}
  return key;
}
function mfStatus(message){
  const el=document.getElementById("backgroundPushStatus");if(el)el.textContent=message;
  const btn=document.getElementById("backgroundPushBtn");if(btn)btn.textContent=mfEnabled()?"Отключить фоновые уведомления":"Подключить фоновые уведомления";
  const test=document.getElementById("backgroundPushTest");if(test)test.disabled=!mfPushReady;
}
async function mfRequest(path,method="GET",data){
  const response=await fetch(MF_PUSH_URL+path,{method,cache:"no-store",headers:{"Authorization":"Bearer "+mfToken(),...(data?{"Content-Type":"application/json"}:{})},...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(90000)});
  if(!response.ok)throw Error("сервер: "+response.status);
  return response.json();
}
function mfKeyBytes(key){return Uint8Array.from(atob(key.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(key.length/4)*4,"=")),x=>x.charCodeAt(0));}
async function mfSubscription(create=false){
  if(!navigator.serviceWorker||!window.PushManager)throw Error("Откройте установленный MD·planner с экрана «Домой».");
  const registration=await navigator.serviceWorker.ready;
  let subscription=await registration.pushManager.getSubscription();
  if(create){
    const {publicKey}=await mfRequest("key");
    const bytes=mfKeyBytes(publicKey);
    if(subscription&&String(new Uint8Array(subscription.options.applicationServerKey||[]))!==String(bytes)){
      await subscription.unsubscribe();subscription=null;
    }
    if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
  }
  if(!subscription)throw Error("Нет подписки. Подключите фоновые уведомления заново.");
  return subscription;
}
function mfJobs(){
  const now=Date.now(),jobs=[],log=readReminderLog();
  for(const [date,list] of Object.entries(appData.tasks||{})){
    if(!Array.isArray(list))continue;
    for(const task of list){
      const due=reminderDue(date,task);
      if(due===null||due<now-60000||due>now+400*86400000||!task.reminderId)continue;
      const key=date+"|"+task.reminderId+"|"+due;if(Object.hasOwn(log,key))continue;
      jobs.push({key,due,body:(date.split("-").reverse().slice(0,2).join(".")+" "+task.time+" — "+task.text).slice(0,280)});
    }
  }
  return jobs.sort((a,b)=>a.due-b.due).slice(0,500);
}
async function mfSync(){
  if(!mfEnabled())return;
  if(Notification.permission!=="granted"){mfPushReady=false;mfStatus("Разрешите уведомления в настройках устройства.");return;}
  try{
    const sub=await mfSubscription();
    const result=await mfRequest("sync","POST",{subscription:sub.toJSON(),jobs:appData.settings.notifications?mfJobs():[]});
    mfPushReady=true;mfPushCount=result.count;
    mfStatus("Подключено к тестовому серверу. Запланировано: "+mfPushCount+". Сервер может засыпать.");
  }catch(e){mfPushReady=false;mfStatus("Синхронизация не выполнена. "+e.message+" Повторим при открытии.");}
}
function mfQueue(){if(!mfEnabled())return;clearTimeout(mfPushTimer);mfPushTimer=setTimeout(()=>{mfPushChain=mfPushChain.then(mfSync,mfSync)},1500);}
function initBackgroundPush(){
  const btn=document.getElementById("backgroundPushBtn"),test=document.getElementById("backgroundPushTest");
  if(!btn||!test)return;
  mfStatus(mfEnabled()?"Проверяем подключение…":"Не подключено. Тестовый сервер, данные могут быть потеряны при перезапуске.");
  btn.onclick=async()=>{
    btn.disabled=true;test.disabled=true;
    try{
      if(mfEnabled()){
        localStorage.removeItem(MF_PUSH_ENABLED);mfPushReady=false;clearTimeout(mfPushTimer);
        await mfPushChain;
        const sub=await navigator.serviceWorker.ready.then(r=>r.pushManager.getSubscription());
        if(sub)await sub.unsubscribe();
        try{await mfRequest("subscription","DELETE")}catch(_){}
        mfStatus("Фоновые уведомления отключены.");
      }else{
        if(!window.Notification||!window.PushManager)throw Error("Установите MD·planner на экран «Домой».");
        if(Notification.permission!=="granted"&&await Notification.requestPermission()!=="granted")throw Error("Не получено разрешение.");
        mfStatus("Подключаем сервер…");
        await mfSubscription(true);
        localStorage.setItem(MF_PUSH_ENABLED,"1");appData.settings.notifications=true;appData.settings.remindersEnabledAt=Date.now();saveStorage();
        await mfSync();
      }
    }catch(e){mfPushReady=false;mfStatus(e.message||"Не удалось подключиться.");}
    finally{btn.disabled=false;test.disabled=!mfPushReady;}
  };
  test.onclick=async()=>{
    test.disabled=true;
    try{
      await mfPushChain;
      await mfRequest("test","POST",{});
      mfStatus("Тест запланирован через 1 минуту. Закройте планер и заблокируйте экран.");
    }catch(e){mfStatus("Тест не запланирован: "+e.message)}
    finally{test.disabled=!mfPushReady;}
  };
  if(mfEnabled())mfQueue();
  window.addEventListener("online",mfQueue);
  window.addEventListener("focus",mfQueue);
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")mfQueue()});
  setInterval(()=>{if(document.visibilityState==="visible")mfQueue()},60000);
}
