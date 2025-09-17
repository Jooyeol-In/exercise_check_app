/* 저장 구조
localStorage["exerciseLog"] = {
  "YYYY-MM-DD": { p1: boolean, p2: boolean }
}
*/

(function () {
  const STORAGE_KEY = "exerciseLog";
  const QUEUE_KEY = "syncQueue"; // [payload]

  // 하드코딩된 동기화 설정 (필요 시 값 수정)
  const PATIENT_ID = "patient-001"; // TODO: 환자 식별자
  const SHEETS_URL = ""; // TODO: Google Apps Script 웹앱 URL(…/exec)

  function formatDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseDate(yyyyMmDd) {
    const [y, m, d] = yyyyMmDd.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function getLog() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function setLog(log) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(log));
  }

  function getQueue() {
    try {
      const raw = localStorage.getItem(QUEUE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function setQueue(arr) {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(arr));
  }

  function getDayLog(dateStr) {
    const log = getLog();
    return log[dateStr] || { p1: false, p2: false };
  }

  function setDayLog(dateStr, value) {
    const log = getLog();
    log[dateStr] = value;
    setLog(log);
  }

  async function postToSheets(payload) {
    if (!SHEETS_URL) throw new Error("NO_SHEETS_URL");
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(SHEETS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      return await res.json().catch(() => ({}));
    } finally {
      clearTimeout(id);
    }
  }

  function enqueueSync(payload) {
    const q = getQueue();
    q.push(payload);
    setQueue(q);
  }

  async function flushQueue() {
    if (!navigator.onLine) return;
    if (!SHEETS_URL) return;
    let q = getQueue();
    if (q.length === 0) return;
    const remaining = [];
    for (const item of q) {
      try {
        await postToSheets(item);
      } catch (_) {
        remaining.push(item);
      }
    }
    setQueue(remaining);
  }

  function buildPayload(dateStr, dayLog) {
    return {
      action: "upsert",
      patientId: PATIENT_ID,
      date: dateStr,
      p1: !!dayLog.p1,
      p2: !!dayLog.p2,
      timestamp: new Date().toISOString(),
    };
  }

  function isToday(dateStr) {
    const todayStr = formatDate(new Date());
    return dateStr === todayStr;
  }

  function computeStreak(isBoth = false) {
    // 오늘부터 과거로 연속 true 카운트
    const log = getLog();
    let streak = 0;
    let day = new Date();
    while (true) {
      const key = formatDate(day);
      const v = log[key];
      const ok = isBoth ? (v?.p1 && v?.p2) : undefined;
      const cond = isBoth ? !!ok : undefined;
      // isBoth=false 인 경우: 별도 함수로 처리
      if (!isBoth) break;
      if (cond) {
        streak += 1;
        day.setDate(day.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  function computeStreakSingle(programKey) {
    const log = getLog();
    let streak = 0;
    let day = new Date();
    while (true) {
      const key = formatDate(day);
      const v = log[key];
      if (v?.[programKey]) {
        streak += 1;
        day.setDate(day.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  function recent7Days() {
    const arr = [];
    const today = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = formatDate(d);
      arr.push({ key, date: d, log: getDayLog(key) });
    }
    return arr;
  }

  function updateUIForDate(dateStr) {
    const { p1, p2 } = getDayLog(dateStr);
    document.getElementById("p1-done").checked = !!p1;
    document.getElementById("p2-done").checked = !!p2;
    const isTodayDate = isToday(dateStr);
    const p1El = document.getElementById("p1-done");
    const p2El = document.getElementById("p2-done");
    p1El.disabled = !isTodayDate;
    p2El.disabled = !isTodayDate;
    p1El.title = isTodayDate ? "오늘 완료 체크" : "오늘 날짜에만 체크할 수 있습니다";
    p2El.title = isTodayDate ? "오늘 완료 체크" : "오늘 날짜에만 체크할 수 있습니다";
  }

  function render7dSummary() {
    const container = document.getElementById("summary-7d");
    container.innerHTML = "";
    const days = recent7Days();
    let countP1 = 0, countP2 = 0, countBoth = 0;
    const dows = ["일", "월", "화", "수", "목", "금", "토"];
    days.forEach(({ key, date, log }) => {
      if (log.p1) countP1 += 1;
      if (log.p2) countP2 += 1;
      if (log.p1 && log.p2) countBoth += 1;
      const dow = dows[date.getDay()];
      const div = document.createElement("div");
      div.className = "day-pill";
      div.title = `${key} - P1:${log.p1 ? "O" : "X"}, P2:${log.p2 ? "O" : "X"}`;
      div.innerHTML = `
        <div class="dow">${dow}</div>
        <div class="dot-row">
          <span class="dot ${log.p1 && log.p2 ? "on both" : log.p1 ? "on p1" : ""}"></span>
          <span class="dot ${log.p1 && log.p2 ? "on both" : log.p2 ? "on p2" : ""}"></span>
        </div>
        <div style="font-size:12px;color:#94a3b8;">${key.slice(5)}</div>
      `;
      container.appendChild(div);
    });

    // Progress bars
    const setProg = (id, textId, val) => {
      const el = document.getElementById(id);
      const txt = document.getElementById(textId);
      el.value = val;
      txt.textContent = `${val}/7`;
    };
    setProg("prog-p1", "prog-p1-text", countP1);
    setProg("prog-p2", "prog-p2-text", countP2);
    setProg("prog-both", "prog-both-text", countBoth);

    // Streaks
    document.getElementById("streak-p1").textContent = String(computeStreakSingle("p1"));
    document.getElementById("streak-p2").textContent = String(computeStreakSingle("p2"));
    document.getElementById("streak-both").textContent = String(computeStreak(true));
  }

  function initDatePicker() {
    const datePicker = document.getElementById("datePicker");
    const todayStr = formatDate(new Date());
    datePicker.value = todayStr;
    updateUIForDate(todayStr);
    datePicker.addEventListener("change", (e) => {
      const val = e.target.value;
      updateUIForDate(val);
    });
  }

  function initCheckboxes() {
    function onChange(programKey) {
      const dateStr = document.getElementById("datePicker").value;
      if (!isToday(dateStr)) {
        // 방어적 가드 (UI에서 비활성화되지만 이중 체크)
        updateUIForDate(dateStr);
        return;
      }
      const current = getDayLog(dateStr);
      const input = document.getElementById(programKey === "p1" ? "p1-done" : "p2-done");
      const next = { ...current, [programKey]: input.checked };
      setDayLog(dateStr, next);
      render7dSummary();

      // 동기화 시도
      const payload = buildPayload(dateStr, next);
      if (!PATIENT_ID || !SHEETS_URL) {
        enqueueSync(payload);
        return;
      }
      if (!navigator.onLine) {
        enqueueSync(payload);
        return;
      }
      postToSheets(payload).catch(() => {
        enqueueSync(payload);
      });
    }

    document.getElementById("p1-done").addEventListener("change", () => onChange("p1"));
    document.getElementById("p2-done").addEventListener("change", () => onChange("p2"));
  }

  function init() {
    initDatePicker();
    initCheckboxes();
    render7dSummary();

    window.addEventListener("online", flushQueue);
    flushQueue();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();


