// MD·planner — bound Apps Script. No secrets belong in this file.
const APP_URL = 'https://madenjanna-ui.github.io/planner-5.1/';
const BOT_USERNAME = 'MDplanner_bot';
const P = PropertiesService.getScriptProperties();
const DAY = 86400000;
const PROFILE_COLUMNS = 16;
const SHEETS = ['MDP_Profiles','MDP_Sessions','MDP_Pairs'];
function setupMDPlanner() {
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  if(!ss) throw Error('Open this script from your Google spreadsheet.');
  const token=P.getProperty('MDPLANNER_BOT_TOKEN');
  if(!token) throw Error('Set MDPLANNER_BOT_TOKEN in Script properties.');
  const me=bot('getMe',{});
  if(String(me.username).toLowerCase()!==BOT_USERNAME.toLowerCase()) throw Error('Token belongs to a different bot: '+me.username);
  P.setProperty('MDPLANNER_SHEET_ID',ss.getId());
  for(const name of SHEETS) {
    let sh=ss.getSheetByName(name);if(!sh)sh=ss.insertSheet(name);
    if(sh.getMaxColumns()<PROFILE_COLUMNS)sh.insertColumnsAfter(sh.getMaxColumns(),PROFILE_COLUMNS-sh.getMaxColumns());
    if(sh.getLastRow()===0)sh.getRange(1,1,1,2).setValues([['key','data']]);
  }
  bot('deleteWebhook',{drop_pending_updates:false});
  bot('setChatMenuButton',{menu_button:{type:'web_app',text:'Открыть планер',web_app:{url:APP_URL}}});
  bot('setMyCommands',{commands:[{command:'start',description:'Открыть MD·planner'},{command:'help',description:'Как подключить напоминания'}]});
  for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==='plannerTick')ScriptApp.deleteTrigger(t);
  ScriptApp.newTrigger('plannerTick').timeBased().everyMinutes(1).create();
  console.log('MD·planner configured: @'+me.username);
}
function doGet(){return json({ok:true,app:'MD·planner',version:1,configured:!!(P.getProperty('MDPLANNER_SHEET_ID')&&P.getProperty('MDPLANNER_BOT_TOKEN'))});}
function json(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);}
function fail(code){throw new Error(code);}
function ss(){const id=P.getProperty('MDPLANNER_SHEET_ID');if(!id)fail('not_configured');return SpreadsheetApp.openById(id);}
function tbl(name){return ss().getSheetByName(name);}
function rows(name){const sh=tbl(name),n=sh.getLastRow();return n<2?[]:sh.getRange(2,1,n-1,PROFILE_COLUMNS).getValues().map((a,i)=>({row:i+2,key:String(a[0]),value:unpack(a.slice(1))})).filter(r=>r.key&&r.value);}
function unpack(a){try{return JSON.parse(a.filter(x=>typeof x==='string'&&x.startsWith('j:')).map(x=>x.slice(2)).join(''));}catch(e){return null;}}
function pack(v){const s=JSON.stringify(v);if(s.length>550000)fail('data_too_large');const a=[];for(let i=0;i<s.length;){let end=Math.min(s.length,i+38000);if(end<s.length&&/[\uD800-\uDBFF]/.test(s[end-1]))end--;a.push('j:'+s.slice(i,end));i=end;}while(a.length<PROFILE_COLUMNS-1)a.push('');return a;}
function get(name,key){return rows(name).find(x=>x.key===key);}
function put(name,key,v,existing){const sh=tbl(name),r=existing||get(name,key);sh.getRange(r?r.row:sh.getLastRow()+1,1,1,PROFILE_COLUMNS).setValues([[key,...pack(v)]]);}
function remove(name,r){if(r)tbl(name).deleteRow(r.row);}
function random(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
function hex(a){return a.map(x=>(x&255).toString(16).padStart(2,'0')).join('');}
function hash(s){return hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8));}
function bytes(s){return Utilities.newBlob(s).getBytes();}
function equal(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function parseInitData(raw,token,now){
  if(typeof raw!=='string'||raw.length>12000)fail('invalid_telegram');
  const kv={};for(const part of raw.split('&')){const i=part.indexOf('=');if(i<0)fail('invalid_telegram');const k=decodeURIComponent(part.slice(0,i).replace(/\+/g,' '));if(Object.prototype.hasOwnProperty.call(kv,k))fail('invalid_telegram');kv[k]=decodeURIComponent(part.slice(i+1).replace(/\+/g,' '));}
  const dataHash=kv.hash;delete kv.hash;
  const check=Object.keys(kv).sort().map(k=>k+'='+kv[k]).join('\n');
  const secret=Utilities.computeHmacSha256Signature(bytes(token),bytes('WebAppData'));
  const calculated=hex(Utilities.computeHmacSha256Signature(bytes(check),secret));
  if(!equal(dataHash,calculated))fail('invalid_telegram');
  const at=Number(kv.auth_date)*1000;if(!Number.isFinite(at)||now-at>600000||at-now>60000)fail('telegram_expired');
  const user=JSON.parse(kv.user||'{}');if(!Number.isSafeInteger(user.id)||user.id<=0)fail('invalid_telegram');
  return user;
}
function profile(user){const id='tg:'+user.id,r=get('MDP_Profiles',id);let v=r?r.value:{id,name:'',revision:0,snapshot:null,jobs:[],sent:{},updated:Date.now(),lastTest:0};v.name=String(user.first_name||'Пользователь').slice(0,80);put('MDP_Profiles',id,v,r);return v;}
function newSession(user){const token=random();put('MDP_Sessions','s:'+hash(token),{uid:user.id,expires:Date.now()+30*DAY});return {token,user:{id:user.id,name:user.name}};}
function auth(token){if(typeof token!=='string'||!/^[a-f0-9]{64}$/i.test(token))fail('unauthorized');const r=get('MDP_Sessions','s:'+hash(token));if(!r||r.value.expires<Date.now())fail('unauthorized');const p=get('MDP_Profiles',r.value.uid);if(!p)fail('unauthorized');return {session:r,profile:p};}
function validateSnapshot(s){
  if(!s||typeof s!=='object'||Array.isArray(s)||!s.tasks||typeof s.tasks!=='object'||Array.isArray(s.tasks)||!Array.isArray(s.recurrences))fail('invalid_tasks');
  if(JSON.stringify(s).length>250000)fail('data_too_large');
  let count=0;for(const [date,list] of Object.entries(s.tasks)){if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Array.isArray(list))fail('invalid_tasks');count+=list.length;if(count>5000)fail('data_too_large');}
  return {tasks:s.tasks,recurrences:s.recurrences};
}
function cleanJobs(jobs,now,sent){
  if(!Array.isArray(jobs)||jobs.length>1000)fail('too_many_reminders');
  const seen=new Set(),result=[];
  for(const j of jobs){if(!j||typeof j.key!=='string'||!/^[-A-Za-z0-9_|]{1,140}$/.test(j.key)||seen.has(j.key)||!Number.isSafeInteger(j.due)||j.due<now-60000||j.due>now+400*DAY||typeof j.body!=='string'||j.body.length>280||Object.prototype.hasOwnProperty.call(sent,j.key))continue;seen.add(j.key);result.push({key:j.key,due:j.due,body:j.body,retry:0});}
  return result;
}
function doPost(e){
  let lock;
  try{
    if(!e||!e.postData||e.postData.contents.length>1100000)fail('invalid_request');
    const input=JSON.parse(e.postData.contents);if(!input||typeof input.action!=='string')fail('invalid_request');
    // Public entry points are throttled globally; authenticated actions have a per-session throttle.
    const cache=CacheService.getScriptCache(),rateKey=input.action==='pairCheck'?'paircheck:'+hash(String(input.code||'')).slice(0,24):input.token&&/^[a-f0-9]{64}$/i.test(input.token)?'session:'+hash(input.token).slice(0,24):'public:'+input.action;
    const limit=input.action==='pairCheck'?30:input.token?35:30;
    const rate=Number(cache.get(rateKey)||0);if(rate>=limit)fail('rate_limit');cache.put(rateKey,String(rate+1),60);
    lock=LockService.getScriptLock();if(!lock.tryLock(15000))fail('busy');
    const now=Date.now(),action=input.action;
    if(action==='telegramLogin'){const user=parseInitData(input.initData,P.getProperty('MDPLANNER_BOT_TOKEN'),now);return json({ok:true,...newSession(profile(user))});}
    if(action==='pairCreate'){
      const list=rows('MDP_Pairs');for(const r of list.filter(x=>x.value.expires<now).reverse())remove('MDP_Pairs',r);
      if(list.filter(x=>x.value.expires>=now).length>=100)fail('busy');
      const code=random().slice(0,48);put('MDP_Pairs','p:'+hash(code),{expires:now+10*60000,uid:null});return json({ok:true,code,url:'https://t.me/'+BOT_USERNAME+'?start=link_'+code});
    }
    if(action==='pairCheck'){if(!/^[a-f0-9]{48}$/.test(input.code||''))fail('invalid_pair');const r=get('MDP_Pairs','p:'+hash(input.code));if(!r||r.value.expires<now)fail('pair_expired');if(!r.value.uid)return json({ok:true,pending:true});const p=get('MDP_Profiles',r.value.uid);if(!p)fail('invalid_pair');const result=newSession(p.value);remove('MDP_Pairs',r);return json({ok:true,...result});}
    const a=auth(input.token),p=a.profile.value;
    if(action==='profile')return json({ok:true,user:{id:p.id,name:p.name},revision:p.revision,hasCloud:!!p.snapshot,queued:p.jobs.length,remindersEnabled:p.remindersEnabled!==false});
    if(action==='pull')return json({ok:true,revision:p.revision,snapshot:p.snapshot,queued:p.jobs.length,remindersEnabled:p.remindersEnabled!==false});
    if(action==='sync'){
      if(input.revision!==p.revision)return json({ok:false,error:'conflict',revision:p.revision});
      const snapshot=validateSnapshot(input.snapshot),jobs=cleanJobs(input.jobs,now,p.sent||{});
      for(const j of p.jobs||[])if(j.key.startsWith('test-')&&j.due>=now-3600000)jobs.push(j);
      p.snapshot=snapshot;p.jobs=p.remindersEnabled===false?jobs.filter(j=>j.key.startsWith('test-')):jobs;p.revision++;p.updated=now;put('MDP_Profiles',p.id,p,a.profile);return json({ok:true,revision:p.revision,queued:p.jobs.length});
    }
    if(action==='test'){
      if(now-(p.lastTest||0)<60000)fail('wait_one_minute');
      p.lastTest=now;p.jobs.push({key:'test-'+now,due:now+60000,body:'🔔 Тестовое напоминание MD·planner. Всё работает!',retry:0});put('MDP_Profiles',p.id,p,a.profile);return json({ok:true,due:now+60000});
    }
    if(action==='logout'){remove('MDP_Sessions',a.session);return json({ok:true});}
    if(action==='pause'){p.remindersEnabled=false;p.jobs=[];put('MDP_Profiles',p.id,p,a.profile);return json({ok:true});}
    if(action==='resume'){p.remindersEnabled=true;put('MDP_Profiles',p.id,p,a.profile);return json({ok:true});}
    fail('unknown_action');
  }catch(err){const allowed=['invalid_request','invalid_telegram','telegram_expired','rate_limit','busy','not_configured','invalid_pair','pair_expired','unauthorized','conflict','data_too_large','invalid_tasks','too_many_reminders','wait_one_minute','unknown_action'];return json({ok:false,error:allowed.includes(err.message)?err.message:'server_error'});}
  finally{if(lock)try{lock.releaseLock();}catch(e){}}
}
function bot(method,data){
  const token=P.getProperty('MDPLANNER_BOT_TOKEN');if(!token)fail('not_configured');
  const result=UrlFetchApp.fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'post',contentType:'application/json',payload:JSON.stringify(data),muteHttpExceptions:true});
  const v=JSON.parse(result.getContentText());if(!v.ok){const e=new Error('telegram_error');e.code=v.error_code;e.retryAfter=v.parameters&&v.parameters.retry_after;throw e;}return v.result;
}
function botSend(uid,text,extra){return bot('sendMessage',Object.assign({chat_id:Number(uid.slice(3)),text},extra||{}));}
function plannerTick(){
  const lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
  try{
    if(!P.getProperty('MDPLANNER_SHEET_ID')||!P.getProperty('MDPLANNER_BOT_TOKEN'))return;
    let offset=Number(P.getProperty('MDPLANNER_UPDATE_OFFSET')||0);
    try{
      const updates=bot('getUpdates',{offset,limit:50,timeout:0,allowed_updates:['message']});
      for(const u of updates){
        const m=u.message;
        if(m&&m.chat.type==='private'&&m.from&&typeof m.text==='string'){
          const match=m.text.match(/^\/start(?:@\w+)?(?:\s+link_([a-f0-9]{48}))?$/);
          if(match||m.text==='/help'){
            const p=profile(m.from);
            if(match&&match[1]){const pair=get('MDP_Pairs','p:'+hash(match[1]));if(pair&&pair.value.expires>Date.now()&&!pair.value.uid){pair.value.uid=p.id;put('MDP_Pairs',pair.key,pair.value,pair);}}
            try{botSend(p.id,'MD·planner — ваш личный планер. Откройте приложение, чтобы настроить напоминания.',{reply_markup:{inline_keyboard:[[{text:'Открыть планер',web_app:{url:APP_URL}}]]}});}catch(e){}
          }
        }
        offset=u.update_id+1;P.setProperty('MDPLANNER_UPDATE_OFFSET',String(offset));
      }
    }catch(e){console.log('Telegram polling unavailable');}
    const now=Date.now();let budget=20;
    for(const r of rows('MDP_Profiles')){
      const p=r.value;let dirty=false;p.sent=p.sent||{};
      for(const k of Object.keys(p.sent))if(p.sent[k]<now-2*DAY){delete p.sent[k];dirty=true;}
      const keep=[];
      for(const j of p.jobs||[]){
        if(j.due<now-DAY||Object.prototype.hasOwnProperty.call(p.sent,j.key)){dirty=true;continue;}
        if(j.due>now||j.retry>now||budget<=0){keep.push(j);continue;}
        budget--;dirty=true;
        try{botSend(p.id,j.key.startsWith('test-')?j.body:'🔔 MD·planner\n'+j.body);p.sent[j.key]=now;}
        catch(e){if(e.code===403||e.code===400){j.retry=now+3600000;}else j.retry=now+Math.max(60000,(e.retryAfter||0)*1000);keep.push(j);}
      }
      if(dirty){p.jobs=keep;put('MDP_Profiles',p.id,p,r);}
    }
    // Daily cleanup avoids sheet growth without deleting user profiles.
    const day=Math.floor(now/DAY);if(P.getProperty('MDPLANNER_CLEANUP_DAY')!==String(day)){
      for(const name of ['MDP_Sessions','MDP_Pairs'])for(const r of rows(name).filter(x=>x.value.expires<now).reverse())remove(name,r);
      P.setProperty('MDPLANNER_CLEANUP_DAY',String(day));
    }
  }finally{lock.releaseLock();}
}
