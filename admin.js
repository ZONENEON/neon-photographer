let accessToken = null;
let tokenClient;
let masterFolderId = localStorage.getItem('neon_master_folder_id') || '';
let masterFolderName = localStorage.getItem('neon_master_folder_name') || '';
let currentCustomerFolderId = '';
let currentCustomerName = '';
let queueNumber = parseInt(localStorage.getItem('neon_queue_num') || '1');
let dirHandle = null;
let processedFiles = new Set();
let openVaultIndex = -1;
let syncFileId = '';
let driveQrVaultList = [];
let studioSampleImg = null;

const G_API = 'https://www.' + 'googleapis.com';

function switchAdminTab(tab) {
  const isWork = (tab === 'work');
  document.getElementById('tabWorkArea').classList.toggle('hidden', !isWork);
  document.getElementById('tabSettingsArea').classList.toggle('hidden', isWork);
  document.getElementById('btnTabWork').classList.toggle('active', isWork);
  document.getElementById('btnTabSettings').classList.toggle('active', !isWork);
}

function log(msg) {
  const box = document.getElementById('uploadLog');
  if (!box) return;
  box.innerHTML += `<div>[${new Date().toLocaleTimeString()}] ${msg}</div>`;
  box.scrollTop = box.scrollHeight;
}

function toggleQrDrawer(bodyId, arrowId, forceOpen = null) {
  const body = document.getElementById(bodyId);
  const arrow = document.getElementById(arrowId);
  if (!body || !arrow) return;
  const isCurrentlyHidden = body.classList.contains('hidden');
  const shouldOpen = (forceOpen !== null) ? forceOpen : isCurrentlyHidden;
  if (shouldOpen) {
    body.classList.remove('hidden');
    arrow.textContent = '▲ กดเพื่อพับเก็บ QR';
  } else {
    body.classList.add('hidden');
    arrow.textContent = '▼ กดเพื่อแสดง QR';
  }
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
          log('เชื่อมต่อ Google Drive สำเร็จ! กำลังดึงรายการงาน...');
          loadEventsIntoDrawer();
        }
      }
    });
  }
  return true;
}

window.onload = () => {
  loadQrVaultFromDrive();
  renderPresetDropdown();
  setTimeout(initGoogleAuth, 1500);
};

function connectGoogleDrive() {
  if (initGoogleAuth() && tokenClient) {
    tokenClient.requestAccessToken();
  }
}

async function broadcastActiveQueue(eventId, eventName, custId, custName) {
  const rootId = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.rootEventsFolderId : '';
  if (!accessToken || !rootId) return;
  const payload = JSON.stringify({ eventId, eventName, custId, custName, updatedAt: Date.now() });
  try {
    if (!syncFileId) {
      const q = encodeURIComponent(`'${rootId}' in parents and name = 'neon_active_queue.json' and trashed = false`);
      const res = await fetch(`${G_API}/drive/v3/files?q=${q}&fields=files(id)&key=${SITE_CONFIG.googleDrive.apiKey}`);
      const data = await res.json();
      if (data.files && data.files.length > 0) syncFileId = data.files.at(0).id;
    }
    if (syncFileId) {
      await fetch(`${G_API}/upload/drive/v3/files/${syncFileId}?uploadType=media`, {
        method: 'PATCH',
        headers: { 'Authorization': 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: payload
      });
    } else {
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify({ name: 'neon_active_queue.json', parents: [rootId] })], { type: 'application/json' }));
      form.append('file', new Blob([payload], { type: 'application/json' }));
      const res = await fetch(`${G_API}/upload/drive/v3/files?uploadType=multipart`, {
        method: 'POST', headers: { 'Authorization': 'Bearer ' + accessToken }, body: form
      });
      const created = await res.json();
      if (created.id) {
        syncFileId = created.id;
        await fetch(`${G_API}/drive/v3/files/${syncFileId}/permissions`, {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'reader', type: 'anyone' })
        });
      }
    }
    log(`📡 ซิงก์คิว "${custName}" ไปยังโน้ตบุ๊กเรียบร้อย`);
  } catch (e) {}
}

async function pullActiveQueueFromDrive() {
  const rootId = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.rootEventsFolderId : '';
  if (!rootId || typeof SITE_CONFIG === 'undefined') return;
  const authHeaders = accessToken ? { 'Authorization': 'Bearer ' + accessToken } : {};
  try {
    if (!syncFileId) {
      const q = encodeURIComponent(`'${rootId}' in parents and name = 'neon_active_queue.json' and trashed = false`);
      const res = await fetch(`${G_API}/drive/v3/files?q=${q}&fields=files(id)&key=${SITE_CONFIG.googleDrive.apiKey}`, { headers: authHeaders });
      const data = await res.json();
      if (data.files && data.files.length > 0) syncFileId = data.files.at(0).id;
    }
    if (syncFileId) {
      const fetchUrl = accessToken
        ? `${G_API}/drive/v3/files/${syncFileId}?alt=media`
        : `${G_API}/drive/v3/files/${syncFileId}?alt=media&key=${SITE_CONFIG.googleDrive.apiKey}&t=${Date.now()}`;
      const fileRes = await fetch(fetchUrl, { headers: authHeaders, cache: 'no-store' });
      if (!fileRes.ok) return;
      const state = await fileRes.json();
      if (state && state.custId && state.custId !== currentCustomerFolderId) {
        masterFolderId = state.eventId;
        masterFolderName = state.eventName;
        currentCustomerFolderId = state.custId;
        currentCustomerName = state.custName;
        const url = 'https://drive.' + 'google.com' + '/drive/folders/' + currentCustomerFolderId;
        document.getElementById('activeCustomerTitle').textContent = `อัลบั้มซิงก์จากมือถือ: ${currentCustomerName}`;
        document.getElementById('customerQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(url);
        document.getElementById('customerQrBox').classList.remove('hidden');
        log(`🔄 รับคำสั่งเปลี่ยนคิวจากมือถือ -> สลับไปที่ [${currentCustomerName}]`);
      }
    }
  } catch (e) {}
}
setInterval(pullActiveQueueFromDrive, 2500);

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

async function onSelectEventDrawer() {
  const sel = document.getElementById('eventDrawerSelect');
  const eventId = sel.value;
  const custRow = document.getElementById('customerDrawerRow');
  if (!eventId) { custRow.classList.add('hidden'); return; }
  masterFolderId = eventId;
  masterFolderName = sel.options[sel.selectedIndex].text;
  localStorage.setItem('neon_master_folder_id', masterFolderId);
  localStorage.setItem('neon_master_folder_name', masterFolderName);

  const url = 'https://drive.' + 'google.com' + '/drive/folders/' + masterFolderId;
  document.getElementById('masterEventTitle').textContent = `งานหลักที่เลือก: ${masterFolderName}`;
  document.getElementById('masterQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=180x180&data=' + encodeURIComponent(url);
  document.getElementById('masterQrBox').classList.remove('hidden');
  toggleQrDrawer('masterQrBody', 'masterQrArrow', false);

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
    queueNumber = files.length + 1;
    localStorage.setItem('neon_queue_num', queueNumber);
    custRow.classList.remove('hidden');
    log(`📂 เชื่อมต่อกับงาน "${masterFolderName}" แล้ว (มี ${files.length} อัลบั้ม)`);
  } catch (e) {}
}

function confirmSelectOldCustomer() {
  const custSel = document.getElementById('customerDrawerSelect');
  if (!custSel.value) return alert('กรุณาเลือกชื่อลูกค้าจากลิ้นชักก่อนครับ');
  currentCustomerFolderId = custSel.value;
  currentCustomerName = custSel.options[custSel.selectedIndex].text;
  toggleQrDrawer('masterQrBody', 'masterQrArrow', false);

  const url = 'https://drive.' + 'google.com' + '/drive/folders/' + currentCustomerFolderId;
  document.getElementById('activeCustomerTitle').textContent = `อัลบั้มที่เลือก: ${currentCustomerName}`;
  document.getElementById('customerQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(url);
  document.getElementById('customerQrBox').classList.remove('hidden');
  toggleQrDrawer('customerQrBody', 'customerQrArrow', true);
  log(`✅ ยืนยันอัลบั้ม "${currentCustomerName}" -> เปิด QR Code และพร้อมรับรูปเข้าโฟลเดอร์นี้แล้ว`);
  broadcastActiveQueue(masterFolderId, masterFolderName, currentCustomerFolderId, currentCustomerName);
}

async function createDriveFolder(name, parentId = null) {
  if (!accessToken) { alert('กรุณากดปุ่ม "🔗 เชื่อมต่อ Google Drive" มุมบนขวาก่อนครับ'); return null; }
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
    toggleQrDrawer('masterQrBody', 'masterQrArrow', true);
    document.getElementById('eventNameInput').value = '';
    log(`✅ สร้างโฟลเดอร์งานหลักสำเร็จ: ${name}`);
    loadEventsIntoDrawer();
  }
}

async function createCustomerFolder() {
  if (!masterFolderId) return alert('⚠️ กรุณาเลือกงานจากลิ้นชัก หรือสร้างงานหลักใหม่ก่อนครับ');
  const name = document.getElementById('customerNameInput').value.trim();
  if (!name) return alert('กรุณาพิมพ์ชื่อลูกค้าก่อนครับ');
  const formattedName = String(queueNumber).padStart(2, '0') + '_' + name;
  const id = await createDriveFolder(formattedName, masterFolderId);
  if (id) {
    queueNumber++;
    localStorage.setItem('neon_queue_num', queueNumber);
    currentCustomerFolderId = id;
    currentCustomerName = formattedName;
    toggleQrDrawer('masterQrBody', 'masterQrArrow', false);
    const url = 'https://drive.' + 'google.com' + '/drive/folders/' + id;
    document.getElementById('activeCustomerTitle').textContent = `อัลบั้มปัจจุบัน: ${formattedName}`;
    document.getElementById('customerQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(url);
    document.getElementById('customerQrBox').classList.remove('hidden');
    toggleQrDrawer('customerQrBody', 'customerQrArrow', true);
    document.getElementById('customerNameInput').value = '';
    log(`✅ พร้อมรับรูปสำหรับ "${formattedName}"`);
    broadcastActiveQueue(masterFolderId, masterFolderName, id, formattedName);
    onSelectEventDrawer();
  }
}

async function startWatchingFolder() {
  if (!('showDirectoryPicker' in window)) return alert('กรุณาใช้ Google Chrome หรือ Edge บนคอมพิวเตอร์ครับ');
  try {
    dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
    document.getElementById('watchStatus').textContent = `สถานะโฟลเดอร์: 🟢 กำลังเฝ้าดู "${dirHandle.name}"`;
    document.getElementById('watchStatus').style.color = '#10b981';
    document.getElementById('clearFolderBtn').classList.remove('hidden');
    const leftoverFiles = [];
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file' && /\.(jpg|jpeg|png)$/i.test(entry.name)) leftoverFiles.push(entry.name);
    }
    if (leftoverFiles.length > 0) {
      if (confirm(`⚠️ พบไฟล์ภาพตกค้าง ${leftoverFiles.length} ไฟล์ ต้องการลบออกทั้งหมดก่อนเริ่มงานหรือไม่?`)) {
        for (const fName of leftoverFiles) { try { await dirHandle.removeEntry(fName); log(`🧹 ล้างไฟล์ตกค้าง: ${fName}`); } catch (e) {} }
      } else {
        leftoverFiles.forEach(fName => processedFiles.add(fName));
      }
    }
    log(`เริ่มเฝ้าดูโฟลเดอร์: ${dirHandle.name}`);
    setInterval(scanFolderForNewPhotos, 2000);
  } catch (err) {}
}

async function manualClearFolder() {
  if (!dirHandle) return;
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file' && /\.(jpg|jpeg|png)$/i.test(entry.name)) {
      try { await dirHandle.removeEntry(entry.name); processedFiles.delete(entry.name); log(`🧹 ลบไฟล์: ${entry.name}`); } catch (e) {}
    }
  }
  alert('ล้างไฟล์ในโฟลเดอร์เรียบร้อย!');
}

async function scanFolderForNewPhotos() {
  if (!dirHandle || !accessToken || !currentCustomerFolderId) return;
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file' && !processedFiles.has(entry.name) && /\.(jpg|jpeg|png)$/i.test(entry.name)) {
      processedFiles.add(entry.name);
      const file = await entry.getFile();
      uploadOriginalFile(file, entry.name, currentCustomerFolderId, currentCustomerName);
    }
  }
}

async function uploadFromMobileOtg() {
  if (!accessToken) return alert('กรุณากดปุ่ม "🔗 เชื่อมต่อ Google Drive" ด้านบนขวาก่อนครับ');
  if (!currentCustomerFolderId) return alert('กรุณาสร้างหรือเลือก "อัลบั้มลูกค้า" ก่อนอัปโหลดรูปครับ');
  const input = document.getElementById('mobileOtgInput');
  const files = Array.from(input.files || []);
  if (files.length === 0) return;
}