'use strict';

/*************************************************************************
 * UI-MODALS: OVERLAYS, SETUP-ASSISTENT, KOCH-MODAL, EINPLANEN, SCANNER
 *************************************************************************/
let scannedReceiptItems = [];
let wakeLockSentinel = null;
let activeAIContext = null; // 'chef' | 'receipt' | null
let activeAIRequestId = 0;
let recipeTimerState = { intervalId: null, totalSec: 0, remainingSec: 0, endTime: 0, running: false, label: '', recipeId: null, recipeName: '', multiplier: 1, isDoublePrep: false };
let loadingOverlayTimer = null;
let loadingOverlaySecondsTimer = null;
let lastLoadingQuoteIdx = -1;
let planModalState = { recipeId: null, weekOffset: 0, dayKeys: ['mon'], slotId: 'dinner', customMultiplier: 1, lockPortion: false };
let remixModalState = { scope: 'week', dayKey: null };
let shopAmountModalState = { key: null, calculatedDisplayAmount: '', isCustom: false, customId: null };
let activeModalRecipe = {
  id: null,
  multiplier: 1,
  isDoublePrep: false,
  portionChanged: false,
  editingNote: false,
  editingMacrosOpen: false,
  checkedIngs: {},
  checkedSteps: {}
};

function escJsAttr(str) {
  return escHtml(
    String(str == null ? '' : str)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r/g, '')
      .replace(/\n/g, ' ')
  );
}

/*************************************************************************
 * 2. KI-LADE-OVERLAY MIT ETHISCHEN SPRÜCHEN & SAUBEREM ABBRECHEN
 *************************************************************************/
function pickNextLoadingQuote() {
  const list = (typeof LOADING_QUOTES !== 'undefined' && Array.isArray(LOADING_QUOTES) && LOADING_QUOTES.length)
    ? LOADING_QUOTES
    : ['Gutes Essen muss niemandem wehtun.'];
  if (list.length === 1) return list[0];
  let idx = Math.floor(Math.random() * list.length);
  if (idx === lastLoadingQuoteIdx) {
    idx = (idx + 1) % list.length;
  }
  lastLoadingQuoteIdx = idx;
  return list[idx];
}

function showAILoadingOverlay(statusText, contextType) {
  hideAILoadingOverlay();
  activeAIContext = contextType || null;
  const startedAt = Date.now();

  const overlay = document.createElement('div');
  overlay.id = 'prepflow-ai-loading-overlay';
  overlay.className = 'fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-5 animate-in';
  overlay.innerHTML = `
    <div class="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 text-center space-y-5">
      <div class="flex justify-center">
        <div class="w-12 h-12 rounded-full border-4 border-brand-200 dark:border-brand-900 border-t-brand-600 dark:border-t-brand-400 animate-spin"></div>
      </div>
      <div class="space-y-1">
        <div class="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">${escHtml(statusText || '👨‍🍳 Rezept wird erstellt...')}</div>
        <div id="ai-loading-elapsed" class="text-[11px] font-bold text-slate-400 dark:text-slate-500">⏱️ 0 Sek.</div>
      </div>
      <div class="min-h-[76px] flex items-center justify-center px-2">
        <p id="ai-loading-quote-text" class="text-xs sm:text-sm italic leading-relaxed text-slate-600 dark:text-slate-300 transition-opacity duration-300">
          „${escHtml(pickNextLoadingQuote())}“
        </p>
      </div>
      <div class="pt-1 flex flex-col items-center gap-2.5">
        <button type="button" onclick="cancelActiveAIRequest()" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition min-h-[38px]">
          ✕ Abbrechen
        </button>
        <div class="text-[10px] font-semibold uppercase tracking-wider text-brand-600 dark:text-brand-400">
          100 % pflanzlich • PrepFlow KI
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  loadingOverlaySecondsTimer = setInterval(() => {
    const tEl = document.getElementById('ai-loading-elapsed');
    if (!tEl) return;
    const secs = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    tEl.textContent = '⏱️ ' + secs + ' Sek.';
  }, 1000);

  loadingOverlayTimer = setInterval(() => {
    const qEl = document.getElementById('ai-loading-quote-text');
    if (!qEl) return;
    qEl.style.opacity = '0';
    setTimeout(() => {
      const el2 = document.getElementById('ai-loading-quote-text');
      if (!el2) return;
      el2.textContent = '„' + pickNextLoadingQuote() + '“';
      el2.style.opacity = '1';
    }, 280);
  }, 3500);
}

function hideAILoadingOverlay() {
  if (loadingOverlayTimer) {
    clearInterval(loadingOverlayTimer);
    loadingOverlayTimer = null;
  }
  if (loadingOverlaySecondsTimer) {
    clearInterval(loadingOverlaySecondsTimer);
    loadingOverlaySecondsTimer = null;
  }
  const existing = document.getElementById('prepflow-ai-loading-overlay');
  if (existing) existing.remove();
}

function cancelActiveAIRequest() {
  activeAIRequestId++;
  const ctx = activeAIContext;
  activeAIContext = null;
  if (typeof abortActiveGeminiRequest === 'function') {
    abortActiveGeminiRequest();
  }
  hideAILoadingOverlay();

  if (ctx === 'chef') {
    setAIChefFeedback('error', '⏹️ KI-Anfrage wurde abgebrochen.');
  } else if (ctx === 'receipt') {
    const statusEl = document.getElementById('receipt-scan-status');
    const resultsEl = document.getElementById('receipt-scan-results');
    if (statusEl) statusEl.classList.add('hidden');
    if (resultsEl) {
      resultsEl.classList.remove('hidden');
      resultsEl.innerHTML = '<div class="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-center text-slate-500">⏹️ Scan abgebrochen. Du kannst jederzeit ein neues Foto wählen.</div>';
    }
  }
  showToast('KI-Anfrage abgebrochen.', 'info');
}

/*************************************************************************
 * 3. WAKE LOCK (KOCH-DISPLAY BLEIBT WACH + VISIBILITYCHANGE) & HAPTIK
 *************************************************************************/
function isRecipeModalCurrentlyOpen() {
  const bd = document.getElementById('modal-backdrop');
  return !!(bd && !bd.classList.contains('hidden') && activeModalRecipe && activeModalRecipe.id);
}

async function requestScreenWakeLock() {
  try {
    if (document.visibilityState !== 'visible') return;
    if ('wakeLock' in navigator && navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    }
  } catch (e) {}
}

function releaseScreenWakeLock() {
  try {
    if (wakeLockSentinel) {
      wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch (e) {}
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && isRecipeModalCurrentlyOpen() && !wakeLockSentinel) {
    requestScreenWakeLock();
  }
});

function triggerHaptic(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (pattern === 'success') navigator.vibrate([120, 60, 120]);
      else navigator.vibrate(pattern || 10);
    }
  } catch (e) {}
}

/*************************************************************************
 * GEFÜHRTER SETUP-ASSISTENT (3 SCHRITTE: STIL, ALLTAG, KÜCHE & EINHEITEN)
 *************************************************************************/
let setupWizardState = {
  step: 1,
  isFirstStart: false,
  resetOnFinish: false,
  name: '',
  presetId: '',
  fitnessMode: false,
  kcalTarget: 2200,
  mensaDeductionEnabled: true,
  activeSlots: ['breakfast', 'lunch', 'dinner'],
  supermarket: 'REWE',
  budgetMode: 'normal',
  diet: 'omnivor',
  allergies: [],
  cuisines: ['Mediterran', 'Bowls', 'Pasta', 'Herzhaft'],
  unitMode: 'metric'
};

function openSetupWizardModal(opts) {
  const o = opts || {};
  setupWizardState = {
    step: 1,
    isFirstStart: !!o.isFirstStart,
    resetOnFinish: !!o.resetOnFinish,
    name: o.name || '',
    presetId: '',
    fitnessMode: o.fitnessMode !== undefined ? !!o.fitnessMode : false,
    kcalTarget: 2200,
    mensaDeductionEnabled: true,
    activeSlots: ['breakfast', 'lunch', 'dinner'],
    supermarket: 'REWE',
    budgetMode: 'normal',
    diet: 'omnivor',
    allergies: [],
    cuisines: ['Mediterran', 'Bowls', 'Pasta', 'Herzhaft'],
    unitMode: 'metric'
  };
  renderSetupWizardModal();
}

function openNewProfileModal() {
  openSetupWizardModal({ isFirstStart: false });
}

function applyPresetToSetupWizard(presetId) {
  const pr = PROFILE_PRESETS.find(x => x.id === presetId);
  if (!pr) return;
  setupWizardState.presetId = presetId;
  setupWizardState.name = pr.label;
  setupWizardState.kcalTarget = pr.kcalTarget;
  setupWizardState.activeSlots = [...pr.activeSlots];
  setupWizardState.mensaDeductionEnabled = pr.mensaDeductionEnabled !== false;
  setupWizardState.diet = pr.diet || 'omnivor';
  setupWizardState.budgetMode = pr.budgetMode || 'normal';
  setupWizardState.cuisines = Array.isArray(pr.cuisines) ? [...pr.cuisines] : ['Mediterran', 'Bowls', 'Pasta'];
  if (pr.id === 'preset_sport') {
    setupWizardState.fitnessMode = true;
  }
  renderSetupWizardModal();
}

function setWizardField(field, value) {
  setupWizardState[field] = value;
  renderSetupWizardModal();
}

function previewWizardKcal(val) {
  setupWizardState.kcalTarget = parseInt(val, 10) || 2200;
  const el = document.getElementById('wiz-kcal-label');
  if (el) el.textContent = setupWizardState.kcalTarget + ' kcal';
}

function toggleWizardSlot(slotId) {
  const idx = setupWizardState.activeSlots.indexOf(slotId);
  if (idx >= 0) {
    if (setupWizardState.activeSlots.length <= 1) {
      showToast('Mindestens 1 Mahlzeiten-Slot muss aktiv bleiben.', 'info');
      return;
    }
    setupWizardState.activeSlots.splice(idx, 1);
  } else {
    setupWizardState.activeSlots.push(slotId);
  }
  renderSetupWizardModal();
}

function toggleWizardArray(field, item) {
  if (!Array.isArray(setupWizardState[field])) setupWizardState[field] = [];
  const idx = setupWizardState[field].indexOf(item);
  if (idx >= 0) setupWizardState[field].splice(idx, 1);
  else setupWizardState[field].push(item);
  renderSetupWizardModal();
}

function setupWizardNext() {
  if (setupWizardState.step === 1) {
    const nameEl = document.getElementById('wiz-name-input');
    if (nameEl) setupWizardState.name = nameEl.value.trim();
  }
  if (setupWizardState.step < 3) {
    setupWizardState.step++;
    renderSetupWizardModal();
  } else {
    finishSetupWizard();
  }
}

function setupWizardBack() {
  if (setupWizardState.step > 1) {
    setupWizardState.step--;
    renderSetupWizardModal();
  }
}

function finishSetupWizard() {
  const nameInput = document.getElementById('wiz-name-input');
  if (nameInput && nameInput.value.trim()) {
    setupWizardState.name = nameInput.value.trim();
  }
  const finalName = String(setupWizardState.name || '').trim()
    || (setupWizardState.fitnessMode ? ('Mein Plan – ' + setupWizardState.kcalTarget + ' kcal') : 'Mein Wochenplan');

  if (setupWizardState.resetOnFinish) {
    resetAppForGuidedSetup();
  }

  const created = createProfileFromWizardData({
    ...setupWizardState,
    name: finalName
  });
  closeModal();
  renderApp();
  showToast('🎉 "' + created.name + '" ist startklar!', 'success');
}

function renderSetupWizardModal() {
  const st = setupWizardState;
  const step = st.step || 1;
  const stepTitles = {
    1: 'Schritt 1 von 3 · Start & Planungsstil',
    2: 'Schritt 2 von 3 · Alltag & Mahlzeiten',
    3: 'Schritt 3 von 3 · Küche, Allergien & Einheiten'
  };

  let bodyHtml = '';
  if (step === 1) {
    bodyHtml = `
      <div class="space-y-4">
        <div class="space-y-1.5">
          <label class="text-xs font-bold text-slate-500">Wie soll dein Profil heißen?</label>
          <input id="wiz-name-input" type="text" value="${escHtml(st.name)}" oninput="setupWizardState.name=this.value" placeholder="z. B. Alex, WG-Plan, Alltag..."
            class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
        </div>

        <div class="space-y-1.5">
          <div class="text-[11px] font-bold text-slate-500">Schnell-Vorlage übernehmen (optional):</div>
          <div class="grid grid-cols-3 gap-1.5">
            ${PROFILE_PRESETS.map(pr => `
              <button type="button" onclick="applyPresetToSetupWizard('${escJsAttr(pr.id)}')" class="p-2.5 rounded-xl border text-left transition ${
                st.presetId === pr.id
                  ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/50'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-brand-400'
              }">
                <div class="text-base leading-none">${pr.icon}</div>
                <div class="text-[11px] font-extrabold mt-1 leading-tight">${escHtml(pr.label)}</div>
                <div class="text-[10px] text-slate-500 dark:text-slate-400">${pr.kcalTarget} kcal</div>
              </button>
            `).join('')}
          </div>
        </div>

        <div class="space-y-2">
          <div class="text-xs font-extrabold text-slate-700 dark:text-slate-200">Fitness-/Kalorien-Rechner nutzen?</div>
          <div class="grid grid-cols-1 gap-2">
            <button type="button" onclick="setWizardField('fitnessMode', false)" class="p-3.5 rounded-2xl border text-left transition flex items-start gap-3 ${
              !st.fitnessMode
                ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-950/40 ring-1 ring-brand-500'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60'
            }">
              <span class="text-xl leading-none mt-0.5">🍽️</span>
              <div class="min-w-0">
                <div class="text-xs sm:text-sm font-extrabold">Nein, einfach frei planen ohne Kalorien-Rechnerei</div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Jedes Gericht startet bei 1× Portion – direkt per − / + anpassbar (z. B. für 2–4 Personen).</div>
              </div>
            </button>
            <button type="button" onclick="setWizardField('fitnessMode', true)" class="p-3.5 rounded-2xl border text-left transition flex items-start gap-3 ${
              st.fitnessMode
                ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-950/40 ring-1 ring-brand-500'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60'
            }">
              <span class="text-xl leading-none mt-0.5">💪</span>
              <div class="min-w-0">
                <div class="text-xs sm:text-sm font-extrabold">Ja, Portionen an Kalorienziel anpassen</div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Skaliert Mengen automatisch auf dein Tages-Kalorien- &amp; Protein-Ziel.</div>
              </div>
            </button>
          </div>
        </div>
      </div>
    `;
  } else if (step === 2) {
    bodyHtml = `
      <div class="space-y-4">
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <label class="text-xs font-bold text-slate-500">Welche Mahlzeiten planst du selbst?</label>
            <span class="text-[11px] font-bold text-brand-600">${st.activeSlots.length} aktiv</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${MEAL_SLOT_DEFS.map(slot => {
              const on = st.activeSlots.includes(slot.id);
              return `
                <button type="button" onclick="toggleWizardSlot('${escJsAttr(slot.id)}')" class="px-3 py-2 rounded-xl text-xs font-bold border transition min-h-[38px] ${
                  on
                    ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                }">${slot.icon} ${slot.label}</button>
              `;
            }).join('')}
          </div>
        </div>

        ${st.fitnessMode ? `
          <div class="space-y-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <div>
              <label class="text-xs font-bold text-slate-500">Tages-Kalorienziel: <strong id="wiz-kcal-label" class="text-brand-600">${st.kcalTarget} kcal</strong></label>
              <input type="range" min="1200" max="4500" step="50" value="${st.kcalTarget}" oninput="previewWizardKcal(this.value)" class="w-full accent-brand-600 mt-1" />
            </div>
            <label class="flex items-center justify-between gap-2 text-xs cursor-pointer select-none">
              <span class="font-bold text-slate-700 dark:text-slate-200">🍽️ Auswärts-Puffer (z. B. Kantine/Mensa, −${MENSA_DEDUCTION_KCAL} kcal)</span>
              <input type="checkbox" ${st.mensaDeductionEnabled ? 'checked' : ''} onchange="setWizardField('mensaDeductionEnabled', this.checked)" class="w-4 h-4 accent-brand-600 shrink-0" />
            </label>
          </div>
        ` : ''}

        <div class="space-y-1.5">
          <label class="text-xs font-bold text-slate-500">Budget-Planungsmodus</label>
          <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button type="button" onclick="setWizardField('budgetMode', 'normal')" class="py-2 rounded-lg text-[11px] font-extrabold transition ${
              st.budgetMode === 'normal' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">⚖️ Normal</button>
            <button type="button" onclick="setWizardField('budgetMode', 'student')" class="py-2 rounded-lg text-[11px] font-extrabold transition ${
              st.budgetMode === 'student' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">🎓 Student</button>
            <button type="button" onclick="setWizardField('budgetMode', 'schwaben')" class="py-2 rounded-lg text-[11px] font-extrabold transition ${
              st.budgetMode === 'schwaben' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">💰 Schwaben</button>
          </div>
        </div>

        <div>
          <label class="text-xs font-bold text-slate-500">Supermarkt</label>
          <select onchange="setWizardField('supermarket', this.value)" class="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-bold">
            ${SUPERMARKETS.map(s => `<option value="${s}" ${st.supermarket === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="space-y-4">
        <div>
          <label class="text-xs font-bold text-slate-500">Essgewohnheit</label>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mt-1">
            ${DIETS.map(d => `
              <button type="button" onclick="setWizardField('diet', '${d.id}')" class="py-2 rounded-xl text-xs font-bold border ${
                st.diet === d.id ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
              }">${d.label}</button>
            `).join('')}
          </div>
        </div>

        <div>
          <label class="text-xs font-bold text-slate-500">Allergien (strikt ausgeschlossen)</label>
          <div class="flex flex-wrap gap-1.5 mt-1">
            ${ALLERGENS.map(a => {
              const on = st.allergies.includes(a);
              return `<button type="button" onclick="toggleWizardArray('allergies', '${escJsAttr(a)}')" class="px-3 py-1.5 rounded-xl text-xs font-bold border ${
                on ? 'bg-red-600 text-white border-red-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
              }">${escHtml(a)}</button>`;
            }).join('')}
          </div>
        </div>

        <div>
          <label class="text-xs font-bold text-slate-500">Lieblingsküchen</label>
          <div class="flex flex-wrap gap-1.5 mt-1">
            ${CUISINES.map(c => {
              const on = st.cuisines.includes(c);
              return `<button type="button" onclick="toggleWizardArray('cuisines', '${escJsAttr(c)}')" class="px-3 py-1.5 rounded-xl text-xs font-bold border ${
                on ? 'bg-brand-600 text-white border-brand-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
              }">${escHtml(c)}</button>`;
            }).join('')}
          </div>
        </div>

        <div class="space-y-1.5">
          <label class="text-xs font-bold text-slate-500">Einheiten beim Kochen (Einkauf bleibt immer in g/ml)</label>
          <div class="grid grid-cols-2 gap-1.5">
            <button type="button" onclick="setWizardField('unitMode', 'metric')" class="py-2.5 px-2.5 rounded-xl text-xs font-extrabold border transition ${
              st.unitMode === 'metric' ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
            }">⚖️ Gramm &amp; ml</button>
            <button type="button" onclick="setWizardField('unitMode', 'household')" class="py-2.5 px-2.5 rounded-xl text-xs font-extrabold border transition ${
              st.unitMode === 'household' ? 'bg-brand-600 text-white border-brand-600 shadow-sm' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
            }">🥄 Löffelmaße (TL/EL)</button>
          </div>
        </div>
      </div>
    `;
  }

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div>
          <div class="text-[11px] font-extrabold text-brand-600 dark:text-brand-400">${stepTitles[step]}</div>
          <h2 class="text-base font-extrabold mt-0.5">${st.isFirstStart ? '🚀 Dein PrepFlow-Start' : '👤 Neues Profil einrichten'}</h2>
        </div>
        <button type="button" onclick="closeModal()" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
      </div>

      <div class="grid grid-cols-3 gap-1.5">
        <div class="h-1.5 rounded-full ${step >= 1 ? 'bg-brand-600' : 'bg-slate-200 dark:bg-slate-800'}"></div>
        <div class="h-1.5 rounded-full ${step >= 2 ? 'bg-brand-600' : 'bg-slate-200 dark:bg-slate-800'}"></div>
        <div class="h-1.5 rounded-full ${step >= 3 ? 'bg-brand-600' : 'bg-slate-200 dark:bg-slate-800'}"></div>
      </div>

      ${bodyHtml}

      <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
        ${step > 1 ? `
          <button type="button" onclick="setupWizardBack()" class="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold min-h-[42px]">← Zurück</button>
        ` : `
          <button type="button" onclick="closeModal()" class="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold min-h-[42px]">Abbrechen</button>
        `}
        <button type="button" onclick="setupWizardNext()" class="flex-1 py-2.5 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-extrabold shadow-sm min-h-[42px]">
          ${step < 3 ? 'Weiter →' : '✅ Profil erstellen &amp; loslegen'}
        </button>
      </div>
    </div>
  `);
}

function getDefaultSlotIdForRecipe(recipe, profile) {
  const activeSlots = getActiveSlotDefs(profile);
  if (!activeSlots.length) return 'dinner';
  const cat = (recipe && recipe.category) || 'main';
  if (cat === 'breakfast') {
    const b = activeSlots.find(s => s.id === 'breakfast');
    if (b) return b.id;
  } else if (cat === 'snack') {
    const sn = activeSlots.find(s => s.id === 'snack2') || activeSlots.find(s => s.id === 'snack1');
    if (sn) return sn.id;
  } else {
    const mn = activeSlots.find(s => s.id === 'dinner') || activeSlots.find(s => s.id === 'lunch');
    if (mn) return mn.id;
  }
  return activeSlots[0].id;
}

function openPlanRecipeModal(recipeId, customMultiplier, lockPortion) {
  const profile = getActiveProfile();
  if (!profile) {
    showToast('Bitte leg zuerst ein Profil an, um Rezepte einzuplanen.', 'info');
    openNewProfileModal();
    return;
  }
  if (recipePickerContext) {
    recipePickerContext = null;
    restoreRecipeFilterAfterPicker();
  }
  const r = getRecipeById(recipeId);
  if (!r) return;
  const hasCustom = isFinite(Number(customMultiplier)) && Number(customMultiplier) > 0;
  const startDay = appState.selectedDay || getTodayDayKey();
  planModalState = {
    recipeId: recipeId,
    weekOffset: getActiveWeekOffset(),
    dayKeys: [startDay],
    slotId: getDefaultSlotIdForRecipe(r, profile),
    customMultiplier: hasCustom ? normalizeCustomMultiplier(customMultiplier) : 1,
    lockPortion: lockPortion !== undefined ? !!lockPortion : hasCustom
  };
  renderPlanRecipeModalContent();
}

function setPlanModalWeekOffset(offset) {
  planModalState.weekOffset = offset === 1 ? 1 : 0;
  renderPlanRecipeModalContent();
}

function togglePlanModalDay(dayKey) {
  if (!Array.isArray(planModalState.dayKeys)) planModalState.dayKeys = [];
  const idx = planModalState.dayKeys.indexOf(dayKey);
  if (idx >= 0) {
    if (planModalState.dayKeys.length <= 1) {
      showToast('Mindestens 1 Wochentag muss gewählt bleiben.', 'info');
      return;
    }
    planModalState.dayKeys.splice(idx, 1);
  } else {
    planModalState.dayKeys.push(dayKey);
  }
  const order = DAYS.map(d => d.key);
  planModalState.dayKeys.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  renderPlanRecipeModalContent();
}

function applyPlanModalDayPreset(preset) {
  if (preset === 'all') {
    planModalState.dayKeys = DAYS.map(d => d.key);
  } else if (preset === 'weekdays') {
    planModalState.dayKeys = ['mon', 'tue', 'wed', 'thu', 'fri'];
  } else if (preset === 'weekend') {
    planModalState.dayKeys = ['sat', 'sun'];
  } else {
    planModalState.dayKeys = [appState.selectedDay || getTodayDayKey()];
  }
  renderPlanRecipeModalContent();
}

function selectPlanModalSlot(slotId) {
  planModalState.slotId = slotId;
  renderPlanRecipeModalContent();
}

function setPlanModalPortionMode(locked) {
  planModalState.lockPortion = !!locked;
  if (planModalState.lockPortion && (!planModalState.customMultiplier || planModalState.customMultiplier <= 0)) {
    planModalState.customMultiplier = 1;
  }
  renderPlanRecipeModalContent();
}

function adjustPlanModalMultiplier(delta) {
  const cur = Number(planModalState.customMultiplier) || 1;
  const next = Math.round((cur + delta) * 4) / 4;
  planModalState.customMultiplier = Math.max(0.5, Math.min(12, next));
  planModalState.lockPortion = true;
  renderPlanRecipeModalContent();
}

function formatSelectedDaysSummary(dayKeys) {
  const keys = Array.isArray(dayKeys) ? dayKeys : [];
  if (keys.length === 7) return 'Ganze Woche (7 Tage)';
  if (keys.length === 5 && ['mon', 'tue', 'wed', 'thu', 'fri'].every(k => keys.includes(k))) return 'Mo–Fr (5 Tage)';
  if (keys.length === 2 && keys.includes('sat') && keys.includes('sun')) return 'Sa–So (2 Tage)';
  if (keys.length === 1) {
    const d = DAYS.find(x => x.key === keys[0]);
    return d ? d.label : '1 Tag';
  }
  const shorts = DAYS.filter(d => keys.includes(d.key)).map(d => d.short);
  return keys.length + ' Tage (' + shorts.join(', ') + ')';
}

function renderPlanRecipeModalContent() {
  const r = getRecipeById(planModalState.recipeId);
  const profile = getActiveProfile();
  if (!r || !profile) return;

  const activeSlots = getActiveSlotDefs(profile);
  if (!activeSlots.some(s => s.id === planModalState.slotId) && activeSlots.length) {
    planModalState.slotId = activeSlots[0].id;
  }
  const selectedDays = Array.isArray(planModalState.dayKeys) && planModalState.dayKeys.length
    ? planModalState.dayKeys
    : [appState.selectedDay || getTodayDayKey()];
  const selectedSlot = activeSlots.find(s => s.id === planModalState.slotId) || activeSlots[0];
  const allergenConflicts = getRecipeAllergenConflicts(r, profile);
  const chosenMult = normalizeCustomMultiplier(planModalState.customMultiplier || 1);
  const multLabel = String(chosenMult).replace('.', ',') + '×';
  const daysSummary = formatSelectedDaysSummary(selectedDays);
  const isAllDays = selectedDays.length === 7;
  const isWeekdays = selectedDays.length === 5 && ['mon', 'tue', 'wed', 'thu', 'fri'].every(k => selectedDays.includes(k));
  const isWeekend = selectedDays.length === 2 && selectedDays.includes('sat') && selectedDays.includes('sun');

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-[11px] font-bold text-brand-600 dark:text-brand-400">📅 In den Wochenplan eintragen</div>
          <h2 class="text-base font-extrabold leading-snug mt-0.5 break-words">${escHtml(r.name)}</h2>
        </div>
        <button type="button" onclick="closeModal()" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
      </div>

      ${allergenConflicts.length ? `
        <div class="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-200 text-xs font-bold leading-relaxed">
          ⚠️ Allergie-Hinweis: Dieses Rezept enthält ausgeschlossene Allergene (<strong>${escHtml(allergenConflicts.join(', '))}</strong>).
        </div>
      ` : ''}

      <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
        <button type="button" onclick="setPlanModalWeekOffset(0)" class="py-2 px-2 rounded-lg text-xs font-extrabold transition ${
          (planModalState.weekOffset || 0) === 0
            ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-400 shadow-sm'
            : 'text-slate-500 dark:text-slate-400'
        }">📅 Diese Woche</button>
        <button type="button" onclick="setPlanModalWeekOffset(1)" class="py-2 px-2 rounded-lg text-xs font-extrabold transition ${
          planModalState.weekOffset === 1
            ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-400 shadow-sm'
            : 'text-slate-500 dark:text-slate-400'
        }">➡️ Nächste Woche</button>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs font-bold text-slate-500">1. Tage wählen (mehrere möglich):</div>
          <span class="text-[11px] font-extrabold text-brand-600 dark:text-brand-400">${selectedDays.length} gewählt</span>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button type="button" onclick="applyPlanModalDayPreset('single')" class="px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
            selectedDays.length === 1 ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
          }">1 Tag</button>
          <button type="button" onclick="applyPlanModalDayPreset('weekdays')" class="px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
            isWeekdays ? 'bg-brand-600 text-white border-brand-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
          }">Mo–Fr</button>
          <button type="button" onclick="applyPlanModalDayPreset('weekend')" class="px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
            isWeekend ? 'bg-brand-600 text-white border-brand-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
          }">Sa–So</button>
          <button type="button" onclick="applyPlanModalDayPreset('all')" class="px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
            isAllDays ? 'bg-brand-600 text-white border-brand-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
          }">🗓️ Ganze Woche</button>
        </div>
        <div class="grid grid-cols-7 gap-1">
          ${DAYS.map(d => {
            const on = selectedDays.includes(d.key);
            return `
              <button type="button" onclick="togglePlanModalDay('${d.key}')" class="py-2 rounded-xl text-xs font-extrabold border transition ${
                on
                  ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }">${d.short}</button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="space-y-1.5">
        <div class="text-xs font-bold text-slate-500">2. Mahlzeiten-Slot wählen:</div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          ${activeSlots.map(slot => {
            const on = selectedSlot && slot.id === selectedSlot.id;
            return `
              <button type="button" onclick="selectPlanModalSlot('${escJsAttr(slot.id)}')" class="p-2.5 rounded-xl border text-left transition flex items-center gap-2 ${
                on
                  ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }">
                <span class="text-base leading-none">${slot.icon}</span>
                <span class="text-xs font-extrabold truncate">${escHtml(slot.label)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="space-y-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
        <div class="text-xs font-bold text-slate-500">3. Portionsgröße:</div>
        ${isFitnessModeEnabled(profile) ? `
          <div class="grid grid-cols-2 gap-1.5">
            <button type="button" onclick="setPlanModalPortionMode(false)" class="py-2 px-2.5 rounded-xl text-xs font-extrabold border transition ${
              !planModalState.lockPortion
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent shadow-sm'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }">⚖️ Automatisch</button>
            <button type="button" onclick="setPlanModalPortionMode(true)" class="py-2 px-2.5 rounded-xl text-xs font-extrabold border transition ${
              planModalState.lockPortion
                ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }">🔒 Fest (${escHtml(multLabel)})</button>
          </div>
          ${planModalState.lockPortion ? `
            <div class="flex items-center justify-between gap-2 pt-1">
              <span class="text-[11px] text-slate-500 dark:text-slate-400">Feste Menge pro Tag (Restkalorien passen sich an):</span>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" onclick="adjustPlanModalMultiplier(-0.25)" class="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-extrabold text-sm">−</button>
                <span class="text-xs font-extrabold min-w-[38px] text-center">${escHtml(multLabel)}</span>
                <button type="button" onclick="adjustPlanModalMultiplier(0.25)" class="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-extrabold text-sm">+</button>
              </div>
            </div>
          ` : `
            <div class="text-[11px] text-slate-500 dark:text-slate-400">Portion wird automatisch an dein Tages-Kalorienziel angepasst.</div>
          `}
        ` : `
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] text-slate-500 dark:text-slate-400">Anzahl Portionen pro Tag (Freier Modus):</span>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="adjustPlanModalMultiplier(-0.5)" class="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-extrabold text-sm">−</button>
              <span class="text-xs font-extrabold min-w-[38px] text-center">${escHtml(multLabel)}</span>
              <button type="button" onclick="adjustPlanModalMultiplier(0.5)" class="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-extrabold text-sm">+</button>
            </div>
          </div>
        `}
      </div>

      <button type="button" onclick="confirmPlanRecipeToDays()" class="w-full py-3 px-4 rounded-xl ${allergenConflicts.length ? 'bg-red-600 hover:bg-red-700' : 'bg-brand-600 hover:bg-brand-700'} text-white text-sm font-extrabold shadow-sm transition">
        ${allergenConflicts.length ? '⚠️ Trotzdem einplanen: ' : '✅ Einplanen: '}${escHtml(daysSummary)} · ${escHtml(selectedSlot ? selectedSlot.label : 'Slot')}${planModalState.lockPortion ? (' (' + escHtml(multLabel) + ' 🔒)') : ''}
      </button>
    </div>
  `);
}

function confirmPlanRecipeToDays() {
  const profile = getActiveProfile();
  if (!profile) return;
  const dayKeys = Array.isArray(planModalState.dayKeys) && planModalState.dayKeys.length
    ? planModalState.dayKeys
    : [appState.selectedDay || getTodayDayKey()];
  const slotId = planModalState.slotId || getDefaultSlotIdForRecipe(getRecipeById(planModalState.recipeId), profile);

  const targetOff = planModalState.weekOffset === 1 ? 1 : 0;
  const prevPlan = JSON.parse(JSON.stringify(getProfileWeekPlan(profile, targetOff)));
  const prevModes = JSON.parse(JSON.stringify(getProfileDayModes(profile, targetOff) || {}));
  const fitnessOn = isFitnessModeEnabled(profile);
  const opts = fitnessOn
    ? (planModalState.lockPortion ? { multiplier: planModalState.customMultiplier || 1, isLocked: true } : { isLocked: false })
    : { multiplier: planModalState.customMultiplier || 1, isLocked: false };

  const res = assignRecipeToMultipleDays(profile, dayKeys, slotId, planModalState.recipeId, undefined, opts, targetOff);
  if (!res.ok) {
    showToast(res.reason || 'Fehler beim Einplanen.', 'error');
    return;
  }
  saveState();
  closeModal();
  renderApp(true);
  const multSuffix = res.isLocked ? (' (' + String(res.multiplier).replace('.', ',') + '× 🔒)') : '';
  const weekTag = targetOff === 1 ? 'Nächste Woche · ' : '';
  const scopeText = res.count === 7
    ? 'Ganze Woche'
    : (res.count === 1 ? ('Am ' + res.dayLabels[0]) : (res.count + ' Tage'));
  showUndoBar(weekTag + scopeText + ' (' + res.slotLabel + ')' + multSuffix + ' eingeplant', prevPlan, profile.id, null, prevModes, null, targetOff);
}

function openRemixModal(scope, dayKey) {
  remixModalState = {
    scope: scope === 'day' ? 'day' : 'week',
    dayKey: dayKey || (appState.selectedDay || getTodayDayKey())
  };
  renderRemixModal();
}

function setPlannerPantryMode(mode) {
  appState.plannerPantryMode = ['any', 'prefer', 'strict'].includes(mode) ? mode : 'any';
  saveState();
  renderRemixModal();
}

function openPantryFromRemixModal() {
  closeModal();
  appState.activeTab = 'profile';
  appState.profileSubTab = 'pantry';
  saveState();
  renderApp();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function confirmRemixFromModal() {
  const pMode = ['any', 'prefer', 'strict'].includes(appState.plannerPantryMode) ? appState.plannerPantryMode : 'any';
  const scope = remixModalState.scope;
  const dayKey = remixModalState.dayKey || appState.selectedDay || getTodayDayKey();
  closeModal();
  if (scope === 'day') {
    executeRemixDay(dayKey, pMode);
  } else {
    executeRemixWeek(pMode);
  }
}

function renderRemixModal() {
  const profile = getActiveProfile();
  if (!profile) return;
  const scope = remixModalState.scope === 'day' ? 'day' : 'week';
  const dayKey = remixModalState.dayKey || appState.selectedDay || getTodayDayKey();
  const dayObj = DAYS.find(d => d.key === dayKey) || DAYS[0];
  const pMode = ['any', 'prefer', 'strict'].includes(appState.plannerPantryMode) ? appState.plannerPantryMode : 'any';
  const readyStats = getPantryReadyRecipeStats(profile);

  // Ermittle benötigte offene (nicht fixierte) Slots für die Warn-Logik
  let neededSlots = 0;
  const activeSlotCount = getActiveSlotDefs(profile).length;
  const activeDayModes = getProfileDayModes(profile);
  const activeWeekPlan = getProfileWeekPlan(profile);
  const countOpenForDay = (dk) => {
    const dMode = (activeDayModes && activeDayModes[dk]) || 'normal';
    if (dMode === 'out') return 0;
    const meals = (activeWeekPlan && Array.isArray(activeWeekPlan[dk])) ? activeWeekPlan[dk] : [];
    const lockedCount = meals.filter(m => m && m.isLocked).length;
    return Math.max(0, activeSlotCount - lockedCount);
  };
  if (scope === 'day') {
    neededSlots = countOpenForDay(dayKey);
  } else {
    neededSlots = DAYS.reduce((sum, d) => sum + countOpenForDay(d.key), 0);
  }

  const descMap = {
    any: 'Volle Abwechslung aus allen passenden Rezepten – ohne Vorrats-Filter.',
    prefer: 'Bevorzugt Rezepte, für die du schon viele Zutaten im Vorrat hast.',
    strict: 'Wählt bevorzugt Rezepte, die komplett aus deinem Vorrat kochbar sind.'
  };
  const showStrictWarning = pMode === 'strict' && (readyStats.total === 0 || readyStats.total < Math.min(neededSlots, activeSlotCount));

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <h2 class="text-base font-extrabold">${scope === 'day' ? ('🎲 ' + escHtml(dayObj.label) + ' neu würfeln') : '🎲 Woche neu mixen'}</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Fixierte (🔒) bleiben erhalten.</p>
        </div>
        <button type="button" onclick="closeModal()" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
      </div>

      <div class="space-y-2">
        <div class="text-xs font-bold text-slate-500 dark:text-slate-400">Vorrats-Fokus beim Würfeln:</div>
        <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          <button type="button" onclick="setPlannerPantryMode('any')" class="py-2 px-1.5 rounded-lg text-[11px] font-extrabold transition min-h-[38px] ${
            pMode === 'any'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }">✨ Egal</button>
          <button type="button" onclick="setPlannerPantryMode('prefer')" class="py-2 px-1.5 rounded-lg text-[11px] font-extrabold transition min-h-[38px] ${
            pMode === 'prefer'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }">🥫 Viel Vorrat</button>
          <button type="button" onclick="setPlannerPantryMode('strict')" class="py-2 px-1.5 rounded-lg text-[11px] font-extrabold transition min-h-[38px] ${
            pMode === 'strict'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }">🔒 Nur Vorrat</button>
        </div>
        <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">${escHtml(descMap[pMode])}</p>
      </div>

      ${(pMode === 'strict' || pMode === 'prefer') ? `
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-xs">
          <span class="font-bold text-slate-700 dark:text-slate-200">🥫 Komplett im Vorrat kochbar:</span>
          <span class="font-extrabold px-2 py-0.5 rounded-lg ${
            readyStats.total >= Math.max(1, Math.min(neededSlots, activeSlotCount))
              ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300'
              : 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300'
          }">${readyStats.total} ${readyStats.total === 1 ? 'Rezept' : 'Rezepte'}</span>
        </div>
      ` : ''}

      ${showStrictWarning ? `
        <div class="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2 text-xs">
          <div class="text-amber-900 dark:text-amber-200 font-bold leading-snug">
            ⚠️ Aktuell nur ${readyStats.total} ${readyStats.total === 1 ? 'Rezept' : 'Rezepte'} komplett im Vorrat – fehlende Slots werden automatisch mit möglichst wenig Nachkaufen ergänzt.
          </div>
          <button type="button" onclick="openPantryFromRemixModal()" class="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold">
            🥫 Vorrat prüfen →
          </button>
        </div>
      ` : ''}

      <button type="button" onclick="confirmRemixFromModal()" class="w-full py-3 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-extrabold shadow-sm min-h-[46px] transition">
        🎲 Jetzt würfeln
      </button>
    </div>
  `);
}

function openMealOutChoiceModal(dayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const activePlan = getProfileWeekPlan(profile);
  const meals = (activePlan && activePlan[dayKey]) || [];
  const meal = meals[mealIdx];
  if (!meal || meal.isOut) return;
  const rec = getRecipeById(meal.recipeId);
  if (!rec) return;

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-[11px] font-bold text-brand-600 dark:text-brand-400">🍽️ Auswärts / Mensa (${escHtml(meal.slotLabel)})</div>
          <h2 class="text-base font-extrabold leading-snug mt-0.5 break-words">Was soll mit „${escHtml(rec.name)}“ passieren?</h2>
        </div>
        <button type="button" onclick="closeModal()" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
      </div>

      <div class="space-y-2.5">
        <button type="button" onclick="openMoveMealModal('${dayKey}', ${mealIdx});" class="w-full p-4 rounded-2xl border-2 border-brand-500/70 bg-brand-50/60 dark:bg-brand-950/35 hover:bg-brand-50 dark:hover:bg-brand-950/60 text-left flex items-center gap-3 min-h-[58px] transition active:scale-[0.99]">
          <span class="text-2xl leading-none shrink-0">📅</span>
          <div class="min-w-0">
            <div class="text-sm font-extrabold text-brand-900 dark:text-brand-200">Auf anderen Tag verschieben</div>
            <div class="text-xs text-slate-600 dark:text-slate-300 mt-0.5">Schon eingekauft? Heute Auswärts &amp; Gericht fixiert (🔒) verlegen.</div>
          </div>
        </button>

        <button type="button" onclick="closeModal(); toggleMealOut('${dayKey}', ${mealIdx});" class="w-full p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-slate-400 text-left flex items-center gap-3 min-h-[58px] transition active:scale-[0.99]">
          <span class="text-2xl leading-none shrink-0">🍽️</span>
          <div class="min-w-0">
            <div class="text-sm font-extrabold">Einfach weglassen</div>
            <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Heute streichen &amp; von der Einkaufsliste nehmen.</div>
          </div>
        </button>
      </div>
    </div>
  `);
}

function openMoveMealModal(fromDayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const activePlan = getProfileWeekPlan(profile);
  const activeModes = getProfileDayModes(profile);
  const meals = (activePlan && activePlan[fromDayKey]) || [];
  const meal = meals[mealIdx];
  if (!meal) return;
  const rec = getRecipeById(meal.recipeId);
  if (!rec) return;

  const otherDays = DAYS.filter(d => d.key !== fromDayKey);

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-[11px] font-bold text-brand-600 dark:text-brand-400">📅 Gericht verschieben (${escHtml(meal.slotLabel)})</div>
          <h2 class="text-base font-extrabold leading-snug mt-0.5 break-words">${escHtml(rec.name)}</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Schon eingekauft? Wähle einen anderen Tag:</p>
        </div>
        <button type="button" onclick="closeModal()" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
      </div>

      <div class="space-y-2">
        ${otherDays.map(d => {
          const dMode = (activeModes && activeModes[d.key]) || 'normal';
          const isOutDay = dMode === 'out';
          const dMeals = (activePlan && Array.isArray(activePlan[d.key])) ? activePlan[d.key] : [];
          const matchSlot = dMeals.find(m => m && m.slotId === meal.slotId) || dMeals.find(m => m && m.category === meal.category);
          const isTargetLocked = !!(matchSlot && matchSlot.isLocked);
          const targetRec = matchSlot && !matchSlot.isOut ? getRecipeById(matchSlot.recipeId) : null;

          return `
            <button type="button" onclick="confirmMoveMealToDay('${fromDayKey}', ${mealIdx}, '${d.key}')" class="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-brand-500 text-left flex items-center justify-between gap-2 min-h-[52px] transition active:scale-[0.99]">
              <div class="min-w-0">
                <div class="text-sm font-extrabold flex flex-wrap items-center gap-1.5">
                  <span>${escHtml(d.label)}</span>
                  ${isOutDay ? '<span class="px-1.5 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-bold">🍽️ Auswärts</span>' : ''}
                  ${isTargetLocked ? '<span class="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-[10px] font-bold">🔒 Slot fixiert</span>' : ''}
                </div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  ${isOutDay
                    ? 'Wird automatisch aktiviert &amp; Gericht fixiert (🔒)'
                    : (targetRec ? ('Aktuell: ' + escHtml(targetRec.name)) : 'Freier Slot')}
                </div>
              </div>
              <span class="text-xs font-extrabold text-brand-600 dark:text-brand-400 shrink-0">Wählen →</span>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `);
}

function confirmMoveMealToDay(fromDayKey, mealIdx, toDayKey) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const prevPlan = JSON.parse(JSON.stringify(getProfileWeekPlan(profile, off)));
  const prevModes = JSON.parse(JSON.stringify(getProfileDayModes(profile, off) || {}));

  const res = moveMealToDayOnProfile(profile, fromDayKey, mealIdx, toDayKey);
  if (!res || !res.ok) {
    showToast((res && res.reason) || 'Gericht konnte nicht verschoben werden.', 'error');
    return;
  }

  triggerHaptic(12);
  saveState();
  closeModal();
  renderApp(true);
  showUndoBar('📅 ' + res.recipeName + ' auf ' + res.targetDayLabel + ' verschoben', prevPlan, profile.id, null, prevModes);
}

function openDayTimeModeModal(dayKey) {
  const profile = getActiveProfile();
  if (!profile) return;
  const dayObj = DAYS.find(d => d.key === dayKey) || DAYS[0];
  const activeModes = getProfileDayModes(profile);
  const currentMode = (activeModes && activeModes[dayKey]) || 'normal';

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h2 class="text-base font-extrabold">⏱️ Kochzeit für ${escHtml(dayObj.label)}</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">Wie viel Zeit hast du an diesem Tag?</p>
        </div>
        <button type="button" onclick="closeModal()" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
      </div>

      <div class="space-y-2">
        ${Object.entries(TIME_MODES).map(([k, v]) => {
          const active = currentMode === k;
          return `
            <button type="button" onclick="setDayMode('${dayKey}', '${k}'); closeModal();" class="w-full p-3.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition min-h-[56px] ${
              active
                ? v.color + ' ring-2 ring-current'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-brand-400'
            }">
              <div class="flex items-center gap-3 min-w-0">
                <span class="text-2xl leading-none shrink-0">${v.icon}</span>
                <div class="min-w-0">
                  <div class="text-sm font-extrabold">${escHtml(v.label)}</div>
                  <div class="text-xs ${active ? 'opacity-90' : 'text-slate-500 dark:text-slate-400'}">${escHtml(v.desc)}</div>
                </div>
              </div>
              ${active ? '<span class="text-xs font-extrabold shrink-0">✓ Aktiv</span>' : ''}
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `);
}

function openMealActionsModal(dayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const activePlan = getProfileWeekPlan(profile);
  const meals = (activePlan && activePlan[dayKey]) || [];
  const meal = meals[mealIdx];
  if (!meal || meal.isOut) return;
  const r = getRecipeById(meal.recipeId);
  if (!r) return;

  const canPrep = dayKey !== 'sun';
  const locked = !!meal.isLocked;
  const fitnessOn = isFitnessModeEnabled(profile);
  const isOriginalLocked = locked && meal.multiplier === 1;
  const safeId = escJsAttr(r.id);

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-[11px] font-bold text-brand-600 dark:text-brand-400">${escHtml(meal.slotLabel)} • ${String(meal.multiplier).replace('.', ',')}× Portion</div>
          <h2 class="text-base font-extrabold leading-snug mt-0.5 break-words">${escHtml(r.name)}</h2>
        </div>
        <button type="button" onclick="closeModal()" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
      </div>

      <div class="space-y-2">
        <button type="button" onclick="openMealOutChoiceModal('${dayKey}', ${mealIdx});" class="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-brand-400 text-left flex items-center gap-3 min-h-[50px] transition">
          <span class="text-lg leading-none">🍽️</span>
          <div class="min-w-0">
            <div class="text-sm font-extrabold">Auswärts / Mensa</div>
            <div class="text-xs text-slate-500 dark:text-slate-400">Gericht auf anderen Tag verschieben oder heute weglassen</div>
          </div>
        </button>

        ${canPrep ? `
          <button type="button" onclick="closeModal(); toggleMealPrep('${dayKey}', ${mealIdx});" class="w-full p-3.5 rounded-2xl border text-left flex items-center gap-3 min-h-[50px] transition ${
            meal.isDoublePrep
              ? 'border-indigo-400 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40'
              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-brand-400'
          }">
            <span class="text-lg leading-none">🍱</span>
            <div class="min-w-0">
              <div class="text-sm font-extrabold">${meal.isDoublePrep ? '+Morgen deaktivieren' : 'Für morgen mitkochen (2×)'}</div>
              <div class="text-xs text-slate-500 dark:text-slate-400">${meal.isDoublePrep ? 'Morgen wieder ein eigenes Gericht einplanen' : 'Doppelte Menge kochen &amp; morgen als Reste essen'}</div>
            </div>
          </button>
        ` : ''}

        <button type="button" onclick="closeModal(); toggleMealLock('${dayKey}', ${mealIdx});" class="w-full p-3.5 rounded-2xl border text-left flex items-center gap-3 min-h-[50px] transition ${
          locked
            ? 'border-amber-400 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30'
            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-brand-400'
        }">
          <span class="text-lg leading-none">${locked ? '🔓' : '🔒'}</span>
          <div class="min-w-0">
            <div class="text-sm font-extrabold">${locked ? 'Fixierung lösen' : 'Portion &amp; Gericht fixieren'}</div>
            <div class="text-xs text-slate-500 dark:text-slate-400">${locked ? 'Darf beim Neu-Mixen wieder getauscht werden' : 'Bleibt beim Neu-Mixen der Woche erhalten'}</div>
          </div>
        </button>

        ${fitnessOn ? `
          <button type="button" onclick="closeModal(); setMealFullPortion('${dayKey}', ${mealIdx});" class="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-brand-400 text-left flex items-center gap-3 min-h-[50px] transition">
            <span class="text-lg leading-none">${isOriginalLocked ? '⚖️' : '↩️'}</span>
            <div class="min-w-0">
              <div class="text-sm font-extrabold">${isOriginalLocked ? 'Wieder automatisch skalieren' : 'Auf 1× Original-Portion setzen'}</div>
              <div class="text-xs text-slate-500 dark:text-slate-400">${isOriginalLocked ? 'Portion wieder ans Tages-Kalorienziel anpassen' : 'Genau 1× Rezept kochen &amp; Restkalorien auf andere Slots verteilen'}</div>
            </div>
          </button>
        ` : ''}

        <button type="button" onclick="closeModal(); blockRecipe('${safeId}', '${dayKey}', ${mealIdx});" class="w-full p-3.5 rounded-2xl border border-red-200/80 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/30 hover:border-red-400 text-left flex items-center gap-3 min-h-[50px] transition">
          <span class="text-lg leading-none">🚫</span>
          <div class="min-w-0">
            <div class="text-sm font-extrabold text-red-700 dark:text-red-300">Rezept nie wieder vorschlagen</div>
            <div class="text-xs text-red-600/80 dark:text-red-400/90">Direkt tauschen &amp; dauerhaft ausblenden</div>
          </div>
        </button>
      </div>
    </div>
  `);
}

function openSwapModal(dayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const activePlan = getProfileWeekPlan(profile);
  const meals = (activePlan && activePlan[dayKey]) || [];
  const meal = meals[mealIdx];
  if (!meal) return;

  const pool = getAllRecipes();
  const favSet = new Set(profile.favorites || []);
  const activeModes = getProfileDayModes(profile);
  const dayMode = (activeModes && activeModes[dayKey]) || 'normal';
  const dayUsedIds = new Set(meals.map(m => m && m.recipeId).filter(Boolean));
  const fitnessOn = isFitnessModeEnabled(profile);

  let candidates = pool.filter(r => r.category === meal.category && isRecipeAllowed(r, profile) && r.id !== meal.recipeId);
  if (!candidates.length) {
    candidates = pool.filter(r => isRecipeAllowed(r, profile) && r.id !== meal.recipeId);
  }

  // Intelligent nach Profil, Tageszeit, Budget & Vorrat sortieren
  const scored = candidates.map(r => ({
    recipe: r,
    score: scoreRecipeForSlot(r, profile, dayMode, dayUsedIds, true)
  }));
  scored.sort((a, b) => (b.score - a.score) || a.recipe.id.localeCompare(b.recipe.id));
  const sortedCandidates = scored.map(x => x.recipe);

  const favCandidates = sortedCandidates.filter(r => favSet.has(r.id));
  const otherCandidates = sortedCandidates.filter(r => !favSet.has(r.id)).slice(0, 12);

  const safeSlotId = escJsAttr(meal.slotId);
  const safeSlotLabel = escJsAttr(meal.slotLabel);

  const renderRow = (r, isFav) => {
    const ps = getRecipePantryStatus(r);
    const pantryBadge = ps.status === 'ready'
      ? '<span class="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold">✅ Alle Zutaten da</span>'
      : `<span class="px-1.5 py-0.5 rounded-md bg-amber-100/90 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 text-[10px] font-bold">🛒 ${ps.missing} fehlen</span>`;
    return `
      <button type="button" onclick="pickSpecificSwapRecipe('${dayKey}', ${mealIdx}, '${escJsAttr(r.id)}')" class="w-full p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition hover:border-brand-500 ${
        isFav ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20' : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
      }">
        <div class="min-w-0 space-y-1">
          <div class="text-xs sm:text-sm font-extrabold truncate">${isFav ? '❤️ ' : ''}${escHtml(r.name)}</div>
          <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>⏱️ ${r.prepMinutes} Min</span>
            ${fitnessOn ? `<span>• ${r.kcal} kcal • ${r.protein}g P</span>` : ''}
            ${pantryBadge}
          </div>
        </div>
        <span class="text-xs font-bold text-brand-600 dark:text-brand-400 shrink-0">Wählen</span>
      </button>
    `;
  };

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h2 class="text-base font-extrabold">🔄 Gericht tauschen (${escHtml(meal.slotLabel)})</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">Passend sortiert nach Tageszeit, Budget &amp; Vorrat.</p>
        </div>
        <button type="button" onclick="closeModal()" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <button type="button" onclick="swapMeal('${dayKey}', ${mealIdx}, false)" class="py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm min-h-[42px]">🎲 Zufällig tauschen</button>
        <button type="button" onclick="swapMeal('${dayKey}', ${mealIdx}, true)" class="py-2.5 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold min-h-[42px]">⚡ Schnell (&lt;10 Min)</button>
      </div>

      ${favCandidates.length ? `
        <div class="space-y-1.5">
          <div class="text-xs font-extrabold text-rose-600 dark:text-rose-400">❤️ Deine Favoriten</div>
          <div class="space-y-1.5">${favCandidates.map(r => renderRow(r, true)).join('')}</div>
        </div>
      ` : ''}

      ${otherCandidates.length ? `
        <div class="space-y-1.5">
          <div class="text-xs font-extrabold text-slate-500 dark:text-slate-400">Passendste Vorschläge</div>
          <div class="space-y-1.5">${otherCandidates.map(r => renderRow(r, false)).join('')}</div>
        </div>
      ` : `
        <div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs text-slate-500 dark:text-slate-400 text-center">Keine weiteren passenden Rezepte verfügbar.</div>
      `}

      <button type="button" onclick="closeModal(); startRecipePickerForSlot('${dayKey}', '${safeSlotId}', '${safeSlotLabel}');" class="w-full py-3 px-4 rounded-xl bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/50 dark:hover:bg-brand-950/80 border border-brand-200 dark:border-brand-800 text-brand-700 dark:text-brand-300 text-xs sm:text-sm font-extrabold transition min-h-[44px]">
        📖 Alle Rezepte durchsuchen →
      </button>
    </div>
  `);
}

function pickSpecificSwapRecipe(dayKey, mealIdx, recipeId) {
  const profile = getActiveProfile();
  if (!profile) return;
  const activePlan = getProfileWeekPlan(profile);
  const meals = (activePlan && activePlan[dayKey]) || [];
  const current = meals[mealIdx];
  const rec = getRecipeById(recipeId);
  if (!current || !rec) return;

  const prevPlan = JSON.parse(JSON.stringify(activePlan));
  const effectiveKcal = getMensaDeductionInfo(profile).effectiveKcal;
  current.recipeId = rec.id;
  current.multiplier = isFitnessModeEnabled(profile) ? calcPortionMultiplier(rec, effectiveKcal * (current.share || 0.25)) : 1;
  current.isDoublePrep = false;
  current.fromPrevDayPrep = false;
  current.isLocked = false;
  current.isOut = false;
  current.eaten = false;
  rebalanceDayPortionsForProfile(profile, dayKey);
  syncMealPrepAfterDayChange(profile, dayKey);
  pruneOrphanedShoppingChecks(profile);
  saveState();
  closeModal();
  renderApp(true);
  showUndoBar('🔄 Getauscht: ' + rec.name, prevPlan, profile.id);
}

function openReceiptScannerModal() {
  const hasKey = !!sanitizeApiKey(appState.apiKey || loadDedicatedApiKey());
  if (!hasKey) {
    openModal(`
      <div class="p-5 space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-extrabold">📸 Kassenbon-Scanner (KI)</h2>
          <button type="button" onclick="closeModal()" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold">✕</button>
        </div>
        <div class="p-4 rounded-2xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs leading-relaxed text-amber-900 dark:text-amber-200 space-y-1.5">
          <div class="font-extrabold text-sm">🔑 Gemini API-Key benötigt</div>
          <p>Für die automatische Bilderkennung von Kassenbons hinterlege bitte deinen Gemini API-Key in den erweiterten Einstellungen. Der Rest der App läuft 100 % offline ohne Key.</p>
        </div>
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">Abbrechen</button>
          <button type="button" onclick="closeModal(); appState.profileSubTab='settings'; appState.advancedProfileOpen=true; saveState(); renderApp();" class="flex-1 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold">Zu den API-Einstellungen →</button>
        </div>
      </div>
    `);
    return;
  }

  scannedReceiptItems = [];
  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-base font-extrabold">📸 Kassenbon / Einkauf scannen</h2>
        <button type="button" onclick="closeModal()" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold">✕</button>
      </div>
      <p class="text-xs text-slate-500 dark:text-slate-400">Fotografiere deinen Kassenbon. Die KI erkennt alle Lebensmittel und ignoriert Pfand, Preise &amp; Non-Food.</p>
      <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
        🔒 Hinweis: Das Foto wird zur Auswertung an Google Gemini übertragen. Zahlungsdaten oder EC-Kartennummern am unteren Bon-Rand vorab abdecken oder abschneiden.
      </div>

      <label class="block w-full p-6 rounded-2xl border-2 border-dashed border-brand-400 dark:border-brand-700 bg-brand-50/50 dark:bg-brand-950/30 text-center cursor-pointer hover:bg-brand-50 transition">
        <div class="text-3xl mb-1">🧾</div>
        <div class="text-sm font-extrabold text-brand-700 dark:text-brand-300">Foto aufnehmen oder Bild wählen</div>
        <div class="text-[11px] text-slate-500 mt-0.5">JPG, PNG oder Handy-Kamera</div>
        <input type="file" accept="image/*" capture="environment" onchange="handleReceiptImageSelect(event)" class="hidden" />
      </label>

      <div id="receipt-scan-status" class="hidden text-center py-4 space-y-2">
        <div class="text-2xl animate-pulse">✨</div>
        <div class="text-xs font-bold text-slate-600 dark:text-slate-300">⏳ Bon wird ausgelesen...</div>
      </div>

      <div id="receipt-scan-results" class="hidden space-y-3"></div>
    </div>
  `);
}

function compressImageToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.onload = function(ev) {
      const img = new Image();
      img.onerror = () => reject(new Error('Ungültiges Bildformat.'));
      img.onload = function() {
        const maxDim = 2048;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        resolve({ base64: dataUrl.split(',')[1], mimeType: 'image/jpeg' });
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

async function handleReceiptImageSelect(e) {
  const inputEl = e && e.target ? e.target : null;
  const file = inputEl && inputEl.files && inputEl.files[0];
  if (!file) return;
  const reqId = ++activeAIRequestId;
  const statusEl = document.getElementById('receipt-scan-status');
  const resultsEl = document.getElementById('receipt-scan-results');
  if (statusEl) statusEl.classList.remove('hidden');
  if (resultsEl) resultsEl.classList.add('hidden');
  showAILoadingOverlay('⏳ Bon wird ausgelesen...', 'receipt');

  try {
    const { base64, mimeType } = await compressImageToBase64(file);
    const items = await callGeminiReceiptScannerAPI(base64, mimeType);
    if (reqId !== activeAIRequestId) return;
    hideAILoadingOverlay();

    scannedReceiptItems = (Array.isArray(items) ? items : [])
      .filter(it => it && String(it.name || '').trim().length > 0)
      .map((it, idx) => ({
        idx: idx,
        name: String(it.name).trim(),
        dept: DEPARTMENTS.includes(it.dept) ? it.dept : 'Trockenware & Konserven',
        selected: true
      }));

    if (statusEl) statusEl.classList.add('hidden');
    if (!resultsEl) return;
    resultsEl.classList.remove('hidden');

    if (!scannedReceiptItems.length) {
      resultsEl.innerHTML = '<div class="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-center text-slate-500">Keine Lebensmittel erkannt. Versuch es bitte mit besserem Licht.</div>';
      return;
    }

    resultsEl.innerHTML = `
      <div class="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">✅ ${scannedReceiptItems.length} Lebensmittel erkannt – abhaken &amp; übernehmen:</div>
      <div class="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 px-3">
        ${scannedReceiptItems.map(it => `
          <label class="flex items-center justify-between gap-2 py-2.5 cursor-pointer select-none">
            <div class="flex items-center gap-2.5 min-w-0">
              <input type="checkbox" checked onchange="if(scannedReceiptItems[${it.idx}]) scannedReceiptItems[${it.idx}].selected=this.checked" class="w-4 h-4 rounded accent-brand-600 shrink-0" />
              <span class="text-sm font-bold truncate">${escHtml(it.name)}</span>
            </div>
            <span class="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">${escHtml(it.dept)}</span>
          </label>
        `).join('')}
      </div>
      <button type="button" onclick="applyScannedPantryItems()" class="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold shadow-sm transition">
        🥫 Ausgewählte in Vorrat übernehmen
      </button>
    `;
  } catch (err) {
    if (reqId !== activeAIRequestId) return;
    hideAILoadingOverlay();
    if (typeof isGeminiAbortError === 'function' && isGeminiAbortError(err)) {
      return;
    }
    const errMsg = (err && err.message) ? err.message : 'Unbekannter Scanner-Fehler.';
    if (statusEl) statusEl.classList.add('hidden');
    if (resultsEl) {
      resultsEl.classList.remove('hidden');
      resultsEl.innerHTML = '<div class="p-3 rounded-xl bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-xs font-bold">Fehler beim Scannen: ' + escHtml(errMsg) + '</div>';
    }
    showToast('Scanner-Fehler: ' + errMsg, 'error');
  } finally {
    if (reqId === activeAIRequestId) {
      activeAIContext = null;
      hideAILoadingOverlay();
    }
    if (inputEl) inputEl.value = '';
  }
}

function applyScannedPantryItems() {
  const chosen = scannedReceiptItems.filter(it => it.selected);
  if (!chosen.length) return showToast('Bitte mindestens einen Artikel auswählen.', 'info');
  let added = 0;
  let updated = 0;
  const now = Date.now();
  chosen.forEach(it => {
    const existing = findPantryMatch(it.name, appState.pantry);
    if (existing) {
      existing.status = 'full';
      existing.updatedAt = now;
      updated++;
    } else {
      appState.pantry.unshift({
        id: 'p_scan_' + now + '_' + Math.floor(Math.random() * 1000),
        name: it.name,
        dept: it.dept,
        status: 'full',
        updatedAt: now
      });
      added++;
    }
  });
  saveState();
  closeModal();
  renderApp(true);
  showToast('🥫 Vorrat aktualisiert: ' + added + ' neu, ' + updated + ' auf "Da" gesetzt!', 'success');
}

/*************************************************************************
 * 15. MODALS (KOCHANSICHT MIT ALLERGIE-HINWEIS, 🛒 & PICKER-INTEGRATION)
 *************************************************************************/
function openModal(html, preserveScroll) {
  const bd = document.getElementById('modal-backdrop');
  const panel = document.getElementById('modal-panel');
  if (!bd || !panel) return;
  const prevScrollTop = preserveScroll ? panel.scrollTop : 0;
  panel.innerHTML = html;
  bd.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  panel.scrollTop = preserveScroll ? prevScrollTop : 0;
}

function playRecipeTimerBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [0, 0.22].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 784 : 1046.5, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    });
    setTimeout(() => { try { ctx.close(); } catch (e) {} }, 700);
  } catch (e) {}
}

function removeFloatingTimerPill() {
  const pill = document.getElementById('prepflow-floating-timer-pill');
  if (pill) pill.remove();
}

function renderFloatingTimerPill() {
  if (!recipeTimerState.totalSec || isRecipeModalCurrentlyOpen()) {
    removeFloatingTimerPill();
    return;
  }
  const finished = recipeTimerState.remainingSec <= 0;
  const rawName = String(recipeTimerState.recipeName || recipeTimerState.label || 'Koch-Timer');
  const shortName = rawName.length > 22 ? (rawName.slice(0, 21).trim() + '…') : rawName;

  let pill = document.getElementById('prepflow-floating-timer-pill');
  if (!pill) {
    pill = document.createElement('div');
    pill.id = 'prepflow-floating-timer-pill';
    pill.className = 'fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 right-3 z-30 max-w-[calc(100vw-1.5rem)] pointer-events-auto';
    document.body.appendChild(pill);
  }

  pill.innerHTML = `
    <div class="flex items-center gap-1 pl-3 pr-1 py-1 rounded-2xl shadow-xl border backdrop-blur-md animate-in ${
      finished
        ? 'bg-emerald-600 text-white border-emerald-500'
        : 'bg-slate-900/95 dark:bg-slate-100/95 text-white dark:text-slate-900 border-slate-700/70 dark:border-slate-300'
    }">
      <button type="button" onclick="reopenTimerRecipeModal()" class="flex items-center gap-2 py-2 pr-1 text-left min-w-0">
        <span class="text-sm leading-none shrink-0">${finished ? '⏰' : '⏱️'}</span>
        <span id="floating-timer-clock" class="text-xs font-extrabold tabular-nums shrink-0">${formatTimerMMSS(recipeTimerState.remainingSec)}</span>
        <span class="text-xs font-semibold opacity-85 truncate">· ${escHtml(shortName)}</span>
      </button>
      <button type="button" onclick="stopRecipeTimer()" aria-label="Timer stoppen" title="Timer stoppen" class="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-xs font-extrabold hover:bg-white/15 dark:hover:bg-slate-900/10 shrink-0">✕</button>
    </div>
  `;
}

function reopenTimerRecipeModal() {
  if (!recipeTimerState.recipeId) return;
  removeFloatingTimerPill();
  openRecipeModal(
    recipeTimerState.recipeId,
    recipeTimerState.multiplier || 1,
    !!recipeTimerState.isDoublePrep,
    true
  );
}

function clearRecipeTimer(skipDomUpdate) {
  if (recipeTimerState.intervalId) {
    clearInterval(recipeTimerState.intervalId);
    recipeTimerState.intervalId = null;
  }
  recipeTimerState.totalSec = 0;
  recipeTimerState.remainingSec = 0;
  recipeTimerState.endTime = 0;
  recipeTimerState.running = false;
  recipeTimerState.label = '';
  recipeTimerState.recipeId = null;
  recipeTimerState.recipeName = '';
  recipeTimerState.multiplier = 1;
  recipeTimerState.isDoublePrep = false;
  removeFloatingTimerPill();
  if (!skipDomUpdate) updateRecipeTimerBarDOM();
}

function stopRecipeTimer() {
  clearRecipeTimer(false);
}

function formatTimerMMSS(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return String(mins).padStart(2, '0') + ':' + String(rem).padStart(2, '0');
}

function extractStepTimers(stepText) {
  const txt = String(stepText || '');
  const low = txt.toLowerCase();

  // Keine reinen Optik-/Pfannen-Schritte, sofern kein echtes Garen/Backen stattfindet
  const visualOnlyWords = ['glasig', 'andünsten', 'mitrösten', 'anrösten', 'schwenken', 'abkühlen', 'ruhen lassen'];
  const realCookWords = ['backen', 'ofen', 'airfryer', 'köcheln', 'kochen', 'garen', 'schmoren', 'quellen', 'ziehen lassen', 'einweichen', 'mikrowelle'];
  const hasVisualOnly = visualOnlyWords.some(w => low.includes(w));
  const hasRealCook = realCookWords.some(w => low.includes(w));
  if (hasVisualOnly && !hasRealCook) return [];

  const found = [];
  const seenSec = new Set();
  // Nur Minuten-Angaben >= 5 Min (keine Sekunden, keine 1–4 Min, keine Stunden)
  const re = /(\d+)\s*(?:[–-]\s*(\d+)\s*)?min(?:uten|\.)?(?![a-zäöüß])/gi;
  let m;
  while ((m = re.exec(txt)) !== null) {
    const val = parseInt(m[1], 10);
    if (!isFinite(val) || val < 5 || val > 180) continue;
    const seconds = val * 60;
    if (seenSec.has(seconds)) continue;
    seenSec.add(seconds);
    found.push({ seconds, label: val + ' Min' });
    if (found.length >= 2) break;
  }
  return found;
}

function buildRecipeTimerBarHtml() {
  if (!recipeTimerState.totalSec) return '';
  const finished = recipeTimerState.remainingSec <= 0;
  return `
    <div class="p-3 rounded-2xl border space-y-2 transition ${
      finished
        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700'
        : 'bg-brand-50/90 dark:bg-brand-950/40 border-brand-200 dark:border-brand-800'
    }">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="text-lg leading-none">${finished ? '⏰' : '⏱️'}</span>
          <div class="min-w-0">
            <div id="recipe-timer-clock" class="text-base font-extrabold tabular-nums leading-none ${finished ? 'text-emerald-700 dark:text-emerald-300' : 'text-brand-800 dark:text-brand-200'}">${formatTimerMMSS(recipeTimerState.remainingSec)}</div>
            <div class="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate mt-0.5">${finished ? 'Timer abgelaufen!' : ('Koch-Timer · ' + escHtml(recipeTimerState.label))}</div>
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          ${!finished ? `
            <button type="button" onclick="adjustRecipeTimer(-60)" class="px-2 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-extrabold">−1m</button>
            <button type="button" onclick="adjustRecipeTimer(60)" class="px-2 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-extrabold">+1m</button>
            <button type="button" onclick="toggleRecipeTimerPause()" class="px-2.5 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-extrabold">${recipeTimerState.running ? '⏸️' : '▶️'}</button>
          ` : ''}
          <button type="button" onclick="resetRecipeTimer()" title="Neu starten" class="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-extrabold">↺</button>
          <button type="button" onclick="stopRecipeTimer()" title="Timer schließen" class="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-extrabold">✕</button>
        </div>
      </div>
    </div>
  `;
}

function updateRecipeTimerBarDOM() {
  const host = document.getElementById('recipe-timer-bar');
  if (!host) return;
  if (!recipeTimerState.totalSec) {
    host.classList.add('hidden');
    host.innerHTML = '';
    return;
  }
  host.classList.remove('hidden');
  host.innerHTML = buildRecipeTimerBarHtml();
}

function tickRecipeTimer() {
  if (!recipeTimerState.running || !recipeTimerState.endTime) return;
  const nextRem = Math.max(0, Math.ceil((recipeTimerState.endTime - Date.now()) / 1000));
  if (nextRem === recipeTimerState.remainingSec && nextRem > 0) return;
  recipeTimerState.remainingSec = nextRem;

  if (recipeTimerState.remainingSec > 0) {
    const formatted = formatTimerMMSS(recipeTimerState.remainingSec);
    const clockEl = document.getElementById('recipe-timer-clock');
    if (clockEl) clockEl.textContent = formatted;
    const pillClockEl = document.getElementById('floating-timer-clock');
    if (pillClockEl) pillClockEl.textContent = formatted;
    return;
  }

  if (recipeTimerState.intervalId) {
    clearInterval(recipeTimerState.intervalId);
    recipeTimerState.intervalId = null;
  }
  recipeTimerState.running = false;
  recipeTimerState.endTime = 0;
  updateRecipeTimerBarDOM();
  renderFloatingTimerPill();
  triggerHaptic('success');
  playRecipeTimerBeep();
  if (typeof showToast === 'function') {
    showToast('⏰ Timer abgelaufen!', 'success', 5000);
  }
}

function startRecipeTimer(seconds, label) {
  const sec = Math.max(60, Math.min(180 * 60, parseInt(seconds, 10) || 300));
  const curRec = activeModalRecipe && activeModalRecipe.id ? getRecipeById(activeModalRecipe.id) : null;
  const keepId = (curRec && curRec.id) || recipeTimerState.recipeId || null;
  const keepName = (curRec && curRec.name) || recipeTimerState.recipeName || '';
  const keepMult = (activeModalRecipe && activeModalRecipe.multiplier) || recipeTimerState.multiplier || 1;
  const keepPrep = (activeModalRecipe && !!activeModalRecipe.isDoublePrep) || !!recipeTimerState.isDoublePrep;
  clearRecipeTimer(true);
  recipeTimerState.totalSec = sec;
  recipeTimerState.remainingSec = sec;
  recipeTimerState.endTime = Date.now() + sec * 1000;
  recipeTimerState.running = true;
  recipeTimerState.label = label || (Math.round(sec / 60) + ' Min');
  recipeTimerState.recipeId = keepId;
  recipeTimerState.recipeName = keepName;
  recipeTimerState.multiplier = keepMult;
  recipeTimerState.isDoublePrep = keepPrep;
  triggerHaptic(12);
  updateRecipeTimerBarDOM();
  recipeTimerState.intervalId = setInterval(tickRecipeTimer, 250);
}

function toggleRecipeTimerPause() {
  if (!recipeTimerState.totalSec || recipeTimerState.remainingSec <= 0) return;
  if (recipeTimerState.running) {
    recipeTimerState.remainingSec = Math.max(1, Math.ceil((recipeTimerState.endTime - Date.now()) / 1000));
    recipeTimerState.endTime = 0;
    recipeTimerState.running = false;
    if (recipeTimerState.intervalId) {
      clearInterval(recipeTimerState.intervalId);
      recipeTimerState.intervalId = null;
    }
  } else {
    recipeTimerState.endTime = Date.now() + recipeTimerState.remainingSec * 1000;
    recipeTimerState.running = true;
    if (!recipeTimerState.intervalId) {
      recipeTimerState.intervalId = setInterval(tickRecipeTimer, 250);
    }
  }
  triggerHaptic(8);
  updateRecipeTimerBarDOM();
}

function adjustRecipeTimer(deltaSec) {
  if (!recipeTimerState.totalSec || recipeTimerState.remainingSec <= 0) return;
  const currentRem = recipeTimerState.running && recipeTimerState.endTime
    ? Math.max(1, Math.ceil((recipeTimerState.endTime - Date.now()) / 1000))
    : recipeTimerState.remainingSec;
  const nextRem = Math.max(30, Math.min(180 * 60, currentRem + (parseInt(deltaSec, 10) || 0)));
  recipeTimerState.remainingSec = nextRem;
  if (nextRem > recipeTimerState.totalSec) recipeTimerState.totalSec = nextRem;
  if (recipeTimerState.running) {
    recipeTimerState.endTime = Date.now() + nextRem * 1000;
  }
  triggerHaptic(8);
  updateRecipeTimerBarDOM();
}

function resetRecipeTimer() {
  if (!recipeTimerState.totalSec) return;
  startRecipeTimer(recipeTimerState.totalSec, recipeTimerState.label);
}

function closeModal() {
  const bd = document.getElementById('modal-backdrop');
  if (bd) bd.classList.add('hidden');
  document.body.style.overflow = '';
  activeModalRecipe.id = null;
  releaseScreenWakeLock();
  if (recipeTimerState.totalSec > 0 && (recipeTimerState.running || recipeTimerState.remainingSec > 0)) {
    renderFloatingTimerPill();
  } else {
    removeFloatingTimerPill();
  }
}

function closeModalOnBackdrop(e) {
  if (e.target && e.target.id === 'modal-backdrop') closeModal();
}

document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape') {
    const bd = document.getElementById('modal-backdrop');
    if (bd && !bd.classList.contains('hidden')) {
      closeModal();
    }
  }
});

function toggleModalIngredientCheck(idx) {
  activeModalRecipe.checkedIngs[idx] = !activeModalRecipe.checkedIngs[idx];
  triggerHaptic(8);
  renderRecipeModalContent(true);
}

function toggleModalStepCheck(idx) {
  activeModalRecipe.checkedSteps[idx] = !activeModalRecipe.checkedSteps[idx];
  triggerHaptic(8);
  renderRecipeModalContent(true);
}

function cycleModalIngredientPantryStatus(pantryId) {
  if (!pantryId || !Array.isArray(appState.pantry)) return;
  const idx = appState.pantry.findIndex(p => p.id === pantryId);
  if (idx < 0) return;
  const item = appState.pantry[idx];

  // Frischware: 1 Tipp entfernt direkt als aufgebraucht ("Weg") ohne "1× nachkaufen"
  if (!isDurablePantryDept(item.dept)) {
    const itemName = item.name;
    appState.pantry.splice(idx, 1);
    triggerHaptic(10);
    saveState();
    renderRecipeModalContent(true);
    if (typeof renderApp === 'function') renderApp(true);
    showToast('🍽️ ' + itemName + ' als aufgebraucht entfernt', 'info', 1800);
    return;
  }

  const isAvail = item.status === 'have' || item.status === 'full';
  let nextStatus = 'low';
  let toastText = '⚠️ ' + item.name + ' auf "Knapp" gesetzt';
  if (isAvail) {
    nextStatus = 'low';
    toastText = '⚠️ ' + item.name + ' auf "Knapp" gesetzt (landet auf Einkaufsliste)';
  } else if (item.status === 'low') {
    nextStatus = 'empty';
    toastText = '❌ ' + item.name + ' auf "Leer" gesetzt (landet auf Einkaufsliste)';
  } else {
    nextStatus = 'full';
    item.updatedAt = Date.now();
    toastText = '✅ ' + item.name + ' wieder auf "Da" gesetzt';
  }

  item.status = nextStatus;
  triggerHaptic(10);
  saveState();
  renderRecipeModalContent(true);
  if (typeof renderApp === 'function') renderApp(true);
  showToast(toastText, 'info', 1800);
}

function openRecipeNoteEditor(openMacrosSection) {
  activeModalRecipe.editingNote = true;
  activeModalRecipe.editingMacrosOpen = !!openMacrosSection;
  renderRecipeModalContent(true);
  setTimeout(() => {
    if (openMacrosSection) {
      const kcalEl = document.getElementById('recipe-macro-kcal');
      if (kcalEl) {
        kcalEl.focus();
        try { kcalEl.select(); } catch (e) {}
      }
      return;
    }
    const ta = document.getElementById('recipe-note-input');
    if (ta) {
      ta.focus();
      try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {}
    }
  }, 40);
}

function cancelRecipeNoteEditor() {
  activeModalRecipe.editingNote = false;
  activeModalRecipe.editingMacrosOpen = false;
  renderRecipeModalContent(true);
}

function saveRecipeNoteFromModal() {
  if (!activeModalRecipe || !activeModalRecipe.id) return;
  const recipeId = activeModalRecipe.id;
  const r = getRecipeById(recipeId);
  const prevNote = getRecipeNote(recipeId);
  const ta = document.getElementById('recipe-note-input');
  const savedNote = setRecipeNote(recipeId, ta ? ta.value : '');
  const noteChanged = savedNote !== prevNote;

  let macroStatus = 'unchanged'; // 'unchanged' | 'saved' | 'reset'
  const kcalEl = document.getElementById('recipe-macro-kcal');
  const pEl = document.getElementById('recipe-macro-p');
  const cEl = document.getElementById('recipe-macro-c');
  const fEl = document.getElementById('recipe-macro-f');

  if (r && kcalEl && pEl && cEl && fEl) {
    const base = r._baseMacros || { kcal: Number(r.kcal) || 0, p: Number(r.protein) || 0, c: Number(r.carbs) || 0, f: Number(r.fat) || 0 };
    const parseMacroInput = (el, fallbackVal, maxVal) => {
      const raw = String(el && el.value != null ? el.value : '').trim();
      const num = raw === '' ? Number(fallbackVal) : Number(raw);
      const safe = isFinite(num) ? num : (Number(fallbackVal) || 0);
      return Math.max(0, Math.min(maxVal, Math.round(safe)));
    };
    const nKcal = parseMacroInput(kcalEl, r.kcal, 5000);
    const nP = parseMacroInput(pEl, r.protein, 500);
    const nC = parseMacroInput(cEl, r.carbs, 500);
    const nF = parseMacroInput(fEl, r.fat, 500);

    if (isFinite(nKcal) && isFinite(nP) && isFinite(nC) && isFinite(nF)) {
      const matchesBase = (nKcal === Math.round(base.kcal) && nP === Math.round(base.p) && nC === Math.round(base.c) && nF === Math.round(base.f));
      const matchesCurrent = (nKcal === Math.round(Number(r.kcal) || 0) && nP === Math.round(Number(r.protein) || 0) && nC === Math.round(Number(r.carbs) || 0) && nF === Math.round(Number(r.fat) || 0));

      if (matchesBase) {
        if (r.hasMacroOverride) {
          clearRecipeMacroOverride(recipeId);
          macroStatus = 'reset';
        }
      } else if (!matchesCurrent || !r.hasMacroOverride) {
        setRecipeMacroOverride(recipeId, { kcal: nKcal, p: nP, c: nC, f: nF });
        macroStatus = 'saved';
      }
    }
  }

  activeModalRecipe.editingNote = false;
  activeModalRecipe.editingMacrosOpen = false;
  triggerHaptic(10);
  renderRecipeModalContent(true);
  if (typeof renderApp === 'function') renderApp(true);
  if (typeof showToast === 'function') {
    if (macroStatus === 'saved' && noteChanged) {
      showToast('📝 Notiz & eigene Nährwerte gespeichert', 'success', 2200);
    } else if (macroStatus === 'saved') {
      showToast('⚙️ Eigene Nährwerte gespeichert', 'success', 2200);
    } else if (macroStatus === 'reset') {
      showToast('↩️ Standard-Nährwerte wiederhergestellt', 'info', 2200);
    } else {
      showToast(savedNote ? '📝 Notiz gespeichert' : '🗑️ Notiz gelöscht', savedNote ? 'success' : 'info', 2000);
    }
  }
}

function resetRecipeMacrosFromModal() {
  if (!activeModalRecipe || !activeModalRecipe.id) return;
  clearRecipeMacroOverride(activeModalRecipe.id);
  activeModalRecipe.editingNote = false;
  activeModalRecipe.editingMacrosOpen = false;
  triggerHaptic(10);
  renderRecipeModalContent(true);
  if (typeof renderApp === 'function') renderApp(true);
  if (typeof showToast === 'function') {
    showToast('↩️ Standard-Nährwerte wiederhergestellt', 'info', 2200);
  }
}

function deleteRecipeNoteFromModal() {
  if (!activeModalRecipe || !activeModalRecipe.id) return;
  setRecipeNote(activeModalRecipe.id, '');
  activeModalRecipe.editingNote = false;
  activeModalRecipe.editingMacrosOpen = false;
  triggerHaptic(10);
  renderRecipeModalContent(true);
  if (typeof renderApp === 'function') renderApp(true);
  if (typeof showToast === 'function') {
    showToast('🗑️ Notiz gelöscht', 'info', 2000);
  }
}

function renderRecipeModalContent(preserveScroll) {
  const r = getRecipeById(activeModalRecipe.id);
  if (!r) return;
  const profile = getActiveProfile();
  const isFav = !!(profile && (profile.favorites || []).includes(r.id));
  const m = activeModalRecipe.multiplier;
  const sc = getScaledRecipeMacros(r, m);
  const ings = getScaledIngredients(r, m, profile);
  const isHouseholdUnits = !!(profile && profile.unitMode === 'household');
  const allergenConflicts = profile ? getRecipeAllergenConflicts(r, profile) : [];
  const safeId = escJsAttr(r.id);
  const picker = profile ? recipePickerContext : null;
  const recipeNote = getRecipeNote(r.id);
  const isEditingNote = !!activeModalRecipe.editingNote;
  const isEditingMacrosOpen = !!activeModalRecipe.editingMacrosOpen;
  const fitnessOn = isFitnessModeEnabled(profile);
  const baseMacros = r._baseMacros || { kcal: Number(r.kcal) || 0, p: Number(r.protein) || 0, c: Number(r.carbs) || 0, f: Number(r.fat) || 0 };

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-[11px] font-bold text-brand-600 dark:text-brand-400">⏱️ ${r.prepMinutes} Min • ${escHtml((r.cuisine || []).join(', '))}</div>
          <h2 class="text-lg font-extrabold leading-snug mt-0.5 break-words">${escHtml(r.name)}</h2>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          ${picker ? `
            <button type="button" onclick="closeModal(); applyPickedRecipeToSlot('${safeId}', false, ${activeModalRecipe.portionChanged ? m : 'null'})" class="px-2.5 h-9 rounded-xl ${allergenConflicts.length ? 'bg-red-600 hover:bg-red-700' : 'bg-brand-600 hover:bg-brand-700'} text-white text-xs font-extrabold">✅ Übernehmen</button>
          ` : `
            <button type="button" onclick="openPlanRecipeModal('${safeId}', ${m}, ${activeModalRecipe.portionChanged ? 'true' : 'false'})" class="px-2.5 h-9 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold">📅 Einplanen</button>
          `}
          <button type="button" onclick="shareActiveModalRecipe()" title="Rezept teilen (WhatsApp/Text)" aria-label="Rezept teilen" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold">📤</button>
          ${r.isCustom ? `<button type="button" onclick="closeModal(); editCustomRecipe('${safeId}');" title="Rezept bearbeiten" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold">✏️</button>` : ''}
          <button type="button" onclick="toggleFavorite('${safeId}'); renderRecipeModalContent(true);" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold">${isFav ? '❤️' : '🤍'}</button>
          <button type="button" onclick="closeModal()" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold">✕</button>
        </div>
      </div>

      <div id="recipe-timer-bar" class="${recipeTimerState.totalSec ? '' : 'hidden'}">${buildRecipeTimerBarHtml()}</div>

      ${isEditingNote ? `
        <div class="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-800/70 space-y-2.5">
          <div class="text-xs font-extrabold text-amber-900 dark:text-amber-200">📝 Deine Notiz</div>
          <textarea id="recipe-note-input" rows="3" maxlength="500" placeholder="z. B. Nudeln 1 Min. länger, bei mir ca. 25 Min., extra Knoblauch..." class="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300/90 dark:border-amber-700 text-base sm:text-sm">${escHtml(recipeNote)}</textarea>
          <details ${isEditingMacrosOpen ? 'open' : ''} class="rounded-xl bg-white/80 dark:bg-slate-900/75 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2">
            <summary class="text-xs font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer select-none py-1">
              ⚙️ Eigene Nährwerte anpassen (1 Portion)
            </summary>
            <div class="pt-2.5 space-y-2.5 border-t border-amber-200/60 dark:border-amber-800/50 mt-2">
              <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Werte für <strong>1 Basis-Portion</strong> (Standard: ${baseMacros.kcal} kcal · ${baseMacros.p}g P / ${baseMacros.c}g C / ${baseMacros.f}g F)
              </p>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label for="recipe-macro-kcal" class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Kalorien (kcal)</label>
                  <input id="recipe-macro-kcal" type="number" inputmode="numeric" min="0" max="5000" value="${Number(r.kcal) || 0}" class="w-full mt-1 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold" />
                </div>
                <div>
                  <label for="recipe-macro-p" class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Protein (g)</label>
                  <input id="recipe-macro-p" type="number" inputmode="numeric" min="0" max="500" value="${Number(r.protein) || 0}" class="w-full mt-1 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold" />
                </div>
                <div>
                  <label for="recipe-macro-c" class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Kohlenhydrate (g)</label>
                  <input id="recipe-macro-c" type="number" inputmode="numeric" min="0" max="500" value="${Number(r.carbs) || 0}" class="w-full mt-1 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold" />
                </div>
                <div>
                  <label for="recipe-macro-f" class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Fett (g)</label>
                  <input id="recipe-macro-f" type="number" inputmode="numeric" min="0" max="500" value="${Number(r.fat) || 0}" class="w-full mt-1 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold" />
                </div>
              </div>
              ${r.hasMacroOverride ? `
                <button type="button" onclick="resetRecipeMacrosFromModal()" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold">
                  ↩️ Standardwerte
                </button>
              ` : ''}
            </div>
          </details>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="saveRecipeNoteFromModal()" class="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold shadow-sm">💾 Speichern</button>
            <button type="button" onclick="cancelRecipeNoteEditor()" class="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold">Abbrechen</button>
            ${recipeNote ? `<button type="button" onclick="deleteRecipeNoteFromModal()" class="min-h-[44px] px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 text-xs font-bold">🗑️ Löschen</button>` : ''}
          </div>
        </div>
      ` : (recipeNote ? `
        <div class="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-800/70 space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-extrabold text-amber-900 dark:text-amber-200">📝 Deine Notiz</span>
            <button type="button" onclick="openRecipeNoteEditor()" title="Notiz bearbeiten" aria-label="Notiz bearbeiten" class="w-8 h-8 rounded-lg bg-white/90 dark:bg-slate-900/80 border border-amber-200 dark:border-amber-800 text-xs font-bold shrink-0">✏️</button>
          </div>
          <p class="text-xs sm:text-sm leading-relaxed text-amber-950/90 dark:text-amber-100/90 whitespace-pre-line break-words">${escHtml(recipeNote)}</p>
        </div>
      ` : '')}

      ${allergenConflicts.length ? `
        <div class="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 text-xs font-bold">
          ⚠️ Allergie-Warnung: Enthält laut Profil ausgeschlossene Allergene (${escHtml(allergenConflicts.join(', '))}).
        </div>
      ` : ''}

      ${activeModalRecipe.isDoublePrep ? `
        <div class="px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200 text-xs font-bold">
          🍱 +Morgen aktiv: Die Zutaten unten sind die Gesamtmenge für heute + morgen!
        </div>
      ` : ''}

      <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
        <span class="text-xs font-bold text-slate-600 dark:text-slate-300">Portionsgröße:</span>
        <div class="flex items-center gap-2">
          <button type="button" onclick="adjustModalMultiplier(-0.25)" class="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-extrabold text-sm">−</button>
          <span class="text-sm font-extrabold min-w-[44px] text-center">${String(m).replace('.', ',')}×</span>
          <button type="button" onclick="adjustModalMultiplier(0.25)" class="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-extrabold text-sm">+</button>
        </div>
      </div>

      <div class="grid grid-cols-4 gap-2 text-center">
        ${(fitnessOn || r.hasMacroOverride) ? `
          <button type="button" onclick="openRecipeNoteEditor(true)" title="Eigene Nährwerte für 1 Portion anpassen" class="p-2 rounded-xl bg-brand-50 hover:bg-brand-100/80 dark:bg-brand-950/50 dark:hover:bg-brand-950/80 transition text-center">
            <div class="text-sm font-extrabold text-brand-700 dark:text-brand-300">${sc.kcal}</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-center gap-0.5">${r.hasMacroOverride ? '<span class="text-brand-700 dark:text-brand-300 font-bold">✏️ Angepasst</span>' : '<span>kcal ✏️</span>'}</div>
          </button>
        ` : `
          <div class="p-2 rounded-xl bg-brand-50 dark:bg-brand-950/50"><div class="text-sm font-extrabold text-brand-700 dark:text-brand-300">${sc.kcal}</div><div class="text-[10px] text-slate-500">kcal</div></div>
        `}
        <div class="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50"><div class="text-sm font-extrabold text-emerald-700 dark:text-emerald-300">${sc.protein}g</div><div class="text-[10px] text-slate-500">Protein</div></div>
        <div class="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/50"><div class="text-sm font-extrabold text-amber-700 dark:text-amber-300">${sc.carbs}g</div><div class="text-[10px] text-slate-500">Carbs</div></div>
        <div class="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50"><div class="text-sm font-extrabold text-indigo-700 dark:text-indigo-300">${sc.fat}g</div><div class="text-[10px] text-slate-500">Fett</div></div>
      </div>

      ${(!recipeNote && !isEditingNote) ? `
        <button type="button" onclick="openRecipeNoteEditor()" class="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-amber-50/70 dark:bg-slate-800/70 dark:hover:bg-amber-950/30 border border-dashed border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 transition">
          <span>📝 Notiz</span>
        </button>
      ` : ''}

      <div class="space-y-1.5">
        <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-500">Zutaten (${String(m).replace('.', ',')}×${isHouseholdUnits ? ' • 🥄 TL/EL' : ''} • 🛒 = fehlt im Vorrat)</h3>
        <div class="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 px-3">
          ${ings.map((ing, idx) => {
            const done = !!activeModalRecipe.checkedIngs[idx];
            const isIgnored = isBasicIgnoredSpice(ing.name);
            const pantryMatch = !isIgnored ? findPantryMatch(ing.name, appState.pantry) : null;
            const inPantry = isIgnored || !!(pantryMatch && (pantryMatch.status === 'have' || pantryMatch.status === 'full' || pantryMatch.status === 'low'));
            let pantryBtnHtml = '';
            if (pantryMatch) {
              const isFreshItem = !isDurablePantryDept(pantryMatch.dept);
              const pAvail = pantryMatch.status === 'have' || pantryMatch.status === 'full';
              const pIcon = isFreshItem ? '🧊' : (pAvail ? '✅' : (pantryMatch.status === 'low' ? '⚠️' : '❌'));
              const pTitle = isFreshItem
                ? 'Im Kühlschrank – tippen für Aufgebraucht (Weg)'
                : (pAvail ? 'Im Vorrat – tippen für Knapp' : (pantryMatch.status === 'low' ? 'Wird knapp – tippen für Leer' : 'Leer – tippen für Da'));
              const pCls = pAvail
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : (pantryMatch.status === 'low'
                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                    : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300');
              pantryBtnHtml = `<button type="button" onclick="event.stopPropagation(); cycleModalIngredientPantryStatus('${escJsAttr(pantryMatch.id)}')" title="${escHtml(pTitle)}" class="px-1.5 py-0.5 rounded-lg border text-[11px] font-bold shrink-0 transition active:scale-95 ${pCls}">${pIcon}</button>`;
            }
            return `
              <div role="button" tabindex="0" onclick="toggleModalIngredientCheck(${idx})" class="w-full py-2.5 flex items-center justify-between gap-2 text-sm text-left cursor-pointer select-none transition ${done ? 'opacity-50 line-through' : ''}">
                <span class="flex items-center gap-2 min-w-0">
                  <span class="w-4 h-4 rounded border flex items-center justify-center text-[10px] shrink-0 ${done ? 'bg-brand-600 border-brand-600 text-white' : 'border-slate-300 dark:border-slate-600'}">${done ? '✓' : ''}</span>
                  <span class="font-medium break-words">${escHtml(ing.name)}</span>
                  ${!inPantry ? '<span title="Fehlt im Vorrat" class="text-[11px] shrink-0">🛒</span>' : ''}
                </span>
                <span class="flex items-center gap-1.5 shrink-0">
                  <span class="font-extrabold">${escHtml(ing.displayAmount)}</span>
                  ${pantryBtnHtml}
                </span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="space-y-2">
        <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-500">Zubereitung (zum Abhaken tippen)</h3>
        <div class="space-y-1.5">
          ${r.steps.map((step, i) => {
            const done = !!activeModalRecipe.checkedSteps[i];
            const timers = extractStepTimers(step);
            return `
              <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-2.5 space-y-2 transition ${done ? 'opacity-50' : ''}">
                <button type="button" onclick="toggleModalStepCheck(${i})" class="w-full flex items-start gap-2.5 text-left select-none ${done ? 'line-through' : ''}">
                  <span class="mt-0.5 w-4 h-4 rounded border flex items-center justify-center text-[10px] shrink-0 ${done ? 'bg-brand-600 border-brand-600 text-white' : 'border-slate-300 dark:border-slate-600'}">${done ? '✓' : ''}</span>
                  <span class="text-xs sm:text-sm leading-relaxed"><strong>${i + 1}.</strong> ${escHtml(step)}</span>
                </button>
                ${timers.length ? `
                  <div class="flex flex-wrap gap-1.5 pl-6">
                    ${timers.map(t => `
                      <button type="button" onclick="event.stopPropagation(); startRecipeTimer(${t.seconds}, '${escJsAttr(t.label)}');" class="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-brand-200 dark:border-brand-800 text-brand-700 dark:text-brand-300 text-[11px] font-extrabold shadow-sm active:scale-95 transition">
                        ⏱️ ${escHtml(t.label)}
                      </button>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `, !!preserveScroll);
}

function shareActiveModalRecipe() {
  const r = activeModalRecipe && activeModalRecipe.id ? getRecipeById(activeModalRecipe.id) : null;
  if (!r) return;
  const profile = getActiveProfile();
  const m = activeModalRecipe.multiplier || 1;
  const ings = getScaledIngredients(r, m, profile);
  const multStr = String(m).replace('.', ',') + '×';
  const lines = [
    '🥗 *' + r.name + '* (' + multStr + ' • ⏱️ ' + r.prepMinutes + ' Min)',
    '',
    '*Zutaten:*'
  ];
  ings.forEach(ing => {
    lines.push('• ' + ing.displayAmount + ' ' + ing.name);
  });
  lines.push('');
  lines.push('*Zubereitung:*');
  (r.steps || []).forEach((s, idx) => {
    lines.push((idx + 1) + '. ' + s);
  });
  copyTextToClipboard(lines.join('\n'), 'Rezept zum Teilen kopiert! 📤');
}

function openRecipeModal(recipeId, multiplier, isDoublePrep, keepRunningTimer) {
  const keepTimer = !!keepRunningTimer || (recipeTimerState.totalSec > 0 && recipeTimerState.recipeId === recipeId);
  if (!keepTimer) {
    clearRecipeTimer(true);
  } else {
    removeFloatingTimerPill();
  }
  activeModalRecipe = {
    id: recipeId,
    multiplier: Math.max(0.25, Number(multiplier) || 1),
    isDoublePrep: !!isDoublePrep,
    portionChanged: false,
    editingNote: false,
    editingMacrosOpen: false,
    checkedIngs: {},
    checkedSteps: {}
  };
  renderRecipeModalContent(false);
  requestScreenWakeLock();
}

function adjustModalMultiplier(delta) {
  const next = Math.round((activeModalRecipe.multiplier + delta) * 4) / 4;
  activeModalRecipe.multiplier = Math.max(0.5, Math.min(12, next));
  activeModalRecipe.portionChanged = true;
  renderRecipeModalContent(true);
}

function openProfileSwitcherModal() {
  const active = getActiveProfile();
  const activeId = active ? active.id : null;
  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-base font-extrabold">👤 Profil wechseln</h2>
        <button type="button" onclick="closeModal()" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold">✕</button>
      </div>
      ${appState.profiles.length === 0 ? `
        <div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-center space-y-2 text-xs text-slate-500">
          <div>Aktuell ist noch kein Profil angelegt.</div>
          <button type="button" onclick="loadDemoDataFromCleanState()" class="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold">Beispieldaten laden</button>
        </div>
      ` : `
        <div class="space-y-2">
          ${appState.profiles.map(p => {
            const slotCount = getActiveSlotDefs(p).length;
            return `
              <button type="button" onclick="switchProfile('${escJsAttr(p.id)}')" class="w-full p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                p.id === activeId ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/50' : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }">
                <div class="min-w-0">
                  <div class="text-sm font-extrabold truncate">${escHtml(p.name)}</div>
                  <div class="text-[11px] text-slate-500 dark:text-slate-400 truncate">${isFitnessModeEnabled(p) ? (p.kcalTarget + ' kcal') : 'Frei planen'} • ${slotCount} Slots • ${escHtml(p.supermarket)}</div>
                </div>
                ${p.id === activeId ? '<span class="text-brand-600 dark:text-brand-400 font-bold text-xs shrink-0">✓ Aktiv</span>' : ''}
              </button>
            `;
          }).join('')}
        </div>
      `}
      <button type="button" onclick="openNewProfileModal()" class="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold">+ Neues Profil anlegen</button>
    </div>
  `);
}

/*************************************************************************
 * EINKAUFSLISTE: KOMPAKTES MENGEN- & HERKUNFTS-MODAL (v2.8.0)
 *************************************************************************/
function openShopAmountModalByEl(el) {
  const key = el && el.getAttribute ? el.getAttribute('data-shop-key') : null;
  if (!key) return;
  openShopAmountModal(key);
}

function openShopAmountModal(key) {
  const profile = getActiveProfile();
  if (!profile || !key) return;
  const shopData = buildShoppingList(profile);
  const item = shopData.items.find(it => it.key === key);
  if (!item) return;

  shopAmountModalState = {
    key: item.key,
    calculatedDisplayAmount: item.calculatedDisplayAmount || item.displayAmount || '',
    isCustom: !!item.isCustom,
    customId: item.customId || null
  };

  const sources = Array.isArray(item.sources) ? item.sources : [];

  openModal(`
    <div class="p-5 space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-[11px] font-bold text-brand-600 dark:text-brand-400">✏️ Menge anpassen</div>
          <h2 class="text-base font-extrabold leading-snug mt-0.5 break-words">${escHtml(item.name)}</h2>
          ${!item.isCustom ? `<div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Laut Plan: <strong>${escHtml(shopAmountModalState.calculatedDisplayAmount)}</strong></div>` : ''}
        </div>
        <button type="button" onclick="closeModal()" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
      </div>

      ${sources.length ? `
        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">Gebraucht für</div>
          <div class="space-y-1 max-h-32 overflow-y-auto">
            ${sources.map(s => {
              const dStr = formatShortDeDate(getCurrentWeekDateForDayKey(s.dayKey, undefined, getActiveWeekOffset()));
              return `
                <div class="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-baseline gap-1.5">
                  <span class="font-extrabold text-brand-700 dark:text-brand-400 shrink-0">${escHtml(s.dayShort)} ${escHtml(dStr)}</span>
                  <span class="text-slate-400">·</span>
                  <span class="truncate">${escHtml(s.recipeName)}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <div class="space-y-2">
        <label for="shop-amount-override-input" class="text-xs font-bold text-slate-500 dark:text-slate-400">Menge für den Einkauf (auch Freitext wie „1 Netz“):</label>
        <div class="flex items-center gap-2">
          <button type="button" onclick="stepShopAmountInput(-1)" aria-label="Menge verringern" class="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-lg font-extrabold flex items-center justify-center shrink-0 active:scale-95 transition">−</button>
          <input id="shop-amount-override-input" type="text" maxlength="40" value="${escHtml(item.displayAmount)}" placeholder="z. B. 2 Stk, 500 g, 1 Netz" onkeydown="if(event.key==='Enter'){event.preventDefault();saveShopAmountFromModal();}" class="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-extrabold text-center" />
          <button type="button" onclick="stepShopAmountInput(1)" aria-label="Menge erhöhen" class="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-lg font-extrabold flex items-center justify-center shrink-0 active:scale-95 transition">+</button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" onclick="saveShopAmountFromModal()" class="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-extrabold shadow-sm">💾 Übernehmen</button>
        <button type="button" onclick="closeModal()" class="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">Abbrechen</button>
        ${item.hasAmountOverride ? `<button type="button" onclick="resetShopAmountFromModal()" class="w-full sm:w-auto min-h-[44px] px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold">↩️ Plan-Menge</button>` : ''}
      </div>
    </div>
  `);

  setTimeout(() => {
    const inp = document.getElementById('shop-amount-override-input');
    if (inp) {
      inp.focus();
      try { inp.select(); } catch (e) {}
    }
  }, 40);
}

function stepShopAmountInput(direction) {
  const inp = document.getElementById('shop-amount-override-input');
  if (!inp) return;
  const raw = String(inp.value || '').trim();
  const dir = direction > 0 ? 1 : -1;
  const m = raw.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!m) {
    inp.value = dir > 0 ? '2 Stk' : '1 Stk';
    triggerHaptic(8);
    return;
  }

  const val = parseFloat(m[1].replace(',', '.'));
  const rest = String(m[2] || '').trim();
  const lowRest = rest.toLowerCase();
  if (!isFinite(val)) {
    inp.value = dir > 0 ? '2 Stk' : '1 Stk';
    return;
  }

  let nextVal = val;
  if (lowRest === 'g' || lowRest === 'ml') {
    const step = (val < 100 || (dir < 0 && val <= 100)) ? 10 : 50;
    nextVal = Math.max(10, Math.round((val + dir * step) * 100) / 100);
  } else if (lowRest === 'kg' || lowRest === 'l' || lowRest === 'liter') {
    nextVal = Math.max(0.25, Math.round((val + dir * 0.25) * 100) / 100);
  } else {
    nextVal = Math.max(1, Math.round(val + dir));
  }

  const numStr = String(nextVal).replace('.', ',');
  if (!rest) {
    inp.value = numStr;
  } else if (rest.startsWith('×')) {
    inp.value = numStr + rest;
  } else {
    inp.value = numStr + ' ' + rest;
  }
  triggerHaptic(8);
}

function saveShopAmountFromModal() {
  const profile = getActiveProfile();
  if (!profile || !shopAmountModalState || !shopAmountModalState.key) return;
  const inp = document.getElementById('shop-amount-override-input');
  const val = String(inp && inp.value != null ? inp.value : '').trim().slice(0, 40);

  if (shopAmountModalState.isCustom && shopAmountModalState.customId) {
    const cItem = (profile.customShoppingItems || []).find(c => c.id === shopAmountModalState.customId);
    if (cItem) {
      cItem.amount = val || '1×';
    }
    triggerHaptic(10);
    saveState();
    closeModal();
    renderApp(true);
    showToast('✏️ Menge gespeichert: ' + (val || '1×'), 'success', 1800);
    return;
  }

  if (!profile.shopAmountOverrides || typeof profile.shopAmountOverrides !== 'object' || Array.isArray(profile.shopAmountOverrides)) {
    profile.shopAmountOverrides = {};
  }

  const key = shopAmountModalState.key;
  if (!val || val === shopAmountModalState.calculatedDisplayAmount) {
    delete profile.shopAmountOverrides[key];
    triggerHaptic(10);
    saveState();
    closeModal();
    renderApp(true);
    showToast('↩️ Plan-Menge wiederhergestellt', 'info', 1800);
  } else {
    profile.shopAmountOverrides[key] = val;
    triggerHaptic(10);
    saveState();
    closeModal();
    renderApp(true);
    showToast('✏️ Menge angepasst: ' + val, 'success', 1800);
  }
}

function resetShopAmountFromModal() {
  const profile = getActiveProfile();
  if (!profile || !shopAmountModalState || !shopAmountModalState.key) return;
  if (profile.shopAmountOverrides && typeof profile.shopAmountOverrides === 'object') {
    delete profile.shopAmountOverrides[shopAmountModalState.key];
  }
  triggerHaptic(10);
  saveState();
  closeModal();
  renderApp(true);
  showToast('↩️ Plan-Menge wiederhergestellt', 'info', 1800);
}
