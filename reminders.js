// MD·planner — local reminder scheduling; no server or external data transfer.
const REMINDER_LOG="MaDenFlow_reminders_v1";
const REMINDER_DAY=86400000;
function setTaskReminder(value){
  const field=document.getElementById("taskReminder");
  field.value=normalizeReminder(value);
  field.disabled=!document.getElementById("newTaskTime").value;
}
function getTaskReminder(){return normalizeReminder(document.getElementById("taskReminder").value);}
document.getElementById("newTaskTime").addEventListener("input",()=>{
  document.getElementById("taskReminder").disabled=!document.getElementById("newTaskTime").value;
});
function reminderDue(date,task){
  const offset=normalizeReminder(task.reminder);
  if(task.done||offset==="off"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(task.time||""))return null;
  const time=new Date(date+"T"+task.time+":00").getTime();
  return Number.isFinite(time)?time-Number(offset)*60000:null;
}
function dueReminders(data,now,log){
  const from=Math.max(now-REMINDER_DAY,Number(data.settings?.remindersEnabledAt)||0);
  const out=[];
  for(const [date,list] of Object.entries(data.tasks||{})){
    if(!Array.isArray(list))continue;
    for(const task of list){
      const due=reminderDue(date,task);
      if(due===null||due<from||due>now||!task.reminderId)continue;
      const key=date+"|"+task.reminderId+"|"+due;
      if(!Object.hasOwn(log,key))out.push({date,task,due,key});
    }
  }
  return out.sort((a,b)=>a.due-b.due);
}
function readReminderLog(){
  try{const data=JSON.parse(localStorage.getItem(REMINDER_LOG)||"{}");return data&&typeof data==="object"&&!Array.isArray(data)?data:{};}catch(_){return {};}
}
function readReminderData(){
  try {return JSON.parse(localStorage.getItem(STORAGE_KEY))||appData;} catch(_){return appData;}
}
async function showMaDenNotification(title,body,tag){
  const options={body,tag,icon:new URL("icons/icon-192.png",document.baseURI).href,data:{app:"madenflow"}};
  if("serviceWorker" in navigator){
    const registration=await navigator.serviceWorker.getRegistration();
    if(registration?.active&&typeof registration.showNotification==="function"){
      await registration.showNotification(title,options);return;
    }
  }
  // Desktop browsers may support foreground notifications without a worker.
  new Notification(title,options);
}
let reminderBusy=false;
async function deliverDueReminders(){
  const data=readReminderData();
  if(!data.settings?.notifications||!("Notification" in window)||Notification.permission!=="granted")return;
  const now=Date.now(),log=readReminderLog();
  for(const key of Object.keys(log))if(Number(log[key])<now-7*REMINDER_DAY)delete log[key];
  // Bound a catch-up burst; remaining reminders are checked on the next tick.
  for(const reminder of dueReminders(data,now,log).slice(0,5)){
    const fresh=readReminderData();
    const current=(fresh.tasks?.[reminder.date]||[]).find(t=>t.reminderId===reminder.task.reminderId);
    if(!fresh.settings?.notifications||!current||reminderDue(reminder.date,current)!==reminder.due)continue;
    if(Object.hasOwn(readReminderLog(),reminder.key))continue;
    const dateText=reminder.date.split("-").reverse().slice(0,2).join(".");
    try{
      await showMaDenNotification("MD·planner",dateText+" "+current.time+" — "+current.text,"madenflow-"+reminder.key);
      log[reminder.key]=Date.now();
      const merged={...readReminderLog(),...log};
      for(const key of Object.keys(merged))if(Number(merged[key])<now-7*REMINDER_DAY)delete merged[key];
      localStorage.setItem(REMINDER_LOG,JSON.stringify(merged));
    }catch(err){console.warn("MD·planner reminder:",err.message);break;}
  }
}
async function checkTaskNotifications(){
  if(reminderBusy)return;
  reminderBusy=true;
  try{
    if(navigator.locks?.request)await navigator.locks.request("MaDenFlow-reminders",{ifAvailable:true},async lock=>{if(lock)await deliverDueReminders();});
    else await deliverDueReminders();
  }catch(err){console.warn("MD·planner reminders:",err.message);}
  finally{reminderBusy=false;}
}
setInterval(checkTaskNotifications,20000);
window.addEventListener("focus",checkTaskNotifications);
window.addEventListener("pageshow",checkTaskNotifications);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")checkTaskNotifications();});
