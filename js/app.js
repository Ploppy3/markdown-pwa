/* ── Markdown PWA ──────────────────────────── */

const preview = document.getElementById('preview');

let mermaidTimeout = null;
let renderVersion = 0;
let currentFileName = null;
let currentMarkdown = null;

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
async function loadFile(file) {
  const text = await file.text();
  currentMarkdown = text;
  render(text);
  currentFileName = file.name;
  document.title = file.name;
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
        await loadFile(file);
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
    await loadFile(file);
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
