import { useState, useRef, useCallback, useMemo, useEffect, useReducer } from "react";

// ─────────────────────────────────────────────────────────────────────────────
// DATA MODEL
//
// profile   – master source of truth (personal, experience, education,
//             skills, certifications). Never mutated by versions.
// versions  – array of ResumeVersion objects, each a targeted overlay.
//
// ResumeVersion {
//   id, label, themeId,
//   summaryOverride: string | null,
//   sectionOrder: string[],          // ordered keys of visible sections
//   hiddenExpIds: string[],          // experience entry ids to suppress
//   hiddenSkillIds: string[],        // skill ids to suppress
//   bulletOverrides: {               // per-version bullet rewrites
//     [expId]: { [bulletIndex]: string }
//   }
// }
//
// resolveVersion(profile, version) → flat rendered data object
// ─────────────────────────────────────────────────────────────────────────────

const SECTION_KEYS     = ["summary", "experience", "education", "skills", "certifications"];
const CV_SECTION_KEYS  = [...SECTION_KEYS, "projects", "publications", "awards", "conferences"];
const DEFAULT_SECTION_ORDER = [...SECTION_KEYS];

const DEFAULT_THEME = "classic";

function makeVersion(label, themeId = DEFAULT_THEME) {
  return {
    id: `v_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    label,
    themeId,
    summaryOverride: null,
    sectionOrder: [...DEFAULT_SECTION_ORDER],
    hiddenExpIds: [],
    hiddenSkillIds: [],
    bulletOverrides: {},
  };
}

// CV version template — full history, all sections, classic theme, no page cap.
function makeCV() {
  return {
    id: `v_${Date.now()}_cv`,
    label: "CV",
    themeId: "classic",
    summaryOverride: null,
    sectionOrder: [...CV_SECTION_KEYS],
    hiddenExpIds: [],
    hiddenSkillIds: [],
    bulletOverrides: {},
    isCV: true,   // flag: print CSS will not add page-fit constraints
  };
}

function resolveVersion(profile, version) {
  const hiddenExp  = new Set(version.hiddenExpIds);
  const hiddenSkill = new Set(version.hiddenSkillIds);

  const experience = profile.experience
    .filter(e => !hiddenExp.has(e.id))
    .map(e => {
      const overrides = version.bulletOverrides[e.id] || {};
      if (!Object.keys(overrides).length) return e;
      return {
        ...e,
        bullets: e.bullets.map((b, i) => overrides[i] !== undefined ? overrides[i] : b),
      };
    });

  const skills = profile.skills.filter(s => !hiddenSkill.has(s.id));

  const summary = version.summaryOverride !== null
    ? version.summaryOverride
    : profile.personal.summary;

  return {
    personal: { ...profile.personal, summary },
    experience,
    education:    profile.education,
    skills,
    certifications: profile.certifications,
    projects:     profile.projects     || [],
    publications: profile.publications || [],
    awards:       profile.awards       || [],
    conferences:  profile.conferences  || [],
    sectionOrder: version.sectionOrder,
  };
}

const INITIAL_PROFILE = {
  personal: { name: "", email: "", phone: "", location: "", website: "", linkedin: "", summary: "" },
  experience: [],
  education: [],
  skills: [],
  certifications: [],
  // CV-only sections — always empty arrays; only shown when in sectionOrder
  projects:     [],   // { id, title, role, dates, url, description, bullets[] }
  publications: [],   // { id, title, venue, date, url, description }
  awards:       [],   // { id, title, issuer, date, description }
  conferences:  [],   // { id, title, role, date, location }
};

// ── THEMES ───────────────────────────────────────────────────────────────────
const THEMES = [
  {
    id: "classic", label: "Classic", safe: true,
    css: `
      .theme-classic { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #1a1a1a; }
      .theme-classic .rv-name { font-family: Georgia,'Times New Roman',serif; font-size: 22pt; font-weight:700; color:#1a1a1a; line-height:1.15; margin-bottom:3px; }
      .theme-classic .rv-contact { color:#333; font-size:8.5pt; gap:3px 12px; margin-bottom:5px; }
      .theme-classic .rv-divider { height:1px; background:#1a1a1a; margin:7px 0 11px; }
      .theme-classic .rv-section-title { font-family:Arial,sans-serif; font-size:10pt; font-weight:700; color:#1a1a1a; text-transform:uppercase; letter-spacing:.08em; border-bottom:1.5px solid #1a1a1a; padding-bottom:2px; margin:14px 0 7px; }
      .theme-classic .rv-entry { margin-bottom:10px; }
      .theme-classic .rv-entry-title { font-weight:700; font-size:10pt; }
      .theme-classic .rv-entry-sub { font-style:italic; color:#444; font-size:9pt; }
      .theme-classic .rv-entry-date { font-size:8.5pt; color:#555; }
      .theme-classic .rv-bullets { margin-left:16px; padding-left:14px; list-style-type:disc; }
      .theme-classic .rv-bullets li { font-size:9.5pt; line-height:1.5; color:#1a1a1a; margin-bottom:1px; }
      .theme-classic .rv-skill-tag { background:#f0f0f0; border-radius:2px; padding:2px 8px; font-size:8.5pt; color:#1a1a1a; }
      .theme-classic .rv-cert { font-size:9.5pt; border-bottom-color:#ccc; }
      .theme-classic .rv-summary { font-size:9.5pt; line-height:1.55; color:#1a1a1a; }
    `
  },
  {
    id: "minimal", label: "Minimal", safe: true,
    fonts: "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&display=swap",
    css: `
      .theme-minimal { font-family:'Inter',system-ui,sans-serif; font-size:9.5pt; color:#222; }
      .theme-minimal .rv-name { font-family:'Inter',system-ui,sans-serif; font-size:26pt; font-weight:300; color:#111; letter-spacing:-.5px; margin-bottom:6px; line-height:1.1; }
      .theme-minimal .rv-contact { color:#666; font-size:8pt; gap:3px 14px; margin-bottom:8px; }
      .theme-minimal .rv-divider { height:1px; background:#e5e7eb; margin:7px 0 14px; }
      .theme-minimal .rv-section-title { font-size:7.5pt; font-weight:600; color:#2563eb; text-transform:uppercase; letter-spacing:.15em; border-bottom:none; border-left:2px solid #2563eb; padding:0 0 0 8px; margin:18px 0 9px; }
      .theme-minimal .rv-entry { margin-bottom:13px; }
      .theme-minimal .rv-entry-title { font-weight:500; font-size:10pt; color:#111; }
      .theme-minimal .rv-entry-sub { color:#666; font-size:9pt; margin-top:1px; }
      .theme-minimal .rv-entry-date { font-size:8pt; color:#999; }
      .theme-minimal .rv-bullets { margin-left:14px; padding-left:14px; list-style-type:disc; }
      .theme-minimal .rv-bullets li { font-size:9pt; line-height:1.6; color:#333; margin-bottom:2px; }
      .theme-minimal .rv-skill-tag { background:none; border:1px solid #d1d5db; border-radius:3px; padding:2px 8px; font-size:8pt; color:#555; }
      .theme-minimal .rv-cert { font-size:9pt; border-bottom-color:#e5e7eb; }
      .theme-minimal .rv-summary { font-size:9pt; line-height:1.65; color:#444; }
    `
  },
  {
    id: "executive", label: "Executive", safe: false,
    fonts: "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;600;700&family=Lato:wght@300;400;700&display=swap",
    css: `
      .theme-executive { font-family:'Lato',Georgia,serif; font-size:10pt; color:#1c1917; }
      .theme-executive .rv-name { font-family:'Cormorant Garamond',Georgia,serif; font-size:34pt; font-weight:600; color:#1c1917; letter-spacing:.5px; line-height:1; margin-bottom:4px; }
      .theme-executive .rv-contact { color:#6b5e52; font-size:8pt; letter-spacing:.04em; gap:3px 16px; margin-bottom:5px; }
      .theme-executive .rv-divider { height:0; border:none; border-top:1px solid #a07848; margin:9px 0 12px; background:none; }
      .theme-executive .rv-section-title { font-family:'Cormorant Garamond',Georgia,serif; font-size:14pt; font-weight:700; color:#1c1917; border-bottom:1px solid #a07848; padding-bottom:2px; margin:17px 0 9px; text-transform:none; }
      .theme-executive .rv-entry { margin-bottom:12px; }
      .theme-executive .rv-entry-title { font-weight:700; font-size:10.5pt; color:#1c1917; }
      .theme-executive .rv-entry-sub { font-size:9.5pt; color:#6b5e52; }
      .theme-executive .rv-entry-date { font-size:8.5pt; color:#a07848; }
      .theme-executive .rv-bullets { margin-left:14px; padding-left:14px; list-style-type:disc; }
      .theme-executive .rv-bullets li { font-size:9.5pt; line-height:1.55; color:#2c2520; margin-bottom:2px; }
      .theme-executive .rv-skill-tag { background:none; border:1px solid #c8b89a; border-radius:2px; padding:2px 9px; font-size:8.5pt; color:#5c4e3d; }
      .theme-executive .rv-cert { font-size:9.5pt; border-bottom-color:#e8ddd0; }
      .theme-executive .rv-summary { font-size:10pt; line-height:1.6; color:#2c2520; font-style:italic; }
    `
  },
  {
    id: "compact", label: "Compact ATS", safe: true,
    css: `
      .theme-compact { font-family:Arial,Helvetica,sans-serif; font-size:9pt; color:#000; line-height:1.3; }
      .theme-compact .rv-name { font-size:16pt; font-weight:700; color:#000; margin-bottom:2px; line-height:1.2; }
      .theme-compact .rv-contact { color:#222; font-size:7.5pt; gap:2px 10px; margin-bottom:3px; }
      .theme-compact .rv-divider { height:1px; background:#000; margin:4px 0 6px; }
      .theme-compact .rv-section-title { font-size:9pt; font-weight:700; color:#000; text-transform:uppercase; letter-spacing:.06em; border-bottom:1px solid #000; padding-bottom:1px; margin:9px 0 4px; }
      .theme-compact .rv-entry { margin-bottom:6px; }
      .theme-compact .rv-entry-title { font-weight:700; font-size:9pt; }
      .theme-compact .rv-entry-sub { font-size:8.5pt; color:#333; margin-top:0; }
      .theme-compact .rv-entry-date { font-size:8pt; color:#333; }
      .theme-compact .rv-bullets { margin-left:12px; padding-left:12px; list-style-type:disc; }
      .theme-compact .rv-bullets li { font-size:8.5pt; line-height:1.35; color:#000; margin-bottom:1px; }
      .theme-compact .rv-skill-section { gap:3px; }
      .theme-compact .rv-skill-tag { background:none; border:none; padding:0; font-size:8.5pt; color:#000; border-radius:0; }
      .theme-compact .rv-skill-tag::after { content:" · "; color:#888; }
      .theme-compact .rv-skill-tag:last-child::after { content:""; }
      .theme-compact .rv-cert { font-size:8.5pt; padding:2px 0; border-bottom-color:#ddd; }
      .theme-compact .rv-summary { font-size:8.5pt; line-height:1.4; color:#000; }
    `
  },
  {
    id: "creative", label: "Creative", safe: false,
    fonts: "https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=DM+Sans:wght@300;400;500;600&display=swap",
    css: `
      .theme-creative { font-family:'DM Sans',system-ui,sans-serif; font-size:9.5pt; color:#1a1a2e; }
      .theme-creative .rv-name { font-family:'DM Serif Display',Georgia,serif; font-size:30pt; font-weight:400; color:#1a1a2e; letter-spacing:-.3px; line-height:1.05; margin-bottom:5px; }
      .theme-creative .rv-contact { color:#666; font-size:8pt; gap:3px 12px; margin-bottom:6px; }
      .theme-creative .rv-divider { display:none; }
      .theme-creative .rv-section-title { font-size:8pt; font-weight:600; color:#b84a24; text-transform:uppercase; letter-spacing:.18em; border-bottom:none; padding-bottom:0; margin:17px 0 8px; display:flex; align-items:center; gap:8px; }
      .theme-creative .rv-section-title::after { content:''; flex:1; height:1px; background:#e8d5cc; }
      .theme-creative .rv-entry { margin-bottom:12px; }
      .theme-creative .rv-entry-title { font-weight:600; font-size:10pt; color:#1a1a2e; }
      .theme-creative .rv-entry-sub { font-size:9pt; color:#888; font-weight:300; }
      .theme-creative .rv-entry-date { font-size:8pt; color:#b84a24; font-weight:500; }
      .theme-creative .rv-bullets { margin-left:14px; padding-left:14px; list-style-type:disc; }
      .theme-creative .rv-bullets li { font-size:9pt; line-height:1.6; color:#333; margin-bottom:2px; }
      .theme-creative .rv-skill-section { gap:5px; }
      .theme-creative .rv-skill-tag { background:#fdf0eb; border-radius:99px; padding:2px 10px; font-size:8pt; color:#b84a24; font-weight:500; }
      .theme-creative .rv-cert { font-size:9pt; border-bottom-color:#e8d5cc; }
      .theme-creative .rv-summary { font-size:9.5pt; line-height:1.65; color:#444; }
    `
  },
];

const THEME_MAP = Object.fromEntries(THEMES.map(t => [t.id, t]));

// ── STYLES ────────────────────────────────────────────────────────────────────
const buildStyle = () => {
  const fontImports = THEMES.filter(t => t.fonts).map(t => `@import url('${t.fonts}');`).join("\n");
  const themeCss = THEMES.map(t => t.css).join("\n");
  return `
  @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700&family=DM+Sans:wght@300;400;500;600&display=swap');
  ${fontImports}

  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --ink: #0f0e0c; --paper: #faf8f5; --cream: #f2ede6; --rule: #d9d1c5;
    --accent: #b84a24; --accent-light: #f5e8e2; --muted: #7a7268; --white: #ffffff;
    --shadow-lg: 0 8px 32px rgba(0,0,0,0.12);
  }
  body { font-family:'DM Sans',sans-serif; background:var(--cream); color:var(--ink); }

  /* ── APP LAYOUT ── */
  .app { display:grid; grid-template-columns:420px 1fr; min-height:100vh; }
  @media (max-width:900px) { .app { grid-template-columns:1fr; } }

  /* ── LEFT: EDITOR ── */
  .editor { background:var(--white); border-right:1px solid var(--rule); display:flex; flex-direction:column; height:100vh; overflow:hidden; position:sticky; top:0; }
  .editor-header { padding:16px 20px 0; border-bottom:1px solid var(--rule); flex-shrink:0; }
  .editor-header h1 { font-family:'Playfair Display',serif; font-size:1.3rem; color:var(--ink); }
  .editor-header p { font-size:0.72rem; color:var(--muted); margin-top:1px; margin-bottom:12px; }
  .tabs { display:flex; overflow-x:auto; }
  .tab { padding:8px 12px; font-size:0.78rem; font-weight:500; color:var(--muted); background:none; border:none; border-bottom:2px solid transparent; cursor:pointer; white-space:nowrap; transition:all .15s; }
  .tab:hover { color:var(--ink); }
  .tab.active { color:var(--accent); border-bottom-color:var(--accent); }
  .editor-body { flex:1; overflow-y:auto; padding:16px 20px; }

  /* ── FORM ── */
  .field-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  .field-full { grid-column:1/-1; }
  .sf-field { display:flex; flex-direction:column; gap:4px; }
  .sf-label { font-size:0.68rem; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:var(--muted); }
  .sf-input-wrap { position:relative; }
  .sf-input { width:100%; padding:8px 32px 8px 10px; font-family:'DM Sans',sans-serif; font-size:0.83rem; border:1.5px solid var(--rule); border-radius:6px; background:var(--paper); color:var(--ink); transition:border-color .15s,box-shadow .15s; outline:none; resize:none; }
  .sf-input:focus { border-color:var(--accent); box-shadow:0 0 0 3px var(--accent-light); }
  .sf-input.sf-listening { border-color:#f97316; box-shadow:0 0 0 3px rgba(249,115,22,.15); }
  .sf-textarea { min-height:80px; }
  .sf-mic { position:absolute; right:7px; top:50%; transform:translateY(-50%); background:none; border:none; cursor:pointer; color:var(--muted); padding:3px; border-radius:4px; display:flex; align-items:center; transition:color .15s; }
  .sf-mic.sf-mic-textarea { top:9px; transform:none; }
  .sf-mic:hover { color:var(--accent); }
  .sf-mic.sf-mic-active { color:#f97316; }
  .sf-pulse { position:absolute; width:7px; height:7px; border-radius:50%; background:#f97316; top:-2px; right:-2px; animation:pulse 1s infinite; }
  @keyframes pulse { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:.5;transform:scale(1.4)} }

  /* ── BUTTONS ── */
  .btn { padding:6px 13px; border-radius:6px; font-size:0.78rem; font-weight:500; cursor:pointer; border:none; transition:all .15s; font-family:'DM Sans',sans-serif; }
  .btn-primary { background:var(--accent); color:white; }
  .btn-primary:hover { background:#9d3d1c; }
  .btn-outline { background:none; border:1.5px solid var(--rule); color:var(--ink); }
  .btn-outline:hover { border-color:var(--accent); color:var(--accent); }
  .btn-ghost { background:none; border:none; color:var(--muted); font-size:0.78rem; cursor:pointer; padding:3px 7px; border-radius:4px; font-family:'DM Sans',sans-serif; }
  .btn-ghost:hover { background:var(--cream); color:var(--ink); }
  .btn-danger { background:none; border:1.5px solid #fca5a5; color:#dc2626; font-size:0.75rem; padding:4px 9px; border-radius:5px; cursor:pointer; font-family:'DM Sans',sans-serif; }
  .btn-danger:hover { background:#fef2f2; }
  .ai-btn { padding:4px 11px; border-radius:5px; font-size:0.75rem; font-weight:500; cursor:pointer; background:linear-gradient(135deg,#7c3aed,#b84a24); color:white; border:none; font-family:'DM Sans',sans-serif; transition:opacity .15s; }
  .ai-btn:disabled { opacity:.6; cursor:wait; }

  /* ── SECTION CARDS (editor) ── */
  .section-card { background:var(--paper); border:1px solid var(--rule); border-radius:8px; padding:14px; margin-bottom:10px; }
  .section-card-header { display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; }
  .section-card-header h4 { font-size:0.82rem; font-weight:600; color:var(--ink); }
  .section-inner-grid { display:grid; grid-template-columns:1fr 1fr; gap:9px; }
  .section-inner-grid .field-full { grid-column:1/-1; }
  .add-btn { display:flex; align-items:center; gap:5px; padding:8px 12px; border:1.5px dashed var(--rule); border-radius:6px; background:none; color:var(--muted); font-size:0.78rem; cursor:pointer; width:100%; justify-content:center; transition:all .15s; font-family:'DM Sans',sans-serif; }
  .add-btn:hover { border-color:var(--accent); color:var(--accent); background:var(--accent-light); }
  .bullet-row { display:flex; gap:5px; align-items:flex-start; margin-bottom:5px; }
  .bullet-row input { flex:1; padding:6px 9px; border:1.5px solid var(--rule); border-radius:5px; font-size:0.79rem; font-family:'DM Sans',sans-serif; background:var(--white); outline:none; }
  .bullet-row input:focus { border-color:var(--accent); }
  .bullet-rm { background:none; border:none; cursor:pointer; color:var(--muted); font-size:1rem; padding:3px; border-radius:3px; line-height:1; }
  .bullet-rm:hover { color:#dc2626; background:#fef2f2; }
  .bullets-header { display:flex; justify-content:space-between; align-items:center; margin:9px 0 5px; }
  .bullets-label { font-size:0.68rem; font-weight:600; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); }

  /* ── SKILLS (editor) ── */
  .skill-chips { display:flex; flex-wrap:wrap; gap:5px; margin-bottom:9px; }
  .skill-chip { display:flex; align-items:center; gap:4px; padding:3px 9px; background:var(--ink); color:white; border-radius:99px; font-size:0.74rem; }
  .skill-chip button { background:none; border:none; color:rgba(255,255,255,.6); cursor:pointer; font-size:.9rem; line-height:1; padding:0; }
  .skill-chip button:hover { color:white; }
  .skill-add-row { display:flex; gap:7px; }
  .skill-add-row input { flex:1; padding:6px 9px; border:1.5px solid var(--rule); border-radius:6px; font-size:0.82rem; font-family:'DM Sans',sans-serif; background:var(--paper); outline:none; }
  .skill-add-row input:focus { border-color:var(--accent); }

  /* ── RIGHT: VERSIONS + PREVIEW ── */
  .preview-panel { display:flex; flex-direction:column; height:100vh; overflow:hidden; }
  .versions-bar { background:var(--white); border-bottom:1px solid var(--rule); padding:10px 20px; flex-shrink:0; }
  .versions-row { display:flex; align-items:center; gap:8px; overflow-x:auto; padding-bottom:2px; }
  .version-tab { display:flex; align-items:center; gap:5px; padding:5px 10px; border-radius:6px; border:1.5px solid var(--rule); background:var(--white); font-family:'DM Sans',sans-serif; font-size:0.75rem; font-weight:500; color:var(--muted); cursor:pointer; white-space:nowrap; transition:all .15s; flex-shrink:0; }
  .version-tab:hover { border-color:var(--accent); color:var(--ink); }
  .version-tab.active { border-color:var(--accent); background:var(--accent-light); color:var(--accent); }
  .version-tab-dot { width:7px; height:7px; border-radius:50%; background:var(--muted); flex-shrink:0; }
  .version-tab.active .version-tab-dot { background:var(--accent); }
  .version-add-btn { padding:5px 10px; border-radius:6px; border:1.5px dashed var(--rule); background:none; color:var(--muted); font-size:0.74rem; cursor:pointer; font-family:'DM Sans',sans-serif; flex-shrink:0; transition:all .15s; white-space:nowrap; }
  .version-add-btn:hover { border-color:var(--accent); color:var(--accent); background:var(--accent-light); }

  .preview-scroll { flex:1; overflow-y:auto; padding:24px 20px; background:var(--cream); }

  /* ── PREVIEW TOOLBAR (per-version controls) ── */
  .preview-toolbar { max-width:680px; margin:0 auto 12px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; }
  .preview-label { font-size:0.72rem; font-weight:600; text-transform:uppercase; letter-spacing:.1em; color:var(--muted); }
  .toolbar-right { display:flex; align-items:center; gap:7px; flex-wrap:wrap; }

  /* ── VERSION EDITOR PANEL ── */
  .version-editor { max-width:680px; margin:0 auto 16px; background:var(--white); border:1px solid var(--rule); border-radius:10px; overflow:hidden; }
  .version-editor-header { display:flex; align-items:center; justify-content:space-between; padding:10px 14px; border-bottom:1px solid var(--rule); background:var(--paper); }
  .version-editor-title { font-size:0.78rem; font-weight:600; color:var(--ink); }
  .version-editor-body { padding:14px; display:flex; flex-direction:column; gap:12px; }
  .ve-section { display:flex; flex-direction:column; gap:6px; }
  .ve-label { font-size:0.68rem; font-weight:700; text-transform:uppercase; letter-spacing:.07em; color:var(--muted); }
  .ve-name-row { display:flex; gap:7px; align-items:center; }
  .ve-name-row input { flex:1; padding:6px 9px; border:1.5px solid var(--rule); border-radius:5px; font-size:0.82rem; font-family:'DM Sans',sans-serif; outline:none; }
  .ve-name-row input:focus { border-color:var(--accent); }

  /* theme picker in version editor */
  .ve-theme-row { display:flex; gap:5px; flex-wrap:wrap; }
  .ve-theme-btn { padding:4px 9px; border-radius:5px; border:1.5px solid var(--rule); background:var(--white); font-size:0.72rem; font-weight:500; color:var(--muted); cursor:pointer; font-family:'DM Sans',sans-serif; transition:all .15s; }
  .ve-theme-btn:hover { border-color:var(--accent); color:var(--ink); }
  .ve-theme-btn.active { border-color:var(--accent); background:var(--accent-light); color:var(--accent); }
  .ve-safe-badge { font-size:0.52rem; font-weight:700; letter-spacing:.04em; text-transform:uppercase; color:#166534; background:#dcfce7; border-radius:3px; padding:1px 4px; margin-left:4px; }

  /* section order */
  .ve-section-order { display:flex; flex-wrap:wrap; gap:5px; }
  .ve-sec-chip { display:flex; align-items:center; gap:5px; padding:4px 8px; border-radius:5px; border:1.5px solid var(--rule); background:var(--paper); font-size:0.72rem; font-weight:500; color:var(--ink); cursor:default; }
  .ve-sec-chip.hidden-sec { opacity:.4; text-decoration:line-through; }
  .ve-sec-chip button { background:none; border:none; cursor:pointer; padding:0; color:var(--muted); font-size:0.8rem; line-height:1; }
  .ve-sec-chip button:hover { color:var(--accent); }
  .ve-reorder-btns { display:flex; gap:2px; }
  .ve-reorder-btn { background:none; border:none; cursor:pointer; color:var(--muted); padding:0 2px; font-size:0.7rem; }
  .ve-reorder-btn:hover { color:var(--ink); }

  /* job/skill toggles */
  .ve-toggle-list { display:flex; flex-direction:column; gap:4px; }
  .ve-toggle-row { display:flex; align-items:center; justify-content:space-between; padding:5px 8px; border-radius:5px; background:var(--paper); font-size:0.78rem; }
  .ve-toggle-row.hidden-item { opacity:.45; }
  .ve-toggle-name { color:var(--ink); flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ve-toggle-sub { font-size:0.68rem; color:var(--muted); margin-left:4px; }
  .toggle-switch { position:relative; width:30px; height:17px; flex-shrink:0; }
  .toggle-switch input { opacity:0; width:0; height:0; }
  .toggle-slider { position:absolute; inset:0; background:#d1d5db; border-radius:99px; cursor:pointer; transition:background .2s; }
  .toggle-slider::before { content:''; position:absolute; width:13px; height:13px; left:2px; top:2px; background:white; border-radius:50%; transition:transform .2s; }
  .toggle-switch input:checked + .toggle-slider { background:var(--accent); }
  .toggle-switch input:checked + .toggle-slider::before { transform:translateX(13px); }

  /* summary override */
  .ve-summary-wrap { position:relative; }
  .ve-summary-wrap textarea { width:100%; padding:7px 10px; border:1.5px solid var(--rule); border-radius:5px; font-size:0.8rem; font-family:'DM Sans',sans-serif; outline:none; resize:none; }
  .ve-summary-wrap textarea:focus { border-color:var(--accent); }
  .ve-summary-controls { display:flex; gap:6px; margin-top:4px; }

  /* bullet overrides */
  .ve-bullet-list { display:flex; flex-direction:column; gap:6px; }
  .ve-bullet-exp { border:1px solid var(--rule); border-radius:6px; overflow:hidden; }
  .ve-bullet-exp-header { padding:6px 10px; background:var(--paper); font-size:0.75rem; font-weight:600; color:var(--ink); display:flex; justify-content:space-between; align-items:center; }
  .ve-bullet-exp-body { padding:8px 10px; display:flex; flex-direction:column; gap:5px; }
  .ve-bullet-item { display:flex; gap:5px; align-items:flex-start; }
  .ve-bullet-item input { flex:1; padding:5px 8px; border:1.5px solid var(--rule); border-radius:4px; font-size:0.78rem; font-family:'DM Sans',sans-serif; outline:none; }
  .ve-bullet-item input:focus { border-color:var(--accent); }
  .ve-bullet-item input.overridden { border-color:#7c3aed; background:#f5f3ff; }
  .ve-bullet-reset { background:none; border:none; cursor:pointer; color:#7c3aed; font-size:0.68rem; padding:2px 5px; border-radius:3px; white-space:nowrap; font-family:'DM Sans',sans-serif; }
  .ve-bullet-reset:hover { background:#f5f3ff; }

  /* ── RESUME PAPER (screen) ── */
  .preview-paper { background:white; max-width:680px; margin:0 auto; padding:48px 52px; box-shadow:var(--shadow-lg); font-family:'DM Sans',sans-serif; font-size:10pt; color:#1a1a1a; min-height:1000px; }

  /* ── BASE RESUME TYPOGRAPHY ── */
  .rv-name { font-family:'Playfair Display',serif; font-size:28pt; font-weight:700; color:#0f0e0c; line-height:1.1; margin-bottom:4px; }
  .rv-contact { display:flex; flex-wrap:wrap; gap:4px 14px; font-size:8.5pt; color:#555; margin-bottom:6px; }
  .rv-contact span { display:flex; align-items:center; gap:3px; }
  .rv-divider { height:1px; background:#0f0e0c; margin:12px 0 14px; }
  .rv-summary { font-size:9.5pt; line-height:1.6; color:#333; margin-bottom:4px; }
  .rv-section-title { font-family:'Playfair Display',serif; font-size:13pt; font-weight:700; color:#0f0e0c; border-bottom:1.5px solid #0f0e0c; padding-bottom:3px; margin:18px 0 10px; letter-spacing:.01em; }
  .rv-entry { margin-bottom:12px; }
  .rv-entry-header { display:flex; justify-content:space-between; align-items:baseline; }
  .rv-entry-title { font-size:10.5pt; font-weight:600; color:#0f0e0c; }
  .rv-entry-sub { font-size:9.5pt; color:#444; margin-top:1px; }
  .rv-entry-date { font-size:8.5pt; color:#777; white-space:nowrap; margin-left:8px; }
  .rv-bullets { margin:5px 0 0 14px; padding-left:14px; list-style-type:disc; }
  .rv-bullets li { font-size:9.5pt; line-height:1.55; color:#333; margin-bottom:2px; }
  .rv-skill-section { display:flex; flex-wrap:wrap; gap:6px; }
  .rv-skill-tag { background:#f0ece6; border-radius:3px; padding:3px 9px; font-size:8.5pt; color:#333; }
  .rv-cert { display:flex; justify-content:space-between; font-size:9.5pt; padding:3px 0; border-bottom:1px dotted #ddd; }
  .rv-empty { color:#bbb; font-size:9pt; font-style:italic; text-align:center; padding:40px 0; }

  /* ── CV-ONLY SECTION STYLES ── */
  .rv-cv-entry { margin-bottom:14px; }
  .rv-cv-entry-header { display:flex; justify-content:space-between; align-items:baseline; gap:8px; }
  .rv-cv-title { font-size:10.5pt; font-weight:600; color:#0f0e0c; }
  .rv-cv-sub { font-size:9pt; color:#555; margin-top:1px; }
  .rv-cv-date { font-size:8.5pt; color:#777; white-space:nowrap; }
  .rv-cv-desc { font-size:9pt; line-height:1.55; color:#333; margin-top:3px; }
  .rv-cv-url { font-size:8pt; color:#2563eb; margin-top:2px; }
  /* CV paper: no artificial height cap in screen view */
  .preview-paper.is-cv { min-height:auto; }

  /* ── THEME OVERRIDES ── */
  ${themeCss}

  /* ── VOICE BAR ── */
  .voice-bar { padding:9px 20px; border-top:1px solid var(--rule); background:var(--paper); display:flex; gap:7px; align-items:center; flex-shrink:0; }
  .voice-bar input { flex:1; padding:7px 11px; border:1.5px solid var(--rule); border-radius:6px; font-size:0.79rem; font-family:'DM Sans',sans-serif; background:var(--white); outline:none; color:var(--ink); }
  .voice-bar input:focus { border-color:var(--accent); box-shadow:0 0 0 3px var(--accent-light); }
  .voice-bar input.vb-listening { border-color:#f97316; box-shadow:0 0 0 3px rgba(249,115,22,.15); }
  .vb-mic { position:relative; display:flex; align-items:center; justify-content:center; width:32px; height:32px; border-radius:50%; border:1.5px solid var(--rule); background:var(--white); cursor:pointer; color:var(--muted); flex-shrink:0; transition:all .15s; }
  .vb-mic:hover { border-color:var(--accent); color:var(--accent); }
  .vb-mic.vb-mic-active { border-color:#f97316; color:#f97316; background:rgba(249,115,22,.08); }
  .vb-send { padding:6px 13px; border-radius:6px; font-size:0.78rem; font-weight:500; background:var(--accent); color:white; border:none; cursor:pointer; font-family:'DM Sans',sans-serif; flex-shrink:0; transition:background .15s; }
  .vb-send:hover { background:#9d3d1c; }
  .vb-send:disabled { opacity:.5; cursor:wait; }
  .vb-feedback { padding:5px 20px 7px; font-size:0.72rem; min-height:20px; }
  .vb-feedback.ok { color:#16a34a; }
  .vb-feedback.err { color:#dc2626; }
  .vb-feedback.ask { color:#7c3aed; }
  .vb-feedback.info { color:var(--muted); }

  /* ── MISC ── */
  .tab-content { display:flex; flex-direction:column; gap:10px; }
  .mt { margin-top:8px; }
  .row { display:flex; gap:7px; align-items:center; }
  .spacer { flex:1; }

  /* ── AUTOSAVE INDICATOR ── */
  .save-status { display:flex; align-items:center; gap:5px; font-size:0.68rem; font-weight:500; transition:opacity .4s; }
  .save-status.idle    { opacity:0; }
  .save-status.saving  { opacity:1; color:#f97316; }
  .save-status.saved   { opacity:1; color:#16a34a; }
  .save-dot { width:6px; height:6px; border-radius:50%; background:currentColor; }
  .save-status.saving .save-dot { animation:pulse 0.9s infinite; }


  /* ── TOAST NOTIFICATIONS ── */
  .toast-root { position:fixed; bottom:24px; left:50%; transform:translateX(-50%); z-index:1000; display:flex; flex-direction:column; align-items:center; gap:8px; pointer-events:none; }
  .toast { pointer-events:auto; display:flex; align-items:center; gap:10px; padding:10px 16px; border-radius:9px; font-size:0.82rem; font-family:'DM Sans',sans-serif; font-weight:500; box-shadow:0 4px 20px rgba(0,0,0,.22); min-width:220px; max-width:420px; animation:toast-in .18s ease; }
  @keyframes toast-in { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
  .toast.toast-exiting { animation:toast-out .2s ease forwards; }
  @keyframes toast-out { to{opacity:0;transform:translateY(6px)} }
  .toast.info    { background:#1e293b; color:#f8fafc; }
  .toast.success { background:#14532d; color:#dcfce7; }
  .toast.warn    { background:#78350f; color:#fef3c7; }
  .toast.error   { background:#7f1d1d; color:#fee2e2; }
  .toast-close { background:none; border:none; cursor:pointer; color:inherit; opacity:.65; font-size:1rem; line-height:1; padding:0 0 0 4px; flex-shrink:0; }
  .toast-close:hover { opacity:1; }

  /* ── RESTORE PROMPT ── */
  .restore-overlay { position:fixed; inset:0; background:rgba(15,14,12,0.55); z-index:400; display:flex; align-items:center; justify-content:center; padding:20px; }
  .restore-card { background:var(--white); border-radius:14px; max-width:420px; width:100%; padding:28px; box-shadow:0 20px 60px rgba(0,0,0,0.22); }
  .restore-icon { font-size:2rem; margin-bottom:10px; }
  .restore-title { font-family:'Playfair Display',serif; font-size:1.15rem; color:var(--ink); margin-bottom:6px; }
  .restore-sub { font-size:0.82rem; color:var(--muted); line-height:1.5; margin-bottom:20px; }
  .restore-actions { display:flex; gap:10px; }
  .restore-btn-primary { flex:1; padding:9px 0; border-radius:7px; background:var(--accent); color:white; border:none; font-size:0.85rem; font-weight:600; cursor:pointer; font-family:'DM Sans',sans-serif; transition:background .15s; }
  .restore-btn-primary:hover { background:#9d3d1c; }
  .restore-btn-ghost { flex:1; padding:9px 0; border-radius:7px; background:none; border:1.5px solid var(--rule); color:var(--muted); font-size:0.82rem; cursor:pointer; font-family:'DM Sans',sans-serif; transition:all .15s; }
  .restore-btn-ghost:hover { border-color:var(--accent); color:var(--accent); }


  /* ── GUIDED VOICE MODE ── */
  .guided-overlay { position:fixed; inset:0; background:rgba(15,14,12,0.72); z-index:100; display:flex; align-items:center; justify-content:center; padding:20px; }
  .guided-card { background:var(--white); border-radius:16px; width:100%; max-width:520px; box-shadow:0 24px 64px rgba(0,0,0,0.28); overflow:hidden; }
  .guided-header { padding:18px 22px 14px; border-bottom:1px solid var(--rule); display:flex; align-items:center; justify-content:space-between; }
  .guided-title { font-family:'Playfair Display',serif; font-size:1.15rem; color:var(--ink); }
  .guided-step-badge { font-size:0.68rem; font-weight:600; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); background:var(--paper); padding:3px 8px; border-radius:99px; border:1px solid var(--rule); }
  .guided-body { padding:22px; }
  .guided-question { font-size:1.05rem; color:var(--ink); line-height:1.5; margin-bottom:18px; font-weight:500; }
  .guided-hint { font-size:0.78rem; color:var(--muted); margin-bottom:16px; margin-top:-12px; }
  .guided-input-row { display:flex; gap:8px; align-items:center; }
  .guided-input { flex:1; padding:10px 14px; border:1.5px solid var(--rule); border-radius:8px; font-size:0.92rem; font-family:'DM Sans',sans-serif; outline:none; color:var(--ink); background:var(--paper); transition:border-color .15s,box-shadow .15s; }
  .guided-input:focus { border-color:var(--accent); box-shadow:0 0 0 3px var(--accent-light); }
  .guided-input.gv-listening { border-color:#f97316; box-shadow:0 0 0 3px rgba(249,115,22,.15); animation:gvpulse 1.2s ease-in-out infinite; }
  @keyframes gvpulse { 0%,100%{box-shadow:0 0 0 3px rgba(249,115,22,.15)} 50%{box-shadow:0 0 0 6px rgba(249,115,22,.08)} }
  .guided-mic-btn { width:40px; height:40px; border-radius:50%; border:1.5px solid var(--rule); background:var(--white); cursor:pointer; display:flex; align-items:center; justify-content:center; color:var(--muted); transition:all .15s; flex-shrink:0; position:relative; }
  .guided-mic-btn:hover { border-color:var(--accent); color:var(--accent); }
  .guided-mic-btn.gv-listening { border-color:#f97316; color:#f97316; background:rgba(249,115,22,.08); }
  .guided-mic-btn:disabled { opacity:0.35; cursor:not-allowed; }
  .guided-footer { display:flex; align-items:center; justify-content:space-between; padding:14px 22px 18px; gap:10px; }
  .guided-progress { display:flex; gap:4px; }
  .guided-dot { width:6px; height:6px; border-radius:50%; background:var(--rule); transition:background .2s; }
  .guided-dot.done { background:var(--accent); }
  .guided-dot.current { background:var(--accent); box-shadow:0 0 0 2px var(--accent-light); }
  .guided-actions { display:flex; gap:8px; }
  .guided-skip { background:none; border:none; color:var(--muted); font-size:0.78rem; cursor:pointer; font-family:'DM Sans',sans-serif; padding:6px 10px; border-radius:5px; }
  .guided-skip:hover { color:var(--ink); background:var(--paper); }
  .guided-next { padding:8px 18px; border-radius:7px; background:var(--accent); color:white; border:none; font-size:0.85rem; font-weight:600; cursor:pointer; font-family:'DM Sans',sans-serif; transition:background .15s; }
  .guided-next:hover { background:#9d3d1c; }
  .guided-next:disabled { opacity:.5; cursor:wait; }
  .guided-confirmation { font-size:0.8rem; color:#16a34a; background:#f0fdf4; border-radius:6px; padding:8px 12px; margin-bottom:14px; display:flex; align-items:center; gap:6px; }
  .guided-error { font-size:0.8rem; color:#dc2626; background:#fef2f2; border-radius:6px; padding:8px 12px; margin-bottom:14px; }
  .guided-done-card { text-align:center; padding:32px 22px; }
  .guided-done-icon { font-size:2.5rem; margin-bottom:12px; }
  .guided-done-title { font-family:'Playfair Display',serif; font-size:1.3rem; color:var(--ink); margin-bottom:8px; }
  .guided-done-sub { font-size:0.85rem; color:var(--muted); }
  /* Start button in editor header area */
  .guided-start-btn { display:flex; align-items:center; gap:6px; padding:6px 13px; border-radius:7px; background:var(--accent); color:white; border:none; font-size:0.78rem; font-weight:600; cursor:pointer; font-family:'DM Sans',sans-serif; transition:background .15s; white-space:nowrap; }
  .guided-start-btn:hover { background:#9d3d1c; }


  /* ── VOICE BAR EXTRAS (pause, TTS toggle, help button) ── */
  .vb-extras { display:flex; gap:4px; align-items:center; }
  .vb-icon-btn { width:28px; height:28px; border-radius:6px; border:1.5px solid var(--rule); background:var(--white); cursor:pointer; display:flex; align-items:center; justify-content:center; color:var(--muted); font-size:0.82rem; line-height:1; transition:all .15s; flex-shrink:0; padding:0; }
  .vb-icon-btn:hover { border-color:var(--accent); color:var(--accent); }
  .vb-icon-btn.active { border-color:var(--accent); background:var(--accent-light); color:var(--accent); }
  .vb-icon-btn.paused { border-color:#f97316; background:rgba(249,115,22,.08); color:#f97316; }

  /* ── PAUSED BANNER ── */
  .vb-paused-banner { padding:5px 20px; font-size:0.72rem; color:#f97316; background:rgba(249,115,22,.06); border-top:1px solid rgba(249,115,22,.2); display:flex; align-items:center; justify-content:space-between; gap:8px; flex-shrink:0; }

  /* ── TTS SPEAKING INDICATOR ── */
  .tts-speaking-dot { display:inline-block; width:7px; height:7px; border-radius:50%; background:#16a34a; margin-right:5px; flex-shrink:0; animation:ttspulse 0.9s ease-in-out infinite; }
  @keyframes ttspulse { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:.4;transform:scale(1.5)} }

  /* ── UNDO TOAST ── */
  .undo-toast { position:fixed; bottom:80px; left:50%; transform:translateX(-50%); background:var(--ink); color:white; padding:8px 16px; border-radius:8px; font-size:0.8rem; display:flex; align-items:center; gap:10px; z-index:300; box-shadow:0 4px 16px rgba(0,0,0,.3); animation:slideup .2s ease; }
  @keyframes slideup { from{transform:translateX(-50%) translateY(10px);opacity:0} to{transform:translateX(-50%) translateY(0);opacity:1} }
  .undo-toast button { background:none; border:1.5px solid rgba(255,255,255,.4); border-radius:4px; color:white; padding:2px 8px; font-size:0.74rem; cursor:pointer; font-family:'DM Sans',sans-serif; }
  .undo-toast button:hover { background:rgba(255,255,255,.15); }

  /* ── HELP PANEL ── */
  .help-overlay { position:fixed; inset:0; background:rgba(15,14,12,0.6); z-index:200; display:flex; align-items:center; justify-content:center; padding:20px; }
  .help-card { background:var(--white); border-radius:14px; width:100%; max-width:560px; max-height:80vh; overflow:hidden; display:flex; flex-direction:column; box-shadow:0 20px 60px rgba(0,0,0,.25); }
  .help-header { padding:16px 20px; border-bottom:1px solid var(--rule); display:flex; align-items:center; justify-content:space-between; flex-shrink:0; }
  .help-header h2 { font-family:'Playfair Display',serif; font-size:1.05rem; color:var(--ink); margin:0; }
  .help-close { background:none; border:none; cursor:pointer; color:var(--muted); font-size:1.1rem; padding:0; line-height:1; transition:color .15s; }
  .help-close:hover { color:var(--ink); }
  .help-body { overflow-y:auto; padding:14px 20px 20px; display:flex; flex-direction:column; gap:16px; }
  .help-section-title { font-size:0.62rem; font-weight:700; text-transform:uppercase; letter-spacing:.1em; color:var(--muted); margin-bottom:6px; }
  .help-table { width:100%; border-collapse:collapse; font-size:0.78rem; }
  .help-table td { padding:5px 8px; vertical-align:top; line-height:1.4; }
  .help-table tr:nth-child(odd) td { background:var(--paper); }
  .help-table tr:first-child td:first-child { border-radius:4px 0 0 0; }
  .help-table tr:first-child td:last-child { border-radius:0 4px 0 0; }
  .help-table td:first-child { font-family:'SFMono-Regular','Consolas','Liberation Mono',monospace; font-size:0.72rem; color:var(--accent); white-space:nowrap; width:60%; }
  .help-table td:last-child { color:var(--muted); width:40%; }

  /* ── CAREER TIMELINE ── */
  .timeline-wrap { max-width:680px; margin:0 auto; font-family:'DM Sans',sans-serif; padding-bottom:40px; }

  /* header */
  .tl-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:20px; flex-wrap:wrap; gap:10px; }
  .tl-name { font-family:'Playfair Display',serif; font-size:1.3rem; color:var(--ink); }
  .tl-legend { display:flex; gap:14px; }
  .tl-legend-item { display:flex; align-items:center; gap:5px; font-size:0.72rem; color:var(--muted); font-weight:500; }
  .tl-legend-dot { width:9px; height:9px; border-radius:50%; flex-shrink:0; }

  /* zoom control */
  .tl-zoom { display:flex; align-items:center; gap:8px; font-size:0.72rem; color:var(--muted); }
  .tl-zoom input[type=range] { width:90px; accent-color:var(--accent); }

  /* year axis */
  .tl-axis { position:relative; margin:0 0 8px; }
  .tl-axis-labels { display:flex; justify-content:space-between; padding:0 0 0 50%; font-size:0.65rem; color:var(--muted); letter-spacing:.04em; }
  .tl-axis-rule { height:1px; background:var(--rule); margin:4px 0 0; }

  /* main layout: stem + two columns */
  .tl-body { display:flex; gap:0; position:relative; }
  .tl-col { flex:1; }  /* positioning now handled inline in CareerTimeline */
  .tl-col-left  { align-items:flex-end; padding-right:24px; }
  .tl-col-right { align-items:flex-start; padding-left:24px; }

  /* vertical stem */
  .tl-stem { width:2px; background:var(--rule); flex-shrink:0; position:relative; align-self:stretch; }
  .tl-stem-cap { position:absolute; left:50%; transform:translateX(-50%); width:10px; height:10px; border-radius:50%; background:var(--rule); }
  .tl-stem-cap.top { top:-5px; }
  .tl-stem-cap.bottom { bottom:-5px; }

  /* year tick marks */
  .tl-tick { position:absolute; left:50%; transform:translateX(-50%); display:flex; align-items:center; }
  .tl-tick-line { width:10px; height:1px; background:var(--rule); }
  .tl-tick-label { font-size:0.6rem; color:var(--muted); white-space:nowrap; position:absolute; left:14px; }

  /* cards */
  .tl-card { border:1.5px solid var(--rule); border-radius:8px; background:var(--white); cursor:pointer; transition:border-color .15s, box-shadow .15s; max-width:280px; width:100%; margin-bottom:12px; position:relative; }
  .tl-card:hover { border-color:var(--accent); box-shadow:0 2px 12px rgba(184,74,36,.12); }
  .tl-card.expanded { border-color:var(--accent); }
  .tl-card-inner { padding:10px 12px; }
  .tl-card-head { display:flex; align-items:flex-start; justify-content:space-between; gap:6px; }
  .tl-card-title { font-size:0.82rem; font-weight:600; color:var(--ink); line-height:1.3; }
  .tl-card-sub { font-size:0.72rem; color:var(--muted); margin-top:2px; }
  .tl-card-dates { font-size:0.65rem; color:var(--muted); white-space:nowrap; flex-shrink:0; }
  .tl-card-type { width:9px; height:9px; border-radius:50%; flex-shrink:0; margin-top:3px; }
  .tl-card-expand { margin-top:8px; padding-top:8px; border-top:1px solid var(--rule); }
  .tl-card-expand ul { margin:0 0 0 14px; padding-left:14px; list-style-type:disc; }
  .tl-card-expand li { font-size:0.75rem; line-height:1.5; color:#444; margin-bottom:2px; }
  .tl-card-expand p { font-size:0.75rem; line-height:1.5; color:#444; margin:0; }
  .tl-expand-hint { font-size:0.65rem; color:var(--muted); margin-top:4px; }

  /* connector dot on stem side */
  .tl-connector { position:absolute; top:16px; width:10px; height:2px; background:var(--rule); }
  .tl-col-left  .tl-connector { right:-24px; }
  .tl-col-right .tl-connector { left:-24px; }
  .tl-connector::after { content:''; position:absolute; top:50%; transform:translateY(-50%); width:8px; height:8px; border-radius:50%; background:var(--white); border:2px solid var(--rule); }
  .tl-col-left  .tl-connector::after { right:-4px; }
  .tl-col-right .tl-connector::after { left:-4px; }

  /* milestone markers (certs, awards) */
  .tl-milestones { max-width:680px; margin:0 auto 0; }
  .tl-milestone-section { margin-top:24px; }
  .tl-milestone-label { font-size:0.65rem; font-weight:700; text-transform:uppercase; letter-spacing:.1em; color:var(--muted); margin-bottom:8px; }
  .tl-milestone-list { display:flex; flex-wrap:wrap; gap:6px; }
  .tl-milestone-chip { display:flex; align-items:center; gap:6px; padding:5px 10px; border:1.5px solid var(--rule); border-radius:6px; background:var(--white); font-size:0.74rem; }
  .tl-milestone-chip-dot { width:7px; height:7px; border-radius:50%; flex-shrink:0; }
  .tl-milestone-name { font-weight:500; color:var(--ink); }
  .tl-milestone-date { color:var(--muted); font-size:0.68rem; }

  /* empty state */
  .tl-empty { text-align:center; padding:60px 20px; color:var(--muted); font-size:0.85rem; }
  .tl-empty-icon { font-size:2.5rem; margin-bottom:10px; }

  /* color palette for track types */
  .tl-color-work   { background:#b84a24; }
  .tl-color-edu    { background:#2563eb; }
  .tl-color-cert   { background:#7c3aed; }
  .tl-color-award  { background:#d97706; }
  .tl-color-project{ background:#059669; }

  /* view toggle in preview toolbar */
  .view-toggle { display:flex; border:1.5px solid var(--rule); border-radius:6px; overflow:hidden; }
  .view-toggle-btn { padding:5px 12px; background:none; border:none; font-size:0.75rem; font-weight:500; color:var(--muted); cursor:pointer; font-family:'DM Sans',sans-serif; transition:all .15s; }
  .view-toggle-btn.active { background:var(--accent); color:white; }
  .view-toggle-btn:not(.active):hover { background:var(--cream); color:var(--ink); }

  /* ── PRINT ── */
  @page { size:8.5in 11in portrait; margin:0; }
  @media print {
    /*
     * 1. Force color/background rendering on everything.
     */
    *, *::before, *::after {
      box-sizing: border-box !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    /*
     * 2. Reset html/body — overflow:visible is critical.
     *    Any overflow:auto/hidden ancestor clips print output to
     *    its screen-time pixel height, silently cutting off content.
     */
    html, body {
      width: 100% !important;
      height: auto !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: visible !important;
      background: #fff !important;
      font-size: 10pt !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    /*
     * 3. Hide all editor chrome.
     *    .vb-paused-banner is a sibling of .voice-bar — hide explicitly.
     *    .restore-overlay and .help-overlay are fixed-position — hide too.
     */
    .editor,
    .versions-bar,
    .timeline-wrap,
    .preview-toolbar,
    .version-editor,
    .vb-feedback,
    .vb-paused-banner,
    .voice-bar,
    .guided-overlay,
    .guided-start-btn,
    .restore-overlay,
    .help-overlay,
    .view-toggle { display: none !important; }

    /*
     * 4. Collapse the app grid to a single block column.
     */
    .app {
      display: block !important;
      width: 100% !important;
      min-height: 0 !important;
      height: auto !important;
      overflow: visible !important;
    }

    /*
     * 5. preview-panel: the screen CSS gives this height:100vh and
     *    overflow:hidden (via flex column). Both must be undone.
     *    overflow:visible is the critical fix — without it the panel
     *    clips its children to one viewport height during print.
     */
    .preview-panel {
      display: block !important;
      width: 100% !important;
      height: auto !important;
      min-height: 0 !important;
      overflow: visible !important;
    }

    /*
     * 6. preview-scroll: screen CSS gives overflow-y:auto which also
     *    creates a clipping context. Reset fully.
     */
    .preview-scroll {
      display: block !important;
      width: 100% !important;
      height: auto !important;
      min-height: 0 !important;
      padding: 0 !important;
      margin: 0 !important;
      overflow: visible !important;
      background: #fff !important;
    }

    /*
     * 7. The resume paper — becomes the printed page.
     *    Width exactly matches @page size with margin:0.
     *    padding:0.5in provides the content margin.
     */
    .preview-paper {
      width: 8.5in !important;
      min-height: 0 !important;
      max-width: none !important;
      padding: 0.5in !important;
      margin: 0 !important;
      box-shadow: none !important;
      border: none !important;
      border-radius: 0 !important;
      overflow: visible !important;
      background: #fff !important;
      font-size: 10pt !important;
      line-height: 1.4 !important;
    }
    .preview-paper.theme-compact { padding: 0.4in !important; }

    /*
     * 8. Page-break control — keep entries together across pages.
     */
    .rv-entry, .rv-cert, .rv-skill-section,
    .rv-cv-entry {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    .rv-section-title {
      break-after: avoid !important;
      page-break-after: avoid !important;
    }
    .rv-entry-header, .rv-entry-sub {
      break-after: avoid !important;
      page-break-after: avoid !important;
    }
    .rv-bullets, .rv-bullets li {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }

    /*
     * 9. Hide screen-only decorative elements.
     */
    .rv-empty,
    .tl-expand-hint { display: none !important; }
  }
`;
};

const CACHED_STYLE = buildStyle();

// ── SPEECH ────────────────────────────────────────────────────────────────────
// Detect whether the mic can realistically work in this environment.
// SpeechRecognition fails silently in sandboxed iframes (e.g. artifact renderers)
// because the iframe lacks allow="microphone". We surface this up-front instead
// of letting every click produce a confusing not-allowed error.
function detectMicEnvironment() {
  // No SpeechRecognition API at all (Firefox, older browsers)
  if (!window.SpeechRecognition && !window.webkitSpeechRecognition) {
    return { supported: false, reason: "Speech recognition is only available in Chrome or Edge." };
  }
  // Sandboxed iframe: navigator.mediaDevices is undefined or getUserMedia missing
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    return { supported: false, reason: "Microphone access is blocked in this embedded context. Use the text input instead, or open the app in a standalone tab." };
  }
  // Not HTTPS (SpeechRecognition requires secure context, except localhost)
  if (location.protocol !== "https:" && location.hostname !== "localhost") {
    return { supported: false, reason: "Microphone requires a secure (HTTPS) connection." };
  }
  return { supported: true, reason: null };
}

const SPEECH_ERRORS = {
  "not-allowed":         "Microphone access denied — please allow microphone access in your browser and try again.",
  "no-speech":           "No speech detected — please try again.",
  "audio-capture":       "No microphone found. Check that a mic is connected and not in use by another app.",
  "network":             "Network error during speech recognition. Check your connection.",
  "service-not-allowed": "Speech recognition is not allowed in this context. Try opening in a new tab.",
};

function useSpeech() {
  const [listening,    setListening]   = useState(null);
  const [speechError,  setSpeechError] = useState(null);
  const [micAvailable, setMicAvailable] = useState(true); // optimistic until checked
  const ref          = useRef(null);
  const onResultRef  = useRef(null);
  const gotResultRef = useRef(false);

  // Run environment check once on mount — useEffect (not useRef) so it executes
  useEffect(() => {
    const { supported, reason } = detectMicEnvironment();
    if (!supported) {
      setMicAvailable(false);
      setSpeechError(reason);
    } else {
      setMicAvailable(true);
      setSpeechError(null);
    }
  }, []);

  // Also expose a manual re-check (e.g. after user grants permission)
  const recheckMic = useCallback(async () => {
    const { supported, reason } = detectMicEnvironment();
    if (!supported) { setMicAvailable(false); setSpeechError(reason); return false; }
    // Try actually acquiring the mic to surface permission state
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Immediately release — we just needed to trigger the permission prompt
      stream.getTracks().forEach(t => t.stop());
      setMicAvailable(true);
      setSpeechError(null);
      return true;
    } catch (err) {
      setMicAvailable(false);
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        setSpeechError("Microphone access denied — click the lock icon in your browser address bar to allow it.");
      } else if (err.name === "NotFoundError") {
        setSpeechError("No microphone found. Connect a mic and try again.");
      } else {
        setSpeechError(`Microphone unavailable: ${err.message}`);
      }
      return false;
    }
  }, []);

  const start = useCallback(async (id, onResult) => {
    // Re-check environment every time so we pick up permission changes
    const { supported, reason } = detectMicEnvironment();
    if (!supported) { setSpeechError(reason); setMicAvailable(false); return; }

    // Pre-flight: acquire mic explicitly so the browser shows its permission
    // prompt BEFORE we create the SpeechRecognition instance. This gives us
    // a clear error message rather than a silent not-allowed from SR.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => t.stop()); // release immediately
      setMicAvailable(true);
    } catch (err) {
      setMicAvailable(false);
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        setSpeechError("Microphone permission denied — allow access in your browser settings and try again.");
      } else if (err.name === "NotFoundError") {
        setSpeechError("No microphone found. Connect a mic and try again.");
      } else {
        setSpeechError(`Could not access microphone: ${err.message}`);
      }
      return;
    }

    if (ref.current) { try { ref.current.abort(); } catch (_) { /* throws if already stopped — intentional */ } }
    onResultRef.current  = onResult;
    gotResultRef.current = false;
    setSpeechError(null);

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const r  = new SR();
    r.continuous     = false;
    r.interimResults = false;
    r.lang           = "en-US";

    r.onresult = (e) => {
      gotResultRef.current = true;
      onResultRef.current?.(e.results[0][0].transcript);
    };

    r.onend = () => setListening(null);

    r.onerror = (e) => {
      if (e.error !== "aborted" && !gotResultRef.current) {
        setSpeechError(SPEECH_ERRORS[e.error] || `Speech error: ${e.error}`);
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          setMicAvailable(false);
        }
      }
      setListening(null);
    };

    ref.current = r;
    setListening(id);
    try {
      r.start();
    } catch (err) {
      setSpeechError("Could not start speech recognition. Please try again.");
      setListening(null);
    }
  }, []);

  const stop       = useCallback(() => { if (ref.current) { try { ref.current.stop(); } catch (_) {} ref.current = null; } setListening(null); }, []);
  const clearError = useCallback(() => setSpeechError(null), []);

  return { listening, start, stop, speechError, clearError, micAvailable, recheckMic };
}

// ── SPEECH SYNTHESIS (TTS) ───────────────────────────────────────────────────
function useTTS() {
  const [enabled,  setEnabled]  = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const utterRef = useRef(null);
  const speak = useCallback((text) => {
    if (!enabled || !text || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05; u.pitch = 1.0;
    u.onstart = () => setSpeaking(true);
    u.onend   = () => setSpeaking(false);
    u.onerror  = () => setSpeaking(false);
    utterRef.current = u;
    window.speechSynthesis.speak(u);
  }, [enabled]);
  const cancel = useCallback(() => { window.speechSynthesis?.cancel(); setSpeaking(false); }, []);
  const toggle = useCallback(() => { setEnabled(e => { if (e) window.speechSynthesis?.cancel(); return !e; }); setSpeaking(false); }, []);
  return { speak, cancel, toggle, enabled, speaking };
}

// ── API HELPERS ───────────────────────────────────────────────────────────────
async function callClaude(prompt, system = "You are an expert resume writer. Be concise and professional.") {
  try {
    const res = await fetch("/api/claude", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 1000, system, messages: [{ role: "user", content: prompt }] })
    });
    if (!res.ok) throw new Error(`API error ${res.status}`);
    const d = await res.json();
    if (d.error) throw new Error(d.error.message || "API error");
    return d.content?.[0]?.text || "";
  } catch (err) {
    console.error("callClaude failed:", err);
    showToast(`AI request failed: ${err.message}`, "error");
    return null;
  }
}

// ── VOICE PIPELINE ───────────────────────────────────────────────────────────
//
// Three clean layers — each with a single responsibility:
//
//   A. extractVoiceIntent()   — AI only. Calls API, validates JSON, returns
//                               typed VoiceIntent. No React, no business logic.
//
//   B. resolveVoiceIntent()   — Domain only. Pure function. Takes a VoiceIntent
//                               and current AppState, returns a DomainResult
//                               (arrays of profile updaters, version updaters,
//                               version ops, meta ops, and feedback items).
//                               Fully testable without React or fetch.
//
//   C. applyDomainResult()    — React only. Reads a DomainResult and calls
//   +  buildVoiceFeedback()     dispatch, TTS, and UI setters. The only layer
//                               that knows about React state management.
//
// Extending the pipeline for new features (ATS scoring, evidence links,
// skill tagging, job-description matching, export metadata):
//
//   • Add new ops to the system prompt (Layer A knows the schema)
//   • Handle them in resolveVoiceIntent() (Layer B pure logic)
//   • Add context fields to FeedbackItem (Layer C decides what to display)
//   • Never put feature logic in the React component layer
//
// ─────────────────────────────────────────────────────────────────────────────

// ── LAYER A TYPES (JSDoc) ─────────────────────────────────────────────────────
//
// @typedef {Object} VoiceAction
// @property {string}  op           — operation name (add_experience, move_section, …)
// @property {{section:string|null, id:string|null, match_hint:string|null}} target
// @property {Object}  data         — op-specific payload
// @property {number}  confidence   — 0–1
//
// @typedef {Object} VoiceIntent
// @property {string}       transcript
// @property {boolean}      needs_clarification
// @property {string[]}     clarifying_questions
// @property {VoiceAction[]} actions
//
// ── LAYER B TYPES (JSDoc) ─────────────────────────────────────────────────────
//
// @typedef {Object} FeedbackItem
// @property {"success"|"warn"|"error"|"info"} type
// @property {string}  message
// @property {Object=} context  — extension point: op, entityType, entityId,
//                                future fields: atsSignal, suggestEvidence, exportTag
//
// @typedef {Object} DomainResult
// @property {Function[]}    profileUpdaters   — (profile)=>profile, applied as one batch
// @property {Function[]}    versionUpdaters   — (version)=>version, each through undo
// @property {Object[]}      versionOps        — {type:"create"|"delete"|"switch", payload}
// @property {Object[]}      metaOps           — {type:"undo"|"pause"|"resume"}
// @property {FeedbackItem[]} feedback
// @property {boolean}        needsClarification
// @property {string|null}    clarifyingQuestion


// ── LAYER A: AI EXTRACTION ────────────────────────────────────────────────────
// Responsibility: call the model, strip markdown fences, validate schema.
// Returns: VoiceIntent
// Never: touches React, calls state setters, makes domain decisions.

const VOICE_ROUTER_SYSTEM = `You are a deterministic resume voice router. You handle two kinds of commands:
1. PROFILE commands — add/edit content in the master profile.
2. VERSION commands — change how the active version looks or what it includes.

OUTPUT: valid JSON only, no markdown, no commentary. Never invent facts. Use US English.

SCHEMA:
{ "version":"1.0","transcript":"<str>","needs_clarification":<bool>,"clarifying_questions":["<str>"],
  "actions":[{"op":"<op>","target":{"section":"<sec>","id":"<id|null>","match_hint":"<str|null>"},"data":{},"confidence":<0-1>}]}

PROFILE OPS:
set_personal, set_summary, add_experience, update_experience (match_hint "last" = most recent),
add_experience_bullets, add_education, update_education, add_skill, remove_skill,
add_certification, update_certification.

CV PROFILE OPS (only emit if activeVersion.isCV is true or user explicitly says "CV"):
add_project:     data={title, role, dates, url, description, bullets[]}
add_publication: data={title, venue, date, url, description}
add_award:       data={title, issuer, date, description}
add_conference:  data={title, role, date, location}

VERSION OPS (affect active version only, not master profile):
- create_version:    data={label:"<n>"}
- switch_version:    data={label:"<n>"}  — switch active version
- delete_version:    data={label:"<n>"}
- rename_version:    data={label:"<new name>"}  — rename current active version
- set_version_theme: data={themeId:"classic"|"minimal"|"executive"|"compact"|"creative"}
- hide_entry:        data={entryType:"experience"|"skill", match_hint:"<company/title/skill name>"}
- show_entry:        data={entryType:"experience"|"skill", match_hint:"<company/title/skill name>"}
- move_section:      data={section:"<section key>", direction:"up"|"down"|null, position:"top"|"bottom"|"before:<key>"|"after:<key>"|null}
  position:"top" → index 0. position:"bottom" → last.
  position:"before:skills" → immediately before skills. position:"after:summary" → immediately after.
  direction:"up"/"down" → one step. Use position for all absolute or relative placement.
- set_version_summary: data={summary:"<text>"}  — override summary for this version only

META OPS:
undo_last, pause_listening, resume_listening.

DETECTION RULES:
"create a version for X" / "new version called X" → create_version, label=X
"switch to X" / "use X version" → switch_version
"rename this version to X" / "call this X" → rename_version
"use the X theme" / "switch to compact ATS" / "change theme to X" → set_version_theme (fuzzy-match: compact ats→compact, modern minimal→minimal, executive→executive, creative clean→creative, classic professional→classic)
"hide my X job" / "hide X in this version" / "remove X from this version" → hide_entry, entryType=experience, match_hint=X
"show my X job" / "show X again" → show_entry, entryType=experience
"hide skill X" / "remove X skill from this version" → hide_entry, entryType=skill, match_hint=X
"show skill X" → show_entry, entryType=skill
"move skills up" / "move X up one" → move_section direction=up
"put X first" / "move X to the top" → move_section position=top
"move X to the bottom" / "put X last" → move_section position=bottom
"move education above skills" → move_section section=education position="before:skills"
"move experience after summary" → move_section section=experience position="after:summary"
"put certifications before skills" → move_section section=certifications position="before:skills"
"add a project" / "I worked on a project called X" → add_project.
"I published a paper" / "add publication" → add_publication.
"I won an award" / "add award" → add_award.
"I spoke at a conference" / "add conference" → add_conference.
"undo" → undo_last. "pause"/"stop listening" → pause_listening. "resume" → resume_listening.

CURRENT CONTEXT:
\${CONTEXT}`;

// Build the minimal snapshot sent to the model — only what it needs to
// disambiguate entities. Never send full bullet text or CV descriptions.
function buildAppSnapshot(profile, activeVersion) {
  return {
    personal: { name: profile.personal.name },
    experience:   profile.experience.map(e => ({ id: e.id, title: e.title, company: e.company, dates: e.dates })),
    education:    profile.education.map(e => ({ id: e.id, degree: e.degree, school: e.school })),
    skills:       profile.skills.map(s => ({ id: s.id, name: s.name })),
    certifications: profile.certifications.map(c => ({ id: c.id, name: c.name })),
    projects:     (profile.projects     || []).map(p => ({ id: p.id, title: p.title, dates: p.dates })),
    publications: (profile.publications || []).map(p => ({ id: p.id, title: p.title, date: p.date })),
    awards:       (profile.awards       || []).map(a => ({ id: a.id, title: a.title })),
    conferences:  (profile.conferences  || []).map(c => ({ id: c.id, title: c.title })),
    activeVersion: activeVersion ? {
      label: activeVersion.label,
      themeId: activeVersion.themeId,
      isCV: !!activeVersion.isCV,
      sectionOrder: activeVersion.sectionOrder,
      hiddenExpIds: activeVersion.hiddenExpIds,
      hiddenSkillIds: activeVersion.hiddenSkillIds,
    } : null,
  };
}

// Validate and normalise model output. Throws on fatal shape errors.
// Missing optional fields get safe defaults rather than throwing.
function validateVoiceIntent(raw) {
  if (typeof raw !== "object" || raw === null) throw new Error("Response is not an object");
  if (!Array.isArray(raw.actions)) throw new Error("Missing actions array");
  for (const action of raw.actions) {
    if (typeof action.op !== "string") throw new Error(`Action missing op`);
    if (typeof action.confidence !== "number") action.confidence = 0.9;
    if (!action.target) action.target = { section: null, id: null, match_hint: null };
    if (!action.data)   action.data   = {};
  }
  if (typeof raw.needs_clarification !== "boolean") raw.needs_clarification = false;
  if (!Array.isArray(raw.clarifying_questions))      raw.clarifying_questions = [];
  return raw;
}

// Main Layer A entry point. Throws on network/parse/API errors —
// the caller (Layer C inside VoiceBar) catches and converts to UI feedback.
async function extractVoiceIntent(transcript, profile, activeVersion) {
  const snapshot = buildAppSnapshot(profile, activeVersion);
  const system   = VOICE_ROUTER_SYSTEM.replace("${CONTEXT}", JSON.stringify(snapshot, null, 2));
  const res = await fetch("/api/claude", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      temperature: 0,
      system,
      messages: [{ role: "user", content: transcript }],
    }),
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  const d = await res.json();
  if (d.error) throw new Error(d.error.message);
  const raw = JSON.parse(
    (d.content?.[0]?.text || "")
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim()
  );
  return validateVoiceIntent(raw);
}


// ── LAYER B: DOMAIN RESOLUTION ────────────────────────────────────────────────
// Responsibility: given a VoiceIntent + current state, decide what changes to
// make. Returns a DomainResult — pure data, no side effects.
// Fully testable: import and call with plain objects, no mocking required.
// Extending: add new op cases to resolveProfileOp() or resolveVersionMutationOp().

// Shared unique-id generator — deterministic prefix + timestamp + random suffix
function uid(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

// Find an experience entry by id, "last" keyword, or fuzzy company/title match.
function matchExperience(experience, target) {
  const hint = (target?.match_hint || "").toLowerCase();
  if (target?.id)       return experience.find(e => e.id === target.id);
  if (hint === "last")  return experience[experience.length - 1];
  if (hint)             return experience.find(e =>
    e.company?.toLowerCase().includes(hint) || e.title?.toLowerCase().includes(hint));
  return experience[experience.length - 1]; // default: most recent
}

// Build a FeedbackItem for move_section results
function moveFeedback(section, position, direction) {
  const name = section.charAt(0).toUpperCase() + section.slice(1);
  const anchor = typeof position === "string" && position.includes(":") ? position.split(":")[1] : null;
  const desc = position === "top"    ? "moved to top"
             : position === "bottom" ? "moved to bottom"
             : anchor && position.startsWith("before:") ? `moved before ${anchor}`
             : anchor ? `moved after ${anchor}`
             : `moved ${direction}`;
  return { type: "success", message: `${name} ${desc}.` };
}

// Apply a move_section operation to a sectionOrder array. Returns new array.
// Extracted here so it is testable independently of the full resolver.
function applySectionMove(sectionOrder, section, position, direction) {
  const order = [...sectionOrder];
  const idx   = order.indexOf(section);
  if (idx === -1) return order; // section not in this version's order

  if (position === "top")         { order.splice(idx, 1); order.unshift(section); }
  else if (position === "bottom") { order.splice(idx, 1); order.push(section); }
  else if (typeof position === "string" && position.startsWith("before:")) {
    const anchor = position.slice(7);
    order.splice(idx, 1);
    const ai = order.indexOf(anchor);
    if (ai === -1) order.unshift(section); else order.splice(ai, 0, section);
  } else if (typeof position === "string" && position.startsWith("after:")) {
    const anchor = position.slice(6);
    order.splice(idx, 1);
    const ai = order.indexOf(anchor);
    if (ai === -1) order.push(section); else order.splice(ai + 1, 0, section);
  } else if (direction) {
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx >= 0 && swapIdx < order.length)
      [order[idx], order[swapIdx]] = [order[swapIdx], order[idx]];
  }
  return order;
}

// Resolve a profile op. Returns { fn, feedback } or null if op is not a profile op.
function resolveProfileOp(op, target, data, profile) {
  switch (op) {
    case "set_personal":
      return {
        fn: prev => ({ ...prev, personal: { ...prev.personal, ...data } }),
        feedback: { type: "success", message: `Updated ${Object.keys(data).join(" and ")}`,
                    context: { op, entityType: "personal" } },
      };

    case "set_summary":
      return {
        fn: prev => ({ ...prev, personal: { ...prev.personal, summary: data.summary } }),
        feedback: { type: "success", message: "Updated summary", context: { op } },
      };

    case "add_experience":
      return {
        fn: prev => ({ ...prev, experience: [...prev.experience, { id: uid("e"), bullets: [], ...data }] }),
        feedback: { type: "success",
                    message: `Added ${data.title || "role"} at ${data.company || "company"}`,
                    context: { op, entityType: "experience", entityName: data.title } },
      };

    case "update_experience": {
      const m = matchExperience(profile.experience, target);
      if (!m) return { fn: prev => prev,
                       feedback: { type: "warn", message: `No job matching "${target.match_hint}" found.` } };
      return {
        fn: prev => ({ ...prev, experience: prev.experience.map(e => e.id === m.id ? { ...e, ...data } : e) }),
        feedback: { type: "success", message: `Updated ${m.title || m.company}`,
                    context: { op, entityType: "experience", entityId: m.id } },
      };
    }

    case "add_experience_bullets": {
      const m = matchExperience(profile.experience, target);
      if (!m) return { fn: prev => prev,
                       feedback: { type: "warn", message: "No matching job found for bullets." } };
      const incoming = (data.bullets || []).filter(b => (b || "").trim());
      return {
        fn: prev => ({
          ...prev,
          experience: prev.experience.map(e => {
            if (e.id !== m.id) return e;
            const existing = (e.bullets || []).filter(b => (typeof b === "string" ? b : b?.text || "").trim());
            return { ...e, bullets: [...existing, ...incoming] };
          }),
        }),
        feedback: { type: "success",
                    message: `Added ${incoming.length} bullet${incoming.length !== 1 ? "s" : ""} to ${m.title || m.company}`,
                    context: { op, entityType: "experience", entityId: m.id } },
      };
    }

    case "add_education":
      return {
        fn: prev => ({ ...prev, education: [...prev.education, { id: uid("ed"), ...data }] }),
        feedback: { type: "success", message: `Added ${data.degree || "education"} at ${data.school || "school"}` },
      };

    case "update_education": {
      const hint = (target?.match_hint || "").toLowerCase();
      const m = target?.id
        ? profile.education.find(e => e.id === target.id)
        : profile.education.find(e => hint && (e.school?.toLowerCase().includes(hint) || e.degree?.toLowerCase().includes(hint)));
      if (!m) return { fn: prev => prev,
                       feedback: { type: "warn", message: `No education matching "${target?.match_hint}" found.` } };
      return {
        fn: prev => ({ ...prev, education: prev.education.map(e => e.id === m.id ? { ...e, ...data } : e) }),
        feedback: { type: "success", message: `Updated ${m.degree || m.school}` },
      };
    }

    case "add_skill": {
      const dupe = profile.skills.some(s => s.name.toLowerCase() === (data.name || "").toLowerCase());
      if (dupe) return { fn: prev => prev,
                         feedback: { type: "info", message: `Skill "${data.name}" already exists.` } };
      return {
        fn: prev => ({ ...prev, skills: [...prev.skills, { id: uid("s"), name: data.name }] }),
        feedback: { type: "success", message: `Added skill: ${data.name}`,
                    context: { op, entityType: "skill", entityName: data.name } },
      };
    }

    case "remove_skill": {
      const name = (data.name ?? target?.match_hint ?? "").toLowerCase();
      return {
        fn: prev => ({ ...prev, skills: prev.skills.filter(s => s.name.toLowerCase() !== name) }),
        feedback: { type: "success", message: `Removed skill: ${data.name || target?.match_hint}` },
      };
    }

    case "add_certification":
      return {
        fn: prev => ({ ...prev, certifications: [...prev.certifications, { id: uid("c"), ...data }] }),
        feedback: { type: "success", message: `Added certification: ${data.name}` },
      };

    case "update_certification": {
      const hint = (target?.match_hint || "").toLowerCase();
      const m = target?.id
        ? profile.certifications.find(c => c.id === target.id)
        : profile.certifications.find(c => hint && c.name?.toLowerCase().includes(hint));
      if (!m) return { fn: prev => prev,
                       feedback: { type: "warn", message: `No certification matching "${target?.match_hint}" found.` } };
      return {
        fn: prev => ({ ...prev, certifications: prev.certifications.map(c => c.id === m.id ? { ...c, ...data } : c) }),
        feedback: { type: "success", message: `Updated ${m.name}` },
      };
    }

    case "add_project":
      return {
        fn: prev => ({ ...prev, projects: [...(prev.projects || []), { id: uid("p"), bullets: [], ...data }] }),
        feedback: { type: "success", message: `Added project: ${data.title}`,
                    context: { op, entityType: "project", entityName: data.title } },
      };

    case "add_publication":
      return {
        fn: prev => ({ ...prev, publications: [...(prev.publications || []), { id: uid("pub"), ...data }] }),
        feedback: { type: "success", message: `Added publication: ${data.title}` },
      };

    case "add_award":
      return {
        fn: prev => ({ ...prev, awards: [...(prev.awards || []), { id: uid("aw"), ...data }] }),
        feedback: { type: "success", message: `Added award: ${data.title}` },
      };

    case "add_conference":
      return {
        fn: prev => ({ ...prev, conferences: [...(prev.conferences || []), { id: uid("conf"), ...data }] }),
        feedback: { type: "success", message: `Added conference: ${data.title}` },
      };

    default:
      return null; // not a profile op
  }
}

// Resolve a version mutation op. Returns { updater?, op?, feedback } or null.
function resolveVersionMutationOp(op, data, profile, activeVersion) {
  switch (op) {
    case "rename_version": {
      const label = data?.label;
      if (!label) return { feedback: { type: "warn", message: "Please provide a name." } };
      return { updater: v => ({ ...v, label }),
               feedback: { type: "success", message: `Renamed to ${label}.` } };
    }

    case "set_version_theme": {
      const VALID = ["classic", "minimal", "executive", "compact", "creative"];
      const tid = data?.themeId;
      if (!tid || !VALID.includes(tid))
        return { feedback: { type: "warn", message: `Unknown theme. Try: ${VALID.join(", ")}.` } };
      return { updater: v => ({ ...v, themeId: tid }),
               feedback: { type: "success", message: `Theme set to ${tid}.` } };
    }

    case "set_version_summary": {
      const summary = data?.summary || null;
      return { updater: v => ({ ...v, summaryOverride: summary }),
               feedback: { type: "success",
                            message: summary ? "Summary updated for this version." : "Summary reset to master." } };
    }

    case "hide_entry": {
      const { entryType, match_hint } = data || {};
      const hint = (match_hint || "").toLowerCase();
      if (entryType === "experience") {
        const m = profile.experience.find(e =>
          e.company?.toLowerCase().includes(hint) || e.title?.toLowerCase().includes(hint));
        if (!m) return { feedback: { type: "warn", message: `No job matching "${match_hint}" found.` } };
        return { updater: v => ({
                   ...v,
                   hiddenExpIds: v.hiddenExpIds.includes(m.id) ? v.hiddenExpIds : [...v.hiddenExpIds, m.id],
                 }),
                 feedback: { type: "success", message: `Hidden ${m.title || m.company} in this version.`,
                             context: { op, entityType: "experience", entityId: m.id } } };
      }
      if (entryType === "skill") {
        const m = profile.skills.find(s => s.name.toLowerCase().includes(hint));
        if (!m) return { feedback: { type: "warn", message: `No skill matching "${match_hint}" found.` } };
        return { updater: v => ({
                   ...v,
                   hiddenSkillIds: v.hiddenSkillIds.includes(m.id) ? v.hiddenSkillIds : [...v.hiddenSkillIds, m.id],
                 }),
                 feedback: { type: "success", message: `Skill "${m.name}" hidden in this version.` } };
      }
      return { feedback: { type: "warn", message: "Unknown entry type for hide." } };
    }

    case "show_entry": {
      const { entryType, match_hint } = data || {};
      const hint = (match_hint || "").toLowerCase();
      if (entryType === "experience") {
        const m = profile.experience.find(e =>
          e.company?.toLowerCase().includes(hint) || e.title?.toLowerCase().includes(hint));
        if (!m) return { feedback: { type: "warn", message: `No job matching "${match_hint}" found.` } };
        return { updater: v => ({ ...v, hiddenExpIds: v.hiddenExpIds.filter(id => id !== m.id) }),
                 feedback: { type: "success", message: `${m.title || m.company} is now visible.` } };
      }
      if (entryType === "skill") {
        const m = profile.skills.find(s => s.name.toLowerCase().includes(hint));
        if (!m) return { feedback: { type: "warn", message: `No skill matching "${match_hint}" found.` } };
        return { updater: v => ({ ...v, hiddenSkillIds: v.hiddenSkillIds.filter(id => id !== m.id) }),
                 feedback: { type: "success", message: `Skill "${m.name}" is visible again.` } };
      }
      return { feedback: { type: "warn", message: "Unknown entry type for show." } };
    }

    case "move_section": {
      const { section, direction, position } = data || {};
      if (!section || (!direction && !position))
        return { feedback: { type: "warn", message: "Move section requires a section and direction or position." } };
      return { updater: v => ({ ...v, sectionOrder: applySectionMove(v.sectionOrder, section, position, direction) }),
               feedback: moveFeedback(section, position, direction) };
    }

    // Structural ops — change which version exists/is active; handled separately in Layer C
    case "create_version":
    case "switch_version":
    case "delete_version":
      return { versionOp: { type: op.replace("_version", ""), payload: data },
               feedback: { type: "info", message: "" } }; // feedback built in Layer C after apply

    default:
      return null; // not a version op
  }
}

// Main Layer B entry point — pure function, no imports from React or fetch.
// Returns a DomainResult. Throws only on programming errors, not on bad model output.
function resolveVoiceIntent(intent, { profile, versions, activeVersion }) {
  if (intent.needs_clarification) {
    return {
      profileUpdaters: [], versionUpdaters: [], versionOps: [], metaOps: [],
      feedback: [],
      needsClarification: true,
      clarifyingQuestion: intent.clarifying_questions?.[0] || "Could you clarify?",
    };
  }

  const profileUpdaters  = [];
  const versionUpdaters  = [];
  const versionOps       = [];
  const metaOps          = [];
  const feedback         = [];

  for (const action of intent.actions) {
    const { op, target, data } = action;

    // Try profile op first
    const profileResult = resolveProfileOp(op, target, data, profile);
    if (profileResult !== null) {
      profileUpdaters.push(profileResult.fn);
      feedback.push(profileResult.feedback);
      continue;
    }

    // Try version mutation op
    const versionResult = resolveVersionMutationOp(op, data, profile, activeVersion);
    if (versionResult !== null) {
      if (versionResult.updater)   versionUpdaters.push(versionResult.updater);
      if (versionResult.versionOp) versionOps.push(versionResult.versionOp);
      feedback.push(versionResult.feedback);
      continue;
    }

    // Meta ops
    if (op === "undo_last")        { metaOps.push({ type: "undo" });   feedback.push({ type: "info", message: "Undoing last change." }); continue; }
    if (op === "pause_listening")  { metaOps.push({ type: "pause" });  feedback.push({ type: "info", message: "Listening paused. Say resume to continue." }); continue; }
    if (op === "resume_listening") { metaOps.push({ type: "resume" }); feedback.push({ type: "info", message: "Listening resumed." }); continue; }

    // Unknown op — silent no-op; model occasionally hallucinates op names
  }

  return { profileUpdaters, versionUpdaters, versionOps, metaOps, feedback,
           needsClarification: false, clarifyingQuestion: null };
}


// ── LAYER C: APPLY + FEEDBACK ─────────────────────────────────────────────────
// Responsibility: take a DomainResult and drive React state + TTS.
// These are the ONLY functions that call dispatch, setActiveVersion, or tts.speak.

// Apply all state changes from a DomainResult.
// dispatchEnv contains the React-aware primitives.
function applyDomainResult(result, { batchProfileUpdate, setProfile, setActiveVersion, setVersions, setActiveVersionId, undoLast, setPaused }) {
  // 1. Profile mutations — one undo transaction for the whole voice command
  if (result.profileUpdaters.length > 0) {
    if (batchProfileUpdate) batchProfileUpdate(result.profileUpdaters);
    else result.profileUpdaters.forEach(u => setProfile(u)); // fallback
  }

  // 2. Version mutations — each through dispatchWithUndo via setActiveVersion
  for (const updater of result.versionUpdaters) {
    setActiveVersion(updater);
  }

  // 3. Structural version ops
  for (const vop of result.versionOps) {
    if (vop.type === "create") {
      const v = makeVersion(vop.payload?.label || "New Version");
      setVersions(vs => [...vs, v]);
      setActiveVersionId(v.id);
    } else if (vop.type === "switch") {
      const label = (vop.payload?.label || "").toLowerCase();
      setVersions(vs => {
        const match = vs.find(v => v.label.toLowerCase().includes(label));
        if (match) setActiveVersionId(match.id);
        return vs;
      });
    } else if (vop.type === "delete") {
      const label = (vop.payload?.label || "").toLowerCase();
      setVersions(vs => {
        if (vs.length === 1) return vs;
        const match = vs.find(v => v.label.toLowerCase().includes(label));
        if (!match) return vs;
        const remaining = vs.filter(v => v.id !== match.id);
        setActiveVersionId(remaining[0].id);
        return remaining;
      });
    }
  }

  // 4. Meta ops
  for (const mop of result.metaOps) {
    if (mop.type === "undo")   undoLast?.();
    if (mop.type === "pause")  setPaused?.(true);
    if (mop.type === "resume") setPaused?.(false);
  }
}

// Build UI feedback and speech string from a DomainResult.
// Pure function — testable independently of React.
function buildVoiceFeedback(result) {
  if (result.needsClarification) {
    return { ui: { msg: result.clarifyingQuestion, type: "ask" },
             speech: result.clarifyingQuestion };
  }

  const meaningful = result.feedback.filter(f => f.message);
  if (!meaningful.length) {
    return { ui: { msg: "No changes detected — try rephrasing.", type: "info" }, speech: null };
  }

  const successes = meaningful.filter(f => f.type === "success");
  const warnings  = meaningful.filter(f => f.type === "warn");
  const infos     = meaningful.filter(f => f.type === "info");

  // If the only feedback is a pause/resume, don't show a persistent banner
  if (!successes.length && !warnings.length && infos.length) {
    return { ui: null, speech: infos.map(f => f.message).join(". ") };
  }

  const parts = [...successes, ...warnings].map(f => f.message).filter(Boolean);
  const msg   = parts.join(". ");
  const type  = warnings.length > 0 && !successes.length ? "err" : "ok";
  return { ui: { msg: `✓ ${msg}`, type }, speech: msg };
}

// callClaude is defined above near the API helpers section.


// ── PRIMITIVE COMPONENTS (hoisted — used by guided wizard + form fields) ────────
// Defined as function declarations (not const arrows) so they are available
// anywhere in the file regardless of definition order.

function MicIcon({ active }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill={active ? "#f97316" : "currentColor"}>
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" strokeWidth="2" stroke="currentColor" fill="none" strokeLinecap="round"/>
      <line x1="12" y1="19" x2="12" y2="23" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
      <line x1="8" y1="23" x2="16" y2="23" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    </svg>
  );
}

function Toggle({ checked, onChange }) {
  return (
    <label className="toggle-switch">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className="toggle-slider" />
    </label>
  );
}

// ── GUIDED VOICE MODE ─────────────────────────────────────────────────────────
//
// Self-contained state machine for conversational resume building.
// Each STEP: question shown to user, hint text, extract() builds the Claude
// prompt, apply() writes data into profile, confirm() returns feedback string.
// ─────────────────────────────────────────────────────────────────────────────

const GUIDED_STEPS = [
  {
    id: "name",
    question: "What name should appear at the top of your resume?",
    hint: null,
    optional: false,
    extract: (answer) => `The user said: "${answer}". Return JSON only: {"name":"<full name as stated>"}`,
    apply: (data, setProfile) => {
      if (data && data.name) setProfile(p => ({ ...p, personal: { ...p.personal, name: data.name } }));
    },
    confirm: (data) => data && data.name ? `Name set to "${data.name}"` : null,
  },
  {
    id: "contact",
    question: "What email and phone number should recruiters use?",
    hint: 'e.g. "jane@gmail.com, 555-123-4567"',
    optional: true,
    extract: (answer) => `The user said: "${answer}". Return JSON only: {"email":"<or empty string>","phone":"<or empty string>"}. Only include what was clearly stated.`,
    apply: (data, setProfile) => {
      if (!data) return;
      const patch = {};
      if (data.email) patch.email = data.email;
      if (data.phone) patch.phone = data.phone;
      if (Object.keys(patch).length) setProfile(p => ({ ...p, personal: { ...p.personal, ...patch } }));
    },
    confirm: (data) => data ? [data.email, data.phone].filter(Boolean).join(" · ") || null : null,
  },
  {
    id: "location",
    question: "What city or location should appear on your resume?",
    hint: 'e.g. "San Francisco, CA" or "Remote"',
    optional: true,
    extract: (answer) => `The user said: "${answer}". Return JSON only: {"location":"<city state or Remote>"}`,
    apply: (data, setProfile) => {
      if (data && data.location) setProfile(p => ({ ...p, personal: { ...p.personal, location: data.location } }));
    },
    confirm: (data) => data && data.location ? data.location : null,
  },
  {
    id: "target_role",
    question: "What kind of role are you targeting? This helps shape your summary.",
    hint: 'e.g. "Product Manager", "Senior Software Engineer"',
    optional: true,
    extract: (answer) => `The user said: "${answer}". Return JSON only: {"targetRole":"<job title or empty>"}`,
    apply: (data, _setProfile, _gs, setGuidedState) => {
      if (data && data.targetRole) setGuidedState(s => ({ ...s, targetRole: data.targetRole }));
    },
    confirm: (data) => data && data.targetRole ? `Target: "${data.targetRole}"` : null,
  },
  {
    id: "experience_1",
    question: "What's your most recent job? Tell me the title, company, and years.",
    hint: 'e.g. "Senior Engineer at Acme Corp, 2020 to present"',
    optional: true,
    extract: (answer) => `The user said: "${answer}". Extract job info. Return JSON only: {"title":"<or empty>","company":"<or empty>","dates":"<or empty>","location":"<or empty>"}. Dates as a range string like "2020 – Present". Only include what was clearly stated.`,
    apply: (data, setProfile) => {
      if (data && (data.title || data.company)) {
        setProfile(p => ({
          ...p,
          experience: [...p.experience, {
            id: `e_${Date.now()}`,
            title: data.title || "",
            company: data.company || "",
            dates: data.dates || "",
            location: data.location || "",
            bullets: []
          }]
        }));
      }
    },
    followUp: { missingField: (data) => !data?.title ? "What was your job title in that role?" : !data?.company ? "What company was that at?" : null },
    confirm: (data) => data && (data.title || data.company) ? `Added: ${data.title || "role"} at ${data.company || "company"}` : null,
  },
  {
    id: "bullets_1",
    question: "What did you accomplish in that role? Describe 2–3 key achievements.",
    hint: "Speak naturally — I'll format them as resume bullets",
    optional: true,
    extract: (answer) => `The user said: "${answer}". Convert to 2-4 strong resume bullet points. Action verbs, concise. Return JSON only: {"bullets":["<bullet>","<bullet>"]}. No numbering, no leading dashes in the strings.`,
    apply: (data, setProfile) => {
      if (data && data.bullets && data.bullets.length) {
        setProfile(p => {
          const exp = [...p.experience];
          if (!exp.length) return p;
          exp[exp.length - 1] = { ...exp[exp.length - 1], bullets: data.bullets };
          return { ...p, experience: exp };
        });
      }
    },
    confirm: (data) => data && data.bullets ? `Added ${data.bullets.length} bullets` : null,
  },
  {
    id: "experience_2",
    question: "Any other jobs to add? Say the role, or say \"skip\" to continue.",
    hint: 'e.g. "Marketing Manager at StartupX, 2017 to 2020"',
    optional: true,
    extract: (answer) => {
      if (/^(skip|no|none|that.?s it|move on|next|done)/i.test(answer.trim())) return null;
      return `The user said: "${answer}". Extract job info. Return JSON only: {"title":"<or empty>","company":"<or empty>","dates":"<or empty>","location":"<or empty>"}. Only what was clearly stated.`;
    },
    apply: (data, setProfile) => {
      if (data && (data.title || data.company)) {
        setProfile(p => ({
          ...p,
          experience: [...p.experience, {
            id: `e_${Date.now() + 1}`,
            title: data.title || "",
            company: data.company || "",
            dates: data.dates || "",
            location: data.location || "",
            bullets: []
          }]
        }));
      }
    },
    loop: true,
    confirm: (data) => data && (data.title || data.company) ? `Added: ${data.title || "role"} at ${data.company || "company"} — say another job or skip` : "Skipped",
  },
  {
    id: "education",
    question: "What's your highest level of education?",
    hint: 'e.g. "B.S. Computer Science from MIT, 2018" or say "skip"',
    optional: true,
    extract: (answer) => {
      if (/^(skip|no|none|self.?taught)/i.test(answer.trim())) return null;
      return `The user said: "${answer}". Extract education. Return JSON only: {"degree":"<or empty>","school":"<or empty>","dates":"<or empty>","gpa":"<or empty>"}. Only clearly stated fields.`;
    },
    apply: (data, setProfile) => {
      if (data && (data.degree || data.school)) {
        setProfile(p => ({
          ...p,
          education: [...p.education, {
            id: `ed_${Date.now()}`,
            degree: data.degree || "",
            school: data.school || "",
            dates: data.dates || "",
            gpa: data.gpa || "",
            location: ""
          }]
        }));
      }
    },
    confirm: (data) => data && (data.degree || data.school) ? `Added: ${data.degree || "degree"} at ${data.school || "school"}` : "Skipped",
  },
  {
    id: "skills",
    question: "List your top skills — as many as you like.",
    hint: 'e.g. "Python, Excel, project management, stakeholder communication"',
    optional: true,
    extract: (answer) => `The user said: "${answer}". Extract as a skill list. Return JSON only: {"skills":["<skill>","<skill>"]}. Capitalize properly. Short names only.`,
    apply: (data, setProfile) => {
      if (data && data.skills && data.skills.length) {
        setProfile(p => {
          const existing = new Set(p.skills.map(s => s.name.toLowerCase()));
          const newSkills = data.skills
            .filter(s => !existing.has(s.toLowerCase()))
            .map(name => ({ id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, name }));
          return { ...p, skills: [...p.skills, ...newSkills] };
        });
      }
    },
    confirm: (data) => data && data.skills ? `Added ${data.skills.length} skills` : null,
  },
  {
    id: "summary",
    question: 'Would you like me to write your professional summary?',
    hint: 'Say "yes" to generate one, or speak your own summary.',
    optional: true,
    extract: (answer) => {
      if (/^(yes|yeah|sure|go ahead|please|ok|yep|generate|write it)/i.test(answer.trim())) return null;
      return `The user wants this as their professional summary: "${answer}". Return JSON only: {"summary":"<2-3 sentence cleaned-up version>"}`;
    },
    apply: async (data, setProfile, guidedState) => {
      if (!data) {
        const exp = (guidedState.experience || []).map(e => `${e.title} at ${e.company}`).join(", ") || "various roles";
        const skills = (guidedState.skills || []).map(s => s.name).join(", ") || "various skills";
        const target = guidedState.targetRole || "professional";
        const r = await callClaude(`Write a 2-3 sentence ATS-friendly professional summary for a ${target}. Experience: ${exp}. Skills: ${skills}. Punchy and specific.`);
        if (r) setProfile(p => ({ ...p, personal: { ...p.personal, summary: r.trim() } }));
      } else if (data.summary) {
        setProfile(p => ({ ...p, personal: { ...p.personal, summary: data.summary } }));
      }
    },
    confirm: () => "Summary added ✓",
  },
];

async function callGuide(extractPrompt) {
  if (!extractPrompt) return null;
  try {
    const res = await fetch("/api/claude", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 400,
        temperature: 0,
        system: "You extract structured data from natural speech for a resume builder. Output ONLY valid JSON — no markdown, no commentary. Never invent facts not stated by the user.",
        messages: [{ role: "user", content: extractPrompt }]
      })
    });
    if (!res.ok) throw new Error(`API ${res.status}`);
    const d = await res.json();
    const raw = (d.content?.[0]?.text || "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    return JSON.parse(raw);
  } catch (err) {
    console.error("callGuide failed:", err);
    return null;
  }
}

function useGuidedVoice({ profile, setProfile, start, listening, micAvailable, speak }) {
  const [active,       setActive]       = useState(false);
  const [stepIndex,    setStepIndex]    = useState(0);
  const [inputVal,     setInputVal]     = useState("");
  const [processing,   setProcessing]   = useState(false);
  const [lastConfirm,  setLastConfirm]  = useState(null);
  const [error,        setError]        = useState(null);
  const [guidedState,  setGuidedState]  = useState({});
  const inputRef = useRef(null);

  const step = GUIDED_STEPS[stepIndex] || null;
  const isListening = listening === (step ? `guided_${step.id}` : "__none__");

  const open  = useCallback(() => {
    setActive(true); setStepIndex(0); setInputVal(""); setLastConfirm(null); setError(null); setGuidedState({});
    setTimeout(() => speak?.(GUIDED_STEPS[0].question), 400);
  }, [speak]);
  const close = useCallback(() => setActive(false), []);

  const advance = useCallback(() => {
    setLastConfirm(null); setError(null); setInputVal("");
    setStepIndex(i => {
      const next = i + 1;
      const nextStep = GUIDED_STEPS[next];
      if (nextStep) setTimeout(() => speak?.(nextStep.question), 600);
      return next;
    });
    setTimeout(() => inputRef.current?.focus(), 80);
  }, [speak]);

  const [pendingFollowUp, setPendingFollowUp] = useState(null);

  const submit = useCallback(async (answer) => {
    if (!step) return;
    const val = (answer !== undefined ? answer : inputVal).trim();
    if (!val && !step.optional) return;
    if (!val && step.optional) { advance(); return; }

    setProcessing(true); setError(null); setLastConfirm(null);
    try {
      // ── Pending follow-up: merge the answer into partial data ──────────────
      if (pendingFollowUp) {
        const { partialData, field } = pendingFollowUp;
        const merged = { ...partialData, [field]: val };
        setPendingFollowUp(null);
        const gsSnap = { ...guidedState, experience: profile.experience, skills: profile.skills };
        await step.apply(merged, setProfile, gsSnap, setGuidedState);
        const msg = step.confirm(merged);
        setLastConfirm(msg); setInputVal("");
        speak?.(msg);
        if (!step.loop) setTimeout(() => advance(), msg ? 900 : 100);
        return;
      }

      const extractPrompt = step.extract(val, profile, guidedState);

      // ── null = "skip" or "yes generate" — apply with no data ───────────────
      if (extractPrompt === null) {
        const gsSnap = { ...guidedState, experience: profile.experience, skills: profile.skills };
        await step.apply(null, setProfile, gsSnap, setGuidedState);
        const msg = step.confirm(null);
        setLastConfirm(msg); speak?.(msg);
        setTimeout(() => advance(), msg ? 900 : 100);
        return;
      }

      const data = await callGuide(extractPrompt);
      if (!data) { setError("Couldn't understand that — please try again."); return; }

      // ── Follow-up question: ask for any missing required field ──────────────
      if (step.followUp) {
        const followUpQ = step.followUp.missingField(data);
        if (followUpQ) {
          const field = followUpQ.toLowerCase().includes("title") ? "title" : "company";
          setPendingFollowUp({ partialData: data, field });
          setLastConfirm(followUpQ); setInputVal("");
          speak?.(followUpQ);
          return;
        }
      }

      const gsSnap = { ...guidedState, experience: profile.experience, skills: profile.skills };
      await step.apply(data, setProfile, gsSnap, setGuidedState);
      const msg = step.confirm(data);
      setLastConfirm(msg); setInputVal("");
      speak?.(msg);

      // ── Multi-job loop: stay on this step if valid data arrived ────────────
      if (step.loop && (data?.title || data?.company)) {
        // intentionally stay — user can say another job or "skip"
      } else {
        setTimeout(() => advance(), msg ? 900 : 100);
      }
    } finally {
      setProcessing(false);
    }
  }, [inputVal, step, profile, guidedState, setProfile, advance, pendingFollowUp, speak]);

  const submitRef = useRef(submit); submitRef.current = submit;

  const startMic = useCallback(() => {
    if (!micAvailable || !step) return;
    start(`guided_${step.id}`, transcript => {
      setInputVal(transcript);
      submitRef.current(transcript);
    });
  }, [micAvailable, step, start]);

  const skip = useCallback(() => { setLastConfirm(null); setError(null); setInputVal(""); setStepIndex(i => i + 1); }, []);

  const isDone = stepIndex >= GUIDED_STEPS.length;

  return { active, open, close, step, stepIndex, isDone, inputVal, setInputVal, processing, lastConfirm, error, isListening, startMic, submit, skip, inputRef, micAvailable };
}

function GuidedVoiceWizard({ hook }) {
  const { active, close, step, stepIndex, isDone, inputVal, setInputVal, processing, lastConfirm, error, isListening, startMic, submit, skip, inputRef, micAvailable } = hook;
  if (!active) return null;

  if (isDone) return (
    <div className="guided-overlay" onClick={e => e.target === e.currentTarget && close()}>
      <div className="guided-card">
        <div className="guided-done-card">
          <div className="guided-done-icon">✅</div>
          <div className="guided-done-title">Resume built!</div>
          <div className="guided-done-sub">Your profile is ready. Review it in the editor and add more detail anytime.</div>
          <button className="guided-next" style={{ marginTop: 20 }} onClick={close}>View my resume</button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="guided-overlay" onClick={e => e.target === e.currentTarget && close()}>
      <div className="guided-card">
        <div className="guided-header">
          <span className="guided-title">Voice Resume Builder</span>
          <span className="guided-step-badge">Step {stepIndex + 1} of {GUIDED_STEPS.length}</span>
        </div>
        <div className="guided-body">
          {lastConfirm && <div className="guided-confirmation">✓ {lastConfirm}</div>}
          {error      && <div className="guided-error">⚠ {error}</div>}
          <div className="guided-question">{step.question}</div>
          {step.hint  && <div className="guided-hint">{step.hint}</div>}
          <div className="guided-input-row">
            <input
              ref={inputRef}
              className={`guided-input${isListening ? " gv-listening" : ""}`}
              value={inputVal}
              onChange={e => setInputVal(e.target.value)}
              onKeyDown={e => e.key === "Enter" && !processing && submit()}
              placeholder={isListening ? "Listening…" : "Type or speak your answer…"}
              disabled={processing}
              autoFocus
            />
            <button
              className={`guided-mic-btn${isListening ? " gv-listening" : ""}`}
              onClick={startMic}
              disabled={!micAvailable || processing}
              title={micAvailable ? "Click to speak" : "Microphone unavailable"}
            >
              <MicIcon active={isListening} />
              {isListening && <span className="sf-pulse" />}
            </button>
          </div>
        </div>
        <div className="guided-footer">
          <div className="guided-progress">
            {GUIDED_STEPS.map((s, i) => (
              <div key={s.id} className={`guided-dot${i < stepIndex ? " done" : i === stepIndex ? " current" : ""}`} />
            ))}
          </div>
          <div className="guided-actions">
            {step.optional && <button className="guided-skip" onClick={skip} disabled={processing}>Skip</button>}
            <button
              className="guided-next"
              onClick={() => submit()}
              disabled={processing || (!inputVal.trim() && !step.optional)}
            >
              {processing ? "…" : "Next →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── SHARED COMPONENTS ─────────────────────────────────────────────────────────

function Field({ id, label, value, onChange, multi, rows = 4, listening, onMic, micAvailable = true, placeholder, className = "" }) {
  const active = listening === id;
  return (
    <div className={`sf-field ${className}`}>
      {label && <label className="sf-label">{label}</label>}
      <div className="sf-input-wrap">
        {multi
          ? <textarea className={`sf-input sf-textarea${active ? " sf-listening" : ""}`} value={value} onChange={e => onChange(e.target.value)} rows={rows} placeholder={placeholder} />
          : <input className={`sf-input${active ? " sf-listening" : ""}`} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />
        }
        <button
          disabled={!micAvailable}
          className={`sf-mic${multi ? " sf-mic-textarea" : ""}${active ? " sf-mic-active" : ""}`}
          onClick={() => micAvailable && onMic(id, onChange)}
          style={micAvailable ? {} : { opacity:0.3, cursor:"not-allowed" }}
          title={micAvailable ? "Dictate this field" : "Microphone unavailable"}
        >
          <MicIcon active={active} />
          {active && <span className="sf-pulse" />}
        </button>
      </div>
    </div>
  );
}

// ── EDITOR TABS ───────────────────────────────────────────────────────────────
function PersonalTab({ profile, setProfile, listening, onMic, micAvailable }) {
  const [loading, setLoading] = useState(false);
  const upd = k => v => setProfile(d => ({ ...d, personal: { ...d.personal, [k]: v } }));
  const genSummary = async () => {
    if (!profile.personal.name) { showToast("Add your name first.", "warn"); return; }
    setLoading(true);
    try {
      const exp = profile.experience.map(e => `${e.title} at ${e.company}`).join(", ") || "various roles";
      const skills = profile.skills.map(s => s.name).join(", ") || "various skills";
      const r = await callClaude(`Write a 2-3 sentence professional summary for ${profile.personal.name}. Experience: ${exp}. Skills: ${skills}. Punchy and ATS-friendly.`);
      if (r) setProfile(d => ({ ...d, personal: { ...d.personal, summary: r } }));
    } finally { setLoading(false); }
  };
  return (
    <div className="tab-content">
      <div className="field-grid">
        {["name","email","phone","location","website","linkedin"].map(k => (
          <Field key={k} id={k} label={k.charAt(0).toUpperCase()+k.slice(1)} value={profile.personal[k]} onChange={upd(k)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder={k === "name" ? "Jane Smith" : k === "email" ? "jane@example.com" : ""} />
        ))}
      </div>
      <div className="sf-field">
        <div className="row"><label className="sf-label">Master Summary</label><span className="spacer" /><button className="ai-btn" onClick={genSummary} disabled={loading}>{loading ? "✨ Writing…" : "✨ AI Generate"}</button></div>
        <div className="sf-input-wrap">
          <textarea className={`sf-input sf-textarea${listening === "summary" ? " sf-listening" : ""}`} value={profile.personal.summary} onChange={e => setProfile(d => ({ ...d, personal: { ...d.personal, summary: e.target.value } }))} placeholder="Master summary — versions can override this per role" rows={3} />
          <button
            disabled={!micAvailable}
            className={`sf-mic sf-mic-textarea${listening === "summary" ? " sf-mic-active" : ""}`}
            onClick={() => micAvailable && onMic("summary", v => setProfile(d => ({ ...d, personal: { ...d.personal, summary: v } })))}
            style={micAvailable ? {} : { opacity: 0.3, cursor: "not-allowed" }}
            title={micAvailable ? "Dictate summary" : "Microphone unavailable"}
          >
            <MicIcon active={listening === "summary"} />{listening === "summary" && <span className="sf-pulse" />}
          </button>
        </div>
      </div>
    </div>
  );
}

function ExperienceTab({ profile, setProfile, listening, onMic, micAvailable }) {
  const [loading, setLoading] = useState({});
  const add = () => setProfile(d => ({ ...d, experience: [...d.experience, { id: `e_${Date.now()}`, title: "", company: "", dates: "", location: "", bullets: [""] }] }));
  const upd = (id, k, v) => setProfile(d => ({ ...d, experience: d.experience.map(e => e.id === id ? { ...e, [k]: v } : e) }));
  const rm = id => setProfile(d => ({ ...d, experience: d.experience.filter(e => e.id !== id) }));
  const addBullet = id => setProfile(d => ({ ...d, experience: d.experience.map(e => e.id === id ? { ...e, bullets: [...e.bullets, ""] } : e) }));
  const updBullet = (id, i, v) => setProfile(d => ({ ...d, experience: d.experience.map(e => e.id === id ? { ...e, bullets: e.bullets.map((b, j) => j === i ? v : b) } : e) }));
  const rmBullet = (id, i) => setProfile(d => ({ ...d, experience: d.experience.map(e => e.id === id ? { ...e, bullets: e.bullets.filter((_, j) => j !== i) } : e) }));
  const genBullets = async (exp) => {
    if (!exp.title || !exp.company) { showToast("Fill in title and company first.", "warn"); return; }
    setLoading(l => ({ ...l, [exp.id]: true }));
    try {
      const r = await callClaude(`Generate 4 strong resume bullets for: ${exp.title} at ${exp.company}. Action verbs, metrics where logical. One per line, no numbering or dashes.`);
      if (r) {
        const bullets = r.split("\n").filter(b => b.trim()).map(b => b.replace(/^[-•·]\s*/, ""));
        setProfile(d => ({ ...d, experience: d.experience.map(e => e.id === exp.id ? { ...e, bullets } : e) }));
      }
    } finally { setLoading(l => ({ ...l, [exp.id]: false })); }
  };
  return (
    <div className="tab-content">
      {profile.experience.map(exp => (
        <div key={exp.id} className="section-card">
          <div className="section-card-header"><h4>{exp.title || exp.company || "New Position"}</h4><button className="btn-danger" onClick={() => rm(exp.id)}>Remove</button></div>
          <div className="section-inner-grid">
            <Field id={`title-${exp.id}`} label="Job Title" value={exp.title} onChange={v => upd(exp.id,"title",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="Software Engineer" />
            <Field id={`company-${exp.id}`} label="Company" value={exp.company} onChange={v => upd(exp.id,"company",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="Acme Corp" />
            <Field id={`dates-${exp.id}`} label="Dates" value={exp.dates} onChange={v => upd(exp.id,"dates",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="Jan 2022 – Present" />
            <Field id={`loc-${exp.id}`} label="Location" value={exp.location} onChange={v => upd(exp.id,"location",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="Remote" />
          </div>
          <div className="bullets-header"><span className="bullets-label">Bullets</span><button className="ai-btn" onClick={() => genBullets(exp)} disabled={loading[exp.id]}>{loading[exp.id] ? "✨ Writing…" : "✨ AI Bullets"}</button></div>
          {exp.bullets.map((b, i) => {
            const bText = typeof b === "string" ? b : b?.text || "";
            return <div key={i} className="bullet-row"><input value={bText} onChange={e => updBullet(exp.id, i, e.target.value)} placeholder="Achievement or responsibility…" /><button className="bullet-rm" onClick={() => rmBullet(exp.id, i)}>×</button></div>;
          })}
          <button className="btn-ghost mt" onClick={() => addBullet(exp.id)}>+ Add bullet</button>
        </div>
      ))}
      <button className="add-btn" onClick={add}>+ Add Experience</button>
    </div>
  );
}

function EducationTab({ profile, setProfile, listening, onMic, micAvailable }) {
  const add = () => setProfile(d => ({ ...d, education: [...d.education, { id: `ed_${Date.now()}`, degree: "", school: "", dates: "", gpa: "", location: "" }] }));
  const upd = (id, k, v) => setProfile(d => ({ ...d, education: d.education.map(e => e.id === id ? { ...e, [k]: v } : e) }));
  const rm = id => setProfile(d => ({ ...d, education: d.education.filter(e => e.id !== id) }));
  return (
    <div className="tab-content">
      {profile.education.map(edu => (
        <div key={edu.id} className="section-card">
          <div className="section-card-header"><h4>{edu.degree || edu.school || "New Education"}</h4><button className="btn-danger" onClick={() => rm(edu.id)}>Remove</button></div>
          <div className="section-inner-grid">
            <Field id={`deg-${edu.id}`} label="Degree" value={edu.degree} onChange={v => upd(edu.id,"degree",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="B.S. Computer Science" />
            <Field id={`sch-${edu.id}`} label="School" value={edu.school} onChange={v => upd(edu.id,"school",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="State University" />
            <Field id={`edates-${edu.id}`} label="Dates" value={edu.dates} onChange={v => upd(edu.id,"dates",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="2018 – 2022" />
            <Field id={`gpa-${edu.id}`} label="GPA" value={edu.gpa} onChange={v => upd(edu.id,"gpa",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="3.8" />
          </div>
        </div>
      ))}
      <button className="add-btn" onClick={add}>+ Add Education</button>
    </div>
  );
}

function SkillsTab({ profile, setProfile }) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const add = () => {
    if (!input.trim()) return;
    setProfile(d => ({ ...d, skills: [...d.skills, { id: `s_${Date.now()}`, name: input.trim() }] }));
    setInput("");
  };
  const rm = id => setProfile(d => ({ ...d, skills: d.skills.filter(s => s.id !== id) }));
  const suggest = async () => {
    const exp = profile.experience.map(e => `${e.title} at ${e.company}`).join(", ") || "general professional work";
    setLoading(true);
    try {
      const r = await callClaude(`Suggest 10 in-demand skills for: ${exp}. Return only a comma-separated list of skill names, nothing else.`);
      if (r) {
        const suggested = r.split(",").map(s => s.trim()).filter(Boolean);
        const existing = new Set(profile.skills.map(s => s.name.toLowerCase()));
        const newSkills = suggested.filter(s => !existing.has(s.toLowerCase())).map(name => ({ id: `s_${Date.now()}_${Math.random().toString(36).slice(2,5)}`, name }));
        setProfile(d => ({ ...d, skills: [...d.skills, ...newSkills] }));
      }
    } finally { setLoading(false); }
  };
  return (
    <div className="tab-content">
      <div className="row"><span className="sf-label">Skills</span><span className="spacer" /><button className="ai-btn" onClick={suggest} disabled={loading}>{loading ? "✨ Thinking…" : "✨ AI Suggest"}</button></div>
      <div className="skill-chips">
        {profile.skills.map(s => <span key={s.id} className="skill-chip">{s.name}<button onClick={() => rm(s.id)}>×</button></span>)}
        {profile.skills.length === 0 && <span style={{ color:"var(--muted)", fontSize:"0.78rem" }}>No skills added yet.</span>}
      </div>
      <div className="skill-add-row">
        <input value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === "Enter" && add()} placeholder="e.g. React, Python, Project Management…" />
        <button className="btn btn-primary" onClick={add}>Add</button>
      </div>
    </div>
  );
}

function CertsTab({ profile, setProfile, listening, onMic, micAvailable }) {
  const add = () => setProfile(d => ({ ...d, certifications: [...d.certifications, { id: `c_${Date.now()}`, name: "", issuer: "", date: "" }] }));
  const upd = (id, k, v) => setProfile(d => ({ ...d, certifications: d.certifications.map(c => c.id === id ? { ...c, [k]: v } : c) }));
  const rm = id => setProfile(d => ({ ...d, certifications: d.certifications.filter(c => c.id !== id) }));
  return (
    <div className="tab-content">
      {profile.certifications.map(cert => (
        <div key={cert.id} className="section-card">
          <div className="section-card-header"><h4>{cert.name || "New Certification"}</h4><button className="btn-danger" onClick={() => rm(cert.id)}>Remove</button></div>
          <div className="section-inner-grid">
            <Field id={`cname-${cert.id}`} label="Certification" value={cert.name} onChange={v => upd(cert.id,"name",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="AWS Solutions Architect" />
            <Field id={`cissuer-${cert.id}`} label="Issuer" value={cert.issuer} onChange={v => upd(cert.id,"issuer",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="Amazon Web Services" />
            <Field id={`cdate-${cert.id}`} label="Date" value={cert.date} onChange={v => upd(cert.id,"date",v)} listening={listening} onMic={onMic} micAvailable={micAvailable} placeholder="March 2023" className="field-full" />
          </div>
        </div>
      ))}
      <button className="add-btn" onClick={add}>+ Add Certification</button>
    </div>
  );
}


// ── CV SECTIONS EDITOR ───────────────────────────────────────────────────────
function CvTab({ profile, setProfile }) {
  const [sub, setSub] = useState("projects");

  const upd = (section, id, field, val) =>
    setProfile(p => ({ ...p, [section]: p[section].map(e => e.id === id ? { ...e, [field]: val } : e) }));
  const rm  = (section, id) =>
    setProfile(p => ({ ...p, [section]: p[section].filter(e => e.id !== id) }));
  const addItem = (section, blank) =>
    setProfile(p => ({ ...p, [section]: [...(p[section] || []), { id: `${section}_${Date.now()}`, ...blank }] }));

  const addBullet = (section, id) =>
    setProfile(p => ({ ...p, [section]: p[section].map(e => e.id === id ? { ...e, bullets: [...(e.bullets||[]), ""] } : e) }));
  const updBullet = (section, id, i, val) =>
    setProfile(p => ({ ...p, [section]: p[section].map(e => e.id === id ? { ...e, bullets: e.bullets.map((b,j) => j===i ? val : b) } : e) }));
  const rmBullet  = (section, id, i) =>
    setProfile(p => ({ ...p, [section]: p[section].map(e => e.id === id ? { ...e, bullets: e.bullets.filter((_,j) => j!==i) } : e) }));

  const SubTab = ({ id, label }) => (
    <button className={`tab${sub===id?" active":""}`} onClick={() => setSub(id)}>{label}</button>
  );

  return (
    <div className="tab-content">
      <div className="tabs" style={{ marginBottom:12 }}>
        <SubTab id="projects"     label="Projects" />
        <SubTab id="publications" label="Publications" />
        <SubTab id="awards"       label="Awards" />
        <SubTab id="conferences"  label="Conferences" />
      </div>

      {sub === "projects" && (
        <>
          {(profile.projects||[]).map(p => (
            <div key={p.id} className="section-card">
              <div className="section-card-header"><h4>{p.title||"New Project"}</h4><button className="btn-danger" onClick={() => rm("projects",p.id)}>Remove</button></div>
              <div className="section-inner-grid">
                <div className="sf-field field-full"><label className="sf-label">Title</label><input className="sf-input" value={p.title||""} onChange={e => upd("projects",p.id,"title",e.target.value)} placeholder="Payments Platform Rebuild" /></div>
                <div className="sf-field"><label className="sf-label">Role</label><input className="sf-input" value={p.role||""} onChange={e => upd("projects",p.id,"role",e.target.value)} placeholder="Tech Lead" /></div>
                <div className="sf-field"><label className="sf-label">Dates</label><input className="sf-input" value={p.dates||""} onChange={e => upd("projects",p.id,"dates",e.target.value)} placeholder="2022–2023" /></div>
                <div className="sf-field field-full"><label className="sf-label">URL (optional)</label><input className="sf-input" value={p.url||""} onChange={e => upd("projects",p.id,"url",e.target.value)} placeholder="https://github.com/…" /></div>
                <div className="sf-field field-full"><label className="sf-label">Description</label><textarea className="sf-input sf-textarea" rows={2} value={p.description||""} onChange={e => upd("projects",p.id,"description",e.target.value)} placeholder="Brief overview…" /></div>
              </div>
              <div className="bullets-header"><span className="bullets-label">Highlights</span></div>
              {(p.bullets||[]).map((b,i) => (
                <div key={i} className="bullet-row">
                  <input value={b} onChange={e => updBullet("projects",p.id,i,e.target.value)} placeholder="Key achievement or deliverable…" />
                  <button className="bullet-rm" onClick={() => rmBullet("projects",p.id,i)}>×</button>
                </div>
              ))}
              <button className="btn-ghost mt" onClick={() => addBullet("projects",p.id)}>+ Add bullet</button>
            </div>
          ))}
          <button className="add-btn" onClick={() => addItem("projects",{title:"",role:"",dates:"",url:"",description:"",bullets:[]})}>+ Add Project</button>
        </>
      )}

      {sub === "publications" && (
        <>
          {(profile.publications||[]).map(p => (
            <div key={p.id} className="section-card">
              <div className="section-card-header"><h4>{p.title||"New Publication"}</h4><button className="btn-danger" onClick={() => rm("publications",p.id)}>Remove</button></div>
              <div className="section-inner-grid">
                <div className="sf-field field-full"><label className="sf-label">Title</label><input className="sf-input" value={p.title||""} onChange={e => upd("publications",p.id,"title",e.target.value)} placeholder="Research paper or article title" /></div>
                <div className="sf-field"><label className="sf-label">Venue / Journal</label><input className="sf-input" value={p.venue||""} onChange={e => upd("publications",p.id,"venue",e.target.value)} placeholder="NeurIPS 2023" /></div>
                <div className="sf-field"><label className="sf-label">Date</label><input className="sf-input" value={p.date||""} onChange={e => upd("publications",p.id,"date",e.target.value)} placeholder="December 2023" /></div>
                <div className="sf-field field-full"><label className="sf-label">URL (optional)</label><input className="sf-input" value={p.url||""} onChange={e => upd("publications",p.id,"url",e.target.value)} placeholder="https://arxiv.org/…" /></div>
                <div className="sf-field field-full"><label className="sf-label">Description</label><textarea className="sf-input sf-textarea" rows={2} value={p.description||""} onChange={e => upd("publications",p.id,"description",e.target.value)} placeholder="Abstract or summary…" /></div>
              </div>
            </div>
          ))}
          <button className="add-btn" onClick={() => addItem("publications",{title:"",venue:"",date:"",url:"",description:""})}>+ Add Publication</button>
        </>
      )}

      {sub === "awards" && (
        <>
          {(profile.awards||[]).map(a => (
            <div key={a.id} className="section-card">
              <div className="section-card-header"><h4>{a.title||"New Award"}</h4><button className="btn-danger" onClick={() => rm("awards",a.id)}>Remove</button></div>
              <div className="section-inner-grid">
                <div className="sf-field"><label className="sf-label">Title</label><input className="sf-input" value={a.title||""} onChange={e => upd("awards",a.id,"title",e.target.value)} placeholder="Best Paper Award" /></div>
                <div className="sf-field"><label className="sf-label">Issuer</label><input className="sf-input" value={a.issuer||""} onChange={e => upd("awards",a.id,"issuer",e.target.value)} placeholder="IEEE" /></div>
                <div className="sf-field field-full"><label className="sf-label">Date</label><input className="sf-input" value={a.date||""} onChange={e => upd("awards",a.id,"date",e.target.value)} placeholder="2023" /></div>
                <div className="sf-field field-full"><label className="sf-label">Description</label><textarea className="sf-input sf-textarea" rows={2} value={a.description||""} onChange={e => upd("awards",a.id,"description",e.target.value)} placeholder="Brief description…" /></div>
              </div>
            </div>
          ))}
          <button className="add-btn" onClick={() => addItem("awards",{title:"",issuer:"",date:"",description:""})}>+ Add Award</button>
        </>
      )}

      {sub === "conferences" && (
        <>
          {(profile.conferences||[]).map(c => (
            <div key={c.id} className="section-card">
              <div className="section-card-header"><h4>{c.title||"New Conference"}</h4><button className="btn-danger" onClick={() => rm("conferences",c.id)}>Remove</button></div>
              <div className="section-inner-grid">
                <div className="sf-field"><label className="sf-label">Conference</label><input className="sf-input" value={c.title||""} onChange={e => upd("conferences",c.id,"title",e.target.value)} placeholder="ICML 2023" /></div>
                <div className="sf-field"><label className="sf-label">Role</label><input className="sf-input" value={c.role||""} onChange={e => upd("conferences",c.id,"role",e.target.value)} placeholder="Speaker" /></div>
                <div className="sf-field"><label className="sf-label">Date</label><input className="sf-input" value={c.date||""} onChange={e => upd("conferences",c.id,"date",e.target.value)} placeholder="July 2023" /></div>
                <div className="sf-field"><label className="sf-label">Location</label><input className="sf-input" value={c.location||""} onChange={e => upd("conferences",c.id,"location",e.target.value)} placeholder="Honolulu, HI" /></div>
              </div>
            </div>
          ))}
          <button className="add-btn" onClick={() => addItem("conferences",{title:"",role:"",date:"",location:""})}>+ Add Conference</button>
        </>
      )}
    </div>
  );
}

// ── VERSION EDITOR ────────────────────────────────────────────────────────────
const SEC_LABELS = { summary:"Profile", experience:"Experience", education:"Education", skills:"Skills", certifications:"Certifications", projects:"Projects", publications:"Publications", awards:"Awards", conferences:"Conferences" };

function VersionEditor({ version, setVersion, profile }) {
  const [open, setOpen] = useState(true);
  const updV = patch => setVersion(v => ({ ...v, ...patch }));

  // toggle a section's visibility in sectionOrder
  const toggleSection = (key) => {
    const cur = version.sectionOrder;
    if (cur.includes(key)) updV({ sectionOrder: cur.filter(k => k !== key) });
    else updV({ sectionOrder: [...cur, key] });
  };
  // move section left/right in order
  const moveSection = (key, dir) => {
    const arr = [...version.sectionOrder];
    const i = arr.indexOf(key);
    if (i < 0) return;
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    updV({ sectionOrder: arr });
  };

  const toggleExp = id => updV({ hiddenExpIds: version.hiddenExpIds.includes(id) ? version.hiddenExpIds.filter(x => x !== id) : [...version.hiddenExpIds, id] });
  const toggleSkill = id => updV({ hiddenSkillIds: version.hiddenSkillIds.includes(id) ? version.hiddenSkillIds.filter(x => x !== id) : [...version.hiddenSkillIds, id] });

  const setBulletOverride = (expId, idx, val) => {
    const cur = version.bulletOverrides[expId] || {};
    const masterBullet = (profile.experience.find(e => e.id === expId)?.bullets[idx]) || "";
    const masterText = typeof masterBullet === "string" ? masterBullet : masterBullet?.text || "";
    const isReset = val === masterText;
    const updated = { ...cur, [idx]: val };
    if (isReset) delete updated[idx];
    const newOverrides = { ...version.bulletOverrides, [expId]: updated };
    if (!Object.keys(updated).length) delete newOverrides[expId];
    updV({ bulletOverrides: newOverrides });
  };

  const resetBulletOverride = (expId, idx) => {
    const cur = { ...(version.bulletOverrides[expId] || {}) };
    delete cur[idx];
    const newOverrides = { ...version.bulletOverrides };
    if (!Object.keys(cur).length) delete newOverrides[expId];
    else newOverrides[expId] = cur;
    updV({ bulletOverrides: newOverrides });
  };

  const [summaryLoading, setSummaryLoading] = useState(false);
  const genSummaryOverride = async () => {
    if (!profile.personal.name) { showToast("Add your name to the master profile first.", "warn"); return; }
    setSummaryLoading(true);
    try {
      const exp = profile.experience.filter(e => !version.hiddenExpIds.includes(e.id)).map(e => `${e.title} at ${e.company}`).join(", ") || "various roles";
      const skills = profile.skills.filter(s => !version.hiddenSkillIds.includes(s.id)).map(s => s.name).join(", ") || "various skills";
      const r = await callClaude(`Write a 2-3 sentence targeted summary for ${profile.personal.name} applying to a ${version.label} role. Visible experience: ${exp}. Relevant skills: ${skills}. Punchy and ATS-friendly.`);
      if (r) updV({ summaryOverride: r });
    } finally { setSummaryLoading(false); }
  };

  return (
    <div className="version-editor">
      <div className="version-editor-header">
        <span className="version-editor-title">
          Version settings — {version.label}
          {version.isCV && <span style={{ marginLeft:8, fontSize:"0.6rem", fontWeight:700, letterSpacing:".05em", textTransform:"uppercase", color:"#2563eb", background:"#eff6ff", border:"1px solid #bfdbfe", borderRadius:4, padding:"1px 6px" }}>CV</span>}
        </span>
        <button className="btn-ghost" onClick={() => setOpen(o => !o)}>{open ? "▲ collapse" : "▼ expand"}</button>
      </div>
      {open && (
        <div className="version-editor-body">

          {/* Name */}
          <div className="ve-section">
            <span className="ve-label">Version name</span>
            <div className="ve-name-row">
              <input value={version.label} onChange={e => updV({ label: e.target.value })} placeholder="e.g. Staff Engineer — Infrastructure" />
            </div>
          </div>

          {/* Theme */}
          <div className="ve-section">
            <span className="ve-label">Theme</span>
            <div className="ve-theme-row">
              {THEMES.map(t => (
                <button key={t.id} className={`ve-theme-btn${version.themeId === t.id ? " active" : ""}`} onClick={() => updV({ themeId: t.id })}>
                  {t.label}{t.safe && <span className="ve-safe-badge">ATS</span>}
                </button>
              ))}
            </div>
          </div>

          {/* Section order / visibility */}
          <div className="ve-section">
            <span className="ve-label">Sections — reorder or hide</span>
            {version.isCV && (
              <p style={{ fontSize:"0.7rem", color:"var(--muted)", marginBottom:6, lineHeight:1.4 }}>
                CV version — all 9 sections available. Use ✕ / + to show or hide each section.
              </p>
            )}
            <div className="ve-section-order">
              {(version.isCV ? CV_SECTION_KEYS : SECTION_KEYS).map(key => {
                const visible = version.sectionOrder.includes(key);
                return (
                  <div key={key} className={`ve-sec-chip${!visible ? " hidden-sec" : ""}`}>
                    <span>{SEC_LABELS[key]}</span>
                    {visible && (
                      <div className="ve-reorder-btns">
                        <button className="ve-reorder-btn" onClick={() => moveSection(key, -1)} title="Move left">←</button>
                        <button className="ve-reorder-btn" onClick={() => moveSection(key, 1)} title="Move right">→</button>
                      </div>
                    )}
                    <button onClick={() => toggleSection(key)} title={visible ? "Hide section" : "Show section"}>{visible ? "✕" : "+"}</button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Summary override */}
          <div className="ve-section">
            <span className="ve-label">Summary override {version.summaryOverride !== null ? <span style={{ color:"#7c3aed", fontSize:"0.6rem" }}>● custom</span> : <span style={{ color:"var(--muted)", fontSize:"0.6rem" }}>using master</span>}</span>
            <div className="ve-summary-wrap">
              <textarea rows={3} value={version.summaryOverride !== null ? version.summaryOverride : profile.personal.summary}
                onChange={e => updV({ summaryOverride: e.target.value })}
                placeholder="Leave blank to use master summary, or write a targeted version…" />
            </div>
            <div className="ve-summary-controls">
              <button className="ai-btn" onClick={genSummaryOverride} disabled={summaryLoading}>{summaryLoading ? "✨ Writing…" : "✨ AI — target this role"}</button>
              {version.summaryOverride !== null && <button className="btn-ghost" onClick={() => updV({ summaryOverride: null })}>↩ Reset to master</button>}
            </div>
          </div>

          {/* Job visibility */}
          {profile.experience.length > 0 && (
            <div className="ve-section">
              <span className="ve-label">Jobs — show / hide</span>
              <div className="ve-toggle-list">
                {profile.experience.map(e => {
                  const hidden = version.hiddenExpIds.includes(e.id);
                  return (
                    <div key={e.id} className={`ve-toggle-row${hidden ? " hidden-item" : ""}`}>
                      <span className="ve-toggle-name">{e.title || "(untitled)"}<span className="ve-toggle-sub">{e.company}</span></span>
                      <Toggle checked={!hidden} onChange={v => toggleExp(e.id)} />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Skill visibility */}
          {profile.skills.length > 0 && (
            <div className="ve-section">
              <span className="ve-label">Skills — show / hide</span>
              <div className="ve-toggle-list">
                {profile.skills.map(s => {
                  const hidden = version.hiddenSkillIds.includes(s.id);
                  return (
                    <div key={s.id} className={`ve-toggle-row${hidden ? " hidden-item" : ""}`}>
                      <span className="ve-toggle-name">{s.name}</span>
                      <Toggle checked={!hidden} onChange={() => toggleSkill(s.id)} />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bullet overrides */}
          {profile.experience.filter(e => !version.hiddenExpIds.includes(e.id) && e.bullets.filter(b => (typeof b === "string" ? b : b?.text || "").trim()).length > 0).length > 0 && (
            <div className="ve-section">
              <span className="ve-label">Bullet overrides — rewrite per version</span>
              <div className="ve-bullet-list">
                {profile.experience.filter(e => !version.hiddenExpIds.includes(e.id)).map(exp => {
                  const expOverrides = version.bulletOverrides[exp.id] || {};
                  const bullets = exp.bullets.map(b => typeof b === "string" ? b : b?.text || "").filter(b => b.trim());
                  if (!bullets.length) return null;
                  return (
                    <div key={exp.id} className="ve-bullet-exp">
                      <div className="ve-bullet-exp-header">
                        <span>{exp.title} — {exp.company}</span>
                        {Object.keys(expOverrides).length > 0 && <span style={{ fontSize:"0.65rem", color:"#7c3aed" }}>● {Object.keys(expOverrides).length} overridden</span>}
                      </div>
                      <div className="ve-bullet-exp-body">
                        {bullets.map((b, i) => {
                          const overrideVal = expOverrides[i];
                          const isOverridden = overrideVal !== undefined;
                          return (
                            <div key={i} className="ve-bullet-item">
                              <input
                                className={isOverridden ? "overridden" : ""}
                                value={isOverridden ? overrideVal : b}
                                onChange={e => setBulletOverride(exp.id, i, e.target.value)}
                                placeholder="Rewrite this bullet for this version…"
                              />
                              {isOverridden && <button className="ve-bullet-reset" onClick={() => resetBulletOverride(exp.id, i)}>↩ reset</button>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
}


// ── CAREER TIMELINE ───────────────────────────────────────────────────────────
//
// Pure-div visual timeline of the master profile's experience, education,
// certifications, awards, and projects.
//
// Layout:
//   Work items  → left column
//   Education   → right column
//   Both columns share a central vertical stem
//   Certs / Awards / Projects → milestone chips below the main grid
//
// Date parsing: parseYear() extracts the first/last 4-digit year from any
// date string so we don't need to enforce a specific format.
// ─────────────────────────────────────────────────────────────────────────────

const CURRENT_YEAR = new Date().getFullYear();

function parseYear(str) {
  if (!str) return null;
  if (/present|current|now/i.test(str)) return CURRENT_YEAR;
  const nums = str.match(/\d{4}/g);
  if (!nums) return null;
  return parseInt(nums[0], 10);
}

function parseYearRange(datesStr) {
  const str = datesStr || "";
  if (!str) return { start: null, end: null };
  if (/present|current|now/i.test(str)) {
    const nums = str.match(/\d{4}/g);
    return { start: nums ? parseInt(nums[0], 10) : null, end: CURRENT_YEAR };
  }
  const nums = str.match(/\d{4}/g);
  if (!nums) return { start: null, end: null };
  return { start: parseInt(nums[0], 10), end: parseInt(nums[nums.length - 1], 10) };
}

function TimelineCard({ item, type, expanded, onToggle, colorClass: colorClassProp }) {
  const colorClass = colorClassProp || {
    work: "tl-color-work", edu: "tl-color-edu",
    project: "tl-color-project",
  }[type] || "tl-color-work";

  const bullets = (item.bullets || []).map(b => typeof b === "string" ? b : b?.text || "").filter(b => b.trim());
  const hasMeta = bullets.length > 0 || item.description;

  return (
    <div
      className={`tl-card${expanded ? " expanded" : ""}`}
      onClick={hasMeta ? onToggle : undefined}
      style={{ cursor: hasMeta ? "pointer" : "default" }}
    >
      <div className="tl-connector" />
      <div className="tl-card-inner">
        <div className="tl-card-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="tl-card-title">{item.title || item.degree || item.role || "—"}</div>
            <div className="tl-card-sub">
              {item.company || item.school || ""}
              {item.location ? ` · ${item.location}` : ""}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flexShrink: 0 }}>
            <span className={`tl-card-type ${colorClass}`} />
            <span className="tl-card-dates">{item.dates || item.date || (item.gpa ? `GPA ${item.gpa}` : "")}</span>
          </div>
        </div>
        {expanded && hasMeta && (
          <div className="tl-card-expand">
            {bullets.length > 0 && <ul>{bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}
            {item.description && <p>{item.description}</p>}
            {item.url && <div style={{ fontSize: "0.68rem", color: "#2563eb", marginTop: 4 }}>{item.url}</div>}
          </div>
        )}
        {hasMeta && !expanded && (
          <div className="tl-expand-hint">▾ {bullets.length > 0 ? `${bullets.length} highlight${bullets.length > 1 ? "s" : ""}` : "details"}</div>
        )}
      </div>
    </div>
  );
}

function CareerTimeline({ profile }) {
  const [zoom, setZoom] = useState(60);       // px per year
  const [expanded, setExpanded] = useState({}); // id → bool

  const toggleExpand = (id) => setExpanded(e => ({ ...e, [id]: !e[id] }));

  // Gather all timed items (work + education)
  const workItems = (profile.experience || []).map(e => {
    const { start, end } = parseYearRange(e.dates);
    return { ...e, _start: start, _end: end, _type: "work" };
  }).filter(e => e._start);

  const eduItems = (profile.education || []).map(e => {
    const { start, end } = parseYearRange(e.dates);
    return { ...e, _start: start, _end: end, _type: "edu" };
  }).filter(e => e._start);

  const projectItems = (profile.projects || []).map(p => {
    const { start, end } = parseYearRange(p.dates);
    return { ...p, _start: start, _end: end, _type: "project" };
  }).filter(p => p._start);

  // Milestones (single-point items)
  const certItems  = (profile.certifications || []).filter(c => c.name);
  const awardItems = (profile.awards        || []).filter(a => a.title);

  const hasAny = workItems.length > 0 || eduItems.length > 0 || projectItems.length > 0;

  if (!hasAny && certItems.length === 0 && awardItems.length === 0) {
    return (
      <div className="timeline-wrap">
        <div className="tl-empty">
          <div className="tl-empty-icon">📅</div>
          <div>Add experience or education to see your career timeline.</div>
        </div>
      </div>
    );
  }

  // Year range for the axis — guard against empty arrays (spread of [] → Infinity)
  const timedItems = [...workItems, ...eduItems, ...projectItems];
  const allStarts  = timedItems.map(i => i._start).filter(Boolean);
  const allEnds    = timedItems.map(i => i._end || i._start).filter(Boolean);
  const minYear = allStarts.length ? Math.min(...allStarts) - 1 : CURRENT_YEAR - 5;
  const maxYear = allEnds.length   ? Math.max(...allEnds, CURRENT_YEAR) : CURRENT_YEAR;
  const span    = Math.max(maxYear - minYear, 1); // never 0 or negative

  // Sort chronologically, most recent first for display
  const sortedWork = [...workItems, ...projectItems].sort((a, b) => (b._start || 0) - (a._start || 0));
  const sortedEdu  = [...eduItems].sort((a, b) => (b._start || 0) - (a._start || 0));

  // Axis tick years
  const tickStep  = span > 20 ? 5 : span > 10 ? 2 : 1;
  const tickYears = [];
  for (let y = Math.ceil(minYear / tickStep) * tickStep; y <= maxYear; y += tickStep) tickYears.push(y);

  // Total height of stem in px
  const stemHeight = span * zoom;

  // Year → px from top
  const yPos = (year) => ((maxYear - year) / span) * stemHeight;

  const p = profile.personal;

  // Half-column width as a percentage of tl-body (stem is 2px at center)
  const HALF = "calc(50% - 13px)"; // 13px = stem half-width + connector width

  return (
    <div className="timeline-wrap">
      {/* Header */}
      <div className="tl-header">
        <div className="tl-name">{p.name || "Career Timeline"}</div>
        <div className="tl-legend">
          <div className="tl-legend-item"><span className="tl-legend-dot tl-color-work" />Work</div>
          <div className="tl-legend-item"><span className="tl-legend-dot tl-color-edu" />Education</div>
          {projectItems.length > 0 && <div className="tl-legend-item"><span className="tl-legend-dot tl-color-project" />Projects</div>}
        </div>
      </div>

      {/* Zoom control */}
      <div className="tl-zoom">
        <span>Zoom</span>
        <input type="range" min="30" max="140" value={zoom} onChange={e => setZoom(+e.target.value)} />
        <span style={{ minWidth: 28, textAlign: "right" }}>{zoom}px/yr</span>
      </div>

      {/* Main grid — one position:relative container, everything absolute inside */}
      {hasAny && (
        <div
          className="tl-body"
          style={{ position: "relative", height: stemHeight + 60, marginTop: 24 }}
        >
          {/* Vertical stem — centered */}
          <div style={{
            position: "absolute", left: "50%", top: 0,
            transform: "translateX(-50%)",
            width: 2, height: stemHeight + 20,
            background: "var(--rule)",
          }}>
            {/* Top/bottom caps */}
            <div style={{ position:"absolute", left:"50%", top:-5, transform:"translateX(-50%)", width:10, height:10, borderRadius:"50%", background:"var(--rule)" }} />
            <div style={{ position:"absolute", left:"50%", bottom:-5, transform:"translateX(-50%)", width:10, height:10, borderRadius:"50%", background:"var(--rule)" }} />
          </div>

          {/* Year tick marks — rendered in body so labels have room */}
          {tickYears.map(y => {
            const top = yPos(y);
            return (
              <div key={y} style={{ position:"absolute", top, left:"50%", transform:"translateX(-50%)", display:"flex", alignItems:"center", pointerEvents:"none" }}>
                {/* tick line spans across stem */}
                <div style={{ width:14, height:1, background:"var(--rule)", marginLeft:-7 }} />
                {/* label goes left of stem */}
                <span style={{ position:"absolute", right:"calc(100% + 4px)", fontSize:"0.6rem", color:"var(--muted)", whiteSpace:"nowrap", transform:"translateX(0)" }}>
                  {y}
                </span>
              </div>
            );
          })}

          {/* LEFT column — work + projects */}
          {sortedWork.map(item => {
            const top = yPos(item._start || maxYear);
            const colorClass = item._type === "project" ? "tl-color-project" : "tl-color-work";
            return (
              <div key={item.id} style={{
                position: "absolute", top, right: "calc(50% + 13px)",
                width: HALF, display: "flex", justifyContent: "flex-end",
              }}>
                {/* Horizontal connector to stem */}
                <div style={{
                  position:"absolute", right:-13, top:16,
                  width:13, height:2, background:"var(--rule)",
                }}>
                  <div style={{ position:"absolute", right:-4, top:"50%", transform:"translateY(-50%)", width:8, height:8, borderRadius:"50%", background:"white", border:"2px solid var(--rule)" }} />
                </div>
                <TimelineCard
                  item={item} type={item._type}
                  expanded={!!expanded[item.id]}
                  onToggle={() => toggleExpand(item.id)}
                  colorClass={colorClass}
                />
              </div>
            );
          })}

          {/* RIGHT column — education */}
          {sortedEdu.map(item => {
            const top = yPos(item._start || maxYear);
            return (
              <div key={item.id} style={{
                position: "absolute", top, left: "calc(50% + 13px)",
                width: HALF,
              }}>
                {/* Horizontal connector to stem */}
                <div style={{
                  position:"absolute", left:-13, top:16,
                  width:13, height:2, background:"var(--rule)",
                }}>
                  <div style={{ position:"absolute", left:-4, top:"50%", transform:"translateY(-50%)", width:8, height:8, borderRadius:"50%", background:"white", border:"2px solid var(--rule)" }} />
                </div>
                <TimelineCard
                  item={item} type="edu"
                  expanded={!!expanded[item.id]}
                  onToggle={() => toggleExpand(item.id)}
                  colorClass="tl-color-edu"
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Milestones */}
      {(certItems.length > 0 || awardItems.length > 0) && (
        <div className="tl-milestones">
          {certItems.length > 0 && (
            <div className="tl-milestone-section">
              <div className="tl-milestone-label">Certifications</div>
              <div className="tl-milestone-list">
                {certItems.map(c => (
                  <div key={c.id} className="tl-milestone-chip">
                    <span className="tl-milestone-chip-dot tl-color-cert" />
                    <span className="tl-milestone-name">{c.name}</span>
                    {c.date && <span className="tl-milestone-date">{c.date}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {awardItems.length > 0 && (
            <div className="tl-milestone-section">
              <div className="tl-milestone-label">Awards & Honors</div>
              <div className="tl-milestone-list">
                {awardItems.map(a => (
                  <div key={a.id} className="tl-milestone-chip">
                    <span className="tl-milestone-chip-dot tl-color-award" />
                    <span className="tl-milestone-name">{a.title}</span>
                    {(a.issuer || a.date) && (
                      <span className="tl-milestone-date">
                        {[a.issuer, a.date].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── RESUME PREVIEW ────────────────────────────────────────────────────────────
function ResumePreview({ resolved, themeId, isCV }) {
  const { personal: p, experience, education, skills, certifications,
          projects = [], publications = [], awards = [], conferences = [],
          sectionOrder } = resolved;
  const hasAny = p.name || experience.length || education.length || skills.length
              || projects.length || publications.length || awards.length || conferences.length;
  const cls = `preview-paper theme-${themeId}${isCV ? " is-cv" : ""}`;

  const sections = {
    summary: p.summary && (
      <div key="summary">
        <div className="rv-section-title">Profile</div>
        <p className="rv-summary">{p.summary}</p>
      </div>
    ),
    experience: experience.length > 0 && (
      <div key="experience">
        <div className="rv-section-title">Experience</div>
        {experience.map(e => (
          <div key={e.id} className="rv-entry">
            <div className="rv-entry-header"><span className="rv-entry-title">{e.title}</span><span className="rv-entry-date">{e.dates}</span></div>
            <div className="rv-entry-sub">{e.company}{e.location ? ` · ${e.location}` : ""}</div>
            {e.bullets.map(b => typeof b === "string" ? b : b?.text || "").filter(b => b.trim()).length > 0 && (
              <ul className="rv-bullets">{e.bullets.map(b => typeof b === "string" ? b : b?.text || "").filter(b => b.trim()).map((b, i) => <li key={i}>{b}</li>)}</ul>
            )}
          </div>
        ))}
      </div>
    ),
    education: education.length > 0 && (
      <div key="education">
        <div className="rv-section-title">Education</div>
        {education.map(e => (
          <div key={e.id} className="rv-entry">
            <div className="rv-entry-header"><span className="rv-entry-title">{e.degree}</span><span className="rv-entry-date">{e.dates}</span></div>
            <div className="rv-entry-sub">{e.school}{e.gpa ? ` · GPA: ${e.gpa}` : ""}</div>
          </div>
        ))}
      </div>
    ),
    skills: skills.length > 0 && (
      <div key="skills">
        <div className="rv-section-title">Skills</div>
        <div className="rv-skill-section">{skills.map(s => <span key={s.id} className="rv-skill-tag">{s.name}</span>)}</div>
      </div>
    ),
    certifications: certifications.length > 0 && (
      <div key="certifications">
        <div className="rv-section-title">Certifications</div>
        {certifications.map(c => (
          <div key={c.id} className="rv-cert"><span><strong>{c.name}</strong>{c.issuer ? ` — ${c.issuer}` : ""}</span><span style={{ color:"#777" }}>{c.date}</span></div>
        ))}
      </div>
    ),
    projects: projects.length > 0 && (
      <div key="projects">
        <div className="rv-section-title">Projects</div>
        {projects.map(proj => (
          <div key={proj.id} className="rv-cv-entry">
            <div className="rv-cv-entry-header">
              <span className="rv-cv-title">{proj.title}</span>
              <span className="rv-cv-date">{proj.dates}</span>
            </div>
            {proj.role && <div className="rv-cv-sub">{proj.role}</div>}
            {proj.description && <p className="rv-cv-desc">{proj.description}</p>}
            {proj.url && <div className="rv-cv-url">{proj.url}</div>}
            {(proj.bullets||[]).filter(b => b.trim()).length > 0 && (
              <ul className="rv-bullets">{(proj.bullets||[]).filter(b => b.trim()).map((b,i) => <li key={i}>{b}</li>)}</ul>
            )}
          </div>
        ))}
      </div>
    ),
    publications: publications.length > 0 && (
      <div key="publications">
        <div className="rv-section-title">Publications</div>
        {publications.map(pub => (
          <div key={pub.id} className="rv-cv-entry">
            <div className="rv-cv-entry-header">
              <span className="rv-cv-title">{pub.title}</span>
              <span className="rv-cv-date">{pub.date}</span>
            </div>
            {pub.venue && <div className="rv-cv-sub">{pub.venue}</div>}
            {pub.description && <p className="rv-cv-desc">{pub.description}</p>}
            {pub.url && <div className="rv-cv-url">{pub.url}</div>}
          </div>
        ))}
      </div>
    ),
    awards: awards.length > 0 && (
      <div key="awards">
        <div className="rv-section-title">Awards & Honors</div>
        {awards.map(a => (
          <div key={a.id} className="rv-cv-entry">
            <div className="rv-cv-entry-header">
              <span className="rv-cv-title">{a.title}</span>
              <span className="rv-cv-date">{a.date}</span>
            </div>
            {a.issuer && <div className="rv-cv-sub">{a.issuer}</div>}
            {a.description && <p className="rv-cv-desc">{a.description}</p>}
          </div>
        ))}
      </div>
    ),
    conferences: conferences.length > 0 && (
      <div key="conferences">
        <div className="rv-section-title">Conferences & Talks</div>
        {conferences.map(c => (
          <div key={c.id} className="rv-cv-entry">
            <div className="rv-cv-entry-header">
              <span className="rv-cv-title">{c.title}</span>
              <span className="rv-cv-date">{c.date}</span>
            </div>
            {(c.role || c.location) && <div className="rv-cv-sub">{[c.role, c.location].filter(Boolean).join(" · ")}</div>}
          </div>
        ))}
      </div>
    ),
  };

  if (!hasAny) return <div className={cls}><div className="rv-empty">Your resume will appear here as you fill in the master profile.</div></div>;

  return (
    <div className={cls}>
      {p.name && <div className="rv-name">{p.name}</div>}
      <div className="rv-contact">
        {p.email && <span>✉ {p.email}</span>}
        {p.phone && <span>✆ {p.phone}</span>}
        {p.location && <span>◎ {p.location}</span>}
        {p.website && <span>⌘ {p.website}</span>}
        {p.linkedin && <span>in {p.linkedin}</span>}
      </div>
      {p.name && <div className="rv-divider" />}
      {sectionOrder.map(key => sections[key] || null)}
    </div>
  );
}

// ── HELP PANEL ───────────────────────────────────────────────────────────────
const HELP_COMMANDS = [
  { category: "Profile", rows: [
    ['"My name is Jane Smith"', "Set your name"],
    ['"My email is jane@… phone 555-1234"', "Set email and phone"],
    ['"Set my location to San Francisco"', "Set location"],
  ]},
  { category: "Experience", rows: [
    ['"Add Senior Engineer at Acme, 2020 to present"', "Add a job"],
    ['"Edit last entry"', "Edit most recent job"],
    ['"Edit my Acme job — title was Lead Engineer"', "Edit by company name"],
    ['"Add a bullet: led a team of ten engineers"', "Add bullet to last job"],
  ]},
  { category: "Skills & Education", rows: [
    ['"Add skill Python"', "Add a skill"],
    ['"Remove skill Excel"', "Remove a skill"],
    ['"B.S. Computer Science from MIT, 2018"', "Add education"],
  ]},
  { category: "Versions", rows: [
    ['"Create a version for accounting jobs"', "New version"],
    ['"Switch to Finance Resume"', "Switch active version"],
    ['"Rename this version to Executive Track"', "Rename current version"],
    ['"Delete Finance Resume"', "Delete version"],
    ['"Use the compact ATS theme"', "Change theme"],
    ['"Hide my retail job in this version"', "Hide a job"],
    ['"Show my retail job again"', "Restore a hidden job"],
    ['"Hide skill Excel"', "Hide a skill"],
    ['"Move skills above education"', "Reorder sections"],
    ['"Move experience to the top"', "Move section up"],
  ]},
  { category: "Controls", rows: [
    ['"Undo"', "Undo last change"],
    ['"Pause"', "Pause mic listening"],
    ['"Resume"', "Resume listening"],
  ]},
];

function HelpPanel({ onClose }) {
  return (
    <div className="help-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="help-card">
        <div className="help-header">
          <h2>Voice Command Reference</h2>
          <button className="help-close" onClick={onClose}>✕</button>
        </div>
        <div className="help-body">
          {HELP_COMMANDS.map(group => (
            <div key={group.category}>
              <div className="help-section-title">{group.category}</div>
              <table className="help-table">
                <tbody>
                  {group.rows.map(([cmd, desc]) => (
                    <tr key={cmd}><td>{cmd}</td><td>{desc}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── VOICE BAR ─────────────────────────────────────────────────────────────────
function VoiceBar({ profile, setProfile, listening, start, speechError: propSpeechError, clearError: propClearError,
    micAvailable, recheckMic, tts, paused, setPaused, versionProps, undoProfile, batchProfileUpdate }) {
  const [text,     setText]    = useState("");
  const [loading,  setLoading] = useState(false);
  const [feedback, setFeedback]= useState(null);
  const [showHelp, setShowHelp]= useState(false);
  const profileRef = useRef(profile); profileRef.current = profile;
  const textRef    = useRef(text);    textRef.current    = text;
  const isListening = listening === "voicebar";

  const submit = useCallback(async (transcript) => {
    const t = (transcript !== undefined ? transcript : textRef.current).trim();
    if (!t) return;
    if (transcript === undefined) setText(t);
    setLoading(true);
    setFeedback({ msg: "Processing…", type: "info" });
    try {
      // Layer A: AI extraction — pure API call, returns validated VoiceIntent
      const intent = await extractVoiceIntent(t, profileRef.current, versionProps?.activeVersion);

      // Layer B: domain resolution — pure function, no React, no side effects
      const domainResult = resolveVoiceIntent(intent, {
        profile:       profileRef.current,
        versions:      versionProps?.versions,
        activeVersion: versionProps?.activeVersion,
      });

      // Layer C: apply state changes
      applyDomainResult(domainResult, {
        batchProfileUpdate,
        setProfile,
        setActiveVersion:   versionProps?.setActiveVersion,
        setVersions:        versionProps?.setVersions,
        setActiveVersionId: versionProps?.setActiveVersionId,
        undoLast:           undoProfile,
        setPaused,
      });

      // Layer C: build and display feedback
      const { ui, speech } = buildVoiceFeedback(domainResult);
      if (ui) {
        setFeedback(ui);
        setTimeout(() => setFeedback(null), 4000);
      } else {
        setFeedback(null);
      }
      if (speech) tts?.speak(speech);

    } catch (err) {
      // Network errors, JSON parse errors, API 4xx all surface here
      console.error("Voice pipeline failed:", err);
      const msg = `Error: ${err.message}`;
      setFeedback({ msg, type: "err" });
      tts?.speak("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
      setText("");
    }
  }, [setProfile, tts, versionProps, undoProfile, setPaused, batchProfileUpdate]);

  const submitRef = useRef(submit); submitRef.current = submit;
  const onMicClick = () => {
    if (paused) { tts?.speak("Listening is paused. Say resume to continue."); return; }
    if (isListening) return;
    start("voicebar", t => { setText(t); submitRef.current(t); });
  };

  return (
    <>
      {showHelp && <HelpPanel onClose={() => setShowHelp(false)} />}
      {paused && (
        <div className="vb-paused-banner">
          <span>⏸ Listening paused</span>
          <button className="btn-ghost" style={{ fontSize:"0.72rem" }} onClick={() => { setPaused(false); tts?.speak("Resumed."); }}>Resume</button>
        </div>
      )}
      {propSpeechError && !feedback && (
        <div className="vb-feedback err" style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <span>🎤 {propSpeechError}</span>
          <button onClick={propClearError} style={{ background:"none", border:"none", cursor:"pointer", color:"#dc2626", fontSize:"0.85rem", padding:0 }}>✕</button>
        </div>
      )}
      {feedback && (
        <div className={`vb-feedback ${feedback.type}`} style={{ display:"flex", alignItems:"center", gap:4 }}>
          {tts?.speaking && <span className="tts-speaking-dot" />}
          {feedback.msg}
        </div>
      )}
      <div className="voice-bar">
        <input value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => e.key === "Enter" && !loading && submit()}
          placeholder='"Add Senior Engineer at Acme 2020–present" · "create a version called Finance"'
          className={isListening ? "vb-listening" : ""} disabled={loading} />
        {micAvailable ? (
          <button className={`vb-mic${isListening ? " vb-mic-active" : ""}${paused ? " paused" : ""}`}
            onClick={onMicClick} title={paused ? "Listening paused" : "Speak a command"}>
            <MicIcon active={isListening && !paused} />{isListening && !paused && <span className="sf-pulse" />}
          </button>
        ) : (
          <button className="vb-mic" style={{ opacity:0.35, cursor:"not-allowed" }} onClick={recheckMic}
            title="Microphone unavailable — click to retry">
            <MicIcon active={false} />
          </button>
        )}
        <button className="vb-send" onClick={() => submit()} disabled={loading || !text.trim()}>{loading ? "…" : "Send"}</button>
        <div className="vb-extras">
          <button className={`vb-icon-btn${tts?.enabled ? " active" : ""}`} onClick={tts?.toggle}
            title={tts?.enabled ? "Voice feedback on (click to mute)" : "Voice feedback off (click to enable)"}>
            {tts?.enabled ? "🔊" : "🔇"}
          </button>
          <button className={`vb-icon-btn${paused ? " paused" : ""}`}
            onClick={() => { const next = !paused; setPaused(next); tts?.speak(next ? "Paused." : "Resumed."); }}
            title={paused ? "Resume listening" : "Pause listening"}>
            {paused ? "▶" : "⏸"}
          </button>
          <button className="vb-icon-btn" onClick={() => setShowHelp(true)} title="Voice command help">?</button>
        </div>
      </div>
    </>
  );
}


// ── APP ───────────────────────────────────────────────────────────────────────
const EDITOR_TABS = ["Personal", "Experience", "Education", "Skills", "Certs", "CV"];



// ── TOAST SYSTEM ─────────────────────────────────────────────────────────────
// Non-blocking replacement for window.alert().
// Any module-level function can call showToast() after App mounts.

let _toastDispatch = null;
function showToast(msg, type = "info") {
  if (_toastDispatch) _toastDispatch(msg, type);
  else console.warn("[toast]", type, msg);
}

function useToast() {
  const [toasts, setToasts] = useState([]);
  const toast = useCallback((msg, type = "info") => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2,5)}`;
    setToasts(ts => [...ts, { id, msg, type }]);
    setTimeout(() => {
      setToasts(ts => ts.map(t => t.id === id ? { ...t, exiting: true } : t));
      setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 220);
    }, 3800);
  }, []);
  const dismiss = useCallback((id) => {
    setToasts(ts => ts.map(t => t.id === id ? { ...t, exiting: true } : t));
    setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 220);
  }, []);
  return { toasts, toast, dismiss };
}

function ToastRoot({ toasts, dismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-root" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.type}${t.exiting ? " toast-exiting" : ""}`} role="alert">
          <span style={{ flex:1 }}>{t.msg}</span>
          <button className="toast-close" onClick={() => dismiss(t.id)} aria-label="Dismiss">✕</button>
        </div>
      ))}
    </div>
  );
}

// ── RESTORE PROMPT ────────────────────────────────────────────────────────────
function RestorePrompt({ savedAt, onRestore, onDiscard }) {
  const ago = (() => {
    const secs = Math.floor((Date.now() - savedAt) / 1000);
    if (secs < 60)   return "just now";
    if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
    if (secs < 86400)return `${Math.floor(secs / 3600)}h ago`;
    return `${Math.floor(secs / 86400)}d ago`;
  })();
  return (
    <div className="restore-overlay">
      <div className="restore-card">
        <div className="restore-icon">📄</div>
        <div className="restore-title">Resume found</div>
        <div className="restore-sub">
          You have a saved resume from <strong>{ago}</strong>.<br />
          Would you like to continue where you left off?
        </div>
        <div className="restore-actions">
          <button className="restore-btn-primary" onClick={onRestore}>↩ Continue editing</button>
          <button className="restore-btn-ghost"   onClick={onDiscard}>Start fresh</button>
        </div>
      </div>
    </div>
  );
}


// ── AUTOSAVE / RESTORE ────────────────────────────────────────────────────────
const STORAGE_KEY    = "rb_save_v1";
const AUTOSAVE_DELAY = 1200; // ms debounce

function saveToStorage(profile, versions, activeVersionId) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      savedAt: Date.now(),
      profile,
      versions,
      activeVersionId,
    }));
    return true;
  } catch (e) {
    console.warn("Autosave failed:", e);
    return false;
  }
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    // Basic shape validation — bail if corrupt
    if (!data?.profile?.personal || !Array.isArray(data?.versions)) return null;
    // Merge saved profile with INITIAL_PROFILE so old saves (pre-CV) get the
    // missing fields filled in with empty arrays rather than undefined.
    return {
      ...data,
      profile: { ...INITIAL_PROFILE, ...data.profile },
    };
  } catch (e) {
    return null;
  }
}

function clearStorage() {
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
}

function exportData(profile, versions, activeVersionId) {
  const payload = JSON.stringify({ savedAt: Date.now(), profile, versions, activeVersionId }, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href = url;
  a.download = `resume-backup-${new Date().toISOString().slice(0,10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function importData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const data = JSON.parse(e.target.result);
        if (!data?.profile?.personal || !Array.isArray(data?.versions))
          throw new Error("Invalid backup — missing profile or versions.");
        data.profile = { ...INITIAL_PROFILE, ...data.profile };
        resolve(data);
      } catch (err) { reject(err); }
    };
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsText(file);
  });
}

// Read saved data once at module load (before React renders) so
// useState initialisers can use it directly, avoiding a flash.
const SAVED = loadFromStorage();

// ── PRINT HELPER ─────────────────────────────────────────────────────────────
// window.print() is blocked in sandboxed iframes (artifact renderers, embedded
// previews). The fix: serialize the resume HTML into a new window.open() popup,
// which is never sandboxed, and call print() on it.
// The popup gets self-contained CSS (fonts + theme + print rules) so it
// renders identically to the live preview.

function buildPrintHTML(resolved, themeId, isCV, themeCSSText) {
  const { personal: p, experience, education, skills, certifications,
          projects = [], publications = [], awards = [], conferences = [],
          sectionOrder } = resolved;

  const esc = (s) => (s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");

  const bulletList = (bullets = []) => {
    const items = bullets.map(b => typeof b === "string" ? b : b?.text || "").filter(b => b.trim());
    if (!items.length) return "";
    return `<ul class="rv-bullets">${items.map(b => `<li>${esc(b)}</li>`).join("")}</ul>`;
  };

  const sectionHTML = {
    summary: p.summary ? `
      <div class="rv-section-title">Profile</div>
      <p class="rv-summary">${esc(p.summary)}</p>` : "",

    experience: experience.length ? `
      <div class="rv-section-title">Experience</div>
      ${experience.map(e => `
        <div class="rv-entry">
          <div class="rv-entry-header">
            <span class="rv-entry-title">${esc(e.title)}</span>
            <span class="rv-entry-date">${esc(e.dates)}</span>
          </div>
          <div class="rv-entry-sub">${esc(e.company)}${e.location ? ` · ${esc(e.location)}` : ""}</div>
          ${bulletList(e.bullets)}
        </div>`).join("")}` : "",

    education: education.length ? `
      <div class="rv-section-title">Education</div>
      ${education.map(e => `
        <div class="rv-entry">
          <div class="rv-entry-header">
            <span class="rv-entry-title">${esc(e.degree)}</span>
            <span class="rv-entry-date">${esc(e.dates)}</span>
          </div>
          <div class="rv-entry-sub">${esc(e.school)}${e.gpa ? ` · GPA: ${esc(e.gpa)}` : ""}</div>
        </div>`).join("")}` : "",

    skills: skills.length ? `
      <div class="rv-section-title">Skills</div>
      <div class="rv-skill-section">${skills.map(s => `<span class="rv-skill-tag">${esc(s.name)}</span>`).join("")}</div>` : "",

    certifications: certifications.length ? `
      <div class="rv-section-title">Certifications</div>
      ${certifications.map(c => `
        <div class="rv-cert">
          <span><strong>${esc(c.name)}</strong>${c.issuer ? ` — ${esc(c.issuer)}` : ""}</span>
          <span>${esc(c.date)}</span>
        </div>`).join("")}` : "",

    projects: projects.length ? `
      <div class="rv-section-title">Projects</div>
      ${projects.map(proj => `
        <div class="rv-cv-entry">
          <div class="rv-cv-entry-header">
            <span class="rv-cv-title">${esc(proj.title)}</span>
            <span class="rv-cv-date">${esc(proj.dates)}</span>
          </div>
          ${proj.role ? `<div class="rv-cv-sub">${esc(proj.role)}</div>` : ""}
          ${proj.description ? `<p class="rv-cv-desc">${esc(proj.description)}</p>` : ""}
          ${bulletList(proj.bullets)}
        </div>`).join("")}` : "",

    publications: publications.length ? `
      <div class="rv-section-title">Publications</div>
      ${publications.map(pub => `
        <div class="rv-cv-entry">
          <div class="rv-cv-entry-header">
            <span class="rv-cv-title">${esc(pub.title)}</span>
            <span class="rv-cv-date">${esc(pub.date)}</span>
          </div>
          ${pub.venue ? `<div class="rv-cv-sub">${esc(pub.venue)}</div>` : ""}
          ${pub.description ? `<p class="rv-cv-desc">${esc(pub.description)}</p>` : ""}
        </div>`).join("")}` : "",

    awards: awards.length ? `
      <div class="rv-section-title">Awards &amp; Honors</div>
      ${awards.map(a => `
        <div class="rv-cv-entry">
          <div class="rv-cv-entry-header">
            <span class="rv-cv-title">${esc(a.title)}</span>
            <span class="rv-cv-date">${esc(a.date)}</span>
          </div>
          ${a.issuer ? `<div class="rv-cv-sub">${esc(a.issuer)}</div>` : ""}
          ${a.description ? `<p class="rv-cv-desc">${esc(a.description)}</p>` : ""}
        </div>`).join("")}` : "",

    conferences: conferences.length ? `
      <div class="rv-section-title">Conferences &amp; Talks</div>
      ${conferences.map(c => `
        <div class="rv-cv-entry">
          <div class="rv-cv-entry-header">
            <span class="rv-cv-title">${esc(c.title)}</span>
            <span class="rv-cv-date">${esc(c.date)}</span>
          </div>
          ${(c.role || c.location) ? `<div class="rv-cv-sub">${esc([c.role, c.location].filter(Boolean).join(" · "))}</div>` : ""}
        </div>`).join("")}` : "",
  };

  const bodyContent = sectionOrder.map(k => sectionHTML[k] || "").join("");

  const contactParts = [
    p.email    ? `<span>✉ ${esc(p.email)}</span>` : "",
    p.phone    ? `<span>✆ ${esc(p.phone)}</span>` : "",
    p.location ? `<span>◎ ${esc(p.location)}</span>` : "",
    p.website  ? `<span>⌘ ${esc(p.website)}</span>` : "",
    p.linkedin ? `<span>in ${esc(p.linkedin)}</span>` : "",
  ].filter(Boolean).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.name || "Resume")}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700&family=DM+Sans:wght@300;400;500;600&family=Inter:wght@300;400;500;600&family=Cormorant+Garamond:wght@400;600;700&family=Lato:wght@300;400;700&family=DM+Serif+Display&display=swap" rel="stylesheet">
<style>
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
@page { size: 8.5in 11in portrait; margin: 0; }
html, body { background: #fff; }
body { font-family: 'DM Sans', sans-serif; font-size: 10pt; color: #1a1a1a; }

.resume-paper {
  width: 8.5in;
  padding: ${isCV ? "0.4in" : "0.5in"};
  background: #fff;
}
${themeCSSText}

/* Base resume typography */
.rv-name { font-family:'Playfair Display',serif; font-size:28pt; font-weight:700; color:#0f0e0c; line-height:1.1; margin-bottom:4px; }
.rv-contact { display:flex; flex-wrap:wrap; gap:4px 14px; font-size:8.5pt; color:#555; margin-bottom:6px; }
.rv-contact span { display:flex; align-items:center; gap:3px; }
.rv-divider { height:1px; background:#0f0e0c; margin:12px 0 14px; }
.rv-summary { font-size:9.5pt; line-height:1.6; color:#333; margin-bottom:4px; }
.rv-section-title { font-family:'Playfair Display',serif; font-size:13pt; font-weight:700; color:#0f0e0c; border-bottom:1.5px solid #0f0e0c; padding-bottom:3px; margin:18px 0 10px; letter-spacing:.01em; }
.rv-entry { margin-bottom:12px; }
.rv-entry-header { display:flex; justify-content:space-between; align-items:baseline; }
.rv-entry-title { font-size:10.5pt; font-weight:600; color:#0f0e0c; }
.rv-entry-sub { font-size:9.5pt; color:#444; margin-top:1px; }
.rv-entry-date { font-size:8.5pt; color:#777; white-space:nowrap; margin-left:8px; }
.rv-bullets { margin:5px 0 0 14px; padding-left:14px; list-style-type:disc; }
.rv-bullets li { font-size:9.5pt; line-height:1.55; color:#333; margin-bottom:2px; }
.rv-skill-section { display:flex; flex-wrap:wrap; gap:6px; }
.rv-skill-tag { background:#f0ece6; border-radius:3px; padding:3px 9px; font-size:8.5pt; color:#333; }
.rv-cert { display:flex; justify-content:space-between; font-size:9.5pt; padding:3px 0; border-bottom:1px dotted #ddd; }
.rv-cv-entry { margin-bottom:14px; }
.rv-cv-entry-header { display:flex; justify-content:space-between; align-items:baseline; gap:8px; }
.rv-cv-title { font-size:10.5pt; font-weight:600; color:#0f0e0c; }
.rv-cv-sub { font-size:9pt; color:#555; margin-top:1px; }
.rv-cv-date { font-size:8.5pt; color:#777; white-space:nowrap; }
.rv-cv-desc { font-size:9pt; line-height:1.55; color:#333; margin-top:3px; }

/* Page-break control */
.rv-entry, .rv-cert, .rv-skill-section, .rv-cv-entry { break-inside:avoid; page-break-inside:avoid; }
.rv-section-title { break-after:avoid; page-break-after:avoid; }
.rv-entry-header, .rv-entry-sub { break-after:avoid; page-break-after:avoid; }
.rv-bullets, .rv-bullets li { break-inside:avoid; page-break-inside:avoid; }

/* Theme overrides applied via .theme-X descendant selectors in themeCSSText above */
</style>
</head>
<body class="theme-${esc(themeId)}">
<div class="resume-paper theme-${esc(themeId)}">
  ${p.name ? `<div class="rv-name">${esc(p.name)}</div>` : ""}
  ${contactParts ? `<div class="rv-contact">${contactParts}</div>` : ""}
  ${p.name ? `<div class="rv-divider"></div>` : ""}
  ${bodyContent}
</div>
<script>
  // Auto-print once fonts have loaded, then close
  document.fonts ? document.fonts.ready.then(function() {
    window.print();
    setTimeout(function() { window.close(); }, 500);
  }) : (window.print(), setTimeout(function() { window.close(); }, 500));
</script>
</body>
</html>`;
}

// ── APP REDUCER (module-level — pure, stable, never recreated) ───────────────
function appReducer(state, action) {
  switch (action.type) {
    case "SET_PROFILE":
      return { ...state, profile: typeof action.payload === "function"
        ? action.payload(state.profile) : action.payload };

    case "SET_VERSIONS":
      return { ...state, versions: typeof action.payload === "function"
        ? action.payload(state.versions) : action.payload };

    case "SET_ACTIVE_VERSION_ID":
      return { ...state, activeVersionId: action.payload };

    case "SET_ACTIVE_VERSION": {
      const patch = action.payload;
      return { ...state, versions: state.versions.map(v =>
        v.id === state.activeVersionId
          ? (typeof patch === "function" ? patch(v) : { ...v, ...patch })
          : v
      )};
    }

    case "ADD_VERSION": {
      const newV = action.payload;
      return { ...state, versions: [...state.versions, newV], activeVersionId: newV.id };
    }

    case "DELETE_VERSION": {
      const { id } = action.payload;
      if (state.versions.length === 1) return state;
      const remaining = state.versions.filter(v => v.id !== id);
      return {
        ...state,
        versions: remaining,
        activeVersionId: state.activeVersionId === id ? remaining[0].id : state.activeVersionId,
      };
    }

    case "RESET":
      return action.payload;

    default:
      return state;
  }
}

export default function App() {
  // ─────────────────────────────────────────────────────────────────────────
  // APP REDUCER
  //
  // Single state atom: { profile, versions, activeVersionId }
  // Every mutation goes through dispatch(), which means:
  //   - undo is trivial: push state before dispatch, pop on UNDO
  //   - no nested setter anti-patterns
  //   - consistent history coverage for profile AND version mutations
  // ─────────────────────────────────────────────────────────────────────────

  // ── Initial state ──────────────────────────────────────────────────────────
  const _initRef = useRef(null);
  if (!_initRef.current) {
    const initVersions = SAVED?.versions || [makeVersion("General", "classic")];
    const savedId      = SAVED?.activeVersionId;
    const validSavedId = savedId && initVersions.some(v => v.id === savedId) ? savedId : null;
    _initRef.current = {
      profile:         SAVED?.profile ? { ...INITIAL_PROFILE, ...SAVED.profile } : INITIAL_PROFILE,
      versions:        initVersions,
      activeVersionId: validSavedId || initVersions[0].id,
    };
  }

  const [state, dispatch] = useReducer(appReducer, _initRef.current);
  const { profile, versions, activeVersionId } = state;

  // ── Undo stack ────────────────────────────────────────────────────────────
  // Each entry is the complete { profile, versions, activeVersionId } snapshot.
  const historyRef = useRef([]);
  const MAX_HISTORY = 30;

  // stateRef always holds the latest state so dispatchWithUndo never goes stale,
  // even when passed to child components or called from async callbacks.
  const stateRef = useRef(state);
  stateRef.current = state;

  // dispatchWithUndo: stable reference (via useCallback + dispatch dep).
  // Reads current state from stateRef so no [state] dep needed — avoids
  // recreating on every render and breaking child memoization.
  const dispatchWithUndo = useCallback((action) => {
    historyRef.current = [
      ...historyRef.current.slice(-(MAX_HISTORY - 1)),
      stateRef.current,
    ];
    dispatch(action);
  }, [dispatch]); // dispatch is stable from useReducer

  // ── Other UI state (defined before undoLast so tts is in scope) ──────────
  const [editorTab,         setEditorTab]        = useState(0);
  const [saveStatus,        setSaveStatus]        = useState(SAVED ? "saved" : "idle");
  const [viewMode,          setViewMode]          = useState("resume");
  const [showRestorePrompt, setShowRestorePrompt] = useState(!!SAVED);
  const saveTimerRef = useRef(null);

  const { listening, start, speechError, clearError, micAvailable, recheckMic } = useSpeech();
  const tts    = useTTS();
  const [paused, setPaused] = useState(false);

  const { toasts, toast, dismiss: dismissToast } = useToast();
  useEffect(() => { _toastDispatch = toast; return () => { _toastDispatch = null; }; }, [toast]);

  // undoLast defined after tts so tts is in scope (no TDZ crash)
  const undoLast = useCallback(() => {
    if (!historyRef.current.length) { tts.speak("Nothing to undo."); return; }
    const snap = historyRef.current[historyRef.current.length - 1];
    historyRef.current = historyRef.current.slice(0, -1);
    dispatch({ type: "RESET", payload: snap });
    tts.speak("Undone.");
  }, [tts]);

  const undoProfile = undoLast; // alias for VoiceBar / applySpecialActions

  // ── Stable dispatch wrappers (preserve existing prop interfaces) ──────────
  // All depend only on dispatchWithUndo (stable) — not on [state].
  // This means child components that receive these as props don't re-render
  // on every state change.

  const setProfile = useCallback((updater) => {
    dispatchWithUndo({ type: "SET_PROFILE", payload: updater });
  }, [dispatchWithUndo]);
  const setProfileWithUndo = setProfile;

  const setVersions = useCallback((updater) => {
    dispatchWithUndo({ type: "SET_VERSIONS", payload: updater });
  }, [dispatchWithUndo]);

  // batchProfileUpdate: apply N profile updaters as a single undo transaction.
  // Used by VoiceBar so a whole voice command (possibly many actions)
  // collapses to one undo step rather than N.
  const batchProfileUpdate = useCallback((updaters) => {
    if (!updaters || !updaters.length) return;
    historyRef.current = [
      ...historyRef.current.slice(-(MAX_HISTORY - 1)),
      stateRef.current,
    ];
    for (const updater of updaters) {
      dispatch({ type: "SET_PROFILE", payload: updater });
    }
  }, [dispatch]);

  const setActiveVersion = useCallback((patch) => {
    dispatchWithUndo({ type: "SET_ACTIVE_VERSION", payload: patch });
  }, [dispatchWithUndo]);

  // Tab-switching: does NOT push undo history — just navigation
  const setActiveVersionId = useCallback((idOrFn) => {
    dispatch({ type: "SET_ACTIVE_VERSION_ID",
      payload: typeof idOrFn === "function" ? idOrFn(activeVersionId) : idOrFn });
  }, [activeVersionId]);

  // ── Derived state ─────────────────────────────────────────────────────────
  const activeVersion = versions.find(v => v.id === activeVersionId) || versions[0];
  const resolved = useMemo(() => resolveVersion(profile, activeVersion), [profile, activeVersion]);

  // ── Version helpers ───────────────────────────────────────────────────────
  const addVersion = () => {
    const v = makeVersion(`Version ${versions.length + 1}`, activeVersion.themeId);
    const cloned = {
      ...v,
      themeId:         activeVersion.themeId,
      sectionOrder:    [...activeVersion.sectionOrder],
      summaryOverride: null,
      isCV:            !!activeVersion.isCV,
    };
    dispatchWithUndo({ type: "ADD_VERSION", payload: cloned });
  };

  const deleteVersion = (id) => {
    if (versions.length === 1) { showToast("You need at least one version.", "warn"); return; }
    dispatchWithUndo({ type: "DELETE_VERSION", payload: { id } });
  };

  // ── Autosave ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveStatus("saving");
    saveTimerRef.current = setTimeout(() => {
      const ok = saveToStorage(profile, versions, activeVersionId);
      setSaveStatus(ok ? "saved" : "idle");
      if (ok) setTimeout(() => setSaveStatus("idle"), 2000);
    }, AUTOSAVE_DELAY);
    return () => clearTimeout(saveTimerRef.current);
  }, [profile, versions, activeVersionId]);

  // ── Other hooks ───────────────────────────────────────────────────────────
  const onMic = useCallback((id, onChange) => start(id, v => onChange(v)), [start]);
  const guidedHook = useGuidedVoice({ profile, setProfile, start, listening, micAvailable, speak: tts.speak });
  const tabProps = { profile, setProfile: setProfileWithUndo, listening, onMic, micAvailable };

  // ── Restore / discard ─────────────────────────────────────────────────────
  const handleRestore = useCallback(() => setShowRestorePrompt(false), []);

  const handleDiscard = useCallback(() => {
    clearStorage();
    historyRef.current = [];
    const fresh = makeVersion("General", "classic");
    dispatch({ type: "RESET", payload: {
      profile: INITIAL_PROFILE,
      versions: [fresh],
      activeVersionId: fresh.id,
    }});
    setShowRestorePrompt(false);
    setSaveStatus("idle");
  }, []);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <>
      <style>{CACHED_STYLE}</style>
      {showRestorePrompt && SAVED && (
        <RestorePrompt
          savedAt={SAVED.savedAt}
          onRestore={handleRestore}
          onDiscard={handleDiscard}
        />
      )}
      <div className="app">

        {/* ── LEFT: MASTER PROFILE EDITOR ── */}
        <div className="editor">
          <div className="editor-header">
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:4 }}>
              <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                <h1>Master Profile</h1>
                <span className={`save-status ${saveStatus}`}>
                  <span className="save-dot" />
                  {saveStatus === "saving" ? "Saving…" : "Saved"}
                </span>
              </div>
              <button className="guided-start-btn" onClick={guidedHook.open}>
                🎤 Voice Build
              </button>
            </div>
            <p>Edit once — versions inherit and override</p>
            <div style={{ display:"flex", gap:6, marginTop:6 }}>
              <button className="btn-ghost" style={{ fontSize:"0.7rem", padding:"4px 8px" }}
                onClick={() => exportData(profile, versions, activeVersionId)}>
                ↓ Export
              </button>
              <label className="btn-ghost" style={{ fontSize:"0.7rem", padding:"4px 8px", cursor:"pointer" }}>
                ↑ Import
                <input type="file" accept=".json" style={{ display:"none" }}
                  onChange={async e => {
                    const file = e.target.files?.[0]; if (!file) return;
                    try {
                      const data = await importData(file);
                      dispatch({ type:"RESET", payload:{
                        profile: data.profile,
                        versions: data.versions,
                        activeVersionId: data.activeVersionId || data.versions[0]?.id,
                      }});
                      showToast("Backup restored.", "success");
                    } catch (err) {
                      showToast(`Import failed: ${err.message}`, "error");
                    }
                    e.target.value = "";
                  }} />
              </label>
            </div>
            <div className="tabs">
              {EDITOR_TABS.map((t, i) => (
                <button key={t} className={`tab${editorTab === i ? " active" : ""}`} onClick={() => setEditorTab(i)}>{t}</button>
              ))}
            </div>
          </div>
          <div className="editor-body">
            {editorTab === 0 && <PersonalTab {...tabProps} />}
            {editorTab === 1 && <ExperienceTab {...tabProps} />}
            {editorTab === 2 && <EducationTab {...tabProps} />}
            {editorTab === 3 && <SkillsTab {...tabProps} />}
            {editorTab === 4 && <CertsTab {...tabProps} />}
            {editorTab === 5 && <CvTab profile={profile} setProfile={setProfileWithUndo} />}
          </div>
          {speechError && (
            <div style={{ padding:"7px 20px", background:"#fef2f2", borderTop:"1px solid #fca5a5", fontSize:"0.75rem", color:"#dc2626", display:"flex", alignItems:"center", justifyContent:"space-between", gap:8, flexShrink:0 }}>
              <span>🎤 {speechError}</span>
              <button onClick={clearError} style={{ background:"none", border:"none", cursor:"pointer", color:"#dc2626", fontSize:"0.9rem", padding:0, lineHeight:1 }}>✕</button>
            </div>
          )}
          <VoiceBar profile={profile} setProfile={setProfileWithUndo} listening={listening} start={start}
            speechError={speechError} clearError={clearError} micAvailable={micAvailable} recheckMic={recheckMic}
            tts={tts} paused={paused} setPaused={setPaused}
            undoProfile={undoProfile}
            batchProfileUpdate={batchProfileUpdate}
            versionProps={{ versions, setVersions, setActiveVersionId, activeVersion, setActiveVersion }} />
        </div>

        {/* ── RIGHT: VERSIONS + PREVIEW ── */}
        <div className="preview-panel">

          {/* Version tabs */}
          <div className="versions-bar">
            <div className="versions-row">
              {versions.map(v => (
                <div key={v.id} style={{ display:"flex", alignItems:"center", gap:0 }}>
                  <button className={`version-tab${v.id === activeVersionId ? " active" : ""}`} onClick={() => setActiveVersionId(v.id)}>
                    <span className="version-tab-dot" />
                    {v.label}
                  </button>
                  {versions.length > 1 && v.id === activeVersionId && (
                    <button style={{ background:"none", border:"none", cursor:"pointer", color:"var(--muted)", fontSize:"0.7rem", padding:"0 4px", marginLeft:"-2px" }} onClick={() => deleteVersion(v.id)} title="Delete this version">✕</button>
                  )}
                </div>
              ))}
              <button className="version-add-btn" onClick={addVersion}>+ New version</button>
              <button className="version-add-btn" style={{ borderColor:"var(--accent)", color:"var(--accent)" }}
                onClick={() => dispatchWithUndo({ type: "ADD_VERSION", payload: makeCV() })}>+ CV version</button>
            </div>
          </div>

          <div className="preview-scroll">
            {/* Per-version controls */}
            <div className="preview-toolbar">
              <span className="preview-label">{activeVersion.label}</span>
              <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                <div className="view-toggle">
                  <button className={`view-toggle-btn${viewMode==="resume"?" active":""}`} onClick={() => setViewMode("resume")}>Resume</button>
                  <button className={`view-toggle-btn${viewMode==="timeline"?" active":""}`} onClick={() => setViewMode("timeline")}>Timeline</button>
                </div>
                {viewMode === "resume" && (
                  <button className="btn btn-outline" onClick={() => {
                    const themeObj = THEMES.find(t => t.id === activeVersion.themeId) || THEMES[0];
                    const html = buildPrintHTML(
                      resolved,
                      activeVersion.themeId,
                      !!activeVersion.isCV,
                      themeObj.css || ""
                    );
                    const win = window.open("", "_blank", "width=900,height=700");
                    if (!win) { showToast("Please allow popups for this site to print.", "warn"); return; }
                    win.document.write(html);
                    win.document.close();
                  }}>⎙ Print / PDF</button>
                )}
              </div>
            </div>

            {/* Version settings panel — resume only */}
            {viewMode === "resume" && (
              <VersionEditor version={activeVersion} setVersion={setActiveVersion} profile={profile} />
            )}

            {/* Views */}
            {viewMode === "resume" && (
              <ResumePreview resolved={resolved} themeId={activeVersion.themeId} isCV={!!activeVersion.isCV} />
            )}
            {viewMode === "timeline" && (
              <CareerTimeline profile={profile} />
            )}
          </div>
        </div>
      </div>
      <GuidedVoiceWizard hook={guidedHook} micAvailable={micAvailable} />
      <ToastRoot toasts={toasts} dismiss={dismissToast} />
    </>
  );
}
