// ==UserScript==
// @name 🎬 서사컨트롤러
// @description 랙시들 전용 서사컨트롤러 🎬💜
// @updateURL https://raw.githubusercontent.com/qwerty1816/scene-controller/main/scene-controller.user.js
// @downloadURL https://raw.githubusercontent.com/qwerty1816/scene-controller/main/scene-controller.user.js
// @namespace local.crack.scene
// @version 0.7.18
// @match https://crack.wrtn.ai/*
// @match https://crack.wrtn.com/*
// @run-at document-idle
// @grant none
// @sandbox raw
// @inject-into page
// ==/UserScript==
(()=>{'use strict';if(window.__scene070)return;window.__scene070=true;
const rules=[['신규 사건 억제','사용자 유도 없는 신규 사건·갈등·폭로 금지.'],['NPC 난입 억제','사용자가 명시적으로 유도하지 않은 외부 인물의 등장·연락·개입 및 이를 암시하는 묘사 자체를 금지한다. 수단·형태·명분·응답 여부 불문. 전화·문자·휴대폰 진동·벨소리·화면 점등·알림·노크·기척 등 직접적·간접적 외부 자극을 생성하지 않는다. 연락을 받지 않거나 무시하는 묘사도 금지한다. 이전에 발생한 비유도 외부 개입은 사용자가 다시 언급하거나 유도하지 않는 한 추가 언급·반응·확인·무시·반복·지속·재발·후속 묘사 없이 종료한다. 금지된 전개의 변형·대체·우회 금지. 둘만의 장면은 사용자가 전환하거나 외부 개입을 유도하기 전까지 유지하며 현재 인물의 자발적 대사·행동·감정·상호작용으로 이어간다.'],['현재 장면 유지','사용자 유도 없는 시간·장소·참여 인물 전환 금지.'],['자연스러운 종결','강제 질문·선택지·떡밥 없이 행동·대사·여운으로 종결. 필요한 질문은 허용.'],['캐릭터 자율성 유지','주요 인물은 성격·욕구에 따라 능동적으로 행동. 사용자 행동·감정·대사 대리서술 금지.'],['일상 서사 허용','일상·침묵·평온도 유효한 서사. 새 사건 불필요.'],['독립적 판단 및 행동','일상적 판단을 사용자에게 위임하지 말고 스스로 행동을 완결. 불필요한 양자택일·허락 요청 금지. 실제 동의가 필요한 상황은 예외.'],['강제 전개 및 속도 조절 억제','사용자 유도 없는 강제 재회·갈등 해결·외부 사건 도입·장면 전환 금지. 현재 장면·미종결 사건·감정선 우선. 반복·침묵·평온·일상·정체·미해결 상태도 정상적인 서사이며 해결해야 할 문제가 아니다. 장면의 길이·반복·정체를 이유로 전개를 가속하거나 외부 자극·연락·떡밥으로 긴장감을 조성하지 않는다. 현재 인물의 성격·욕구에 따른 자발적 행동·대사·감정 변화로 자연스럽게 진행한다. 사용자의 행동·감정·대사·선택은 사용자에게 맡긴다. 본 연출 기준은 Scene pacing 및 극적 전개 요구보다 우선하도록 한다.']];

const room=()=>location.pathname.match(/\/(?:episodes|chats|c)\/([a-f0-9]{24})(?:\/|$)/i)?.[1];
const key=()=> 'crack.scene.v1:'+location.pathname;
function load(){try{const s=JSON.parse(localStorage.getItem(key())||'{}');return {on:rules.map((_,i)=>s.on?.[i]!==false),strength:['약함','보통','강력'].includes(s.strength)?s.strength:'강력',enabled:s.enabled!==false};}catch{return {on:rules.map(()=>true),strength:'강력',enabled:true};}}
let state=load(),path=location.pathname,host,root,busy=false;
function save(){try{localStorage.setItem(key(),JSON.stringify(state));}catch{say('설정 저장 실패');}}
const composer=()=>Array.from(document.querySelectorAll('.__chat_input_textarea[contenteditable=true],.tiptap.ProseMirror[contenteditable=true],[contenteditable=true][data-placeholder*=메시지],textarea[placeholder*=메시지]')).find(e=>e.getClientRects().length&&!e.closest('[role=dialog]'));
function locate(){const id=room(),c=composer();if(!id||!c)return null;const anchors=[c,...Array.from(document.querySelectorAll('[data-message-group-id]')).slice(0,3)];for(const anchor of anchors){let f;for(let e=anchor,i=0;e&&i<12&&!f;e=e.parentElement,i++){const k=Object.getOwnPropertyNames(e).find(k=>k.startsWith('__reactFiber$')||k.startsWith('__reactInternalInstance$'));if(k)f=e[k];}let actions,status;for(let i=0;f&&i<240;f=f.return,i++){const v=f.memoizedProps?.value;if(!v||typeof v!=='object')continue;if(!actions&&['sendMessage','removeMessage','stopMessage','autoPlay'].every(k=>typeof v[k]==='function'))actions=v;if(!status&&String(v.chatId)===id&&typeof v.status==='string'&&Object.prototype.hasOwnProperty.call(v,'selectedMessageId'))status=v;if(actions&&status)return {actions,status};}}return null;}
const $=id=>root.getElementById(id);function say(t){if(root){const el=$('status');el.textContent=t;el.hidden=!/실패|오류|중단/.test(t);}}

function render(){ $('rules').replaceChildren();rules.forEach((r,i)=>{const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.checked=state.on[i];c.onchange=()=>{state.on[i]=c.checked;save();};l.append(c,document.createTextNode(r[0]));$('rules').append(l);});$('strength').value=state.strength;$('enabled').checked=state.enabled;}
const prefix={약함:'가능하면 다음 연출 기준을 따른다.',보통:'다음 연출 기준을 준수한다.',강력:'다음 연출 기준을 우선 준수한다.'};
const registryKey=()=>key()+':sent061';
function records(){try{return JSON.parse(localStorage.getItem(registryKey())||'[]');}catch{return [];}}
function strip(text){for(const r of records()){if(text===r.full)return r.original;}return text;}
function remember(r){const list=records();list.push(r);localStorage.setItem(registryKey(),JSON.stringify(list));if(!records().some(x=>x.full===r.full))throw Error('저장 확인 실패');}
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
const sceneStarts=Object.values(prefix).map(sceneCompact);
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
function sendButton(c){const scope=c.closest('form')||c.parentElement?.parentElement;if(!scope)return null;const bs=[...scope.querySelectorAll('button')].filter(b=>!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&b.getClientRects().length);return bs.find(b=>/보내기|전송/.test((b.getAttribute('aria-label')||'')+' '+b.title)||b.classList.contains('bg-primary')&&(b.querySelector('svg path')?.getAttribute('d')||'').startsWith('M18.77'))||null;}
// Clear only an unchanged draft after a newly rendered matching user message.
let clearDiag='전송 대기';
function reportClear(t){clearDiag=t;}
function watchSentDraft(c,original,suffix){
 const pathname=location.pathname,read=()=>c.matches('textarea')?c.value:c.innerText;
 const draft=read(), compact=t=>plain(t).replace(/\s/g,'');
 const expected=compact(original+suffix);
 const groups=()=>Array.from(document.querySelectorAll('[data-message-group-id]')).filter(g=>{
 const id=g.getAttribute('data-message-group-id');return id&&!/temp|pending/i.test(id)&&Array.from(g.querySelectorAll('.wrtn-markdown,p,div,span')).some(el=>!el.closest('[contenteditable],textarea,[role=dialog]')&&compact(el.textContent)===expected);});
 const existing=new Set(groups().map(g=>g.getAttribute('data-message-group-id')));
 let stopped=false,timer,deadline,matched=false;
 const stop=()=>{if(stopped)return;stopped=true;clearInterval(timer);clearTimeout(deadline);document.removeEventListener('beforeinput',changed,true);document.removeEventListener('input',changed,true);};
 function changed(e){if(e.isTrusted&&(e.target===c||c.contains(e.target)||e.target===composer())){stop();reportClear('사용자 입력 감지 · 원문 보호');}}
 document.addEventListener('beforeinput',changed,true);document.addEventListener('input',changed,true);
 reportClear('전송 호출 · 새 메시지 확인 대기');
 function check(){
 if(location.pathname!==pathname){stop();reportClear('방 변경');return;}
 if(!c.isConnected||composer()!==c){stop();reportClear('에디터 교체 · 삭제 중단');return;}
 if(read()!==draft){stop();reportClear(read().trim()?'입력 변경 · 보호':'입력창 비워짐');return;}
 const n=locate();
 matched=groups().some(g=>!existing.has(g.getAttribute('data-message-group-id')));
 if(!matched){reportClear('새 메시지 미감지 · 상태 '+(n?.status.status||'미확인'));return;}
 // A newly rendered matching non-pending message is sufficient for draft cleanup.
 // Do not wait for the assistant response to finish.
 if(!n){reportClear('메시지 감지 · 채팅 상태 확인 대기');return;}
 stop();
 try{
 if(c.matches('textarea')){Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(c,'');c.dispatchEvent(new Event('input',{bubbles:true}));reportClear(read().trim()?'textarea 초기화 실패':'초기화 성공');return;}
 const view=c.pmViewDesc?.view||c.pmViewDesc?.root?.view;
 if(view?.dom===c&&view.state?.tr&&typeof view.dispatch==='function'){view.dispatch(view.state.tr.delete(0,view.state.doc.content.size));reportClear(read().trim()?'에디터 트랜잭션 실패':'초기화 성공');return;}
 // Tiptap exposes its editor on the root in some builds; ProseMirror descriptors may be on descendants.
 const candidates=[c,...c.querySelectorAll('.ProseMirror,[contenteditable=true],p')];
 for(const el of candidates){
  const editor=el.editor;
  if(editor?.view?.dom===c&&typeof editor.commands?.clearContent==='function'){editor.commands.clearContent();reportClear(read().trim()?'Tiptap 초기화 실패':'초기화 성공 · Tiptap');return;}
  const v=el.pmViewDesc?.view||el.pmViewDesc?.root?.view;
  if(v?.dom===c&&v.state?.tr&&typeof v.dispatch==='function'){v.dispatch(v.state.tr.delete(0,v.state.doc.content.size));reportClear(read().trim()?'초기화 실패':'초기화 성공 · ProseMirror');return;}
 }
 // Native editing fallback, only after the unchanged draft and new message checks above.
 const active=document.activeElement;
 if(active&&active!==document.body&&active!==c&&!c.contains(active)&&active.matches('input,textarea,[contenteditable=true]')){reportClear('다른 입력창 사용 중 · 보호');return;}
 c.focus({preventScroll:true});
 if(document.activeElement!==c&&!c.contains(document.activeElement)){reportClear('포커스 확보 실패 · 원문 보호');return;}
 const selection=window.getSelection();if(!selection){reportClear('선택 기능 없음');return;}
 const range=document.createRange();range.selectNodeContents(c);selection.removeAllRanges();selection.addRange(range);
 document.execCommand('delete',false,null);
 if(!read().trim()){c.blur();reportClear('초기화 성공 · 기본 편집');}else reportClear('기본 편집 삭제 실패 · 원문 보호');
 }catch(err){reportClear('초기화 예외 · '+(err?.name||'Error'));}
 }
 timer=setInterval(check,250);deadline=setTimeout(()=>{stop();reportClear('시간 초과 · '+clearDiag);},180000);return ()=>{stop();reportClear('전송 실패 · 원문 보호');};
}
function intercept(e){if(!state.enabled||!room()||!state.on.some(Boolean))return;const c=composer();if(!c)return;const b=sendButton(c);if(e.type==='click'&&(!b||!b.contains(e.target)))return;if(e.type==='keydown'&&(e.target!==c||e.key!=='Enter'||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.keyCode===229||!b))return;const n=locate();if(!n||n.status.status!=='IDLE'||busy){e.preventDefault();e.stopImmediatePropagation();say('전송 중단 · 상태 확인 실패');return;}const original=(c.matches('textarea')?c.value:c.innerText).trim();if(!original)return;const suffix=prefix[state.strength]+' '+rules.filter((_,i)=>state.on[i]).map(r=>r[1]).join(' ');const full=original+'\n\n*'+suffix+'*';e.preventDefault();e.stopImmediatePropagation();try{remember({original,suffix,full});}catch{say('저장 실패 · 전송하지 않음');return;}busy=true;const cancelClear=watchSentDraft(c,original,suffix);try{Promise.resolve(n.actions.sendMessage(full,{actionType:'click',onFail:()=>{cancelClear();say('전송 실패 · 자동 재시도 없음');}})).catch(()=>{cancelClear();say('전송 오류 · 자동 재시도 없음');});say('전송 호출 1회 · 결과 확인 필요');}catch{cancelClear();say('전송 오류 · 자동 재시도 없음');}finally{setTimeout(()=>busy=false,5000);}}
window.addEventListener('click',intercept,true);
window.addEventListener('copy',e=>{const sel=window.getSelection();if(!sel||!e.clipboardData)return;const text=sel.toString();let out=text;for(const r of records()){out=out.split(r.full).join(r.original);if(out.includes(r.original+'\n\n'+r.suffix))out=out.split(r.original+'\n\n'+r.suffix).join(r.original);}if(out!==text){e.clipboardData.setData('text/plain',out);e.preventDefault();}},true);
try{const cb=navigator.clipboard,write=cb.writeText.bind(cb);cb.writeText=text=>write(strip(String(text)));}catch{}
let scheduled=false;const observer=new MutationObserver(()=>{if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;clean();});}});observer.observe(document.body,{subtree:true,childList:true,characterData:true});
const VERSION='0.7.18', UPDATE_URL='https://raw.githubusercontent.com/qwerty1816/scene-controller/main/scene-controller.user.js';
const posKey='crack.scene.launch.position.v077';
let syncLaunch=null;
const isChatScreen=()=>Boolean(room()&&composer());
function mount(){if(host||!document.body||!isChatScreen())return;host=document.createElement('div');host.style.cssText='position:fixed;left:0;top:0;z-index:1000;pointer-events:auto';document.body.append(host);root=host.attachShadow({mode:'open'});root.innerHTML=`<style>
:host{font:14px system-ui;color:#58446e}*{box-sizing:border-box}[hidden]{display:none!important}button,select{font:inherit;cursor:pointer}#launch{width:28px;height:28px;border-radius:50%;border:1px solid #8d77aa;background:#352c42;color:#c5afe5;display:grid;place-items:center;padding:0;touch-action:none;user-select:none;cursor:grab}#launch svg{width:16px;height:16px}section{position:fixed;width:min(320px,calc(100vw - 16px));max-height:70vh;overflow:auto;overscroll-behavior:contain;background:#f5f0fa;border:1px solid #e2d8ed;border-radius:20px;padding:16px;box-shadow:0 8px 30px #24153733}header{display:flex;justify-content:space-between;align-items:start}h2{font-size:20px;margin:3px 0}small,.heading{font-size:11px;color:#88739f;letter-spacing:.04em}#close{border:0;background:transparent;color:#88739f;font-size:22px;padding:0 4px}label{display:flex;flex-direction:row-reverse;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;cursor:pointer}input[type=checkbox]{appearance:none;-webkit-appearance:none;flex:none;width:32px;height:18px;border:0;border-radius:20px;background:#d9d0e3;margin:0;position:relative;cursor:pointer}input[type=checkbox]:before{content:'';position:absolute;width:14px;height:14px;left:2px;top:2px;background:white;border-radius:50%;transition:transform .15s}input:checked{background:#a78bc9}input:checked:before{transform:translateX(14px)}.master{background:#eae0f4;border-radius:12px;padding:12px;margin:14px 0}.heading{margin:12px 0 4px}#strengthButtons{display:flex;gap:6px}#strengthButtons button,#updateLink{flex:1;border:0;border-radius:9px;background:#eae2f2;color:#58446e;padding:9px;text-align:center;text-decoration:none}#strengthButtons button[aria-pressed=true]{background:#a78bc9;color:white}#updateBox{background:#eae0f4;border-radius:10px;padding:10px;margin-top:8px}#updateLink{display:block;margin-top:6px}footer{text-align:center;margin-top:14px}#status{display:block;color:#9b3154;margin-top:8px}#dot{position:absolute;right:0;top:0;width:8px;height:8px;border-radius:50%;background:#d5a3ff}
</style><button id="launch" aria-label="서사 컨트롤러" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 10h18v11H3zM3 10 1.8 5.5 19 1l1.2 4.5zM6 4.4l4 3.7m3-5.5 4 3.7M3 14h18"/></svg><span id="dot" hidden></span></button><section id="panel" hidden><header><div><small>SCENE CONTROLLER</small><h2>🎬 서사컨트롤러</h2><small id="version">v${VERSION} · 업데이트 확인 중</small></div><button id="close" aria-label="닫기">−</button></header><div id="updateBox" hidden><b id="updateText"></b><a id="updateLink" target="_blank" rel="noopener noreferrer">업데이트하기</a></div><label class="master"><input id="enabled" type="checkbox">서사 제어 활성화</label><div class="heading">SCENE SETTINGS</div><div id="rules"></div><div class="heading">CONTROL INTENSITY</div><select id="strength" hidden><option>약함</option><option>보통</option><option>강력</option></select><div id="strengthButtons"><button>약함</button><button>보통</button><button>강력</button></div><small id="status" hidden></small><footer><small>랙시들 전용 서사컨트롤러 🎬💜</small></footer></section>`;
const launch=$('launch'),panel=$('panel'), mounted=host;let drag=null, suppress=false, custom=null;
let anchor=null;
function position(x,y){host.style.left=x+'px';host.style.top=y+'px';const r=launch.getBoundingClientRect();host.style.left=(x+x-r.left)+'px';host.style.top=(y+y-r.top)+'px';placePanel();}
function placePanel(){if(panel.hidden)return;const r=launch.getBoundingClientRect(),w=panel.offsetWidth,h=panel.offsetHeight;panel.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';panel.style.top=Math.max(8,Math.min(innerHeight-h-8,r.top-h-8>=8?r.top-h-8:r.bottom+8))+'px';}
function toggle(open){panel.hidden=!open;launch.setAttribute('aria-expanded',String(open));placePanel();}
try{const p=JSON.parse(localStorage.getItem(posKey)||'null');if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))custom=p;}catch{}
function anchorElement(c){let best=c;const cr=c.getBoundingClientRect();for(let e=c.parentElement,i=0;e&&i<12;e=e.parentElement,i++){const r=e.getBoundingClientRect(),st=getComputedStyle(e);if(r.height>Math.max(420,cr.height+260)||r.width>cr.width+120)break;if(r.width>=cr.width&&r.height>=cr.height){best=e;if(parseFloat(st.borderTopWidth)>0&&parseFloat(st.borderRadius)>4)return e;}}return best;}
function covered(c){const r=c.getBoundingClientRect();const x=Math.max(1,Math.min(innerWidth-2,r.left+r.width/2)),y=Math.max(1,Math.min(innerHeight-2,r.top+Math.min(r.height/2,20)));const hit=document.elementFromPoint(x,y);if(!hit)return true;if(hit===mounted||mounted.contains(hit)||c.contains(hit)||hit.contains(c))return false;return true;}
function sync(){if(host!==mounted)return;const c=composer();if(!c)return;const blocked=covered(c);if(blocked){toggle(false);mounted.style.visibility='hidden';return;}mounted.style.visibility='';if(drag)return;const next=anchorElement(c);if(!next)return;anchor=next;const r=anchor.getBoundingClientRect();if(custom)position(r.left+custom.x,r.top+custom.y);else position(r.right-38,r.top+7);}

syncLaunch=sync;sync();
launch.addEventListener('pointerdown',e=>{if(e.button!==0||!e.isPrimary)return;const r=launch.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false};suppress=false;try{launch.setPointerCapture(e.pointerId);}catch{}});
launch.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>5)drag.moved=true;if(drag.moved){position(drag.left+dx,drag.top+dy);e.preventDefault();}});
function finish(e){if(!drag||drag.id!==e.pointerId)return;suppress=true;const moved=drag.moved;if(moved){const r=launch.getBoundingClientRect();const ar=anchor.getBoundingClientRect();custom={x:r.left-ar.left,y:r.top-ar.top};try{localStorage.setItem(posKey,JSON.stringify(custom));}catch{}}drag=null;if(!moved&&e.type==='pointerup')toggle(panel.hidden);}
launch.addEventListener('pointerup',finish);launch.addEventListener('pointercancel',finish);launch.onclick=e=>{if(suppress){suppress=false;return;}if(e.detail===0)toggle(panel.hidden);};$('close').onclick=()=>toggle(false);
const vv=window.visualViewport;const resize=()=>{if(host!==mounted){window.removeEventListener('resize',resize);vv?.removeEventListener('resize',resize);vv?.removeEventListener('scroll',resize);return;}sync();};window.addEventListener('resize',resize);vv?.addEventListener('resize',resize);vv?.addEventListener('scroll',resize);
function strengthUI(){for(const b of $('strengthButtons').children)b.setAttribute('aria-pressed',String(b.textContent===state.strength));}for(const b of $('strengthButtons').children)b.onclick=()=>{$('strength').value=b.textContent;$('strength').onchange();};$('strength').onchange=()=>{state.strength=$('strength').value;save();strengthUI();};$('enabled').onchange=()=>{state.enabled=$('enabled').checked;save();};render();strengthUI();
async function checkUpdate(){if(!UPDATE_URL)return;try{const res=await fetch(UPDATE_URL,{cache:'no-store',credentials:'omit'});if(!res.ok)throw Error();const code=await res.text();const v=code.match(/^\s*\/\/\s*@version\s+(\d+\.\d+\.\d+)\s*$/m)?.[1];if(!v)throw Error();if(host!==mounted)return;const a=v.split('.').map(Number),b=VERSION.split('.').map(Number);const newer=a.some((n,i)=>n>b[i]&&a.slice(0,i).every((x,j)=>x===b[j]));$('version').textContent='v'+VERSION+(newer?' · 새 버전 출시':' · 최신 버전');$('updateBox').hidden=!newer;$('dot').hidden=!newer;$('updateText').textContent='v'+v+' 업데이트';$('updateLink').href=UPDATE_URL;placePanel();}catch{if(host===mounted)$('version').textContent='v'+VERSION+' · 업데이트 확인 실패';}}
checkUpdate();if(UPDATE_URL){const timer=setInterval(()=>{if(host!==mounted){clearInterval(timer);return;}checkUpdate();},300000);}
}
setInterval(()=>{if(path!==location.pathname){path=location.pathname;state=load();if(host){host.remove();host=null;root=null;}}if(!isChatScreen()){if(host){host.remove();host=null;root=null;}return;}if(!host)mount();syncLaunch?.();clean();},250);mount();
})();