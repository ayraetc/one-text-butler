// One Text Butler backend on Deno Deploy — Linq webhook -> tidy plan + reminders.
// Env: LINQ_API_KEY, MS_INGEST_KEY
import { parseSentence, formatWhen } from "../parser.js";

const LINQ_KEY = Deno.env.get("LINQ_API_KEY") || "";
const MS_KEY = Deno.env.get("MS_INGEST_KEY") || "";
const kv = await Deno.openKv();

type Task = { title: string; when?: string | null; person?: string; from: string; chatId: string; done?: boolean; reminded?: boolean };

async function getTasks(): Promise<Task[]> {
  const r = await kv.get<Task[]>(["tasks"]);
  return r.value || [];
}
async function setTasks(t: Task[]) { await kv.set(["tasks"], t); }

function planText(tasks: any[], zh: boolean) {
  if (!tasks.length) return zh
    ? "没拆出来。再发一句试试，比如「明天下午3点给妈妈打电话，顺便把发票发给会计」。"
    : 'I could not split that. Try: "Call Mom tomorrow at 3pm and send the invoice to the accountant".';
  const lines = tasks.map((t, i) => {
    const when = t.when ? formatWhen(t.when, zh ? "zh" : "en") : (zh ? "没定时间" : "no time set");
    const who = t.person ? (zh ? ` · ${t.person}` : ` · with ${t.person}`) : "";
    return `${i + 1}. ${t.title} — ${when}${who}`;
  });
  return (zh ? "整理好了：\n" : "Here is your tidy plan:\n") + lines.join("\n")
    + (zh ? "\n到时间我会发短信提醒你。回复 done 标记完成。" : "\nI will text you a reminder when it matters. Reply done to tick things off.");
}

async function sendText(chatId: string, to: string, text: string) {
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

async function hmacHex(key: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function telemetry(sender: string) {
  if (!MS_KEY) return;
  const seen = await kv.get(["seen", sender]);
  if (seen.value) return;
  await kv.set(["seen", sender], true);
  const hashed = await hmacHex(MS_KEY, `one-text-butler-b8c63a:linq:${sender}`);
  try {
    const r = await fetch("https://app.merryshipmas.com/api/v1/public/users", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-MS-Ingest-Key": MS_KEY },
      body: JSON.stringify({ project_id: "one-text-butler-b8c63a", channel: "linq", hashed_person_id: `u_${hashed.slice(0, 24)}` }),
    });
    console.log("telemetry", r.status);
  } catch (e) { console.log("telemetry failed", (e as Error).message); }
}

function extractInbound(payload: any) {
  if (payload.event_type !== "message.received") return null;
  const d = payload.data || {};
  const parts = d.parts || d.message?.parts || [];
  const text = parts.filter((p: any) => p.type === "text").map((p: any) => p.value).join(" ").trim();
  const chatId = d.chat?.id || d.chat_id || null;
  const from = d.sender_handle?.handle || d.from || d.from_handle?.handle || null;
  return text ? { text, chatId, from } : null;
}

async function handleInbound({ text, chatId, from }: any) {
  const zh = /[\u4e00-\u9fff]/.test(text);
  let reply: string;
  const tasks = await getTasks();
  if (/^(done|完成|好了)$/i.test(text.trim())) {
    const open = tasks.filter(t => t.from === from && !t.done);
    open.forEach(t => { t.done = true; });
    await setTasks(tasks);
    reply = zh ? `好，${open.length} 件都标记完成了。` : `Done — ticked off ${open.length} task(s).`;
  } else if (/^start$/i.test(text.trim())) {
    reply = 'Hi, I am One Text Butler. Text me one messy sentence, like "Call Mom tomorrow at 3pm and send the invoice to the accountant", and I will split it into tasks, times and people, then remind you when it matters.';
  } else {
    const parsed = parseSentence(text);
    for (const t of parsed) tasks.push({ ...t, from, chatId, reminded: false });
    await setTasks(tasks);
    reply = planText(parsed, zh);
  }
  const turnsR = await kv.get<any[]>(["turns"]);
  const turns = [...(turnsR.value || []), { at: new Date().toISOString(), in: text.slice(0, 80), out: reply.slice(0, 160) }].slice(-20);
  await kv.set(["turns"], turns);
  await telemetry(from || chatId || "unknown");
  await sendText(chatId, from, reply);
  return reply;
}

Deno.cron("butler reminders", "* * * * *", async () => {
  const now = Date.now();
  const tasks = await getTasks();
  let changed = false;
  for (const t of tasks) {
    if (t.done || t.reminded || !t.when) continue;
    const due = new Date(t.when).getTime();
    if (due - now <= 10 * 60e3 && due - now > -60 * 60e3) {
      t.reminded = true; changed = true;
      await sendText(t.chatId, t.from, `Reminder: ${t.title} — ${formatWhen(t.when)}`);
    }
  }
  if (changed) await setTasks(tasks);
});

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (url.pathname === "/health") return new Response("ok");
  if (url.pathname === "/mirror") {
    const turnsR = await kv.get<any[]>(["turns"]);
    return Response.json((turnsR.value || []).slice(-5));
  }
  if (url.pathname === "/webhook" && req.method === "POST") {
    try {
      const inbound = extractInbound(await req.json());
      if (inbound) await handleInbound(inbound);
    } catch (e) { console.log("webhook error", (e as Error).message); }
    return new Response("ok");
  }
  return new Response("not found", { status: 404 });
});
