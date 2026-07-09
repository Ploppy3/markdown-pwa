/* ── Markdown PWA (preview-only) ────────────── */

const preview = document.getElementById('preview');
const statusEl = document.getElementById('status');
const STORAGE_KEY = 'markdown-pwa-content';

let mermaidTimeout = null;
let renderVersion = 0;

// ── Init mermaid ────────────────────────────
function initMermaid() {
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default', securityLevel: 'loose' });
}
initMermaid();

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  initMermaid();
  render(localStorage.getItem(STORAGE_KEY) || defaultContent);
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
        code.parentElement.outerHTML =
          '<div class="mermaid-container">' + svg + '</div>';
      }
    } catch (e) {
      // leave code block as-is on render error
    }
  }
}

// ── Default content ─────────────────────────
const defaultContent = `# Welcome to Markdown PWA 🚀

A **fast**, offline-first Markdown editor that works as a PWA.

## Features

- Live preview as you type
- Auto-saves to localStorage
- Installable on any device
- Works offline
- Dark/Light theme

## Syntax Guide

### Text
**Bold**, *italic*, ~~strikethrough~~, \`inline code\`

### Lists
- Item one
- Item two
  - Nested item

1. Ordered item
2. Another one

### Links & Images
[OpenAI](https://openai.com)

![Placeholder](https://placehold.co/600x200/1a1a2e/e94560?text=Markdown+PWA)

### Code Blocks
\`\`\`javascript
console.log("Hello, world!");
\`\`\`

### Tables
| Feature   | Status |
|-----------|--------|
| PWA       | ✅     |
| Offline   | ✅     |
| Mermaid   | ✅     |

### Blockquotes
> Markdown is awesome!

### Mermaid Diagrams
\`\`\`mermaid
graph TD
    A[Markdown] --> B[marked.js]
    B --> C[HTML]
    A --> D[Mermaid]
    D --> E[SVG Diagram]
    C --> F[Preview Pane]
    E --> F
\`\`\`

### Sequence Diagram
\`\`\`mermaid
sequenceDiagram
    User->>+Editor: types markdown
    Editor->>+marked.js: parse text
    marked.js-->>-Editor: HTML
    Editor->>+Mermaid: render diagrams
    Mermaid-->>-Editor: SVGs
    Editor->>Preview: update view
\`\`\`

---
Start editing to see the magic happen ✨
`;

// ── Load & render ───────────────────────────
const content = localStorage.getItem(STORAGE_KEY) || defaultContent;
render(content);

// ── Service worker (production only) ────────
if ('serviceWorker' in navigator && !location.hostname.includes('localhost') && !location.hostname.includes('127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').then(() => {
    statusEl.textContent = 'Ready (offline-capable)';
  }).catch(() => {
    statusEl.textContent = 'Ready';
  });
}
