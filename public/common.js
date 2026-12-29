export const $ = (s, r = document) => r.querySelector(s);
/** el("p", {class:"x"}, "text", child): text is always inserted as text, never HTML */
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}
export const fmt = (n) => Number(n).toLocaleString("en-US");
export const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? "" : "s"}`;
/** "Sam", or "Sam O." when someone else in everyone is also a Sam, or the full name when that isn't enough either. */
export function shortName(name, everyone) {
  const words = name.trim().split(/\s+/), first = words[0], initial = (n) => { const w = n.trim().split(/\s+/); return w.length > 1 ? `${w[0]} ${[...w.at(-1)][0]}.` : w[0]; };
  const alone = (f) => everyone.filter((n) => f(n).toLowerCase() === f(name).toLowerCase()).length < 2;
  return alone((n) => n.trim().split(/\s+/)[0]) ? first : alone(initial) ? initial(name) : name;
}
const utc = (d) => new Date(d + "T12:00:00Z");
export const niceDate = (d, o = { weekday: "short", month: "short", day: "numeric" }) =>
  utc(d).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export function dateRange(a, b) {
  return Array.from({ length: daysBetween(a, b) + 1 }, (_, i) => new Date(+utc(a) + i * 864e5).toISOString().slice(0, 10));
}
/** Plain words first, the exact zone in parentheses. */
export const MODERATE = "Moderate (zone\u00a02)", HARD = "Hard (zone\u00a03+)";
export const zoneText = (z2, z3) => `${MODERATE}: ${z2} to ${z3 - 1} bpm. ${HARD}: ${z3}+ bpm.`;
/** When the contest closes on its last day, in its own time zone, such as "5:00 PM". */
export const closeTime = (r) => new Date(r.closesAt).toLocaleTimeString("en-US", { timeZone: r.timezone, hour: "numeric", minute: "2-digit" });
export const isOver = (r) => Date.now() >= Date.parse(r.closesAt);
export const isWeekend = (d, r) => [0, 6].includes(utc(d).getUTCDay()) || r.extraWeekendDays.includes(d);
export const capFor = (d, r) => (isWeekend(d, r) ? r.capMinutes.weekend : r.capMinutes.weekday);

const store = {
  get() { try { return localStorage.getItem("suffer-token"); } catch { return null; } },
  set(t) { try { t ? localStorage.setItem("suffer-token", t) : localStorage.removeItem("suffer-token"); } catch {} },
};
export const logIn = (t) => store.set(t);
export function logOut(why = "") { store.set(null); location.replace("/welcome" + why); }
export function token() {
  const fromLink = location.hash.slice(1);
  if (/^[0-9a-f]{40}$/.test(fromLink)) { store.set(fromLink); return fromLink; }
  return store.get();
}
export async function copy(text, button) {
  const label = (button.dataset.label ||= button.textContent);
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; setTimeout(() => (button.textContent = label), 2000); }
  catch { prompt("Copy this:", text); }
}
export const loginLink = (key) => `${location.origin}/log#${key}`;
/** Opens the phone's share sheet, so they can text or email it to themselves. Copies where there isn't one. */
export async function sendLink(key, button) {
  const url = loginLink(key);
  if (!navigator.share) return copy(url, button);
  try { await navigator.share({ title: "My SUFFERFEST 2027 login", url }); }
  catch (e) { if (e.name !== "AbortError") copy(url, button); }
}
let viewer = null;
/** The organizer page looks around with its own key instead of a personal login. */
export const viewAs = (key) => { viewer = key; };
async function request(path, { method = "GET", body, raw, auth } = {}) {
  const mine = token();
  auth ??= viewer ?? mine;
  const headers = {};
  if (auth) headers.Authorization = "Bearer " + auth;
  if (body) headers["Content-Type"] = "application/json";
  let res;
  try { res = await fetch("/api/" + path, { method, headers, body: raw ?? (body && JSON.stringify(body)) }); }
  catch { throw new Error("Can’t connect. Try again."); }
  if (res.ok) return res;
  if (res.status === 401 && auth && auth === mine) logOut("?expired"); // the link was replaced
  const data = await res.json().catch(() => ({}));
  throw Object.assign(new Error(data.error || "Something went wrong. Try again."), { status: res.status });
}
export const api = async (path, options) => (await request(path, options)).json();

const photos = new Map(); // photo id -> its address on this device, or a promise of one
/** Where to load a photo from. Photos need a login, so they are fetched once and kept while the page is open. */
export async function squareSrc(photo) {
  if (!photos.has(photo)) photos.set(photo, request("photo?id=" + photo).then((r) => r.blob()).then((b) => { const src = URL.createObjectURL(b); photos.set(photo, src); return src; })
    .catch((e) => { photos.delete(photo); throw e; }));
  return photos.get(photo);
}
/** Someone's photo, or their initials. Decorative: their name is always beside it. */
export function avatar({ name, photo }) {
  const n = el("span", { class: "avatar", "aria-hidden": "true" }, name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase());
  const show = (src) => src && n.replaceChildren(el("img", { src, alt: "" }));
  if (!photo) return n;
  const have = squareSrc(photo);
  typeof photos.get(photo) === "string" ? show(photos.get(photo)) : have.then(show, () => {});
  return n;
}
/** The middle of a picture as a small square. Redrawing it also drops hidden data, such as location. */
export async function squarePhoto(file, size = 256) {
  const img = await createImageBitmap(file).catch(() => { throw new Error("Couldn’t read that image."); });
  const side = Math.min(img.width, img.height), c = el("canvas", { width: size, height: size }), x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, size, size); x.imageSmoothingQuality = "high";
  x.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  return c.toDataURL("image/jpeg", 0.85).split(",")[1];
}
/** Screenshots need a login, so they load on request and open right under the button. */
function proofButton(id) {
  const box = el("span", {});
  box.append(el("button", { class: "textbtn", onclick: async (e) => {
    e.target.disabled = true;
    try {
      const url = URL.createObjectURL(await (await request("proof?id=" + id)).blob());
      box.replaceChildren(el("img", { class: "proof", src: url, alt: "Screenshot added with this workout" }));
    } catch (err) { box.replaceChildren(err.message); }
  } }, "Screenshot"));
  return box;
}
export function say(node, text, bad = false) { node.textContent = text; node.classList.toggle("bad", bad); }

export const clock = (ts) => new Date(ts * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export const SOURCE = { rungap: "RunGap", garmin: "Garmin", file: "Uploaded file", apple: "Health Auto Export", shortcut: "Shortcut", manual: "Manual" };

/** The sum behind a workout's points, in whole minutes, so every line can be checked by hand. */
function math(w, r) {
  if (w.voided || w.duplicate) return null;
  const p = r.pointsPerMinute, lines = [], why = [];
  const line = (label, counted, had, rate) => lines.push(el("tr", {},
    el("td", {}, label), el("td", {}, `${counted < had ? `${counted} of ${had}` : had} min × ${rate}`), el("td", {}, fmt(counted * rate))));
  if (w.strength) line("Weight training", w.countStrength, w.minutes, 1);
  else {
    line(`${HARD}, ${w.zones.zone3}+ bpm`, w.count3, w.z3, p.zone3);
    line(`${MODERATE}, ${w.zones.zone2} to ${w.zones.zone3 - 1} bpm`, w.count2, w.z2, p.zone2);
    const easy = w.minutes - w.z2 - w.z3;
    if (easy > 0) line("Easy (below zone 2)", easy, easy, 0);
  }
  const lost = w.strength ? w.minutes - w.countStrength : w.z2 + w.z3 - w.count2 - w.count3;
  if (lost && w.strength && !w.dayCapped) why.push(`${r.flatStrengthMinutes}-minute daily limit for lifting.`);
  else if (lost) why.push(`${lost} min over the ${capFor(w.date, r) / 60}-hour daily cap${w.strength ? ` or ${r.flatStrengthMinutes}-minute lifting limit` : ""}.`);
  if (w.dayPoints !== w.points) why.push(`Day total: ${fmt(w.dayPoints)}.`);
  return el("div", {},
    el("table", { class: "math" }, el("tbody", {}, lines), el("tfoot", {}, el("tr", {}, el("td", { colspan: 2 }, "Points"), el("td", {}, fmt(w.points))))),
    why.length > 0 && el("p", {}, why.join(" ")));
}

const expanded = new Set(); // so a refresh doesn't close what someone is reading

/** One workout, the same way everywhere. Tap it for the math and where it came from. */
export function workoutItem(w, r, { who, extra, test, below } = {}) {
  const flags = [
    w.voided && `Voided: ${w.voided}`,
    w.duplicate && "Duplicate",
    w.noHeartRate && "No heart rate",
    !w.counted && !test && (w.date < r.start ? "Pre-period" : "After the end"),
  ].filter(Boolean);
  const key = `${who || ""}|${w.id}`;
  return el("li", { class: w.voided || w.duplicate ? "off" : null },
    el("details", { open: expanded.has(key), ontoggle: (e) => (e.target.open ? expanded.add(key) : expanded.delete(key)) },
      el("summary", { class: who ? "pic" : null }, who && avatar(w),
        el("span", {}, who ? [el("strong", {}, who), " ", el("span", { class: "did" }, w.type)] : el("strong", {}, w.type), w.manual && el("span", { class: "tag" }, "Manual")),
        el("span", { class: "num" }, plural(w.points, "point")),
        el("span", { class: "quiet" }, `${who && !test ? "" : niceDate(w.date) + " at "}${clock(w.start)}, ${plural(w.minutes, "minute")}`)),
      el("div", { class: "why" }, math(w, r),
        el("p", { class: "quiet" },
          w.manual ? `${w.note}. Added ${new Date(w.entered * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. ` : SOURCE[w.source],
          w.manual && (w.proof ? proofButton(w.proof) : "No screenshot"),
          w.typeWas && `. Changed from ${w.typeWas}`),
        extra && el("div", { class: "quiet" }, extra))),
    flags.length > 0 && el("p", { class: "quiet flag" }, flags.join(". ")), below);
}

/** A dot on the Wager tab when a challenge needs an answer, since nothing else would tell them. */
export async function waitingDot() {
  const tab = $('.tabs a[href="/wagers"]');
  if (!tab || !token()) return;
  const n = await api("bets/waiting").then((r) => r.waiting, () => 0);
  tab.classList.toggle("dot", n > 0);
  tab.toggleAttribute("aria-label", false);
  if (n) tab.setAttribute("aria-label", `Wager, ${n} waiting on you`);
}
if (typeof document !== "undefined") waitingDot(); // the terms tests load this file without a page
