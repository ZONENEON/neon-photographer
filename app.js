function toggleTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  document.getElementById('themeText').textContent = isDark ? 'Dark Mode' : 'Light Mode';
  document.getElementById('moonIcon').setAttribute('class', isDark ? 'icon-on' : 'icon-off');
  document.getElementById('sunIcon').setAttribute('class', isDark ? 'icon-off' : 'icon-on');
  localStorage.setItem('neon_theme', isDark ? 'dark' : 'light');
  updateNavLogo();
}

if (localStorage.getItem('neon_theme') === 'light') toggleTheme();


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
let lastEventsSignature = '';

let lastEventsIdList = '';
let lastAlbumsIdList = '';

async function fetchAllEvents() {
  const rootId = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.rootEventsFolderId : '';
  const apiKey = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.apiKey : '';
  if (!rootId || !apiKey) return;

  try {
    const q = encodeURIComponent(`'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
    const url = `${G_DRIVE_API}?q=${q}&orderBy=createdTime desc&fields=files(id,name)&pageSize=50&key=${apiKey}`;
    const res = await fetch(url);
    const data = await res.json();
    const events = data.files || [];

    if (events.length > 0 && (!selectedEventId || !events.some(e => e.id === selectedEventId))) {
      selectedEventId = events[0].id;
    }

    const currentEventsIds = events.map(e => e.id).join(',') + '_' + selectedEventId;
    const isEventChanged = (currentEventsIds !== lastEventsIdList);

    let albums = [];
    if (selectedEventId) {
      const qSub = encodeURIComponent(`'${selectedEventId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
      const urlSub = `${G_DRIVE_API}?q=${qSub}&orderBy=name&fields=files(id,name)&pageSize=100&key=${apiKey}`;
      const resSub = await fetch(urlSub);
      const dataSub = await resSub.json();
      albums = dataSub.files || [];
    }

    const currentAlbumsIds = albums.map(a => a.id).join(',');
    const isAlbumChanged = (currentAlbumsIds !== lastAlbumsIdList);

    if (!isEventChanged && !isAlbumChanged) return;

    lastEventsIdList = currentEventsIds;
    lastAlbumsIdList = currentAlbumsIds;
    allEventsList = events;
    allCustomerAlbums = albums;
    filterAlbums();
  } catch (e) {
    console.error('Fetch events error:', e);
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

function changeEvent(id) {
  selectedEventId = id;
  lastEventsIdList = '';
  lastAlbumsIdList = '';
  fetchAllEvents();
}


function slideEvents(direction) {
  const track = document.getElementById('eventScrollTrack');
  if (track) track.scrollBy({ left: direction * 200, behavior: 'smooth' });
}

function slideAlbums(direction) {
  const track = document.getElementById('albumSliderTrack') || document.querySelector('.neon-square-grid');
  if (track) track.scrollBy({ left: direction * (track.clientWidth * 0.85), behavior: 'smooth' });
}

function filterAlbums() {
  const kw = document.getElementById('albumSearchInput').value.toLowerCase();
  const container = document.getElementById('albumListContainer');
  if (!container) return;

  // จำตำแหน่งที่ผู้ใช้เลื่อนแถบชื่องานค้างไว้ ไม่ให้เด้งกลับเวลาระบบรีเฟรชอัตโนมัติ
  const oldEventTrack = document.getElementById('eventScrollTrack');
  const savedEventScroll = oldEventTrack ? oldEventTrack.scrollLeft : 0;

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
    html += `<div id="albumSliderTrack" class="neon-square-grid">`;
    html += filtered.map(album => {
      const driveUrl = 'https://drive.' + 'google.com' + '/drive/folders/' + album.id;
      return `<div class="box">
        <div class="album-sq-icon" style="font-size:28px; margin-top:4px; filter:drop-shadow(0 0 8px rgba(0,240,255,0.45));">📁</div>
        <div style="font-weight:600; font-size:13px; line-height:1.3; word-break:break-word; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${album.name}</div>
        <a href="${driveUrl}" target="_blank" class="btn">เปิดดูรูป ↗</a>
      </div>`;
    }).join('');
    html += `</div>`;
  }

  container.innerHTML = html;

  // คืนตำแหน่งการเลื่อนของแถบชื่องานให้เหมือนเดิมทันที
  const newEventTrack = document.getElementById('eventScrollTrack');
  if (newEventTrack && savedEventScroll > 0) {
    newEventTrack.scrollLeft = savedEventScroll;
  }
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

// =========================================================
// จัดเรียงอัลบั้มลูกค้าเป็นตารางสี่เหลี่ยมจัตุรัสอัตโนมัติ (Square Grid)
// =========================================================



syncAdmin();
fetchPortfolioSlides();
fetchAllEvents();
setInterval(() => { syncAdmin(); fetchAllEvents(); }, 4000);

