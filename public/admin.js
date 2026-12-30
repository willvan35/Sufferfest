import { $, api, copy, el, loginLink, plural, say, viewAs, workoutItem } from "./common.js";
let auth, open = null;
const act = (body) => api("admin", { method: "POST", auth, body });
const run = (f) => async () => { try { await f(); } catch (e) { say($("#msg"), e.message, true); } };
const button = (label, f) => el("button", { class: "textbtn", onclick: run(f) }, label);

async function load() {
  const { players, invite } = await act({ action: "list" });
  const { workouts: list, rules } = open ? await api("player?id=" + open).catch(() => ({ workouts: [] })) : {};
  $("#login").hidden = true; $("#tools").hidden = false; $("#invite").hidden = !invite; $("#invite").onclick = (e) => copy(`${location.origin}/join?code=${encodeURIComponent(invite)}`, e.target); say($("#msg"), plural(players.length, "player"));
  const { open: bets } = await api("bets");
  $("#bets").hidden = !bets.length;
  $("#bets ul").replaceChildren(...bets.map((b) => el("li", {}, el("span", {}, `${b.from.name} vs ${b.to.name}, ${b.text}, ${b.amount} vs ${b.toAmount} tokens`),
    button("Cancel", async () => { if (!confirm("Cancel this wager for both people?")) return; await act({ action: "bet", id: b.id }); await load(); }))));
  $("#list").replaceChildren(...players.map((p) => el("li", {},
    el("strong", {}, p.name), el("span", { class: "num" }, `max ${p.hr_max}, resting ${p.hr_rest}`),
    el("span", { class: "quiet" }, `${plural(p.workouts, "workout")}, ${p.manual} manual. ${p.updated ? "Updated " + new Date(p.updated * 1000).toLocaleString() : "No workouts"}. ${p.termsAt ? `Accepted terms ${p.termsVersion}, ${new Date(p.termsAt * 1000).toLocaleString()}` : "Terms not accepted"}. ${p.problem ? `RunGap problem: ${p.problem}` : ""}`),
    el("span", { class: "quiet acts" },
      button(open === p.id ? "Hide workouts" : "Workouts", async () => { open = open === p.id ? null : p.id; await load(); }),
      button("Heart rates", async () => {
        const v = prompt(`${p.name}: max and resting heart rate, separated by a space`, `${p.hr_max} ${p.hr_rest}`); if (!v) return;
        const [hr_max, hr_rest] = v.trim().split(/[\s,/]+/); await act({ action: "heart", id: p.id, hr_max, hr_rest }); await load(); }),
      p.token && el("button", { class: "textbtn", onclick: (e) => copy(loginLink(p.token), e.target) }, "Copy login link"),
      button("New link", async () => {
        if (!confirm(`Make a new link for ${p.name}? The old link and their RunGap setup stop working until they set it up again.`)) return;
        const { token } = await act({ action: "link", id: p.id }); prompt(`Send this to ${p.name}:`, loginLink(token)); }),
      button(p.wagerBan ? "Allow wagers" : "Ban from wagers", async () => {
        if (!p.wagerBan && !confirm(`Ban ${p.name} from wagers? This also cancels all their pending and active wagers.`)) return;
        await act({ action: "ban", id: p.id, on: !p.wagerBan }); await load(); }),
      button("Remove", async () => {
        if (!confirm(`Remove ${p.name} and all their workouts? This can't be undone.`)) return;
        await act({ action: "remove", id: p.id }); await load(); })),
    open === p.id && el("ul", { class: "log quiet sub" }, list.length ? list.map((w) => workoutItem(w, rules, { extra: el("span", {},
      w.voided ? button("Restore", async () => { await act({ action: "void", id: p.id, workout: w.id }); await load(); })
        : button("Void", async () => { const reason = prompt("Why? Everyone can see this.", ""); if (reason == null) return;
            await act({ action: "void", id: p.id, workout: w.id, reason }); await load(); })) })) : el("li", {}, "No workouts this month.")))));
}
$("#login").onsubmit = async (e) => { e.preventDefault(); auth = $("#key").value.trim(); viewAs(auth); try { await load(); } catch (err) { say($("#msg"), err.message, true); } };

// A copy for safekeeping, or for your own charts
$("#export").onclick = run(async () => {
  const { rows } = await act({ action: "export" });
  const cols = ["name", "date", "start", "type", "typeWas", "title", "minutes", "easy", "z2", "z3", "countEasy", "count2", "count3", "fires", "bonus", "penalty", "points", "counted", "source", "note", "entered", "duplicate", "voided"];
  const stamp = (ts) => new Date(ts * 1000).toISOString();
  const cell = (v) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t]/.test(s) && Number.isNaN(Number(s))) s = "'" + s; // stop spreadsheets running it as a formula
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => cell(c === "start" || c === "entered" ? stamp(r[c]) : r[c])).join(","))].join("\n");
  const a = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "sufferfest.csv" });
  a.click(); URL.revokeObjectURL(a.href);
});
