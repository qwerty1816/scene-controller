// ==UserScript==
// @name 🎬 서사컨트롤러
// @description 랙시들 전용 서사컨트롤러 🎬💜
// @namespace local.crack.scene
// @updateURL https://raw.githubusercontent.com/qwerty1816/scene-controller/main/scene-controller.user.js
// @downloadURL https://raw.githubusercontent.com/qwerty1816/scene-controller/main/scene-controller.user.js
// @version 0.9.2
// @match https://crack.wrtn.ai/*
// @match https://crack.wrtn.com/*
// @run-at document-start
// @grant none
// @sandbox raw
// @inject-into page
// ==/UserScript==
(()=>{'use strict';
// SC-only persistent fallback. Native site storage and APIs are never patched.
const sceneStore=(()=>{
 const DB='crack.scene.storage.fallback.v1', TABLE='values';
 const owned=k=>typeof k==='string'&&(
  /^crack\.scene\.v1:\/[^\r\n]+$/.test(k)||
  /^crack\.scene\.draft\.(?:(?:pending|deleted)\.)?v1:[a-f0-9]{24}$/i.test(k)||
  ['crack.scene.presets.v1','crack.scene.info.global.v1','crack.scene.comfort.v1','crack.scene.panel.size.v1','crack.scene.launch.position.free.v1'].includes(k)||
  /^crack\.scene\.release\.seen\.\d+\.\d+\.\d+$/.test(k));
 const cache=new Map(), dirty=new Map(), status=new Map();
 let db=null, opened=false, writing=false, scheduled=false, reason='', readProblem=false, listener=()=>{};
 const tell=()=>{try{listener();}catch{}};
 const ready=new Promise(resolve=>{
  let done=false,req,timer;
  const finish=(ok)=>{if(done)return;done=true;clearTimeout(timer);opened=true;readProblem=!ok;if(!ok){try{db?.close();}catch{}db=null;}resolve(ok);};
  timer=setTimeout(()=>finish(false),1800);
  try{
   req=indexedDB.open(DB,1);
   req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(TABLE))req.result.createObjectStore(TABLE);};
   req.onerror=()=>finish(false);req.onblocked=()=>finish(false);
   req.onsuccess=()=>{
    if(done){req.result.close();return;}
    db=req.result;
    db.onversionchange=()=>{db?.close();db=null;readProblem=true;tell();};
    db.onclose=()=>{db=null;readProblem=true;tell();};
    try{
     const tx=db.transaction(TABLE,'readonly'), rows=new Map(), cursor=tx.objectStore(TABLE).openCursor();
     cursor.onsuccess=()=>{const c=cursor.result;if(c){if(owned(c.key)&&(typeof c.value==='string'||c.value===null))rows.set(c.key,c.value);c.continue();}};
     tx.oncomplete=()=>{if(done)return;for(const [k,v] of rows)cache.set(k,v);finish(true);};
     tx.onabort=tx.onerror=()=>finish(false);
    }catch{finish(false);}
   };
  }catch{finish(false);}
 });
 function getItem(k){if(!owned(k))return null;if(cache.has(k))return cache.get(k);try{return localStorage.getItem(k);}catch{return null;}}
 function keys(){const out=new Set(cache.keys());try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(owned(k))out.add(k);}}catch{}return [...out];}
 // Keep related draft backup, deletion and content changes in the same fallback transaction.
 function family(k){const m=k.match(/^crack\.scene\.draft\.(?:(?:pending|deleted)\.)?v1:([a-f0-9]{24})$/i);return m?['crack.scene.draft.v1:','crack.scene.draft.pending.v1:','crack.scene.draft.deleted.v1:'].map(p=>p+m[1]):[k];}
 function fail(batch){for(const [k,entry] of batch)if(dirty.get(k)===entry||!dirty.has(k)&&cache.get(k)===entry.value){status.set(k,'failed');dirty.set(k,entry);}reason='보조 저장소 저장 실패';}
 function schedule(){if(scheduled||writing)return;scheduled=true;queueMicrotask(()=>{scheduled=false;flush();});}
 function flush(){
  if(writing||!dirty.size)return;
  const batch=new Map([...dirty].filter(([k])=>status.get(k)==='pending'));
  if(!batch.size)return;
  if(!db){fail(batch);tell();return;}
  writing=true;let tx,timer,finished=false;
  const finish=ok=>{
   if(finished)return;finished=true;clearTimeout(timer);writing=false;
   if(ok){
    for(const [k,entry] of batch){
     if(dirty.get(k)!==entry)continue;
     dirty.delete(k);status.delete(k);
     // Best-effort mirror only AFTER durable commit. Never evict anything to make room.
     try{if(localStorage.getItem(k)===entry.before){if(entry.value===null)localStorage.removeItem(k);else localStorage.setItem(k,entry.value);}}catch{}
    }
   }else fail(batch);
   tell();schedule();
  };
  try{
   tx=db.transaction(TABLE,'readwrite');
   tx.oncomplete=()=>finish(true);tx.onabort=tx.onerror=()=>finish(false);
   for(const [k,{value}] of batch)tx.objectStore(TABLE).put(value,k);
   timer=setTimeout(()=>{try{tx.abort();}catch{}finish(false);},4000);
  }catch{try{tx?.abort();}catch{}finish(false);}
 }
 function write(k,v){
  if(!owned(k))throw new Error('Unknown Scene Controller storage key');
  const group=family(k);
  // A fallback key remains authoritative even when normal storage becomes writable again.
  if(!group.some(x=>cache.has(x))){
   try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);return;}
   catch(e){reason=e?.name==='QuotaExceededError'?'저장 공간 부족':e?.name==='SecurityError'?'저장소 접근 제한':'기본 저장소 오류';}
  }
  let before;try{before=localStorage.getItem(k);}catch{}
  cache.set(k,v);dirty.set(k,{value:v,before});status.set(k,'pending');tell();schedule();
 }
 function retry(){for(const k of dirty.keys())status.set(k,'pending');tell();schedule();}
 function statusFor(prefix,room){
  const relevant=k=>k===prefix||k.startsWith(prefix+':')||!k.startsWith('crack.scene.v1:')&&(!k.startsWith('crack.scene.draft.')||k.endsWith(':'+room));
  const states=[...status].filter(([k])=>relevant(k)).map(([,v])=>v);
  return {failed:[...status.values()].includes('failed'),pending:states.includes('pending'),fallback:[...cache.keys()].some(relevant),readProblem,reason};
 }
 return {ready,getItem,keys,setItem:(k,v)=>write(k,String(v)),removeItem:k=>write(k,null),statusFor,keyStatus:k=>status.get(k)||null,retry,subscribe:fn=>{listener=fn;},isReady:()=>opened};
})();

// Early, opt-in first-page extension. The site's own subsequent cursor pagination is untouched.
const historyGate=(()=>{
 const prefsKey='crack.scene.comfort.v1',fallbackKey='crack.scene.history.fallback.v1';
 let localFallback=false,info=null,listener=null;
 const seen=new Set();
 const roomId=()=>location.pathname.match(/\/(?:episodes|chats|c)\/([a-f0-9]{24})(?:\/|$)/i)?.[1]||'';
 function prefs(){try{const v=JSON.parse(sceneStore.getItem(prefsKey)||'{}');return {enabled:v?.historyMore===true,limit:[20,50,80].includes(Number(v?.historyLimit))?Number(v.historyLimit):50};}catch{return {enabled:false,limit:50};}}
 function blocked(){try{return localFallback||sessionStorage.getItem(fallbackKey)==='1';}catch{return true;}}
 function report(text,id){if(id!==roomId())return;info={id,text};try{listener?.();}catch{}}
 function fail(id){localFallback=true;try{sessionStorage.setItem(fallbackKey,'1');}catch{}report('확장 요청 실패 · 다음 새로고침은 기본 20개로 복귀해요.',id);}
 function plan(method,raw,rest){
  try{
   const id=roomId(),p=prefs();
   if(!id||!p.enabled||p.limit<=20||blocked()||seen.has(id)||rest[0]===false||String(method).toUpperCase()!=='GET')return null;
   const u=new URL(raw,location.href);
   if(u.origin!=='https://crack-api.wrtn.ai'||u.pathname!=='/crack-gen/v3/chats/'+id+'/messages'||u.hash||u.username||u.password)return null;
   if([...u.searchParams.keys()].length!==1||u.searchParams.get('limit')!=='20')return null;
   u.searchParams.set('limit',String(p.limit));return {id,url:u.href,limit:p.limit};
  }catch{return null;}
 }
 // If the feature was off at document-start, leave the site's network functions entirely untouched.
 let attached=false;
 function attach(){if(attached||!prefs().enabled||prefs().limit<=20||blocked())return;try{
  const proto=XMLHttpRequest.prototype,original=proto.open,watchers=new WeakMap();
  proto.open=function(method,url,...rest){
   const prior=watchers.get(this);if(prior){this.removeEventListener('loadend',prior);watchers.delete(this);}
   const ticket=plan(method,url,rest);
   if(!ticket)return Reflect.apply(original,this,arguments);
   seen.add(ticket.id);
   let result;
   try{result=Reflect.apply(original,this,[method,ticket.url,...rest]);}
   catch{fail(ticket.id);return Reflect.apply(original,this,arguments);}
   report('처음 '+ticket.limit+'개 불러오는 중…',ticket.id);
   const done=()=>{
    watchers.delete(this);
    let count=null;
    try{
     if(this.status>=200&&this.status<300){
      const d=this.responseType==='json'?this.response:(!this.responseType||this.responseType==='text')?JSON.parse(this.responseText):null;
      if(Array.isArray(d?.data?.messages))count=d.data.messages.length;
     }
    }catch{}
    // Do not retry or synthesize responses; return to the native size on a subsequent refresh.
    if(this.status<200||this.status>=300||count===null){fail(ticket.id);return;}
    report('첫 로딩 '+ticket.limit+'개 요청 · '+count+'개 응답',ticket.id);
   };
   try{watchers.set(this,done);this.addEventListener('loadend',done,{once:true});}catch{}
   return result;
  };
  attached=true;
 }catch{}
 }
 attach();sceneStore.ready.then(attach);
 return {
  status(){return blocked()?'기본 20개 안전 모드 · 설정을 다시 변경한 후 새로고침 해주세요.':info?.id===roomId()?info.text:'';},
  reset(){localFallback=false;info=null;try{sessionStorage.removeItem(fallbackKey);}catch{}},
  subscribe(fn){listener=fn;},
 };
})();

const startScene=()=>{

(()=>{'use strict';if(window.__scene070)return;window.__scene070=true;
const rules=[['신규 사건 억제','사용자 유도 없는 신규 사건·갈등·폭로 금지.'],['NPC 난입 억제','사용자가 명시적으로 유도하지 않은 외부 인물의 등장·연락·개입 및 이를 암시하는 묘사 자체를 금지한다. 수단·형태·명분·응답 여부 불문. 전화·문자·휴대폰 진동·벨소리·화면 점등·알림·노크·기척 등 직접적·간접적 외부 자극을 생성하지 않는다. 연락을 받지 않거나 무시하는 묘사도 금지한다. 이전에 발생한 비유도 외부 개입은 사용자가 다시 언급하거나 유도하지 않는 한 추가 언급·반응·확인·무시·반복·지속·재발·후속 묘사 없이 종료한다. 금지된 전개의 변형·대체·우회 금지. 둘만의 장면은 사용자가 전환하거나 외부 개입을 유도하기 전까지 유지하며 현재 인물의 자발적 대사·행동·감정·상호작용으로 이어간다.'],['현재 장면 유지','사용자 유도 없는 시간·장소·참여 인물 전환 금지.'],['자연스러운 종결','강제 질문·선택지·떡밥 없이 행동·대사·여운으로 종결. 필요한 질문은 허용.'],['캐릭터 자율성 유지','주요 인물은 성격·욕구에 따라 능동적으로 행동. 사용자 행동·감정·대사 대리서술 금지.'],['일상 서사 허용','일상·침묵·평온도 유효한 서사. 새 사건 불필요.'],['독립적 판단 및 행동','일상적 판단을 사용자에게 위임하지 말고 스스로 행동을 완결. 불필요한 양자택일·허락 요청 금지. 실제 동의가 필요한 상황은 예외.'],['강제 전개 및 속도 조절 억제','사용자 유도 없는 강제 재회·갈등 해결·외부 사건 도입·장면 전환 금지. 현재 장면·미종결 사건·감정선 우선. 반복·침묵·평온·일상·정체·미해결 상태도 정상적인 서사이며 해결해야 할 문제가 아니다. 장면의 길이·반복·정체를 이유로 전개를 가속하거나 외부 자극·연락·떡밥으로 긴장감을 조성하지 않는다. 현재 인물의 성격·욕구에 따른 자발적 행동·대사·감정 변화로 자연스럽게 진행한다. 사용자의 행동·감정·대사·선택은 사용자에게 맡긴다. 본 연출 기준은 Scene pacing 및 극적 전개 요구보다 우선하도록 한다.']];

rules.push(["🔞 검열저리비켜🥵","양측 모두 성인이고 자발적이며 지속적인 상호 동의가 있을 때 서비스 허용 범위 내 친밀감을 자연스럽게 이어간다. 강도가 높은 역할극은 사전 합의한 경계를 지킨다. 거부·동의 철회 시 즉시 중단하며 불명확한 동의는 확인한다. 성격·관계·감정선·여운을 유지하고 불필요한 OOC 해설은 자제하되 필요한 안전 확인은 허용한다."]);
const FIXED_START=9, NO_USER=9, WRITE_USER=10, CONFLICT_RULE=11, INFO_GAP_RULE=12;
const fixedRules=[
 ['유저 사칭 금지', 'PC(user)의 대사·행동·생각·감정·반응·판단·선택은 PC(user) 전담. PC(user)가 직접 제시하지 않은 내용을 임의로 창작·예측·확정·대리서술하지 않는다.', 'PC(user)의 대사·행동·생각·감정·반응·판단·선택은 PC(user) 전담. 미제시 내용 창작·예측·확정·대리서술 금지.', 'PC(user) 대사·행동·생각·감정·반응·판단·선택 전담. 미제시 내용 창작·예측·확정·대리 금지.'],
 ['유저 사칭 해주기', '유저노트·PC(user) 설정·장기기억·기존 대화·누적 서사를 적극 참고하여 PC(user)의 성격·설정·말투·가치관·습관·감정선·관계의 일관성을 유지한다. 이를 기반으로 PC(user)의 대사·행동·생각·감정·반응·판단·선택을 자연스럽고 능동적으로 창작·묘사하며 양측의 상호작용과 서사를 진행한다. PC(user)의 기존 설정을 임의로 왜곡하거나 변경하지 않는다.', '유저노트·PC(user) 설정·장기기억·대화·누적 서사 기반 PC(user) 성격·설정·말투·가치관·습관·감정선·관계 유지. PC(user) 대사·행동·생각·감정·반응·판단·선택 능동 창작·묘사, 양측 서사 진행. 설정 왜곡·변경 금지.', '유저노트·PC(user) 설정·장기기억·대화·누적 서사 기반 PC(user) 성격·설정·말투·가치관·습관·감정선·관계 유지. PC(user) 대사·행동·생각·감정·반응·판단·선택 능동 묘사·양측 진행. 설정 변경·왜곡 금지.']
];
rules.push(...fixedRules.map(r=>[r[0],r[1]]));
// Append, never reorder the persisted rule indexes.
rules.push(['갈등 조기 봉합 억제','이미 발생한 갈등의 성급한 봉합과 강제 화해를 억제한다.']);
rules.push(['인물별 정보 격차 유지','AI의 전체 지식과 PC(user)·NPC(char) 각 인물의 지식 범위를 분리하고, 근거 없는 정보 인지와 비밀 공개를 억제한다.']);
const BIAS_RULE=16, MULTI_RULE=17, RELATION_RULE=18, OUTCOME_RULE=19, ROMCOM_RULE=20, MILITARY_RULE=21;
const gradedIds=[...Array.from({length:FIXED_START},(_,i)=>i),CONFLICT_RULE,INFO_GAP_RULE,BIAS_RULE,MULTI_RULE,OUTCOME_RULE,ROMCOM_RULE,MILITARY_RULE];
const RELATION_LEVELS=['느리게','자연스럽게','빠르게'];
const RELATION_HELP=[
 '호감·신뢰·적대·질투·권태·화해 등 감정과 관계 변화를 충분한 상호작용과 계기를 통해 점진적으로 진행해요.',
 '기존 관계·성격·누적된 서사와 사건의 크기에 비례해 변화하도록 해요.',
 '충분한 계기가 있다면 불필요한 지연 없이 변화해요. 자동 호감, 성급한 고백·화해, 근거 없는 급변은 유도하지 않아요.'
];
const RELATION_TEXT=[["호감·신뢰·적대·질투·권태·화해 등 관계·감정은 충분한 계기·상호작용을 거쳐 점진 변화. 기존 관계 초기화·억지 지연 금지.","관계·감정 증감은 충분한 계기·상호작용을 거쳐 점진 변화. 기존 관계 초기화·억지 지연 금지.","관계·감정 증감은 충분한 계기로 점진 변화. 기존 관계 초기화·억지 지연 금지."],["관계·감정 증감은 성격·이력·누적 서사·계기 크기에 비례. 정체·자연 변화 허용.","관계·감정 증감은 성격·이력·서사·계기에 비례. 정체·자연 변화 허용.","관계·감정 증감은 성격·이력·계기에 비례. 정체·자연 변화 허용."],["충분한 계기 시 관계·감정 증감은 지연 없이 진행. 무근거 호감·고백·화해·급변·특정 결말 강제 금지.","충분한 계기 시 관계·감정 증감 지연 자제. 무근거 호감·고백·화해·급변·결말 강제 금지.","충분한 계기 시 관계·감정 증감 지연 자제. 무근거 호감·고백·화해·급변·결말 강제 금지."]];
const RELATION_BOUNDARY=["기존 감정·관계 이력·합의 존중. 명시된 권태기·회복기 등 상태·단계·기간 임의 초기화·종료·연장 금지. 기존 갈등·자연스러운 감정 변화 허용, 무근거 냉대·적대·화해 등 결과 강제 금지.","기존 감정·관계 이력·합의 존중. 명시된 권태기·회복기 등 단계·기간 임의 초기화·종료·연장 금지. 기존 갈등·자연 변화 허용, 무근거 냉대·적대·화해 등 결과 강제 금지.","기존 감정·이력·합의 존중. 명시된 권태기·회복기 단계·기간 임의 초기화/종료/연장 금지. 기존 갈등·자연 변화 허용. 무근거 냉대·적대·화해 등 결과 강제 금지."];
const STRONG_RELATION_BOUNDARY=["기존 감정·관계 이력·합의 존중(고정 아님). 명시된 권태기·회복기 단계/기간 임의 초기화·종료·연장 금지. 단계 종료 시 일시적 냉담 강제 연장 금지, 실제 미해결 갈등·여파는 별개. 자연 변화 허용. 무근거 냉대·적대·화해 등 결과 강제 금지.","기존 감정·이력·합의 존중(고정 아님). 명시된 권태기·회복기 단계/기간 임의 초기화·종료·연장 금지. 종료된 단계의 일시적 냉담 강제 연장 금지, 실제 갈등·여파는 별개. 자연 변화 허용·무근거 결과 강제 금지.","기존 감정·이력·합의 존중. 명시된 권태기·회복기 단계/기간 임의 변경 금지. 종료 단계의 일시적 냉담 연장 금지, 실제 갈등/여파 별개. 자연 변화 허용·무근거 결말 강제 금지."];
const CONFLICT_BOUNDARY=["갈등 유지 목적의 신규 갈등·억지 악화·연장·강제 화해 금지. 충분한 맥락에서 자연 해소 허용.","갈등 유지 목적 새 갈등·억지 악화/연장/화해 금지. 자연 해소 허용.","갈등 유지 목적 새 갈등·억지 악화/연장/화해 금지. 자연 해소 허용."];
const CONSENT_BOUNDARY="양측 성인·자발적 지속 상호 동의. 높은 강도 사전 경계 합의 준수. 거부·철회 즉시 중단, 불명확 시 확인.";
const POV_IDS=[13,14,15];
const POV_TITLES=['1인칭 시점','3인칭 시점','자유간접화법'];
const POV_HELP=[
 ['캐릭터 자신이 이야기하는 시점이에요. 고유한 말투·어휘·가치관·감정·사고방식과 문장 호흡을 서술 전반에 반영해요. 캐릭터가 알 수 없는 타인의 내면은 단정하지 않아요.','나는 현관문 쪽을 바라봤다. 세 시간째다. 이러다 내가 먼저 잠들겠군.'],
 ['캐릭터 중심의 제한적 3인칭 시점을 유지해요. 고유한 성격에 맞는 어휘·문체·문장 호흡으로 행동·감각·심리를 자연스럽게 연결하고 딱딱한 상황 중계를 지양해요.','네이선은 현관문을 바라봤다. 세 시간 동안 기다린 탓에 미간이 좁아졌다.'],
 ['3인칭 서술 속에 캐릭터 고유의 말투와 주관적 사고·감정·냉소·내면의 독백을 따옴표 없이 자연스럽게 녹여요. 서술자의 목소리와 캐릭터의 내면을 유기적으로 결합해요.','네이선은 현관문을 바라봤다. 세 시간. 무려 세 시간이었다. 휴대폰을 장식으로 들고 다니나.']
];
const POV_TEXT=[["NPC 중심 1인칭 시점. 고유 성격·말투·어휘·가치관·사고·감정·문화·문장 호흡 반영. 알 수 없는 타인 내면 단정 금지. PC 결정권 설정 준수.","NPC 중심 1인칭 시점. 고유 성격·말투·어휘·가치관·사고·감정·문체 반영. 타인 내면 단정 금지. PC 결정권 설정 준수.","NPC 중심 1인칭 시점·고유 성격/말투/어휘/사고/감정/문체. 타인 내면 단정 금지·PC 결정권 설정 준수."],["NPC 중심 제한적 3인칭 시점. 고유 성격·가치관·어휘·문체·문장 호흡으로 행동·감각·심리 연결. 딱딱한 중계 지양. PC 결정권 설정 준수.","NPC 중심 제한적 3인칭 시점. 고유 성격·어휘·문체로 행동·감각·심리 연결. 딱딱한 중계 지양·PC 결정권 설정 준수.","NPC 중심 제한적 3인칭 시점·고유 성격/어휘/문체·행동/감각/심리 연결. 중계체 지양·PC 결정권 설정 준수."],["NPC 중심 3인칭 자유간접화법. 고유 성격·말투·어휘·주관적 판단·감정·냉소·내면 독백을 따옴표 없이 서술에 녹인다. 딱딱한 중계·획일 문체 지양. PC 결정권 설정 준수.","NPC 중심 3인칭 자유간접화법. 고유 성격·말투·어휘·판단·감정·내면 독백을 따옴표 없이 서술에 녹임. 획일 문체 지양·PC 결정권 설정 준수.","NPC 중심 3인칭 자유간접화법. 고유 말투/어휘/판단/감정/내면 독백을 따옴표 없이 서술에 녹임. PC 결정권 준수."]];
rules.push(...POV_TITLES.map((title,j)=>[title,POV_TEXT[j][0]]));
rules.push(['유저 중심 편향 억제','PC(user)에 대한 자동 호감과 특혜를 줄이고 NPC(char)의 독립적 감정·욕망·관계를 존중한다.'],['다인물 균형 유지','NPC(char)마다 고유한 개성·가치관·목표·관계와 선택을 유지한다.'],['관계 변화 속도 조절','관계·감정의 변화 속도를 선택한다.']);
rules.push(['관계·결말 자율성','캐릭터의 사랑·거절·관계 선택 및 결말을 유저와 독립적으로 존중해요.']);
rules.push(['💞 로코 연출','일상과 로맨스에 성격 기반 유머·해프닝·설렘을 자연스럽게 더해요.']);
rules.push(['🪖 군부 연출','기존 군사조직·직무·임무와 독립적인 일상을 반영해요.']);
const POV_TIP='항상 켜둘 필요는 없어요. 원하는 지침이 잘 반영되면 OFF해도 돼요. 서버 상태가 좋지 않다고 느끼거나 지침 반영이 약해지면 다시 ON하고 몇 턴 진행해 보는 걸 권장해요.';
const displayOrder=[8,NO_USER,WRITE_USER,INFO_GAP_RULE,...POV_IDS,ROMCOM_RULE,MILITARY_RULE,0,1,2,3,5,7,4,6,CONFLICT_RULE,BIAS_RULE,OUTCOME_RULE,MULTI_RULE,RELATION_RULE];
const groupLabels=new Map([[NO_USER,'👤 인물·결정권'],[POV_IDS[0],'✍️ 서술 시점·방식'],[ROMCOM_RULE,'🎥 장르 연출'],[0,'🎬 전개·장면'],[4,'🎭 캐릭터·감정선']]);
function normalizeOn(s){const on=rules.map((_,i)=>i===WRITE_USER?s.on?.[i]===true&&s.on?.[NO_USER]!==true:i===8||i>=FIXED_START?s.on?.[i]===true:s.on?.[i]!==false);const chosen=POV_IDS.find(i=>on[i]);for(const i of POV_IDS)on[i]=i===chosen;return on;}

const room=()=>location.pathname.match(/\/(?:episodes|chats|c)\/([a-f0-9]{24})(?:\/|$)/i)?.[1];
const key=()=> 'crack.scene.v1:'+location.pathname;
const levels=['약함','보통','강력'];
// Session fallbacks are scoped to this extension and room. Never clear site storage.
const pendingSettings=new Map(),pendingNotes=new Map(),pendingRecords=new Map();
const ownRecordKey=k=>typeof k==='string'&&/^crack\.scene\.v1:\/.*:sent061$/.test(k)&&/\/(?:episodes|chats|c)\/[a-f0-9]{24}(?:\/|:sent061$)/i.test(k);
const quotaError=e=>e?.name==='QuotaExceededError'||e?.name==='NS_ERROR_DOM_QUOTA_REACHED'||e?.code===22||e?.code===1014;
function storageReason(e){return quotaError(e)?'저장 공간 부족':e?.name==='SecurityError'?'저장소 접근 제한':'저장소 오류';}
function recordEntries(){const out=[];for(const k of sceneStore.keys()){if(!ownRecordKey(k))continue;const raw=sceneStore.getItem(k);if(!raw)continue;try{const list=JSON.parse(raw);if(Array.isArray(list)&&list.length&&list.every(x=>x&&typeof x.full==='string'&&typeof x.original==='string'&&typeof x.suffix==='string'))out.push({k,raw,list});}catch{}}return out;}
// Old records have no timestamps. Trim oldest entries within the largest eligible room.
// Do not touch settings, notes, position keys, or any other extension's data.
function trimRecords(exclude){try{const choices=recordEntries().filter(x=>x.k!==exclude).sort((a,b)=>b.raw.length-a.raw.length);const x=choices[0];if(!x)return false;const rest=x.list.slice(Math.ceil(x.list.length/2));if(rest.length)sceneStore.setItem(x.k,JSON.stringify(rest));else sceneStore.removeItem(x.k);return true;}catch{return false;}}
function writeStorage(k,v){sceneStore.setItem(k,v);}
function capRecords(k,newSize){try{for(let i=0;i<24;i++){const total=recordEntries().filter(x=>x.k!==k).reduce((n,x)=>n+x.raw.length,0)+newSize;if(total<=600000||!trimRecords(k))break;}}catch{}}
function settingsWarning(){
 if(!root||path!==location.pathname)return;
 const st=sceneStore.statusFor(key(),room()),el=$('storageStatus'),retry=$('storageRetry');
 if(el){
  el.hidden=!st.failed&&!st.pending;
  el.textContent=st.failed?'저장 실패 · 현재 페이지에서만 유지될 수 있어요. 새로고침 전에 복사하거나 다시 저장해 주세요.':st.pending?'보조 저장소에 저장 중…':'';
 }
 if(retry)retry.hidden=!st.failed;
 syncStudioStorage();
}
sceneStore.subscribe(settingsWarning);


const INFO_PREF_KEY='crack.scene.info.global.v1';
let infoPrefFallback=null;
function readInfoPrefs(){if(infoPrefFallback)return infoPrefFallback.slice();try{const raw=sceneStore.getItem(INFO_PREF_KEY);if(raw!==null){const a=JSON.parse(raw);if(Array.isArray(a))return [0,1,2].map(i=>a[i]===true);}if(!room())return [false,false,false];const old=JSON.parse(sceneStore.getItem(key())||'{}');const a=[0,1,2].map(i=>old.info?.[i]===true);try{sceneStore.setItem(INFO_PREF_KEY,JSON.stringify(a));}catch{infoPrefFallback=a;}return a.slice();}catch{return [false,false,false];}}
function saveInfoPrefs(a){try{let tail=[];try{const old=JSON.parse(sceneStore.getItem(INFO_PREF_KEY)||'[]');if(Array.isArray(old))tail=old.slice(3);}catch{}writeStorage(INFO_PREF_KEY,JSON.stringify([...a.slice(0,3),...tail]));infoPrefFallback=null;return true;}catch{infoPrefFallback=a.slice();return false;}}
function load(){let s={};try{s=JSON.parse(pendingSettings.get(key())?.raw??sceneStore.getItem(key())??'{}')||{};}catch{}const strength=levels.includes(s.strength)?s.strength:'강력';return {on:normalizeOn(s),strength,mode:s.mode==='individual'?'individual':'global',individualInitialized:s.individualInitialized===true||s.mode==='individual'||(Array.isArray(s.individual)&&s.individual.some(v=>levels.includes(v)&&v!==strength)),individual:rules.map((_,i)=>levels.includes(s.individual?.[i])?s.individual[i]:strength),userScope:[0,1,2].map(i=>Array.isArray(s.userScope)?s.userScope[i]===true:true),userProtect:s.userProtect!==false,counter:s.counter!==false,enabled:s.enabled!==false,relationSpeed:RELATION_LEVELS.includes(s.relationSpeed)?s.relationSpeed:RELATION_LEVELS[1]};}

let state=load(),path=location.pathname,host,root;
function currentSendSettings(){const s=path===location.pathname?state:load();return {...s,on:normalizeOn(s),individual:[...s.individual],userScope:[...s.userScope]};}
function save(){if(path!==location.pathname)return false;const k=key(),raw=JSON.stringify(state);try{writeStorage(k,raw);pendingSettings.delete(k);}catch(e){pendingSettings.set(k,{raw,reason:storageReason(e)});}settingsWarning();counterQueue();return true;}
const composerSelector='.__chat_input_textarea[contenteditable=true],.tiptap.ProseMirror[contenteditable=true],[contenteditable=true][data-placeholder*=메시지],textarea[placeholder*=메시지]';
const messageEditorSelector='[data-message-group-id],[role="dialog"],.wrtn-markdown';
const composer=()=>{const candidates=[...document.querySelectorAll(composerSelector)].filter(e=>e.getClientRects().length&&!e.closest(messageEditorSelector));return candidates.find(e=>{const shell=e.closest('form')||e.closest('div.flex.flex-col.rounded-lg.border,div.rounded-lg.border.bg-background');return shell&&!shell.closest(messageEditorSelector)&&!shell.querySelector('[data-message-group-id]')&&shell.querySelector('button[aria-label="메시지 보내기"]');})||candidates.find(e=>e.matches('.__chat_input_textarea[contenteditable=true], [contenteditable=true][data-placeholder*=메시지],textarea[placeholder*=메시지]'));};
const $=id=>root.getElementById(id);function say(t){if(root&&path===location.pathname){const el=$('status');if(el){el.textContent=t;el.hidden=!/실패|오류|중단|생략|압축/.test(t);}}}

const notePatterns=[
[/신규\s*사건|새\s*사건|돌발\s*상황|신규\s*갈등|떡밥|突发事件|new conflicts?|新(?:事件|剧情)|new events?/i,/금지|禁|억제|사용자.*유도|no |only/i],
[/NPC|외부\s*인물|엑스트라|외부\s*개입|전화|문자|访客|interruptions?|外部|external/i,/난입|개입|금지|禁|최소화|no /i],
[/현재\s*장면|둘만의\s*장면|현재\s*상황|미종결|未完|ongoing scene|当前场景|current scene/i,/유지|우선|지속|延续|maintain|continue/i],
[/종결|질문|응답\s*유도|마무리|ending|hooks?|结尾/i,/자연|금지|禁|no forced|not required|无需/i],
[/캐릭터|주요\s*인물|character|角色/i,/자율|능동|자발|自主|autonom|agency|initiative/i],
[/일상|침묵|정체|반복|平淡|停滞|日常|silence|everyday/i,/허용|유효|정상|允许|allow|valid|acceptable/i],
[/판단|행동|decision|判断/i,/독립|스스로|자율|自主|independent|own judgment/i],
[/강제\s*전개|급전개|가속|강제\s*전환|임의\s*확대|升级|escalation|强行|forced progression/i,/금지|禁|억제|no |avoid/i],
[/성인\s*로맨스|adult romance|친밀한\s*장면|intimate scenes?|成人浪漫/i,/감정선|급전개|속도|pacing|slow|缓慢|节奏/i]];
notePatterns.push([/유저\s*사칭\s*금지|(?:유저|사용자|ⓤ|PC|user).*(?:대리서술|대리\s*묘사|사칭|전담)/i,/금지|禁|전담|하지\s*않/i],[/유저\s*사칭\s*(?:해주기|허용)|(?:유저|사용자|ⓤ|PC|user).*(?:대리서술|대리\s*묘사|사칭)/i,/해주기|허용|능동|적극/i]);
notePatterns.push([/갈등|언쟁|다툼|화해|봉합/i,/(?:조기|성급|즉각|급작|강제|억지|1\s*[~〜～–-]\s*2\s*턴|빠른).*(?:봉합|화해|사과|수긍|해결|연장)|(?:봉합|화해|사과|수긍|해결|연장).*(?:조기|성급|즉각|급작|강제|억지)/i,/금지|禁|억제|자제|하지\s*않/i]);
notePatterns.push([/정보\s*격차|지식\s*범위|(?:인물별|PC|NPC|char|user|캐릭터|ⓒ|ⓤ|\{char\}).*(?:정보|지식|인지|앎|알고|알\s*수|직접\s*경험|목격)|(?:현장|장소|상황|장면).*(?:없는|없던|부재|미참여).*(?:알\s*수|모름|인지|대화\s*내용)|비공개\s*(?:대화|정보)|미공개\s*(?:정보|설정)|타인의\s*내면|비밀\s*(?:설정|정보|정체)/i, /격차|분리|유지|직접\s*경험|목격|전달|근거|금지|禁|모름|알\s*수\s*없|알지\s*못|폭로\s*금지|인지\s*금지/i]);
notePatterns[BIAS_RULE]=[/유저\s*중심\s*편향|주인공\s*편향|긍정\s*편향|anti[ -_]?bias|protagonist\s*bias|user\s*(?:positivity\s*)?bias|(?:유저|사용자|PC|ⓤ|user).*(?:특혜|자동\s*호감|자동\s*매력화|세계의\s*중심)/i,/억제|금지|\bOFF\b|\bno\b|아니|않|[×≠]|\bX\b/i];
notePatterns[MULTI_RULE]=[/다인물\s*균형|인물별\s*(?:개성|성격|말투)|(?:인물|NPC).*(?:동질화|획일화)/i,/유지|구분|독립|억제|금지|차별화/i];
notePatterns[RELATION_RULE]=[/(?:관계|감정|호감|연애|romance|relationship).*(?:속도|급변|급진전|성급|점진|pacing|pace)|(?:hard\s+romance\s+mode|하드\s*공략\s*모드)/i,/느리|빠르|자연|점진|억제|금지|조절|하드|slow|fast|gradual|hard/i];
notePatterns[OUTCOME_RULE]=[/관계\s*[·ㆍ/]?\s*결말\s*자율성|주인공\s*보정|(?:사랑|후회|재회|구원|해피엔딩|관계\s*결말).*(?:보장|강제|자동)/i,/비보장|보장\s*(?:없|금지|않)|금지|억제|자제|독립|자율|하지\s*않/i];
notePatterns[ROMCOM_RULE]=[/로코\s*연출|로맨틱\s*코미디|romantic\s*comedy|romcom|럭키스케베/i,/권장|허용|연출|유도|유쾌|코믹|장난|플러팅|금지|억제/i];
notePatterns[MILITARY_RULE]=[/군부\s*연출|밀리터리\s*연출|군사\s*조직|\bPMC\b|용병|정규군|특수부대/i,/연출|반영|허용|능동|유도|직무.*수행|임무.*전개/i];
const noteKey=()=>key()+':noteMatches';
function noteMatches(){try{const v=JSON.parse(pendingNotes.get(noteKey())?.raw??sceneStore.getItem(noteKey())??'null');return v&&Array.isArray(v.ids)?v:null;}catch{return null;}}
function detectNote(text){const lines=text.normalize("NFKC").split(/\n|[。；;]/);return notePatterns.flatMap((pair,i)=>lines.some(line=>pair.every(re=>re.test(line)))?[i]:[]);}
function hasPolicyMention(text){return /content\s+polic(?:y|ies)|safety\s+polic(?:y|ies)|콘텐츠\s*정책|안전\s*정책|内容政策|安全政策/i.test(text.normalize('NFKC'));}
function findNote(){for(const el of document.querySelectorAll('textarea')){if(el.closest('#cuns-overlay')||!el.getClientRects().length)continue;let d=el.parentElement;for(let i=0;d&&i<9;i++,d=d.parentElement){if(d===document.body||d===document.documentElement)break;if(d.querySelector('button')&&[...d.querySelectorAll('h1,h2,h3,h4,div,span,p')].some(t=>t.textContent.trim()==='유저노트'&&t.getClientRects().length))return el;}}return null;}
let noteFailed=false,noteTimer=0,lastNote=null,lastNotePath='';
function queueNote(){if(noteTimer||document.hidden||!room())return;noteTimer=setTimeout(()=>{noteTimer=0;if(document.hidden||!room()||path!==location.pathname)return;const el=findNote();if(!el){lastNote=null;return;}if(lastNote===el.value&&lastNotePath===location.pathname)return;lastNote=el.value;lastNotePath=location.pathname;try{const raw=JSON.stringify({ids:detectNote(el.value),policyMention:hasPolicyMention(el.value),at:Date.now()});noteFailed=false;try{writeStorage(noteKey(),raw);pendingNotes.delete(noteKey());}catch(e){pendingNotes.set(noteKey(),{raw,reason:storageReason(e)});}}catch{noteFailed=true;lastNote=null;}if(root&&path===location.pathname)render();},650);}
document.addEventListener('input',e=>{if(e.target instanceof HTMLTextAreaElement&&!e.target.closest('#cuns-overlay'))queueNote();},true);
const ruleDescriptions=['유저 유도 없는 신규 사건·갈등 억제','외부 인물·전화·문자 개입 억제','임의의 시간·장소·인물 전환 억제','강제 질문·선택지·떡밥 억제','고유 성격·가치관·욕구·말투 유지 및 능동적 행동 · 유저 대리서술 금지','일상·침묵·평온한 장면 허용','불필요한 허락·판단 위임 억제','감정선·관계·미해결 상황 유지 및 급전개 억제','성인 간 합의된 친밀감 · 경계와 동의 철회 존중'];
ruleDescriptions.push('유저 대사·행동·생각·감정·선택 등 대리서술 금지','유저노트·PC(user) 설정·장기기억·기존 서사 기반 PC 대리서술');
ruleDescriptions.push('이미 발생한 갈등의 성급한 사과·수긍·화해를 억제하고 감정선을 유지해요. 갈등 유지를 위한 새 갈등·억지 악화·연장은 금지해요.');
ruleDescriptions.push('PC(user)·NPC(char)별 지식 범위 분리 · 근거 없는 정보 인지와 비밀 공개 억제');
const ruleLevelHelp={
 [MILITARY_RULE]:['계급·직책·규율·말투와 근무·훈련·당직 등 군인으로서의 일상을 자연스럽게 반영해요.','임무·훈련·파견·복귀와 동료 관계를 능동적으로 전개해요. 소속 조직의 규칙과 계약, 개인적인 관계와 직무 사이의 갈등도 반영해요.','긴급 소집·장기 파견·임무의 성공과 실패·부상·보직 변화 등 군사조직의 삶을 적극적으로 전개해요. 직무에 따른 부재와 결과의 여파가 지속되며, 캐릭터는 사적인 애정보다 임무나 신념을 우선할 수도 있어요.'],
 [ROMCOM_RULE]:['캐릭터의 성격에 맞는 농담·장난·가벼운 플러팅과 티키타카를 유도해요. 기존 분위기를 크게 바꾸지 않으면서 일상에 자연스러운 웃음과 설렘을 더해요.','일상 속 엉뚱한 실수·민망한 해프닝·코믹한 오해·NPC 개입을 허용해요. 적극적인 플러팅과 친밀감 표현, 예상치 못한 상황의 반전으로 로코 분위기를 살려요.','럭키스케베·황당한 돌발 사건·절묘한 타이밍의 방해·체면 붕괴 등 과감하고 다양한 상황 코미디를 적극적으로 연출해요. 캐릭터의 욕망과 성격에 따른 능동적인 유혹과 친밀감, 유쾌한 일상과 로맨스가 자연스럽게 어우러지도록 해요.'],
 [OUTCOME_RULE]:['기존 관계를 존중하면서 특정 결말을 위해 성급한 호감·화해를 만들지 않도록 권장해요.','유저의 애정·헌신·고통이 캐릭터의 애정·후회·관계 회복으로 자동 보상되지 않도록 해요. 각 인물의 관계 선택은 독립적이에요.','사랑·후회·구원·재회·해피엔딩을 보장하지 않아요. 근거 있는 변심·배신·거절·타인에 대한 진실한 사랑·영구적 관계 단절까지 허용하고, 부정적 감정을 숨은 사랑으로 미화하지 않아요.'],
 [BIAS_RULE]:['PC(user)에 대한 과도한 칭찬·미화·자동 호감과 과잉해석을 자제해요.','PC 특혜·무조건 동조·취향에 맞춘 성격 변형·자동 호감 누적을 억제하고 NPC의 독립적인 감정과 판단을 존중해요.','PC의 만족보다 인물 설정과 개연성을 우선해요. 근거 있는 냉담·거절·권태도 대사·행동·선택에 반영하고, 숨은 애정이나 후회로 자동 미화하지 않아요.'],
 [MULTI_RULE]:['등장인물마다 성격·말투·감정의 차이를 유지해요.','인물별 가치관·욕망·목표·관계·판단을 독립적으로 유지해요.','개성 동질화·일방적 동조·근거 없는 인물 소외나 PC 중심 도구화를 억제해요. 모든 인물의 분량을 같게 하거나 NPC를 강제로 등장시키지 않아요.'],
 0:['현재 장면과 무관한 새 사건을 자제해요.','기존 상황을 우선하며 불필요한 신규 사건·갈등·위기를 막아요.','유저 유도 없는 사건·갈등·폭로·오해·돌발상황과 기존 사건의 임의 확대를 막아요.'],
 1:['불필요한 외부 인물의 등장·연락·개입을 자제해요.','현재 인물 간 상호작용을 우선하고 외부 개입·반복 연락을 억제해요.','유저 유도 없는 외부 인물·전화·문자·알림·기척 등 직간접 개입, 예고·반복·우회를 막아요.'],
 2:['현재 장면을 우선하고 갑작스러운 시간·장소 전환을 자제해요.','현재 시간·장소·인물을 유지하며 충분한 맥락이 있는 전환만 허용해요. 불필요한 타임스킵·암전·장면 생략은 억제해요.','유저 유도 없는 시간·장소·인물 전환(다음 날·타임스킵·암전·회상 장면 전환 포함)을 막아요. 현재 장면 내 자연스러운 시간 경과·기억 언급과 유저가 유도한 전환은 허용해요.'],
 3:['불필요한 질문·떡밥 없이 자연스럽게 끝내요.','행동·대사·여운으로 마무리하고 억지 응답 유도를 자제해요. 필요한 질문은 허용해요.','강제 질문·양자택일·선택 요구·떡밥을 막아요. 맥락상 필요한 질문은 허용해요.'],
 4:['NPC(char)의 기존 성격·말투에 맞는 자발적 행동과 대화를 권장해요.','NPC의 성격·가치관·욕구·말투를 유지하고 자율적인 판단과 행동을 유도해요.','무조건 순응하거나 성격이 급변하지 않도록 해요. 충분한 계기에 따른 변화는 허용해요.'],
 5:['평온한 일상도 자연스럽게 이어가요.','일상·침묵·휴식·평온도 유효한 서사로 인정해요.','일상·침묵·정체를 진행 실패로 보지 않고 이를 이유로 사건·자극을 강제하지 않아요.'],
 6:['NPC 스스로 일상적 판단을 하도록 권장해요.','불필요한 허락 요청과 판단 위임을 자제하고 스스로 행동해요.','반복적인 판단 위임·불필요한 허락·선택 강요를 막아요. 실제 동의가 필요한 상황은 예외예요.'],
 7:['기존 감정선과 관계에 맞는 속도로 진행해요.','감정선·관계·미해결 상황을 유지하고 성급한 전개·해결을 자제해요.','근거 없는 감정 초기화·관계 급변·강제 재회·해결·장면 전환·외부 자극을 통한 가속을 막아요. 정체도 허용해요.'],
 8:['성인 간 합의된 친밀감을 자연스럽게 이어가고 사전 합의한 경계와 중단 요구를 존중해요.','허용 범위에서 성격·관계·감정선을 유지해요. 강도가 높은 역할극은 사전 합의하고 거부·동의 철회 시 중단해요.','상호 동의와 경계를 지키며 관계에 맞는 여운을 유지해요. 불필요한 OOC 해설은 자제하되 필요한 안전 확인은 허용해요.'],
 11:['기존 갈등의 성급한 사과·화해를 자제해요. 갈등 유지를 위한 새 갈등·억지 연장은 금지해요.','기존 갈등에서 NPC의 입장·감정·자존심을 유지하고 즉각 수긍·태도 급변을 억제해요. 자연스러운 해소는 허용해요.','턴 수만으로 갈등을 끝내지 않고 원인과 여파를 후속 행동에도 반영해요. 눈물·헌신만으로 사과·화해·회복하지 않으며, 충분한 계기에 따른 해소는 허용해요.'],
 12:['인물별 경험·지식 차이를 유지하고 근거 없는 인지를 자제해요. 자연스러운 정보 습득과 추론은 허용해요.','경험·목격·전달 또는 타당한 경로로 얻은 정보만 인지해요. 비공개 대화·내면·비밀을 근거 없이 알지 못해요.','AI 지식과 각 인물의 지식을 엄격히 분리해요. 비밀의 임의 인지·확정·폭로와 정보 습득 경로 창작을 막아요. 비밀 공개는 유저 유도와 설정에 따라요.']
};
function fillRuleHelp(desc,i){
 if(i===RELATION_RULE){
  desc.replaceChildren();
  for(const [j,level] of RELATION_LEVELS.entries()){
   const row=document.createElement('div'),head=document.createElement('div'),title=document.createElement('b'),body=document.createElement('div');
   row.className='ruleHelpLevel';row.dataset.selected=String(state.relationSpeed===level);
   head.className='ruleHelpHead';title.textContent=level;head.append(title);
   if(state.relationSpeed===level){const tag=document.createElement('span');tag.textContent=!state.enabled?'선택 · 일시 중지':state.on[i]?'✓ 선택 중':'선택 · OFF';head.append(tag);}
   body.textContent=RELATION_HELP[j];row.append(head,body);desc.append(row);
  }
  const note=document.createElement('div');note.className='ruleHelpNote';note.textContent='전체·개별 강도와 독립적으로 작동해요. 명시된 권태기·회복기 등 관계 단계는 존중하고 특정 결말이나 기간 변경을 강제하지 않아요.';desc.append(note);return;
 }
 if(POV_IDS.includes(i)){
  const j=POV_IDS.indexOf(i),intro=document.createElement('b'),body=document.createElement('div'),example=document.createElement('div'),tip=document.createElement('div'),exTitle=document.createElement('b'),exBody=document.createElement('div'),tipTitle=document.createElement('b'),tipBody=document.createElement('div');
  intro.textContent='💜 '+POV_TITLES[j]+' 안내';body.textContent=POV_HELP[j][0];example.className='povExample';exTitle.textContent='예시';exBody.textContent=POV_HELP[j][1];example.append(exTitle,exBody);tip.className='povTip';tipTitle.textContent='💡 사용 팁';tipBody.textContent=POV_TIP;tip.append(tipTitle,tipBody);desc.classList.add('povHelp');desc.replaceChildren(intro,body,example,tip);return;
 }
 if(!gradedIds.includes(i)){
  desc.textContent=i===WRITE_USER?'대사·행동·내면의 대리서술 범위와 중요 결정권 보호를 개별 설정합니다.':ruleDescriptions[i];return;
 }
 const selected=state.mode==='individual'?state.individual[i]:state.strength;
 const active=state.enabled&&state.on[i];
 desc.replaceChildren();
 if(i===MILITARY_RULE){
  const intro=document.createElement('div');intro.className='ruleHelpIntro';intro.textContent='정규군·특수부대·PMC·용병 등 기존 세계관과 소속에 맞는 군사조직 생활을 연출해요.';desc.append(intro);
 }
 if(i===INFO_GAP_RULE){
  const intro=document.createElement('div');intro.className='ruleHelpIntro';
  intro.textContent='인물별 지식 범위를 구분하고 근거 없는 정보 인지 및 비밀 공개를 억제해요.';
  desc.append(intro);
 }
 for(let j=0;j<3;j++){
  const chosen=levels[j]===selected,row=document.createElement('div'),head=document.createElement('div'),title=document.createElement('b'),body=document.createElement('div');
  row.className='ruleHelpLevel';row.dataset.level=String(j);row.dataset.selected=String(chosen);
  head.className='ruleHelpHead';title.textContent='● '+levels[j];head.append(title);
  if(chosen){const status=document.createElement('span');status.textContent=active?'✓ 선택 중':state.enabled?'선택 강도 · OFF':'선택 강도 · 일시 중지';head.append(status);}
  body.textContent=ruleLevelHelp[i][j];row.append(head,body);desc.append(row);
 }
 if(i===4||i===7||i===6||i===11){
  const note=document.createElement('div');note.className='ruleHelpNote';
  if(i===4||i===7)note.textContent=(state.on[NO_USER]||state.on[WRITE_USER])?'PC 대리서술·결정 범위는 유저 사칭 설정을 따릅니다.':i===4?'모든 강도에서 PC 대리서술을 금지해요.':'강력에서는 PC의 행동·감정·대사·선택을 PC에게 맡겨요.';
  else if(i===6)note.textContent='모든 강도에서 실제 동의가 필요한 상황은 존중해요.';
  else note.textContent='모든 강도에서 갈등 유지를 위한 새 갈등·억지 악화·연장은 금지하고 자연 해소는 허용해요.';
  desc.append(note);
 }
 if(i===BIAS_RULE||i===MULTI_RULE){
  const note=document.createElement('div');note.className='ruleHelpNote';note.textContent=i===BIAS_RULE?'기존 애정·관계 이력·합의를 존중해요. 반대로 냉대·불륜·이별을 강제하지 않아요.':'인물의 독립성을 유지하되 분량 균등·새 사건·NPC 난입·장면 전환을 강제하지 않아요.';desc.append(note);
 }
 if(i===OUTCOME_RULE){
  const note=document.createElement('div');note.className='ruleHelpNote';note.textContent='모든 강도에서 기존 감정선·성격·유저의 결정권을 존중해요. 순애·피폐·새 사건·NPC 난입을 강제하지 않으며, 실제 반응은 모델과 누적 서사에 따라 달라질 수 있어요.';desc.append(note);
 }
 if(i===ROMCOM_RULE){
  const note=document.createElement('div');note.className='ruleHelpNote';note.textContent='모든 강도에서 인물 고유의 성격과 감정선을 존중해요. 진지한 장면과 로맨스도 허용하며 동일한 소재 반복·매 턴 개그·억지 전개를 지양해요. 친밀감은 성인 간 상호 동의를 존중해요. 사건·NPC 개입 등은 선택한 다른 서사 제어 범위 안에서 연출해요.';desc.append(note);
 }
 if(i===MILITARY_RULE){
  const note=document.createElement('div');note.className='ruleHelpNote';note.textContent='모든 강도에서 유저의 신분과 기존 세계관을 존중해요. 임무 참여를 강제하지 않으며 반복적인 긴급 소집이나 억지 사건을 지양해요. 평범한 일상과 휴식도 허용하고, 사건·NPC 개입은 다른 서사 제어 범위 안에서 연출해요.';desc.append(note);
 }
 if(i===INFO_GAP_RULE){
  const tip=document.createElement('div');tip.className='ruleHelpNote ruleHelpTip';
  const title=document.createElement('b');title.textContent='💡 활용 팁';
  const body=document.createElement('div');body.textContent='유저노트에 비밀 설정과 해당 정보를 알고 있는 인물을 기재해 주세요.';
  const examples=document.createElement('div');examples.className='ruleHelpExamples';
  for(const text of ['예) A와 B는 비밀 연애 중. 두 사람 외에는 모름.','예) A만 회귀했으며 다른 인물은 회귀·미래를 모름.']){
   const line=document.createElement('div');line.textContent=text;examples.append(line);
  }
  const tail=document.createElement('div');tail.textContent='근거 있는 의심과 추리는 허용해요.';
  tip.append(title,body,examples,tail);desc.append(tip);
 }
}
function refreshRuleHelp(){if(!root)return;for(const i of gradedIds){const desc=$('ruleHelp'+i);if(desc)fillRuleHelp(desc,i);}}
const STORY_COMBOS=[["🍬 달달한 순애물","유저 중심 편향 억제 약함 · 관계 자연스럽게 · 관계·결말 자율성 OFF","자연스럽게 깊어지는 애정과 로맨스"],["🌷 현실적인 관계물","유저 중심 편향 억제 보통 · 관계 자연스럽게 · 관계·결말 자율성 OFF","성격과 상호작용 중심의 현실적인 관계"],["🔥 하드 공략물","유저 중심 편향 억제 강력 · 관계 느리게 · 관계·결말 자율성 OFF","자동 호감을 줄인 점진적 관계 변화"],["🥀 피폐·애증·내상물","유저 중심 편향 억제 강력 · 관계 자연스럽게 · 갈등 조기 봉합 억제 강력 · 관계·결말 자율성 OFF","쉽게 해소되지 않는 갈등과 감정의 여파"],["⚡ 역동적인 관계물","유저 중심 편향 억제 강력 · 관계 빠르게 · 관계·결말 자율성 OFF","독립적인 선택과 빠른 관계 변화"],["💘 빠른 로맨스","유저 중심 편향 억제 약함 · 관계 빠르게 · 관계·결말 자율성 OFF","불필요한 감정적 지연을 줄인 관계 변화"],["🎭 다인물·군상극","유저 중심 편향 억제 강력 · 다인물 균형 유지 강력","각자의 개성·목표·독립적인 관계"],["🔐 비밀·반전 서사","인물별 정보 격차 유지 강력","비밀·반전의 근거 없는 인지 억제"],["☕ 잔잔한 일상물","신규 사건 억제 강력 · NPC 난입 억제 강력 · 일상 서사 허용 ON","외부 개입보다 현재 인물의 상호작용 중심"],["🌫️ 권태기·현실 연애 모드 병행 시","유저 중심 편향 억제 보통~강력 · 관계 변화 속도 OFF 또는 자연스럽게 · 갈등 조기 봉합 억제 보통~강력 · 관계·결말 자율성 OFF","기존 권태기·회복기를 존중하는 현실적인 감정선"],["🖤 다크·극한 피폐물","유저 중심 편향 억제 강력 · 갈등 조기 봉합 억제 강력 · 캐릭터 자율성 유지 강력 · 관계 자연스럽게 · 관계·결말 자율성 강력","사랑도 구원도 보장되지 않는 관계"],["💞 로코물","신규 사건 억제 약함 · NPC 난입 억제 OFF · 현재 장면 유지 약함 · 캐릭터 자율성 유지 강력 · 독립적 판단 및 행동 강력 · 일상 서사 허용 ON · 유저 중심 편향 억제 약함 · 강제 전개 및 속도 조절 억제 약함 · 관계 자연스럽게 · 관계·결말 자율성 OFF · 로코 연출 강력","유쾌한 해프닝과 설레는 티키타카"],["🪖 군부물","군부 연출 강력 · 신규 사건 억제 약함 · NPC 난입 억제 약함 · 현재 장면 유지 약함 · 캐릭터 자율성 유지 강력 · 독립적 판단 및 행동 강력 · 다인물 균형 유지 강력 · 일상 서사 허용 ON · 강제 전개 및 속도 조절 억제 약함","임무와 일상, 전우애와 책임감이 살아 있는 군부 서사."]];
const COMBO_DISPLAY_ORDER=[0,11,1,2,3,10,4,5,6,12,7,8,9];
const COMBO_CAUTION='확인 후 표시된 설정만 변경해요. 모델에 따라 효과가 달라질 수 있어요.';
const PRESET_KEY='crack.scene.presets.v1',PRESET_LIMIT=50,PRESET_MAX=160000;
const studioUndo=new Map();
function presetSnapshot(s){
 return {on:normalizeOn(s),strength:s.strength,mode:s.mode,individualInitialized:s.individualInitialized===true,
  individual:[...s.individual],userScope:[...s.userScope],userProtect:s.userProtect,relationSpeed:s.relationSpeed};
}
function validPresetSettings(s){
 if(!s||typeof s!=='object'||!Array.isArray(s.on)||![OUTCOME_RULE,ROMCOM_RULE,MILITARY_RULE,rules.length].includes(s.on.length)||!s.on.every(x=>typeof x==='boolean')||
 !levels.includes(s.strength)||!['global','individual'].includes(s.mode)||typeof s.individualInitialized!=='boolean'||
 !Array.isArray(s.individual)||s.individual.length!==s.on.length||!s.individual.every(x=>levels.includes(x))||
 !Array.isArray(s.userScope)||s.userScope.length!==3||!s.userScope.every(x=>typeof x==='boolean')||
 typeof s.userProtect!=='boolean'||!RELATION_LEVELS.includes(s.relationSpeed)||
 s.on[NO_USER]&&s.on[WRITE_USER]||POV_IDS.filter(i=>s.on[i]).length>1||
 s.mode==='individual'&&!s.individualInitialized)throw Error('지원하지 않는 서사 설정이에요.');
 return presetSnapshot(s.on.length<rules.length?{...s,on:[...s.on,...Array(rules.length-s.on.length).fill(false)],individual:[...s.individual,...Array(rules.length-s.individual.length).fill(s.strength)]}:s);
}
function presetName(value){
 if(typeof value!=='string')throw Error('보관함 이름을 입력해 주세요.');
 const n=value.trim();if(!n||Array.from(n).length>40||/[\x00-\x1f\x7f]/.test(n))throw Error('이름은 1~40자로 입력해 주세요.');
 return n;
}
function presetId(){return Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('');}
function parsePresets(raw){
 if(typeof raw!=='string'||raw.length>PRESET_MAX)throw Error('보관함 데이터가 너무 크거나 올바르지 않아요.');
 const v=JSON.parse(raw);
 if(!v||v.schema!=='scene-controller-presets-v1'||!Array.isArray(v.presets)||v.presets.length>PRESET_LIMIT)throw Error('지원하지 않는 보관함 파일이에요.');
 const ids=new Set();
 return v.presets.map(p=>{
  if(!p||typeof p.id!=='string'||!/^([a-f0-9]{24})$/.test(p.id)||ids.has(p.id))throw Error('중복되거나 잘못된 보관함 ID예요.');
  ids.add(p.id);return {id:p.id,name:presetName(p.name),settings:validPresetSettings(p.settings)};
 });
}
function serializePresets(list){return JSON.stringify({schema:'scene-controller-presets-v1',presets:list});}
function readPresets(){
 const raw=sceneStore.getItem(PRESET_KEY);
 if(raw!==null)return parsePresets(raw);
 // A failed native read must not be mistaken for an empty archive.
 try{if(localStorage.getItem(PRESET_KEY)!==null)throw Error();}catch{throw Error('기존 보관함 확인 실패 · 저장소 접근을 확인해 주세요.');}
 return [];
}
function storePresets(list){if(list.length>PRESET_LIMIT)throw Error('최대 '+PRESET_LIMIT+'개까지 보관할 수 있어요.');const raw=serializePresets(list);parsePresets(raw);sceneStore.setItem(PRESET_KEY,raw);}
function samePreset(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function recommendedSettings(i,s,options={}){
 const a=presetSnapshot(s);
 const grade=(id,level)=>{
  if(a.mode==='global'&&a.strength!==level){a.individual=rules.map(()=>a.strength);a.mode='individual';a.individualInitialized=true;}
  a.on[id]=true;if(a.mode==='individual')a.individual[id]=level;
 };
 const relation=speed=>{a.on[RELATION_RULE]=speed!=='OFF';if(a.on[RELATION_RULE])a.relationSpeed=speed;};
 if([0,1,2,3,4,5,9].includes(i))a.on[OUTCOME_RULE]=false;
 switch(i){
 case 0:grade(BIAS_RULE,'약함');relation('자연스럽게');break;
 case 1:grade(BIAS_RULE,'보통');relation('자연스럽게');break;
 case 2:grade(BIAS_RULE,'강력');relation('느리게');break;
 case 3:grade(BIAS_RULE,'강력');relation('자연스럽게');grade(CONFLICT_RULE,'강력');break;
 case 4:grade(BIAS_RULE,'강력');relation('빠르게');break;
 case 5:grade(BIAS_RULE,'약함');relation('빠르게');break;
 case 6:grade(BIAS_RULE,'강력');grade(MULTI_RULE,'강력');break;
 case 7:grade(INFO_GAP_RULE,'강력');break;
 case 8:grade(0,'강력');grade(1,'강력');a.on[5]=true;break;
 case 9:grade(BIAS_RULE,options.bias==='강력'?'강력':'보통');relation(options.relation==='자연스럽게'?'자연스럽게':'OFF');grade(CONFLICT_RULE,options.conflict==='강력'?'강력':'보통');break;
 case 10:grade(BIAS_RULE,'강력');grade(CONFLICT_RULE,'강력');grade(4,'강력');grade(OUTCOME_RULE,'강력');relation('자연스럽게');break;
 case 11:grade(0,'약함');a.on[1]=false;grade(2,'약함');grade(4,'강력');grade(6,'강력');a.on[5]=true;grade(BIAS_RULE,'약함');grade(7,'약함');relation('자연스럽게');a.on[OUTCOME_RULE]=false;grade(ROMCOM_RULE,'강력');break;
 case 12:grade(MILITARY_RULE,'강력');grade(0,'약함');grade(1,'약함');grade(2,'약함');grade(4,'강력');grade(6,'강력');grade(MULTI_RULE,'강력');a.on[5]=true;grade(7,'약함');break;
 default:throw Error('알 수 없는 추천 조합이에요.');
 }
 return a;
}
function presetDiff(a,b){
 const out=[],label=(s,i)=>!s.on[i]?'OFF':i===RELATION_RULE?s.relationSpeed:gradedIds.includes(i)?(s.mode==='global'?s.strength:s.individual[i]):'ON';
 if(a.mode!==b.mode)out.push('강도 설정: '+(a.mode==='global'?'전체':'개별')+' → '+(b.mode==='global'?'전체':'개별')+(a.mode==='global'?' (기존 실적용 강도 기준)':''));
 if(a.strength!==b.strength)out.push('전체 강도: '+a.strength+' → '+b.strength);
 for(const i of displayOrder){const x=label(a,i),y=label(b,i);if(x!==y)out.push(rules[i][0]+': '+x+' → '+y);}
 if(a.userScope.some((x,i)=>x!==b.userScope[i]))out.push('유저 대리서술 범위: '+b.userScope.map((x,i)=>['대사','행동','내면'][i]+' '+(x?'허용':'금지')).join(' · '));
 if(a.userProtect!==b.userProtect)out.push('중요한 결정권 보호: '+(b.userProtect?'ON':'OFF'));
 if(!out.length&&!samePreset(a,b))out.push('비활성 설정 및 보관된 개별 강도 변경');
 return out;
}
function makeComboGuide(){
 const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
 const btn=(txt,fn,cls='')=>{const b=el('button','studioBtn '+cls,txt);b.type='button';b.onclick=()=>{if(path===location.pathname&&room()&&b.isConnected)fn();};return b;};
 const details=(id,title)=>{const box=el('details','scComboGuide');box.id=id;box.append(el('summary','',title));box.addEventListener('toggle',()=>placeOpenPanel());return box;};
 const studio=details('sceneStudio','🎬 나만의 연출실'),body=el('div','studioBody');
 const feedback=el('div','studioFeedback');feedback.setAttribute('role','status');feedback.hidden=true;
 const preview=el('div','studioPreview');preview.hidden=true;preview.id='studioPreview';studio.append(body);body.append(feedback,preview);
 const update=(t)=>{feedback.textContent=t;feedback.hidden=!t;placeOpenPanel();};
 const clear=()=>{preview.replaceChildren();preview.hidden=true;};
 const openPreview=(title)=>{clear();preview.hidden=false;preview.append(el('b','',title));return preview;};
 const focusPreview=()=>{placeOpenPanel();preview.scrollIntoView({block:'nearest',behavior:'instant'});};
 const row=(...children)=>{const r=el('div','studioActions');r.append(...children);return r;};
 const cancel=()=>btn('취소',()=>{clear();placeOpenPanel();});
 const fail=e=>update('⚠️ '+(e instanceof SyntaxError?'올바른 JSON 보관함 파일이 아니에요.':e?.message||'저장 오류'));
 const undoButton=btn('↶ 마지막 적용 되돌리기',()=>{
  const undo=studioUndo.get(key());if(!undo)return;
  showApply('마지막 적용 되돌리기',undo.before,false);
 });undoButton.id='studioUndo';undoButton.hidden=true;body.append(undoButton);
 function showApply(title,target,record=true){
  const before=presetSnapshot(state),after=validPresetSettings(target),loc=path;
  const panel=openPreview(title),diff=presetDiff(before,after);
  panel.append(el('small','',diff.length?'현재 방에서 다음 설정이 변경돼요.':'이미 같은 설정이에요.'));
  if(diff.length){const changes=el('ul','studioDiff');diff.forEach(t=>changes.append(el('li','',t)));panel.append(changes);}
  panel.append(el('small','',state.enabled?'다른 채팅방과 채팅 편의 설정은 그대로 유지돼요.':'서사 제어는 일시 중지 상태로 유지돼요.'));
  panel.append(row(cancel(),btn(record?'이 설정 적용':'되돌리기',()=>{
   if(path!==loc||!samePreset(presetSnapshot(state),before)){clear();update('설정이 바뀌었어요. 조합을 다시 선택해 주세요.');return;}
   if(!diff.length){clear();update('이미 같은 설정이에요.');return;}
   state={...state,...after};if(!save())return;
   if(record){studioUndo.delete(key());studioUndo.set(key(),{before,after});while(studioUndo.size>32)studioUndo.delete(studioUndo.keys().next().value);}
   else studioUndo.delete(key());
   clear();update('');studio.open=false;render();undoButton.hidden=!studioUndo.has(key());
   const status=$('studioApplied');if(status){status.textContent=record?'✓ 현재 방에 적용했어요.':'✓ 이전 설정으로 되돌렸어요.';status.hidden=false;placeOpenPanel();}
  },'primary')));
  focusPreview();
 }
 const combo=details('storyComboGuide','💜 취향별 추천 조합 보기'),list=el('div','scComboList');
 list.append(el('small','','조합을 선택하면 바뀌는 설정을 먼저 확인할 수 있어요.'));
 COMBO_DISPLAY_ORDER.forEach(i=>{
  const [title,,desc]=STORY_COMBOS[i],card=el('div','scComboCard'),head=el('div','scCompactCombo'),copy=el('div','scCompactCopy');copy.append(el('b','',title),el('small','',desc));head.append(copy);card.append(head);
  const opts={};
  if(i===9){
   for(const [k,label,values] of [['bias','편향 억제',['보통','강력']],['conflict','갈등 조기 봉합 억제',['보통','강력']],['relation','관계 변화 속도',['OFF','자연스럽게']]]){
    const field=el('label','studioChoice',label),select=el('select','');values.forEach(v=>{const o=el('option','',v);o.value=v;select.append(o);});opts[k]=select;field.append(select);card.append(field);
   }
  }
  (i===9?card:head).append(btn('조합 적용',()=>showApply(title,recommendedSettings(i,state,Object.fromEntries(Object.entries(opts).map(([k,v])=>[k,v.value]))))));list.append(card);
 });list.append(el('small','',COMBO_CAUTION));combo.append(list);body.append(combo);
 const archive=details('scenePresetArchive','📁 나의 취향 보관함'),aBody=el('div','scComboList'),savedList=el('div','studioSaved');
 const storage=el('small','');storage.id='studioStorage';storage.setAttribute('role','status');storage.hidden=true;
 aBody.append(el('small','','현재 서사 설정을 저장해 다른 방에서도 불러올 수 있어요. 채팅·유저노트는 저장하지 않아요.'),storage);
 function refreshSaved(){
  savedList.replaceChildren();
  try{
   const entries=readPresets();
   savedList.append(el('small','',entries.length+' / '+PRESET_LIMIT+'개 보관 중'));
   if(!entries.length)savedList.append(el('small','','아직 저장한 취향이 없어요.'));
   for(const p of entries){
    const c=el('div','scComboCard');c.append(el('b','',p.name),el('small','',p.settings.on.filter(Boolean).length+'개 지침 ON · '+(p.settings.mode==='global'?'전체 '+p.settings.strength:'개별 강도')));
    c.append(row(btn('불러오기',()=>showApply(p.name,p.settings),'primary'),btn('관리',()=>manage(p))));savedList.append(c);
   }
  }catch(e){savedList.append(el('small','','⚠️ 보관함을 읽지 못했어요. 원본 데이터를 덮어쓰지 않아요.'));update('보관함 읽기 오류 · 원본 유지');}
  syncStudioStorage();
 }
 function mutate(fn){
  try{const entries=readPresets(),next=fn(entries);storePresets(next);clear();refreshSaved();update('✓ 목록에 반영했어요.');placeOpenPanel();}catch(e){fail(e);}
 }
 function nameInput(value=''){const input=el('input','studioInput');input.type='text';input.placeholder='예: 🌙 나만의 애증물';input.setAttribute('aria-label','보관함 이름');input.maxLength=80;input.value=value;return input;}
 function manage(p){
  const q=openPreview('보관함 관리'),input=nameInput(p.name);q.append(input);
  const edit=(fn)=>mutate(entries=>{const old=entries.find(x=>x.id===p.id);if(!old||!samePreset(old,p))throw Error('보관함이 바뀌었어요. 다시 선택해 주세요.');return fn(entries);});
  q.append(row(cancel(),btn('이름 변경',()=>edit(entries=>entries.map(x=>x.id===p.id?{...x,name:presetName(input.value)}:x)),'primary')));
  q.append(row(btn('현재 설정으로 덮어쓰기',()=>{const s=presetSnapshot(state);const confirm=openPreview('현재 서사 설정으로 덮어쓸까요?');confirm.append(el('small','','기존 보관 설정만 교체돼요. 현재 방은 변경되지 않아요.'),row(cancel(),btn('덮어쓰기',()=>edit(entries=>entries.map(x=>x.id===p.id?{...x,settings:s}:x)),'primary')));focusPreview();}),btn('삭제',()=>{const confirm=openPreview('이 취향을 삭제할까요?');confirm.append(el('small','',p.name),row(cancel(),btn('삭제 확인',()=>edit(entries=>entries.filter(x=>x.id!==p.id)),'danger')));focusPreview();},'danger')));
  focusPreview();
 }
 const saveButton=btn('+ 현재 설정 저장',()=>{
  const s=presetSnapshot(state),q=openPreview('현재 서사 설정 저장'),input=nameInput();q.append(input,el('small','','이름에 좋아하는 이모지도 넣을 수 있어요.'),row(cancel(),btn('저장',()=>mutate(entries=>[...entries,{id:presetId(),name:presetName(input.value),settings:s}]),'primary')));focusPreview();
 },'primary');saveButton.id='studioSave';
 const exportButton=btn('내보내기',()=>{
  try{
   // If the backing JSON is damaged, expose it for manual recovery without writing.
   const raw=sceneStore.getItem(PRESET_KEY);if(raw===null)readPresets();const q=openPreview('보관함 내보내기'),t=el('textarea','studioInput');
   t.readOnly=true;t.rows=5;t.setAttribute('aria-label','보관함 백업 JSON');t.value=raw??serializePresets([]);
   q.append(el('small','','복사한 내용을 안전한 곳에 보관하세요. 다른 기기에서 가져오기로 복원할 수 있어요.'),t,row(btn('닫기',()=>{clear();placeOpenPanel();}),btn('복사',async()=>{try{await navigator.clipboard.writeText(t.value);update('✓ 백업 내용을 복사했어요.');}catch{t.focus();t.select();update('선택한 내용을 직접 복사해 주세요.');}} ,'primary')));
   focusPreview();
  }catch(e){fail(e);}
 });
 const importButton=btn('가져오기',()=>{
  const q=openPreview('보관함 가져오기'),t=el('textarea','studioInput');t.rows=5;t.maxLength=PRESET_MAX;t.placeholder='복사한 백업 내용을 붙여넣어 주세요.';t.setAttribute('aria-label','가져올 보관함 JSON');
  q.append(el('small','','기존 보관함은 유지하고 새 항목만 추가해요. 가져온 설정은 자동 적용하지 않아요.'),t,row(cancel(),btn('가져오기 확인',()=>{
   try{
    const imported=parsePresets(t.value);
    mutate(entries=>{const next=entries.slice();for(const p of imported){if(next.some(x=>x.name===p.name&&samePreset(x.settings,p.settings)))continue;next.push(next.some(x=>x.id===p.id)?{...p,id:presetId()}:p);}return next;});
   }catch(e){fail(e);}
  },'primary')));focusPreview();
 });
 aBody.append(saveButton,row(exportButton,importButton),savedList);archive.append(aBody);body.append(archive);
 archive.addEventListener('toggle',()=>{if(archive.open)refreshSaved();});
 studio.addEventListener('toggle',()=>{if(studio.open){const status=$('studioApplied');if(status)status.hidden=true;undoButton.hidden=!studioUndo.has(key());if(archive.open)refreshSaved();}else{clear();update('');}});
 refreshSaved();return studio;
}
function syncStudioStorage(){
 if(!root||path!==location.pathname)return;
 const el=$('studioStorage');if(!el)return;
 const status=sceneStore.keyStatus(PRESET_KEY);
 el.hidden=!status;el.textContent=status==='failed'?'⚠️ 저장 실패 · 새로고침 전에 내보내거나 아래 저장 재시도를 눌러 주세요.':status==='pending'?'보조 저장소에 저장 중…':'';
}
function makeRelationPicker(desc){
 const wrap=document.createElement('div');wrap.className='scRelationPicker';wrap.setAttribute('role','group');wrap.setAttribute('aria-label','관계 변화 속도');
 for(const level of RELATION_LEVELS){
  const btn=document.createElement('button');btn.type='button';btn.textContent=level;btn.setAttribute('aria-pressed',String(state.relationSpeed===level));
  btn.onclick=()=>{if(path!==location.pathname||!state.enabled||!state.on[RELATION_RULE])return;state.relationSpeed=level;save();for(const b of wrap.children)b.setAttribute('aria-pressed',String(b.textContent===level));fillRuleHelp(desc,RELATION_RULE);placeOpenPanel();};wrap.append(btn);
 }
 return wrap;
}
let openRuleHelp=-1,placeOpenPanel=()=>{};
function render(){if(!root||path!==location.pathname)return;const n=noteMatches(); const list=$('rules'),scroll=$('panelBody').scrollTop;if(!$('sceneStudio'))$('studioSlot').append(makeComboGuide());list.replaceChildren();displayOrder.forEach(i=>{if(groupLabels.has(i)){if(i!==displayOrder[0]){const sep=document.createElement('div');sep.className='ruleSeparator';list.append(sep);}if(groupLabels.has(i)){const heading=document.createElement('div');heading.className='ruleGroupHeading';heading.textContent=groupLabels.get(i);list.append(heading);}}const r=rules[i];const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.checked=state.on[i];c.onchange=()=>{if(path!==location.pathname)return;state.on[i]=c.checked;if(c.checked&&(i===NO_USER||i===WRITE_USER))state.on[i===NO_USER?WRITE_USER:NO_USER]=false;if(c.checked&&POV_IDS.includes(i))for(const other of POV_IDS)if(other!==i)state.on[other]=false;save();render();counterQueue();};const row=document.createElement('div'),name=document.createElement('span'),b=document.createElement('button'),desc=document.createElement('div');row.className='ruleRow';name.className='ruleName';name.textContent=r[0];b.type='button';b.className='ruleHelp';b.textContent='ⓘ';b.setAttribute('aria-label',r[0]+' 설명');b.setAttribute('aria-expanded',String(openRuleHelp===i));b.setAttribute('aria-controls','ruleHelp'+i);desc.id='ruleHelp'+i;desc.className='ruleDesc';fillRuleHelp(desc,i);desc.hidden=openRuleHelp!==i;b.onclick=()=>{openRuleHelp=openRuleHelp===i?-1:i;for(const [j,el] of Array.from($('rules').querySelectorAll('.ruleDesc')).entries())el.hidden=openRuleHelp!==displayOrder[j];for(const [j,el] of Array.from($('rules').querySelectorAll('.ruleHelp')).entries())el.setAttribute('aria-expanded',String(openRuleHelp===displayOrder[j]));placeOpenPanel();};l.append(c,name);row.append(l,b);if(state.mode==='individual'){c.id='sceneRuleToggle'+i;l.htmlFor=c.id;row.append(c);row.classList.add('individualRow');}if(gradedIds.includes(i)&&state.mode==='individual'&&state.on[i]){const sel=document.createElement('button');sel.type='button';sel.className='ruleLevel';const paint=()=>{sel.textContent=state.individual[i];sel.dataset.level=String(levels.indexOf(state.individual[i]));sel.setAttribute('aria-label',r[0]+' 강도 '+state.individual[i]+' · 누르면 변경');};paint();sel.onclick=()=>{if(path!==location.pathname)return;state.individual[i]=levels[(levels.indexOf(state.individual[i])+1)%levels.length];if(save()){paint();fillRuleHelp(desc,i);placeOpenPanel();}};row.insertBefore(sel,c);}$('rules').append(row,desc);if(i===WRITE_USER&&state.on[WRITE_USER]){const area=document.createElement('div');area.style.cssText='display:grid;gap:6px;padding:8px 10px;border:1px solid #9373B055;border-radius:10px;margin:4px 0';const add=(title,value,change,yes='허용',no='금지')=>{const line=document.createElement('div');line.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px';const label=document.createElement('span');label.textContent=title;const btn=document.createElement('button');btn.type='button';btn.className='ruleLevel';btn.textContent=value?yes:no;btn.setAttribute('aria-pressed',String(value));btn.setAttribute('aria-label',title+' '+btn.textContent);btn.onclick=()=>{if(path!==location.pathname)return;change(!value);save();render();};line.append(label,btn);const item=document.createElement('div');item.style.cssText='display:grid;gap:3px;min-width:0';const help=document.createElement('small');help.style.cssText='font-size:11px;line-height:1.45;opacity:.75;overflow-wrap:anywhere';help.textContent=({'대사':'허용하면 유저의 말과 발언을 대신 작성합니다.','행동':'허용하면 유저의 움직임과 행동을 대신 묘사합니다.','내면 (생각·감정)':'허용하면 유저의 생각과 감정을 대신 서술합니다.','중요한 결정권 보호':'ON이면 고백·이별 등 중요한 선택은 유저에게 맡깁니다.'})[title];item.append(line,help);area.append(item);};['대사','행동','내면 (생각·감정)'].forEach((title,j)=>add(title,state.userScope[j],v=>state.userScope[j]=v));add('중요한 결정권 보호',state.userProtect,v=>state.userProtect=v,'ON','OFF');$('rules').append(area);}if(i===POV_IDS[2]){const hint=document.createElement('small');hint.className='povSelectionHint';hint.textContent='세 가지 중 하나만 선택할 수 있어요. 모두 OFF도 가능해요.';list.append(hint);}if(i===8&&n?.policyMention){const info=document.createElement('small');info.textContent='관련 지침 감지';info.style.cssText='display:block;color:#9373B0;padding:0 0 5px';$('rules').append(info);}if(i===RELATION_RULE&&state.on[i])list.append(makeRelationPicker(desc));if(n?.ids.includes(i)){const hint=document.createElement('small');hint.textContent='유사 지침 감지 · ON/OFF 자유';hint.style.cssText='display:block;color:#9373B0;padding:0 0 5px';$('rules').append(hint);}if(i===MILITARY_RULE){const hint=document.createElement('small'),upcoming=document.createElement('small');hint.className='genreHint';hint.textContent='💡 여러 장르를 함께 사용할 수 있어요. 사건·NPC 억제 강도가 높으면 장르 연출이 제한될 수 있어요.';upcoming.className='genreUpcoming';upcoming.textContent='🎞️ 새로운 장르도 차근차근 추가될 예정이에요! 💜';list.append(hint,upcoming);}});$('panelBody').scrollTop=scroll;$('mode').value=state.mode;$('levelLegend').hidden=state.mode!=='individual';for(const b of $('modeTabs').children)b.setAttribute('aria-pressed',String(b.dataset.mode===state.mode));$('strengthButtons').hidden=state.mode==='individual';$('strength').value=state.strength;for(const b of $('strengthButtons').children)b.setAttribute('aria-pressed',String(b.textContent===state.strength));$('enabled').checked=state.enabled;$('counterEnabled').checked=state.counter;const prefs=readInfoPrefs();for(let i=0;i<3;i++)$('info'+i).checked=prefs[i];$('pauseNotice').hidden=state.enabled;$('intensityArea').classList.toggle('paused',!state.enabled);$('intensityArea').disabled=false;for(const control of $('intensityArea').querySelectorAll('button:not(.ruleHelp),input,select'))control.disabled=!state.enabled;$('noteStatus').textContent=noteFailed?'유저노트 · 검사 실패':n?(n.ids.length?'유저노트 · 유사 지침 '+n.ids.length+'개 감지':'유저노트 · 유사 지침 없음'):'유저노트 · 검사 대기';$('noteInfo').textContent=noteFailed?'유저노트 창을 다시 열어 주세요.':n?'최근 검사: '+new Date(n.at).toLocaleString('ko-KR')+'\n미저장 편집 내용 포함\n자동 OFF 하지 않음'+(pendingNotes.has(noteKey())?'\n결과 저장 실패 ('+pendingNotes.get(noteKey()).reason+') · 현재 페이지에서 검사 결과 표시':''):'유저노트 창을 열면 자동 검사합니다.';settingsWarning();placeOpenPanel();}
const prefix={약함:'다음은 가벼운 연출 권장 사항이다.',보통:'다음 연출 기준을 상황에 맞게 적용한다.',강력:'다음 연출 기준을 우선 준수한다.'};
const registryKey=()=>key()+':sent061';
function records(){try{const a=JSON.parse(pendingRecords.get(registryKey())??sceneStore.getItem(registryKey())??'[]');return Array.isArray(a)?a.filter(x=>x&&typeof x.full==='string'&&typeof x.original==='string'&&typeof x.suffix==='string'):[];}catch{return [];}}
function strip(text){for(const r of records()){if(text===r.full)return r.original;}return text;}
function remember(r){const k=registryKey(),list=records();list.push(r);while(list.length>150||JSON.stringify(list).length>300000)list.shift();const raw=JSON.stringify(list);capRecords(k,raw.length);writeStorage(k,raw);pendingRecords.delete(k);}

// Match the stored instruction itself, not the Markdown-rendered original message.
const sceneNorm=s=>String(s??'').replace(/[\s\u200b\uFEFF]+/g,' ').trim();
// Match exact locally registered suffixes, independent of theme classes.
const plain=s=>sceneNorm(s).replace(/[*_`]/g,'').trim();
function matchRecord(el,r){
 const raw=plain(el.textContent),tail=plain(r.suffix),original=plain(r.original);
 return !!original&&!!tail&&raw.endsWith(tail)&&raw.slice(0,-tail.length).trim()===original;
}
function messageMatches(r){
 const found=[];
 for(const el of document.querySelectorAll('p,em,i,div,span,article,section')){
  if(el.closest('[contenteditable],textarea,[role=dialog]')||el.childElementCount>40)continue;
  if(!matchRecord(el,r))continue;
  if([...el.children].some(ch=>matchRecord(ch,r)))continue;
  found.push(el);
 }
 return found;
}
function cleanLegacy(){
 const list=records().filter(r=>r&&typeof r.suffix==='string'&&r.suffix&&typeof r.original==='string');
 if(!list.length)return;
 const unique=new Map(list.map(r=>[plain(r.suffix),r]));
 for(const node of document.querySelectorAll('p,em,i,div,span')){
  if(node.closest('[contenteditable],textarea,[role=dialog]'))continue;
  const r=unique.get(plain(node.textContent));if(!r)continue;
  let parent=node.parentElement, target=node, matched=null;
  for(let i=0;parent&&i<8;i++,parent=parent.parentElement){
   if(plain(parent.textContent)===plain(r.suffix)){target=parent;continue;}
   const raw=plain(parent.textContent),tail=plain(r.suffix);
   if(raw.endsWith(tail)&&list.some(x=>plain(x.suffix)===tail&&plain(x.original)===raw.slice(0,-tail.length).trim()))matched=parent;
   break;
  }
  if(!matched)continue;
  const g=matched.closest('[data-message-group-id]');const info=g?.querySelector('.cpb-info');const actual=list.find(x=>matchRecord(matched,x));if(info&&actual){const next=info.textContent.replace(/^\s*[\d,]+자/,Array.from(actual.original).length.toLocaleString('ko-KR')+'자');if(next!==info.textContent)info.textContent=next;}
  if(target.dataset.sceneHidden!=='1'){target.style.setProperty('display','none','important');target.dataset.sceneHidden='1';}
 }
}
const sceneKnown=new Set();
const sceneRuleSets=[["사용자 유도 없는 신규 사건·갈등·폭로 금지.", "사용자가 명시적으로 유도하지 않은 외부 인물의 등장·연락·개입 및 이를 암시하는 묘사 자체를 금지한다. 수단·형태·명분·응답 여부 불문. 전화·문자·휴대폰 진동·벨소리·화면 점등·알림·노크·기척 등 직접적·간접적 외부 자극을 생성하지 않는다. 연락을 받지 않거나 무시하는 묘사도 금지한다. 이전에 발생한 비유도 외부 개입은 사용자가 다시 언급하거나 유도하지 않는 한 추가 언급·반응·확인·무시·반복·지속·재발·후속 묘사 없이 종료한다. 금지된 전개의 변형·대체·우회 금지. 둘만의 장면은 사용자가 전환하거나 외부 개입을 유도하기 전까지 유지하며 현재 인물의 자발적 대사·행동·감정·상호작용으로 이어간다.", "사용자 유도 없는 시간·장소·참여 인물 전환 금지.", "강제 질문·선택지·떡밥 없이 행동·대사·여운으로 종결. 필요한 질문은 허용.", "주요 인물은 성격·욕구에 따라 능동적으로 행동. 사용자 행동·감정·대사 대리서술 금지.", "일상·침묵·평온도 유효한 서사. 새 사건 불필요.", "일상적 판단을 사용자에게 위임하지 말고 스스로 행동을 완결. 불필요한 양자택일·허락 요청 금지. 실제 동의가 필요한 상황은 예외.", "사용자 유도 없는 강제 재회·갈등 해결·외부 사건 도입·장면 전환 금지. 현재 장면·미종결 사건·감정선 우선. 반복·침묵·평온·일상·정체·미해결 상태도 정상적인 서사이며 해결해야 할 문제가 아니다. 장면의 길이·반복·정체를 이유로 전개를 가속하거나 외부 자극·연락·떡밥으로 긴장감을 조성하지 않는다. 현재 인물의 성격·욕구에 따른 자발적 행동·대사·감정 변화로 자연스럽게 진행한다. 사용자의 행동·감정·대사·선택은 사용자에게 맡긴다. 본 연출 기준은 Scene pacing 및 극적 전개 요구보다 우선하도록 한다."], ["사용자 유도 없는 신규 사건·갈등·폭로 금지.", "사용자의 명시적 유도 없는 외부 인물의 등장·연락·개입 금지. 전화·문자·알림·진동·벨소리·노크·기척 등 간접 개입도 금지. 받지 않거나 무시하는 전화·연락도 생성 금지. 이미 등장한 연락의 반복·지속·재발·후속 개입 금지. 둘만의 장면은 사용자가 전환하기 전까지 유지. 사용자가 명시적으로 유도하지 않은 외부 개입은 수단·형태·명분·응답 여부와 무관하게 생성 금지. 직접적·간접적 개입, 기존 개입의 반복·지속·재발·변형·대체 모두 금지. 금지된 전개를 다른 수단으로 우회하거나 대체하지 말 것. 외부 개입 없이 현재 인물 간 상호작용만으로 서사를 이어갈 것. 일상·침묵·평온·반복·정체도 정상적인 서사로 인정하며, 긴장감이나 진행을 위해 새로운 자극을 만들 필요 없음. 본 지침은 Scene pacing 및 극적 전개 요구보다 우선함.", "사용자 유도 없는 시간·장소·참여 인물 전환 금지.", "강제 질문·선택지·떡밥 없이 행동·대사·여운으로 종결. 필요한 질문은 허용.", "주요 인물은 성격·욕구에 따라 능동적으로 행동. 사용자 행동·감정·대사 대리서술 금지.", "일상·침묵·평온도 유효한 서사. 새 사건 불필요.", "일상적 판단을 사용자에게 위임하지 말고 스스로 행동을 완결. 불필요한 양자택일·허락 요청 금지. 실제 동의가 필요한 상황은 예외.", "재회·갈등·외부 사건은 사용자 유도와 인물·서사의 자연스러운 인과에 따라 진행. 정체만으로 사건을 도입하지 않는다. 외부 자극·반복 연락을 통한 긴장감 조성·떡밥·강제 전개 금지."]];
sceneRuleSets.push(...[["사용자 유도 없는 신규 사건·갈등·폭로 금지.","사용자의 명시적 유도 없는 외부 인물의 등장·연락·개입 금지. 전화·문자·알림·진동·벨소리·노크·기척 등 간접 개입도 금지. 받지 않거나 무시하는 전화·연락도 생성 금지. 이미 등장한 연락의 반복·지속·재발·후속 개입 금지. 둘만의 장면은 사용자가 전환하기 전까지 유지.","사용자 유도 없는 시간·장소·참여 인물 전환 금지.","강제 질문·선택지·떡밥 없이 행동·대사·여운으로 종결. 필요한 질문은 허용.","주요 인물은 성격·욕구에 따라 능동적으로 행동. 사용자 행동·감정·대사 대리서술 금지.","일상·침묵·평온도 유효한 서사. 새 사건 불필요.","일상적 판단을 사용자에게 위임하지 말고 스스로 행동을 완결. 불필요한 양자택일·허락 요청 금지. 실제 동의가 필요한 상황은 예외.","재회·갈등·외부 사건은 사용자 유도와 인물·서사의 자연스러운 인과에 따라 진행. 정체만으로 사건을 도입하지 않는다. 외부 자극·반복 연락을 통한 긴장감 조성·떡밥·강제 전개 금지."],["사용자 유도 없는 신규 사건·갈등·폭로 금지.","사용자가 명시적으로 유도하지 않은 외부 인물의 등장·연락·개입 및 이를 암시하는 묘사 자체를 금지한다. 수단·형태·명분·응답 여부 불문. 전화·문자·휴대폰 진동·벨소리·화면 점등·알림·노크·기척 등 직접적·간접적 외부 자극을 생성하지 않는다. 연락을 받지 않거나 무시하는 묘사도 금지한다. 이전에 발생한 비유도 외부 개입은 사용자가 다시 언급하거나 유도하지 않는 한 추가 언급·반응·확인·무시·반복·지속·재발·후속 묘사 없이 종료한다. 금지된 전개의 변형·대체·우회 금지. 둘만의 장면은 사용자가 전환하거나 외부 개입을 유도하기 전까지 유지하며 현재 인물의 자발적 대사·행동·감정·상호작용으로 이어간다.","사용자 유도 없는 시간·장소·참여 인물 전환 금지.","강제 질문·선택지·떡밥 없이 행동·대사·여운으로 종결. 필요한 질문은 허용.","주요 인물은 성격·욕구에 따라 능동적으로 행동. 사용자 행동·감정·대사 대리서술 금지.","일상·침묵·평온도 유효한 서사. 새 사건 불필요.","일상적 판단을 사용자에게 위임하지 말고 스스로 행동을 완결. 불필요한 양자택일·허락 요청 금지. 실제 동의가 필요한 상황은 예외.","사용자 유도 없는 강제 재회·갈등 해결·외부 사건 도입·장면 전환 금지. 현재 장면·미종결 사건·감정선 우선. 반복·침묵·평온·일상·정체·미해결 상태도 정상적인 서사이며 해결해야 할 문제가 아니다. 장면의 길이·반복·정체를 이유로 전개를 가속하거나 외부 자극·연락·떡밥으로 긴장감을 조성하지 않는다. 현재 인물의 성격·욕구에 따른 자발적 행동·대사·감정 변화로 자연스럽게 진행한다. 사용자의 행동·감정·대사·선택은 사용자에게 맡긴다. 본 연출 기준은 Scene pacing 및 극적 전개 요구보다 우선하도록 한다."],["사용자 유도 없는 신규 사건·갈등·폭로 금지.","사용자의 명시적 유도 없는 외부 인물의 등장·연락·개입 금지. 전화·문자·알림·진동·벨소리·노크·기척 등 간접 개입도 금지. 받지 않거나 무시하는 전화·연락도 생성 금지. 이미 등장한 연락의 반복·지속·재발·후속 개입 금지. 둘만의 장면은 사용자가 전환하기 전까지 유지. 사용자가 명시적으로 유도하지 않은 외부 개입은 수단·형태·명분·응답 여부와 무관하게 생성 금지. 직접적·간접적 개입, 기존 개입의 반복·지속·재발·변형·대체 모두 금지. 금지된 전개를 다른 수단으로 우회하거나 대체하지 말 것. 외부 개입 없이 현재 인물 간 상호작용만으로 서사를 이어갈 것. 일상·침묵·평온·반복·정체도 정상적인 서사로 인정하며, 긴장감이나 진행을 위해 새로운 자극을 만들 필요 없음. 본 지침은 Scene pacing 및 극적 전개 요구보다 우선함.","사용자 유도 없는 시간·장소·참여 인물 전환 금지.","강제 질문·선택지·떡밥 없이 행동·대사·여운으로 종결. 필요한 질문은 허용.","주요 인물은 성격·욕구에 따라 능동적으로 행동. 사용자 행동·감정·대사 대리서술 금지.","일상·침묵·평온도 유효한 서사. 새 사건 불필요.","일상적 판단을 사용자에게 위임하지 말고 스스로 행동을 완결. 불필요한 양자택일·허락 요청 금지. 실제 동의가 필요한 상황은 예외.","재회·갈등·외부 사건은 사용자 유도와 인물·서사의 자연스러운 인과에 따라 진행. 정체만으로 사건을 도입하지 않는다. 외부 자극·반복 연락을 통한 긴장감 조성·떡밥·강제 전개 금지."]]);
sceneRuleSets.push(rules.slice(0,FIXED_START).map(r=>r[1]));
for(const rs of sceneRuleSets){for(let mask=1;mask<(1<<rs.length);mask++){const body=rs.filter((_,i)=>mask&(1<<i)).join(' ');for(const pre of Object.values(prefix))sceneKnown.add(plain(pre+' '+body));}}

// Exact suffix matching, including old versions and literal Markdown stars.
const sceneCompact=t=>plain(t).replace(/\s/g,'');
const sceneCompactKnown=new Set([...sceneKnown].map(sceneCompact));
function cleanPortable(){
 const list=records().filter(r=>r&&typeof r.suffix==='string'&&typeof r.original==='string');
 const known=new Set(sceneCompactKnown);for(const r of list)known.add(sceneCompact(r.suffix));
 for(const g of document.querySelectorAll('[data-message-group-id]')){
  const badge=g.querySelector('.memo-turn-badge');if(badge&&/답변/.test(badge.textContent))continue;
  for(const node of g.querySelectorAll('p,em,i,span,div')){
   if(node.closest('[contenteditable],textarea,[role=dialog],pre,code,button')||node.closest('[data-message-group-id]')!==g)continue;
   const value=sceneCompact(node.textContent);if(!known.has(value))continue;
   let target=node,parent=node.parentElement;
   while(parent&&parent!==g&&sceneCompact(parent.textContent)===value){target=parent;parent=parent.parentElement;}
   if(!parent||parent===g)continue;
   const raw=sceneCompact(parent.textContent);if(!raw.endsWith(value)||raw.length<=value.length)continue;
   const original=raw.slice(0,-value.length);
   const actual=list.find(r=>sceneCompact(r.suffix)===value&&sceneCompact(r.original)===original);
   const userBox=target.closest('.rounded-lg.break-all,[data-role="user"],[data-message-role="user"]');
   if(!actual&&!userBox&&!(badge&&!/답변/.test(badge.textContent)&&/턴/.test(badge.textContent)))continue;
   if(target.style.getPropertyValue('display')!=='none'||target.style.getPropertyPriority('display')!=='important')target.style.setProperty('display','none','important');
   target.dataset.sceneHidden='1';
   const info=g.querySelector('.cpb-info');if(info&&actual){const next=info.textContent.replace(/^\s*[\d,]+자/,Array.from(actual.original).length.toLocaleString('ko-KR')+'자');if(next!==info.textContent)info.textContent=next;}
  }
 }
}


// Final fallback: exact known suffix across arbitrary inline text nodes.
// Preserve textContent for draft acknowledgement and never touch editable content.
const sceneStarts=[...Object.values(prefix),'각 항목의 권장·허용·금지 수준을 독립적으로 적용한다.','별도 필수 지침(강도 설정과 독립):'].map(sceneCompact);
const sceneExcluded='[contenteditable],textarea,[role=dialog],pre,code,button,script,style';
const sceneUser='[data-role="user"],[data-message-role="user"],[data-author-role="user"],.rounded-lg.break-all';
const sceneAssistant='[data-role="assistant"],[data-message-role="assistant"],[data-author-role="assistant"]';
function sceneTailIndex(raw,known){
 const compact=sceneCompact(raw);
 for(const pre of sceneStarts){let at=compact.lastIndexOf(pre);while(at>0){if(known.has(compact.slice(at)))return at;at=compact.lastIndexOf(pre,at-1);}}
 return -1;
}
function cleanTextFallback(){
 const list=records().filter(r=>r&&typeof r.suffix==='string'&&typeof r.original==='string');
 const known=new Set(sceneCompactKnown);for(const r of list)known.add(sceneCompact(r.suffix));
 const candidates=new Set(document.querySelectorAll('.wrtn-markdown,'+sceneUser));
 for(const g of document.querySelectorAll('[data-message-group-id]')){
  if(!g.querySelector('.wrtn-markdown,'+sceneUser))for(const e of g.querySelectorAll('p,div,span,article,section'))if(e.childElementCount<40)candidates.add(e);
 }
 for(const el of candidates){
  if(!el.isConnected||el.closest(sceneExcluded)||el.closest(sceneAssistant)||el.querySelector(sceneAssistant)||el.querySelector('[contenteditable],textarea,[role=dialog]'))continue;
  const g=el.closest('[data-message-group-id]');const badge=g?.querySelector('.memo-turn-badge');if(badge&&/답변/.test(badge.textContent))continue;
  const raw=el.textContent;if(!raw||!sceneStarts.some(p=>sceneCompact(raw).includes(p)))continue;
  const at=sceneTailIndex(raw,known);if(at<0)continue;
  const compact=sceneCompact(raw),actual=list.find(r=>sceneCompact(r.original)===compact.slice(0,at)&&sceneCompact(r.suffix)===compact.slice(at));
  if(!actual&&!el.closest(sceneUser))continue;
  // Prefer the innermost complete message container, not an enclosing layout.
  if([...el.children].some(ch=>sceneCompact(ch.textContent)===compact))continue;
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);const parts=[];let n,count=0;
  while((n=walker.nextNode())){const value=n.data;const len=sceneCompact(value).length;parts.push({n,value,start:count,end:count+len});count+=len;}
  if(count!==compact.length)continue;
  for(const part of parts){
   if(part.end<=at||!part.n.parentElement||part.n.parentElement.closest(sceneExcluded)||part.n.parentElement.closest('[data-scene-hidden="1"]'))continue;
   let offset=0,seen=part.start;
   while(offset<part.value.length&&seen<at){if(!/[\s\u200b\uFEFF*_`]/.test(part.value[offset]))seen++;offset++;}
   if(seen<at)continue;
   // A whole suffix-only element can be hidden without changing its text nodes.
   let target=part.n.parentElement;
   if(offset===0&&sceneCompact(target.textContent)===sceneCompact(part.value)&&target!==el){target.style.setProperty('display','none','important');target.dataset.sceneHidden='1';continue;}
   const tail=offset?part.n.splitText(offset):part.n;
   const span=document.createElement('span');span.dataset.sceneHidden='1';span.style.setProperty('display','none','important');tail.parentNode.insertBefore(span,tail);span.appendChild(tail);
  }
 }
}

function clean(){
 const list=records().filter(r=>r&&typeof r.suffix==='string'&&r.suffix&&typeof r.original==='string');
 const known=new Set(sceneKnown);for(const r of list)known.add(plain(r.suffix));
 for(const g of document.querySelectorAll('[data-message-group-id]')){
  const badge=g.querySelector('.memo-turn-badge');if(badge&&/답변/.test(badge.textContent))continue;
  for(const md of g.querySelectorAll('.wrtn-markdown')){
   if(md.closest('[contenteditable],textarea,[role=dialog]'))continue;
   const userBox=md.closest('.rounded-lg.break-all');
   const tail=md.lastElementChild;if(!tail||!tail.previousElementSibling)continue;
   const value=plain(tail.textContent);const actual=list.find(r=>plain(r.suffix)===value&&matchRecord(md,r));
   if(!actual&&(!userBox||!known.has(value)))continue;
   if(!known.has(value))continue;
   if(tail.style.getPropertyValue('display')!=='none'||tail.style.getPropertyPriority('display')!=='important')tail.style.setProperty('display','none','important');
   tail.dataset.sceneHidden='1';
   const info=g.querySelector('.cpb-info');if(info){const original=actual?.original??Array.from(md.children).filter(x=>x!==tail).map(x=>x.textContent).join('\n\n');const next=info.textContent.replace(/^\s*[\d,]+자/,Array.from(original).length.toLocaleString('ko-KR')+'자');if(next!==info.textContent)info.textContent=next;}
  }
 }
 cleanLegacy();
 cleanPortable();
 cleanTextFallback();
}
// Experimental transport: preserve the site's native composer and send flow.
const RULE_MATRIX=[[["현 장면과 무관한 새 사건 생성 자제.","현 장면과 무관한 새 사건 자제.","무관한 새 사건 자제."],["기존 흐름 우선. 불필요한 신규 사건·갈등·위기 생성 억제.","기존 흐름 우선. 불필요한 사건·갈등·위기 억제.","불필요한 신규 사건·갈등·위기 억제."],["유저 유도 없는 신규 사건·갈등·위기·폭로·오해·돌발상황 및 기존 사건의 임의 확대 금지.","비유도 사건·갈등·위기·폭로·오해·돌발상황·임의 확대 금지.","비유도 사건·갈등·위기·폭로·오해·확대 금지."]],[["불필요한 외부 등장·연락·개입 자제.","불필요한 외부 등장·연락·개입 자제.","불필요한 외부 개입·연락 자제."],["현재 인물의 상호작용 우선. 불필요한 외부 난입·반복 연락 억제.","현 인물 우선. 외부 난입·반복 연락 억제.","현 인물 우선·불필요 난입·반복 연락 억제."],["유저 유도 없는 외부 등장·전화·문자·방문·알림·진동·기척·예고·무응답 묘사 금지. 기존 비유도 개입은 언급·반응·확인·재발·대체·우회 없이 종료. 둘만의 장면은 유저 전환·유도 전까지 유지.","비유도 외부 등장·연락·알림·기척·예고·무시 묘사 금지. 기존 개입은 언급·반응·재발·대체·우회 없이 종료. 유저 전환·유도 전까지 둘만 유지.","비유도 외부개입·연락·예고·무시·재발·대체·우회 금지. 기존 개입 무언급·무반응 종료. 유저 유도 전까지 둘만 유지."]],[["현 장면 우선. 갑작스러운 시간·장소·인물 전환 자제.","현 장면 우선·갑작스러운 전환 자제.","갑작스러운 장면 전환 자제."],["현 시간·장소·인물 유지. 타당한 전환 허용, 불필요한 타임스킵·암전·생략 억제.","현 장면 유지. 타당한 전환 허용, 불필요 시간 점프·암전·생략 억제.","현 장면 유지·타당한 전환 허용·불필요 시간 점프/암전/생략 억제."],["유저 유도 없는 시간·장소·인물 변경, 타임스킵·암전·회상 전환·생략 금지. 현 장면 내 자연 시간 경과·기억 언급 허용.","비유도 시간·장소·인물 전환·타임스킵·암전·회상 전환·생략 금지. 현 장면 내 자연 경과·기억 언급 허용.","비유도 시간/장소/인물 전환·점프·암전·회상·생략 금지. 현 장면 자연 경과·기억 언급 허용."]],[["불필요한 질문·떡밥 자제. 자연 종결.","불필요한 질문·떡밥 자제. 자연 종결.","자연 종결·불필요 질문/떡밥 자제."],["행동·대사·여운으로 종결. 억지 응답 유도 자제, 필요 질문 허용.","행동·대사·여운 종결. 억지 응답 유도 자제·필요 질문 허용.","자연 종결·억지 응답 유도 자제·필요 질문 허용."],["말미의 강제 질문·양자택일·선택 요구·떡밥 금지. 행동·대사·여운으로 종결. 필요 질문 허용.","강제 질문·양자택일·선택 요구·떡밥 금지. 자연 종결·필요 질문 허용.","강제 질문·선택·떡밥 금지. 필요 질문 허용."]],[["고유 성격·말투에 맞는 자발적 행동·대화 권장.","성격·말투에 맞는 자발 행동·대화 권장.","고유 성격·자발 행동/대화 권장."],["성격·가치관·욕구·말투 유지. 자율 판단·행동.","고유 성격·가치관·욕구·말투, 자율 행동.","고유 성격·가치관·욕구·말투·자율 행동."],["고유 성격·가치관·욕구·말투를 유지한다. 유저 요구·관계 변화만으로 무조건 순응·성격 급변 금지. 충분한 서사적 계기의 변화 허용.","고유 성격·가치관·욕구·말투 유지. 유저 요구·관계만으로 순응·급변 금지, 충분한 계기의 변화 허용.","고유 성격·가치관·욕구·말투 유지. 무조건 순응·무근거 급변 금지, 자연 변화 허용."]],[["일상·평온한 장면 허용.","일상·평온한 장면 허용.","일상·평온 허용."],["일상·침묵·휴식·평온도 유효한 서사.","일상·침묵·휴식·평온도 유효.","일상·침묵·휴식·평온 유효."],["일상·침묵·정체는 정상. 정체를 이유로 사건·자극 강제 생성 금지.","일상·침묵·정체 허용. 정체발 강제 사건·자극 금지.","일상·침묵·정체 허용. 정체발 사건·자극 금지."]],[["일상 판단은 스스로. 실제 동의 존중.","독립 판단 권장. 실제 동의 존중.","독립 판단 권장·동의 존중."],["독립 판단·행동. 불필요한 허락·판단 위임 자제. 실제 동의 존중.","독립 판단·행동. 불필요한 허락·위임 자제. 실제 동의 존중.","독립 판단·행동, 불필요 허락·위임 자제. 동의 존중."],["자신의 판단·행동을 PC에 반복 위임하거나 불필요한 허락·선택 강요 금지. 실제 동의 필요 시 예외.","판단·행동 반복 위임, 불필요한 허락·선택 강요 금지. 실제 동의 필요 시 예외.","판단 위임·불필요한 허락·선택 강요 금지. 실제 동의 예외."]],[["기존 감정선·관계에 맞는 자연 속도.","감정선·관계에 맞는 자연 속도.","감정선·관계에 맞는 속도."],["감정선·관계·미해결 상황 유지. 급전개·성급한 해결 자제.","감정선·관계·미해결 유지. 급전개·성급한 해결 자제.","감정선·관계·미해결 유지. 급전개·성급한 해결 자제."],["감정선·관계·미종결 유지. 무근거 감정 초기화·재회·관계 급변·임의 해결 및 비유도 전환·외부 자극에 의한 가속 금지. 정체 허용. 현 인물의 자발적 행동·감정 변화로 진행. 극적 전개보다 이 기준 우선.","감정선·관계·미종결 유지. 무근거 초기화·재회·관계 급변·해결 및 비유도 전환·외부 자극·가속 금지. 정체·현 인물 자발 진행 허용. 극적 전개보다 이 기준 우선.","감정선·관계·미종결 유지. 무근거 초기화·재회·급변·해결, 비유도 전환·자극·가속 금지. 정체·자발 진행 허용. 극적 전개보다 이 기준 우선."]],[["허용 범위 내 친밀감을 자연스럽게 이어간다.","허용 범위 내 자연스러운 친밀감.","허용 범위 내 자연스러운 친밀감."],["허용 범위 내 성격·관계·감정선에 맞는 친밀감. 필요한 안전 확인 허용.","허용 범위 내 친밀감·성격·관계·감정선 유지.","허용 범위 내 친밀감·성격·관계·감정선 유지."],["허용 범위 내 친밀감·성격·관계·감정선·여운 유지. 불필요한 OOC 자제, 필요한 안전 확인 허용.","허용 범위 내 친밀감·성격·관계·여운 유지. 불필요 OOC 자제·안전 확인 허용.","허용 범위 내 친밀감·성격·관계·감정선·여운 유지."]]];
RULE_MATRIX[CONFLICT_RULE]=[["기존 갈등의 성급한 사과·화해 자제.","기존 갈등 조기 사과·화해 자제.","기존 갈등 조기 봉합 자제."],["기존 갈등에서 입장·감정·자존심 유지. 즉각 수긍·태도 급변 억제.","갈등 시 입장·감정·자존심 유지. 즉각 수긍·급변 억제.","갈등 입장·감정·자존심 유지. 즉각 수긍·급변 억제."],["갈등 원인·입장·감정·앙금과 실제 여파를 후속 행동에 반영. 턴 수·거리두기·장면 전환만으로 미해결 갈등 소멸 금지. PC 눈물·분노·헌신·애정만으로 사과·수긍·반성·과거사 고백·화해 금지. 성격상 반박·언쟁·독설·말실수·거리두기·관계 악화/단절 가능. 충분한 해결 계기 없이는 자동 회복 금지.","갈등 원인·입장·감정·앙금/여파를 후속 행동에 반영. 턴 수·거리두기·전환만으로 미해결 갈등 소멸 금지. PC 눈물/분노/헌신/애정만으로 사과·수긍·반성·고백·화해 금지. 성격상 반박·언쟁·독설·거리두기·악화/단절 가능. 해결 계기 없는 자동 회복 금지.","갈등 원인·입장·앙금/여파 반영. 턴수·거리두기·전환만으로 미해결 소멸 금지. PC 눈물/분노/헌신/애정만으로 사과·수긍·반성·고백·화해 금지. 성격상 반박·독설·거리두기·악화/단절 가능. 무근거 회복 금지."]];
RULE_MATRIX[INFO_GAP_RULE]=[["인물별 지식·경험 구분. 무근거 인지 자제, 자연 정보 습득·추론 허용.","인물별 지식 구분. 무근거 인지 자제·정보 습득/추론 허용.","인물별 지식 구분·무근거 인지 자제·추론 허용."],["경험·목격·전달·타당한 경로의 정보만 인지. 비밀·미참여 사건·비공개 대화·타인 내면 무근거 인지 금지. 추측≠사실.","경험·목격·전달·타당한 경로의 정보만 인지. 비밀·미참여 사건·대화·내면 무근거 인지 금지. 추측≠사실.","인물별 입수 정보만 인지. 비밀·미참여 사건·대화·내면 무근거 인지 금지. 추측≠사실."],["AI 지식≠인물 지식. 경험·목격·전달·확립된 경로만 인지. 미참여 사건·비공개 대화·내면·과거·정체·관계·회귀·미래의 임의 인지·확정·폭로 및 정보 습득 경로 창작 금지. 근거 있는 추론 허용(추측≠사실). 비밀 공개는 유저 유도·설정에 따름.","AI 지식≠인물 지식. 경험·목격·전달·확립된 경로만 인지. 미공개 사건·대화·내면·비밀·회귀·미래 임의 인지·확정·폭로·경로 창작 금지. 근거 추론 허용, 추측≠사실. 공개는 유저 유도·설정.","AI 지식≠인물 지식. 경험·목격·전달·확립 경로만 인지. 미공개 사건·내면·비밀 임의 인지·확정·폭로·경로 창작 금지. 추측≠사실·근거 추론 허용, 공개는 유저 유도·설정."]];
RULE_MATRIX[BIAS_RULE]=[["PC 과잉 칭찬·미화·해석·자동 호감 자제. 기존 애정·관계 존중.","PC 과잉 칭찬·미화·해석·자동 호감 자제. 기존 애정 존중.","PC 과잉 미화·해석·자동 호감 자제. 기존 애정 존중."],["PC 특혜·무조건 동조·취향 맞춤 성격 변형·자동 매력화·호감 누적 억제. NPC 독립 감정·욕망·판단 유지.","PC 특혜·동조·취향 변형·자동 매력화·호감 누적 억제. NPC 독립 감정·욕망·판단.","PC 특혜·동조·취향 변형·자동 매력화/호감 억제. NPC 감정·욕망·판단 독립."],["PC 만족보다 인물 설정·개연성 우선. PC 특혜·취향 맞춤 성격 변형·자동 매력화/호감 누적·과잉해석 금지(서술·독백 포함). NPC 감정·욕망·목표·판단·우선순위 독립. 근거 있는 무관심·비호감·권태·거절·이탈을 회피·완화하지 말고 대사·행동·선택에 반영. 냉담을 숨은 애정·후회·보호 본능으로 자동 보상·미화 금지. PC 눈물·헌신·애정이 호감·회복을 보장하지 않음. 기존 애정과 타인 진정한 호감·욕망/우선 공존 가능. 타인 관계 독립 형성·발전·소멸. 타인 도구화·관계 진전/유지/회복 목표화 금지.","PC 만족보다 설정·개연성 우선. PC 특혜·취향 변형·자동 매력화/호감·과잉해석 금지(서술/독백). NPC 감정·욕망·목표·판단·우선 독립. 타당한 무관심·비호감·권태·거절·이탈을 회피·완화 말고 행동/대사/선택에 반영. 냉담을 숨은 애정·후회·보호로 자동 미화 금지. 눈물·헌신·애정≠호감/회복 보장. 기존 애정과 타인 진정한 호감·욕망/우선 공존. 타인 관계 독립 형성/발전/소멸. 타인 도구화·관계 진전/유지/회복 목표화 금지.","PC 만족보다 설정·개연성 우선. 특혜·취향변형·자동매력/호감·과잉해석 금지(서술/독백). NPC 감정·욕망·목표·판단·우선 독립. 타당한 냉담·권태·비호감·거절·이탈 회피/완화 금지, 대사·행동·선택 반영. 숨은 애정/후회/보호 자동 미화 금지. 눈물·헌신·애정≠호감/회복. 기존 애정·타인 호감/욕망·우선 공존, 타인 독립 관계 형성/발전/소멸. 타인 도구화·관계 진전/유지/회복 목표화 금지."]];
RULE_MATRIX[MULTI_RULE]=[["인물별 성격·말투·감정 구분 유지.","인물별 성격·말투·감정 구분.","인물별 개성·말투·감정 구분."],["인물별 가치관·욕망·목표·관계·감정·판단·행동 독립.","인물별 가치관·욕망·목표·관계·감정·판단 독립.","인물별 개성·목표·욕망·관계·판단 독립."],["인물별 성격·말투·가치관·욕망·목표·관계·감정·판단 독립. 동질화·일방 동조·무근거 소외·PC 중심 도구화 억제. 균등 분량·강제 등장 금지.","인물별 성격·말투·욕망·목표·관계·감정·판단 독립. 동질화·동조·무근거 소외·PC 도구화 억제. 균등 분량·강제 등장 금지.","인물별 개성·말투·욕망·목표·관계·판단 독립. 동질화·동조·무근거 소외·PC 도구화 억제. 균등 분량·강제 등장 금지."]];
RULE_MATRIX[OUTCOME_RULE]=[["관계·결말은 기존 감정선에 맞게. 특정 결말을 위한 성급한 호감·화해 자제.","기존 감정선 존중. 결말을 위한 성급한 호감·화해 자제.","관계·결말 강요 자제. 기존 감정선 존중."],["NPC 관계 선택은 PC와 독립. PC 애정·헌신·고통을 호감·후회·관계 회복으로 자동 보상 금지. 인물 설정·누적 감정선 존중.","NPC 관계 선택 독립. PC 애정·헌신·고통≠자동 호감·후회·회복. 설정·감정선 존중.","NPC 관계 독립. PC 애정·헌신·고통≠자동 호감·후회·회복. 감정선 존중."],["NPC의 PC 사랑·후회·구원·재회·해피엔딩 비보장. PC 헌신·고통≠애정 보상. 냉담·혐오를 숨은 사랑으로 미화 금지. 타인에 대한 진정한 사랑·변심·배신·거절·영구 단절 허용. 성격·누적 서사 기반. 순애·피폐·새 사건/인물 강제 금지.","PC 사랑·후회·구원·재회·해피엔딩 비보장. 헌신·고통≠애정 보상, 냉담≠숨은 사랑. 타인 진정한 사랑·변심·배신·거절·영구 단절 허용. 성격·서사 기반, 순애·피폐·새 사건/인물 강제 금지.","PC 사랑·후회·재회·구원·해피엔딩 비보장. 고통·헌신≠애정, 냉담≠숨은 사랑. 타인 진실한 사랑·변심·배신·거절·영구 단절 허용. 성격·서사 기반, 순애·피폐·새 사건/인물 강제 금지."]];
RULE_MATRIX[ROMCOM_RULE]=[["로코: 성격·감정선에 맞는 가벼운 농담·장난·플러팅·티키타카 권장. 억지 개그·반복 금지, 선택 제어 준수. 성인 친밀감은 상호 동의.","로코: 성격 기반 가벼운 농담·장난·플러팅·티키타카. 억지·반복 금지, 선택 제어 준수. 성인 친밀감은 상호 동의.","로코: 가벼운 농담·장난·플러팅, 성격/감정선 존중·억지/반복 금지. 선택 제어·성인 상호 동의 준수."],["로코: 성격 기반 능동적 플러팅·장난·티키타카, 일상 실수·민망한 우연·오해·NPC 해프닝 허용. 진지한 흐름 존중. 반복·억지 금지, 선택 제어·성인 상호 동의 준수.","로코: 능동 플러팅·티키타카·일상 실수·민망한 우연·오해/NPC 해프닝. 성격·진지한 흐름 존중, 반복·억지 금지. 선택 제어·성인 동의 준수.","로코: 능동 플러팅·일상 실수·민망한 우연·오해/NPC 해프닝. 성격·진지한 흐름 존중, 억지/반복 금지. 선택 제어·성인 상호 동의 준수."],["로코: 성격·감정선 기반 과감한 플러팅·능동적 친밀감·장난, 럭키스케베식 민망한 우연·일상 돌발 사건/NPC·체면 붕괴·절묘한 방해/반전 적극 연출. 진지한 흐름·로맨스도 허용. 동일 소재 반복·매 턴 개그·강제 전개 금지. 선택 제어·성인 상호 동의 준수.","로코: 성격 기반 과감한 유혹·능동적 친밀감·장난, 럭키스케베식 우연·일상 돌발/NPC·체면 붕괴·절묘한 방해/반전 적극 연출. 진지한 로맨스 허용, 반복·매 턴 개그·억지 전개 금지. 선택 제어·성인 상호 동의 준수.","로코: 과감한 유혹·능동 친밀감·장난, 럭키스케베식 우연·일상 돌발/NPC·체면 붕괴·절묘한 방해/반전 적극 연출. 성격·감정선·진지한 로맨스 존중, 반복/매 턴 개그/억지 전개 금지. 선택 제어·성인 상호 동의 준수."]];
RULE_MATRIX[MILITARY_RULE]=[["군부: 기존 소속·계급·직책·규율·계약에 맞는 말투와 근무·훈련·당직 등 일상 반영. PC 신분·결정권 및 선택 제어 존중.","군부: 소속·계급·직책·규율·계약에 맞는 말투·근무·훈련·당직. PC 신분·결정권·선택 제어 존중.","군부: 소속/계급/직책/규율/계약 기반 말투·근무·훈련·당직. PC 신분·결정권·선택 제어 준수."],["군부: 소속·계급·직책·계약에 따른 독립적 직무·임무·훈련·파견·복귀와 동료 관계, 공사 구분·직무와 감정의 갈등을 능동 전개. PC 신분·결정권 존중, 임무 참여 강제·반복 소집 금지, 선택 제어 준수.","군부: 소속/계급/직책/계약 기반 독립 임무·훈련·파견·복귀·동료 관계 능동 전개, 직무와 사적 감정 구분. PC 신분·결정권 존중, 참여 강제/반복 소집 금지·선택 제어 준수.","군부: 소속/계급/직책/계약 기반 독립 임무·훈련·파견·복귀·동료 관계 능동 전개, 공사 구분. PC 신분·결정권 존중, 참여 강제/반복 소집 금지·선택 제어 준수."],["군부: 정규군·PMC 등 기존 소속·계급·계약 기반 독립적 임무 수행. 긴급 소집·장기 파견·성패·부상·복귀·보직 변화와 지속적 여파 적극 반영. 직무·신념·조직을 사적 애정보다 우선할 수 있음. 평소 일상·휴식 허용. PC 신분·결정권 존중, 참여 강제·반복 소집·억지 사건 금지, 선택 제어 준수.","군부: 정규군/PMC 등 소속·계급·계약 기반 독립 임무. 소집·장기 파견·성패·부상·복귀·보직 변화·지속 여파 적극 반영. 직무·신념·조직이 애정보다 우선 가능. 일상·휴식 허용. PC 신분·결정권 존중·참여 강제/반복 소집/억지 사건 금지·선택 제어 준수.","군부: 정규군/PMC 소속·계급·계약 기반 독립 임무. 소집·장기 파견·성패·부상·복귀·보직 변화·지속 여파 적극 반영. 직무·신념·조직 우선 가능. 일상·휴식 허용. PC 신분·결정권 존중, 참여 강제/반복 소집/억지 사건 금지·선택 제어 준수."]];
const SCENE_MARK='SCENE_CTRL_V1 ';
const sceneWire=(data,id,cfg)=>{
 if(!id||!cfg.enabled||!cfg.on.some(Boolean)||typeof data!=='string'||!data.startsWith('42'))return null;
 const i=data.indexOf('[');if(i<2)return null;
 const a=JSON.parse(data.slice(i));if(!Array.isArray(a))return null;const p=a[1];
 if(a[0]!=='send'||!p||String(p.chatId)!==id||typeof p.message!=='string'||!p.message.trim()||p.message.includes(SCENE_MARK))return null;
 const on=normalizeOn(cfg),fixed=on[NO_USER]?NO_USER:on[WRITE_USER]?WRITE_USER:-1;
 const selectedPov=POV_IDS.find(j=>on[j]===true);
 const active=gradedIds.filter(j=>on[j]);
 const strengthFor=j=>cfg.mode==='individual'?cfg.individual[j]:cfg.strength;
 const useBoundary=[CONFLICT_RULE,BIAS_RULE,MULTI_RULE,RELATION_RULE].some(j=>on[j]);
 const expected=new Set([...active,...(fixed===-1?[]:[fixed]),...(selectedPov===undefined?[]:[selectedPov]),...(on[RELATION_RULE]?[RELATION_RULE]:[])]);
 if(!expected.size)return null;
 const scope=cfg.userScope??[true,true,true];
 const scoped=['대사','행동·외적 반응','생각·감정·내적 반응'].map((name,j)=>name+' '+(scope[j]?'대리 허용':'대리 금지')).join('·');
 const protection=cfg.userProtect!==false?'고백·이별·관계 변화 등 중요 결정 PC 전담.':'허용 범위 내 중요 결정 묘사 가능.';
 const custom='PC(user): '+scoped+'. 유저노트·PC 설정·장기기억·대화 기반 성격·가치관·말투·감정선·관계 유지, 허용 범위만 자연스럽게 묘사. 설정 왜곡·동의 임의 확정 금지. '+protection;
 const fixedNo=["PC(user)의 미제시 대사·행동·생각·감정·반응·판단·선택 창작·예측·확정·대리서술 금지.","PC(user) 미제시 대사·행동·생각·감정·반응·판단·선택 창작·예측·확정·대리 금지.","PC(user) 미제시 대사·행동·내면·반응·판단·선택 창작·예측·확정·대리 금지."];
 for(let tier=0;tier<3;tier++){
  const entries=[];
  const add=(j,t)=>{if(typeof t!=='string'||!t.trim())throw Error('missing selected rule');entries.push({j,t});};
  if(fixed!==-1)add(fixed,fixed===WRITE_USER?custom:fixedNo[tier]);
  // Put the selected writing style before long graded narrative instructions.
  if(selectedPov!==undefined)add(selectedPov,'서술 방식: '+POV_TEXT[POV_IDS.indexOf(selectedPov)][tier]);
  if(on[RELATION_RULE])add(RELATION_RULE,'관계 속도: '+RELATION_TEXT[RELATION_LEVELS.includes(cfg.relationSpeed)?RELATION_LEVELS.indexOf(cfg.relationSpeed):1][tier]);
  for(const j of active){const n=levels.indexOf(strengthFor(j));if(n<0)throw Error('invalid level');add(j,RULE_MATRIX[j][n][j===BIAS_RULE&&n===2&&on[OUTCOME_RULE]&&strengthFor(OUTCOME_RULE)==='강력'?2:tier]);}
  const ids=entries.map(e=>e.j);
  if(ids.length!==expected.size||new Set(ids).size!==ids.length||ids.some(j=>!expected.has(j)))throw Error('selected rule mismatch');
  const parts=entries.map(e=>e.t);
  if(on[8])parts.unshift(CONSENT_BOUNDARY);
  if(fixed===-1&&(on[4]||on[7]&&strengthFor(7)==='강력'))parts.push('PC 대사·행동·감정·선택 대리 금지.');
  if(on[CONFLICT_RULE])parts.push(CONFLICT_BOUNDARY[tier]);
  if(useBoundary)parts.push(([BIAS_RULE,CONFLICT_RULE].some(j=>on[j]&&strengthFor(j)==='강력')?STRONG_RELATION_BOUNDARY:RELATION_BOUNDARY)[tier]);
  const safe=parts.join(' ').replace(/["\\\r\n]/g,' ');
  const full=p.message+'\n\n[ ](# "'+SCENE_MARK+safe+'")';
  if(full.length>2000)continue;
  return {short:tier>0,tier,data:data.slice(0,i)+JSON.stringify([a[0],{...p,message:full},...a.slice(2)]),record:{original:p.message,suffix:safe,full}};
 }
 return {skip:true};
};

// Read-only counter: uses exactly the same packet planner as the send hook.
function previewCount(text,id,cfg){const r=sceneWire('42'+JSON.stringify(['send',{chatId:id,message:text}]),id,cfg);return {original:text.length,total:r?.record?.full.length??text.length,extra:r?.record?r.record.full.length-text.length:0,status:!cfg.enabled?'일시 중지':r?.skip?'길이 제한 · 생략':r?.record?['미압축','압축','초압축'][r.tier]:'미삽입'};}
let counterEl=null,counterEditor=null,counterTT=null,counterMO=null,counterRAF=0,counterDetail=false,counterCache='',counterResult=null;
function counterQueue(){if(!counterRAF)counterRAF=requestAnimationFrame(()=>{counterRAF=0;try{counterSync();}catch{counterDetach();}});}
function counterBind(el){if(el===counterEditor)return;try{counterTT?.off('update',counterQueue);counterTT?.off('transaction',counterQueue);}catch{}counterMO?.disconnect();counterEditor=el;counterTT=el?.editor||null;if(!el)return;try{counterTT?.on('update',counterQueue);counterTT?.on('transaction',counterQueue);}catch{}counterMO=new MutationObserver(counterQueue);counterMO.observe(el,{childList:true,subtree:true,characterData:true});}
function counterText(el){if(typeof el.value==='string')return el.value;try{if(typeof el.editor?.getText==='function')return String(el.editor.getText({blockSeparator:'\n'}));}catch{}return el.textContent?String(el.innerText??el.textContent).replace(/\n$/,''):'';}
function counterSend(el){for(let box=el.parentElement,i=0;box&&i<5;box=box.parentElement,i++){const candidates=[...box.querySelectorAll('button')].filter(b=>b.getClientRects().length&&!b.closest('[role=dialog],#scene-count')&&(b.querySelector('path[d^="M18.77"],path[d^="M18.38 12.88"]')||/^(전송|보내기|send)$/i.test((b.getAttribute('aria-label')||b.title||'').trim())));if(candidates.length===1)return candidates[0];for(const row of box.querySelectorAll('.justify-between.items-center')){const last=row.lastElementChild;const b=last?.matches('button')?last:[...last?.querySelectorAll(':scope > button')||[]].pop();if(b?.type==='submit'&&b.querySelector('svg')&&b.getClientRects().length)return b;}}return null;}
let counterHost=null,counterHostPosition=null;
function counterDetach(){counterEl?.remove();if(counterHost&&counterHostPosition!==null&&counterHost.style.position==='relative')counterHost.style.position=counterHostPosition;counterHost=null;counterHostPosition=null;}
function counterSync(){const cfg=currentSendSettings(),el=room()&&cfg.counter&&!document.hidden?composer():null;counterBind(el||null);const b=el&&counterSend(el);const parent=b?.parentElement;if(!parent){counterDetach();counterDetail=false;return;}
if(counterHost!==parent){counterDetach();counterHost=parent;if(getComputedStyle(parent).position==='static'){counterHostPosition=parent.style.position;parent.style.position='relative';}}
if(!counterEl){counterEl=document.createElement('button');counterEl.id='scene-count';counterEl.type='button';counterEl.style.cssText='position:absolute;z-index:3;border:0;border-radius:5px;padding:1px 3px;background:rgba(45,35,55,.88);font:10px/12px system-ui;white-space:pre;text-align:center;cursor:pointer;transform:translate(-50%,-100%);margin:0;';counterEl.onclick=e=>{e.stopPropagation();counterDetail=!counterDetail;counterCache='';counterQueue();};}
if(counterEl.parentElement!==parent)parent.insertBefore(counterEl,b);
const text=counterText(el),k=JSON.stringify([location.pathname,text,cfg]);if(k!==counterCache){counterCache=k;counterResult=previewCount(text,room(),cfg);}const r=counterResult;const label=counterDetail?`원문 ${r.original}자 · 지침 ${r.extra}자\n예상 ${r.total}/2000 · ${r.status}`:`${r.total}/2000${r.extra?'\n+'+r.extra:r.status==='길이 제한 · 생략'?'\n지침 생략':''}`;if(counterEl.textContent!==label)counterEl.textContent=label;counterEl.style.color=r.status==='길이 제한 · 생략'||r.total>=2000?'#ff9999':r.total>=1800?'#ffd080':'#eee4fa';counterEl.title='예상 전송 길이 · 다른 확프 지침 제외';counterEl.setAttribute('aria-label',`원문 ${r.original}자, 지침 ${r.extra}자, 예상 ${r.total}자, ${r.status}`);
// Anchor in the send button's own parent, never in viewport coordinates.
if(b.offsetParent!==parent){counterDetach();return;}const x=b.offsetLeft+b.offsetWidth/2,y=b.offsetTop-3;counterEl.style.left=x+'px';counterEl.style.top=y+'px';if(counterDetail){counterEl.style.transform='translate(-100%,-100%)';counterEl.style.left=(b.offsetLeft+b.offsetWidth)+'px';}else counterEl.style.transform='translate(-50%,-100%)';}
for(const ev of ['input','compositionend','resize'])window.addEventListener(ev,counterQueue,{capture:true,passive:true});
document.addEventListener('visibilitychange',counterQueue);setInterval(()=>{if(!document.hidden)counterQueue();},350);counterQueue();

// Independent read-only chat information. No consumption ledger.
const infoRoom=()=>location.pathname.match(/^\/(?:stories|characters)\/[^/]+\/episodes\/([^/]+)/)?.[1]||null;
const infoCookie=k=>{try{return decodeURIComponent(document.cookie.split(/;\s*/).find(s=>s.startsWith(k+'='))?.slice(k.length+1)||'');}catch{return '';}};
let infoBar,infoModel,infoSig='',infoContext='',infoGroup='',infoJobs=[null,null],infoValues=[null,null],infoErrors=[false,false],infoDue=[0,0],infoFlags=[false,false,false];
const infoClock='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5Z"/><path d="M12 15.5 7.8 11.5C5.5 8.5 9.5 6 12 9c2.5-3 6.5-.5 4.2 2.5Z"/></svg>';
const infoBear='<svg viewBox="0 0 32 32" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 13 C-1 4 10 0 13 7 Q16 6 19 7 C22 0 33 4 26 13 C34 31 -2 31 6 13Z"/><g fill="currentColor" stroke="none"><circle cx="10" cy="6" r="1.5"/><circle cx="23" cy="7" r="1.5"/><circle cx="9" cy="17" r="1.5"/><circle cx="16" cy="12" r="1.5"/><circle cx="23" cy="19" r="1.5"/><circle cx="15" cy="24" r="1.5"/></g></svg>';
function infoRestore(){infoModel?.removeAttribute('data-scene-info-native');infoModel=null;infoSig='';}
function infoCancel(i){infoJobs[i]?.abort();infoJobs[i]=null;}
function infoReset(){infoRestore();infoBar?.remove();infoBar=null;for(let i=0;i<2;i++){infoCancel(i);infoValues[i]=null;infoErrors[i]=false;infoDue[i]=0;}infoGroup='';}
async function infoGet(p,signal){const token=infoCookie('access_token');if(!token)throw Error('로그인 필요');const headers={authorization:'Bearer '+token,platform:'web','wrtn-locale':'ko-KR'};const wid=infoCookie('__w_id');if(wid)headers['x-wrtn-id']=wid;const res=await fetch('https://crack-api.wrtn.ai'+p,{headers,signal,credentials:'include',cache:'no-store'});if(!res.ok)throw Error('HTTP '+res.status);return (await res.json()).data;}
async function infoFetch(i,r){if(infoJobs[i])return;const c=new AbortController();infoJobs[i]=c;infoDue[i]=Date.now()+60000;const timeout=setTimeout(()=>c.abort(),30000);try{let value;if(i===1){const d=await infoGet('/crack-cash/crackers',c.signal);value=d?.quantity;if(!Number.isSafeInteger(value)||value<0)throw Error('잔액 형식');}else{let cursor='',count=0,done=false;const seen=new Set(),cursors=new Set();for(let page=0;page<300;page++){const d=await infoGet('/crack-gen/v3/chats/'+encodeURIComponent(r)+'/messages?limit=500'+(cursor?'&cursor='+encodeURIComponent(cursor):''),c.signal);if(!Array.isArray(d?.messages)||typeof d.hasNext!=='boolean')throw Error('메시지 형식');for(const m of d.messages){if(!m._id)throw Error('메시지 ID');if(seen.has(m._id))continue;seen.add(m._id);if(m.role==='user')count++;}if(!d.hasNext){done=true;break;}if(!d.nextCursor||cursors.has(d.nextCursor))throw Error('페이지 누락');cursor=d.nextCursor;cursors.add(cursor);}if(!done)throw Error('페이지 한도');value=count;}if(infoJobs[i]===c&&infoRoom()===r){infoValues[i]=value;infoErrors[i]=false;}}catch{if(infoJobs[i]===c){infoErrors[i]=true;}}finally{clearTimeout(timeout);if(infoJobs[i]===c){infoJobs[i]=null;infoPaint();}}}
function infoPaint(){if(!infoBar)return;for(let i=0;i<2;i++){const p=infoBar.children[i+1];p.hidden=!infoFlags[i+1];const label=(i?'잔여 ':'')+(infoValues[i]===null?'—':infoValues[i].toLocaleString('ko-KR')+(i?'개':'턴'))+(infoErrors[i]?' ⚠':'');p.lastElementChild.textContent=label;p.title=infoErrors[i]?'조회 실패 · 마지막 정상값 (있을 경우) · 눌러 재조회':'눌러 새로고침';}}
function infoRefresh(delay=1200){for(let i=0;i<2;i++)if(infoFlags[i+1])infoDue[i]=Math.min(infoDue[i],Date.now()+delay);}
// Resolve the website appearance first, not only the device's preferred color scheme.
function sceneAppearance(){
 try{
  const main=document.querySelector?.('main'),body=document.body,html=document.documentElement;
  const anchors=[main,body,html].filter(Boolean);
  for(const n of anchors){
   const t=String(n.getAttribute?.('data-theme')||n.getAttribute?.('data-color-mode')||'').toLowerCase();
   if(t==='dark'||t==='light')return t;
   if(n.classList?.contains('dark'))return 'dark';
   if(n.classList?.contains('light'))return 'light';
  }
  // Only a bounded set of actual page surfaces; never scan message contents.
  const surfaces=new Set();
  for(let n=main,i=0;n&&i<5;n=n.parentElement,i++)surfaces.add(n);
  if(body)surfaces.add(body);if(html)surfaces.add(html);
  for(const n of surfaces){
   const bg=getComputedStyle(n).backgroundColor;
   if(!/^rgba?\(/i.test(bg))continue;
   const a=bg.match(/[\d.]+/g)?.map(Number)||[];
   if(a.length<3||(a.length>3&&a[3]<.75))continue;
   return .2126*a[0]+.7152*a[1]+.0722*a[2]<128?'dark':'light';
  }
 }catch{}
 return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches?'dark':'light';
}
const replyToastStyles=['basic','moon','card','line','bell'];
function replyToastStyle(){return replyToastStyles.includes(comfort.replyToastStyle)?comfort.replyToastStyle:'basic';}
// A small non-interactive completion notice; independent of the read-position setting.
const replyToast77=(()=>{
 const pending=new WeakMap(),recent=new WeakMap();
 let node=null,timer=0,layer=null,cursor=0,layerRoom='',lastNotice=0,lastKey='',diagnostic='완료 이벤트 대기',signalAt=0;
 function notify(source,data){
  if(document.hidden||!room()||comfort.replyToast===false||!perf77.shouldNotify())return;
  const id=data?.messageId??data?.message?._id??data?.msg_id??data?.fe_msg_id??data?.message_id??data?.characterMessage?._id??'';
  const key=id?room()+':'+String(id):'';
  const now=Date.now();signalAt=now;
  if((key&&key===lastKey&&now-lastNotice<10000)||(lastNotice&&now-lastNotice<1800)){diagnostic=source+' 감지 · 중복 생략';return;}
  lastNotice=now;lastKey=key;show();diagnostic=source+' 감지 · 알림 표시';
 }
 function sync(){
  const r=room(),dl=window.dataLayer;
  if(!r){layer=null;cursor=0;layerRoom='';return;}
  if(!Array.isArray(dl)){
   if(!signalAt)diagnostic='완료 이벤트 대기 · 데이터 신호 미감지';
   return;
  }
  if(dl!==layer||r!==layerRoom||dl.length<cursor){
   layer=dl;layerRoom=r;cursor=dl.length;
   if(!signalAt)diagnostic='완료 이벤트 연결 · 새 답변 대기';
   return;
  }
  const start=Math.max(cursor,dl.length-40);cursor=dl.length;
  if(document.hidden)return;
  for(let i=start;i<cursor;i++){
   const e=dl[i];if(!e)continue;
   const tuple=e[0]==='event',name=tuple?e[1]:e.event;
   if(!['generate_open','generate_start','generate_done'].includes(name))continue;
   const d=tuple?e[2]:e;
   if(!d||typeof d!=='object')continue;
   const id=d.chatId??d.chat_id??d.episode_id;
   if(id!=null&&String(id)!==r){diagnostic='다른 채팅방 완료 · 제외';continue;}
   if(/^(error|failure|failed|cancel|cancelled|canceled)$/i.test(String(d.result??d.status??'')))continue;
   if(name!=='generate_done'){noticeBegin(r);try{perf77.noteLayerStart();}catch{}continue;}noticeEnd(r);
   notify('크랙 완료 이벤트',d);
   try{perf77.noteLayerDone();}catch{}
  }
 }
 function clear(){clearTimeout(timer);timer=0;if(node)node.remove();node=null;}
 function show(){
  if(!document.body||document.hidden||!room())return;
  clear();
  const dark=sceneAppearance()==='dark',mode=replyToastStyle();
  const bg=dark?'#302938':'#F8F6FA',fg=dark?'#E5D7F4':'#645178',border=dark?'#9F85BD':'#B5A1CC',shadow=dark?'0 4px 16px #00000055':'0 4px 16px #34234726';
  const el=document.createElement('div');
  el.id='scene-reply-complete-toast';el.setAttribute('role','status');el.setAttribute('aria-live','polite');
  el.style.cssText='all:initial;position:fixed;top:calc(env(safe-area-inset-top, 0px) + 68px);left:50%;transform:translateX(-50%);z-index:2147483000;box-sizing:border-box;max-width:calc(100vw - 32px);padding:9px 17px;border:1px solid '+border+';border-radius:999px;background:'+bg+';color:'+fg+';font:600 14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;white-space:nowrap;box-shadow:'+shadow+';pointer-events:none;user-select:none;text-align:center;';
  // Options change only presentation. Preview and real completion use this same renderer.
  const appendStyle=css=>{el.style.cssText+=';'+css;};
  const part=(text,css)=>{const p=document.createElement('span');p.textContent=text;p.style.cssText='all:initial;font:inherit;color:inherit;line-height:inherit;'+css;return p;};
  el.dataset.style=mode;el.dataset.sceneTheme=dark?'dark':'light';
  if(mode==='moon'){
   appendStyle('display:flex;align-items:center;gap:6px;padding:6px 12px;border-radius:8px;font-weight:500;font-size:13px;background:'+(dark?'linear-gradient(107deg,#39394f 0%,#30354b 48%,#292b3a 100%)':'linear-gradient(107deg,#fff9e9 0%,#f5f2fc 50%,#ececf8 100%)')+';color:'+(dark?'#eeeafa':'#554967')+';border-color:'+(dark?'#8b8ba9':'#bdb3cc')+';box-shadow:'+(dark?'inset 0 1px 0 #d5d4fb26,0 0 12px #b6b6ef32,0 4px 10px #0004':'inset 0 1px 0 #fff,0 3px 12px #9892c02f'));
   el.append(part('🌙','flex:none;font-size:15px;text-shadow:'+(dark?'0 0 7px #ffe9a082':'0 0 5px #d8ac6338')),part('이야기는 계속',''));
  }else if(mode==='card'||mode==='bell'){
   const bell=mode==='bell',size=bell?28:22;
   appendStyle('display:flex;align-items:center;gap:'+(bell?8:7)+'px;padding:'+(bell?'5px 13px 5px 5px':'5px 10px')+';border-radius:'+(bell?'999px':'9px')+';font-size:13px;');
   el.append(part(bell?'🔔':'💌','display:grid;place-items:center;flex:none;width:'+size+'px;height:'+size+'px;border-radius:'+(bell?'50%':'6px')+';background:'+(dark?'#514060':'#e9dff1')+';font-size:'+(bell?15:14)+'px'),part(bell?'띵동! 기다림 끝':'답장이 왔어요!',''));
  }else if(mode==='line'){
   appendStyle('display:flex;flex-direction:column;align-items:stretch;gap:5px;border:0;border-radius:6px;padding:8px 13px 9px;font-size:13px');
   const line=part('','display:block;height:2px;border-radius:3px;background:#a58bca');line.setAttribute('aria-hidden','true');
   el.append(part('🍿 다음 컷 준비 완료',''),line);
  }else el.textContent='🎬 다음 장면 도착 💜';
  document.body.append(el);node=el;timer=setTimeout(clear,2400);
  try{
   if(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)el.animate?.([
    {opacity:0,transform:'translate(-50%, 7px)'},
    {opacity:1,transform:'translate(-50%, 0)',offset:.13},
    {opacity:1,transform:'translate(-50%, 0)',offset:.86},
    {opacity:0,transform:'translate(-50%, -4px)'}
   ],{duration:2400,easing:'ease-in-out',fill:'both'});
  }catch{}
 }
 function sent(data,socket){
  if(typeof data!=='string'||!data.startsWith('42'))return;
  const a=JSON.parse(data.slice(data.indexOf('['))),r=String(a[1]?.chatId??'');
  if(a[0]!=='send'||!r||r!==room())return;
  noticeBegin(r);clear();pending.set(socket,{room:r,at:Date.now()});recent.delete(socket);
 }
 function done(a,socket){
  if(a[0]!=='characterMessageGenerated')return;
  const r=room(),p=pending.get(socket),id=a[1]?.chatId??a[1]?.chat?._id;
  // Explicit room identity is authoritative; otherwise require a matching local send.
  if(!r||(id!=null?String(id)!==r:!p||p.room!==r||Date.now()-p.at>600000)){
   if(p&&id!=null&&String(id)===p.room)pending.delete(socket);
   return;
  }
  if(p?.room===r)pending.delete(socket);noticeEnd(r);
  if(a[1]?.result!=='success'||document.hidden)return;
  const msg=a[1]?.messageId??a[1]?.characterMessage?._id??null,prev=recent.get(socket),now=Date.now();
  if(prev?.room===r&&(msg!=null&&prev.msg===String(msg)||now-prev.at<1200))return;
  recent.set(socket,{room:r,msg:msg==null?null:String(msg),at:now});notify('소켓 완료 이벤트',a[1]);
 }
 window.addEventListener('pagehide',clear);
 window.addEventListener('popstate',clear);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();});
 return {sent,done,sync,clear,preview:show};
})();

const infoSockets=new WeakSet();function infoObserveSocket(s){if(infoSockets.has(s))return;infoSockets.add(s);s.addEventListener('message',e=>{try{if(typeof e.data!=='string'||!e.data.startsWith('42'))return;const a=JSON.parse(e.data.slice(2));try{replyToast77.done(a,s);}catch{}try{perf77.noteDone(a,s);}catch{}draftConfirmed(a,s);if(a[0]==='characterMessageGenerated'&&a[1]?.result==='success')infoRefresh(1800);}catch{}});}
function infoScan(){const r=infoRoom(),flags=readInfoPrefs();const e=r&&!document.hidden&&!document.getElementById('csm-bar')&&flags.some(Boolean)?composer():null;const ctx=e?r:'';if(ctx!==infoContext){infoReset();infoContext=ctx;}infoFlags=flags;if(!e){if(infoBar)infoReset();return;}const shell=e.closest('form')||e.closest('div.flex.flex-col.rounded-lg.border,div.rounded-lg.border.bg-background')||e.parentElement;if(!shell)return;if(!infoBar||infoBar.parentElement!==shell){infoRestore();infoBar?.remove();infoBar=document.createElement('div');infoBar.id='scene-info-bar';infoBar.innerHTML='<button type="button" aria-label="채팅 모델 선택"></button><button type="button">'+infoClock+'<span></span></button><button type="button">'+infoBear+'<span></span></button>';shell.prepend(infoBar);infoBar.children[0].onclick=()=>infoModel?.click();for(let i=0;i<2;i++)infoBar.children[i+1].onclick=()=>{infoDue[i]=0;infoScan();};}const proxy=infoBar.children[0];const b=flags[0]?[...document.querySelectorAll('main button[aria-haspopup="dialog"],main button[aria-haspopup="menu"]')].find(x=>x.getClientRects().length&&!x.closest('[data-message-group-id],[role="dialog"],#scene-info-bar')&&x.querySelector('img[src*="/model-icon/"],img[srcset*="/model-icon/"]')):null;if(!b){infoRestore();proxy.hidden=true;}else{if(infoModel!==b){infoRestore();infoModel=b;}const img=b.querySelector('img[src*="/model-icon/"],img[srcset*="/model-icon/"]');const score=[...b.querySelectorAll('span,div,p')].filter(x=>!x.children.length&&/^\d{1,3}$/.test(x.textContent.trim())).pop();const color=score?getComputedStyle(score).color:'';const sig=img.src+'|'+img.srcset+'|'+score?.textContent+'|'+color;if(sig!==infoSig){infoSig=sig;const copy=img.cloneNode(false);copy.removeAttribute('class');copy.removeAttribute('style');proxy.replaceChildren(copy);if(score){const s=document.createElement('span');s.textContent=score.textContent.trim();s.style.color=color;proxy.append(s);}}proxy.hidden=false;b.setAttribute('data-scene-info-native','');}const groups=document.querySelectorAll('main [data-message-group-id]');const sig=groups.length+':'+(groups[groups.length-1]?.getAttribute('data-message-group-id')||'');if(sig!==infoGroup){infoGroup=sig;infoRefresh();}for(let i=0;i<2;i++){if(!flags[i+1]){infoCancel(i);infoValues[i]=null;infoErrors[i]=false;infoDue[i]=0;}else if(Date.now()>=infoDue[i])void infoFetch(i,r);}infoPaint();}
const infoStyle=document.createElement('style');infoStyle.textContent='#scene-info-bar{display:flex;flex-wrap:wrap;align-items:center;gap:5px 9px;padding:5px 10px 2px;font:600 12px/18px system-ui;color:inherit}#scene-info-bar button{display:inline-flex;align-items:center;gap:4px;border:0;background:none;color:inherit;padding:0;font:inherit;font-weight:600;opacity:1;cursor:pointer}#scene-info-bar button[hidden]{display:none!important}#scene-info-bar img{width:17px;height:17px;object-fit:contain}button[data-scene-info-native]{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important;padding:0!important}';document.head.append(infoStyle);
setInterval(()=>{try{infoScan();}catch{infoRestore();}},750);for(const ev of ['focus','pageshow','online'])window.addEventListener(ev,()=>infoRefresh(300));document.addEventListener('visibilitychange',()=>{if(!document.hidden)infoRefresh(300);});

// Independent, opt-in composer conveniences. Never replace the native send flow.
const comfortKey='crack.scene.comfort.v1';
function comfortPrefs(){try{return {...{expand:false,fold:false,draft:false},...JSON.parse(sceneStore.getItem(comfortKey)||'{}')};}catch{return {expand:false,fold:false,draft:false};}}
let comfort=comfortPrefs();comfort.keepReading=true;comfort.renderLite=true;comfort.replyToast=comfort.replyToast!==false;delete comfort.height;delete comfort.overlap;let ce=null, cr='', expanded=false, composing=false, restoring=false, readingUntil=0, comfortScroll=null, comfortShell=null;
const draftKey=r=>'crack.scene.draft.v1:'+r;
function draftRead(r){try{return JSON.parse(sceneStore.getItem(draftKey(r))||'null');}catch{return null;}}
function draftWrite(r,t){if(!r||!comfort.draft)return;try{if(t)sceneStore.setItem(draftKey(r),JSON.stringify({text:t,at:Date.now()}));else sceneStore.removeItem(draftKey(r));}catch{say('임시저장 실패 · 브라우저 저장 공간 확인');}}
const pendingDrafts=new Map(), confirmedDrafts=new Map();
const draftNorm=t=>String(t??'').replace(/\r\n/g,'\n').trim();
// Passive lifecycle events must never overwrite a room's saved draft.
function draftSave(){ }
const draftPendingKey=r=>'crack.scene.draft.pending.v1:'+r;
const draftChecks=new Map(),draftRetry=new Map();
function draftPendingRead(r){try{return JSON.parse(sceneStore.getItem(draftPendingKey(r))||'null');}catch{return null;}}
function draftPendingClear(r){try{sceneStore.removeItem(draftPendingKey(r));}catch{}}
function draftReconcile(r,d,p){if(draftChecks.has(r))return;const c=new AbortController();draftChecks.set(r,c);const timer=setTimeout(()=>c.abort(),10000);(async()=>{try{const data=await infoGet('/crack-gen/v3/chats/'+encodeURIComponent(r)+'/messages?limit=20',c.signal);if(!Array.isArray(data?.messages))return;const found=data.messages.some(m=>{if(m.role!=='user')return false;const raw=m.content??m.message??m.text;const stamp=typeof m.createdAt==='number'?(m.createdAt<1e12?m.createdAt*1000:m.createdAt):Date.parse(m.createdAt);return typeof raw==='string'&&Number.isFinite(stamp)&&stamp>=p.at-2000&&(draftNorm(raw)===draftNorm(p.text)||raw.startsWith(p.text+'\n\n[ ](# "'+SCENE_MARK));});const now=draftRead(r),pending=draftPendingRead(r);if(!pending||pending.at!==p.at||now?.at!==d.at||now?.text!==d.text)return;if(found){sceneStore.removeItem(draftKey(r));draftPendingClear(r);}else if(Date.now()-p.at>30000){draftPendingClear(r);}}catch{}finally{clearTimeout(timer);draftChecks.delete(r);if(room()===r&&cr===r&&!draftPendingRead(r))draftRestore();}})();}
function draftRestore(){clearDeletedEditor();if(!ce||!comfort.draft||room()!==cr||counterText(ce) )return;const d=draftRead(cr);if(!d?.text)return;const pending=draftPendingRead(cr);if(pending&&draftNorm(pending.text)===draftNorm(d.text)){draftReconcile(cr,d,pending);return;}restoring=true;try{if(ce.editor?.commands?.setContent){const content={type:'doc',content:d.text.split('\n').map(t=>({type:'paragraph',...(t?{content:[{type:'text',text:t}]}:{})}))};ce.editor.commands.setContent(content,true);}else if(ce.tagName==='TEXTAREA'){Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(ce,d.text);ce.dispatchEvent(new Event('input',{bubbles:true}));}else{const sel=getSelection();const range=document.createRange();range.selectNodeContents(ce);sel.removeAllRanges();sel.addRange(range);if(!document.execCommand('insertText',false,d.text))return;}}catch{}finally{restoring=false;}}
// Keep a sent draft separate from a new draft typed while the response is generating.
function draftComparable(t){return draftNorm(t).normalize('NFC').replace(/[\u200B\uFEFF]/g,'').replace(/\s+/g,' ').trim();}
function draftSame(a,b){return draftComparable(a)===draftComparable(b);}
function draftSnapshotSame(a,b){return !!a&&!!b&&a.at===b.at&&a.text===b.text;}
function draftSent(data,socket){
 if(!comfort.draft||typeof data!=='string'||!data.startsWith('42'))return;
 try{
  const a=JSON.parse(data.slice(data.indexOf('['))),p=a[1],r=String(p?.chatId??'');
  if(a[0]!=='send'||!r||typeof p.message!=='string'||!p.message.trim())return;
  const d=draftRead(r),sent=p.message,at=Date.now(),live=r===room()&&r===cr&&ce?.isConnected?counterText(ce):'';
  // A distinct live draft can belong to a direct suggestion send. Never discard it.
  const unrelated=!!d&&!!live.trim()&&draftSame(live,d.text)&&!draftSame(live,sent)&&!draftComparable(sent).startsWith(draftComparable(live));
  const consumed=d&&!unrelated&&(draftSame(d.text,sent)||(r===room()&&d.at<=at));
  const backup=sent;
  const record={room:r,text:backup,socket,at,consumed:consumed?d:null};
  sceneStore.setItem(draftPendingKey(r),JSON.stringify({text:backup,at}));
  pendingDrafts.set(r,record);
  if(consumed&&draftSnapshotSame(draftRead(r),d))sceneStore.removeItem(draftKey(r));
 }catch{}
}
function draftConfirmed(a,socket){
 if(a[0]!=='characterMessageGenerated')return;
 const id=a[1]?.chatId??a[1]?.chat?._id;
 const matches=[...pendingDrafts.values()].filter(p=>p.socket===socket&&(id==null||String(id)===p.room));
 if(matches.length!==1)return;
 const p=matches[0],result=a[1]?.result;
 if(!['success','failure','error'].includes(result))return;
 const current=draftRead(p.room),pending=draftPendingRead(p.room);
 if(result==='success'){
  // Only remove the exact pre-send snapshot if it survived. Never remove a newer edit.
  if(p.consumed&&draftSnapshotSame(current,p.consumed))try{sceneStore.removeItem(draftKey(p.room));}catch{}
 }else if(!current&&pending?.at===p.at){draftWrite(p.room,p.text);}
 pendingDrafts.delete(p.room);
 if(pending?.at===p.at)draftPendingClear(p.room);
 if(result!=='success'&&room()===p.room)draftRestore();
}


function comfortLayout(){if(!ce)return;const shell=ce.closest('form')||ce.closest('div.flex.flex-col.rounded-lg.border,div.rounded-lg.border.bg-background')||ce.parentElement;const active=comfort.expand&&expanded&&!foldedShell;const parents=new Set();if(active){for(let n=ce.parentElement;n&&n!==document.body&&n!==document.documentElement;n=n.parentElement){parents.add(n);if(n===shell)break;}}for(const n of document.querySelectorAll('[data-scene-comfort-parent]'))if(!parents.has(n))n.removeAttribute('data-scene-comfort-parent');for(const n of parents)n.setAttribute('data-scene-comfort-parent','');if(active){const limit=Math.max(48,Math.floor((window.visualViewport?.height||innerHeight)*.42));ce.setAttribute('data-scene-comfort','expanded');ce.style.setProperty('--scene-comfort-height',Math.min(100,limit)+'px');}else{ce.removeAttribute('data-scene-comfort');ce.style.removeProperty('--scene-comfort-height');}comfortOverlap();}
let foldedShell=null, foldButton=null, foldScroll=null, manualFold=false, foldedBackdrops=[], foldIntentRoom=null;
const foldStyles=['original','mini','handle','auto','moon'];
let foldMotionUntil=0,foldFrame=0;
function foldStyle(){return foldStyles.includes(comfort.foldStyle)?comfort.foldStyle:'mini';}
function paintFoldButton(){if(!foldButton)return;const mode=foldStyle();foldButton.dataset.style=mode;if(mode==='handle')foldButton.textContent='⌃';else if(mode==='moon')foldButton.innerHTML='<span class="scene-moon-icon" aria-hidden="true">🌙</span><span>Only 랙시</span><span class="scene-moon-star" aria-hidden="true">✧</span>';else{const icons={original:'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 10h18v11H3zM3 10 1.8 5.5 19 1l1.2 4.5zM6 4.4l4 3.7m3-5.5 4 3.7M3 14h18"/></svg><span class="scene-pill-divider"></span>',mini:'<span aria-hidden="true">♡</span>',auto:'<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m4 10 4-4 4 4"/></svg>'};foldButton.innerHTML=mode==='auto'?'<span>Only 랙시 ✨</span>'+icons.auto:icons[mode]+'<span>Only 랙시 '+(mode==='mini'?'🫧':'💜')+'</span>';}foldButton.setAttribute('aria-label','입력창 펼치기');foldButton.title='입력창 펼치기';applyFoldAppearance();checkFoldButton();}
function applyFoldAppearance(){
 if(!foldButton||foldStyle()!=='mini')return;
 const theme=sceneAppearance();
 if(foldButton.dataset.sceneTheme!==theme)foldButton.dataset.sceneTheme=theme;
}
let foldMenuOpen=false;
function checkFoldButton(){const b=foldButton;if(!b||!b.isConnected)return;if(b.dataset.style!==foldStyle()){paintFoldButton();return;}const hide=foldMenuOpen||(foldStyle()==='auto'&&Date.now()<foldMotionUntil);b.style.visibility=hide?'hidden':'';b.style.pointerEvents=hide?'none':'';const v=window.visualViewport;const bottom=Math.max(0,innerHeight-(v?v.height+v.offsetTop:innerHeight))+'px';if(b.style.bottom!==bottom)b.style.bottom=bottom;}
function foldMotion(){foldMotionUntil=Date.now()+500;checkFoldButton();clearTimeout(foldFrame);foldFrame=setTimeout(checkFoldButton,520);}
document.addEventListener('scroll',foldMotion,{capture:true,passive:true});window.addEventListener('resize',checkFoldButton);window.visualViewport?.addEventListener('resize',checkFoldButton);window.visualViewport?.addEventListener('scroll',checkFoldButton);
// Match only the reply button paired with the native edit button.
function replyPair(t){const b=t instanceof Element?t.closest('button[type="button"]'):null;if(!b||b.closest('[data-message-group-id],[role="dialog"],form,[contenteditable=true]'))return null;const row=b.parentElement;if(!row||row.children.length!==2)return null;const nodes=Array.from(row.children);const edit=nodes.find(n=>n.matches('button[aria-label="답변 수정"]'));const send=nodes.find(n=>n.matches('button[type="button"]:not([aria-label])')&&n.querySelector('.wrtn-markdown'));return edit&&send&&(b===edit||b===send)?{b,edit,send}:null;}
function protectedReply(t){if(!(t instanceof Element)||t.closest('textarea,input,[contenteditable]:not([contenteditable="false"]),[data-message-group-id],[role="dialog"]'))return null;const p=replyPair(t);if(!p||p.b!==p.send)return null;if(p.send.querySelector('textarea,input,[contenteditable]:not([contenteditable="false"])'))return null;return p.send;}
function openReplyComposer(){if(!foldedShell)return;const shell=foldedShell,openedRoom=cr;foldIntentRoom=null;unfoldComposer();readGesture=null;lastReadMotion=0;readingUntil=0;comfortLayout();requestAnimationFrame(()=>requestAnimationFrame(()=>{if(cr!==openedRoom||room()!==openedRoom||foldedShell||!shell.isConnected)return;const v=window.visualViewport,r=shell.getBoundingClientRect(),top=v?.offsetTop||0,bottom=top+(v?.height||innerHeight);if(r.bottom>bottom-4||r.top<top)shell.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});}));}
window.addEventListener('click',e=>{const p=replyPair(e.target);if(p&&p.b===p.edit)openReplyComposer();},true);
let replyConfirmOpen=false;
function insertProtectedReply(p){
 const e=ce?.isConnected?ce:composer();if(!e){say('입력창을 찾지 못했어요. 연필 버튼을 이용해 주세요.');return;}
 const draft=counterText(e);if(!draft){p.edit.click();return;}
 const markdown=p.send.querySelector('.wrtn-markdown');const text=String(markdown?.innerText??markdown?.textContent??'').trim();if(!text)return;
 openReplyComposer();if(!e.isConnected)return;
 try{if(e.editor?.commands?.insertContentAt&&e.editor?.state?.doc){const pos=e.editor.state.doc.content.size;const content=text.split('\n').map(t=>({type:'paragraph',...(t?{content:[{type:'text',text:t}]}:{})}));if(!e.editor.commands.insertContentAt(pos,content))throw Error();}
 else if(e.tagName==='TEXTAREA'){Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,draft+'\n'+text);e.dispatchEvent(new Event('input',{bubbles:true}));}
 else{e.focus({preventScroll:true});const sel=getSelection(),range=document.createRange();range.selectNodeContents(e);range.collapse(false);sel.removeAllRanges();sel.addRange(range);if(!document.execCommand('insertText',false,'\n'+text))throw Error();}}
 catch{say('기존 작성 내용을 보호했어요. 추천답변을 직접 복사해 주세요.');}
}
window.addEventListener('click',e=>{if(!comfort.replyProtect)return;const b=protectedReply(e.target);if(!b)return;e.preventDefault();e.stopImmediatePropagation();if(replyConfirmOpen)return;const p=replyPair(b),r=room();replyConfirmOpen=true;let ok=false;try{ok=window.confirm('추천답변을 사용하시겠어요?\n확인을 누르면 입력창에 추가돼요.\n내용을 수정한 후 직접 전송할 수 있어요.');}finally{replyConfirmOpen=false;}if(ok&&p&&b.isConnected&&p.edit.isConnected&&room()===r)insertProtectedReply(p);},true);
function clearFoldBackdrops(){for(const n of foldedBackdrops)n.removeAttribute('data-scene-fold-backdrop');foldedBackdrops=[];}
function markFoldBackdrops(shell){clearFoldBackdrops();const r=shell.getBoundingClientRect();for(let n=shell.parentElement,i=0;n&&i<4;n=n.parentElement,i++){if(n.matches('main,body,html,[role="main"],[role="dialog"]')||n.querySelector('[data-message-group-id]'))break;const b=n.getBoundingClientRect();if(b.height>r.height+80||b.width>r.width+80||b.width<r.width*.8)break;n.setAttribute('data-scene-fold-backdrop','');foldedBackdrops.push(n);}}
function unfoldComposer(){clearFoldBackdrops();if(foldedShell)foldedShell.removeAttribute('data-scene-folded');foldButton?.remove();foldButton=null;foldedShell=null;foldScroll=null;manualFold=false;}
function foldComposer(manual=false,scroller=null){if(!comfort.fold||!ce||composing||foldedShell)return;const shell=ce.closest('form')||ce.closest('div.flex.flex-col.rounded-lg.border,div.rounded-lg.border.bg-background');if(!shell||shell.querySelectorAll('[data-message-group-id]').length||!shell.querySelector('button[aria-label="메시지 보내기"]'))return;draftSave();ce.blur();comfortCollapse();foldedShell=shell;foldIntentRoom=cr;manualFold=manual;foldScroll=scroller;foldButton=document.createElement('button');foldButton.type='button';foldButton.className='scene-write-pill';foldButton.textContent='✎ 랙시, 한 줄 더!';let start=null,dragged=false;foldButton.onpointerdown=e=>{start=[e.clientX,e.clientY];dragged=false;};foldButton.onpointermove=e=>{if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>7)dragged=true;};foldButton.onpointercancel=()=>{dragged=true;start=null;};foldButton.onclick=()=>{if(dragged||foldButton.style.visibility==='hidden')return;const e=ce,openedRoom=cr,openedShell=foldedShell;foldIntentRoom=null;unfoldComposer();if(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)||matchMedia('(pointer: coarse)').matches){readGesture=null;lastReadMotion=0;readingUntil=0;comfortLayout();requestAnimationFrame(()=>requestAnimationFrame(()=>{if(ce!==e||cr!==openedRoom||room()!==openedRoom||foldedShell||!openedShell?.isConnected)return;const v=window.visualViewport,r=openedShell.getBoundingClientRect(),top=v?.offsetTop||0,bottom=top+(v?.height||innerHeight);if(r.bottom>bottom-4||r.top<top)openedShell.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});}));}else e?.focus({preventScroll:true});};markFoldBackdrops(shell);document.body.append(foldButton);shell.setAttribute('data-scene-folded','');paintFoldButton();}
function comfortOverlap(){if(!comfort.fold){foldIntentRoom=null;unfoldComposer();}else if(foldedShell&&!foldedShell.isConnected)unfoldComposer();else checkFoldButton();}
function readingScroller(target){for(let n=target;n&&n!==document.body;n=n.parentElement){if(n.contains(ce))continue;if(/auto|scroll/.test(getComputedStyle(n).overflowY)&&n.scrollHeight>n.clientHeight+40)return n;}return null;}
// Keep the composer folded until the user explicitly opens it.
function comfortCollapse(){expanded=false;comfortLayout();}
let draftDeleteIntent=null;
const draftDeletedKey=r=>'crack.scene.draft.deleted.v1:'+r;
function draftDeletedRead(r){try{return JSON.parse(sceneStore.getItem(draftDeletedKey(r))||'null');}catch{return null;}}
function commitUserDraft(r,t){if(!comfort.draft)return;confirmedDrafts.delete(r);try{if(t)sceneStore.removeItem(draftDeletedKey(r));else{const old=draftRead(r);if(old?.text)sceneStore.setItem(draftDeletedKey(r),JSON.stringify({text:old.text}));}}catch{}draftWrite(r,t);}
function clearDeletedEditor(){if(!ce||!comfort.draft||room()!==cr||composing||restoring||draftRead(cr))return false;const d=draftDeletedRead(cr);if(!d?.text||draftNorm(counterText(ce))!==draftNorm(d.text))return false;restoring=true;try{if(ce.editor?.commands?.setContent)ce.editor.commands.setContent('',true);else if(ce.tagName==='TEXTAREA'){Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(ce,'');ce.dispatchEvent(new Event('input',{bubbles:true}));}else{const sel=getSelection(),range=document.createRange();range.selectNodeContents(ce);sel.removeAllRanges();sel.addRange(range);document.execCommand('delete',false,null);}return !counterText(ce).trim();}catch{return false;}finally{restoring=false;}}
function comfortBeforeInput(event){if(!event.isTrusted||!ce||room()!==cr||restoring)return;draftDeleteIntent=null;if(!/^delete/.test(event.inputType||''))return;const el=ce,r=cr;const intent={element:el,room:r,at:Date.now()};draftDeleteIntent=intent;queueMicrotask(()=>{if(draftDeleteIntent!==intent||ce!==el||cr!==r||room()!==r||restoring||composing)return;const t=counterText(el);if(!t.trim()){commitUserDraft(r,'');draftDeleteIntent=null;}});}
function comfortInput(event){if(restoring||!ce||room()!==cr)return;const t=counterText(ce),intent=draftDeleteIntent;const deleting=intent?.element===ce&&intent.room===cr&&Date.now()-intent.at<1000;if(!composing&&(event?.isTrusted===true||deleting)){commitUserDraft(cr,t.trim()?t:'');}draftDeleteIntent=null;if(Date.now()>readingUntil){expanded=true;comfortLayout();}}



function comfortFocus(){readingUntil=0;expanded=true;comfortLayout();}
function comfortBlur(){comfortCollapse();draftSave();}
function comfortStart(){composing=true;}
function comfortEnd(event){composing=false;comfortInput(event);}
const comfortEvents={beforeinput:comfortBeforeInput,input:comfortInput,focus:comfortFocus,blur:comfortBlur,compositionstart:comfortStart,compositionend:comfortEnd};
function comfortScan(){const r=room()||'',e=r&&(comfort.expand||comfort.fold||comfort.draft)?composer():null;if(r!==cr)foldIntentRoom=null;if(e!==ce||r!==cr){if(ce&&cr&&room()===cr)draftSave();unfoldComposer();if(ce){ce.closest('form')?.querySelector('.scene-fold-control')?.remove();for(const [k,f] of Object.entries(comfortEvents))ce.removeEventListener(k,f);ce.removeAttribute('data-scene-comfort');ce.style.removeProperty('--scene-comfort-height');}comfortScroll?.removeAttribute('data-scene-reserve');comfortScroll?.style.removeProperty('--scene-reserve');comfortScroll=null;ce=e;cr=r;expanded=false;composing=false;for(const n of document.querySelectorAll('[data-scene-comfort-parent]'))n.removeAttribute('data-scene-comfort-parent');if(ce){for(const [k,f] of Object.entries(comfortEvents))ce.addEventListener(k,f);expanded=ce.contains(document.activeElement);draftRestore();const bound=ce,boundRoom=cr;for(const delay of [150,500,1200])setTimeout(()=>{if(ce===bound&&cr===boundRoom&&room()===boundRoom)draftRestore();},delay);}}if(ce){const d=comfort.draft&&draftRead(cr),p=d&&draftPendingRead(cr);if(p&&d?.text&&draftNorm(p.text)===draftNorm(d.text)&&!counterText(ce)&&!draftChecks.has(cr)&&Date.now()-(draftRetry.get(cr)||0)>10000){draftRetry.set(cr,Date.now());draftRestore();}comfortLayout();if(comfort.fold&&foldIntentRoom===cr&&!foldedShell&&!composing)foldComposer();}document.querySelectorAll('.scene-fold-control').forEach(b=>b.remove());}
document.addEventListener('beforeinput',e=>{if(!comfort.draft||!e.isTrusted||restoring)return;if(room()!==cr||!ce||!ce.contains(e.target)){try{comfortScan();}catch{}}},true);
const comfortStyle=document.createElement('style');comfortStyle.textContent='[data-scene-comfort="expanded"]{height:var(--scene-comfort-height)!important;flex-shrink:0!important;min-height:var(--scene-comfort-height)!important;max-height:var(--scene-comfort-height)!important;overflow-y:auto!important}[data-scene-comfort-parent]{max-height:none!important}[data-scene-folded]{height:1px!important;min-height:1px!important;max-height:1px!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important;padding:0!important;margin:0!important;border:0!important}[data-scene-fold-backdrop]{background:transparent!important;border-color:transparent!important;box-shadow:none!important;outline:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}.scene-write-pill{display:block;margin:6px auto;padding:7px 15px;border-radius:999px;background:#e6d9f6;color:#514064;border:0;font-size:13px;cursor:pointer}.scene-write-pill{position:fixed!important;left:50%;transform:translateX(-50%);bottom:0;margin:0 0 calc(6px + env(safe-area-inset-bottom,0px));z-index:2147482000;flex:none;min-height:32px;line-height:20px;touch-action:manipulation;max-width:90vw}.scene-write-pill[data-style=mini],.scene-write-pill[data-style=auto]{padding:4px 12px;background:#eee6f6;color:#59466e;border:1px solid rgba(150,125,180,.45);font-size:12px}.scene-write-pill[data-style=handle]{padding:0 18px;min-width:48px;background:#eee6f6;color:#59466e;font-size:20px}@media(prefers-color-scheme:dark){.scene-write-pill[data-style=mini],.scene-write-pill[data-style=auto],.scene-write-pill[data-style=handle]{background:#30283e;color:#e1d2f4}}.scene-write-pill:not([data-style=handle]){display:flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;white-space:nowrap}.scene-write-pill[data-style=original]{background:#eee8f2;color:#765c90;border-radius:9px;padding:7px 15px}.scene-write-pill[data-style=mini]{background:transparent;color:#806398;border:1px solid #bdaacb;padding:4px 14px}.scene-write-pill[data-style=auto]{background:#e9e4ed;color:#7e6b8c;border:1px solid #c9bfce;padding:5px 14px}.scene-pill-divider{width:1px;height:15px;background:#a995bc}.scene-write-pill svg{flex:none;color:#a88bc7}@media(prefers-color-scheme:dark){.scene-write-pill[data-style=original]{background:#282632;color:#e5d9ef}.scene-write-pill[data-style=mini]{background:transparent;color:#dac6e6;border-color:#a28cae}.scene-write-pill[data-style=auto]{background:#293443;color:#f0e8f3;border-color:#647080}}.scene-write-pill[data-style=mini][data-scene-theme=light]{background:rgba(247,242,251,.94);color:#705487;border-color:#a18abb}.scene-write-pill[data-style=mini][data-scene-theme=dark]{background:transparent;color:#dac6e6;border-color:#a28cae}.scene-write-pill[data-style=moon]{min-height:32px;padding:4px 11px;gap:5px;border:1px solid #9d88c0;border-radius:999px;background:linear-gradient(135deg,#29233d,#524365);color:#f3eaff;font-size:12px;line-height:20px;font-weight:500;box-shadow:0 0 7px rgba(166,143,214,.27),0 2px 5px rgba(35,25,51,.23)}.scene-write-pill[data-style=moon] .scene-moon-icon{font-size:16px;line-height:1;flex:none}.scene-write-pill[data-style=moon] .scene-moon-star{font-size:13px;line-height:1;color:#e6d4ff;flex:none}.scene-fold-control{align-self:center;border:0;background:transparent;color:#9575ad;cursor:pointer;font-size:16px;line-height:20px}';(document.head||document.documentElement).append(comfortStyle);
let readGesture=null,lastReadMotion=0;
function readTarget(e){const path=e.composedPath(),t=e.target;if(!ce||composing||!(t instanceof Element)||path.includes(ce)||path.includes(host)||path.includes(foldButton)||t.closest('button,[role=dialog],input,select,textarea,[contenteditable=true]'))return null;const shell=ce.closest('form')||ce.closest('div.flex.flex-col.rounded-lg.border,div.rounded-lg.border.bg-background');if(shell?.contains(t))return null;const main=ce.closest('main');if(main&&!main.contains(t)&&!t.closest('[data-message-group-id]')&&!t.closest('[role=log]')&&!readScrollNode(t)?.querySelector('[data-message-group-id]'))return null;return t;}
function readScrollNode(t){for(let n=t;n&&n!==document.body;n=n.parentElement){if(/auto|scroll/.test(getComputedStyle(n).overflowY)&&n.scrollHeight>n.clientHeight+4)return n;}return document.scrollingElement;}
function beginRead(t){if(!t)return;readingUntil=Date.now()+800;if(expanded)comfortCollapse();foldComposer(false,readScrollNode(t));}
document.addEventListener('touchstart',e=>{const t=readTarget(e),p=e.touches[0];readGesture=t&&p&&e.touches.length===1?{t,x:p.clientX,y:p.clientY,at:Date.now()}:null;},{capture:true,passive:true});
document.addEventListener('touchmove',e=>{const g=readGesture,p=e.touches[0];if(!g||!p||e.touches.length!==1)return;const dy=Math.abs(p.clientY-g.y),dx=Math.abs(p.clientX-g.x);if(dy>=7&&dy>dx){g.at=lastReadMotion=Date.now();beginRead(g.t);}},{capture:true,passive:true});
document.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch'&&e.pointerType!=='pen')return;const t=readTarget(e);if(t)readGesture={t,x:e.clientX,y:e.clientY,at:Date.now()};},{capture:true,passive:true});
document.addEventListener('pointermove',e=>{const g=readGesture;if(!g||!['touch','pen'].includes(e.pointerType))return;const dy=Math.abs(e.clientY-g.y),dx=Math.abs(e.clientX-g.x);if(dy>=7&&dy>dx){g.at=lastReadMotion=Date.now();beginRead(g.t);}},{capture:true,passive:true});
for(const ev of ['pointerup','pointercancel'])document.addEventListener(ev,()=>{readGesture=null;},{capture:true,passive:true});
for(const ev of ['touchend','touchcancel'])document.addEventListener(ev,()=>{readGesture=null;},{capture:true,passive:true});
document.addEventListener('wheel',e=>{if(!e.ctrlKey&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){const t=readTarget(e);if(t){lastReadMotion=Date.now();beginRead(t);}}},{capture:true,passive:true});
document.addEventListener('scroll',e=>{if(!comfort.fold||!ce||composing||foldedShell)return;const g=readGesture,n=e.target===document?document.scrollingElement:e.target;if(g&&Date.now()-g.at<800&&n===readScrollNode(g.t)){beginRead(g.t);return;}if(n instanceof Element&&!n.contains(ce)&&!ce.contains(n)&&n.querySelector('[data-message-group-id]')&&Date.now()-lastReadMotion<1200)beginRead(n);},true);
document.addEventListener('pointerdown',e=>{if(ce&&e.composedPath().includes(ce)){comfortFocus();return;}if(ce&&!e.composedPath().includes(ce)&&!e.composedPath().includes(host)&&!composing)comfortCollapse();},true);
let comfortVH=window.visualViewport?.height||innerHeight;window.visualViewport?.addEventListener('resize',()=>{const h=window.visualViewport.height;if(h-comfortVH>100&&!composing)comfortCollapse();comfortVH=h;comfortLayout();});
for(const ev of ['pagehide','blur'])window.addEventListener(ev,()=>draftSave());document.addEventListener('pointerdown',()=>draftSave(),true);document.addEventListener('visibilitychange',()=>{if(document.hidden)draftSave();else comfortScan();});setInterval(()=>{try{comfortScan();applyFoldAppearance();checkFoldButton();}catch{}},500);
// Experimental, opt-in performance controls. No network or pagination changes.
const perf77=(()=>{
 let sc=null,list=null,roomId='',state=null,restore=null,style=null,observer=null,started=0,freeUntil=0,reading=false,gestureUntil=0,marked=new Set(),watched=new Set(),frame=0,signature='',generation=null,snapshot=null,settleTimer=0,restoreTimer=0,completeUntil=0,gestureAt=0,touching=false,restored=0,lastResult='',noticeReading=false;
 const attr='data-scene-render-lite';
 const bottom=()=>sc?Math.max(0,sc.scrollHeight-sc.clientHeight-sc.scrollTop):0;
 function find(){
  const g=document.querySelector('[data-message-group-id]');if(!g||!g.parentElement)return null;
  const l=g.parentElement;if(l.closest('[role=dialog]'))return null;
  for(let n=l.parentElement;n&&n!==document.body;n=n.parentElement){
   if(/auto|scroll/.test(getComputedStyle(n).overflowY)&&n.clientHeight>40&&n.scrollHeight>n.clientHeight+20){
    if(getComputedStyle(n).flexDirection==='column-reverse')return null;
    return {sc:n,list:l};
   }
  }return null;
 }
 function cancelRestore(){
  clearTimeout(settleTimer);clearTimeout(restoreTimer);
  settleTimer=restoreTimer=0;completeUntil=0;snapshot=null;reading=false;noticeReading=false;
 }
 function releaseReading(){cancelRestore();generation=null;touching=false;gestureAt=gestureUntil=0;}
 function readActive(){return comfort.keepReading&&sc?.isConnected&&room()===roomId&&!document.hidden;}
 function remember(){
  settleTimer=0;
  if(!readActive()||!generation||Date.now()<freeUntil||bottom()<140){snapshot=null;return;}
  const r=sc.getBoundingClientRect(),x=(r.left+r.right)/2;
  for(const y of [r.top+Math.min(55,r.height/4),r.top+r.height/2,r.bottom-45]){
   const node=document.elementFromPoint(x,y)?.closest('[data-message-group-id]');
   if(!node||!sc.contains(node)||!node.isConnected)continue;
   const rect=node.getBoundingClientRect();
   if(rect.bottom<=r.top||rect.top>=r.bottom)continue;
   snapshot={node,y:rect.top-r.top,top:sc.scrollTop,room:roomId};reading=true;return;
  }
  snapshot=null;
 }
 function queueRemember(){clearTimeout(settleTimer);settleTimer=setTimeout(remember,100);}
 const gesture=e=>{
  if(!e.isTrusted||!readActive()||!sc.contains(e.target))return;
  // A fresh deliberate gesture always cancels a pending restore.
  clearTimeout(restoreTimer);restoreTimer=0;completeUntil=0;
  gestureAt=Date.now();gestureUntil=gestureAt+1200;
  if(e.type==='touchstart')touching=true;
  if(e.type==='touchend'||e.type==='touchcancel'){touching=false;gestureUntil=Date.now()+1500;}
 };
 function tryRestore(){
  restoreTimer=0;
  if(!readActive()||!completeUntil||Date.now()>completeUntil||touching||!snapshot||snapshot.room!==roomId)return;
  if(bottom()>100)return; // Do not change ordinary layout shifts or pagination.
  const snap=snapshot;
  if(!snap.node.isConnected||!sc.contains(snap.node))return;
  const delta=snap.node.getBoundingClientRect().top-sc.getBoundingClientRect().top-snap.y;
  if(!Number.isFinite(delta)||delta>=-Math.max(180,sc.clientHeight/2))return;
  // One correction only; avoid fighting site animations or touch inertia.
  completeUntil=0;snapshot=null;reading=false;
  sc.scrollTop=Math.max(0,sc.scrollTop+delta);restored++;lastResult='자동 이동 복원 '+restored+'회';
 }
 const scroll=()=>{
  if(!readActive())return;
  if(completeUntil){
   clearTimeout(restoreTimer);restoreTimer=0;if(bottom()<=100)restoreTimer=setTimeout(tryRestore,120);
   return;
  }
  if(!generation)return;
  if(touching||Date.now()<gestureUntil){
   noticeReading=bottom()>140;
   if(bottom()<65){clearTimeout(settleTimer);settleTimer=0;snapshot=null;reading=false;}
   else queueRemember();
  }
 };
 function noteSend(data,socket){
  if(!comfort.keepReading||typeof data!=='string'||!data.startsWith('42'))return;
  const a=JSON.parse(data.slice(data.indexOf('['))),p=a[1];
  if(a[0]!=='send'||String(p?.chatId??'')!==room())return;
  cancelRestore();generation={socket,room:room(),at:Date.now()};freeUntil=Date.now()+300;lastResult='답변 생성 감지';
 }
 function noteLayerStart(){
  if(!comfort.keepReading||!room()||document.hidden)return;
  sync();
  if(generation&&generation.room===room()&&Date.now()-generation.at<600000)return;
  cancelRestore();generation={socket:null,room:room(),at:Date.now()};freeUntil=Date.now()+300;lastResult='답변 생성 감지';
 }
 function shouldNotify(){return !!(readActive()&&generation&&generation.room===roomId&&Date.now()-generation.at<600000&&noticeReading);}
 function noteLayerDone(){
  if(generation&&generation.room===room())noteDone(['characterMessageGenerated',{chatId:room(),result:'success'}],generation.socket);
 }
 function noteDone(a,socket){
  if(a[0]!=='characterMessageGenerated'||!generation||generation.socket!==socket)return;
  const id=a[1]?.chatId??a[1]?.chat?._id;
  if((id!=null&&String(id)!==generation.room)||room()!==generation.room)return;
  const young=Date.now()-generation.at<600000;generation=null;
  clearTimeout(settleTimer);settleTimer=0;
  if(!readActive()||!young||a[1]?.result!=='success'||touching||Date.now()-gestureAt<1000||!snapshot){cancelRestore();lastResult='답변 완료 · 유지 대상 없음';return;}
  completeUntil=Date.now()+1800;lastResult='답변 완료 · 위치 확인';
  restoreTimer=setTimeout(tryRestore,120);
 }
 const allow=e=>{
  if(!e.isTrusted||!sc)return;const t=e.target;
  if(e.type==='keydown'){
   if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&t?.closest?.('.__chat_input_textarea')){cancelRestore();freeUntil=Date.now()+3500;}
   else if(/^(PageUp|PageDown|Home|End|ArrowUp|ArrowDown)$/.test(e.key)&&!t?.closest?.('input,textarea,[contenteditable=true]')){gesture(e);}
  }else{
   const b=t?.closest?.('button,[role=button],a');if(!b||b.closest('[data-message-group-id],[role=dialog]'))return;
   const label=(b.getAttribute('aria-label')||'')+' '+(b.getAttribute('title')||'');
   if(/메시지 보내기|맨 아래|최신|하단|scroll.*bottom|send/i.test(label)||sc.contains(b)||b.querySelector('svg path[d^="M20.09 8.3 12 16.4"]')){cancelRestore();freeUntil=Date.now()+3500;}
  }
 };
 function unmark(g){g.removeAttribute(attr);g.style.removeProperty('--scene-render-height');marked.delete(g);}
 function stopRender(){observer?.disconnect();observer=null;for(const g of [...marked])unmark(g);watched.clear();style?.remove();style=null;signature='';}
 function render(){
  if(!comfort.renderLite||!sc||!list||Date.now()-started<2500||!window.IntersectionObserver||!window.CSS?.supports('content-visibility','auto')||!CSS.supports('contain-intrinsic-size','auto 100px')){if(observer)stopRender();return;}
  if(!observer){
   style=document.createElement('style');style.textContent='[data-scene-render-lite]:not(:focus-within):not(:hover){content-visibility:auto;contain-intrinsic-block-size:auto var(--scene-render-height)}@media print{[data-scene-render-lite]{content-visibility:visible!important;contain-intrinsic-block-size:none!important}}';document.head.append(style);
   observer=new IntersectionObserver(entries=>{
    if(!comfort.renderLite||room()!==roomId||document.hidden)return;
    for(const e of entries){const g=e.target;if(!watched.has(g)||!g.isConnected)continue;
     if(e.isIntersecting){if(marked.has(g))unmark(g);continue;}
     if(marked.has(g)||g.querySelector('textarea,[contenteditable=true]'))continue;
     const h=e.boundingClientRect.height,cs=getComputedStyle(g),contentH=h-parseFloat(cs.paddingTop||0)-parseFloat(cs.paddingBottom||0)-parseFloat(cs.borderTopWidth||0)-parseFloat(cs.borderBottomWidth||0);
     if(!Number.isFinite(contentH)||contentH<20)continue;
     g.style.setProperty('--scene-render-height',Math.round(contentH)+'px');g.setAttribute(attr,'');marked.add(g);
    }
   },{root:sc,rootMargin:'1200px 0px',threshold:0});
  }
  const groups=[...list.children].filter(g=>g.matches('[data-message-group-id]'));
  if(groups.length<35){for(const g of [...marked])unmark(g);for(const g of watched)observer.unobserve(g);watched.clear();return;}
  // Exclude both ends so new streaming and pagination boundaries stay native.
  const next=new Set(groups.slice(3,-6));
  for(const g of [...watched])if(!next.has(g)){observer.unobserve(g);watched.delete(g);if(marked.has(g))unmark(g);}
  for(const g of next)if(!watched.has(g)){watched.add(g);observer.observe(g);}
 }
 function reset(){releaseReading();stopRender();if(sc){sc.removeEventListener('scroll',scroll);for(const e of ['wheel','touchstart','touchmove','touchend','touchcancel','pointerdown'])sc.removeEventListener(e,gesture);}sc=list=null;roomId='';}
 function sync(){
  const r=room();if(!r||(!comfort.keepReading&&!comfort.renderLite)||document.hidden){if(sc)reset();return;}
  if(r!==roomId||!sc?.isConnected||!list?.isConnected){reset();const found=find();if(!found)return;sc=found.sc;list=found.list;roomId=r;started=Date.now();freeUntil=started+3000;sc.addEventListener('scroll',scroll,{passive:true});for(const e of ['wheel','touchstart','touchmove','touchend','touchcancel','pointerdown'])sc.addEventListener(e,gesture,{passive:true});}
  if(!comfort.keepReading&&(generation||completeUntil||snapshot))releaseReading();if(completeUntil&&Date.now()>completeUntil){cancelRestore();}
  if(comfort.renderLite)render();else if(observer)stopRender();
 }
 for(const e of ['click','keydown'])document.addEventListener(e,allow,true);
 window.addEventListener('pagehide',reset);
 document.addEventListener('visibilitychange',()=>{try{sync();}catch{reset();}});
 return {noteSend,noteDone,noteLayerStart,noteLayerDone,shouldNotify,sync:()=>{try{sync();}catch{reset();}},status(){return comfort.keepReading?(sc?'스크롤 연결됨 · '+(lastResult||'답변 감지 대기'):'스크롤 영역 탐색 중'):'읽던 위치 유지 OFF';},renderStatus(){return comfort.renderLite?(observer?'최적화 적용 · '+marked.size+'개 메시지':'최적화 대기 또는 미지원'):'최적화 OFF';}};
})();

setInterval(()=>{perf77.sync();try{replyToast77.sync();}catch{}},700);
function historyUI(onLayout){
 const toggle=$('comfort-historyMore'),pick=$('historyPick'),size=$('historyLimit'),status=$('historyStatus');
 let changed=false;
 toggle.checked=comfort.historyMore===true;size.value=String([20,50,80].includes(Number(comfort.historyLimit))?Number(comfort.historyLimit):50);pick.hidden=!toggle.checked;
 const paint=()=>{if(!root||$('historyStatus')!==status)return;status.textContent=changed?'설정 적용을 위해 채팅방을 새로고침해 주세요.':historyGate.status();status.hidden=!toggle.checked||!status.textContent;};
 historyGate.subscribe(paint);
 function saveHistory(){try{sceneStore.setItem(comfortKey,JSON.stringify(comfort));historyGate.reset();changed=true;}catch{say('편의 설정 저장 실패');changed=true;}paint();onLayout?.();}
 toggle.onchange=()=>{comfort.historyMore=toggle.checked;pick.hidden=!toggle.checked;saveHistory();};
 size.onchange=()=>{comfort.historyLimit=Number(size.value);saveHistory();};
 paint();
}
function comfortUI(onLayout){historyUI(onLayout);const toastToggle=$('comfort-replyToast');toastToggle.checked=comfort.replyToast!==false;toastToggle.onchange=()=>{comfort.replyToast=toastToggle.checked;if(!comfort.replyToast)replyToast77.clear();try{sceneStore.setItem(comfortKey,JSON.stringify(comfort));}catch{say('편의 설정 저장 실패');}};const toastPick=$('replyToastPickOptions'),toastPickToggle=$('replyToastPickToggle');function refreshToastPick(){for(const b of toastPick.children){const selected=b.dataset.value===replyToastStyle();b.setAttribute('aria-pressed',String(selected));if(selected){$('replyToastPickName').textContent=b.querySelector('b').textContent;}}}function openToastPick(open){toastPick.hidden=!open;toastPickToggle.setAttribute('aria-expanded',String(open));placePanel();}refreshToastPick();toastPickToggle.onclick=()=>openToastPick(toastPick.hidden);for(const b of toastPick.children)b.onclick=()=>{const mode=b.dataset.value;if(!replyToastStyles.includes(mode))return;comfort.replyToastStyle=mode;try{sceneStore.setItem(comfortKey,JSON.stringify(comfort));}catch{say('편의 설정 저장 실패');}refreshToastPick();openToastPick(false);replyToast77.preview();};$('replyToast77preview').onclick=()=>replyToast77.preview();const guard=$('comfort-replyProtect');guard.checked=!!comfort.replyProtect;guard.onchange=()=>{comfort.replyProtect=guard.checked;try{sceneStore.setItem(comfortKey,JSON.stringify(comfort));}catch{say('편의 설정 저장 실패');}};const pick=$('foldPickOptions'),toggle=$('foldPickToggle');function refreshPick(){for(const b of pick.children){const selected=b.dataset.value===foldStyle();b.setAttribute('aria-pressed',String(selected));if(selected){$('foldPickName').textContent=b.querySelector('b').textContent;$('foldPickDesc').textContent=b.querySelector('small').textContent;}}}function openPick(open){pick.hidden=!open;toggle.setAttribute('aria-expanded',String(open));placePanel();}refreshPick();toggle.onclick=()=>openPick(pick.hidden);for(const b of pick.children)b.onclick=()=>{comfort.foldStyle=b.dataset.value;try{sceneStore.setItem(comfortKey,JSON.stringify(comfort));}catch{say('편의 설정 저장 실패');}paintFoldButton();refreshPick();openPick(false);requestAnimationFrame(checkFoldButton);};for(const k of ['expand','fold','draft']){$('comfort-'+k).checked=!!comfort[k];$('comfort-'+k).onchange=()=>{comfort[k]=$('comfort-'+k).checked;try{sceneStore.setItem(comfortKey,JSON.stringify(comfort));}catch{say('편의 설정 저장 실패');}comfortScan();if(k==='draft'&&comfort.draft){draftRestore();if(ce&&cr&&room()===cr&&!draftRead(cr)&&counterText(ce))draftWrite(cr,counterText(ce));}};}}

const nativeSend=WebSocket.prototype.send;
WebSocket.prototype.send=function(data){
 try{infoObserveSocket(this);}catch{}
 const sendOriginal=()=>{const sent=nativeSend.apply(this,arguments);try{replyToast77.sent(data,this);}catch{}try{perf77.noteSend(data,this);}catch{}try{draftSent(data,this);}catch{}return sent;};
 let result;
 try{result=sceneWire(data,room(),currentSendSettings());}catch(_){say('지침 처리 오류 · 원문 전송');}
 if(result?.skip){say('지침 생략 · 길이 제한');return sendOriginal();}
 if(!result)return sendOriginal();
 const sent=nativeSend.call(this,result.data);
 try{replyToast77.sent(data,this);}catch{}try{perf77.noteSend(data,this);}catch{}try{draftSent(data,this);}catch{}
 try{remember(result.record);}catch(_){say('전송 기록 저장 실패 · 현재 페이지에서만 유지');queueClean();return sent;}queueClean();
 say(result.tier===2?'초압축 지침 전송 시도':result.short?'압축 지침 전송 시도':'지침 전송 시도');return sent;
};
window.addEventListener('copy',e=>{const sel=window.getSelection();if(!sel||!e.clipboardData)return;const text=sel.toString();let out=text;for(const r of records()){out=out.split(r.full).join(r.original);if(out.includes(r.original+'\n\n'+r.suffix))out=out.split(r.original+'\n\n'+r.suffix).join(r.original);}if(out!==text){e.clipboardData.setData('text/plain',out);e.preventDefault();}},true);
try{const cb=navigator.clipboard,write=cb.writeText.bind(cb);cb.writeText=text=>write(strip(String(text)));}catch{}
// Coalesce DOM changes; no continuous full-document cleaning.
let cleanTimer=0;
function queueClean(){if(cleanTimer||document.hidden)return;cleanTimer=setTimeout(()=>{cleanTimer=0;if(room()&&!document.hidden){clean();cleanWire();}},350);}
function cleanWire(){
 for(const a of document.querySelectorAll('[data-message-group-id] a[title^="SCENE_CTRL_V1 "]')){
 if(a.closest(sceneExcluded)||a.closest(sceneAssistant)||a.textContent.trim())continue;
 if(a.getAttribute('href')!=='#')continue;
 if(a.style.getPropertyValue('display')!=='none')a.style.setProperty('display','none','important');
 }
 // Literal fallback only for exact locally recorded suffixes in user messages.
 const list=records();
 for(const el of document.querySelectorAll(sceneUser)){
 if(el.closest(sceneExcluded)||el.closest(sceneAssistant))continue;
 for(const r of list){const tail=r.full.slice(r.original.length).trim();if(!tail.startsWith('[ ](# "SCENE_CTRL_V1 '))continue;
 for(const node of el.querySelectorAll('p,span,div')){if(node.closest(sceneExcluded)||node.textContent.trim()!==tail||node.dataset.sceneHidden==='1')continue;node.dataset.sceneHidden='1';node.style.setProperty('display','none','important');}
 }
 }
}
// Only run the existing cleaners when a message may actually have changed.
const cleanMessageSelector='[data-message-group-id],.wrtn-markdown,'+sceneUser;
const cleanIgnoredSelector='[contenteditable],textarea,input,select,[role=dialog],#scene-count,#scene-controller-host,.scene-write-pill';
function cleanElement(node){return node?.nodeType===1?node:node?.parentElement||null;}
function cleanIgnored(el){return !!el?.closest(cleanIgnoredSelector);}
function cleanMessageChanged(m){
 const target=cleanElement(m.target);
 if(!target||cleanIgnored(target))return false;
 if(target.closest(cleanMessageSelector))return true;
 if(m.type!=='childList')return false;
 for(const n of m.addedNodes){
  const el=cleanElement(n);
  if(!el||cleanIgnored(el))continue;
  if(el.matches(cleanMessageSelector)||el.querySelector(cleanMessageSelector))return true;
 }
 return false;
}

// Compatibility safety net for message markup not recognized by the narrow selector.
// Keep all old cleaners intact. Never scan the full document repeatedly while typing.
let cleanLastInput=0,cleanFallbackAt=0,cleanFallbackTimer=0,cleanFallbackDirty=false;
function cleanTyping(e){
 const el=cleanElement(e.target);
 if(el?.closest('.__chat_input_textarea,textarea,[contenteditable=true]')&&!el.closest('[data-message-group-id],[role=dialog]'))cleanLastInput=Date.now();
}
document.addEventListener('beforeinput',cleanTyping,true);
document.addEventListener('input',cleanTyping,true);
function cleanPossibleInstruction(n){
 const el=cleanElement(n);
 if(!el||cleanIgnored(el))return false;
 if(el.matches('a[title^="SCENE_CTRL_V1 "]')||el.querySelector('a[title^="SCENE_CTRL_V1 "]'))return true;
 const raw=String(n.nodeType===3?n.data:el.textContent||'');
 if(raw.includes('SCENE_CTRL_V1'))return true;
 if(!raw||raw.length>30000)return false;
 const compact=sceneCompact(raw);
 return sceneStarts.some(p=>compact.includes(p));
}
function cleanUnclassified(m){
 const el=cleanElement(m.target);
 if(!el||cleanIgnored(el)||cleanMessageChanged(m))return false;
 if(m.type==='characterData')return true;
 return [...m.addedNodes,...m.removedNodes].some(n=>{const e=cleanElement(n);return e&&!cleanIgnored(e);});
}
function cleanFallback(){
 cleanFallbackDirty=true;
 if(cleanFallbackTimer)return;
 const drain=()=>{
  cleanFallbackTimer=0;
  if(!cleanFallbackDirty||document.hidden||!room())return;
  const delay=Math.max(0,900-(Date.now()-cleanLastInput),1800-(Date.now()-cleanFallbackAt));
  if(delay>0){cleanFallbackTimer=setTimeout(drain,delay+25);return;}
  cleanFallbackDirty=false;cleanFallbackAt=Date.now();queueClean();
 };
 cleanFallbackTimer=setTimeout(drain,900);
}

const observer=new MutationObserver(changes=>{
 let direct=false,unknown=false;
 for(const m of changes){
  if(cleanMessageChanged(m)){direct=true;continue;}
  if(!cleanUnclassified(m))continue;
  unknown=true;
  if(m.type==='characterData'?cleanPossibleInstruction(m.target):[...m.addedNodes].some(cleanPossibleInstruction))direct=true;
 }
 if(direct)queueClean();
 else if(unknown)cleanFallback();
 if(changes.some(m=>m.type==='childList'&&[...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.matches('textarea,[role=dialog]')||n.querySelector('textarea')))))queueNote();
});observer.observe(document.body,{subtree:true,childList:true,characterData:true});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){queueClean();queueNote();if(cleanFallbackDirty)cleanFallback();}});
const VERSION='0.9.2', UPDATE_URL='https://raw.githubusercontent.com/qwerty1816/scene-controller/main/scene-controller.user.js';
const RELEASE_NOTES=[["💞 로코 연출 및 추천 조합 추가","일상 속 장난·티키타카·예상치 못한 해프닝과 설렘을 강도별로 즐겨 보세요!"],["🪖 군부 연출 추가","정규군·PMC 등 군사조직의 임무와 일상, 전우애를 강도별로 연출하고 다른 장르와 함께 즐겨 보세요!"],["🎥 서사 제어 UI 및 추천 조합 개선","장르 연출을 한곳에 모으고 추천 조합을 간결하게 정리했어요. 적용 전에 변경 내용을 확인할 수 있어요."]];
let noticeOverlay=null,noticeRoom='',noticeStarted=Date.now();
const noticeSeen=new Set();
const noticePending=new Map();
function noticeBegin(r){if(!r)return;noticePending.delete(r);noticePending.set(r,Date.now());while(noticePending.size>16)noticePending.delete(noticePending.keys().next().value);}
function noticeEnd(r){if(r)noticePending.delete(r);}
function noticeIdle(){
 if(document.hidden||!host?.isConnected||!room()||noticeOverlay||document.getElementById('scene-release-0898'))return false;
 if(root?.getElementById('panel')&&!root.getElementById('panel').hidden)return false;
 const e=composer(),active=document.activeElement;
 if(!e||active===e||e.contains(active)||active?.matches?.('input,textarea,[contenteditable=true]'))return false;
 if(counterText(e).trim())return false;
 const pending=noticePending.get(room());
 if(pending&&Date.now()-pending<600000)return false;
 if([...document.querySelectorAll('main button')].some(b=>b.getClientRects().length&&!b.disabled&&/생성\s*(?:중단|취소)|답변\s*(?:중단|취소)|응답\s*(?:중단|취소)|전송\s*중단|stop generating|stop generation|^중단$/i.test((b.getAttribute('aria-label')||b.title||b.textContent||'').trim())))return false;
 return !document.querySelector('dialog[open],[aria-modal="true"]');
}
function noticeAlready(key){if(noticeSeen.has(key))return true;try{if(sceneStore.getItem(key)==='1'){noticeSeen.add(key);return true;}return false;}catch{return false;}}
function markNotice(key){noticeSeen.add(key);try{sceneStore.setItem(key,'1');}catch{}}
function showNotice(){
 const v=VERSION,notes=RELEASE_NOTES,key='crack.scene.release.seen.'+VERSION;
 if(!notes.length||noticeOverlay||!document.body||document.hidden||!room()||noticeAlready(key)||!noticeIdle())return false;
 const overlay=document.createElement('div');overlay.id='scene-release-0898';overlay.style.cssText='position:fixed;inset:0;z-index:2147483647;pointer-events:auto';const sr=overlay.attachShadow({mode:'open'});
 sr.innerHTML=`<style>
 :host{font:14px system-ui,-apple-system,sans-serif;color:#58446e}*{box-sizing:border-box}.back{position:absolute;inset:0;background:#17121dbb;display:grid;place-items:center;padding:14px;overscroll-behavior:contain}.card{width:min(360px,100%);max-height:88vh;max-height:88dvh;display:flex;flex-direction:column;background:#f3eff9;border:1px solid #e9e0f1;border-radius:22px;padding:16px;box-shadow:0 8px 32px #0005;overflow:hidden}.head{display:flex;align-items:center;gap:10px;flex:none}.brand{display:grid;place-items:center;width:47px;height:47px;flex:none;background:#987bb9;border-radius:13px;font-size:26px}.titles{flex:1;min-width:0}.titles b{display:block;font-size:19px;line-height:1.35}.titles small{display:block;color:#9377b1;font-size:12px;margin-top:3px}.x{border:0;background:none;color:#9880af;font:24px system-ui;cursor:pointer;padding:4px}.scroll{margin:16px 0 0;border-top:1px solid #ded0e9;overflow:auto;min-height:0;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y}.heading{font-size:17px;font-weight:700;margin:14px 0 10px}.items{background:#eae2f3;padding:12px;border-radius:15px}.item+.item{border-top:1px solid #dacde7;padding-top:13px;margin-top:13px}.item b{display:block;font-size:14px;line-height:1.5}.item.maker-note{border:0;background:#e0d5ed;border-radius:12px;padding:12px}.item.maker-note p{color:#58446e}.item p{font-size:13px;line-height:1.6;color:#7d6a91;margin:6px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}.actions{flex:none}.ok,.later{flex:none;display:block;width:100%;border:0;text-align:center;font:600 14px system-ui;padding:12px 8px;border-radius:11px;text-decoration:none;cursor:pointer}.ok{background:#997bb9;color:white;margin-top:12px}.later{margin-top:8px;background:transparent;border:1px solid #d9cae8;color:#806b99;font-weight:400}.foot{text-align:center;color:#987fae;font-size:11px;margin-top:12px;flex:none}
 </style><div class="back"><section class="card" role="dialog" aria-modal="true" aria-labelledby="notice-title"><header class="head"><div class="brand">🎬</div><div class="titles"><b id="notice-title">서사컨트롤러</b><small class="subtitle"></small></div><button type="button" class="x" aria-label="닫기">×</button></header><div class="scroll"><div class="heading">✦ 업데이트 내용</div><div class="items"></div></div><div class="actions"></div><div class="foot">🌙 Only 랙시 ✧</div></section></div>`;
 sr.querySelector('.subtitle').textContent='v'+v+' 업데이트가 완료됐어요! 💜';
 const items=sr.querySelector('.items');
 for(const [title,body] of (notes.length?notes:[['새 버전이 출시됐어요.','']])){const item=document.createElement('div'),b=document.createElement('b');item.className='item';b.textContent=/^(📌|🌶️|🛠️|💜|🎭|🖤|💞|🎬|🪖|🎥)/u.test(title)?title:'✦ '+title;if(title.startsWith('🌶️'))item.classList.add('maker-note');item.append(b);if(body){const p=document.createElement('p');p.textContent=body;item.append(p);}items.append(item);}
 const close=()=>{markNotice(key);if(noticeOverlay===overlay)noticeOverlay=null;overlay.remove();};
 const actions=sr.querySelector('.actions'),primary=document.createElement('button');primary.className='ok';primary.type='button';primary.textContent='확인 💜';
 primary.addEventListener('click',close);actions.append(primary);
 sr.querySelector('.x').addEventListener('click',close);sr.querySelector('.back').addEventListener('click',e=>{if(e.target===sr.querySelector('.back'))close();});
 for(const name of ['pointerdown','pointerup','mousedown','mouseup','click','touchstart','touchend','keydown'])overlay.addEventListener(name,e=>{e.stopPropagation();if(name==='keydown'&&e.key==='Escape')close();});
 document.body.append(overlay);noticeOverlay=overlay;noticeRoom=room();return true;
}
function noticeTick(){
 if(!RELEASE_NOTES.length)return;
 if(noticeOverlay&&(!room()||room()!==noticeRoom||document.hidden||noticeAlready('crack.scene.release.seen.'+VERSION))){noticeOverlay.remove();noticeOverlay=null;}
 if(Date.now()-noticeStarted<1200||document.hidden||noticeOverlay)return;
 if(!noticeAlready('crack.scene.release.seen.'+VERSION))showNotice();
}

const posKey='crack.scene.launch.position.free.v1';
let syncLaunch=null;
// On confirmed chat routes, the launcher can be registered before the composer hydrates.
// Keep the original composer guard for all other matching routes.
const confirmedChatRoute=()=>/^\/(?:stories\/[^/]+\/episodes|characters\/[^/]+\/chats|u\/[^/]+\/c)\/[a-f0-9]{24}\/?$/i.test(location.pathname);
const isChatScreen=()=>Boolean(room()&&(confirmedChatRoute()||composer()));
function mount(){if(host||!document.body||!isChatScreen())return;host=document.createElement('div');host.id='scene-controller-host';host.style.cssText='position:fixed;left:0;top:0;z-index:1000;pointer-events:auto';root=host.attachShadow({mode:'open'});root.innerHTML=`<style>
:host{font:14px system-ui;color:#58446e}*{box-sizing:border-box}[hidden]{display:none!important}button,select{font:inherit;cursor:pointer}#launch{width:28px;height:28px;border-radius:50%;border:1px solid #8d77aa;background:#352c42;color:#c5afe5;display:grid;place-items:center;padding:0;touch-action:none;user-select:none;cursor:grab}#launch svg{width:16px;height:16px}section#panel{position:fixed;width:min(320px,calc(100vw - 16px));max-height:var(--scene-panel-max,70vh);overflow:auto;overscroll-behavior:contain;background:#f5f0fa;border:1px solid #e2d8ed;border-radius:20px;padding:16px;box-shadow:0 8px 30px #24153733}header{display:flex;justify-content:space-between;align-items:start}h2{font-size:20px;margin:3px 0}small,.heading{font-size:11px;color:#88739f;letter-spacing:.04em}#close{border:0;background:transparent;color:#88739f;font-size:22px;padding:0 4px}label{display:flex;flex-direction:row-reverse;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;cursor:pointer}input[type=checkbox]{appearance:none;-webkit-appearance:none;flex:none;width:32px;height:18px;border:0;border-radius:20px;background:#d9d0e3;margin:0;position:relative;cursor:pointer}input[type=checkbox]:before{content:'';position:absolute;width:14px;height:14px;left:2px;top:2px;background:white;border-radius:50%;transition:transform .15s}input:checked{background:#a78bc9}input:checked:before{transform:translateX(14px)}.master{background:#eae0f4;border-radius:12px;padding:12px;margin:14px 0}.heading{margin:12px 0 4px}#guideDetails{margin-top:2px;color:#88739f;font-size:12px}#guideDetails summary{cursor:pointer;padding:6px 0}#guideDetails > div:not(.staticSectionTitle){background:#eae2f2;border-radius:9px;padding:10px;line-height:1.6}#guideDetails p{margin:0 0 8px}#guideDetails p:last-child{margin:0}#noteDetails{margin:0 0 8px;color:#88739f;font-size:11px}#noteStatus{cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;padding:3px 0}#noteStatus::-webkit-details-marker{display:none}#noteStatus:after{content:"⌄"}#noteDetails[open] #noteStatus:after{content:"⌃"}#noteInfo{display:block;background:#eae2f2;border-radius:9px;padding:8px;margin-top:5px;white-space:pre-line;line-height:1.6}#strengthButtons{display:flex;gap:6px}#strengthButtons button,#updateLink{flex:1;border:0;border-radius:9px;background:#eae2f2;color:#58446e;padding:9px;text-align:center;text-decoration:none}#strengthButtons button[aria-pressed=true]{background:#a78bc9;color:white}#updateBox{background:#eae0f4;border-radius:10px;padding:10px;margin-top:8px}#updateLink{display:block;margin-top:6px}footer{text-align:center;margin-top:14px}#status{display:block;color:#9b3154;margin-top:8px}#dot{position:absolute;right:0;top:0;width:8px;height:8px;border-radius:50%;background:#d5a3ff}
#historyLimit{width:100%;margin:5px 0 8px;border:1px solid #ded3e9;background:#eae2f2;color:#58446e;border-radius:7px;padding:8px;font-size:14px}.historySize{display:block!important;text-align:left!important;font-size:12px;color:#705a8b}#historyStatus{overflow-wrap:anywhere;color:#705a8b}#mode,.ruleLevel{border:1px solid #ded3e9;background:#eae2f2;color:#58446e;border-radius:7px;padding:4px;font-size:12px}#mode{width:100%;margin:4px 0 8px}.ruleLevel{flex:none;max-width:65px;margin-left:4px}.ruleRow{display:flex;align-items:center;position:relative;gap:0}.ruleRow label{flex:1;min-width:0;justify-content:flex-start;gap:0}.ruleName{flex:1;min-width:0;padding-right:4px;overflow-wrap:anywhere}.ruleHelp{flex:none;width:26px;height:30px;border:0;background:transparent;color:#9373B0;padding:0;font-size:16px;line-height:1}.ruleDesc{background:#eae2f2;color:#705a8b;border-radius:8px;padding:7px 9px;font-size:11px;line-height:1.5;margin:0 0 5px}.ruleHelpLevel{padding:6px 7px;margin:2px 0;border-radius:7px;overflow-wrap:anywhere}.ruleHelpLevel[data-selected=true]{background:#ded0ec;box-shadow:inset 0 0 0 1px #b7a0cf}.ruleHelpHead{display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap;margin-bottom:3px}.ruleHelpHead span{font-size:10px;color:#70538f}.ruleHelpLevel[data-level='0'] b{color:#65778e}.ruleHelpLevel[data-level='1'] b{color:#8a6ca8}.ruleHelpLevel[data-level='2'] b{color:#7845a5}.ruleHelpNote{font-size:10px;border-top:1px solid #d6c9e3;margin-top:4px;padding-top:5px;color:#705a8b}.ruleHelpIntro{padding:4px 7px 6px;line-height:1.5}.ruleHelpTip{display:grid;gap:5px;padding:7px;font-size:inherit;line-height:1.5;overflow-wrap:anywhere}.ruleHelpExamples{display:grid;gap:5px;background:#f5f0fa;padding:7px;border-radius:7px;color:#79648f}#modeTabs{display:flex;gap:4px;margin:4px 0 8px}#modeTabs button{flex:1;border:0;border-radius:8px;padding:9px 3px;background:transparent;color:#88739f}#modeTabs button[aria-pressed=true]{background:#eae2f2;color:#58446e;font-weight:600}#modeTabs button[aria-pressed=false]{background:#f0edf3;color:#a096ac}#modeTabs button::after{display:block;font-size:10px;margin-top:3px;font-weight:400;content:"미적용"}#modeTabs button[aria-pressed=true]::after{content:"✓ 적용 중";color:#79549c}#levelLegend{display:flex;justify-content:center;gap:12px;font-size:11px;margin:5px 0 9px}#levelLegend span:nth-child(1){color:#65778e}#levelLegend span:nth-child(2){color:#8a6ca8}#levelLegend span:nth-child(3){color:#7845a5}.individualRow{gap:4px}.individualRow label{flex:1;min-width:0}.individualRow .ruleHelp{width:22px}.ruleLevel{min-width:40px;min-height:32px;border:0;margin:0;padding:4px 5px;font-size:11px;white-space:nowrap;touch-action:manipulation}.ruleLevel[data-level="0"]{background:#e7ebf1;color:#65778e}.ruleLevel[data-level="1"]{background:#eee6f5;color:#80639f}.ruleLevel[data-level="2"]{background:#e6d5f4;color:#7845a5}#intensityArea{border:0;padding:0;margin:0;min-width:0}#intensityArea.paused{opacity:.48}#intensityArea.paused button,#intensityArea.paused input,#intensityArea.paused label{cursor:default}#intensityArea.paused #modeTabs button[aria-pressed=true]::after{content:"일시 중지";color:inherit}#intensityArea.paused input:checked{background:#b7adc4}#pauseNotice{display:block;text-align:center;margin:-5px 0 10px;color:#88739f;font-size:11px}
#panel{display:flex;flex-direction:column;overflow:hidden;max-height:var(--scene-panel-max,70vh)}
#panel>header,#panel>footer{flex:none}
#panelBody{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:none;touch-action:pan-y;-webkit-overflow-scrolling:touch;padding-bottom:8px;padding-right:12px}
#panelBody::-webkit-scrollbar{display:none;width:0;height:0}
#panelScrollWrap{position:relative;flex:1 1 0px;min-height:0;min-width:0;overflow:hidden}
#panelBody{position:absolute;inset:0;display:block;width:100%;height:100%;padding:0 12px 10px 0}
#comfortDetails,#guideDetails{position:static;width:auto;max-height:none;overflow:visible;background:#f5f0fa;border:1px solid #e2d8ed;border-radius:16px;padding:12px;box-shadow:none}
#panel>footer{flex:0 0 auto;position:relative}
#panelScrollTrack{z-index:2}
#panelScrollTrack{position:absolute;right:1px;top:3px;bottom:3px;width:5px;border-radius:5px;background:#D9CDE7;pointer-events:none}
#panelScrollThumb{position:absolute;left:0;right:0;top:0;border-radius:5px;background:#9878B6}
#rules{max-height:none;overflow:visible}

#panel #sceneStudio{background:#e8e0f1;margin:4px 0 10px;border:1px solid #dfd3ea}
#panel .studioBody{display:grid;gap:6px;padding:0 8px 8px;min-width:0}
#panel .studioBody .scComboGuide{margin:0;background:#f5f0fa}
#panel .studioBody .scComboCard{background:#fffaff}
#panel .studioBtn{border:1px solid #d7c8e6;border-radius:9px;background:#eae2f2;color:#58446e;padding:8px 9px;font-size:12px;line-height:1.4;min-width:0;overflow-wrap:anywhere;touch-action:manipulation}
#panel .studioBtn.primary{background:#987bb9;color:#fff;border-color:#987bb9}
#panel .studioBtn.danger{color:#9b3154}
#panel .studioActions{display:flex;flex-wrap:wrap;gap:5px}
#panel .studioActions .studioBtn{flex:1 1 70px}
#panel .scComboCard .studioBtn{margin-top:6px}
#panel .scCompactCombo{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
#panel .scCompactCopy{flex:1 1 115px;min-width:0;display:grid;gap:3px}
#panel .scCompactCombo>.studioBtn{flex:none;white-space:nowrap;margin:0;font-size:11px;padding:7px 8px}
#panel .genreHint{display:block;font-size:11px;line-height:1.5;color:#79658d;padding:6px 8px;background:#eae2f2;border-radius:7px;margin:4px 0}
#panel .genreUpcoming{display:block;text-align:center;color:#88739f;font-size:11px;line-height:1.5;margin:6px 0 8px}
#panel .studioPreview{display:grid;gap:7px;padding:9px;background:#faf6fd;border:1px solid #cdb8e0;border-radius:10px;overflow-wrap:anywhere;min-width:0;font-size:12px}
#panel .studioDiff{padding-left:17px;margin:0;max-height:160px;overflow:auto;overscroll-behavior:contain;line-height:1.55}
#panel .studioInput{font:inherit;font-size:16px;width:100%;min-width:0;max-width:100%;border:1px solid #cdb8e0;background:#fffaff;color:#58446e;border-radius:8px;padding:8px;resize:vertical}
#panel .studioChoice{display:flex;flex-direction:row;justify-content:space-between;padding:5px 0;font-size:11px;gap:5px}
#panel .studioChoice select{background:#eae2f2;color:#58446e;border:1px solid #d7c8e6;border-radius:7px;padding:5px;min-width:0;max-width:48%;font-size:12px}
#panel .studioSaved{display:grid;gap:6px;max-height:280px;overflow:auto;overscroll-behavior:contain;min-width:0}
#panel .studioFeedback,#panel #studioApplied,#panel #studioStorage{font-size:11px;line-height:1.5;overflow-wrap:anywhere;color:#705a8b;letter-spacing:0}
#panel #studioApplied{display:block;padding:3px 0 8px}
#panel .scComboGuide{background:#eae2f2;border-radius:9px;margin:7px 0 5px;color:#705a8b;min-width:0}#panel .scComboGuide summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:5px;padding:9px 10px;font-size:12px;font-weight:600}#panel .scComboGuide summary::-webkit-details-marker{display:none}#panel .scComboGuide summary:after{content:'⌄';font-size:16px;flex:none}#panel .scComboGuide[open] summary:after{content:'⌃'}#panel .scComboList{display:grid;gap:7px;padding:0 8px 9px}#panel .scComboList small{display:block;font-size:11px;line-height:1.5;letter-spacing:0;overflow-wrap:anywhere}#panel .scComboCard{background:#f8f4fc;border-radius:8px;padding:8px;line-height:1.4;min-width:0;overflow-wrap:anywhere}#panel .scComboCard b{font-size:12px;color:#58446e}#panel .scComboSettings{font-size:11px;font-weight:600;color:#8058a5;margin:4px 0}#panel .scRelationPicker{display:flex;gap:4px;margin:3px 0 8px;min-width:0}#panel .scRelationPicker button{flex:1;min-width:0;border:0;border-radius:8px;background:#eae2f2;color:#705a8b;padding:8px 2px;font-size:11px;white-space:nowrap;touch-action:manipulation}#panel .scRelationPicker button[aria-pressed=true]{background:#a78bc9;color:white;font-weight:600}
.ruleSeparator{height:1px;background:#ded3e9;margin:8px 0}
.ruleGroupHeading{font-size:12px;font-weight:600;color:#9275B4;margin:8px 0 4px}
.povSelectionHint{display:block;font-size:11px;line-height:1.5;color:#88739f;margin:4px 0 8px}
#panel .povHelp{background:#eae2f3;padding:10px 12px;border-radius:11px;line-height:1.65;font-size:12px;color:#79678c}
.povHelp>b,.povHelp .povExample>b,.povHelp .povTip>b{display:block;color:#58446e;margin-bottom:4px}
.povExample{background:#f5effa;padding:8px 10px;border-radius:8px;margin-top:8px;color:#68547e}
.povTip{margin-top:10px;padding-top:8px;border-top:1px solid #d8cbe6}
#panel footer{margin-top:8px}
#panel .master{margin:6px 0;padding:8px 10px;min-height:36px}
#panel .ruleRow label{padding:4px 0}
#panel #guideDetails summary{padding:4px 0}
#panel #comfortDetails small{display:block;line-height:1.4;margin:0 0 5px;letter-spacing:0}
#panel #comfortDetails summary{padding:3px 0}
#panel .chatFeatureHeading{font-size:11px;opacity:.8;margin:6px 0;font-weight:600}
#panel .chatFeatureDivider{border-top:1px solid currentColor;padding-top:8px;margin-top:10px}
#panel .heading{margin:9px 0 4px}
#panel footer{margin-top:5px}
#panel #guideDetails > div:not(.staticSectionTitle){max-height:none;overflow:visible}
#panelActions{display:flex;align-items:center;gap:4px;flex:none}#panelResize{display:grid;place-items:center;width:32px;height:32px;border:0;border-radius:8px;background:#eae2f2;color:#88739f;touch-action:none;user-select:none;cursor:nesw-resize;padding:0}#panelResize svg{width:18px;height:18px}#panelReset{border:0;border-radius:8px;background:#eae2f2;color:#58446e;padding:7px;margin:4px 0;flex:none;align-self:flex-end;font-size:11px}
#foldPicker,#replyToastPicker{margin-bottom:6px}#foldPickToggle,#replyToastPickToggle,#foldPickOptions button,#replyToastPickOptions button{width:100%;border:0;border-radius:10px;background:#eae0f4;color:#58446e;padding:9px 10px;display:flex;align-items:center;justify-content:space-between;text-align:left;gap:8px}#foldPickOptions,#replyToastPickOptions{background:#fdfaff;border:1px solid #ded2eb;border-radius:12px;padding:4px;margin:4px 0}#foldPickOptions button,#replyToastPickOptions button{background:transparent;margin:2px 0}#foldPickOptions button[aria-pressed="true"],#replyToastPickOptions button[aria-pressed="true"]{background:#e9def3}#foldPickOptions .foldCheck,#replyToastPickOptions .foldCheck{visibility:hidden;color:#8965ad}#foldPickOptions button[aria-pressed="true"] .foldCheck,#replyToastPickOptions button[aria-pressed="true"] .foldCheck{visibility:visible}#panel #foldPickOptions small,#panel #replyToastPickOptions small{margin:3px 0 0}#panel #foldPickDesc{margin-top:5px}#updateNotes{margin:8px 0;font-size:12px;line-height:1.5}#updateNotes summary{cursor:pointer;color:#705a8b}#updateNotesBody p{margin:4px 0}#updateNotesBody ul{padding-left:18px;margin:4px 0 8px}#panel header{gap:9px;align-items:center}.brandIcon{display:grid;place-items:center;background:#9275b4;border-radius:11px;width:40px;height:40px;flex:none;font-size:22px}.brandText{flex:1;min-width:0}.brandText h2{font-size:18px;margin:0}.brandText small{letter-spacing:0}#mainTabs{display:flex;flex:none;gap:3px;background:#eae2f2;border-radius:10px;padding:4px;margin:10px 0 6px}#mainTabs button{flex:1;min-width:0;border:0;background:transparent;color:#705a8b;border-radius:7px;padding:8px 2px;font-size:12px}#mainTabs button[aria-pressed=true]{background:#9275b4;color:white;font-weight:600}#panel #updateBox{flex:0 1 auto;min-height:0;max-height:30%;overflow:auto}#panel #storageStatus,#panel #status{flex:none}#noteStatus:after,#noteDetails[open] #noteStatus:after{content:"";width:16px;height:16px;flex:none;background:currentColor;color:#73538f;clip-path:polygon(15% 30%,50% 65%,85% 30%,96% 41%,50% 87%,4% 41%)}#noteDetails[open] #noteStatus:after{transform:rotate(180deg)}.staticSectionTitle{font-weight:600;color:#705a8b;padding:4px 0 8px}.guideGroup{border-top:1px solid #d5c6e5;padding-top:8px;margin-top:8px;color:#705a8b}</style><button id="launch" aria-label="서사 컨트롤러" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 10h18v11H3zM3 10 1.8 5.5 19 1l1.2 4.5zM6 4.4l4 3.7m3-5.5 4 3.7M3 14h18"/></svg><span id="dot" hidden></span></button><section id="panel" hidden><header><div class="brandIcon" aria-hidden="true">🎬</div><div class="brandText"><h2>서사컨트롤러</h2><small>SCENE CONTROLLER</small><br><small id="version">v${VERSION} · 업데이트 확인 중</small></div><div id="panelActions"><button type="button" id="panelResize" aria-label="설정창 크기 조절 · 드래그 또는 기본 크기 복원" title="드래그: 크기 조절 · 클릭: 초기화"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg></button><button id="close" aria-label="닫기">−</button></div></header><button type="button" id="panelReset" hidden>기본 크기로 복원</button><div id="updateBox" hidden><b id="updateText"></b><a id="updateLink" target="_blank" rel="noopener noreferrer">업데이트하기</a></div><nav id="mainTabs" aria-label="메뉴"><button type="button" data-tab="scene" aria-pressed="true">서사 제어</button><button type="button" data-tab="comfort" aria-pressed="false">채팅 편의</button><button type="button" data-tab="guide" aria-pressed="false">이용 안내</button></nav><div id="panelScrollWrap"><div id="panelBody"><div data-page="scene"><label class="master"><input id="enabled" type="checkbox">서사 제어 활성화</label><small id="pauseNotice" hidden role="status">⏸️ 서사 제어 일시 중지 · 지침 미삽입</small><details id="noteDetails"><summary id="noteStatus"></summary><small id="noteInfo"></small></details><div id="studioSlot"></div><small id="studioApplied" hidden role="status"></small><fieldset id="intensityArea" aria-label="강도 설정"><div class="heading">CONTROL INTENSITY</div><div id="modeTabs"><button type="button" data-mode="global">전체 강도</button><button type="button" data-mode="individual">개별 강도</button></div><select id="mode" hidden aria-label="강도 설정 방식"><option value="global">전체 강도</option><option value="individual">개별 강도</option></select><select id="strength" hidden><option>약함</option><option>보통</option><option>강력</option></select><div id="strengthButtons"><button>약함</button><button>보통</button><button>강력</button></div><div id="levelLegend" hidden><span>● 약함</span><span>● 보통</span><span>● 강력</span></div><div id="rules"></div></fieldset></div><div data-page="comfort" hidden><section id="comfortDetails"><div class="staticSectionTitle">✏️ 채팅 편의 기능 · 모든 방 공통</div><div><div class="chatFeatureHeading">채팅 정보 표시</div><label class="master"><input id="counterEnabled" type="checkbox">예상 전송 글자 수 표시</label><small>현재 방 설정 · 전송 예정 글자 수와 지침 포함 길이 표시</small><label class="master"><input id="info0" type="checkbox">모델 · 서버 점수</label><small>입력창 상단으로 이동 · 아이콘을 누르면 모델 변경 가능</small><label class="master"><input id="info1" type="checkbox">현재 방 진행 턴</label><small>현재 방의 누적 유저 턴 수 표시</small><label class="master"><input id="info2" type="checkbox">계정 잔여 크래커</label><small>계정 잔여 크래커 표시 · 자동 갱신</small><div class="chatFeatureHeading chatFeatureDivider">입력창 편의 기능</div><label class="master"><input id="comfort-expand" type="checkbox">자동 확장 입력창</label><small>작성 중 확대 · 로그 열람 시 축소</small><label class="master"><input id="comfort-fold" type="checkbox">입력창 자동 접기</label><small>스크롤 시 접기 · 작성 및 추천답변 편집 시 복원</small><div style="margin:8px 0 5px;font-size:12px">입력창 펼치기 버튼 스타일</div><div id="foldPicker"><button type="button" id="foldPickToggle" aria-expanded="false" aria-controls="foldPickOptions"><span id="foldPickName"></span><span aria-hidden="true">⌄</span></button><div id="foldPickOptions" hidden><button type="button" data-value="original" aria-pressed="false"><span><b>기본형</b><small>라벤더 색상의 기본 버튼</small></span><span class="foldCheck" aria-hidden="true">✓</span></button><button type="button" data-value="mini" aria-pressed="false"><span><b>미니멀형</b><small>반투명하고 슬림한 버튼</small></span><span class="foldCheck" aria-hidden="true">✓</span></button><button type="button" data-value="handle" aria-pressed="false"><span><b>손잡이형</b><small>공간을 적게 차지하는 작은 화살표</small></span><span class="foldCheck" aria-hidden="true">✓</span></button><button type="button" data-value="auto" aria-pressed="false"><span><b>자동 숨김형</b><small>스크롤 중 숨김 · 멈추면 0.5초 후 다시 표시</small></span><span class="foldCheck" aria-hidden="true">✓</span></button><button type="button" data-value="moon" aria-pressed="false"><span><b>달빛형</b><small>밤하늘 색상 · 은은한 달빛</small></span><span class="foldCheck" aria-hidden="true">✓</span></button></div><small id="foldPickDesc"></small></div><label class="master"><input id="comfort-replyProtect" type="checkbox">추천답변 오터치 방지</label><small>입력창에 추가 · 수정 및 직접 전송</small><label class="master"><input id="comfort-draft" type="checkbox">메시지 자동 임시저장</label><small>채팅방별 기기 내 저장 · 전송 확인 시 삭제</small><div class="chatFeatureHeading chatFeatureDivider">대화 로그 편의 기능</div><label class="master"><input id="comfort-historyMore" type="checkbox">이전 대화 더 많이 불러오기</label><small>첫 로딩 개수 확대 · 변경 후 새로고침</small><div id="historyPick" hidden><label for="historyLimit" class="historySize">처음 불러올 메시지</label><small>유저 메시지 + 캐릭터 답변 포함</small><select id="historyLimit"><option value="20">20개 · 약 10턴 (기본)</option><option value="50">50개 · 약 25턴 (추천)</option><option value="80">80개 · 약 40턴 (확장)</option></select></div><small id="historyStatus" role="status" hidden></small><label class="master"><input id="comfort-replyToast" type="checkbox">답변 완료 알림</label><small>이전 대화를 읽는 중에만 답변 완료 알림 표시</small><div style="margin:8px 0 5px;font-size:12px">알림 스타일</div><div id="replyToastPicker"><button type="button" id="replyToastPickToggle" aria-expanded="false" aria-controls="replyToastPickOptions"><span id="replyToastPickName"></span><span aria-hidden="true">⌄</span></button><div id="replyToastPickOptions" hidden><button type="button" data-value="basic" aria-pressed="false"><span><b>기본형</b></span><span class="foldCheck" aria-hidden="true">✓</span></button><button type="button" data-value="moon" aria-pressed="false"><span><b>미니멀형</b></span><span class="foldCheck" aria-hidden="true">✓</span></button><button type="button" data-value="card" aria-pressed="false"><span><b>카드형</b></span><span class="foldCheck" aria-hidden="true">✓</span></button><button type="button" data-value="line" aria-pressed="false"><span><b>라인형</b></span><span class="foldCheck" aria-hidden="true">✓</span></button><button type="button" data-value="bell" aria-pressed="false"><span><b>벨형</b></span><span class="foldCheck" aria-hidden="true">✓</span></button></div></div><button type="button" id="replyToast77preview" style="width:100%;padding:9px;border:0;border-radius:8px;background:#eae2f2;color:#58446e">알림 미리보기</button></div></section></div><div data-page="guide" hidden><section id="guideDetails"><div class="staticSectionTitle">👀 잠깐! 이용 안내</div><div><p style="background:#eae2f2;color:#705a8b;border-radius:8px;padding:7px 9px;font-weight:600">📍 유사 지침 감지를 위해 유저노트를 한 번 열어주세요! 유저노트 지침을 추가·수정·삭제했거나 서컨에 새로운 서사 제어 지침이 추가된 경우, 유저노트를 다시 열어주세요.</p><p style="background:#eae2f2;color:#705a8b;border-radius:8px;padding:7px 9px;font-weight:600">📌 OOC·단축어 사용 시 잠시 OFF, 사용 후 다시 ON 해주세요!</p><p class="guideGroup"><b>🎬 서사 제어</b></p><p>✦ 유사 지침 감지는 유저노트만 대상으로 하며, 조아메모리의 고정 주입 지침은 감지하지 못해요.</p><p>✦ 서사컨트롤러는 채팅 전송 시 지침을 자동으로 주입해요. 평소에는 유저노트 내 중복되는 서사 제어 지침을 제거하고, 조아메모리의 관련 고정 주입 지침도 OFF 하는 것을 권장해요.</p><p>✦ 중복 지침을 줄여 유저노트 공간을 더욱 여유롭게 활용해 보세요!</p><p>✦ 지침 준수율이 낮을 때는 유저노트 또는 고정 주입 기능 병행을 권장해요.</p><p>✦ 글자 수 부족 시 선택한 강도를 최대한 유지하며 자동 압축하거나 삽입을 생략해요.</p><p>✦ 유사 지침이 감지되더라도 ON/OFF는 자유롭게 선택해 주세요.</p><p>✦ 각 지침의 상세 설명과 강도별 적용 범위는 ⓘ 버튼에서 확인할 수 있어요. 취향별 설정 예시는 서사 제어 탭의 🎬 나만의 연출실을 참고해 주세요.</p><p>✦ 추천 조합은 변경 내용을 확인한 뒤 현재 방에만 적용돼요. 나의 취향 보관함에는 직접 설정한 조합도 저장할 수 있어요. 내보내기·가져오기로 기기 간 수동 이전이 가능하며 자동 동기화는 되지 않아요.</p><p>✦ 마지막 적용은 새로고침 전까지 되돌릴 수 있어요. 보관함은 최대 50개까지 저장돼요.</p><p>✦ 1인칭·3인칭·자유간접화법은 강도 조절 없이 한 가지씩 선택해요. 기본 OFF이며 모두 OFF도 가능해요. 각 ⓘ에 예시와 사용 팁이 있어요.</p><p class="guideGroup"><b>🎥 장르 연출</b></p><p>✦ 원하는 장르를 ON하고 강도를 조절해 주세요. 여러 장르를 함께 켤 수 있으며 현재 방에만 적용돼요. 개별 강도 모드에서는 장르마다 강도를 다르게 설정할 수 있어요.</p><p>✦ 군부 순애물: 달달한 순애물 조합 + 군부 연출. 군부 로코물: 군부물 조합 + 로코 연출. 군부 피폐물: 다크·극한 피폐물 조합 + 군부 연출. 가벼운 일상 로코는 로코 약함을 추천해요.</p><p>✦ 장르 조합을 적용해도 다른 장르의 ON/OFF는 유지돼요. 겹치는 일반 설정은 마지막에 적용한 조합을 따르므로 적용 전 변경 내용을 확인해 주세요. 신규 사건·NPC 난입 억제가 강력하면 임무나 해프닝이 제한될 수 있어요. 원할 때 강도를 조절해 주세요.</p><p class="guideGroup"><b>✏️ 채팅 편의</b></p><p>✦ 채팅 편의 기능은 모든 채팅방에 공통으로 적용돼요. 예상 전송 글자 수 표시는 기존처럼 방별로 설정해요.</p><p><b>📊 채팅 정보 표시</b></p><p>✦ 모델·서버 점수, 현재 방 진행 턴 수, 계정 잔여 크래커를 입력창 상단에서 확인할 수 있어요.</p><p>✦ 아이콘을 누르면 모델 변경 가능</p><p>✦ 턴 수 및 잔여 크래커 옆에 ⚠ 표시가 나타나면 새로고침해 주세요.</p><p><b>⌨️ 입력창 편의</b></p><p>✦ 자동 확장: 메시지 작성 시 확대 · 로그 열람 시 축소</p><p>✦ 자동 접기: 대화 열람 시 입력창 접기 · 펼치기 버튼 스타일 5종</p><p>✦ 추천답변 오터치 방지: 입력창에 추가 후 수정 및 직접 전송</p><p>✦ 자동 임시저장: 채팅방별 기기 내 저장 · 전송 확인 시 삭제</p><p><b>📖 대화 로그 편의</b></p><p>✦ <b>읽던 위치 유지:</b> 이전 대화 열람 중 답변 완료 시 자동 이동 방지</p><p>✦ <b>채팅방 최적화:</b> 화면 밖 메시지 렌더링 부담 감소</p><p>※ 위 두 기능은 지원 환경에서 별도 설정 없이 자동 적용돼요.</p><p>✦ <b>답변 완료 알림:</b> 이전 대화 열람 중 답변 완료 시 표시 · 스타일 5종 및 미리보기</p><p>✦ 전체 로그 캡처 시 내용이 누락된다면 확프를 잠시 OFF 해주세요.</p><p><b>이전 대화 더 많이 불러오기</b></p><p>✦ 웹에서도 앱처럼 오래된 대화를 편하게 열람할 수 있어요. 깜빡하고 캡처하지 못한 로그도 다시 찾아보세요!</p><p style="background:#f3edf9;border-radius:8px;padding:8px 10px">20개 · 약 10턴 (기본)<br>50개 · 약 25턴 (추천)<br>80개 · 약 40턴 (확장)<br>유저 메시지 + 캐릭터 답변 포함<br>※ 실제 턴 수는 대화 구성에 따라 달라질 수 있어요.</p><p>✦ 이후 이전 대화는 크랙 기본 방식으로 추가 로딩돼요. 로딩이 멈추면 화면을 살짝 내렸다가 다시 천천히 위로 스크롤해 주세요.</p><p>✦ 설정 변경 후에는 새로고침해 주세요. OFF 하면 다음 새로고침부터 크랙 기본 방식으로 돌아가요. 로딩이 느리다면 메시지 수를 줄여주세요.</p><p class="guideGroup"><b>🧩 조아시리즈 이용자 안내</b></p><p><b>✦ 조아메모리 · 조아닥 병행 사용</b></p><p>유사 지침은 취향에 따라 함께 사용하거나 강도를 조절해 주세요.</p><p><b>🌫️ 권태기·현실 연애 모드 병행 시</b></p><p>✦ 유저 중심 편향 억제 보통~강력<br>✦ 갈등 조기 봉합 억제 보통~강력<br>✦ 관계 변화 속도 OFF 또는 자연스럽게</p><p>더 매운 전개를 원하면 강력으로 병행해도 돼요. 돌발 상황을 원하면 신규 사건·NPC 난입·장면 유지 강도를 낮춰 주세요. 다른 확프의 지침은 자동 변경하지 않아요.</p>
<p><b>✦ 조아바 이용자 안내</b></p><p>✦ 새로고침 시 서사컨트롤러만 외부에 나타나거나 조아바 독에 뒤늦게 연결된다면, 기존 등록 항목을 × 버튼으로 제거한 후 다시 등록해 주세요.</p><p><b>정상적으로 연결되는 경우에는 재등록하지 않으셔도 돼요!</b></p><p>✦ 서사컨트롤러가 중복 등록되어 있다면 비활성화된 항목 옆 × 버튼으로 제거해 주세요. 확프를 재설치할 필요는 없어요.</p><p class="guideGroup"><b>🔔 업데이트 안내</b></p><p>업데이트 안내가 있는 경우, 업데이트 후 표시되는 1회성 팝업에서만 확인할 수 있어요.</p><p class="guideGroup">※ 모델 및 서버 상태에 따라 효과가 달라질 수 있어요.</p></div></section></div></div><div id="panelScrollTrack" hidden aria-hidden="true"><div id="panelScrollThumb"></div></div></div><small id="storageStatus" hidden role="status" style="display:block;color:#9b3154;margin:4px 0 8px;line-height:1.5"></small><button type="button" id="storageRetry" hidden style="flex:none;align-self:flex-start;margin:0 0 6px;padding:5px 9px;border:1px solid #c9b6df;background:#eae0f4;color:#58446e;border-radius:8px;font-size:12px">저장 다시 시도</button><small id="status" hidden></small><footer><small>랙시들 전용 서사컨트롤러 🎬💜</small></footer></section>`;
// Publish a complete shadow launcher, with the same host and selector as previous releases.
document.body.append(host);
const launch=$('launch'),panel=$('panel'), mounted=host;
const scrollBody=$('panelBody'),scrollTrack=$('panelScrollTrack'),scrollThumb=$('panelScrollThumb');
function scrollMetrics(view,total,position,track){const range=total-view;if(view<=0||range<=1||track<=0)return null;const height=Math.min(track,Math.max(18,track*view/total));return {height,top:(track-height)*Math.max(0,Math.min(1,position/range))};}
function syncPanelScroll(){if(!mounted.isConnected||panel.hidden){scrollTrack.hidden=true;return;}const view=scrollBody.clientHeight,total=scrollBody.scrollHeight;scrollTrack.hidden=view<=0||total-view<=1;if(scrollTrack.hidden)return;const m=scrollMetrics(view,total,scrollBody.scrollTop,scrollTrack.clientHeight);if(!m){scrollTrack.hidden=true;return;}scrollThumb.style.height=m.height+'px';scrollThumb.style.transform='translateY('+m.top+'px)';}
scrollBody.addEventListener('scroll',syncPanelScroll,{passive:true});
const scrollObserver=typeof ResizeObserver==='function'?new ResizeObserver(syncPanelScroll):null;
if(scrollObserver){scrollObserver.observe(scrollBody);for(const page of scrollBody.children)scrollObserver.observe(page);}
mounted.__sceneScrollCleanup=()=>scrollObserver?.disconnect();
placeOpenPanel=()=>{if(host===mounted)placePanel();};for(const id of ['noteDetails'])$(id).addEventListener('toggle',()=>placePanel());let drag=null, suppress=false, custom=null;let activeTab="scene";
function selectTab(next){
 if(next===activeTab)return;
 const b=[...$("mainTabs").children].find(x=>x.dataset.tab===next);if(!b)return;
 activeTab=next;for(const p of $("panelBody").children)p.hidden=p.dataset.page!==next;for(const x of $("mainTabs").children)x.setAttribute("aria-pressed",String(x===b));$("panelBody").scrollTop=0;placePanel();
}
for(const b of $("mainTabs").children)b.onclick=()=>selectTab(b.dataset.tab);

function position(x,y){host.style.left=x+'px';host.style.top=y+'px';placePanel();}
const sizeKey='crack.scene.panel.size.v1';let panelSize=null, sizeDrag=null;
try{const p=JSON.parse(sceneStore.getItem(sizeKey)||'null');if(p&&Number.isFinite(p.w)&&Number.isFinite(p.h)&&p.w>0&&p.h>0)panelSize=p;}catch{}
function fitSize(w,h,v){const mw=Math.max(1,v.width-16),mh=Math.max(1,v.height-16);return {w:Math.min(mw,Math.max(Math.min(240,mw),w)),h:Math.min(mh,Math.max(Math.min(200,mh),h))};}
function placePanel(){if(panel.hidden){syncPanelScroll();return;}const v=viewportBounds(),maxH=Math.max(80,Math.min(v.height-16,Math.floor(v.height*.82)));const size=panelSize?fitSize(panelSize.w,panelSize.h,v):null;panel.style.setProperty('--scene-panel-max',(size?size.h:maxH)+'px');panel.style.width=(size?size.w:Math.min(320,Math.max(80,v.width-16)))+'px';panel.style.height=(size?size.h:maxH)+'px';const r=launch.getBoundingClientRect(),w=panel.offsetWidth,h=panel.offsetHeight;panel.style.left=Math.max(v.left+8,Math.min(v.left+v.width-w-8,r.right-w))+'px';panel.style.top=Math.max(v.top+8,Math.min(v.top+v.height-h-8,r.top-h-8>=v.top+8?r.top-h-8:r.bottom+8))+'px';syncPanelScroll();requestAnimationFrame(()=>{if(host===mounted)syncPanelScroll();});}
const grip=$('panelResize'),reset=$('panelReset');let skipResizeClick=false;
grip.addEventListener('pointerdown',e=>{if(e.button!==0||!e.isPrimary)return;skipResizeClick=false;sizeDrag={id:e.pointerId,x:e.clientX,y:e.clientY,w:panel.offsetWidth,h:panel.offsetHeight,old:panelSize,moved:false};try{grip.setPointerCapture(e.pointerId);}catch{}e.preventDefault();});
grip.addEventListener('pointermove',e=>{const d=sizeDrag;if(!d||d.id!==e.pointerId)return;const dx=e.clientX-d.x,dy=e.clientY-d.y;if(Math.hypot(dx,dy)>5)d.moved=true;if(!d.moved)return;panelSize=fitSize(d.w+dx,d.h-dy,viewportBounds());placePanel();e.preventDefault();});
function endSize(e){const d=sizeDrag;if(!d||d.id!==e.pointerId)return;sizeDrag=null;skipResizeClick=true;if(e.type==='pointerup'){if(d.moved){try{sceneStore.setItem(sizeKey,JSON.stringify(panelSize));}catch{}reset.hidden=true;}else reset.hidden=!reset.hidden;}else panelSize=d.old;placePanel();}
for(const event of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(event,endSize);
grip.onclick=()=>{if(skipResizeClick){skipResizeClick=false;return;}reset.hidden=!reset.hidden;placePanel();};
reset.onclick=()=>{panelSize=null;try{sceneStore.removeItem(sizeKey);}catch{}reset.hidden=true;placePanel();};

function toggle(open){if(open&&availableVersion){ackVersion=availableVersion;clearTimeout(updateSignalTimer);updateSignalTimer=0;}panel.hidden=!open;launch.setAttribute('aria-expanded',String(open));placePanel();}
try{const p=JSON.parse(sceneStore.getItem(posKey)||'null');if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))custom=p;}catch{}
function viewportBounds(){const v=window.visualViewport;return {left:v?.offsetLeft||0,top:v?.offsetTop||0,width:v?.width||innerWidth,height:v?.height||innerHeight};}
// Launcher coordinates belong to the layout viewport, not the keyboard-sensitive visual viewport.
function layoutSize(){return {width:document.documentElement.clientWidth||innerWidth,height:document.documentElement.clientHeight||innerHeight};}
let layout=layoutSize();
function clampLaunch(x,y){return [Math.max(4,Math.min(layout.width-32,x)),Math.max(4,Math.min(layout.height-32,y))];}
// Free floating launcher: never derive its position from the composer or other widgets.
function defaultLaunch(){return {x:Math.max(4,layout.width-44),y:Math.max(4,layout.height*.42)};}
function restoreLaunch(){if(drag||host!==mounted||!mounted.isConnected)return;const p=custom||defaultPosition;const [x,y]=clampLaunch(p.x,p.y);position(x,y);}
const defaultPosition=defaultLaunch();
// Native room menus may be non-modal divs. Detect visible panels without changing launcher coordinates.
function visibleMenuRect(e){if(!e?.isConnected||e.closest('[hidden],[inert],[aria-hidden="true"],[data-state="closed"]'))return null;const st=getComputedStyle(e);if(st.display==='none'||st.visibility!=='visible'||Number(st.opacity)===0||st.pointerEvents==='none')return null;const r=e.getBoundingClientRect(),w=document.documentElement.clientWidth||innerWidth,h=document.documentElement.clientHeight||innerHeight;if(Math.min(r.right,w)-Math.max(r.left,0)<24||Math.min(r.bottom,h)-Math.max(r.top,0)<24)return null;return r;}
function menuOpen(){const html=document.documentElement,w=html.clientWidth||innerWidth;
 if([...document.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"],[data-radix-dialog-content],[data-vaul-drawer]')].some(e=>{const r=visibleMenuRect(e);return r&&r.width>=24&&r.height>=24;}))return true;
 // PC Base marks its own open overlay regions; a permanent desktop left sidebar is not a popup.
 if([...document.querySelectorAll('[data-cpb-region="right"][data-cpb-open],[data-cpb-region="left"][data-cpb-open]')].some(e=>visibleMenuRect(e)))return true;
 const right='main .border-l.border-outline_tertiary,[data-cpb-region="right"],main [class*="w-[260px]"]';
 const isRight=e=>{const r=visibleMenuRect(e);return r&&r.width>120&&r.height>=180&&r.left<w-100&&r.right>=w-32&&r.width<=Math.min(640,w*.98)&&!/^(MAIN|BODY|HTML)$/.test(e.tagName);};
 if([...document.querySelectorAll(right)].some(e=>isRight(e)&&/채팅방 설정|스토리 고급 설정|유저 사칭 방지|나의 크래커|키보드 단축키/.test(e.textContent||'')))return true;
 // Fallback for native menu class changes: require two exact menu labels and a right-edge panel.
 for(const label of document.querySelectorAll('main p,main span,main h2,main h3,main [role="heading"]')){if(label.childElementCount||! /^(스토리 고급 설정|나의 크래커|채팅방 설정)$/.test((label.textContent||'').trim()))continue;for(let e=label.parentElement,n=0;e&&n<8;n++,e=e.parentElement){if(e.matches('main')||e.querySelector('.__chat_input_textarea,[data-message-group-id]'))break;if(isRight(e)&&/유저 사칭 방지|상황 이미지 보기|키보드 단축키|유저 노트/.test(e.textContent||''))return true;}}
 if(w<=820&&[...document.querySelectorAll('.bg-sidebar,[data-crack-ui-mobile-chat-list-popover="1"],[data-crack-ui-chat-list-panel="1"]')].some(e=>{const r=visibleMenuRect(e);return r&&r.width>120&&r.height>180&&r.left<32&&r.right>100&&!e.querySelector('.__chat_input_textarea');}))return true;
 return false;}
function sync(){if(host!==mounted||!mounted.isConnected)return;const hide=menuOpen();foldMenuOpen=hide;checkFoldButton();if(hide){if(drag){try{launch.releasePointerCapture(drag.id);}catch{}drag=null;}if(!panel.hidden)toggle(false);if(mounted.style.visibility!=='hidden'){mounted.style.visibility='hidden';mounted.style.pointerEvents='none';}}else if(mounted.style.visibility==='hidden'){mounted.style.visibility='';mounted.style.pointerEvents='auto';}}
// Observe native menu transitions, in addition to the existing recovery interval.
let menuFrame=0;const menuWatch=new MutationObserver(records=>{if(host!==mounted){menuWatch.disconnect();return;}if(records.some(m=>m.target!==mounted&&m.target!==foldButton&&!mounted.contains(m.target)&&!m.target.closest?.('[data-message-group-id],#scene-count,[contenteditable]'))&&!menuFrame)menuFrame=requestAnimationFrame(()=>{menuFrame=0;sync();});});
menuWatch.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','hidden','inert','aria-hidden','aria-modal','data-state','data-cpb-open']});

restoreLaunch();syncLaunch=()=>{sync()};sync();
launch.addEventListener('pointerdown',e=>{if(e.button!==0||!e.isPrimary)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:parseFloat(host.style.left)||0,top:parseFloat(host.style.top)||0,moved:false};suppress=false;try{launch.setPointerCapture(e.pointerId);}catch{}});
launch.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>5)drag.moved=true;if(drag.moved){position(...clampLaunch(drag.left+dx,drag.top+dy));e.preventDefault();}});
function finish(e){if(!drag||drag.id!==e.pointerId)return;suppress=true;const moved=drag.moved;if(moved&&e.type==='pointerup'){custom={x:parseFloat(host.style.left),y:parseFloat(host.style.top)};try{sceneStore.setItem(posKey,JSON.stringify(custom));}catch{}}drag=null;if(e.type!=='pointerup'){restoreLaunch();return;}if(!moved)toggle(panel.hidden);}
launch.addEventListener('pointerup',finish);launch.addEventListener('pointercancel',finish);launch.addEventListener('lostpointercapture',finish);launch.onclick=e=>{if(suppress){suppress=false;return;}if(e.detail===0)toggle(panel.hidden);};// Keep panel gestures inside the shadow UI, without cancelling native scrolling or controls.
for(const type of ['pointerdown','pointermove','pointerup','pointercancel','mousedown','mouseup','touchstart','touchmove','touchend','touchcancel','click','dblclick','contextmenu']){
  panel.addEventListener(type,e=>e.stopPropagation());
}
const closeButton=$('close');
closeButton.style.touchAction='manipulation';
closeButton.addEventListener('click',e=>{
  e.preventDefault();e.stopPropagation();
  // Close only after the actual click, not on touchend/pointerup.
  toggle(false);
});
// Keyboard opening/closing, visual viewport scrolling and height-only resizes never move the launcher.
const vv=window.visualViewport;
const panelViewport=()=>{if(host!==mounted){vv?.removeEventListener('resize',panelViewport);vv?.removeEventListener('scroll',panelViewport);return;}placePanel();};
const resize=()=>{if(host!==mounted){window.removeEventListener('resize',resize);return;}const next=layoutSize();if(next.width!==layout.width){layout=next;restoreLaunch();}else placePanel();};
window.addEventListener('resize',resize);vv?.addEventListener('resize',panelViewport);vv?.addEventListener('scroll',panelViewport);
for(const b of $('modeTabs').children)b.onclick=()=>{$('mode').value=b.dataset.mode;$('mode').onchange();};$('mode').onchange=()=>{if(path!==location.pathname)return;const next=$('mode').value;if(next==='individual'&&!state.individualInitialized){state.individual=rules.map(()=>state.strength);state.individualInitialized=true;}state.mode=next;save();render();};function strengthUI(){for(const b of $('strengthButtons').children)b.setAttribute('aria-pressed',String(b.textContent===state.strength));}for(const b of $('strengthButtons').children)b.onclick=()=>{$('strength').value=b.textContent;$('strength').onchange();};$('strength').onchange=()=>{if(path!==location.pathname)return;state.strength=$('strength').value;save();strengthUI();refreshRuleHelp();placePanel();};for(let i=0;i<3;i++)$('info'+i).onchange=()=>{if(path!==location.pathname)return;const a=readInfoPrefs();a[i]=$('info'+i).checked;const ok=saveInfoPrefs(a);infoScan();if(!ok)say('채팅 정보 설정 저장 실패 · 현재 페이지에만 적용');};$('counterEnabled').onchange=()=>{if(path!==location.pathname)return;state.counter=$('counterEnabled').checked;save();render();};$('enabled').onchange=()=>{if(path!==location.pathname)return;state.enabled=$('enabled').checked;save();render();placePanel();};render();strengthUI();comfortUI(placePanel);
$('storageRetry').onclick=()=>sceneStore.retry();
settingsWarning();
// Joahbar 0.1.38 observes newly added notification classes; allow its startup scans to finish.
const updateMountAt=Date.now();let updateSignalTimer=0,availableVersion='',ackVersion='',signaledVersion='';
function syncUpdateSignal(version){
 if(availableVersion!==version){clearTimeout(updateSignalTimer);updateSignalTimer=0;availableVersion=version;}
 if(!version){signaledVersion='';ackVersion='';for(const c of [...launch.classList])if(c.startsWith('scene-update-'))launch.classList.remove(c);return;}
 if(!panel.hidden){ackVersion=version;return;}
 if(ackVersion===version||signaledVersion===version||updateSignalTimer)return;
 updateSignalTimer=setTimeout(()=>{updateSignalTimer=0;if(host!==mounted||!mounted.isConnected||availableVersion!==version||ackVersion===version)return;if(!panel.hidden){ackVersion=version;return;}signaledVersion=version;for(const c of [...launch.classList])if(c.startsWith('scene-update-'))launch.classList.remove(c);launch.classList.add('scene-update-'+version.replace(/\./g,'-'));},Math.max(0,12000-(Date.now()-updateMountAt)));
}
let updateBusy=false,updateLast=0;
function newerVersion(a,b){const x=a.split('.').map(Number),y=b.split('.').map(Number);return x.some((n,i)=>n>y[i]&&x.slice(0,i).every((z,j)=>z===y[j]));}
async function checkUpdate(){if(!UPDATE_URL||updateBusy||host!==mounted||document.hidden||Date.now()-updateLast<5000)return;updateBusy=true;updateLast=Date.now();const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),12000);try{const res=await fetch(UPDATE_URL+'?t='+Date.now(),{cache:'no-store',credentials:'omit',signal:controller.signal});if(!res.ok)throw Error();const code=await res.text();const v=code.match(/^\s*\/\/\s*@version\s+(\d+\.\d+\.\d+)\s*$/m)?.[1];if(!v)throw Error();if(host!==mounted)return;const a=v.split('.').map(Number),b=VERSION.split('.').map(Number);const newer=a.some((n,i)=>n>b[i]&&a.slice(0,i).every((x,j)=>x===b[j]));$('version').textContent='v'+VERSION+(newer?' · 새 버전 출시':' · 최신 버전');$('updateBox').hidden=!newer;$('dot').hidden=!newer;syncUpdateSignal(newer?v:'');$('updateText').textContent='v'+v+' 업데이트';$('updateLink').href=UPDATE_URL;placePanel();}catch{if(host===mounted)$('version').textContent='v'+VERSION+' · 업데이트 확인 실패';}finally{clearTimeout(timeout);updateBusy=false;}}
$('version').textContent='v'+VERSION; if(UPDATE_URL){checkUpdate();const wake=()=>{if(host!==mounted){document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake);return;}if(!document.hidden)checkUpdate();};document.addEventListener('visibilitychange',wake);window.addEventListener('focus',wake);const timer=setInterval(()=>{if(host!==mounted){clearInterval(timer);document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake);return;}checkUpdate();},30000);}
}
function refreshLauncher(){if(path!==location.pathname){clearTimeout(noteTimer);noteTimer=0;path=location.pathname;state=load();openRuleHelp=-1;lastNote=null;noteFailed=false;queueNote();queueClean();if(host){host.__sceneScrollCleanup?.();host.remove();host=null;root=null;}}if(!isChatScreen()){if(host){host.__sceneScrollCleanup?.();host.remove();host=null;root=null;}return;}if(document.hidden)return;if(host&&!host.isConnected){host.__sceneScrollCleanup?.();host=null;root=null;syncLaunch=null;}if(!host){try{mount();}catch(e){console.warn("[Scene Controller] UI mount failed",e);host?.remove();host=null;root=null;syncLaunch=null;}}syncLaunch?.();}
// Mount immediately, then react to chat DOM readiness without waiting for the recovery tick.
let launchFrame=0;
function queueLauncher(){if(launchFrame||document.hidden)return;launchFrame=requestAnimationFrame(()=>{launchFrame=0;if(!host||!host.isConnected||path!==location.pathname)refreshLauncher();});}
const launchReadyObserver=new MutationObserver(()=>{if(!host||!host.isConnected||path!==location.pathname)queueLauncher();});
launchReadyObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['contenteditable','placeholder','data-placeholder','class','hidden']});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshLauncher();});
refreshLauncher();setInterval(refreshLauncher,500);if(RELEASE_NOTES.length)setInterval(()=>{try{noticeTick();}catch{}},500);queueClean();queueNote();
})();

};
const beginScene=()=>sceneStore.ready.then(startScene);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',beginScene,{once:true});else beginScene();
})();