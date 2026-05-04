// 비교 도시 정의
const CITIES = [
  {
    id: "seoul",
    city: "서울",
    country: "Korea",
    tz: "Asia/Seoul",
    flag: flagKR(),
  },
  {
    id: "chennai",
    city: "첸나이",
    country: "India",
    tz: "Asia/Kolkata",
    flag: flagIN(),
  },
  {
    id: "bratislava",
    city: "브라티슬라바",
    country: "Slovakia",
    tz: "Europe/Bratislava",
    flag: flagSK(),
  },
  {
    id: "savannah",
    city: "서배너",
    country: "USA · Georgia",
    tz: "America/New_York",
    flag: flagUS(),
  },
];

const WORK_START = 8;   // 08:00
const WORK_END   = 17;  // 17:00 (exclusive)
const NIGHT_START = 22; // 22:00
const NIGHT_END   = 6;  // 06:00

let baseId = "seoul";              // 마지막으로 드래그한 도시 (overlap 기준 / 카드 강조)
let baseTimestamp = Date.now();    // 현재 표시 중인 절대 시간 (ms)
let isDragging = false;
let dragCityId = null;             // 현재 드래그 중인 도시
let followRealTime = true;
let realTimeTimer = null;

// ---------- 유틸: 타임존을 적용한 분 단위 변환 ----------

// 주어진 절대시간을 해당 타임존의 0~24시 단위 시간(소수)로 변환
function tzHourOf(timestamp, tz) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(timestamp));
  const get = (t) => parseInt(parts.find((p) => p.type === t).value, 10);
  let h = get("hour");
  if (h === 24) h = 0;
  return h + get("minute") / 60 + get("second") / 3600;
}

function tzDateString(timestamp, tz) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: tz,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(timestamp));
}

function tzClock(timestamp, tz) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: true,
    hour: "numeric",
    minute: "2-digit",
  }).formatToParts(new Date(timestamp));
  const get = (t) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    hm: `${get("hour")}:${get("minute")}`,
    ampm: get("dayPeriod"),
  };
}

// 타임존의 UTC 오프셋 (분 단위, 부호 포함) — DST 자동 반영
function tzOffsetMinutes(timestamp, tz) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = dtf.formatToParts(new Date(timestamp));
  const get = (t) => parseInt(parts.find((p) => p.type === t).value, 10);
  const asUTC = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") === 24 ? 0 : get("hour"),
    get("minute"),
    get("second")
  );
  return Math.round((asUTC - timestamp) / 60000);
}

function formatOffset(min) {
  const sign = min >= 0 ? "+" : "-";
  const m = Math.abs(min);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `UTC${sign}${h}${mm ? ":" + String(mm).padStart(2, "0") : ""}`;
}

// 지정된 절대시간이 해당 도시 기준 업무시간/심야인지
function classifyHour(hour) {
  if (hour >= WORK_START && hour < WORK_END) return "work";
  if (hour >= NIGHT_START || hour < NIGHT_END) return "night";
  return "off";
}

// ---------- 카드 렌더 ----------
function renderCards() {
  const root = document.getElementById("cards");
  root.innerHTML = "";
  CITIES.forEach((c) => {
    const hour = tzHourOf(baseTimestamp, c.tz);
    const klass = classifyHour(hour);
    const offset = formatOffset(tzOffsetMinutes(baseTimestamp, c.tz));
    const clock = tzClock(baseTimestamp, c.tz);
    const date = tzDateString(baseTimestamp, c.tz);

    const card = document.createElement("div");
    card.className = "card" + (c.id === baseId ? " is-base" : "") +
      (klass === "night" ? " is-night" : "");
    card.dataset.cityId = c.id;
    card.title = `${c.city}을(를) 기준 도시로 설정`;
    card.innerHTML = `
      <div class="card-head">
        <div>
          <div class="card-city">
            ${c.city}
            ${c.id === baseId ? '<span class="ref-chip">기준</span>' : ''}
          </div>
          <div class="card-country">${c.country} · ${offset}</div>
        </div>
        <div class="card-flag">${c.flag}</div>
      </div>
      <div class="card-time">${clock.hm}<span class="ampm">${clock.ampm}</span></div>
      <div class="card-date">${date}</div>
      <div class="card-meta">
        <span>${c.tz}</span>
        ${badgeFor(klass)}
      </div>
    `;
    card.addEventListener("click", () => {
      if (baseId !== c.id) {
        baseId = c.id;
        renderAll();
      }
    });
    root.appendChild(card);
  });
}

function badgeFor(klass) {
  if (klass === "work")  return `<span class="badge badge-work">업무시간</span>`;
  if (klass === "night") return `<span class="badge badge-night">심야</span>`;
  return `<span class="badge badge-off">업무외</span>`;
}

// ---------- 타임라인 렌더 ----------
function renderTimeline() {
  const wrap = document.getElementById("timelineWrap");
  wrap.innerHTML = "";
  CITIES.forEach((c) => {
    const row = document.createElement("div");
    row.className = "row";
    const offset = formatOffset(tzOffsetMinutes(baseTimestamp, c.tz));
    const hour = tzHourOf(baseTimestamp, c.tz);

    const track = buildTrack(c, hour);
    track.classList.add("draggable");
    if (c.id === baseId) track.classList.add("base");

    row.innerHTML = `
      <div class="row-label">
        <span class="city">${c.city}</span>
        <span class="offset">${offset}</span>
      </div>
    `;
    row.appendChild(track);
    wrap.appendChild(row);
  });

  attachDragHandlers();
}

function buildTrack(city, currentHour) {
  const track = document.createElement("div");
  track.className = "track";
  track.dataset.cityId = city.id;

  // night band (22-06)
  const nightLeft = document.createElement("div");
  nightLeft.className = "night-band";
  nightLeft.style.left = "0%";
  nightLeft.style.width = `${(NIGHT_END / 24) * 100}%`;
  track.appendChild(nightLeft);

  const nightRight = document.createElement("div");
  nightRight.className = "night-band";
  nightRight.style.left = `${(NIGHT_START / 24) * 100}%`;
  nightRight.style.width = `${((24 - NIGHT_START) / 24) * 100}%`;
  track.appendChild(nightRight);

  // work band (08-17)
  const work = document.createElement("div");
  work.className = "work-band";
  work.style.left = `${(WORK_START / 24) * 100}%`;
  work.style.width = `${((WORK_END - WORK_START) / 24) * 100}%`;
  track.appendChild(work);

  // hour ticks every 3h
  for (let h = 0; h <= 24; h++) {
    const tick = document.createElement("div");
    tick.className = "hour-tick" + (h % 6 === 0 ? " major" : "");
    tick.style.left = `${(h / 24) * 100}%`;
    track.appendChild(tick);
    if (h % 6 === 0 && h !== 24) {
      const label = document.createElement("div");
      label.className = "hour-label";
      label.style.left = `${(h / 24) * 100}%`;
      label.textContent = String(h).padStart(2, "0");
      track.appendChild(label);
    }
  }

  // now marker
  const marker = document.createElement("div");
  marker.className = "now-marker";
  marker.style.left = `${(currentHour / 24) * 100}%`;
  track.appendChild(marker);

  const label = document.createElement("div");
  label.className = "now-time";
  const h = Math.floor(currentHour);
  const m = Math.floor((currentHour - h) * 60);
  label.textContent = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  // 화면 가장자리에서 잘리는 것 방지
  let left = (currentHour / 24) * 100;
  if (left < 5) left = 5;
  if (left > 95) left = 95;
  label.style.left = `${left}%`;
  track.appendChild(label);

  return track;
}

// ---------- 드래그 / 인터랙션 ----------
function attachDragHandlers() {
  document.querySelectorAll(".track.draggable").forEach((t) => {
    const cityId = t.dataset.cityId;
    t.addEventListener("mousedown", (e) => {
      isDragging = true;
      dragCityId = cityId;
      baseId = cityId;
      followRealTime = false;
      updateFromPointer(e, cityId);
    });
    t.addEventListener("touchstart", (e) => {
      isDragging = true;
      dragCityId = cityId;
      baseId = cityId;
      followRealTime = false;
      updateFromPointer(e.touches[0], cityId);
    }, { passive: true });
  });

  if (!attachDragHandlers._global) {
    window.addEventListener("mousemove", (e) => {
      if (!isDragging || !dragCityId) return;
      updateFromPointer(e, dragCityId);
    });
    window.addEventListener("mouseup", () => {
      isDragging = false;
      dragCityId = null;
    });
    window.addEventListener("touchmove", (e) => {
      if (!isDragging || !dragCityId) return;
      updateFromPointer(e.touches[0], dragCityId);
    }, { passive: true });
    window.addEventListener("touchend", () => {
      isDragging = false;
      dragCityId = null;
    });
    attachDragHandlers._global = true;
  }
}

function updateFromPointer(e, cityId) {
  const track = document.querySelector(`.track[data-city-id="${cityId}"]`);
  if (!track) return;
  const rect = track.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const hour = ratio * 24;

  const tz = CITIES.find((c) => c.id === cityId).tz;
  baseTimestamp = setTzHour(baseTimestamp, tz, hour);
  renderAll();
}

// 주어진 timestamp의 해당 타임존 날짜를 유지한 채 시간(소수)을 hour로 바꾼 timestamp 반환
function setTzHour(timestamp, tz, hour) {
  // 1) 해당 타임존에서의 현재 날짜(연/월/일) 추출
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const get = (t) => parseInt(parts.find((p) => p.type === t).value, 10);
  const y = get("year"), mo = get("month"), d = get("day");

  // 2) 그 날짜의 해당 시각을 UTC라고 가정한 후, 해당 타임존 오프셋만큼 조정
  const h = Math.floor(hour);
  const min = Math.floor((hour - h) * 60);
  const naiveUTC = Date.UTC(y, mo - 1, d, h, min, 0);
  // naiveUTC가 "이 도시에서 h:min을 가리키는 UTC" 가 되어야 함.
  // 도시의 오프셋(naiveUTC 시점 기준)을 이용해 보정.
  const offsetMin = tzOffsetMinutes(naiveUTC, tz);
  return naiveUTC - offsetMin * 60000;
}

// ---------- Overlap (기준 도시 업무시간 → 다른 도시 환산) ----------
function renderOverlap() {
  const root = document.getElementById("overlapBars");
  root.innerHTML = "";

  const baseCity = CITIES.find((c) => c.id === baseId);
  const baseOffset = tzOffsetMinutes(baseTimestamp, baseCity.tz);

  // 설명 문구 갱신
  const desc = document.getElementById("overlapDesc");
  if (desc) {
    desc.innerHTML = `<strong style="color:var(--text)">${baseCity.city}</strong> 업무시간(08:00–17:00) 동안 다른 도시의 현지 시각. 진한 영역은 해당 도시도 업무시간인 구간입니다.`;
  }

  // 헤더 행: 기준 도시의 시간 스케일 (08–17)
  const headLabel = document.createElement("div");
  headLabel.className = "label scale-label";
  headLabel.innerHTML = `<span class="ref-tag">기준</span><span class="scale-city">${baseCity.city}</span>`;
  root.appendChild(headLabel);

  const scale = document.createElement("div");
  scale.className = "overlap-scale";
  const majorHours = new Set([WORK_START, 11, 14, WORK_END]);
  for (let h = WORK_START; h <= WORK_END; h++) {
    const p = (h - WORK_START) / (WORK_END - WORK_START);
    const tick = document.createElement("div");
    tick.className = "hour-tick" + (majorHours.has(h) ? " major" : "");
    tick.style.left = `${p * 100}%`;
    scale.appendChild(tick);
    if (majorHours.has(h)) {
      const num = document.createElement("div");
      num.className = "scale-num";
      if (h === WORK_START) num.classList.add("edge-left");
      else if (h === WORK_END) num.classList.add("edge-right");
      num.style.left = `${p * 100}%`;
      num.textContent = `${String(h).padStart(2, "0")}:00`;
      scale.appendChild(num);
    }
  }
  root.appendChild(scale);

  // 다른 도시 행들
  CITIES.filter((c) => c.id !== baseId).forEach((c) => {
    const cOffset = tzOffsetMinutes(baseTimestamp, c.tz);
    const offsetDiffH = (cOffset - baseOffset) / 60;

    const lbl = document.createElement("div");
    lbl.className = "label";
    lbl.innerHTML = `${c.city}<span class="off-diff">${formatDiff(offsetDiffH)}</span>`;
    root.appendChild(lbl);

    const track = document.createElement("div");
    track.className = "overlap-track tall";

    // 그 도시도 업무시간인 구간 진하게 칠하기
    const segs = findWorkSegments(offsetDiffH);
    segs.forEach(([a, b]) => {
      const seg = document.createElement("div");
      seg.className = "overlap-seg work";
      seg.style.left = `${a * 100}%`;
      seg.style.width = `${(b - a) * 100}%`;
      track.appendChild(seg);
    });

    // 매시 눈금
    for (let h = WORK_START; h <= WORK_END; h++) {
      const p = (h - WORK_START) / (WORK_END - WORK_START);
      const tick = document.createElement("div");
      tick.className = "hour-tick" + (h === WORK_START || h === WORK_END ? " major" : "");
      tick.style.left = `${p * 100}%`;
      track.appendChild(tick);
    }

    // 도시 시간 라벨: 양 끝 + 3시간 간격 중간 지점
    const labelHours = [WORK_START, 11, 14, WORK_END];
    labelHours.forEach((h) => {
      const p = (h - WORK_START) / (WORK_END - WORK_START);
      const cityHRaw = h + offsetDiffH;
      const cityH = ((cityHRaw % 24) + 24) % 24;
      const hh = Math.floor(cityH);
      const mm = Math.round((cityH - hh) * 60);
      const dayShift = cityHRaw < 0 ? "−1d" : (cityHRaw >= 24 ? "+1d" : "");

      const lab = document.createElement("div");
      lab.className = "city-time-label";
      if (h === WORK_START) lab.classList.add("edge-left");
      else if (h === WORK_END) lab.classList.add("edge-right");
      lab.style.left = `${p * 100}%`;
      lab.innerHTML = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}` +
        (dayShift ? `<span class="day-shift">${dayShift}</span>` : "");
      track.appendChild(lab);
    });

    root.appendChild(track);
  });
}

function findWorkSegments(offsetDiffH) {
  const span = WORK_END - WORK_START;
  const STEPS = 540; // 1분 해상도
  const segs = [];
  let inWork = false;
  let segStart = 0;
  for (let i = 0; i <= STEPS; i++) {
    const p = i / STEPS;
    const baseH = WORK_START + p * span;
    const cityH = ((baseH + offsetDiffH) % 24 + 24) % 24;
    const isWork = cityH >= WORK_START && cityH < WORK_END;
    if (isWork && !inWork) { segStart = p; inWork = true; }
    else if (!isWork && inWork) { segs.push([segStart, p]); inWork = false; }
  }
  if (inWork) segs.push([segStart, 1]);
  return segs;
}

function formatDiff(diffH) {
  if (diffH === 0) return "±0h";
  const sign = diffH > 0 ? "+" : "−";
  const abs = Math.abs(diffH);
  const hh = Math.floor(abs);
  const mm = Math.round((abs - hh) * 60);
  return `${sign}${hh}${mm ? ":" + String(mm).padStart(2, "0") : ""}h`;
}

// ---------- 컨트롤 ----------
function bindControls() {
  document.getElementById("resetBtn").addEventListener("click", () => {
    baseTimestamp = Date.now();
    followRealTime = true;
    renderAll();
  });
}

function startRealTimeTick() {
  if (realTimeTimer) clearInterval(realTimeTimer);
  realTimeTimer = setInterval(() => {
    if (followRealTime && !isDragging) {
      baseTimestamp = Date.now();
      renderAll();
    }
  }, 1000);
}

function renderAll() {
  renderCards();
  renderTimeline();
  renderOverlap();
}

// ---------- 국기 SVG ----------
function flagKR() {
  return `<svg viewBox="0 0 60 40" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
    <rect width="60" height="40" fill="#fff"/>
    <g transform="translate(30 20) rotate(-33.69)">
      <circle r="8" fill="#cd2e3a"/>
      <path d="M-8 0 a8 8 0 0 1 16 0 a4 4 0 0 1 -8 0 a4 4 0 0 0 -8 0z" fill="#0047a0"/>
    </g>
  </svg>`;
}
function flagIN() {
  return `<svg viewBox="0 0 60 40" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
    <rect width="60" height="13.33" y="0" fill="#ff9933"/>
    <rect width="60" height="13.33" y="13.33" fill="#fff"/>
    <rect width="60" height="13.34" y="26.66" fill="#138808"/>
    <circle cx="30" cy="20" r="4" fill="none" stroke="#000080" stroke-width="0.6"/>
  </svg>`;
}
function flagSK() {
  return `<svg viewBox="0 0 60 40" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
    <rect width="60" height="13.33" fill="#fff"/>
    <rect width="60" height="13.33" y="13.33" fill="#0b4ea2"/>
    <rect width="60" height="13.34" y="26.66" fill="#ee1c25"/>
  </svg>`;
}
function flagUS() {
  return `<svg viewBox="0 0 60 40" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
    <rect width="60" height="40" fill="#fff"/>
    ${[0,2,4,6,8,10,12].map(i => `<rect y="${i*40/13}" width="60" height="${40/13}" fill="#b22234"/>`).join("")}
    <rect width="24" height="${40*7/13}" fill="#3c3b6e"/>
  </svg>`;
}

// ---------- init ----------
bindControls();
renderAll();
startRealTimeTick();
