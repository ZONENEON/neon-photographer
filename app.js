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
    const folderId = (typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.googleDrive.portfolioFolderId)
    ? SITE_CONFIG.googleDrive.portfolioFolderId
    : localStorage.getItem('neon_portfolio_folder_id');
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
  if (!logoImg || !logoPlaceholder) return;

  const isDark = document.documentElement.classList.contains('dark');
  const targetSrc = isDark ? './logo.png' : './logo-light.png';

  logoImg.onload = () => {
    logoImg.classList.remove('hidden');
    logoPlaceholder.classList.add('hidden');
  };
  logoImg.onerror = () => {
    if (targetSrc !== './logo.png') {
      logoImg.src = './logo.png';
    } else {
      logoImg.classList.add('hidden');
      logoPlaceholder.classList.remove('hidden');
    }
  };

  if (!logoImg.src.endsWith(targetSrc.replace('./', ''))) {
    logoImg.src = targetSrc;
  } else if (logoImg.complete && logoImg.naturalWidth > 0) {
    logoImg.classList.remove('hidden');
    logoPlaceholder.classList.add('hidden');
  }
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
// =========================================================
// ระบบเมนูสไลด์ด้านข้าง & ล็อกอินหลังบ้าน (Remember Me)
// =========================================================
function toggleSideDrawer(open) {
  document.getElementById('sideDrawer')?.classList.toggle('open', open);
  document.getElementById('sideBackdrop')?.classList.toggle('open', open);
}

function scrollToContactSection() {
  toggleSideDrawer(false);
  // ค้นหาหัวข้อ "ช่องทางติดต่อ" หรือเลื่อนลงไปส่วนติดต่อด้านล่างสุด
  const headings = Array.from(document.querySelectorAll('h2, h3, .card'));
  const contactEl = headings.find(el => el.textContent.includes('ช่องทางติดต่อ'));
  if (contactEl) {
    contactEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  }
}

function openAdminLoginModal() {
  toggleSideDrawer(false);
  // หากเคยติ๊ก "จดจำการเข้าสู่ระบบ" ไว้แล้ว ให้เข้าสู่หน้าหลังบ้านทันที
  if (localStorage.getItem('neon_admin_logged_in') === 'true') {
    window.location.href = 'admin.html';
    return;
  }
  document.getElementById('loginErrorMsg')?.classList.add('hidden');
  document.getElementById('adminLoginModal')?.classList.remove('hidden');
  setTimeout(() => document.getElementById('adminUserInp')?.focus(), 100);
}

function closeAdminLoginModal() {
  document.getElementById('adminLoginModal')?.classList.add('hidden');
}

function submitAdminLogin(e) {
  e.preventDefault();
  const user = document.getElementById('adminUserInp').value.trim();
  const pass = document.getElementById('adminPassInp').value.trim();
  const remember = document.getElementById('rememberAdminChk').checked;

  if (user === 'neon' && pass === '23072545') {
    if (remember) {
      localStorage.setItem('neon_admin_logged_in', 'true');
    }
    window.location.href = 'admin.html';
  } else {
    document.getElementById('loginErrorMsg')?.classList.remove('hidden');
  }
}

syncAdmin();
fetchPortfolioSlides();
fetchAllEvents();
setInterval(() => { syncAdmin(); fetchAllEvents(); }, 4000);

