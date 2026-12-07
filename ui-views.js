'use strict';

/*************************************************************************
 * UI-VIEWS: NAVIGATION, TABS (PLANER, EINKAUF, REZEPTE/KI, PROFIL), BOOT
 *************************************************************************/
let armedAction = null;
let armedActionTimer = null;
let armedActionEl = null;
let armedActionOrig = null;
let devTapCount = 0;
let devTapTimer = null;
let undoSnapshot = null;
let undoTimer = null;
let aiChefFeedback = null;
let pendingAllergenAIRecipe = null;
let editingRecipeId = null;
let recipePickerContext = null; // { dayKey, slotId, slotLabel, dayLabel }
let savedRecipeFilterBeforePicker = null;
let pantrySearchQuery = '';
let pantryStatusFilter = 'all'; // 'all' | 'restock' | 'have'

/*************************************************************************
 * 4. UNDO-BALKEN (6 SEKUNDEN RÜCKGÄNGIG, INKL. BLACKLIST & DAYMODES)
 *************************************************************************/
function showUndoBar(label, prevWeekPlan, profileId, prevBlacklistedRecipes, prevDayModes, extraAction, weekOffsetOverride) {
  clearUndoBar();
  undoSnapshot = {
    profileId: profileId,
    weekOffset: getActiveWeekOffset(weekOffsetOverride),
    weekPlan: prevWeekPlan,
    blacklistedRecipes: Array.isArray(prevBlacklistedRecipes) ? prevBlacklistedRecipes : null,
    dayModes: (prevDayModes && typeof prevDayModes === 'object') ? prevDayModes : null
  };

  let bar = document.getElementById('prepflow-undo-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'prepflow-undo-bar';
    bar.className = 'fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 inset-x-3 mx-auto z-40 max-w-md pointer-events-auto';
    document.body.appendChild(bar);
  }

  const extraBtnHtml = (extraAction && extraAction.label && extraAction.onClick)
    ? `<button type="button" onclick="${escHtml(extraAction.onClick)}" class="px-2.5 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 dark:bg-slate-200 dark:hover:bg-slate-300 text-white dark:text-slate-900 text-xs font-extrabold shrink-0">${escHtml(extraAction.label)}</button>`
    : '';

  bar.innerHTML = `
    <div class="flex items-center justify-between gap-2 px-3.5 py-3 rounded-2xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-2xl border border-slate-700/60 dark:border-slate-300 animate-in">
      <span class="text-xs font-bold truncate min-w-0 flex-1">${escHtml(label)}</span>
      <div class="flex items-center gap-1.5 shrink-0">
        ${extraBtnHtml}
        <button type="button" onclick="performUndo()" class="px-3 py-1.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-extrabold shrink-0">
          ↩️ Rückgängig
        </button>
      </div>
    </div>
  `;

  undoTimer = setTimeout(() => {
    clearUndoBar();
  }, 6000);
}

function clearUndoBar() {
  if (undoTimer) {
    clearTimeout(undoTimer);
    undoTimer = null;
  }
  undoSnapshot = null;
  const bar = document.getElementById('prepflow-undo-bar');
  if (bar) bar.remove();
}

function performUndo() {
  if (!undoSnapshot) return;
  const targetProf = appState.profiles.find(p => p.id === undoSnapshot.profileId);
  if (targetProf && undoSnapshot.weekPlan) {
    const targetOff = undoSnapshot.weekOffset === 1 ? 1 : 0;
    setProfileWeekPlan(targetProf, undoSnapshot.weekPlan, targetOff);
    if (Array.isArray(undoSnapshot.blacklistedRecipes)) {
      targetProf.blacklistedRecipes = undoSnapshot.blacklistedRecipes;
    }
    if (undoSnapshot.dayModes && typeof undoSnapshot.dayModes === 'object') {
      setProfileDayModes(targetProf, undoSnapshot.dayModes, targetOff);
    }
    saveState();
    clearUndoBar();
    renderApp(true);
    showToast('↩️ Aktion rückgängig gemacht.', 'info');
  } else {
    clearUndoBar();
  }
}

/*************************************************************************
 * 5. NAVIGATION, THEME, WILLKOMMENS-BANNER & CLEAN-STATE-STARTBILDSCHIRM
 *************************************************************************/
function applyTheme() {
  const isDark = appState.theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  const icon = document.getElementById('theme-icon');
  if (icon) icon.textContent = isDark ? '☀️' : '🌙';
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute('content', isDark ? '#0f172a' : '#059669');
}

function toggleTheme() {
  appState.theme = appState.theme === 'dark' ? 'light' : 'dark';
  saveState();
  applyTheme();
}

function restoreRecipeFilterAfterPicker() {
  if (savedRecipeFilterBeforePicker) {
    appState.recipeFilter = { ...savedRecipeFilterBeforePicker };
    savedRecipeFilterBeforePicker = null;
  }
}

function switchTab(tab) {
  appState.activeTab = tab;
  if (tab !== 'recipes' && recipePickerContext) {
    recipePickerContext = null;
    restoreRecipeFilterAfterPicker();
  }
  clearArmedAction();
  saveState();
  renderApp();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setBoosterMode(mode) {
  if (!appState.booster) appState.booster = { mode: 'supplements', tipIndex: getDayOfYearIndex(), supplementsByDate: {} };
  appState.booster.mode = mode;
  saveState();
  renderApp(true);
}

function nextBoosterTip() {
  if (!appState.booster) appState.booster = { mode: 'supplements', tipIndex: getDayOfYearIndex(), supplementsByDate: {} };
  appState.booster.tipIndex = (appState.booster.tipIndex || 0) + 1;
  saveState();
  renderApp(true);
}

function toggleSupplementCheck(suppId) {
  if (!appState.booster) appState.booster = { mode: 'supplements', tipIndex: getDayOfYearIndex(), supplementsByDate: {} };
  if (!appState.booster.supplementsByDate) appState.booster.supplementsByDate = {};
  const today = getTodayDateKey();
  if (!appState.booster.supplementsByDate[today]) appState.booster.supplementsByDate[today] = {};
  appState.booster.supplementsByDate[today][suppId] = !appState.booster.supplementsByDate[today][suppId];
  triggerHaptic(10);
  saveState();
  renderApp(true);
}

function dismissWelcomeBanner() {
  appState.welcomeBannerDismissed = true;
  saveState();
  renderApp(true);
}

function startFromWelcomeBanner() {
  openSetupWizardModal({ isFirstStart: true, resetOnFinish: true });
}

function startPresetFromCleanState(presetId) {
  const newProf = createProfileFromPreset(presetId, 'REWE');
  renderApp();
  showToast('🎉 Profil "' + newProf.name + '" gestartet!', 'success');
}

function loadDemoDataFromCleanState() {
  restoreDemoSetup();
  closeModal();
  renderApp();
  showToast('🥗 Beispieldaten geladen!', 'info');
}

function renderWelcomeBanner() {
  if (appState.welcomeBannerDismissed) return '';
  return `
    <section class="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-brand-50 to-emerald-50 dark:from-brand-950/60 dark:to-emerald-950/50 border border-brand-200 dark:border-brand-800/70 shadow-sm space-y-2.5">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-xs sm:text-sm font-extrabold text-brand-900 dark:text-brand-200">👋 Willkommen bei PrepFlow!</div>
          <p class="text-[11px] sm:text-xs text-brand-800/90 dark:text-brand-300/90 mt-0.5 leading-relaxed">
            Du siehst gerade Beispiel-Daten (3200 kcal). Klick dich gern um – oder leg in 10 Sekunden dein eigenes Profil an.
          </p>
        </div>
        <button type="button" onclick="dismissWelcomeBanner()" aria-label="Hinweis schließen" class="w-7 h-7 rounded-lg bg-white/80 dark:bg-slate-900/70 text-slate-500 hover:text-slate-800 dark:hover:text-white text-xs font-bold shrink-0">✕</button>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" onclick="startFromWelcomeBanner()" class="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold shadow-sm">
          🚀 Jetzt selbst starten
        </button>
        <button type="button" onclick="dismissWelcomeBanner()" class="px-3 py-2 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-brand-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200">
          Erstmal testen
        </button>
      </div>
    </section>
  `;
}

function renderCleanStartScreen(skipAnim) {
  return `
    <div class="space-y-4 ${skipAnim ? '' : 'animate-in'}">
      <section class="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5">
        <div class="text-center space-y-2">
          <div class="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-brand-500 to-teal-600 flex items-center justify-center text-3xl shadow-md shadow-brand-500/20">
            🥗
          </div>
          <h1 class="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">Frisch gestartet – ganz bei Null!</h1>
          <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Dein Vorrat und Wochenplan sind komplett leer. Wähle eine Vorlage für den 1-Klick-Start oder konfiguriere dein eigenes Profil.
          </p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          ${PROFILE_PRESETS.map(pr => `
            <button type="button" onclick="startPresetFromCleanState('${escJsAttr(pr.id)}')" class="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:border-brand-500 dark:hover:border-brand-500 text-left space-y-1.5 transition active:scale-[0.99]">
              <div class="flex items-center justify-between gap-2">
                <span class="text-2xl leading-none">${pr.icon}</span>
                <span class="text-[11px] font-extrabold px-2 py-0.5 rounded-lg bg-brand-100 dark:bg-brand-950/70 text-brand-700 dark:text-brand-300">${pr.kcalTarget} kcal</span>
              </div>
              <div class="text-sm font-extrabold text-slate-900 dark:text-white">${escHtml(pr.label)}</div>
              <div class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">${escHtml(pr.desc)}</div>
            </button>
          `).join('')}
        </div>

        <div class="flex flex-col sm:flex-row gap-2 pt-1">
          <button type="button" onclick="openNewProfileModal()" class="flex-1 py-3 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-extrabold shadow-sm">
            + Eigenes Profil konfigurieren
          </button>
          <button type="button" onclick="loadDemoDataFromCleanState()" class="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold">
            Beispieldaten laden
          </button>
        </div>
      </section>
    </div>
  `;
}

/*************************************************************************
 * 6. HAUPT-RENDERER
 *************************************************************************/
function updateBadgesAndHeader(profile, shopData) {
  const nameEl = document.getElementById('header-profile-name');
  const metaEl = document.getElementById('header-profile-meta');
  if (!profile) {
    if (nameEl) nameEl.textContent = 'Kein Profil aktiv';
    if (metaEl) metaEl.textContent = 'Tippen zum Anlegen';
  } else {
    if (nameEl) nameEl.textContent = profile.name;
    if (metaEl) metaEl.textContent = (isFitnessModeEnabled(profile) ? (profile.kcalTarget + ' kcal') : 'Frei planen') + ' • ' + profile.supermarket;
  }

  const openCount = profile
    ? shopData.items.filter(it => !(profile.checkedShopping && profile.checkedShopping[it.key])).length
    : 0;
  const dBadge = document.getElementById('desktop-shop-badge');
  const mBadge = document.getElementById('mobile-shop-badge');
  if (dBadge) dBadge.textContent = String(openCount);
  if (mBadge) {
    mBadge.textContent = String(openCount);
    mBadge.style.display = openCount > 0 ? 'flex' : 'none';
  }
}

function renderApp(skipAnim) {
  clearArmedAction();
  applyTheme();
  const profile = getActiveProfile();
  const shopData = buildShoppingList(profile);
  updateBadgesAndHeader(profile, shopData);

  document.querySelectorAll('.tab-btn-desktop').forEach(btn => {
    const active = btn.dataset.tab === appState.activeTab;
    btn.className = 'tab-btn-desktop px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2 ' + (
      active ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
    );
  });
  document.querySelectorAll('.tab-btn-mobile').forEach(btn => {
    const active = btn.dataset.tab === appState.activeTab;
    btn.className = 'tab-btn-mobile relative flex flex-col items-center justify-center gap-0.5 rounded-xl transition min-w-0 ' + (
      active ? 'text-brand-600 dark:text-brand-400' : 'text-slate-500 dark:text-slate-400'
    );
  });

  const container = document.getElementById('app-content');
  if (!container) return;

  if (!profile) {
    if (appState.activeTab === 'recipes') {
      container.innerHTML = renderRecipesTab(null, skipAnim);
    } else if (appState.activeTab === 'profile') {
      container.innerHTML = renderProfileTab(null, skipAnim);
    } else {
      container.innerHTML = renderCleanStartScreen(skipAnim);
    }
    return;
  }

  if (appState.activeTab === 'planner') container.innerHTML = renderPlannerTab(profile, skipAnim);
  else if (appState.activeTab === 'shopping') container.innerHTML = renderShoppingTab(profile, shopData, skipAnim);
  else if (appState.activeTab === 'recipes') container.innerHTML = renderRecipesTab(profile, skipAnim);
  else container.innerHTML = renderProfileTab(profile, skipAnim);
}

/*************************************************************************
 * 7. TAB 1: PLANER (MIT ERSTSTART-BANNER & 📖 WÄHLEN -> PICKER-MODUS)
 *************************************************************************/
function setActiveWeekOffset(offset) {
  const nextOff = offset === 1 ? 1 : 0;
  const prevOff = getActiveWeekOffset();
  const profile = getActiveProfile();
  appState.activeWeekOffset = nextOff;
  if (profile && nextOff === 1) {
    getProfileWeekPlan(profile, 1);
  }
  if (nextOff !== prevOff) {
    appState.selectedDay = nextOff === 1 ? 'mon' : getTodayDayKey();
    if (nextOff === 1 && appState.shopRange === 'custom') {
      const todayIdx = Math.max(0, DAYS.findIndex(d => d.key === getTodayDayKey()));
      const fromTodayKeys = DAYS.slice(todayIdx).map(d => d.key);
      const curKeys = getEffectiveShopDayKeys();
      const wasFromToday = curKeys.length === fromTodayKeys.length && fromTodayKeys.every((k, i) => curKeys[i] === k);
      if (wasFromToday) {
        appState.shopRange = 'all';
        appState.shopCustomDays = DAYS.map(d => d.key);
      }
    }
  }
  triggerHaptic(8);
  saveState();
  renderApp(true);
}

function renderWeekSwitchHtml(weekOffset) {
  const off = getActiveWeekOffset(weekOffset);
  const thisRange = formatWeekDateRange(0);
  const nextRange = formatWeekDateRange(1);
  return `
    <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
      <button type="button" onclick="setActiveWeekOffset(0)" class="py-2 px-2 rounded-lg text-xs font-extrabold transition flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[40px] ${
        off === 0
          ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-400 shadow-sm'
          : 'text-slate-500 dark:text-slate-400'
      }">
        <span>📅 Diese Woche</span>
        <span class="text-[10px] font-semibold opacity-75">${escHtml(thisRange)}</span>
      </button>
      <button type="button" onclick="setActiveWeekOffset(1)" class="py-2 px-2 rounded-lg text-xs font-extrabold transition flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[40px] ${
        off === 1
          ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-400 shadow-sm'
          : 'text-slate-500 dark:text-slate-400'
      }">
        <span>➡️ Nächste Woche</span>
        <span class="text-[10px] font-semibold opacity-75">${escHtml(nextRange)}</span>
      </button>
    </div>
  `;
}

function renderPlannerTab(profile, skipAnim) {
  const weekOffset = getActiveWeekOffset();
  const dayModes = getProfileDayModes(profile, weekOffset);
  const dayKey = appState.selectedDay || (weekOffset === 1 ? 'mon' : getTodayDayKey());
  const todayKey = getTodayDayKey();
  const targets = getDayMacroTargets(profile, dayKey, weekOffset);
  const dayMacros = getDayMacros(profile, dayKey, undefined, weekOffset);
  const pct = (v, m) => Math.min(100, Math.round((v / Math.max(1, m)) * 100));
  const allowedCount = getAllRecipes().filter(r => isRecipeAllowed(r, profile)).length;

  return `
    <div class="space-y-3.5 ${skipAnim ? '' : 'animate-in'}">
      ${renderWelcomeBanner()}

      <section class="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-2.5">
        ${renderWeekSwitchHtml(weekOffset)}

        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <h1 class="text-sm sm:text-base font-extrabold truncate">📅 Wochenplan</h1>
            ${weekOffset === 1 ? '<span class="px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold shrink-0">Nächste Woche</span>' : ''}
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" onclick="toggleShowAllDays()" class="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold min-h-[36px]">
              ${appState.showAllDays ? '1 Tag' : 'Alle 7'}
            </button>
            <button type="button" id="action-btn-remix-week" onclick="openRemixModal('week')" class="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm min-h-[36px] transition">
              🎲 Woche mixen
            </button>
          </div>
        </div>

        <div class="grid grid-cols-7 gap-1 sm:gap-1.5">
          ${DAYS.map(d => {
            const mode = (dayModes && dayModes[d.key]) || 'normal';
            const tm = hasOwn(TIME_MODES, mode) ? TIME_MODES[mode] : TIME_MODES.normal;
            const active = !appState.showAllDays && dayKey === d.key;
            const isToday = weekOffset === 0 && d.key === todayKey;
            const dateStr = formatShortDeDate(getCurrentWeekDateForDayKey(d.key, undefined, weekOffset));
            return `
              <button type="button" onclick="selectDay('${d.key}')" title="${d.label} ${dateStr}: ${tm.label}" class="relative py-2 px-0.5 rounded-xl text-center transition border flex flex-col items-center justify-center gap-0.5 min-h-[54px] active:scale-95 ${
                active
                  ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                  : (mode === 'out'
                      ? 'bg-slate-100/90 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 border-slate-200/70 dark:border-slate-800'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200/70 dark:border-slate-700/70')
              }">
                <span class="text-xs font-extrabold leading-none">${d.short}</span>
                ${weekOffset === 1 ? `<span class="text-[9px] font-semibold leading-none ${active ? 'text-brand-100' : 'text-slate-400 dark:text-slate-500'}">${dateStr}</span>` : ''}
                <span class="text-xs leading-none mt-0.5">${tm.icon}</span>
                ${isToday ? `<span title="Heute" class="absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${active ? 'bg-white' : 'bg-brand-500'}"></span>` : ''}
              </button>
            `;
          }).join('')}
        </div>
      </section>

      ${allowedCount === 0 ? `
        <section class="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 space-y-2 text-xs">
          <div class="font-extrabold text-red-700 dark:text-red-300 text-sm">⚠️ Keine passenden Rezepte durch aktive Filter</div>
          <p class="text-red-700/90 dark:text-red-300/90">Deine Kombination aus Allergien, Zutaten-Blacklist und ausgeblendeten Rezepten schließt aktuell alle Rezepte aus.</p>
          <button type="button" onclick="appState.activeTab='profile'; appState.profileSubTab='settings'; appState.advancedProfileOpen=true; saveState(); renderApp();" class="px-3.5 py-2 rounded-xl bg-red-600 text-white font-bold">
            Filter &amp; Allergien anpassen →
          </button>
        </section>
      ` : ''}

      ${!appState.showAllDays ? renderSingleDayView(profile, dayKey, dayMacros, targets, pct, allowedCount) : renderAllDaysView(profile)}

      ${renderBoosterCard(profile)}
    </div>
  `;
}

function renderSingleDayView(profile, dayKey, dayMacros, targets, pct, allowedCount) {
  const weekOffset = getActiveWeekOffset();
  const dayObj = DAYS.find(d => d.key === dayKey) || DAYS[0];
  const isToday = weekOffset === 0 && dayKey === getTodayDayKey();
  const dayDateStr = formatShortDeDate(getCurrentWeekDateForDayKey(dayKey, undefined, weekOffset));
  const dayModes = getProfileDayModes(profile, weekOffset);
  const mode = (dayModes && dayModes[dayKey]) || 'normal';
  const tm = hasOwn(TIME_MODES, mode) ? TIME_MODES[mode] : TIME_MODES.normal;
  const weekPlan = getProfileWeekPlan(profile, weekOffset);
  const meals = (weekPlan && weekPlan[dayKey]) || [];
  const fitnessOn = isFitnessModeEnabled(profile);
  const fmtNum = (n) => Number(n || 0).toLocaleString('de-DE');

  return `
    <section class="bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <h2 class="text-base font-extrabold">${dayObj.label}${weekOffset === 1 ? (', ' + escHtml(dayDateStr)) : ''}</h2>
          ${isToday ? '<span class="px-2 py-0.5 rounded-full bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-brand-300 text-[10px] font-extrabold">Heute</span>' : ''}
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" onclick="openDayTimeModeModal('${dayKey}')" class="px-2.5 py-1.5 rounded-xl text-xs font-bold border transition active:scale-95 min-h-[36px] ${tm.color}">
            ${tm.icon} ${tm.label} <span class="opacity-70">▾</span>
          </button>
          ${mode !== 'out' && meals.length > 0 ? `
            <button type="button" id="action-btn-remix-day" onclick="openRemixModal('day', '${dayKey}')" class="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold transition min-h-[36px]" title="Tag neu würfeln (fixierte bleiben)">
              🎲 Tag
            </button>
          ` : ''}
        </div>
      </div>

      ${mode === 'out' ? `
        <div class="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-center space-y-1.5">
          <div class="text-3xl">🍽️</div>
          <div class="text-sm font-extrabold">Ganzer Tag Auswärts / Frei</div>
          <p class="text-xs text-slate-500 dark:text-slate-400">Für ${dayObj.label} wird nichts auf die Einkaufsliste gesetzt.</p>
        </div>
      ` : (meals.length === 0 ? `
        <div class="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-center space-y-3">
          <div class="text-3xl">📅</div>
          <div class="text-sm font-extrabold">Noch keine Mahlzeiten für ${dayObj.label}</div>
          <p class="text-xs text-slate-500 dark:text-slate-400">${allowedCount === 0 ? 'Bitte passe zuerst deine Allergien/Blacklist an.' : 'Starte mit einem Tipp deinen neuen Wochenplan.'}</p>
          ${allowedCount > 0 ? `<button type="button" onclick="executeRemixWeek()" class="px-4 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold shadow-sm">✨ Woche jetzt planen</button>` : ''}
        </div>
      ` : `
        ${fitnessOn ? `
          <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
            <div class="flex items-baseline justify-between gap-2">
              <div class="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                ${fmtNum(dayMacros.kcal)} <span class="font-semibold text-slate-500 dark:text-slate-400">/ ${fmtNum(targets.kcal)} kcal</span>
              </div>
              ${targets.deductedKcal > 0
                ? `<span class="text-[11px] font-bold text-amber-700 dark:text-amber-300">🍽️ −${fmtNum(targets.deductedKcal)} Puffer · ${targets.kcal > 0 ? pct(dayMacros.kcal, targets.kcal) : 0} %</span>`
                : `<span class="text-[11px] font-bold text-brand-700 dark:text-brand-300">${targets.kcal > 0 ? pct(dayMacros.kcal, targets.kcal) : 0} %</span>`
              }
            </div>
            <div class="w-full h-2 rounded-full bg-slate-200/80 dark:bg-slate-700 overflow-hidden">
              <div class="h-full bg-gradient-to-r from-brand-500 to-emerald-500 rounded-full transition-all duration-300" style="width:${targets.kcal > 0 ? pct(dayMacros.kcal, targets.kcal) : 0}%"></div>
            </div>
            <div class="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
              <span><strong class="text-emerald-700 dark:text-emerald-400">P</strong> ${dayMacros.protein}/${targets.protein}g</span>
              <span><strong class="text-amber-700 dark:text-amber-400">C</strong> ${dayMacros.carbs}/${targets.carbs}g</span>
              <span><strong class="text-indigo-700 dark:text-indigo-400">F</strong> ${dayMacros.fat}/${targets.fat}g</span>
            </div>
          </div>
        ` : ''}

        <div class="space-y-2.5">
          ${meals.map((m, idx) => renderMealCard(profile, dayKey, m, idx)).join('')}
        </div>
      `)}
    </section>
  `;
}

function renderMealCard(profile, dayKey, meal, idx) {
  if (meal.isOut) {
    return `
      <article class="p-3.5 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="text-[11px] font-bold text-slate-500 dark:text-slate-400">${escHtml(meal.slotLabel)}</div>
          <div class="text-xs sm:text-sm font-extrabold text-slate-600 dark:text-slate-300">🍽️ Auswärts / Mensa (nicht auf Einkaufsliste)</div>
        </div>
        <button type="button" onclick="toggleMealOut('${dayKey}', ${idx})" class="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold shrink-0 min-h-[40px]">
          ↩️ Doch kochen
        </button>
      </article>
    `;
  }

  const r = getRecipeById(meal.recipeId);
  if (!r) return '';
  const sc = getScaledRecipeMacros(r, meal.multiplier);
  const isFav = (profile.favorites || []).includes(r.id);
  const eaten = !!meal.eaten;
  const locked = !!meal.isLocked;
  const fitnessOn = isFitnessModeEnabled(profile);
  const cookMult = meal.isDoublePrep ? (meal.multiplier * 2) : meal.multiplier;
  const allergenConflicts = getRecipeAllergenConflicts(r, profile);
  const safeId = escJsAttr(r.id);

  return `
    <article class="p-3.5 rounded-2xl border transition space-y-3 ${
      eaten
        ? 'border-emerald-300/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 opacity-80'
        : (allergenConflicts.length
            ? 'border-red-300 dark:border-red-800 bg-red-50/30 dark:bg-red-950/20'
            : (locked
                ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/25 dark:bg-amber-950/15'
                : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'))
    }">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 flex-1 cursor-pointer" onclick="openRecipeModal('${safeId}', ${Number(cookMult) || 1}, ${!!meal.isDoublePrep})">
          <div class="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span class="text-brand-600 dark:text-brand-400">${escHtml(meal.slotLabel)}</span>
            <span>•</span>
            <span>⏱️ ${r.prepMinutes} Min</span>
            <span>•</span>
            <span class="text-brand-600 dark:text-brand-400">Rezept ›</span>
            ${meal.isDoublePrep ? '<span class="px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300">🍱 +Morgen</span>' : ''}
            ${meal.fromPrevDayPrep ? '<span class="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">♻️ Reste von gestern</span>' : ''}
            ${allergenConflicts.length ? `<span class="px-1.5 py-0.5 rounded-md bg-red-600 text-white">⚠️ ${escHtml(allergenConflicts.join(', '))}</span>` : ''}
          </div>
          <h3 class="text-sm sm:text-base font-extrabold leading-snug mt-0.5 break-words ${eaten ? 'line-through text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white'}">${escHtml(r.name)}${getRecipeNote(r.id) ? ' <span title="Eigene Notiz vorhanden" class="inline-block text-xs align-baseline">📝</span>' : ''}</h3>
          ${fitnessOn ? `
            <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              <strong>${sc.kcal} kcal</strong> • ${sc.protein}g P • ${sc.carbs}g C • ${sc.fat}g F
            </div>
          ` : ''}
        </div>
        <button type="button" onclick="event.stopPropagation(); toggleFavorite('${safeId}')" title="${isFav ? 'Aus Favoriten entfernen' : 'Als Favorit merken'}" aria-label="Favorit umschalten" class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition active:scale-90 ${
          isFav ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-700/60'
        }">${isFav ? '❤️' : '🤍'}</button>
      </div>

      <div class="flex items-center gap-1.5 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
        <button type="button" onclick="toggleMealEaten('${dayKey}', ${idx})" aria-label="${eaten ? 'Als nicht gegessen markieren' : 'Als gegessen markieren'}" title="${eaten ? 'Gegessen' : 'Als gegessen abhaken'}" class="w-10 h-10 rounded-xl border text-sm font-extrabold flex items-center justify-center shrink-0 transition active:scale-95 ${
          eaten ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
        }">${eaten ? '✅' : '○'}</button>

        <div class="inline-flex items-center rounded-xl border bg-white dark:bg-slate-900 overflow-hidden min-h-[40px] shrink-0 ${
          locked ? 'border-amber-400 dark:border-amber-600' : 'border-slate-200 dark:border-slate-700'
        }">
          <button type="button" onclick="stepMealPortion('${dayKey}', ${idx}, -1)" aria-label="Portion verringern" class="w-9 h-10 flex items-center justify-center text-sm font-extrabold hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition">−</button>
          <span class="px-1.5 text-xs font-extrabold text-brand-700 dark:text-brand-300 select-none whitespace-nowrap">${String(meal.multiplier).replace('.', ',')}×${(fitnessOn && locked) ? ' 🔒' : ''}</span>
          <button type="button" onclick="stepMealPortion('${dayKey}', ${idx}, 1)" aria-label="Portion erhöhen" class="w-9 h-10 flex items-center justify-center text-sm font-extrabold hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition">+</button>
        </div>

        <button type="button" onclick="openSwapModal('${dayKey}', ${idx})" class="flex-1 min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-brand-400 text-xs font-bold flex items-center justify-center gap-1 transition active:scale-[0.98]">
          <span>🔄</span><span>Tauschen</span>
        </button>

        <button type="button" onclick="openMealActionsModal('${dayKey}', ${idx})" aria-label="Weitere Aktionen" title="Weitere Aktionen" class="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-400 text-base font-extrabold flex items-center justify-center shrink-0 transition active:scale-95">
          ⋯
        </button>
      </div>
    </article>
  `;
}

function renderAllDaysView(profile) {
  const weekOffset = getActiveWeekOffset();
  const todayKey = getTodayDayKey();
  const fitnessOn = isFitnessModeEnabled(profile);
  const dayModes = getProfileDayModes(profile, weekOffset);
  const weekPlan = getProfileWeekPlan(profile, weekOffset);
  return `
    <div class="space-y-3">
      ${DAYS.map(d => {
        const mode = (dayModes && dayModes[d.key]) || 'normal';
        const tm = hasOwn(TIME_MODES, mode) ? TIME_MODES[mode] : TIME_MODES.normal;
        const meals = (weekPlan && weekPlan[d.key]) || [];
        const macros = getDayMacros(profile, d.key, undefined, weekOffset);
        const isToday = weekOffset === 0 && d.key === todayKey;
        const dateStr = formatShortDeDate(getCurrentWeekDateForDayKey(d.key, undefined, weekOffset));
        return `
          <section class="bg-white dark:bg-slate-900 rounded-2xl p-3.5 border ${isToday ? 'border-brand-400 dark:border-brand-700' : 'border-slate-200/80 dark:border-slate-800'} shadow-sm space-y-2">
            <div class="flex items-center justify-between gap-2">
              <button type="button" onclick="selectDay('${d.key}')" class="text-sm font-extrabold hover:text-brand-600 flex items-center gap-1.5">
                ${d.label}${weekOffset === 1 ? (', ' + escHtml(dateStr)) : ''} ${isToday ? '<span class="text-[10px] px-1.5 py-0.5 rounded-full bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-brand-300">Heute</span>' : ''}
              </button>
              <div class="flex items-center gap-2 text-[11px]">
                ${(fitnessOn && mode !== 'out' && meals.length) ? `<span class="font-bold text-slate-500 dark:text-slate-400">${macros.kcal} kcal • ${macros.protein}g P</span>` : ''}
                <span class="px-2 py-0.5 rounded-lg font-bold border ${tm.color}">${tm.icon} ${tm.short}</span>
              </div>
            </div>
            ${mode === 'out'
              ? `<div class="text-xs text-slate-500 dark:text-slate-400">🍽️ Auswärts / Frei</div>`
              : (!meals.length
                  ? `<div class="text-xs text-slate-500 dark:text-slate-400">Noch nicht geplant</div>`
                  : `<div class="divide-y divide-slate-100 dark:divide-slate-800">
                      ${meals.map(m => {
                        if (m.isOut) {
                          return `<div class="py-1.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400"><span><strong>${escHtml(m.slotLabel)}:</strong> 🍽️ Auswärts</span></div>`;
                        }
                        const r = getRecipeById(m.recipeId);
                        if (!r) return '';
                        const cookMult = m.isDoublePrep ? (m.multiplier * 2) : m.multiplier;
                        return `
                          <div onclick="openRecipeModal('${escJsAttr(r.id)}', ${Number(cookMult) || 1}, ${!!m.isDoublePrep})" class="py-1.5 flex items-center justify-between gap-2 cursor-pointer text-xs">
                            <span class="truncate ${m.eaten ? 'line-through text-slate-500 dark:text-slate-400' : ''}"><strong class="text-brand-600 dark:text-brand-400">${escHtml(m.slotLabel)}:</strong> ${m.isLocked ? '🔒 ' : ''}${escHtml(r.name)}</span>
                            <span class="text-slate-500 dark:text-slate-400 shrink-0">${r.prepMinutes}m</span>
                          </div>
                        `;
                      }).join('')}
                    </div>`)
            }
          </section>
        `;
      }).join('')}
    </div>
  `;
}

function renderBoosterCard(profile) {
  const b = appState.booster || { mode: 'supplements', tipIndex: getDayOfYearIndex(), supplementsByDate: {} };
  const mode = b.mode || 'supplements';
  const today = getTodayDateKey();
  const todaySupp = (b.supplementsByDate && b.supplementsByDate[today]) || {};
  const streak = computeSupplementStreak();
  const funFact = BOOSTER_FUN_FACTS[(b.tipIndex || 0) % BOOSTER_FUN_FACTS.length];
  const nutTip = BOOSTER_NUTRITION_TIPS[(b.tipIndex || 0) % BOOSTER_NUTRITION_TIPS.length];

  return `
    <section class="rounded-2xl p-4 bg-gradient-to-br from-brand-50 via-teal-50/80 to-emerald-50 dark:from-brand-950/60 dark:via-slate-900 dark:to-teal-950/50 border border-brand-200/80 dark:border-brand-800/60 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1 bg-white/80 dark:bg-slate-900/80 p-1 rounded-xl border border-brand-200/60 dark:border-slate-700/80">
          <button type="button" onclick="setBoosterMode('supplements')" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${mode === 'supplements' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'}">💊 Check</button>
          <button type="button" onclick="setBoosterMode('funfact')" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${mode === 'funfact' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'}">🌱 Fun-Fact</button>
          <button type="button" onclick="setBoosterMode('tip')" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${mode === 'tip' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'}">🧠 Tipp</button>
        </div>
        <div>
          ${mode === 'supplements'
            ? `<span class="text-[11px] font-extrabold px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">🔥 ${streak} ${streak === 1 ? 'Tag' : 'Tage'} Streak</span>`
            : `<button type="button" onclick="nextBoosterTip()" class="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-white/90 dark:bg-slate-800 border border-brand-200 dark:border-slate-700 text-brand-700 dark:text-brand-300">Nächster Tipp →</button>`
          }
        </div>
      </div>

      ${mode === 'supplements' ? `
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          ${SUPPLEMENTS_CONFIG.map(s => {
            const done = !!todaySupp[s.id];
            return `
              <button type="button" onclick="toggleSupplementCheck('${escJsAttr(s.id)}')" class="flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition min-h-[44px] ${
                done
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-white/85 dark:bg-slate-900/80 border-brand-200/60 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }">
                <span class="text-base leading-none">${done ? '✅' : s.icon}</span>
                <span class="text-xs font-bold leading-tight">${escHtml(s.label)}</span>
              </button>
            `;
          }).join('')}
        </div>
      ` : ''}

      ${mode === 'funfact' ? `
        <div class="flex items-start gap-3">
          <span class="text-2xl shrink-0">🌱</span>
          <div class="text-xs leading-relaxed">
            <div class="font-extrabold text-brand-900 dark:text-brand-200">${escHtml(funFact.title)}</div>
            <p class="text-brand-800/90 dark:text-brand-300/90 mt-0.5">${escHtml(funFact.text)}</p>
          </div>
        </div>
      ` : ''}

      ${mode === 'tip' ? `
        <div class="flex items-start gap-3">
          <span class="text-2xl shrink-0">🧬</span>
          <div class="text-xs leading-relaxed">
            <div class="font-extrabold text-brand-900 dark:text-brand-200">${escHtml(nutTip.title)}</div>
            <p class="text-brand-800/90 dark:text-brand-300/90 mt-0.5">${escHtml(nutTip.text)}</p>
          </div>
        </div>
      ` : ''}
    </section>
  `;
}

/*************************************************************************
 * 8. ZWEI-WEGE-VERBINDUNG: REZEPTE ↔ WOCHENPLAN (MIT ALLERGIE-WARNUNG)
 *************************************************************************/
function startRecipePickerForSlot(dayKey, slotId, slotLabel) {
  const dayObj = DAYS.find(d => d.key === dayKey) || DAYS[0];
  const slotDef = MEAL_SLOT_DEFS.find(s => s.id === slotId);

  if (!savedRecipeFilterBeforePicker) {
    savedRecipeFilterBeforePicker = { ...(appState.recipeFilter || { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false }) };
  }

  appState.recipeFilter = {
    search: '',
    category: (slotDef && slotDef.category) ? slotDef.category : 'all',
    cuisine: 'all',
    time: 'all',
    favOnly: false,
    pantryReadyOnly: false
  };

  recipePickerContext = {
    dayKey: dayKey,
    slotId: slotId,
    slotLabel: slotLabel || 'Mahlzeit',
    dayLabel: dayObj.label
  };
  appState.activeTab = 'recipes';
  appState.recipeSubTab = 'db';
  saveState();
  renderApp();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelRecipePickerMode() {
  const targetDay = recipePickerContext ? recipePickerContext.dayKey : appState.selectedDay;
  recipePickerContext = null;
  restoreRecipeFilterAfterPicker();
  appState.activeTab = 'planner';
  if (targetDay) appState.selectedDay = targetDay;
  saveState();
  renderApp(true);
}

function applyPickedRecipeToSlot(recipeId, forceIgnoreAllergy, customMultiplier) {
  if (!recipePickerContext) return;
  const profile = getActiveProfile();
  const rec = getRecipeById(recipeId);
  if (!profile || !rec) return;

  const hasCustom = isFinite(Number(customMultiplier)) && Number(customMultiplier) > 0;
  const customArg = hasCustom ? Number(customMultiplier) : 'null';

  const conflicts = getRecipeAllergenConflicts(rec, profile);
  if (conflicts.length && !forceIgnoreAllergy) {
    openModal(`
      <div class="p-5 space-y-4">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-base font-extrabold text-red-600 dark:text-red-400">⚠️ Allergie-Warnung</h2>
          <button type="button" onclick="closeModal()" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold">✕</button>
        </div>
        <div class="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs leading-relaxed text-red-800 dark:text-red-200">
          <strong>${escHtml(rec.name)}</strong> enthält ausgeschlossene Allergene: <strong>${escHtml(conflicts.join(', '))}</strong>. Möchtest du es trotzdem für ${escHtml(recipePickerContext.dayLabel)} (${escHtml(recipePickerContext.slotLabel)}) übernehmen?
        </div>
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">Abbrechen</button>
          <button type="button" onclick="closeModal(); applyPickedRecipeToSlot('${escJsAttr(recipeId)}', true, ${customArg})" class="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold">Trotzdem übernehmen</button>
        </div>
      </div>
    `);
    return;
  }

  const ctx = { ...recipePickerContext };
  const activeOff = getActiveWeekOffset();
  const prevPlan = JSON.parse(JSON.stringify(getProfileWeekPlan(profile, activeOff)));
  const prevModes = JSON.parse(JSON.stringify(getProfileDayModes(profile, activeOff) || {}));
  const opts = hasCustom ? { multiplier: Number(customMultiplier), isLocked: true } : undefined;
  const res = assignRecipeToWeekSlot(profile, ctx.dayKey, ctx.slotId, recipeId, undefined, opts);
  if (!res.ok) {
    showToast(res.reason || 'Konnte nicht übernommen werden.', 'error');
    return;
  }

  recipePickerContext = null;
  restoreRecipeFilterAfterPicker();
  appState.activeTab = 'planner';
  appState.selectedDay = ctx.dayKey;
  appState.showAllDays = false;
  saveState();
  renderApp(true);
  showUndoBar('Am ' + res.dayLabel + ' (' + res.slotLabel + ') eingeplant', prevPlan, profile.id, null, prevModes);
}

/*************************************************************************
 * 9. PLANER-AKTIONEN (TAG-MODUS, TAUSCH, LOCK, AUSWÄRTS, FAV, BLOCK)
 *************************************************************************/
function setDayMode(dayKey, mode) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const modes = getProfileDayModes(profile, off);
  const plan = getProfileWeekPlan(profile, off);
  modes[dayKey] = mode;
  plan[dayKey] = buildDayPlanForProfile(profile, dayKey, getAllRecipes(), false, true, undefined, undefined, undefined, off);
  syncMealPrepAfterDayChange(profile, dayKey, off);
  pruneOrphanedShoppingChecks(profile);
  saveState();
  renderApp(true);
}

function cycleDayMode(dayKey) {
  const order = ['normal', 'quick', 'long', 'out'];
  const profile = getActiveProfile();
  if (!profile) return;
  const modes = getProfileDayModes(profile);
  const cur = (modes && modes[dayKey]) || 'normal';
  const next = order[(order.indexOf(cur) + 1) % order.length];
  setDayMode(dayKey, next);
  showToast(DAYS.find(d => d.key === dayKey).label + ': ' + TIME_MODES[next].icon + ' ' + TIME_MODES[next].label, 'info');
}

function selectDay(dayKey) {
  appState.selectedDay = dayKey;
  appState.showAllDays = false;
  saveState();
  renderApp(true);
}

function toggleShowAllDays() {
  appState.showAllDays = !appState.showAllDays;
  saveState();
  renderApp(true);
}

function executeRemixWeek(pantryMode) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const pMode = ['any', 'prefer', 'strict'].includes(pantryMode)
    ? pantryMode
    : (['any', 'prefer', 'strict'].includes(appState.plannerPantryMode) ? appState.plannerPantryMode : 'any');
  const stats = { readyCount: 0, fallbackCount: 0 };

  const rebuilt = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, pMode, stats, off);
  setProfileWeekPlan(profile, rebuilt, off);
  if (off === 0) {
    profile.checkedShopping = {};
    profile.shopSyncMeta = {};
    profile.shopForceBuy = {};
    profile.shopAmountOverrides = {};
  } else {
    pruneOrphanedShoppingChecks(profile);
  }
  saveState();
  renderApp(true);

  if (pMode === 'strict' && stats.fallbackCount > 0) {
    showToast('🥫 Gewürfelt: ' + stats.readyCount + ' aus Vorrat, ' + stats.fallbackCount + ' mit wenig Nachkaufen ergänzt', 'info', 3600);
  } else if (pMode === 'strict') {
    showToast('🔒 Woche komplett aus dem Vorrat gemixt (' + stats.readyCount + ' Gerichte)!', 'success');
  } else if (pMode === 'prefer') {
    showToast('🥫 Woche mit Vorrats-Fokus neu gemixt (🔒 blieben erhalten)!', 'success');
  } else {
    showToast('✨ Woche neu gemixt (fixierte 🔒 blieben erhalten)!', 'success');
  }
}

function executeRemixDay(dayKey, pantryMode) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const plan = getProfileWeekPlan(profile, off);
  const pMode = ['any', 'prefer', 'strict'].includes(pantryMode)
    ? pantryMode
    : (['any', 'prefer', 'strict'].includes(appState.plannerPantryMode) ? appState.plannerPantryMode : 'any');
  const stats = { readyCount: 0, fallbackCount: 0 };

  plan[dayKey] = buildDayPlanForProfile(profile, dayKey, getAllRecipes(), false, true, new Set(), pMode, stats, off);
  syncMealPrepAfterDayChange(profile, dayKey, off);
  pruneOrphanedShoppingChecks(profile);
  saveState();
  renderApp(true);

  const dObj = DAYS.find(d => d.key === dayKey);
  const dLabel = dObj ? dObj.label : 'Tag';
  if (pMode === 'strict' && stats.fallbackCount > 0) {
    showToast('🥫 Gewürfelt: ' + stats.readyCount + ' aus Vorrat, ' + stats.fallbackCount + ' mit wenig Nachkaufen ergänzt', 'info', 3600);
  } else if (pMode === 'strict') {
    showToast('🔒 ' + dLabel + ' komplett aus dem Vorrat gewürfelt!', 'success');
  } else if (pMode === 'prefer') {
    showToast('🥫 ' + dLabel + ' mit Vorrats-Fokus neu gewürfelt!', 'success');
  } else {
    showToast('🎲 ' + dLabel + ' neu gewürfelt (🔒 blieben erhalten)!', 'success');
  }
}

function swapMeal(dayKey, mealIdx, forceQuick) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const prevPlan = JSON.parse(JSON.stringify(getProfileWeekPlan(profile, off)));
  const newRec = swapMealOnProfile(profile, dayKey, mealIdx, undefined, !!forceQuick, off);
  closeModal();
  if (newRec) {
    saveState();
    renderApp(true);
    showUndoBar((forceQuick ? '⚡ Schnell-Tausch: ' : '🔄 Getauscht: ') + newRec.name, prevPlan, profile.id, null, null, null, off);
  } else {
    showToast('Kein alternatives Rezept mit aktuellen Filtern gefunden.', 'info');
  }
}

function toggleMealOut(dayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const plan = getProfileWeekPlan(profile, off);
  const meals = (plan && plan[dayKey]) || [];
  const meal = meals[mealIdx];
  if (!meal) return;

  const prevPlan = JSON.parse(JSON.stringify(plan));
  meal.isOut = !meal.isOut;
  if (meal.isOut) {
    meal.isDoublePrep = false;
    meal.eaten = false;
  }
  rebalanceDayPortionsForProfile(profile, dayKey, undefined, off);
  syncMealPrepAfterDayChange(profile, dayKey, off);
  pruneOrphanedShoppingChecks(profile);
  saveState();
  renderApp(true);
  if (meal.isOut) {
    showUndoBar('🍽️ ' + meal.slotLabel + ' weggelassen (Auswärts)', prevPlan, profile.id, null, null, null, off);
  } else {
    showToast('🍳 ' + meal.slotLabel + ' wieder im Plan.', 'info');
  }
}

function stepMealPortion(dayKey, mealIdx, direction) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const plan = getProfileWeekPlan(profile, off);
  const meals = (plan && plan[dayKey]) || [];
  const meal = meals[mealIdx];
  if (!meal || meal.isOut) return;

  const prevPlan = JSON.parse(JSON.stringify(plan));
  const res = stepMealPortionOnProfile(profile, dayKey, mealIdx, direction, undefined, off);
  if (!res.ok) {
    showToast(res.reason || 'Portion kann nicht weiter geändert werden.', 'info', 1600);
    return;
  }
  triggerHaptic(10);
  saveState();
  renderApp(true);
  const multStr = String(res.multiplier).replace('.', ',') + '×';
  const suffix = isFitnessModeEnabled(profile) ? ' (Tag ausbalanciert)' : ' (Einkaufsliste aktualisiert)';
  showUndoBar(meal.slotLabel + ' auf ' + multStr + suffix, prevPlan, profile.id, null, null, null, off);
}

function setMealFullPortion(dayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const plan = getProfileWeekPlan(profile, off);
  const meals = (plan && plan[dayKey]) || [];
  const meal = meals[mealIdx];
  if (!meal || meal.isOut) return;

  const prevPlan = JSON.parse(JSON.stringify(plan));
  if (meal.isLocked && meal.multiplier === 1) {
    meal.isLocked = false;
    rebalanceDayPortionsForProfile(profile, dayKey, undefined, off);
    syncMealPrepAfterDayChange(profile, dayKey, off);
    triggerHaptic(10);
    saveState();
    renderApp(true);
    showUndoBar('🔓 ' + meal.slotLabel + ' wieder automatisch skaliert', prevPlan, profile.id, null, null, null, off);
    return;
  }

  const res = setMealPortionOnProfile(profile, dayKey, mealIdx, 1, true, undefined, off);
  if (!res.ok) {
    showToast(res.reason || 'Portion konnte nicht geändert werden.', 'info');
    return;
  }
  triggerHaptic(12);
  saveState();
  renderApp(true);
  showUndoBar('🍽️ ' + meal.slotLabel + ' auf 1× fixiert & Tag ausbalanciert', prevPlan, profile.id, null, null, null, off);
}

function toggleMealLock(dayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const plan = getProfileWeekPlan(profile, off);
  const meals = (plan && plan[dayKey]) || [];
  if (!meals[mealIdx]) return;
  meals[mealIdx].isLocked = !meals[mealIdx].isLocked;
  if (!meals[mealIdx].isLocked) {
    rebalanceDayPortionsForProfile(profile, dayKey, undefined, off);
  }
  triggerHaptic(10);
  saveState();
  renderApp(true);
  showToast(meals[mealIdx].isLocked ? '🔒 Mahlzeit & Portion fixiert (bleiben beim Neu-Mixen).' : '🔓 Fixierung gelöst & Tag ausbalanciert.', 'info');
}

function toggleMealEaten(dayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const plan = getProfileWeekPlan(profile, off);
  const meals = (plan && plan[dayKey]) || [];
  if (!meals[mealIdx]) return;
  meals[mealIdx].eaten = !meals[mealIdx].eaten;
  triggerHaptic(10);
  saveState();
  renderApp(true);
}

function toggleMealPrep(dayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const prevPlan = JSON.parse(JSON.stringify(getProfileWeekPlan(profile, off)));
  const res = toggleMealPrepOnProfile(profile, dayKey, mealIdx, undefined, off);
  if (!res.ok) {
    showToast(res.reason, 'info');
    return;
  }
  saveState();
  renderApp(true);
  showUndoBar(
    res.active ? ('🍱 2× Prep für ' + res.nextDayLabel + ' aktiviert') : 'Meal-Prep deaktiviert',
    prevPlan,
    profile.id,
    null,
    null,
    null,
    off
  );
}

function toggleFavorite(recipeId) {
  const profile = getActiveProfile();
  if (!profile) {
    showToast('Bitte leg zuerst ein Profil an, um Favoriten zu speichern.', 'info');
    return;
  }
  const idx = profile.favorites.indexOf(recipeId);
  triggerHaptic(10);
  if (idx >= 0) {
    profile.favorites.splice(idx, 1);
    showToast('Aus Favoriten entfernt.', 'info');
  } else {
    profile.favorites.push(recipeId);
    showToast('❤️ Als Favorit gespeichert!', 'success');
  }
  saveState();
  if (appState.activeTab === 'recipes' && appState.recipeSubTab === 'db') {
    refreshRecipeDbGrid();
  } else {
    renderApp(true);
  }
}

function blockRecipe(recipeId, dayKey, mealIdx) {
  const profile = getActiveProfile();
  if (!profile) return;
  const off = getActiveWeekOffset();
  const plan = getProfileWeekPlan(profile, off);
  const prevPlan = JSON.parse(JSON.stringify(plan));
  const prevBlacklist = [...(profile.blacklistedRecipes || [])];
  if (!profile.blacklistedRecipes.includes(recipeId)) {
    profile.blacklistedRecipes.push(recipeId);
  }
  if (dayKey !== undefined && mealIdx !== undefined) {
    const swapped = swapMealOnProfile(profile, dayKey, mealIdx, undefined, false, off);
    if (!swapped && plan[dayKey]) {
      plan[dayKey].splice(mealIdx, 1);
      syncMealPrepAfterDayChange(profile, dayKey, off);
    }
  }
  saveState();
  renderApp(true);
  showUndoBar('🚫 Rezept ausgeblendet', prevPlan, profile.id, prevBlacklist, null, null, off);
}

function unblockRecipe(recipeId) {
  const profile = getActiveProfile();
  if (!profile) return;
  profile.blacklistedRecipes = profile.blacklistedRecipes.filter(id => id !== recipeId);
  saveState();
  if (appState.activeTab === 'recipes' && appState.recipeSubTab === 'db') {
    refreshRecipeDbGrid();
  } else {
    renderApp(true);
  }
  showToast('Rezept wieder freigegeben.', 'success');
}

/*************************************************************************
 * 10. TAB 2: EINKAUFSLISTE (ZEITRAUM-SWITCHER, SOFORT-SYNC, IM-WAGEN-SCHUTZ)
 *************************************************************************/
function setShopRange(rangeKey) {
  if (!hasOwn(SHOP_RANGES, rangeKey)) return;
  appState.shopRange = rangeKey;
  appState.shopCustomDays = SHOP_RANGES[rangeKey].days.slice();
  saveState();
  renderApp(true);
}

function setShopRangeFromToday() {
  const todayKey = getTodayDayKey();
  const idx = DAYS.findIndex(d => d.key === todayKey);
  const startIdx = idx >= 0 ? idx : 0;
  appState.shopRange = 'custom';
  appState.shopCustomDays = DAYS.slice(startIdx).map(d => d.key);
  saveState();
  renderApp(true);
}

function toggleShopDay(dayKey) {
  if (!DAYS.some(d => d.key === dayKey)) return;
  const current = getEffectiveShopDayKeys();
  const set = new Set(current);
  if (set.has(dayKey)) {
    if (set.size <= 1) {
      showToast('Mindestens 1 Tag muss gewählt bleiben.', 'info', 1800);
      return;
    }
    set.delete(dayKey);
  } else {
    set.add(dayKey);
  }
  const ordered = DAYS.map(d => d.key).filter(k => set.has(k));
  appState.shopRange = 'custom';
  appState.shopCustomDays = ordered;
  triggerHaptic(8);
  saveState();
  renderApp(true);
}

function formatShopDaysTransparencyText(activeDayKeys, countedMealsCount, weekOffset) {
  const off = getActiveWeekOffset(weekOffset);
  const keys = Array.isArray(activeDayKeys) ? activeDayKeys : [];
  const mealWord = countedMealsCount === 1 ? 'Gericht' : 'Gerichte';
  if (keys.length === 0) {
    return '📅 Kein Tag gewählt – tippe oben auf mindestens einen Wochentag';
  }
  if (keys.length === 7) {
    const monDate = formatShortDeDate(getCurrentWeekDateForDayKey('mon', undefined, off));
    const sunDate = formatShortDeDate(getCurrentWeekDateForDayKey('sun', undefined, off));
    return '📅 ' + (off === 1 ? 'Nächste Woche' : 'Ganze Woche') + ' (' + monDate + '–' + sunDate + ' · ' + countedMealsCount + ' ' + mealWord + ')';
  }
  const parts = DAYS
    .filter(d => keys.includes(d.key))
    .map(d => d.short + ' ' + formatShortDeDate(getCurrentWeekDateForDayKey(d.key, undefined, off)));
  return '📅 Zählt mit: ' + parts.join(', ') + ' (' + countedMealsCount + ' ' + mealWord + ')';
}

function formatShopRangeShortLabel(activeDayKeys, rangeKey, weekOffset) {
  const off = getActiveWeekOffset(weekOffset);
  const keys = Array.isArray(activeDayKeys) ? activeDayKeys : [];
  if (rangeKey !== 'custom' && hasOwn(SHOP_RANGES, rangeKey)) {
    return SHOP_RANGES[rangeKey].label;
  }
  if (keys.length === 7) return 'Ganze Woche';
  if (!keys.length) return 'Kein Tag';
  return DAYS
    .filter(d => keys.includes(d.key))
    .map(d => d.short + ' ' + formatShortDeDate(getCurrentWeekDateForDayKey(d.key, undefined, off)))
    .join(', ');
}

function renderShoppingTab(profile, shopData, skipAnim) {
  const checkedMap = profile.checkedShopping || {};
  const total = shopData.items.length;
  const checkedItems = shopData.items.filter(it => checkedMap[it.key]);
  const doneCount = checkedItems.length;
  const progressPct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
  const allChecked = total > 0 && doneCount === total;
  const hideChecked = !!appState.shopHideChecked;
  const activeRange = appState.shopRange || 'all';
  const activeDayKeys = Array.isArray(shopData.activeDayKeys) ? shopData.activeDayKeys : getEffectiveShopDayKeys();
  const activeDaySet = new Set(activeDayKeys);
  const countedMealsCount = Number(shopData.countedMealsCount) || 0;
  const todayKey = getTodayDayKey();
  const todayIdx = Math.max(0, DAYS.findIndex(d => d.key === todayKey));
  const fromTodayKeys = DAYS.slice(todayIdx).map(d => d.key);
  const weekOffset = getActiveWeekOffset(shopData.weekOffset);
  const isFromTodayActive = weekOffset === 0
    && activeRange === 'custom'
    && activeDayKeys.length === fromTodayKeys.length
    && fromTodayKeys.every((k, i) => activeDayKeys[i] === k);
  const transparencyText = formatShopDaysTransparencyText(activeDayKeys, countedMealsCount, weekOffset);
  const emptyRangeLabel = formatShopRangeShortLabel(activeDayKeys, activeRange, weekOffset);

  return `
    <div class="space-y-4 ${skipAnim ? '' : 'animate-in'}">
      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 class="text-base font-extrabold">🛒 Einkaufsliste (${escHtml(profile.supermarket)})</h1>
            <p class="text-xs text-slate-500">${doneCount}/${total} im Wagen • ${shopData.deducted.length} im Vorrat</p>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button type="button" onclick="toggleShopHideChecked()" class="px-3 py-2 rounded-xl text-xs font-bold border min-h-[38px] ${
              hideChecked ? 'bg-brand-600 text-white border-brand-600' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
            }">${hideChecked ? '👁️ Abgehakte zeigen' : '✓ Abgehakte ausblenden'}</button>
            <button type="button" onclick="copyShoppingListWhatsApp()" class="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm min-h-[38px]">
              📋 Liste kopieren
            </button>
          </div>
        </div>

        <div class="space-y-2">
          ${renderWeekSwitchHtml(weekOffset)}

          <div class="grid ${weekOffset === 0 ? 'grid-cols-4' : 'grid-cols-3'} gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            ${Object.values(SHOP_RANGES).map(rg => `
              <button type="button" onclick="setShopRange('${rg.id}')" class="py-2 px-1 rounded-lg text-[11px] sm:text-xs font-extrabold transition truncate ${
                activeRange === rg.id
                  ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-400 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }">${rg.label}</button>
            `).join('')}
            ${weekOffset === 0 ? `
              <button type="button" onclick="setShopRangeFromToday()" class="py-2 px-1 rounded-lg text-[11px] sm:text-xs font-extrabold transition truncate ${
                isFromTodayActive
                  ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-400 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }">Ab heute</button>
            ` : ''}
          </div>

          <div class="grid grid-cols-7 gap-1">
            ${DAYS.map(d => {
              const on = activeDaySet.has(d.key);
              const isToday = weekOffset === 0 && d.key === todayKey;
              const dateStr = formatShortDeDate(getCurrentWeekDateForDayKey(d.key, undefined, weekOffset));
              return `
                <button type="button" onclick="toggleShopDay('${d.key}')" title="${d.label} ${dateStr} an-/abwählen" class="relative py-1.5 px-0.5 rounded-xl border text-center transition flex flex-col items-center justify-center gap-0.5 min-h-[44px] active:scale-95 ${
                  on
                    ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border-slate-200/80 dark:border-slate-700/80'
                }">
                  <span class="text-[11px] font-extrabold leading-none">${d.short}</span>
                  <span class="text-[10px] font-semibold leading-none ${on ? 'text-brand-100' : 'text-slate-400 dark:text-slate-500'}">${dateStr}</span>
                  ${isToday ? `<span title="Heute" class="absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${on ? 'bg-white' : 'bg-brand-500'}"></span>` : ''}
                </button>
              `;
            }).join('')}
          </div>

          <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 px-0.5 leading-snug">
            ${escHtml(transparencyText)}
          </div>
        </div>

        ${total > 0 ? `
          <div class="space-y-1">
            <div class="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div class="h-full bg-gradient-to-r from-brand-500 to-emerald-500 transition-all duration-300" style="width:${progressPct}%"></div>
            </div>
          </div>
        ` : ''}

        <form onsubmit="addCustomShopItem(event)" class="flex gap-2">
          <input id="custom-shop-input" type="text" required placeholder="Eigenen Artikel hinzufügen (z. B. Hafermilch, Ben's Reis)..."
            class="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
          <button type="submit" class="px-4 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold shrink-0">+ Dazu</button>
        </form>
      </section>

      ${allChecked ? `
        <section class="p-5 sm:p-6 rounded-2xl bg-gradient-to-br from-emerald-50 to-brand-50 dark:from-emerald-950/50 dark:to-brand-950/40 border border-emerald-200 dark:border-emerald-800 text-center space-y-3 animate-in">
          <div class="text-4xl">🎉</div>
          <div class="text-base font-extrabold text-emerald-800 dark:text-emerald-200">Alles eingekauft!</div>
          <p class="text-xs text-emerald-700/90 dark:text-emerald-300/90">Alle ${total} Artikel liegen im Wagen. Du kannst jetzt ab zur Kasse!</p>
          <button type="button" onclick="finishShoppingTrip()" class="w-full sm:w-auto px-5 py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-extrabold shadow-md min-h-[44px]">
            ✅ Einkauf abschließen &amp; Vorrat updaten
          </button>
        </section>
      ` : ''}

      ${total === 0 ? `
        <div class="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
          <div class="text-3xl">🎉</div>
          <div class="text-sm font-extrabold">Nichts einzukaufen (${escHtml(emptyRangeLabel)})!</div>
          <p class="text-xs text-slate-500">Alle Mahlzeiten in diesem Zeitraum sind "Auswärts" oder bereits im Vorrat.</p>
        </div>
      ` : `
        ${DEPARTMENTS.map(dept => {
          const list = (shopData.byDept[dept] || []).filter(it => !checkedMap[it.key]);
          if (!list.length) return '';
          return `
            <section class="bg-white dark:bg-slate-900 rounded-2xl p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-1">
              <h2 class="text-xs font-extrabold uppercase tracking-wider text-brand-700 dark:text-brand-400 pb-1.5 border-b border-slate-100 dark:border-slate-800">${escHtml(dept)} (${list.length})</h2>
              <div class="divide-y divide-slate-100 dark:divide-slate-800">
                ${list.map(it => renderShopItemRow(it, false)).join('')}
              </div>
            </section>
          `;
        }).join('')}

        ${(!hideChecked && doneCount > 0) ? `
          <details open class="bg-white/80 dark:bg-slate-900/70 rounded-2xl p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <summary class="text-xs font-extrabold uppercase tracking-wider text-slate-500 cursor-pointer select-none">
              ✅ Im Wagen (${doneCount})
            </summary>
            <div class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
              ${checkedItems.map(it => renderShopItemRow(it, true)).join('')}
            </div>
          </details>
        ` : ''}

        ${doneCount > 0 ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button type="button" onclick="finishShoppingTrip()" class="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm min-h-[44px]">
              ✅ Einkauf abschließen &amp; Vorrat updaten
            </button>
            <button type="button" onclick="handleTwoClickAction('clear-shop', this)" class="w-full py-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 min-h-[44px] transition">
              🔄 Alle ${doneCount} Häkchen zurücksetzen
            </button>
          </div>
        ` : ''}
      `}

      ${shopData.deducted.length ? `
        <details class="bg-emerald-50/70 dark:bg-emerald-950/30 rounded-2xl p-3.5 border border-emerald-200/70 dark:border-emerald-900/50 text-xs">
          <summary class="font-extrabold text-emerald-800 dark:text-emerald-300 cursor-pointer">
            ✅ ${shopData.deducted.length} Zutaten bereits im Vorratsschrank (abgezogen)
          </summary>
          <p class="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mt-1.5">Antippen, falls du eine Zutat für diesen Einkauf doch mitnehmen willst:</p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            ${shopData.deducted.map(d => `
              <button type="button" data-shop-key="${escHtml(d.key)}" data-shop-name="${escHtml(d.name)}" onclick="forceBuyShopItemByEl(this)" class="px-2.5 py-1.5 rounded-lg bg-white/90 hover:bg-white dark:bg-slate-900/80 dark:hover:bg-slate-800 border border-emerald-200/80 dark:border-emerald-800 text-[11px] font-bold text-emerald-900 dark:text-emerald-200 transition active:scale-95">
                + ${escHtml(d.name)} (${escHtml(d.displayAmount)})
              </button>
            `).join('')}
          </div>
        </details>
      ` : ''}

      ${(doneCount > 0 && !allChecked) ? `
        <div class="h-16"></div>
        <div class="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-5 left-1/2 -translate-x-1/2 z-20 w-[92%] max-w-md pointer-events-auto">
          <div class="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-brand-200 dark:border-brand-800 shadow-xl">
            <span class="text-xs font-extrabold text-slate-700 dark:text-slate-200 pl-1">🛒 ${doneCount}/${total} im Wagen</span>
            <button type="button" onclick="finishShoppingTrip()" class="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold shadow-sm min-h-[38px] shrink-0">
              ✅ Einkauf abschließen
            </button>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

function renderShopItemRow(it, checked) {
  const badgeClasses = it.hasAmountOverride
    ? 'bg-brand-100 hover:bg-brand-200/80 dark:bg-brand-900/50 dark:hover:bg-brand-900/70 text-brand-800 dark:text-brand-200 border border-brand-300 dark:border-brand-700'
    : 'bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border border-transparent ' + (checked ? 'text-slate-500 dark:text-slate-400' : '');

  return `
    <div class="py-2 flex items-center justify-between gap-2 min-h-[48px]">
      <button type="button" data-shop-key="${escHtml(it.key)}" onclick="toggleShopItemByEl(this)" class="flex items-center gap-3 flex-1 min-w-0 text-left py-1 select-none">
        <span class="w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 text-xs font-extrabold transition ${
          checked ? 'bg-brand-600 border-brand-600 text-white' : 'border-slate-300 dark:border-slate-600'
        }">${checked ? '✓' : ''}</span>
        <div class="min-w-0">
          <div class="text-sm font-bold break-words transition ${checked ? 'line-through text-slate-500 dark:text-slate-400' : ''}">${escHtml(it.name)}</div>
          ${(it.packHint || it.pantryWarning) ? `
            <div class="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-1.5">
              ${it.packHint ? `<span>${escHtml(it.packHint)}</span>` : ''}
              ${it.pantryWarning ? `<span class="text-amber-600 dark:text-amber-400 font-bold">• ${escHtml(it.pantryWarning)}</span>` : ''}
            </div>
          ` : ''}
        </div>
      </button>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" data-shop-key="${escHtml(it.key)}" onclick="openShopAmountModalByEl(this)" title="Menge anpassen" class="text-xs font-extrabold px-2.5 py-1.5 min-h-[36px] rounded-lg inline-flex items-center gap-1 transition active:scale-95 ${badgeClasses}">
          <span>${escHtml(it.displayAmount)}</span>${it.hasAmountOverride ? '<span class="text-[10px]">✏️</span>' : ''}
        </button>
        ${it.isCustom ? `<button type="button" data-custom-id="${escHtml(it.customId)}" onclick="deleteCustomShopItemByEl(this)" class="p-2 text-slate-500 dark:text-slate-400 hover:text-red-500 text-xs">✕</button>` : ''}
      </div>
    </div>
  `;
}

function forceBuyShopItemByEl(el) {
  const key = el.getAttribute('data-shop-key');
  const name = el.getAttribute('data-shop-name') || 'Zutat';
  const profile = getActiveProfile();
  if (!key || !profile) return;
  if (!profile.shopForceBuy || typeof profile.shopForceBuy !== 'object') profile.shopForceBuy = {};
  profile.shopForceBuy[key] = true;
  triggerHaptic(10);
  saveState();
  renderApp(true);
  showToast('🛒 ' + name + ' wieder auf die Einkaufsliste gesetzt', 'info', 1800);
}

function toggleShopItemByEl(el) {
  const key = el.getAttribute('data-shop-key');
  if (!key) return;
  const profile = getActiveProfile();
  if (!profile) return;
  toggleShopItem(profile, key);
  triggerHaptic(10);
  saveState();
  renderApp(true);
}

function toggleShopHideChecked() {
  appState.shopHideChecked = !appState.shopHideChecked;
  saveState();
  renderApp(true);
}

function clearCheckedShopping() {
  const profile = getActiveProfile();
  if (!profile) return;
  const checkedKeys = Object.keys(profile.checkedShopping || {}).filter(k => profile.checkedShopping[k]);
  checkedKeys.forEach(k => {
    toggleShopItem(profile, k);
  });
  profile.checkedShopping = {};
  profile.shopSyncMeta = {};
  saveState();
  renderApp(true);
  showToast('Häkchen & Vorrats-Änderungen zurückgesetzt.', 'info');
}

function finishShoppingTrip() {
  const profile = getActiveProfile();
  if (!profile) return;
  const res = completeShopping(profile);
  saveState();
  renderApp(true);
  const count = res && typeof res.syncedCount === 'number' ? res.syncedCount : 0;
  showToast(
    count > 0
      ? ('✅ ' + count + (count === 1 ? ' Produkt' : ' Produkte') + ' in den Vorrat übernommen')
      : '🎉 Einkauf abgeschlossen & Liste aufgeräumt!',
    'success'
  );
}

function addCustomShopItem(e) {
  e.preventDefault();
  const input = document.getElementById('custom-shop-input');
  const val = (input && input.value || '').trim();
  const profile = getActiveProfile();
  if (!val || !profile) return;
  profile.customShoppingItems.unshift({ id: String(Date.now()), name: val, amount: '1×', dept: guessDepartmentForIngredient(val) });
  saveState();
  renderApp(true);
  showToast('🛒 "' + val + '" hinzugefügt.', 'success');
}

function deleteCustomShopItemByEl(el) {
  const customId = el.getAttribute('data-custom-id');
  const profile = getActiveProfile();
  if (!customId || !profile) return;
  const key = 'custom_' + customId;
  if (profile.checkedShopping && profile.checkedShopping[key]) {
    toggleShopItem(profile, key);
  }
  profile.customShoppingItems = profile.customShoppingItems.filter(c => c.id !== customId);
  saveState();
  renderApp(true);
}

function copyShoppingListWhatsApp() {
  const profile = getActiveProfile();
  if (!profile) return;
  const shopData = buildShoppingList(profile);
  const checkedMap = profile.checkedShopping || {};
  const weekOffset = getActiveWeekOffset(shopData.weekOffset);
  const rangeLabel = formatShopRangeShortLabel(shopData.activeDayKeys, shopData.rangeKey, weekOffset);
  const weekPrefix = weekOffset === 1 ? ('Nächste Woche • ' + formatWeekDateRange(1) + ' • ') : '';
  const lines = ['🛒 *Einkaufsliste (' + profile.supermarket + ' • ' + weekPrefix + rangeLabel + ')*', ''];
  let count = 0;
  DEPARTMENTS.forEach(dept => {
    const open = (shopData.byDept[dept] || []).filter(it => !checkedMap[it.key]);
    if (!open.length) return;
    lines.push('*' + dept + ':*');
    open.forEach(it => {
      count++;
      lines.push('☐ ' + it.name + ' – ' + it.displayAmount + (it.packHint ? ' (' + it.packHint + ')' : ''));
    });
    lines.push('');
  });
  if (count === 0) return showToast('Keine offenen Artikel zum Kopieren.', 'info');
  copyTextToClipboard(lines.join('\n').trim(), 'Einkaufsliste kopiert! 📋');
}

/*************************************************************************
 * 11. TAB 3: REZEPTE & KI (VORRATS-ABGLEICH, ALLERGIE-BADGE, PICKER)
 *************************************************************************/
function renderRecipesTab(profile, skipAnim) {
  const sub = appState.recipeSubTab || 'db';
  const picker = profile ? recipePickerContext : null;

  return `
    <div class="space-y-4 ${skipAnim ? '' : 'animate-in'}">
      ${picker ? `
        <div class="sticky top-[calc(4rem+env(safe-area-inset-top))] md:top-[120px] z-20 p-3.5 rounded-2xl bg-brand-600 text-white shadow-lg flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs sm:text-sm font-extrabold truncate">🎯 Gericht wählen für ${escHtml(picker.dayLabel)} · ${escHtml(picker.slotLabel)}</div>
            <div class="text-[11px] text-brand-100">Suche &amp; Filter nutzen und dann auf „Übernehmen“ tippen.</div>
          </div>
          <button type="button" onclick="cancelRecipePickerMode()" class="px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-extrabold shrink-0">
            Abbrechen
          </button>
        </div>
      ` : ''}

      <div class="grid grid-cols-3 gap-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
        <button type="button" onclick="setRecipeSubTab('db')" class="py-2.5 rounded-xl text-xs font-extrabold transition ${sub === 'db' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'}">📖 Datenbank (${getAllRecipes().length})</button>
        <button type="button" onclick="setRecipeSubTab('ai')" class="py-2.5 rounded-xl text-xs font-extrabold transition ${sub === 'ai' ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'}">✨ KI Smart-Chef</button>
        <button type="button" onclick="setRecipeSubTab('custom')" class="py-2.5 rounded-xl text-xs font-extrabold transition ${sub === 'custom' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'}">➕ Eigenes</button>
      </div>

      ${sub === 'db' ? renderRecipeDatabaseView(profile) : ''}
      ${sub === 'ai' ? renderAISmartChefView(profile) : ''}
      ${sub === 'custom' ? renderCustomRecipeFormView() : ''}
    </div>
  `;
}

function setRecipeSubTab(sub) {
  if (sub !== 'custom') editingRecipeId = null;
  appState.recipeSubTab = sub;
  saveState();
  renderApp(true);
}

function updateRecipeSearch(val) {
  if (!appState.recipeFilter) appState.recipeFilter = { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false };
  appState.recipeFilter.search = val;
  refreshRecipeDbGrid();
}

function updateRecipeFilter(field, val) {
  if (!appState.recipeFilter) appState.recipeFilter = { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false };
  appState.recipeFilter[field] = val;
  if (field === 'favOnly') {
    const btn = document.getElementById('recipe-fav-filter-btn');
    if (btn) {
      btn.className = 'px-3 py-2 rounded-xl border text-xs font-bold ' + (
        val ? 'bg-rose-100 dark:bg-rose-900/40 border-rose-400 text-rose-800 dark:text-rose-300' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
      );
    }
  }
  refreshRecipeDbGrid();
}

function togglePantryReadyFilter(checked) {
  if (!appState.recipeFilter) appState.recipeFilter = { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false };
  appState.recipeFilter.pantryReadyOnly = !!checked;
  refreshRecipeDbGrid();
}

function buildRecipeGridHtml(profile) {
  const f = appState.recipeFilter || { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false };
  const all = getAllRecipes();
  const q = (f.search || '').trim().toLowerCase();
  const picker = profile ? recipePickerContext : null;
  const favs = (profile && profile.favorites) || [];
  const blocked = (profile && profile.blacklistedRecipes) || [];

  const filtered = all.filter(r => {
    if (q && !r.name.toLowerCase().includes(q) && !(r.ingredients || []).some(i => i.name.toLowerCase().includes(q))) return false;
    if (f.category !== 'all' && r.category !== f.category) return false;
    if (f.cuisine !== 'all' && !(r.cuisine || []).includes(f.cuisine)) return false;
    if (f.time !== 'all' && r.timeBucket !== f.time) return false;
    if (f.favOnly && !favs.includes(r.id)) return false;
    if (f.pantryReadyOnly && getRecipePantryStatus(r).status !== 'ready') return false;
    return true;
  });

  const countEl = document.getElementById('recipe-db-count');
  if (countEl) countEl.textContent = filtered.length + ' von ' + all.length + ' Rezepten';

  if (!filtered.length) {
    return `
      <div class="col-span-full bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200/80 dark:border-slate-800 text-center space-y-3">
        <div class="text-2xl">🔍</div>
        <div class="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300">Keine Rezepte für diese Filter gefunden.</div>
        <button type="button" onclick="resetRecipeFilters()" class="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold shadow-sm min-h-[38px]">
          🔄 Alle Filter zurücksetzen
        </button>
      </div>
    `;
  }

  return filtered.map(r => {
    const isFav = favs.includes(r.id);
    const isBlocked = blocked.includes(r.id);
    const ps = getRecipePantryStatus(r);
    const allergenConflicts = profile ? getRecipeAllergenConflicts(r, profile) : [];
    const safeId = escJsAttr(r.id);

    let badgeHtml = '';
    let cardBorderClass = 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900';
    if (ps.status === 'ready') {
      badgeHtml = `<span class="inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold">✅ Alle Zutaten da</span>`;
      cardBorderClass = 'border-emerald-300/80 dark:border-emerald-800/70 bg-white dark:bg-slate-900';
    } else if (ps.status === 'partial') {
      badgeHtml = `<span class="inline-flex items-center px-2 py-0.5 rounded-lg bg-amber-100/90 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 text-[11px] font-bold">🛒 ${ps.have}/${ps.total} da · ${ps.missing} fehlen</span>`;
    } else {
      badgeHtml = `<span class="inline-flex items-center px-2 py-0.5 rounded-lg bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[11px] font-bold">❌ Kaum/keine Zutaten da (${ps.have}/${ps.total})</span>`;
      cardBorderClass = 'border-red-200/80 dark:border-red-900/60 bg-slate-50/70 dark:bg-slate-900/60 opacity-85';
    }

    if (allergenConflicts.length) {
      cardBorderClass = 'border-red-400 dark:border-red-800 bg-red-50/30 dark:bg-red-950/20';
    }

    return `
      <article class="rounded-2xl p-3.5 border shadow-sm flex flex-col justify-between gap-2.5 transition ${cardBorderClass}">
        <div class="cursor-pointer space-y-1.5" onclick="openRecipeModal('${safeId}', 1, false)">
          <div class="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-bold">
            <span>⏱️ ${r.prepMinutes} Min • ${escHtml((r.cuisine || []).slice(0, 2).join(', '))}</span>
            ${r.isAI ? '<span class="text-purple-600">✨ KI</span>' : (r.isCustom ? '<span class="text-brand-600">👤 Eigen</span>' : '')}
          </div>
          <h3 class="text-sm font-extrabold leading-snug break-words">${escHtml(r.name)}</h3>
          <div class="flex flex-wrap gap-1.5">
            ${badgeHtml}
            ${getRecipeNote(r.id) ? '<span title="Eigene Notiz vorhanden" class="inline-flex items-center px-1.5 py-0.5 rounded-lg bg-amber-100/90 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-[11px] font-bold">📝</span>' : ''}
            ${allergenConflicts.length ? `<span class="inline-flex items-center px-2 py-0.5 rounded-lg bg-red-600 text-white text-[11px] font-extrabold">⚠️ Allergen: ${escHtml(allergenConflicts.join(', '))}</span>` : ''}
          </div>
          <div class="text-[11px] text-slate-500">
            <strong>${r.kcal} kcal</strong> • ${r.protein}g P • ${r.carbs}g C • ${r.fat}g F
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          ${picker ? `
            <button type="button" onclick="applyPickedRecipeToSlot('${safeId}', false)" class="flex-1 py-2 px-3 rounded-xl ${allergenConflicts.length ? 'bg-red-600 hover:bg-red-700' : 'bg-brand-600 hover:bg-brand-700'} text-white text-xs font-extrabold shadow-sm">
              ${allergenConflicts.length ? '⚠️ ' : '✅ '}Für ${escHtml(picker.dayLabel)} übernehmen
            </button>
          ` : `
            <div class="flex items-center gap-1.5">
              <button type="button" onclick="openRecipeModal('${safeId}', 1, false)" class="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">📖 Details</button>
              <button type="button" onclick="openPlanRecipeModal('${safeId}')" class="px-2.5 py-1.5 rounded-xl bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 text-xs font-bold">📅 Einplanen</button>
            </div>
          `}
          <div class="flex items-center gap-1">
            <button type="button" onclick="toggleFavorite('${safeId}')" class="px-2.5 py-1.5 rounded-xl border text-xs font-bold ${
              isFav ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-600' : 'bg-slate-100 dark:bg-slate-800 border-transparent'
            }">${isFav ? '❤️' : '🤍'}</button>
            ${isBlocked ? `<button type="button" onclick="unblockRecipe('${safeId}')" class="px-2.5 py-1.5 rounded-xl bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 text-[11px] font-bold">Freigeben</button>` : ''}
            ${r.isCustom ? `<button type="button" onclick="editCustomRecipe('${safeId}')" class="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold transition" title="Rezept bearbeiten">✏️</button>` : ''}
            ${r.isCustom ? `<button type="button" onclick="handleTwoClickAction('delete-recipe', this, '${safeId}')" class="px-2.5 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 text-xs font-bold transition" title="Eigenes Rezept löschen (2-Klick-Schutz)">🗑️</button>` : ''}
          </div>
        </div>
      </article>
    `;
  }).join('');
}

function resetRecipeFilters() {
  appState.recipeFilter = { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false };
  saveState();
  renderApp(true);
}

function getFilteredRecipesCount(profile) {
  const f = appState.recipeFilter || { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false };
  const all = getAllRecipes();
  const q = (f.search || '').trim().toLowerCase();
  const favs = (profile && profile.favorites) || [];
  const filtered = all.filter(r => {
    if (q && !r.name.toLowerCase().includes(q) && !(r.ingredients || []).some(i => i.name.toLowerCase().includes(q))) return false;
    if (f.category !== 'all' && r.category !== f.category) return false;
    if (f.cuisine !== 'all' && !(r.cuisine || []).includes(f.cuisine)) return false;
    if (f.time !== 'all' && r.timeBucket !== f.time) return false;
    if (f.favOnly && !favs.includes(r.id)) return false;
    if (f.pantryReadyOnly && getRecipePantryStatus(r).status !== 'ready') return false;
    return true;
  });
  return { shown: filtered.length, total: all.length };
}

function refreshRecipeDbGrid() {
  const grid = document.getElementById('recipe-db-grid');
  if (grid) {
    grid.innerHTML = buildRecipeGridHtml(getActiveProfile());
  }
}

function renderRecipeDatabaseView(profile) {
  const f = appState.recipeFilter || { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false };
  const counts = getFilteredRecipesCount(profile);
  return `
    <div class="space-y-3">
      <section class="bg-white dark:bg-slate-900 rounded-2xl p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-2.5">
        <input id="recipe-search-input" type="search" value="${escHtml(f.search || '')}" oninput="updateRecipeSearch(this.value)" placeholder="🔍 Rezept oder Zutat suchen (z. B. Tofu, Erdnuss, Pasta)..."
          class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />

        <label class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 cursor-pointer select-none">
          <span class="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">✅ Nur wenn alle Zutaten da sind</span>
          <input type="checkbox" ${f.pantryReadyOnly ? 'checked' : ''} onchange="togglePantryReadyFilter(this.checked)" class="w-4 h-4 rounded accent-emerald-600 shrink-0" />
        </label>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <select onchange="updateRecipeFilter('category', this.value)" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold">
            <option value="all" ${f.category === 'all' ? 'selected' : ''}>Alle Kategorien</option>
            <option value="breakfast" ${f.category === 'breakfast' ? 'selected' : ''}>🌅 Frühstück</option>
            <option value="main" ${f.category === 'main' ? 'selected' : ''}>🍲 Hauptgericht</option>
            <option value="snack" ${f.category === 'snack' ? 'selected' : ''}>🥤 Shake &amp; Snack</option>
          </select>
          <select onchange="updateRecipeFilter('cuisine', this.value)" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold">
            <option value="all" ${f.cuisine === 'all' ? 'selected' : ''}>Alle Küchen</option>
            ${CUISINES.map(c => `<option value="${escHtml(c)}" ${f.cuisine === c ? 'selected' : ''}>${escHtml(c)}</option>`).join('')}
          </select>
          <select onchange="updateRecipeFilter('time', this.value)" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold">
            <option value="all" ${f.time === 'all' ? 'selected' : ''}>Alle Zeiten</option>
            <option value="quick" ${f.time === 'quick' ? 'selected' : ''}>⚡ &lt;10 Min</option>
            <option value="normal" ${f.time === 'normal' ? 'selected' : ''}>🍳 15–25 Min</option>
            <option value="long" ${f.time === 'long' ? 'selected' : ''}>👨‍🍳 30+ Min</option>
          </select>
          <button id="recipe-fav-filter-btn" type="button" onclick="updateRecipeFilter('favOnly', !appState.recipeFilter.favOnly)" class="px-3 py-2 rounded-xl border text-xs font-bold ${
            f.favOnly ? 'bg-rose-100 dark:bg-rose-900/40 border-rose-400 text-rose-800 dark:text-rose-300' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
          }">❤️ Nur Favoriten</button>
        </div>
      </section>

      <div class="flex items-center justify-between px-1">
        <span id="recipe-db-count" class="text-xs font-bold text-slate-500 dark:text-slate-400">${counts.shown} von ${counts.total} Rezepten</span>
      </div>

      <div id="recipe-db-grid" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        ${buildRecipeGridHtml(profile)}
      </div>
    </div>
  `;
}

function setAIChefFeedback(type, msg, recipeId) {
  aiChefFeedback = msg ? { type, msg, recipeId: recipeId || null } : null;
  const box = document.getElementById('ai-chef-feedback');
  if (!box) return;
  if (!aiChefFeedback) {
    box.className = 'hidden';
    box.innerHTML = '';
    return;
  }
  const styles = {
    loading: 'p-3.5 rounded-2xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 text-purple-800 dark:text-purple-200 text-xs font-bold',
    error: 'p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 text-xs font-bold',
    success: 'p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex flex-wrap items-center justify-between gap-2'
  };
  box.className = styles[type] || styles.loading;
  if (type === 'success' && recipeId) {
    box.innerHTML = `
      <span>${escHtml(msg)}</span>
      <button type="button" onclick="openPlanRecipeModal('${escJsAttr(recipeId)}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold shrink-0">📅 Einplanen</button>
    `;
  } else {
    box.textContent = msg;
  }
}

function setAISpeedMode(mode) {
  appState.aiSpeedMode = mode === 'quality' ? 'quality' : 'fast';
  saveState();
  renderApp(true);
  showToast(appState.aiSpeedMode === 'fast' ? '⚡ KI auf Turbo-Modus (Flash-Lite) gestellt.' : '🧠 KI auf Standard-Modus gestellt.', 'info');
}

function setAIPantryMode(mode) {
  appState.aiPantryMode = ['strict', 'prefer', 'any'].includes(mode) ? mode : 'prefer';
  saveState();
  renderApp(true);
}

function openPantryFromAIChef() {
  appState.activeTab = 'profile';
  appState.profileSubTab = 'pantry';
  saveState();
  renderApp();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAISmartChefView(profile) {
  const hasKey = !!sanitizeApiKey(appState.apiKey || loadDedicatedApiKey());
  const pantryMode = ['strict', 'prefer', 'any'].includes(appState.aiPantryMode) ? appState.aiPantryMode : 'prefer';
  const pantrySummary = getAvailablePantrySummary();
  const pantryCount = pantrySummary.count;
  const lowCount = pantrySummary.low.length;
  const strictBlocked = pantryMode === 'strict' && pantryCount < 3;

  const pantryModeDescMap = {
    strict: 'Nutzt nur deinen Vorrat (+ Wasser, Salz, Pfeffer) – kein Einkauf nötig.',
    prefer: 'Nutzt möglichst viel aus deinem Vorrat und ergänzt max. 2–3 REWE-Zutaten.',
    any: 'Freie Rezept-Idee ohne Vorrats-Vorgabe – Wunschtext erforderlich.'
  };
  const wishPlaceholderMap = {
    strict: 'Optional: z. B. unter 15 Min, warm, viel Protein – oder leer lassen für reine Vorrats-Idee',
    prefer: 'Optional: z. B. unter 15 Min, warm, viel Protein – oder leer lassen für Vorrats-Idee',
    any: 'z. B. Was Cremiges mit Erdnuss, unter 15 Min, viel Protein'
  };

  const fb = aiChefFeedback;
  const fbStyles = {
    loading: 'p-3.5 rounded-2xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 text-purple-800 dark:text-purple-200 text-xs font-bold',
    error: 'p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 text-xs font-bold',
    success: 'p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex flex-wrap items-center justify-between gap-2'
  };

  return `
    <div class="space-y-4">
      ${!hasKey ? `
        <div class="p-4 rounded-2xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs space-y-2">
          <div class="font-extrabold text-amber-900 dark:text-amber-200">🔑 Optionaler Gemini API-Key für KI-Features</div>
          <p class="text-amber-800 dark:text-amber-300">Die gesamte App funktioniert 100 % offline. Für die 3 KI-Funktionen kannst du deinen kostenlosen Gemini API-Key hinterlegen.</p>
          <button type="button" onclick="appState.activeTab='profile'; appState.profileSubTab='settings'; appState.advancedProfileOpen=true; saveState(); renderApp();" class="px-3.5 py-2 rounded-xl bg-amber-600 text-white font-bold">API-Key jetzt eintragen →</button>
        </div>
      ` : ''}

      <section class="bg-white dark:bg-slate-900 rounded-2xl p-3 border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div class="text-xs font-bold text-slate-600 dark:text-slate-300">⚡ KI-Modus:</div>
        <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          <button type="button" onclick="setAISpeedMode('fast')" class="px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition ${
            (appState.aiSpeedMode || 'fast') === 'fast'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }">⚡ Turbo (schnell)</button>
          <button type="button" onclick="setAISpeedMode('quality')" class="px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition ${
            appState.aiSpeedMode === 'quality'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }">🧠 Standard</button>
        </div>
      </section>

      <div id="ai-chef-feedback" class="${fb ? (fbStyles[fb.type] || fbStyles.loading) : 'hidden'}">
        ${fb ? (
          fb.type === 'success' && fb.recipeId
            ? `<span>${escHtml(fb.msg)}</span><button type="button" onclick="openPlanRecipeModal('${escJsAttr(fb.recipeId)}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold shrink-0">📅 Einplanen</button>`
            : escHtml(fb.msg)
        ) : ''}
      </div>

      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-extrabold">✨ 1. KI-Rezept-Wunsch</h2>
          <span class="text-[11px] font-bold px-2 py-0.5 rounded-lg ${
            pantryCount >= 3
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
          }">🥫 ${pantryCount} im Vorrat${lowCount > 0 ? (' · ' + lowCount + ' knapp') : ''}</span>
        </div>

        <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
          <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70">
            <button type="button" onclick="setAIPantryMode('strict')" class="py-1.5 px-1.5 rounded-lg text-[11px] font-extrabold transition ${
              pantryMode === 'strict'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">🔒 Nur Vorrat</button>
            <button type="button" onclick="setAIPantryMode('prefer')" class="py-1.5 px-1.5 rounded-lg text-[11px] font-extrabold transition ${
              pantryMode === 'prefer'
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">🥫 Viel Vorrat</button>
            <button type="button" onclick="setAIPantryMode('any')" class="py-1.5 px-1.5 rounded-lg text-[11px] font-extrabold transition ${
              pantryMode === 'any'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">✨ Egal</button>
          </div>
          <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug px-0.5">
            ${escHtml(pantryModeDescMap[pantryMode])}
          </p>
          ${strictBlocked ? `
            <div class="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="text-amber-900 dark:text-amber-200 font-bold leading-snug min-w-0 flex-1">
                ⚠️ Für „Nur Vorrat“ brauchst du mindestens 3 verfügbare Zutaten (aktuell: ${pantryCount}).
              </div>
              <button type="button" onclick="openPantryFromAIChef()" class="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold shrink-0">
                🥫 Vorrat füllen →
              </button>
            </div>
          ` : ''}
        </div>

        <form onsubmit="runAIWish(event)" class="space-y-2">
          <input id="ai-wish-input" type="text" ${pantryMode === 'any' ? 'required' : ''} placeholder="${escHtml(wishPlaceholderMap[pantryMode])}"
            class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
          <button type="submit" id="ai-wish-btn" ${strictBlocked ? 'disabled' : ''} class="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold min-h-[42px]">
            ${pantryMode === 'strict' ? '🔒 Vorrats-Rezept generieren &amp; speichern' : (pantryMode === 'prefer' ? '🥫 Rezept mit Vorrat generieren &amp; speichern' : '✨ Rezept generieren &amp; speichern')}
          </button>
        </form>
      </section>

      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <h2 class="text-sm font-extrabold">♻️ 2. Resteverwertung</h2>
        <form onsubmit="runAILeftovers(event)" class="space-y-2">
          <input id="ai-leftover-input" type="text" required placeholder="z. B. halbe Zucchini, Räuchertofu, Kichererbsen"
            class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
          <button type="submit" id="ai-leftover-btn" class="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold min-h-[42px]">♻️ Reste-Rezept zaubern</button>
        </form>
      </section>

      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <h2 class="text-sm font-extrabold">📋 3. Rezept-Import per Text (Blog / Instagram)</h2>
        <form onsubmit="runAIImport(event)" class="space-y-2">
          <textarea id="ai-import-input" rows="4" required placeholder="Kopiere einfach einen beliebigen Rezepttext hier rein..."
            class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm"></textarea>
          <button type="submit" id="ai-import-btn" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold min-h-[42px]">📥 Automatisch strukturieren &amp; importieren</button>
        </form>
      </section>
    </div>
  `;
}

async function handleAIGeneration(btnId, prompt, sys, apiOptions) {
  const apiKey = sanitizeApiKey(appState.apiKey || loadDedicatedApiKey());
  if (!apiKey) {
    const msg = '🔑 Kein Gemini API-Key hinterlegt. Bitte unter Profil → Einstellungen → Erweiterte Einstellungen eintragen.';
    setAIChefFeedback('error', msg);
    showToast(msg, 'error');
    return;
  }

  const reqId = ++activeAIRequestId;
  const btn = document.getElementById(btnId);
  const origTxt = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '👨‍🍳 Rezept wird erstellt...';
  }
  setAIChefFeedback('loading', '👨‍🍳 Rezept wird erstellt...');
  showAILoadingOverlay('👨‍🍳 Rezept wird erstellt...', 'chef');

  const startedAt = Date.now();
  try {
    const rec = await callGeminiRecipeAPI(prompt, sys, apiOptions);
    if (reqId !== activeAIRequestId) return;
    const secStr = ((Date.now() - startedAt) / 1000).toFixed(1).replace('.', ',');
    const conflicts = getRecipeAllergenConflicts(rec, getActiveProfile());

    hideAILoadingOverlay();
    if (conflicts.length > 0) {
      pendingAllergenAIRecipe = { rec, secStr };
      setAIChefFeedback('error', '⚠️ KI-Rezept "' + rec.name + '" enthält ausgeschlossene Allergene (' + conflicts.join(', ') + ') – noch nicht gespeichert.');
      openModal(`
        <div class="p-5 space-y-4">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="text-[11px] font-extrabold text-red-600 dark:text-red-400">⚠️ ALLERGIE-WARNUNG</div>
              <h2 class="text-base font-extrabold leading-snug mt-0.5 break-words">${escHtml(rec.name)}</h2>
            </div>
            <button type="button" onclick="discardPendingAIRecipe()" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-bold shrink-0">✕</button>
          </div>
          <div class="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs leading-relaxed text-red-800 dark:text-red-200 space-y-1.5">
            <p>Die KI hat Zutaten verwendet, die gegen dein Allergie-Profil verstoßen: <strong>${escHtml(conflicts.join(', '))}</strong>.</p>
            <p class="text-[11px] opacity-90">Zutaten: ${escHtml((rec.ingredients || []).map(i => i.name).join(', '))}</p>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" onclick="discardPendingAIRecipe()" class="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-extrabold min-h-[42px]">
              🗑️ Verwerfen
            </button>
            <button type="button" onclick="confirmSavePendingAIRecipe()" class="py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold min-h-[42px]">
              ⚠️ Trotzdem speichern
            </button>
          </div>
        </div>
      `);
      return;
    }

    finalizeSaveAIRecipe(rec, secStr);
  } catch (err) {
    if (reqId !== activeAIRequestId) return;
    hideAILoadingOverlay();
    if (typeof isGeminiAbortError === 'function' && isGeminiAbortError(err)) {
      return;
    }
    const errMsg = (err && err.message) ? err.message : 'Unbekannter KI-Fehler.';
    setAIChefFeedback('error', '⚠️ ' + errMsg);
    showToast('KI-Fehler: ' + errMsg, 'error');
  } finally {
    if (reqId === activeAIRequestId) {
      activeAIContext = null;
      hideAILoadingOverlay();
    }
    if (btn) {
      btn.disabled = false;
      btn.textContent = origTxt;
    }
  }
}

function finalizeSaveAIRecipe(rec, secStr) {
  if (!rec) return;
  appState.customRecipes.unshift(rec);
  saveState();
  setAIChefFeedback('success', '✅ "' + rec.name + '" in ' + (secStr || '0') + ' Sek. erstellt & gespeichert!', rec.id);
  showToast('✨ "' + rec.name + '" gespeichert!', 'success');
  appState.recipeSubTab = 'db';
  renderApp(true);
  openRecipeModal(rec.id, 1, false);
}

function confirmSavePendingAIRecipe() {
  const pending = pendingAllergenAIRecipe;
  pendingAllergenAIRecipe = null;
  closeModal();
  if (pending && pending.rec) {
    finalizeSaveAIRecipe(pending.rec, pending.secStr);
  }
}

function discardPendingAIRecipe() {
  pendingAllergenAIRecipe = null;
  closeModal();
  setAIChefFeedback('error', '🗑️ KI-Rezept wegen Allergen-Konflikt verworfen.');
  showToast('Rezept verworfen.', 'info');
}

function runAIWish(e) {
  e.preventDefault();
  const pantryMode = ['strict', 'prefer', 'any'].includes(appState.aiPantryMode) ? appState.aiPantryMode : 'prefer';
  const pantrySummary = getAvailablePantrySummary();
  const inputEl = document.getElementById('ai-wish-input');
  const val = (inputEl && inputEl.value || '').trim();

  if (pantryMode === 'strict' && pantrySummary.count < 3) {
    showToast('Für „Nur Vorrat“ bitte zuerst mindestens 3 Zutaten im Vorrat hinterlegen.', 'info');
    return;
  }

  if (pantryMode === 'any' && !val) {
    showToast('Bitte gib zuerst einen Rezept-Wunsch ein.', 'info');
    return;
  }

  let promptText = '';
  if (val) {
    promptText = 'Erstelle ein 100% veganes, alltagstaugliches Rezept für diesen Wunsch: ' + val;
  } else if (pantryMode === 'strict') {
    promptText = 'Erstelle ein leckeres, 100% veganes, alltagstaugliches Rezept ausschließlich aus meinen verfügbaren Vorratszutaten.';
  } else {
    promptText = 'Erstelle eine leckere, 100% vegane, alltagstaugliche Rezeptidee, die möglichst viele Zutaten aus meinem aktuellen Vorrat nutzt.';
  }

  handleAIGeneration(
    'ai-wish-btn',
    promptText,
    'Du bist ein veganer Koch und Ernährungsberater. Antworte strikt im vorgegebenen JSON-Schema auf Deutsch mit realistischen Supermarkt-Zutaten (Abteilungen: ' + DEPARTMENTS.join(', ') + ').',
    { usePantryMode: true, pantryMode: pantryMode }
  );
}

function runAILeftovers(e) {
  e.preventDefault();
  const inputEl = document.getElementById('ai-leftover-input');
  const val = (inputEl && inputEl.value || '').trim();
  if (!val) {
    showToast('Bitte gib zuerst deine vorhandenen Zutaten ein.', 'info');
    return;
  }
  handleAIGeneration('ai-leftover-btn', 'Erstelle ein leckeres 100% veganes Resteverwertungs-Rezept mit diesen Zutaten: ' + val,
    'Du bist ein veganer Koch für schnelle Resteverwertung. Antworte strikt im vorgegebenen JSON-Schema auf Deutsch.');
}

function runAIImport(e) {
  e.preventDefault();
  const inputEl = document.getElementById('ai-import-input');
  const val = (inputEl && inputEl.value || '').trim();
  if (!val) {
    showToast('Bitte füge zuerst einen Rezepttext ein.', 'info');
    return;
  }
  handleAIGeneration('ai-import-btn', 'Wandle diesen Rezepttext in ein 100% veganes, strukturiertes Rezept mit geschätzten Makros und Einkaufszutaten um:\n' + val,
    'Extrahiere Zutaten, Mengen, Schritte und schätze realistische Makros (kcal, protein, carbs, fat) pro Portion. Antworte strikt im vorgegebenen JSON-Schema auf Deutsch.',
    { disableSpeedHint: true });
}

function editCustomRecipe(id) {
  const existing = (appState.customRecipes || []).find(r => r && r.id === id);
  if (!existing) {
    showToast('Rezept zum Bearbeiten nicht gefunden.', 'info');
    return;
  }
  editingRecipeId = existing.id;
  appState.activeTab = 'recipes';
  appState.recipeSubTab = 'custom';
  saveState();
  renderApp(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelEditCustomRecipe() {
  editingRecipeId = null;
  appState.recipeSubTab = 'db';
  saveState();
  renderApp(true);
}

function renderCustomRecipeFormView() {
  const editRec = editingRecipeId ? (appState.customRecipes || []).find(r => r && r.id === editingRecipeId) : null;
  if (editingRecipeId && !editRec) {
    editingRecipeId = null;
  }
  const isEditing = !!editRec;
  const defName = isEditing ? editRec.name : '';
  const defCat = isEditing ? (editRec.category || 'main') : 'main';
  const defTime = isEditing ? (Number(editRec.prepMinutes) || 20) : 20;
  const defCuisine = isEditing && Array.isArray(editRec.cuisine) && editRec.cuisine[0] ? editRec.cuisine[0] : 'Herzhaft';
  const defKcal = isEditing ? (Number(editRec.kcal) || 750) : 750;
  const defProt = isEditing ? (Number(editRec.protein) || 38) : 38;
  const defCarbs = isEditing ? (Number(editRec.carbs) || 85) : 85;
  const defFat = isEditing ? (Number(editRec.fat) || 24) : 24;
  const defIngs = isEditing
    ? (editRec.ingredients || []).map(i => (String(i.amount).replace('.', ',') + ' ' + (i.unit || 'Stk') + ' ' + i.name).trim()).join('\n')
    : '';
  const defSteps = isEditing ? (editRec.steps || []).join('\n') : '';

  return `
    <form onsubmit="saveCustomRecipe(event)" class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-base font-extrabold">${isEditing ? '✏️ Rezept bearbeiten' : '➕ Eigenes Lieblingsrezept anlegen'}</h2>
        ${isEditing ? `<button type="button" onclick="cancelEditCustomRecipe()" class="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">Abbrechen</button>` : ''}
      </div>
      <div>
        <label class="text-xs font-bold text-slate-500">Rezeptname *</label>
        <input id="cr-name" type="text" required value="${escHtml(defName)}" placeholder="z. B. Mein Turbo-Tofu-Curry" class="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div>
          <label class="text-xs font-bold text-slate-500">Kategorie</label>
          <select id="cr-cat" class="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-bold">
            <option value="main" ${defCat === 'main' ? 'selected' : ''}>Hauptgericht</option>
            <option value="breakfast" ${defCat === 'breakfast' ? 'selected' : ''}>Frühstück</option>
            <option value="snack" ${defCat === 'snack' ? 'selected' : ''}>Snack / Shake</option>
          </select>
        </div>
        <div>
          <label class="text-xs font-bold text-slate-500">Zeit (Min)</label>
          <input id="cr-time" type="number" min="1" max="180" value="${defTime}" class="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
        </div>
        <div class="col-span-2 sm:col-span-1">
          <label class="text-xs font-bold text-slate-500">Küche</label>
          <select id="cr-cuisine" class="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-bold">
            ${CUISINES.map(c => `<option value="${escHtml(c)}" ${defCuisine === c ? 'selected' : ''}>${escHtml(c)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div><label class="text-[11px] font-bold text-slate-500">kcal</label><input id="cr-kcal" type="number" min="50" value="${defKcal}" class="w-full mt-1 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" /></div>
        <div><label class="text-[11px] font-bold text-slate-500">Protein (g)</label><input id="cr-prot" type="number" min="0" value="${defProt}" class="w-full mt-1 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" /></div>
        <div><label class="text-[11px] font-bold text-slate-500">Carbs (g)</label><input id="cr-carbs" type="number" min="0" value="${defCarbs}" class="w-full mt-1 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" /></div>
        <div><label class="text-[11px] font-bold text-slate-500">Fett (g)</label><input id="cr-fat" type="number" min="0" value="${defFat}" class="w-full mt-1 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" /></div>
      </div>
      <div>
        <label class="text-xs font-bold text-slate-500">Zutaten (je Zeile: Menge Einheit Name, z. B. "200 g Tofu") *</label>
        <textarea id="cr-ings" rows="4" required placeholder="200 g Tofu&#10;100 g Basmatireis&#10;150 ml Kokosmilch" class="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm">${escHtml(defIngs)}</textarea>
      </div>
      <div>
        <label class="text-xs font-bold text-slate-500">Zubereitung (je Zeile ein Schritt) *</label>
        <textarea id="cr-steps" rows="3" required placeholder="Reis kochen.&#10;Tofu anbraten und mit Kokosmilch ablöschen." class="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm">${escHtml(defSteps)}</textarea>
      </div>
      <div class="flex gap-2">
        ${isEditing ? `<button type="button" onclick="cancelEditCustomRecipe()" class="px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">Abbrechen</button>` : ''}
        <button type="submit" class="flex-1 py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold shadow-sm">${isEditing ? '💾 Änderungen speichern' : '💾 Rezept speichern'}</button>
      </div>
    </form>
  `;
}

function saveCustomRecipe(e) {
  e.preventDefault();
  const name = (document.getElementById('cr-name').value || '').trim();
  const category = document.getElementById('cr-cat').value || 'main';
  const prepMinutes = Math.max(1, parseInt(document.getElementById('cr-time').value, 10) || 20);
  const cuisine = [document.getElementById('cr-cuisine').value || 'Herzhaft'];
  const kcal = Math.max(50, parseInt(document.getElementById('cr-kcal').value, 10) || 650);
  const protein = Math.max(0, parseInt(document.getElementById('cr-prot').value, 10) || 30);
  const carbs = Math.max(0, parseInt(document.getElementById('cr-carbs').value, 10) || 70);
  const fat = Math.max(0, parseInt(document.getElementById('cr-fat').value, 10) || 20);

  const KNOWN_RECIPE_UNITS = new Set([
    'g', 'kg', 'ml', 'l', 'liter', 'el', 'tl', 'stk', 'stück', 'stck',
    'scheibe', 'scheiben', 'dose', 'dosen', 'becher', 'packung', 'prise', 'bund', 'zehe', 'zehen'
  ]);
  const ingLines = (document.getElementById('cr-ings').value || '').split('\n').map(l => l.trim()).filter(Boolean);
  const ingredients = ingLines.map(rawLine => {
    const line = rawLine
      .replace(/^½\b|^½(?=\s)/, '0.5')
      .replace(/^¼\b|^¼(?=\s)/, '0.25')
      .replace(/^¾\b|^¾(?=\s)/, '0.75')
      .replace(/^(\d+)\s*\/\s*(\d+)(?=\s|$)/, (_, num, den) => {
        const d = parseFloat(den);
        return d > 0 ? String(Math.round((parseFloat(num) / d) * 1000) / 1000) : '1';
      });
    let amount = 1;
    let unit = 'Stk';
    let ingName = line;

    const compactMatch = line.match(/^([\d.,]+)([a-zA-ZäöüÄÖÜß]+)\s+(.+)$/);
    const spacedMatch = line.match(/^([\d.,]+)\s+(.+)$/);

    if (compactMatch && KNOWN_RECIPE_UNITS.has(compactMatch[2].toLowerCase())) {
      amount = parseFloat(compactMatch[1].replace(',', '.')) || 1;
      unit = compactMatch[2];
      ingName = compactMatch[3].trim();
    } else if (spacedMatch) {
      amount = parseFloat(spacedMatch[1].replace(',', '.')) || 1;
      const rest = spacedMatch[2].trim();
      const firstSpace = rest.indexOf(' ');
      if (firstSpace > 0) {
        const candidateUnit = rest.slice(0, firstSpace);
        if (KNOWN_RECIPE_UNITS.has(candidateUnit.toLowerCase())) {
          unit = candidateUnit;
          ingName = rest.slice(firstSpace + 1).trim();
        } else {
          unit = 'Stk';
          ingName = rest;
        }
      } else {
        unit = 'Stk';
        ingName = rest;
      }
    }
    return { name: ingName, amount, unit, dept: guessDepartmentForIngredient(ingName) };
  });
  const steps = (document.getElementById('cr-steps').value || '').split('\n').map(l => l.trim()).filter(Boolean);

  if (!name || !ingredients.length) return;

  const existingIdx = editingRecipeId
    ? (appState.customRecipes || []).findIndex(r => r && r.id === editingRecipeId)
    : -1;

  if (existingIdx >= 0) {
    const prev = appState.customRecipes[existingIdx];
    const updated = normalizeImportedRecipe({
      ...prev,
      id: prev.id,
      name, category, prepMinutes, cuisine, kcal, protein, carbs, fat, ingredients, steps,
      isCustom: true,
      isAI: !!prev.isAI
    }, 0);
    appState.customRecipes[existingIdx] = updated;
    if (appState.recipeMacroOverrides && hasOwn(appState.recipeMacroOverrides, prev.id)) {
      delete appState.recipeMacroOverrides[prev.id];
    }
    if (typeof rebalanceAffectedDaysForRecipe === 'function') {
      rebalanceAffectedDaysForRecipe(prev.id);
    }
    editingRecipeId = null;
    appState.recipeSubTab = 'db';
    saveState();
    renderApp();
    showToast('✅ "' + name + '" aktualisiert!', 'success');
    return;
  }

  editingRecipeId = null;
  const rec = normalizeImportedRecipe({
    id: 'custom_' + Date.now(),
    name, category, prepMinutes, cuisine, kcal, protein, carbs, fat, ingredients, steps, isCustom: true
  }, 0);
  appState.customRecipes.unshift(rec);
  appState.recipeSubTab = 'db';
  saveState();
  renderApp();
  showToast('✅ "' + name + '" gespeichert!', 'success');
}

function deleteCustomRecipe(id) {
  if (editingRecipeId === id) editingRecipeId = null;
  appState.customRecipes = appState.customRecipes.filter(r => r.id !== id);
  repairAllProfilePlans(false);
  (appState.profiles || []).forEach(p => pruneOrphanedShoppingChecks(p));
  saveState();
  renderApp(true);
  showToast('Eigenes Rezept gelöscht & Plan aktualisiert.', 'info');
}

/*************************************************************************
 * 12. TAB 4: PROFIL (FREIE SLOTS, MENSA-SCHALTER), VORRAT & SYSTEM
 *************************************************************************/
function renderProfileTab(profile, skipAnim) {
  const sub = appState.profileSubTab || 'settings';
  return `
    <div class="space-y-4 ${skipAnim ? '' : 'animate-in'}">
      <div class="grid grid-cols-3 gap-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
        <button type="button" onclick="setProfileSubTab('settings')" class="py-2.5 rounded-xl text-xs font-extrabold transition ${sub === 'settings' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'}">⚙️ Einstellungen</button>
        <button type="button" onclick="setProfileSubTab('pantry')" class="py-2.5 rounded-xl text-xs font-extrabold transition ${sub === 'pantry' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'}">🥫 Vorrat (${appState.pantry.length})</button>
        <button type="button" onclick="setProfileSubTab('system')" class="py-2.5 rounded-xl text-xs font-extrabold transition ${sub === 'system' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'}">👥 Profile &amp; System</button>
      </div>

      ${sub === 'settings' ? (profile ? renderProfileSettingsView(profile) : renderCleanStartScreen(true)) : ''}
      ${sub === 'pantry' ? renderPantryView() : ''}
      ${sub === 'system' ? renderProfilesAndSystemView(profile) : ''}
    </div>
  `;
}

function setProfileSubTab(sub) {
  appState.profileSubTab = sub;
  clearArmedAction();
  saveState();
  renderApp(true);
}

function toggleAdvancedProfile() {
  appState.advancedProfileOpen = !appState.advancedProfileOpen;
  saveState();
  renderApp(true);
}

function previewKcalSlider(val) {
  const el = document.getElementById('kcal-live-label');
  if (el) el.textContent = val + ' kcal';
}

function toggleProfileSlot(slotId) {
  const profile = getActiveProfile();
  if (!profile) return;
  const active = getActiveSlotDefs(profile).map(s => s.id);
  const idx = active.indexOf(slotId);
  if (idx >= 0) {
    if (active.length <= 1) {
      showToast('Mindestens 1 Mahlzeiten-Slot muss aktiv bleiben.', 'info');
      return;
    }
    active.splice(idx, 1);
  } else {
    active.push(slotId);
  }
  profile.activeSlots = MEAL_SLOT_DEFS.map(s => s.id).filter(id => active.includes(id));
  profile.mealsCount = profile.activeSlots.length;
  profile.weekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 0);
  if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
    profile.nextWeekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 1);
  }
  pruneOrphanedShoppingChecks(profile);
  appState.welcomeBannerDismissed = true;
  saveState();
  renderApp(true);
}

function toggleMensaDeduction() {
  const profile = getActiveProfile();
  if (!profile) return;
  profile.mensaDeductionEnabled = !(profile.mensaDeductionEnabled !== false);
  profile.weekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 0);
  if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
    profile.nextWeekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 1);
  }
  pruneOrphanedShoppingChecks(profile);
  saveState();
  renderApp(true);
}

function setProfileFitnessMode(enabled) {
  const profile = getActiveProfile();
  if (!profile) return;
  const next = !!enabled;
  if (isFitnessModeEnabled(profile) === next) return;
  profile.fitnessMode = next;
  if (profile.fitnessMode) {
    profile.weekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 0);
    if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
      profile.nextWeekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 1);
    }
  } else {
    // Im freien Modus bestehende Gerichte behalten, aber nicht-fixierte auf 1× setzen (beide Wochen)
    const plansToReset = [profile.weekPlan];
    if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
      plansToReset.push(profile.nextWeekPlan);
    }
    plansToReset.forEach(plan => {
      if (!plan || typeof plan !== 'object') return;
      DAYS.forEach(d => {
        const meals = Array.isArray(plan[d.key]) ? plan[d.key] : [];
        meals.forEach(m => {
          if (m && !m.isLocked && !m.isOut) m.multiplier = 1;
        });
      });
    });
  }
  pruneOrphanedShoppingChecks(profile);
  appState.welcomeBannerDismissed = true;
  saveState();
  renderApp(true);
  showToast(
    profile.fitnessMode
      ? '💪 Fitness- & Kalorien-Skalierung aktiviert.'
      : '🍽️ Freier Modus aktiv – Portionen starten bei 1× und sind frei anpassbar.',
    'success'
  );
}

function setProfileUnitMode(mode) {
  const profile = getActiveProfile();
  if (!profile) return;
  profile.unitMode = mode === 'household' ? 'household' : 'metric';
  saveState();
  renderApp(true);
  showToast(
    profile.unitMode === 'household'
      ? '🥄 Kochansicht zeigt jetzt TL/EL (Einkauf bleibt metrisch).'
      : '⚖️ Kochansicht zeigt wieder klassisch Gramm & ml.',
    'info',
    2200
  );
}

function setProfileBudgetMode(mode) {
  const profile = getActiveProfile();
  if (!profile) return;
  const nextMode = ['normal', 'student', 'schwaben'].includes(mode) ? mode : 'normal';
  profile.budgetMode = nextMode;
  profile.budget = nextMode === 'normal' ? 'normal' : 'sparsam';
  profile.weekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 0);
  if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
    profile.nextWeekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 1);
  }
  pruneOrphanedShoppingChecks(profile);
  appState.welcomeBannerDismissed = true;
  saveState();
  renderApp(true);
  const toastMap = {
    normal: '⚖️ Normal-Modus aktiv & Wochenplan aktualisiert.',
    student: '🎓 Studenten-Modus aktiv (preisbewusst + Abwechslung)!',
    schwaben: '💰 Schwaben-Modus aktiv (sparsam + automatisches 2× Prep)!'
  };
  showToast(toastMap[nextMode], 'success');
}

function updateProfileField(field, value, rebuildPlan) {
  const profile = getActiveProfile();
  if (!profile) return;
  if (field === 'name') {
    const cleanName = String(value || '').trim();
    if (!cleanName) {
      showToast('Profilname darf nicht leer sein.', 'info', 1800);
      renderApp(true);
      return;
    }
    profile.name = cleanName;
  } else {
    profile[field] = value;
  }
  if (rebuildPlan) {
    profile.weekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 0);
    if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
      profile.nextWeekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 1);
    }
    pruneOrphanedShoppingChecks(profile);
  }
  appState.welcomeBannerDismissed = true;
  saveState();
  renderApp(true);
}

function toggleProfileArrayItem(field, item, rebuildOnChange) {
  const profile = getActiveProfile();
  if (!profile) return;
  if (!Array.isArray(profile[field])) profile[field] = [];
  const idx = profile[field].indexOf(item);
  if (idx >= 0) profile[field].splice(idx, 1);
  else profile[field].push(item);

  if (rebuildOnChange) {
    profile.weekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 0);
    if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
      profile.nextWeekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 1);
    }
    pruneOrphanedShoppingChecks(profile);
  }
  saveState();
  renderApp(true);
}

function updateBlacklistIngredients(raw) {
  const profile = getActiveProfile();
  if (!profile) return;
  profile.blacklistIngredients = String(raw || '').split(',').map(s => s.trim()).filter(Boolean);
  profile.weekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 0);
  if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
    profile.nextWeekPlan = buildWeekPlanForProfile(profile, getAllRecipes(), false, true, undefined, undefined, 1);
  }
  pruneOrphanedShoppingChecks(profile);
  saveState();
  renderApp(true);
  showToast('Blacklist gespeichert & Wochenplan angepasst.', 'info');
}

function updateApiKey(val) {
  appState.apiKey = sanitizeApiKey(val);
  saveState();
  renderApp(true);
  showToast(appState.apiKey ? '🔑 API-Key bereinigt & gespeichert.' : 'API-Key entfernt.', 'success');
}

function saveApiKeyFromInput() {
  const el = document.getElementById('profile-api-key-input');
  const clean = sanitizeApiKey(el ? el.value : '');
  if (!clean) {
    showToast('Bitte zuerst einen gültigen API-Key eingeben.', 'info');
    return;
  }
  updateApiKey(clean);
}

function clearApiKey() {
  updateApiKey('');
}

function setPantryStatus(id, status) {
  const item = appState.pantry.find(p => p.id === id);
  if (!item) return;
  item.status = status;
  if (status === 'full' || status === 'have') {
    item.updatedAt = Date.now();
  }
  saveState();
  renderApp(true);
}

function removeFreshPantryItem(id) {
  const idx = appState.pantry.findIndex(p => p.id === id);
  if (idx < 0) return;
  const itemName = appState.pantry[idx].name;
  appState.pantry.splice(idx, 1);
  triggerHaptic(10);
  saveState();
  renderApp(true);
  showToast('🍽️ ' + itemName + ' entfernt', 'info', 1600);
}

function renderProfileSettingsView(profile) {
  const targets = getMacroTargets(profile);
  const mensa = getMensaDeductionInfo(profile);
  const activeSlotIds = new Set(getActiveSlotDefs(profile).map(s => s.id));
  const budgetMode = getEffectiveBudgetMode(profile);
  const budgetModeDescMap = {
    normal: 'Alle Rezepte gleichberechtigt – volle Auswahl ohne Spar-Filter.',
    student: 'Bevorzugt günstige Rezepte, streut aber gelegentlich normale Ideen für Abwechslung ein.',
    schwaben: 'Konsequent günstige Rezepte, bevorzugt deinen Vorrat & aktiviert automatisch 2× Prep für 2–3 Tage.'
  };

  return `
    <div class="space-y-4">
      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
        <h2 class="text-base font-extrabold">⚡ Schnell-Setup (${escHtml(profile.name)})</h2>

        <div class="space-y-1.5">
          <label class="text-xs font-bold text-slate-500 dark:text-slate-400">Planungsmodus</label>
          <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button type="button" onclick="setProfileFitnessMode(false)" class="py-2 px-2 rounded-lg text-xs font-extrabold transition min-h-[38px] ${
              !isFitnessModeEnabled(profile)
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">🍽️ Frei planen</button>
            <button type="button" onclick="setProfileFitnessMode(true)" class="py-2 px-2 rounded-lg text-xs font-extrabold transition min-h-[38px] ${
              isFitnessModeEnabled(profile)
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">💪 Mit Kalorienziel</button>
          </div>
          <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            ${isFitnessModeEnabled(profile)
              ? 'Portionen werden automatisch an dein Tages-Kalorien- &amp; Protein-Ziel angepasst.'
              : 'Entspannt ohne Kalorien-Rechnerei – jedes Gericht startet bei 1× Portion.'}
          </p>
        </div>

        ${isFitnessModeEnabled(profile) ? `
          <div>
            <label class="text-xs font-bold text-slate-500">Tages-Kalorienziel: <strong id="kcal-live-label" class="text-brand-600">${profile.kcalTarget} kcal</strong></label>
            <input type="range" min="1200" max="4800" step="50" value="${profile.kcalTarget}" oninput="previewKcalSlider(this.value)" onchange="updateProfileField('kcalTarget', parseInt(this.value, 10), true)" class="w-full accent-brand-600 mt-1" />
          </div>
        ` : ''}

        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <label class="text-xs font-bold text-slate-500">Welche Mahlzeiten planst du selbst? (mind. 1)</label>
            <span class="text-[11px] font-bold text-brand-600">${activeSlotIds.size} aktiv</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${MEAL_SLOT_DEFS.map(slot => {
              const on = activeSlotIds.has(slot.id);
              return `
                <button type="button" onclick="toggleProfileSlot('${escJsAttr(slot.id)}')" class="px-3 py-2 rounded-xl text-xs font-bold border transition min-h-[38px] ${
                  on
                    ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                }">${slot.icon} ${slot.label}</button>
              `;
            }).join('')}
          </div>

          ${isFitnessModeEnabled(profile) ? `
            <label class="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 cursor-pointer select-none">
              <div class="min-w-0">
                <div class="text-xs font-extrabold">🍽️ Auswärts-Puffer (z. B. Kantine/Mensa)</div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Zieht pauschal ${MENSA_DEDUCTION_KCAL} kcal pro abgewählter Hauptmahlzeit ab, statt den Rest riesig zu skalieren.
                  ${mensa.deductedKcal > 0 ? `<span class="text-brand-600 dark:text-brand-400 font-bold"> (Aktiv: −${mensa.deductedKcal} kcal → ${mensa.effectiveKcal} kcal geplant)</span>` : ''}
                </div>
              </div>
              <input type="checkbox" ${mensa.enabled ? 'checked' : ''} onchange="toggleMensaDeduction()" class="mt-0.5 w-5 h-5 rounded accent-brand-600 shrink-0" />
            </label>
          ` : ''}
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="text-xs font-bold text-slate-500">Supermarkt</label>
            <select onchange="updateProfileField('supermarket', this.value, false)" class="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold">
              ${SUPERMARKETS.map(s => `<option value="${s}" ${profile.supermarket === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="text-xs font-bold text-slate-500">Ziel</label>
            <select onchange="updateProfileField('goal', this.value, false)" class="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold">
              ${GOALS.map(g => `<option value="${g.id}" ${profile.goal === g.id ? 'selected' : ''}>${g.icon} ${g.label}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="space-y-1.5">
          <label class="text-xs font-bold text-slate-500">Budget-Planungsmodus</label>
          <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button type="button" onclick="setProfileBudgetMode('normal')" class="py-2 px-1.5 rounded-lg text-[11px] font-extrabold transition ${
              budgetMode === 'normal'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">⚖️ Normal</button>
            <button type="button" onclick="setProfileBudgetMode('student')" class="py-2 px-1.5 rounded-lg text-[11px] font-extrabold transition ${
              budgetMode === 'student'
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">🎓 Student</button>
            <button type="button" onclick="setProfileBudgetMode('schwaben')" class="py-2 px-1.5 rounded-lg text-[11px] font-extrabold transition ${
              budgetMode === 'schwaben'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">💰 Schwaben</button>
          </div>
          <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            ${escHtml(budgetModeDescMap[budgetMode])}
          </p>
        </div>

        <div class="space-y-1.5">
          <label class="text-xs font-bold text-slate-500">Einheiten beim Kochen (Einkauf bleibt metrisch)</label>
          <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button type="button" onclick="setProfileUnitMode('metric')" class="py-2 px-2 rounded-lg text-[11px] font-extrabold transition ${
              (profile.unitMode || 'metric') === 'metric'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">⚖️ Gramm &amp; ml</button>
            <button type="button" onclick="setProfileUnitMode('household')" class="py-2 px-2 rounded-lg text-[11px] font-extrabold transition ${
              profile.unitMode === 'household'
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }">🥄 TL &amp; EL (wo sinnvoll)</button>
          </div>
          <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            ${profile.unitMode === 'household'
              ? 'Kleine Mengen wie Öl, Nussmus, Sojasauce &amp; Gewürze werden im Rezept als TL/EL angezeigt.'
              : 'Alle Rezeptmengen klassisch in Gramm, ml und Stück.'}
          </p>
        </div>

        <div>
          <label class="text-xs font-bold text-slate-500">Essgewohnheit</label>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mt-1">
            ${DIETS.map(d => `
              <button type="button" onclick="updateProfileField('diet', '${d.id}', false)" class="py-2 rounded-xl text-xs font-bold border ${
                profile.diet === d.id ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
              }">${d.label}</button>
            `).join('')}
          </div>
        </div>

        <div>
          <label class="text-xs font-bold text-slate-500">Lieblingsküchen &amp; Geschmack</label>
          <div class="flex flex-wrap gap-1.5 mt-1.5">
            ${CUISINES.map(c => {
              const active = (profile.cuisines || []).includes(c);
              return `<button type="button" onclick="toggleProfileArrayItem('cuisines', '${escJsAttr(c)}', false)" class="px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                active ? 'bg-brand-600 text-white border-brand-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }">${escHtml(c)}</button>`;
            }).join('')}
          </div>
        </div>
      </section>

      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <button type="button" onclick="toggleAdvancedProfile()" class="w-full flex items-center justify-between text-left">
          <span class="text-sm font-extrabold">🔧 Erweiterte Einstellungen (Protein, Allergien, Geräte, KI-Key)</span>
          <span class="text-xs font-bold text-brand-600 shrink-0">${appState.advancedProfileOpen ? '▲ Zu' : '▼ Auf'}</span>
        </button>

        ${appState.advancedProfileOpen ? `
          <div class="space-y-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label class="text-xs font-bold text-slate-500">Profilname</label>
              <input type="text" value="${escHtml(profile.name)}" onchange="updateProfileField('name', this.value, false)" class="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
            </div>

${isFitnessModeEnabled(profile) ? `
            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <label class="text-xs font-bold text-slate-500">Protein-Ziel: <strong class="text-emerald-600">${targets.fullProtein} g/Tag</strong></label>
                <div class="flex gap-1">
                  <button type="button" onclick="updateProfileField('proteinMode', 'g', false)" class="px-2 py-1 rounded-lg text-[11px] font-bold ${profile.proteinMode === 'g' ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}">g direkt</button>
                  <button type="button" onclick="updateProfileField('proteinMode', 'perKg', false)" class="px-2 py-1 rounded-lg text-[11px] font-bold ${profile.proteinMode === 'perKg' ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}">g / kg</button>
                </div>
              </div>
              ${profile.proteinMode === 'g' ? `
                <input type="number" min="40" max="320" value="${profile.proteinGrams}" onchange="updateProfileField('proteinGrams', parseInt(this.value, 10) || 130, true)" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
              ` : `
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="text-[11px] text-slate-500 dark:text-slate-400">Gewicht (kg)</label>
                    <input type="number" min="35" max="200" value="${profile.bodyWeight}" onchange="updateProfileField('bodyWeight', parseInt(this.value, 10) || 75, true)" class="w-full mt-0.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
                  </div>
                  <div>
                    <label class="text-[11px] text-slate-500 dark:text-slate-400">Faktor (g/kg)</label>
                    <input type="number" step="0.1" min="0.8" max="3.0" value="${profile.proteinPerKg}" onchange="updateProfileField('proteinPerKg', parseFloat(this.value) || 1.8, true)" class="w-full mt-0.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
                  </div>
                </div>
              `}
            </div>

            <div>
              <label class="text-xs font-bold text-slate-500">Carbs/Fett-Verteilung (${profile.carbFatRatio}% / ${100 - profile.carbFatRatio}%)</label>
              <input type="range" min="30" max="80" step="5" value="${profile.carbFatRatio}" onchange="updateProfileField('carbFatRatio', parseInt(this.value, 10), false)" class="w-full accent-brand-600 mt-1" />
            </div>
` : ''}

            <div>
              <label class="text-xs font-bold text-slate-500">Allergien / Unverträglichkeiten (strikt ausgeschlossen)</label>
              <div class="flex flex-wrap gap-1.5 mt-1">
                ${ALLERGENS.map(a => {
                  const active = (profile.allergies || []).includes(a);
                  return `<button type="button" onclick="toggleProfileArrayItem('allergies', '${escJsAttr(a)}', true)" class="px-3 py-1.5 rounded-xl text-xs font-bold border ${
                    active ? 'bg-red-600 text-white border-red-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }">${escHtml(a)}</button>`;
                }).join('')}
              </div>
            </div>

            <div>
              <label class="text-xs font-bold text-slate-500">"Mag ich nicht"-Zutaten (kommagetrennt)</label>
              <input type="text" value="${escHtml((profile.blacklistIngredients || []).join(', '))}" onchange="updateBlacklistIngredients(this.value)" placeholder="z. B. Pilze, Oliven, Koriander"
                class="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
            </div>

            <div>
              <label class="text-xs font-bold text-slate-500">Vorhandene Küchengeräte</label>
              <div class="flex flex-wrap gap-1.5 mt-1">
                ${EQUIPMENT_LIST.map(eq => {
                  const active = (profile.equipment || []).includes(eq);
                  return `<button type="button" onclick="toggleProfileArrayItem('equipment', '${escJsAttr(eq)}', false)" class="px-3 py-1.5 rounded-xl text-xs font-bold border ${
                    active ? 'bg-brand-600 text-white border-brand-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }">${escHtml(eq)}</button>`;
                }).join('')}
              </div>
            </div>

            <div class="space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label class="text-xs font-bold text-slate-500">🔑 Gemini API-Key (optional für KI Smart-Chef &amp; Kassenbon-Scanner)</label>
                ${sanitizeApiKey(appState.apiKey || loadDedicatedApiKey())
                  ? '<span class="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold">✅ Key gespeichert</span>'
                  : '<span class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[11px] font-bold">Kein Key hinterlegt</span>'
                }
              </div>
              <div class="flex gap-2">
                <input id="profile-api-key-input" type="password" value="" autocomplete="off" placeholder="Neuen Gemini API-Key eingeben (AIza...)"
                  class="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-mono" />
                <button type="button" onclick="saveApiKeyFromInput()" class="px-3.5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold shrink-0">Speichern</button>
              </div>
              ${sanitizeApiKey(appState.apiKey || loadDedicatedApiKey()) ? `
                <button type="button" onclick="clearApiKey()" class="px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 text-xs font-bold">
                  🗑️ Key löschen
                </button>
              ` : ''}
            </div>
          </div>
        ` : ''}
      </section>

      <div class="pt-2 text-center">
        <button type="button" onclick="handleVersionTap()" class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 px-3 py-1.5 rounded-lg select-none">
          ${escHtml(APP_VERSION)}
        </button>
      </div>
    </div>
  `;
}

function handlePantryInputPaste(e) {
  try {
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (text && /[\r\n]/.test(text)) {
      e.preventDefault();
      const normalized = text.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean).join(', ');
      const input = e.target;
      const start = input.selectionStart || 0;
      const end = input.selectionEnd || 0;
      const before = input.value.slice(0, start);
      const after = input.value.slice(end);
      input.value = before + normalized + after;
    }
  } catch (err) {}
}

function updatePantrySearch(val) {
  pantrySearchQuery = String(val || '');
  const listEl = document.getElementById('pantry-items-list');
  if (listEl) {
    listEl.innerHTML = buildPantryListHtml();
  }
}

function setPantryFilter(filterMode) {
  pantryStatusFilter = ['all', 'fresh', 'restock', 'have'].includes(filterMode) ? filterMode : 'all';
  renderApp(true);
}

function getFilteredPantryGroups() {
  const q = String(pantrySearchQuery || '').trim().toLowerCase();
  const rank = (status) => (status === 'empty' ? 0 : (status === 'low' ? 1 : 2));

  const fresh = [];
  const durable = [];

  (appState.pantry || []).forEach(p => {
    if (!p) return;
    const isFresh = !isDurablePantryDept(p.dept);
    const isAvail = p.status === 'have' || p.status === 'full';
    if (pantryStatusFilter === 'fresh' && !isFresh) return;
    if (pantryStatusFilter === 'restock' && (isFresh || isAvail)) return;
    if (pantryStatusFilter === 'have' && !isAvail) return;
    if (q && !String(p.name || '').toLowerCase().includes(q) && !String(p.dept || '').toLowerCase().includes(q)) return;

    if (isFresh) fresh.push(p);
    else durable.push(p);
  });

  fresh.sort((a, b) => (Number(a.updatedAt || 0) - Number(b.updatedAt || 0)) || String(a.name || '').localeCompare(String(b.name || ''), 'de'));
  durable.sort((a, b) => {
    const rDiff = rank(a.status) - rank(b.status);
    if (rDiff !== 0) return rDiff;
    return String(a.name || '').localeCompare(String(b.name || ''), 'de');
  });

  return { fresh, durable };
}

function buildPantryListHtml() {
  const { fresh, durable } = getFilteredPantryGroups();
  if (!fresh.length && !durable.length) {
    return `<div class="py-6 text-center text-xs text-slate-500 dark:text-slate-400">Keine Vorratszutaten für diesen Filter gefunden.</div>`;
  }

  const now = Date.now();
  const freshRows = fresh.map(p => {
    const safePid = escJsAttr(p.id);
    const isOld = p.updatedAt && (now - Number(p.updatedAt)) > FRESH_PANTRY_AGE_WARN_MS;
    return `
      <div class="py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-sm font-bold truncate">${escHtml(p.name)}</span>
            ${isOld ? '<span class="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold">⏳ &gt;6 Tage</span>' : ''}
          </div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 truncate">${escHtml(p.dept)}</div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <div class="grid grid-cols-2 gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
            <button type="button" onclick="setPantryStatus('${safePid}', 'full')" class="px-3 min-h-[38px] rounded-lg text-[11px] font-extrabold bg-emerald-600 text-white shadow-sm">Da</button>
            <button type="button" onclick="removeFreshPantryItem('${safePid}')" class="px-3 min-h-[38px] rounded-lg text-[11px] font-extrabold text-slate-600 dark:text-slate-300 hover:bg-red-500 hover:text-white transition">Weg</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  const durableRows = durable.map(p => {
    const isAvailable = p.status === 'have' || p.status === 'full';
    const safePid = escJsAttr(p.id);
    return `
      <div class="py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div class="min-w-0 flex-1">
          <div class="text-sm font-bold truncate">${escHtml(p.name)}</div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 truncate">${escHtml(p.dept)}</div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <div class="grid grid-cols-3 gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
            <button type="button" onclick="setPantryStatus('${safePid}', 'full')" class="px-2.5 min-h-[38px] rounded-lg text-[11px] font-extrabold transition ${
              isAvailable ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">Da</button>
            <button type="button" onclick="setPantryStatus('${safePid}', 'low')" class="px-2.5 min-h-[38px] rounded-lg text-[11px] font-extrabold transition ${
              p.status === 'low' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">Knapp</button>
            <button type="button" onclick="setPantryStatus('${safePid}', 'empty')" class="px-2.5 min-h-[38px] rounded-lg text-[11px] font-extrabold transition ${
              p.status === 'empty' ? 'bg-red-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">Leer</button>
          </div>
          <button type="button" onclick="deletePantryItem('${safePid}')" class="w-8 h-9 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-red-500 text-xs" title="Entfernen">✕</button>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="space-y-4">
      ${fresh.length ? `
        <div class="space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-sky-200/80 dark:border-sky-900/60">
            <div class="text-xs font-extrabold text-sky-700 dark:text-sky-300">🧊 Kühlschrank &amp; Frisch (${fresh.length})</div>
            <button type="button" id="action-btn-clear-fresh" onclick="handleTwoClickAction('clear-fresh-pantry', this)" class="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-bold transition">
              🧹 Alles Frische weg
            </button>
          </div>
          <div class="divide-y divide-slate-100 dark:divide-slate-800">
            ${freshRows}
          </div>
        </div>
      ` : ''}

      ${durable.length ? `
        <div class="space-y-1.5">
          <div class="pb-1 border-b border-slate-200/80 dark:border-slate-800">
            <div class="text-xs font-extrabold text-brand-700 dark:text-brand-400">🥫 Dauervorrat (${durable.length})</div>
          </div>
          <div class="divide-y divide-slate-100 dark:divide-slate-800">
            ${durableRows}
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

function renderPantryView() {
  const allPantry = appState.pantry || [];
  const freshCount = allPantry.filter(p => p && !isDurablePantryDept(p.dept)).length;
  const restockCount = allPantry.filter(p => p && isDurablePantryDept(p.dept) && (p.status === 'low' || p.status === 'empty')).length;
  const haveCount = allPantry.filter(p => p && (p.status === 'have' || p.status === 'full')).length;

  return `
    <div class="space-y-4">
      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 class="text-base font-extrabold">🥫 Vorratsschrank</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">Frischware („Da | Weg“) getrennt vom Dauervorrat („Da | Knapp | Leer“).</p>
          </div>
          <button type="button" onclick="openReceiptScannerModal()" class="px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white text-xs font-bold shadow-sm transition shrink-0">
            📸 Kassenbon scannen
          </button>
        </div>
        <form onsubmit="addPantryItem(event)" class="flex gap-2">
          <input id="pantry-add-input" type="text" required onpaste="handlePantryInputPaste(event)" placeholder="Zutat oder Liste einfügen (z. B. Haferflocken, Sojamilch)..."
            class="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
          <button type="submit" class="px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shrink-0 shadow-sm min-h-[42px]">+ Dazu</button>
        </form>
      </section>

      ${allPantry.length === 0 ? `
        <div class="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
          <div class="text-3xl">🥫</div>
          <div class="text-sm font-extrabold">Dein Vorratsschrank ist leer</div>
          <p class="text-xs text-slate-500 dark:text-slate-400">Füge oben Zutaten hinzu oder scanne deinen letzten Kassenbon.</p>
        </div>
      ` : `
        <section class="bg-white dark:bg-slate-900 rounded-2xl p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
          <input id="pantry-search-input" type="search" value="${escHtml(pantrySearchQuery)}" oninput="updatePantrySearch(this.value)" placeholder="🔍 Im Vorrat suchen..."
            class="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-sm" />
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button type="button" onclick="setPantryFilter('all')" class="py-1.5 rounded-lg text-[11px] font-extrabold transition ${
              pantryStatusFilter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">Alle (${allPantry.length})</button>
            <button type="button" onclick="setPantryFilter('fresh')" class="py-1.5 rounded-lg text-[11px] font-extrabold transition ${
              pantryStatusFilter === 'fresh' ? 'bg-sky-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">🧊 Frisch (${freshCount})</button>
            <button type="button" onclick="setPantryFilter('restock')" class="py-1.5 rounded-lg text-[11px] font-extrabold transition ${
              pantryStatusFilter === 'restock' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">⚠️ Nachkaufen (${restockCount})</button>
            <button type="button" onclick="setPantryFilter('have')" class="py-1.5 rounded-lg text-[11px] font-extrabold transition ${
              pantryStatusFilter === 'have' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }">✅ Da (${haveCount})</button>
          </div>
          <div id="pantry-items-list">
            ${buildPantryListHtml()}
          </div>
        </section>
      `}
    </div>
  `;
}

function addPantryItem(e) {
  e.preventDefault();
  const el = document.getElementById('pantry-add-input');
  const raw = (el && el.value || '').trim();
  if (!raw) return;
  const res = parseAndAddPantryItems(raw);
  if (!res.total) {
    showToast('Bitte mindestens eine gültige Zutat eingeben.', 'info');
    return;
  }
  saveState();
  renderApp(true);
  if (res.added > 0 && res.updated > 0) {
    showToast('🥫 Vorrat aktualisiert: ' + res.added + ' neu, ' + res.updated + ' auf "Da"', 'success');
  } else if (res.added > 0) {
    showToast('🥫 Vorrat aktualisiert: ' + res.added + ' neu hinzugefügt', 'success');
  } else {
    showToast('🥫 Vorrat aktualisiert: ' + res.updated + ' auf "Da" gesetzt', 'success');
  }
}

function deletePantryItem(id) {
  appState.pantry = appState.pantry.filter(p => p.id !== id);
  saveState();
  renderApp(true);
}

function renderProfilesAndSystemView(profile) {
  const report = appState.lastIntegrationReport;
  const devOpen = !!appState.devModeUnlocked;
  const activeId = profile ? profile.id : null;

  return `
    <div class="space-y-4">
      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-base font-extrabold">👥 Profile (für dich &amp; Freunde)</h2>
          <button type="button" onclick="openNewProfileModal()" class="px-3.5 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold shrink-0">+ Neues Profil</button>
        </div>
        ${appState.profiles.length === 0 ? `
          <div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-center space-y-2 text-xs text-slate-500">
            <div>Noch kein Profil angelegt.</div>
            <button type="button" onclick="loadDemoDataFromCleanState()" class="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold">Beispieldaten laden</button>
          </div>
        ` : `
          <div class="space-y-2">
            ${appState.profiles.map(p => {
              const active = p.id === activeId;
              const slotCount = getActiveSlotDefs(p).length;
              const safeProfId = escJsAttr(p.id);
              return `
                <div class="p-3 rounded-xl border flex items-center justify-between gap-2 ${active ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-950/40' : 'border-slate-200 dark:border-slate-800'}">
                  <div class="min-w-0">
                    <div class="text-sm font-extrabold truncate">${escHtml(p.name)}</div>
                    <div class="text-[11px] text-slate-500 truncate">${isFitnessModeEnabled(p) ? (p.kcalTarget + ' kcal') : 'Frei planen'} • ${slotCount} Slots • ${escHtml(p.supermarket)}</div>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    ${active
                      ? `<span class="px-2.5 py-1 rounded-lg bg-brand-600 text-white text-[11px] font-bold">Aktiv</span>`
                      : `<button type="button" onclick="switchProfile('${safeProfId}')" class="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold">Wechseln</button>`
                    }
                    ${appState.profiles.length > 1 ? `<button type="button" onclick="handleTwoClickAction('delete-profile', this, '${safeProfId}')" class="px-2 py-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-red-500 text-xs font-bold transition" title="Profil löschen (2-Klick-Schutz)">🗑️</button>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </section>

      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <h2 class="text-base font-extrabold">💾 Backup &amp; Übertragen</h2>
        <p class="text-xs text-slate-500">Sichere deine Profile, Vorräte und eigenen Rezepte oder übertrage sie auf ein anderes Gerät.</p>
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="exportDataJSON()" class="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold">📤 Backup speichern</button>
          <button type="button" onclick="copyDataJSON()" class="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">📋 Kopieren</button>
          <label class="px-4 py-2.5 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 text-xs font-bold cursor-pointer">
            📥 Backup laden
            <input type="file" accept=".json,application/json" onchange="importDataJSON(event)" class="hidden" />
          </label>
        </div>
      </section>

      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
        <div>
          <h2 class="text-base font-extrabold">🔄 App-Version &amp; Update</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Aktuell installiert: ${escHtml(APP_VERSION)} • Deine Daten bleiben bei Updates immer erhalten.</p>
        </div>
        <button type="button" onclick="checkForAppUpdate(this)" class="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-xs font-extrabold shadow-sm min-h-[42px] transition">
          🔄 Nach Update suchen
        </button>
      </section>

      <section class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-red-200/80 dark:border-red-900/60 shadow-sm space-y-3">
        <div>
          <h2 class="text-base font-extrabold text-red-700 dark:text-red-400">🛡️ Zurücksetzen (2-Klick-Schutz)</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">1. Tipp entsichert den Button rot (5 Sek.) • 2. Tipp führt direkt aus. „Werkseinstellungen“ leert alles komplett (0 Profile, leerer Vorrat).</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button type="button" id="reset-btn-pantry" onclick="handleTwoClickAction('pantry', this)" class="px-3 py-3 rounded-xl text-xs font-bold transition min-h-[46px] bg-amber-50 hover:bg-amber-100 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60">
            🥫 Vorrat leeren
          </button>
          <button type="button" id="reset-btn-weekplan" onclick="handleTwoClickAction('weekplan', this)" class="px-3 py-3 rounded-xl text-xs font-bold transition min-h-[46px] bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
            📅 Wochenplan leeren
          </button>
          <button type="button" id="reset-btn-factory" onclick="handleTwoClickAction('factory', this)" class="px-3 py-3 rounded-xl text-xs font-bold transition min-h-[46px] bg-red-50 hover:bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900">
            🗑️ Werkseinstellungen
          </button>
        </div>
      </section>

      ${devOpen ? `
        <section class="bg-slate-900 text-slate-100 rounded-2xl p-4 border border-slate-700 shadow-lg space-y-4">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-extrabold text-emerald-400">🛠️ Entwickler-Modus</h2>
              <p class="text-[11px] text-slate-500 dark:text-slate-400">Rezept-Quelle: ${escHtml(appState.externalRecipesSource || 'Basis-Fallback')} (${getAllRecipes().length} aktiv)</p>
            </div>
            <button type="button" onclick="lockDevMode()" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300">Ausblenden</button>
          </div>

          ${lastRecipesDiagnostic ? `
            <div class="p-2.5 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-[11px] font-mono break-words">
              <div class="font-sans font-bold mb-0.5">⚠️ recipes.json Diagnose:</div>
              ${escHtml(lastRecipesDiagnostic)}
            </div>
          ` : `
            <div class="p-2.5 rounded-xl bg-emerald-950/50 border border-emerald-800 text-emerald-300 text-[11px]">
              ✅ Keine Diagnose-Fehler • Storage: ${pwaStatus.storageReady ? 'OK' : 'Nein'} • Persist: ${pwaStatus.persisted ? 'OK' : 'Standard'} • SW: ${pwaStatus.swRegistered ? 'Aktiv' : 'Aus'}
            </div>
          `}

          <div class="flex flex-wrap gap-2">
            <button type="button" onclick="exportRecipesJSON()" class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold">📤 recipes.json Export</button>
            <label class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer">
              📥 Rezepte-JSON Import
              <input type="file" accept=".json,application/json" onchange="importRecipesJSON(event)" class="hidden" />
            </label>
            <button type="button" onclick="runFullIntegrationTests()" class="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold">
              ▶️ Integration-Tests starten
            </button>
          </div>

          ${report ? `
            <div class="space-y-2 pt-2 border-t border-slate-800">
              <div class="flex items-center justify-between text-xs font-extrabold ${report.allPassed ? 'text-emerald-400' : 'text-red-400'}">
                <span>${report.allPassed ? '✅ ALLE TESTS BESTANDEN' : '❌ FEHLER GEFUNDEN'} (${Number(report.passed) || 0}/${Number(report.total) || 0})</span>
                <span class="text-[11px] text-slate-500 dark:text-slate-400">${Number(report.durationMs) || 0} ms</span>
              </div>
              ${report.suites.map(s => `
                <div class="p-2.5 rounded-xl border text-xs space-y-1 ${s.ok ? 'bg-emerald-950/30 border-emerald-800/60' : 'bg-red-950/40 border-red-800'}">
                  <div class="font-bold flex items-center justify-between gap-2">
                    <span>${s.ok ? '✅' : '❌'} ${escHtml(s.title)}</span>
                  </div>
                  <div class="text-[11px] text-slate-300">${escHtml(s.detail)}</div>
                  ${s.failures && s.failures.length ? `<div class="text-[11px] text-red-300 font-mono">${s.failures.map(f => '• ' + escHtml(f)).join('<br/>')}</div>` : ''}
                </div>
              `).join('')}
            </div>
          ` : ''}
        </section>
      ` : ''}

      <div class="pt-2 text-center">
        <button type="button" onclick="handleVersionTap()" class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 px-3 py-1.5 rounded-lg select-none">
          ${escHtml(APP_VERSION)}
        </button>
      </div>
    </div>
  `;
}

/*************************************************************************
 * 13. UNIVERSELLER 2-KLICK-SCHUTZ (OHNE DOM-ZERSTÖRUNG) & DEV-MODE-TAP
 *************************************************************************/
const TWO_CLICK_LABELS = {
  pantry:       { armedText: '⚠️ Nochmal: Vorrat leeren',  armedClass: 'px-3 py-3 rounded-xl text-xs font-extrabold transition min-h-[46px] bg-red-600 text-white ring-2 ring-red-400 shadow-md' },
  weekplan:     { armedText: '⚠️ Nochmal: Plan leeren',    armedClass: 'px-3 py-3 rounded-xl text-xs font-extrabold transition min-h-[46px] bg-red-600 text-white ring-2 ring-red-400 shadow-md' },
  factory:      { armedText: '⚠️ Nochmal: Alles löschen',  armedClass: 'px-3 py-3 rounded-xl text-xs font-extrabold transition min-h-[46px] bg-red-600 text-white ring-2 ring-red-400 shadow-md' },
  'remix-week': { armedText: '⚠️ Wirklich neu mixen?',     armedClass: 'px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-extrabold shadow-md ring-2 ring-amber-300 min-h-[38px] transition' },
  'remix-day':      { armedText: '⚠️ Tag würfeln?',        armedClass: 'px-2.5 py-1.5 rounded-xl bg-amber-600 text-white border border-amber-500 text-[11px] font-extrabold shadow-sm transition' },
  'delete-profile': { armedText: '⚠️ Löschen?',            armedClass: 'px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-[11px] font-extrabold shadow-sm ring-2 ring-red-400 transition' },
  'delete-recipe':      { armedText: '⚠️ Löschen?',          armedClass: 'px-2.5 py-1.5 rounded-xl bg-red-600 text-white text-[11px] font-extrabold shadow-sm ring-2 ring-red-400 transition' },
  'clear-fresh-pantry': { armedText: '⚠️ Wirklich leeren?',  armedClass: 'px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-extrabold shadow-sm ring-2 ring-red-400 transition' },
  'clear-shop':         { armedText: '⚠️ Wirklich zurücksetzen?', armedClass: 'w-full py-3 rounded-xl bg-red-600 text-white text-xs font-extrabold shadow-md ring-2 ring-red-400 min-h-[44px] transition' }
};

function clearArmedAction() {
  if (armedActionTimer) {
    clearTimeout(armedActionTimer);
    armedActionTimer = null;
  }
  if (armedActionEl && armedActionOrig) {
    armedActionEl.className = armedActionOrig.className;
    armedActionEl.textContent = armedActionOrig.textContent;
  }
  armedAction = null;
  armedActionEl = null;
  armedActionOrig = null;
}

function handleTwoClickAction(actionType, btnEl, extraParam) {
  const cfg = TWO_CLICK_LABELS[actionType];
  if (!cfg) return;
  const armKey = actionType + (extraParam !== undefined && extraParam !== null ? (':' + extraParam) : '');

  if (armedAction !== armKey) {
    clearArmedAction();
    armedAction = armKey;
    armedActionEl = btnEl || null;
    if (armedActionEl) {
      armedActionOrig = {
        className: armedActionEl.className,
        textContent: armedActionEl.textContent
      };
      armedActionEl.className = cfg.armedClass;
      armedActionEl.textContent = cfg.armedText;
    }
    triggerHaptic(12);
    showToast('Nochmal tippen zum Bestätigen (5 Sek.)', 'info');
    armedActionTimer = setTimeout(() => {
      clearArmedAction();
    }, 5000);
    return;
  }

  clearArmedAction();
  triggerHaptic(18);

  if (actionType === 'remix-week') {
    executeRemixWeek();
  } else if (actionType === 'remix-day') {
    executeRemixDay(extraParam || appState.selectedDay || getTodayDayKey());
  } else if (actionType === 'pantry') {
    appState.pantry = [];
    saveState();
    renderApp(true);
    showToast('🥫 Vorratsschrank komplett geleert.', 'success');
  } else if (actionType === 'weekplan') {
    const profile = getActiveProfile();
    if (!profile) {
      showToast('Kein aktives Profil vorhanden.', 'info');
      return;
    }
    const resetPlan = getProfileWeekPlan(profile);
    DAYS.forEach(d => {
      resetPlan[d.key] = [];
    });
    profile.checkedShopping = {};
    profile.shopSyncMeta = {};
    profile.shopForceBuy = {};
    profile.shopAmountOverrides = {};
    saveState();
    renderApp(true);
    showToast('📅 Wochenplan & Einkaufs-Häkchen komplett geleert.', 'success');
  } else if (actionType === 'delete-profile') {
    if (extraParam) deleteProfile(extraParam);
  } else if (actionType === 'delete-recipe') {
    if (extraParam) deleteCustomRecipe(extraParam);
  } else if (actionType === 'clear-shop') {
    clearCheckedShopping();
  } else if (actionType === 'clear-fresh-pantry') {
    const before = (appState.pantry || []).length;
    appState.pantry = (appState.pantry || []).filter(p => p && isDurablePantryDept(p.dept));
    const removed = before - appState.pantry.length;
    saveState();
    renderApp(true);
    showToast('🧹 ' + removed + ' Frischwaren entfernt (Dauervorrat blieb erhalten).', 'success');
  } else if (actionType === 'factory') {
    recipePickerContext = null;
    savedRecipeFilterBeforePicker = null;
    aiChefFeedback = null;
    clearUndoBar();
    closeModal();
    resetAppToCleanState();
    renderApp();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast('✨ Alles geleert! Starte jetzt frisch bei Null.', 'success');
  }
}

function handleVersionTap() {
  devTapCount++;
  if (devTapTimer) clearTimeout(devTapTimer);
  devTapTimer = setTimeout(() => {
    devTapCount = 0;
  }, 2500);

  if (devTapCount >= 5) {
    devTapCount = 0;
    appState.devModeUnlocked = true;
    appState.profileSubTab = 'system';
    saveState();
    renderApp(true);
    showToast('🛠️ Entwickler-Modus freigeschaltet!', 'info');
  }
}

function lockDevMode() {
  appState.devModeUnlocked = false;
  saveState();
  renderApp(true);
  showToast('Entwickler-Modus ausgeblendet.', 'info');
}

/*************************************************************************
 * 14. PROFILE, BACKUP, JSON IMPORT & KASSENBON-SCANNER (MIT LADE-OVERLAY)
 *************************************************************************/
function switchProfile(profileId) {
  appState.activeProfileId = profileId;
  appState.cleanStart = false;
  appState.welcomeBannerDismissed = true;
  saveState();
  closeModal();
  renderApp();
  showToast('Profil gewechselt!', 'success');
}

function deleteProfile(profileId) {
  if (appState.profiles.length <= 1) return;
  appState.profiles = appState.profiles.filter(p => p.id !== profileId);
  if (appState.activeProfileId === profileId) {
    appState.activeProfileId = appState.profiles[0].id;
  }
  saveState();
  renderApp(true);
  showToast('Profil gelöscht.', 'info');
}

function buildSafeExportState() {
  return { ...appState, apiKey: '' };
}

function exportDataJSON() {
  const safeData = buildSafeExportState();
  const blob = new Blob([JSON.stringify(safeData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'prepflow-backup-' + getTodayDateKey() + '.json';
  a.click();
  URL.revokeObjectURL(url);
  showToast('Backup heruntergeladen (ohne API-Key)!', 'success');
}

function copyDataJSON() {
  copyTextToClipboard(JSON.stringify(buildSafeExportState()), 'Backup-JSON kopiert (ohne API-Key)! 📋');
}

function importDataJSON(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(ev) {
    try {
      const parsed = JSON.parse(String(ev.target.result || '').replace(/^\uFEFF/, ''));
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.profiles) || !parsed.profiles.length) {
        throw new Error('Ungültiges Backup-Format.');
      }
      appState = sanitizeState(parsed);
      saveState();
      renderApp();
      showToast('Backup geprüft & importiert! 🎉', 'success');
    } catch (err) {
      showToast('Import fehlgeschlagen: ' + err.message, 'error');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}

function exportRecipesJSON() {
  const all = getAllRecipes();
  const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'recipes.json';
  a.click();
  URL.revokeObjectURL(url);
  showToast('recipes.json (' + all.length + ' Rezepte) heruntergeladen!', 'success');
}

function importRecipesJSON(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(ev) {
    const rawText = String(ev.target.result || '');
    const res = parseAndValidateRecipesPayload(rawText, { isCustom: true });
    if (!res.ok) {
      lastRecipesDiagnostic = 'JSON-Import fehlgeschlagen: ' + res.error;
      renderApp(true);
      showToast('Import fehlgeschlagen: ' + res.error, 'error');
      return;
    }
    lastRecipesDiagnostic = null;
    const existingIds = new Set(getAllRecipes().map(r => r.id));
    let addedCount = 0;
    res.validRecipes.forEach(r => {
      if (!existingIds.has(r.id)) {
        appState.customRecipes.unshift(r);
        existingIds.add(r.id);
        addedCount++;
      }
    });
    appState.externalRecipesSource = 'JSON-Import (' + getAllRecipes().length + ' Rezepte)';
    repairAllProfilePlans(true);
    saveState();
    renderApp(true);
    showToast('📚 ' + addedCount + ' neue Rezepte importiert!', 'success');
  };
  reader.readAsText(file);
  e.target.value = '';
}

/*************************************************************************
 * 16. UTILITIES (CLIPBOARD, TOASTS) & APP-START
 *************************************************************************/
function fallbackExecCommandCopy(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return !!ok;
  } catch (e) {
    return false;
  }
}

function copyTextToClipboard(text, successMsg) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text)
      .then(() => showToast(successMsg, 'success'))
      .catch(() => {
        if (fallbackExecCommandCopy(text)) showToast(successMsg, 'success');
        else showToast('Kopieren fehlgeschlagen – bitte manuell markieren.', 'error');
      });
    return;
  }
  if (fallbackExecCommandCopy(text)) {
    showToast(successMsg, 'success');
  } else {
    showToast('Kopieren fehlgeschlagen – bitte manuell markieren.', 'error');
  }
}

function showToast(msg, type, durationOverride) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const colors = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-red-600 text-white',
    info: 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
  };
  const el = document.createElement('div');
  el.className = 'px-4 py-2.5 rounded-2xl text-xs font-bold shadow-lg text-center pointer-events-auto animate-in ' + (colors[type] || colors.info);
  el.textContent = msg;
  container.appendChild(el);
  const duration = (typeof durationOverride === 'number' && durationOverride > 0)
    ? durationOverride
    : (type === 'error' ? 4500 : 2800);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, duration);
}

window.addEventListener('DOMContentLoaded', function() {
  try {
    initPWA();
    renderApp();
    if (typeof window !== 'undefined' && window.__pfCorruptedBackupRecovered) {
      window.__pfCorruptedBackupRecovered = false;
      showToast('⚠️ Gespeicherte Daten waren beschädigt – Rohdaten unter "prepflow_state_corrupted" gesichert & App neu gestartet.', 'error', 6500);
    }
    if (typeof window !== 'undefined' && window.__pfWeekRolledOver) {
      window.__pfWeekRolledOver = false;
      showToast('📅 Neue Woche gestartet – dein vorgeplanter Plan ist jetzt aktiv!', 'success', 4500);
    }
    loadExternalRecipes();
  } catch (err) {
    showFatalError('Startfehler: ' + (err && err.message ? err.message : String(err)));
  }
});
