let accessToken = null;
let tokenClient;
let masterFolderId = localStorage.getItem('neon_master_folder_id') || '';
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
          log('เชื่อมต่อ Google Drive สำเร็จ! พร้อมใช้งาน');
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

let masterFolderName = localStorage.getItem('neon_master_folder_name') || '';

async function createMasterEvent() {
  const name = document.getElementById('eventNameInput').value.trim();
  if (!name) return alert('กรุณาตั้งชื่อโฟลเดอร์งานหลักก่อนครับ');

  // 1. ป้องกันการสร้างชื่อโฟลเดอร์งานหลักซ้ำเดิม
  if (masterFolderId && name.toLowerCase() === masterFolderName.toLowerCase()) {
    return alert(`โฟลเดอร์งานหลักชื่อ "${name}" ถูกสร้างไว้แล้วครับ\nหากต้องการสร้างงานใหม่ กรุณาพิมพ์ชื่อโฟลเดอร์ใหม่ที่ไม่ซ้ำเดิม`);
  }

  log(`กำลังสร้างโฟลเดอร์งานหลัก: ${name}...`);
    const rootId = (typeof SITE_CONFIG !== 'undefined' && SITE_CONFIG.googleDrive.rootEventsFolderId) ? SITE_CONFIG.googleDrive.rootEventsFolderId : null;
    const id = await createDriveFolder(name, rootId);

  if (id) {
    masterFolderId = id;
    masterFolderName = name;
    localStorage.setItem('neon_master_folder_id', id);
    localStorage.setItem('neon_master_folder_name', name);

    // รีเซ็ตเลขคิวลูกค้าเป็น 01 ใหม่เมื่อเปลี่ยนงานหลัก
    queueNumber = 1;
    localStorage.setItem('neon_queue_num', '1');
    currentCustomerFolderId = '';
    document.getElementById('customerQrBox').classList.add('hidden');

    const url = 'https://drive.' + 'google.com' + '/drive/folders/' + id;
    document.getElementById('masterEventTitle').textContent = `งานหลักปัจจุบัน: ${name}`;
    document.getElementById('masterQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=180x180&data=' + encodeURIComponent(url);
    document.getElementById('masterQrBox').classList.remove('hidden');
    log(`✅ สร้างโฟลเดอร์งานหลักสำเร็จ: ${name} (รีเซ็ตคิวลูกค้าเริ่มที่ 01)`);
  }
}

async function createCustomerFolder() {
  // 2. บังคับให้สร้างโฟลเดอร์งานหลักให้เสร็จก่อน
  if (!masterFolderId) {
    return alert('⚠️ ยังไม่ได้สร้าง "โฟลเดอร์งานหลัก" ครับ\nกรุณาตั้งชื่อและกดสร้างโฟลเดอร์งานหลักด้านบนให้เสร็จก่อนสร้างอัลบั้มลูกค้า');
  }

  const name = document.getElementById('customerNameInput').value.trim();
  if (!name) return alert('กรุณาพิมพ์ชื่อลูกค้าก่อนครับ');

  if (currentCustomerFolderId && document.getElementById('autoDeleteChk').checked) {
    const oldName = currentCustomerName;
    log(`⏳ นับถอยหลัง 10 นาที ลบไฟล์สำเนาของ "${oldName}"`);
    setTimeout(() => executeAutoCleanup(oldName), 10 * 60 * 1000);
  }

  const formattedName = String(queueNumber).padStart(2, '0') + '_' + name;
  log(`กำลังสร้างอัลบั้มลูกค้าในงาน "${masterFolderName}": ${formattedName}...`);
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
  }
}

async function startWatchingFolder() {
  if (!('showDirectoryPicker' in window)) return alert('กรุณาใช้ Google Chrome หรือ Edge');
  try {
    dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
    document.getElementById('watchStatus').textContent = `สถานะ: 🟢 กำลังเฝ้าดูโฟลเดอร์ "${dirHandle.name}"`;
    document.getElementById('watchStatus').style.color = '#10b981';
    setInterval(scanFolderForNewPhotos, 2000);
  } catch (err) {}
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

async function uploadOriginalFile(file, fileName, targetFolderId, albumTag) {
  log(`⬆️ กำลังอัปโหลด: ${fileName}...`);
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ name: fileName, parents: [targetFolderId] })], { type: 'application/json' }));
  form.append('file', file);
  try {
    const res = await fetch(G_API + '/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + accessToken }, body: form
    });
    const data = await res.json();
    if (data.id) {
      log(`✅ อัปโหลดสำเร็จ: ${fileName} -> [${albumTag}]`);
      pendingCleanup.push({ fileName, albumTag });
    } else { processedFiles.delete(fileName); }
  } catch (e) { processedFiles.delete(fileName); }
}

async function executeAutoCleanup(albumTag) {
  if (!dirHandle) return;
  const targets = pendingCleanup.filter(item => item.albumTag === albumTag);
  for (const item of targets) {
    try { await dirHandle.removeEntry(item.fileName); log(`🧹 ลบไฟล์ในเครื่องแล้ว: ${item.fileName}`); } catch (e) {}
  }
  pendingCleanup = pendingCleanup.filter(item => item.albumTag !== albumTag);
}

function addQrVault() {
  const title = document.getElementById('vaultName').value.trim();
  const file = document.getElementById('vaultFile').files[0];
  if (!title || !file) return alert('กรุณาใส่ชื่อและเลือกรูป QR Code ครับ');
  const reader = new FileReader();
  reader.onload = (e) => {
    const vault = JSON.parse(localStorage.getItem('neon_qr_vault') || '[]');
    vault.push({ title, img: e.target.result });
    localStorage.setItem('neon_qr_vault', JSON.stringify(vault));
    document.getElementById('vaultName').value = '';
    renderVault();
  };
  reader.readAsDataURL(file);
}

function renderVault() {
  const kw = document.getElementById('vaultSearch').value.toLowerCase();
  const vault = JSON.parse(localStorage.getItem('neon_qr_vault') || '[]');
  const list = document.getElementById('vaultList');
  list.innerHTML = '';
  vault.filter(v => v.title.toLowerCase().includes(kw)).forEach((item, idx) => {
    list.innerHTML += `<div class="vault-item"><img src="${item.img}" style="width:110px; height:110px; object-fit:contain; background:#fff; padding:4px; border-radius:6px;"><div style="font-size:12px; font-weight:bold; margin-top:6px;">${item.title}</div><button onclick="deleteVault(${idx})" style="background:none; border:none; color:#ef4444; font-size:11px; cursor:pointer;">ลบ</button></div>`;
  });
}

function deleteVault(idx) {
  const vault = JSON.parse(localStorage.getItem('neon_qr_vault') || '[]');
  vault.splice(idx, 1);
  localStorage.setItem('neon_qr_vault', JSON.stringify(vault));
  renderVault();
}

function saveLogo() {
  const file = document.getElementById('logoInput').files[0];
  if (!file) return alert('กรุณาเลือกไฟล์รูปโลโก้ก่อนครับ');
  const reader = new FileReader();
  reader.onload = (e) => { localStorage.setItem('neon_custom_logo', e.target.result); alert('อัปเดตโลโก้เรียบร้อย!'); };
  reader.readAsDataURL(file);
}
function clearLogo() { localStorage.removeItem('neon_custom_logo'); alert('ล้างโลโก้แล้ว'); }
function savePortfolioFolder() { localStorage.setItem('neon_portfolio_folder_id', document.getElementById('portfolioFolderInput').value.trim()); alert('บันทึกเรียบร้อย!'); }
function toggleSystemStatus(closed) {
  const msg = document.getElementById('statusMsgInput').value.trim();
  localStorage.setItem('neon_system_closed', closed ? 'true' : 'false');
  if (msg) localStorage.setItem('neon_system_msg', msg);
  alert(closed ? 'เปิดป้ายปิดระบบแล้ว' : 'เปิดเว็บปกติแล้ว');
}
