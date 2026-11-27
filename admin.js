let accessToken = null;
let tokenClient;
let masterFolderId = localStorage.getItem('neon_master_folder_id') || '';
let masterFolderName = localStorage.getItem('neon_master_folder_name') || '';
let currentCustomerFolderId = '';
let currentCustomerName = '';
let queueNumber = parseInt(localStorage.getItem('neon_queue_num') || '1');
let dirHandle = null;
let processedFiles = new Set();
let pendingCleanup = [];

const G_API = 'https://www.' + 'googleapis.com';

function log(msg) {
  const box = document.getElementById('uploadLog');
  box.innerHTML += `<div>[${new Date().toLocaleTimeString()}] ${msg}</div>`;
  box.scrollTop = box.scrollHeight;
}

(function loadGoogleScript() {
  if (!document.getElementById('google-gsi-script')) {
    const s = document.createElement('script');
    s.id = 'google-gsi-script';
    s.src = 'https://accounts.' + 'google.com' + '/gsi/client';
    s.async = true;
    s.defer = true;
    document.head.appendChild(s);
  }
})();

function initGoogleAuth() {
  if (typeof google === 'undefined' || !google.accounts || !google.accounts.oauth2) {
    alert('กำลังดาวน์โหลดระบบล็อกอินของ Google กรุณารอ 3 วินาทีแล้วกดปุ่มใหม่อีกครั้งครับ');
    return false;
  }
  if (!tokenClient) {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: SITE_CONFIG.googleDrive.clientId,
      scope: G_API + '/auth/drive.file',
      callback: (resp) => {
        if (resp.access_token) {
          accessToken = resp.access_token;
          document.getElementById('authBtn').textContent = '✅ เชื่อมต่อ Drive แล้ว';
          document.getElementById('authBtn').style.background = '#10b981';
          log('เชื่อมต่อ Google Drive สำเร็จ! กำลังดึงรายการงานในลิ้นชัก...');
          loadEventsIntoDrawer();
        }
      }
    });
  }
  return true;
}

window.onload = () => {
  renderVault();
  setTimeout(initGoogleAuth, 1500);
};

function connectGoogleDrive() {
  if (initGoogleAuth() && tokenClient) {
    tokenClient.requestAccessToken();
  }
}

// โหลดรายชื่องานอีเวนต์ทั้งหมดจากโฟลเดอร์แม่มาใส่ลิ้นชักที่ 1
async function loadEventsIntoDrawer() {
  const rootId = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.rootEventsFolderId : '';
  if (!rootId) return;
  const q = encodeURIComponent(`'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const url = `${G_API}/drive/v3/files?q=${q}&orderBy=createdTime desc&fields=files(id,name)&pageSize=50&key=${SITE_CONFIG.googleDrive.apiKey}`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    const sel = document.getElementById('eventDrawerSelect');
    sel.innerHTML = `<option value="">-- เลือกงานอีเวนต์จากลิ้นชัก (${(data.files || []).length} งาน) --</option>`;
    (data.files || []).forEach(ev => {
      const opt = document.createElement('option');
      opt.value = ev.id;
      opt.textContent = ev.name;
      if (ev.id === masterFolderId) opt.selected = true;
      sel.appendChild(opt);
    });
    if (sel.value) onSelectEventDrawer();
  } catch (e) {}
}

// เมื่อเลือกงานในลิ้นชักที่ 1 -> ดึงรายชื่อลูกค้ามาใส่ลิ้นชักที่ 2
async function onSelectEventDrawer() {
  const sel = document.getElementById('eventDrawerSelect');
  const eventId = sel.value;
  const custRow = document.getElementById('customerDrawerRow');
  if (!eventId) { custRow.classList.add('hidden'); return; }

  masterFolderId = eventId;
  masterFolderName = sel.options[sel.selectedIndex].text;
  localStorage.setItem('neon_master_folder_id', masterFolderId);
  localStorage.setItem('neon_master_folder_name', masterFolderName);

  // แสดง Master QR ของงานที่เลือก
  const url = 'https://drive.' + 'google.com' + '/drive/folders/' + masterFolderId;
  document.getElementById('masterEventTitle').textContent = `งานหลักที่เลือก: ${masterFolderName}`;
  document.getElementById('masterQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=180x180&data=' + encodeURIComponent(url);
  document.getElementById('masterQrBox').classList.remove('hidden');

  // ดึงรายชื่อลูกค้าทั้งหมดในงานนี้
  const q = encodeURIComponent(`'${eventId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const apiUrl = `${G_API}/drive/v3/files?q=${q}&orderBy=name&fields=files(id,name)&pageSize=100&key=${SITE_CONFIG.googleDrive.apiKey}`;
  try {
    const res = await fetch(apiUrl);
    const data = await res.json();
    const custSel = document.getElementById('customerDrawerSelect');
    const files = data.files || [];
    custSel.innerHTML = `<option value="">-- เลือกชื่อลูกค้าในงานนี้ (${files.length} อัลบั้ม) --</option>`;
    files.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      custSel.appendChild(opt);
    });
    // อัปเดตเลขคิวถัดไปให้ต่อจากคนล่าสุดในงานนี้อัตโนมัติ
    queueNumber = files.length + 1;
    localStorage.setItem('neon_queue_num', queueNumber);
    custRow.classList.remove('hidden');
    log(`📂 เชื่อมต่อกับงาน "${masterFolderName}" แล้ว (มี ${files.length} อัลบั้ม)`);
  } catch (e) {}
}

// กดยืนยันเลือกลูกค้าเดิมจากลิ้นชักที่ 2 -> เปิด QR ซ้ำ + ตั้งค่าดูดรูปเข้าโฟลเดอร์นี้
function confirmSelectOldCustomer() {
  const custSel = document.getElementById('customerDrawerSelect');
  if (!custSel.value) return alert('กรุณาเลือกชื่อลูกค้าจากลิ้นชักก่อนครับ');

  currentCustomerFolderId = custSel.value;
  currentCustomerName = custSel.options[custSel.selectedIndex].text;

  const url = 'https://drive.' + 'google.com' + '/drive/folders/' + currentCustomerFolderId;
  document.getElementById('activeCustomerTitle').textContent = `อัลบั้มที่เลือก (รีเช็ค/ถ่ายเพิ่ม): ${currentCustomerName}`;
  document.getElementById('customerQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(url);
  document.getElementById('customerQrBox').classList.remove('hidden');
  log(`✅ ยืนยันอัลบั้ม "${currentCustomerName}" -> เปิด QR Code และพร้อมรับรูปเข้าโฟลเดอร์นี้แล้ว`);
}

async function createDriveFolder(name, parentId = null) {
  if (!accessToken) { alert('กรุณากดปุ่ม "เชื่อมต่อ Google Drive" มุมบนขวาก่อนครับ'); return null; }
  const metadata = { name: name, mimeType: 'application/vnd.google-apps.folder' };
  if (parentId) metadata.parents = [parentId];
  const res = await fetch(G_API + '/drive/v3/files', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata)
  });
  const folder = await res.json();
  if (!folder.id) { log('❌ สร้างโฟลเดอร์ไม่สำเร็จ'); return null; }
  await fetch(G_API + '/drive/v3/files/' + folder.id + '/permissions', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'reader', type: 'anyone' })
  });
  return folder.id;
}

async function createMasterEvent() {
  const name = document.getElementById('eventNameInput').value.trim();
  if (!name) return alert('กรุณาตั้งชื่อโฟลเดอร์งานหลักก่อนครับ');
  if (masterFolderId && name.toLowerCase() === masterFolderName.toLowerCase()) {
    return alert(`โฟลเดอร์งานหลักชื่อ "${name}" ถูกสร้างไว้แล้วครับ\nหากต้องการสร้างงานใหม่ กรุณาพิมพ์ชื่อโฟลเดอร์ใหม่ที่ไม่ซ้ำเดิม`);
  }
  const rootId = (typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.googleDrive.rootEventsFolderId) ? SITE_CONFIG.googleDrive.rootEventsFolderId : null;
  const id = await createDriveFolder(name, rootId);
  if (id) {
    masterFolderId = id;
    masterFolderName = name;
    localStorage.setItem('neon_master_folder_id', id);
    localStorage.setItem('neon_master_folder_name', name);
    queueNumber = 1;
    localStorage.setItem('neon_queue_num', '1');
    currentCustomerFolderId = '';
    document.getElementById('customerQrBox').classList.add('hidden');

    const url = 'https://drive.' + 'google.com' + '/drive/folders/' + id;
    document.getElementById('masterEventTitle').textContent = `งานหลักปัจจุบัน: ${name}`;
    document.getElementById('masterQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=180x180&data=' + encodeURIComponent(url);
    document.getElementById('masterQrBox').classList.remove('hidden');
    document.getElementById('eventNameInput').value = '';
    log(`✅ สร้างโฟลเดอร์งานหลักสำเร็จ: ${name}`);
    loadEventsIntoDrawer();
  }
}

async function createCustomerFolder() {
  if (!masterFolderId) {
    return alert('⚠️ ยังไม่ได้เลือกหรือสร้าง "โฟลเดอร์งานหลัก" ครับ\nกรุณาเลือกงานจากลิ้นชัก หรือสร้างงานหลักใหม่ก่อน');
  }
  const name = document.getElementById('customerNameInput').value.trim();
  if (!name) return alert('กรุณาพิมพ์ชื่อลูกค้าก่อนครับ');
  if (currentCustomerFolderId && document.getElementById('autoDeleteChk').checked) {
    const oldName = currentCustomerName;
    log(`⏳ นับถอยหลัง 10 นาที ลบไฟล์สำเนาของ "${oldName}"`);
    setTimeout(() => executeAutoCleanup(oldName), 10 * 60 * 1000);
  }
  const formattedName = String(queueNumber).padStart(2, '0') + '_' + name;
  const id = await createDriveFolder(formattedName, masterFolderId);
  if (id) {
    queueNumber++;
    localStorage.setItem('neon_queue_num', queueNumber);
    currentCustomerFolderId = id;
    currentCustomerName = formattedName;
    const url = 'https://drive.' + 'google.com' + '/drive/folders/' + id;
    document.getElementById('activeCustomerTitle').textContent = `อัลบั้มปัจจุบัน: ${formattedName} (ในงาน: ${masterFolderName})`;
    document.getElementById('customerQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(url);
    document.getElementById('customerQrBox').classList.remove('hidden');
    document.getElementById('customerNameInput').value = '';
    log(`✅ พร้อมรับรูปสำหรับ "${formattedName}"`);
    onSelectEventDrawer();
  }
}

async function startWatchingFolder() {
