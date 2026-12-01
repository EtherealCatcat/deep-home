export interface DeskCatalogItem {
  id: string;
  name: string;
  emoji: string;
  category: "drink" | "snack" | "object";
  hint: string;
  defaultOutcome: string;
}

export const DESK_CATALOG: DeskCatalogItem[] = [
  {
    id: "orange_soda",
    name: "橘子汽水",
    emoji: "🍊",
    category: "drink",
    hint: "瓶身还冰冰的，冒着细小气泡",
    defaultOutcome: "喝掉了大半瓶",
  },
  {
    id: "warm_tea",
    name: "一杯热茶",
    emoji: "🍵",
    category: "drink",
    hint: "杯口慢慢往上冒着热气",
    defaultOutcome: "趁热喝完了",
  },
  {
    id: "apple_slices",
    name: "切好的苹果",
    emoji: "🍎",
    category: "snack",
    hint: "装在小碟子里，插着一根牙签",
    defaultOutcome: "一块块吃掉了",
  },
  {
    id: "candy",
    name: "一颗水果糖",
    emoji: "🍬",
    category: "snack",
    hint: "玻璃纸在台灯下反着一点光",
    defaultOutcome: "含在嘴里了",
  },
  {
    id: "small_flower",
    name: "一朵小花",
    emoji: "🌼",
    category: "object",
    hint: "顺手插进了桌边的玻璃杯里",
    defaultOutcome: "插在窗台边了",
  },
  {
    id: "postcard",
    name: "旧明信片",
    emoji: "✉️",
    category: "object",
    hint: "边角有点泛黄，靠在台灯座旁",
    defaultOutcome: "压在书桌玻璃板下了",
  },
  {
    id: "umbrella",
    name: "折叠伞",
    emoji: "☂️",
    category: "object",
    hint: "靠在桌腿边，提醒出门别淋雨",
    defaultOutcome: "收在门边了",
  },
  {
    id: "vinyl",
    name: "一张旧唱片",
    emoji: "💿",
    category: "object",
    hint: "封套有点磨损，轻轻放在唱片机旁",
    defaultOutcome: "架到唱片机边了",
  },
];

export function findDeskCatalogItem(id: string): DeskCatalogItem | null {
  return DESK_CATALOG.find((item) => item.id === id) ?? null;
}
