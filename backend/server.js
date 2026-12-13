// One Text Butler backend — Linq iMessage webhook -> tidy plan reply + reminders.
// Node stdlib only. Env: PORT, LINQ_API_KEY, MS_INGEST_KEY, BUTLER_NUMBER
process.env.TZ = "Asia/Singapore";
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import { parseSentence, formatWhen } from "./parser.js";

const PORT = process.env.PORT || 8787;
const LINQ_KEY = process.env.LINQ_API_KEY || "";
const MS_KEY = process.env.MS_INGEST_KEY || "";
const DATA = new URL("./data.json", import.meta.url).pathname;

let store = { tasks: [], turns: [], seenSenders: [] };
try { store = JSON.parse(fs.readFileSync(DATA, "utf8")); } catch {}
const save = () => fs.writeFileSync(DATA, JSON.stringify(store, null, 2));

function planText(tasks, zh) {
  if (!tasks.length) return zh
    ? "没拆出来。再发一句试试，比如「明天下午3点给妈妈打电话，顺便把发票发给会计」。"
    : "I could not split that. Try: \"Call Mom tomorrow at 3pm and send the invoice to the accountant\".";
  const lines = tasks.map((t, i) => {
    const when = t.when ? formatWhen(t.when, zh ? "zh" : "en") : (zh ? "没定时间" : "no time set");
    const who = t.person ? (zh ? ` · ${t.person}` : ` · with ${t.person}`) : "";
    return `${i + 1}. ${t.title} — ${when}${who}`;
  });
  return (zh ? "整理好了：\n" : "Here is your tidy plan:\n") + lines.join("\n")
    + (zh ? "\n到时间我会发短信提醒你。回复 done 标记完成。" : "\nI will text you a reminder when it matters. Reply done to tick things off.");
}

async function sendText(chatId, to, text) {
  if (!LINQ_KEY) { console.log("[dry-run send]", chatId || to, text); return; }
  const url = chatId
    ? `https://api.linqapp.com/api/partner/v3/chats/${chatId}/messages`
    : "https://api.linqapp.com/api/partner/v3/messages";
  const body = chatId
    ? { parts: [{ type: "text", value: text }] }
    : { to: [to], message: { parts: [{ type: "text", value: text }] } };
  const r = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${LINQ_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  console.log("linq send", r.status, await r.text().catch(() => ""));
}

async function telemetry(sender) {
  if (!MS_KEY || store.seenSenders.includes(sender)) return;
  store.seenSenders.push(sender); save();
  const hashed = crypto.createHmac("sha256", MS_KEY).update(`one-text-butler-b8c63a:linq:${sender}`).digest("hex");
  try {
    const r = await fetch("https://app.merryshipmas.com/api/v1/public/users", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-MS-Ingest-Key": MS_KEY },
      body: JSON.stringify({ project_id: "one-text-butler-b8c63a", channel: "linq", hashed_person_id: `u_${hashed.slice(0, 24)}` }),
    });
    console.log("telemetry", r.status);
  } catch (e) { console.log("telemetry failed", e.message); }
}

function extractInbound(payload) {
  if (payload.event_type !== "message.received") return null;
  const d = payload.data || {};
  const parts = d.parts || d.message?.parts || [];
  const text = parts.filter(p => p.type === "text").map(p => p.value).join(" ").trim();
  const chatId = d.chat?.id || d.chat_id || null;
  const from = d.sender_handle?.handle || d.from || d.from_handle?.handle || null;
  return text ? { text, chatId, from } : null;
}

async function handleInbound({ text, chatId, from }) {
  const zh = /[\u4e00-\u9fff]/.test(text);
  let reply;
  if (/^(done|完成|好了)$/i.test(text.trim())) {
    const open = store.tasks.filter(t => t.from === from && !t.done);
    open.forEach(t => { t.done = true; }); save();
    reply = zh ? `好，${open.length} 件都标记完成了。` : `Done — ticked off ${open.length} task(s).`;
  } else if (/^start$/i.test(text.trim())) {
    reply = zh
      ? "你好，我是 One Text Butler。把脑子里乱糟糟的一句话发给我，比如「明天下午3点给妈妈打电话，顺便把发票发给会计」，我拆成任务、时间、人物，到点提醒你。"
      : "Hi, I am One Text Butler. Text me one messy sentence, like \"Call Mom tomorrow at 3pm and send the invoice to the accountant\", and I will split it into tasks, times and people, then remind you when it matters.";
  } else {
    const tasks = parseSentence(text);
    for (const t of tasks) store.tasks.push({ ...t, from, chatId, reminded: false });
    save();
    reply = planText(tasks, zh);
  }
  store.turns.push({ at: new Date().toISOString(), in: text.slice(0, 80), out: reply.slice(0, 160) });
  store.turns = store.turns.slice(-20); save();
  await telemetry(from || chatId || "unknown");
  await sendText(chatId, from, reply);
  return reply;
}

// Reminder loop: text 10 minutes before, once.
setInterval(async () => {
  const now = Date.now();
  for (const t of store.tasks) {
    if (t.done || t.reminded || !t.when) continue;
    const due = new Date(t.when).getTime();
    if (due - now <= 10 * 60e3 && due - now > -60 * 60e3) {
      t.reminded = true; save();
      await sendText(t.chatId, t.from, `Reminder: ${t.title} — ${formatWhen(t.when)}`);
    }
  }
}, 60e3);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/health") { res.end("ok"); return; }
  if (url.pathname === "/mirror") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(store.turns.slice(-5)));
    return;
  }
  if (url.pathname === "/webhook" && req.method === "POST") {
    let raw = "";
    for await (const c of req) raw += c;
    res.end("ok");
    try {
      const inbound = extractInbound(JSON.parse(raw));
      if (inbound) await handleInbound(inbound);
    } catch (e) { console.log("webhook error", e.message); }
    return;
  }
  res.statusCode = 404; res.end("not found");
});
server.listen(PORT, () => console.log("butler backend on", PORT, LINQ_KEY ? "(live)" : "(dry-run, no LINQ_API_KEY)"));
