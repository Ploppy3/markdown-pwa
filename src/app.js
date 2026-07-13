/* ── Markdown Viewer (Tauri) ─────────────────── */

const { invoke, convertFileSrc } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const { getCurrentWebview } = window.__TAURI__.webview;
const tauriPath = window.__TAURI__.path;

const preview = document.getElementById('preview');

let mermaidTimeout = null;
let renderVersion = 0;
let currentMarkdown = null;
let currentFilePath = null;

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

// ── File loading (native path) ───────────────
async function loadFromPath(filePath) {
  try {
    const text = await invoke('read_text_file', { path: filePath });
    currentFilePath = filePath;
    const dir = await tauriPath.dirname(filePath);
    const resolved = await resolveLocalImages(text, dir);
    currentMarkdown = resolved;
    render(resolved);
    document.title = await tauriPath.basename(filePath);
  } catch (e) {
    preview.innerHTML =
      '<div class="landing"><h1>Could not open file</h1><p>' + escapeHtml(String(e)) + '</p></div>';
  }
}

// ── Resolve local image references to asset: URLs ──
// Sibling/relative images are read straight off disk via the asset protocol.
async function resolveLocalImages(md, dir) {
  const re = /!\[([^\]]*)\]\((?!https?:\/\/|data:|asset:|blob:)([^)]+)\)/g;
  const matches = [...md.matchAll(re)];
  if (matches.length === 0) return md;

  const cache = new Map();
  for (const m of matches) {
    const raw = m[2];
    if (cache.has(raw)) continue;
    try {
      const abs = await tauriPath.join(dir, cleanImgPath(raw));
      cache.set(raw, convertFileSrc(abs));
    } catch {
      cache.set(raw, null);
    }
  }
  return md.replace(re, (full, alt, raw) => {
    const url = cache.get(raw);
    return url ? `![${alt}](${url})` : full;
  });
}

function cleanImgPath(raw) {
  let p = raw.trim();
  p = p.replace(/\s+["'][^"']*["']\s*$/, ''); // strip optional markdown title
  p = p.replace(/^<(.*)>$/, '$1');            // strip <angle brackets>
  p = p.split('#')[0].split('?')[0];          // strip #fragment / ?query
  try { p = decodeURIComponent(p); } catch { /* leave as-is */ }
  return p.trim();
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ── Landing page ────────────────────────────
function showLanding() {
  preview.innerHTML = `
    <div class="landing">
      <h1>Markdown Viewer</h1>
      <p>Drop a <code>.md</code> file anywhere, or click below to browse.</p>
      <button id="openFileBtn" class="open-file-btn">Open File</button>
    </div>`;
  document.getElementById('openFileBtn').addEventListener('click', async () => {
    const picked = await invoke('pick_file');
    if (picked) loadFromPath(picked);
  });
}

// ── Drag-and-drop (Tauri native file drop) ───
getCurrentWebview().onDragDropEvent((event) => {
  const p = event.payload;
  if (p.type === 'enter' || p.type === 'over') {
    preview.classList.add('drag-over');
  } else if (p.type === 'leave') {
    preview.classList.remove('drag-over');
  } else if (p.type === 'drop') {
    preview.classList.remove('drag-over');
    const file = (p.paths || []).find((x) => /\.(md|markdown)$/i.test(x));
    if (file) loadFromPath(file);
  }
});

// ── New file opened while already running (single-instance) ──
listen('open-file', (event) => {
  if (event.payload) loadFromPath(event.payload);
});

// ── Startup: load the file the OS launched us with, if any ──
(async () => {
  try {
    const opened = await invoke('get_opened_file');
    if (opened) {
      await loadFromPath(opened);
      return;
    }
  } catch { /* fall through to landing */ }
  showLanding();
})();
