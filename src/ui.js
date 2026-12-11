function el(tag,cls="",text=""){const node=document.createElement(tag);node.className=cls;node.textContent=text;return node}
function button(label,fn,cls=""){const b=el("button",cls,label);b.onclick=fn;return b}
function itemNode(i){const b=el("button","item"+(i.id===selected?" sel":""));b.type="button";b.dataset.id=i.id;b.title=itemName(i);b.setAttribute("aria-label",itemName(i));b.style.left=i.x+"%";b.style.top=i.y+"%";b.style.zIndex=i.z;const img=new Image();img.src=iconURL(i.kind,i.q);img.draggable=false;b.append(img);b.onpointerdown=e=>beginDrag(e,i);b.onclick=e=>{if(e.detail===0)choose(i)};return b}
function surface(owner,wood=false){const area=el("div","surface"+(wood?" wood":""));area.dataset.owner=owner;const items=belongs(state,owner);if(!items.length)area.append(el("span","empty",owner==="pack"?"Рюкзак пуст":"Пусто"));for(const i of items)area.append(itemNode(i));return area}
function inspectable(owner){return owner==="pack"||owner==="equipped"||owner===modal}
function choose(i){selected=i.id;drawUI()}
function changed(message){save();drawUI();if(message)say(message)}
function transferTo(i,to,x,y){const err=transfer(state,i,to,x,y);if(err){say(err,false);return}tone(220,.04,150);selected=i.id;changed()}
function beginDrag(e,i){if(e.button!==0)return;e.preventDefault();e.stopPropagation();drag={i,ox:e.clientX,oy:e.clientY,ghost:null,pid:e.pointerId}}
document.addEventListener("pointermove",e=>{if(!drag||drag.pid!==e.pointerId)return;if(Math.hypot(e.clientX-drag.ox,e.clientY-drag.oy)>4&&!drag.ghost){drag.ghost=new Image();drag.ghost.className="ghost";drag.ghost.src=iconURL(drag.i.kind,drag.i.q);document.body.append(drag.ghost)}if(drag.ghost){drag.ghost.style.left=e.clientX+"px";drag.ghost.style.top=e.clientY+"px"}});
document.addEventListener("pointercancel",()=>{drag?.ghost?.remove();drag=null});
document.addEventListener("pointerup",e=>{if(!drag||drag.pid!==e.pointerId)return;const {i,ghost}=drag;drag=null;if(ghost){ghost.remove();const drop=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-owner]");if(!drop||!inspectable(i.owner))return;const r=drop.getBoundingClientRect(),to=drop.dataset.owner;transferTo(i,to,Math.min(92,Math.max(8,100*(e.clientX-r.left)/r.width)),Math.min(89,Math.max(11,100*(e.clientY-r.top)/r.height)));return}
 const now=performance.now(),dbl=lastTap?.id===i.id&&now-lastTap.time<380;lastTap={id:i.id,time:now};if(dbl&&i.owner!=="pack"&&i.owner!=="equipped"){transferTo(i,"pack");return}if(dbl&&i.owner==="pack"&&goods[i.kind][2]){equip(state,i);changed("Надето · "+itemName(i));return}choose(i)});
function renderActions(){const div=$("#actions");div.replaceChildren();const i=state.items.find(i=>i.id===selected&&inspectable(i.owner));if(!i){div.append(el("div","itemnote",tab==="pack"?"Выбери вещь для осмотра.":"Выбери предмет экипировки."));return}
 div.append(el("b","",itemName(i)));
 const info=(i.kind==="blade"?"Урон · "+[9,11,14][i.q]:bonuses[i.kind]) || (i.kind==="pouch" ? "Вместимость · "+bagCapacity(i) : "");
 div.append(el("div","itemnote", [info, "Цена · "+price(i)].filter(Boolean).join("　")));const opts=el("div","act");if(i.owner==="equipped")opts.append(button("Снять",()=>{position(state,i,"pack");tab="pack";changed()}));
 if(i.owner==="pack"&&goods[i.kind][2])opts.append(button("Надеть",()=>{equip(state,i);changed("Надето · "+itemName(i))}));
 if(i.kind==="pouch"&&["pack","equipped"].includes(i.owner))opts.append(button("Открыть",()=>openPanel("pocket-"+i.id)));
 if(i.kind==="pouch"&&!i.reinforced&&["pack","equipped"].includes(i.owner)&&belongs(state,"pack").some(it=>it.kind==="clasp")){
   opts.append(button("Установить пряжку",()=>{if(reinforce(state,i))changed("Сумка усилена. Вместимость · "+bagCapacity(i));}));
 }
 if(i.owner!=="pack"&&i.owner!=="equipped")opts.append(button("В рюкзак",()=>{tab="pack";transferTo(i,"pack")}));
 if(i.owner==="pack"&&(modal==="chest"||modal==="cache"||(modal==="vault"&&state.mine.locker)||modal.startsWith("pocket-")||state.kills[modal]))opts.append(button("Положить",()=>transferTo(i,modal)));
 div.append(opts)}
function equipment(owner="equipped"){
 const box=el("div","inventory-list");
 for(const i of belongs(state,owner)){const b=button(itemName(i),()=>choose(i),"row");b.style.cssText="width:100%;margin-bottom:3px;text-align:left";const img=new Image();img.src=iconURL(i.kind,i.q);b.prepend(img);box.append(b)}return box}
function openPanel(id){
 if (id === "guard") {
   id = guardOwner();
   tab = "pack";
 }
 packList=false;modal=id;selected=0;if(["chest","scout","raider","foreman","cache","vault"].includes(id)||id.startsWith("pocket-"))tab="pack";drawUI()}
function renderPanel(){const box=$("#overlay"),c=$("#content");box.hidden=!modal;if(!modal)return;c.replaceChildren();$("#close").hidden=modal==="defeat";const titles={foreman:"Тело штейгера",vault:"Ящик штейгера",forge:"Старый горн",copperVein:"Медная жила",ironVein:"Железная жила",cache:"Тайник · "+currentSpot(state).name,rest:"Остаться до утра?",merchant:"Лавка скупщика",bench:"Швейный стол",chest:"Деревянный сундук",scout:"Тело дозорного",raider:"Тело мародёра",help:"Управление",journal:"Путевой журнал",restart:"Начать заново?",defeat:"Ты пал в бою"};$("#modalTitle").textContent=titles[modal]||"Поясная сумка";
 if (modal === "shaft") {
   $("#modalTitle").textContent = "Шахтный подъёмник";
   shaftPanel(c);
   return;
 }
 if (modal.startsWith("guard:")) {
   $("#modalTitle").textContent = "Вещи смотрителя";
   c.append(surface(modal,true), el("p","note","Забери вещи двойным кликом. При новом спуске незакреплённый этаж сменится."));
   return;
 }
 if(modal==="forge"){forgePanel(c);return}
 if(modal==="copperVein"||modal==="ironVein"){veinPanel(c,modal==="ironVein"?"iron":"copper");return}
 if(modal==="vault"&&!state.mine.locker){lockedPanel(c);return}
 if(["chest","scout","raider","foreman","cache","vault"].includes(modal)||modal.startsWith("pocket-")){c.append(surface(modal,true));const bag=state.items.find(i=>"pocket-"+i.id===modal);c.append(el("p","sub",bag?("Занято "+belongs(state,modal).length+" из "+bagCapacity(bag)+" мест."):"Перетащи вещь в рюкзак или забери двойным кликом."));return}
 if(modal==="rest"){
  c.append(el("p","note","К утру придёт новый дозор. Оставленная на телах добыча и содержимое тайника исчезнут. Вещи в рюкзаке, на герое и в доме сохранятся."));
  c.append(button("Встретить новый день", restUntilMorning,"primary"),button("Назад",()=>openPanel("merchant")));
  return;
 }
 if(modal==="merchant"){
  const spare=button("Купить кирку · 4 монеты",()=>{
    if(state.money<4)return;
    state.money-=4;addToPack(state,"pick");changed("Куплена шахтёрская кирка.");
  });
  spare.disabled=state.money<4;c.append(spare);
  if(state.visited) c.append(button("Ночлег до утра",()=>openPanel("rest"),"overnight"));
  c.append(el("div","sub","Скупщик осматривает твой рюкзак."));const items=belongs(state,"pack");for(const i of items){const row=el("div","row"),img=new Image();img.src=iconURL(i.kind,i.q);const b=button("Продать · "+price(i),()=>{if(sell(state,i)){tone(720,.12,1120);changed("Продано · "+itemName(i)+" (+"+price(i)+")")}else say("Сначала опустоши сумку.",false)});row.append(img,el("span","",itemName(i)),b);c.append(row)}if(!items.length)c.append(el("p","note","Пока нечего продать."));const b=button("Купить материалы · 6 монет",()=>{if(buy(state)){changed("Куплено: две кожи и нить.");tone(480,.08,320)}},"primary");b.disabled=state.money<6;c.append(b,el("p","sub","В комплекте две кожи и одна нить."));return}
 if(modal==="bench"){const [ordinary,exceptional,perfect]=odds(state);const pack=belongs(state,"pack"),skin=pack.filter(i=>i.kind==="leather").length,n=pack.filter(i=>i.kind==="thread").length;const img=new Image();img.style.cssText="width:54px;height:54px;float:right;image-rendering:pixelated";img.src=iconURL("pouch",1);c.append(img,el("h3","","Поясная сумка"),el("p","note","Кожа "+skin+"/2 · Нить "+n+"/1"),el("p","sub","Обычная · "+ordinary+"%　 Exceptional · "+exceptional+"%　 Perfect · "+perfect+"%"),el("p","sub","Качество определяет вместимость: 3, 4 или 5 мелких вещей."));const b=button("Сшить сумку",()=>{const freshClue=!state.clue;const i=craft(state);if(i){if(freshClue)state.log.push("Мастер оставил записку. "+currentSpot(state).hint);tone(522,.18,784);changed("Сшита "+itemName(i)+". Шитьё +1.")}},"primary");b.disabled=skin<2||n<1;c.append(b);if(state.result)c.append(el("div","outcome","Последняя работа · "+state.result));
 if(!state.clue)c.append(el("p","note","Мастер делится слухами с теми, кто умеет шить."));
 if(wearing(state,"thimble"))c.append(el("p","note","Золотой напёрсток даёт +10 п. п. к шансу Perfect."));
 return}
 if(modal==="restart"){c.append(el("p","note","Текущее сохранение будет заменено. Ты вернёшься к воротам с начальным снаряжением."),button("Новая игра",resetGame),button("Продолжить",closePanel));return}
 if(modal==="journal"){for(const line of state.log.slice().reverse())c.append(el("div","entry",line));return}
 if(modal==="defeat"){c.append(el("p","note","Стража подберёт тебя у дороги. Помощь стоит до трёх монет. Снаряжение останется при тебе."),button("Вернуться к воротам",recoverAtGate,"primary"));return}
 const guide=el("div","guide");for(const line of ["В старой штольне выбери спуск на этаж 1. Вниз ведёт новая выработка, вверх — знакомая. Закрепи этаж после боя, чтобы вернуться к нему.","Клик по земле — идти. Клик по подписи — подойти. На фигурке врага второй клик начинает бой. Чтобы отойти, кликни по дороге.","Вещи в сундуке можно сдвигать. Перетащи находку в рюкзак или забери двойным кликом. Выбери вещь, чтобы надеть её.","Вернись к скупщику, чтобы продать добычу и восстановить здоровье. За соседним столом можно шить.","Игра сохраняется в этом браузере. Esc закрывает окно."])guide.append(el("p","",line));const a=el("a","","Скачать игру для браузера");a.href=location.href;a.download="Okraina-Brita.html";guide.append(a);guide.append(el("p",""),button("Начать заново",()=>openPanel("restart")));c.append(guide)}
function resetGame(){state=gameState();save();location.reload()}
function restUntilMorning(){
 if(modal!=="rest"||!state.visited)return;
 advanceDay(state);
 for (const [id,actor] of Object.entries(actors)){
   actor.x=actor.ox;
   actor.y=actor.oy;
   actor.hp=actor.maxHp;
 }
 points.cache=currentSpot(state);
 modal="";
 selectedTarget="";
 tab="pack";
 selected=0;
 paintMarks();
 changed("День "+state.day+". На тракте снова слышны шаги.");
}
function renderTrail(){
 $("#day").textContent="День "+state.day;
 const trail=$("#trail");
 trail.replaceChildren();
 if(fight){combatPanel(trail);return}
 if(state.region==="mine"){miningTrail(trail);return}
 const heading=state.found?"Тайник открыт":state.clue?"Записка мастера":"Слухи у ворот";
 const message=state.found?"Скупщик у ворот предлагает ночлег. Утром на тракте появится новый дозор.":state.clue?currentSpot(state).hint:"Сшей поясную сумку. Говорят, у мастера есть наводка на тайник.";
 trail.append(el("small","",heading),el("div","sub",message));
 if(state.clue && !state.found)trail.append(button("Искать тайник",()=>startInteraction("cache")));
 if(state.found)trail.append(button("К скупщику",()=>startInteraction("merchant")));
}
let packList=false;
function drawUI(){
 drawHUD();
 renderTrail();
 const toggle=$("#listToggle");
 toggle.hidden=tab!=="pack"||!belongs(state,"pack").length;
 toggle.textContent=packList?"Раскладка":"Список";
 toggle.onclick=()=>{packList=!packList;drawUI()};
 document.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));$("#bagarea").replaceChildren(tab==="equipped"?equipment():packList&&!toggle.hidden?equipment("pack"):surface("pack"));renderPanel();renderActions()}
$("#close").onclick=closePanel;$("#guide").onclick=()=>{if(state.hp>0)modal==="help"?closePanel():openPanel("help")};$("#journal").onclick=()=>{if(state.hp>0)modal==="journal"?closePanel():openPanel("journal")};$("#audio").onclick=()=>{sound=!sound;$("#audio").textContent=sound?"♪":"♫";$("#audio").setAttribute("aria-label",sound?"Выключить звук":"Включить звук");tone(440,.1,660);say(sound?"Звук включён":"Звук выключен",false)};
$("#labels").onclick=()=>{labels=!labels;$("#labels").textContent="Подписи · "+(labels?"вкл":"выкл");paintMarks()};document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{tab=b.dataset.tab;selected=0;drawUI()});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closePanel()});
document.addEventListener("visibilitychange",()=>{if(document.hidden)save()});if(state.hp<=0)modal="defeat";
document.addEventListener("keydown",event=>{
 if(event.code==="Space"&&fight){event.preventDefault();raiseGuard()}
});
initMarks();drawUI();requestAnimationFrame(loop);
