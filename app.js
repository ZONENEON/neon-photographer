function toggleTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  document.getElementById('themeText').textContent = isDark ? 'Dark Mode' : 'Light Mode';
  document.getElementById('moonIcon').setAttribute('class', isDark ? 'icon-on' : 'icon-off');
  document.getElementById('sunIcon').setAttribute('class', isDark ? 'icon-off' : 'icon-on');
  localStorage.setItem('neon_theme', isDark ? 'dark' : 'light');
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

function drawHex() {
  const targetLight = document.documentElement.classList.contains('dark') ? 0 : 1;
  lightProgress += (targetLight - lightProgress) * 0.045;
  ctx.clearRect(0, 0, w, h);
  const r = 18, dx = r * 1.732, dy = r * 1.5, maxDist = 140, hexes = [];

  for (let row = -1; row < h / dy + 2; row++) {
    for (let col = -1; col < w / dx + 2; col++) {
      const baseCx = col * dx + (row % 2 ? dx / 2 : 0), baseCy = row * dy;
      const dist = Math.hypot(baseCx - mx, baseCy - my);
      let lift = 0;
      if (dist < maxDist) { const ratio = 1 - dist / maxDist; lift = ratio * ratio * (3 - 2 * ratio); }
      hexes.push({ baseCx, baseCy, lift });
    }
  }
  hexes.sort((a, b) => a.lift - b.lift);

  const topNormal = lerpColor(27, 255, lightProgress), topLift = lerpColor(39, 255, lightProgress);
  const botNormal = lerpColor(11, 226, lightProgress), botLift = lerpColor(14, 241, lightProgress);

  for (const hex of hexes) {
    const { baseCx, baseCy, lift } = hex;
    const cx = baseCx, cy = baseCy - (lift * 8), innerR = (r - 1.5) + (lift * 2.2);
    ctx.save();
    if (lift > 0.02) {
      ctx.shadowColor = `rgba(0, 0, 0, ${0.85 - (0.60 * lightProgress)})`;
      ctx.shadowBlur = 6 + (lift * 14); ctx.shadowOffsetY = 3 + (lift * 10);
    }
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = cx + innerR * Math.cos(a), py = cy + innerR * Math.sin(a);
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();
    const grad = ctx.createLinearGradient(cx - innerR, cy - innerR, cx + innerR, cy + innerR);
    grad.addColorStop(0, lift > 0.1 ? topLift : topNormal);
    grad.addColorStop(1, lift > 0.1 ? botLift : botNormal);
    ctx.fillStyle = grad; ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

    if (lift > 0.05) {
      ctx.strokeStyle = `rgba(0, 240, 255, ${0.2 + lift * 0.8})`; ctx.lineWidth = 1 + (lift * 1.2);
    } else {
      ctx.strokeStyle = lightProgress > 0.5 ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
    }
    ctx.stroke(); ctx.restore();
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

function syncAdmin() {
  const logoImg = document.getElementById('navLogoImg');
  const logoPlaceholder = document.getElementById('navLogoPlaceholder');

  // ดึงไฟล์ logo.png จากโฟลเดอร์โปรเจกต์บน GitHub โดยตรง (แสดงเหมือนกันทุกเครื่อง)
  if (!logoImg.getAttribute('data-loaded')) {
    logoImg.src = './logo.png';
    logoImg.onload = () => {
      logoImg.setAttribute('data-loaded', 'true');
      logoImg.classList.remove('hidden');
      logoPlaceholder.classList.add('hidden');
    };
    logoImg.onerror = () => {
      logoImg.classList.add('hidden');
      logoPlaceholder.classList.remove('hidden');
    };
  }

  const closed = localStorage.getItem('neon_system_closed') === 'true';
  const msg = localStorage.getItem('neon_system_msg');
  if (msg) document.getElementById('statusMsgDisplay').textContent = msg;
  document.getElementById('statusModal').classList.toggle('hidden', !closed);
}

syncAdmin();
fetchPortfolioSlides();
fetchAllEvents();
setInterval(() => { syncAdmin(); fetchAllEvents(); }, 4000);
