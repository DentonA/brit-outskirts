function toolButton(name, action) {
  return button(name,action,"primary");
}
function labeledArt(kind, heading, subtitle) {
  const row=el("div","craft-intro");
  const img=new Image();
  img.src=iconURL(kind);
  const text=el("div");
  text.append(el("h3","",heading),el("div","sub",subtitle));
  row.append(img,text);
  return row;
}
function swingPosition() {
  return (1-Math.cos((clock-workStart)*3.1))/2;
}
function richBand() {
  return wearing(state,"lantern") ? [0.48,0.87] : [0.59,0.79];
}
function updateActionMeter() {
  const pointer=$("#swingPointer");
  if(pointer){
    pointer.style.left=(swingPosition()*100)+"%";
    $("#oreStrike").disabled=clock<nextOreStrike;
  }
  if(!fight)return;
  const guard=$("#guardButton");
  if(!guard)return;
  guard.disabled=clock<guardReady;
  const phase=(clock-lastEnemyHit)/enemyDelay(fight);
  $("#enemyWindup").style.width=Math.min(100,phase*100)+"%";
  $("#windupText").textContent=clock<=guardUntil?"Ты держишь блок":phase>.65?"Замах!":"Противник готовит удар";
}
function raiseGuard() {
  if(!fight || clock<guardReady)return;
  guardUntil=clock+0.74;
  guardReady=clock+1.35;
  tone(190,.08,265);
  updateActionMeter();
}
function combatPanel(panel) {
  panel.append(el("small","","Бой · "+points[fight].name));
  const wind=el("div","sub","Противник готовит удар");wind.id="windupText";
  const bar=el("div","windup"),fill=el("i");fill.id="enemyWindup";bar.append(fill);
  const guard=toolButton("Блок · пробел",raiseGuard);
  guard.id="guardButton";
  panel.append(wind,bar,guard,el("div","sub","Блокируй в конце замаха. Клик по земле прерывает бой."));
}
function veinPanel(panel,kind) {
  const info=kind==="iron"?"В серой породе видны жилки железа.":"Сквозь породу проступает красноватая медь.";
  panel.append(labeledArt(kind,goods[kind][0],info));
  if(!wearing(state,"pick")) {
    const pick=belongs(state,"pack").find(i=>i.kind==="pick");
    if(pick){
      panel.append(toolButton("Взять кирку в руку",()=>{equip(state,pick);changed("Кирка в руке.")}));
    }else if(!state.mine.loanTaken){
      panel.append(el("p","note","У стены прислонена старая кирка."),toolButton("Поднять кирку",()=>{
        if(state.mine.loanTaken)return;
        state.mine.loanTaken=true;
        equip(state,addToPack(state,"pick"));
        changed("Подобрана шахтёрская кирка.");
      }));
    }else{
      panel.append(el("p","note","Нужна кирка. Ещё одну носит штейгер, а скупщик продаёт запасные."));
    }
    return;
  }
  panel.append(el("p","sub","Осталось участков породы · "+oreStock(state)[kind]));
  if(!oreStock(state)[kind]){panel.append(el("p","note","После ночлега можно будет работать дальше."));return}
  const meter=el("div","swing-meter"),zone=el("i","rich-zone"),needle=el("i","swing-pointer");
  const [left,right]=richBand();
  zone.style.left=left*100+"%";zone.style.width=(right-left)*100+"%";
  needle.id="swingPointer";meter.append(zone,needle);
  const strikeOre=toolButton("Ударить киркой",()=>{
      if(clock<nextOreStrike)return;
      const pos=swingPosition(),count=extractOre(state,kind,pos>=left&&pos<=right);
      if(!count)return;
      workStart=clock;nextOreStrike=clock+0.24;
      tone(180,.13,count===2?610:300);
      changed((count===2?"Точное попадание! ":"")+goods[kind][0]+" ×"+count+" в рюкзаке.");
    });
  strikeOre.id="oreStrike";
  strikeOre.disabled=clock<nextOreStrike;
  panel.append(el("p","note","Ударь в золотом секторе, чтобы получить два куска руды за один удар."),meter,strikeOre);
}
function forgePanel(panel) {
  const [ordinary,exceptional,perfect]=smithOdds(state);
  panel.append(el("p","sub","Кузнечное дело · "+state.mine.smithing));
  for (const [kind,recipe] of Object.entries(forgeRecipes)) {
    const cost=Object.entries(recipe.cost).map(([k,n])=>goods[k][0]+" "+belongs(state,"pack").filter(i=>i.kind===k).length+"/"+n).join(" · ");
    panel.append(labeledArt(kind,goods[kind][0],cost));
    const note=kind==="blade"?"Урон по качеству · 9 / 11 / 14. Обычный "+ordinary+"%, Exceptional "+exceptional+"%, Perfect "+perfect+"%.":"Усиливает поясную сумку. Выбери сумку, чтобы установить пряжку.";
    const action=toolButton(recipe.name,()=>{
      const item=smith(state,kind);
      if(item){tone(285,.12,585);changed("Готово · "+itemName(item)+". Кузнечное дело +1.");}
    });
    action.disabled=!forgeMaterials(state,kind);
    panel.append(el("p","note",note),action);
  }
}
function lockedPanel(panel){
  panel.append(el("p","note","На замке выбита кирка. Похоже, хозяин ящика всё ещё где-то в шахте."),
    toolButton("Открыть ключом",()=>{
      if(unlockVault(state)){tone(330,.22,720);changed("Ключ повернулся. Крышка ящика открыта.");}
      else say("Подходящего ключа при себе нет.",false);
    }));
}
function miningTrail(panel) {
  const floor = currentFloor(state.dungeon);
  if (floor) return depthTrail(panel, floor);
  panel.append(button("Спуститься на этаж 1", () => travel("down"), "primary"),
    button("Подъёмник и этажи", () => openPanel("shaft")));
  panel.append(el("small","","Шахтёрская артель"),el("div","sub","Кузнечное дело · "+state.mine.smithing));
  if (!state.mine.loanTaken)panel.append(el("p","note","У жилы оставили кирку. От рельсов к ней ведут медные сколы."));
  else if(!state.mine.smithing)panel.append(el("p","note","Горн ещё горяч. Для первого тесака понадобятся две железные руды и одна медная."));
  else panel.append(el("p","note",state.mine.locker?"У скупщика можно продать руду и готовые изделия.":"На запертом ящике стоит клеймо штейгера."));
}
function recoverAtGate(){
  if(state.hp>0)return;
  const fare=Math.min(3,state.money);
  state.money-=fare;
  state.hp=36;
  state.dungeon.depth=0;
  state.region="surface";state.x=650;state.y=360;
  state.log.push("Стража доставила тебя к воротам. Плата за помощь · "+fare+".");
  save();location.reload();
}
