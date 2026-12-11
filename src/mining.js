Object.assign(goods, {
  pick: ["Шахтёрская кирка", 4, "hand"],
  copper: ["Медная руда", 2],
  iron: ["Железная руда", 4],
  key: ["Ключ штейгера", 2],
  clasp: ["Медная пряжка", 6],
  blade: ["Кованый тесак", 12, "hand"],
  lantern: ["Штольневой фонарь", 20, "light"]
});
Object.assign(bonuses, {
  pick: "Надень кирку, чтобы добывать руду. Урон · 4.",
  iron: "Для тесака нужны две железные руды и одна медная.",
  copper: "У горна из меди куют пряжки и клинки.",
  clasp: "Поставь пряжку на свою поясную сумку, чтобы добавить одно место.",
  key: "На головке выбиты инициалы штейгера.",
  lantern: "Освещает породу. При добыче легче попасть по жиле."
});
const miningSites = {
  mineExit: {x:160,y:412,name:"На поверхность"},
  copperVein: {x:390,y:350,name:"Медная жила"},
  ironVein: {x:698,y:225,name:"Железная жила"},
  forge: {x:660,y:408,name:"Старый горн"},
  foreman: {name:"Штейгер"},
  vault: {x:813,y:262,name:"Ящик штейгера"}
};
const forgeRecipes = {
  clasp: {name:"Выковать пряжку", cost:{copper:2}},
  blade: {name:"Выковать тесак", cost:{iron:2,copper:1}}
};
function prepareMine(s) {
  if (!s.mine) {
    s.mine={smithing:0, copper:4, iron:3, locker:false, loanTaken:false};
    outfit(s,"foreman");
  }
  s.region ??= "surface";
  s.dungeon ??= createDungeon();
  return s;
}
function addToPack(s,kind,quality=0) {
  const item=makeItem(s,kind,"new",0,0,quality);
  position(s,item,"pack");
  return item;
}
function bagCapacity(bag) {
  return 3+bag.q+(bag.reinforced?1:0);
}
function weaponDamage(s) {
  const hand=belongs(s,"equipped").find(i=>goods[i.kind][2]==="hand");
  if (!hand) return 2;
  if (hand.kind==="blade") return [9,11,14][hand.q];
  return {knife:5,machete:8,pick:4}[hand.kind]??2;
}
function oreStock(s) {
  return currentFloor(s.dungeon)?.ore ?? s.mine;
}
function miningRules(s,kind) {
  if (!wearing(s,"pick")) return "Возьми кирку в руку.";
  if (!oreStock(s)[kind]) return "Жила исчерпана до следующего утра.";
  return "";
}
function extractOre(s,kind,precise) {
  if(miningRules(s,kind)) return 0;
  oreStock(s)[kind]--;
  s.visited=true;
  const count=precise?2:1;
  for(let n=0;n<count;n++) addToPack(s,kind);
  return count;
}
function forgeMaterials(s,kind) {
  const pack=belongs(s,"pack");
  const materials=[];
  for(const [type,needed] of Object.entries(forgeRecipes[kind].cost)){
    const stock=pack.filter(i=>i.kind===type).slice(0,needed);
    if(stock.length<needed) return null;
    materials.push(...stock);
  }
  return materials;
}
function smithOdds(s) {
  const level=Math.min(8,s.mine.smithing);
  const exceptional=20+level*3,perfect=4+level*2;
  return [100-exceptional-perfect,exceptional,perfect];
}
function smith(s,kind,roll=Math.random()) {
  const materials=forgeMaterials(s,kind);
  if(!materials) return null;
  const [ordinary,exceptional]=smithOdds(s);
  const quality=kind==="clasp"||roll*100<ordinary?0:roll*100<ordinary+exceptional?1:2;
  for(const item of materials)item.owner="used";
  const product=addToPack(s,kind,quality);
  s.mine.smithing++;
  s.visited=true;
  return product;
}
function reinforce(s,bag) {
  const fitting=belongs(s,"pack").find(i=>i.kind==="clasp");
  if (!fitting || !bag || bag.kind!=="pouch" || bag.reinforced || !["pack","equipped"].includes(bag.owner)) return false;
  bag.reinforced=true;
  fitting.owner="used";
  return true;
}
function unlockVault(s) {
  if(s.mine.locker) return false;
  const pockets=new Set(belongs(s,"pack").concat(belongs(s,"equipped")).filter(i=>i.kind==="pouch").map(i=>"pocket-"+i.id));
  const key=s.items.find(i=>i.kind==="key"&&(i.owner==="pack"||pockets.has(i.owner)));
  if(!key) return false;
  key.owner="used";
  s.mine.locker=true;
  makeItem(s,"lantern","vault",58,48);
  makeItem(s,"iron","vault",28,61);
  makeItem(s,"brooch","vault",71,33);
  makeItem(s,"mug","vault",67,28);
  return true;
}
