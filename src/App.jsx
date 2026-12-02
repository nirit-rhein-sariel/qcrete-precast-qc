import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import {
  withDefaults, elementScore, reportScore, scoreLevel, findingWeight, catOf, stageOf,
  uid, todayISO, fmtDate,
} from './config.js';
import { initCloud, photoUrl, loadPhotos, onPhotosLoaded, photoRefsOf } from './store.js';
import { buildPages, renderPdf, PAGE_W, PAGE_H } from './pdf.js';

const LOGOS = { ramet: 'ramet.png', qcrete: 'qcrete.png' };
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// ============ small UI helpers ============
function Icon({ name, size = 20 }) {
  const p = {
    plus: 'M12 5v14M5 12h14',
    back: 'M9 6l6 6-6 6',
    camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8z',
    image: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4M15 9.5a1.5 1.5 0 11-.01 0',
    mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    file: 'M6 3h8l4 4v14H6zM14 3v4h4',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
    check: 'M5 12l5 5L20 7',
    x: 'M6 6l12 12M18 6L6 18',
    download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
    edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
    share: 'M4 12v7h16v-7M12 3v12M7 8l5-5 5 5',
  }[name];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={p} />
    </svg>
  );
}

function Photo({ pref, ...rest }) {
  const url = photoUrl(pref);
  useEffect(() => { if (!url) loadPhotos([pref]); }, [pref, url]);
  return url ? <img src={url} alt="" {...rest} /> : <span className="ph-wait"><span className="spinner small" /></span>;
}

function ScoreBadge({ score, big }) {
  const l = scoreLevel(score);
  return <span className={'score-badge' + (big ? ' big' : '')} style={{ background: l.color }} title={l.label}>{score ?? '—'}</span>;
}

function Field({ label, children, wide }) {
  return <label className={'field' + (wide ? ' wide' : '')}><span>{label}</span>{children}</label>;
}

function Dialog({ title, text, okLabel = 'אישור', danger, onOk, onCancel }) {
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="dialog" onClick={(e) => e.stopPropagation()} role="dialog">
        <h3>{title}</h3>
        {text && <p>{text}</p>}
        <div className="row-end">
          <button className="btn ghost" onClick={onCancel}>ביטול</button>
          <button className={'btn ' + (danger ? 'danger' : 'primary')} onClick={onOk}>{okLabel}</button>
        </div>
      </div>
    </div>
  );
}

function Stripe() { return <div className="stripe"><span /><span /><span /></div>; }

// ============ App ============
function App() {
  const [store, setStore] = useState(null);
  const [remote, setRemote] = useState([]);
  const [local, setLocal] = useState({});
  const [cfgRaw, setCfgRaw] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [stale, setStale] = useState(false);
  const [toast, setToast] = useState(null);
  const [route, setRoute] = useState({ view: 'list' });
  const timers = useRef({});
  const localRef = useRef(local);
  localRef.current = local;

  const showToast = useCallback((msg, kind = 'info') => {
    setToast({ msg, kind, t: Date.now() });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  const cloud = useMemo(() => { try { return initCloud(); } catch (e) { console.error(e); return null; } }, []);
  const [authState, setAuthState] = useState('loading');
  useEffect(() => {
    if (!cloud) { setAuthState('nocfg'); return; }
    return cloud.onAuth((u) => {
      if (u) { setStore(cloud.store()); setAuthState('in'); }
      else { setStore(null); setRemote([]); setLocal({}); setLoaded(false); setAuthState('out'); }
    });
  }, [cloud]);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => {
    if (!store) return;
    store.setErrorHandler((e) => {
      const m = e?.code === 'quota_exceeded' ? 'נגמר מקום האחסון – לא ניתן לשמור' :
        e?.code === 'invalid_argument' ? 'אין הרשאת כתיבה – פני לבעלת האפליקציה' : 'שמירה נכשלה, נסו שוב';
      showToast(m, 'error');
    });
    const timer = setTimeout(() => setStale(true), 10000);
    const u1 = store.subscribeReports((list, meta) => {
      if (!meta?.fromCache) { clearTimeout(timer); setStale(false); }
      setLoaded(true);
      setRemote(list);
      // drop local overrides once the store has caught up
      const cur = localRef.current;
      const ids = Object.keys(cur);
      if (ids.length) {
        const byId = new Map(list.map((r) => [r.id, r]));
        const next = { ...cur };
        let changed = false;
        for (const id of ids) {
          const lr = cur[id], rr = byId.get(id);
          if (store.isBusy(id) || timers.current[id]) continue;
          if ((lr === null && !rr) || (lr && rr && rr.updatedAt === lr.updatedAt)) { delete next[id]; changed = true; }
        }
        if (changed) setLocal(next);
      }
    }, () => { clearTimeout(timer); setLoaded(true); showToast('לא ניתן לטעון נתונים', 'error'); });
    const u2 = store.subscribeConfig((c) => setCfgRaw(c));
    return () => { u1 && u1(); u2 && u2(); clearTimeout(timer); };
  }, [store, showToast]);

  const cfg = useMemo(() => withDefaults(cfgRaw), [cfgRaw]);

  const reports = useMemo(() => {
    const m = new Map(remote.map((r) => [r.id, r]));
    for (const [id, r] of Object.entries(local)) { if (r === null) m.delete(id); else m.set(id, r); }
    return [...m.values()].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  }, [remote, local]);

  const [, setPhotoTick] = useState(0);
  useEffect(() => onPhotosLoaded(() => setPhotoTick((n) => n + 1)), []);

  const getReport = (id) => reports.find((r) => r.id === id);

  const updateReport = useCallback((id, fn) => {
    setLocal((cur) => {
      const base = cur[id] || remote.find((r) => r.id === id);
      if (!base) return cur;
      const next = { ...fn(JSON.parse(JSON.stringify(base))), updatedAt: Date.now() };
      clearTimeout(timers.current[id]);
      timers.current[id] = setTimeout(() => { delete timers.current[id]; store.saveReport(next); }, 600);
      return { ...cur, [id]: next };
    });
  }, [remote, store]);

  const createReport = () => {
    const last = lsGet('ramet-qc-last', {});
    const d = new Date();
    const num = `QC-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${Math.floor(100 + Math.random() * 900)}`;
    const r = {
      id: uid('r'), number: num, date: todayISO(), createdAt: Date.now(), updatedAt: Date.now(),
      client: last.client || cfg.defaults.client, project: last.project || cfg.defaults.project,
      address: last.address || cfg.defaults.address, building: '', line: last.line || cfg.lines[0] || '',
      inspector: last.inspector || cfg.defaults.inspector, summary: '', status: 'draft', elements: [],
    };
    setLocal((cur) => ({ ...cur, [r.id]: r }));
    store.saveReport(r);
    setRoute({ view: 'report', reportId: r.id, isNew: true });
  };

  const deleteReport = async (id) => {
    setLocal((cur) => ({ ...cur, [id]: null }));
    clearTimeout(timers.current[id]); delete timers.current[id];
    try { await store.deleteReport(id); showToast('הדוח נמחק'); }
    catch { showToast('מחיקה נכשלה', 'error'); }
    setRoute({ view: 'list' });
  };

  if (authState === 'nocfg') return <SetupScreen />;
  if (authState === 'out') return <ConnectScreen cloud={cloud} />;
  if (!store) return <Splash />;

  const tab = ['list', 'report', 'element', 'preview'].includes(route.view) ? 'list' : route.view;
  const readOnly = false;
  const ctx = { store, cfg, reports, getReport, updateReport, setRoute, showToast, readOnly, cloud };

  return (
    <div className="app">
      <header className="topbar">
        <img src={LOGOS.ramet} alt="רמט טרום" className="tb-ramet" />
        <div className="tb-title"><b>בקרת איכות</b><span>ייצור אלמנטים</span></div>
        <img src={LOGOS.qcrete} alt="Qcrete" className="tb-qcrete" />
      </header>
      <Stripe />
      {!online && <div className="banner">אין חיבור לרשת – אפשר להמשיך לעבוד, הכול יסונכרן לענן כשהחיבור יחזור.</div>}
      {online && stale && <div className="banner">טוען נתונים מהענן…</div>}
      {readOnly && <div className="banner">יש לך הרשאת צפייה בלבד. לתיעוד ליקויים יש לבקש הרשאת עריכה.</div>}

      <main className="main">
        {route.view === 'list' && <ReportsList {...ctx} loaded={loaded} onNew={createReport} />}
        {route.view === 'report' && getReport(route.reportId) && (
          <ReportEditor {...ctx} report={getReport(route.reportId)} isNew={route.isNew} onDelete={() => deleteReport(route.reportId)} />
        )}
        {route.view === 'element' && getReport(route.reportId) && (
          <ElementEditor {...ctx} report={getReport(route.reportId)} elementId={route.elementId} focusCat={route.focusCat} />
        )}
        {route.view === 'preview' && getReport(route.reportId) && <Preview {...ctx} report={getReport(route.reportId)} />}
        {route.view === 'dash' && <Dashboard {...ctx} />}
        {route.view === 'settings' && <Settings {...ctx} />}
        {['report', 'element', 'preview'].includes(route.view) && !getReport(route.reportId) && (
          <div className="empty"><p>הדוח לא נמצא.</p><button className="btn" onClick={() => setRoute({ view: 'list' })}>חזרה לרשימה</button></div>
        )}
      </main>

      <nav className="bottomnav">
        <button className={tab === 'list' ? 'on' : ''} onClick={() => setRoute({ view: 'list' })}><Icon name="list" /><span>דוחות בקרה</span></button>
        <button className={tab === 'dash' ? 'on' : ''} onClick={() => setRoute({ view: 'dash' })}><Icon name="chart" /><span>לוח מנהלים</span></button>
        <button className={tab === 'settings' ? 'on' : ''} onClick={() => setRoute({ view: 'settings' })}><Icon name="gear" /><span>הגדרות</span></button>
      </nav>
      {toast && <div className={'toast ' + toast.kind} role="status">{toast.msg}</div>}
    </div>
  );
}

function Splash() {
  return (
    <div className="splash">
      <div className="splash-logos"><img src={LOGOS.ramet} alt="" /><img src={LOGOS.qcrete} alt="" /></div>
      <div className="spinner" />
      <p>טוען…</p>
    </div>
  );
}

function SetupScreen() {
  return (
    <div className="splash">
      <div className="splash-logos"><img src={LOGOS.ramet} alt="" /><img src={LOGOS.qcrete} alt="" /></div>
      <p className="center" style={{ maxWidth: 320 }}>האפליקציה עוד לא חוברה לענן. יש להשלים את הגדרת Firebase.</p>
    </div>
  );
}

function ConnectScreen({ cloud }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true); setErr('');
    try { await cloud.connect(code); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <div className="connect">
      <div className="splash-logos"><img src={LOGOS.ramet} alt="רמט טרום" /><img src={LOGOS.qcrete} alt="Qcrete" /></div>
      <Stripe />
      <h1>בקרת איכות – ייצור אלמנטים</h1>
      <p className="muted">חיבור המכשיר לענן נעשה פעם אחת בלבד. אחרי החיבור האפליקציה תיפתח ישירות, בלי קוד.</p>
      <form onSubmit={submit} className="connect-form">
        <input type="email" name="username" autoComplete="username" value="inspector@precast-qc.app" readOnly hidden />
        <label className="field wide"><span>קוד חיבור</span>
          <input className="input ltr" type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
        </label>
        {err && <div className="connect-err">{err}</div>}
        <button className="btn primary big" type="submit" disabled={busy || !code.trim()}>{busy ? 'מתחבר…' : 'חיבור המכשיר'}</button>
      </form>
    </div>
  );
}

// ============ Reports list ============
function ReportsList({ reports, cfg, setRoute, onNew, loaded, readOnly }) {
  const [q, setQ] = useState('');
  const [line, setLine] = useState('');
  const list = reports.filter((r) => {
    if (line && r.line !== line) return false;
    if (!q) return true;
    const hay = [r.project, r.client, r.address, r.number, r.inspector, ...(r.elements || []).map((e) => e.code + ' ' + (e.mold || ''))].join(' ').toLowerCase();
    return hay.includes(q.toLowerCase());
  });
  return (
    <section>
      <div className="page-head">
        <h1>דוחות בקרה</h1>
        {!readOnly && <button className="btn primary big" onClick={onNew}><Icon name="plus" /> סיור בקרה חדש</button>}
      </div>
      <div className="filters">
        <input className="input" placeholder="חיפוש לפי פרויקט, אלמנט, תבנית…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={line} onChange={(e) => setLine(e.target.value)}>
          <option value="">כל הקווים</option>
          {cfg.lines.map((l) => <option key={l}>{l}</option>)}
        </select>
      </div>
      {!loaded && <div className="empty"><div className="spinner" /></div>}
      {loaded && !list.length && (
        <div className="empty">
          <p>{reports.length ? 'לא נמצאו דוחות מתאימים.' : 'עדיין אין דוחות. התחילו סיור בקרה ראשון.'}</p>
        </div>
      )}
      <div className="cards">
        {list.map((r) => {
          const s = reportScore(r, cfg);
          const bad = (r.elements || []).reduce((n, e) => n + Object.values(e.findings || {}).filter((f) => f.status === 'bad').length, 0);
          return (
            <button key={r.id} className="card report-card" onClick={() => setRoute({ view: 'report', reportId: r.id })}>
              <div className="rc-main">
                <div className="rc-top"><b>{r.project || 'ללא שם פרויקט'}</b>{r.status === 'final' ? <span className="tag ok">הופק</span> : <span className="tag">טיוטה</span>}</div>
                <div className="rc-meta">
                  <span>{fmtDate(r.date)}</span><span>{r.line}</span>
                  <span>{(r.elements || []).length} אלמנטים</span>
                  {bad > 0 && <span className="red">{bad} לשיפור</span>}
                </div>
                {r.client && <div className="rc-sub">לכבוד: {r.client}</div>}
              </div>
              <ScoreBadge score={s} />
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ============ Report editor ============
function ReportEditor({ report, cfg, updateReport, setRoute, isNew, onDelete, readOnly }) {
  const [open, setOpen] = useState(!!isNew);
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k) => (e) => {
    const v = e.target.value;
    updateReport(report.id, (r) => ({ ...r, [k]: v }));
    if (['client', 'project', 'address', 'line', 'inspector'].includes(k)) {
      const last = lsGet('ramet-qc-last', {}); last[k] = v; lsSet('ramet-qc-last', last);
    }
  };
  const addElement = () => {
    const el = { id: uid('e'), code: '', mold: '', floor: '', facade: '', row: '', stage: '', note: '', findings: {} };
    updateReport(report.id, (r) => ({ ...r, elements: [...(r.elements || []), el] }));
    setRoute({ view: 'element', reportId: report.id, elementId: el.id, isNew: true });
  };
  const s = reportScore(report, cfg);
  const els = report.elements || [];
  return (
    <section>
      <button className="link-back" onClick={() => setRoute({ view: 'list' })}><Icon name="back" size={18} /> כל הדוחות</button>
      <div className="page-head">
        <div>
          <h1>{report.project || 'סיור בקרה'}</h1>
          <div className="muted">{fmtDate(report.date)} · {report.line} · <bdi dir="ltr">{report.number}</bdi></div>
        </div>
        <ScoreBadge score={s} big />
      </div>

      <div className="card">
        <button className="collapse-head" onClick={() => setOpen(!open)} aria-expanded={open}>
          <b>פרטי הדוח</b><span className="muted">{open ? 'סגירה' : 'עריכה'}</span>
        </button>
        {open && (
          <fieldset className="grid2" disabled={readOnly}>
            <Field label="תאריך"><input className="input" type="date" value={report.date || ''} onChange={set('date')} /></Field>
            <Field label="קו ייצור">
              <select className="input" value={report.line || ''} onChange={set('line')}>
                {cfg.lines.map((l) => <option key={l}>{l}</option>)}
              </select>
            </Field>
            <Field label="לכבוד (לקוח)"><input className="input" value={report.client || ''} onChange={set('client')} placeholder="שם הלקוח" /></Field>
            <Field label="שם הפרויקט"><input className="input" value={report.project || ''} onChange={set('project')} /></Field>
            <Field label="כתובת"><input className="input" value={report.address || ''} onChange={set('address')} /></Field>
            <Field label="מספר בניין"><input className="input" value={report.building || ''} onChange={set('building')} /></Field>
            <Field label="מבצע הבקרה"><input className="input" value={report.inspector || ''} onChange={set('inspector')} /></Field>
            <Field label="סיכום והמלצות (יופיע בדוח)" wide>
              <textarea className="input" rows={2} value={report.summary || ''} onChange={set('summary')} />
            </Field>
          </fieldset>
        )}
      </div>

      <div className="section-head">
        <h2>אלמנטים שנבדקו <span className="count">{els.length}</span></h2>
        {!readOnly && <button className="btn primary" onClick={addElement}><Icon name="plus" /> אלמנט</button>}
      </div>
      {!els.length && <div className="empty small"><p>הוסיפו את האלמנט הראשון שנבדק בסיור.</p></div>}
      <div className="cards">
        {els.map((e, i) => {
          const fs = Object.values(e.findings || {});
          const bad = fs.filter((f) => f.status === 'bad').length;
          const good = fs.filter((f) => f.status === 'good').length;
          const photos = fs.reduce((n, f) => n + (f.photos?.length || 0), 0);
          return (
            <button key={e.id} className="card el-card" onClick={() => setRoute({ view: 'element', reportId: report.id, elementId: e.id })}>
              <span className="el-idx">{i + 1}</span>
              <div className="rc-main">
                <div className="rc-top"><b><bdi dir="ltr">{e.code || 'אלמנט ללא קוד'}</bdi></b></div>
                <div className="rc-meta">
                  {e.mold && <span>תבנית <bdi dir="ltr">{e.mold}</bdi></span>}
                  {e.floor && <span>קומה {e.floor}</span>}
                  {e.stage && <span>{stageOf(e.stage, cfg).name}</span>}
                </div>
                <div className="rc-meta">
                  {bad > 0 && <span className="red">✕ {bad} לשיפור</span>}
                  {good > 0 && <span className="green">✓ {good} תקין</span>}
                  {photos > 0 && <span>{photos} תמונות</span>}
                  {!fs.length && <span className="muted">טרם תועד</span>}
                </div>
              </div>
              <ScoreBadge score={elementScore(e, cfg)} />
            </button>
          );
        })}
      </div>

      <div className="actions-bar">
        <button className="btn primary big" disabled={!els.length} onClick={() => setRoute({ view: 'preview', reportId: report.id })}>
          <Icon name="file" /> תצוגה מקדימה והפקת PDF
        </button>
        {!readOnly && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={18} /> מחיקת דוח</button>}
      </div>
      {confirmDel && <Dialog title="למחוק את הדוח?" text="הדוח וכל הממצאים שבו יימחקו לצמיתות." okLabel="מחיקה" danger onOk={onDelete} onCancel={() => setConfirmDel(false)} />}
    </section>
  );
}

// ============ Element editor ============
function ElementEditor({ report, elementId, cfg, updateReport, setRoute, store, showToast, readOnly }) {
  const el = (report.elements || []).find((e) => e.id === elementId);
  const [sheet, setSheet] = useState(null);
  const [confirmDel, setConfirmDel] = useState(false);
  if (!el) return <div className="empty"><p>האלמנט לא נמצא.</p></div>;

  const updEl = (fn) => updateReport(report.id, (r) => ({ ...r, elements: r.elements.map((e) => (e.id === elementId ? fn(e) : e)) }));
  const set = (k) => (e) => { const v = e.target.value; updEl((x) => ({ ...x, [k]: v })); };
  const score = elementScore(el, cfg);
  const lvl = scoreLevel(score);
  const cats = cfg.categories.filter((c) => c.active !== false);
  const idx = report.elements.findIndex((e) => e.id === elementId);

  const saveFinding = (catId, f) => {
    updEl((x) => {
      const findings = { ...(x.findings || {}) };
      if (!f) delete findings[catId]; else findings[catId] = f;
      return { ...x, findings };
    });
    setSheet(null);
  };
  const removeElement = () => {
    updateReport(report.id, (r) => ({ ...r, elements: r.elements.filter((e) => e.id !== elementId) }));
    setRoute({ view: 'report', reportId: report.id });
  };
  const nextElement = () => {
    const ne = { id: uid('e'), code: '', mold: '', floor: '', facade: '', row: '', stage: el.stage || '', note: '', findings: {} };
    updateReport(report.id, (r) => ({ ...r, elements: [...r.elements, ne] }));
    setRoute({ view: 'element', reportId: report.id, elementId: ne.id });
    window.scrollTo(0, 0);
  };

  return (
    <section>
      <button className="link-back" onClick={() => setRoute({ view: 'report', reportId: report.id })}><Icon name="back" size={18} /> חזרה לדוח</button>
      <div className="score-sticky" style={{ borderColor: lvl.color }}>
        <div>
          <div className="muted small">אלמנט {idx + 1} מתוך {report.elements.length} · {report.line}</div>
          <b className="el-title"><bdi dir="ltr">{el.code || 'אלמנט חדש'}</bdi></b>
        </div>
        <div className="score-box"><ScoreBadge score={score} big /><span style={{ color: lvl.color }}>{lvl.label}</span></div>
      </div>

      <div className="card">
        <fieldset className="grid2" disabled={readOnly}>
          <Field label="קוד אלמנט / ברקוד *"><input className="input ltr" value={el.code} onChange={set('code')} placeholder="AMS-0102" autoFocus={!el.code} /></Field>
          <Field label="מספר תבנית"><input className="input ltr" value={el.mold} onChange={set('mold')} placeholder="AM-D-07" /></Field>
          <Field label="קומה"><input className="input" inputMode="numeric" value={el.floor} onChange={set('floor')} /></Field>
          <Field label="חזית הבניין"><input className="input" value={el.facade} onChange={set('facade')} /></Field>
          <Field label="שורה"><input className="input" value={el.row} onChange={set('row')} /></Field>
          <Field label="שלב ייצור בזמן הבדיקה">
            <select className="input" value={el.stage} onChange={set('stage')}>
              <option value="">— בחירה —</option>
              {cfg.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </fieldset>
      </div>

      <h2 className="h2-pad">נושאי בדיקה</h2>
      <p className="muted hint">לחצו על נושא כדי לתעד: טקסט, תמונה וסימון תקין / טעון שיפור.</p>
      {cfg.stages.map((st) => {
        const list = cats.filter((c) => c.stage === st.id);
        if (!list.length) return null;
        const isCur = el.stage === st.id;
        return (
          <div key={st.id} className={'stage-group' + (isCur ? ' current' : '')}>
            <div className="stage-title"><span className="dot" style={{ background: st.color }} />{st.name}{isCur && <span className="tag">שלב נוכחי</span>}</div>
            <div className="cat-list">
              {list.map((c) => {
                const f = el.findings?.[c.id];
                const st2 = f?.status;
                return (
                  <button key={c.id} className={'cat-row ' + (st2 || '')} onClick={() => setSheet(c)} disabled={readOnly && !f}>
                    <span className="cat-status">{st2 === 'bad' ? <Icon name="x" size={18} /> : st2 === 'good' ? <Icon name="check" size={18} /> : null}</span>
                    <span className="cat-text">
                      <b>{c.name}</b>
                      {f?.note && <span className="cat-note">{f.note}</span>}
                    </span>
                    <span className="cat-side">
                      {f?.photos?.length > 0 && <span className="cat-ph"><Icon name="image" size={15} />{f.photos.length}</span>}
                      {st2 === 'bad' && <span className="pen">−{findingWeight(f, cfg)}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="card">
        <Field label="הערה כללית לאלמנט" wide>
          <textarea className="input" rows={2} value={el.note || ''} onChange={set('note')} disabled={readOnly} />
        </Field>
      </div>

      <div className="actions-bar">
        {!readOnly && <button className="btn primary big" onClick={nextElement}><Icon name="plus" /> אלמנט הבא</button>}
        <button className="btn" onClick={() => setRoute({ view: 'report', reportId: report.id })}>סיום – חזרה לדוח</button>
        {!readOnly && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={18} /> מחיקת אלמנט</button>}
      </div>

      {sheet && (
        <FindingSheet cat={sheet} cfg={cfg} finding={el.findings?.[sheet.id]} store={store} showToast={showToast}
          readOnly={readOnly}
          onSave={(f) => saveFinding(sheet.id, f)} onClose={() => setSheet(null)} />
      )}
      {confirmDel && <Dialog title="למחוק את האלמנט?" text="כל הממצאים של האלמנט יימחקו מהדוח." okLabel="מחיקה" danger onOk={removeElement} onCancel={() => setConfirmDel(false)} />}
    </section>
  );
}

// ============ Finding sheet ============
function FindingSheet({ cat, cfg, finding, store, showToast, onSave, onClose, readOnly }) {
  const [status, setStatus] = useState(finding?.status || '');
  const [note, setNote] = useState(finding?.note || '');
  const [photos, setPhotos] = useState(finding?.photos || []);
  const [uploading, setUploading] = useState(0);
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState('');
  const camRef = useRef(null), galRef = useRef(null);
  const stage = stageOf(cat.stage, cfg);

  const onFiles = async (files) => {
    const arr = [...files];
    if (!arr.length) return;
    setUploading((n) => n + arr.length);
    for (const f of arr) {
      try {
        const ref = await store.uploadPhoto(f);
        setPhotos((p) => [...p, ref]);
      } catch (e) {
        showToast(e?.code === 'quota_or_state' ? 'נגמר מקום האחסון לתמונות' : 'העלאת תמונה נכשלה', 'error');
      } finally { setUploading((n) => n - 1); }
    }
  };

  const recRef = useRef(null);
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const toggleMic = () => {
    if (!SR) return;
    if (listening) { recRef.current?.stop(); return; }
    const rec = new SR();
    rec.lang = 'he-IL';
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) setNote((n) => (n ? n.trimEnd() + ' ' : '') + t.trim());
        else interim += t;
      }
      setPartial(interim);
    };
    rec.onerror = (e) => { if (e.error === 'not-allowed') showToast('אין הרשאה למיקרופון', 'error'); };
    rec.onend = () => { setListening(false); setPartial(''); };
    recRef.current = rec;
    try { rec.start(); setListening(true); } catch { showToast('הכתבה קולית לא זמינה – אפשר להקליד', 'error'); }
  };
  useEffect(() => () => recRef.current?.abort?.(), []);

  const save = () => {
    if (!status) { showToast('יש לסמן תקין או טעון שיפור'); return; }
    onSave({
      catId: cat.id, catName: cat.name, stage: cat.stage, weight: cat.weight,
      status, note: note.trim(), photos, at: Date.now(),
    });
  };

  return (
    <div className="overlay sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={cat.name}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          <div>
            <div className="muted small"><span className="dot" style={{ background: stage.color }} />{stage.name}</div>
            <h3>{cat.name}</h3>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="סגירה"><Icon name="x" /></button>
        </div>

        <div className="status-toggle">
          <button className={'st-good' + (status === 'good' ? ' on' : '')} onClick={() => setStatus('good')} disabled={readOnly}>
            <Icon name="check" size={26} /><b>תקין</b><span>ציון לשבח</span>
          </button>
          <button className={'st-bad' + (status === 'bad' ? ' on' : '')} onClick={() => setStatus('bad')} disabled={readOnly}>
            <Icon name="x" size={26} /><b>טעון שיפור</b><span>−{cat.weight} נקודות</span>
          </button>
        </div>

        <label className="field wide">
          <span>תיאור הממצא</span>
          <div className="note-wrap">
            <textarea className="input" rows={3} value={note + (partial ? ' ' + partial : '')} onChange={(e) => setNote(e.target.value)}
              placeholder="לדוגמה: אריח שבור בפינה הימנית העליונה" disabled={readOnly} />
            {SR && !readOnly && (
              <button type="button" className={'mic' + (listening ? ' on' : '')} onClick={toggleMic} aria-label="הכתבה קולית">
                <Icon name="mic" size={20} />
              </button>
            )}
          </div>
        </label>

        <div className="field wide">
          <span>תמונות</span>
          <div className="photo-grid">
            {photos.map((p, i) => (
              <div key={p.slice(-24) + i} className="photo">
                <Photo pref={p} />
                {!readOnly && <button className="photo-x" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} aria-label="הסרת תמונה"><Icon name="x" size={14} /></button>}
              </div>
            ))}
            {Array.from({ length: uploading }).map((_, i) => <div key={'u' + i} className="photo loading"><div className="spinner small" /></div>)}
            {!readOnly && (
              <>
                <button className="photo add" onClick={() => camRef.current?.click()}><Icon name="camera" size={26} /><span>צילום</span></button>
                <button className="photo add" onClick={() => galRef.current?.click()}><Icon name="image" size={26} /><span>מהגלריה</span></button>
              </>
            )}
          </div>
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
          <input ref={galRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
        </div>

        {!readOnly && (
          <div className="sheet-actions">
            <button className="btn primary big" onClick={save} disabled={uploading > 0}>{uploading ? 'מעלה תמונות…' : 'שמירת ממצא'}</button>
            {finding && <button className="btn ghost danger-text" onClick={() => onSave(null)}>ניקוי</button>}
          </div>
        )}
      </div>
    </div>
  );
}

// ============ Preview & PDF ============
function Preview({ report, cfg, setRoute, store, showToast, updateReport, readOnly }) {
  const boxRef = useRef(null);
  const [pages, setPages] = useState(null);
  const [busy, setBusy] = useState('');
  const [scale, setScale] = useState(0.5);
  const contentKey = useMemo(() => JSON.stringify({ ...report, status: 0, issuedAt: 0, updatedAt: 0 }), [report]);

  useEffect(() => {
    let alive = true;
    buildPages(report, cfg, LOGOS).then((p) => { if (alive) setPages(p); });
    return () => { alive = false; };
    // eslint-disable-next-line
  }, [contentKey, cfg]);

  useEffect(() => {
    const fit = () => { const w = boxRef.current?.clientWidth || 360; setScale(Math.min(1, (w - 2) / PAGE_W)); };
    fit(); window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || !pages) return;
    box.innerHTML = '';
    pages.forEach((p) => {
      const wrap = document.createElement('div');
      wrap.className = 'pv-wrap';
      wrap.style.width = PAGE_W * scale + 'px';
      wrap.style.height = PAGE_H * scale + 'px';
      const c = p.cloneNode(true);
      c.style.transform = `scale(${scale})`;
      c.style.transformOrigin = 'top right';
      wrap.appendChild(c);
      box.appendChild(wrap);
    });
  }, [pages, scale]);

  const fileName = () => {
    const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').trim();
    return `דוח בקרת איכות - ${safe(report.project) || 'רמט'} - ${fmtDate(report.date).replace(/\//g, '-')}.pdf`;
  };

  const [pdf, setPdf] = useState(null);
  useEffect(() => { setPdf(null); }, [contentKey]);
  const exportPdf = async () => {
    if (!pages) return;
    try {
      setBusy('מכין PDF…');
      const blob = await renderPdf(pages, (i, n) => setBusy(`מכין עמוד ${i} מתוך ${n}…`));
      setBusy('');
      setPdf(new File([blob], fileName(), { type: 'application/pdf' }));
      if (report.status !== 'final') updateReport(report.id, (r) => ({ ...r, status: 'final', issuedAt: Date.now() }));
    } catch (e) {
      console.error(e);
      setBusy('');
      showToast('הפקת ה-PDF נכשלה', 'error');
    }
  };
  const canShare = !!(pdf && navigator.canShare && navigator.canShare({ files: [pdf] }));
  const sharePdf = async () => {
    try { await navigator.share({ files: [pdf], title: pdf.name }); }
    catch (e) { if (e?.name !== 'AbortError') showToast('השיתוף לא הצליח – נסו הורדה', 'error'); }
  };
  const downloadPdf = () => {
    const url = URL.createObjectURL(pdf);
    const a = document.createElement('a');
    a.href = url; a.download = pdf.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
  };

  return (
    <section>
      <button className="link-back" onClick={() => setRoute({ view: 'report', reportId: report.id })}><Icon name="back" size={18} /> חזרה לדוח</button>
      <div className="page-head">
        <div><h1>תצוגה מקדימה</h1><div className="muted">{pages ? `${pages.length} עמודים` : 'מכין…'}</div></div>
        {!pdf && <button className="btn primary big" onClick={exportPdf} disabled={!pages || !!busy}><Icon name="file" /> {busy || 'הפקת PDF'}</button>}
      </div>
      {pdf && (
        <div className="pdf-ready">
          <b>ה-PDF מוכן</b>
          <div className="row-wrap">
            {canShare && <button className="btn primary big" onClick={sharePdf}><Icon name="share" /> שליחה (וואטסאפ / מייל)</button>}
            <button className={'btn big' + (canShare ? '' : ' primary')} onClick={downloadPdf}><Icon name="download" /> הורדה לטלפון</button>
          </div>
        </div>
      )}
      <div ref={boxRef} className="pv-box" />
    </section>
  );
}

// ============ Dashboard ============
function Bars({ rows, max, onPick, picked, unit = '' }) {
  const m = Math.max(1, max ?? Math.max(...rows.map((r) => r.value), 0));
  return (
    <div className="bars">
      {rows.map((r) => (
        <button key={r.key} className={'bar-row' + (picked === r.key ? ' on' : '') + (onPick ? ' clickable' : '')} onClick={() => onPick && onPick(picked === r.key ? null : r.key)} disabled={!onPick}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track"><span className="bar" style={{ width: `${(r.value / m) * 100}%`, background: r.color || 'var(--navy)' }} /></span>
          <span className="bar-val">{r.value}{unit}{r.sub ? <i> · {r.sub}</i> : null}</span>
        </button>
      ))}
    </div>
  );
}

function Dashboard({ reports, cfg, setRoute }) {
  const [period, setPeriod] = useState('30');
  const [line, setLine] = useState('');
  const [stagePick, setStagePick] = useState(null);
  const [kind, setKind] = useState('bad');

  const data = useMemo(() => {
    const from = period === 'all' ? '' : (() => { const d = new Date(); d.setDate(d.getDate() - Number(period)); return d.toISOString().slice(0, 10); })();
    const reps = reports.filter((r) => (!from || (r.date || '') >= from) && (!line || r.line === line));
    const elements = [];
    const findings = [];
    for (const r of reps) for (const e of r.elements || []) {
      const s = elementScore(e, cfg);
      elements.push({ r, e, s });
      for (const f of Object.values(e.findings || {})) findings.push({ r, e, f, cat: catOf(f, cfg) });
    }
    const bad = findings.filter((x) => x.f.status === 'bad');
    const good = findings.filter((x) => x.f.status === 'good');
    const avg = elements.length ? Math.round(elements.reduce((a, x) => a + x.s, 0) / elements.length) : null;

    const stageRows = cfg.stages.map((st) => {
      const list = bad.filter((x) => x.cat.stage === st.id);
      return { key: st.id, label: st.name, value: list.reduce((a, x) => a + findingWeight(x.f, cfg), 0), sub: `${list.length} ממצאים`, color: '#D8422F' };
    });
    const catCount = new Map();
    for (const x of bad) {
      const k = x.cat.id;
      const cur = catCount.get(k) || { key: k, label: x.cat.name, value: 0 };
      cur.value++;
      catCount.set(k, cur);
    }
    const catRows = [...catCount.values()].sort((a, b) => b.value - a.value).slice(0, 8).map((r) => ({ ...r, color: '#F85A00' }));
    const lineRows = cfg.lines.map((l) => {
      const els = elements.filter((x) => x.r.line === l);
      const a = els.length ? Math.round(els.reduce((s, x) => s + x.s, 0) / els.length) : 0;
      return { key: l, label: l, value: a, sub: `${els.length} אלמנטים`, color: scoreLevel(els.length ? a : null).color, n: els.length };
    }).filter((r) => r.n);
    // weekly trend
    const weeks = new Map();
    for (const x of elements) {
      const d = new Date(x.r.date + 'T00:00:00');
      if (isNaN(d)) continue;
      const sun = new Date(d); sun.setDate(d.getDate() - d.getDay());
      const k = sun.toISOString().slice(0, 10);
      const w = weeks.get(k) || { sum: 0, n: 0 };
      w.sum += x.s; w.n++; weeks.set(k, w);
    }
    const trend = [...weeks.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-10)
      .map(([k, w]) => ({ k, v: Math.round(w.sum / w.n), n: w.n }));
    return { reps, elements, bad, good, avg, stageRows, catRows, lineRows, trend };
  }, [reports, cfg, period, line]);

  const list = (kind === 'bad' ? data.bad : data.good)
    .filter((x) => !stagePick || x.cat.stage === stagePick)
    .sort((a, b) => (b.r.date || '').localeCompare(a.r.date || '') || (b.f.at || 0) - (a.f.at || 0))
    .slice(0, 40);
  const lvl = scoreLevel(data.avg);

  return (
    <section>
      <div className="page-head"><h1>לוח מנהלים</h1></div>
      <div className="filters">
        <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="7">7 ימים אחרונים</option>
          <option value="30">30 ימים אחרונים</option>
          <option value="90">90 ימים אחרונים</option>
          <option value="all">כל התקופה</option>
        </select>
        <select className="input" value={line} onChange={(e) => setLine(e.target.value)}>
          <option value="">כל הקווים</option>
          {cfg.lines.map((l) => <option key={l}>{l}</option>)}
        </select>
      </div>

      <div className="kpis">
        <div className="kpi"><b>{data.reps.length}</b><span>סיורי בקרה</span></div>
        <div className="kpi"><b>{data.elements.length}</b><span>אלמנטים נבדקו</span></div>
        <div className="kpi" style={{ borderTopColor: lvl.color }}><b style={{ color: lvl.color }}>{data.avg ?? '—'}</b><span>ציון ממוצע</span></div>
        <div className="kpi"><b className="red">{data.bad.length}</b><span>ממצאים לשיפור</span></div>
        <div className="kpi"><b className="green">{data.good.length}</b><span>ציונים לשבח</span></div>
      </div>

      {!data.elements.length ? (
        <div className="empty"><p>אין נתונים לתקופה ולקו שנבחרו.</p></div>
      ) : (
        <>
          <div className="dash-grid">
            <div className="card">
              <h3>נקודות ליקוי לפי שלב ייצור</h3>
              <p className="muted small">לחיצה על שלב מסננת את רשימת הממצאים למטה</p>
              <Bars rows={data.stageRows} onPick={setStagePick} picked={stagePick} unit=" נק'" />
            </div>
            <div className="card">
              <h3>הליקויים הנפוצים</h3>
              {data.catRows.length ? <Bars rows={data.catRows} unit=" ממצאים" /> : <p className="muted">אין ליקויים בתקופה זו 🎉</p>}
            </div>
            <div className="card">
              <h3>ציון ממוצע לפי קו ייצור</h3>
              <Bars rows={data.lineRows} max={100} />
            </div>
            <div className="card">
              <h3>מגמה שבועית – ציון ממוצע</h3>
              <div className="trend">
                {data.trend.map((t) => (
                  <div key={t.k} className="trend-col" title={`${fmtDate(t.k)}: ${t.v} (${t.n} אלמנטים)`}>
                    <span className="trend-v">{t.v}</span>
                    <span className="trend-bar" style={{ height: `${t.v}%`, background: scoreLevel(t.v).color }} />
                    <span className="trend-k">{fmtDate(t.k).slice(0, 5)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="section-head">
            <h2>{kind === 'bad' ? 'ממצאים לשיפור' : 'ציונים לשבח'}{stagePick && <> · {stageOf(stagePick, cfg).name}</>}</h2>
            <div className="seg">
              <button className={kind === 'bad' ? 'on' : ''} onClick={() => setKind('bad')}>לשיפור</button>
              <button className={kind === 'good' ? 'on' : ''} onClick={() => setKind('good')}>לשבח</button>
            </div>
          </div>
          {stagePick && <button className="chip" onClick={() => setStagePick(null)}>הסרת סינון שלב ✕</button>}
          <div className="cards">
            {list.map((x, i) => (
              <button key={i} className={'card find-card ' + x.f.status} onClick={() => setRoute({ view: 'element', reportId: x.r.id, elementId: x.e.id })}>
                {x.f.photos?.[0] ? <Photo pref={x.f.photos[0]} /> : <span className="noimg"><Icon name="image" /></span>}
                <div className="rc-main">
                  <b>{x.cat.name}</b>
                  <div className="rc-meta"><span>{stageOf(x.cat.stage, cfg).name}</span><span>{x.r.line}</span><span>{fmtDate(x.r.date)}</span></div>
                  <div className="rc-meta"><span>אלמנט <bdi dir="ltr">{x.e.code || '—'}</bdi></span>{x.r.project && <span>{x.r.project}</span>}</div>
                  {x.f.note && <div className="rc-sub">{x.f.note}</div>}
                </div>
              </button>
            ))}
            {!list.length && <div className="empty small"><p>אין ממצאים להצגה.</p></div>}
          </div>
        </>
      )}
    </section>
  );
}

// ============ Settings ============
function Settings({ cfg, store, showToast, cloud }) {
  const [askOut, setAskOut] = useState(false);
  const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(cfg)));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const can = true;
  useEffect(() => { if (!dirty) setDraft(JSON.parse(JSON.stringify(cfg))); }, [cfg, dirty]);
  const upd = (fn) => { setDraft((d) => fn(JSON.parse(JSON.stringify(d)))); setDirty(true); };

  const save = async () => {
    setSaving(true);
    try {
      const clean = { ...draft, lines: draft.lines.map((l) => l.trim()).filter(Boolean), categories: draft.categories.filter((c) => c.name.trim()) };
      await store.saveConfig(clean);
      setDirty(false);
      showToast('ההגדרות נשמרו', 'ok');
    } catch { showToast('שמירת ההגדרות נכשלה', 'error'); }
    setSaving(false);
  };

  return (
    <section>
      <div className="page-head">
        <h1>הגדרות</h1>
        {can && <button className="btn primary" disabled={!dirty || saving} onClick={save}>{saving ? 'שומר…' : 'שמירה'}</button>}
      </div>
      <BackupCard store={store} showToast={showToast} />
      {askOut && <Dialog title="לנתק את המכשיר?" text="הנתונים נשארים שמורים בענן. כדי להתחבר שוב יהיה צורך בקוד החיבור." okLabel="ניתוק" danger onOk={() => cloud.disconnect()} onCancel={() => setAskOut(false)} />}

      <fieldset disabled={!can} className="plain">
        <div className="card">
          <h3>נושאי בדיקה וניקוד</h3>
          <p className="muted small">כל ממצא "טעון שיפור" מוריד מהאלמנט את מספר הנקודות שמוגדר לנושא (מתוך 100).</p>
          {draft.stages.map((st) => (
            <div key={st.id} className="set-stage">
              <div className="stage-title"><span className="dot" style={{ background: st.color }} />
                <input className="input inline" value={st.name} onChange={(e) => upd((d) => { d.stages.find((s) => s.id === st.id).name = e.target.value; return d; })} />
              </div>
              {draft.categories.filter((c) => c.stage === st.id).map((c) => (
                <div key={c.id} className={'set-cat' + (c.active === false ? ' off' : '')}>
                  <input className="input" value={c.name} onChange={(e) => upd((d) => { d.categories.find((x) => x.id === c.id).name = e.target.value; return d; })} />
                  <label className="w-in"><input className="input" type="number" min="0" max="100" value={c.weight}
                    onChange={(e) => upd((d) => { d.categories.find((x) => x.id === c.id).weight = Math.max(0, Number(e.target.value) || 0); return d; })} /><span>נק'</span></label>
                  <label className="sw"><input type="checkbox" checked={c.active !== false} onChange={(e) => upd((d) => { d.categories.find((x) => x.id === c.id).active = e.target.checked; return d; })} /><span>פעיל</span></label>
                </div>
              ))}
              <button className="btn ghost small" onClick={() => upd((d) => { d.categories.push({ id: uid('c'), stage: st.id, name: 'נושא חדש', weight: 10, active: true }); return d; })}><Icon name="plus" size={16} /> נושא</button>
            </div>
          ))}
        </div>

        <div className="card">
          <h3>קווי ייצור</h3>
          {draft.lines.map((l, i) => (
            <div key={i} className="set-line">
              <input className="input" value={l} onChange={(e) => upd((d) => { d.lines[i] = e.target.value; return d; })} />
              <button className="icon-btn" aria-label="הסרה" onClick={() => upd((d) => { d.lines.splice(i, 1); return d; })}><Icon name="trash" size={18} /></button>
            </div>
          ))}
          <button className="btn ghost small" onClick={() => upd((d) => { d.lines.push(`קו ${d.lines.length + 1}`); return d; })}><Icon name="plus" size={16} /> קו ייצור</button>
        </div>

        <div className="card">
          <h3>ברירות מחדל לדוח חדש</h3>
          <div className="grid2">
            <Field label="לכבוד (לקוח)"><input className="input" value={draft.defaults.client} onChange={(e) => upd((d) => { d.defaults.client = e.target.value; return d; })} /></Field>
            <Field label="פרויקט"><input className="input" value={draft.defaults.project} onChange={(e) => upd((d) => { d.defaults.project = e.target.value; return d; })} /></Field>
            <Field label="כתובת"><input className="input" value={draft.defaults.address} onChange={(e) => upd((d) => { d.defaults.address = e.target.value; return d; })} /></Field>
            <Field label="מבצע הבקרה"><input className="input" value={draft.defaults.inspector} onChange={(e) => upd((d) => { d.defaults.inspector = e.target.value; return d; })} /></Field>
            <Field label="שורת תחתית בדוח" wide><input className="input" value={draft.footer} onChange={(e) => upd((d) => { d.footer = e.target.value; return d; })} /></Field>
          </div>
        </div>
      </fieldset>
      <div className="center"><button className="btn ghost danger-text" onClick={() => setAskOut(true)}>ניתוק המכשיר מהענן</button></div>

    </section>
  );
}

function BackupCard({ store, showToast }) {
  const [busy, setBusy] = useState('');
  const [usage, setUsage] = useState(null);
  const [file, setFile] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const inRef = useRef(null);
  useEffect(() => { store.usage().then(setUsage); }, [store, busy]);
  const last = lsGet('ramet-qc-last-backup', null);

  const makeBackup = async () => {
    try {
      setBusy('מכין גיבוי…');
      const blob = await store.exportBackup((i, n) => setBusy(`מכין גיבוי… ${i}/${n}`));
      const d = new Date();
      const name = `גיבוי בקרת איכות רמט ${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}.json`;
      setFile(new File([blob], name, { type: 'application/json' }));
      lsSet('ramet-qc-last-backup', Date.now());
    } catch { showToast('הגיבוי נכשל', 'error'); }
    setBusy('');
  };
  const share = async () => {
    try { await navigator.share({ files: [file], title: file.name }); }
    catch (e) { if (e?.name !== 'AbortError') showToast('השיתוף לא הצליח – נסו הורדה', 'error'); }
  };
  const download = () => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
  };
  const restore = async (f) => {
    setConfirm(null);
    try {
      setBusy('משחזר…');
      const r = await store.importBackup(f);
      showToast(`שוחזרו ${r.reports} דוחות ו-${r.photos} תמונות`, 'ok');
    } catch (e) { showToast(e?.message || 'השחזור נכשל', 'error'); }
    setBusy('');
  };
  const canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
  const mb = (b) => (b / 1024 / 1024).toFixed(1);

  return (
    <div className="card">
      <h3>גיבוי ושחזור</h3>
      <p className="muted small">
        הנתונים והתמונות נשמרים בענן ומסונכרנים אוטומטית. גיבוי לקובץ הוא שכבת הגנה נוספת – מומלץ פעם בחודש, ולשמור אותו ב-Google Drive או במייל.
        {last ? ` גיבוי אחרון: ${new Date(last).toLocaleDateString('he-IL')}.` : ' עדיין לא בוצע גיבוי.'}
        {usage?.usage ? ` נפח בשימוש: ${mb(usage.usage)}MB.` : ''}
      </p>
      <div className="row-wrap">
        {!file && <button className="btn primary" onClick={makeBackup} disabled={!!busy}><Icon name="download" size={18} /> {busy || 'יצירת קובץ גיבוי'}</button>}
        {file && canShare && <button className="btn primary" onClick={share}><Icon name="share" size={18} /> שמירה / שליחה</button>}
        {file && <button className="btn" onClick={download}><Icon name="download" size={18} /> הורדה</button>}
        <button className="btn ghost" onClick={() => inRef.current?.click()} disabled={!!busy}>שחזור מגיבוי</button>
      </div>
      <input ref={inRef} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) setConfirm(f); }} />
      {confirm && <Dialog title="לשחזר מהגיבוי?" text="הדוחות שבקובץ יתווספו לאפליקציה (דוח קיים עם אותו מזהה יוחלף בגרסה מהגיבוי)." okLabel="שחזור" onOk={() => restore(confirm)} onCancel={() => setConfirm(null)} />}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
