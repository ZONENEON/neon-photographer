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
let openVaultIndex = -1;

const G_API = 'https://www.' + 'googleapis.com';

function log(msg) {
  const box = document.getElementById('uploadLog');
  box.innerHTML += `<div>[${new Date().toLocaleTimeString()}] ${msg}</div>`;
  box.scrollTop = box.scrollHeight;
}

function toggleQrDrawer(bodyId, arrowId, forceOpen = null) {
  const body = document.getElementById(bodyId);
  const arrow = document.getElementById(arrowId);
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
    alert('กำลังโหลดระบบ Google กรุณารอ 3 วินาทีแล้วกดปุ่มใหม่อีกครั้งครับ');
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
  loadQrVaultFromDrive();
  setTimeout(initGoogleAuth, 1500);
};

function connectGoogleDrive() {
  if (initGoogleAuth() && tokenClient) {
    tokenClient.requestAccessToken();
  }
}

let syncFileId = '';

// 1. ฝั่งมือถือ: บันทึกคิวลูกค้าปัจจุบันลงไฟล์ซิงก์บน Google Drive (พร้อมเปิดสิทธิ์อ่านทันที)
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
        // เปิดสิทธิ์อ่านให้ไฟล์ซิงก์ทันทีที่สร้างเสร็จ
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

// 2. ฝั่งโน้ตบุ๊กในเป้: ดึงคิวลูกค้าล่าสุดด้วยสิทธิ์ Drive โดยตรง (เร็วและไม่ติด Cache)
async function pullActiveQueueFromDrive() {
  const rootId = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.rootEventsFolderId : '';
  if (!rootId || typeof SITE_CONFIG === 'undefined') return;

  const authHeaders = accessToken ? { 'Authorization': 'Bearer ' + accessToken } : {};

  try {
    if (!syncFileId) {
      const q = encodeURIComponent(`'${rootId}' in parents and name = 'neon_active_queue.json' and trashed = false`);
      const res = await fetch(`${G_API}/drive/v3/files?q=${q}&fields=files(id)&key=${SITE_CONFIG.googleDrive.apiKey}`, { headers: authHeaders });
      const data = await res.json();
      if (data.files && data.files.length > 0) {
        syncFileId = data.files.at(0).id;
      }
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
    toggleQrDrawer('masterQrBody', 'masterQrArrow', true);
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
    document.getElementById('watchStatus').textContent = `สถานะ: 🟢 กำลังเฝ้าดูโฟลเดอร์ "${dirHandle.name}"`;
    document.getElementById('watchStatus').style.color = '#10b981';
    document.getElementById('clearFolderBtn').classList.remove('hidden');

    // ตรวจสอบไฟล์ภาพที่ตกค้างอยู่ก่อนหน้าในโฟลเดอร์นี้
    const leftoverFiles = [];
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file' && /\.(jpg|jpeg|png)$/i.test(entry.name)) {
        leftoverFiles.push(entry.name);
      }
    }

    if (leftoverFiles.length > 0) {
      const wantClear = confirm(`⚠️ พบไฟล์ภาพตกค้างอยู่ในโฟลเดอร์ "${dirHandle.name}" จำนวน ${leftoverFiles.length} ไฟล์\n\nต้องการ "ลบไฟล์ตกค้างทั้งหมด" เพื่อเคลียร์พื้นที่และป้องกันรูปปนกับคิวใหม่หรือไม่?\n(กด OK เพื่อลบทั้งหมด / กด Cancel เพื่อเก็บไว้และข้ามไม่อัปโหลดไฟล์เก่าเหล่านี้)`);
      if (wantClear) {
        for (const fName of leftoverFiles) {
          try {
            await dirHandle.removeEntry(fName);
            log(`🧹 ล้างไฟล์ตกค้างแล้ว: ${fName}`);
          } catch (e) {}
        }
        alert(`ล้างไฟล์ตกค้างจำนวน ${leftoverFiles.length} ไฟล์เรียบร้อย! โฟลเดอร์พร้อมรับภาพใหม่แล้วครับ`);
      } else {
        // บันทึกชื่อไฟล์เก่าเข้า processedFiles เพื่อไม่ให้ระบบดูดรูปเก่าไปปนกับลูกค้าคนถัดไป
        leftoverFiles.forEach(fName => processedFiles.add(fName));
        log(`ℹ️ ข้ามไฟล์เก่า ${leftoverFiles.length} ไฟล์ (จะไม่อัปโหลดไฟล์ชุดนี้)`);
      }
    }

    log(`เริ่มเฝ้าดูโฟลเดอร์: ${dirHandle.name}`);
    setInterval(scanFolderForNewPhotos, 2000);
  } catch (err) {
    log('ยกเลิกการเลือกโฟลเดอร์');
  }
}

async function manualClearFolder() {
  if (!dirHandle) return alert('กรุณาเลือกโฟลเดอร์ก่อนครับ');
  const targets = [];
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file' && /\.(jpg|jpeg|png)$/i.test(entry.name)) {
      targets.push(entry.name);
    }
  }
  if (targets.length === 0) return alert('ไม่มีไฟล์ภาพตกค้างในโฟลเดอร์นี้ครับ');
  if (!confirm(`ยืนยันการลบไฟล์ภาพทั้งหมด ${targets.length} ไฟล์ในโฟลเดอร์ "${dirHandle.name}" ใช่หรือไม่?`)) return;

  for (const fName of targets) {
    try {
      await dirHandle.removeEntry(fName);
      processedFiles.delete(fName);
      log(`🧹 ลบไฟล์ออกจากเครื่องแล้ว: ${fName}`);
    } catch (e) {}
  }
  alert('ล้างไฟล์ในโฟลเดอร์เรียบร้อยทั้งหมดแล้วครับ!');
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
      // ตั้งเวลาลบไฟล์สำเนาในเครื่องอัตโนมัติในอีก 5 นาที (เฉพาะไฟล์ที่ขึ้น Drive สำเร็จแล้วเท่านั้น)
      if (document.getElementById('autoDeleteChk').checked) {
        setTimeout(async () => {
          if (!dirHandle) return;
          try {
            await dirHandle.removeEntry(fileName);
            log(`🧹 ลบไฟล์สำเนาอัตโนมัติ (ครบ 5 นาที): ${fileName}`);
          } catch (e) {}
        }, 5 * 60 * 1000);
      }
    } else {
      processedFiles.delete(fileName);
    }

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

let driveQrVaultList = [];

// ดึงรายชื่อและรูป QR Code (รองรับ .svg, .png, .jpg) จากโฟลเดอร์ NEON_QR_VAULT บน Drive อัตโนมัติ
async function loadQrVaultFromDrive() {
  const vaultId = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.qrVaultFolderId : '';
  const listEl = document.getElementById('vaultList');
  if (!vaultId) return;

  listEl.innerHTML = `<div style="font-size:12px; color:#94a3b8;">กำลังโหลดรายการ QR Code จาก Drive...</div>`;
  const q = encodeURIComponent(`'${vaultId}' in parents and (mimeType contains 'image/' or name contains '.svg') and trashed = false`);
  const url = `${G_API}/drive/v3/files?q=${q}&orderBy=name&fields=files(id,name,mimeType)&pageSize=100&key=${SITE_CONFIG.googleDrive.apiKey}`;

  try {
    const res = await fetch(url);
    const data = await res.json();
    driveQrVaultList = (data.files || []).map(f => ({
      id: f.id,
      // ตัดนามสกุลไฟล์ (.svg, .png, .jpg) ออกจากชื่ออัตโนมัติ
      title: f.name.replace(/\.(svg|png|jpg|jpeg|webp)$/i, ''),
      img: 'https://drive.' + 'google.com' + '/thumbnail?id=' + f.id + '&sz=w600'
    }));
    renderVault();
  } catch (e) {
    listEl.innerHTML = `<div style="font-size:12px; color:#ef4444;">โหลดคลัง QR ไม่สำเร็จ กรุณาเช็กการเชื่อมต่อ</div>`;
  }
}

// อัปโหลดรูป QR Code ใหม่จากหน้าเว็บ Admin ขึ้นโฟลเดอร์ NEON_QR_VAULT บน Drive โดยตรง
async function addQrVault() {
  if (!accessToken) return alert('กรุณากดปุ่ม "🔗 เชื่อมต่อ Google Drive" มุมบนขวาก่อนอัปโหลด QR ครับ');
  const title = document.getElementById('vaultName').value.trim();
  const file = document.getElementById('vaultFile').files.at(0);
  if (!title || !file) return alert('กรุณาใส่ชื่อและเลือกรูป QR Code ครับ');

  const vaultId = SITE_CONFIG.googleDrive.qrVaultFolderId;
  const ext = file.name.split('.').pop() || 'png';
  const uploadName = `${title}.${ext}`;

  log(`⬆️ กำลังเพิ่ม QR "${title}" ขึ้น Google Drive...`);
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ name: uploadName, parents: [vaultId] })], { type: 'application/json' }));
  form.append('file', file);

  try {
    const res = await fetch(G_API + '/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + accessToken }, body: form
    });
    const data = await res.json();
    if (data.id) {
      // เปิดสิทธิ์ Public ให้ไฟล์ใหม่เพื่อให้ทุกเครื่องโหลดภาพได้ทันที
      await fetch(G_API + '/drive/v3/files/' + data.id + '/permissions', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'reader', type: 'anyone' })
      });
      document.getElementById('vaultName').value = '';
      document.getElementById('vaultFile').value = '';
      openVaultIndex = -1;
      log(`✅ เพิ่ม QR "${title}" เรียบร้อย (ซิงก์ทุกเครื่องแล้ว)`);
      loadQrVaultFromDrive();
    }
  } catch (e) {
    alert('อัปโหลด QR ไม่สำเร็จ กรุณาลองใหม่');
  }
}

function toggleVaultItem(idx) {
  openVaultIndex = (openVaultIndex === idx) ? -1 : idx;
  renderVault();
}

function renderVault() {
  const kw = document.getElementById('vaultSearch').value.toLowerCase();
  const list = document.getElementById('vaultList');
  list.innerHTML = '';

  if (driveQrVaultList.length === 0) {
    list.innerHTML = `<div style="font-size:12px; color:#94a3b8;">ยังไม่มีรูป QR Code ในโฟลเดอร์ NEON_QR_VAULT</div>`;
    return;
  }

  driveQrVaultList.forEach((item, idx) => {
    if (!item.title.toLowerCase().includes(kw)) return;
    const isOpen = (openVaultIndex === idx);
    list.innerHTML += `
      <div class="vault-drawer">
        <div class="vault-head" onclick="toggleVaultItem(${idx})">
          <span>📱 ${item.title}</span>
          <span style="font-size:12px; color:#94a3b8;">${isOpen ? '▲ พับเก็บ' : '▼ กดแสดง QR'}</span>
        </div>
        <div class="vault-body ${isOpen ? '' : 'hidden'}">
          <img src="${item.img}" referrerpolicy="no-referrer" style="width:200px; height:200px; object-fit:contain; background:#fff; padding:8px; border-radius:8px;">
          <div style="margin-top:10px;">
            <button type="button" onclick="deleteVault('${item.id}', '${item.title}')" style="background:none; border:1px solid #ef4444; color:#ef4444; padding:4px 10px; border-radius:6px; font-size:11px; cursor:pointer;">🗑️ ลบ QR นี้ออกจาก Drive</button>
          </div>
        </div>
      </div>`;
  });
}

async function deleteVault(fileId, title) {
  if (!accessToken) return alert('กรุณากดปุ่ม "🔗 เชื่อมต่อ Google Drive" มุมบนขวาก่อนลบไฟล์ครับ');
  if (!confirm(`ต้องการลบ QR "${title}" ออกจาก Google Drive ใช่ไหมครับ?`)) return;
  try {
    await fetch(G_API + '/drive/v3/files/' + fileId, {
      method: 'DELETE',
      headers: { 'Authorization': 'Bearer ' + accessToken }
    });
    openVaultIndex = -1;
    log(`🗑️ ลบ QR "${title}" เรียบร้อยแล้ว`);
    loadQrVaultFromDrive();
  } catch (e) {
    alert('ลบไฟล์ไม่สำเร็จ');
  }
}

function saveLogo() {
  const file = document.getElementById('logoInput').files[0];
  if (!file) return alert('กรุณาเลือกไฟล์รูปโลโก้ก่อนครับ');
  const reader = new FileReader();
  reader.onload = (e) => { localStorage.setItem('neon_custom_logo', e.target.result); alert('อัปเดตโลโก้เรียบร้อย!'); };
  reader.readAsDataURL(file);
}

function clearLogo() { localStorage.removeItem('neon_custom_logo'); alert('ล้างโลโก้แล้ว'); }

function savePortfolioFolder() {
  let val = document.getElementById('portfolioFolderInput').value.trim();
  const match = val.match(/folders\/([a-zA-Z0-9_-]+)/);
  if (match) val = match[1];
  localStorage.setItem('neon_portfolio_folder_id', val);
  document.getElementById('portfolioFolderInput').value = val;
  alert('บันทึก Folder ID ผลงานเรียบร้อย: ' + val);
}

function toggleSystemStatus(closed) {
  const msg = document.getElementById('statusMsgInput').value.trim();
  localStorage.setItem('neon_system_closed', closed ? 'true' : 'false');
  if (msg) localStorage.setItem('neon_system_msg', msg);
  alert(closed ? 'เปิดป้ายปิดระบบแล้ว' : 'เปิดเว็บปกติแล้ว');
}
