function toggleTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  document.getElementById('themeText').textContent = isDark ? 'Dark Mode' : 'Light Mode';
  document.getElementById('moonIcon').setAttribute('class', isDark ? 'icon-on' : 'icon-off');
  document.getElementById('sunIcon').setAttribute('class', isDark ? 'icon-off' : 'icon-on');
  localStorage.setItem('neon_theme', isDark ? 'dark' : 'light');
  updateNavLogo();
}

if (localStorage.getItem('neon_theme') === 'light') toggleTheme();

// พื้นหลัง 6 เหลี่ยม 3 มิติ + เฟดสว่างนุ่มนวล
const canvas = document.getElementById('hexCanvas');
const ctx = canvas.getContext('2d');
let w = canvas.width = window.innerWidth, h = canvas.height = window.innerHeight, mx = -999, my = -999;
window.onresize = () => { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; };
window.onmousemove = (e) => { mx = e.clientX; my = e.clientY; };
window.onmouseleave = () => { mx = -999; my = -999; };

let lightProgress = document.documentElement.classList.contains('dark') ? 0 : 1;
function lerpColor(c1, c2, t) { const v = Math.round(c1 + (c2 - c1) * t); return `rgb(${v},${v},${v})`; }

// เก็บค่าความนูนของแต่ละช่องเพื่อให้มีแรงเฉื่อย (ค่อยๆ ลอยและค่อยๆ ยุบตัวลงอย่างเป็นธรรมชาติ)

const hexSpringMap = new Map();

function drawHex() {
  const targetLight = document.documentElement.classList.contains('dark') ? 0 : 1;
  lightProgress += (targetLight - lightProgress) * 0.045;
  ctx.clearRect(0, 0, w, h);

  const r = 18, dx = r * 1.732, dy = r * 1.5, maxDist = 165, hexes = [];

  // ลำแสงแดดธรรมชาติไหลพาดเฉียงแบบนุ่มนวล
  const diagSpan = w + h + 800;
  const sweepPos = ((performance.now() * 0.11) % diagSpan) - 400;
  const beamWidth = 340;

  for (let row = -1; row < h / dy + 2; row++) {
    for (let col = -1; col < w / dx + 2; col++) {
      const baseCx = col * dx + (row % 2 ? dx / 2 : 0), baseCy = row * dy;
      const cellKey = `${row}_${col}`;

      // 1. คำนวณระยะเมาส์แบบโค้งมน
      const dist = Math.hypot(baseCx - mx, baseCy - my);
      let targetLift = 0;
      if (dist < maxDist) {
        const normDist = dist / maxDist;
        targetLift = Math.pow(Math.cos(normDist * Math.PI * 0.5), 2.0);
      }

      // 2. แรงเฉื่อยสมดุล (ลอยขึ้นไว 0.24 / ยุบตัวลงไวและนุ่มนวล 0.14 + ล้างค่าทิ้งเมื่อราบสนิท)
      let currentLift = hexSpringMap.get(cellKey) || 0;
      if (targetLift > 0 || currentLift > 0) {
        const easeSpeed = targetLift > currentLift ? 0.24 : 0.14;
        currentLift += (targetLift - currentLift) * easeSpeed;
        if (currentLift < 0.005) {
          currentLift = 0;
          hexSpringMap.delete(cellKey); // ล้างออกจากหน่วยความจำทันทีเมื่อยุบราบสนิท
        } else {
          hexSpringMap.set(cellKey, currentLift);
        }
      }

      // 3. แสงแดดธรรมชาติไหลผ่านแบบสมูท
      const diagCoord = baseCx + (baseCy * 0.72);
      const beamDist = Math.abs(diagCoord - sweepPos);
      let sunSheen = 0;
      if (beamDist < beamWidth) {
        const norm = beamDist / beamWidth;
        sunSheen = Math.pow(0.5 * (1 + Math.cos(Math.PI * norm)), 1.6);
      }

      hexes.push({ baseCx, baseCy, lift: currentLift, sunSheen });
    }
  }
  hexes.sort((a, b) => a.lift - b.lift);

  const topNormal = lerpColor(30, 255, lightProgress), topLift = lerpColor(42, 255, lightProgress);
  const botNormal = lerpColor(12, 224, lightProgress), botLift = lerpColor(18, 236, lightProgress);
  const sideColor = lerpColor(6, 195, lightProgress);

  for (const hex of hexes) {
    const { baseCx, baseCy, lift, sunSheen } = hex;
    const cx = baseCx, cy = baseCy - (lift * 6.5), innerR = r - 1.6;
    const depth = 3.0 + (lift * 4.5);

    ctx.save();

    // เงาตกกระทบพื้นด้านล่าง
    ctx.shadowColor = `rgba(0, 0, 0, ${0.72 - (0.50 * lightProgress)})`;
    ctx.shadowBlur = 4 + (lift * 14);
    ctx.shadowOffsetY = 2.5 + (lift * 8);

    // 1. ฐานความหนา 3 มิติ
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = cx + innerR * Math.cos(a), py = (cy + depth) + innerR * Math.sin(a);
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = sideColor;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // 2. ผิวหน้าหกเหลี่ยมด้านบน
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = cx + innerR * Math.cos(a), py = cy + innerR * Math.sin(a);
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();

    const grad = ctx.createLinearGradient(cx - innerR, cy - innerR, cx + innerR, cy + innerR);
    grad.addColorStop(0, lift > 0.05 ? topLift : topNormal);
    grad.addColorStop(1, lift > 0.05 ? botLift : botNormal);
    ctx.fillStyle = grad;
    ctx.fill();

    // 3. แสงแดดธรรมชาติไหลเคลือบผิวหน้าอย่างนุ่มนวล
    if (sunSheen > 0.005) {
      const sunGrad = ctx.createLinearGradient(cx - innerR, cy - innerR, cx + innerR, cy + innerR);
      if (lightProgress < 0.5) {
        sunGrad.addColorStop(0, `rgba(255, 248, 232, ${sunSheen * 0.16})`);
        sunGrad.addColorStop(0.5, `rgba(255, 252, 242, ${sunSheen * 0.08})`);
        sunGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      } else {
        sunGrad.addColorStop(0, `rgba(255, 255, 255, ${sunSheen * 0.78})`);
        sunGrad.addColorStop(0.6, `rgba(255, 248, 228, ${sunSheen * 0.35})`);
        sunGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      }
      ctx.fillStyle = sunGrad;
      ctx.fill();
    }

    // 4. สันขอบรับแสง 3 มิติ
    const edgeGrad = ctx.createLinearGradient(cx - innerR, cy - innerR, cx + innerR, cy + innerR);
    const rimAlpha = (lightProgress < 0.5 ? 0.10 : 0.65) + (sunSheen * 0.22) + (lift * 0.32);
    edgeGrad.addColorStop(0, `rgba(255, 252, 242, ${Math.min(0.92, rimAlpha)})`);
    edgeGrad.addColorStop(1, lightProgress < 0.5 ? 'rgba(0, 0, 0, 0.5)' : 'rgba(148, 163, 184, 0.35)');
    ctx.strokeStyle = edgeGrad;
    ctx.lineWidth = 1.1 + (lift * 0.4);
    ctx.stroke();

    ctx.restore();
  }
  requestAnimationFrame(drawHex);
}
drawHex();


// เชื่อมต่อ Google Drive ดึงรูปผลงานสุ่ม 20 รูป + ดึงอัลบั้มลูกค้า
const G_DRIVE_API = 'https://www.' + 'googleapis.com' + '/drive/v3/files';
let allCustomerAlbums = [];
let portfolioBatch = [];
let slideIndex = 0;

async function fetchPortfolioSlides() {
  // ล้างค่าเก่าที่อาจเก็บเป็น URL เต็มออกอัตโนมัติ (ไม่ใช้เครื่องหมายวงเล็บเหลี่ยม)
  let savedId = localStorage.getItem('neon_portfolio_folder_id') || '';
  if (savedId.includes('folders/')) {
    savedId = savedId.split('folders/').pop().split('?').shift().split('/').shift();
    localStorage.setItem('neon_portfolio_folder_id', savedId);
  }

  const folderId = savedId || ((typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.portfolioFolderId : '');
  if (!folderId || typeof SITE_CONFIG === 'undefined') return;

  const q = encodeURIComponent(`'${folderId}' in parents and mimeType contains 'image/' and trashed = false`);
  const url = `${G_DRIVE_API}?q=${q}&fields=files(id,name)&pageSize=100&key=${SITE_CONFIG.googleDrive.apiKey}`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (data.error) {
      console.error('Portfolio Drive Error:', data.error.message);
      return;
    }
    if (data.files && data.files.length > 0) {
      portfolioBatch = data.files.sort(() => 0.5 - Math.random()).slice(0, 20);
      slideIndex = 0;
      showNextSlide();
    }
  } catch (e) {}
}

let activeSlideLayer = 'A';

function showNextSlide() {
  if (portfolioBatch.length === 0) return;
  if (slideIndex >= portfolioBatch.length) {
    fetchPortfolioSlides();
    return;
  }

  const file = portfolioBatch.at(slideIndex);
  const nextUrl = 'https://drive.' + 'google.com' + '/thumbnail?id=' + file.id + '&sz=w1400';
  const fallbackUrl = 'https://lh3.' + 'googleusercontent.com' + '/d/' + file.id + '=w1400';
  
  const isA = (activeSlideLayer === 'A');
  const currentImg = document.getElementById(isA ? 'heroSlideA' : 'heroSlideB');
  const nextImg = document.getElementById(isA ? 'heroSlideB' : 'heroSlideA');
  const currentBlur = document.getElementById(isA ? 'heroBlurA' : 'heroBlurB');
  const nextBlur = document.getElementById(isA ? 'heroBlurB' : 'heroBlurA');
  if (!currentImg || !nextImg) return;

  nextImg.referrerPolicy = 'no-referrer';
  currentImg.referrerPolicy = 'no-referrer';
  nextBlur.referrerPolicy = 'no-referrer';
  currentBlur.referrerPolicy = 'no-referrer';

  const preloader = new Image();
  preloader.referrerPolicy = 'no-referrer';
  preloader.onload = () => {
    // บังคับแสดงภาพเต็มใบ 100% ทุกภาพ (ไม่ซูมตัดขอบทั้งแนวนอนและแนวตั้ง)
    nextImg.classList.remove('is-landscape');

    nextImg.src = preloader.src;
    nextBlur.src = preloader.src;

    nextBlur.style.zIndex = '1';
    currentBlur.style.zIndex = '0';
    nextImg.style.zIndex = '3';
    currentImg.style.zIndex = '2';

    // เปิดพื้นหลังเบลอซ้อนด้านหลังให้เต็มกรอบสวยงามทุกภาพ
    nextBlur.style.opacity = '1';
    currentBlur.style.opacity = '0';
    nextImg.style.opacity = '1';
    currentImg.style.opacity = '0';

    activeSlideLayer = isA ? 'B' : 'A';
  };

  preloader.onerror = () => {
    if (preloader.src !== fallbackUrl) preloader.src = fallbackUrl;
  };
  preloader.src = nextUrl;

  slideIndex++;
}

setInterval(showNextSlide, 4500);

let selectedEventId = '';
let allEventsList = [];

async function fetchAllEvents() {
  const rootId = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.rootEventsFolderId : '';
  const container = document.getElementById('albumListContainer');
  if (!rootId || rootId.includes('ใส่_ID')) {
    container.innerHTML = `<div style="font-size:13px; color:var(--sub);">กรุณาใส่ ID โฟลเดอร์แม่ใหญ่สุดในไฟล์ config.js</div>`;
    return;
  }
  const q = encodeURIComponent(`'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const url = `${G_DRIVE_API}?q=${q}&orderBy=createdTime desc&fields=files(id,name)&pageSize=50&key=${SITE_CONFIG.googleDrive.apiKey}`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (data.error) {
      container.innerHTML = `<div style="font-size:13px; color:#ef4444;">แจ้งเตือนจาก Drive: ${data.error.message}</div>`;
      return;
    }
    allEventsList = data.files || [];
    if (allEventsList.length > 0 && !selectedEventId) {
      selectedEventId = allEventsList.at(0).id; // ดึงงานแรกสุดในรายการมาแสดง
    }
    fetchCustomerAlbums();
  } catch (e) {
    container.innerHTML = `<div style="font-size:13px; color:#ef4444;">เชื่อมต่อ Google Drive ไม่สำเร็จ กรุณาเช็กอินเทอร์เน็ต</div>`;
  }
}

async function fetchCustomerAlbums() {
  const container = document.getElementById('albumListContainer');
  if (!selectedEventId) {
    container.innerHTML = `<div style="font-size:13px; color:var(--sub);">ยังไม่มีงานอีเวนต์ในระบบ</div>`;
    return;
  }
  const q = encodeURIComponent(`'${selectedEventId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const url = `${G_DRIVE_API}?q=${q}&orderBy=name&fields=files(id,name)&pageSize=100&key=${SITE_CONFIG.googleDrive.apiKey}`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    allCustomerAlbums = data.files || [];
    filterAlbums();
  } catch (e) {}
}

function changeEvent(eventId) {
  selectedEventId = eventId;
  fetchCustomerAlbums();
}

function slideEvents(direction) {
  const track = document.getElementById('eventScrollTrack');
  if (track) track.scrollBy({ left: direction * 200, behavior: 'smooth' });
}

function slideAlbums(direction) {
  const track = document.getElementById('albumSliderTrack');
  if (track) track.scrollBy({ left: direction * (track.clientWidth * 0.85), behavior: 'smooth' });
}

function filterAlbums() {
  const kw = document.getElementById('albumSearchInput').value.toLowerCase();
  const container = document.getElementById('albumListContainer');
  container.style.display = 'block';

  let html = `<div style="display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:14px;">
    <div class="event-bar-wrap">
      <button type="button" onclick="slideEvents(-1)" class="btn" style="padding:6px 10px; background:var(--bg); color:var(--txt); border:1px solid var(--bd); flex-shrink:0;">‹</button>
      <div id="eventScrollTrack" class="event-scroll-track">
        ${allEventsList.map(ev => {
          const isActive = ev.id === selectedEventId;
          return `<button type="button" onclick="changeEvent('${ev.id}')" class="btn" style="background:${isActive ? '#00f0ff' : 'var(--bg)'}; color:${isActive ? '#09090b' : 'var(--txt)'}; border:1px solid ${isActive ? '#00f0ff' : 'var(--bd)'};">${ev.name}</button>`;
        }).join('')}
      </div>
      <button type="button" onclick="slideEvents(1)" class="btn" style="padding:6px 10px; background:var(--bg); color:var(--txt); border:1px solid var(--bd); flex-shrink:0;">›</button>
    </div>

    <div style="display:flex; gap:6px; align-items:center; flex-shrink:0;">
      <span style="font-size:11px; color:var(--sub);">คิว:</span>
      <button type="button" onclick="slideAlbums(-1)" class="btn" style="padding:6px 11px; background:var(--bg); color:var(--txt); border:1px solid var(--bd);">◀</button>
      <button type="button" onclick="slideAlbums(1)" class="btn" style="padding:6px 11px; background:var(--bg); color:var(--txt); border:1px solid var(--bd);">▶</button>
    </div>
  </div>`;

  const filtered = allCustomerAlbums.filter(a => a.name.toLowerCase().includes(kw));
  if (filtered.length === 0) {
    html += `<div style="font-size:13px; color:var(--sub); padding:12px 0;">ไม่พบอัลบั้มลูกค้าในงานนี้</div>`;
  } else {
    html += `<div class="album-slider-wrap"><div id="albumSliderTrack" class="album-track">`;
    html += filtered.map(album => {
      const driveUrl = 'https://drive.' + 'google.com' + '/drive/folders/' + album.id;
      return `<div class="box">
        <div>
          <div style="font-size:11px; color:var(--sub);">อัลบั้มพร้อมส่ง</div>
          <div style="font-weight:bold; font-size:14px;">${album.name}</div>
        </div>
        <a href="${driveUrl}" target="_blank" class="btn">เปิดดูรูป</a>
      </div>`;
    }).join('');
    html += `</div></div>`;
  }
  container.innerHTML = html;
}

function updateNavLogo() {
  const logoImg = document.getElementById('navLogoImg');
  const logoPlaceholder = document.getElementById('navLogoPlaceholder');
  const isDark = document.documentElement.classList.contains('dark');
  const targetSrc = isDark ? './logo.png' : './logo-light.png';

  if (logoImg.getAttribute('data-current-src') === targetSrc) return;

  logoImg.onload = () => {
    logoImg.setAttribute('data-current-src', targetSrc);
    logoImg.classList.remove('hidden');
    logoPlaceholder.classList.add('hidden');
  };
  logoImg.onerror = () => {
    // หากยังไม่ได้อัปโหลด logo-light.png ให้ดึง logo.png หลักมาแสดงสำรองก่อน
    if (targetSrc !== './logo.png') {
      logoImg.src = './logo.png';
    } else {
      logoImg.classList.add('hidden');
      logoPlaceholder.classList.remove('hidden');
    }
  };
  logoImg.src = targetSrc;
}

function syncAdmin() {
  updateNavLogo();
  const closed = localStorage.getItem('neon_system_closed') === 'true';
  const msg = localStorage.getItem('neon_system_msg');
  if (msg) document.getElementById('statusMsgDisplay').textContent = msg;
  document.getElementById('statusModal').classList.toggle('hidden', !closed);
}

// =========================================================
// ลูกเล่นเส้นใยเครือข่าย LAN / Wi-Fi สีฟ้านีออนเมื่อชี้กล่องเมนูและกล่องข้อความ
// =========================================================
// =========================================================
// ลายเส้นวงจร PCB (จางๆ ตลอดเวลา) + แสงข้อมูลไหลทีละเส้นเมื่อเอาเมาส์ชี้
// =========================================================
function initCircuitTraceEffect() {
  // ทำงานเฉพาะกับกล่องเมนู (.box) และปุ่มกด (.btn) เท่านั้น ไม่ยุ่งกับกรอบใหญ่หรือแบนเนอร์
  const targets = document.querySelectorAll('.box, .btn');
  targets.forEach(el => {
    if (el.dataset.circuitReady) return;
    el.dataset.circuitReady = 'true';
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.style.overflow = 'hidden';

    const cvs = document.createElement('canvas');
    cvs.className = 'circuit-bg-canvas';
    el.insertBefore(cvs, el.firstChild);

    const c = cvs.getContext('2d');
    let traces = [];
    let pulses = [];
    let isHovered = false;
    let animId = null;

    // สร้างลายเส้นวงจรหักมุม 45 องศา + จุดกลมปลายสาย
        // สร้างลายเส้นวงจรแบบเลนคู่ขนาน (ไม่ซ้อนทับกัน 100%)
    function buildTraces() {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      cvs.width = rect.width;
      cvs.height = rect.height;
      traces = [];

      // แบ่งความสูงออกเป็นเลนย่อยที่เท่ากันเป๊ะ (ห่างกันเลนละ 14px)
      const laneGap = 14;
      const laneCount = Math.max(3, Math.floor((cvs.height - 12) / laneGap));
      const topOffset = (cvs.height - ((laneCount - 1) * laneGap)) / 2;

      for (let i = 0; i < laneCount; i++) {
        const yBase = topOffset + (i * laneGap);
        const fromLeft = i % 2 === 0;
        const x0 = fromLeft ? 0 : cvs.width;
        const dir = fromLeft ? 1 : -1;

        // จำกัดระยะเฉียงไม่ให้เกินครึ่งหนึ่งของช่องเลน (ไม่ข้ามไปชนเส้นข้างๆ เด็ดขาด)
        const maxShift = laneGap * 0.38;
        const shiftY = (i % 3 === 0 ? 1 : -1) * maxShift;

        const len1 = cvs.width * (0.16 + ((i * 7) % 5) * 0.04);
        const x1 = x0 + dir * len1;
        const y1 = yBase;

        const x2 = x1 + dir * Math.abs(shiftY);
        const y2 = yBase + shiftY;

        const len2 = cvs.width * (0.18 + ((i * 11) % 4) * 0.05);
        const x3 = x2 + dir * len2;
        const y3 = y2;

        traces.push({
          pts: [{ x: x0, y: y1 }, { x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 }],
          hollowNode: i % 2 === 1
        });
      }
      drawStaticTraces();
    }


    // วาดเส้นวงจรแบบจางที่สุดเป็นพื้นหลังตลอดเวลา
    function drawStaticTraces() {
      c.clearRect(0, 0, cvs.width, cvs.height);
      const isDark = document.documentElement.classList.contains('dark');
      const baseAlpha = isHovered ? 0.16 : 0.065; // จางที่สุดตอนปกติ และชัดขึ้นเล็กน้อยตอนชี้
      const strokeColor = isDark ? `rgba(0, 240, 255, ${baseAlpha})` : `rgba(15, 23, 42, ${baseAlpha})`;

      traces.forEach(t => {
        c.beginPath();
        c.moveTo(t.pts[0].x, t.pts[0].y);
        for (let k = 1; k < t.pts.length; k++) c.lineTo(t.pts[k].x, t.pts[k].y);
        c.strokeStyle = strokeColor;
        c.lineWidth = 1;
        c.stroke();

        // วาดจุดกลมปลายสายวงจร
        const endPt = t.pts[t.pts.length - 1];
        c.beginPath();
        c.arc(endPt.x, endPt.y, 2, 0, Math.PI * 2);
        if (t.hollowNode) {
          c.strokeStyle = strokeColor;
          c.stroke();
        } else {
          c.fillStyle = strokeColor;
          c.fill();
        }
      });
    }

        // ปล่อยลำแสงเลเซอร์วิ่งไล่ระดับตามรางเส้นวงจรทีละเส้นแบบสุ่ม
    function animateDataFlow() {
      if (!isHovered) {
        drawStaticTraces();
        return;
      }
      drawStaticTraces();

      // สุ่มปล่อยลำแสงทีละเส้นอย่างเป็นธรรมชาติ
      if (pulses.length < 3 && Math.random() < 0.09 && traces.length > 0) {
        const randIdx = Math.floor(Math.random() * traces.length);
        pulses.push({ trace: traces[randIdx], progress: 0, speed: 0.022 + Math.random() * 0.015 });
      }

      // ฟังก์ชันช่วยหาพิกัดจุด (x, y) บนเส้นวงจรตามระยะทาง 0.0 - 1.0
      function getPointOnTrace(pts, t) {
        const clamped = Math.max(0, Math.min(0.9999, t));
        const segFloat = clamped * 3;
        const segIdx = Math.floor(segFloat);
        const segT = segFloat - segIdx;
        const a = pts[segIdx];
        const b = pts[segIdx + 1];
        return {
          x: a.x + (b.x - a.x) * segT,
          y: a.y + (b.y - a.y) * segT
        };
      }

      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.progress += p.speed;
        const tailLength = 0.35; // ความยาวของหางลำแสง

        if (p.progress - tailLength >= 1) {
          pulses.splice(i, 1);
          continue;
        }

        const headT = Math.min(1, p.progress);
        const tailT = Math.max(0, p.progress - tailLength);
        const headPt = getPointOnTrace(p.trace.pts, headT);
        const tailPt = getPointOnTrace(p.trace.pts, tailT);

        // วาดเส้นลำแสงไล่เฉดจากหางจางไปหัวสว่างจ้าตามแนวหักมุมของวงจร
        c.save();
        c.beginPath();
        const steps = 10;
        for (let s = 0; s <= steps; s++) {
          const st = tailT + ((headT - tailT) * (s / steps));
          const pt = getPointOnTrace(p.trace.pts, st);
          s === 0 ? c.moveTo(pt.x, pt.y) : c.lineTo(pt.x, pt.y);
        }

        const streakGrad = c.createLinearGradient(tailPt.x, tailPt.y, headPt.x, headPt.y);
        streakGrad.addColorStop(0, 'rgba(0, 240, 255, 0)');
        streakGrad.addColorStop(0.65, 'rgba(0, 240, 255, 0.75)');
        streakGrad.addColorStop(1, 'rgba(255, 255, 255, 0.95)'); // ปลายหัวแสงสว่างคมชัด

        c.strokeStyle = streakGrad;
        c.lineWidth = 1.8;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.shadowColor = '#00f0ff';
        c.shadowBlur = 8;
        c.stroke();
        c.restore();
      }

      animId = requestAnimationFrame(animateDataFlow);
    }

    el.addEventListener('mouseenter', () => {
      isHovered = true;
      buildTraces();
      if (!animId) animateDataFlow();
    });

    el.addEventListener('mouseleave', () => {
      isHovered = false;
      pulses = [];
      if (animId) {
        cancelAnimationFrame(animId);
        animId = null;
      }
      drawStaticTraces();
    });

    setTimeout(buildTraces, 100);
    window.addEventListener('resize', buildTraces);
  });
}

initCircuitTraceEffect();
const prevFilterAlbums = filterAlbums;
filterAlbums = function() {
  prevFilterAlbums();
  initCircuitTraceEffect();
};

// เรียกใช้งานกับกล่องที่มีอยู่เดิม และกล่องอัลบั้มที่โหลดใหม่จาก Google Drive
initCyberMeshEffect();
const originalFilterAlbums = filterAlbums;
filterAlbums = function() {
  originalFilterAlbums();
  initCyberMeshEffect();
};

syncAdmin();
fetchPortfolioSlides();
fetchAllEvents();
setInterval(() => { syncAdmin(); fetchAllEvents(); }, 4000);

