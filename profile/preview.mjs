import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const PORT = Number(process.env.PORT || 4321);

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildReadmeStackHtml(config, mode) {
  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);
  const img = (name, alt, width) =>
    `<img alt="${esc(alt)}" src="/profile/cards/${name}-${mode}.svg" style="width:${width};height:auto;display:inline-block;vertical-align:top;">`;

  return `
    <div class="gh-readme gh-${mode}">
      <div class="gh-header">
        <span class="gh-repo-name">${esc(config.username)} / <strong>README.md</strong></span>
        <span class="gh-mode-pill">${mode.toUpperCase()} MODE · 896px GitHub README width</span>
      </div>
      <div class="gh-body">
        <div class="row">${img('header', `${config.headerName} header`, '100%')}</div>
        <div class="row">${img('anime-banner', 'Kaiser Impact Anime Banner', '100%')}</div>
        <div class="row">${img('anime-universe', 'Anime Universe Hall of Fame', '100%')}</div>
        <div class="row">${img('about', 'About git log', '100%')}</div>
        <div class="row">${img('focus', 'Focus and domains', '100%')}</div>
        <div class="row">${img('stack', 'Tech stack', '100%')}</div>
        <div class="row pair">
          ${img('stats', 'GitHub stats', '49%')}
          ${img('languages', 'Top languages', '49%')}
        </div>
        <div class="row">${img('streak', 'Contribution streak', '100%')}</div>
        <div class="row pair">
          ${img('rhythm', 'Weekly rhythm', '49%')}
          ${img('momentum', 'Monthly momentum', '49%')}
        </div>
        <div class="row">${img('anime-quests', 'Anime Quest Log', '100%')}</div>
        <div class="row">${img('projects-header', 'Selected projects', '100%')}</div>
        <div class="row pair">
          ${projects
            .slice(0, 2)
            .map(
              (p, i) =>
                `<a href="${esc(p.url)}" target="_blank" rel="noreferrer" class="card-link w49">${img(`project-${i}`, p.name, '100%')}</a>`
            )
            .join('')}
        </div>
        <div class="row pair">
          ${projects
            .slice(2, 4)
            .map(
              (p, i) =>
                `<a href="${esc(p.url)}" target="_blank" rel="noreferrer" class="card-link w49">${img(`project-${i + 2}`, p.name, '100%')}</a>`
            )
            .join('')}
        </div>
        <div class="row">${img('anime-scene', 'Pixel Anime Skyline Scene', '100%')}</div>
        <div class="row">${img('quote', 'Manifesto quote', '100%')}</div>
        <div class="row links-row">
          ${links
            .map(
              (l, i) =>
                `<a href="${esc(l.url)}" target="_blank" rel="noreferrer" class="card-link w23">${img(`link-${i}`, l.label, '100%')}</a>`
            )
            .join('')}
        </div>
        <div class="row">${img('footer', 'git push origin main', '100%')}</div>
      </div>
    </div>
  `;
}

async function renderPreviewPage() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(config.username)} — GitHub Profile README Preview</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      background: #16181d;
      color: #e6edf3;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 24px;
      background: rgba(13, 17, 23, 0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid #30363d;
    }
    .toolbar h1 {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
      letter-spacing: 0.02em;
    }
    .controls {
      display: flex;
      gap: 8px;
    }
    .controls button {
      border: 1px solid #30363d;
      background: #21262d;
      color: #c9d1d9;
      padding: 6px 14px;
      border-radius: 6px;
      font-size: 13px;
      cursor: pointer;
    }
    .controls button.active {
      background: #1278dc;
      border-color: #2ba8f7;
      color: #ffffff;
      font-weight: 600;
    }
    .stage {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 40px;
      padding: 32px 20px 64px;
    }
    .stage[data-view="light"] .panel-dark { display: none; }
    .stage[data-view="dark"] .panel-light { display: none; }
    .panel {
      width: 100%;
      max-width: 960px;
      border-radius: 14px;
      padding: 28px;
    }
    .panel-light {
      background: #ffffff;
      border: 1px solid #d0d7de;
      color: #1f2328;
    }
    .panel-dark {
      background: #0d1117;
      border: 1px solid #30363d;
      color: #e6edf3;
    }
    .gh-readme {
      width: 100%;
      max-width: 896px;
      margin: 0 auto;
    }
    .gh-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      margin-bottom: 16px;
      border-radius: 8px;
      font-size: 12.5px;
    }
    .gh-light .gh-header {
      background: #f6f8fa;
      border: 1px solid #d0d7de;
      color: #57606a;
    }
    .gh-dark .gh-header {
      background: #161b22;
      border: 1px solid #30363d;
      color: #8b949e;
    }
    .gh-mode-pill {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
    }
    .gh-body {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .row {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .row.pair { gap: 2%; }
    .row.links-row { gap: 2.66%; }
    .card-link {
      display: inline-block;
      text-decoration: none;
      line-height: 0;
    }
    .w49 { width: 49%; }
    .w23 { width: 23%; }
  </style>
</head>
<body>
  <div class="toolbar">
    <h1>GitHub Profile README Preview &mdash; @${esc(config.username)}</h1>
    <div class="controls">
      <button type="button" class="active" data-mode="both">Light + Dark</button>
      <button type="button" data-mode="light">Light Only</button>
      <button type="button" data-mode="dark">Dark Only</button>
    </div>
  </div>
  <main class="stage" id="stage" data-view="both">
    <section class="panel panel-light">
      ${buildReadmeStackHtml(config, 'light')}
    </section>
    <section class="panel panel-dark">
      ${buildReadmeStackHtml(config, 'dark')}
    </section>
  </main>
  <script>
    const stage = document.getElementById('stage');
    document.querySelectorAll('.controls button').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.controls button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        stage.dataset.view = btn.dataset.mode;
      });
    });
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = new URL(req.url || '/', `http://localhost:${PORT}`).pathname;
    if (urlPath === '/' || urlPath === '/index.html') {
      const html = await renderPreviewPage();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }

    if (urlPath.startsWith('/profile/cards/') && urlPath.endsWith('.svg')) {
      const safeName = path.basename(urlPath);
      const filePath = path.join(__dirname, 'cards', safeName);
      const svg = await fs.readFile(filePath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(svg);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(err.message || 'Server error');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://localhost:${PORT}`);
});
