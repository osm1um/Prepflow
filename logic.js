'use strict';

/*************************************************************************
 * 2. RUNTIME GLOBALS, DATE HELPERS & FLEXIBLE JSON PARSER
 *************************************************************************/
let externalRecipesList = [];
let lastRecipesDiagnostic = null;
const pwaStatus = { manifestReady: false, iconReady: false, storageReady: false, persisted: false, swRegistered: false };
let swReloading = false;
let swUserTriggeredUpdate = false;

function escHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hasOwn(obj, key) {
  return !!(obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key));
}

function sanitizeApiKey(raw) {
  return String(raw == null ? '' : raw).replace(/[^\x21-\x7E]/g, '').trim();
}

function getTodayDateKey() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function getTodayDayKey() {
  const map = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[new Date().getDay()] || 'mon';
}

function getDayOfYearIndex() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.floor((now - start) / 86400000);
}

function getActiveWeekOffset(weekOffsetOverride) {
  if (weekOffsetOverride === 0 || weekOffsetOverride === 1) return weekOffsetOverride;
  return (typeof appState !== 'undefined' && appState && appState.activeWeekOffset === 1) ? 1 : 0;
}

function getCurrentWeekDateForDayKey(dayKey, refDate, weekOffset) {
  const base = (refDate instanceof Date && !isNaN(refDate.getTime())) ? new Date(refDate.getTime()) : new Date();
  const jsDay = base.getDay(); // 0=So, 1=Mo ... 6=Sa
  const diffToMonday = jsDay === 0 ? -6 : (1 - jsDay);
  const idx = DAYS.findIndex(d => d.key === dayKey);
  const offset = idx >= 0 ? idx : 0;
  const extraDays = weekOffset === 1 ? 7 : 0;
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + diffToMonday + offset + extraDays, 12, 0, 0);
}

function getWeekDateForDayKey(dayKey, weekOffset, refDate) {
  const off = getActiveWeekOffset(weekOffset);
  return getCurrentWeekDateForDayKey(dayKey, refDate, off);
}

function getWeekMondayIso(weekOffset, refDate) {
  const off = weekOffset === 1 ? 1 : 0;
  const mon = getCurrentWeekDateForDayKey('mon', refDate, off);
  return mon.getFullYear() + '-' + String(mon.getMonth() + 1).padStart(2, '0') + '-' + String(mon.getDate()).padStart(2, '0');
}

function formatShortDeDate(date) {
  if (!(date instanceof Date) || isNaN(date.getTime())) return '';
  return date.getDate() + '.' + (date.getMonth() + 1) + '.';
}

function formatWeekDateRange(weekOffset, refDate) {
  const off = weekOffset === 1 ? 1 : 0;
  const mon = getCurrentWeekDateForDayKey('mon', refDate, off);
  const sun = getCurrentWeekDateForDayKey('sun', refDate, off);
  return formatShortDeDate(mon) + '–' + formatShortDeDate(sun);
}

function getProfileDayModes(profile, weekOffsetOverride) {
  if (!profile || typeof profile !== 'object') return {};
  const off = getActiveWeekOffset(weekOffsetOverride);
  if (!profile.dayModes || typeof profile.dayModes !== 'object') {
    profile.dayModes = { mon: 'normal', tue: 'normal', wed: 'quick', thu: 'normal', fri: 'normal', sat: 'long', sun: 'normal' };
  }
  if (off === 0) return profile.dayModes;
  if (!profile.nextDayModes || typeof profile.nextDayModes !== 'object') {
    profile.nextDayModes = { ...profile.dayModes };
  }
  return profile.nextDayModes;
}

function setProfileDayModes(profile, modes, weekOffsetOverride) {
  if (!profile || typeof profile !== 'object') return;
  const off = getActiveWeekOffset(weekOffsetOverride);
  if (off === 1) profile.nextDayModes = modes;
  else profile.dayModes = modes;
}

function getProfileWeekPlan(profile, weekOffsetOverride, poolOverride) {
  if (!profile || typeof profile !== 'object') return {};
  const off = getActiveWeekOffset(weekOffsetOverride);
  if (off === 0) {
    if (!profile.weekPlan || typeof profile.weekPlan !== 'object') {
      profile.weekPlan = {};
    }
    return profile.weekPlan;
  }
  if (!profile.nextWeekPlan || typeof profile.nextWeekPlan !== 'object') {
    getProfileDayModes(profile, 1);
    const pool = (poolOverride && poolOverride.length) ? poolOverride : getAllRecipes();
    profile.nextWeekPlan = buildWeekPlanForProfile(profile, pool, false, false, undefined, undefined, 1);
  }
  return profile.nextWeekPlan;
}

function setProfileWeekPlan(profile, plan, weekOffsetOverride) {
  if (!profile || typeof profile !== 'object') return;
  const off = getActiveWeekOffset(weekOffsetOverride);
  if (off === 1) profile.nextWeekPlan = plan;
  else profile.weekPlan = plan;
}

function hasAnyMealsInWeekPlan(plan) {
  if (!plan || typeof plan !== 'object') return false;
  return DAYS.some(d => Array.isArray(plan[d.key]) && plan[d.key].some(m => m && typeof m === 'object'));
}

function parseIsoDateLocalNoon(isoStr) {
  if (typeof isoStr !== 'string') return null;
  const m = isoStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  const dt = new Date(y, mo - 1, d, 12, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== (mo - 1) || dt.getDate() !== d) return null;
  return dt;
}

function rolloverProfileWeekIfNeeded(profile, refDate) {
  if (!profile || typeof profile !== 'object') return { rolledOver: false };
  const currentMondayIso = getWeekMondayIso(0, refDate);
  const storedDate = parseIsoDateLocalNoon(profile.weekStartIso);

  // Migration von v2.8.0 (fehlende weekStartIso): sauber setzen, nichts löschen
  if (!storedDate) {
    profile.weekStartIso = currentMondayIso;
    return { rolledOver: false, migrated: true };
  }

  const currentMondayDate = parseIsoDateLocalNoon(currentMondayIso);
  const diffDays = Math.round((currentMondayDate.getTime() - storedDate.getTime()) / 86400000);

  if (diffDays === 7 && hasAnyMealsInWeekPlan(profile.nextWeekPlan)) {
    profile.weekPlan = profile.nextWeekPlan;
    if (profile.nextDayModes && typeof profile.nextDayModes === 'object') {
      profile.dayModes = profile.nextDayModes;
    }
    profile.nextWeekPlan = null;
    profile.nextDayModes = null;
    profile.weekStartIso = currentMondayIso;
    return { rolledOver: true };
  }

  if (diffDays >= 7 || diffDays < 0) {
    profile.weekStartIso = currentMondayIso;
    profile.nextWeekPlan = null;
    profile.nextDayModes = null;
    return { rolledOver: false, resetNext: true };
  }

  return { rolledOver: false };
}

function getEffectiveShopDayKeys(rangeOverride, customDaysOverride) {
  const rangeKey = rangeOverride || (typeof appState !== 'undefined' && appState && appState.shopRange) || 'all';
  const validOrder = DAYS.map(d => d.key);
  if (rangeKey === 'custom') {
    const raw = Array.isArray(customDaysOverride)
      ? customDaysOverride
      : (typeof appState !== 'undefined' && appState && Array.isArray(appState.shopCustomDays) ? appState.shopCustomDays : validOrder);
    const set = new Set(raw.filter(k => validOrder.includes(k)));
    return validOrder.filter(k => set.has(k));
  }
  return (hasOwn(SHOP_RANGES, rangeKey) ? SHOP_RANGES[rangeKey] : SHOP_RANGES.all).days.slice();
}

function defaultSlotsFromCount(mealsCount) {
  const n = Math.max(1, Math.min(5, parseInt(mealsCount, 10) || 4));
  if (n === 1) return ['dinner'];
  if (n === 2) return ['breakfast', 'dinner'];
  if (n === 3) return ['breakfast', 'lunch', 'dinner'];
  if (n === 4) return ['breakfast', 'lunch', 'snack2', 'dinner'];
  return ['breakfast', 'snack1', 'lunch', 'snack2', 'dinner'];
}

function getActiveSlotDefs(profile) {
  const validIds = new Set(MEAL_SLOT_DEFS.map(s => s.id));
  let ids = Array.isArray(profile.activeSlots)
    ? profile.activeSlots.filter(id => validIds.has(id))
    : defaultSlotsFromCount(profile.mealsCount);
  if (!ids.length) ids = ['dinner'];
  return MEAL_SLOT_DEFS.filter(s => ids.includes(s.id));
}

function validateRecipeObject(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return false;
  if (typeof r.name !== 'string' || !r.name.trim()) return false;
  if (!Array.isArray(r.ingredients) || r.ingredients.length === 0) return false;
  const hasValidIng = r.ingredients.some(i => i && typeof i.name === 'string' && i.name.trim().length > 0);
  if (!hasValidIng) return false;

  const kcal = Number(r.kcal);
  const protein = Number(r.protein);
  const carbs = Number(r.carbs);
  const fat = Number(r.fat);
  if (!isFinite(kcal) || kcal <= 0) return false;
  if (!isFinite(protein) || protein < 0 || !isFinite(carbs) || carbs < 0 || !isFinite(fat) || fat < 0) return false;

  const mins = Number(r.prepMinutes);
  const hasValidTime = (isFinite(mins) && mins > 0) || ['quick', 'normal', 'long'].includes(r.timeBucket);
  if (!hasValidTime) return false;

  return true;
}

function normalizeImportedRecipe(r, idx) {
  const rawMins = Number(r.prepMinutes);
  const mins = (isFinite(rawMins) && rawMins > 0)
    ? Math.round(rawMins)
    : (r.timeBucket === 'quick' ? 8 : (r.timeBucket === 'long' ? 35 : 20));
  const steps = Array.isArray(r.steps)
    ? r.steps.map(s => String(s || '').trim()).filter(Boolean)
    : [];

  return {
    id: (typeof r.id === 'string' && r.id.trim()) ? r.id.trim() : ('imp_' + Date.now() + '_' + idx),
    name: String(r.name).trim(),
    category: ['breakfast', 'main', 'snack'].includes(r.category) ? r.category : 'main',
    diet: 'vegan',
    timeBucket: ['quick', 'normal', 'long'].includes(r.timeBucket) ? r.timeBucket : (mins <= 10 ? 'quick' : (mins <= 25 ? 'normal' : 'long')),
    prepMinutes: mins,
    cuisine: Array.isArray(r.cuisine) && r.cuisine.length ? r.cuisine.map(String) : ['Herzhaft'],
    equipment: Array.isArray(r.equipment) ? r.equipment.map(String) : [],
    budget: ['sparsam', 'normal', 'egal'].includes(r.budget) ? r.budget : 'normal',
    allergens: Array.isArray(r.allergens) ? r.allergens.map(String) : [],
    kcal: Math.max(50, Math.round(Number(r.kcal) || 600)),
    protein: Math.max(0, Math.round(Number(r.protein) || 25)),
    carbs: Math.max(0, Math.round(Number(r.carbs) || 60)),
    fat: Math.max(0, Math.round(Number(r.fat) || 18)),
    ingredients: r.ingredients
      .filter(i => i && typeof i.name === 'string' && i.name.trim())
      .map(i => ({
        name: String(i.name).trim(),
        amount: (isFinite(Number(i.amount)) && Number(i.amount) > 0) ? Number(i.amount) : 1,
        unit: String(i.unit || 'g').trim(),
        dept: DEPARTMENTS.includes(i.dept) ? i.dept : 'Trockenware & Konserven'
      })),
    steps: steps.length ? steps : ['Alle Zutaten frisch zubereiten und nach Geschmack abschmecken.'],
    isCustom: !!r.isCustom,
    isAI: !!r.isAI,
    isExternal: !!r.isExternal
  };
}

function parseAndValidateRecipesPayload(rawOrParsed, flags) {
  const opts = flags || {};
  let parsed = rawOrParsed;
  if (typeof rawOrParsed === 'string') {
    let cleaned = rawOrParsed.replace(/^\uFEFF/, '').trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```[a-zA-Z0-9_-]*\s*/, '').replace(/```$/, '').trim();
    }
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      return { ok: false, validRecipes: [], skippedCount: 0, error: 'Ungültiges JSON-Format: ' + err.message };
    }
  }

  let rawList = null;
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.recipes)) rawList = parsed.recipes;
    else if (Array.isArray(parsed.data)) rawList = parsed.data;
    else if (Array.isArray(parsed.items)) rawList = parsed.items;
    else if (validateRecipeObject(parsed)) rawList = [parsed];
  }

  if (!rawList) {
    return {
      ok: false,
      validRecipes: [],
      skippedCount: 0,
      error: 'Keine Rezeptliste gefunden (erwartet Array [...], { "recipes": [...] } oder { "data": [...] }).'
    };
  }

  const validRecipes = [];
  let skippedCount = 0;
  rawList.forEach((entry, idx) => {
    if (validateRecipeObject(entry)) {
      validRecipes.push(normalizeImportedRecipe({ ...entry, ...opts }, idx));
    } else {
      skippedCount++;
    }
  });

  if (!validRecipes.length) {
    return {
      ok: false,
      validRecipes: [],
      skippedCount: skippedCount,
      error: 'Keine gültigen Rezepte mit Pflichtfeldern (Name, Zutaten, Makros, Zeit) gefunden.'
    };
  }

  return { ok: true, validRecipes, skippedCount, error: null };
}

/*************************************************************************
 * 3. UNABHÄNGIGE SPEICHERUNG (API-KEY & CUSTOM RECIPES) + STATE MANAGEMENT
 *************************************************************************/
function loadDedicatedApiKey() {
  try {
    const k = localStorage.getItem(API_KEY_STORAGE_KEY);
    return sanitizeApiKey(k);
  } catch (e) {
    return '';
  }
}

function saveDedicatedApiKey(key) {
  try {
    const prev = loadDedicatedApiKey();
    const clean = sanitizeApiKey(key);
    if (clean !== prev) {
      if (typeof clearGeminiModelCaches === 'function') clearGeminiModelCaches();
    }
    if (clean) {
      localStorage.setItem(API_KEY_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(API_KEY_STORAGE_KEY);
    }
  } catch (e) {}
}

function loadDedicatedCustomRecipes() {
  try {
    const raw = localStorage.getItem(CUSTOM_RECIPES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(validateRecipeObject)
      .map((r, i) => normalizeImportedRecipe({ ...r, isCustom: true }, i));
  } catch (e) {
    return [];
  }
}

function saveDedicatedCustomRecipes(list) {
  try {
    const valid = Array.isArray(list)
      ? list.filter(validateRecipeObject).map((r, i) => normalizeImportedRecipe({ ...r, isCustom: true }, i))
      : [];
    localStorage.setItem(CUSTOM_RECIPES_STORAGE_KEY, JSON.stringify(valid));
  } catch (e) {}
}

function mergeCustomRecipeLists(primaryList, secondaryList) {
  const seen = new Set();
  const merged = [];
  const pushList = (arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach((r, idx) => {
      if (!validateRecipeObject(r)) return;
      const norm = normalizeImportedRecipe({ ...r, isCustom: true }, idx);
      if (!seen.has(norm.id)) {
        seen.add(norm.id);
        merged.push(norm);
      }
    });
  };
  pushList(primaryList);
  pushList(secondaryList);
  return merged;
}

function createDefaultProfiles() {
  return [
    {
      id: 'prof_vegan_sport',
      name: 'Sport & Aufbau – 3200 kcal – REWE',
      kcalTarget: 3200,
      proteinMode: 'g',
      proteinGrams: 165,
      bodyWeight: 80,
      proteinPerKg: 2.0,
      carbFatRatio: 65,
      goal: 'muskelaufbau',
      diet: 'vegan',
      allergies: [],
      blacklistIngredients: [],
      cuisines: ['Asiatisch', 'Currys', 'Bowls', 'Pasta', 'Mexikanisch', 'Süß'],
      activeSlots: ['breakfast', 'lunch', 'snack2', 'dinner'],
      mensaDeductionEnabled: true,
      mealsCount: 4,
      equipment: ['Herd', 'Ofen', 'Airfryer', 'Mixer', 'Mikrowelle'],
      budget: 'normal',
      budgetMode: 'normal',
      fitnessMode: true,
      unitMode: 'metric',
      supermarket: 'REWE',
      dayModes: { mon: 'normal', tue: 'quick', wed: 'normal', thu: 'normal', fri: 'quick', sat: 'long', sun: 'long' },
      favorites: ['r15', 'r01'],
      blacklistedRecipes: [],
      weekStartIso: getWeekMondayIso(0),
      weekPlan: {},
      nextWeekPlan: null,
      nextDayModes: null,
      checkedShopping: {},
      shopSyncMeta: {},
      shopForceBuy: {},
      shopAmountOverrides: {},
      customShoppingItems: []
    },
    {
      id: 'prof_friend_fit',
      name: 'Alltag & Fit – 2200 kcal – REWE',
      kcalTarget: 2200,
      proteinMode: 'g',
      proteinGrams: 115,
      bodyWeight: 68,
      proteinPerKg: 1.7,
      carbFatRatio: 60,
      goal: 'halten',
      diet: 'omnivor',
      allergies: [],
      blacklistIngredients: [],
      cuisines: ['Mediterran', 'Bowls', 'Pasta', 'Hausmannskost', 'Herzhaft'],
      activeSlots: ['breakfast', 'lunch', 'dinner'],
      mensaDeductionEnabled: true,
      mealsCount: 3,
      equipment: ['Herd', 'Ofen', 'Mixer'],
      budget: 'sparsam',
      budgetMode: 'student',
      fitnessMode: true,
      unitMode: 'metric',
      supermarket: 'REWE',
      dayModes: { mon: 'normal', tue: 'normal', wed: 'quick', thu: 'normal', fri: 'out', sat: 'long', sun: 'normal' },
      favorites: [],
      blacklistedRecipes: [],
      weekStartIso: getWeekMondayIso(0),
      weekPlan: {},
      nextWeekPlan: null,
      nextDayModes: null,
      checkedShopping: {},
      shopSyncMeta: {},
      shopForceBuy: {},
      shopAmountOverrides: {},
      customShoppingItems: []
    }
  ];
}

function createCleanState(themeOverride) {
  return {
    cleanStart: true,
    activeProfileId: null,
    profiles: [],
    customRecipes: [],
    recipeNotes: {},
    recipeMacroOverrides: {},
    pantry: [],
    apiKey: '',
    theme: themeOverride || ((window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'),
    activeTab: 'planner',
    recipeSubTab: 'db',
    profileSubTab: 'settings',
    advancedProfileOpen: false,
    devModeUnlocked: false,
    welcomeBannerDismissed: true,
    aiSpeedMode: 'fast',
    aiPantryMode: 'prefer',
    plannerPantryMode: 'any',
    activeWeekOffset: 0,
    selectedDay: getTodayDayKey(),
    showAllDays: false,
    shopHideChecked: false,
    shopRange: 'all',
    shopCustomDays: DAYS.map(d => d.key),
    recipeFilter: { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false },
    lastIntegrationReport: null,
    booster: {
      mode: ['supplements', 'funfact', 'tip'][getDayOfYearIndex() % 3],
      tipIndex: getDayOfYearIndex(),
      supplementsByDate: {}
    },
    externalRecipesSource: externalRecipesList.length
      ? ('Offline-Cache (' + externalRecipesList.length + ' Rezepte geladen)')
      : 'Basis-Fallback (5 Rezepte)'
  };
}

function createDefaultState() {
  const profiles = createDefaultProfiles();
  const dedicatedKey = loadDedicatedApiKey();
  const dedicatedCustom = loadDedicatedCustomRecipes();
  const pool = getAllRecipes(dedicatedCustom, externalRecipesList);

  const state = {
    cleanStart: false,
    activeProfileId: profiles[0].id,
    profiles: profiles,
    customRecipes: dedicatedCustom,
    recipeNotes: {},
    recipeMacroOverrides: {},
    pantry: DEFAULT_PANTRY.map(p => ({ ...p, updatedAt: Date.now() })),
    apiKey: dedicatedKey,
    theme: (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light',
    activeTab: 'planner',
    recipeSubTab: 'db',
    profileSubTab: 'settings',
    advancedProfileOpen: false,
    devModeUnlocked: false,
    welcomeBannerDismissed: false,
    aiSpeedMode: 'fast',
    aiPantryMode: 'prefer',
    plannerPantryMode: 'any',
    activeWeekOffset: 0,
    selectedDay: getTodayDayKey(),
    showAllDays: false,
    shopHideChecked: false,
    shopRange: 'all',
    shopCustomDays: DAYS.map(d => d.key),
    recipeFilter: { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false },
    lastIntegrationReport: null,
    booster: {
      mode: ['supplements', 'funfact', 'tip'][getDayOfYearIndex() % 3],
      tipIndex: getDayOfYearIndex(),
      supplementsByDate: {}
    },
    externalRecipesSource: externalRecipesList.length
      ? ('Offline-Cache (' + externalRecipesList.length + ' Rezepte geladen)')
      : 'Basis-Fallback (5 Rezepte)'
  };

  state.profiles.forEach(p => {
    p.weekPlan = buildWeekPlanForProfile(p, pool, false, false);
  });
  return state;
}

function sanitizeState(parsed) {
  const fallback = createDefaultState();
  const dedicatedKey = loadDedicatedApiKey();
  const dedicatedCustom = loadDedicatedCustomRecipes();

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.profiles)) {
    return fallback;
  }

  const validProfiles = parsed.profiles.filter(p => p && typeof p === 'object' && typeof p.id === 'string' && typeof p.name === 'string');
  const isCleanStart = !!parsed.cleanStart && validProfiles.length === 0;
  if (!validProfiles.length && !isCleanStart) return fallback;

  parsed.cleanStart = isCleanStart;

  const stateCustom = Array.isArray(parsed.customRecipes) ? parsed.customRecipes : [];
  parsed.customRecipes = mergeCustomRecipeLists(dedicatedCustom, stateCustom);
  if (parsed.customRecipes.length) {
    saveDedicatedCustomRecipes(parsed.customRecipes);
  }

  // Fremden apiKey aus importierten Backups strikt ignorieren – nur lokalen Key behalten
  parsed.apiKey = dedicatedKey;

  const pool = getAllRecipes(parsed.customRecipes, externalRecipesList);
  const validSlotIds = new Set(MEAL_SLOT_DEFS.map(s => s.id));

  validProfiles.forEach(p => {
    p.kcalTarget = Math.max(1200, Math.min(5500, parseInt(p.kcalTarget, 10) || 2500));
    if (!Array.isArray(p.activeSlots) || !p.activeSlots.some(id => validSlotIds.has(id))) {
      p.activeSlots = defaultSlotsFromCount(p.mealsCount || 4);
    } else {
      p.activeSlots = p.activeSlots.filter(id => validSlotIds.has(id));
    }
    p.mealsCount = p.activeSlots.length;
    if (typeof p.mensaDeductionEnabled !== 'boolean') p.mensaDeductionEnabled = true;

    p.proteinMode = p.proteinMode === 'perKg' ? 'perKg' : 'g';
    p.proteinGrams = Math.max(40, Math.min(350, parseInt(p.proteinGrams, 10) || 130));
    p.bodyWeight = Math.max(35, Math.min(200, parseInt(p.bodyWeight, 10) || 75));
    p.proteinPerKg = Math.max(0.8, Math.min(3.5, Number(p.proteinPerKg) || 1.8));
    p.carbFatRatio = Math.max(20, Math.min(85, parseInt(p.carbFatRatio, 10) || 65));
    if (!p.dayModes || typeof p.dayModes !== 'object') {
      p.dayModes = { mon: 'normal', tue: 'normal', wed: 'quick', thu: 'normal', fri: 'normal', sat: 'long', sun: 'normal' };
    }
    const sanitizePlanObj = (planObj) => {
      DAYS.forEach(d => {
        if (Array.isArray(planObj[d.key])) {
          planObj[d.key] = planObj[d.key].filter(m => m && typeof m === 'object' && !Array.isArray(m));
          planObj[d.key].forEach((m, i) => {
            if (!m.slotId || typeof m.slotId !== 'string') {
              const slotDef = getActiveSlotDefs(p)[i];
              m.slotId = slotDef ? slotDef.id : ('slot_' + i);
            }
            m.multiplier = normalizeCustomMultiplier(m.multiplier);
            if (typeof m.isLocked !== 'boolean') m.isLocked = false;
            if (typeof m.isOut !== 'boolean') m.isOut = false;
            if (typeof m.eaten !== 'boolean') m.eaten = false;
          });
        }
      });
    };
    if (!p.weekPlan || typeof p.weekPlan !== 'object' || Array.isArray(p.weekPlan)) {
      p.weekPlan = buildWeekPlanForProfile(p, pool, false, false, undefined, undefined, 0);
    } else {
      sanitizePlanObj(p.weekPlan);
    }
    if (p.nextDayModes && typeof p.nextDayModes === 'object' && !Array.isArray(p.nextDayModes)) {
      // gültig behalten
    } else {
      p.nextDayModes = null;
    }
    if (p.nextWeekPlan && typeof p.nextWeekPlan === 'object' && !Array.isArray(p.nextWeekPlan)) {
      sanitizePlanObj(p.nextWeekPlan);
    } else {
      p.nextWeekPlan = null;
    }
    p.favorites = Array.isArray(p.favorites) ? p.favorites.filter(x => typeof x === 'string' && x.trim().length > 0) : [];
    p.blacklistedRecipes = Array.isArray(p.blacklistedRecipes) ? p.blacklistedRecipes.filter(x => typeof x === 'string' && x.trim().length > 0) : [];
    p.allergies = Array.isArray(p.allergies) ? p.allergies.filter(x => typeof x === 'string' && x.trim().length > 0) : [];
    p.blacklistIngredients = Array.isArray(p.blacklistIngredients) ? p.blacklistIngredients.filter(x => typeof x === 'string' && x.trim().length > 0) : [];
    p.cuisines = Array.isArray(p.cuisines) ? p.cuisines.filter(x => typeof x === 'string' && x.trim().length > 0) : ['Asiatisch', 'Mediterran', 'Bowls'];
    p.equipment = Array.isArray(p.equipment) ? p.equipment.filter(x => typeof x === 'string' && x.trim().length > 0) : ['Herd', 'Ofen'];
    if (!p.checkedShopping || typeof p.checkedShopping !== 'object') p.checkedShopping = {};
    if (!p.shopSyncMeta || typeof p.shopSyncMeta !== 'object') p.shopSyncMeta = {};
    if (!p.shopForceBuy || typeof p.shopForceBuy !== 'object') p.shopForceBuy = {};
    const cleanShopAmtOv = {};
    if (p.shopAmountOverrides && typeof p.shopAmountOverrides === 'object' && !Array.isArray(p.shopAmountOverrides)) {
      const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype']);
      Object.keys(p.shopAmountOverrides).forEach(k => {
        if (typeof k !== 'string' || !k || k.length > 160 || forbiddenKeys.has(k)) return;
        if (!hasOwn(p.shopAmountOverrides, k)) return;
        const rawVal = p.shopAmountOverrides[k];
        if (typeof rawVal !== 'string') return;
        const trimmed = rawVal.trim().slice(0, 40);
        if (trimmed) cleanShopAmtOv[k] = trimmed;
      });
    }
    p.shopAmountOverrides = cleanShopAmtOv;
    Object.keys(p.checkedShopping).forEach(k => {
      if (k.includes('||')) delete p.checkedShopping[k];
    });
    Object.keys(p.shopSyncMeta).forEach(k => {
      if (k.includes('||')) delete p.shopSyncMeta[k];
    });
    p.customShoppingItems = Array.isArray(p.customShoppingItems)
      ? p.customShoppingItems.filter(c => c && typeof c === 'object' && !Array.isArray(c) && typeof c.name === 'string' && c.name.trim().length > 0)
      : [];
    if (!p.supermarket) p.supermarket = 'REWE';
    if (!p.budget) p.budget = 'normal';
    if (!['normal', 'student', 'schwaben'].includes(p.budgetMode)) {
      p.budgetMode = p.budget === 'sparsam' ? 'student' : 'normal';
    }
    if (typeof p.fitnessMode !== 'boolean') p.fitnessMode = true;
    if (!['metric', 'household'].includes(p.unitMode)) p.unitMode = 'metric';
    if (!p.goal) p.goal = 'muskelaufbau';
    if (!p.diet) p.diet = 'vegan';
  });

  parsed.profiles = validProfiles;
  if (isCleanStart) {
    parsed.activeProfileId = null;
  } else if (!validProfiles.some(p => p.id === parsed.activeProfileId)) {
    parsed.activeProfileId = validProfiles[0].id;
  }
  if (typeof parsed.shopHideChecked !== 'boolean') parsed.shopHideChecked = false;
  if (parsed.shopRange !== 'custom' && !hasOwn(SHOP_RANGES, parsed.shopRange)) parsed.shopRange = 'all';
  const allDayKeys = DAYS.map(d => d.key);
  if (Array.isArray(parsed.shopCustomDays)) {
    const validCustomSet = new Set(parsed.shopCustomDays.filter(k => typeof k === 'string' && allDayKeys.includes(k)));
    parsed.shopCustomDays = validCustomSet.size ? allDayKeys.filter(k => validCustomSet.has(k)) : allDayKeys.slice();
  } else {
    parsed.shopCustomDays = allDayKeys.slice();
  }
  if (typeof parsed.devModeUnlocked !== 'boolean') parsed.devModeUnlocked = false;
  if (!['fast', 'quality'].includes(parsed.aiSpeedMode)) parsed.aiSpeedMode = 'fast';
  if (!['strict', 'prefer', 'any'].includes(parsed.aiPantryMode)) parsed.aiPantryMode = 'prefer';
  if (!['any', 'prefer', 'strict'].includes(parsed.plannerPantryMode)) parsed.plannerPantryMode = 'any';
  if (typeof parsed.welcomeBannerDismissed !== 'boolean') parsed.welcomeBannerDismissed = isCleanStart;
  if (!parsed.recipeFilter || typeof parsed.recipeFilter !== 'object') {
    parsed.recipeFilter = { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false };
  }
  if (!parsed.recipeFilter.cuisine) parsed.recipeFilter.cuisine = 'all';
  if (typeof parsed.recipeFilter.pantryReadyOnly !== 'boolean') parsed.recipeFilter.pantryReadyOnly = false;
  if (!Array.isArray(parsed.pantry)) {
    parsed.pantry = isCleanStart ? [] : DEFAULT_PANTRY.map(p => ({ ...p, updatedAt: Date.now() }));
  } else {
    const migNow = Date.now();
    parsed.pantry = parsed.pantry.filter(item => item && typeof item === 'object' && !Array.isArray(item) && typeof item.name === 'string' && item.name.trim().length > 0);
    parsed.pantry.forEach(item => {
      if (!isFinite(Number(item.updatedAt)) || Number(item.updatedAt) <= 0) {
        item.updatedAt = migNow;
      }
    });
  }
  parsed.activeWeekOffset = parsed.activeWeekOffset === 1 ? 1 : 0;
  let anyWeekRolledOver = false;
  validProfiles.forEach(p => {
    const rollRes = rolloverProfileWeekIfNeeded(p);
    if (rollRes && rollRes.rolledOver) anyWeekRolledOver = true;
  });
  if (anyWeekRolledOver) {
    parsed.activeWeekOffset = 0;
    if (typeof window !== 'undefined') {
      window.__pfWeekRolledOver = true;
    }
  }
  if (!parsed.activeTab) parsed.activeTab = 'planner';
  if (!parsed.selectedDay || !DAYS.some(d => d.key === parsed.selectedDay)) parsed.selectedDay = getTodayDayKey();
  if (!parsed.recipeSubTab) parsed.recipeSubTab = 'db';
  if (!parsed.profileSubTab) parsed.profileSubTab = 'settings';
  if (!parsed.theme) parsed.theme = 'light';
  if (!parsed.booster || typeof parsed.booster !== 'object') {
    parsed.booster = fallback.booster;
  } else {
    if (!parsed.booster.supplementsByDate || typeof parsed.booster.supplementsByDate !== 'object') {
      parsed.booster.supplementsByDate = {};
    }
    if (typeof parsed.booster.tipIndex !== 'number') parsed.booster.tipIndex = getDayOfYearIndex();
    if (!['supplements', 'funfact', 'tip'].includes(parsed.booster.mode)) parsed.booster.mode = 'supplements';
  }
  const cleanNotes = {};
  if (parsed.recipeNotes && typeof parsed.recipeNotes === 'object' && !Array.isArray(parsed.recipeNotes)) {
    const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype']);
    Object.keys(parsed.recipeNotes).forEach(k => {
      if (typeof k !== 'string' || !k || k.length > 120 || forbiddenKeys.has(k)) return;
      if (!hasOwn(parsed.recipeNotes, k)) return;
      const rawVal = parsed.recipeNotes[k];
      if (typeof rawVal !== 'string') return;
      const trimmed = rawVal.trim().slice(0, 500);
      if (trimmed) cleanNotes[k] = trimmed;
    });
  }
  parsed.recipeNotes = cleanNotes;

  const cleanMacroOverrides = {};
  if (parsed.recipeMacroOverrides && typeof parsed.recipeMacroOverrides === 'object' && !Array.isArray(parsed.recipeMacroOverrides)) {
    const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype']);
    Object.keys(parsed.recipeMacroOverrides).forEach(k => {
      if (typeof k !== 'string' || !k || k.length > 120 || forbiddenKeys.has(k)) return;
      if (!hasOwn(parsed.recipeMacroOverrides, k)) return;
      const ov = parsed.recipeMacroOverrides[k];
      if (!ov || typeof ov !== 'object' || Array.isArray(ov)) return;
      const rawKcal = ov.kcal;
      const rawP = ov.p !== undefined ? ov.p : ov.protein;
      const rawC = ov.c !== undefined ? ov.c : ov.carbs;
      const rawF = ov.f !== undefined ? ov.f : ov.fat;
      const kcal = Number(rawKcal);
      const p = Number(rawP);
      const c = Number(rawC);
      const f = Number(rawF);
      if (rawKcal === '' || rawKcal === null || rawP === '' || rawP === null || rawC === '' || rawC === null || rawF === '' || rawF === null) return;
      if (!isFinite(kcal) || kcal < 0 || kcal > 5000) return;
      if (!isFinite(p) || p < 0 || p > 500) return;
      if (!isFinite(c) || c < 0 || c > 500) return;
      if (!isFinite(f) || f < 0 || f > 500) return;
      cleanMacroOverrides[k] = {
        kcal: Math.round(kcal),
        p: Math.round(p),
        c: Math.round(c),
        f: Math.round(f)
      };
    });
  }
  parsed.recipeMacroOverrides = cleanMacroOverrides;
  parsed.lastIntegrationReport = null;
  if (!parsed.externalRecipesSource) parsed.externalRecipesSource = fallback.externalRecipesSource;
  return parsed;
}

function loadCachedExternalRecipes() {
  try {
    const raw = localStorage.getItem(EXTERNAL_RECIPES_CACHE_KEY);
    if (!raw) return [];
    const res = parseAndValidateRecipesPayload(raw, { isExternal: true });
    return res.ok ? res.validRecipes : [];
  } catch (e) {
    return [];
  }
}

function hasExistingUserState() {
  try {
    return !!localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    return false;
  }
}

function loadState() {
  externalRecipesList = loadCachedExternalRecipes();
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    return createDefaultState();
  }

  // Falls STORAGE_KEY leer ist, aber ein gültiges Notfall-Backup unter prepflow_state_corrupted liegt
  // (z. B. nach einem früheren Startup-Fehler), automatisch & verlustfrei wiederherstellen.
  if (!raw) {
    try {
      const rescuedRaw = localStorage.getItem('prepflow_state_corrupted');
      if (rescuedRaw) {
        const rescuedParsed = JSON.parse(rescuedRaw);
        if (rescuedParsed && typeof rescuedParsed === 'object' && Array.isArray(rescuedParsed.profiles)) {
          const restored = sanitizeState(rescuedParsed);
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(restored));
            localStorage.removeItem('prepflow_state_corrupted');
          } catch (_) {}
          return restored;
        }
      }
    } catch (_) {}
    return createDefaultState();
  }

  // Schritt 1: JSON parsen – NUR bei echtem JSON-Syntaxfehler den Key als beschädigt auslagern
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    try {
      localStorage.setItem('prepflow_state_corrupted', raw);
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
    if (typeof window !== 'undefined') {
      window.__pfCorruptedBackupRecovered = true;
    }
    return createDefaultState();
  }

  // Schritt 2: sanitizeState separat absichern – bei einem Code-Fehler niemals STORAGE_KEY löschen!
  try {
    return sanitizeState(parsed);
  } catch (e) {
    return createDefaultState();
  }
}

let appState = null;
appState = loadState();

function saveState() {
  try {
    appState.apiKey = sanitizeApiKey(appState.apiKey);
    saveDedicatedApiKey(appState.apiKey);
    saveDedicatedCustomRecipes(appState.customRecipes);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch (e) {
    const isQuota = e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22);
    if (isQuota && typeof showToast === 'function') {
      showToast('⚠️ Browser-Speicher voll! Bitte Backup exportieren oder alte Daten aufräumen.', 'error');
    }
  }
}

function resetAppToCleanState() {
  const keepTheme = appState && appState.theme ? appState.theme : undefined;
  const keepKey = loadDedicatedApiKey() || sanitizeApiKey(appState && appState.apiKey);
  const keepCustom = mergeCustomRecipeLists(
    loadDedicatedCustomRecipes(),
    Array.isArray(appState && appState.customRecipes) ? appState.customRecipes : []
  );
  const protectedKeys = new Set([
    EXTERNAL_RECIPES_CACHE_KEY,
    API_KEY_STORAGE_KEY,
    CUSTOM_RECIPES_STORAGE_KEY
  ]);
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !protectedKeys.has(k) && (k === STORAGE_KEY || k.indexOf('prepflow') === 0)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
  } catch (e) {}
  if (typeof clearGeminiModelCaches === 'function') clearGeminiModelCaches();
  appState = createCleanState(keepTheme);
  if (keepKey) appState.apiKey = keepKey;
  if (keepCustom.length) appState.customRecipes = keepCustom;
  saveState();
  return appState;
}

function resetAppForGuidedSetup() {
  const keepTheme = appState && appState.theme ? appState.theme : undefined;
  const keepKey = loadDedicatedApiKey() || sanitizeApiKey(appState && appState.apiKey);
  const keepCustom = mergeCustomRecipeLists(
    loadDedicatedCustomRecipes(),
    Array.isArray(appState && appState.customRecipes) ? appState.customRecipes : []
  );
  appState = createCleanState(keepTheme);
  if (keepKey) appState.apiKey = keepKey;
  if (keepCustom.length) appState.customRecipes = keepCustom;
  saveState();
  return appState;
}

function createProfileFromWizardData(data) {
  const d = data || {};
  const name = String(d.name || '').trim() || 'Mein Profil';
  const fitnessMode = d.fitnessMode !== false;
  const kcal = Math.max(1200, Math.min(4800, parseInt(d.kcalTarget, 10) || 2200));
  const market = SUPERMARKETS.includes(d.supermarket) ? d.supermarket : 'REWE';
  const budgetMode = ['normal', 'student', 'schwaben'].includes(d.budgetMode) ? d.budgetMode : 'normal';
  const diet = DIETS.some(x => x.id === d.diet) ? d.diet : 'omnivor';
  const unitMode = d.unitMode === 'household' ? 'household' : 'metric';
  const validSlotIds = new Set(MEAL_SLOT_DEFS.map(s => s.id));
  let activeSlots = Array.isArray(d.activeSlots) ? d.activeSlots.filter(id => validSlotIds.has(id)) : ['breakfast', 'lunch', 'dinner'];
  if (!activeSlots.length) activeSlots = ['dinner'];
  activeSlots = MEAL_SLOT_DEFS.map(s => s.id).filter(id => activeSlots.includes(id));

  const allergies = Array.isArray(d.allergies) ? d.allergies.filter(a => ALLERGENS.includes(a)) : [];
  const cuisines = Array.isArray(d.cuisines) && d.cuisines.length
    ? d.cuisines.filter(c => CUISINES.includes(c))
    : ['Mediterran', 'Bowls', 'Pasta', 'Herzhaft'];

  const newProf = {
    id: 'prof_' + Date.now(),
    name: name,
    kcalTarget: kcal,
    proteinMode: 'g',
    proteinGrams: Math.round(kcal * 0.052),
    bodyWeight: 75,
    proteinPerKg: 1.8,
    carbFatRatio: 65,
    goal: 'halten',
    diet: diet,
    allergies: allergies,
    blacklistIngredients: [],
    cuisines: cuisines,
    activeSlots: activeSlots,
    mensaDeductionEnabled: d.mensaDeductionEnabled !== false,
    mealsCount: activeSlots.length,
    equipment: ['Herd', 'Ofen', 'Mixer'],
    budget: budgetMode === 'normal' ? 'normal' : 'sparsam',
    budgetMode: budgetMode,
    fitnessMode: fitnessMode,
    unitMode: unitMode,
    supermarket: market,
    dayModes: { mon: 'normal', tue: 'normal', wed: 'quick', thu: 'normal', fri: 'normal', sat: 'long', sun: 'normal' },
    favorites: [],
    blacklistedRecipes: [],
    weekStartIso: getWeekMondayIso(0),
    weekPlan: {},
    nextWeekPlan: null,
    nextDayModes: null,
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    shopAmountOverrides: {},
    customShoppingItems: []
  };

  newProf.weekPlan = buildWeekPlanForProfile(newProf, getAllRecipes(), false, false);
  appState.profiles.push(newProf);
  appState.activeProfileId = newProf.id;
  appState.cleanStart = false;
  appState.welcomeBannerDismissed = true;
  appState.activeTab = 'planner';
  saveState();
  return newProf;
}

function restoreDemoSetup() {
  const keepTheme = appState && appState.theme ? appState.theme : undefined;
  const keepKey = sanitizeApiKey(appState && appState.apiKey);
  const keepCustom = Array.isArray(appState && appState.customRecipes) ? appState.customRecipes : [];
  appState = createDefaultState();
  if (keepTheme) appState.theme = keepTheme;
  if (keepKey) appState.apiKey = keepKey;
  if (keepCustom.length) appState.customRecipes = keepCustom;
  appState.welcomeBannerDismissed = true;
  saveState();
  return appState;
}

function createProfileFromPreset(presetId, supermarketOverride) {
  const pr = PROFILE_PRESETS.find(x => x.id === presetId) || PROFILE_PRESETS[0];
  const market = supermarketOverride || 'REWE';
  const activeSlots = Array.isArray(pr.activeSlots) && pr.activeSlots.length ? [...pr.activeSlots] : ['breakfast', 'lunch', 'dinner'];

  const newProf = {
    id: 'prof_' + Date.now(),
    name: pr.label + ' – ' + pr.kcalTarget + ' kcal – ' + market,
    kcalTarget: pr.kcalTarget,
    proteinMode: 'g',
    proteinGrams: pr.proteinGrams || Math.round(pr.kcalTarget * 0.052),
    bodyWeight: 75,
    proteinPerKg: 1.8,
    carbFatRatio: 65,
    goal: pr.goal || 'halten',
    diet: pr.diet || 'omnivor',
    allergies: [],
    blacklistIngredients: [],
    cuisines: Array.isArray(pr.cuisines) ? [...pr.cuisines] : ['Mediterran', 'Bowls', 'Pasta'],
    activeSlots: activeSlots,
    mensaDeductionEnabled: pr.mensaDeductionEnabled !== false,
    mealsCount: activeSlots.length,
    equipment: ['Herd', 'Ofen', 'Mixer'],
    budget: (pr.budgetMode === 'student' || pr.budgetMode === 'schwaben') ? 'sparsam' : 'normal',
    budgetMode: ['normal', 'student', 'schwaben'].includes(pr.budgetMode) ? pr.budgetMode : 'normal',
    fitnessMode: true,
    unitMode: 'metric',
    supermarket: market,
    dayModes: { mon: 'normal', tue: 'normal', wed: 'quick', thu: 'normal', fri: 'normal', sat: 'long', sun: 'normal' },
    favorites: [],
    blacklistedRecipes: [],
    weekStartIso: getWeekMondayIso(0),
    weekPlan: {},
    nextWeekPlan: null,
    nextDayModes: null,
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    shopAmountOverrides: {},
    customShoppingItems: []
  };

  newProf.weekPlan = buildWeekPlanForProfile(newProf, getAllRecipes(), false, false);
  appState.profiles.push(newProf);
  appState.activeProfileId = newProf.id;
  appState.cleanStart = false;
  appState.welcomeBannerDismissed = true;
  appState.activeTab = 'planner';
  saveState();
  return newProf;
}

function getActiveProfile(stateObj) {
  const st = stateObj || appState;
  if (!st || !Array.isArray(st.profiles) || !st.profiles.length) return null;
  return st.profiles.find(p => p.id === st.activeProfileId) || st.profiles[0];
}

function getRecipeMacroOverride(recipeId) {
  if (!recipeId || typeof recipeId !== 'string') return null;
  const overrides = (typeof appState !== 'undefined' && appState && appState.recipeMacroOverrides && typeof appState.recipeMacroOverrides === 'object')
    ? appState.recipeMacroOverrides
    : null;
  if (!overrides) return null;
  if (hasOwn(overrides, recipeId) && overrides[recipeId] && typeof overrides[recipeId] === 'object') {
    return overrides[recipeId];
  }
  if (hasOwn(FALLBACK_TO_EXTERNAL_ID_MAP, recipeId)) {
    const mappedId = FALLBACK_TO_EXTERNAL_ID_MAP[recipeId];
    if (hasOwn(overrides, mappedId) && overrides[mappedId] && typeof overrides[mappedId] === 'object') {
      return overrides[mappedId];
    }
  }
  return null;
}

function applyRecipeMacroOverride(recipe) {
  if (!recipe || typeof recipe !== 'object' || !recipe.id) return recipe;
  if (recipe.hasMacroOverride) return recipe;
  const ov = getRecipeMacroOverride(recipe.id);
  if (!ov) return recipe;
  const baseKcal = Number(recipe.kcal) || 0;
  const baseP = Number(recipe.protein) || 0;
  const baseC = Number(recipe.carbs) || 0;
  const baseF = Number(recipe.fat) || 0;
  return {
    ...recipe,
    kcal: ov.kcal,
    protein: ov.p,
    carbs: ov.c,
    fat: ov.f,
    p: ov.p,
    c: ov.c,
    f: ov.f,
    hasMacroOverride: true,
    _baseMacros: {
      kcal: baseKcal,
      protein: baseP,
      carbs: baseC,
      fat: baseF,
      p: baseP,
      c: baseC,
      f: baseF
    }
  };
}

function rebalanceAffectedDaysForRecipe(recipeId) {
  const profile = getActiveProfile();
  if (!profile) return;
  const mappedId = hasOwn(FALLBACK_TO_EXTERNAL_ID_MAP, recipeId) ? FALLBACK_TO_EXTERNAL_ID_MAP[recipeId] : null;
  const offsets = [0];
  if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') offsets.push(1);
  offsets.forEach(off => {
    const plan = off === 1 ? profile.nextWeekPlan : profile.weekPlan;
    if (!plan || typeof plan !== 'object') return;
    DAYS.forEach(d => {
      const meals = Array.isArray(plan[d.key]) ? plan[d.key] : [];
      const usesRecipe = meals.some(m => m && !m.isOut && (
        m.recipeId === recipeId ||
        (mappedId && m.recipeId === mappedId) ||
        (hasOwn(FALLBACK_TO_EXTERNAL_ID_MAP, m.recipeId) && FALLBACK_TO_EXTERNAL_ID_MAP[m.recipeId] === recipeId)
      ));
      if (usesRecipe) {
        rebalanceDayPortionsForProfile(profile, d.key, undefined, off);
        syncMealPrepAfterDayChange(profile, d.key, off);
      }
    });
  });
}

function setRecipeMacroOverride(recipeId, macros) {
  if (!recipeId || typeof recipeId !== 'string' || recipeId.length > 120) return null;
  if (recipeId === '__proto__' || recipeId === 'constructor' || recipeId === 'prototype') return null;
  if (!macros || typeof macros !== 'object') return null;

  const rawKcal = macros.kcal;
  const rawP = macros.p !== undefined ? macros.p : macros.protein;
  const rawC = macros.c !== undefined ? macros.c : macros.carbs;
  const rawF = macros.f !== undefined ? macros.f : macros.fat;
  const kcal = Number(rawKcal);
  const p = Number(rawP);
  const c = Number(rawC);
  const f = Number(rawF);

  if (!isFinite(kcal) || kcal < 0 || kcal > 5000) return null;
  if (!isFinite(p) || p < 0 || p > 500) return null;
  if (!isFinite(c) || c < 0 || c > 500) return null;
  if (!isFinite(f) || f < 0 || f > 500) return null;

  if (!appState.recipeMacroOverrides || typeof appState.recipeMacroOverrides !== 'object' || Array.isArray(appState.recipeMacroOverrides)) {
    appState.recipeMacroOverrides = {};
  }

  const entry = {
    kcal: Math.round(kcal),
    p: Math.round(p),
    c: Math.round(c),
    f: Math.round(f)
  };
  appState.recipeMacroOverrides[recipeId] = entry;
  rebalanceAffectedDaysForRecipe(recipeId);
  saveState();
  return entry;
}

function clearRecipeMacroOverride(recipeId) {
  if (!recipeId || typeof recipeId !== 'string') return;
  if (appState.recipeMacroOverrides && typeof appState.recipeMacroOverrides === 'object') {
    delete appState.recipeMacroOverrides[recipeId];
    if (hasOwn(FALLBACK_TO_EXTERNAL_ID_MAP, recipeId)) {
      delete appState.recipeMacroOverrides[FALLBACK_TO_EXTERNAL_ID_MAP[recipeId]];
    }
  }
  rebalanceAffectedDaysForRecipe(recipeId);
  saveState();
}

function getAllRecipes(customOverride, externalOverride) {
  const seen = new Set();
  const merged = [];
  const addList = (arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach(r => {
      if (r && r.id && !seen.has(r.id)) {
        seen.add(r.id);
        merged.push(applyRecipeMacroOverride(r));
      }
    });
  };
  const customList = customOverride !== undefined
    ? customOverride
    : (typeof appState !== 'undefined' && appState ? appState.customRecipes : []);
  addList(customList);
  const ext = externalOverride !== undefined ? externalOverride : externalRecipesList;
  if (ext && ext.length > 0) {
    addList(ext);
  } else {
    addList(FALLBACK_RECIPES);
  }
  return merged;
}

function getRecipeById(id, poolOverride) {
  if (!id || typeof id !== 'string') return null;
  const list = poolOverride || getAllRecipes();
  const direct = list.find(r => r && r.id === id);
  if (direct) return applyRecipeMacroOverride(direct);
  if (hasOwn(FALLBACK_TO_EXTERNAL_ID_MAP, id)) {
    const mappedId = FALLBACK_TO_EXTERNAL_ID_MAP[id];
    const mapped = list.find(r => r && r.id === mappedId) || null;
    return mapped ? applyRecipeMacroOverride(mapped) : null;
  }
  return null;
}

function getRecipeNote(recipeId) {
  if (!recipeId || typeof recipeId !== 'string') return '';
  const notes = (appState && appState.recipeNotes && typeof appState.recipeNotes === 'object')
    ? appState.recipeNotes
    : null;
  if (!notes) return '';
  if (hasOwn(notes, recipeId) && typeof notes[recipeId] === 'string') {
    return notes[recipeId];
  }
  if (hasOwn(FALLBACK_TO_EXTERNAL_ID_MAP, recipeId)) {
    const mappedId = FALLBACK_TO_EXTERNAL_ID_MAP[recipeId];
    if (hasOwn(notes, mappedId) && typeof notes[mappedId] === 'string') {
      return notes[mappedId];
    }
  }
  return '';
}

function setRecipeNote(recipeId, rawText) {
  if (!recipeId || typeof recipeId !== 'string' || recipeId.length > 120) return '';
  if (recipeId === '__proto__' || recipeId === 'constructor' || recipeId === 'prototype') return '';
  if (!appState.recipeNotes || typeof appState.recipeNotes !== 'object' || Array.isArray(appState.recipeNotes)) {
    appState.recipeNotes = {};
  }
  const cleaned = String(rawText == null ? '' : rawText).trim().slice(0, 500);
  if (!cleaned) {
    delete appState.recipeNotes[recipeId];
  } else {
    appState.recipeNotes[recipeId] = cleaned;
  }
  saveState();
  return cleaned;
}

function migrateFallbackIdsInProfile(profile, pool) {
  if (!profile || !pool || !pool.length) return false;
  const poolIds = new Set(pool.map(r => r.id));
  let changed = false;

  const mapId = (id) => {
    const mapped = hasOwn(FALLBACK_TO_EXTERNAL_ID_MAP, id) ? FALLBACK_TO_EXTERNAL_ID_MAP[id] : null;
    return (mapped && poolIds.has(mapped)) ? mapped : id;
  };

  if (Array.isArray(profile.favorites)) {
    const nextFavs = Array.from(new Set(profile.favorites.map(mapId)));
    if (nextFavs.length !== profile.favorites.length || nextFavs.some((id, i) => id !== profile.favorites[i])) {
      profile.favorites = nextFavs;
      changed = true;
    }
  }
  if (Array.isArray(profile.blacklistedRecipes)) {
    const nextBl = Array.from(new Set(profile.blacklistedRecipes.map(mapId)));
    if (nextBl.length !== profile.blacklistedRecipes.length || nextBl.some((id, i) => id !== profile.blacklistedRecipes[i])) {
      profile.blacklistedRecipes = nextBl;
      changed = true;
    }
  }
  const plansToMigrate = [profile.weekPlan];
  if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') plansToMigrate.push(profile.nextWeekPlan);
  plansToMigrate.forEach(plan => {
    if (!plan || typeof plan !== 'object') return;
    DAYS.forEach(d => {
      const items = plan[d.key] || [];
      items.forEach(m => {
        if (m && m.recipeId) {
          const nextId = mapId(m.recipeId);
          if (nextId !== m.recipeId) {
            m.recipeId = nextId;
            changed = true;
          }
        }
      });
    });
  });

  return changed;
}

function repairWeekPlanForProfile(profile, pool, rebuildFallbackOnly) {
  if (!profile) return false;
  let changed = migrateFallbackIdsInProfile(profile, pool);
  const fallbackIds = new Set(FALLBACK_RECIPES.map(r => r.id));
  const externalMappedIds = new Set(Object.values(FALLBACK_TO_EXTERNAL_ID_MAP));

  const checkAndRepairOffset = (off) => {
    const plan = off === 1 ? profile.nextWeekPlan : profile.weekPlan;
    if (!plan || typeof plan !== 'object') return;
    let usesOnlyStarterSet = true;
    let hasAnyMeal = false;
    let hasInvalidId = false;

    DAYS.forEach(d => {
      const items = plan[d.key] || [];
      items.forEach(m => {
        hasAnyMeal = true;
        if (!getRecipeById(m.recipeId, pool)) hasInvalidId = true;
        if (!fallbackIds.has(m.recipeId) && !externalMappedIds.has(m.recipeId)) usesOnlyStarterSet = false;
      });
    });

    if (hasInvalidId || (rebuildFallbackOnly && hasAnyMeal && usesOnlyStarterSet && pool.length > FALLBACK_RECIPES.length)) {
      setProfileWeekPlan(profile, buildWeekPlanForProfile(profile, pool, false, true, undefined, undefined, off), off);
      changed = true;
    }
  };

  checkAndRepairOffset(0);
  if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
    checkAndRepairOffset(1);
  }
  return changed;
}

function repairAllProfilePlans(rebuildFallbackOnly) {
  const all = getAllRecipes();
  let changed = false;
  (appState.profiles || []).forEach(p => {
    if (repairWeekPlanForProfile(p, all, rebuildFallbackOnly)) changed = true;
  });
  if (changed) saveState();
  return changed;
}

function isUserCurrentlyInteractingWithUI() {
  try {
    const modal = document.getElementById('modal-backdrop');
    if (modal && !modal.classList.contains('hidden')) return true;
    const activeEl = document.activeElement;
    if (activeEl && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName)) return true;
  } catch (e) {}
  return false;
}

async function loadExternalRecipes() {
  if (externalRecipesList.length > 0) {
    appState.externalRecipesSource = 'Offline-Cache (' + externalRecipesList.length + ' Rezepte geladen)';
  }
  try {
    if (window.location.protocol === 'file:') {
      lastRecipesDiagnostic = 'Lokal geöffnet (file://): Browser blockiert fetch("./recipes.json") per CORS. Bitte über GitHub Pages/Webserver öffnen oder JSON manuell importieren.';
      if (typeof renderApp === 'function' && !isUserCurrentlyInteractingWithUI()) renderApp();
      return;
    }
    const res = await fetch('./recipes.json', { cache: 'no-cache' });
    if (!res.ok) {
      const reason = res.status === 404 ? 'Datei nicht gefunden' : (res.statusText || 'Unbekannter HTTP-Fehler');
      lastRecipesDiagnostic = 'fetch("./recipes.json") fehlgeschlagen: HTTP ' + res.status + ' – ' + reason;
      if (typeof renderApp === 'function' && !isUserCurrentlyInteractingWithUI()) renderApp();
      return;
    }
    const rawText = await res.text();
    const parsedRes = parseAndValidateRecipesPayload(rawText, { isExternal: true });
    if (!parsedRes.ok || !parsedRes.validRecipes.length) {
      const preview = rawText.slice(0, 90).replace(/\s+/g, ' ');
      lastRecipesDiagnostic = 'recipes.json geladen, aber Fehler beim Parsen: ' + (parsedRes.error || 'Keine gültigen Rezepte') + ' | Anfang: "' + preview + '"';
      if (typeof renderApp === 'function' && !isUserCurrentlyInteractingWithUI()) renderApp();
      return;
    }

    let prevCacheStr = null;
    try {
      prevCacheStr = localStorage.getItem(EXTERNAL_RECIPES_CACHE_KEY);
    } catch (e) {}
    const nextCacheStr = JSON.stringify(parsedRes.validRecipes);
    const hasChanged = !prevCacheStr || prevCacheStr !== nextCacheStr;

    lastRecipesDiagnostic = null;
    externalRecipesList = parsedRes.validRecipes;
    try {
      localStorage.setItem(EXTERNAL_RECIPES_CACHE_KEY, nextCacheStr);
    } catch (e) {}

    appState.customRecipes = mergeCustomRecipeLists(appState.customRecipes, loadDedicatedCustomRecipes());
    appState.externalRecipesSource = 'recipes.json (' + externalRecipesList.length + ' Rezepte geladen)';
    repairAllProfilePlans(true);
    saveState();
    if (typeof renderApp === 'function' && !isUserCurrentlyInteractingWithUI()) renderApp();
    if (hasChanged && typeof showToast === 'function') {
      showToast('📚 ' + externalRecipesList.length + ' Rezepte aktualisiert', 'success', 1800);
    }
  } catch (e) {
    lastRecipesDiagnostic = 'fetch("./recipes.json") Netzwerk-/Laufzeitfehler: ' + (e && e.message ? e.message : String(e));
    if (typeof renderApp === 'function' && !isUserCurrentlyInteractingWithUI()) renderApp();
  }
}

/*************************************************************************
 * 4. MAKRO-ENGINE, ALLERGIE-SCHUTZ, MENSA-LOGIK & WOCHENPLAN-GENERATOR
 *************************************************************************/
function getMensaDeductionInfo(profile) {
  const activeIds = new Set(getActiveSlotDefs(profile).map(s => s.id));
  const missingMainCount = MEAL_SLOT_DEFS.filter(s => s.isMain && !activeIds.has(s.id)).length;
  const enabled = profile.mensaDeductionEnabled !== false;
  const deductedKcal = enabled ? (missingMainCount * MENSA_DEDUCTION_KCAL) : 0;
  const baseKcal = Math.max(1200, Math.min(5500, Number(profile.kcalTarget) || 2500));
  const effectiveKcal = Math.max(600, baseKcal - deductedKcal);
  return { baseKcal, effectiveKcal, deductedKcal, missingMainCount, enabled };
}

function getMacroTargets(profile) {
  const mensa = getMensaDeductionInfo(profile);
  const fullKcal = mensa.baseKcal;
  const effectiveKcal = mensa.effectiveKcal;
  const scaleRatio = effectiveKcal / Math.max(1, fullKcal);

  const fullProtein = profile.proteinMode === 'perKg'
    ? Math.round((Number(profile.bodyWeight) || 75) * (Number(profile.proteinPerKg) || 1.8))
    : Math.round(Number(profile.proteinGrams) || 130);

  const protein = Math.max(30, Math.round(fullProtein * scaleRatio));
  const proteinKcal = protein * 4;
  const remKcal = Math.max(150, effectiveKcal - proteinKcal);
  const carbShare = Math.max(20, Math.min(85, Number(profile.carbFatRatio) || 65)) / 100;
  const carbs = Math.round((remKcal * carbShare) / 4);
  const fat = Math.round((remKcal * (1 - carbShare)) / 9);

  return {
    kcal: Math.round(effectiveKcal),
    fullKcal: Math.round(fullKcal),
    deductedKcal: mensa.deductedKcal,
    protein,
    fullProtein,
    carbs,
    fat
  };
}

function isMainMealSlot(meal) {
  if (!meal) return false;
  if (meal.slotId) {
    const def = MEAL_SLOT_DEFS.find(s => s.id === meal.slotId);
    if (def) return !!def.isMain;
    if (meal.slotId === 'breakfast' || meal.slotId === 'lunch' || meal.slotId === 'dinner') return true;
  }
  return meal.category === 'breakfast' || meal.category === 'main';
}

function getDayOutDeductionInfo(profile, dayKey, mealsOverride, weekOffsetOverride) {
  const mensa = getMensaDeductionInfo(profile);
  const plan = !Array.isArray(mealsOverride) && profile ? getProfileWeekPlan(profile, weekOffsetOverride) : null;
  const meals = Array.isArray(mealsOverride)
    ? mealsOverride
    : ((plan && Array.isArray(plan[dayKey])) ? plan[dayKey] : []);

  const outMeals = meals.filter(m => m && m.isOut);
  const outMainCount = outMeals.filter(m => isMainMealSlot(m)).length;
  const outSnackCount = outMeals.length - outMainCount;

  if (!outMeals.length) {
    return {
      baseKcal: mensa.baseKcal,
      effectiveKcal: mensa.effectiveKcal,
      dayTargetKcal: mensa.effectiveKcal,
      dayOutDeductedKcal: 0,
      totalDeductedKcal: mensa.deductedKcal,
      outCount: 0,
      outMainCount: 0,
      outSnackCount: 0,
      enabled: mensa.enabled
    };
  }

  const activeMeals = meals.filter(m => m && !m.isOut);
  if (!activeMeals.length) {
    return {
      baseKcal: mensa.baseKcal,
      effectiveKcal: mensa.effectiveKcal,
      dayTargetKcal: 0,
      dayOutDeductedKcal: mensa.effectiveKcal,
      totalDeductedKcal: mensa.baseKcal,
      outCount: outMeals.length,
      outMainCount,
      outSnackCount,
      enabled: mensa.enabled
    };
  }

  let dayOutDeductedKcal = 0;
  let dayTargetKcal = mensa.effectiveKcal;

  if (mensa.enabled) {
    const snackOutDeduction = 250;
    const rawDeduct = (outMainCount * MENSA_DEDUCTION_KCAL) + (outSnackCount * snackOutDeduction);
    dayTargetKcal = Math.max(400, mensa.effectiveKcal - rawDeduct);
    dayOutDeductedKcal = Math.max(0, mensa.effectiveKcal - dayTargetKcal);
  } else {
    const allShareSum = meals.reduce((sum, m) => sum + (Number(m && m.share) || 0.25), 0) || 1;
    const activeShareSum = activeMeals.reduce((sum, m) => sum + (Number(m.share) || 0.25), 0);
    dayTargetKcal = Math.round(mensa.effectiveKcal * (activeShareSum / allShareSum));
    dayOutDeductedKcal = Math.max(0, Math.round(mensa.effectiveKcal - dayTargetKcal));
  }

  return {
    baseKcal: mensa.baseKcal,
    effectiveKcal: mensa.effectiveKcal,
    dayTargetKcal: Math.round(dayTargetKcal),
    dayOutDeductedKcal: Math.round(dayOutDeductedKcal),
    totalDeductedKcal: Math.round(mensa.deductedKcal + dayOutDeductedKcal),
    outCount: outMeals.length,
    outMainCount,
    outSnackCount,
    enabled: mensa.enabled
  };
}

function getDayMacroTargets(profile, dayKey, weekOffsetOverride) {
  const baseTargets = getMacroTargets(profile);
  const dayInfo = getDayOutDeductionInfo(profile, dayKey, undefined, weekOffsetOverride);
  if (!dayInfo.outCount) {
    return {
      ...baseTargets,
      dayOutDeductedKcal: 0,
      outCount: 0
    };
  }

  const dayKcal = dayInfo.dayTargetKcal;
  if (dayKcal <= 0) {
    return {
      kcal: 0,
      fullKcal: baseTargets.fullKcal,
      deductedKcal: dayInfo.totalDeductedKcal,
      dayOutDeductedKcal: dayInfo.dayOutDeductedKcal,
      outCount: dayInfo.outCount,
      protein: 0,
      fullProtein: baseTargets.fullProtein,
      carbs: 0,
      fat: 0
    };
  }

  const scaleRatio = dayKcal / Math.max(1, baseTargets.fullKcal);
  const protein = Math.max(25, Math.round(baseTargets.fullProtein * scaleRatio));
  const proteinKcal = protein * 4;
  const remKcal = Math.max(100, dayKcal - proteinKcal);
  const carbShare = Math.max(20, Math.min(85, Number(profile.carbFatRatio) || 65)) / 100;
  const carbs = Math.round((remKcal * carbShare) / 4);
  const fat = Math.round((remKcal * (1 - carbShare)) / 9);

  return {
    kcal: Math.round(dayKcal),
    fullKcal: baseTargets.fullKcal,
    deductedKcal: dayInfo.totalDeductedKcal,
    dayOutDeductedKcal: dayInfo.dayOutDeductedKcal,
    outCount: dayInfo.outCount,
    protein,
    fullProtein: baseTargets.fullProtein,
    carbs,
    fat
  };
}

function getNormalizedSlotsForProfile(profile) {
  const defs = getActiveSlotDefs(profile);
  const totalWeight = defs.reduce((sum, s) => sum + s.weight, 0) || 1;
  return defs.map(s => ({
    slotId: s.id,
    slotLabel: s.label,
    category: s.category,
    share: s.weight / totalWeight
  }));
}

function isLiquidIngredient(ingredientName) {
  const low = String(ingredientName || '').trim().toLowerCase();
  if (!low) return false;
  const dryExclusions = ['pulver', 'granulat', 'flocken', 'trocken', 'würfel', 'gewürz'];
  if (dryExclusions.some(ex => low.includes(ex))) return false;
  const kws = Array.isArray(LIQUID_INGREDIENT_KEYWORDS) ? LIQUID_INGREDIENT_KEYWORDS : [];
  return kws.some(kw => low.includes(kw));
}

function normalizeUnitAndAmount(amount, unit, ingredientName) {
  const num = Number(amount) || 0;
  const u = String(unit || '').trim();
  const lower = u.toLowerCase();
  if (lower === 'kg') return { amount: num * 1000, unit: 'g' };
  if (lower === 'l' || lower === 'liter') return { amount: num * 1000, unit: 'ml' };
  if (lower === 'el' || lower === 'tl') {
    const isLiq = isLiquidIngredient(ingredientName);
    const lowIng = String(ingredientName || '').trim().toLowerCase();
    const isLightDry = !isLiq && Array.isArray(HOUSEHOLD_LIGHT_DRY_KEYWORDS)
      && HOUSEHOLD_LIGHT_DRY_KEYWORDS.some(kw => lowIng.includes(kw));
    const factor = lower === 'el' ? (isLightDry ? 10 : 15) : (isLightDry ? 3 : 5);
    return { amount: num * factor, unit: isLiq ? 'ml' : 'g' };
  }
  if (lower === 'g' || lower === 'gramm') return { amount: num, unit: 'g' };
  if (lower === 'ml') return { amount: num, unit: 'ml' };
  if (lower === 'stk' || lower === 'stück' || lower === 'stck') return { amount: num, unit: 'Stk' };
  return { amount: num, unit: u || 'Stk' };
}

function roundSmartAmount(amount, unit, isShopping) {
  const val = Number(amount) || 0;
  if (val <= 0) return 0;
  if (unit === 'g' || unit === 'ml') {
    if (val < 15) return Math.max(5, Math.round(val / 5) * 5);
    if (val < 100) return Math.round(val / 5) * 5;
    if (val < 500) return Math.round(val / 10) * 10;
    return Math.round(val / 25) * 25;
  }
  if (unit === 'Stk' || unit === 'Scheiben') {
    if (isShopping) return Math.max(1, Math.ceil(val));
    if (val < 0.5) return Math.max(0.25, Math.round(val * 4) / 4);
    return Math.max(0.5, Math.round(val * 2) / 2);
  }
  return Math.round(val * 2) / 2;
}

function isSpoonFriendlyIngredient(ingredientName) {
  const low = String(ingredientName || '').trim().toLowerCase();
  if (!low) return false;
  return HOUSEHOLD_SPOON_KEYWORDS.some(kw => low.includes(kw));
}

function formatHouseholdAmount(amount, unit, ingredientName) {
  const norm = normalizeUnitAndAmount(amount, unit, typeof ingredientName !== 'undefined' ? ingredientName : undefined);
  if (norm.unit !== 'g' && norm.unit !== 'ml') return null;
  if (norm.amount <= 0 || norm.amount > 60) return null;
  if (!isSpoonFriendlyIngredient(ingredientName)) return null;

  const low = String(ingredientName || '').trim().toLowerCase();
  const isLightDry = norm.unit === 'g' && HOUSEHOLD_LIGHT_DRY_KEYWORDS.some(kw => low.includes(kw));
  const roundedMetric = roundSmartAmount(norm.amount, norm.unit, false);
  const metricSuffix = ' (' + String(roundedMetric).replace('.', ',') + ' ' + norm.unit + ')';

  // Bei leichten trockenen Zutaten (z. B. Zimt, Hefeflocken) sind 1 TL ≈ 3 g / 1 EL ≈ 10 g
  const elSize = isLightDry ? 10 : 15;
  const tlSize = isLightDry ? 3 : 5;

  if (norm.amount >= elSize * 0.85) {
    const elVal = Math.max(1, Math.round((norm.amount / elSize) * 2) / 2);
    return String(elVal).replace('.', ',') + ' EL' + metricSuffix;
  }

  const tlVal = Math.max(0.5, Math.round((norm.amount / tlSize) * 2) / 2);
  return String(tlVal).replace('.', ',') + ' TL' + metricSuffix;
}

function formatAmountWithUnit(amount, unit, isShopping, unitModeOverride, ingredientName) {
  const norm = normalizeUnitAndAmount(amount, unit, typeof ingredientName !== 'undefined' ? ingredientName : undefined);
  if (!isShopping && unitModeOverride === 'household' && ingredientName) {
    const hh = formatHouseholdAmount(norm.amount, norm.unit, ingredientName);
    if (hh) return hh;
  }
  const rounded = roundSmartAmount(norm.amount, norm.unit, isShopping);
  if (norm.unit === 'g' && rounded >= 1000) {
    const kg = Math.round((rounded / 1000) * 100) / 100;
    return String(kg).replace('.', ',') + ' kg';
  }
  if (norm.unit === 'ml' && rounded >= 1000) {
    const l = Math.round((rounded / 1000) * 100) / 100;
    return String(l).replace('.', ',') + ' L';
  }
  return String(rounded).replace('.', ',') + ' ' + norm.unit;
}

function findPackHintEntry(name) {
  if (!name || typeof name !== 'string') return null;
  if (hasOwn(PACK_HINTS, name)) return PACK_HINTS[name];
  const targetBase = getShoppingBaseName(name);
  if (!targetBase) return null;
  const keys = Object.keys(PACK_HINTS);
  for (let i = 0; i < keys.length; i++) {
    if (getShoppingBaseName(keys[i]) === targetBase) {
      return PACK_HINTS[keys[i]];
    }
  }
  return null;
}

function getPackHint(name, amount, unit) {
  const hint = findPackHintEntry(name);
  if (!hint) return '';
  const norm = normalizeUnitAndAmount(amount, unit, name);
  if (norm.unit !== hint.unit) return '';
  const packs = Math.max(1, Math.ceil(norm.amount / hint.size));
  return '≈ ' + packs + '× ' + hint.label;
}

function getPackHintFromUnits(name, amountsByUnit) {
  const hint = findPackHintEntry(name);
  if (!hint || !amountsByUnit || typeof amountsByUnit !== 'object') return '';
  const amt = Number(amountsByUnit[hint.unit]);
  if (!isFinite(amt) || amt <= 0) return '';
  const packs = Math.max(1, Math.ceil(amt / hint.size));
  return '≈ ' + packs + '× ' + hint.label;
}

function getScaledRecipeMacros(recipe, multiplier) {
  const m = Number(multiplier) || 1;
  return {
    kcal: Math.round((Number(recipe.kcal) || 0) * m),
    protein: Math.round((Number(recipe.protein) || 0) * m),
    carbs: Math.round((Number(recipe.carbs) || 0) * m),
    fat: Math.round((Number(recipe.fat) || 0) * m)
  };
}

function getScaledIngredients(recipe, multiplier, profileOverride) {
  const m = Number(multiplier) || 1;
  const prof = profileOverride !== undefined ? profileOverride : getActiveProfile();
  const unitMode = (prof && prof.unitMode === 'household') ? 'household' : 'metric';
  return (recipe.ingredients || []).map(ing => {
    const scaledAmt = (Number(ing.amount) || 0) * m;
    return {
      ...ing,
      scaledAmount: scaledAmt,
      displayAmount: formatAmountWithUnit(scaledAmt, ing.unit, false, unitMode, ing.name)
    };
  });
}

function getRecipeAllergenConflicts(recipe, profile) {
  if (!recipe || !profile) return [];
  const userAllergies = Array.isArray(profile.allergies) ? profile.allergies : [];
  if (!userAllergies.length) return [];

  const conflicts = new Set();
  const recipeAllergensLower = Array.isArray(recipe.allergens)
    ? recipe.allergens.map(a => String(a || '').trim().toLowerCase())
    : [];
  const ingNamesLower = Array.isArray(recipe.ingredients)
    ? recipe.ingredients.map(i => String((i && i.name) || '').trim().toLowerCase())
    : [];

  userAllergies.forEach(al => {
    const alLower = String(al || '').trim().toLowerCase();
    if (!alLower) return;

    if (recipeAllergensLower.includes(alLower)) {
      conflicts.add(al);
      return;
    }

    const keywords = ALLERGEN_INGREDIENT_KEYWORDS[alLower] || [alLower];
    for (let i = 0; i < ingNamesLower.length; i++) {
      let ingName = ingNamesLower[i];
      if (!ingName) continue;
      if (alLower === 'gluten' && GLUTEN_FREE_INGREDIENT_EXCEPTIONS.some(ex => ingName.includes(ex))) {
        continue;
      }
      if (alLower === 'nüsse') {
        NUT_FALSE_POSITIVE_TERMS.forEach(term => {
          ingName = ingName.split(term).join(' ');
        });
      }
      if (keywords.some(kw => ingName.includes(kw))) {
        conflicts.add(al);
        break;
      }
    }
  });

  return Array.from(conflicts);
}

function isRecipeAllowed(recipe, profile) {
  if (!recipe) return false;
  if (!profile) return true;
  if ((profile.blacklistedRecipes || []).includes(recipe.id)) return false;

  if (getRecipeAllergenConflicts(recipe, profile).length > 0) return false;

  const blIngs = (profile.blacklistIngredients || []).map(s => s.trim().toLowerCase()).filter(Boolean);
  if (blIngs.length && Array.isArray(recipe.ingredients)) {
    for (const ing of recipe.ingredients) {
      const n = String(ing.name || '').toLowerCase();
      if (blIngs.some(b => n.includes(b))) return false;
    }
  }

  return true;
}

function getEffectiveBudgetMode(profile) {
  if (!profile) return 'normal';
  if (['normal', 'student', 'schwaben'].includes(profile.budgetMode)) return profile.budgetMode;
  return profile.budget === 'sparsam' ? 'student' : 'normal';
}

function getPantryReadyRecipeStats(profile, poolOverride, pantryOverride) {
  const pool = (poolOverride && poolOverride.length) ? poolOverride : getAllRecipes();
  const stats = { total: 0, breakfast: 0, main: 0, snack: 0, ids: [] };
  pool.forEach(r => {
    if (!isRecipeAllowed(r, profile)) return;
    if (getRecipePantryStatus(r, pantryOverride).status === 'ready') {
      stats.total++;
      if (r.category === 'breakfast') stats.breakfast++;
      else if (r.category === 'snack') stats.snack++;
      else stats.main++;
      stats.ids.push(r.id);
    }
  });
  return stats;
}

function scoreRecipeForSlot(recipe, profile, timeMode, usedIds, deterministic, pantryMode) {
  let score = 100;
  const favs = profile.favorites || [];
  if (favs.includes(recipe.id)) score += 42;

  const userCuisines = profile.cuisines || [];
  if (userCuisines.length && Array.isArray(recipe.cuisine)) {
    const matches = recipe.cuisine.filter(c => userCuisines.includes(c)).length;
    score += matches * 22;
  }

  if (timeMode === 'quick') {
    if (recipe.timeBucket === 'quick') score += 48;
    else if (recipe.timeBucket === 'normal') score -= 35;
    else score -= 80;
  } else if (timeMode === 'normal') {
    if (recipe.timeBucket === 'normal') score += 25;
    else if (recipe.timeBucket === 'quick') score += 10;
    else score -= 30;
  } else if (timeMode === 'long') {
    if (recipe.timeBucket === 'long') score += 30;
    else if (recipe.timeBucket === 'normal') score += 15;
  }

  const budgetMode = getEffectiveBudgetMode(profile);
  if (budgetMode === 'schwaben') {
    if (recipe.budget === 'sparsam') {
      score += 45;
    } else {
      score -= 35;
    }
    const pantryStatus = getRecipePantryStatus(recipe);
    if (pantryStatus.total > 0 && pantryStatus.have > 0) {
      score += pantryStatus.status === 'ready' ? 22 : Math.round(pantryStatus.ratio * 16);
    }
  } else if (budgetMode === 'student') {
    if (recipe.budget === 'sparsam') {
      score += 28;
    } else if (!deterministic && Math.random() < 0.2) {
      // ~20 % Chance: gelegentlich ein normales Gericht ohne Malus für Abwechslung zulassen
      score += 24;
    }
  }

  const targets = getMacroTargets(profile);
  const desiredProteinDensity = targets.fullProtein / Math.max(1200, targets.fullKcal);
  const recipeProteinDensity = (Number(recipe.protein) || 0) / Math.max(100, Number(recipe.kcal) || 600);
  if (desiredProteinDensity >= 0.048) {
    if (recipeProteinDensity >= 0.05) score += 26;
    else if (recipeProteinDensity < 0.038) score -= 18;
  }

  if (targets.kcal >= 2900 && (Number(recipe.kcal) || 0) >= 750) {
    score += 18;
  }

  const eq = profile.equipment || [];
  if (eq.length && Array.isArray(recipe.equipment) && recipe.equipment.length) {
    const missing = recipe.equipment.filter(e => !eq.includes(e)).length;
    score -= missing * 25;
  }

  const pMode = ['any', 'prefer', 'strict'].includes(pantryMode) ? pantryMode : 'any';
  if (pMode === 'prefer' || pMode === 'strict') {
    const ps = getRecipePantryStatus(recipe);
    if (ps.status === 'ready') score += 55;
    else if (ps.status === 'partial') score += Math.round(ps.ratio * 35);
    else score -= 15;
  }

  if (usedIds && usedIds.has(recipe.id)) score -= 75;

  if (!deterministic) {
    score += Math.random() * 26;
  }
  return score;
}

function calcPortionMultiplier(recipe, slotKcal) {
  const base = Math.max(100, Number(recipe.kcal) || 600);
  const raw = (Number(slotKcal) || 0) / base;
  const clamped = Math.max(0.5, Math.min(2.5, raw));
  return Math.round(clamped * 4) / 4;
}

function isFitnessModeEnabled(profile) {
  if (!profile) return true;
  return profile.fitnessMode !== false;
}

function normalizeCustomMultiplier(val) {
  const num = Number(val);
  if (!isFinite(num) || num <= 0) return 1;
  const clamped = Math.max(0.25, Math.min(12, num));
  return Math.round(clamped * 4) / 4;
}

function computeNextPortionStep(currentVal, direction) {
  const cur = normalizeCustomMultiplier(currentVal);
  if (direction > 0) {
    if (cur < 2) {
      return Math.min(12, Math.floor(cur * 2 + 1) / 2);
    }
    return Math.min(12, Math.floor(cur) + 1);
  } else {
    if (cur > 2) {
      return Math.max(0.5, Math.ceil(cur) - 1);
    }
    return Math.max(0.5, Math.ceil(cur * 2 - 1) / 2);
  }
}

function rebalanceDayMeals(meals, profile, poolOverride) {
  if (!Array.isArray(meals) || !meals.length || !profile) return meals;
  if (!isFitnessModeEnabled(profile)) return meals;
  const pool = poolOverride || getAllRecipes();

  const activeMeals = meals.filter(m => m && !m.isOut && getRecipeById(m.recipeId, pool));
  if (!activeMeals.length) return meals;

  const dayOutInfo = getDayOutDeductionInfo(profile, null, meals);
  const activeTargetKcal = dayOutInfo.dayTargetKcal;

  const lockedMeals = activeMeals.filter(m => !!m.isLocked || !!m.fromPrevDayPrep);
  const openMeals = activeMeals.filter(m => !m.isLocked && !m.fromPrevDayPrep);
  if (!openMeals.length) return meals;

  let fixedKcal = 0;
  lockedMeals.forEach(m => {
    const rec = getRecipeById(m.recipeId, pool);
    if (!rec) return;
    fixedKcal += getScaledRecipeMacros(rec, m.multiplier).kcal;
  });

  const remainingKcal = activeTargetKcal - fixedKcal;
  const openShareSum = openMeals.reduce((sum, m) => sum + (Number(m.share) || 0.25), 0) || 1;

  openMeals.forEach(m => {
    const rec = getRecipeById(m.recipeId, pool);
    if (!rec) return;
    if (remainingKcal <= 0) {
      m.multiplier = 0.5;
    } else {
      const slotKcal = remainingKcal * ((Number(m.share) || 0.25) / openShareSum);
      m.multiplier = calcPortionMultiplier(rec, slotKcal);
    }
  });

  return meals;
}

function rebalanceDayPortionsForProfile(profile, dayKey, poolOverride, weekOffsetOverride) {
  if (!profile) return;
  const off = getActiveWeekOffset(weekOffsetOverride);
  const plan = off === 1 ? profile.nextWeekPlan : profile.weekPlan;
  if (!plan || !Array.isArray(plan[dayKey])) return;
  const modes = getProfileDayModes(profile, off);
  const mode = (modes && modes[dayKey]) || 'normal';
  if (mode === 'out') return;

  const pool = poolOverride || getAllRecipes();
  const meals = plan[dayKey];
  rebalanceDayMeals(meals, profile, pool);

  const dayIdx = DAYS.findIndex(d => d.key === dayKey);
  if (dayIdx >= 0 && dayIdx < DAYS.length - 1) {
    const nextKey = DAYS[dayIdx + 1].key;
    const nextMode = (modes && modes[nextKey]) || 'normal';
    const nextMeals = (nextMode !== 'out' && Array.isArray(plan[nextKey])) ? plan[nextKey] : [];
    let nextDayChanged = false;

    meals.forEach((m, i) => {
      if (!m || m.isOut || !m.isDoublePrep) return;
      const nextIdx = findMatchingMealSlotIndex(nextMeals, m.slotId, i);
      const nextMeal = nextIdx >= 0 ? nextMeals[nextIdx] : null;
      if (nextMeal && !nextMeal.isOut && nextMeal.fromPrevDayPrep && nextMeal.recipeId === m.recipeId && !nextMeal.isLocked) {
        if (nextMeal.multiplier !== m.multiplier) {
          nextMeal.multiplier = m.multiplier;
          nextDayChanged = true;
        }
      }
    });

    if (nextDayChanged) {
      rebalanceDayMeals(nextMeals, profile, pool);
    }
  }
}

function setMealPortionOnProfile(profile, dayKey, mealIdx, multiplier, lockMeal, poolOverride, weekOffsetOverride) {
  if (!profile) return { ok: false, reason: 'Kein Wochenplan vorhanden.' };
  const off = getActiveWeekOffset(weekOffsetOverride);
  const pool = poolOverride || getAllRecipes();
  const plan = getProfileWeekPlan(profile, off, pool);
  const modes = getProfileDayModes(profile, off);
  const meals = plan[dayKey];
  if (!Array.isArray(meals) || !meals[mealIdx]) return { ok: false, reason: 'Mahlzeit nicht gefunden.' };

  const meal = meals[mealIdx];
  if (meal.isOut) return { ok: false, reason: 'Mahlzeit steht auf Auswärts.' };

  meal.multiplier = normalizeCustomMultiplier(multiplier);
  if (meal.fromPrevDayPrep) {
    meal.fromPrevDayPrep = false;
    syncMealPrepInPlan(plan, modes);
  }
  if (isFitnessModeEnabled(profile)) {
    meal.isLocked = lockMeal !== false;
  } else if (lockMeal !== undefined) {
    meal.isLocked = !!lockMeal;
  }

  rebalanceDayPortionsForProfile(profile, dayKey, pool, off);
  syncMealPrepAfterDayChange(profile, dayKey, off);
  pruneOrphanedShoppingChecks(profile, undefined, pool);
  return { ok: true, multiplier: meal.multiplier, isLocked: meal.isLocked };
}

function stepMealPortionOnProfile(profile, dayKey, mealIdx, direction, poolOverride, weekOffsetOverride) {
  if (!profile) return { ok: false, reason: 'Kein Wochenplan vorhanden.' };
  const off = getActiveWeekOffset(weekOffsetOverride);
  const pool = poolOverride || getAllRecipes();
  const plan = getProfileWeekPlan(profile, off, pool);
  const meals = plan[dayKey];
  if (!Array.isArray(meals) || !meals[mealIdx]) return { ok: false, reason: 'Mahlzeit nicht gefunden.' };

  const meal = meals[mealIdx];
  if (meal.isOut) return { ok: false, reason: 'Mahlzeit steht auf Auswärts.' };

  const nextMult = computeNextPortionStep(meal.multiplier, direction);
  if (nextMult === meal.multiplier) {
    return { ok: false, reason: direction > 0 ? 'Maximal 12× erreicht.' : 'Minimal 0,5× erreicht.' };
  }

  const fitnessOn = isFitnessModeEnabled(profile);
  const lockFlag = fitnessOn ? true : !!meal.isLocked;
  return setMealPortionOnProfile(profile, dayKey, mealIdx, nextMult, lockFlag, pool, off);
}

function pickBestRecipe(pool, profile, category, timeMode, usedIds, excludeIds, deterministic, pantryMode, statsOut) {
  let candidates = pool.filter(r => r.category === category && isRecipeAllowed(r, profile));
  if (!candidates.length) candidates = pool.filter(r => isRecipeAllowed(r, profile));
  if (!candidates.length) return null;

  if (excludeIds && excludeIds.size) {
    const filtered = candidates.filter(r => !excludeIds.has(r.id));
    if (filtered.length) candidates = filtered;
  }

  const pMode = ['any', 'prefer', 'strict'].includes(pantryMode) ? pantryMode : 'any';
  let scoringPool = candidates;
  let effectiveScoreMode = pMode;

  if (pMode === 'strict') {
    const readyCandidates = candidates.filter(r => getRecipePantryStatus(r).status === 'ready');
    if (readyCandidates.length) {
      scoringPool = readyCandidates;
      effectiveScoreMode = 'prefer';
      if (statsOut && typeof statsOut === 'object') {
        statsOut.readyCount = (statsOut.readyCount || 0) + 1;
      }
    } else {
      scoringPool = candidates;
      effectiveScoreMode = 'prefer';
      if (statsOut && typeof statsOut === 'object') {
        statsOut.fallbackCount = (statsOut.fallbackCount || 0) + 1;
      }
    }
  }

  const scored = scoringPool.map(r => ({
    recipe: r,
    score: scoreRecipeForSlot(r, profile, timeMode, usedIds, deterministic, effectiveScoreMode)
  }));
  scored.sort((a, b) => (b.score - a.score) || a.recipe.id.localeCompare(b.recipe.id));
  const winner = scored[0] ? scored[0].recipe : null;
  if (winner && statsOut && typeof statsOut === 'object' && pMode !== 'strict') {
    if (getRecipePantryStatus(winner).status === 'ready') {
      statsOut.readyCount = (statsOut.readyCount || 0) + 1;
    } else {
      statsOut.fallbackCount = (statsOut.fallbackCount || 0) + 1;
    }
  }
  return winner;
}

function findMatchingMealSlotIndex(meals, slotId, fallbackIdx) {
  if (!Array.isArray(meals) || !meals.length) return -1;
  if (slotId) {
    const byId = meals.findIndex(m => m && m.slotId === slotId);
    if (byId >= 0) return byId;
  }
  if (typeof fallbackIdx === 'number' && fallbackIdx >= 0 && fallbackIdx < meals.length) {
    return fallbackIdx;
  }
  return -1;
}

function syncMealPrepInPlan(plan, dayModes) {
  if (!plan || typeof plan !== 'object') return;
  const modes = dayModes || {};

  DAYS.forEach((d, idx) => {
    const curMeals = Array.isArray(plan[d.key]) ? plan[d.key] : [];
    const curMode = modes[d.key] || 'normal';

    if (curMode === 'out') {
      curMeals.forEach(m => {
        if (!m) return;
        m.isDoublePrep = false;
        m.fromPrevDayPrep = false;
      });
      return;
    }

    const nextKey = idx < DAYS.length - 1 ? DAYS[idx + 1].key : null;
    const nextMode = nextKey ? (modes[nextKey] || 'normal') : 'out';
    const nextMeals = (nextKey && nextMode !== 'out' && Array.isArray(plan[nextKey])) ? plan[nextKey] : [];

    const prevKey = idx > 0 ? DAYS[idx - 1].key : null;
    const prevMode = prevKey ? (modes[prevKey] || 'normal') : 'out';
    const prevMeals = (prevKey && prevMode !== 'out' && Array.isArray(plan[prevKey])) ? plan[prevKey] : [];

    curMeals.forEach((m, i) => {
      if (!m) return;
      if (m.isOut) {
        m.isDoublePrep = false;
        m.fromPrevDayPrep = false;
        return;
      }
      if (m.isDoublePrep) {
        const nextIdx = findMatchingMealSlotIndex(nextMeals, m.slotId, i);
        const nextMeal = nextIdx >= 0 ? nextMeals[nextIdx] : null;
        if (!nextMeal || nextMeal.isOut || nextMeal.recipeId !== m.recipeId || !nextMeal.fromPrevDayPrep) {
          m.isDoublePrep = false;
        }
      }
      if (m.fromPrevDayPrep) {
        const prevIdx = findMatchingMealSlotIndex(prevMeals, m.slotId, i);
        const prevMeal = prevIdx >= 0 ? prevMeals[prevIdx] : null;
        if (!prevMeal || prevMeal.isOut || prevMeal.recipeId !== m.recipeId || !prevMeal.isDoublePrep) {
          m.fromPrevDayPrep = false;
        }
      }
    });
  });
}

function syncMealPrepAfterDayChange(profile, changedDayKey, weekOffsetOverride) {
  if (!profile) return;
  const off = getActiveWeekOffset(weekOffsetOverride);
  const plan = off === 1 ? profile.nextWeekPlan : profile.weekPlan;
  if (!plan || typeof plan !== 'object') return;
  const modes = getProfileDayModes(profile, off);
  syncMealPrepInPlan(plan, modes);
}

function buildDayPlanForProfile(profile, dayKey, recipePool, deterministic, preserveLocked, usedWeekIds, pantryMode, statsOut, weekOffsetOverride) {
  const pool = (recipePool && recipePool.length) ? recipePool : getAllRecipes();
  const off = getActiveWeekOffset(weekOffsetOverride);
  const modes = getProfileDayModes(profile, off);
  const mode = (modes && modes[dayKey]) || 'normal';
  const existingPlan = off === 1 ? profile.nextWeekPlan : profile.weekPlan;
  const existingMeals = (existingPlan && Array.isArray(existingPlan[dayKey])) ? existingPlan[dayKey] : [];

  if (mode === 'out') {
    if (!preserveLocked) return [];
    return existingMeals
      .filter(m => m && m.isLocked && getRecipeById(m.recipeId, pool))
      .map(m => ({ ...m, isDoublePrep: false, fromPrevDayPrep: false }));
  }

  const slots = getNormalizedSlotsForProfile(profile);
  const effectiveKcal = getMensaDeductionInfo(profile).effectiveKcal;
  const weekSet = usedWeekIds || new Set();
  const dayUsed = new Set();

  const lockedBySlotId = {};
  if (preserveLocked) {
    existingMeals.forEach(m => {
      if (!m || !m.isLocked || !m.slotId) return;
      const lockedRec = getRecipeById(m.recipeId, pool);
      if (lockedRec && isRecipeAllowed(lockedRec, profile)) {
        lockedBySlotId[m.slotId] = m;
        dayUsed.add(m.recipeId);
        weekSet.add(m.recipeId);
      }
    });
  }

  const built = [];
  slots.forEach(slot => {
    if (preserveLocked && lockedBySlotId[slot.slotId]) {
      const keptBase = lockedBySlotId[slot.slotId];
      const kept = {
        ...keptBase,
        slotLabel: slot.slotLabel,
        share: slot.share,
        multiplier: normalizeCustomMultiplier(keptBase.multiplier)
      };
      built.push(kept);
      return;
    }
    const rec = pickBestRecipe(pool, profile, slot.category, mode, weekSet, dayUsed, !!deterministic, pantryMode, statsOut);
    if (!rec) return;
    dayUsed.add(rec.id);
    weekSet.add(rec.id);
    built.push({
      slotId: slot.slotId,
      slotLabel: slot.slotLabel,
      category: slot.category,
      share: slot.share,
      recipeId: rec.id,
      multiplier: isFitnessModeEnabled(profile) ? calcPortionMultiplier(rec, effectiveKcal * slot.share) : 1,
      isDoublePrep: false,
      fromPrevDayPrep: false,
      isLocked: false,
      isOut: false,
      eaten: false
    });
  });

  rebalanceDayMeals(built, profile, pool);
  return built;
}

function applyAutoSchwabenPrep(plan, profile, pool, weekOffsetOverride) {
  if (!plan || !profile || getEffectiveBudgetMode(profile) !== 'schwaben') return;
  const off = getActiveWeekOffset(weekOffsetOverride);
  const modes = getProfileDayModes(profile, off) || {};
  const tempProfile = { ...profile, weekPlan: plan, dayModes: modes, nextWeekPlan: null, nextDayModes: null };
  const preferredStartDays = ['mon', 'wed', 'fri', 'tue', 'thu'];
  const maxPrepPairs = 3;
  let appliedPairs = 0;

  for (let i = 0; i < preferredStartDays.length && appliedPairs < maxPrepPairs; i++) {
    const dayKey = preferredStartDays[i];
    const dayIdx = DAYS.findIndex(d => d.key === dayKey);
    if (dayIdx < 0 || dayIdx >= DAYS.length - 1) continue;
    const nextDayKey = DAYS[dayIdx + 1].key;
    if ((modes[dayKey] || 'normal') === 'out' || (modes[nextDayKey] || 'normal') === 'out') continue;

    const todayMeals = Array.isArray(plan[dayKey]) ? plan[dayKey] : [];
    const nextMeals = Array.isArray(plan[nextDayKey]) ? plan[nextDayKey] : [];
    if (!todayMeals.length || !nextMeals.length) continue;

    const candidateIndices = [];
    todayMeals.forEach((m, idx) => {
      if (!m || m.category !== 'main' || m.isOut || m.isLocked || m.isDoublePrep || m.fromPrevDayPrep) return;
      const nextSlotIdx = findMatchingMealSlotIndex(nextMeals, m.slotId, idx);
      if (nextSlotIdx < 0) return;
      const nextMeal = nextMeals[nextSlotIdx];
      if (!nextMeal || nextMeal.isOut || nextMeal.isLocked || nextMeal.isDoublePrep || nextMeal.fromPrevDayPrep) return;
      candidateIndices.push(idx);
    });

    if (!candidateIndices.length) continue;
    candidateIndices.sort((a, b) => {
      const aDinner = todayMeals[a].slotId === 'dinner' ? 1 : 0;
      const bDinner = todayMeals[b].slotId === 'dinner' ? 1 : 0;
      return bDinner - aDinner;
    });

    const res = toggleMealPrepOnProfile(tempProfile, dayKey, candidateIndices[0], pool, 0);
    if (res && res.ok && res.active) {
      appliedPairs++;
    }
  }
}

function buildWeekPlanForProfile(profile, recipePool, deterministic, preserveLocked, pantryMode, statsOut, weekOffsetOverride) {
  const pool = (recipePool && recipePool.length) ? recipePool : getAllRecipes();
  const off = getActiveWeekOffset(weekOffsetOverride);
  const modes = getProfileDayModes(profile, off);
  const plan = {};
  const usedWeekIds = new Set();

  DAYS.forEach(d => {
    plan[d.key] = buildDayPlanForProfile(profile, d.key, pool, deterministic, !!preserveLocked, usedWeekIds, pantryMode, statsOut, off);
  });

  if (getEffectiveBudgetMode(profile) === 'schwaben') {
    applyAutoSchwabenPrep(plan, profile, pool, off);
  }

  syncMealPrepInPlan(plan, modes);
  return plan;
}

function getDayMacros(profile, dayKey, poolOverride, weekOffsetOverride) {
  if (!profile) return { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const off = getActiveWeekOffset(weekOffsetOverride);
  const modes = getProfileDayModes(profile, off);
  const mode = (modes && modes[dayKey]) || 'normal';
  if (mode === 'out') return { kcal: 0, protein: 0, carbs: 0, fat: 0 };

  const pool = poolOverride || getAllRecipes();
  const plan = getProfileWeekPlan(profile, off, pool);
  const meals = (plan && plan[dayKey]) || [];
  return meals.reduce((acc, m) => {
    if (m.isOut) return acc;
    const r = getRecipeById(m.recipeId, pool);
    if (!r) return acc;
    const sc = getScaledRecipeMacros(r, m.multiplier);
    acc.kcal += sc.kcal;
    acc.protein += sc.protein;
    acc.carbs += sc.carbs;
    acc.fat += sc.fat;
    return acc;
  }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
}

function swapMealOnProfile(profile, dayKey, mealIdx, poolOverride, forceQuick, weekOffsetOverride) {
  const pool = poolOverride || getAllRecipes();
  const off = getActiveWeekOffset(weekOffsetOverride);
  const plan = getProfileWeekPlan(profile, off, pool);
  const modes = getProfileDayModes(profile, off);
  const meals = (plan && plan[dayKey]) || [];
  const current = meals[mealIdx];
  if (!current) return null;

  const mode = forceQuick ? 'quick' : ((modes && modes[dayKey]) || 'normal');
  const exclude = new Set([current.recipeId]);
  meals.forEach(m => exclude.add(m.recipeId));
  const newRec = pickBestRecipe(pool, profile, current.category, mode, new Set(), exclude, false);
  if (!newRec) return null;

  const effectiveKcal = getMensaDeductionInfo(profile).effectiveKcal;
  current.recipeId = newRec.id;
  current.multiplier = isFitnessModeEnabled(profile) ? calcPortionMultiplier(newRec, effectiveKcal * (current.share || 0.25)) : 1;
  current.isDoublePrep = false;
  current.fromPrevDayPrep = false;
  current.isLocked = false;
  current.isOut = false;
  current.eaten = false;
  rebalanceDayPortionsForProfile(profile, dayKey, pool, off);
  syncMealPrepAfterDayChange(profile, dayKey, off);
  pruneOrphanedShoppingChecks(profile, undefined, pool);
  return newRec;
}

function assignRecipeToWeekSlot(profile, dayKey, slotId, recipeId, poolOverride, options, weekOffsetOverride) {
  const pool = poolOverride || getAllRecipes();
  const rec = getRecipeById(recipeId, pool);
  if (!profile || !rec) return { ok: false, reason: 'Rezept nicht gefunden.' };

  const dayObj = DAYS.find(d => d.key === dayKey);
  if (!dayObj) return { ok: false, reason: 'Ungültiger Wochentag.' };

  const off = getActiveWeekOffset(weekOffsetOverride);
  const modes = getProfileDayModes(profile, off);
  if (modes[dayKey] === 'out') {
    modes[dayKey] = 'normal';
  }
  const plan = getProfileWeekPlan(profile, off, pool);
  if (!Array.isArray(plan[dayKey])) plan[dayKey] = [];

  const normSlots = getNormalizedSlotsForProfile(profile);
  const slotDef = normSlots.find(s => s.slotId === slotId)
    || MEAL_SLOT_DEFS.find(s => s.id === slotId)
    || normSlots[0];

  const opts = options || {};
  const hasCustomMult = isFinite(Number(opts.multiplier)) && Number(opts.multiplier) > 0;
  const effectiveKcal = getMensaDeductionInfo(profile).effectiveKcal;
  const share = (slotDef && slotDef.share) ? slotDef.share : 0.28;
  const mult = hasCustomMult
    ? normalizeCustomMultiplier(opts.multiplier)
    : (isFitnessModeEnabled(profile) ? calcPortionMultiplier(rec, effectiveKcal * share) : 1);
  const shouldLock = opts.isLocked !== undefined ? !!opts.isLocked : (isFitnessModeEnabled(profile) && hasCustomMult);

  const dayMeals = plan[dayKey];
  const existingIdx = dayMeals.findIndex(m => m.slotId === slotId);
  const targetSlotLabel = (slotDef && (slotDef.slotLabel || slotDef.label)) || 'Mahlzeit';

  if (existingIdx >= 0) {
    dayMeals[existingIdx].recipeId = rec.id;
    dayMeals[existingIdx].multiplier = mult;
    dayMeals[existingIdx].isLocked = shouldLock;
    dayMeals[existingIdx].isDoublePrep = false;
    dayMeals[existingIdx].fromPrevDayPrep = false;
    dayMeals[existingIdx].isOut = false;
    dayMeals[existingIdx].eaten = false;
  } else {
    dayMeals.push({
      slotId: slotId,
      slotLabel: targetSlotLabel,
      category: (slotDef && slotDef.category) || rec.category || 'main',
      share: share,
      recipeId: rec.id,
      multiplier: mult,
      isDoublePrep: false,
      fromPrevDayPrep: false,
      isLocked: shouldLock,
      isOut: false,
      eaten: false
    });
    const orderMap = {};
    MEAL_SLOT_DEFS.forEach((s, i) => { orderMap[s.id] = i; });
    dayMeals.sort((a, b) => (orderMap[a.slotId] ?? 99) - (orderMap[b.slotId] ?? 99));
  }

  rebalanceDayPortionsForProfile(profile, dayKey, pool, off);
  syncMealPrepAfterDayChange(profile, dayKey, off);
  pruneOrphanedShoppingChecks(profile, undefined, pool);
  return {
    ok: true,
    recipe: rec,
    dayLabel: dayObj.label,
    slotLabel: targetSlotLabel,
    multiplier: mult,
    isLocked: shouldLock
  };
}

function assignRecipeToMultipleDays(profile, dayKeys, slotId, recipeId, poolOverride, options, weekOffsetOverride) {
  const pool = poolOverride || getAllRecipes();
  const rec = getRecipeById(recipeId, pool);
  if (!profile || !rec) return { ok: false, reason: 'Rezept nicht gefunden.' };

  const validDayKeys = Array.from(new Set(
    (Array.isArray(dayKeys) ? dayKeys : []).filter(dk => DAYS.some(d => d.key === dk))
  ));
  if (!validDayKeys.length) return { ok: false, reason: 'Bitte mindestens einen Wochentag auswählen.' };

  const off = getActiveWeekOffset(weekOffsetOverride);
  const appliedDays = [];
  let lastRes = null;

  validDayKeys.forEach(dk => {
    const res = assignRecipeToWeekSlot(profile, dk, slotId, recipeId, pool, options, off);
    if (res && res.ok) {
      appliedDays.push(res.dayLabel);
      lastRes = res;
    }
  });

  if (!appliedDays.length || !lastRes) {
    return { ok: false, reason: 'Rezept konnte für keinen Tag eingeplant werden.' };
  }

  syncMealPrepInPlan(getProfileWeekPlan(profile, off, pool), getProfileDayModes(profile, off));
  return {
    ok: true,
    recipe: rec,
    count: appliedDays.length,
    dayLabels: appliedDays,
    slotLabel: lastRes.slotLabel,
    multiplier: lastRes.multiplier,
    isLocked: lastRes.isLocked
  };
}

function toggleMealPrepOnProfile(profile, dayKey, mealIdx, poolOverride, weekOffsetOverride) {
  const dayIdx = DAYS.findIndex(d => d.key === dayKey);
  if (dayIdx < 0 || dayIdx >= DAYS.length - 1) return { ok: false, reason: 'Sonntag hat keinen Folgetag in dieser Woche.' };
  const off = getActiveWeekOffset(weekOffsetOverride);
  const modes = getProfileDayModes(profile, off);
  const nextDayKey = DAYS[dayIdx + 1].key;
  const nextMode = (modes && modes[nextDayKey]) || 'normal';
  if (nextMode === 'out') return { ok: false, reason: 'Am Folgetag ist "Auswärts" eingestellt.' };

  const plan = getProfileWeekPlan(profile, off, poolOverride);
  const todayMeals = (plan && plan[dayKey]) || [];
  const nextMeals = (plan && plan[nextDayKey]) || [];
  const meal = todayMeals[mealIdx];
  if (!meal) return { ok: false, reason: 'Mahlzeit nicht gefunden.' };

  const nextSlotIdx = findMatchingMealSlotIndex(nextMeals, meal.slotId, mealIdx);
  if (nextSlotIdx < 0) return { ok: false, reason: 'Passender Slot am Folgetag nicht vorhanden.' };

  const turningOn = !meal.isDoublePrep;
  if (turningOn && nextMeals[nextSlotIdx].isLocked) {
    return { ok: false, reason: 'Der Slot am Folgetag ist fixiert (🔒).' };
  }

  meal.isDoublePrep = turningOn;
  if (turningOn) {
    meal.isOut = false;
    nextMeals[nextSlotIdx].recipeId = meal.recipeId;
    nextMeals[nextSlotIdx].multiplier = meal.multiplier;
    nextMeals[nextSlotIdx].fromPrevDayPrep = true;
    nextMeals[nextSlotIdx].isDoublePrep = false;
    nextMeals[nextSlotIdx].isOut = false;
    rebalanceDayPortionsForProfile(profile, nextDayKey, poolOverride, off);
  } else {
    nextMeals[nextSlotIdx].fromPrevDayPrep = false;
    swapMealOnProfile(profile, nextDayKey, nextSlotIdx, poolOverride, false, off);
  }
  syncMealPrepInPlan(plan, modes);
  pruneOrphanedShoppingChecks(profile, undefined, poolOverride);
  return { ok: true, active: turningOn, nextDayLabel: DAYS[dayIdx + 1].label };
}

function moveMealToDayOnProfile(profile, fromDayKey, mealIdx, toDayKey, poolOverride, weekOffsetOverride) {
  if (!profile) return { ok: false, reason: 'Kein Wochenplan vorhanden.' };
  if (!fromDayKey || !toDayKey || fromDayKey === toDayKey) {
    return { ok: false, reason: 'Bitte einen anderen Zieltag wählen.' };
  }
  const targetDayObj = DAYS.find(d => d.key === toDayKey);
  if (!targetDayObj) return { ok: false, reason: 'Ungültiger Zieltag.' };

  const off = getActiveWeekOffset(weekOffsetOverride);
  const pool = poolOverride || getAllRecipes();
  const plan = getProfileWeekPlan(profile, off, pool);
  const modes = getProfileDayModes(profile, off);

  const sourceMeals = Array.isArray(plan[fromDayKey]) ? plan[fromDayKey] : [];
  const sourceMeal = sourceMeals[mealIdx];
  if (!sourceMeal) return { ok: false, reason: 'Quell-Mahlzeit nicht gefunden.' };

  const rec = getRecipeById(sourceMeal.recipeId, pool);
  if (!rec) return { ok: false, reason: 'Rezept nicht gefunden.' };

  const savedMult = normalizeCustomMultiplier(sourceMeal.multiplier);
  const srcSlotId = sourceMeal.slotId;
  const srcCategory = sourceMeal.category || rec.category || 'main';

  sourceMeal.isOut = true;
  sourceMeal.isDoublePrep = false;
  sourceMeal.eaten = false;
  rebalanceDayPortionsForProfile(profile, fromDayKey, pool, off);

  if (modes[toDayKey] === 'out') {
    modes[toDayKey] = 'normal';
  }
  const targetMeals = Array.isArray(plan[toDayKey]) ? plan[toDayKey] : [];
  const activeSlots = getActiveSlotDefs(profile);

  let targetSlotId = null;
  if (srcSlotId && (targetMeals.some(m => m && m.slotId === srcSlotId) || activeSlots.some(s => s.id === srcSlotId))) {
    targetSlotId = srcSlotId;
  } else {
    const catMatch = targetMeals.find(m => m && m.category === srcCategory)
      || activeSlots.find(s => s.category === srcCategory)
      || activeSlots[0];
    targetSlotId = (catMatch && (catMatch.slotId || catMatch.id)) || srcSlotId || 'dinner';
  }

  const assignRes = assignRecipeToWeekSlot(profile, toDayKey, targetSlotId, rec.id, pool, {
    multiplier: savedMult,
    isLocked: true
  }, off);
  if (!assignRes || !assignRes.ok) {
    return { ok: false, reason: (assignRes && assignRes.reason) || 'Konnte am Zieltag nicht eingeplant werden.' };
  }

  rebalanceDayPortionsForProfile(profile, toDayKey, pool, off);
  syncMealPrepInPlan(plan, modes);
  pruneOrphanedShoppingChecks(profile, undefined, pool);

  return {
    ok: true,
    recipeName: rec.name,
    targetDayLabel: targetDayObj.label,
    slotLabel: assignRes.slotLabel
  };
}

/*************************************************************************
 * 5. SMARTES VORRATS-MATCHING, EINKAUFSLISTE & SOFORT-SYNC IN DEN VORRAT
 *************************************************************************/
function cleanIngredientTokens(name, stripFillers) {
  const fillerSet = stripFillers && Array.isArray(PANTRY_FILLER_WORDS) ? new Set(PANTRY_FILLER_WORDS) : null;
  const rawTokens = String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/ja!/g, ' ')
    .replace(/[^a-zäöüß0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2);
  if (!fillerSet) return rawTokens;
  const filtered = rawTokens.filter(t => !fillerSet.has(t));
  return filtered.length ? filtered : rawTokens;
}

function tokensMatchSingularPlural(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (Math.min(a.length, b.length) < 4) return false;
  return (
    a + 'n' === b || b + 'n' === a ||
    a + 'en' === b || b + 'en' === a ||
    a + 'e' === b || b + 'e' === a ||
    a + 's' === b || b + 's' === a
  );
}

function findPantryMatch(ingName, pantryList) {
  if (!Array.isArray(pantryList) || !pantryList.length) return null;
  const rawIng = String(ingName || '').trim().toLowerCase();
  const baseIng = rawIng.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const ingTokens = cleanIngredientTokens(ingName, true);
  if (!baseIng) return null;

  for (const p of pantryList) {
    const rawP = String(p.name || '').trim().toLowerCase();
    const baseP = rawP.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (!baseP) continue;
    if (rawP === rawIng || baseP === baseIng) return p;

    const pTokens = cleanIngredientTokens(p.name, true);
    if (!pTokens.length || !ingTokens.length) continue;

    // 1-zu-1-Token-Vergleich nach Entfernen von Füllwörtern (z. B. "Bio Haferflocken" ↔ "Haferflocken", "Karotten" ↔ "Karotte")
    if (pTokens.length === 1 && ingTokens.length === 1) {
      if (tokensMatchSingularPlural(pTokens[0], ingTokens[0])) return p;
      continue;
    }

    // Mehrwort-Vergleich: strikte Token-Anzahl-Gleichheit nach Entfernen der Füllwörter
    // (damit "Rote Linsen" nicht auf "Rote-Linsen-Pasta" matcht, "Bio Rote Linsen" ↔ "Rote Linsen" aber schon)
    if (pTokens.length >= 2 && ingTokens.length >= 2 && pTokens.length === ingTokens.length) {
      const allPInIng = pTokens.every(pt => ingTokens.some(it => tokensMatchSingularPlural(pt, it)));
      const allIngInP = ingTokens.every(it => pTokens.some(pt => tokensMatchSingularPlural(it, pt)));
      if (allPInIng && allIngInP) return p;
    }
  }
  return null;
}

function guessDepartmentForIngredient(name, poolOverride) {
  const clean = String(name || '').trim().toLowerCase();
  if (!clean) return 'Trockenware & Konserven';

  const pool = poolOverride || getAllRecipes();
  for (let i = 0; i < pool.length; i++) {
    const ings = pool[i] && pool[i].ingredients;
    if (!Array.isArray(ings)) continue;
    for (let j = 0; j < ings.length; j++) {
      const ing = ings[j];
      if (!ing || !ing.name || !DEPARTMENTS.includes(ing.dept)) continue;
      const ingLow = String(ing.name).trim().toLowerCase();
      const ingBase = ingLow.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
      if (ingLow === clean || ingBase === clean) {
        return ing.dept;
      }
    }
  }

  if (/(^tk[\s-]|tiefkühl|tiefkuehl|beerenmix|edamame|spinat\s*tk|erbsen\s*tk)/.test(clean)) return 'Tiefkühl';
  if (/(tofu|tempeh|sojamilch|hafermilch|mandelmilch|mandeldrink|haferdrink|sojadrink|joghurt|skyr|hummus|cuisine|feta|käse|kaese|gnocchi|seitan)/.test(clean)) return 'Kühlregal';
  if (/(apfel|banane|beere|brokkoli|gurke|tomate|paprika|zwiebel|knoblauch|karotte|möhre|kartoffel|süßkartoffel|spinat|rucola|salat|avocado|zitrone|limette|ingwer|champignon|pilz|zucchini|blumenkohl|pak choi|lauch|mango|obst|gemüse)/.test(clean)) return 'Obst & Gemüse';
  if (/(nuss|nüsse|mandel|cashew|walnuss|erdnuss|pistazie|samen|leinsamen|chia|sesam|hanf|kürbiskern|sonnenblumenkern|tahini|tahin|mus$|proteinpulver|erbsenprotein|cranberr|rosine|dattel)/.test(clean)) return 'Nüsse, Samen & Snacks';
  if (/(öl$|oel$|sojasauce|tamari|teriyaki|essig|brühe|bruehe|currypaste|miso|zimt|kurkuma|paprikapulver|chili|senf|hefeflocken|backpulver|gewürz|gewuerz|kräuter|kraeuter|pfeffer|salz|sirup)/.test(clean)) return 'Gewürze & Sonstiges';

  return 'Trockenware & Konserven';
}

function parseAndAddPantryItems(rawInput, pantryOverride, poolOverride) {
  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  const rawParts = String(rawInput || '').split(/[,;\r\n]+/);
  const seenLower = new Set();
  const uniqueNames = [];

  rawParts.forEach(part => {
    const cleaned = String(part || '')
      .replace(/^[\s•*\-–—\d.)]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (!seenLower.has(key)) {
      seenLower.add(key);
      uniqueNames.push(cleaned);
    }
  });

  let added = 0;
  let updated = 0;
  const now = Date.now();

  uniqueNames.forEach((name, idx) => {
    const match = findPantryMatch(name, pantry);
    if (match) {
      match.status = 'full';
      match.updatedAt = now;
      updated++;
    } else {
      pantry.unshift({
        id: 'p_' + now + '_' + idx + '_' + Math.floor(Math.random() * 1000),
        name: name,
        dept: guessDepartmentForIngredient(name, poolOverride),
        status: 'full',
        updatedAt: now
      });
      added++;
    }
  });

  return { added, updated, total: added + updated };
}

function isBasicIgnoredSpice(ingName) {
  const clean = String(ingName || '').trim().toLowerCase().replace(/\s*\([^)]*\)\s*/g, '').trim();
  return BASIC_SPICE_IGNORE.includes(clean);
}

function isIngredientAvailableInPantry(ingName, pantryOverride) {
  if (isBasicIgnoredSpice(ingName)) return true;
  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  const match = findPantryMatch(ingName, pantry);
  return !!(match && (match.status === 'have' || match.status === 'full' || match.status === 'low'));
}

function getRecipePantryStatus(recipe, pantryOverride) {
  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  const rawIngs = (recipe && Array.isArray(recipe.ingredients)) ? recipe.ingredients : [];
  const relevantIngs = rawIngs.filter(ing => ing && ing.name && !isBasicIgnoredSpice(ing.name));

  const total = relevantIngs.length;
  if (total === 0) {
    return { have: 0, total: 0, missing: 0, ratio: 1, status: 'ready' };
  }

  let have = 0;
  relevantIngs.forEach(ing => {
    const match = findPantryMatch(ing.name, pantry);
    if (match && (match.status === 'have' || match.status === 'full' || match.status === 'low')) {
      have++;
    }
  });

  const missing = total - have;
  const ratio = have / total;
  let status = 'partial';
  if (missing === 0) status = 'ready';
  else if (have === 0 || ratio < 0.25) status = 'none';

  return { have, total, missing, ratio, status };
}

function getShoppingBaseName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getShoppingBaseKey(name) {
  const base = getShoppingBaseName(name);
  return 'ing_' + base;
}

function formatAmountsByUnit(amountsByUnit, ingredientName) {
  if (!amountsByUnit || typeof amountsByUnit !== 'object') return '';
  const unitOrder = { Stk: 1, Scheiben: 2, g: 3, ml: 4 };
  const units = Object.keys(amountsByUnit)
    .filter(u => Number(amountsByUnit[u]) > 0)
    .sort((a, b) => (unitOrder[a] || 99) - (unitOrder[b] || 99) || a.localeCompare(b));
  return units
    .map(u => formatAmountWithUnit(amountsByUnit[u], u, true, 'metric', ingredientName))
    .join(' + ');
}

function buildShoppingList(profile, pantryOverride, poolOverride, rangeOverride, customDaysOverride, weekOffsetOverride) {
  const weekOffset = getActiveWeekOffset(weekOffsetOverride);
  const rangeKey = rangeOverride || (appState && appState.shopRange) || 'all';
  const activeDayKeys = getEffectiveShopDayKeys(rangeKey, customDaysOverride);
  const emptyByDept = {};
  DEPARTMENTS.forEach(d => { emptyByDept[d] = []; });
  if (!profile) {
    return { items: [], deducted: [], byDept: emptyByDept, rangeKey, activeDayKeys, countedMealsCount: 0, weekOffset };
  }

  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  const pool = poolOverride || getAllRecipes();
  const plan = getProfileWeekPlan(profile, weekOffset, pool);
  const modes = getProfileDayModes(profile, weekOffset);
  const allowedDayKeys = activeDayKeys;
  const checkedMap = (profile && profile.checkedShopping) || {};
  const forceBuyMap = (profile && profile.shopForceBuy) || {};
  const amountOverrides = (profile && profile.shopAmountOverrides && typeof profile.shopAmountOverrides === 'object')
    ? profile.shopAmountOverrides
    : {};
  const totalsMap = new Map();
  let countedMealsCount = 0;

  DAYS.forEach((d, dayIdx) => {
    if (!allowedDayKeys.includes(d.key)) return;
    const mode = (modes && modes[d.key]) || 'normal';
    if (mode === 'out') return;
    const meals = (plan && plan[d.key]) || [];

    const prevKey = dayIdx > 0 ? DAYS[dayIdx - 1].key : null;
    const prevMode = prevKey ? ((modes && modes[prevKey]) || 'normal') : 'out';
    const prevMeals = (prevKey && prevMode !== 'out' && plan && Array.isArray(plan[prevKey])) ? plan[prevKey] : [];

    const nextKey = dayIdx < DAYS.length - 1 ? DAYS[dayIdx + 1].key : null;
    const nextMode = nextKey ? ((modes && modes[nextKey]) || 'normal') : 'out';
    const nextMeals = (nextKey && nextMode !== 'out' && plan && Array.isArray(plan[nextKey])) ? plan[nextKey] : [];

    meals.forEach((m, mealIdx) => {
      if (!m || m.isOut) return;
      const rec = getRecipeById(m.recipeId, pool);
      if (!rec) return;

      if (m.fromPrevDayPrep && prevKey && !allowedDayKeys.includes(prevKey)) {
        const prevSlotIdx = findMatchingMealSlotIndex(prevMeals, m.slotId, mealIdx);
        const prevMeal = prevSlotIdx >= 0 ? prevMeals[prevSlotIdx] : null;
        if (prevMeal && !prevMeal.isOut && prevMeal.isDoublePrep && prevMeal.recipeId === m.recipeId) {
          return;
        }
      }

      let mult = Number(m.multiplier) || 1;
      if (m.isDoublePrep && nextKey && !allowedDayKeys.includes(nextKey)) {
        const nextSlotIdx = findMatchingMealSlotIndex(nextMeals, m.slotId, mealIdx);
        const nextMeal = nextSlotIdx >= 0 ? nextMeals[nextSlotIdx] : null;
        if (nextMeal && !nextMeal.isOut && nextMeal.fromPrevDayPrep && nextMeal.recipeId === m.recipeId) {
          mult += (Number(nextMeal.multiplier) || mult);
        }
      }

      countedMealsCount++;
      const srcDedupKey = d.key + '|' + rec.name;

      (rec.ingredients || []).forEach(ing => {
        if (!ing || !ing.name || isBasicIgnoredSpice(ing.name)) return;
        const cleanName = String(ing.name || '').trim();
        const key = getShoppingBaseKey(cleanName);
        if (!key || key === 'ing_') return;
        const norm = normalizeUnitAndAmount((Number(ing.amount) || 0) * mult, ing.unit, cleanName);
        if (!totalsMap.has(key)) {
          totalsMap.set(key, {
            key: key,
            name: cleanName,
            amountsByUnit: {},
            dept: DEPARTMENTS.includes(ing.dept) ? ing.dept : 'Trockenware & Konserven',
            source: 'plan',
            sources: [],
            sourceKeys: new Set()
          });
        }
        const entry = totalsMap.get(key);
        entry.amountsByUnit[norm.unit] = (entry.amountsByUnit[norm.unit] || 0) + norm.amount;
        if (!entry.sourceKeys.has(srcDedupKey)) {
          entry.sourceKeys.add(srcDedupKey);
          entry.sources.push({ dayKey: d.key, dayShort: d.short, recipeName: rec.name });
        }
      });
    });
  });

  const items = [];
  const deducted = [];
  const addedLowerNames = new Set();
  const addedPantryIds = new Set();
  const addedItemNames = [];

  totalsMap.forEach(entry => {
    const match = findPantryMatch(entry.name, pantry);
    const calculatedDisplayAmount = formatAmountsByUnit(entry.amountsByUnit, entry.name);
    const hasOv = hasOwn(amountOverrides, entry.key) && typeof amountOverrides[entry.key] === 'string' && amountOverrides[entry.key].trim().length > 0;
    const displayAmount = hasOv ? amountOverrides[entry.key].trim() : calculatedDisplayAmount;
    const unitsList = Object.keys(entry.amountsByUnit).filter(u => Number(entry.amountsByUnit[u]) > 0);
    const primaryUnit = unitsList[0] || 'Stk';
    const primaryAmount = Number(entry.amountsByUnit[primaryUnit]) || 0;
    const isCheckedInCart = !!checkedMap[entry.key];
    const isForceBuy = !!forceBuyMap[entry.key];

    if (!isCheckedInCart && !isForceBuy && match && (match.status === 'have' || match.status === 'full')) {
      deducted.push({
        key: entry.key,
        name: entry.name,
        displayAmount: calculatedDisplayAmount,
        pantryName: match.name
      });
      return;
    }

    addedLowerNames.add(entry.name.toLowerCase());
    addedItemNames.push(entry.name);
    if (match && match.id) addedPantryIds.add(match.id);

    items.push({
      key: entry.key,
      name: entry.name,
      amount: primaryAmount,
      unit: primaryUnit,
      amountsByUnit: entry.amountsByUnit,
      calculatedDisplayAmount: calculatedDisplayAmount,
      displayAmount: displayAmount,
      hasAmountOverride: hasOv,
      sources: entry.sources,
      packHint: getPackHintFromUnits(entry.name, entry.amountsByUnit),
      dept: entry.dept,
      pantryWarning: (!isCheckedInCart && match && (match.status === 'low' || match.status === 'empty'))
        ? (match.status === 'empty' ? 'Vorrat leer' : 'Wird knapp')
        : (isForceBuy ? 'Zusätzlich eingeplant' : ''),
      isCustom: false
    });
  });

  pantry.forEach(p => {
    if (!p || !isDurablePantryDept(p.dept)) return;
    const pKey = 'pantry_' + p.id;
    const isCheckedInCart = !!checkedMap[pKey];
    if (isCheckedInCart || p.status === 'low' || p.status === 'empty') {
      const lowName = String(p.name || '').trim().toLowerCase();
      const alreadyCovered = addedPantryIds.has(p.id)
        || addedLowerNames.has(lowName)
        || addedItemNames.some(an => findPantryMatch(an, [p]) !== null);
      if (!alreadyCovered) {
        addedLowerNames.add(lowName);
        addedPantryIds.add(p.id);
        const calcAmt = '1× nachkaufen';
        const hasOv = hasOwn(amountOverrides, pKey) && typeof amountOverrides[pKey] === 'string' && amountOverrides[pKey].trim().length > 0;
        items.push({
          key: pKey,
          name: p.name,
          amount: 1,
          unit: 'Packung',
          amountsByUnit: { Packung: 1 },
          calculatedDisplayAmount: calcAmt,
          displayAmount: hasOv ? amountOverrides[pKey].trim() : calcAmt,
          hasAmountOverride: hasOv,
          sources: [],
          packHint: '',
          dept: DEPARTMENTS.includes(p.dept) ? p.dept : 'Trockenware & Konserven',
          pantryWarning: !isCheckedInCart ? (p.status === 'empty' ? 'Vorrat leer' : 'Wird knapp') : '',
          isCustom: false
        });
      }
    }
  });

  (profile.customShoppingItems || []).forEach(c => {
    const amt = c.amount || '1×';
    items.push({
      key: 'custom_' + c.id,
      customId: c.id,
      name: c.name,
      calculatedDisplayAmount: amt,
      displayAmount: amt,
      hasAmountOverride: false,
      sources: [],
      packHint: '',
      dept: DEPARTMENTS.includes(c.dept) ? c.dept : 'Gewürze & Sonstiges',
      pantryWarning: '',
      isCustom: true
    });
  });

  const byDept = {};
  DEPARTMENTS.forEach(d => { byDept[d] = []; });
  items.forEach(it => {
    const d = byDept[it.dept] ? it.dept : 'Gewürze & Sonstiges';
    byDept[d].push(it);
  });
  Object.keys(byDept).forEach(d => {
    byDept[d].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  });

  return { items, deducted, byDept, rangeKey, activeDayKeys, countedMealsCount, weekOffset };
}

function isDurablePantryDept(dept) {
  return Array.isArray(DURABLE_PANTRY_DEPARTMENTS)
    ? DURABLE_PANTRY_DEPARTMENTS.includes(dept)
    : (dept !== 'Obst & Gemüse' && dept !== 'Kühlregal');
}

function pruneOrphanedShoppingChecks(profile, pantryOverride, poolOverride) {
  if (!profile || !profile.checkedShopping || typeof profile.checkedShopping !== 'object') return;
  const checkedKeys = Object.keys(profile.checkedShopping).filter(k => profile.checkedShopping[k]);
  if (!checkedKeys.length) return;
  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  const allShopData0 = buildShoppingList(profile, pantry, poolOverride, 'all', undefined, 0);
  const validKeys = new Set(allShopData0.items.map(it => it.key));
  if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
    const allShopData1 = buildShoppingList(profile, pantry, poolOverride, 'all', undefined, 1);
    allShopData1.items.forEach(it => validKeys.add(it.key));
  }

  checkedKeys.forEach(k => {
    if (!validKeys.has(k)) {
      delete profile.checkedShopping[k];
      const meta = (profile.shopSyncMeta && profile.shopSyncMeta[k]) ? profile.shopSyncMeta[k] : null;
      if (profile.shopSyncMeta && profile.shopSyncMeta[k]) {
        delete profile.shopSyncMeta[k];
      }
      if (meta && meta.pantryId) {
        const stillReferenced = profile.shopSyncMeta
          ? Object.values(profile.shopSyncMeta).some(m => m && m.pantryId === meta.pantryId)
          : false;
        if (!stillReferenced) {
          if (meta.addedByShop) {
            const idx = pantry.findIndex(p => p.id === meta.pantryId);
            if (idx >= 0) pantry.splice(idx, 1);
          } else {
            const existing = pantry.find(p => p.id === meta.pantryId);
            if (existing) {
              if (meta.prevStatus) existing.status = meta.prevStatus;
              if (meta.prevUpdatedAt) existing.updatedAt = meta.prevUpdatedAt;
            }
          }
        }
      }
    }
  });
}

function toggleShopItem(profile, key, pantryOverride, poolOverride, rangeOverride) {
  if (!profile || !key) return { ok: false, checked: false };
  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  if (!profile.checkedShopping || typeof profile.checkedShopping !== 'object') profile.checkedShopping = {};
  if (!profile.shopSyncMeta || typeof profile.shopSyncMeta !== 'object') profile.shopSyncMeta = {};

  const willBeChecked = !profile.checkedShopping[key];
  const now = Date.now();

  if (willBeChecked) {
    const shopData = buildShoppingList(profile, pantry, poolOverride, rangeOverride);
    const item = shopData.items.find(it => it.key === key);
    profile.checkedShopping[key] = true;

    if (item && item.name && !item.isCustom) {
      const match = findPantryMatch(item.name, pantry);
      if (match) {
        const siblingMeta = Object.values(profile.shopSyncMeta).find(m => m && m.pantryId === match.id);
        profile.shopSyncMeta[key] = {
          name: item.name,
          dept: item.dept,
          pantryId: match.id,
          prevStatus: siblingMeta ? siblingMeta.prevStatus : match.status,
          prevUpdatedAt: siblingMeta ? siblingMeta.prevUpdatedAt : (match.updatedAt || now),
          addedByShop: siblingMeta ? !!siblingMeta.addedByShop : false
        };
        match.status = 'full';
        match.updatedAt = now;
      } else {
        const newId = 'p_shop_' + now + '_' + Math.floor(Math.random() * 10000);
        const dept = DEPARTMENTS.includes(item.dept) ? item.dept : 'Trockenware & Konserven';
        pantry.unshift({
          id: newId,
          name: String(item.name).trim(),
          dept: dept,
          status: 'full',
          updatedAt: now
        });
        profile.shopSyncMeta[key] = {
          name: String(item.name).trim(),
          dept: dept,
          pantryId: newId,
          prevStatus: null,
          prevUpdatedAt: null,
          addedByShop: true
        };
      }
    }
    return { ok: true, checked: true, key: key };
  } else {
    delete profile.checkedShopping[key];
    const meta = profile.shopSyncMeta[key];
    delete profile.shopSyncMeta[key];
    if (meta && meta.pantryId) {
      const stillReferenced = Object.values(profile.shopSyncMeta).some(m => m && m.pantryId === meta.pantryId);
      if (!stillReferenced) {
        if (meta.addedByShop) {
          const idx = pantry.findIndex(p => p.id === meta.pantryId);
          if (idx >= 0) pantry.splice(idx, 1);
        } else {
          const existing = pantry.find(p => p.id === meta.pantryId);
          if (existing) {
            if (meta.prevStatus) existing.status = meta.prevStatus;
            if (meta.prevUpdatedAt) existing.updatedAt = meta.prevUpdatedAt;
          }
        }
      }
    }
    return { ok: true, checked: false, key: key };
  }
}

function completeShopping(profile, pantryOverride, poolOverride, rangeOverride) {
  if (!profile) return { syncedCount: 0, checkedCount: 0 };
  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  const checkedMap = profile.checkedShopping || {};
  const allShopData0 = buildShoppingList(profile, pantry, poolOverride, 'all', undefined, 0);
  const combinedItemsMap = new Map();
  allShopData0.items.forEach(it => combinedItemsMap.set(it.key, it));
  if (profile.nextWeekPlan && typeof profile.nextWeekPlan === 'object') {
    const allShopData1 = buildShoppingList(profile, pantry, poolOverride, 'all', undefined, 1);
    allShopData1.items.forEach(it => {
      if (!combinedItemsMap.has(it.key)) combinedItemsMap.set(it.key, it);
    });
  }
  const now = Date.now();
  let syncedCount = 0;
  let checkedCount = 0;

  combinedItemsMap.forEach(it => {
    if (!checkedMap[it.key]) return;
    checkedCount++;
    if (it.isCustom) {
      profile.customShoppingItems = (profile.customShoppingItems || []).filter(c => c.id !== it.customId);
    } else {
      const match = findPantryMatch(it.name, pantry);
      if (match) {
        match.status = 'full';
        match.updatedAt = now;
        syncedCount++;
      } else if (it.name) {
        pantry.unshift({
          id: 'p_shop_' + now + '_' + Math.floor(Math.random() * 10000),
          name: String(it.name).trim(),
          dept: DEPARTMENTS.includes(it.dept) ? it.dept : 'Trockenware & Konserven',
          status: 'full',
          updatedAt: now
        });
        syncedCount++;
      }
    }
  });

  profile.checkedShopping = {};
  profile.shopSyncMeta = {};
  profile.shopForceBuy = {};
  profile.shopAmountOverrides = {};
  return { syncedCount, checkedCount };
}

function computeSupplementStreak(mapOverride) {
  const map = mapOverride || (appState.booster && appState.booster.supplementsByDate) || {};
  let streak = 0;
  const d = new Date();
  for (let i = 0; i < 365; i++) {
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const entry = map[key];
    const hasAny = entry && Object.values(entry).some(Boolean);
    if (hasAny) {
      streak++;
    } else if (i > 0) {
      break;
    }
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

/*************************************************************************
 * 7. PWA SETUP (VALIDES SVG, PERSISTENT STORAGE, SW) & INTEGRATION-TESTS
 *************************************************************************/
function initPWA() {
  try {
    localStorage.setItem('__pf_test', '1');
    localStorage.removeItem('__pf_test');
    pwaStatus.storageReady = true;
  } catch (e) {
    pwaStatus.storageReady = false;
  }

  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().then(granted => {
        pwaStatus.persisted = !!granted;
      }).catch(() => {});
    }
  } catch (e) {}

  try {
    const svgNs = 'http://' + 'www.w3.org/2000/svg';
    const iconSvg = '<svg xmlns="' + svgNs + '" viewBox="0 0 192 192"><rect width="192" height="192" rx="44" fill="#059669"/><text x="96" y="124" font-size="96" text-anchor="middle">🥗</text></svg>';
    const iconUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(iconSvg);
    const appleIcon = document.getElementById('pwa-apple-icon');
    if (appleIcon) {
      if (!appleIcon.getAttribute('href')) {
        appleIcon.href = iconUrl;
      }
      pwaStatus.iconReady = true;
    }
    const mLink = document.getElementById('pwa-manifest-link');
    if (mLink) {
      if (window.location.protocol === 'file:') {
        const manifest = {
          name: 'PrepFlow – Essens- & Einkaufsplaner',
          short_name: 'PrepFlow',
          start_url: './',
          display: 'standalone',
          background_color: '#0f172a',
          theme_color: '#059669',
          icons: [{ src: iconUrl, sizes: '192x192', type: 'image/svg+xml' }]
        };
        mLink.href = 'data:application/manifest+json;charset=utf-8,' + encodeURIComponent(JSON.stringify(manifest));
      } else {
        mLink.href = './manifest.json';
      }
      pwaStatus.manifestReady = true;
    }
  } catch (e) {}

  try {
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (swUserTriggeredUpdate && !swReloading) {
          swReloading = true;
          window.location.reload();
        }
      });

      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
        pwaStatus.swRegistered = true;
        if (reg && reg.waiting && hadController && typeof showToast === 'function') {
          showToast('🔄 Neues Update bereit – unter Profil → System aktualisieren.', 'info', 4000);
        }
      }).catch(() => {
        pwaStatus.swRegistered = false;
      });
    }
  } catch (e) {}
}

function activateWaitingServiceWorker(worker, onTimeout) {
  if (!worker) return;
  swUserTriggeredUpdate = true;
  try {
    worker.postMessage({ type: 'SKIP_WAITING' });
  } catch (e) {}
  setTimeout(() => {
    if (!swReloading) {
      swUserTriggeredUpdate = false;
      if (typeof showToast === 'function') {
        showToast('⏳ Update lädt noch im Hintergrund – bitte App gleich kurz neu öffnen.', 'info', 5000);
      }
      if (typeof onTimeout === 'function') onTimeout();
    }
  }, 15000);
}

async function checkForAppUpdate(btnEl) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (typeof showToast === 'function') {
      showToast('📡 Du bist gerade offline – bitte später erneut prüfen.', 'info');
    }
    return;
  }

  const origText = btnEl ? btnEl.textContent : '';
  const restoreBtn = () => {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = origText || '🔄 Nach Update suchen';
    }
  };
  let waitingForControllerChange = false;

  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳ Prüfe auf Update...';
  }

  try {
    const canUseSW = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
    const reg = canUseSW ? await navigator.serviceWorker.getRegistration() : null;

    if (reg) {
      // Flag schon vor reg.update() setzen, damit ein schnelles skipWaiting() + controllerchange sofort sauber neu lädt
      swUserTriggeredUpdate = true;
      await reg.update();

      if (swReloading) {
        waitingForControllerChange = true;
        return;
      }

      if (reg.waiting) {
        waitingForControllerChange = true;
        if (typeof showToast === 'function') {
          showToast('🔄 Neues Update wird aktiviert...', 'info', 3500);
        }
        activateWaitingServiceWorker(reg.waiting, restoreBtn);
        return;
      }

      if (reg.installing) {
        waitingForControllerChange = true;
        const installingWorker = reg.installing;
        let settled = false;
        if (typeof showToast === 'function') {
          showToast('🔄 Neues Update wird geladen...', 'info', 3500);
        }
        const fallbackTimer = setTimeout(() => {
          if (!swReloading && !settled) {
            settled = true;
            swUserTriggeredUpdate = false;
            if (typeof showToast === 'function') {
              showToast('⏳ Update lädt noch im Hintergrund – bitte App gleich kurz neu öffnen.', 'info', 5000);
            }
            restoreBtn();
          }
        }, 15000);

        installingWorker.addEventListener('statechange', () => {
          if (settled) return;
          if (installingWorker.state === 'installed') {
            if (reg.waiting) {
              settled = true;
              clearTimeout(fallbackTimer);
              activateWaitingServiceWorker(reg.waiting, restoreBtn);
            }
          } else if (installingWorker.state === 'activated') {
            settled = true;
            clearTimeout(fallbackTimer);
            if (!swReloading) {
              swReloading = true;
              window.location.reload();
            }
          } else if (installingWorker.state === 'redundant') {
            settled = true;
            clearTimeout(fallbackTimer);
            swUserTriggeredUpdate = false;
            restoreBtn();
          }
        });
        return;
      }

      // iOS-Safari-Fallback: Falls reg.update() keinen waiting/installing SW liefert,
      // Live-Version direkt vom Server gegen APP_VERSION prüfen.
      let remoteVersion = null;
      try {
        const verRes = await fetch('./data.js?t=' + Date.now(), { cache: 'no-store' });
        if (verRes && verRes.ok) {
          const verText = await verRes.text();
          const verMatch = verText.match(/const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
          if (verMatch && verMatch[1]) remoteVersion = verMatch[1].trim();
        }
      } catch (_) {}

      if (remoteVersion && remoteVersion !== APP_VERSION) {
        waitingForControllerChange = true;
        if (typeof showToast === 'function') {
          showToast('🔄 Neue Version (' + remoteVersion + ') gefunden – lade Update...', 'info', 4000);
        }
        try {
          if (typeof caches !== 'undefined' && caches && typeof caches.keys === 'function') {
            const cacheKeys = await caches.keys();
            await Promise.all(
              cacheKeys
                .filter(k => typeof k === 'string' && k.indexOf('prepflow-cache-') === 0)
                .map(k => caches.delete(k))
            );
          }
        } catch (_) {}
        try {
          await reg.unregister();
        } catch (_) {}
        swReloading = true;
        setTimeout(() => { window.location.reload(); }, 300);
        return;
      }

      await loadExternalRecipes();
      if (typeof showToast === 'function') {
        showToast('✅ Du nutzt bereits die aktuellste Version (' + APP_VERSION + ').', 'success');
      }
    } else {
      await loadExternalRecipes();
      if (typeof showToast === 'function') {
        showToast('✅ Rezepte geprüft – Seite wird aktuell gehalten.', 'info');
      }
    }
  } catch (err) {
    if (typeof showToast === 'function') {
      showToast('⚠️ Update-Prüfung fehlgeschlagen – bitte später erneut versuchen.', 'error');
    }
  } finally {
    if (!waitingForControllerChange) {
      swUserTriggeredUpdate = false;
      restoreBtn();
    }
  }
}

function runFullIntegrationTests() {
  const t0 = performance.now();
  const suites = [];
  let totalAssertions = 0;
  let passedAssertions = 0;
  const savedWeekOffset = appState.activeWeekOffset;

  function createSuite(title) {
    const failures = [];
    return {
      title,
      assert(cond, failMsg) {
        totalAssertions++;
        if (cond) passedAssertions++;
        else failures.push(failMsg);
      },
      finish(detail) {
        suites.push({ title, ok: failures.length === 0, detail, failures });
      }
    };
  }

  const livePool = JSON.parse(JSON.stringify(getAllRecipes()));
  const baseProfile = {
    id: 'qa_fixture_profile',
    name: 'QA Test-Fixture',
    kcalTarget: 2800,
    proteinMode: 'g',
    proteinGrams: 140,
    bodyWeight: 75,
    proteinPerKg: 1.8,
    carbFatRatio: 65,
    goal: 'halten',
    diet: 'vegan',
    allergies: [],
    blacklistIngredients: [],
    cuisines: ['Asiatisch', 'Mediterran', 'Bowls', 'Pasta'],
    activeSlots: ['breakfast', 'lunch', 'dinner'],
    mensaDeductionEnabled: true,
    mealsCount: 3,
    equipment: ['Herd', 'Ofen', 'Airfryer', 'Mixer', 'Mikrowelle'],
    budget: 'normal',
    budgetMode: 'normal',
    fitnessMode: true,
    unitMode: 'metric',
    supermarket: 'REWE',
    dayModes: { mon: 'normal', tue: 'normal', wed: 'normal', thu: 'normal', fri: 'normal', sat: 'normal', sun: 'normal' },
    favorites: [],
    blacklistedRecipes: [],
    weekStartIso: getWeekMondayIso(0),
    weekPlan: {},
    nextWeekPlan: null,
    nextDayModes: null,
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    shopAmountOverrides: {},
    customShoppingItems: []
  };

  appState.activeWeekOffset = 0;
  try {
  /* --- SUITE 1: Daten-, Duplikat-, Allergie- & Clean-State-Integrität --- */
  const s1 = createSuite('1. Daten-, Duplikat-, Allergie- & Clean-State-Integrität');
  const seenIds = new Set();
  const seenNames = new Set();
  let dupIds = 0;
  let dupNames = 0;
  let invalidFields = 0;
  let nonVegan = 0;
  livePool.forEach(r => {
    if (seenIds.has(r.id)) dupIds++;
    seenIds.add(r.id);
    const lowName = String(r.name || '').trim().toLowerCase();
    if (seenNames.has(lowName)) dupNames++;
    seenNames.add(lowName);
    if (!validateRecipeObject(r) || r.kcal <= 0 || r.protein < 0 || r.carbs < 0 || r.fat < 0 || r.prepMinutes <= 0) invalidFields++;
    if (r.diet !== 'vegan') nonVegan++;
  });
  s1.assert(livePool.length >= 5, 'Zu wenige Rezepte geladen (' + livePool.length + ')');
  s1.assert(dupIds === 0, dupIds + ' doppelte Rezept-ID(s) gefunden');
  s1.assert(dupNames === 0, dupNames + ' doppelte Rezeptnamen gefunden');
  s1.assert(invalidFields === 0, invalidFields + ' Rezept(e) mit ungültigen Feldern');
  s1.assert(nonVegan === 0, nonVegan + ' Rezept(e) nicht als vegan markiert');

  const omniProf = { ...JSON.parse(JSON.stringify(baseProfile)), diet: 'omnivor' };
  const veganProf = { ...JSON.parse(JSON.stringify(baseProfile)), diet: 'vegan' };
  s1.assert(
    JSON.stringify(buildWeekPlanForProfile(omniProf, livePool, true, false)) === JSON.stringify(buildWeekPlanForProfile(veganProf, livePool, true, false)),
    'Essgewohnheit Omnivor vs. Vegan liefert unterschiedlichen Wochenplan'
  );

  const untaggedSojaRec = { id: 'test_untagged', name: 'Test', allergens: [], ingredients: [{ name: 'Sojasauce', amount: 15, unit: 'ml' }] };
  const gfSoccaRec = { id: 'test_gf_socca', name: 'Socca', allergens: [], ingredients: [{ name: 'Kichererbsenmehl', amount: 100, unit: 'g' }, { name: 'Rote-Linsen-Pasta', amount: 120, unit: 'g' }] };
  const cocoRec = { id: 'test_coco', name: 'Kokos-Curry', allergens: [], ingredients: [{ name: 'Kokosnussmilch', amount: 200, unit: 'ml' }, { name: 'Muskatnuss', amount: 2, unit: 'g' }] };
  const glutenProf = { ...JSON.parse(JSON.stringify(baseProfile)), allergies: ['Gluten'] };
  const nutProf = { ...JSON.parse(JSON.stringify(baseProfile)), allergies: ['Nüsse'] };
  s1.assert(isRecipeAllowed(untaggedSojaRec, glutenProf) === false, 'Zutaten-Allergie-Schutz für Sojasauce/Gluten greift nicht');
  s1.assert(isRecipeAllowed(gfSoccaRec, glutenProf) === true, 'False Positive: Gluten-Filter blockt Kichererbsenmehl/Linsenpasta');
  s1.assert(isRecipeAllowed(cocoRec, nutProf) === true, 'False Positive: Nuss-Filter blockt Kokosnussmilch/Muskatnuss');
  s1.assert(sanitizeApiKey('  AIza\u200BTest 123äöü🔥  ') === 'AIzaTest123', 'API-Key ASCII-Sanitizing fehlgeschlagen');

  const cleanSanitized = sanitizeState(createCleanState('dark'));
  s1.assert(cleanSanitized.cleanStart === true && cleanSanitized.profiles.length === 0 && cleanSanitized.pantry.length === 0, 'Clean-State wurde durch sanitizeState überschrieben');
  s1.finish(livePool.length + ' Rezepte ohne Duplikate • 100 % vegan • Allergie-Schutz & Clean-State aktiv.');

  /* --- SUITE 2: Freie Slots, Mensa-Abzug, Fixieren (🔒) & Skalierung --- */
  const s2 = createSuite('2. Freie Slots, Mensa-Logik, Fixieren (🔒) & Skalierung');
  const mensaProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    kcalTarget: 2600,
    activeSlots: ['breakfast', 'dinner'],
    mensaDeductionEnabled: true
  };
  const mInfo = getMensaDeductionInfo(mensaProf);
  s2.assert(mInfo.missingMainCount === 1 && mInfo.effectiveKcal === 1950, 'Mensa-Abzug falsch berechnet (' + mInfo.effectiveKcal + ')');

  mensaProf.weekPlan = buildWeekPlanForProfile(mensaProf, livePool, true, false);
  const lockedRecipeId = mensaProf.weekPlan.mon[0].recipeId;
  mensaProf.weekPlan.mon[0].multiplier = 1;
  mensaProf.weekPlan.mon[0].isLocked = true;
  const oldSecondMult = mensaProf.weekPlan.mon[1].multiplier;
  mensaProf.kcalTarget = 3200;
  const remixed = buildWeekPlanForProfile(mensaProf, livePool, false, true);
  s2.assert(remixed.mon[0].recipeId === lockedRecipeId && remixed.mon[0].isLocked === true && remixed.mon[0].multiplier === 1, 'Fixierte 1×-Mahlzeit hat Rezept oder Multiplier verloren');
  s2.assert(remixed.mon[1].multiplier > oldSecondMult, 'Restkalorien wurden nicht auf offene Mahlzeit verteilt');

  const assignRes = assignRecipeToWeekSlot(mensaProf, 'sat', 'dinner', livePool[0].id, livePool, { multiplier: 1, isLocked: true });
  s2.assert(assignRes.ok && mensaProf.weekPlan.sat.some(m => m.slotId === 'dinner' && m.recipeId === livePool[0].id && m.multiplier === 1 && m.isLocked === true), 'Gezieltes Einplanen mit 1×-Portion & Lock fehlgeschlagen');
  const multiRes = assignRecipeToMultipleDays(mensaProf, ['mon', 'tue', 'wed'], 'breakfast', livePool[0].id, livePool, { multiplier: 1, isLocked: true });
  s2.assert(multiRes.ok && multiRes.count === 3 && mensaProf.weekPlan.wed.some(m => m.slotId === 'breakfast' && m.recipeId === livePool[0].id && m.multiplier === 1), 'Multi-Day-Einplanen fehlgeschlagen');
  const schwabenProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    budgetMode: 'schwaben',
    dayModes: { mon: 'normal', tue: 'normal', wed: 'normal', thu: 'normal', fri: 'normal', sat: 'normal', sun: 'normal' },
    activeSlots: ['breakfast', 'lunch', 'dinner'],
    weekPlan: {}
  };
  schwabenProf.weekPlan = buildWeekPlanForProfile(schwabenProf, livePool, true, false);
  const autoPrepCount = DAYS.reduce((acc, d) => acc + (schwabenProf.weekPlan[d.key] || []).filter(m => m.isDoublePrep).length, 0);
  s2.assert(autoPrepCount >= 2, 'Schwaben-Modus hat kein automatisches 2×-Prep aktiviert (' + autoPrepCount + ')');
  // Fixierten Slot am Dienstag vor Auto-Prep schützen
  const tueDinnerIdx = (schwabenProf.weekPlan.tue || []).findIndex(m => m.slotId === 'dinner');
  if (tueDinnerIdx >= 0) {
    const protectedRecId = livePool[0].id;
    schwabenProf.weekPlan.tue[tueDinnerIdx].recipeId = protectedRecId;
    schwabenProf.weekPlan.tue[tueDinnerIdx].isLocked = true;
    schwabenProf.weekPlan.tue[tueDinnerIdx].fromPrevDayPrep = false;
    const rebuiltSchwaben = buildWeekPlanForProfile(schwabenProf, livePool, true, true);
    const keptTue = rebuiltSchwaben.tue.find(m => m.slotId === 'dinner');
    s2.assert(keptTue && keptTue.recipeId === protectedRecId && keptTue.isLocked === true, 'Schwaben-Auto-Prep hat fixierten Folgetag-Slot überschrieben');
  }
  s2.assert(buildGeminiDietaryConstraints(schwabenProf).includes('SCHWABEN'), 'Gemini-Hinweis für Schwaben-Modus fehlt');
  const outMensaProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    kcalTarget: 3300,
    activeSlots: ['breakfast', 'lunch', 'dinner'],
    mensaDeductionEnabled: true,
    weekPlan: {
      mon: [
        { slotId: 'breakfast', slotLabel: 'Frühstück', category: 'breakfast', share: 0.25 / 0.87, recipeId: 'qa_bf_1350', multiplier: 1, isLocked: true, isOut: false },
        { slotId: 'lunch', slotLabel: 'Mittagessen', category: 'main', share: 0.32 / 0.87, recipeId: 'qa_main_700', multiplier: 1, isLocked: false, isOut: false },
        { slotId: 'dinner', slotLabel: 'Abendessen', category: 'main', share: 0.30 / 0.87, recipeId: 'qa_main_700', multiplier: 1, isLocked: false, isOut: false }
      ]
    }
  };
  const outMensaPool = [
    { id: 'qa_bf_1350', name: 'QA Frühstück', category: 'breakfast', diet: 'vegan', timeBucket: 'quick', prepMinutes: 5, kcal: 1350, protein: 50, carbs: 150, fat: 50, ingredients: [{ name: 'Haferflocken', amount: 100, unit: 'g', dept: 'Trockenware & Konserven' }], steps: ['Test'] },
    { id: 'qa_main_700', name: 'QA Hauptgericht', category: 'main', diet: 'vegan', timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 35, carbs: 80, fat: 20, ingredients: [{ name: 'Tofu', amount: 200, unit: 'g', dept: 'Kühlregal' }], steps: ['Test'] }
  ];
  rebalanceDayPortionsForProfile(outMensaProf, 'mon', outMensaPool);
  const dinnerMultBeforeOut = outMensaProf.weekPlan.mon[2].multiplier;
  outMensaProf.weekPlan.mon[1].isOut = true;
  rebalanceDayPortionsForProfile(outMensaProf, 'mon', outMensaPool);
  const dayOutCheck = getDayOutDeductionInfo(outMensaProf, 'mon');
  const dinnerMultAfterOut = outMensaProf.weekPlan.mon[2].multiplier;
  s2.assert(dayOutCheck.dayTargetKcal === 2650 && dayOutCheck.dayOutDeductedKcal === 650, 'Tages-Auswärts-Ziel bei 3300 kcal falsch (' + dayOutCheck.dayTargetKcal + ')');
  s2.assert(dinnerMultAfterOut >= dinnerMultBeforeOut, 'Abendessen wurde bei Auswärts-Mittagessen kleiner statt größer (' + dinnerMultBeforeOut + ' -> ' + dinnerMultAfterOut + ')');
  s2.finish('Mensa-Abzug, Tages-Auswärts-Rebalance, 🔒-Portion, Multi-Day & Budget-Modi bestanden.');

  /* --- SUITE 3: Einzel-Auswärts (🍽️), Zeitraum & Einkaufs-Duplikat-Schutz --- */
  const s3 = createSuite('3. Einzel-Auswärts, Zeitraum & Einkaufs-Deduplizierung');
  const rangeProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    dayModes: { mon: 'normal', tue: 'out', wed: 'out', thu: 'normal', fri: 'out', sat: 'out', sun: 'out' },
    customShoppingItems: [],
    checkedShopping: {},
    shopSyncMeta: {}
  };
  rangeProf.weekPlan = buildWeekPlanForProfile(rangeProf, livePool, true, false);
  const monWedShop = buildShoppingList(rangeProf, [], livePool, 'mon-wed');
  const thuSunShop = buildShoppingList(rangeProf, [], livePool, 'thu-sun');
  s3.assert(monWedShop.items.length > 0 && thuSunShop.items.length > 0, 'Zeitraum-Filter hat leere Listen erzeugt');

  const dupShopProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    dayModes: { mon: 'normal', tue: 'out', wed: 'out', thu: 'out', fri: 'out', sat: 'out', sun: 'out' },
    customShoppingItems: [],
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    weekPlan: { mon: [{ slotId: 'dinner', slotLabel: 'Abend', category: 'main', share: 1, recipeId: livePool.find(r => r.id === 'r20') ? 'r20' : livePool[0].id, multiplier: 1, isOut: false }] }
  };
  if (livePool.some(r => r.id === 'r20')) {
    const kichPantry = [{ id: 'pk1', name: 'Kichererbsen', dept: 'Trockenware & Konserven', status: 'low' }];
    const kichItems = buildShoppingList(dupShopProf, kichPantry, livePool, 'all').items.filter(i => i.name.toLowerCase().includes('kichererbsen'));
    s3.assert(kichItems.length === 1, 'Doppelte Einkaufszeile bei Klammer-Zutat + knappem Vorrat');
  }

  rangeProf.weekPlan.mon.forEach(m => { m.isOut = true; });
  const monOutShop = buildShoppingList(rangeProf, [], livePool, 'mon-wed');
  s3.assert(monOutShop.items.length === 0, 'Auf Auswärts gesetzte Mahlzeiten blieben auf der Einkaufsliste');
  s3.finish('Mo–Mi / Do–So Filter, Klammer-Deduplizierung & Einzel-Auswärts bestanden.');

  /* --- SUITE 4: Smartes Vorrats-Matching, Rezept-Status & Einkauf->Vorrat Sofort-Sync --- */
  const s4 = createSuite('4. Vorrats-Matching, Rezept-Status & Einkauf→Vorrat-Sync');
  const smartPantry = [
    { id: 'sp1', name: 'Tofu', dept: 'Kühlregal', status: 'have' },
    { id: 'sp2', name: 'Basmatireis', dept: 'Trockenware & Konserven', status: 'low' }
  ];
  s4.assert(findPantryMatch('Tofu', smartPantry) !== null, 'Exakter Match "Tofu" fehlgeschlagen');
  s4.assert(findPantryMatch('Räuchertofu', smartPantry) === null, 'False Positive: Tofu == Räuchertofu');
  s4.assert(findPantryMatch('Reiswaffeln', smartPantry) === null, 'False Positive: Basmatireis == Reiswaffeln');
  const fillerPantry = [
    { id: 'fp1', name: 'Haferflocken', dept: 'Trockenware & Konserven', status: 'full' },
    { id: 'fp2', name: 'Karotte', dept: 'Obst & Gemüse', status: 'full' },
    { id: 'fp3', name: 'Zwiebel', dept: 'Obst & Gemüse', status: 'full' }
  ];
  s4.assert(findPantryMatch('Bio Haferflocken', fillerPantry) !== null, 'Füllwort-Match "Bio Haferflocken" fehlgeschlagen');
  s4.assert(findPantryMatch('Frische Karotten', fillerPantry) !== null, 'Singular/Plural-Match "Frische Karotten" fehlgeschlagen');
  s4.assert(findPantryMatch('Zwiebeln', fillerPantry) !== null, 'Singular/Plural-Match "Zwiebeln" fehlgeschlagen');

  const bulkPantry = [{ id: 'bp1', name: 'Sojamilch', dept: 'Kühlregal', status: 'empty' }];
  const bulkRes = parseAndAddPantryItems('Leinsamen, Sojamilch; Bakedbeans\nLeinsamen\n  ', bulkPantry, livePool);
  s4.assert(bulkRes.added === 2 && bulkRes.updated === 1 && bulkPantry.find(p => p.id === 'bp1').status === 'full', 'Vorrats-Listen-Import fehlerhaft');

  const ctxPantry = [
    { id: 'c1', name: 'Haferflocken', status: 'full' },
    { id: 'c2', name: 'Erdnussmus', status: 'low' },
    { id: 'c3', name: 'Tofu', status: 'empty' }
  ];
  const strictCtx = buildGeminiPantryContext('strict', ctxPantry);
  const preferCtx = buildGeminiPantryContext('prefer', ctxPantry);
  const anyCtx = buildGeminiPantryContext('any', ctxPantry);
  s4.assert(strictCtx.includes('Haferflocken') && strictCtx.includes('Erdnussmus') && !strictCtx.includes('Tofu') && strictCtx.includes('AUSSCHLIESSLICH'), 'buildGeminiPantryContext(strict) fehlerhaft');
  s4.assert(preferCtx.includes('Haferflocken') && preferCtx.includes('maximal 2–3') && anyCtx === '', 'buildGeminiPantryContext(prefer/any) fehlerhaft');

  const readyRec = {
    ingredients: [
      { name: 'Tofu', amount: 200, unit: 'g' },
      { name: 'Basmatireis', amount: 100, unit: 'g' },
      { name: 'Salz', amount: 5, unit: 'g' }
    ]
  };
  const readySt = getRecipePantryStatus(readyRec, smartPantry);
  s4.assert(readySt.status === 'ready' && readySt.have === 2 && readySt.total === 2 && readySt.missing === 0, 'getRecipePantryStatus(ready) fehlerhaft');

  const syncProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    dayModes: { mon: 'out', tue: 'out', wed: 'out', thu: 'out', fri: 'out', sat: 'out', sun: 'out' },
    weekStartIso: getWeekMondayIso(0),
    weekPlan: {},
    nextWeekPlan: null,
    nextDayModes: null,
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    customShoppingItems: [{ id: 'c_test_1', name: 'Spülmittel Test', amount: '1×', dept: 'Gewürze & Sonstiges' }]
  };
  const syncPantry = [{ id: 'sp_low', name: 'Haferflocken', dept: 'Trockenware & Konserven', status: 'low' }];

  toggleShopItem(syncProf, 'custom_c_test_1', syncPantry, livePool, 'all');
  const customStillInShop = buildShoppingList(syncProf, syncPantry, livePool, 'all').items.some(it => it.key === 'custom_c_test_1');
  s4.assert(customStillInShop, 'Abgehakter Custom-Artikel verschwand aus "Im Wagen"');
  s4.assert(!findPantryMatch('Spülmittel Test', syncPantry), 'Custom-Artikel landete fälschlicherweise im Vorrat');

  toggleShopItem(syncProf, 'pantry_sp_low', syncPantry, livePool, 'all');
  s4.assert(syncPantry[0].status === 'full', 'Vorrats-Artikel wurde beim Abhaken nicht auf "full" gesetzt');
  toggleShopItem(syncProf, 'pantry_sp_low', syncPantry, livePool, 'all');
  s4.assert(syncPantry[0].status === 'low', 'Vorrats-Artikel wurde beim Abwählen nicht auf "low" zurückgesetzt');

  completeShopping(syncProf, syncPantry, livePool, 'all');
  s4.assert(syncProf.customShoppingItems.length === 0, 'Abgehakter Custom-Artikel wurde bei Abschluss nicht entfernt');
  s4.assert(!findPantryMatch('Spülmittel Test', syncPantry), 'Custom-Artikel landete bei Abschluss im Vorrat');
  const freshProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    dayModes: { mon: 'normal', tue: 'out', wed: 'out', thu: 'out', fri: 'out', sat: 'out', sun: 'out' },
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    shopAmountOverrides: {},
    customShoppingItems: [],
    weekPlan: {
      mon: [{
        slotId: 'dinner', slotLabel: 'Abend', category: 'main', share: 1,
        recipeId: 'qa_fresh_test', multiplier: 1, isOut: false
      }]
    }
  };
  const freshPool = [{
    id: 'qa_fresh_test', name: 'Frisch- & Einheiten-Test', category: 'main', diet: 'vegan',
    timeBucket: 'quick', prepMinutes: 5, kcal: 500, protein: 20, carbs: 50, fat: 15,
    ingredients: [
      { name: 'Brokkoli', amount: 200, unit: 'g', dept: 'Obst & Gemüse' },
      { name: 'Rote Linsen', amount: 100, unit: 'g', dept: 'Trockenware & Konserven' },
      { name: 'Paprika', amount: 1, unit: 'Stk', dept: 'Obst & Gemüse' },
      { name: 'Paprika (frisch)', amount: 150, unit: 'g', dept: 'Obst & Gemüse' },
      { name: 'Olivenöl', amount: 1, unit: 'EL', dept: 'Gewürze & Sonstiges' },
      { name: 'Olivenöl', amount: 15, unit: 'ml', dept: 'Gewürze & Sonstiges' }
    ],
    steps: ['Test']
  }];
  const freshPantry = [];
  const initFreshShop = buildShoppingList(freshProf, freshPantry, freshPool, 'all');
  const paprikaItems = initFreshShop.items.filter(it => it.key === 'ing_paprika');
  const oilItem = initFreshShop.items.find(it => it.key === 'ing_olivenöl');
  s4.assert(paprikaItems.length === 1 && paprikaItems[0].displayAmount === '1 Stk + 150 g', 'Gemischte Einheiten nicht zu 1 Zeile kombiniert (' + (paprikaItems[0] ? paprikaItems[0].displayAmount : 'fehlt') + ')');
  s4.assert(!!oilItem && oilItem.displayAmount === '30 ml', '1 EL + 15 ml Olivenöl ergab nicht 30 ml (' + (oilItem ? oilItem.displayAmount : 'fehlt') + ')');

  toggleShopItem(freshProf, 'ing_brokkoli', freshPantry, freshPool, 'all');
  toggleShopItem(freshProf, 'ing_rote linsen', freshPantry, freshPool, 'all');
  const brokEntry = findPantryMatch('Brokkoli', freshPantry);
  const linsenEntry = findPantryMatch('Rote Linsen', freshPantry);
  s4.assert(!!brokEntry && brokEntry.status === 'full' && Number(brokEntry.updatedAt) > 0, 'Frischware Brokkoli wurde nicht mit updatedAt in den Vorrat übernommen');
  s4.assert(!!linsenEntry && linsenEntry.status === 'full' && Number(linsenEntry.updatedAt) > 0, 'Dauervorrat Rote Linsen wurde nicht mit updatedAt in den Vorrat übernommen');

  completeShopping(freshProf, freshPantry, freshPool, 'all');
  const afterCompleteShop = buildShoppingList(freshProf, freshPantry, freshPool, 'all');
  s4.assert(!afterCompleteShop.items.some(it => it.key === 'ing_brokkoli'), 'Gekaufter Brokkoli tauchte nach Einkaufsabschluss sofort wieder als offen auf');
  s4.assert(afterCompleteShop.deducted.some(d => d.key === 'ing_brokkoli'), 'Gekaufter Brokkoli fehlt in abgezogenen Vorratszutaten');

  // "+ Doch kaufen" (shopForceBuy) holt abgezogene Zutat zurück auf aktive Einkaufsliste
  freshProf.shopForceBuy['ing_brokkoli'] = true;
  const forceBuyShop = buildShoppingList(freshProf, freshPantry, freshPool, 'all');
  s4.assert(forceBuyShop.items.some(it => it.key === 'ing_brokkoli'), 'shopForceBuy hat Brokkoli nicht zurück auf die aktive Einkaufsliste geholt');

  // Frischware per "Weg" entfernen -> darf NICHT als "1× nachkaufen" auftauchen
  const brokIdx = freshPantry.findIndex(p => p.id === brokEntry.id);
  if (brokIdx >= 0) freshPantry.splice(brokIdx, 1);
  freshProf.shopForceBuy = {};
  const emptyWeekProf = { ...freshProf, weekPlan: {}, checkedShopping: {}, shopSyncMeta: {}, shopForceBuy: {} };
  const afterRemoveFreshShop = buildShoppingList(emptyWeekProf, freshPantry, freshPool, 'all');
  s4.assert(!afterRemoveFreshShop.items.some(it => it.name.toLowerCase().includes('brokkoli')), 'Entfernte Frischware landete fälschlich als "1× nachkaufen" auf der Liste');
  s4.finish('Frisch+Dauervorrat-Sync, 1-Zutat-Gruppierung, EL→ml & +Doch-kaufen bestanden.');

  /* --- SUITE 5: Bidirektionaler Meal-Prep-Sync, Booster & Loading-Quotes --- */
  const s5 = createSuite('5. Bidirektionaler Meal-Prep-Sync, Booster & Lade-Sprüche');
  const mpProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    dayModes: { mon: 'normal', tue: 'normal', wed: 'normal', thu: 'normal', fri: 'normal', sat: 'normal', sun: 'normal' }
  };
  mpProf.weekPlan = buildWeekPlanForProfile(mpProf, livePool, true, false);
  const prepRes = toggleMealPrepOnProfile(mpProf, 'mon', 0, livePool);
  s5.assert(prepRes.ok && mpProf.weekPlan.mon[0].isDoublePrep && mpProf.weekPlan.tue[0].fromPrevDayPrep, 'Meal-Prep nicht aktiviert');
  swapMealOnProfile(mpProf, 'mon', 0, livePool, false);
  s5.assert(mpProf.weekPlan.tue[0].fromPrevDayPrep === false, 'Vorwärts-Sync: Vortag-Prep-Flag am Dienstag nach Montag-Tausch geblieben');

  toggleMealPrepOnProfile(mpProf, 'mon', 0, livePool);
  mpProf.weekPlan.tue[0].isOut = true;
  syncMealPrepAfterDayChange(mpProf, 'tue');
  s5.assert(mpProf.weekPlan.mon[0].isDoublePrep === false, 'Rückwärts-Sync: 2×-Prep-Flag nach Auswärts-Wechsel nicht zurückgesetzt');

  const simSupp = {};
  simSupp[getTodayDateKey()] = { b12: true };
  s5.assert(computeSupplementStreak(simSupp) >= 1, 'Supplement-Streak fehlerhaft');
  s5.assert(Array.isArray(LOADING_QUOTES) && LOADING_QUOTES.length >= 12, 'LOADING_QUOTES unvollständig');
  mpProf.weekPlan.tue[0].isOut = false;
  mpProf.weekPlan.tue[0].isLocked = true;
  const blockedPrep = toggleMealPrepOnProfile(mpProf, 'mon', 0, livePool);
  s5.assert(blockedPrep.ok === false, '2× Prep hat fixierten (🔒) Folgetag-Slot überschrieben');
  s5.finish('Bidirektionaler Meal-Prep-Sync, 🔒-Folgetag-Schutz & ' + LOADING_QUOTES.length + ' Lade-Sprüche bestanden.');

  /* --- SUITE 6: v2.0 Migration, Freier Modus (fitnessMode=false) & Haushaltsmaße --- */
  const s6 = createSuite('6. v2.0 Migration, Freier Modus & Haushaltsmaße (TL/EL)');
  const legacyState = {
    activeProfileId: 'legacy_1',
    profiles: [{
      id: 'legacy_1',
      name: 'Alt-Tester',
      kcalTarget: 2400,
      budget: 'sparsam'
    }],
    pantry: []
  };
  const migrated = sanitizeState(legacyState);
  const migProf = migrated.profiles[0];
  s6.assert(migProf.fitnessMode === true, 'Migration: altes Profil hat nicht fitnessMode=true behalten');
  s6.assert(migProf.unitMode === 'metric', 'Migration: altes Profil hat nicht unitMode=metric behalten');
  s6.assert(migProf.budgetMode === 'student', 'Migration: sparsam wurde nicht auf student migriert');

  const freeProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    fitnessMode: false,
    unitMode: 'household',
    dayModes: { mon: 'normal', tue: 'out', wed: 'out', thu: 'out', fri: 'out', sat: 'out', sun: 'out' },
    activeSlots: ['breakfast', 'dinner'],
    customShoppingItems: [],
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    weekPlan: {}
  };
  freeProf.weekPlan = buildWeekPlanForProfile(freeProf, livePool, true, false);
  s6.assert(freeProf.weekPlan.mon[0].multiplier === 1 && freeProf.weekPlan.mon[1].multiplier === 1, 'Freier Modus: Mahlzeiten starteten nicht bei 1×');

  const meal0Rec = getRecipeById(freeProf.weekPlan.mon[0].recipeId, livePool);
  const baseShopFree = buildShoppingList(freeProf, [], livePool, 'mon-wed');
  // Erhöhe Mahlzeit 0 schrittweise auf 4× (1 -> 1.5 -> 2 -> 3 -> 4)
  stepMealPortionOnProfile(freeProf, 'mon', 0, 1, livePool);
  stepMealPortionOnProfile(freeProf, 'mon', 0, 1, livePool);
  stepMealPortionOnProfile(freeProf, 'mon', 0, 1, livePool);
  stepMealPortionOnProfile(freeProf, 'mon', 0, 1, livePool);
  s6.assert(freeProf.weekPlan.mon[0].multiplier === 4, 'Freier Modus: Stepper erreichte nicht 4× (' + freeProf.weekPlan.mon[0].multiplier + ')');
  s6.assert(freeProf.weekPlan.mon[1].multiplier === 1, 'Freier Modus: anderer Slot wurde fälschlicherweise umgerechnet');

  const quadShopFree = buildShoppingList(freeProf, [], livePool, 'mon-wed');
  const firstIng = meal0Rec && meal0Rec.ingredients && meal0Rec.ingredients.find(i => !isBasicIgnoredSpice(i.name));
  if (firstIng) {
    const baseItem = baseShopFree.items.find(it => it.name.toLowerCase() === firstIng.name.toLowerCase());
    const quadItem = quadShopFree.items.find(it => it.name.toLowerCase() === firstIng.name.toLowerCase());
    s6.assert(baseItem && quadItem && quadItem.amount > baseItem.amount, 'Freier Modus: Einkaufsliste wurde bei 4× nicht erhöht');
  }

  const hhOil = formatAmountWithUnit(15, 'ml', false, 'household', 'Olivenöl');
  const hhPb = formatAmountWithUnit(30, 'g', false, 'household', 'Erdnussmus');
  const hhShopOil = formatAmountWithUnit(15, 'ml', true, 'household', 'Olivenöl');
  const hhShopPb = formatAmountWithUnit(30, 'g', true, 'household', 'Erdnussmus');
  const hhTofu = formatAmountWithUnit(200, 'g', false, 'household', 'Tofu');
  s6.assert(hhOil.includes('EL') && hhPb.includes('EL'), 'Haushaltsmaße: Olivenöl/Erdnussmus nicht als EL formatiert (' + hhOil + ' / ' + hhPb + ')');
  s6.assert(hhShopOil === '15 ml' && hhShopPb === '30 g', 'Einkaufsliste darf nicht in EL/TL formatiert werden (' + hhShopOil + ' / ' + hhShopPb + ')');
  s6.assert(hhTofu === '200 g', 'Große Zutat (Tofu 200 g) fälschlich in Löffel umgerechnet (' + hhTofu + ')');
  const hhHummus = formatAmountWithUnit(30, 'g', false, 'household', 'Hummus');
  const qtrCucumber = formatAmountWithUnit(0.25, 'Stk', false, 'metric', 'Gurke');
  s6.assert(hhHummus === '30 g', 'Hummus wurde fälschlicherweise als Löffelmaß formatiert (' + hhHummus + ')');
  s6.assert(qtrCucumber === '0,25 Stk', '0,25 Stk Gurke wurde fälschlich gerundet (' + qtrCucumber + ')');
  s6.finish('Bestands-Migration, Freier Modus (1×→4×) & Haushaltsmaße (TL/EL vs. Einkauf) bestanden.');

  /* --- SUITE 7: v2.4.0 Vorrats-Würfeln (strict/Fallback) & Gericht verschieben --- */
  const s7 = createSuite('7. v2.4.0 Vorrats-Würfeln (strict/Fallback) & Verschieben');
  const savedAppPantry = appState.pantry;
  try {
    const qaStrictPool = [
      {
        id: 'qa_strict_ready', name: 'QA Vorrats-Gericht', category: 'main', diet: 'vegan',
        timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 35, carbs: 80, fat: 20,
        ingredients: [{ name: 'Haferflocken', amount: 100, unit: 'g', dept: 'Trockenware & Konserven' }],
        steps: ['Test']
      },
      {
        id: 'qa_strict_missing', name: 'QA Einkaufs-Gericht', category: 'main', diet: 'vegan',
        timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 35, carbs: 80, fat: 20,
        ingredients: [{ name: 'Exotische Trüffel', amount: 50, unit: 'g', dept: 'Obst & Gemüse' }],
        steps: ['Test']
      }
    ];
    const strictProf = {
      ...JSON.parse(JSON.stringify(baseProfile)),
      activeSlots: ['dinner'],
      mealsCount: 1,
      weekPlan: {}
    };
    appState.pantry = [{ id: 'qa_p_1', name: 'Haferflocken', dept: 'Trockenware & Konserven', status: 'full', updatedAt: Date.now() }];
    const strictStatsHit = { readyCount: 0, fallbackCount: 0 };
    const strictMealsHit = buildDayPlanForProfile(strictProf, 'mon', qaStrictPool, true, false, new Set(), 'strict', strictStatsHit);
    s7.assert(strictMealsHit.length === 1 && strictMealsHit[0].recipeId === 'qa_strict_ready' && strictStatsHit.readyCount === 1 && strictStatsHit.fallbackCount === 0, 'strict-Würfeln wählte nicht das ready-Rezept');

    appState.pantry = [];
    const strictStatsFallback = { readyCount: 0, fallbackCount: 0 };
    const strictMealsFallback = buildDayPlanForProfile(strictProf, 'mon', qaStrictPool, true, false, new Set(), 'strict', strictStatsFallback);
    s7.assert(strictMealsFallback.length === 1 && strictStatsFallback.fallbackCount === 1, 'strict-Würfeln fiel bei leerem Vorrat nicht sauber zurück');

    const moveProf = {
      ...JSON.parse(JSON.stringify(baseProfile)),
      activeSlots: ['dinner'],
      mealsCount: 1,
      dayModes: { mon: 'normal', tue: 'out', wed: 'out', thu: 'out', fri: 'out', sat: 'out', sun: 'out' },
      checkedShopping: {},
      shopSyncMeta: {},
      shopForceBuy: {},
      shopAmountOverrides: {},
      customShoppingItems: [],
      weekPlan: {
        mon: [{
          slotId: 'dinner', slotLabel: 'Abendessen', category: 'main', share: 1,
          recipeId: 'qa_strict_missing', multiplier: 1.5, isLocked: false, isOut: false, eaten: false
        }],
        tue: []
      }
    };
    const moveRes = moveMealToDayOnProfile(moveProf, 'mon', 0, 'tue', qaStrictPool);
    const movedTueMeal = (moveProf.weekPlan.tue || []).find(m => m.slotId === 'dinner');
    const shopAfterMove = buildShoppingList(moveProf, [], qaStrictPool, 'all');
    s7.assert(moveRes.ok && moveProf.weekPlan.mon[0].isOut === true, 'moveMealToDayOnProfile setzte Quell-Slot nicht auf isOut');
    s7.assert(!!movedTueMeal && movedTueMeal.recipeId === 'qa_strict_missing' && movedTueMeal.isLocked === true && moveProf.dayModes.tue === 'normal', 'moveMealToDayOnProfile übertrug Rezept nicht fixiert auf Zieltag');
    s7.assert(shopAfterMove.items.some(it => it.key === 'ing_exotische trüffel'), 'Verschobenes Gericht verschwand fälschlich von der Einkaufsliste');
  } finally {
    appState.pantry = savedAppPantry;
  }
  s7.finish('Vorrats-Würfeln (strict + Fallback) & Gericht verschieben (🔒 + Einkaufsliste) bestanden.');

  /* --- SUITE 8: Security, Reset & Edge-Cases --- */
  const s8 = createSuite('8. Security, Reset & Edge-Cases');
  const hostileBackup = {
    activeProfileId: 'sec_1',
    lastIntegrationReport: { allPassed: true, passed: '1<img src=x>', total: 1, durationMs: 1, suites: [] },
    profiles: [{
      id: 'sec_1',
      name: 'Sec-Test',
      kcalTarget: 2200,
      weekPlan: {
        mon: [{
          slotId: 'dinner', slotLabel: 'Abend', category: 'main', share: 1,
          recipeId: livePool[0].id, multiplier: '1); alert(1);//', isOut: false
        }]
      }
    }],
    pantry: []
  };
  const secSanitized = sanitizeState(hostileBackup);
  s8.assert(secSanitized.lastIntegrationReport === null, 'sanitizeState hat lastIntegrationReport nicht verworfen');
  s8.assert(secSanitized.profiles[0].weekPlan.mon[0].multiplier === 1, 'sanitizeState hat manipulierten multiplier nicht bereinigt (' + secSanitized.profiles[0].weekPlan.mon[0].multiplier + ')');

  const glutenOnlyProf = { ...JSON.parse(JSON.stringify(baseProfile)), allergies: ['Gluten'] };
  const maultaschenRec = { id: 'sec_g1', name: 'Pfanne', allergens: [], ingredients: [{ name: 'Vegane Maultaschen', amount: 250, unit: 'g' }] };
  const spaetzleRec = { id: 'sec_g2', name: 'Käsespätzle', allergens: [], ingredients: [{ name: 'Spätzle', amount: 200, unit: 'g' }] };
  const pankoRec = { id: 'sec_g3', name: 'Knusper-Tofu', allergens: [], ingredients: [{ name: 'Panko', amount: 40, unit: 'g' }] };
  s8.assert(isRecipeAllowed(maultaschenRec, glutenOnlyProf) === false, 'Gluten-Filter blockt Maultaschen nicht');
  s8.assert(isRecipeAllowed(spaetzleRec, glutenOnlyProf) === false, 'Gluten-Filter blockt Spätzle nicht');
  s8.assert(isRecipeAllowed(pankoRec, glutenOnlyProf) === false, 'Gluten-Filter blockt Panko nicht');

  const prunePool = [
    {
      id: 'qa_pr_1', name: 'Gericht A', category: 'main', diet: 'vegan',
      timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 30, carbs: 80, fat: 20,
      ingredients: [
        { name: 'Aubergine', amount: 1, unit: 'Stk', dept: 'Obst & Gemüse' },
        { name: 'Rote Linsen', amount: 100, unit: 'g', dept: 'Trockenware & Konserven' }
      ],
      steps: ['Test']
    },
    {
      id: 'qa_pr_2', name: 'Gericht B', category: 'main', diet: 'vegan',
      timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 30, carbs: 80, fat: 20,
      ingredients: [{ name: 'Kartoffeln', amount: 300, unit: 'g', dept: 'Obst & Gemüse' }],
      steps: ['Test']
    }
  ];
  const pruneProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    dayModes: { mon: 'normal', tue: 'out', wed: 'out', thu: 'out', fri: 'out', sat: 'out', sun: 'out' },
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    shopAmountOverrides: {},
    customShoppingItems: [],
    weekPlan: {
      mon: [{ slotId: 'dinner', slotLabel: 'Abend', category: 'main', share: 1, recipeId: 'qa_pr_1', multiplier: 1, isOut: false }]
    }
  };
  const prunePantry = [{ id: 'pr_p1', name: 'Rote Linsen', dept: 'Trockenware & Konserven', status: 'low', updatedAt: 1000 }];
  toggleShopItem(pruneProf, 'ing_aubergine', prunePantry, prunePool, 'all');
  toggleShopItem(pruneProf, 'ing_rote linsen', prunePantry, prunePool, 'all');
  s8.assert(!!findPantryMatch('Aubergine', prunePantry) && prunePantry.find(p => p.id === 'pr_p1').status === 'full', 'Prune-Test Setup fehlgeschlagen');
  // Gericht auf Gericht B tauschen -> Aubergine ist verwaist und muss aus Vorrat gerollt werden
  pruneProf.weekPlan.mon[0].recipeId = 'qa_pr_2';
  pruneOrphanedShoppingChecks(pruneProf, prunePantry, prunePool);
  s8.assert(!findPantryMatch('Aubergine', prunePantry), 'pruneOrphanedShoppingChecks hat neu angelegte Aubergine nicht aus Vorrat gerollt');
  s8.assert(!pruneProf.checkedShopping['ing_aubergine'], 'pruneOrphanedShoppingChecks hat verwaisten Key nicht gelöscht');
  s8.finish('XSS-Sanitizing, erweiterter Gluten-Schutz & Vorrats-Rollback bei Rezept-Tausch bestanden.');

  /* --- SUITE 9: v2.6.2 Stabilität & Datenintegrität --- */
  const s9 = createSuite('9. v2.6.2 Stabilität & Datenintegrität');
  s9.assert(
    findPantryMatch('Rote-Linsen-Pasta', [{ name: 'Rote Linsen', status: 'have' }]) === null,
    'False Positive: Rote Linsen matcht auf Rote-Linsen-Pasta'
  );
  s9.assert(
    findPantryMatch('Bio Rote Linsen', [{ name: 'Rote Linsen', status: 'have' }]) !== null,
    'Füllwort-Match "Bio Rote Linsen" ↔ "Rote Linsen" fehlgeschlagen'
  );
  s9.assert(
    isLiquidIngredient('Gemüsebrühe-Pulver') === false,
    'Gemüsebrühe-Pulver wurde fälschlicherweise als Flüssigkeit (ml) erkannt'
  );
  s9.assert(
    normalizeUnitAndAmount(1, 'TL', 'Gemüsebrühe-Pulver').unit === 'g',
    '1 TL Gemüsebrühe-Pulver wurde nicht in g umgerechnet'
  );

  const localKeyBefore = loadDedicatedApiKey();
  const protoBackup = {
    activeProfileId: 'p_proto',
    shopRange: 'constructor',
    apiKey: 'AIzaForeignKeyShouldBeIgnored12345',
    pantry: [null, 'broken', { name: '' }, { id: 'p_ok', name: 'Haferflocken', dept: 'Trockenware & Konserven', status: 'full' }],
    profiles: [{
      id: 'p_proto',
      name: 'Proto-Test',
      kcalTarget: 2200,
      favorites: ['r01', null, 42],
      customShoppingItems: [null, { id: 'c1', name: 'Hafermilch' }],
      weekPlan: {
        mon: [null, 'bad', { slotId: 'dinner', slotLabel: 'Abend', category: 'main', share: 1, recipeId: livePool[0].id, multiplier: 1 }]
      }
    }]
  };
  const protoSan = sanitizeState(protoBackup);
  s9.assert(protoSan.shopRange === 'all', 'sanitizeState überlebte shopRange: "constructor" nicht (' + protoSan.shopRange + ')');
  s9.assert(protoSan.pantry.length === 1 && protoSan.pantry[0].name === 'Haferflocken', 'sanitizeState filterte kaputte Pantry-Einträge nicht sauber');
  s9.assert(protoSan.profiles[0].weekPlan.mon.length === 1, 'sanitizeState filterte null/Primitive in weekPlan nicht');
  s9.assert(protoSan.apiKey === localKeyBefore, 'sanitizeState übernahm fremden apiKey aus Backup');

  const extPoolMock = [{ id: 'r01', name: 'Externes Overnight-Oats', kcal: 700, protein: 35, carbs: 80, fat: 20, ingredients: [], steps: [] }];
  const fbResolved = getRecipeById('fb01', extPoolMock);
  s9.assert(!!fbResolved && fbResolved.id === 'r01', 'getRecipeById("fb01", externalPool) löste nicht auf r01 auf');
  // Rezept-Notizen: sanitizeState() & setRecipeNote() / getRecipeNote()
  const hostileNotesObj = Object.create(null);
  hostileNotesObj['__proto__'] = 'evil';
  hostileNotesObj['constructor'] = 'evil2';
  hostileNotesObj['prototype'] = 'evil3';
  hostileNotesObj['r01'] = '  ' + 'A'.repeat(600) + '  ';
  hostileNotesObj['r02'] = '   ';
  const notesSan = sanitizeState({ ...protoBackup, recipeNotes: hostileNotesObj });
  s9.assert(!hasOwn(notesSan.recipeNotes, '__proto__') && !hasOwn(notesSan.recipeNotes, 'constructor') && !hasOwn(notesSan.recipeNotes, 'prototype'), 'sanitizeState ließ Prototype-Keys in recipeNotes durch');
  s9.assert(notesSan.recipeNotes.r01 && notesSan.recipeNotes.r01.length === 500, 'sanitizeState kürzte überlange Notiz nicht auf 500 Zeichen');
  s9.assert(!hasOwn(notesSan.recipeNotes, 'r02'), 'sanitizeState ließ leere Notiz stehen');

  const prevTestNote = getRecipeNote('qa_note_test_id');
  try {
    setRecipeNote('qa_note_test_id', '  Nudeln 1 Min. länger  ');
    s9.assert(getRecipeNote('qa_note_test_id') === 'Nudeln 1 Min. länger', 'setRecipeNote/getRecipeNote speicherte Notiz nicht korrekt');
    setRecipeNote('qa_note_test_id', '   ');
    s9.assert(getRecipeNote('qa_note_test_id') === '' && !hasOwn(appState.recipeNotes, 'qa_note_test_id'), 'setRecipeNote löschte leere Notiz nicht sauber');
  } finally {
    if (prevTestNote) setRecipeNote('qa_note_test_id', prevTestNote);
    else if (appState.recipeNotes) delete appState.recipeNotes['qa_note_test_id'];
  }

  // Nährwert-Overrides: sanitizeState(), setRecipeMacroOverride() & clearRecipeMacroOverride()
  const hostileOverridesObj = Object.create(null);
  hostileOverridesObj['__proto__'] = { kcal: 500, p: 20, c: 50, f: 10 };
  hostileOverridesObj['constructor'] = { kcal: 500, p: 20, c: 50, f: 10 };
  hostileOverridesObj['prototype'] = { kcal: 500, p: 20, c: 50, f: 10 };
  hostileOverridesObj['r_nan'] = { kcal: NaN, p: 20, c: 50, f: 10 };
  hostileOverridesObj['r_neg'] = { kcal: 500, p: -5, c: 50, f: 10 };
  hostileOverridesObj['r_ok'] = { kcal: 612.6, p: 34.4, c: 71.8, f: 18.2 };
  const ovSan = sanitizeState({ ...protoBackup, recipeMacroOverrides: hostileOverridesObj });
  s9.assert(
    !hasOwn(ovSan.recipeMacroOverrides, '__proto__') &&
    !hasOwn(ovSan.recipeMacroOverrides, 'constructor') &&
    !hasOwn(ovSan.recipeMacroOverrides, 'prototype'),
    'sanitizeState ließ Prototype-Keys in recipeMacroOverrides durch'
  );
  s9.assert(
    !hasOwn(ovSan.recipeMacroOverrides, 'r_nan') && !hasOwn(ovSan.recipeMacroOverrides, 'r_neg'),
    'sanitizeState filterte NaN/negative Werte in recipeMacroOverrides nicht'
  );
  s9.assert(
    ovSan.recipeMacroOverrides.r_ok &&
    ovSan.recipeMacroOverrides.r_ok.kcal === 613 &&
    ovSan.recipeMacroOverrides.r_ok.p === 34 &&
    ovSan.recipeMacroOverrides.r_ok.c === 72 &&
    ovSan.recipeMacroOverrides.r_ok.f === 18,
    'sanitizeState rundete gültigen Override nicht korrekt'
  );

  const testOvPool = [{ id: 'qa_ov_rec', name: 'QA Override Test', kcal: 700, protein: 35, carbs: 80, fat: 20, ingredients: [], steps: [] }];
  const prevOv = getRecipeMacroOverride('qa_ov_rec');
  try {
    setRecipeMacroOverride('qa_ov_rec', { kcal: 820, p: 42, c: 90, f: 25 });
    const withOv = getRecipeById('qa_ov_rec', testOvPool);
    s9.assert(
      !!withOv && withOv.kcal === 820 && withOv.protein === 42 && withOv.carbs === 90 && withOv.fat === 25 && withOv.hasMacroOverride === true,
      'setRecipeMacroOverride wirkte nicht auf getRecipeById()'
    );
    s9.assert(
      testOvPool[0].kcal === 700 && testOvPool[0].protein === 35,
      'applyRecipeMacroOverride mutierte das Original-Rezeptobjekt'
    );
    clearRecipeMacroOverride('qa_ov_rec');
    const restored = getRecipeById('qa_ov_rec', testOvPool);
    s9.assert(
      !!restored && restored.kcal === 700 && restored.protein === 35 && !restored.hasMacroOverride,
      'clearRecipeMacroOverride stellte Originalwerte nicht wieder her'
    );
  } finally {
    if (prevOv) setRecipeMacroOverride('qa_ov_rec', prevOv);
    else if (appState.recipeMacroOverrides) delete appState.recipeMacroOverrides['qa_ov_rec'];
  }

  s9.finish('Mehrwort-Matching, Pulver-Erkennung, Prototype-/Backup-Schutz, Notizen & Nährwert-Overrides bestanden.');

  /* --- SUITE 10: v2.8.0 Einkaufs-Upgrade (Kalenderdaten, Freie Tage & Mengen-Overrides) --- */
  const s10 = createSuite('10. v2.8.0 Einkaufs-Upgrade (Daten, Freie Tage & Mengen-Overrides)');
  const refWed = new Date(2026, 11, 9, 10, 0, 0); // Mi 9.12.2026
  const weekDates = DAYS.map(d => getCurrentWeekDateForDayKey(d.key, refWed));
  s10.assert(weekDates.length === 7 && weekDates[0].getDay() === 1 && weekDates[6].getDay() === 0, 'Wochendaten starten nicht am Montag oder enden nicht am Sonntag');
  let ascendingDates = true;
  for (let i = 1; i < weekDates.length; i++) {
    const diffDays = Math.round((weekDates[i].getTime() - weekDates[i - 1].getTime()) / 86400000);
    if (diffDays !== 1) ascendingDates = false;
  }
  s10.assert(ascendingDates && formatShortDeDate(weekDates[0]) === '7.12.' && formatShortDeDate(weekDates[6]) === '13.12.', 'Wochendaten nicht aufsteigend oder falsches Kurzformat');

  const customShopPool = [
    {
      id: 'qa_cd_mon', name: 'Montags-Bowl', category: 'main', diet: 'vegan',
      timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 30, carbs: 80, fat: 20,
      ingredients: [{ name: 'Montags-Zutat', amount: 100, unit: 'g', dept: 'Obst & Gemüse' }],
      steps: ['Test']
    },
    {
      id: 'qa_cd_tue', name: 'Dienstags-Curry', category: 'main', diet: 'vegan',
      timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 30, carbs: 80, fat: 20,
      ingredients: [{ name: 'Avocado', amount: 1, unit: 'Stk', dept: 'Obst & Gemüse' }],
      steps: ['Test']
    },
    {
      id: 'qa_cd_thu', name: 'Donnerstags-Wrap', category: 'main', diet: 'vegan',
      timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 30, carbs: 80, fat: 20,
      ingredients: [{ name: 'Avocado', amount: 1, unit: 'Stk', dept: 'Obst & Gemüse' }],
      steps: ['Test']
    }
  ];
  const customShopProf = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    dayModes: { mon: 'normal', tue: 'normal', wed: 'out', thu: 'normal', fri: 'out', sat: 'out', sun: 'out' },
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    shopAmountOverrides: {},
    customShoppingItems: [],
    weekPlan: {
      mon: [{ slotId: 'dinner', slotLabel: 'Abend', category: 'main', share: 1, recipeId: 'qa_cd_mon', multiplier: 1, isOut: false }],
      tue: [{ slotId: 'dinner', slotLabel: 'Abend', category: 'main', share: 1, recipeId: 'qa_cd_tue', multiplier: 1, isOut: false }],
      thu: [{ slotId: 'dinner', slotLabel: 'Abend', category: 'main', share: 1, recipeId: 'qa_cd_thu', multiplier: 1, isOut: false }]
    }
  };
  const customRes = buildShoppingList(customShopProf, [], customShopPool, 'custom', ['tue', 'thu']);
  const avoItem = customRes.items.find(it => it.key === 'ing_avocado');
  s10.assert(customRes.countedMealsCount === 2 && customRes.activeDayKeys.join(',') === 'tue,thu', 'Custom-Day-Filter zählte falsche Gerichte/Tage (' + customRes.countedMealsCount + ')');
  s10.assert(!customRes.items.some(it => it.key === 'ing_montags-zutat'), 'Montags-Zutat landete trotz [tue,thu] auf der Liste');
  s10.assert(!!avoItem && avoItem.sources.length === 2 && avoItem.sources[0].dayKey === 'tue' && avoItem.sources[1].dayKey === 'thu', 'Zutat-Quellen (sources) für [tue,thu] unvollständig');

  const hostileAmtOv = Object.create(null);
  hostileAmtOv['__proto__'] = 'evil';
  hostileAmtOv['constructor'] = 'evil2';
  hostileAmtOv['prototype'] = 'evil3';
  hostileAmtOv['ing_avocado'] = '  1 Netz  ';
  hostileAmtOv['ing_empty'] = '   ';
  const amtSan = sanitizeState({
    ...protoBackup,
    shopRange: 'custom',
    shopCustomDays: ['tue', 'invalid_day', 'thu'],
    profiles: [{ ...customShopProf, shopAmountOverrides: hostileAmtOv }]
  });
  const sanProf10 = amtSan.profiles[0];
  s10.assert(amtSan.shopRange === 'custom' && amtSan.shopCustomDays.join(',') === 'tue,thu', 'sanitizeState bereinigte shopRange/shopCustomDays nicht korrekt');
  s10.assert(
    !hasOwn(sanProf10.shopAmountOverrides, '__proto__') &&
    !hasOwn(sanProf10.shopAmountOverrides, 'constructor') &&
    !hasOwn(sanProf10.shopAmountOverrides, 'prototype') &&
    !hasOwn(sanProf10.shopAmountOverrides, 'ing_empty') &&
    sanProf10.shopAmountOverrides['ing_avocado'] === '1 Netz',
    'sanitizeState bereinigte shopAmountOverrides nicht sauber'
  );

  const ovShop = buildShoppingList(sanProf10, [], customShopPool, 'custom', ['tue', 'thu']);
  const ovAvo = ovShop.items.find(it => it.key === 'ing_avocado');
  s10.assert(!!ovAvo && ovAvo.displayAmount === '1 Netz' && ovAvo.calculatedDisplayAmount === '2 Stk' && ovAvo.hasAmountOverride === true, 'shopAmountOverrides überschrieb displayAmount nicht korrekt');
  completeShopping(sanProf10, [], customShopPool, 'all');
  s10.assert(Object.keys(sanProf10.shopAmountOverrides).length === 0, 'completeShopping leerte shopAmountOverrides nicht');
  s10.finish('Kalenderdaten (Mo–So), freie Tages-Auswahl, Quellen-Transparenz & Mengen-Overrides bestanden.');

  /* --- SUITE 11: v2.9.0 Zwei-Wochen-Planung & Montags-Rollover --- */
  const s11 = createSuite('11. v2.9.0 Zwei-Wochen-Planung & Montags-Rollover');
  const w2Pool = [
    {
      id: 'qa_w0_rec', name: 'Woche0-Gericht', category: 'main', diet: 'vegan',
      timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 35, carbs: 80, fat: 20,
      ingredients: [{ name: 'Woche0-Zutat', amount: 150, unit: 'g', dept: 'Obst & Gemüse' }],
      steps: ['Test']
    },
    {
      id: 'qa_w1_rec', name: 'Woche1-Gericht', category: 'main', diet: 'vegan',
      timeBucket: 'normal', prepMinutes: 15, kcal: 700, protein: 35, carbs: 80, fat: 20,
      ingredients: [{ name: 'Woche1-Zutat', amount: 200, unit: 'g', dept: 'Obst & Gemüse' }],
      steps: ['Test']
    }
  ];
  const w2Prof = {
    ...JSON.parse(JSON.stringify(baseProfile)),
    activeSlots: ['dinner'],
    mealsCount: 1,
    dayModes: { mon: 'normal', tue: 'out', wed: 'out', thu: 'out', fri: 'out', sat: 'out', sun: 'out' },
    weekStartIso: '2026-12-07',
    weekPlan: {
      mon: [{ slotId: 'dinner', slotLabel: 'Abendessen', category: 'main', share: 1, recipeId: 'qa_w0_rec', multiplier: 1, isOut: false }]
    },
    nextWeekPlan: null,
    nextDayModes: null,
    checkedShopping: {},
    shopSyncMeta: {},
    shopForceBuy: {},
    shopAmountOverrides: {},
    customShoppingItems: []
  };
  const w0Snapshot = JSON.stringify(w2Prof.weekPlan);
  const lazyNext = getProfileWeekPlan(w2Prof, 1, w2Pool);
  s11.assert(!!lazyNext && Array.isArray(lazyNext.mon) && lazyNext.mon.length === 1, 'getProfileWeekPlan(prof, 1) erzeugte keinen eigenen Plan für nächste Woche');
  s11.assert(JSON.stringify(w2Prof.weekPlan) === w0Snapshot, 'getProfileWeekPlan(prof, 1) veränderte prof.weekPlan (Woche 0)');

  w2Prof.nextWeekPlan = {
    mon: [{ slotId: 'dinner', slotLabel: 'Abendessen', category: 'main', share: 1, recipeId: 'qa_w1_rec', multiplier: 1, isOut: false }]
  };
  w2Prof.nextDayModes = { mon: 'normal', tue: 'out', wed: 'out', thu: 'out', fri: 'out', sat: 'out', sun: 'out' };
  const nextWeekShop = buildShoppingList(w2Prof, [], w2Pool, 'all', undefined, 1);
  s11.assert(
    nextWeekShop.items.some(it => it.key === 'ing_woche1-zutat') &&
    !nextWeekShop.items.some(it => it.key === 'ing_woche0-zutat'),
    'buildShoppingList(..., 1) rechnete nicht ausschließlich nextWeekPlan ein'
  );

  // Montags-Rollover nach exakt 7 Tagen (Mo 14.12.2026)
  const nextMondayRef = new Date(2026, 11, 14, 10, 0, 0);
  const rollRes = rolloverProfileWeekIfNeeded(w2Prof, nextMondayRef);
  s11.assert(
    rollRes.rolledOver === true &&
    w2Prof.weekPlan.mon[0].recipeId === 'qa_w1_rec' &&
    w2Prof.nextWeekPlan === null &&
    w2Prof.nextDayModes === null &&
    w2Prof.weekStartIso === '2026-12-14',
    'rolloverProfileWeekIfNeeded() übernahm nextWeekPlan beim Montags-Wechsel nicht sauber'
  );

  // Migration eines Profils ohne weekStartIso: darf nichts löschen
  const legacyNoIso = { ...JSON.parse(JSON.stringify(baseProfile)), weekStartIso: undefined, weekPlan: { mon: [{ slotId: 'dinner', recipeId: 'qa_w0_rec', multiplier: 1 }] }, nextWeekPlan: null };
  const migRoll = rolloverProfileWeekIfNeeded(legacyNoIso, nextMondayRef);
  s11.assert(
    migRoll.rolledOver === false &&
    legacyNoIso.weekStartIso === '2026-12-14' &&
    legacyNoIso.weekPlan.mon[0].recipeId === 'qa_w0_rec',
    'Migration ohne weekStartIso veränderte bestehenden weekPlan'
  );
  s11.finish('Lazy-NextWeek-Plan, Wochen-Einkauf, Montags-Rollover & v2.8-Migration bestanden.');
  } finally {
    appState.activeWeekOffset = savedWeekOffset;
  }

  const durationMs = Math.max(1, Math.round(performance.now() - t0));
  const allPassed = passedAssertions === totalAssertions;
  appState.lastIntegrationReport = { allPassed, passed: passedAssertions, total: totalAssertions, durationMs, suites };
  if (typeof renderApp === 'function') renderApp(true);
  if (typeof showToast === 'function') {
    showToast(
      allPassed
        ? ('✅ Tests: ' + passedAssertions + '/' + totalAssertions + ' bestanden (' + durationMs + ' ms)')
        : ('❌ Tests: ' + passedAssertions + '/' + totalAssertions + ' bestanden'),
      allPassed ? 'success' : 'error'
    );
  }
}