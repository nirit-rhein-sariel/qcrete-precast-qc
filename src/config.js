// Default production stages and inspection categories (rubrics).
// Derived from the current manual report and Erez's description of the
// production process. Editable in the app's settings screen.

export const DEFAULT_STAGES = [
  { id: 's_table', name: 'הכנת שולחן ותבנית', color: '#0A2958' },
  { id: 's_clad', name: 'חיפוי – אריחים / פורצלן / אבן', color: '#D8422F' },
  { id: 's_rebar', name: 'ברזל זיון', color: '#F85A00' },
  { id: 's_seal', name: 'איטום ובידוד', color: '#232E7D' },
  { id: 's_cast', name: 'יציקה, הרמה ומסירה', color: '#6B7280' },
];

export const DEFAULT_CATEGORIES = [
  { id: 'c_table', stage: 's_table', name: 'ניקיון ותקינות השולחן', weight: 10, active: true },
  { id: 'c_mold', stage: 's_table', name: 'מידות ומיקום התבנית', weight: 15, active: true },
  { id: 'c_corners', stage: 's_table', name: 'פינות האלמנט', weight: 15, active: true },
  { id: 'c_glyph', stage: 's_table', name: 'פס / גליף בקצה הקיר (חיבור לקיר הבא)', weight: 20, active: true },

  { id: 'c_tiles', stage: 's_clad', name: 'שלמות אריחים ואבנים (שברים, סדקים)', weight: 20, active: true },
  { id: 'c_layout', stage: 's_clad', name: 'סידור, יישור ומרווחים בין האריחים', weight: 10, active: true },
  { id: 'c_clean', stage: 's_clad', name: 'ניקיון ונראות החזית', weight: 10, active: true },

  { id: 'c_rebar_pos', stage: 's_rebar', name: 'הנחת ברזל – לא על האבנים / האריחים', weight: 20, active: true },
  { id: 'c_rebar_cover', stage: 's_rebar', name: 'ריווח, כיסוי ומרחקי ברזל', weight: 15, active: true },
  { id: 'c_inserts', stage: 's_rebar', name: 'עוגני הרמה ופריטים יצוקים', weight: 10, active: true },

  { id: 'c_membrane', stage: 's_seal', name: 'יריעות איטום', weight: 15, active: true },
  { id: 'c_insul', stage: 's_seal', name: 'מיקום ושלמות חומר הבידוד', weight: 15, active: true },

  { id: 'c_after', stage: 's_cast', name: 'נראות הקיר אחרי יציקה', weight: 15, active: true },
  { id: 'c_lift', stage: 's_cast', name: 'שברים ופגיעות בהרמה ובשינוע', weight: 15, active: true },
  { id: 'c_other', stage: 's_cast', name: 'אחר', weight: 5, active: true },
];

export const DEFAULT_CONFIG = {
  stages: DEFAULT_STAGES,
  categories: DEFAULT_CATEGORIES,
  lines: ['קו 1', 'קו 2', 'קו 3'],
  defaults: { client: '', project: '', address: '', inspector: '' },
  footer: 'בקרת איכות בייצור – רמט טרום בליווי Qcrete',
};

export function withDefaults(cfg) {
  if (!cfg) return DEFAULT_CONFIG;
  return {
    ...DEFAULT_CONFIG,
    ...cfg,
    stages: cfg.stages?.length ? cfg.stages : DEFAULT_STAGES,
    categories: cfg.categories?.length ? cfg.categories : DEFAULT_CATEGORIES,
    lines: cfg.lines?.length ? cfg.lines : DEFAULT_CONFIG.lines,
    defaults: { ...DEFAULT_CONFIG.defaults, ...(cfg.defaults || {}) },
  };
}

// ---------- scoring ----------
export function findingWeight(f, cfg) {
  if (typeof f.weight === 'number') return f.weight;
  const c = cfg.categories.find((x) => x.id === f.catId);
  return c ? c.weight : 10;
}

export function elementScore(el, cfg) {
  let pen = 0;
  for (const f of Object.values(el.findings || {})) {
    if (f.status === 'bad') pen += findingWeight(f, cfg);
  }
  return Math.max(0, 100 - pen);
}

export function reportScore(r, cfg) {
  const els = r.elements || [];
  if (!els.length) return null;
  return Math.round(els.reduce((s, e) => s + elementScore(e, cfg), 0) / els.length);
}

export function scoreLevel(s) {
  if (s == null) return { label: '—', cls: 'none', color: '#9CA3AF' };
  if (s >= 90) return { label: 'מצוין', cls: 'ok', color: '#15803D' };
  if (s >= 75) return { label: 'טוב', cls: 'good', color: '#65A30D' };
  if (s >= 60) return { label: 'טעון שיפור', cls: 'warn', color: '#F85A00' };
  return { label: 'לא עומד בדרישות', cls: 'bad', color: '#D8422F' };
}

export function catOf(f, cfg) {
  return cfg.categories.find((c) => c.id === f.catId) || { id: f.catId, name: f.catName || 'קטגוריה', stage: f.stage };
}
export function stageOf(id, cfg) {
  return cfg.stages.find((s) => s.id === id) || { id, name: 'כללי', color: '#6B7280' };
}

export function uid(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function todayISO() {
  const d = new Date();
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
