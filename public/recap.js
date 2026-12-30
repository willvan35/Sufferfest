import { $, api, copy, el, fmt, say, squareSrc } from "./common.js";
import { ICONS } from "./badges.js";
import { EMOJI, asText, crowd, list, recap, together, weeks } from "./recap-data.js";

let board, index = null, skip = 0, file = null, drawing = 0;
const W = 1080, M = 64, C = { bg: "#080a0f", raise: "#12161e", raise2: "#1f2633", line: "#232a36", text: "#f1f5fb", dim: "#99a4b5", hot: "#2e86ff", light: "#8fc4ff" };
const font = (size, weight = 500) => `${weight} ${size}px "Host Grotesk", system-ui, sans-serif`;
const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
const icons = new Map();
async function icon(key, color) {
  const k = key + color;
  if (!icons.has(k)) icons.set(k, await load("data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="${color}" color="${color}">${ICONS[key]}</svg>`)));
  return icons.get(k);
}

/** Everyone's workouts from one week, a page of the feed at a time. */
async function workoutsOf({ start, end }) {
  const out = [];
  let before = new Date(Date.parse(end + "T12:00:00Z") + 864e5).toISOString().slice(0, 10), more = true;
  while (more && before > start) { const got = await api("feed?before=" + before); out.push(...got.days.flatMap((d) => d.workouts)); more = got.more; before = got.next; }
  return out;
}

async function paint(x, title) {
  await Promise.all([400, 500, 600, 700, 800].map((w) => document.fonts.load(font(40, w))));
  const people = [...x.week, ...x.overall, ...x.goals, ...x.awards.flatMap((a) => a.who)], pics = new Map();
  await Promise.all(people.filter((p) => p.photo && !pics.has(p.id) && pics.set(p.id, null)).map(async (p) => pics.set(p.id, await squareSrc(p.photo).then(load, () => null))));
  const c = el("canvas", { width: W, height: 6000 }), g = c.getContext("2d");
  g.fillStyle = C.bg; g.fillRect(0, 0, W, 6000); g.textBaseline = "alphabetic";
  let y = 0;
  const fit = (s, w) => { if (g.measureText(s).width <= w) return s; while (s && g.measureText(s + "…").width > w) s = s.slice(0, -1); return s.trimEnd() + "…"; };
  const text = (s, tx, ty, size, { weight = 500, color = C.text, align = "left", width = W } = {}) => { g.font = font(size, weight); const over = g.measureText(String(s)).width / width; if (over > 1) g.font = font(size * Math.max(.7, 1 / over - .01), weight); // smaller before it is cut off
    g.fillStyle = color; g.textAlign = align; g.fillText(fit(String(s), width), tx, ty); };
  const lines = (s, width, max) => {
    const out = [""];
    for (const word of s.split(" ")) { const next = (out.at(-1) + " " + word).trim(); if (g.measureText(next).width <= width || !out.at(-1)) out[out.length - 1] = next; else out.push(word); }
    if (out.length > max) { out[max - 1] = out.slice(max - 1).join(" "); out.length = max; }
    return out.map((l) => fit(l, width));
  };
  const box = (bx, by, w, h, fill = C.raise, edge) => { g.beginPath(); g.roundRect(bx, by, w, h, 28); g.fillStyle = fill; g.fill(); if (edge) { g.strokeStyle = edge; g.lineWidth = 2; g.stroke(); } };
  const face = (p, cx, cy, size) => {
    g.save(); g.beginPath(); g.arc(cx, cy, size / 2, 0, 7); g.fillStyle = C.raise2; g.fill(); g.clip();
    const pic = pics.get(p.id);
    if (pic) g.drawImage(pic, cx - size / 2, cy - size / 2, size, size);
    else { g.textBaseline = "middle"; text(p.name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase(), cx, cy + size * .03, size * .36, { weight: 650, color: C.light, align: "center" }); g.textBaseline = "alphabetic"; }
    g.restore();
  };
  const faces = (who, fx, cy, size) => { who.slice(0, 3).forEach((p, i) => face(p, fx + size / 2 + i * size * .72, cy, size)); return fx + size + (Math.min(3, who.length) - 1) * size * .72; };
  const heading = (s) => { y += 78; text(s, M, y, 44, { weight: 700 }); y += 30; };

  text(title, M, y += 96, 32, { weight: 700, color: C.dim });
  text(x.name, M, y += 108, 104, { weight: 800 });
  text(x.range + (x.soFar ? ", so far" : ""), M, y += 62, 38, { color: C.dim });
  text(together(x.group), M, y += 50, 34, { color: C.dim });
  y += 48;

  if (x.winners.length) {
    const h = 236; box(M, y, W - 2 * M, h, "#0f2a55", C.hot);
    const after = faces(x.winners, M + 36, y + h / 2, 148) + 36, crown = await icon("crown", "#dcefff");
    g.drawImage(crown, after, y + 42, 46, 46); text(x.soFar ? `Leading the ${x.span}` : `Won the ${x.span}`, after + 60, y + 78, 32, { weight: 600, color: "#bcd9ff" });
    text(list(x.winners.map((p) => p.name)), after, y + 142, 58, { weight: 800, width: W - M - 36 - after }); text(`${fmt(x.winners[0].points)} points`, after, y + 192, 36, { color: "#bcd9ff" });
    y += h + 24;
  }
  const half = (W - 2 * M - 24) / 2;
  const tiles = async (all) => { for (let i = 0; i < all.length; i++) {
    const a = all[i], bx = M + (i % 2) * (half + 24), h = 232;
    box(bx, y, half, h);
    if (ICONS[a.key]) g.drawImage(await icon(a.key, a.key === "streak" ? C.hot : C.light), bx + 30, y + 30, 40, 40); else text(EMOJI[a.key], bx + 28, y + 62, 34); text(a.title, bx + 84, y + 60, 29, { weight: 550, color: C.dim, width: half - 110 });
    const after = faces(a.who, bx + 30, y + 118, 60) + 20;
    text(crowd(a.who), after, y + 131, 38, { weight: 700, width: bx + half - 24 - after }); text(a.text, bx + 30, y + 196, 30, { width: half - 54 });
    if (i % 2 || i === all.length - 1) y += h + 24;
  } };
  await tiles(x.highlights);
  if (x.awards.length) { heading("The group has spoken"); await tiles(x.awards); }
  if (x.goals.length) {
    heading("Goal check");
    for (const p of x.goals) {
      g.font = font(38, 650);
      const quote = lines(`“${p.goal}”`, W - 2 * M - 60, 3), h = 178 + quote.length * 48;
      box(M, y, W - 2 * M, h); face(p, M + 62, y + 64, 64); text(p.name, M + 112, y + 76, 34, { weight: 600, width: W - 2 * M - 150 });
      quote.forEach((l, i) => text(l, M + 30, y + 152 + i * 48, 38, { weight: 650 })); text(p.text, M + 30, y + h - 34, 30, { color: C.light, width: W - 2 * M - 60 });
      y += h + 20;
    }
  }
  if (x.leveling.length) {
    heading("Leveling up");
    for (const p of x.leveling) { face(p, M + 34, y + 48, 68); text(p.name, M + 92, y + 40, 34, { weight: 650, width: W - 2 * M - 92 }); text(p.text, M + 92, y + 80, 30, { color: C.dim, width: W - 2 * M - 92 }); y += 104; }
  }
  if (x.week.length) {
    heading(x.first ? "Ranking" : "Rankings");
    const from = y;
    let low = y;
    (x.first ? [[`This ${x.span}`, x.week]] : [["This week", x.week], ["Overall", x.overall]]).forEach(([t, l], i) => {
      const half = x.first ? W - 2 * M : (W - 2 * M - 24) / 2, bx = M + i * (half + 24), h = 84 + l.length * 58 + 18;
      box(bx, from, half, Math.max(x.week.length, x.overall.length) * 58 + 102); text(t, bx + 28, from + 56, 30, { weight: 600, color: C.dim });
      l.forEach((p, n) => {
        const ry = from + 112 + n * 58, first = p.place === 1;
        text(p.place, bx + 28, ry, 30, { color: C.dim, weight: 550 }); text(fmt(p.points), bx + half - 28, ry, 32, { weight: 650, align: "right" });
        const room = half - 28 - 48 - 28 - g.measureText(fmt(p.points)).width - 20 - (p.up ? 56 : 0);
        text(p.name, bx + 76, ry, 32, { weight: first ? 700 : 500, width: room });
        if (p.up) { const nx = bx + 76 + Math.min(room, g.measureText(p.name).width) + 12; text(`↑${p.up}`, nx, ry, 26, { weight: 650, color: C.hot }); }
      });
      low = Math.max(low, from + h);
    });
    y = low;
  }
  y += 72;
  const out = el("canvas", { width: W, height: y });
  out.getContext("2d").drawImage(c, 0, 0);
  return new Promise((ok) => out.toBlob(ok, "image/png"));
}

async function draw() {
  const mine = ++drawing, all = weeks(board.rules);
  say($("#msg"), "Making it");
  try {
    const x = recap(board, await workoutsOf(all[index]), index, skip), blob = await paint(x, board.rules.title);
    if (mine !== drawing) return; // they picked another week meanwhile
    file = new File([blob], `sufferfest-${x.name.toLowerCase().replaceAll(" ", "-")}.png`, { type: "image/png" });
    URL.revokeObjectURL($("#picture").src);
    $("#picture").src = URL.createObjectURL(blob); $("#picture").alt = asText(x, board.rules.title);
    $("#text").value = asText(x, board.rules.title);
    $("#goals").hidden = !x.moreGoals; $("#out").hidden = false; say($("#msg"), x.week.length ? "" : "Nobody has points for this week yet.");
  } catch (e) { say($("#msg"), e.message, true); }
}
$("#week").onchange = (e) => { index = +e.target.value; skip = 0; draw(); };
$("#goals").onclick = () => { skip++; draw(); };
$("#share").onclick = async () => {
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== "AbortError") say($("#msg"), "Couldn’t share it. Press and hold the picture to save it.", true); } return; }
  const a = el("a", { href: URL.createObjectURL(file), download: file.name }); a.click(); URL.revokeObjectURL(a.href);
};
$("#copytext").onclick = (e) => copy($("#text").value, e.target);

try {
  do board = await api("board"); while (board.catchingUp);
  const r = board.rules, open = weeks(r).map((w, i) => ({ ...w, i })).filter((w) => w.start <= r.today);
  if (!open.length) say($("#msg"), "The first recap shows up once January starts.");
  else {
    const over = open.filter((w) => w.end < r.today || Date.now() >= Date.parse(r.closesAt));
    index = (over.at(-1) ?? open.at(-1)).i; // the latest finished week
    $("#week").append(...open.reverse().map((w) => el("option", { value: w.i, selected: w.i === index }, w.name + (over.some((o) => o.i === w.i) ? "" : ", so far"))));
    $("#week").hidden = false;
    await draw();
  }
} catch (e) { say($("#msg"), e.message, true); }
