'use strict';

/*************************************************************************
 * 1. CONSTANTS, MEAL SLOTS, QUOTES, ALLERGEN MAP & 5 FALLBACK RECIPES
 *************************************************************************/
const APP_VERSION = 'PrepFlow v2.7.3';
const STORAGE_KEY = 'prepflow_state_v4';
const API_KEY_STORAGE_KEY = 'prepflow_api_key';
const CUSTOM_RECIPES_STORAGE_KEY = 'prepflow_custom_recipes';
const EXTERNAL_RECIPES_CACHE_KEY = 'prepflow_external_recipes_v1';
const MENSA_DEDUCTION_KCAL = 650;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_MODEL_CACHE_KEY_PREFIX = 'prepflow_gemini_working_model_v2_';
const GEMINI_MODELS_LIST_CACHE_KEY = 'prepflow_gemini_models_list_v1';
const GEMINI_MODELS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const GEMINI_TIMEOUT_MS = 45000;
const GEMINI_PER_MODEL_TIMEOUT_MS = 15000;
const GEMINI_FAST_PER_MODEL_TIMEOUT_MS = 10000;
const GEMINI_MODELS_TIMEOUT_MS = 10000;

const FALLBACK_TO_EXTERNAL_ID_MAP = {
  fb01: 'r01',
  fb02: 'r21',
  fb03: 'r15',
  fb04: 'r24',
  fb05: 'r39'
};

const LOADING_QUOTES = [
  'Es gibt kein Fleisch von glücklichen Tieren – nur von toten.',
  'Kein Tier gibt sein Leben freiwillig her – egal welches Siegel auf der Packung klebt.',
  'Tiere sind mit uns auf der Welt, nicht für uns.',
  'Warum lieben wir Hunde, essen Schweine und tragen Kühe? – Melanie Joy',
  'Wenn Schlachthäuser Glaswände hätten, wäre jeder Vegetarier. – Paul McCartney',
  'Ein paar Minuten Geschmack gegen ein ganzes Leben.',
  'Artgerecht ist nur die Freiheit.',
  'Pflanzenprotein kommt direkt aus der Quelle – ohne Umweg über ein Tier.',
  'Für 1 kg Rindfleisch werden rund 15.000 Liter Wasser verbraucht – für 1 kg Linsen nur ein Bruchteil.',
  'Tiere empfinden Schmerz und Angst genau wie wir. Der Unterschied liegt nur in unserer Gewohnheit.',
  'Gutes Essen muss niemandem wehtun.',
  'Nichts wird die Chance auf ein Überleben auf der Erde so steigern wie der Schritt zur pflanzlichen Ernährung. – Albert Einstein',
  'Jede pflanzliche Mahlzeit ist eine stille Entscheidung für weniger Leid und mehr Zukunft.',
  'Du musst nicht perfekt sein, um etwas zu verändern – aber jede Mahlzeit zählt.',
  'Hülsenfrüchte binden Stickstoff im Boden statt ihn zu überdüngen – gut für dich und für das Klima.',
  'Gewohnheit ist kein Argument – Geschmack lässt sich wunderbar neu entdecken.'
];

const BASIC_SPICE_IGNORE = [
  'wasser',
  'salz',
  'meersalz',
  'pfeffer',
  'schwarzer pfeffer',
  'salz & pfeffer',
  'salz und pfeffer'
];

const ALLERGEN_INGREDIENT_KEYWORDS = {
  'gluten': [
    'weizen', 'dinkel', 'roggen', 'gerste', 'hafer', 'vollkornpasta', 'pasta', 'nudel',
    'ramen', 'udon', 'orzo', 'kritharaki', 'couscous', 'bulgur', 'grieß', 'griess',
    'brot', 'toast', 'wrap', 'knäckebrot', 'knaeckebrot', 'gnocchi', 'seitan',
    'sojasauce', 'teriyaki', 'müsli', 'muesli', 'granola', 'mehl',
    'spaghetti', 'penne', 'rigatoni', 'fusilli', 'spätzle', 'spaetzle', 'schupfnudeln',
    'maultaschen', 'tortellini', 'gyoza', 'panko', 'semmelbrösel', 'semmelbroesel',
    'baguette', 'brötchen', 'broetchen', 'brezel', 'fladenbrot', 'pizzateig',
    'röstzwiebeln', 'roestzwiebeln', 'gochujang', 'butterkekse',
    'semmelknödel', 'semmelknoedel', 'paniermehl', 'blätterteig', 'blaetterteig',
    'ciabatta', 'lasagne', 'tagliatelle', 'keks'
  ],
  'soja': [
    'soja', 'tofu', 'tempeh', 'edamame', 'miso', 'tamari', 'teriyaki'
  ],
  'nüsse': [
    'mandel', 'walnuss', 'walnüsse', 'cashew', 'haselnuss', 'pistazie', 'pekan',
    'macadamia', 'paranuss', 'nuss', 'nüsse', 'nuesse', 'pesto'
  ],
  'erdnüsse': [
    'erdnuss', 'erdnüsse', 'erdnuesse', 'peanut'
  ],
  'sesam': [
    'sesam', 'tahin', 'tahini', 'hummus'
  ]
};

const GLUTEN_FREE_INGREDIENT_EXCEPTIONS = [
  'glutenfrei',
  'reisnudel',
  'glasnudel',
  'linsen-pasta',
  'linsenpasta',
  'kichererbsen-pasta',
  'kichererbsenpasta',
  'erbsen-pasta',
  'erbsenpasta',
  'kichererbsenmehl',
  'reismehl',
  'maismehl',
  'buchweizenmehl',
  'mandelmehl',
  'kokosmehl',
  'sojamehl',
  'lupinenmehl',
  'kartoffelmehl'
];

const NUT_FALSE_POSITIVE_TERMS = [
  'kokosnuss',
  'muskatnuss',
  'butternuss',
  'erdnüsse',
  'erdnuesse',
  'erdnuss'
];

const DAYS = [
  { key: 'mon', short: 'Mo', label: 'Montag' },
  { key: 'tue', short: 'Di', label: 'Dienstag' },
  { key: 'wed', short: 'Mi', label: 'Mittwoch' },
  { key: 'thu', short: 'Do', label: 'Donnerstag' },
  { key: 'fri', short: 'Fr', label: 'Freitag' },
  { key: 'sat', short: 'Sa', label: 'Samstag' },
  { key: 'sun', short: 'So', label: 'Sonntag' }
];

const SHOP_RANGES = {
  all:       { id: 'all',       label: 'Ganze Woche', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] },
  'mon-wed': { id: 'mon-wed',   label: 'Mo–Mi',       days: ['mon', 'tue', 'wed'] },
  'thu-sun': { id: 'thu-sun',   label: 'Do–So',       days: ['thu', 'fri', 'sat', 'sun'] }
};

const MEAL_SLOT_DEFS = [
  { id: 'breakfast', label: 'Frühstück',   icon: '🌅', category: 'breakfast', isMain: true,  weight: 0.25 },
  { id: 'snack1',    label: 'Snack 1',     icon: '🥜', category: 'snack',     isMain: false, weight: 0.14 },
  { id: 'lunch',     label: 'Mittagessen', icon: '🍲', category: 'main',      isMain: true,  weight: 0.32 },
  { id: 'snack2',    label: 'Snack 2',     icon: '🥤', category: 'snack',     isMain: false, weight: 0.14 },
  { id: 'dinner',    label: 'Abendessen',  icon: '🌙', category: 'main',      isMain: true,  weight: 0.30 }
];

const TIME_MODES = {
  quick:  { label: '<10 Min',   short: '<10m', icon: '⚡', desc: 'No-Cook, Shakes, Wraps',  color: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
  normal: { label: '15–25 Min', short: '20m',  icon: '🍳', desc: 'Schnelle Pfannen & Bowls', color: 'bg-brand-100 text-brand-800 dark:bg-brand-900/40 dark:text-brand-300 border-brand-200 dark:border-brand-800' },
  long:   { label: '30+ Min',   short: '30m+', icon: '👨‍🍳', desc: 'Aufwendig & Meal-Prep',   color: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800' },
  out:    { label: 'Auswärts',  short: 'Frei', icon: '🍽️', desc: 'Kein Einkauf nötig',      color: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700' }
};

const SUPERMARKETS = ['REWE', 'Edeka', 'Lidl', 'Aldi', 'Kaufland'];

const DIETS = [
  { id: 'omnivor', label: 'Omnivor' },
  { id: 'vegetarisch', label: 'Vegetarisch' },
  { id: 'pescatarisch', label: 'Pescetarisch' },
  { id: 'vegan', label: 'Vegan' }
];

const GOALS = [
  { id: 'muskelaufbau', label: 'Muskelaufbau', icon: '💪' },
  { id: 'abnehmen', label: 'Abnehmen', icon: '🔥' },
  { id: 'halten', label: 'Gewicht halten', icon: '⚖️' },
  { id: 'performance', label: 'Performance & Gesundheit', icon: '⚡' }
];

const ALLERGENS = ['Gluten', 'Soja', 'Nüsse', 'Erdnüsse', 'Sesam'];
const CUISINES = ['Asiatisch', 'Mediterran', 'Mexikanisch', 'Bowls', 'Pasta', 'Currys', 'Hausmannskost', 'Süß', 'Herzhaft'];
const EQUIPMENT_LIST = ['Herd', 'Ofen', 'Airfryer', 'Mixer', 'Mikrowelle'];
const DEPARTMENTS = [
  'Obst & Gemüse',
  'Kühlregal',
  'Trockenware & Konserven',
  'Tiefkühl',
  'Nüsse, Samen & Snacks',
  'Gewürze & Sonstiges'
];

const PROFILE_PRESETS = [
  {
    id: 'preset_everyday',
    label: 'Alltag & Fit',
    icon: '🥗',
    desc: '2200 kcal • 3 Mahlzeiten • Schnell & unkompliziert',
    kcalTarget: 2200,
    proteinGrams: 115,
    activeSlots: ['breakfast', 'lunch', 'dinner'],
    mensaDeductionEnabled: true,
    goal: 'halten',
    diet: 'omnivor',
    budgetMode: 'normal',
    cuisines: ['Mediterran', 'Bowls', 'Pasta', 'Hausmannskost', 'Herzhaft']
  },
  {
    id: 'preset_sport',
    label: 'Sport & Aufbau',
    icon: '💪',
    desc: '3200 kcal • 4 Mahlzeiten • High-Protein',
    kcalTarget: 3200,
    proteinGrams: 165,
    activeSlots: ['breakfast', 'lunch', 'snack2', 'dinner'],
    mensaDeductionEnabled: true,
    goal: 'muskelaufbau',
    diet: 'vegan',
    budgetMode: 'normal',
    cuisines: ['Asiatisch', 'Currys', 'Bowls', 'Pasta', 'Mexikanisch', 'Süß']
  },
  {
    id: 'preset_student',
    label: 'Uni & Mensa',
    icon: '🎓',
    desc: '2400 kcal • Frühstück + Abend + Snack • Studenten-Budget',
    kcalTarget: 2400,
    proteinGrams: 120,
    activeSlots: ['breakfast', 'snack2', 'dinner'],
    mensaDeductionEnabled: true,
    goal: 'halten',
    diet: 'omnivor',
    budgetMode: 'student',
    cuisines: ['Pasta', 'Bowls', 'Asiatisch', 'Süß', 'Herzhaft']
  }
];

const PACK_HINTS = {
  'Tofu': { size: 200, unit: 'g', label: 'Block (200g)' },
  'Räuchertofu': { size: 200, unit: 'g', label: 'Packung (200g)' },
  'Tempeh': { size: 200, unit: 'g', label: 'Packung (200g)' },
  'Sojamilch': { size: 1000, unit: 'ml', label: 'Packung (1 L)' },
  'Mandeldrink': { size: 1000, unit: 'ml', label: 'Packung (1 L)' },
  'Hafer-Cuisine': { size: 200, unit: 'ml', label: 'Packung (200ml)' },
  'Kokosmilch': { size: 400, unit: 'ml', label: 'Dose (400ml)' },
  'Kichererbsen (Dose)': { size: 240, unit: 'g', label: 'Dose (Abtropfg.)' },
  'Schwarze Bohnen (Dose)': { size: 240, unit: 'g', label: 'Dose' },
  'Kidneybohnen (Dose)': { size: 240, unit: 'g', label: 'Dose' },
  'Weiße Bohnen (Dose)': { size: 240, unit: 'g', label: 'Dose' },
  'Mais (Dose)': { size: 285, unit: 'g', label: 'Dose' },
  'Gehackte Tomaten': { size: 400, unit: 'g', label: 'Dose (400g)' },
  'Sojajoghurt': { size: 400, unit: 'g', label: 'Becher (400g)' },
  'Soja-Skyr': { size: 400, unit: 'g', label: 'Becher (400g)' },
  'Hummus': { size: 200, unit: 'g', label: 'Becher (200g)' },
  'Vollkorn-Wraps': { size: 6, unit: 'Stk', label: 'Packung (6 Stk)' },
  'Vollkornpasta': { size: 500, unit: 'g', label: 'Packung (500g)' },
  'Haferflocken': { size: 500, unit: 'g', label: 'Packung (500g)' },
  'Babyspinat': { size: 125, unit: 'g', label: 'Beutel (125g)' },
  'Rucola': { size: 100, unit: 'g', label: 'Schale (100g)' },
  'Edamame (TK)': { size: 300, unit: 'g', label: 'Beutel (300g)' },
  'TK-Beerenmix': { size: 300, unit: 'g', label: 'Beutel (300g)' },
  'Gnocchi': { size: 500, unit: 'g', label: 'Packung (500g)' },
  'Veganer Feta': { size: 150, unit: 'g', label: 'Packung (150g)' },
  'Veganer Reibekäse': { size: 150, unit: 'g', label: 'Beutel (150g)' },
  'Sojaschnetzel (trocken)': { size: 200, unit: 'g', label: 'Beutel (200g)' },
  'Express-Basmatireis (Mikrowelle)': { size: 250, unit: 'g', label: 'Beutel (250g)' }
};

const FALLBACK_RECIPES = [
  {
    id: 'fb01', name: 'Schoko-Erdnuss-Overnight-Oats', category: 'breakfast', diet: 'vegan',
    timeBucket: 'quick', prepMinutes: 5, cuisine: ['Süß', 'Bowls'], equipment: [], budget: 'sparsam',
    allergens: ['Gluten', 'Erdnüsse', 'Soja'], kcal: 720, protein: 39, carbs: 78, fat: 26,
    ingredients: [
      { name: 'Haferflocken', amount: 85, unit: 'g', dept: 'Trockenware & Konserven' },
      { name: 'Sojamilch', amount: 250, unit: 'ml', dept: 'Kühlregal' },
      { name: 'Veganes Proteinpulver Schoko', amount: 30, unit: 'g', dept: 'Nüsse, Samen & Snacks' },
      { name: 'Erdnussmus', amount: 30, unit: 'g', dept: 'Nüsse, Samen & Snacks' },
      { name: 'Banane', amount: 1, unit: 'Stk', dept: 'Obst & Gemüse' }
    ],
    steps: [
      'Haferflocken, Proteinpulver und Sojamilch in einem Glas glatt rühren.',
      'Mindestens 2 Stunden oder über Nacht im Kühlschrank quellen lassen.',
      'Morgens mit Bananenscheiben und Erdnussmus toppen.'
    ]
  },
  {
    id: 'fb02', name: '5-Minuten Räuchertofu-Hummus-Power-Wrap', category: 'main', diet: 'vegan',
    timeBucket: 'quick', prepMinutes: 6, cuisine: ['Bowls', 'Herzhaft'], equipment: [], budget: 'sparsam',
    allergens: ['Gluten', 'Soja', 'Sesam'], kcal: 780, protein: 44, carbs: 74, fat: 31,
    ingredients: [
      { name: 'Vollkorn-Wraps', amount: 2, unit: 'Stk', dept: 'Trockenware & Konserven' },
      { name: 'Räuchertofu', amount: 180, unit: 'g', dept: 'Kühlregal' },
      { name: 'Hummus', amount: 100, unit: 'g', dept: 'Kühlregal' },
      { name: 'Paprika', amount: 1, unit: 'Stk', dept: 'Obst & Gemüse' },
      { name: 'Rucola', amount: 40, unit: 'g', dept: 'Obst & Gemüse' }
    ],
    steps: [
      'Wraps großzügig mit Hummus bestreichen.',
      'Räuchertofu und Paprika in Streifen schneiden und mit Rucola auf die Wraps geben.',
      'Nach Wunsch mit etwas Senf oder Sriracha würzen und fest einrollen.'
    ]
  },
  {
    id: 'fb03', name: 'Cremiges Erdnuss-Tofu-Curry mit Basmatireis', category: 'main', diet: 'vegan',
    timeBucket: 'normal', prepMinutes: 20, cuisine: ['Asiatisch', 'Currys'], equipment: ['Herd'], budget: 'sparsam',
    allergens: ['Soja', 'Erdnüsse', 'Gluten'], kcal: 890, protein: 44, carbs: 92, fat: 37,
    ingredients: [
      { name: 'Tofu', amount: 200, unit: 'g', dept: 'Kühlregal' },
      { name: 'Basmatireis', amount: 110, unit: 'g', dept: 'Trockenware & Konserven' },
      { name: 'Kokosmilch', amount: 200, unit: 'ml', dept: 'Trockenware & Konserven' },
      { name: 'Erdnussmus', amount: 35, unit: 'g', dept: 'Nüsse, Samen & Snacks' },
      { name: 'Brokkoli', amount: 180, unit: 'g', dept: 'Obst & Gemüse' },
      { name: 'Rote Currypaste', amount: 15, unit: 'g', dept: 'Gewürze & Sonstiges' },
      { name: 'Sojasauce', amount: 20, unit: 'ml', dept: 'Gewürze & Sonstiges' }
    ],
    steps: [
      'Basmatireis nach Packungsanleitung in Salzwasser garen.',
      'Tofu würfeln und in einer heißen Pfanne kross anbraten.',
      'Currypaste kurz mitrösten, Kokosmilch, Erdnussmus, Sojasauce und Brokkoli zugeben und 8–10 Min. einköcheln.'
    ]
  },
  {
    id: 'fb04', name: 'Deftiges Chili sin Carne mit Sojagranulat & Reis', category: 'main', diet: 'vegan',
    timeBucket: 'long', prepMinutes: 35, cuisine: ['Mexikanisch', 'Hausmannskost'], equipment: ['Herd'], budget: 'sparsam',
    allergens: ['Soja'], kcal: 860, protein: 54, carbs: 116, fat: 16,
    ingredients: [
      { name: 'Sojagranulat (trocken)', amount: 75, unit: 'g', dept: 'Trockenware & Konserven' },
      { name: 'Kidneybohnen (Dose)', amount: 160, unit: 'g', dept: 'Trockenware & Konserven' },
      { name: 'Mais (Dose)', amount: 80, unit: 'g', dept: 'Trockenware & Konserven' },
      { name: 'Gehackte Tomaten', amount: 400, unit: 'g', dept: 'Trockenware & Konserven' },
      { name: 'Basmatireis', amount: 100, unit: 'g', dept: 'Trockenware & Konserven' },
      { name: 'Zwiebel', amount: 1, unit: 'Stk', dept: 'Obst & Gemüse' },
      { name: 'Paprika', amount: 1, unit: 'Stk', dept: 'Obst & Gemüse' },
      { name: 'Gemüsebrühe', amount: 200, unit: 'ml', dept: 'Gewürze & Sonstiges' }
    ],
    steps: [
      'Sojagranulat 5 Min. in heißer Gemüsebrühe einweichen.',
      'Zwiebel, Paprika und Granulat kräftig anbraten.',
      'Tomaten, Bohnen, Mais und Gewürze zugeben, 20 Min. schmoren und mit Reis servieren.'
    ]
  },
  {
    id: 'fb05', name: 'High-Calorie Erdnuss-Banane-Mass-Shake', category: 'snack', diet: 'vegan',
    timeBucket: 'quick', prepMinutes: 3, cuisine: ['Süß'], equipment: ['Mixer'], budget: 'sparsam',
    allergens: ['Gluten', 'Erdnüsse', 'Soja'], kcal: 620, protein: 36, carbs: 62, fat: 24,
    ingredients: [
      { name: 'Sojamilch', amount: 300, unit: 'ml', dept: 'Kühlregal' },
      { name: 'Haferflocken', amount: 40, unit: 'g', dept: 'Trockenware & Konserven' },
      { name: 'Veganes Proteinpulver Schoko', amount: 30, unit: 'g', dept: 'Nüsse, Samen & Snacks' },
      { name: 'Erdnussmus', amount: 30, unit: 'g', dept: 'Nüsse, Samen & Snacks' },
      { name: 'Banane', amount: 1, unit: 'Stk', dept: 'Obst & Gemüse' }
    ],
    steps: [
      'Alle Zutaten im Mixer 40 Sekunden fein pürieren und direkt genießen.'
    ]
  }
];

const DEFAULT_PANTRY = [
  { id: 'p01', name: 'Olivenöl', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p02', name: 'Sojasauce', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p03', name: 'Sesamöl', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p04', name: 'Gemüsebrühe', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p05', name: 'Hefeflocken', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p06', name: 'Rote Currypaste', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p07', name: 'Zimt', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p08', name: 'Backpulver', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p09', name: 'Chiliflocken', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p10', name: 'Senf', dept: 'Gewürze & Sonstiges', status: 'have' },
  { id: 'p11', name: 'Haferflocken', dept: 'Trockenware & Konserven', status: 'have' },
  { id: 'p12', name: 'Basmatireis', dept: 'Trockenware & Konserven', status: 'have' },
  { id: 'p13', name: 'Jasminreis', dept: 'Trockenware & Konserven', status: 'have' },
  { id: 'p14', name: 'Vollkornpasta', dept: 'Trockenware & Konserven', status: 'have' },
  { id: 'p15', name: 'Rote Linsen', dept: 'Trockenware & Konserven', status: 'have' },
  { id: 'p16', name: 'Erdnussmus', dept: 'Nüsse, Samen & Snacks', status: 'have' },
  { id: 'p17', name: 'Veganes Proteinpulver Schoko', dept: 'Nüsse, Samen & Snacks', status: 'have' },
  { id: 'p18', name: 'Veganes Proteinpulver Vanille', dept: 'Nüsse, Samen & Snacks', status: 'have' },
  { id: 'p19', name: 'Leinsamen (geschrotet)', dept: 'Nüsse, Samen & Snacks', status: 'have' },
  { id: 'p20', name: 'Chiasamen', dept: 'Nüsse, Samen & Snacks', status: 'have' }
];

const SUPPLEMENTS_CONFIG = [
  { id: 'b12', label: 'Heute Vitamin B12 genommen?', icon: '💊' },
  { id: 'omega3', label: 'Omega-3 / Leinsamen dabei?', icon: '🧠' },
  { id: 'vitd', label: 'Vitamin D3 (oder Sonne)?', icon: '☀️' }
];

const BOOSTER_FUN_FACTS = [
  { title: 'Wasser- & CO₂-Held im Alltag', text: 'Mit einer pflanzlichen Woche sparst du im Schnitt über 15.000 Liter Wasser und rund 20–30 kg CO₂ – ganz ohne Verzicht auf Genuss.' },
  { title: 'Wusstest du schon? Sportler-Power', text: 'Weltklasse-Athleten wie Lewis Hamilton, Novak Djokovic oder Patrik Baboumian setzen für Regeneration und Ausdauer auf pflanzliche Ernährung.' },
  { title: 'Überraschend vegan im Supermarkt', text: 'Viele Klassiker bei REWE & Co. sind von Haus aus vegan: Oreo-Kekse, Manner-Schnitten, Ritter Sport Marzipan und die meisten Blätterteige!' },
  { title: 'Dein Darm liebt Pflanzen', text: '30 verschiedene Pflanzenarten pro Woche (inkl. Gewürze, Nüsse & Kräuter) pushen dein Mikrobiom nachweislich für bessere Energie & Immunabwehr.' },
  { title: 'Protein-Mythos geknackt', text: '100 g rote Linsen, Sojaschnetzel oder Tempeh liefern locker 20–50 g Protein – kombiniert mit Getreide entsteht ein vollständiges Aminosäureprofil.' },
  { title: 'Flächenwunder Pflanzenkost', text: 'Rund 75 % der weltweiten Agrarflächen werden für Tierfutter und Weiden genutzt – pflanzliche Kalorien brauchen nur einen Bruchteil davon.' },
  { title: 'Schnelle Regeneration', text: 'Antioxidantien aus Beeren, grünem Blattgemüse und Gewürzen wie Kurkuma helfen deinem Körper, nach dem Training schneller zu regenerieren.' },
  { title: 'Geldbeutel-Bonus', text: 'Haferflocken, Linsen, Bohnen, Reis und TK-Gemüse gehören zu den günstigsten und gleichzeitig nährstoffreichsten Lebensmitteln im Supermarkt.' }
];

const BOOSTER_NUTRITION_TIPS = [
  { title: 'Eisen + Vitamin C Turbo', text: 'Kombiniere Haferflocken, Linsen oder Spinat mit etwas Vitamin C (z. B. Paprika, Beeren oder ein Spritzer Zitrone) – das vervielfacht die Eisenaufnahme.' },
  { title: 'Meal-Prep-Hack für Eilige', text: 'Nutze im Planer den "🍱 2× Prep"-Button bei Currys, Chili oder Bolognese: Am zweiten Tag schmecken sie noch intensiver und sparen dir 25 Min. Kochzeit.' },
  { title: 'Protein-Timing ohne Stress', text: 'Verteile dein Protein grob auf 3–4 Mahlzeiten à 30–45 g. Ein schneller Hafer-Erdnuss-Shake schließt abends jede Kalorien- oder Proteinlücke.' },
  { title: 'Kaffee & Tee Abstand halten', text: 'Trinke Kaffee oder schwarzen Tee idealerweise 30–60 Minuten vor oder nach eisenreichen Mahlzeiten, damit Tannine die Aufnahme nicht bremsen.' },
  { title: 'Knusper-Geheimnis für Tofu', text: 'Tofu kurz in etwas Speisestärke und Sojasauce wenden und ab in den Airfryer oder die heiße Pfanne – wird außen ultra-kross und innen saftig!' },
  { title: 'Hefeflocken für Umami-Kick', text: 'Ein bis zwei Esslöffel Hefeflocken über Pasta, Bowls oder Rührtofu bringen einen würzig-käsigen Geschmack und extra B-Vitamine.' },
  { title: 'Leinsamen immer geschrotet', text: 'Ganze Leinsamen wandern oft unverdaut durch den Körper – geschrotet liefern sie dir wertvolle pflanzliche Omega-3-Fettsäuren.' },
  { title: 'Säure rundet alles ab', text: 'Wenn ein Curry oder Eintopf irgendwie flach schmeckt, fehlt oft kein Salz – ein Spritzer Zitrone, Limette oder Apfelessig hebt alle Aromen sofort an.' }
];

const DURABLE_PANTRY_DEPARTMENTS = [
  'Trockenware & Konserven',
  'Nüsse, Samen & Snacks',
  'Gewürze & Sonstiges',
  'Tiefkühl'
];

const PANTRY_FILLER_WORDS = [
  'bio', 'frisch', 'frische', 'frischer', 'frisches',
  'rewe', 'ja', 'vegan', 'vegane', 'veganer', 'veganes'
];

const HOUSEHOLD_SPOON_KEYWORDS = [
  'öl', 'oel', 'sojasauce', 'tamari', 'teriyaki', 'ahornsirup', 'sirup', 'essig',
  'erdnussmus', 'mandelmus', 'cashewmus', 'haselnussmus', 'sesammus', 'tahin', 'tahini',
  'currypaste', 'misopaste', 'tomatenmark', 'senf', 'sriracha', 'pesto',
  'zimt', 'kurkuma', 'paprikapulver', 'chili', 'chiliflocken', 'backpulver',
  'hefeflocken', 'speisestärke', 'speisestaerke', 'kakao', 'kakaopulver',
  'chiasamen', 'leinsamen', 'sesam', 'hanfsamen', 'kürbiskerne', 'sonnenblumenkerne',
  'kala namak', 'gewürz', 'gewuerz'
];

const HOUSEHOLD_LIGHT_DRY_KEYWORDS = [
  'hefeflocken', 'zimt', 'kurkuma', 'paprikapulver', 'chiliflocken', 'backpulver',
  'speisestärke', 'speisestaerke', 'kakao', 'kala namak', 'gewürz', 'gewuerz'
];

const FRESH_PANTRY_AGE_WARN_MS = 6 * 86400000;

const LIQUID_INGREDIENT_KEYWORDS = [
  'öl', 'oel', 'milch', 'drink', 'sauce', 'sojasauce', 'tamari', 'teriyaki',
  'essig', 'sirup', 'ahornsirup', 'brühe', 'bruehe', 'cuisine', 'wasser', 'saft', 'sriracha'
];
