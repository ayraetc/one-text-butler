// One Text Butler — messy sentence -> tidy tasks.
// Pure functions, no network. Works for English and Chinese input.

const PEOPLE = [
  [/mom|mother|mum/i, "Mom"], [/妈妈|母亲/, "妈妈"],
  [/dad|father/i, "Dad"], [/爸爸|父亲/, "爸爸"],
  [/accountant/i, "Accountant"], [/会计/, "会计"],
  [/boss/i, "Boss"], [/老板/, "老板"],
  [/dentist/i, "Dentist"], [/牙医/, "牙医"],
  [/doctor/i, "Doctor"], [/医生/, "医生"],
  [/teacher/i, "Teacher"], [/老师/, "老师"],
  [/landlord/i, "Landlord"], [/房东/, "房东"],
  [/client/i, "Client"], [/客户/, "客户"],
];

const WEEKDAYS = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  "周日": 0, "周天": 0, "周一": 1, "周二": 2, "周三": 3, "周四": 4, "周五": 5, "周六": 6,
  "星期日": 0, "星期天": 0, "星期一": 1, "星期二": 2, "星期三": 3, "星期四": 4, "星期五": 5, "星期六": 6,
};

function atTime(date, hour, minute) {
  const d = new Date(date);
  d.setHours(hour, minute || 0, 0, 0);
  return d;
}

function parseClock(text, base) {
  let m = text.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (m) {
    let h = parseInt(m[1], 10) % 12;
    if (/pm/i.test(m[3])) h += 12;
    return { date: atTime(base, h, parseInt(m[2] || "0", 10)), label: m[0] };
  }
  m = text.match(/(早上|上午|中午|下午|晚上|夜里)?\s*(\d{1,2})\s*[点:：](\d{1,2})?\s*分?/);
  if (m && m[1]) {
    let h = parseInt(m[2], 10);
    if ((m[1] === "下午" || m[1] === "晚上" || m[1] === "夜里") && h < 12) h += 12;
    if (m[1] === "中午" && h < 12) h = 12;
    return { date: atTime(base, h, parseInt(m[3] || "0", 10)), label: m[0].trim() };
  }
  if (/morning|早上|上午/i.test(text)) return { date: atTime(base, 9, 0), label: "morning" };
  if (/afternoon|下午/i.test(text)) return { date: atTime(base, 15, 0), label: "afternoon" };
  if (/evening|tonight|晚上|今晚/i.test(text)) return { date: atTime(base, 20, 0), label: "evening" };
  if (/noon|中午/i.test(text)) return { date: atTime(base, 12, 0), label: "noon" };
  return null;
}

export function parseWhen(text, now = new Date()) {
  const lower = text.toLowerCase();
  let day = new Date(now);
  let dayLabel = null;

  const inHours = lower.match(/in\s+(\d+)\s*hours?/) || text.match(/(\d+)\s*小时后/);
  if (inHours) {
    const d = new Date(now.getTime() + parseInt(inHours[1], 10) * 3600e3);
    return { date: d, label: inHours[0] };
  }
  const inMins = lower.match(/in\s+(\d+)\s*minutes?/) || text.match(/(\d+)\s*分钟后/);
  if (inMins) {
    const d = new Date(now.getTime() + parseInt(inMins[1], 10) * 60e3);
    return { date: d, label: inMins[0] };
  }

  const nextDow = lower.match(/\bnext\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/)
    || text.match(/下(?:周|星期)([一二三四五六日天])/);
  if (/day after tomorrow|后天/.test(lower)) { day.setDate(day.getDate() + 2); dayLabel = "day after tomorrow"; }
  else if (/tomorrow|明天/.test(lower)) { day.setDate(day.getDate() + 1); dayLabel = "tomorrow"; }
  else if (nextDow) {
    const dow = WEEKDAYS[nextDow[1]] ?? WEEKDAYS["周" + nextDow[1]];
    let add = (dow - day.getDay() + 7) % 7;
    if (add === 0) add = 7;
    day.setDate(day.getDate() + add);
    dayLabel = nextDow[0];
  }
  else if (/next week|下周|下星期/.test(lower)) { day.setDate(day.getDate() + 7); dayLabel = "next week"; }
  else if (/tonight|今晚|today|今天/.test(lower)) { dayLabel = "today"; }
  else {
    for (const [name, dow] of Object.entries(WEEKDAYS)) {
      if (lower.includes(name)) {
        let add = (dow - day.getDay() + 7) % 7;
        if (add === 0) add = 7;
        day.setDate(day.getDate() + add);
        dayLabel = name;
        break;
      }
    }
  }

  const clock = parseClock(text, day);
  if (clock) return { date: clock.date, label: [dayLabel, clock.label].filter(Boolean).join(" ") };
  if (dayLabel) return { date: atTime(day, 9, 0), label: dayLabel };
  return null;
}

export function parsePerson(text) {
  for (const [re, name] of PEOPLE) if (re.test(text)) return name;
  const m = text.match(/\b(?:call|text|email|message|meet|ask|tell)\s+([A-Z][a-z]+)\b/i);
  if (m && !/^(me|tomorrow|today|tonight|at|on|in|the|my|a|an)$/i.test(m[1])) {
    return m[1].charAt(0).toUpperCase() + m[1].slice(1);
  }
  return null;
}

function cleanTitle(clause) {
  return clause
    .replace(/^(please\s+)?(remind me to|remind me|remember to|don't forget to|note to self:?)\b\s*/i, "")
    .replace(/^\s*to\s+/i, "")
    .replace(/^(提醒我|记得|别忘了|帮我记一下|记一下)[：:]?\s*/, "")
    .replace(/\b(day after tomorrow|tomorrow|today|tonight|next week)\b/gi, "")
    .replace(/\bnext\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi, "")
    .replace(/\b(on\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi, "")
    .replace(/\b(morning|afternoon|evening|noon)\b/gi, "")
    .replace(/\bat\s+\d{1,2}(:\d{2})?\s*(am|pm)\b/gi, "")
    .replace(/\bin\s+\d+\s*(hours?|minutes?)\b/gi, "")
    .replace(/下(?:周|星期)[一二三四五六日天]/g, "")
    .replace(/(?:周|星期)[一二三四五六日天]/g, "")
    .replace(/(明天|后天|今天|今晚|下周|下星期)/g, "")
    .replace(/(早上|上午|中午|下午|晚上|夜里|今晚|今早)?\s*\d{1,2}\s*[点:：](\d{1,2})?\s*分?/g, (m, p1) => (p1 ? "" : m))
    .replace(/\d+\s*(小时后|分钟后)/g, "")
    .replace(/(提醒我|记得|别忘了)/g, "")
    .replace(/^(早上|上午|中午|下午|晚上|夜里)\s*/, "")
    .replace(/^\s*\d{1,2}\s*[点:：](\d{1,2})?\s*分?\s*/, "")
    .replace(/^\s*to\s+/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[，,、\s]+|[，,、\s]+$/g, "")
    .trim();
}

export function parseSentence(input, now = new Date()) {
  const text = String(input || "").trim();
  if (!text) return [];
  const sentenceWhen = parseWhen(text, now);
  const clauses = text
    .split(/[,，;；]|\band then\b|\bthen\b|\band\b|顺便|然后|还有|另外|以及/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 1);

  const tasks = [];
  for (const clause of clauses) {
    const title = cleanTitle(clause);
    if (!title) continue;
    const when = parseWhen(clause, now) || sentenceWhen;
    tasks.push({
      title: title.charAt(0).toUpperCase() + title.slice(1),
      when: when ? when.date.toISOString() : null,
      whenLabel: when ? when.label : null,
      person: parsePerson(clause),
      done: false,
    });
  }
  return tasks;
}

export function formatWhen(iso, locale = "en") {
  if (!iso) return locale === "zh" ? "没定时间" : "No time set";
  const d = new Date(iso);
  return d.toLocaleString(locale === "zh" ? "zh-CN" : "en-US", {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}
