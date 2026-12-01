'use strict';

/*************************************************************************
 * 1. CONSTANTS, MEAL SLOTS, QUOTES, ALLERGEN MAP & 5 FALLBACK RECIPES
 *************************************************************************/
const APP_VERSION = 'PrepFlow v1.9';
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
  'Nichts wird die Chance auf ein Überleben auf der Erde so steigern wie der Schritt zur pflanzlichen Ernährung. – Albert Einstein'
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
    'sojasauce', 'teriyaki', 'müsli', 'muesli', 'granola', 'mehl'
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
  { title: 'Protein-Mythos geknackt', text: '100 g rote Linsen, Sojaschnetzel oder Tempeh liefern locker 20–50 g Protein – kombiniert mit Getreide entsteht ein vollständiges Aminosäureprofil.' }
];

const BOOSTER_NUTRITION_TIPS = [
  { title: 'Eisen + Vitamin C Turbo', text: 'Kombiniere Haferflocken, Linsen oder Spinat mit etwas Vitamin C (z. B. Paprika, Beeren oder ein Spritzer Zitrone) – das vervielfacht die Eisenaufnahme.' },
  { title: 'Meal-Prep-Hack für Eilige', text: 'Nutze im Planer den "🍱 2× Prep"-Button bei Currys, Chili oder Bolognese: Am zweiten Tag schmecken sie noch intensiver und sparen dir 25 Min. Kochzeit.' },
  { title: 'Protein-Timing ohne Stress', text: 'Verteile dein Protein grob auf 3–4 Mahlzeiten à 30–45 g. Ein schneller Hafer-Erdnuss-Shake schließt abends jede Kalorien- oder Proteinlücke.' },
  { title: 'Kaffee & Tee Abstand halten', text: 'Trinke Kaffee oder schwarzen Tee idealerweise 30–60 Minuten vor oder nach eisenreichen Mahlzeiten, damit Tannine die Aufnahme nicht bremsen.' },
  { title: 'Knusper-Geheimnis für Tofu', text: 'Tofu kurz in etwas Speisestärke und Sojasauce wenden und ab in den Airfryer oder die heiße Pfanne – wird außen ultra-kross und innen saftig!' }
];

/*************************************************************************
 * 2. RUNTIME GLOBALS, DATE HELPERS & FLEXIBLE JSON PARSER
 *************************************************************************/
let externalRecipesList = [];
let lastRecipesDiagnostic = null;
const cachedWorkingGeminiModels = { fast: null, quality: null };
let activeGeminiAbortController = null;
let geminiUserAborted = false;
const pwaStatus = { manifestReady: false, iconReady: false, storageReady: false, persisted: false, swRegistered: false };

function escHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
      clearGeminiModelCaches();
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
      supermarket: 'REWE',
      dayModes: { mon: 'normal', tue: 'quick', wed: 'normal', thu: 'normal', fri: 'quick', sat: 'long', sun: 'long' },
      favorites: ['r15', 'r01'],
      blacklistedRecipes: [],
      weekPlan: {},
      checkedShopping: {},
      shopSyncMeta: {},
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
      supermarket: 'REWE',
      dayModes: { mon: 'normal', tue: 'normal', wed: 'quick', thu: 'normal', fri: 'out', sat: 'long', sun: 'normal' },
      favorites: [],
      blacklistedRecipes: [],
      weekPlan: {},
      checkedShopping: {},
      shopSyncMeta: {},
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
    selectedDay: getTodayDayKey(),
    showAllDays: false,
    shopHideChecked: false,
    shopRange: 'all',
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
    pantry: JSON.parse(JSON.stringify(DEFAULT_PANTRY)),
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
    selectedDay: getTodayDayKey(),
    showAllDays: false,
    shopHideChecked: false,
    shopRange: 'all',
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

  const stateKey = sanitizeApiKey(parsed.apiKey);
  parsed.apiKey = dedicatedKey || stateKey;
  if (parsed.apiKey && !dedicatedKey) {
    saveDedicatedApiKey(parsed.apiKey);
  }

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
    if (!p.weekPlan || typeof p.weekPlan !== 'object') {
      p.weekPlan = buildWeekPlanForProfile(p, pool, false, false);
    } else {
      DAYS.forEach(d => {
        if (Array.isArray(p.weekPlan[d.key])) {
          p.weekPlan[d.key].forEach((m, i) => {
            if (!m.slotId) {
              const slotDef = getActiveSlotDefs(p)[i];
              m.slotId = slotDef ? slotDef.id : ('slot_' + i);
            }
            if (typeof m.isLocked !== 'boolean') m.isLocked = false;
            if (typeof m.isOut !== 'boolean') m.isOut = false;
            if (typeof m.eaten !== 'boolean') m.eaten = false;
          });
        }
      });
    }
    if (!Array.isArray(p.favorites)) p.favorites = [];
    if (!Array.isArray(p.blacklistedRecipes)) p.blacklistedRecipes = [];
    if (!Array.isArray(p.allergies)) p.allergies = [];
    if (!Array.isArray(p.blacklistIngredients)) p.blacklistIngredients = [];
    if (!Array.isArray(p.cuisines)) p.cuisines = ['Asiatisch', 'Mediterran', 'Bowls'];
    if (!Array.isArray(p.equipment)) p.equipment = ['Herd', 'Ofen'];
    if (!p.checkedShopping || typeof p.checkedShopping !== 'object') p.checkedShopping = {};
    if (!p.shopSyncMeta || typeof p.shopSyncMeta !== 'object') p.shopSyncMeta = {};
    if (!Array.isArray(p.customShoppingItems)) p.customShoppingItems = [];
    if (!p.supermarket) p.supermarket = 'REWE';
    if (!p.budget) p.budget = 'normal';
    if (!['normal', 'student', 'schwaben'].includes(p.budgetMode)) {
      p.budgetMode = p.budget === 'sparsam' ? 'student' : 'normal';
    }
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
  if (!SHOP_RANGES[parsed.shopRange]) parsed.shopRange = 'all';
  if (typeof parsed.devModeUnlocked !== 'boolean') parsed.devModeUnlocked = false;
  if (!['fast', 'quality'].includes(parsed.aiSpeedMode)) parsed.aiSpeedMode = 'fast';
  if (!['strict', 'prefer', 'any'].includes(parsed.aiPantryMode)) parsed.aiPantryMode = 'prefer';
  if (typeof parsed.welcomeBannerDismissed !== 'boolean') parsed.welcomeBannerDismissed = isCleanStart;
  if (!parsed.recipeFilter || typeof parsed.recipeFilter !== 'object') {
    parsed.recipeFilter = { search: '', category: 'all', cuisine: 'all', time: 'all', favOnly: false, pantryReadyOnly: false };
  }
  if (!parsed.recipeFilter.cuisine) parsed.recipeFilter.cuisine = 'all';
  if (typeof parsed.recipeFilter.pantryReadyOnly !== 'boolean') parsed.recipeFilter.pantryReadyOnly = false;
  if (!Array.isArray(parsed.pantry)) {
    parsed.pantry = isCleanStart ? [] : JSON.parse(JSON.stringify(DEFAULT_PANTRY));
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

function loadState() {
  externalRecipesList = loadCachedExternalRecipes();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    return sanitizeState(parsed);
  } catch (e) {
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
    return createDefaultState();
  }
}

let appState = loadState();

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
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k !== EXTERNAL_RECIPES_CACHE_KEY && (k === STORAGE_KEY || k.indexOf('prepflow') === 0)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
  } catch (e) {}
  clearGeminiModelCaches();
  appState = createCleanState(keepTheme);
  saveState();
  return appState;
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
    supermarket: market,
    dayModes: { mon: 'normal', tue: 'normal', wed: 'quick', thu: 'normal', fri: 'normal', sat: 'long', sun: 'normal' },
    favorites: [],
    blacklistedRecipes: [],
    weekPlan: {},
    checkedShopping: {},
    shopSyncMeta: {},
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

function getAllRecipes(customOverride, externalOverride) {
  const seen = new Set();
  const merged = [];
  const addList = (arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach(r => {
      if (r && r.id && !seen.has(r.id)) {
        seen.add(r.id);
        merged.push(r);
      }
    });
  };
  addList(customOverride !== undefined ? customOverride : appState.customRecipes);
  const ext = externalOverride !== undefined ? externalOverride : externalRecipesList;
  if (ext && ext.length > 0) {
    addList(ext);
  } else {
    addList(FALLBACK_RECIPES);
  }
  return merged;
}

function getRecipeById(id, poolOverride) {
  const list = poolOverride || getAllRecipes();
  return list.find(r => r.id === id) || null;
}

function migrateFallbackIdsInProfile(profile, pool) {
  if (!profile || !pool || !pool.length) return false;
  const poolIds = new Set(pool.map(r => r.id));
  let changed = false;

  const mapId = (id) => {
    const mapped = FALLBACK_TO_EXTERNAL_ID_MAP[id];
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
  const plan = profile.weekPlan || {};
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

  return changed;
}

function repairWeekPlanForProfile(profile, pool, rebuildFallbackOnly) {
  if (!profile) return false;
  let changed = migrateFallbackIdsInProfile(profile, pool);
  const fallbackIds = new Set(FALLBACK_RECIPES.map(r => r.id));
  const externalMappedIds = new Set(Object.values(FALLBACK_TO_EXTERNAL_ID_MAP));
  const plan = profile.weekPlan || {};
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
    profile.weekPlan = buildWeekPlanForProfile(profile, pool, false, true);
    changed = true;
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

async function loadExternalRecipes() {
  if (externalRecipesList.length > 0) {
    appState.externalRecipesSource = 'Offline-Cache (' + externalRecipesList.length + ' Rezepte geladen)';
  }
  try {
    if (window.location.protocol === 'file:') {
      lastRecipesDiagnostic = 'Lokal geöffnet (file://): Browser blockiert fetch("./recipes.json") per CORS. Bitte über GitHub Pages/Webserver öffnen oder JSON manuell importieren.';
      if (typeof renderApp === 'function') renderApp();
      return;
    }
    const res = await fetch('./recipes.json', { cache: 'no-cache' });
    if (!res.ok) {
      const reason = res.status === 404 ? 'Datei nicht gefunden' : (res.statusText || 'Unbekannter HTTP-Fehler');
      lastRecipesDiagnostic = 'fetch("./recipes.json") fehlgeschlagen: HTTP ' + res.status + ' – ' + reason;
      if (typeof renderApp === 'function') renderApp();
      return;
    }
    const rawText = await res.text();
    const parsedRes = parseAndValidateRecipesPayload(rawText, { isExternal: true });
    if (!parsedRes.ok || !parsedRes.validRecipes.length) {
      const preview = rawText.slice(0, 90).replace(/\s+/g, ' ');
      lastRecipesDiagnostic = 'recipes.json geladen, aber Fehler beim Parsen: ' + (parsedRes.error || 'Keine gültigen Rezepte') + ' | Anfang: "' + preview + '"';
      if (typeof renderApp === 'function') renderApp();
      return;
    }

    lastRecipesDiagnostic = null;
    externalRecipesList = parsedRes.validRecipes;
    try {
      localStorage.setItem(EXTERNAL_RECIPES_CACHE_KEY, JSON.stringify(externalRecipesList));
    } catch (e) {}

    appState.customRecipes = mergeCustomRecipeLists(appState.customRecipes, loadDedicatedCustomRecipes());
    appState.externalRecipesSource = 'recipes.json (' + externalRecipesList.length + ' Rezepte geladen)';
    repairAllProfilePlans(true);
    saveState();
    if (typeof renderApp === 'function') renderApp();
    if (typeof showToast === 'function') showToast('📚 ' + externalRecipesList.length + ' Rezepte geladen!', 'success');
  } catch (e) {
    lastRecipesDiagnostic = 'fetch("./recipes.json") Netzwerk-/Laufzeitfehler: ' + (e && e.message ? e.message : String(e));
    if (typeof renderApp === 'function') renderApp();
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

function normalizeUnitAndAmount(amount, unit) {
  const num = Number(amount) || 0;
  const u = String(unit || '').trim();
  const lower = u.toLowerCase();
  if (lower === 'kg') return { amount: num * 1000, unit: 'g' };
  if (lower === 'l' || lower === 'liter') return { amount: num * 1000, unit: 'ml' };
  if (lower === 'el') return { amount: num * 15, unit: 'g' };
  if (lower === 'tl') return { amount: num * 5, unit: 'g' };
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
    return Math.max(0.5, Math.round(val * 2) / 2);
  }
  return Math.round(val * 2) / 2;
}

function formatAmountWithUnit(amount, unit, isShopping) {
  const norm = normalizeUnitAndAmount(amount, unit);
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

function getPackHint(name, amount, unit) {
  const hint = PACK_HINTS[name];
  if (!hint) return '';
  const norm = normalizeUnitAndAmount(amount, unit);
  if (norm.unit !== hint.unit) return '';
  const packs = Math.max(1, Math.ceil(norm.amount / hint.size));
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

function getScaledIngredients(recipe, multiplier) {
  const m = Number(multiplier) || 1;
  return (recipe.ingredients || []).map(ing => {
    const scaledAmt = (Number(ing.amount) || 0) * m;
    return {
      ...ing,
      scaledAmount: scaledAmt,
      displayAmount: formatAmountWithUnit(scaledAmt, ing.unit, false)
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

function scoreRecipeForSlot(recipe, profile, timeMode, usedIds, deterministic) {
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

function normalizeCustomMultiplier(val) {
  const num = Number(val);
  if (!isFinite(num) || num <= 0) return 1;
  const clamped = Math.max(0.25, Math.min(6, num));
  return Math.round(clamped * 4) / 4;
}

function rebalanceDayMeals(meals, profile, poolOverride) {
  if (!Array.isArray(meals) || !meals.length || !profile) return meals;
  const pool = poolOverride || getAllRecipes();
  const effectiveKcal = getMensaDeductionInfo(profile).effectiveKcal;

  const allShareSum = meals.reduce((sum, m) => sum + (Number(m && m.share) || 0.25), 0) || 1;
  const activeMeals = meals.filter(m => m && !m.isOut && getRecipeById(m.recipeId, pool));
  if (!activeMeals.length) return meals;

  const activeShareSum = activeMeals.reduce((sum, m) => sum + (Number(m.share) || 0.25), 0);
  const activeTargetKcal = effectiveKcal * (activeShareSum / allShareSum);

  const lockedMeals = activeMeals.filter(m => !!m.isLocked);
  const openMeals = activeMeals.filter(m => !m.isLocked);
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

function rebalanceDayPortionsForProfile(profile, dayKey, poolOverride) {
  if (!profile || !profile.weekPlan || !Array.isArray(profile.weekPlan[dayKey])) return;
  const mode = (profile.dayModes && profile.dayModes[dayKey]) || 'normal';
  if (mode === 'out') return;

  const pool = poolOverride || getAllRecipes();
  const meals = profile.weekPlan[dayKey];
  rebalanceDayMeals(meals, profile, pool);

  const dayIdx = DAYS.findIndex(d => d.key === dayKey);
  if (dayIdx >= 0 && dayIdx < DAYS.length - 1) {
    const nextKey = DAYS[dayIdx + 1].key;
    const nextMode = (profile.dayModes && profile.dayModes[nextKey]) || 'normal';
    const nextMeals = (nextMode !== 'out' && Array.isArray(profile.weekPlan[nextKey])) ? profile.weekPlan[nextKey] : [];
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

function setMealPortionOnProfile(profile, dayKey, mealIdx, multiplier, lockMeal, poolOverride) {
  if (!profile || !profile.weekPlan) return { ok: false, reason: 'Kein Wochenplan vorhanden.' };
  const meals = profile.weekPlan[dayKey];
  if (!Array.isArray(meals) || !meals[mealIdx]) return { ok: false, reason: 'Mahlzeit nicht gefunden.' };

  const meal = meals[mealIdx];
  if (meal.isOut) return { ok: false, reason: 'Mahlzeit steht auf Auswärts.' };

  const pool = poolOverride || getAllRecipes();
  meal.multiplier = normalizeCustomMultiplier(multiplier);
  meal.isLocked = lockMeal !== false;

  rebalanceDayPortionsForProfile(profile, dayKey, pool);
  syncMealPrepAfterDayChange(profile, dayKey);
  return { ok: true, multiplier: meal.multiplier, isLocked: meal.isLocked };
}

function pickBestRecipe(pool, profile, category, timeMode, usedIds, excludeIds, deterministic) {
  let candidates = pool.filter(r => r.category === category && isRecipeAllowed(r, profile));
  if (!candidates.length) candidates = pool.filter(r => isRecipeAllowed(r, profile));
  if (!candidates.length) return null;

  if (excludeIds && excludeIds.size) {
    const filtered = candidates.filter(r => !excludeIds.has(r.id));
    if (filtered.length) candidates = filtered;
  }

  const scored = candidates.map(r => ({
    recipe: r,
    score: scoreRecipeForSlot(r, profile, timeMode, usedIds, deterministic)
  }));
  scored.sort((a, b) => (b.score - a.score) || a.recipe.id.localeCompare(b.recipe.id));
  return scored[0] ? scored[0].recipe : null;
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

function syncMealPrepAfterDayChange(profile, changedDayKey) {
  if (!profile || !profile.weekPlan) return;
  syncMealPrepInPlan(profile.weekPlan, profile.dayModes);
}

function buildDayPlanForProfile(profile, dayKey, recipePool, deterministic, preserveLocked, usedWeekIds) {
  const pool = (recipePool && recipePool.length) ? recipePool : getAllRecipes();
  const mode = (profile.dayModes && profile.dayModes[dayKey]) || 'normal';
  const existingMeals = (profile.weekPlan && Array.isArray(profile.weekPlan[dayKey])) ? profile.weekPlan[dayKey] : [];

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
    const rec = pickBestRecipe(pool, profile, slot.category, mode, weekSet, dayUsed, !!deterministic);
    if (!rec) return;
    dayUsed.add(rec.id);
    weekSet.add(rec.id);
    built.push({
      slotId: slot.slotId,
      slotLabel: slot.slotLabel,
      category: slot.category,
      share: slot.share,
      recipeId: rec.id,
      multiplier: calcPortionMultiplier(rec, effectiveKcal * slot.share),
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

function applyAutoSchwabenPrep(plan, profile, pool) {
  if (!plan || !profile || getEffectiveBudgetMode(profile) !== 'schwaben') return;
  const modes = profile.dayModes || {};
  const tempProfile = { ...profile, weekPlan: plan };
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

    // Bevorzugt Abendessen oder Mittagessen (category === 'main')
    const candidateIndices = [];
    todayMeals.forEach((m, idx) => {
      if (!m || m.category !== 'main' || m.isOut || m.isLocked || m.isDoublePrep || m.fromPrevDayPrep) return;
      const nextSlotIdx = findMatchingMealSlotIndex(nextMeals, m.slotId, idx);
      if (nextSlotIdx < 0) return;
      const nextMeal = nextMeals[nextSlotIdx];
      // Fixierte (🔒) oder bereits belegte Prep-/Auswärts-Slots am Folgetag niemals überschreiben
      if (!nextMeal || nextMeal.isOut || nextMeal.isLocked || nextMeal.isDoublePrep || nextMeal.fromPrevDayPrep) return;
      candidateIndices.push(idx);
    });

    if (!candidateIndices.length) continue;
    candidateIndices.sort((a, b) => {
      const aDinner = todayMeals[a].slotId === 'dinner' ? 1 : 0;
      const bDinner = todayMeals[b].slotId === 'dinner' ? 1 : 0;
      return bDinner - aDinner;
    });

    const res = toggleMealPrepOnProfile(tempProfile, dayKey, candidateIndices[0], pool);
    if (res && res.ok && res.active) {
      appliedPairs++;
    }
  }
}

function buildWeekPlanForProfile(profile, recipePool, deterministic, preserveLocked) {
  const pool = (recipePool && recipePool.length) ? recipePool : getAllRecipes();
  const plan = {};
  const usedWeekIds = new Set();

  DAYS.forEach(d => {
    plan[d.key] = buildDayPlanForProfile(profile, d.key, pool, deterministic, !!preserveLocked, usedWeekIds);
  });

  if (getEffectiveBudgetMode(profile) === 'schwaben') {
    applyAutoSchwabenPrep(plan, profile, pool);
  }

  syncMealPrepInPlan(plan, profile.dayModes);
  return plan;
}

function getDayMacros(profile, dayKey, poolOverride) {
  if (!profile) return { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const mode = (profile.dayModes && profile.dayModes[dayKey]) || 'normal';
  if (mode === 'out') return { kcal: 0, protein: 0, carbs: 0, fat: 0 };

  const pool = poolOverride || getAllRecipes();
  const meals = (profile.weekPlan && profile.weekPlan[dayKey]) || [];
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

function swapMealOnProfile(profile, dayKey, mealIdx, poolOverride, forceQuick) {
  const pool = poolOverride || getAllRecipes();
  const meals = (profile.weekPlan && profile.weekPlan[dayKey]) || [];
  const current = meals[mealIdx];
  if (!current) return null;

  const mode = forceQuick ? 'quick' : ((profile.dayModes && profile.dayModes[dayKey]) || 'normal');
  const exclude = new Set([current.recipeId]);
  meals.forEach(m => exclude.add(m.recipeId));
  const newRec = pickBestRecipe(pool, profile, current.category, mode, new Set(), exclude, false);
  if (!newRec) return null;

  const effectiveKcal = getMensaDeductionInfo(profile).effectiveKcal;
  current.recipeId = newRec.id;
  current.multiplier = calcPortionMultiplier(newRec, effectiveKcal * (current.share || 0.25));
  current.isDoublePrep = false;
  current.fromPrevDayPrep = false;
  current.isLocked = false;
  current.isOut = false;
  current.eaten = false;
  rebalanceDayPortionsForProfile(profile, dayKey, pool);
  syncMealPrepAfterDayChange(profile, dayKey);
  return newRec;
}

function assignRecipeToWeekSlot(profile, dayKey, slotId, recipeId, poolOverride, options) {
  const pool = poolOverride || getAllRecipes();
  const rec = getRecipeById(recipeId, pool);
  if (!profile || !rec) return { ok: false, reason: 'Rezept nicht gefunden.' };

  const dayObj = DAYS.find(d => d.key === dayKey);
  if (!dayObj) return { ok: false, reason: 'Ungültiger Wochentag.' };

  if (!profile.dayModes) profile.dayModes = {};
  if (profile.dayModes[dayKey] === 'out') {
    profile.dayModes[dayKey] = 'normal';
  }
  if (!profile.weekPlan) profile.weekPlan = {};
  if (!Array.isArray(profile.weekPlan[dayKey])) profile.weekPlan[dayKey] = [];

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
    : calcPortionMultiplier(rec, effectiveKcal * share);
  const shouldLock = opts.isLocked !== undefined ? !!opts.isLocked : hasCustomMult;

  const dayMeals = profile.weekPlan[dayKey];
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

  rebalanceDayPortionsForProfile(profile, dayKey, pool);
  syncMealPrepAfterDayChange(profile, dayKey);
  return {
    ok: true,
    recipe: rec,
    dayLabel: dayObj.label,
    slotLabel: targetSlotLabel,
    multiplier: mult,
    isLocked: shouldLock
  };
}

function assignRecipeToMultipleDays(profile, dayKeys, slotId, recipeId, poolOverride, options) {
  const pool = poolOverride || getAllRecipes();
  const rec = getRecipeById(recipeId, pool);
  if (!profile || !rec) return { ok: false, reason: 'Rezept nicht gefunden.' };

  const validDayKeys = Array.from(new Set(
    (Array.isArray(dayKeys) ? dayKeys : []).filter(dk => DAYS.some(d => d.key === dk))
  ));
  if (!validDayKeys.length) return { ok: false, reason: 'Bitte mindestens einen Wochentag auswählen.' };

  const appliedDays = [];
  let lastRes = null;

  validDayKeys.forEach(dk => {
    const res = assignRecipeToWeekSlot(profile, dk, slotId, recipeId, pool, options);
    if (res && res.ok) {
      appliedDays.push(res.dayLabel);
      lastRes = res;
    }
  });

  if (!appliedDays.length || !lastRes) {
    return { ok: false, reason: 'Rezept konnte für keinen Tag eingeplant werden.' };
  }

  syncMealPrepInPlan(profile.weekPlan, profile.dayModes);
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

function toggleMealPrepOnProfile(profile, dayKey, mealIdx, poolOverride) {
  const dayIdx = DAYS.findIndex(d => d.key === dayKey);
  if (dayIdx < 0 || dayIdx >= DAYS.length - 1) return { ok: false, reason: 'Sonntag hat keinen Folgetag in dieser Woche.' };
  const nextDayKey = DAYS[dayIdx + 1].key;
  const nextMode = (profile.dayModes && profile.dayModes[nextDayKey]) || 'normal';
  if (nextMode === 'out') return { ok: false, reason: 'Am Folgetag ist "Auswärts" eingestellt.' };

  const todayMeals = (profile.weekPlan && profile.weekPlan[dayKey]) || [];
  const nextMeals = (profile.weekPlan && profile.weekPlan[nextDayKey]) || [];
  const meal = todayMeals[mealIdx];
  if (!meal) return { ok: false, reason: 'Mahlzeit nicht gefunden.' };

  const nextSlotIdx = findMatchingMealSlotIndex(nextMeals, meal.slotId, mealIdx);
  if (nextSlotIdx < 0) return { ok: false, reason: 'Passender Slot am Folgetag nicht vorhanden.' };

  const turningOn = !meal.isDoublePrep;
  meal.isDoublePrep = turningOn;
  if (turningOn) {
    meal.isOut = false;
    nextMeals[nextSlotIdx].recipeId = meal.recipeId;
    nextMeals[nextSlotIdx].multiplier = meal.multiplier;
    nextMeals[nextSlotIdx].fromPrevDayPrep = true;
    nextMeals[nextSlotIdx].isDoublePrep = false;
    nextMeals[nextSlotIdx].isOut = false;
  } else {
    nextMeals[nextSlotIdx].fromPrevDayPrep = false;
    swapMealOnProfile(profile, nextDayKey, nextSlotIdx, poolOverride, false);
  }
  syncMealPrepInPlan(profile.weekPlan, profile.dayModes);
  return { ok: true, active: turningOn, nextDayLabel: DAYS[dayIdx + 1].label };
}

/*************************************************************************
 * 5. SMARTES VORRATS-MATCHING, EINKAUFSLISTE & SOFORT-SYNC IN DEN VORRAT
 *************************************************************************/
function cleanIngredientTokens(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-zäöüß0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2);
}

function findPantryMatch(ingName, pantryList) {
  if (!Array.isArray(pantryList) || !pantryList.length) return null;
  const rawIng = String(ingName || '').trim().toLowerCase();
  const baseIng = rawIng.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const ingTokens = cleanIngredientTokens(ingName);
  if (!baseIng) return null;

  for (const p of pantryList) {
    const rawP = String(p.name || '').trim().toLowerCase();
    const baseP = rawP.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (!baseP) continue;
    if (rawP === rawIng || baseP === baseIng) return p;

    const pTokens = cleanIngredientTokens(p.name);
    if (pTokens.length >= 2 && ingTokens.length >= 2) {
      const allPInIng = pTokens.every(pt => ingTokens.includes(pt));
      const allIngInP = ingTokens.every(it => pTokens.includes(it));
      if (allPInIng || allIngInP) return p;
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
      updated++;
    } else {
      pantry.unshift({
        id: 'p_' + now + '_' + idx + '_' + Math.floor(Math.random() * 1000),
        name: name,
        dept: guessDepartmentForIngredient(name, poolOverride),
        status: 'full'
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

function buildShoppingList(profile, pantryOverride, poolOverride, rangeOverride) {
  const rangeKey = rangeOverride || appState.shopRange || 'all';
  const emptyByDept = {};
  DEPARTMENTS.forEach(d => { emptyByDept[d] = []; });
  if (!profile) {
    return { items: [], deducted: [], byDept: emptyByDept, rangeKey };
  }

  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  const pool = poolOverride || getAllRecipes();
  const allowedDayKeys = (SHOP_RANGES[rangeKey] || SHOP_RANGES.all).days;
  const checkedMap = (profile && profile.checkedShopping) || {};
  const totalsMap = new Map();

  DAYS.forEach((d, dayIdx) => {
    if (!allowedDayKeys.includes(d.key)) return;
    const mode = (profile.dayModes && profile.dayModes[d.key]) || 'normal';
    if (mode === 'out') return;
    const meals = (profile.weekPlan && profile.weekPlan[d.key]) || [];

    const prevKey = dayIdx > 0 ? DAYS[dayIdx - 1].key : null;
    const prevMode = prevKey ? ((profile.dayModes && profile.dayModes[prevKey]) || 'normal') : 'out';
    const prevMeals = (prevKey && prevMode !== 'out' && profile.weekPlan && Array.isArray(profile.weekPlan[prevKey])) ? profile.weekPlan[prevKey] : [];

    const nextKey = dayIdx < DAYS.length - 1 ? DAYS[dayIdx + 1].key : null;
    const nextMode = nextKey ? ((profile.dayModes && profile.dayModes[nextKey]) || 'normal') : 'out';
    const nextMeals = (nextKey && nextMode !== 'out' && profile.weekPlan && Array.isArray(profile.weekPlan[nextKey])) ? profile.weekPlan[nextKey] : [];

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

      (rec.ingredients || []).forEach(ing => {
        if (!ing || !ing.name || isBasicIgnoredSpice(ing.name)) return;
        const norm = normalizeUnitAndAmount((Number(ing.amount) || 0) * mult, ing.unit);
        const key = String(ing.name || '').trim().toLowerCase() + '||' + norm.unit;
        if (!totalsMap.has(key)) {
          totalsMap.set(key, {
            key: key,
            name: String(ing.name || '').trim(),
            amount: 0,
            unit: norm.unit,
            dept: DEPARTMENTS.includes(ing.dept) ? ing.dept : 'Trockenware & Konserven',
            source: 'plan'
          });
        }
        totalsMap.get(key).amount += norm.amount;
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
    const displayAmount = formatAmountWithUnit(entry.amount, entry.unit, true);
    const isCheckedInCart = !!checkedMap[entry.key];

    if (!isCheckedInCart && match && (match.status === 'have' || match.status === 'full')) {
      deducted.push({
        name: entry.name,
        displayAmount: displayAmount,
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
      amount: entry.amount,
      unit: entry.unit,
      displayAmount: displayAmount,
      packHint: getPackHint(entry.name, entry.amount, entry.unit),
      dept: entry.dept,
      pantryWarning: (!isCheckedInCart && match && (match.status === 'low' || match.status === 'empty'))
        ? (match.status === 'empty' ? 'Vorrat leer' : 'Wird knapp')
        : '',
      isCustom: false
    });
  });

  pantry.forEach(p => {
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
        items.push({
          key: pKey,
          name: p.name,
          amount: 1,
          unit: 'Packung',
          displayAmount: '1× nachkaufen',
          packHint: '',
          dept: DEPARTMENTS.includes(p.dept) ? p.dept : 'Trockenware & Konserven',
          pantryWarning: !isCheckedInCart ? (p.status === 'empty' ? 'Vorrat leer' : 'Wird knapp') : '',
          isCustom: false
        });
      }
    }
  });

  (profile.customShoppingItems || []).forEach(c => {
    items.push({
      key: 'custom_' + c.id,
      customId: c.id,
      name: c.name,
      displayAmount: c.amount || '1×',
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

  return { items, deducted, byDept, rangeKey };
}

function toggleShopItem(profile, key, pantryOverride, poolOverride, rangeOverride) {
  if (!profile || !key) return { ok: false, checked: false };
  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  if (!profile.checkedShopping || typeof profile.checkedShopping !== 'object') profile.checkedShopping = {};
  if (!profile.shopSyncMeta || typeof profile.shopSyncMeta !== 'object') profile.shopSyncMeta = {};

  const willBeChecked = !profile.checkedShopping[key];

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
          addedByShop: siblingMeta ? !!siblingMeta.addedByShop : false
        };
        match.status = 'full';
      } else {
        const newId = 'p_shop_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
        const dept = DEPARTMENTS.includes(item.dept) ? item.dept : 'Trockenware & Konserven';
        pantry.unshift({
          id: newId,
          name: String(item.name).trim(),
          dept: dept,
          status: 'full'
        });
        profile.shopSyncMeta[key] = {
          name: String(item.name).trim(),
          dept: dept,
          pantryId: newId,
          prevStatus: null,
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
          if (existing && meta.prevStatus) {
            existing.status = meta.prevStatus;
          }
        }
      }
    }
    return { ok: true, checked: false, key: key };
  }
}

function completeShopping(profile, pantryOverride, poolOverride, rangeOverride) {
  if (!profile) return { syncedCount: 0 };
  const pantry = pantryOverride !== undefined ? pantryOverride : (appState.pantry || []);
  const checkedMap = profile.checkedShopping || {};
  const syncMeta = profile.shopSyncMeta || {};
  const allShopData = buildShoppingList(profile, pantry, poolOverride, 'all');
  const seenKeys = new Set();
  let syncedCount = 0;

  allShopData.items.forEach(it => {
    if (!checkedMap[it.key]) return;
    seenKeys.add(it.key);
    if (it.isCustom) {
      profile.customShoppingItems = (profile.customShoppingItems || []).filter(c => c.id !== it.customId);
    } else {
      const match = findPantryMatch(it.name, pantry);
      if (match) {
        match.status = 'full';
      } else if (it.name) {
        pantry.unshift({
          id: 'p_shop_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
          name: String(it.name).trim(),
          dept: DEPARTMENTS.includes(it.dept) ? it.dept : 'Trockenware & Konserven',
          status: 'full'
        });
      }
      syncedCount++;
    }
  });

  Object.keys(checkedMap).forEach(k => {
    if (!checkedMap[k] || seenKeys.has(k)) return;
    const meta = syncMeta[k];
    if (meta && meta.pantryId) {
      const existing = pantry.find(p => p.id === meta.pantryId);
      if (existing) existing.status = 'full';
      syncedCount++;
    }
  });

  profile.checkedShopping = {};
  profile.shopSyncMeta = {};
  return { syncedCount };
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
 * 6. GEMINI API INTEGRATION (45s GENERATE / 10s MODELS + STALE-CACHE FALLBACK)
 *************************************************************************/
function abortActiveGeminiRequest() {
  geminiUserAborted = true;
  if (activeGeminiAbortController) {
    try {
      activeGeminiAbortController.abort();
    } catch (e) {}
    activeGeminiAbortController = null;
  }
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
  activeGeminiAbortController = controller;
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
    if (activeGeminiAbortController === controller) {
      activeGeminiAbortController = null;
    }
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
  const apiKey = sanitizeApiKey(appState.apiKey || loadDedicatedApiKey());
  if (!apiKey) {
    throw new Error('Kein Gemini API-Key hinterlegt. Trage ihn unter Profil → Einstellungen → Erweiterte Einstellungen ein.');
  }

  const opts = options || {};
  const pantryContext = opts.usePantryMode ? buildGeminiPantryContext(opts.pantryMode) : '';
  const constraints = buildGeminiDietaryConstraints(getActiveProfile());
  const speedHint = '\nHalte Zutaten (max. 9 normale Supermarkt-Zutaten) und Schritte (3–5 kurze, klare Sätze) praxisnah und kompakt.';
  const fullPrompt = String(userPrompt || '') + pantryContext + constraints;
  const fullSys = String(systemInstruction || '') + pantryContext + constraints + speedHint;
  const targetMode = (appState && appState.aiSpeedMode === 'quality') ? 'quality' : 'fast';

  const payload = {
    systemInstruction: { parts: [{ text: fullSys }] },
    contents: [{ parts: [{ text: fullPrompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.7,
      maxOutputTokens: 1200,
      thinkingConfig: { thinkingBudget: 0 },
      responseSchema: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          category: { type: 'STRING', enum: ['breakfast', 'main', 'snack'] },
          timeBucket: { type: 'STRING', enum: ['quick', 'normal', 'long'] },
          prepMinutes: { type: 'INTEGER' },
          cuisine: { type: 'ARRAY', items: { type: 'STRING' } },
          equipment: { type: 'ARRAY', items: { type: 'STRING' } },
          budget: { type: 'STRING', enum: ['sparsam', 'normal', 'egal'] },
          allergens: { type: 'ARRAY', items: { type: 'STRING' } },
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
      maxOutputTokens: 1200,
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
      navigator.serviceWorker.register('./sw.js').then(() => {
        pwaStatus.swRegistered = true;
      }).catch(() => {
        pwaStatus.swRegistered = false;
      });
    }
  } catch (e) {}
}

function runFullIntegrationTests() {
  const t0 = performance.now();
  const suites = [];
  let totalAssertions = 0;
  let passedAssertions = 0;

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
  const baseProfile = JSON.parse(JSON.stringify(getActiveProfile() || createDefaultProfiles()[0]));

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
  s2.finish('Mensa-Abzug, 🔒-Portion, Multi-Day & Budget-Modi (Schwaben-Auto-Prep) bestanden.');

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
    weekPlan: {},
    checkedShopping: {},
    shopSyncMeta: {},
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
  s4.finish('Tofu ≠ Räuchertofu • Rezept-Status • Sofort-Sync & Custom-Trennung bestanden.');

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
  s5.finish('Bidirektionaler Meal-Prep-Sync, Booster & ' + LOADING_QUOTES.length + ' Lade-Sprüche bestanden.');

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