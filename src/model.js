"use strict";
const goods={
 knife:["Нож",3,"hand"],machete:["Мачете",9,"hand"],tunic:["Дорожная туника",2,"body"],vest:["Зелёный жилет",4,"body"],shirt:["Льняная рубаха",3,"body"],boots:["Сапоги",2,"feet"],pants:["Штаны",2,"legs"],scarf:["Красный платок",3,"head"],brooch:["Латунная брошь",8],mug:["Оловянная кружка",1],leather:["Кожа",2],thread:["Нить",1],pouch:["Поясная сумка",5,"belt"]
};
const qualities=["Обычная","Exceptional","Perfect"];
function gameState(){const s={version:1,next:1,items:[],money:0,skill:0,hp:36,x:650,y:360,kills:{},log:["Ты вышел за юго-западные ворота."],result:"",z:0};
 for(const [kind,x,y] of [["brooch",54,49],["leather",23,66],["leather",35,72],["thread",75,36],["mug",49,44]]) makeItem(s,kind,"chest",x,y);
 for(const k of ["knife","tunic","pants","boots"])makeItem(s,k,"equipped");
 for (const role of ["scout","raider"]) outfit(s,role);
 return prepareExpedition(s)}
function makeItem(s,kind,owner,x=0,y=0,q=0){const id=s.next++,item={id,kind,owner,x,y,q,z:++s.z};s.items.push(item);return item}
function belongs(s,owner){return s.items.filter(i=>i.owner===owner)}
function price(i){if(i.kind==="blade")return [12,16,24][i.q];return i.kind==="pouch"?[5,7,10][i.q]:goods[i.kind][1]}
function itemName(i){return goods[i.kind][0]+(["pouch","blade"].includes(i.kind)?" · "+qualities[i.q]:"")+(i.reinforced?" · с пряжкой":"")}
function position(s,item,owner,x,y) {
  if (x==null || y==null) {
    const others=belongs(s,owner).filter(i=>i.id!==item.id);
    let farthest=-1;
    for (let row=0; row<3; row++) {
      for (let column=0; column<4; column++) {
        const left=14+column*24, top=19+row*31;
        const clearance=others.reduce((minimum,other)=>
          Math.min(minimum,Math.hypot((left-other.x)*2.1,(top-other.y)*1.6)),Infinity);
        if (clearance>farthest) {
          x=left;
          y=top;
          farthest=clearance;
        }
        if (farthest>=44) break;
      }
      if (farthest>=44) break;
    }
  }
  Object.assign(item,{owner,x,y,z:++s.z});
}
function transfer(s,item,owner,x,y){
 if(owner.startsWith("guard:") && owner!==item.owner)return "Вещи в выработке могут пропасть. Оставь их в доме.";
 if(owner.startsWith("pocket-")){const bag=s.items.find(i=>"pocket-"+i.id===owner);
 if(!bag||!["pack","equipped"].includes(bag.owner))return "Сумка недоступна.";
 if(!["brooch","thread","leather","knife","scarf","mug","thimble","jade","key","clasp"].includes(item.kind))return "Сюда помещаются только мелкие вещи.";
 if(item.owner!==owner&&belongs(s,owner).length>=bagCapacity(bag))return "Сумка полна."}
 if(item.owner!==owner && ["scout","raider","foreman","cache"].includes(owner)) item.stored=true;
 position(s,item,owner,x,y);return ""}
function equip(s,item){const slot=goods[item.kind][2];if(!slot||item.owner!=="pack")return false;
 const old=belongs(s,"equipped").find(i=>goods[i.kind][2]===slot);if(old)position(s,old,"pack");item.owner="equipped";return true}
function sell(s,item){if(!item||item.owner!=="pack"||belongs(s,"pocket-"+item.id).length)return false;s.money+=price(item);item.owner="sold";return true}
function buy(s){if(s.money<6)return false;s.money-=6;for(const k of ["leather","leather","thread"]){const item=makeItem(s,k,"stock");position(s,item,"pack")}return true}
function craft(s,roll=Math.random()){
 const pack=belongs(s,"pack"),skin=pack.filter(i=>i.kind==="leather"),spool=pack.find(i=>i.kind==="thread");if(skin.length<2||!spool)return null;
 [skin[0],skin[1],spool].forEach(i=>i.owner="used");const [ordinary,exceptional]=odds(s);
 const q=roll*100<ordinary ? 0 : roll*100<ordinary+exceptional ? 1 : 2;
 s.clue=true;
 s.visited=true;
 s.skill++;const bag=makeItem(s,"pouch","new",0,0,q);position(s,bag,"pack");s.result=itemName(bag);return bag}
