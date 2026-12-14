import { recipes } from './recipes.mjs';
import * as diagnostics from './diagnose.mjs';
import { config } from './config.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const catalog = Array.isArray(recipes) ? recipes : [];
const byId = new Map(catalog.map(recipe => [recipe.id, recipe]));
const baselineTitle = document.title;
const maxDiagnosticChars = diagnostics.MAX_DIAGNOSTIC_CHARS || 100000;
const recipeDialog = $('#recipe-dialog');
const contributionDialog = $('#contribution-dialog');
let activeCategory = 'all';
let currentRecipeId = null;
let contributionDraft = null;
let contributionMarkdown = '';
let toastTimer;
let lastRecipeTrigger = null;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined && text !== null) element.textContent = String(text);
  return element;
}

function textList(value) {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
}

function niceCategory(value) {
  const label = String(value || 'General').replace(/[-_]/g, ' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function safeExternalUrl(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function repositoryUrl() {
  try {
    const url = new URL(config.repositoryUrl);
    if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.username || url.password) return null;
    if (!/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(url.pathname)) return null;
    url.search = '';
    url.hash = '';
    return url.href.replace(/\/$/, '');
  } catch {
    return null;
  }
}

const repoUrl = repositoryUrl();

function statusInfo(recipe) {
  const statuses = {
    documented: {
      label: 'Docs-backed',
      className: 'status-documented',
      detail: 'This recipe is grounded in the linked documentation. Its success in your repository has not been established. Follow the validation steps before treating it as resolved.'
    },
    proposed: {
      label: 'Proposed',
      className: 'status-proposed',
      detail: 'This is a proposed solution awaiting review and reproducible evidence. It is not a verified fix.'
    },
    'fixture-tested': {
      label: 'Fixture-tested',
      className: 'status-tested',
      detail: 'This recipe has passed the documented fixture checks. That evidence applies to those fixtures, not to every repository or production environment.'
    },
    verified: {
      label: 'Verified',
      className: 'status-verified',
      detail: 'Inspect the linked verification evidence and its exact environment. A verified outcome is scoped to that evidence; your repository still needs its own validation.'
    }
  };
  return statuses[recipe.status] || statuses.proposed;
}

function badge(recipe) {
  const status = statusInfo(recipe);
  return node('span', `evidence-badge ${status.className}`, status.label);
}

function toast(message) {
  const element = $('#toast');
  clearTimeout(toastTimer);
  element.textContent = message;
  element.hidden = false;
  toastTimer = setTimeout(() => { element.hidden = true; }, 3600);
}

async function copyText(text, statusElement) {
  let copied = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      copied = true;
    } else {
      const helper = node('textarea');
      helper.value = text;
      helper.setAttribute('readonly', '');
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      helper.style.width = '1px';
      helper.style.height = '1px';
      const host = document.querySelector('dialog[open]') || document.body;
      const priorFocus = document.activeElement;
      host.append(helper);
      helper.select();
      copied = typeof document.execCommand === 'function' && document.execCommand('copy');
      helper.remove();
      priorFocus?.focus();
    }
  } catch {
    copied = false;
  }
  const message = copied ? 'Copied to clipboard.' : 'Clipboard access is unavailable. Select the text to copy it, or use Download.';
  if (statusElement) statusElement.textContent = message;
  else toast(message);
  return copied;
}

function downloadText(text, filename, type = 'text/plain;charset=utf-8') {
  const safeName = String(filename).split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, '-') || 'fix-commons.txt';
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = node('a');
  link.href = url;
  link.download = safeName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openDialog(dialog) {
  if (!dialog.open) dialog.showModal();
  document.body.classList.add('dialog-open');
  dialog.scrollTop = 0;
}

function syncDialogState() {
  document.body.classList.toggle('dialog-open', Boolean(document.querySelector('dialog[open]')));
}

function recipeLink(recipe, label = 'Read recipe') {
  const link = node('a', 'recipe-open', label);
  link.href = `#fix/${encodeURIComponent(recipe.id)}`;
  link.setAttribute('aria-label', `${label}: ${recipe.title}`);
  link.append(node('span', null, '↗'));
  link.lastElementChild.setAttribute('aria-hidden', 'true');
  link.addEventListener('click', () => { lastRecipeTrigger = link; });
  return link;
}

function renderFilters() {
  const filters = $('#category-filters');
  const categories = [...new Set(catalog.map(recipe => recipe.category || 'General'))].sort((a, b) => a.localeCompare(b));
  filters.replaceChildren();
  for (const category of ['all', ...categories]) {
    const button = node('button', null, category === 'all' ? 'All fixes' : niceCategory(category));
    button.type = 'button';
    button.setAttribute('aria-pressed', String(activeCategory === category));
    button.addEventListener('click', () => {
      activeCategory = category;
      filters.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      renderLibrary();
    });
    filters.append(button);
  }
}

function renderLibrary() {
  const query = $('#recipe-search').value.trim().toLocaleLowerCase();
  const terms = query.split(/\s+/).filter(Boolean);
  const filtered = catalog.filter(recipe => {
    if (activeCategory !== 'all' && recipe.category !== activeCategory) return false;
    const searchable = [recipe.title, recipe.summary, recipe.category, recipe.applicability, ...textList(recipe.tags), ...textList(recipe.symptoms)].join(' ').toLocaleLowerCase();
    return terms.every(term => searchable.includes(term));
  });
  const grid = $('#recipe-grid');
  grid.replaceChildren();
  for (const recipe of filtered) {
    const article = node('article', 'recipe-card');
    const topline = node('div', 'recipe-card-top');
    topline.append(node('span', 'recipe-number', String(catalog.indexOf(recipe) + 1).padStart(2, '0')), badge(recipe));
    const title = node('h3', null, recipe.title);
    const summary = node('p', null, recipe.summary);
    const tags = node('div', 'recipe-tags');
    for (const tag of [niceCategory(recipe.category), ...textList(recipe.tags).filter(tag => tag.toLowerCase() !== String(recipe.category).toLowerCase()).slice(0, 2)]) {
      tags.append(node('span', null, tag));
    }
    const footer = node('div', 'recipe-card-footer');
    const count = Array.isArray(recipe.sources) ? recipe.sources.length : 0;
    footer.append(node('span', null, `${count} source${count === 1 ? '' : 's'}`), recipeLink(recipe));
    article.append(topline, title, summary, tags, footer);
    grid.append(article);
  }
  const total = catalog.length;
  const count = filtered.length;
  $('#recipe-total').textContent = query || activeCategory !== 'all' ? `${count} of ${total} recipes` : `${total} documented recipes`;
  $('#filter-status').textContent = `${count} recipe${count === 1 ? '' : 's'} shown${activeCategory === 'all' ? '' : ` in ${niceCategory(activeCategory)}`}${query ? ` matching “${query}”` : ''}.`;
  $('#library-empty').hidden = count > 0;
}

function detailSection(title, content, listType = null) {
  const section = node('section', 'detail-block');
  section.append(node('h3', null, title));
  if (listType) {
    const list = node(listType);
    for (const item of textList(content)) list.append(node('li', null, item));
    section.append(list);
  } else {
    section.append(node('p', null, content));
  }
  return section;
}

function evidenceLink(value, label) {
  const url = safeExternalUrl(value);
  if (!url) return node('span', null, label);
  const link = node('a', null, label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function showRecipe(id) {
  const recipe = byId.get(id);
  if (!recipe) {
    if (recipeDialog.open) recipeDialog.close();
    toast('That recipe is not in the current catalog. Search the library for a related fix.');
    return;
  }
  currentRecipeId = id;
  document.title = `${recipe.title} — Fix Commons`;
  const root = $('#recipe-detail');
  root.replaceChildren();
  const heading = node('div', 'detail-heading');
  heading.append(node('span', 'detail-category', niceCategory(recipe.category)), badge(recipe));
  const title = node('h2', null, recipe.title);
  title.id = 'recipe-dialog-title';
  title.tabIndex = -1;
  const summary = node('p', 'detail-summary', recipe.summary);
  const meta = node('div', 'detail-meta');
  meta.append(node('span', null, `Updated ${recipe.updatedAt || 'date not provided'}`), node('span', null, `Recipe ${recipe.id}`));
  const copyLink = node('button', 'button button-quiet', 'Copy link ↗');
  copyLink.type = 'button';
  const copyStatus = node('p', 'status-text');
  copyStatus.setAttribute('role', 'status');
  const stableUrl = new URL(window.location.href);
  stableUrl.search = '';
  stableUrl.hash = `fix/${encodeURIComponent(recipe.id)}`;
  copyLink.addEventListener('click', () => copyText(stableUrl.href, copyStatus));
  meta.append(copyLink);
  const scope = node('section', 'detail-scope');
  scope.append(node('h3', null, 'When this applies'), node('p', null, recipe.applicability));
  root.append(heading, title, summary, meta, copyStatus, scope);
  if (textList(recipe.symptoms).length) root.append(detailSection('Recognize the problem', recipe.symptoms, 'ul'));
  if (recipe.explanation) root.append(detailSection('Why it happens', recipe.explanation));
  if (textList(recipe.steps).length) root.append(detailSection('Work through the fix', recipe.steps, 'ol'));

  if (recipe.patch && typeof recipe.patch.code === 'string') {
    const section = node('section', 'detail-block');
    section.append(node('h3', null, 'A starting point to adapt'));
    const block = node('div', 'code-block');
    const toolbar = node('div', 'code-toolbar');
    toolbar.append(node('span', 'code-filename', recipe.patch.filename || `${recipe.id}.txt`));
    const controls = node('div', 'code-controls');
    const copy = node('button', null, 'Copy');
    const download = node('button', null, 'Download ↓');
    copy.type = download.type = 'button';
    copy.setAttribute('aria-label', `Copy code for ${recipe.title}`);
    download.setAttribute('aria-label', `Download code for ${recipe.title}`);
    const codeStatus = node('p', 'status-text');
    codeStatus.setAttribute('role', 'status');
    copy.addEventListener('click', async () => {
      if (await copyText(recipe.patch.code, codeStatus)) {
        copy.textContent = 'Copied';
        setTimeout(() => { copy.textContent = 'Copy'; }, 1800);
      }
    });
    download.addEventListener('click', () => {
      downloadText(recipe.patch.code, recipe.patch.filename || `${recipe.id}.txt`);
      codeStatus.textContent = 'Download prepared. Adapt the example and run the validation steps before applying it.';
    });
    controls.append(copy, download);
    toolbar.append(controls);
    const pre = node('pre');
    pre.tabIndex = 0;
    pre.setAttribute('aria-label', `Example ${recipe.patch.language || 'code'}`);
    pre.append(node('code', null, recipe.patch.code));
    block.append(toolbar, pre);
    section.append(block, codeStatus);
    root.append(section);
  }

  const checks = node('div', 'detail-two-column');
  if (textList(recipe.verification).length) checks.append(detailSection('Verify the result', recipe.verification, 'ol'));
  if (recipe.rollback) checks.append(detailSection('Roll back if needed', recipe.rollback));
  root.append(checks);
  if (textList(recipe.caveats).length) root.append(detailSection('Keep in mind', recipe.caveats, 'ul'));

  const evidence = node('section', 'detail-block');
  evidence.append(node('h3', null, 'What the evidence establishes'), node('p', null, statusInfo(recipe).detail));
  const evidenceList = node('div', 'evidence-list');
  for (const item of Array.isArray(recipe.evidence) ? recipe.evidence : []) {
    const row = node('div', 'evidence-item');
    row.append(node('strong', null, item.label || 'Evidence'), node('p', null, item.detail || ''));
    if (item.url) row.append(evidenceLink(item.url, 'Inspect evidence ↗'));
    evidenceList.append(row);
  }
  evidence.append(evidenceList);
  root.append(evidence);

  const sources = node('section', 'detail-block');
  sources.append(node('h3', null, 'Sources'));
  const sourceList = node('ul', 'source-list');
  for (const source of Array.isArray(recipe.sources) ? recipe.sources : []) {
    const item = node('li');
    item.append(evidenceLink(source.url, source.label || source.url));
    sourceList.append(item);
  }
  sources.append(sourceList);
  root.append(sources);

  const related = textList(recipe.related).map(relatedId => byId.get(relatedId)).filter(Boolean);
  if (related.length) {
    const section = node('section', 'detail-block');
    section.append(node('h3', null, 'Related starting points'));
    const list = node('div', 'related-list');
    for (const item of related) {
      const button = node('button', null, item.title);
      button.type = 'button';
      button.addEventListener('click', () => { window.location.hash = `fix/${encodeURIComponent(item.id)}`; });
      list.append(button);
    }
    section.append(list);
    root.append(section);
  }

  const bottom = node('div', 'detail-bottom');
  bottom.append(node('p', null, 'Tested this in your environment? Share the result and what changed.'));
  const contribute = node('button', 'button button-primary', 'Improve this recipe ↗');
  contribute.type = 'button';
  contribute.addEventListener('click', () => openContribution('retest', recipe.id));
  bottom.append(contribute);
  root.append(bottom);
  openDialog(recipeDialog);
  title.focus({ preventScroll: true });
}

function readHash() {
  if (window.location.hash.startsWith('#fix/')) {
    let id;
    try { id = decodeURIComponent(window.location.hash.slice(5)); } catch { id = ''; }
    showRecipe(id);
  } else if (recipeDialog.open) {
    recipeDialog.close();
  }
}

function runDiagnosis(event) {
  event?.preventDefault();
  const input = $('#error-input');
  const status = $('#diagnostic-status');
  const value = input.value;
  status.classList.remove('error');
  if (!value.trim()) {
    status.textContent = 'Paste an error message, or try one of the examples.';
    status.classList.add('error');
    input.focus();
    return;
  }
  if (value.length > maxDiagnosticChars) {
    status.textContent = `Use a shorter excerpt, up to ${maxDiagnosticChars.toLocaleString()} characters.`;
    status.classList.add('error');
    input.focus();
    return;
  }
  let matches;
  try {
    matches = diagnostics.diagnose(value);
    if (!Array.isArray(matches)) throw new Error('Unexpected diagnosis result');
  } catch {
    status.textContent = 'The diagnostic could not complete. Your text stayed in this tab. You can still search the fix library.';
    status.classList.add('error');
    return;
  }
  const available = matches.filter(match => byId.has(match.recipeId));
  const root = $('#diagnostic-match-list');
  root.replaceChildren();
  if (!available.length) {
    const empty = node('div', 'match-empty');
    empty.append(node('h3', null, 'No known pattern matched.'), node('p', null, 'The current catalog does not cover this error yet. Search by a related term, or prepare a problem report with a minimal public example.'));
    const report = node('button', 'button button-outline', 'Prepare a problem report ↗');
    report.type = 'button';
    report.addEventListener('click', () => openContribution('problem'));
    empty.append(report);
    root.append(empty);
  } else {
    for (const match of available) {
      const recipe = byId.get(match.recipeId);
      const item = node('article', 'match-item');
      const content = node('div');
      content.append(node('span', 'match-confidence', match.confidence === 'strong' ? 'Strong pattern match' : 'Possible match'), node('h3', null, recipe.title), node('p', null, match.reason));
      const link = recipeLink(recipe, 'Inspect fix');
      link.className = 'button button-outline';
      item.append(content, link);
      root.append(item);
    }
  }
  status.textContent = `${available.length} matching recipe${available.length === 1 ? '' : 's'}. Analysis ran locally; nothing was uploaded.`;
  $('#diagnostic-results-title').textContent = available.length ? 'Start here.' : 'A new problem to solve.';
  $('#diagnostic-results').hidden = false;
  $('#diagnostic-results-title').focus({ preventScroll: true });
  $('#diagnostic-results').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
}

function clearDiagnosis() {
  $('#error-input').value = '';
  $('#diagnostic-match-list').replaceChildren();
  $('#diagnostic-results').hidden = true;
  $('#diagnostic-status').textContent = '';
  $('#error-input').focus();
}

function openContribution(kind = 'fix', recipeId = '') {
  if (recipeDialog.open) recipeDialog.close();
  $('#contribution-kind').value = ['fix', 'problem', 'retest'].includes(kind) ? kind : 'fix';
  $('#contribution-recipe').value = byId.has(recipeId) ? recipeId : '';
  invalidateContributionPreview();
  openDialog(contributionDialog);
  $('#contribution-summary').focus({ preventScroll: true });
}

function invalidateContributionPreview() {
  contributionDraft = null;
  contributionMarkdown = '';
  $('#contribution-preview').hidden = true;
  $('#contribution-preview-text').textContent = '';
  $('#contribution-preview-status').textContent = '';
  $('#contribution-form-status').textContent = '';
}

function scrub(value) {
  const text = String(value || '').trim();
  if (typeof diagnostics.scrubSensitive === 'function') {
    const result = diagnostics.scrubSensitive(text);
    if (typeof result === 'string') return result;
    if (result && typeof result.text === 'string') return result.text;
  }
  return text;
}

function renderContribution(event) {
  event.preventDefault();
  const form = $('#contribution-form');
  if (!form.reportValidity()) return;
  const formStatus = $('#contribution-form-status');
  formStatus.classList.remove('error');
  const rawEvidence = $('#contribution-evidence').value.trim();
  const evidenceUrl = rawEvidence ? safeExternalUrl(rawEvidence) : '';
  if (rawEvidence && !evidenceUrl) {
    formStatus.textContent = 'Use a public HTTP or HTTPS evidence link without embedded credentials.';
    formStatus.classList.add('error');
    $('#contribution-evidence').focus();
    return;
  }
  const raw = {
    title: $('#contribution-summary').value.trim(),
    environment: $('#contribution-environment').value.trim(),
    reproduction: $('#contribution-reproduction').value.trim(),
    proposal: $('#contribution-proposal').value.trim(),
    evidenceUrl
  };
  const cleaned = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, scrub(value)]));
  const redacted = Object.keys(raw).some(key => raw[key] !== cleaned[key]);
  contributionDraft = {
    schemaVersion: 1,
    project: config.projectName || 'Nymrel Fix Commons',
    kind: $('#contribution-kind').value,
    recipeId: $('#contribution-recipe').value || null,
    status: 'proposed',
    submissionStatus: 'unsent',
    createdAt: new Date().toISOString(),
    ...cleaned,
    diagnosticInputIncluded: false,
    publicSharingConfirmed: true
  };
  const typeNames = { fix: 'Proposed fix', problem: 'Problem report', retest: 'Retest result' };
  contributionMarkdown = [
    `# ${contributionDraft.title}`,
    '',
    `Type: ${typeNames[contributionDraft.kind]}`,
    `Related recipe: ${contributionDraft.recipeId || 'New / unrelated'}`,
    'Status: Proposed; requires maintainer review and verification.',
    '',
    '## Environment and versions',
    contributionDraft.environment,
    '',
    '## Reproduction, expected and observed behavior',
    contributionDraft.reproduction,
    '',
    '## Proposed change or retest result',
    contributionDraft.proposal || 'Not provided.',
    '',
    '## Public evidence',
    contributionDraft.evidenceUrl || 'Not provided; verification evidence is still needed.',
    '',
    '## Sharing and verification',
    '- I have removed private data and can share this material publicly.',
    '- This is a proposal for review, not a claim of a universally verified fix.',
    '- The browser diagnostic input was not included in this draft.'
  ].join('\n');
  $('#contribution-preview-text').textContent = contributionMarkdown;
  $('#contribution-preview').hidden = false;
  formStatus.textContent = redacted ? 'Some sensitive-looking text was removed from the draft. Review every field; automatic filtering cannot guarantee that all private information is removed.' : 'Draft prepared locally. Review it below before sharing.';
  const link = $('#open-contribution');
  if (repoUrl) {
    link.href = `${repoUrl}/issues/new?template=prepared-draft.yml`;
    link.removeAttribute('aria-disabled');
  } else {
    link.removeAttribute('href');
    link.setAttribute('aria-disabled', 'true');
    formStatus.textContent += ' The community repository is not configured; download your draft instead.';
  }
  $('#preview-title').focus({ preventScroll: true });
  $('#contribution-preview').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
}

function initialize() {
  $('#error-input').value = '';
  $('#contribution-form').reset();
  if (repoUrl) {
    document.querySelectorAll('.repo-link').forEach(link => {
      link.href = repoUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    });
  }
  const select = $('#contribution-recipe');
  for (const recipe of catalog) {
    const option = node('option', null, recipe.title);
    option.value = recipe.id;
    select.append(option);
  }
  renderFilters();
  renderLibrary();
  $('#recipe-search').addEventListener('input', renderLibrary);
  $('#reset-filters').addEventListener('click', () => {
    activeCategory = 'all';
    $('#recipe-search').value = '';
    renderFilters();
    renderLibrary();
    $('#recipe-search').focus();
  });
  $('#diagnostic-form').addEventListener('submit', runDiagnosis);
  $('#clear-diagnosis').addEventListener('click', clearDiagnosis);
  const examples = {
    workflow: "Invalid workflow file: Unrecognized named-value: 'runner'. Located at position 1 within expression: runner.temp",
    disk: 'Error: ENOSPC: no space left on device. The runner disk is full during checkout.',
    rate: 'HTTP 429 Too Many Requests. You have exceeded a secondary rate limit. Retry-After: 60'
  };
  document.querySelectorAll('[data-example]').forEach(button => {
    button.addEventListener('click', () => {
      $('#error-input').value = examples[button.dataset.example] || '';
      runDiagnosis();
    });
  });
  document.querySelectorAll('[data-contribute]').forEach(button => {
    button.addEventListener('click', () => openContribution(button.dataset.contribute));
  });
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.querySelectorAll('.dialog-close').forEach(button => button.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', syncDialogState);
  });
  recipeDialog.addEventListener('close', () => {
    currentRecipeId = null;
    document.title = baselineTitle;
    if (window.location.hash.startsWith('#fix/')) {
      const url = new URL(window.location.href);
      url.hash = 'library';
      history.replaceState(null, '', url);
    }
    if (lastRecipeTrigger?.isConnected && !document.querySelector('dialog[open]')) lastRecipeTrigger.focus({ preventScroll: true });
  });
  $('#privacy-note-button').addEventListener('click', () => openDialog($('#privacy-dialog')));
  $('#contribution-form').addEventListener('submit', renderContribution);
  $('#contribution-form').addEventListener('input', invalidateContributionPreview);
  $('#contribution-form').addEventListener('change', invalidateContributionPreview);
  $('#copy-contribution').addEventListener('click', () => {
    if (contributionMarkdown) copyText(contributionMarkdown, $('#contribution-preview-status'));
  });
  $('#download-contribution').addEventListener('click', () => {
    if (!contributionDraft) return;
    downloadText(`${JSON.stringify(contributionDraft, null, 2)}\n`, 'fix-commons-contribution.json', 'application/json;charset=utf-8');
    $('#contribution-preview-status').textContent = 'Your unsent contribution draft is ready to download. It has not been submitted.';
  });
  $('#open-contribution').addEventListener('click', event => {
    if (!repoUrl || !contributionDraft) event.preventDefault();
  });
  window.addEventListener('hashchange', readHash);
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      $('#error-input').value = '';
      $('#diagnostic-match-list').replaceChildren();
      $('#diagnostic-results').hidden = true;
      $('#diagnostic-status').textContent = '';
      $('#contribution-form').reset();
      invalidateContributionPreview();
    }
  });
  readHash();
}

initialize();
