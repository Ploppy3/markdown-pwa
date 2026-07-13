/* ── Markdown PWA ──────────────────────────── */

const preview = document.getElementById('preview');

let mermaidTimeout = null;
let renderVersion = 0;
let currentFileName = null;
let currentMarkdown = null;
let currentFileHandle = null;
let objectUrls = [];      // blob: URLs for the current file — revoked when a new file loads

// ── Init mermaid ────────────────────────────
function initMermaid() {
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default', securityLevel: 'loose' });
}
initMermaid();

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  initMermaid();
  currentMarkdown ? render(currentMarkdown) : showLanding();
});

// ── Markdown rendering ──────────────────────
function render(md) {
  preview.innerHTML = marked.parse(md, { breaks: true, gfm: true });
  renderVersion++;
  clearTimeout(mermaidTimeout);
  mermaidTimeout = setTimeout(() => renderMermaid(renderVersion), 400);
}

async function renderMermaid(version) {
  const blocks = preview.querySelectorAll('pre code.language-mermaid');
  for (let i = 0; i < blocks.length; i++) {
    if (version !== renderVersion) return;
    const code = blocks[i];
    const content = code.textContent;
    try {
      const id = 'mermaid-' + Date.now() + '-' + i;
      const { svg } = await mermaid.render(id, content);
      if (version === renderVersion) {
        const cleanSvg = svg
            .replace(/\s*max-width\s*:\s*[^;"]+;?/gi, '')
            .replace(/\bwidth\s*=\s*["']100%["']/gi, '');
        code.parentElement.outerHTML =
          '<div class="mermaid-container">' + cleanSvg + '</div>';
        // Force SVG to render at its natural width so it overflows with scroll
        requestAnimationFrame(() => {
          const svgEl = preview.querySelector('#' + id);
          if (svgEl && svgEl.viewBox?.baseVal) {
            svgEl.style.width = svgEl.viewBox.baseVal.width + 'px';
          }
        });
      }
    } catch (e) {
      // leave code block as-is on render error
    }
  }
}

// ── File loading ─────────────────────────────
async function loadFile(file, fileHandle) {
  // Release the previous file's image blobs
  objectUrls.forEach(URL.revokeObjectURL);
  objectUrls = [];
  hideGrantBanner();

  const text = await file.text();
  currentMarkdown = text;
  currentFileHandle = fileHandle || null;
  render(text);
  currentFileName = file.name;
  document.title = file.name;

  // Resolve what we can from already-granted folders (no prompt), then surface
  // the grant bar if any local images are still unresolved.
  await resolveWithGrantedRoots();
  updateGrantBanner();
}

// ── Resolve local image references ─────────────
// Swap as many local images as possible using already-granted roots. No prompt.
async function resolveWithGrantedRoots() {
  if (!hasLocalImages(currentMarkdown)) return;
  const docDir = await findDocDir(currentFileHandle);
  if (!docDir) return;
  const swapped = await swapImages(currentMarkdown, docDir);
  if (swapped !== currentMarkdown) {
    currentMarkdown = swapped;
    render(swapped);
  }
}

function hasLocalImages(md) {
  return countLocalImages(md) > 0;
}

// Count image refs that are still local (not yet swapped to blob:/data:, not remote).
function countLocalImages(md) {
  return (md.match(/!\[[^\]]*\]\((?!https?:\/\/|data:|blob:)[^)]+\)/g) || []).length;
}

// Find the directory handle that holds the opened file, using an already-granted root.
async function findDocDir(fileHandle) {
  if (!fileHandle) return null;
  const roots = await idbGetRoots();
  for (const root of roots) {
    try {
      if ((await root.queryPermission({ mode: 'read' })) !== 'granted') continue;
      const rel = await root.resolve(fileHandle);
      if (!rel) continue; // file is not inside this root
      return await walkTo(root, rel);
    } catch { /* try next root */ }
  }
  return null;
}

// Walk from a directory handle down a relative path array (dropping the filename).
async function walkTo(root, relParts) {
  let dir = root;
  for (let i = 0; i < relParts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(relParts[i]);
  }
  return dir;
}

// Swap every local image reference for a blob: URL read from docDir.
async function swapImages(md, docDir) {
  const re = /!\[([^\]]*)\]\((?!https?:\/\/|data:|blob:)([^)]+)\)/g;
  const matches = [...md.matchAll(re)];
  if (matches.length === 0) return md;

  const cache = new Map();
  for (const m of matches) {
    const rawPath = m[2];
    if (!cache.has(rawPath)) cache.set(rawPath, await loadImageUrl(docDir, rawPath));
  }
  return md.replace(re, (full, alt, rawPath) => {
    const url = cache.get(rawPath);
    return url ? `![${alt}](${url})` : full;
  });
}

// Read an image from docDir and return a blob: URL, or null.
// Assumes images sit next to the .md (basename), but also tries a literal relative path.
async function loadImageUrl(docDir, rawPath) {
  const clean = cleanImgPath(rawPath);
  if (!clean) return null;

  const rel = clean.replace(/^\.?\//, '');
  const segs = rel.split('/').filter((s) => s && s !== '.');
  const attempts = [];
  if (segs.length && !segs.includes('..')) attempts.push(segs); // literal relative path
  const base = segs[segs.length - 1];
  if (base && (attempts.length === 0 || base !== rel)) attempts.push([base]); // sibling fallback

  for (const parts of attempts) {
    try {
      let dir = docDir;
      for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
      const fileHandle = await dir.getFileHandle(parts[parts.length - 1]);
      const file = await fileHandle.getFile();
      const url = URL.createObjectURL(file);
      objectUrls.push(url);
      return url;
    } catch { /* try next attempt */ }
  }
  return null;
}

function cleanImgPath(raw) {
  let p = raw.trim();
  p = p.replace(/\s+["'][^"']*["']\s*$/, ''); // strip optional markdown title
  p = p.replace(/^<(.*)>$/, '$1');            // strip <angle brackets>
  p = p.split('#')[0].split('?')[0];          // strip #fragment / ?query
  try { p = decodeURIComponent(p); } catch { /* leave as-is */ }
  return p.trim();
}

// ── Grant flow (requires a user gesture) ──────
async function grantAndResolve(md, fileHandle) {
  let docDir = null;

  // 1. Try an existing root that contains this file (re-request permission if it lapsed).
  if (fileHandle) {
    const roots = await idbGetRoots();
    for (const root of roots) {
      try {
        const rel = await root.resolve(fileHandle);
        if (!rel) continue;
        if (!(await ensurePermission(root))) continue;
        docDir = await walkTo(root, rel);
        break;
      } catch { /* try next root */ }
    }
  }

  // 2. Otherwise ask the user to pick the folder that contains the file/images.
  if (!docDir) {
    let picked;
    try {
      picked = await window.showDirectoryPicker({ startIn: fileHandle || 'documents', mode: 'read' });
    } catch {
      return null; // cancelled or unsupported
    }
    await idbAddRoot(picked);
    if (fileHandle) {
      try {
        const rel = await picked.resolve(fileHandle);
        if (rel) docDir = await walkTo(picked, rel);
      } catch { /* fall through */ }
    }
    if (!docDir) docDir = picked; // sibling assumption: images live in the picked folder
  }

  return await swapImages(md, docDir);
}

async function ensurePermission(handle) {
  if ((await handle.queryPermission({ mode: 'read' })) === 'granted') return true;
  return (await handle.requestPermission({ mode: 'read' })) === 'granted';
}

// ── Grant bar UI ──────────────────────────────
// Pinned to the bottom, content centered. Stays visible as long as any local
// image is still unresolved; disappears once all images are loaded.
let grantBanner = null;

function updateGrantBanner() {
  const remaining = countLocalImages(currentMarkdown);
  if (remaining > 0) showGrantBanner(remaining);
  else hideGrantBanner();
}

function showGrantBanner(remaining) {
  if (!grantBanner) {
    grantBanner = document.createElement('div');
    grantBanner.className = 'grant-banner';
    grantBanner.innerHTML =
      '<span class="msg"></span>' +
      '<button type="button" class="grant">Grant folder access</button>';
    grantBanner.querySelector('.grant').addEventListener('click', onGrantClick);
    document.body.appendChild(grantBanner);
  }
  const noun = remaining === 1 ? 'image' : 'images';
  const them = remaining === 1 ? 'it' : 'them';
  grantBanner.querySelector('.msg').textContent =
    `${remaining} local ${noun} not loaded — grant access to the folder to display ${them}.`;
}

function hideGrantBanner() {
  if (grantBanner) {
    grantBanner.remove();
    grantBanner = null;
  }
}

async function onGrantClick() {
  const swapped = await grantAndResolve(currentMarkdown, currentFileHandle);
  if (swapped && swapped !== currentMarkdown) {
    currentMarkdown = swapped;
    render(swapped);
  }
  updateGrantBanner(); // stays if images remain, disappears when all are loaded
}

// ── IndexedDB: persisted directory roots ──────
const DB_NAME = 'md-pwa';
const STORE = 'roots';

function idbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetRoots() {
  try {
    const db = await idbOpen();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function idbAddRoot(handle) {
  try {
    const existing = await idbGetRoots();
    for (const h of existing) {
      if (await h.isSameEntry(handle)) return; // already stored
    }
    const db = await idbOpen();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).add(handle);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch { /* non-fatal */ }
}

async function verifyPermission(fileHandle, withWrite) {
  const opts = { mode: withWrite ? 'readwrite' : 'read' };
  if ((await fileHandle.queryPermission(opts)) === 'granted') return true;
  return (await fileHandle.requestPermission(opts)) === 'granted';
}

// ── OS file launch (File Handling API) ──────
if ('launchQueue' in window) {
  launchQueue.setConsumer(async (launchParams) => {
    if (launchParams.files.length > 0) {
      const handle = launchParams.files[0];
      if (await verifyPermission(handle, false)) {
        const file = await handle.getFile();
        await loadFile(file, handle);
      }
    }
  });
}

// ── Drag-and-drop ───────────────────────────
preview.addEventListener('dragover', (e) => {
  e.preventDefault();
  preview.classList.add('drag-over');
});

preview.addEventListener('dragleave', () => {
  preview.classList.remove('drag-over');
});

preview.addEventListener('drop', async (e) => {
  e.preventDefault();
  preview.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file && (file.name.endsWith('.md') || file.name.endsWith('.markdown') || file.type === 'text/markdown')) {
    let fileHandle = null;
    try {
      const handle = await e.dataTransfer.items[0].getAsFileSystemHandle();
      if (handle?.kind === 'file') fileHandle = handle;
    } catch {}
    await loadFile(file, fileHandle);
  }
});

// ── Landing page ────────────────────────────
function showLanding() {
  preview.innerHTML = `
    <div class="landing">
      <h1>Markdown PWA</h1>
      <p>Drop a <code>.md</code> file anywhere, or click below to browse.</p>
      <button id="openFileBtn" class="open-file-btn">Open File</button>
    </div>`;
  document.getElementById('openFileBtn').addEventListener('click', () => {
    document.getElementById('filePicker').click();
  });
}

// ── File picker ─────────────────────────────
document.getElementById('filePicker').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (file) await loadFile(file);
});

// ── Load & render ───────────────────────────
showLanding();

// ── Service worker (production only) ────────
if ('serviceWorker' in navigator && !location.hostname.includes('localhost') && !location.hostname.includes('127.0.0.1')) {
  navigator.serviceWorker.register('sw.js');
}
