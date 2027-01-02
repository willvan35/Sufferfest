import { $, api, live, copy, el, fmt, kindOptions, niceDate, say, token } from "./common.js";
import { buildPrompt, parsePasted } from "./ai.js";
const auth = token();
let data, typing = false, fromAI = null;

function draw() {
  const d = data, r = d.rules;
  $("#hello").textContent = `${d.player.name}, ${fmt(d.total)} points`;
  for (const n of document.querySelectorAll("[data-watch]")) n.hidden = n.dataset.watch !== d.player.watch;
  d.zones.forEach(([low, high], i) => { $("#r" + (i + 1)).textContent = low == null ? `below ${high + 1} bpm` : high == null ? `${low}+ bpm` : `${low}-${high} bpm`; });

  $("#rg-url").value = d.rungap.url; $("#rg-key").value = d.rungap.passkey; $("#sc-url").value = d.shortcut.url;
  const last = d.rungap.log[0], at = (l) => new Date(l.at * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const synced = d.rungap.log.some((l) => l.ok), broken = !!last && !last.ok;
  $("#synctitle").textContent = synced ? "Sync" : "Set up sync";
  $("#syncsub").textContent = broken ? `Didn’t work, ${at(last)}. Tap to see why` : synced ? `On. Last synced ${at(last)}` : "$5 for 3 months, paid to RunGap, not us. Cancel any time. A few steps to set up, then your workouts post here automatically.";
  $("#syncsub").classList.toggle("bad", broken);
  $("#sync").classList.toggle("first", !synced); // stands out until it works
  $("#syncstate").textContent = broken ? last.note : "";
  $("#syncdetail").hidden = !broken;

  if (!$("#mkind").options.length) $("#mkind").append(el("option", { value: "" }, "Pick one"), ...kindOptions(r));
  $("#mdate").max = r.today; if (!fromAI) $("#mdate").value ||= r.today;
  worth();
}
async function load() {
  try { await live("me", (d) => { data = d; draw(); $("#app").hidden = false; $("#problem").hidden = true; }); }
  catch (e) {
    if (!data) $("#hello").textContent = "";
    $("#problem").textContent = e.message; $("#problem").hidden = false;
  }
}

// Manual entry
const ZONES = ["#m1", "#m2", "#m3", "#m4", "#m5"];
const isControl = () => data.rules.strengthControl.includes($("#mkind").value);
function worth() {
  if (!data) return;
  const r = data.rules, n = (id) => Math.max(0, +$(id).value || 0);
  const picked = !!$("#mkind").value, show = picked && (typing || !!fromAI), control = isControl(), p = r.pointsPerMinute;
  $("#control").hidden = !control;
  $("#control").textContent = `Strength & Control: heart rate points or 1 a minute up to ${r.flatMinutes} a day, whichever is higher.`;
  $("#chart").hidden = !picked || typing;
  $("#typeit").hidden = !!fromAI;
  $("#fields").hidden = $("#fields").disabled = !show; // disabled, so a hidden box can't block the button
  const filled = $("#mmin").value && ZONES.every((id) => $(id).value); // the flat rate waits until the zones are in
  const hr = n("#m2") * p.zone2 + (n("#m3") + n("#m4") + n("#m5")) * p.zone3, pts = control && filled ? Math.max(hr, Math.min(n("#mmin"), r.flatMinutes)) : hr;
  $("#worth").textContent = pts ? `${fmt(pts)} points` : "";
}
$("#manual").oninput = (e) => { if (e.target.id === "mkind") say($("#manmsg"), ""); if (e.target.id === "paste") return; worth(); };
$("#typeit").onclick = () => { typing = true; worth(); $("#mstart").focus(); };
$("#copyprompt").onclick = (e) => copy(buildPrompt(data), e.target);
$("#paste").oninput = () => {
  const text = $("#paste").value.trim();
  if (!text) { fromAI = null; worth(); return say($("#pastemsg"), ""); }
  const got = parsePasted(text, data.rules.kinds);
  if (!got) { fromAI = null; worth(); return say($("#pastemsg"), "Couldn’t read that. Paste the AI’s whole answer.", true); }
  const map = { date: "#mdate", start: "#mstart", minutes: "#mmin", z1: "#m1", z2: "#m2", z3: "#m3", z4: "#m4", z5: "#m5" };
  const missing = [];
  for (const [k, sel] of Object.entries(map)) {
    $(sel).value = got[k] ?? "";
    if (got[k] == null) missing.push($(`label[for="${sel.slice(1)}"]`).firstChild.textContent.trim().toLowerCase());
  }
  fromAI = { confidence: got.confidence, read: got };
  worth();
  say($("#pastemsg"), missing.length ? `Filled in. Still needs ${missing.join(", ")}.` : "Filled in. Check it against your chart.");
};
/** Shrinks the screenshot and drops its hidden data, such as location. */
async function shrink(file) {
  const img = await createImageBitmap(file).catch(() => { throw new Error("Couldn’t read that image."); });
  for (const [side, q] of [[1600, 0.8], [1200, 0.7], [900, 0.6]]) {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL("image/jpeg", q).split(",")[1];
    if (out.length < 600 * 1024) return out;
  }
  throw new Error("That image is too big.");
}
$("#manual").onsubmit = async (e) => {
  e.preventDefault();
  $("#addbtn").disabled = true; say($("#manmsg"), "Saving");
  try {
    const date = $("#mdate").value, start = $("#mstart").value, file = $("#mproof").files[0];
    if (!file) throw new Error("Add a screenshot of your heart rate.");
    const { id } = await api("manual", { method: "POST", auth, body: {
      kind: $("#mkind").value, date, start, start_ts: new Date(`${date}T${start}`).getTime() / 1000,
      minutes: $("#mmin").value, zones: ZONES.map((z) => $(z).value),
      ai: !!fromAI, confidence: fromAI?.confidence, read: fromAI?.read, proof: await shrink(file),
    } });
    e.target.reset(); say($("#pastemsg"), ""); fromAI = null; typing = false;
    await load(); await celebrate(id, $("#manmsg"));
  } catch (err) { say($("#manmsg"), err.message, true); }
  $("#addbtn").disabled = false;
};

const nth = (n) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
/** What they just earned and where it puts them. */
async function celebrate(id, box) {
  const w = data.workouts.find((x) => x.id === id), r = data.rules, points = `+${fmt(w?.points || 0)} points`;
  const go = (href, text) => el("a", { href }, text);
  say(box, "");
  if (!w || w.duplicate) return box.append("Already synced, so it only counts once.");
  if (!w.counted) return box.append(w.date < r.start ? `${points}, just for practice. Scoring starts ${niceDate(r.start, { month: "long", day: "numeric" })}. ` : "Added, but the contest is over. ", go("/feed", "See it in the feed"));
  const board = await api("board").catch(() => null), place = board && 1 + board.players.filter((p) => p.total > data.total).length;
  box.append(`${points}${place ? `, you’re ${nth(place)}` : ""}. `, go("/", "See the leaderboard"));
}

// Sync
$("#copydetail").onclick = (e) => copy(`RunGap uploads for ${data.player.name}\n${data.rungap.log.map((l) => `${new Date(l.at * 1000).toISOString()} ${l.ok ? "OK" : "FAILED"}: ${l.note}`).join("\n")}\nLast delivery: ${JSON.stringify(data.rungap.detail)}`, e.target);
for (const b of document.querySelectorAll(".copy")) b.onclick = () => copy($("#" + b.dataset.from).value, b);
$("#file").onchange = async (e) => {
  const done = [], failed = [];
  let id;
  for (const f of [...e.target.files]) {
    say($("#filemsg"), `Reading ${f.name}`);
    try {
      const r = await api("ingest/file", { method: "POST", auth, raw: f });
      id = r.id; done.push(`${r.type} on ${niceDate(r.date)}: ${r.z3} min hard, ${r.z2} min moderate.`);
    }
    catch (err) { failed.push(`${f.name}: ${err.message}`); }
  }
  e.target.value = "";
  await load();
  const box = $("#filemsg");
  if (done.length === 1 && !failed.length) { await celebrate(id, box); box.prepend(done[0] + " "); }
  else say(box, [...done, ...failed].join(" "), failed.length > 0);
};
$("#hae").href = "com.HealthExport://automation?" + Object.entries({
  url: location.origin + "/api/ingest/health", name: "SUFFERFEST 2027", datatype: "workouts", format: "json", exportversion: "v2",
  includeroutes: "false", includeworkoutmetadata: "true", workoutsmetadatainterval: "minutes",
  period: "previous7days", syncinterval: "hours", syncquantity: "1", enabled: "true",
  notifyonupdate: "false", notifywhenrun: "false", headers: `Authorization,Bearer ${auth}`,
}).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ",")}`).join("&");
document.addEventListener("visibilitychange", () => !document.hidden && load());
load();
