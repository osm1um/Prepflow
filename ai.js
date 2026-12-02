'use strict';

/*************************************************************************
 * GEMINI KI-MODUL (MODELL-RESOLVER, TIMEOUT/ABORT, VORRATS- & DIÄT-KONTEXT)
 *************************************************************************/
const cachedWorkingGeminiModels = { fast: null, quality: null };
const activeGeminiAbortControllers = new Set();
let geminiUserAborted = false;

function clearGeminiModelCaches() {
  cachedWorkingGeminiModels.fast = null;
  cachedWorkingGeminiModels.quality = null;
  try {
    localStorage.removeItem(GEMINI_MODELS_LIST_CACHE_KEY);
  } catch (e) {}
  try {
    sessionStorage.removeItem(GEMINI_MODEL_CACHE_KEY_PREFIX + 'fast');
    sessionStorage.removeItem(GEMINI_MODEL_CACHE_KEY_PREFIX + 'quality');
  } catch (e) {}
}

function buildGeminiDietaryConstraints(profile) {
  const p = profile || getActiveProfile();
  if (!p) return '';
  const parts = [];
  if (Array.isArray(p.allergies) && p.allergies.length) {
    parts.push('STRIKT AUSGESCHLOSSENE ALLERGENE (darf KEINE entsprechende Zutat enthalten): ' + p.allergies.join(', ') + '.');
  }
  if (Array.isArray(p.blacklistIngredients) && p.blacklistIngredients.length) {
    parts.push('NICHT VERWENDEN (Blacklist-Zutaten): ' + p.blacklistIngredients.join(', ') + '.');
  }
  const bMode = getEffectiveBudgetMode(p);
  if (bMode === 'schwaben') {
    parts.push('BUDGET-MODUS (SCHWABEN): Verwende konsequent sehr günstige, preiswerte Grundzutaten (z. B. Haferflocken, Linsen, Bohnen, Reis, Kartoffeln, Tofu, TK-Gemüse) – keine teuren Spezial- oder Ersatzprodukte.');
  } else if (bMode === 'student') {
    parts.push('BUDGET-MODUS (STUDENT): Bevorzuge günstige, alltagstaugliche und preisbewusste Supermarkt-Zutaten.');
  }
  if (Array.isArray(p.equipment) && p.equipment.length) {
    parts.push('VERFÜGBARE KÜCHENGERÄTE (verwende NUR diese Geräte oder No-Cook ohne Gerät): ' + p.equipment.join(', ') + '.');
  }
  return parts.length ? ('\nWICHTIGE EINSCHRÄNKUNGEN: ' + parts.join(' ')) : '';
}

function getAvailablePantrySummary(pantryOverride) {
  const pantry = pantryOverride !== undefined ? pantryOverride : (appState && appState.pantry ? appState.pantry : []);
  const normal = [];
  const low = [];
  const seen = new Set();

  if (Array.isArray(pantry)) {
    pantry.forEach(item => {
      if (!item || typeof item.name !== 'string') return;
      const status = item.status;
      if (status !== 'have' && status !== 'full' && status !== 'low') return;
      const cleanName = item.name.trim();
      if (!cleanName) return;
      const key = cleanName.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      if (status === 'low') low.push(cleanName);
      else normal.push(cleanName);
    });
  }

  const all = [...low, ...normal];
  return { normal, low, all, count: all.length };
}

function buildGeminiPantryContext(mode, pantryOverride) {
  const effectiveMode = ['strict', 'prefer', 'any'].includes(mode)
    ? mode
    : ((appState && ['strict', 'prefer', 'any'].includes(appState.aiPantryMode)) ? appState.aiPantryMode : 'prefer');

  if (effectiveMode === 'any') return '';

  const summary = getAvailablePantrySummary(pantryOverride);
  if (summary.count === 0) return '';

  const lines = [];
  if (summary.normal.length) {
    lines.push('Vorhandene Vorratszutaten: ' + summary.normal.join(', ') + '.');
  }
  if (summary.low.length) {
    lines.push('Knappe Vorratszutaten (gerne bevorzugt aufbrauchen): ' + summary.low.join(', ') + '.');
  }

  if (effectiveMode === 'strict') {
    return '\nVORRATS-MODUS (STRIKT – NUR VORRAT): Verwende AUSSCHLIESSLICH Zutaten aus den folgenden Vorratslisten (zusätzlich sind nur Wasser, Salz und Pfeffer erlaubt). Erfinde KEINE zusätzlichen Einkaufszutaten! Falls eine Vorratszutat gegen Allergien oder Blacklist-Zutaten verstößt, darf sie NICHT verwendet werden (Allergien/Blacklist haben immer höchste Priorität).\n' + lines.join('\n');
  }

  return '\nVORRATS-MODUS (VIEL VORRAT): Nutze möglichst viele Zutaten aus den folgenden Vorratslisten als Hauptbasis des Rezepts und ergänze nur falls wirklich nötig maximal 2–3 einfache, normale REWE-Zutaten. Allergien und Blacklist-Zutaten haben immer höchste Priorität.\n' + lines.join('\n');
}

/*************************************************************************
 * 6. GEMINI API INTEGRATION (45s GENERATE / 10s MODELS + STALE-CACHE FALLBACK)
 *************************************************************************/
function abortActiveGeminiRequest() {
  geminiUserAborted = true;
  activeGeminiAbortControllers.forEach(ctrl => {
    try {
      ctrl.abort();
    } catch (e) {}
  });
  activeGeminiAbortControllers.clear();
}

function isGeminiAbortError(err) {
  return !!(err && (err.isUserAbort || err.message === 'KI-Anfrage abgebrochen.'));
}

function createGeminiTimeoutError(customMsg) {
  const err = new Error(customMsg || 'Die KI hat nach 45 Sek. noch nicht geantwortet (evtl. gerade ausgelastet) – bitte nochmal probieren.');
  err.isTimeout = true;
  return err;
}

function getCachedGeminiModel(mode) {
  const m = mode === 'fast' ? 'fast' : 'quality';
  if (cachedWorkingGeminiModels[m]) return cachedWorkingGeminiModels[m];
  try {
    const stored = sessionStorage.getItem(GEMINI_MODEL_CACHE_KEY_PREFIX + m);
    if (stored && stored.trim()) {
      cachedWorkingGeminiModels[m] = stored.trim();
      return cachedWorkingGeminiModels[m];
    }
  } catch (e) {}
  return null;
}

function setCachedGeminiModel(mode, modelName) {
  const m = mode === 'fast' ? 'fast' : 'quality';
  cachedWorkingGeminiModels[m] = modelName || null;
  try {
    if (modelName) sessionStorage.setItem(GEMINI_MODEL_CACHE_KEY_PREFIX + m, modelName);
    else sessionStorage.removeItem(GEMINI_MODEL_CACHE_KEY_PREFIX + m);
  } catch (e) {}
}

function loadCachedGeminiModelsList(allowExpired) {
  try {
    const raw = localStorage.getItem(GEMINI_MODELS_LIST_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.models) || !parsed.models.length) return null;
    if (!allowExpired && (!parsed.ts || (Date.now() - Number(parsed.ts)) > GEMINI_MODELS_CACHE_TTL_MS)) {
      return null;
    }
    return parsed.models;
  } catch (e) {
    return null;
  }
}

function saveCachedGeminiModelsList(models) {
  try {
    localStorage.setItem(GEMINI_MODELS_LIST_CACHE_KEY, JSON.stringify({
      ts: Date.now(),
      models: models
    }));
  } catch (e) {}
}

function parseGeminiModelMeta(modelName) {
  const lower = String(modelName || '').toLowerCase();
  const verMatch = lower.match(/gemini-(\d+(?:\.\d+)?)/);
  const version = verMatch ? parseFloat(verMatch[1]) : 0;
  const isLite = lower.includes('flash-lite') || lower.includes('lite');
  const isUnstable = lower.includes('preview') || lower.includes('exp') || lower.includes('experimental');
  return { name: modelName, version, isLite, isUnstable };
}

function extractGeminiResponseText(data) {
  if (!data || typeof data !== 'object') {
    throw new Error('Ungültige Antwort von Google KI erhalten.');
  }
  if (data.promptFeedback && data.promptFeedback.blockReason) {
    throw new Error('Anfrage wurde von der KI blockiert (' + data.promptFeedback.blockReason + ').');
  }
  const cand = Array.isArray(data.candidates) ? data.candidates[0] : null;
  if (cand && cand.finishReason === 'MAX_TOKENS') {
    throw new Error('Die KI-Antwort war zu lang und wurde abgeschnitten (MAX_TOKENS). Bitte mit kürzerer Eingabe oder erneut probieren.');
  }
  const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
  const text = parts.map(p => (p && typeof p.text === 'string' ? p.text : '')).join('\n').trim();
  if (!text) {
    const reason = cand && cand.finishReason ? (' (' + cand.finishReason + ')') : '';
    throw new Error('Leere Antwort von Google KI erhalten' + reason + '.');
  }
  return text;
}

function extractAndParseGeminiJSON(rawText) {
  let cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('KI hat keinen JSON-Inhalt zurückgegeben.');
  }

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  } else {
    cleaned = cleaned.replace(/^```[a-zA-Z0-9_-]*\s*/, '').replace(/```$/, '').trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch (_) {}

  const firstObj = cleaned.indexOf('{');
  const firstArr = cleaned.indexOf('[');
  const candidates = [];

  if (firstObj !== -1) {
    const lastObj = cleaned.lastIndexOf('}');
    if (lastObj > firstObj) candidates.push(cleaned.slice(firstObj, lastObj + 1));
  }
  if (firstArr !== -1) {
    const lastArr = cleaned.lastIndexOf(']');
    if (lastArr > firstArr) candidates.push(cleaned.slice(firstArr, lastArr + 1));
  }

  for (let i = 0; i < candidates.length; i++) {
    try {
      return JSON.parse(candidates[i]);
    } catch (_) {}
  }

  throw new Error('KI-Antwort konnte nicht als JSON gelesen werden. Bitte nochmal probieren.');
}

async function fetchWithTimeout(url, options, timeoutMs, timeoutMsg) {
  const effectiveTimeout = Math.max(500, Number(timeoutMs) || GEMINI_TIMEOUT_MS);
  const controller = new AbortController();
  activeGeminiAbortControllers.add(controller);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try { controller.abort(); } catch (e) {}
  }, effectiveTimeout);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      if (geminiUserAborted) {
        const abortErr = new Error('KI-Anfrage abgebrochen.');
        abortErr.isUserAbort = true;
        throw abortErr;
      }
      throw createGeminiTimeoutError(timeoutMsg);
    }
    if (timedOut) {
      throw createGeminiTimeoutError(timeoutMsg);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    activeGeminiAbortControllers.delete(controller);
  }
}

async function resolveGeminiModels(apiKey, mode) {
  const key = sanitizeApiKey(apiKey);
  if (!key) throw new Error('Kein gültiger Gemini API-Key hinterlegt.');
  const targetMode = mode === 'fast' ? 'fast' : 'quality';

  let modelNames = loadCachedGeminiModelsList(false);
  if (!modelNames) {
    try {
      const res = await fetchWithTimeout(
        GEMINI_API_BASE + '/models',
        {
          method: 'GET',
          headers: {
            'x-goog-api-key': key
          }
        },
        GEMINI_MODELS_TIMEOUT_MS,
        'Modell-Abfrage hat nach 10 Sek. nicht geantwortet.'
      );
      if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          const authErr = new Error('Gemini API-Key ungültig oder ohne Berechtigung (HTTP ' + res.status + ').');
          authErr.isAuthError = true;
          throw authErr;
        }
        throw new Error('Modell-Abfrage fehlgeschlagen (Status ' + res.status + '): ' + errTxt.slice(0, 140));
      }

      const data = await res.json();
      const rawModels = Array.isArray(data.models) ? data.models : [];
      const excludedTerms = ['tts', 'audio', 'image', 'live', 'embedding', 'robotics', 'computer-use'];

      modelNames = rawModels
        .filter(m => {
          if (!m || typeof m.name !== 'string') return false;
          const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
          if (!methods.includes('generateContent')) return false;
          const lower = m.name.toLowerCase();
          if (!lower.includes('gemini') || !lower.includes('flash')) return false;
          if (excludedTerms.some(term => lower.includes(term))) return false;
          return true;
        })
        .map(m => (m.name.startsWith('models/') ? m.name : ('models/' + m.name)));

      if (modelNames.length) {
        saveCachedGeminiModelsList(modelNames);
      }
    } catch (err) {
      if (geminiUserAborted || isGeminiAbortError(err) || (err && err.isAuthError)) {
        throw err;
      }
      // Bei Timeout oder Netzwerkhänger auf bereits gecachte Modelle zurückfallen
      const staleList = loadCachedGeminiModelsList(true);
      const sessionCached = getCachedGeminiModel(targetMode)
        || getCachedGeminiModel(targetMode === 'fast' ? 'quality' : 'fast');
      if (staleList && staleList.length) {
        modelNames = staleList;
      } else if (sessionCached) {
        modelNames = [sessionCached];
      } else {
        throw err;
      }
    }
  }

  const parsedMeta = modelNames.map(parseGeminiModelMeta);
  parsedMeta.sort((a, b) => {
    // 1. Stabile Modelle immer vor Preview/Experimental
    if (a.isUnstable !== b.isUnstable) return a.isUnstable ? 1 : -1;
    // 2. Konkrete Versions-Modelle vor generischen *-latest-Aliasen
    const aHasVer = a.version > 0 ? 1 : 0;
    const bHasVer = b.version > 0 ? 1 : 0;
    if (aHasVer !== bHasVer) return bHasVer - aHasVer;
    // 3. Im Turbo-Modus ('fast') Flash-Lite-Modelle ganz nach vorne (meist 1–4 Sek. Antwortzeit)
    if (targetMode === 'fast') {
      if (a.isLite !== b.isLite) return a.isLite ? -1 : 1;
    } else {
      if (a.isLite !== b.isLite) return a.isLite ? 1 : -1;
    }
    // 4. Bewährte 2.x-Flash-Generation (2.5 / 2.0) vor oft überlasteten 3.x-Endpunkten bevorzugen
    const aSweet = (a.version >= 2.0 && a.version < 3.0) ? 1 : 0;
    const bSweet = (b.version >= 2.0 && b.version < 3.0) ? 1 : 0;
    if (aSweet !== bSweet) return bSweet - aSweet;
    if (b.version !== a.version) return b.version - a.version;
    return a.name.localeCompare(b.name);
  });

  const sortedNames = parsedMeta.map(m => m.name);
  const cached = getCachedGeminiModel(targetMode);
  if (cached && sortedNames.includes(cached)) {
    return [cached, ...sortedNames.filter(n => n !== cached)];
  }
  return sortedNames;
}

function adaptPayloadForModel(payload, modelName) {
  const copy = JSON.parse(JSON.stringify(payload));
  if (copy && copy.generationConfig && copy.generationConfig.thinkingConfig) {
    const lower = String(modelName || '').toLowerCase();
    if (lower.includes('gemini-3')) {
      copy.generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
    } else if (lower.includes('gemini-2.5') || lower.includes('-latest')) {
      // Thinking bei 2.5/latest explizit auf 0 setzen -> 2–5 Sek. statt 30–60 Sek. bei gleicher Rezept-Qualität
      copy.generationConfig.thinkingConfig = { thinkingBudget: 0 };
    } else if (lower.includes('gemini-2.0') || lower.includes('gemini-1.5')) {
      delete copy.generationConfig.thinkingConfig;
    }
  }
  return copy;
}

function clonePayloadWithoutThinkingConfig(payload) {
  const copy = JSON.parse(JSON.stringify(payload));
  if (copy && copy.generationConfig && copy.generationConfig.thinkingConfig) {
    delete copy.generationConfig.thinkingConfig;
  }
  return copy;
}

async function postGeminiWithAutoModel(apiKey, payload, mode) {
  geminiUserAborted = false;
  const key = sanitizeApiKey(apiKey);
  const targetMode = mode === 'fast' ? 'fast' : 'quality';

  // Separates 10-Sekunden-Timeout für GET /models (verbraucht nicht das Budget von generateContent)
  const models = await resolveGeminiModels(key, targetMode);

  if (!models.length) {
    throw new Error('Kein passendes Gemini-Flash-Modell für diesen API-Key gefunden.');
  }

  const deadline = Date.now() + GEMINI_TIMEOUT_MS;
  const retryableStatuses = [404, 429, 500, 503];
  const triedSummary = [];
  let hadOverloadError = false;
  let hadTimeoutError = false;
  let saw404 = false;
  let sawNon404 = false;
  let lastStatus = 0;
  let lastErrorSnippet = '';

  for (let i = 0; i < models.length; i++) {
    if (geminiUserAborted) {
      const abortErr = new Error('KI-Anfrage abgebrochen.');
      abortErr.isUserAbort = true;
      throw abortErr;
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 1200) {
      break;
    }

    const modelName = models[i];
    const shortModel = modelName.replace(/^models\//, '');
    const endpoint = GEMINI_API_BASE + '/' + modelName + ':generateContent';
    const adaptedPayload = adaptPayloadForModel(payload, modelName);

    // Pro-Modell-Timeout (max. 15 Sek.), damit ein einzelner hängender Endpoint nicht alle 45 Sek. blockiert
    const hasMoreModels = i < models.length - 1;
    const basePerModelMs = targetMode === 'fast' ? GEMINI_FAST_PER_MODEL_TIMEOUT_MS : GEMINI_PER_MODEL_TIMEOUT_MS;
    const perModelLimit = hasMoreModels
      ? Math.min(basePerModelMs, remainingMs)
      : remainingMs;

    const sendRequest = async (bodyObj) => {
      const left = Math.min(perModelLimit, deadline - Date.now());
      if (left <= 800) {
        throw createGeminiTimeoutError('Zeitüberschreitung bei ' + shortModel);
      }
      return await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': key
          },
          body: JSON.stringify(bodyObj)
        },
        left,
        'Zeitüberschreitung bei ' + shortModel
      );
    };

    let res;
    try {
      res = await sendRequest(adaptedPayload);
    } catch (netErr) {
      if (geminiUserAborted || (netErr && netErr.isUserAbort)) {
        const abortErr = new Error('KI-Anfrage abgebrochen.');
        abortErr.isUserAbort = true;
        throw abortErr;
      }
      if (getCachedGeminiModel(targetMode) === modelName) {
        setCachedGeminiModel(targetMode, null);
      }
      if (netErr && netErr.isTimeout) {
        hadTimeoutError = true;
        triedSummary.push(shortModel + ' (Timeout)');
        if (hasMoreModels && (deadline - Date.now()) > 2000) {
          continue;
        }
        break;
      }
      hadOverloadError = true;
      lastErrorSnippet = netErr && netErr.message ? netErr.message : 'Netzwerkfehler';
      triedSummary.push(shortModel + ' (Netzwerk)');
      if (hasMoreModels && (deadline - Date.now()) > 2000) {
        await new Promise(r => setTimeout(r, 400));
        continue;
      }
      throw new Error(lastErrorSnippet);
    }

    if (res.status === 400 || res.status === 403) {
      const errPreview = await res.clone().text().catch(() => '');
      if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(errPreview)) {
        const authErr = new Error('🔑 API-Key ungültig oder gesperrt – bitte unter Profil → Einstellungen prüfen.');
        authErr.isAuthError = true;
        throw authErr;
      }
    }

    if (res.status === 400 && adaptedPayload && adaptedPayload.generationConfig && adaptedPayload.generationConfig.thinkingConfig) {
      try {
        res = await sendRequest(clonePayloadWithoutThinkingConfig(adaptedPayload));
      } catch (netErr) {
        if (geminiUserAborted || (netErr && netErr.isUserAbort)) {
          const abortErr = new Error('KI-Anfrage abgebrochen.');
          abortErr.isUserAbort = true;
          throw abortErr;
        }
        if (getCachedGeminiModel(targetMode) === modelName) {
          setCachedGeminiModel(targetMode, null);
        }
        if (netErr && netErr.isTimeout) {
          hadTimeoutError = true;
          triedSummary.push(shortModel + ' (Timeout)');
          if (hasMoreModels && (deadline - Date.now()) > 2000) {
            continue;
          }
          break;
        }
        hadOverloadError = true;
        lastErrorSnippet = netErr && netErr.message ? netErr.message : 'Netzwerkfehler';
        triedSummary.push(shortModel + ' (Netzwerk)');
        if (hasMoreModels && (deadline - Date.now()) > 2000) {
          await new Promise(r => setTimeout(r, 400));
          continue;
        }
        throw new Error(lastErrorSnippet);
      }
    }

    if (retryableStatuses.includes(res.status)) {
      lastStatus = res.status;
      if (res.status === 404) saw404 = true;
      else sawNon404 = true;
      triedSummary.push(shortModel + ' (HTTP ' + res.status + ')');
      if (res.status === 503 || res.status === 429 || res.status === 500) {
        hadOverloadError = true;
      }
      if (getCachedGeminiModel(targetMode) === modelName) {
        setCachedGeminiModel(targetMode, null);
      }
      lastErrorSnippet = (await res.text().catch(() => '')).slice(0, 100);
      if (hasMoreModels && (deadline - Date.now()) > 2000) {
        await new Promise(r => setTimeout(r, 400));
        continue;
      }
      break;
    }

    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error('API-Status ' + res.status + ' (' + shortModel + '): ' + errTxt.slice(0, 140));
    }

    setCachedGeminiModel(targetMode, modelName);
    return await res.json();
  }

  if (saw404 && !sawNon404 && !hadTimeoutError && !hadOverloadError) {
    clearGeminiModelCaches();
  }

  const triedInfo = triedSummary.length ? (' [' + triedSummary.slice(0, 3).join(', ') + ']') : '';

  if (hadTimeoutError) {
    throw createGeminiTimeoutError(
      'Die KI hat nach 45 Sek. noch nicht geantwortet (evtl. gerade ausgelastet) – bitte nochmal probieren.' + triedInfo
    );
  }

  if (hadOverloadError) {
    throw new Error('Google KI gerade kurz überlastet (Status ' + (lastStatus || 503) + ') – bitte gleich nochmal probieren.' + triedInfo);
  }

  const top3 = models.slice(0, 3).map(m => m.replace(/^models\//, '')).join(', ');
  throw new Error('Kein verfügbares Gemini-Modell hat geantwortet (HTTP ' + (lastStatus || 404) + '). Geprüfte Modelle u. a.: ' + top3 + (lastErrorSnippet ? ' – ' + lastErrorSnippet : ''));
}

async function callGeminiRecipeAPI(userPrompt, systemInstruction, options) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Du bist gerade offline – für KI-Rezepte wird eine Internetverbindung benötigt.');
  }
  const apiKey = sanitizeApiKey(appState.apiKey || loadDedicatedApiKey());
  if (!apiKey) {
    throw new Error('Kein Gemini API-Key hinterlegt. Trage ihn unter Profil → Einstellungen → Erweiterte Einstellungen ein.');
  }

  const opts = options || {};
  const pantryContext = opts.usePantryMode ? buildGeminiPantryContext(opts.pantryMode) : '';
  const constraints = buildGeminiDietaryConstraints(getActiveProfile());
  const unitHint = '\nVerwende ausschließlich Standard-Einheiten (g, ml, Stk, EL, TL) für alle Zutaten.';
  const speedHint = opts.disableSpeedHint
    ? ''
    : '\nHalte Zutaten (max. 9 normale Supermarkt-Zutaten) und Schritte (3–5 kurze, klare Sätze) praxisnah und kompakt.';
  const fullPrompt = String(userPrompt || '');
  const fullSys = String(systemInstruction || '') + pantryContext + constraints + unitHint + speedHint;
  const targetMode = (appState && appState.aiSpeedMode === 'quality') ? 'quality' : 'fast';

  const payload = {
    systemInstruction: { parts: [{ text: fullSys }] },
    contents: [{ parts: [{ text: fullPrompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.7,
      maxOutputTokens: 3072,
      thinkingConfig: { thinkingBudget: 0 },
      responseSchema: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          category: { type: 'STRING', enum: ['breakfast', 'main', 'snack'] },
          timeBucket: { type: 'STRING', enum: ['quick', 'normal', 'long'] },
          prepMinutes: { type: 'INTEGER' },
          cuisine: { type: 'ARRAY', items: { type: 'STRING', enum: CUISINES } },
          equipment: { type: 'ARRAY', items: { type: 'STRING', enum: EQUIPMENT_LIST } },
          budget: { type: 'STRING', enum: ['sparsam', 'normal', 'egal'] },
          allergens: { type: 'ARRAY', items: { type: 'STRING', enum: ALLERGENS } },
          kcal: { type: 'INTEGER' },
          protein: { type: 'INTEGER' },
          carbs: { type: 'INTEGER' },
          fat: { type: 'INTEGER' },
          ingredients: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                name: { type: 'STRING' },
                amount: { type: 'NUMBER' },
                unit: { type: 'STRING' },
                dept: { type: 'STRING', enum: DEPARTMENTS }
              },
              required: ['name', 'amount', 'unit', 'dept']
            }
          },
          steps: { type: 'ARRAY', items: { type: 'STRING' } }
        },
        required: ['name', 'category', 'timeBucket', 'prepMinutes', 'kcal', 'protein', 'carbs', 'fat', 'ingredients', 'steps']
      }
    }
  };

  const data = await postGeminiWithAutoModel(apiKey, payload, targetMode);
  const text = extractGeminiResponseText(data);
  let parsed = extractAndParseGeminiJSON(text);
  if (Array.isArray(parsed)) parsed = parsed[0];

  if (!parsed || typeof parsed !== 'object' || !String(parsed.name || '').trim() || !Array.isArray(parsed.ingredients) || !parsed.ingredients.length) {
    throw new Error('KI-Rezept war unvollständig (Name oder Zutaten fehlen). Bitte nochmal probieren.');
  }

  return normalizeImportedRecipe({ ...parsed, id: 'ai_' + Date.now(), isAI: true, isCustom: true }, 0);
}

async function callGeminiReceiptScannerAPI(base64Data, mimeType) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Du bist gerade offline – für den Kassenbon-Scanner wird eine Internetverbindung benötigt.');
  }
  const apiKey = sanitizeApiKey(appState.apiKey || loadDedicatedApiKey());
  if (!apiKey) {
    throw new Error('Kein Gemini API-Key hinterlegt.');
  }

  const sysPrompt = 'Du analysierst Fotos von deutschen Supermarkt-Kassenbons (z. B. REWE, Lidl, Edeka) oder Einkaufszetteln. Extrahiere NUR echte Lebensmittel mit sauberen deutschen Produktnamen (z. B. "Haferflocken", "Räuchertofu", "Brokkoli"). Ignoriere Pfand, Preise, Rabatte, MwSt, Tüten und Non-Food. Ordne jedes Lebensmittel einer dieser Abteilungen zu: ' + DEPARTMENTS.join(', ') + '.';
  const payload = {
    systemInstruction: { parts: [{ text: sysPrompt }] },
    contents: [{
      role: 'user',
      parts: [
        { text: 'Erkenne alle gekauften Lebensmittel auf diesem Kassenbon oder Einkaufszettel und gib sie als JSON zurück.' },
        { inlineData: { mimeType: mimeType || 'image/jpeg', data: base64Data } }
      ]
    }],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
      maxOutputTokens: 3072,
      thinkingConfig: { thinkingBudget: 0 },
      responseSchema: {
        type: 'OBJECT',
        properties: {
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                name: { type: 'STRING' },
                dept: { type: 'STRING', enum: DEPARTMENTS }
              },
              required: ['name', 'dept']
            }
          }
        },
        required: ['items']
      }
    }
  };

  const data = await postGeminiWithAutoModel(apiKey, payload, 'fast');
  const text = extractGeminiResponseText(data);
  const parsed = extractAndParseGeminiJSON(text);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.items)) return parsed.items;
  return [];
}
