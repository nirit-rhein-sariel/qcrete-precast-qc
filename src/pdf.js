// Builds the A4 report pages as DOM (used for both preview and PDF export).
import { elementScore, reportScore, scoreLevel, findingWeight, catOf, stageOf, fmtDate } from './config.js';
import { photoUrl, loadPhotos, photoRefsOf } from './store.js';

export const PAGE_W = 794;
export const PAGE_H = 1123;
const PAD_X = 38;
const PAD_TOP = 30;
const FOOT_H = 58;
const RUN_HEAD_H = 64;
const PHOTOS_PER_ROW = 3;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ltr = (s) => `<bdi dir="ltr">${esc(s)}</bdi>`;

function el(html) {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild;
}

function orderedFindings(element, cfg) {
  const order = new Map(cfg.categories.map((c, i) => [c.id, i]));
  const stageOrder = new Map(cfg.stages.map((s, i) => [s.id, i]));
  return Object.values(element.findings || {})
    .filter((f) => f.status === 'good' || f.status === 'bad')
    .sort((a, b) => {
      const ca = catOf(a, cfg), cb = catOf(b, cfg);
      const sa = stageOrder.get(ca.stage) ?? 99, sb = stageOrder.get(cb.stage) ?? 99;
      if (sa !== sb) return sa - sb;
      return (order.get(a.catId) ?? 99) - (order.get(b.catId) ?? 99);
    });
}

function elementMeta(e) {
  const parts = [];
  if (e.mold) parts.push(['תבנית', ltr(e.mold)]);
  if (e.floor) parts.push(['קומה', esc(e.floor)]);
  if (e.facade) parts.push(['חזית', esc(e.facade)]);
  if (e.row) parts.push(['שורה', esc(e.row)]);
  return parts.map(([k, v]) => `<span><i>${k}</i> ${v}</span>`).join('');
}

// ---------- blocks ----------
function coverBlock(r, cfg, logos) {
  const meta = [
    ['לכבוד', esc(r.client)],
    ['פרויקט', esc(r.project)],
    ['כתובת', esc(r.address)],
    ['מספר בניין', esc(r.building)],
    ['קו ייצור', esc(r.line)],
    ['תאריך', ltr(fmtDate(r.date))],
    ['מבצע הבקרה', esc(r.inspector)],
    ['מספר דוח', ltr(r.number || '')],
  ];
  return el(`
  <div class="rp-cover">
    <div class="rp-logos">
      <img src="${logos.ramet}" class="rp-logo-ramet" />
      <div class="rp-cover-title">
        <div class="rp-kicker">דוח בקרת איכות</div>
        <div class="rp-h1">בקרת ייצור אלמנטים טרומיים</div>
      </div>
      <img src="${logos.qcrete}" class="rp-logo-qcrete" />
    </div>
    <div class="rp-stripe"><span></span><span></span><span></span></div>
    <div class="rp-meta">
      ${meta.map(([k, v]) => `<div><i>${k}</i><b>${v || '—'}</b></div>`).join('')}
    </div>
  </div>`);
}

function summaryBlocks(r, cfg) {
  const els = r.elements || [];
  const avg = reportScore(r, cfg);
  const lvl = scoreLevel(avg);
  let good = 0, bad = 0;
  const stagePen = new Map(cfg.stages.map((s) => [s.id, 0]));
  const stageCnt = new Map(cfg.stages.map((s) => [s.id, 0]));
  for (const e of els) {
    for (const f of Object.values(e.findings || {})) {
      if (f.status === 'good') good++;
      if (f.status === 'bad') {
        bad++;
        const st = catOf(f, cfg).stage;
        stagePen.set(st, (stagePen.get(st) || 0) + findingWeight(f, cfg));
        stageCnt.set(st, (stageCnt.get(st) || 0) + 1);
      }
    }
  }
  const maxPen = Math.max(1, ...stagePen.values());
  const blocks = [];
  blocks.push(el(`
  <div class="rp-sec">
    <div class="rp-sec-title">סיכום הבקרה</div>
    <div class="rp-kpis">
      <div class="rp-kpi"><b>${els.length}</b><i>אלמנטים נבדקו</i></div>
      <div class="rp-kpi rp-kpi-score" style="border-color:${lvl.color}"><b style="color:${lvl.color}">${avg ?? '—'}</b><i>ציון ממוצע · ${lvl.label}</i></div>
      <div class="rp-kpi"><b style="color:#15803D">${good}</b><i>ממצאים תקינים</i></div>
      <div class="rp-kpi"><b style="color:#D8422F">${bad}</b><i>ממצאים טעוני שיפור</i></div>
    </div>
    ${r.summary ? `<div class="rp-summary-note">${esc(r.summary)}</div>` : ''}
  </div>`));

  blocks.push(el(`
  <div class="rp-sec">
    <div class="rp-sec-sub">נקודות ליקוי לפי שלב ייצור</div>
    <div class="rp-bars">
      ${cfg.stages.map((s) => {
        const p = stagePen.get(s.id) || 0;
        return `<div class="rp-bar-row"><span class="rp-bar-label">${esc(s.name)}</span>
          <span class="rp-bar-track"><span class="rp-bar" style="width:${(p / maxPen) * 100}%;background:${p ? '#D8422F' : 'transparent'}"></span></span>
          <span class="rp-bar-val">${p ? `${p} נק' · ${stageCnt.get(s.id)} ממצאים` : 'ללא ליקויים'}</span></div>`;
      }).join('')}
    </div>
  </div>`));

  const CH = 14;
  for (let i = 0; i < els.length; i += CH) {
    const chunk = els.slice(i, i + CH);
    blocks.push(el(`
    <div class="rp-sec">
      ${i === 0 ? '<div class="rp-sec-sub">ריכוז אלמנטים</div>' : ''}
      <table class="rp-table">
        <thead><tr><th>#</th><th>אלמנט</th><th>תבנית</th><th>קומה</th><th>חזית</th><th>שורה</th><th>לשיפור</th><th>ציון</th></tr></thead>
        <tbody>
        ${chunk.map((e, j) => {
          const s = elementScore(e, cfg), l = scoreLevel(s);
          const nb = Object.values(e.findings || {}).filter((f) => f.status === 'bad').length;
          return `<tr><td>${i + j + 1}</td><td>${ltr(e.code || '—')}</td><td>${ltr(e.mold || '')}</td><td>${esc(e.floor || '')}</td><td>${esc(e.facade || '')}</td><td>${esc(e.row || '')}</td><td>${nb}</td>
            <td><span class="rp-score" style="background:${l.color}">${s}</span></td></tr>`;
        }).join('')}
        </tbody>
      </table>
    </div>`));
  }
  return blocks;
}

function elementHeaderHTML(e, idx, cfg) {
  const s = elementScore(e, cfg), l = scoreLevel(s);
  const st = e.stage ? stageOf(e.stage, cfg).name : '';
  return `
  <div class="rp-el-head">
    <div class="rp-el-num">${idx + 1}</div>
    <div class="rp-el-id">
      <div class="rp-el-code">אלמנט ${ltr(e.code || '—')}</div>
      <div class="rp-el-meta">${elementMeta(e)}${st ? `<span><i>שלב בבדיקה</i> ${esc(st)}</span>` : ''}</div>
    </div>
    <div class="rp-el-score" style="background:${l.color}"><b>${s}</b><i>${l.label}</i></div>
  </div>`;
}

function findingHTML(f, cfg, photos, cont) {
  const c = catOf(f, cfg);
  const st = stageOf(c.stage, cfg);
  const isBad = f.status === 'bad';
  return `
  <div class="rp-find ${isBad ? 'rp-bad' : 'rp-good'}">
    ${cont ? `<div class="rp-find-cont">${esc(c.name)} – המשך תמונות</div>` : `
    <div class="rp-find-head">
      <span class="rp-pill">${isBad ? 'טעון שיפור' : 'תקין'}</span>
      <b>${esc(c.name)}</b>
      <span class="rp-stage-chip">${esc(st.name)}</span>
      ${isBad ? `<span class="rp-pen">−${findingWeight(f, cfg)} נק'</span>` : ''}
    </div>
    ${f.note ? `<div class="rp-note">${esc(f.note)}</div>` : ''}`}
    ${photos.length ? `<div class="rp-photos">${photos.map((p) => `<div class="rp-ph" style="background-image:url('${photoUrl(p)}')"></div>`).join('')}</div>` : ''}
  </div>`;
}

function elementBlocks(e, idx, cfg) {
  const blocks = [];
  const finds = orderedFindings(e, cfg);
  const head = elementHeaderHTML(e, idx, cfg);
  if (!finds.length) {
    blocks.push(el(`<div class="rp-el">${head}<div class="rp-empty">לא נרשמו ממצאים לאלמנט זה.</div>${e.note ? `<div class="rp-el-note"><i>הערה כללית:</i> ${esc(e.note)}</div>` : ''}</div>`));
    return blocks;
  }
  finds.forEach((f, i) => {
    const ph = f.photos || [];
    const first = ph.slice(0, PHOTOS_PER_ROW);
    const inner = findingHTML(f, cfg, first, false);
    blocks.push(el(`<div class="rp-el">${i === 0 ? head : ''}${inner}</div>`));
    for (let k = PHOTOS_PER_ROW; k < ph.length; k += PHOTOS_PER_ROW * 2) {
      blocks.push(el(`<div class="rp-el">${findingHTML(f, cfg, ph.slice(k, k + PHOTOS_PER_ROW * 2), true)}</div>`));
    }
  });
  if (e.note) blocks.push(el(`<div class="rp-el"><div class="rp-el-note"><i>הערה כללית לאלמנט:</i> ${esc(e.note)}</div></div>`));
  return blocks;
}

function runningHeader(r, logos) {
  return `
  <div class="rp-run">
    <img src="${logos.ramet}" class="rp-run-ramet" />
    <div class="rp-run-txt">דוח בקרת איכות · ${esc(r.project || '')} · ${ltr(fmtDate(r.date))}</div>
    <img src="${logos.qcrete}" class="rp-run-qcrete" />
  </div>`;
}

function footer(cfg, n, total, r) {
  return `
  <div class="rp-foot">
    <div class="rp-stripe rp-stripe-thin"><span></span><span></span><span></span></div>
    <div class="rp-foot-row"><span>${esc(cfg.footer || '')}${r.number ? ` · דוח ${ltr(r.number)}` : ''}</span><span>עמוד ${n} מתוך ${total}</span></div>
  </div>`;
}

// ---------- layout ----------
export async function buildPages(report, cfg, logos) {
  await loadPhotos(photoRefsOf(report));
  const host = document.createElement('div');
  host.className = 'rp-host';
  host.style.cssText = `position:fixed;left:-30000px;top:0;width:${PAGE_W}px;`;
  document.body.appendChild(host);

  const blocks = [coverBlock(report, cfg, logos), ...summaryBlocks(report, cfg)];
  const elStart = blocks.length;
  (report.elements || []).forEach((e, i) => {
    const bs = elementBlocks(e, i, cfg);
    bs[0].dataset.newSection = i === 0 ? 'details' : '';
    blocks.push(...bs);
  });

  // measure
  const measure = document.createElement('div');
  measure.className = 'rp-page rp-measure';
  measure.style.height = 'auto';
  host.appendChild(measure);
  const inner = document.createElement('div');
  inner.className = 'rp-body';
  measure.appendChild(inner);
  await document.fonts?.ready;
  const heights = blocks.map((b) => {
    inner.appendChild(b);
    const cs = getComputedStyle(b);
    return b.getBoundingClientRect().height + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
  });
  host.removeChild(measure);

  // pack
  const pages = [];
  let cur = null, used = 0, avail = 0;
  const newPage = (first) => {
    avail = PAGE_H - PAD_TOP - FOOT_H - 16 - (first ? 0 : RUN_HEAD_H);
    cur = { blocks: [], first };
    pages.push(cur);
    used = 0;
  };
  newPage(true);
  blocks.forEach((b, i) => {
    const h = heights[i];
    const forceBreak = i === elStart && used > avail * 0.55; // start details on a fresh page if little room left
    if ((used + h > avail && cur.blocks.length) || forceBreak) newPage(false);
    if (i === elStart) b.insertAdjacentHTML('afterbegin', '<div class="rp-sec-title rp-details-title">פירוט ממצאים לפי אלמנט</div>');
    cur.blocks.push(b);
    used += h + (i === elStart ? 40 : 0);
  });

  const total = pages.length;
  const pageEls = pages.map((p, i) => {
    const pg = document.createElement('div');
    pg.className = 'rp-page';
    pg.innerHTML = `${p.first ? '' : runningHeader(report, logos)}<div class="rp-body"></div>${footer(cfg, i + 1, total, report)}`;
    const body = pg.querySelector('.rp-body');
    p.blocks.forEach((b) => body.appendChild(b));
    return pg;
  });
  document.body.removeChild(host);
  return pageEls;
}

function preloadImages(urls) {
  return Promise.all(urls.map((u) => new Promise((res) => {
    const im = new Image();
    im.onload = im.onerror = () => res();
    im.src = u;
  })));
}

export async function renderPdf(pages, onProgress) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const host = document.createElement('div');
  host.className = 'rp-host';
  host.style.cssText = `position:fixed;left:-30000px;top:0;width:${PAGE_W}px;`;
  document.body.appendChild(host);
  const clones = pages.map((p) => p.cloneNode(true));
  clones.forEach((c) => host.appendChild(c));
  const urls = new Set();
  host.querySelectorAll('img').forEach((i) => urls.add(i.src));
  host.querySelectorAll('.rp-ph').forEach((d) => {
    const m = /url\(["']?(.*?)["']?\)/.exec(d.style.backgroundImage);
    if (m) urls.add(m[1]);
  });
  await preloadImages([...urls]);
  await document.fonts?.ready;

  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  try {
    for (let i = 0; i < clones.length; i++) {
      onProgress && onProgress(i + 1, clones.length);
      const canvas = await html2canvas(clones[i], {
        scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false,
        width: PAGE_W, height: PAGE_H, windowWidth: PAGE_W,
      });
      const img = canvas.toDataURL('image/jpeg', 0.86);
      if (i) pdf.addPage();
      pdf.addImage(img, 'JPEG', 0, 0, 595.28, 841.89, undefined, 'FAST');
    }
  } finally {
    document.body.removeChild(host);
  }
  return pdf.output('blob');
}
