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
let latestCameraFile = null;

const G_API = 'https://www.' + 'googleapis.com';

function switchAdminTab(tab) {
  document.getElementById('tabWorkArea')?.classList.toggle('hidden', tab !== 'work');
  document.getElementById('tabSettingsArea')?.classList.toggle('hidden', tab !== 'settings');
  document.getElementById('tabManageArea')?.classList.toggle('hidden', tab !== 'manage');

  document.getElementById('btnTabWork')?.classList.toggle('active', tab === 'work');
  document.getElementById('btnTabSettings')?.classList.toggle('active', tab === 'settings');
  document.getElementById('btnTabManage')?.classList.toggle('active', tab === 'manage');

  if (tab === 'manage' && accessToken) {
    checkDriveStorageQuota();
    loadManageFolders();
  }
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
      scope: G_API + '/auth/drive',
      callback: (resp) => {
        if (resp.access_token) {
          accessToken = resp.access_token;
          // บันทึก Token และเวลาหมดอายุ (เผื่อไว้ 50 นาที) ลง localStorage
          const expiryTime = Date.now() + (50 * 60 * 1000);
          localStorage.setItem('neon_drive_token', accessToken);
          localStorage.setItem('neon_drive_token_expiry', expiryTime.toString());

          setDriveConnectedUI();
          log('เชื่อมต่อ Google Drive สำเร็จ! กำลังดึงรายการงาน...');
          loadEventsIntoDrawer();
          checkDriveStorageQuota();
          loadManageFolders();
        }
      }
    });
  }

  return true;
}

function setDriveConnectedUI() {
  const btn = document.getElementById('authBtn');
  if (btn) {
    btn.textContent = '✅ เชื่อมต่อ Drive แล้ว';
    btn.style.background = '#10b981';
  }
}

window.onload = () => {
  loadQrVaultFromDrive();
  renderPresetDropdown();
  setTimeout(initGoogleAuth, 1500);

  // เช็กว่ามี Token เดิมที่ยังไม่หมดอายุค้างอยู่หรือไม่ (หากสลับมาจากหน้าบ้านจะต่อติดทันที)
  const savedToken = localStorage.getItem('neon_drive_token');
  const expiry = parseInt(localStorage.getItem('neon_drive_token_expiry') || '0');
  if (savedToken && Date.now() < expiry) {
    accessToken = savedToken;
    setDriveConnectedUI();
    log('🔄 กู้คืนการเชื่อมต่อ Google Drive อัตโนมัติสำเร็จ');
    loadEventsIntoDrawer();
    checkDriveStorageQuota();
    loadManageFolders();
  }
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
      if (data.files && data.files.length > 0) syncFileId = data.files[0].id;
    }
    if (syncFileId) {
      const fetchUrl = accessToken
        ? `${G_API}/drive/v3/files/${syncFileId}?alt=media`
        : `${G_API}/drive/v3/files/${syncFileId}?alt=media&key=${SITE_CONFIG.googleDrive.apiKey}&t=${Date.now()}`;
      const fileRes = await fetch(fetchUrl, { headers: authHeaders, cache: 'no-store' });
      if (!fileRes.ok) return;
      const state = await fileRes.json();

      if (!state) return;

      const isEventChanged = state.eventId && (state.eventId !== masterFolderId);
      const isCustChanged = (state.custId || '') !== (currentCustomerFolderId || '');

      // อัปเดตเมื่อมีการเปลี่ยน "งานหลัก" หรือเปลี่ยน "ชื่อลูกค้า" จากอีกเครื่อง
      if (isEventChanged || isCustChanged) {
                if (state.eventId) {
          masterFolderId = state.eventId;
          masterFolderName = state.eventName;
          localStorage.setItem('neon_master_folder_id', masterFolderId);
          localStorage.setItem('neon_master_folder_name', masterFolderName);

          const eventSel = document.getElementById('eventDrawerSelect');
          if (eventSel && eventSel.value !== masterFolderId) {
            eventSel.value = masterFolderId;
            await onSelectEventDrawer(false); // โหลดรายชื่อลูกค้าของงานใหม่ที่ซิงก์มา
          }
          const masterUrl = 'https://drive.' + 'google.com' + '/drive/folders/' + masterFolderId;
          document.getElementById('masterEventTitle').textContent = `งานหลักซิงก์จากมือถือ: ${masterFolderName}`;
          document.getElementById('masterQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=180x180&data=' + encodeURIComponent(masterUrl);
          document.getElementById('masterQrBox')?.classList.remove('hidden');
        }

        currentCustomerFolderId = state.custId || '';
        currentCustomerName = state.custName || '';

        if (currentCustomerFolderId) {
          const url = 'https://drive.' + 'google.com' + '/drive/folders/' + currentCustomerFolderId;
          document.getElementById('activeCustomerTitle').textContent = `อัลบั้มซิงก์จากมือถือ: ${currentCustomerName}`;
          document.getElementById('customerQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(url);
          document.getElementById('customerQrBox')?.classList.remove('hidden');
          toggleQrDrawer('masterQrBody', 'masterQrArrow', false);
          toggleQrDrawer('customerQrBody', 'customerQrArrow', true);
          log(`🔄 ซิงก์จากมือถือ -> งาน [${masterFolderName}] | ลูกค้า [${currentCustomerName}]`);
        } else {
          // กรณีมือถือเพิ่งกดยืนยันเลือกงานหลัก (ยังไม่เลือกชื่อลูกค้า)
          document.getElementById('customerQrBox')?.classList.add('hidden');
          toggleQrDrawer('masterQrBody', 'masterQrArrow', true);
          log(`🔄 ซิงก์จากมือถือ -> เปลี่ยนงานหลักเป็น [${masterFolderName}]`);
        }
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
    const files = data.files || [];
    sel.innerHTML = `<option value="">-- เลือกงานอีเวนต์จากลิ้นชัก (${files.length} งาน) --</option>`;

    // ใช้ "งานล่าสุด" เฉพาะตอนเปิดเว็บครั้งแรกที่ยังไม่มีงานถูกเลือกไว้เท่านั้น
    if (files.length > 0 && (!masterFolderId || !files.some(ev => ev.id === masterFolderId))) {
      masterFolderId = files[0].id;
    }

    files.forEach((ev) => {
      const opt = document.createElement('option');
      opt.value = ev.id;
      opt.textContent = ev.name;
      // ยึดตามงานที่เลือกไว้ปัจจุบัน ไม่ปัดกลับไปงานแรก
      if (ev.id === masterFolderId) {
        opt.selected = true;
      }
      sel.appendChild(opt);
    });

    if (sel.value) await onSelectEventDrawer(false);
  } catch (e) {}
}

async function onSelectEventDrawer(shouldBroadcast = true) {
  const sel = document.getElementById('eventDrawerSelect');
  const eventId = sel.value;
  const custRow = document.getElementById('customerDrawerRow');
  if (!eventId) { custRow.classList.add('hidden'); return; }

  const isChangedEvent = (masterFolderId !== eventId);
  masterFolderId = eventId;
  masterFolderName = sel.options[sel.selectedIndex].text;
  localStorage.setItem('neon_master_folder_id', masterFolderId);
  localStorage.setItem('neon_master_folder_name', masterFolderName);

  // ถ้าเปลี่ยนงานใหม่ ให้เคลียร์อัลบั้มลูกค้าเดิมออกก่อน
  if (isChangedEvent) {
    currentCustomerFolderId = '';
    currentCustomerName = '';
    document.getElementById('customerQrBox')?.classList.add('hidden');
  }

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
      if (c.id === currentCustomerFolderId) opt.selected = true;
      custSel.appendChild(opt);
    });
    queueNumber = files.length + 1;
    localStorage.setItem('neon_queue_num', queueNumber);
    custRow.classList.remove('hidden');
    log(`📂 เชื่อมต่อกับงาน "${masterFolderName}" แล้ว (มี ${files.length} อัลบั้ม)`);

    // อัปเดตคิวกลางทันทีที่ผู้ใช้กดเลือกงานเอง เพื่อไม่ให้ระบบซิงก์ดึงกลับไปงานเก่า
    if (shouldBroadcast && isChangedEvent) {
      broadcastActiveQueue(masterFolderId, masterFolderName, '', '');
    }
  } catch (e) {}
}


function confirmSelectOldCustomer() {
  const eventSel = document.getElementById('eventDrawerSelect');
  const custSel = document.getElementById('customerDrawerSelect');

  if (!eventSel || !eventSel.value) {
    return alert('⚠️ กรุณาเลือกชื่องานอีเวนต์จากลิ้นชักก่อนครับ');
  }

  // อัปเดตชื่องานหลักให้ตรงกับที่เลือกในลิ้นชักล่าสุดเสมอ (กันบัคค้างงานเก่า)
  masterFolderId = eventSel.value;
  masterFolderName = eventSel.options[eventSel.selectedIndex].text;
  localStorage.setItem('neon_master_folder_id', masterFolderId);
  localStorage.setItem('neon_master_folder_name', masterFolderName);

  // กรณีเลือกแค่งานอีเวนต์ (ยังไม่เลือกชื่อลูกค้า -> เตรียมพิมพ์ชื่อลูกค้าใหม่)
  if (!custSel || !custSel.value) {
    currentCustomerFolderId = '';
    currentCustomerName = '';
    document.getElementById('customerQrBox')?.classList.add('hidden');
    toggleQrDrawer('masterQrBody', 'masterQrArrow', true);

    const newCustInput = document.getElementById('customerNameInput');
    if (newCustInput) newCustInput.focus();

    log(`✅ ยืนยันเข้างาน "${masterFolderName}" เรียบร้อย — พิมพ์ชื่อลูกค้าใหม่ได้เลย`);
    showAdminToast(`✅ ยืนยันงาน "${masterFolderName}" แล้ว! พิมพ์ชื่อลูกค้าใหม่ได้เลย`);
    // ซิงก์งานหลักที่เลือกไปยังอีกเครื่องทันทีด้วย
    broadcastActiveQueue(masterFolderId, masterFolderName, '', '');
    return;
  }

  // กรณีเลือกทั้งงานอีเวนต์ + ชื่อลูกค้าเดิม
  currentCustomerFolderId = custSel.value;
  currentCustomerName = custSel.options[custSel.selectedIndex].text;
  toggleQrDrawer('masterQrBody', 'masterQrArrow', false);

  const url = 'https://drive.' + 'google.com' + '/drive/folders/' + currentCustomerFolderId;
  document.getElementById('activeCustomerTitle').textContent = `อัลบั้มที่เลือก: ${currentCustomerName}`;
  document.getElementById('customerQrImg').src = 'https://api.' + 'qrserver.com' + '/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(url);
  document.getElementById('customerQrBox')?.classList.remove('hidden');
  toggleQrDrawer('customerQrBody', 'customerQrArrow', true);
  log(`✅ ยืนยันอัลบั้ม "${currentCustomerName}" -> เปิด QR Code และพร้อมรับรูปเข้าโฟลเดอร์นี้แล้ว`);
  showAdminToast(`✅ เลือกอัลบั้ม "${currentCustomerName}" เรียบร้อย!`);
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

// ป๊อปอัปแจ้งเตือนแบบลอยด้านบนจอ (Toast Notification) ไม่ต้องคอยกด OK แต่เห็นชัดเจน
function showAdminToast(msg, isError = false) {
  let toast = document.getElementById('neonAdminToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'neonAdminToast';
    toast.style.cssText = 'position:fixed; top:18px; left:50%; transform:translateX(-50%); z-index:99999; padding:12px 22px; border-radius:10px; font-weight:bold; font-size:14px; box-shadow:0 8px 25px rgba(0,0,0,0.6); transition:opacity 0.25s ease; pointer-events:none; text-align:center; max-width:90vw;';
    document.body.appendChild(toast);
  }
  toast.style.background = isError ? '#ef4444' : '#00f0ff';
  toast.style.color = isError ? '#ffffff' : '#05070c';
  toast.textContent = msg;
  toast.style.opacity = '1';

  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { toast.style.opacity = '0'; }, 3000);
}

let isCreatingFolder = false; // ตัวล็อกกันกดเบิ้ล 100%

async function createMasterEvent() {
  if (isCreatingFolder) return;
  const nameInput = document.getElementById('eventNameInput');
  const name = nameInput.value.trim();
  if (!name) return alert('⚠️ กรุณาตั้งชื่อโฟลเดอร์งานหลักก่อนครับ');

  const btn = event?.target;
  const oldText = btn ? btn.textContent : '';
  isCreatingFolder = true;
  if (btn) { btn.textContent = '⏳ กำลังสร้างงาน...'; btn.disabled = true; btn.style.opacity = '0.6'; }
  showAdminToast('⏳ กำลังสร้างโฟลเดอร์งานหลักบน Google Drive...');

  try {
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
      nameInput.value = '';
      log(`✅ สร้างโฟลเดอร์งานหลักสำเร็จ: ${name}`);
      showAdminToast(`✅ สร้างงานหลัก "${name}" เรียบร้อย!`);
      await loadEventsIntoDrawer();
    }
  } finally {
    isCreatingFolder = false;
    if (btn) { btn.textContent = oldText; btn.disabled = false; btn.style.opacity = '1'; }
  }
}

async function createCustomerFolder() {
  if (isCreatingFolder) return;
  if (!accessToken) return alert('⚠️ กรุณากดปุ่ม "🔗 เชื่อมต่อ Google Drive" มุมบนขวาก่อนครับ');
  if (!masterFolderId) return alert('⚠️ กรุณาเลือกงานจากลิ้นชัก หรือสร้างงานหลักใหม่ก่อนครับ');

  const nameInput = document.getElementById('customerNameInput');
  const name = nameInput.value.trim();
  if (!name) return alert('⚠️ กรุณาพิมพ์ชื่อลูกค้าก่อนครับ');

  const btn = event?.target;
  const oldText = btn ? btn.textContent : '';
  isCreatingFolder = true;
  if (btn) { btn.textContent = '⏳ กำลังสร้าง & เจน QR...'; btn.disabled = true; btn.style.opacity = '0.6'; }
  showAdminToast(`⏳ กำลังสร้างอัลบั้ม "${name}" และสร้าง QR Code...`);

  try {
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
      nameInput.value = '';
      log(`✅ พร้อมรับรูปสำหรับ "${formattedName}"`);
      showAdminToast(`✅ สร้างอัลบั้ม "${formattedName}" และเจน QR สำเร็จ!`);
      await broadcastActiveQueue(masterFolderId, masterFolderName, id, formattedName);
      await onSelectEventDrawer();
    }
  } finally {
    isCreatingFolder = false;
    if (btn) { btn.textContent = oldText; btn.disabled = false; btn.style.opacity = '1'; }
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
  if (!dirHandle) return;
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file' && !processedFiles.has(entry.name) && /\.(jpg|jpeg|png)$/i.test(entry.name)) {
      const file = await entry.getFile();
      latestCameraFile = file; // จำไฟล์ภาพล่าสุดที่เพิ่งกดชัตเตอร์ไว้ใช้เทสแสงใน Preset Studio

      if (accessToken && currentCustomerFolderId) {
        processedFiles.add(entry.name);
        uploadOriginalFile(file, entry.name, currentCustomerFolderId, currentCustomerName);
      }
    }
  }
}

async function uploadFromMobileOtg() {
  if (!accessToken) return alert('กรุณากดปุ่ม "🔗 เชื่อมต่อ Google Drive" ด้านบนขวาก่อนครับ');
  if (!currentCustomerFolderId) return alert('กรุณาสร้างหรือเลือก "อัลบั้มลูกค้า" ก่อนอัปโหลดรูปครับ');
  const input = document.getElementById('mobileOtgInput');
  const files = Array.from(input.files || []);
  if (files.length === 0) return;
  for (const file of files) { await uploadOriginalFile(file, file.name, currentCustomerFolderId, currentCustomerName); }
  input.value = '';
  alert(`อัปโหลดรูปจำนวน ${files.length} รูปเรียบร้อย!`);
}

async function uploadOriginalFile(file, fileName, targetFolderId, albumTag) {
  const selectedPresetId = localStorage.getItem('neon_active_preset') || 'none';
  const presets = JSON.parse(localStorage.getItem('neon_saved_presets') || '[]');
  const activePreset = presets.find(p => p.id === selectedPresetId);
  let fileToUpload = file;
  if (activePreset) {
    try { fileToUpload = await applyPresetToFile(file, activePreset); } catch (err) {}
  }
  log(`⬆️ กำลังอัปโหลด: ${fileName}...`);
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ name: fileName, parents: [targetFolderId] })], { type: 'application/json' }));
  form.append('file', fileToUpload);
  try {
    const res = await fetch(G_API + '/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + accessToken }, body: form
    });
    const data = await res.json();
    if (data.id) {
      log(`✅ อัปโหลดสำเร็จ: ${fileName} -> [${albumTag}]`);
      if (document.getElementById('autoDeleteChk').checked) {
        setTimeout(async () => {
          if (!dirHandle) return;
          try { await dirHandle.removeEntry(fileName); log(`🧹 ลบไฟล์สำเนาอัตโนมัติ (ครบ 5 นาที): ${fileName}`); } catch (e) {}
        }, 5 * 60 * 1000);
      }
    } else { processedFiles.delete(fileName); }
  } catch (e) { processedFiles.delete(fileName); }
}

async function loadQrVaultFromDrive() {
  const vaultId = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.qrVaultFolderId : '';
  const apiKey = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.apiKey : '';
  const listEl = document.getElementById('vaultList');
  if (!vaultId || !listEl) return;

  const q = encodeURIComponent(`'${vaultId}' in parents and (mimeType contains 'image/' or name contains '.svg') and trashed = false`);
  const url = `${G_API}/drive/v3/files?q=${q}&orderBy=name&fields=files(id,name,mimeType,thumbnailLink)&pageSize=100&key=${apiKey}`;
  const headers = accessToken ? { 'Authorization': 'Bearer ' + accessToken } : {};

  try {
    const res = await fetch(url, { headers });
    const data = await res.json();
    driveQrVaultList = (data.files || []).map(f => ({
      id: f.id,
      title: f.name.replace(/\.(svg|png|jpg|jpeg|webp)$/i, ''),
      mimeType: f.mimeType,
      thumbUrl: f.thumbnailLink ? f.thumbnailLink.replace('=s220', '=s600') : '',
      blobUrl: ''
    }));
    renderVault();
  } catch (e) {}
}

async function toggleVaultItem(idx) {
  openVaultIndex = (openVaultIndex === idx) ? -1 : idx;
  renderVault();

  if (openVaultIndex !== -1 && driveQrVaultList[idx] && !driveQrVaultList[idx].blobUrl) {
    const item = driveQrVaultList[idx];
    const apiKey = SITE_CONFIG.googleDrive.apiKey;
    const headers = accessToken ? { 'Authorization': 'Bearer ' + accessToken } : {};
    const mediaUrl = accessToken
      ? `${G_API}/drive/v3/files/${item.id}?alt=media`
      : `${G_API}/drive/v3/files/${item.id}?alt=media&key=${apiKey}`;

    try {
      const res = await fetch(mediaUrl, { headers });
      if (res.ok) {
        const blob = await res.blob();
        item.blobUrl = URL.createObjectURL(blob);
        renderVault();
        return;
      }
    } catch (e) {}

    // ถ้า fetch ติดสิทธิ์ ให้ใช้ลิงก์ภาพความละเอียดสูงจาก Drive API ทันที
    if (item.thumbUrl) {
      item.blobUrl = item.thumbUrl;
      renderVault();
    }
  }
}


function renderVault() {
  const kw = document.getElementById('vaultSearch').value.toLowerCase();
  const list = document.getElementById('vaultList');
  if (!list) return;
  list.innerHTML = '';
  driveQrVaultList.forEach((item, idx) => {
    if (!item.title.toLowerCase().includes(kw)) return;
    const isOpen = (openVaultIndex === idx);
    const imgHtml = item.blobUrl
      ? `<img src="${item.blobUrl}" style="width:200px; height:200px; object-fit:contain; background:#fff; padding:8px; border-radius:8px;">`
      : `<div style="width:200px; height:200px; background:#fff; color:#09090b; border-radius:8px; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:bold; margin:0 auto;">⏳ กำลังโหลด QR...</div>`;

    list.innerHTML += `<div class="vault-drawer"><div class="vault-head" onclick="toggleVaultItem(${idx})"><span>📱 ${item.title}</span><span style="font-size:12px; color:#94a3b8;">${isOpen ? '▲ พับเก็บ' : '▼ กดแสดง QR'}</span></div><div class="vault-body ${isOpen ? '' : 'hidden'}">${imgHtml}<div style="margin-top:10px;"><button type="button" onclick="deleteVault('${item.id}', '${item.title}')" style="background:none; border:1px solid #ef4444; color:#ef4444; padding:4px 10px; border-radius:6px; font-size:11px; cursor:pointer;">🗑️ ลบ QR</button></div></div></div>`;
  });
}



async function addQrVault() {
  if (!accessToken) return alert('⚠️ กรุณากดปุ่ม "🔗 เชื่อมต่อ Google Drive" มุมบนขวาก่อนครับ');
  const title = document.getElementById('vaultName').value.trim();
  const fileInput = document.getElementById('vaultFile');
  const file = (fileInput && fileInput.files && fileInput.files.length > 0) ? fileInput.files[0] : null;
  if (!title || !file) return alert('⚠️ กรุณาใส่ชื่อและเลือกรูป QR Code ครับ');

  const btn = event.target;
  const oldText = btn.textContent;
  btn.textContent = '⏳ กำลังอัปโหลด...';
  btn.disabled = true;

  try {
    const vaultId = SITE_CONFIG.googleDrive.qrVaultFolderId;
    const ext = file.name.split('.').pop() || 'png';
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ name: `${title}.${ext}`, parents: [vaultId] })], { type: 'application/json' }));
    form.append('file', file);

    const res = await fetch(G_API + '/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + accessToken },
      body: form
    });
    const data = await res.json();

    if (data.id) {
      await fetch(G_API + '/drive/v3/files/' + data.id + '/permissions', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'reader', type: 'anyone' })
      });
      document.getElementById('vaultName').value = '';
      fileInput.value = '';
      openVaultIndex = -1;
      log(`✅ เพิ่ม QR Code "${title}" เข้าคลังสำเร็จ!`);
      alert(`✅ เพิ่ม QR Code "${title}" เข้าคลังเรียบร้อย!`);
      loadQrVaultFromDrive();
    } else {
      alert('❌ อัปโหลดไม่สำเร็จ: ' + (data.error ? data.error.message : 'กรุณากดเชื่อมต่อ Google Drive ใหม่อีกครั้ง'));
    }
  } catch (err) {
    alert('เกิดข้อผิดพลาด: ' + err.message);
  } finally {
    btn.textContent = oldText;
    btn.disabled = false;
  }
}

async function deleteVault(fileId, title) {
  if (!accessToken || !confirm(`ลบ QR "${title}" ออกจาก Drive?`)) return;
  await fetch(G_API + '/drive/v3/files/' + fileId, { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + accessToken } });
  openVaultIndex = -1;
  loadQrVaultFromDrive();
}

function openPresetStudio() { document.getElementById('presetStudioModal').classList.remove('hidden'); renderSavedPresetsList(); }
function closePresetStudio() { document.getElementById('presetStudioModal').classList.add('hidden'); }
function resetPresetSliders() { document.getElementById('slBright').value = 100; document.getElementById('slContrast').value = 100; document.getElementById('slSat').value = 100; document.getElementById('slWarm').value = 0; document.getElementById('slGlow').value = 0; updatePresetPreview(); }
function loadSampleImageToStudio() {
  const input = document.getElementById('presetSampleFile');
  const file = (input && input.files && input.files.length > 0) ? input.files[0] : null;
  if (!file) return;

  const imgUrl = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    studioSampleImg = img;
    const hint = document.getElementById('previewHint');
    if (hint) hint.classList.add('hidden');
    updatePresetPreview();
  };
  img.onerror = () => alert('เบราว์เซอร์ไม่รองรับไฟล์ภาพนี้ กรุณาเลือกไฟล์ .JPG หรือ .PNG ครับ');
  img.src = imgUrl;
}
async function loadLatestCameraPhotoToStudio() {
  if (!accessToken) {
    return alert('⚠️ กรุณากดปุ่ม "🔗 เชื่อมต่อ Google Drive" ด้านบนขวาก่อนครับ');
  }
  if (!currentCustomerFolderId) {
    return alert('⚠️ กรุณาเลือกหรือสร้าง "อัลบั้มลูกค้า" ก่อนครับ ระบบจึงจะรู้ว่าต้องดึงภาพล่าสุดจากอัลบั้มไหน');
  }

  const btn = event.target;
  const originalText = btn.textContent;
  btn.textContent = '⏳ กำลังดึงภาพล่าสุด...';
  btn.disabled = true;

  try {
    // ค้นหาไฟล์ภาพล่าสุด (เรียงตามเวลาที่สร้างล่าสุด) ในอัลบั้มลูกค้าปัจจุบัน
    const q = encodeURIComponent(`'${currentCustomerFolderId}' in parents and mimeType contains 'image/' and trashed = false`);
    const url = `${G_API}/drive/v3/files?q=${q}&orderBy=createdTime desc&pageSize=1&fields=files(id,name)&key=${SITE_CONFIG.googleDrive.apiKey}`;
    
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + accessToken } });
    const data = await res.json();

    if (!data.files || data.files.length === 0) {
      alert(`❌ ยังไม่มีไฟล์รูปภาพในอัลบั้ม "${currentCustomerName}" ครับ\nลองถ่ายและอัปโหลดขึ้น Drive อย่างน้อย 1 รูปก่อนนะครับ`);
      return;
    }

    const latestFile = data.files[0];
    // ดึงข้อมูลไฟล์ภาพจริงจาก Google Drive (รองรับการนำมาแต่งสีบน Canvas โดยไม่ติดปัญหา Cross-Origin)
    const imgRes = await fetch(`${G_API}/drive/v3/files/${latestFile.id}?alt=media`, {
      headers: { 'Authorization': 'Bearer ' + accessToken }
    });
    
    if (!imgRes.ok) throw new Error('ไม่สามารถดาวน์โหลดไฟล์ภาพจาก Drive ได้');

    const blob = await imgRes.blob();
    const imgUrl = URL.createObjectURL(blob);
    
    const img = new Image();
    img.onload = () => {
      studioSampleImg = img;
      const hint = document.getElementById('previewHint');
      if (hint) hint.classList.add('hidden');
      updatePresetPreview();
    };
    img.src = imgUrl;

  } catch (err) {
    alert('เกิดข้อผิดพลาดในการดึงภาพ: ' + err.message);
  } finally {
    btn.textContent = originalText;
    btn.disabled = false;
  }
}


// ผูกตัวดักจับการเลือกไฟล์โดยตรงอีกชั้น (กันพลาด)
const sampleInputEl = document.getElementById('presetSampleFile');
if (sampleInputEl) sampleInputEl.addEventListener('change', loadSampleImageToStudio);

function getCurrentSliderValues() { return { bright: parseInt(document.getElementById('slBright').value), contrast: parseInt(document.getElementById('slContrast').value), sat: parseInt(document.getElementById('slSat').value), warm: parseInt(document.getElementById('slWarm').value), glow: parseInt(document.getElementById('slGlow').value) }; }
function drawProcessedCanvas(canvas, img, cfg, isPreview = false) {
  const ctx = canvas.getContext('2d');
  let targetW = img.naturalWidth || img.width;
  let targetH = img.naturalHeight || img.height;

  // ถ้าเป็นภาพตัวอย่างในหน้าต่าง Studio ให้ย่อขนาดให้พอดีกรอบ (กันจอดำจากไฟล์ 24MP ใหญ่เกินไป)
  if (isPreview && targetW > 900) {
    const scale = 900 / targetW;
    targetW = 900;
    targetH = Math.round(targetH * scale);
  }

  canvas.width = targetW;
  canvas.height = targetH;

  ctx.filter = `brightness(${cfg.bright}%) contrast(${cfg.contrast}%) saturate(${cfg.sat}%) sepia(${cfg.warm}%)`;
  ctx.drawImage(img, 0, 0, targetW, targetH);

  if (cfg.glow > 0) {
    ctx.save();
    ctx.filter = `blur(${Math.max(3, Math.round(targetW * 0.008))}px) brightness(106%)`;
    ctx.globalAlpha = cfg.glow / 150;
    ctx.globalCompositeOperation = 'screen';
    ctx.drawImage(img, 0, 0, targetW, targetH);
    ctx.restore();
  }
}

function updatePresetPreview() {
  const cfg = getCurrentSliderValues();
  document.getElementById('valBright').textContent = cfg.bright + '%';
  document.getElementById('valContrast').textContent = cfg.contrast + '%';
  document.getElementById('valSat').textContent = cfg.sat + '%';
  document.getElementById('valWarm').textContent = '+' + cfg.warm;
  document.getElementById('valGlow').textContent = cfg.glow + '%';
  if (studioSampleImg) drawProcessedCanvas(document.getElementById('presetPreviewCanvas'), studioSampleImg, cfg, true);
}
function saveNewPreset() {
  const name = document.getElementById('newPresetName').value.trim();
  if (!name) return alert('กรุณาตั้งชื่อพรีเซ็ตก่อนบันทึกครับ');
  const presets = JSON.parse(localStorage.getItem('neon_saved_presets') || '[]');
  const newItem = { id: 'preset_' + Date.now(), name, ...getCurrentSliderValues() };
  presets.push(newItem);
  localStorage.setItem('neon_saved_presets', JSON.stringify(presets));
  localStorage.setItem('neon_active_preset', newItem.id);
  document.getElementById('newPresetName').value = '';
  renderPresetDropdown(); renderSavedPresetsList();
  alert(`บันทึกพรีเซ็ต "${name}" เรียบร้อย!`);
}
function renderPresetDropdown() {
  const sel = document.getElementById('activePresetSelect');
  if (!sel) return;
  const presets = JSON.parse(localStorage.getItem('neon_saved_presets') || '[]');
  const activeId = localStorage.getItem('neon_active_preset') || 'none';
  sel.innerHTML = `<option value="none">🚫 ปิดพรีเซ็ต (ส่งไฟล์ต้นฉบับจากกล้อง 100%)</option>`;
  presets.forEach(p => { const opt = document.createElement('option'); opt.value = p.id; opt.textContent = `✨ พรีเซ็ต: ${p.name}`; if (p.id === activeId) opt.selected = true; sel.appendChild(opt); });
}
function saveActivePresetChoice() { localStorage.setItem('neon_active_preset', document.getElementById('activePresetSelect').value); }
function renderSavedPresetsList() {
  const presets = JSON.parse(localStorage.getItem('neon_saved_presets') || '[]');
  document.getElementById('savedPresetsManager').innerHTML = presets.map((p, idx) => `<div style="background:#09090b; border:1px solid #27272a; padding:6px 10px; border-radius:6px; display:flex; align-items:center; gap:8px;"><span style="color:#fff;">✨ ${p.name}</span><button type="button" onclick="deletePreset(${idx})" style="background:none; border:none; color:#ef4444; cursor:pointer;">✕</button></div>`).join('');
}
function deletePreset(idx) {
  const presets = JSON.parse(localStorage.getItem('neon_saved_presets') || '[]');
  presets.splice(idx, 1);
  localStorage.setItem('neon_saved_presets', JSON.stringify(presets));
  renderPresetDropdown(); renderSavedPresetsList();
}
function applyPresetToFile(file, presetCfg) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        drawProcessedCanvas(canvas, img, presetCfg);
        canvas.toBlob((blob) => { if (blob) resolve(blob); else reject(); }, 'image/jpeg', 0.94);
      };
      img.onerror = reject; img.src = e.target.result;
    };
    reader.onerror = reject; reader.readAsDataURL(file);
  });
}
function savePortfolioFolder() {
  let val = document.getElementById('portfolioFolderInput').value.trim();
  if (val.includes('folders/')) val = val.split('folders/').pop().split('?').shift().split('/').shift();
  localStorage.setItem('neon_portfolio_folder_id', val);
  document.getElementById('portfolioFolderInput').value = val;
  alert('บันทึกเรียบร้อย: ' + val);
}
function toggleSystemStatus(closed) {
  const msg = document.getElementById('statusMsgInput').value.trim();
  localStorage.setItem('neon_system_closed', closed ? 'true' : 'false');
  if (msg) localStorage.setItem('neon_system_msg', msg);
  alert(closed ? 'เปิดป้ายปิดระบบแล้ว' : 'เปิดเว็บปกติแล้ว');
}

// =========================================================
// เฟสที่ 1: ระบบเช็กพื้นที่ว่าง Drive & ลบโฟลเดอร์/ไฟล์จริงบน Drive
// =========================================================
async function checkDriveStorageQuota() {
  if (!accessToken) return;
  try {
    const res = await fetch(`${G_API}/drive/v3/about?fields=storageQuota`, {
      headers: { 'Authorization': 'Bearer ' + accessToken }
    });
    const data = await res.json();
    if (!data.storageQuota) return;

    const limit = parseInt(data.storageQuota.limit || 0);
    const usage = parseInt(data.storageQuota.usage || 0);
    const quotaText = document.getElementById('driveQuotaText');
    const quotaBar = document.getElementById('driveQuotaBar');

    if (limit > 0) {
      const usedGB = (usage / (1024 ** 3)).toFixed(2);
      const totalGB = (limit / (1024 ** 3)).toFixed(2);
      const freeGB = ((limit - usage) / (1024 ** 3)).toFixed(2);
      const percent = Math.min(100, Math.round((usage / limit) * 100));

      quotaText.innerHTML = `ใช้ไปแล้ว <b style="color:#fff;">${usedGB} GB</b> จาก ${totalGB} GB — <span style="color:${freeGB < 1 ? '#ef4444' : '#10b981'}; font-weight:bold;">คงเหลือ ${freeGB} GB (${100 - percent}%)</span>`;
      quotaBar.style.width = percent + '%';
      quotaBar.style.backgroundColor = freeGB < 1 ? '#ef4444' : (percent > 80 ? '#f59e0b' : '#00f0ff');
    } else {
      const usedGB = (usage / (1024 ** 3)).toFixed(2);
      quotaText.innerHTML = `บัญชีแบบไม่จำกัดพื้นที่ (ใช้ไปแล้ว <b style="color:#fff;">${usedGB} GB</b>)`;
      quotaBar.style.width = '15%';
    }
  } catch (e) {}
}

async function loadManageFolders() {
  const listEl = document.getElementById('manageEventsList');
  if (!accessToken) {
    return alert('⚠️ กรุณากดปุ่ม "🔗 เชื่อมต่อ Google Drive" ด้านบนขวาก่อนครับ');
  }
  const rootId = (typeof SITE_CONFIG !== 'undefined') ? SITE_CONFIG.googleDrive.rootEventsFolderId : '';
  if (!rootId) return;

  listEl.innerHTML = `<div style="font-size:13px; color:#94a3b8;">⏳ กำลังดึงรายการโฟลเดอร์งานจาก Google Drive...</div>`;
  try {
    const q = encodeURIComponent(`'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
    const res = await fetch(`${G_API}/drive/v3/files?q=${q}&orderBy=createdTime desc&fields=files(id,name,createdTime)&pageSize=50`, {
      headers: { 'Authorization': 'Bearer ' + accessToken }
    });
    const data = await res.json();
    const events = data.files || [];

    if (events.length === 0) {
      listEl.innerHTML = `<div style="font-size:13px; color:#94a3b8;">ไม่พบโฟลเดอร์งานอีเวนต์ในระบบ</div>`;
      return;
    }

    listEl.innerHTML = events.map(ev => {
      const dateStr = new Date(ev.createdTime).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
      return `
        <div style="background:#09090b; border:1px solid #27272a; border-radius:10px; padding:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div>
              <div style="font-weight:bold; font-size:14px; color:#00f0ff;">📁 ${ev.name}</div>
              <div style="font-size:11px; color:#71717a;">สร้างเมื่อ: ${dateStr}</div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn-out" style="font-size:11px; padding:5px 10px;" onclick="toggleManageSubFolders('${ev.id}')">📂 ดูอัลบั้มลูกค้าข้างใน</button>
              <button type="button" class="btn-out" style="font-size:11px; padding:5px 10px; border-color:#f59e0b; color:#f59e0b;" onclick="deleteDriveFolderReal('${ev.id}', '${ev.name}', false)">🗑️ ย้ายลงถังขยะ</button>
              <button type="button" class="btn btn-red" style="font-size:11px; padding:5px 10px;" onclick="deleteDriveFolderReal('${ev.id}', '${ev.name}', true)">🔥 ลบถาวร</button>
            </div>
          </div>
          <div id="subManage_${ev.id}" class="hidden" style="margin-top:10px; padding-top:10px; border-top:1px dashed #27272a; display:flex; flex-direction:column; gap:6px;"></div>
        </div>
      `;
    }).join('');
  } catch (e) {
    listEl.innerHTML = `<div style="color:#ef4444; font-size:13px;">เกิดข้อผิดพลาดในการโหลดโฟลเดอร์</div>`;
  }
}

async function toggleManageSubFolders(eventId) {
  const subEl = document.getElementById(`subManage_${eventId}`);
  if (!subEl) return;
  if (!subEl.classList.contains('hidden')) {
    subEl.classList.add('hidden');
    return;
  }
  subEl.classList.remove('hidden');
  subEl.innerHTML = `<div style="font-size:12px; color:#94a3b8;">⏳ กำลังโหลดอัลบั้มลูกค้า...</div>`;

  try {
    const q = encodeURIComponent(`'${eventId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
    const res = await fetch(`${G_API}/drive/v3/files?q=${q}&orderBy=name&fields=files(id,name)&pageSize=100`, {
      headers: { 'Authorization': 'Bearer ' + accessToken }
    });
    const data = await res.json();
    const subs = data.files || [];

    if (subs.length === 0) {
      subEl.innerHTML = `<div style="font-size:12px; color:#71717a;">ไม่มีอัลบั้มลูกค้าในงานนี้</div>`;
      return;
    }

    subEl.innerHTML = subs.map(s => `
      <div style="display:flex; justify-content:space-between; align-items:center; background:#121216; padding:6px 10px; border-radius:6px; border:1px solid #1f1f23;">
        <span style="font-size:12px; color:#e4e4e7;">👤 ${s.name}</span>
        <div style="display:flex; gap:6px;">
          <button type="button" onclick="deleteDriveFolderReal('${s.id}', '${s.name}', false)" style="background:none; border:1px solid #f59e0b; color:#f59e0b; border-radius:5px; padding:2px 8px; font-size:11px; cursor:pointer;">🗑️ ถังขยะ</button>
          <button type="button" onclick="deleteDriveFolderReal('${s.id}', '${s.name}', true)" style="background:#ef4444; border:none; color:#fff; border-radius:5px; padding:2px 8px; font-size:11px; cursor:pointer;">🔥 ลบถาวร</button>
        </div>
      </div>
    `).join('');
  } catch (e) {}
}

async function deleteDriveFolderReal(folderId, folderName, permanent) {
  if (!accessToken) return alert('กรุณาเชื่อมต่อ Google Drive ก่อนครับ');
  const warningMsg = permanent
    ? `⚠️ ยืนยัน "ลบถาวร" โฟลเดอร์ "${folderName}" และรูปภาพทั้งหมดข้างใน?\n(ข้อมูลจะหายทันที ไม่สามารถกู้คืนจากถังขยะได้!)`
    : `ต้องการย้ายโฟลเดอร์ "${folderName}" ไปไว้ในถังขยะ Google Drive ใช่หรือไม่?`;

  if (!confirm(warningMsg)) return;

  try {
    let res;
    if (permanent) {
      res = await fetch(`${G_API}/drive/v3/files/${folderId}`, {
        method: 'DELETE',
        headers: { 'Authorization': 'Bearer ' + accessToken }
      });
    } else {
      res = await fetch(`${G_API}/drive/v3/files/${folderId}`, {
        method: 'PATCH',
        headers: { 'Authorization': 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true })
      });
    }

    if (res.ok || res.status === 204) {
      alert(permanent ? `🔥 ลบถาวร "${folderName}" และคืนพื้นที่ Drive เรียบร้อย!` : `🗑️ ย้าย "${folderName}" ลงถังขยะเรียบร้อย!`);
      loadManageFolders();
      loadEventsIntoDrawer();
      checkDriveStorageQuota();
    } else {
      alert('❌ ลบไม่สำเร็จ (หากเพิ่งอัปเดตโค้ด กรุณากดเชื่อมต่อ Google Drive ใหม่อีกครั้งเพื่ออัปเดตสิทธิ์ลบไฟล์ครับ)');
    }
  } catch (e) {
    alert('เกิดข้อผิดพลาด: ' + e.message);
  }
}
