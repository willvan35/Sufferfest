import { $, api, daysBetween, el, niceDate, shortName, workoutItem } from "./common.js";

let pages = 1, busy = false, preOpen = null, mine = new URLSearchParams(location.search).has("mine");
function heading(date, today) {
  const ago = daysBetween(date, today);
  return ago === 0 ? "Today" : ago === 1 ? "Yesterday" : niceDate(date, { weekday: "long", month: "long", day: "numeric" });
}
/** Everything from before the start, in one block that folds away once the contest is on. */
const prePeriod = (pre, rules) =>
  el("details", { class: "fold pre", open: preOpen ?? rules.today < rules.start, ontoggle: (e) => { preOpen = e.target.open; } },
    el("summary", {}, el("h3", {}, "Pre-period")),
    pre.workouts.length
      ? el("ul", { class: "log" }, pre.workouts.map((w) => workoutItem(w, rules, { who: w.name, test: true, extra: controls(w, rules), below: reactions(w, rules, pre.me) })))
      : el("p", { class: "quiet" }, "Nothing yet"));
async function change(path, body) {
  try { await api(path, { method: "POST", body }); } catch (e) { alert(e.message); }
  load();
}
/** What you can do to your own workouts, once one is open. */
const controls = (w, rules) => w.mine && !w.voided && (w.manual
  ? el("button", { class: "textbtn", onclick: () => confirm("Remove this workout?") && change("manual/delete", { id: w.id }) }, "Remove")
  : el("select", { "aria-label": `Activity type for ${w.type} on ${w.date}`, onchange: (e) => change("kind", { id: w.id, kind: e.target.value }) },
      Object.entries(rules.kinds).map(([k, v]) => el("option", { value: k, selected: k === w.kind }, v))));
let taps = 0, saving = Promise.resolve(); // reactions save one at a time, in the order they were tapped
let everyone = []; // all the players' names, to tell apart two people with the same first name
/** Just enough of a name to know who it is. Hover for the rest. */
const nameTag = (name) => { const short = shortName(name, everyone); return el("span", { title: short !== name && name }, short); };
/** The reactions under a workout, and who left them. The organizer isn't a player, so they only see the names. */
function reactions(w, rules, me) {
  const who = el("p", { class: "quiet" }), all = Object.entries(rules.reactions).map(([kind, [emoji, label]]) => {
    const r = { mine: false, names: [], ...w.reactions[kind] };
    r.saved = r.mine;
    r.count = () => r.names.length + r.mine;
    const count = el("b", {});
    const button = el("button", { type: "button", title: label, onclick: () => {
      const on = (r.mine = !r.mine);
      taps++; draw();
      saving = saving.then(() => api("react", { method: "POST", body: { owner: w.owner, id: w.id, kind, on } }))
        .then(() => { r.saved = on; }, (e) => { r.mine = r.saved; draw(); alert(e.message); });
    } }, el("span", { "aria-hidden": "true" }, emoji), count);
    r.draw = () => {
      const n = r.count();
      count.textContent = n || "";
      button.setAttribute("aria-pressed", String(r.mine));
      button.setAttribute("aria-label", `${label}, ${n}`);
    };
    return { r, emoji, button };
  });
  function draw() {
    for (const { r } of all) r.draw();
    const some = all.filter(({ r }) => r.count());
    who.replaceChildren(...some.flatMap(({ r, emoji }, i) => [`${i ? "  " : ""}${emoji} `,
      ...[...(r.mine ? ["You"] : []), ...r.names.map(nameTag)].flatMap((n, j) => (j ? [", ", n] : [n]))]));
    who.hidden = !some.length;
  }
  draw();
  return (me != null || !who.hidden) && el("div", { class: "reacts" }, me != null && all.map((x) => x.button), who);
}
async function load() {
  if (busy) return;
  busy = true;
  const wanted = mine;
  $("#mine").setAttribute("aria-pressed", String(mine));
  try {
    await drawFeed(mine);
    $("#problem").hidden = true;
  } catch (e) { $("#problem").textContent = e.message; $("#problem").hidden = false; }
  busy = false;
  if (wanted !== mine) load(); // they switched while it was loading
}
async function drawFeed(mine) {
  await saving;
  const tapped = taps;
  // Fetch every page already open, so a refresh never drops what someone scrolled to
  const days = [];
  let rules, me, before = null, more = true;
  for (let i = 0; i < pages && more; i++) {
    const got = await api("feed?" + new URLSearchParams({ ...(mine && { mine: 1 }), ...(before && { before }) }));
    rules = got.rules; me = got.me; everyone = got.names; days.push(...got.days); before = got.next; more = got.more;
  }
  const pre = more ? null : await api("feed?pre=1" + (mine ? "&mine=1" : "")); // the oldest thing in the feed, so it waits for the last page
  if (tapped !== taps) return drawFeed(mine); // someone reacted while this loaded, so it is already out of date
  $("#more").hidden = !more;
  $("#feed").replaceChildren(...days.map((d) => el("section", { class: "day" },
    el("h3", {}, heading(d.date, rules.today)),
    el("ul", { class: "log" }, d.workouts.map((w) => workoutItem(w, rules, { who: w.name, extra: controls(w, rules), below: reactions(w, rules, me) }))))));
  if (!days.length && rules.today >= rules.start) $("#feed").append(el("p", { class: "quiet" }, "Nothing yet"));
  if (pre && (pre.workouts.length || rules.today < rules.start)) $("#feed").append(prePeriod(pre, rules));
}
$("#mine").onclick = () => { mine = !mine; history.replaceState(null, "", mine ? "/feed?mine" : "/feed"); pages = 1; load(); };
$("#more").onclick = async () => { pages++; $("#more").disabled = true; await load(); $("#more").disabled = false; };
document.addEventListener("visibilitychange", () => !document.hidden && load());
setInterval(() => !document.hidden && document.activeElement?.tagName !== "SELECT" && load(), 60000); // not while they are picking from a list
load();
