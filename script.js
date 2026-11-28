/* ==========================================================================
   RESUMIFY — application logic (vanilla JavaScript)
   01 Utilities
   02 State, storage & persistence
   03 Schemas & entry factories
   04 Sample data
   05 Validation
   06 Editor rendering
   07 Sidebar rendering
   08 Resume preview rendering
   09 Progress, controls & toasts
   10 Modals
   11 Event handling
   12 Print / PDF
   13 Init
   ========================================================================== */

(function () {
  'use strict';

  /* ---------- 01 Utilities ---------- */

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const STORAGE_KEY = 'resumify:v1';
  const CIRCUMFERENCE = 100.53; // 2 * PI * r(16)

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function bullets(text) {
    return String(text || '')
      .split(/\n+/)
      .map(function (line) { return line.trim(); })
      .filter(Boolean)
      .map(function (line) { return '<li>' + esc(line) + '</li>'; })
      .join('');
  }

  function uid(prefix) {
    return prefix + '_' + Math.random().toString(36).slice(2, 9);
  }

  function icon(name, cls) {
    return '<svg class="' + (cls || 'icon') + '"><use href="#i-' + name + '"/></svg>';
  }

  function debounce(fn, ms) {
    let timer;
    return function () {
      const args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, ms);
    };
  }

  function resolveParent(obj, parts, create) {
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (Array.isArray(cur)) {
        let idx = cur.findIndex(function (item) { return item && item.id === part; });
        if (idx < 0) {
          if (!create) return null;
          idx = cur.push({ id: part }) - 1;
        }
        cur = cur[idx];
      } else {
        if (cur[part] == null || typeof cur[part] !== 'object') {
          if (!create) return null;
          cur[part] = {};
        }
        cur = cur[part];
      }
    }
    return { parent: cur, key: parts[parts.length - 1] };
  }

  function getByPath(obj, path) {
    const resolved = resolveParent(obj, String(path).split('.'), false);
    return resolved ? resolved.parent[resolved.key] : undefined;
  }

  function setByPath(obj, path, value) {
    const resolved = resolveParent(obj, String(path).split('.'), true);
    if (resolved) resolved.parent[resolved.key] = value;
  }

  function safeUrl(value) {
    const v = String(value || '').trim();
    if (!v) return '';
    if (/^(https?:|mailto:)/i.test(v)) return v;
    if (/^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v)) return 'https://' + v;
    return '';
  }

  function sanitizeColor(value) {
    return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : '#253B73';
  }

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'RM';
    return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }

  function fmtRange(start, end) {
    const a = String(start || '').trim();
    const b = String(end || '').trim();
    if (a && b) return a + ' – ' + b;
    return a || b;
  }

  /* ---------- 02 State, storage & persistence ---------- */

  const BUILTIN_ORDER = [
    'personal', 'summary', 'education', 'experience',
    'projects', 'skills', 'certifications', 'languages'
  ];

  const SECTION_META = {
    personal: { label: 'Personal Information', icon: 'user', addLabel: '' },
    summary: { label: 'Professional Summary', icon: 'file', addLabel: '' },
    education: { label: 'Education', icon: 'grad', addLabel: 'Education', repeatable: true },
    experience: { label: 'Work Experience', icon: 'brief', addLabel: 'Experience', repeatable: true },
    projects: { label: 'Projects', icon: 'folder', addLabel: 'Project', repeatable: true },
    skills: { label: 'Skills', icon: 'star', addLabel: 'Skill', repeatable: true },
    certifications: { label: 'Certifications', icon: 'award', addLabel: 'Certification', repeatable: true },
    languages: { label: 'Languages', icon: 'globe', addLabel: 'Language', repeatable: true },
    custom: { label: 'Custom Section', icon: 'layers', addLabel: 'Item', repeatable: true }
  };

  const FONT_STACKS = {
    inter: "'Inter', system-ui, sans-serif",
    poppins: "'Poppins', system-ui, sans-serif",
    lora: "'Lora', Georgia, serif",
    mono: "'Roboto Mono', ui-monospace, monospace"
  };

  const TEMPLATES = { modern: true, minimal: true, corporate: true, creative: true, executive: true };

  const SWATCHES = ['#253B73', '#5472B8', '#2E6E65', '#8A4A6B', '#B26A2C', '#3A3F51'];

  function defaultState() {
    return {
      version: 1,
      personal: {
        fullName: '', title: '', email: '', phone: '', location: '',
        website: '', linkedin: '', photo: ''
      },
      summary: { text: '' },
      education: [],
      experience: [],
      projects: [],
      skills: [],
      certifications: [],
      languages: [],
      customSections: [],
      settings: {
        template: 'modern',
        color: '#253B73',
        font: 'inter',
        visible: {},
        order: BUILTIN_ORDER.slice()
      },
      meta: { onboarded: false, resumeTitle: 'My Resume', updatedAt: null }
    };
  }

  function hydrate(raw) {
    const state = defaultState();
    if (!raw || typeof raw !== 'object') return state;

    if (raw.personal && typeof raw.personal === 'object') Object.assign(state.personal, raw.personal);
    if (raw.summary && typeof raw.summary === 'object') state.summary.text = String(raw.summary.text || '');

    BUILTIN_ORDER.slice(2).forEach(function (key) {
      if (Array.isArray(raw[key])) {
        state[key] = raw[key]
          .filter(function (item) { return item && typeof item === 'object'; })
          .map(function (item) { return Object.assign({}, item, { id: item.id || uid(key.slice(0, 3)) }); });
      }
    });

    if (Array.isArray(raw.customSections)) {
      state.customSections = raw.customSections
        .filter(function (item) { return item && typeof item === 'object' && item.id; })
        .map(function (item) {
          return {
            id: item.id,
            title: String(item.title || 'Custom Section'),
            items: Array.isArray(item.items) ? item.items.filter(function (i) {
              return i && typeof i === 'object';
            }).map(function (i) { return Object.assign({}, i, { id: i.id || uid('it') }); }) : []
          };
        });
    }

    const savedSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    state.settings.template = Object.prototype.hasOwnProperty.call(TEMPLATES, savedSettings.template) ? savedSettings.template : 'modern';
    state.settings.font = Object.prototype.hasOwnProperty.call(FONT_STACKS, savedSettings.font) ? savedSettings.font : 'inter';
    state.settings.color = sanitizeColor(savedSettings.color);
    state.settings.visible = Object.assign({}, savedSettings.visible || {});

    const validKeys = BUILTIN_ORDER.concat(state.customSections.map(function (c) { return 'custom:' + c.id; }));
    const savedOrder = Array.isArray(savedSettings.order) ? savedSettings.order : [];
    const order = savedOrder.filter(function (key) { return validKeys.indexOf(key) >= 0; });
    validKeys.forEach(function (key) { if (order.indexOf(key) < 0) order.push(key); });
    state.settings.order = order;

    if (raw.meta && typeof raw.meta === 'object') {
      state.meta.onboarded = !!raw.meta.onboarded;
      state.meta.resumeTitle = String(raw.meta.resumeTitle || 'My Resume');
      state.meta.updatedAt = raw.meta.updatedAt || null;
    }
    return state;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return hydrate(raw ? JSON.parse(raw) : null);
    } catch (error) {
      return defaultState();
    }
  }

  let state = loadState();
  let saveTimer = null;

  function setSaveStatus(mode) {
    const el = $('#save-status');
    if (!el) return;
    el.className = 'save-status' + (mode === 'saving' ? ' is-saving' : '') + (mode === 'error' ? ' is-error' : '');
    if (mode === 'saving') {
      el.innerHTML = icon('reset') + '<span>Saving…</span>';
      const ico = $('.icon', el);
      if (ico) ico.classList.add('spin');
    } else if (mode === 'error') {
      el.innerHTML = icon('info') + '<span>Not saved</span>';
    } else {
      el.innerHTML = icon('check-circle') + '<span>Saved</span>';
    }
  }

  function saveNow() {
    try {
      state.meta.updatedAt = Date.now();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setSaveStatus('saved');
    } catch (error) {
      setSaveStatus('error');
      toast('Could not save — browser storage may be full.', 'err');
    }
  }

  const scheduleSave = debounce(saveNow, 450);

  function markDirty() {
    setSaveStatus('saving');
    scheduleSave();
  }

  /* ---------- 03 Schemas & entry factories ---------- */

  const SCHEMAS = {
    personal: {
      label: 'Personal Information', icon: 'user',
      fields: [
        { k: 'photo', type: 'photo' },
        { k: 'fullName', label: 'Full name', placeholder: 'e.g. Alex Morgan', wide: true },
        { k: 'title', label: 'Professional title', placeholder: 'e.g. Senior Product Designer', wide: true },
        { k: 'email', label: 'Email address', type: 'email', placeholder: 'alex@example.com', validate: 'email' },
        { k: 'phone', label: 'Phone number', type: 'tel', placeholder: '+1 (415) 555-0142', validate: 'phone' },
        { k: 'location', label: 'Location', placeholder: 'San Francisco, CA' },
        { k: 'website', label: 'Website / portfolio', type: 'url', placeholder: 'https://alexmorgan.design', validate: 'url' },
        { k: 'linkedin', label: 'LinkedIn', type: 'url', placeholder: 'https://linkedin.com/in/alexmorgan', validate: 'url' }
      ]
    },
    summary: {
      label: 'Professional Summary', icon: 'file',
      fields: [
        { k: 'text', label: 'Summary', type: 'textarea', rows: 5, wide: true,
          placeholder: 'A confident, results-driven professional with 6+ years of experience…' }
      ]
    },
    education: {
      label: 'Education', icon: 'grad', addLabel: 'Education', repeatable: true,
      fields: [
        { k: 'school', label: 'School / university', placeholder: 'Carnegie Mellon University', wide: true },
        { k: 'degree', label: 'Degree', placeholder: 'Master of Arts' },
        { k: 'field', label: 'Field of study', placeholder: 'Human-Computer Interaction' },
        { k: 'start', label: 'Start date', placeholder: '2018' },
        { k: 'end', label: 'End date', placeholder: '2020' },
        { k: 'gpa', label: 'GPA (optional)', placeholder: '3.9 / 4.0' },
        { k: 'description', label: 'Details (optional)', type: 'textarea', rows: 3, wide: true,
          placeholder: 'Relevant coursework, honors, thesis…' }
      ]
    },
    experience: {
      label: 'Work Experience', icon: 'brief', addLabel: 'Experience', repeatable: true,
      fields: [
        { k: 'role', label: 'Job title', placeholder: 'Senior Product Designer' },
        { k: 'company', label: 'Company', placeholder: 'Acme Inc.' },
        { k: 'location', label: 'Location', placeholder: 'San Francisco, CA' },
        { k: 'start', label: 'Start date', placeholder: '2021' },
        { k: 'end', label: 'End date', placeholder: 'Present' },
        { k: 'description', label: 'Achievements (one per line)', type: 'textarea', rows: 5, wide: true,
          placeholder: 'Led a redesign that increased activation by 24%\nBuilt and maintained the design system…' }
      ]
    },
    projects: {
      label: 'Projects', icon: 'folder', addLabel: 'Project', repeatable: true,
      fields: [
        { k: 'name', label: 'Project name', placeholder: 'Atlas Design System', wide: true },
        { k: 'role', label: 'Your role', placeholder: 'Lead Designer' },
        { k: 'tech', label: 'Tools / technologies', placeholder: 'Figma, Storybook, CSS' },
        { k: 'link', label: 'Project link', type: 'url', placeholder: 'https://example.com/project', validate: 'url', wide: true },
        { k: 'description', label: 'Description (one per line)', type: 'textarea', rows: 4, wide: true,
          placeholder: 'Created a shared component library used by 40+ engineers…' }
      ]
    },
    skills: {
      label: 'Skills', icon: 'star', addLabel: 'Skill', repeatable: true,
      fields: [
        { k: 'name', label: 'Skill', placeholder: 'Figma' },
        { k: 'level', label: 'Proficiency', type: 'select', options: [
          { v: '', l: 'Select level' }, { v: 'Beginner', l: 'Beginner' },
          { v: 'Intermediate', l: 'Intermediate' }, { v: 'Advanced', l: 'Advanced' },
          { v: 'Expert', l: 'Expert' }
        ] }
      ]
    },
    certifications: {
      label: 'Certifications', icon: 'award', addLabel: 'Certification', repeatable: true,
      fields: [
        { k: 'name', label: 'Certification', placeholder: 'Google UX Design Certificate', wide: true },
        { k: 'issuer', label: 'Issuing organization', placeholder: 'Google' },
        { k: 'date', label: 'Date', placeholder: '2023' },
        { k: 'link', label: 'Verification link', type: 'url', placeholder: 'https://example.com/verify', validate: 'url', wide: true }
      ]
    },
    languages: {
      label: 'Languages', icon: 'globe', addLabel: 'Language', repeatable: true,
      fields: [
        { k: 'name', label: 'Language', placeholder: 'Spanish' },
        { k: 'level', label: 'Proficiency', type: 'select', options: [
          { v: '', l: 'Select level' }, { v: 'Native', l: 'Native' },
          { v: 'Fluent', l: 'Fluent' }, { v: 'Professional', l: 'Professional' },
          { v: 'Intermediate', l: 'Intermediate' }, { v: 'Conversational', l: 'Conversational' },
          { v: 'Basic', l: 'Basic' }
        ] }
      ]
    }
  };

  function customSchema() {
    return {
      label: 'Custom Section', icon: 'layers', addLabel: 'Item', repeatable: true,
      fields: [
        { k: 'title', label: 'Item title', placeholder: 'e.g. Community Mentor', wide: true },
        { k: 'subtitle', label: 'Subtitle / organization', placeholder: 'e.g. Girls Who Code' },
        { k: 'date', label: 'Date or period', placeholder: 'e.g. 2022 – Present' },
        { k: 'description', label: 'Description (one per line)', type: 'textarea', rows: 3, wide: true,
          placeholder: 'What did you do and what was the impact?' }
      ]
    };
  }

  const ENTRY_FACTORY = {
    education: function () { return { id: uid('ed'), school: '', degree: '', field: '', start: '', end: '', gpa: '', description: '' }; },
    experience: function () { return { id: uid('ex'), company: '', role: '', location: '', start: '', end: '', description: '' }; },
    projects: function () { return { id: uid('pr'), name: '', role: '', tech: '', link: '', description: '' }; },
    skills: function () { return { id: uid('sk'), name: '', level: '' }; },
    certifications: function () { return { id: uid('ce'), name: '', issuer: '', date: '', link: '' }; },
    languages: function () { return { id: uid('la'), name: '', level: '' }; },
    custom: function () { return { id: uid('it'), title: '', subtitle: '', date: '', description: '' }; }
  };

  function makeEntry(kind, data) {
    return Object.assign(ENTRY_FACTORY[kind](), data || {});
  }

  /* ---------- 04 Sample data ---------- */

  function sampleState() {
    const s = defaultState();
    s.meta.onboarded = true;
    s.meta.resumeTitle = 'Alex Morgan — Product Designer';

    Object.assign(s.personal, {
      fullName: 'Alex Morgan',
      title: 'Senior Product Designer',
      email: 'alex.morgan@example.com',
      phone: '+1 (415) 555-0142',
      location: 'San Francisco, CA',
      website: 'https://alexmorgan.design',
      linkedin: 'https://linkedin.com/in/alexmorgan',
      photo: ''
    });

    s.summary.text = 'Product designer with 7+ years of experience turning complex problems into simple, ' +
      'human-centered products. I blend systems thinking, user research and high-craft visual design ' +
      'to build experiences that are both beautiful and measurable. Looking to lead design on a ' +
      'team that values clarity, accessibility and real impact.';

    s.education = [
      makeEntry('education', {
        school: 'Carnegie Mellon University', degree: 'Master of Arts',
        field: 'Human-Computer Interaction', start: '2018', end: '2020', gpa: '3.9 / 4.0',
        description: 'Thesis on accessible design systems.\nGraduate research assistant, HCII Lab.'
      }),
      makeEntry('education', {
        school: 'Rhode Island School of Design', degree: 'Bachelor of Fine Arts',
        field: 'Graphic Design', start: '2014', end: '2018',
        description: 'Dean\'s List, 2016–2018.\nExchange semester at Central Saint Martins, London.'
      })
    ];

    s.experience = [
      makeEntry('experience', {
        role: 'Senior Product Designer', company: 'Stripe', location: 'San Francisco, CA',
        start: '2022', end: 'Present',
        description: 'Lead designer for the Dashboard platform used by 500k+ businesses.\n' +
          'Shipped a redesigned onboarding flow that increased activation by 24%.\n' +
          'Built and maintained a design system adopted by 12 product teams.\n' +
          'Mentor three junior designers and run weekly critique sessions.'
      }),
      makeEntry('experience', {
        role: 'Product Designer', company: 'Airbnb', location: 'San Francisco, CA',
        start: '2019', end: '2022',
        description: 'Designed end-to-end experiences for hosts in 20+ markets.\n' +
          'Partnered with research and data to improve booking conversion by 11%.\n' +
          'Launched an accessibility audit program across the guest app.'
      }),
      makeEntry('experience', {
        role: 'UX Designer', company: 'Spark Studio', location: 'Providence, RI',
        start: '2018', end: '2019',
        description: 'Delivered branded digital products for 8 startup clients.\n' +
          'Created wireframes, prototypes and design specs for web and iOS.'
      })
    ];

    s.projects = [
      makeEntry('projects', {
        name: 'Atlas Design System', role: 'Creator & maintainer', tech: 'Figma, Storybook, CSS',
        link: 'https://example.com/atlas-design-system',
        description: 'A component library with 80+ accessible components and full documentation.\n' +
          'Reduced design-to-development handoff time by 40%.'
      }),
      makeEntry('projects', {
        name: 'Nomad Mobile App', role: 'Lead designer', tech: 'Figma, React Native',
        link: 'https://example.com/nomad-app',
        description: 'A travel companion app for long-term remote workers.\n' +
          'Prototyped and tested with 30 users across four countries.'
      }),
      makeEntry('projects', {
        name: 'Accessible Analytics Dashboard', role: 'Designer', tech: 'Figma, D3.js, WCAG',
        link: 'https://example.com/accessible-dashboard',
        description: 'A data-rich dashboard that meets WCAG 2.1 AA standards.'
      })
    ];

    s.skills = [
      makeEntry('skills', { name: 'Figma', level: 'Expert' }),
      makeEntry('skills', { name: 'Design Systems', level: 'Expert' }),
      makeEntry('skills', { name: 'User Research', level: 'Advanced' }),
      makeEntry('skills', { name: 'Prototyping', level: 'Advanced' }),
      makeEntry('skills', { name: 'HTML & CSS', level: 'Intermediate' }),
      makeEntry('skills', { name: 'Data Visualization', level: 'Intermediate' })
    ];

    s.certifications = [
      makeEntry('certifications', {
        name: 'Google UX Design Professional Certificate', issuer: 'Google / Coursera', date: '2023',
        link: 'https://coursera.org/verify/ux-design'
      }),
      makeEntry('certifications', {
        name: 'Certified Usability Analyst (CUA)', issuer: 'Human Factors International', date: '2021'
      })
    ];

    s.languages = [
      makeEntry('languages', { name: 'English', level: 'Native' }),
      makeEntry('languages', { name: 'Spanish', level: 'Professional' }),
      makeEntry('languages', { name: 'French', level: 'Conversational' })
    ];

    const custom = { id: uid('cs'), title: 'Community & Volunteer Work', items: [] };
    custom.items.push(makeEntry('custom', {
      title: 'Design Mentor', subtitle: 'Girls Who Code, San Francisco', date: '2022 – Present',
      description: 'Mentor a cohort of 12 high-school students learning product design.\n' +
        'Run monthly portfolio review workshops.'
    }));
    custom.items.push(makeEntry('custom', {
      title: 'Volunteer Designer', subtitle: 'Bay Area Food Bank', date: '2020 – 2021',
      description: 'Redesigned the organization website and donation flow.'
    }));
    s.customSections.push(custom);
    s.settings.order.push('custom:' + custom.id);
    return s;
  }

  function clearResumeData() {
    state.personal = defaultState().personal;
    state.summary = { text: '' };
    ['education', 'experience', 'projects', 'skills', 'certifications', 'languages'].forEach(function (key) {
      state[key] = [];
    });
    state.customSections = [];
    state.settings.order = BUILTIN_ORDER.slice();
    state.settings.visible = {};
    state.meta.onboarded = true;
    state.meta.resumeTitle = 'My Resume';
  }

  /* ---------- 05 Validation ---------- */

  function validateInput(el) {
    const wrap = el.closest('[data-field-wrap]');
    if (!wrap) return true;
    const value = String(el.value || '').trim();
    const kind = el.dataset.validate;
    let message = '';

    if (kind === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
      message = 'Enter a valid email address.';
    } else if (kind === 'phone' && value && !/^[+\d][\d\s().-]{5,17}$/.test(value)) {
      message = 'Enter a valid phone number.';
    } else if (kind === 'url' && value && !safeUrl(value)) {
      message = 'Enter a valid URL (https://example.com).';
    }

    wrap.classList.toggle('has-error', !!message);
    const errorEl = $('.err', wrap);
    if (errorEl) errorEl.textContent = message;
    return !message;
  }

  /* ---------- 06 Editor rendering ---------- */

  function sectionKeys() {
    return state.settings.order.slice();
  }

  function isVisible(key) {
    return state.settings.visible[key] !== false;
  }

  function findCustom(key) {
    const id = String(key).replace(/^custom:/, '');
    return state.customSections.find(function (c) { return c.id === id; }) || null;
  }

  function kindOf(key) {
    return String(key).indexOf('custom:') === 0 ? 'custom' : key;
  }

  function labelFor(key) {
    if (kindOf(key) === 'custom') {
      const custom = findCustom(key);
      return custom ? custom.title : 'Custom Section';
    }
    return SECTION_META[key] ? SECTION_META[key].label : key;
  }

  function iconFor(key) {
    return SECTION_META[kindOf(key)] ? SECTION_META[kindOf(key)].icon : 'layers';
  }

  function entriesFor(key) {
    const kind = kindOf(key);
    if (kind === 'custom') {
      const custom = findCustom(key);
      return custom ? custom.items : [];
    }
    return Array.isArray(state[kind]) ? state[kind] : [];
  }

  function fieldPath(key, entryId, fieldKey) {
    if (kindOf(key) === 'custom') {
      return 'customSections.' + String(key).slice(7) + '.items.' + entryId + '.' + fieldKey;
    }
    return key + '.' + entryId + '.' + fieldKey;
  }

  function renderPhotoField(path, value) {
    return '<div class="photo-field">' +
      '<div class="photo-preview">' + (value ? '<img src="' + esc(value) + '" alt="Profile photo preview">' : icon('photo')) + '</div>' +
      '<div class="photo-info"><strong>Profile photo</strong><span>PNG or JPG, up to 5 MB. Stored only in this browser.</span></div>' +
      '<div class="photo-actions">' +
      '<label class="btn btn-outline" title="Upload a photo">' + icon('photo') + '<span>Upload</span>' +
      '<input class="file-input" type="file" accept="image/*" data-photo-input data-path="' + esc(path) + '"></label>' +
      (value ? '<button class="btn btn-ghost" type="button" data-action="remove-photo" data-path="' + esc(path) + '">Remove</button>' : '') +
      '</div></div>';
  }

  function renderField(field, path, value) {
    const id = 'f_' + path.replace(/[^a-zA-Z0-9]/g, '_');
    const common = 'id="' + id + '" data-path="' + esc(path) + '"';
    let control = '';

    if (field.type === 'photo') {
      return renderPhotoField(path, value);
    }

    if (field.type === 'textarea') {
      control = '<textarea ' + common + ' rows="' + (field.rows || 3) + '" placeholder="' + esc(field.placeholder || '') + '">' + esc(value || '') + '</textarea>';
    } else if (field.type === 'select') {
      const options = field.options.map(function (option) {
        return '<option value="' + esc(option.v) + '"' + (String(value || '') === option.v ? ' selected' : '') + '>' + esc(option.l) + '</option>';
      }).join('');
      control = '<select ' + common + '>' + options + '</select>';
    } else {
      control = '<input ' + common + ' type="' + (field.type || 'text') + '" value="' + esc(value || '') + '"' +
        ' placeholder="' + esc(field.placeholder || '') + '"' +
        (field.validate ? ' data-validate="' + field.validate + '"' : '') + ' autocomplete="off">';
    }

    return '<div class="field' + (field.wide && field.type !== 'photo' ? ' wide' : '') + '" data-field-wrap="' + esc(path) + '">' +
      (field.type === 'photo' ? '' : '<label for="' + id + '">' + esc(field.label) + '</label>') +
      control + '<span class="err"></span></div>';
  }

  function entryLabel(kind, entry, index) {
    switch (kind) {
      case 'education': return entry.school || 'Education ' + (index + 1);
      case 'experience': return entry.role || entry.company || 'Position ' + (index + 1);
      case 'projects': return entry.name || 'Project ' + (index + 1);
      case 'skills': return entry.name || 'Skill ' + (index + 1);
      case 'certifications': return entry.name || 'Certification ' + (index + 1);
      case 'languages': return entry.name || 'Language ' + (index + 1);
      case 'custom': return entry.title || 'Item ' + (index + 1);
      default: return 'Entry ' + (index + 1);
    }
  }

  function renderEntryBlock(key, entry, index, schema) {
    const kind = kindOf(key);
    const fields = schema.fields.map(function (field) {
      return renderField(field, fieldPath(key, entry.id, field.k), getByPath(state, fieldPath(key, entry.id, field.k)));
    }).join('');

    return '<div class="entry" data-entry-key="' + esc(key) + '" data-entry-id="' + esc(entry.id) + '">' +
      '<div class="entry-head"><span class="entry-index">' + esc(entryLabel(kind, entry, index)) + '</span>' +
      '<div class="entry-actions">' +
      '<button class="icon-btn" type="button" data-action="duplicate-entry" data-key="' + esc(key) + '" data-id="' + esc(entry.id) + '" title="Duplicate entry" aria-label="Duplicate entry">' + icon('copy') + '</button>' +
      '<button class="icon-btn" type="button" data-action="remove-entry" data-key="' + esc(key) + '" data-id="' + esc(entry.id) + '" title="Remove entry" aria-label="Remove entry">' + icon('trash') + '</button>' +
      '</div></div><div class="form-grid">' + fields + '</div></div>';
  }

  function renderCard(key, index, total) {
    const kind = kindOf(key);
    const visible = isVisible(key);
    const schema = kind === 'custom' ? customSchema() : SCHEMAS[kind];
    const entries = entriesFor(key);
    let body = '';

    if (kind === 'personal' || kind === 'summary') {
      body = '<div class="form-grid">' + schema.fields.map(function (field) {
        return renderField(field, kind + '.' + field.k, getByPath(state, kind + '.' + field.k));
      }).join('') + '</div>';
    } else {
      body = entries.length
        ? entries.map(function (entry, i) { return renderEntryBlock(key, entry, i, schema); }).join('')
        : '<p class="empty-note">Nothing added yet — use the button below to get started.</p>';
    }

    const addLabel = kind === 'custom' ? 'Add item' : 'Add ' + (schema.addLabel || 'entry');
    const foot = (kind === 'personal' || kind === 'summary') ? '' :
      '<div class="card-foot"><button class="add-btn" type="button" data-action="add-entry" data-key="' + esc(key) + '">' +
      icon('plus') + '<span>' + esc(addLabel) + '</span></button></div>';

    const note = (kind === 'personal' || kind === 'summary')
      ? (entries.length ? '' : 'Required for a complete resume')
      : entries.length + (entries.length === 1 ? ' entry' : ' entries');

    return '<section class="editor-card' + (visible ? '' : ' dimmed') + '" id="card-' + esc(key.replace(/:/g, '-')) + '" data-card-key="' + esc(key) + '">' +
      '<div class="card-head"><div class="card-head-left">' +
      '<span class="card-icon">' + icon(schema.icon) + '</span>' +
      '<div><h3>' + esc(labelFor(key)) + '</h3><p>' + esc(note) + '</p></div></div>' +
      '<div class="card-actions">' +
      '<button class="icon-btn' + (visible ? '' : ' is-off') + '" type="button" data-action="toggle-visibility" data-key="' + esc(key) + '" title="' + (visible ? 'Hide in resume' : 'Show in resume') + '" aria-label="Toggle visibility">' + icon(visible ? 'eye' : 'eye-off') + '</button>' +
      '<button class="icon-btn" type="button" data-action="move-up" data-key="' + esc(key) + '" title="Move up" aria-label="Move section up"' + (index === 0 ? ' disabled' : '') + '>' + icon('up') + '</button>' +
      '<button class="icon-btn" type="button" data-action="move-down" data-key="' + esc(key) + '" title="Move down" aria-label="Move section down"' + (index === total - 1 ? ' disabled' : '') + '>' + icon('down') + '</button>' +
      (kind === 'custom' ? '<button class="icon-btn" type="button" data-action="remove-custom-section" data-key="' + esc(key) + '" title="Delete section" aria-label="Delete section">' + icon('trash') + '</button>' : '') +
      '</div></div><div class="card-body">' + body + '</div>' + foot + '</section>';
  }

  function renderEditor() {
    const mount = $('#editor-cards');
    if (!mount) return;
    const keys = sectionKeys();
    mount.innerHTML = keys.map(function (key, i) { return renderCard(key, i, keys.length); }).join('');
    const filled = keys.filter(function (key) { return sectionHasContent(state, key); }).length;
    $('#editor-entry-count').textContent = filled + ' of ' + keys.length + ' sections filled';
  }

  /* ---------- 07 Sidebar rendering ---------- */

  function renderSidebar() {
    const nav = $('#section-nav');
    if (!nav) return;
    const keys = sectionKeys();
    nav.innerHTML = keys.map(function (key, index) {
      const visible = isVisible(key);
      const custom = kindOf(key) === 'custom';
      return '<div class="nav-item' + (visible ? '' : ' is-hidden') + '" data-nav-key="' + esc(key) + '" draggable="true">' +
        '<span class="nav-grip" title="Drag to reorder">' + icon('grip') + '</span>' +
        '<button class="nav-main" type="button" data-action="focus-section" data-key="' + esc(key) + '">' +
        icon(iconFor(key), 'icon nav-icon') + '<span>' + esc(labelFor(key)) + '</span></button>' +
        '<span class="nav-actions">' +
        '<button class="icon-btn' + (visible ? '' : ' is-off') + '" type="button" data-action="toggle-visibility" data-key="' + esc(key) + '" title="' + (visible ? 'Hide section' : 'Show section') + '" aria-label="Toggle visibility">' + icon(visible ? 'eye' : 'eye-off') + '</button>' +
        '<button class="icon-btn" type="button" data-action="move-up" data-key="' + esc(key) + '" title="Move up" aria-label="Move up"' + (index === 0 ? ' disabled' : '') + '>' + icon('up') + '</button>' +
        '<button class="icon-btn" type="button" data-action="move-down" data-key="' + esc(key) + '" title="Move down" aria-label="Move down"' + (index === keys.length - 1 ? ' disabled' : '') + '>' + icon('down') + '</button>' +
        (custom ? '<button class="icon-btn" type="button" data-action="remove-custom-section" data-key="' + esc(key) + '" title="Delete section" aria-label="Delete section">' + icon('trash') + '</button>' : '') +
        '</span></div>';
    }).join('');
  }

  /* ---------- 08 Resume preview rendering ---------- */

  function hasContent(entry, keys) {
    return !!entry && keys.some(function (key) { return String(entry[key] || '').trim() !== ''; });
  }

  function hasAny(arr, keys) {
    return Array.isArray(arr) && arr.some(function (entry) { return hasContent(entry, keys); });
  }

  function sectionHasContent(s, key) {
    const kind = kindOf(key);
    if (kind === 'personal') {
      return ['fullName', 'title', 'email', 'phone', 'location', 'website', 'linkedin', 'photo']
        .some(function (k) { return String(s.personal[k] || '').trim() !== ''; });
    }
    if (kind === 'summary') return String(s.summary.text || '').trim() !== '';
    if (kind === 'custom') {
      const custom = findCustom(key);
      return !!custom && custom.items.some(function (item) {
        return hasContent(item, ['title', 'subtitle', 'date', 'description']);
      });
    }
    if (kind === 'skills' || kind === 'languages') return hasAny(s[kind], ['name']);
    if (kind === 'education') return hasAny(s.education, ['school', 'degree', 'field', 'description']);
    if (kind === 'experience') return hasAny(s.experience, ['company', 'role', 'description']);
    if (kind === 'projects') return hasAny(s.projects, ['name', 'role', 'description']);
    if (kind === 'certifications') return hasAny(s.certifications, ['name', 'issuer']);
    return false;
  }

  function genericEntry(opts) {
    const title = String(opts.title || '').trim();
    const meta = String(opts.meta || '').trim();
    const date = String(opts.date || '').trim();
    const desc = bullets(opts.desc);
    const url = safeUrl(opts.link);
    if (!title && !meta && !date && !desc && !url) return '';
    return '<article class="r-entry"><div class="re-head">' +
      (title ? '<h3 class="re-title">' + esc(title) + '</h3>' : '') +
      (meta ? '<span class="re-meta">' + esc(meta) + '</span>' : '') +
      (date ? '<span class="re-date">' + esc(date) + '</span>' : '') +
      '</div>' + (desc ? '<ul class="re-desc">' + desc + '</ul>' : '') +
      (url ? '<a class="re-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(opts.link) + '</a>' : '') +
      '</article>';
  }

  const LEVEL_WIDTH = { Beginner: 32, Intermediate: 62, Advanced: 84, Expert: 100 };

  function renderSkills(items, template) {
    return items.filter(function (item) { return String(item.name || '').trim(); }).map(function (item) {
      const name = esc(item.name);
      const level = String(item.level || '');
      if (template === 'creative') {
        const width = LEVEL_WIDTH[level] || 50;
        return '<span class="skill-chip">' + name +
          (level ? ' <strong>· ' + esc(level) + '</strong>' : '') +
          '<span class="skill-meter"><i style="width:' + width + '%"></i></span></span>';
      }
      return '<span class="skill-chip">' + name + (level ? ' <strong>· ' + esc(level) + '</strong>' : '') + '</span>';
    }).join('');
  }

  function renderLanguages(items) {
    return items.filter(function (item) { return String(item.name || '').trim(); }).map(function (item) {
      return '<div class="r-lang-row"><span>' + esc(item.name) + '</span><span>' + esc(item.level || '') + '</span></div>';
    }).join('');
  }

  function renderSectionContent(s, key, template) {
    const kind = kindOf(key);
    let html = '';

    if (kind === 'summary') {
      html = '<p class="r-summary">' + esc(s.summary.text) + '</p>';
    } else if (kind === 'education') {
      html = s.education.map(function (e) {
        return genericEntry({
          title: e.school || e.degree,
          meta: [e.degree, e.field, e.gpa ? 'GPA ' + e.gpa : ''].filter(Boolean).join(' · '),
          date: fmtRange(e.start, e.end),
          desc: e.description
        });
      }).join('');
    } else if (kind === 'experience') {
      html = s.experience.map(function (e) {
        return genericEntry({
          title: e.role || e.company,
          meta: [e.company, e.location].filter(Boolean).join(' · '),
          date: fmtRange(e.start, e.end),
          desc: e.description
        });
      }).join('');
    } else if (kind === 'projects') {
      const cards = s.projects.map(function (p) {
        return genericEntry({
          title: p.name,
          meta: [p.role, p.tech].filter(Boolean).join(' · '),
          link: p.link,
          desc: p.description
        });
      }).join('');
      html = template === 'creative' ? '<div class="project-grid">' + cards + '</div>' : cards;
    } else if (kind === 'skills') {
      html = '<div class="r-skill-list">' + renderSkills(s.skills, template) + '</div>';
    } else if (kind === 'certifications') {
      html = s.certifications.map(function (c) {
        return genericEntry({
          title: c.name,
          meta: c.issuer,
          date: c.date,
          link: c.link
        });
      }).join('');
    } else if (kind === 'languages') {
      html = renderLanguages(s.languages);
    } else if (kind === 'custom') {
      const custom = findCustom(key);
      if (custom) {
        html = custom.items.map(function (item) {
          return genericEntry({
            title: item.title,
            meta: item.subtitle,
            date: item.date,
            desc: item.description
          });
        }).join('');
      }
    }
    return html;
  }

  function renderSection(s, key, template) {
    const inner = renderSectionContent(s, key, template);
    if (!inner.replace(/<[^>]*>/g, '').trim()) return '';
    return '<section class="resume-section rs-' + kindOf(key) + '">' +
      '<h2 class="rs-title">' + esc(labelFor(key)) + '</h2>' +
      '<div class="rs-content">' + inner + '</div></section>';
  }

  function renderHeader(s) {
    const p = s.personal;
    const contact = ['email', 'phone', 'location', 'website', 'linkedin']
      .map(function (key) { return String(p[key] || '').trim(); })
      .filter(Boolean)
      .map(function (value) { return '<li>' + esc(value) + '</li>'; })
      .join('');
    const photo = p.photo
      ? '<img src="' + esc(p.photo) + '" alt="">'
      : '<span>' + esc(initials(p.fullName)) + '</span>';

    return '<header class="resume-header"><div class="rh-main">' +
      '<h1 class="rh-name">' + esc(p.fullName || 'Your Name') + '</h1>' +
      (p.title ? '<p class="rh-title">' + esc(p.title) + '</p>' : '') +
      (contact ? '<ul class="rh-contact">' + contact + '</ul>' : '') +
      '</div><div class="rh-photo">' + photo + '</div></header>';
  }

  function buildResume(s) {
    const template = s.settings.template;
    const font = FONT_STACKS[s.settings.font] || FONT_STACKS.inter;
    const style = '--rc:' + sanitizeColor(s.settings.color) + ';--resume-font:' + font;
    const parts = ['<div class="resume-sheet tpl-' + template + '" style="' + style + '">'];

    if (isVisible('personal')) parts.push(renderHeader(s));

    const keys = sectionKeys().filter(function (key) {
      return key !== 'personal' && isVisible(key) && sectionHasContent(s, key);
    });

    if (template === 'modern' || template === 'executive') {
      const asideKeys = { skills: true, languages: true, certifications: true };
      const aside = keys.filter(function (key) { return asideKeys[key]; });
      const main = keys.filter(function (key) { return !asideKeys[key]; });
      const gridClass = template === 'modern' ? 'modern-grid' : 'exec-grid';
      parts.push('<div class="resume-body ' + gridClass + '">');
      if (aside.length) parts.push('<aside>' + aside.map(function (key) { return renderSection(s, key, template); }).join('') + '</aside>');
      parts.push('<div>' + main.map(function (key) { return renderSection(s, key, template); }).join('') + '</div>');
      parts.push('</div>');
    } else {
      parts.push('<div class="resume-body">' + keys.map(function (key) { return renderSection(s, key, template); }).join('') + '</div>');
    }

    parts.push('</div>');
    return parts.join('');
  }

  function scalePreview() {
    const stage = $('#preview-stage');
    const scaler = $('#preview-scaler');
    const sheet = $('#resume-mount .resume-sheet');
    if (!stage || !scaler || !sheet) return;

    const pxPerMm = 96 / 25.4;
    const sheetWidth = 210 * pxPerMm;
    const available = Math.max(160, stage.clientWidth - 36);
    const scale = Math.min(1, available / sheetWidth);

    sheet.style.transform = 'scale(' + scale + ')';
    scaler.style.width = (sheetWidth * scale) + 'px';
    scaler.style.height = (sheet.scrollHeight * scale + 12) + 'px';
  }

  function renderPreview() {
    const mount = $('#resume-mount');
    if (!mount) return;
    mount.innerHTML = buildResume(state);
    scalePreview();
  }

  /* ---------- 09 Progress, controls & toasts ---------- */

  function updateProgress() {
    const p = state.personal;
    const checks = [
      [String(p.fullName || '').trim(), 3],
      [String(p.email || '').trim(), 2],
      [String(p.phone || '').trim(), 2],
      [String(p.title || '').trim(), 2],
      [String(p.location || '').trim(), 1],
      [String(state.summary.text || '').trim(), 4],
      [hasAny(state.education, ['school', 'degree']), 3],
      [hasAny(state.experience, ['company', 'role']), 4],
      [state.skills.filter(function (s) { return String(s.name || '').trim(); }).length >= 3, 3],
      [hasAny(state.projects, ['name']), 2],
      [hasAny(state.languages, ['name']), 1]
    ];
    const total = checks.reduce(function (sum, item) { return sum + item[1]; }, 0);
    const earned = checks.reduce(function (sum, item) { return sum + (item[0] ? item[1] : 0); }, 0);
    const percent = Math.round((earned / total) * 100);
    const label = $('#progress-label');
    const ring = $('#progress-ring');
    if (label) label.textContent = percent + '%';
    if (ring) ring.style.strokeDashoffset = (CIRCUMFERENCE * (1 - percent / 100)).toFixed(2);
    const chip = $('.progress-chip');
    if (chip) chip.title = 'Resume completion: ' + percent + '%';
  }

  function renderSwatches() {
    const row = $('#swatch-row');
    if (!row) return;
    const current = sanitizeColor(state.settings.color).toLowerCase();
    row.innerHTML = SWATCHES.map(function (color) {
      return '<button class="swatch' + (color.toLowerCase() === current ? ' active' : '') + '" type="button" ' +
        'style="background:' + color + '" data-action="set-color" data-color="' + color + '" ' +
        'aria-label="Use color ' + color + '" title="' + color + '"></button>';
    }).join('');
  }

  function syncControls() {
    const template = $('#template-select');
    const font = $('#font-select');
    const color = $('#custom-color');
    const title = $('#resume-title');
    if (template) template.value = state.settings.template;
    if (font) font.value = state.settings.font;
    if (color) color.value = sanitizeColor(state.settings.color);
    if (title) title.value = state.meta.resumeTitle || '';
    renderSwatches();
  }

  function toast(message, type) {
    const host = $('#toast-host');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.innerHTML = icon(type === 'err' ? 'info' : 'check-circle') + '<span>' + esc(message) + '</span>';
    host.appendChild(el);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { el.remove(); }, 220);
    }, 2600);
  }

  function lightRefresh() {
    renderPreview();
    updateProgress();
    markDirty();
  }

  function fullRefresh(options) {
    const opts = options || {};
    if (opts.editor) renderEditor();
    if (opts.sidebar) renderSidebar();
    if (opts.controls) syncControls();
    renderPreview();
    updateProgress();
    markDirty();
  }

  /* ---------- 10 Modals ---------- */

  let confirmCallback = null;

  function openModal(html) {
    $('#modal-root').innerHTML =
      '<div class="modal-backdrop" data-action="modal-backdrop">' +
      '<div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    const first = $('.modal input, .modal button', $('#modal-root'));
    if (first) first.focus();
  }

  function closeModal() {
    $('#modal-root').innerHTML = '';
    confirmCallback = null;
  }

  function openConfirm(options) {
    confirmCallback = options.onConfirm;
    openModal(
      '<div class="modal-icon">' + icon(options.danger ? 'reset' : 'info') + '</div>' +
      '<h2>' + esc(options.title) + '</h2>' +
      '<p>' + esc(options.message) + '</p>' +
      '<div class="modal-actions">' +
      '<button class="btn ' + (options.danger ? 'btn-danger' : 'btn-primary') + '" type="button" data-action="confirm-yes">' + esc(options.confirmLabel || 'Confirm') + '</button>' +
      '<button class="btn btn-outline" type="button" data-action="close-modal">Cancel</button>' +
      '</div>'
    );
  }

  function openWelcome() {
    const hasSaved = !!localStorage.getItem(STORAGE_KEY);
    openModal(
      '<div class="welcome-art"><span>RESU<b>MIFY</b></span></div>' +
      '<h2>Let’s build something great.</h2>' +
      '<p>Create a polished, professional resume in minutes. Everything you type appears instantly in the live A4 preview.</p>' +
      '<ul class="welcome-list">' +
      '<li>' + icon('check-circle') + '<span>Five beautiful, fully editable templates</span></li>' +
      '<li>' + icon('check-circle') + '<span>Automatic saving in your browser</span></li>' +
      '<li>' + icon('check-circle') + '<span>One-click A4 PDF download</span></li>' +
      '</ul>' +
      '<div class="modal-actions">' +
      '<button class="btn btn-primary" type="button" data-action="welcome-start">Start from scratch</button>' +
      '<button class="btn btn-outline" type="button" data-action="welcome-sample">' + icon('spark') + '<span>Use sample resume</span></button>' +
      '</div>' +
      (hasSaved ? '<p class="modal-note">A saved resume was found on this device. Closing this screen keeps your saved data.</p>' : '')
    );
  }

  function openAddSection() {
    openModal(
      '<div class="modal-icon">' + icon('layers') + '</div>' +
      '<h2>Add a custom section</h2>' +
      '<p>Create a section for volunteer work, awards, publications — anything you like.</p>' +
      '<div class="modal-field"><label for="new-section-title">Section title</label>' +
      '<input id="new-section-title" type="text" maxlength="40" placeholder="e.g. Volunteer Experience" autocomplete="off"></div>' +
      '<div class="modal-actions">' +
      '<button class="btn btn-primary" type="button" data-action="create-section">Add section</button>' +
      '<button class="btn btn-outline" type="button" data-action="close-modal">Cancel</button>' +
      '</div>'
    );
  }

  /* ---------- 11 Event handling ---------- */

  function moveSection(key, direction) {
    const order = state.settings.order;
    const from = order.indexOf(key);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= order.length) return;
    order.splice(from, 1);
    order.splice(to, 0, key);
    fullRefresh({ editor: true, sidebar: true });
    toast('Section order updated');
  }

  function addEntry(key) {
    const kind = kindOf(key);
    let newEntry;
    if (kind === 'custom') {
      const custom = findCustom(key);
      if (!custom) return;
      newEntry = makeEntry('custom');
      custom.items.push(newEntry);
    } else {
      if (!ENTRY_FACTORY[kind]) return;
      newEntry = makeEntry(kind);
      state[kind].push(newEntry);
    }
    fullRefresh({ editor: true, sidebar: true });
    const path = fieldPath(key, newEntry.id, ENTRY_FACTORY[kind] ? Object.keys(ENTRY_FACTORY[kind]()).filter(function (k) { return k !== 'id'; })[0] : 'title');
    const input = $('[data-path="' + path + '"]');
    if (input) input.focus();
    toast('Entry added');
  }

  function removeEntry(key, id) {
    const kind = kindOf(key);
    if (kind === 'custom') {
      const custom = findCustom(key);
      if (!custom) return;
      custom.items = custom.items.filter(function (item) { return item.id !== id; });
    } else if (Array.isArray(state[kind])) {
      state[kind] = state[kind].filter(function (item) { return item.id !== id; });
    }
    fullRefresh({ editor: true, sidebar: true });
    toast('Entry removed');
  }

  function duplicateEntry(key, id) {
    const kind = kindOf(key);
    const list = kind === 'custom' ? (findCustom(key) ? findCustom(key).items : []) : state[kind];
    if (!Array.isArray(list)) return;
    const index = list.findIndex(function (item) { return item.id === id; });
    if (index < 0) return;
    const copy = Object.assign({}, list[index], { id: uid(kind.slice(0, 3)) });
    list.splice(index + 1, 0, copy);
    fullRefresh({ editor: true, sidebar: true });
    toast('Entry duplicated');
  }

  function handlePhoto(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      toast('Please choose an image file.', 'warn');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('Image is larger than 5 MB. Please choose a smaller one.', 'warn');
      return;
    }
    const path = input.dataset.path;
    const reader = new FileReader();
    reader.onload = function () {
      const image = new Image();
      image.onload = function () {
        const max = 480;
        const ratio = Math.min(1, max / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * ratio);
        canvas.height = Math.round(image.height * ratio);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        setByPath(state, path, canvas.toDataURL('image/jpeg', 0.82));
        fullRefresh({ editor: true });
        toast('Profile photo updated');
      };
      image.onerror = function () { toast('That image could not be read.', 'err'); };
      image.src = String(reader.result);
    };
    reader.onerror = function () { toast('That image could not be read.', 'err'); };
    reader.readAsDataURL(file);
  }

  function handleSetting(el) {
    const key = el.dataset.setting;
    const value = el.value;
    if (key === 'resumeTitle') {
      state.meta.resumeTitle = value;
    } else if (key === 'template' || key === 'font') {
      state.settings[key] = value;
    } else if (key === 'color') {
      state.settings.color = sanitizeColor(value);
    } else {
      return;
    }
    if (key === 'color') renderSwatches();
    lightRefresh();
  }

  document.addEventListener('input', function (event) {
    const el = event.target;
    if (el.matches('[data-path]') && el.type !== 'file') {
      setByPath(state, el.dataset.path, el.value);
      validateInput(el);
      lightRefresh();
    } else if (el.matches('[data-setting]')) {
      handleSetting(el);
    }
  });

  document.addEventListener('change', function (event) {
    const el = event.target;
    if (el.matches('[data-photo-input]')) {
      handlePhoto(el);
    } else if (el.matches('[data-setting]') && el.tagName === 'SELECT') {
      handleSetting(el);
      toast('Resume updated');
    }
  });

  document.addEventListener('blur', function (event) {
    if (event.target.matches('[data-path]')) validateInput(event.target);
  }, true);

  document.addEventListener('click', function (event) {
    const el = event.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    const key = el.dataset.key;

    switch (action) {
      case 'toggle-sidebar':
        document.body.classList.toggle('show-sidebar');
        document.body.classList.remove('show-preview');
        break;

      case 'toggle-mobile-view':
        document.body.classList.toggle('show-preview');
        document.body.classList.remove('show-sidebar');
        setTimeout(scalePreview, 320);
        break;

      case 'close-panels':
        document.body.classList.remove('show-preview', 'show-sidebar');
        break;

      case 'toggle-visibility':
        state.settings.visible[key] = !isVisible(key);
        fullRefresh({ editor: true, sidebar: true });
        toast(isVisible(key) ? 'Section shown in resume' : 'Section hidden from resume');
        break;

      case 'focus-section': {
        const card = $('#card-' + key.replace(/:/g, '-'));
        $$('.nav-item').forEach(function (item) { item.classList.toggle('active', item.dataset.navKey === key); });
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.body.classList.remove('show-sidebar');
        break;
      }

      case 'move-up': moveSection(key, -1); break;
      case 'move-down': moveSection(key, 1); break;

      case 'add-section': openAddSection(); break;

      case 'create-section': {
        const input = $('#new-section-title');
        const title = input ? input.value.trim() : '';
        if (!title) {
          if (input) { input.focus(); input.style.borderColor = '#C0504D'; }
          toast('Give your section a title first.', 'warn');
          return;
        }
        const custom = { id: uid('cs'), title: title, items: [makeEntry('custom')] };
        state.customSections.push(custom);
        state.settings.order.push('custom:' + custom.id);
        closeModal();
        fullRefresh({ editor: true, sidebar: true });
        toast('Section added');
        break;
      }

      case 'remove-custom-section':
        openConfirm({
          title: 'Delete this section?',
          message: 'The custom section and all of its items will be removed from your resume.',
          confirmLabel: 'Delete section', danger: true,
          onConfirm: function () {
            state.customSections = state.customSections.filter(function (c) { return 'custom:' + c.id !== key; });
            state.settings.order = state.settings.order.filter(function (k) { return k !== key; });
            delete state.settings.visible[key];
            fullRefresh({ editor: true, sidebar: true });
            toast('Section deleted');
          }
        });
        break;

      case 'add-entry': addEntry(key); break;
      case 'remove-entry': removeEntry(key, el.dataset.id); break;
      case 'duplicate-entry': duplicateEntry(key, el.dataset.id); break;

      case 'remove-photo':
        setByPath(state, el.dataset.path, '');
        fullRefresh({ editor: true });
        toast('Photo removed');
        break;

      case 'set-color':
        state.settings.color = el.dataset.color;
        syncControls();
        lightRefresh();
        break;

      case 'load-sample':
        openConfirm({
          title: 'Load sample resume?',
          message: 'This replaces your current resume content with a realistic example. Your template, color and font choices are kept.',
          confirmLabel: 'Load sample',
          onConfirm: function () {
            const template = state.settings.template;
            const color = state.settings.color;
            const font = state.settings.font;
            state = sampleState();
            state.settings.template = template;
            state.settings.color = color;
            state.settings.font = font;
            closeModal();
            fullRefresh({ editor: true, sidebar: true, controls: true });
            saveNow();
            toast('Sample resume loaded');
          }
        });
        break;

      case 'clear-form':
        openConfirm({
          title: 'Clear all resume content?',
          message: 'All text and entries will be removed. Your template, color and font settings will stay the same.',
          confirmLabel: 'Clear form', danger: true,
          onConfirm: function () {
            clearResumeData();
            closeModal();
            fullRefresh({ editor: true, sidebar: true, controls: true });
            saveNow();
            toast('Form cleared');
          }
        });
        break;

      case 'reset':
        openConfirm({
          title: 'Reset everything?',
          message: 'This permanently deletes your saved resume and settings from this browser. This cannot be undone.',
          confirmLabel: 'Reset resume', danger: true,
          onConfirm: function () {
            try { localStorage.removeItem(STORAGE_KEY); } catch (error) { /* ignore */ }
            state = defaultState();
            closeModal();
            fullRefresh({ editor: true, sidebar: true, controls: true });
            openWelcome();
            toast('Resume reset');
          }
        });
        break;

      case 'confirm-yes':
        if (typeof confirmCallback === 'function') {
          const callback = confirmCallback;
          confirmCallback = null;
          callback();
        } else {
          closeModal();
        }
        break;

      case 'close-modal': closeModal(); break;

      case 'modal-backdrop':
        if (event.target === el) closeModal();
        break;

      case 'welcome-start':
        state.meta.onboarded = true;
        closeModal();
        fullRefresh({ controls: true });
        saveNow();
        toast('Ready when you are');
        break;

      case 'welcome-sample':
        state = sampleState();
        closeModal();
        fullRefresh({ editor: true, sidebar: true, controls: true });
        saveNow();
        toast('Sample resume loaded');
        break;

      case 'download-pdf':
      case 'print': doPrint(); break;

      default: break;
    }
  });

  let draggedKey = null;
  const nav = $('#section-nav');
  if (nav) {
    nav.addEventListener('dragstart', function (event) {
      const item = event.target.closest('.nav-item');
      if (!item) return;
      draggedKey = item.dataset.navKey;
      item.classList.add('dragging');
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    });
    nav.addEventListener('dragover', function (event) {
      const item = event.target.closest('.nav-item');
      if (!item || !draggedKey) return;
      event.preventDefault();
      $$('.drag-over', nav).forEach(function (n) { n.classList.remove('drag-over'); });
      item.classList.add('drag-over');
    });
    nav.addEventListener('drop', function (event) {
      const item = event.target.closest('.nav-item');
      if (!item || !draggedKey) return;
      event.preventDefault();
      const targetKey = item.dataset.navKey;
      const order = state.settings.order;
      const from = order.indexOf(draggedKey);
      const to = order.indexOf(targetKey);
      if (from >= 0 && to >= 0 && from !== to) {
        order.splice(from, 1);
        order.splice(to, 0, draggedKey);
        draggedKey = null;
        fullRefresh({ editor: true, sidebar: true });
        toast('Section order updated');
      } else {
        draggedKey = null;
      }
    });
    nav.addEventListener('dragend', function () {
      draggedKey = null;
      $$('.dragging, .drag-over', nav).forEach(function (n) { n.classList.remove('dragging', 'drag-over'); });
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    closeModal();
    document.body.classList.remove('show-preview', 'show-sidebar');
  });

  /* ---------- 12 Print / PDF ---------- */

  function preparePrint() {
    const root = $('#print-root');
    if (!root || root.firstChild) return;
    const sheet = $('#resume-mount .resume-sheet');
    if (!sheet) return;
    const clone = sheet.cloneNode(true);
    clone.style.transform = 'none';
    root.appendChild(clone);
  }

  function cleanupPrint() {
    const root = $('#print-root');
    if (root) root.innerHTML = '';
  }

  function doPrint() {
    if (!$('#resume-mount .resume-sheet')) {
      toast('Add some resume details before printing.', 'warn');
      return;
    }
    preparePrint();
    window.print();
  }

  window.addEventListener('beforeprint', preparePrint);
  window.addEventListener('afterprint', cleanupPrint);

  /* ---------- 13 Init ---------- */

  function init() {
    syncControls();
    renderSidebar();
    renderEditor();
    renderPreview();
    updateProgress();

    window.addEventListener('resize', debounce(scalePreview, 120));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(scalePreview);
    }

    if (!state.meta.onboarded) openWelcome();
  }

  init();
})();
