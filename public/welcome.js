import { $, api, logIn, say, token } from "./common.js";
if (token()) location.replace("/");
if (new URLSearchParams(location.search).has("expired")) say($("#msg"), "That link was replaced. Ask the organizer for a new one.", true);
// An iPhone keeps logins separately for sites opened from the home screen, so this can be someone who is logged in elsewhere
else if (matchMedia("(display-mode: standalone)").matches) say($("#msg"), "Opening this from your home screen for the first time? Paste your personal link once. It’s on your Profile page in your browser.");
$("#form").onsubmit = async (e) => {
  e.preventDefault();
  // Takes the whole link or just the key at the end of it
  const key = /(?:^|[^0-9a-f])([0-9a-f]{40})(?![0-9a-f])/i.exec($("#key").value.trim())?.[1]?.toLowerCase();
  if (!key) return say($("#msg"), "That isn’t a personal link.", true);
  $("#go").disabled = true; say($("#msg"), "");
  try { await api("me", { auth: key }); logIn(key); location.replace("/"); }
  catch (err) { say($("#msg"), err.status === 401 ? "That link doesn’t work. Check that you copied all of it." : err.message, true); $("#go").disabled = false; }
};
