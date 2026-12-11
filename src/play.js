const $=q=>document.querySelector(q);
const canvas=$("#world"),ctx=canvas.getContext("2d"),back=document.createElement("canvas");
back.width=960;back.height=580;paintWorld(back);drawMineEntrance(back.getContext("2d"),480,220);ctx.imageSmoothingEnabled=false;
const storage="brit-trail-v1";
function loadGame(){try{const data=JSON.parse(localStorage.getItem(storage));if(data?.version===1&&data.hp>=0&&Array.isArray(data.items))return prepareExpedition(data)}catch{}return gameState()}
let state=loadGame(),modal="",tab="pack",selected=0,path=[],pending="",fight="",sound=false,labels=true,noticeTimer,lastHeroHit=0,lastEnemyHit=0,clock=0,face=1,ac=null,drag=null,lastTap=null,hoverTarget="",selectedTarget="",destination=null,lastLabels=-1;
const actors={scout:{x:440,y:365,hp:13},raider:{x:205,y:305,hp:19},foreman:{x:535,y:285,hp:30}};
const surfaceSites={mineGate:{x:480,y:220,name:"Старая штольня"},cache:currentSpot(state),merchant:{x:760,y:270,name:"Скупщик"},bench:{x:838,y:308,name:"Швейный стол"},chest:{x:322,y:285,name:"Сундук"},scout:{name:"Дозорный"},raider:{name:"Мародёр"}};
const underground=document.createElement("canvas");
underground.width=960;underground.height=580;
paintMine(underground);
let points=state.region==="mine"?miningSites:surfaceSites;
if (currentFloor(state.dungeon)) points = prepareDepth();
let guardUntil=-1, guardReady=0,workStart=0,nextOreStrike=0;
function onMap(id){return Object.hasOwn(points,id)}
function walkable(x, y) {
  const floor = currentFloor(state.dungeon);
  if (floor) return isOpen(floor.layout, x, y);
  return state.region === "mine" ? mineWalkable(x, y) : isWalkable(x, y);
}
for(const id in actors){if(id==="guard")continue;const actor=actors[id];actor.maxHp=actor.hp;actor.ox=actor.x;actor.oy=actor.y;if(state.kills[id])Object.assign(actor,state.kills[id],{hp:0})}
function save() {
  try {
    localStorage.setItem(storage, JSON.stringify(state));
  } catch {
    $("#latest").textContent = "Не удалось записать прогресс в этом браузере.";
  }
}
function say(t,record=true){if(record){state.log.push(t);state.log=state.log.slice(-36);$("#latest").textContent=t;save()}$("#notice").textContent=t;$("#notice").classList.add("on");clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$("#notice").classList.remove("on"),2300)}
function tone(freq,duration=.08,end=freq){if(!sound)return;try{ac??=new AudioContext();ac.resume();const osc=ac.createOscillator(),gain=ac.createGain();osc.type="triangle";osc.frequency.setValueAtTime(freq,ac.currentTime);osc.frequency.exponentialRampToValueAtTime(end,ac.currentTime+duration);gain.gain.setValueAtTime(.055,ac.currentTime);gain.gain.exponentialRampToValueAtTime(.0001,ac.currentTime+duration);osc.connect(gain);gain.connect(ac.destination);osc.start();osc.stop(ac.currentTime+duration)}catch{}}
const point=id=>actors[id]||points[id],distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const step=8,cols=120,rows=73;
const walkGrid=new Uint8Array(cols*rows);function rebuildGrid(){
  for(let n=0;n<walkGrid.length;n++)walkGrid[n]=Number(walkable(n%cols*step,Math.floor(n/cols)*step));
}
rebuildGrid();
function changeRegion(region){
  const entering=region==="mine";
  state.region=region;
  state.x=entering?160:480;
  state.y=entering?432:238;
  points=entering?miningSites:surfaceSites;
  resetScene(entering?"Ты спустился в старую штольню.":"Ты вернулся на южный тракт.");
}
function resetScene(message) {
  path=[];pending="";destination=null;fight="";selectedTarget="";hoverTarget="";
  modal="";selected=0;
  rebuildGrid();
  initMarks();
  changed(message);
}
function gridNear(x,y){const cx=Math.round(x/step),cy=Math.round(y/step);let best=-1,score=Infinity;for(let yy=Math.max(0,cy-12);yy<Math.min(rows,cy+13);yy++)for(let xx=Math.max(0,cx-12);xx<Math.min(cols,cx+13);xx++){let n=yy*cols+xx,d=(xx*step-x)**2+(yy*step-y)**2;if(walkGrid[n]&&d<score){score=d;best=n}}return best}
function route(x,y){const start=gridNear(state.x,state.y),end=gridNear(x,y);if(start<0||end<0)return null;const prev=new Int32Array(cols*rows);prev.fill(-1);prev[start]=start;const queue=[start];for(let j=0;j<queue.length&&prev[end]===-1;j++){let i=queue[j];for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){let xx=i%cols+dx,yy=Math.floor(i/cols)+dy,n=yy*cols+xx;if(xx<0||xx>=cols||yy<0||yy>=rows||!walkGrid[n]||prev[n]!==-1)continue;if(dx&&dy&&(!walkGrid[i+dx]||!walkGrid[i+dy*cols]))continue;prev[n]=i;queue.push(n)}}if(prev[end]===-1)return null;const arr=[];for(let i=end;i!==start;i=prev[i])arr.push({x:i%cols*step,y:Math.floor(i/cols)*step});return arr.reverse()}
function closePanel(){if(modal==="defeat")return;modal="";selected=0;$("#overlay").hidden=true;drawUI()}
function go(x,y,id=""){if(state.hp<=0)return;fight="";pending="";selectedTarget="";closePanel();const p=route(x,y);if(!p){path=[];destination=null;say("Отсюда не пройти.",false);return}path=p;pending=id;destination=p.at(-1)||null;if(!path.length)arrive()}
function startInteraction(id){if(!onMap(id))return;const p=point(id);go(p.x,p.y+(id==="bench"?18:15),id)}
function arrive(){destination=null;if(!pending)return;const id=pending;pending="";if(distance(state,point(id))>56){say("Подойди ближе.",false);return}if (id === "up" || id === "down") {
  travel(id);
  return;
 }
 if(id==="mineGate"||id==="mineExit"){
  changeRegion(id==="mineGate"?"mine":"surface");
  return;
 }
 if(actors[id]&&actors[id].hp>0){fight=id;guardReady=clock;guardUntil=-1;lastHeroHit=clock-.5;lastEnemyHit=clock;selectedTarget=id;say("Бой · "+points[id].name+". Клик по земле — отойти.",false);drawUI();return}workStart=clock;openPanel(id);if(id==="merchant"&&state.hp<36){state.hp=36;say("У городских ворот ты перевёл дух.");drawUI()}if(id==="chest"){
  state.visited=true;
  save();
  tone(125,.22,67);
 }
 if(id==="cache" && discover(state)){
  changed("Тайник найден. Внутри — "+goods[currentSpot(state).reward][0].toLowerCase()+".");
  tone(392,.32,880);
 }}
function strike(){if(!fight)return;const a=actors[fight];if(clock-lastHeroHit>.82){lastHeroHit=clock;const hit=weaponDamage(state);a.hp=Math.max(0,a.hp-hit);tone(138,.07,75);if(a.hp<=0){const id=fight;state.visited=true;if(id!=="guard")state.kills[id]={x:a.x,y:a.y};fight="";save();say("Повержен "+points[id].name.toLowerCase()+". Можно осмотреть вещи.");openPanel(id);return}}
 if(clock-lastEnemyHit>enemyDelay(fight)){lastEnemyHit=clock;const defense=(wearing(state,"jade")?2:0)+(wearing(state,"vest")?1:0);
 const incoming={scout:3,raider:6,foreman:10,guard:3+Math.floor(state.dungeon.depth/5)}[fight];
 if(clock<=guardUntil){say("Блок! Удар пришёлся в защиту.",false);tone(460,.09,200)}
 else state.hp=Math.max(0,state.hp-Math.max(1,incoming-defense));
 save();drawHUD();if(!state.hp){fight="";pending="";path=[];save();openPanel("defeat")}}}
function enemyDelay(id){return {scout:1.05,raider:1.55,foreman:1.85,guard:1.6}[id]}
function isFallen(role) {
  return role === "guard" ? actors.guard.hp === 0 : !!state.kills[role];
}
function styleFor(role){
 const owner=role==="guard"?guardOwner():role;
 const gear=belongs(state,role==="hero"?"equipped":owner);const slot=k=>gear.find(i=>goods[i.kind][2]===k)?.kind||"";return {role,torso:slot("body"),weapon:slot("hand"),head:slot("head"),bag:!!slot("belt"),pants:!!slot("legs"),boots:!!slot("feet"),facing:role==="hero"?face:-1,moving:role==="hero"?!!path.length:!!actors[role]?.moving,attacking:!!fight&&(role==="hero"||fight===role)&&clock-(role==="hero"?lastHeroHit:lastEnemyHit)<.28,dead:role==="hero"?state.hp<=0:isFallen(role)}}
function drawHUD(){let pc=$("#portrait").getContext("2d");pc.clearRect(0,0,52,55);drawPerson(pc,27,51,styleFor("hero"),0);$("#hptext").textContent="Здоровье "+state.hp+" / 36";$("#hpbar").style.width=(state.hp/36*100)+"%";$("#money").textContent=state.money;$("#skill").textContent=state.skill;$("#latest").textContent=state.log.at(-1);$("#place").textContent=state.dungeon.depth ? "Штольня · этаж "+state.dungeon.depth : state.region==="mine"?"Старая штольня":state.x<160?"Берег реки":state.x>680?"Южные ворота":state.x<370?"Старый дом":"Южный тракт"}
function initMarks(){canvas.setAttribute("aria-label",state.region==="mine"?"Игровая карта старой штольни":"Игровая карта окраины Брита");$("#marks").replaceChildren();for(const id of Object.keys(points)){const b=document.createElement("button");b.className="mark"+(actors[id]?" enemy":"");b.dataset.target=id;b.onclick=()=>startInteraction(id);$("#marks").append(b)}}
function paintMarks(){document.querySelectorAll(".mark").forEach(b=>{const id=b.dataset.target,p=point(id),dead=isFallen(id);b.hidden=id==="cache"&&!state.clue;b.style.left=p.x/9.6+"%";b.style.top=(p.y-(dead?12:id==="bench"?24:id==="chest"?29:48))/5.8+"%";const label=dead?"Тело · "+points[id].name:points[id].name;if(b.textContent!==label)b.textContent=label;b.classList.toggle("faded",!labels&&hoverTarget!==id)})}
function ring(x,y,r,c){ctx.strokeStyle=c;ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(x,y,r,r*.44,0,0,Math.PI*2);ctx.stroke()}
function renderFrame(){
 const below=state.region==="mine";
 ctx.drawImage(below?underground:back,0,0);
 if(!below)drawEffects(ctx,clock,state);else if(!state.dungeon.depth)drawMineLighting(ctx,clock);if(destination)ring(destination.x,destination.y,8,"#efcf80");
 const objs=[{y:state.y,run:()=>{
   ring(state.x,state.y,11,guardUntil>clock?"#89cfe7":"#efdb9c");
   drawPerson(ctx,Math.round(state.x),Math.round(state.y),styleFor("hero"),clock);
 }}];
 const chest=below?points.vault:points.chest;
 if(chest)objs.push({y:chest.y,run:()=>drawChest(ctx,chest.x,chest.y,below?state.mine.locker:modal==="chest")});
 if(!below)objs.push({y:270,run:()=>drawPerson(ctx,760,270,{role:"merchant",facing:-1},clock)});
 for(const id in actors){if(!onMap(id))continue;const a=actors[id];objs.push({y:a.y,run:()=>{if(id===fight||id===selectedTarget)ring(a.x,a.y,12,"#d07a56");drawPerson(ctx,Math.round(a.x),Math.round(a.y),styleFor(id),clock);if(id===fight){ctx.fillStyle="#332820";ctx.fillRect(a.x-14,a.y-49,28,3);ctx.fillStyle="#c86d53";ctx.fillRect(a.x-14,a.y-49,28*Math.max(0,a.hp)/a.maxHp,3)}}})}
 objs.sort((a,b)=>a.y-b.y).forEach(o=>o.run());if(!below)paintFront(ctx,state.x,state.y);
 if(below&&wearing(state,"lantern")){
   const light=ctx.createRadialGradient(state.x,state.y-20,2,state.x,state.y-20,95);
   light.addColorStop(0,"#ffcc6b55");light.addColorStop(1,"#ffcc6b00");
   ctx.fillStyle=light;ctx.fillRect(state.x-95,state.y-115,190,190);
 }
 if(clock-lastLabels>.05){paintMarks();updateActionMeter();lastLabels=clock}}
let previous=performance.now();function loop(time){const dt=Math.min(.50,(time-previous)/1000);previous=time;clock+=dt;
 if(state.hp>0){for(const id in actors){const a=actors[id];a.moving=false;if(id==="guard"||!onMap(id)||a.hp<=0||fight===id||pending===id)continue;const wave=clock*.46+(id==="scout"?0:2),nx=a.ox+Math.sin(wave)*(id==="scout"?22:13),ny=a.oy+Math.sin(wave)*6;if(walkable(nx,ny)){a.moving=Math.abs(Math.cos(wave))>.2;a.x=nx;a.y=ny}}
 if(path.length){let budget=dt*(wearing(state,"swift")?140:100);while(path.length&&budget>0){const p=path[0],d=distance(state,p);if(Math.abs(p.x-state.x)>1)face=p.x>=state.x?1:-1;if(d<=budget){state.x=p.x;state.y=p.y;path.shift();budget-=d}else{state.x+=(p.x-state.x)*budget/d;state.y+=(p.y-state.y)*budget/d;budget=0}}if(!path.length){save();drawHUD();arrive()}}
 strike()}renderFrame();requestAnimationFrame(loop)}
function mousePos(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*960/r.width,y:(e.clientY-r.top)*580/r.height}}
function pick(p){return Object.keys(points).filter(id=>{if(id==="cache"&&!state.clue)return false;const o=point(id);return Math.abs(o.x-p.x)<(id==="bench"?31:20)&&p.y>=o.y-43&&p.y<=o.y+7}).sort((a,b)=>point(b).y-point(a).y)[0]}
canvas.onpointermove=e=>{hoverTarget=pick(mousePos(e))||"";canvas.style.cursor=hoverTarget?"pointer":"crosshair"};
canvas.onclick=e=>{const p=mousePos(e),id=pick(p);if(!id){go(p.x,p.y);return}if(actors[id]?.hp>0&&selectedTarget!==id){selectedTarget=id;say(points[id].name+" · ещё один клик для атаки",false);return}startInteraction(id)};
