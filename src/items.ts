export type Slot = "hand" | "body" | "feet" | "legs" | "head" | "belt" | "neck" | "light" | "finger";
export type Quality = 0 | 1 | 2;
type Definition = [label: string, value: number, slot?: Slot];
const catalog = {
  knife: ["Нож", 3, "hand"],
  machete: ["Мачете", 9, "hand"],
  tunic: ["Дорожная туника", 2, "body"],
  vest: ["Зелёный жилет", 4, "body"],
  shirt: ["Льняная рубаха", 3, "body"],
  boots: ["Сапоги", 2, "feet"],
  pants: ["Штаны", 2, "legs"],
  scarf: ["Красный платок", 3, "head"],
  brooch: ["Латунная брошь", 8],
  mug: ["Оловянная кружка", 1],
  leather: ["Кожа", 2],
  thread: ["Нить", 1],
  pouch: ["Поясная сумка", 5, "belt"],
  thimble: ["Золотой напёрсток", 18, "finger"],
  jade: ["Нефритовый оберег", 16, "neck"],
  swift: ["Сапоги гонца", 15, "feet"],
  pick: ["Шахтёрская кирка", 4, "hand"],
  copper: ["Медная руда", 2],
  iron: ["Железная руда", 4],
  key: ["Ключ штейгера", 2],
  clasp: ["Медная пряжка", 6],
  blade: ["Кованый тесак", 12, "hand"],
  lantern: ["Штольневой фонарь", 20, "light"],
} satisfies Record<string, Definition>;

export type Kind = keyof typeof catalog;
export const goods: Record<Kind, Definition> = catalog;
export const bonuses: Partial<Record<Kind, string>> = {
  thimble: "В экипировке повышает шанс Perfect на 10 п. п.",
  jade: "В экипировке снижает урон от каждого удара на 2.",
  swift: "Ускоряют передвижение на 40%.",
  vest: "Снижает урон от каждого удара на 1.",
  machete: "Урон в игре · 8",
  knife: "Урон в игре · 5",
  pick: "Надень кирку, чтобы добывать руду. Урон · 4.",
  iron: "Для тесака нужны две железные руды и одна медная.",
  copper: "У горна из меди куют пряжки и клинки.",
  clasp: "Поставь пряжку на свою поясную сумку, чтобы добавить одно место.",
  key: "На головке выбиты инициалы штейгера.",
  lantern: "Освещает породу. При добыче легче попасть по жиле.",
};

export interface Item {
  id: number;
  kind: Kind;
  owner: string;
  q: Quality;
  x: number;
  y: number;
  z: number;
  stored?: boolean;
  reinforced?: boolean;
}
