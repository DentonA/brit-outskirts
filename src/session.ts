import { loadGame, storeGame } from "./save.ts";
import type { Position } from "./model.ts";
import { currentSpot } from "./expedition.ts";
import { miningSites } from "./mining.ts";
import { $ } from "./dom.ts";

const session = loadGame();
export const state = session.state;
const warning = $("#storage-warning");
if (session.status !== "ready") {
  warning.hidden = false;
  warning.textContent = session.status === "invalid"
    ? "Сохранение не удалось прочитать. Оригинал сохранён. Прогресс этой сессии временный. Чтобы заменить запись, выбери «Начать заново» в меню «?»."
    : "Хранилище недоступно. Прогресс этой сессии временный.";
}
export type Sites = Record<string, Position & { name: string }>;
interface Actor extends Position {
  hp: number;
  maxHp: number;
  moving?: boolean;
}
export const home = {
  scout: { x: 440, y: 365, hp: 13 },
  raider: { x: 205, y: 305, hp: 19 },
  foreman: { x: 535, y: 285, hp: 30 },
};
export const surfaceSites: Sites = {
  mineGate: { x: 480, y: 220, name: "Старая штольня" },
  cache: currentSpot(state),
  merchant: { x: 760, y: 270, name: "Скупщик" },
  bench: { x: 838, y: 308, name: "Швейный стол" },
  chest: { x: 322, y: 285, name: "Сундук" },
  scout: { ...home.scout, name: "Дозорный" },
  raider: { ...home.raider, name: "Мародёр" },
};

export const actors: Record<string, Actor> = {};
export function resetActors() {
  for (const [id, spawn] of Object.entries(home)) {
    const fallen = state.kills[id];
    actors[id] = { ...spawn, maxHp: spawn.hp };
    if (fallen) Object.assign(actors[id], fallen, { hp: 0 });
  }
}
resetActors();

export const underground = document.createElement("canvas");
underground.width = 960;
underground.height = 580;
interface ViewModel {
  modal: string;
  tab: "pack" | "equipped";
  selected: number;
  fight: string;
  sound: boolean;
  labels: boolean;
  points: Sites;
  clock: number;
  guardUntil: number;
  guardReady: number;
  workStart: number;
  nextOreStrike: number;
  lastEnemyHit: number;
}
export const view: ViewModel = {
  modal: "",
  tab: "pack",
  selected: 0,
  fight: "",
  sound: false,
  labels: true,
  points: state.region === "mine" ? miningSites : surfaceSites,
  clock: 0,
  guardUntil: -1,
  guardReady: 0,
  workStart: 0,
  nextOreStrike: 0,
  lastEnemyHit: 0,
};
export function save() {
  if (session.status === "invalid") return;
  if (session.status === "unavailable" || !storeGame(state)) {
    const message = "Не удалось записать прогресс в этом браузере.";
    $("#latest").textContent = message;
    warning.textContent = message;
    warning.hidden = false;
  } else {
    warning.hidden = true;
  }
}
let noticeTimer: number | undefined;
let ac: AudioContext | null = null;
export function say(t: string, record = true) {
  if (record) {
    state.log.push(t);
    state.log = state.log.slice(-36);
    $("#latest").textContent = t;
    save();
  }
  $("#notice").textContent = t;
  $("#notice").classList.add("on");
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => $("#notice").classList.remove("on"), 2300);
}
export function tone(freq: number, duration = 0.08, end = freq) {
  if (!view.sound) return;
  try {
    ac ??= new AudioContext();
    ac.resume();
    const osc = ac.createOscillator(),
      gain = ac.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, ac.currentTime);
    osc.frequency.exponentialRampToValueAtTime(end, ac.currentTime + duration);
    gain.gain.setValueAtTime(0.055, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + duration);
  } catch {}
}
