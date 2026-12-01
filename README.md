# 🥗 PrepFlow – Dein smarter Essens- & Einkaufsplaner

👉 **App direkt öffnen:** `https://osm1um.github.io/Prepflow/`

> **Kurz gesagt:** Schlanker, kostenloser Essens- & Einkaufsplaner als Offline-PWA fürs Handy – **ohne Account, ohne Abo, 100 % lokal im Browser (`localStorage`) und komplett offline nutzbar**. Kassenbon-Scan und KI-Rezepte sind optional.

---

## 📑 Inhaltsverzeichnis

* [⚡ Quick-Start (in 30 Sekunden startklar)](#-quick-start-in-30-sekunden-startklar)
* [📱 Installation als App auf dem Handy](#-installation-als-app-auf-dem-handy)
* [🧭 Planungsmodi & Alltag im Planer](#-planungsmodi--alltag-im-planer)
* [💰 Budget-Modi & intelligentes Mitkochen (+Morgen)](#-budget-modi--intelligentes-mitkochen-morgen)
* [🥫 Vorratsschrank: Kühlschrank & Frisch vs. Dauervorrat](#-vorratsschrank-kühlschrank--frisch-vs-dauervorrat)
* [🛒 Einkaufsliste, Einheiten & Supermarkt-Workflow](#-einkaufsliste-einheiten--supermarkt-workflow)
* [📖 Rezepte, Filter, Einheiten & eigene Gerichte](#-rezepte-filter-einheiten--eigene-gerichte)
* [🤖 Optional: KI Smart-Chef & Kassenbon-Scanner](#-optional-ki-smart-chef--kassenbon-scanner)
* [💾 Backup, Reset & Datenschutz](#-backup-reset--datenschutz)
* [🛠️ Für Fortgeschrittene, Selbst-Hosting & Entwickler](#️-für-fortgeschrittene-selbst-hosting--entwickler)

---

## ⚡ Quick-Start (in 30 Sekunden startklar)

Du kannst PrepFlow auf zwei Wegen starten:

1. **Sofort testen (Beispieldaten):** Beim ersten Öffnen siehst du sofort einen fertigen Wochenplan mit Beispieldaten und den Willkommens-Banner. Klick dich durch den Planer, hak Dinge auf der Einkaufsliste ab und schau dir an, wie alles greift.
2. **Direkt dein eigenes Setup bauen („🚀 Jetzt selbst starten“):**
   * Tippe im Willkommens-Banner auf **„🚀 Jetzt selbst starten“** (oder leg über **Profil → Profile & System → + Neues Profil** ein eigenes Profil an).
   * Im **3-Schritt-Assistenten** wählst du:
     1. **Start & Planungsstil:** Profilname (optional mit Vorlage), sowie **„🍽️ Frei planen“** (ohne Kalorienrechnerei, startet bei `1×`) vs. **„💪 Mit Kalorienziel“** (automatische Kalorien-/Makro-Skalierung).
     2. **Alltag & Mahlzeiten:** Aktive Mahlzeiten-Slots (*Frühstück*, *Snack 1*, *Mittagessen*, *Snack 2*, *Abendessen*), optional Kalorienziel & Auswärts-Puffer, Budget-Modus (*Normal*, *Student*, *Schwaben*) und Supermarkt (*REWE*, *Edeka*, *Lidl*, *Aldi*, *Kaufland*).
     3. **Küche, Allergien & Einheiten:** Essgewohnheit, strikt ausgeschlossene Allergene (*Gluten*, *Soja*, *Nüsse*, *Erdnüsse*, *Sesam*), Lieblingsküchen und Koch-Einheiten (*Gramm & ml* vs. *TL & EL*).
   * Beim Abschließen von Schritt 3 wird dein Setup sauber angelegt und der erste Wochenplan direkt generiert. *(Wenn du den Assistenten vorher abbrichst, bleiben vorhandene Daten unverändert.)*

---

## 📱 Installation als App auf dem Handy

PrepFlow läuft als Progressive Web App (PWA) direkt im Browser – ohne App Store und auch ohne Netz im Supermarkt:

* **🍎 iPhone (Safari):** App-Link in **Safari** öffnen *(nicht aus dem Instagram-/WhatsApp-In-App-Browser heraus)* → unten Mitte auf **Teilen (`⬆️`)** tippen → **„Zum Home-Bildschirm“** wählen → oben rechts **„Hinzufügen“**.
* **🤖 Android (Chrome):** App-Link in **Chrome** öffnen → oben rechts auf **`⋮`** tippen → **„App installieren“** oder **„Zum Startbildschirm hinzufügen“** wählen → bestätigen.
* **🦊 Android (Firefox):** App-Link in **Firefox** öffnen → in der Adressleiste/Menü **„Installieren“** wählen → bestätigen.

> **Hinweis zu Updates:** Nach einem Update lädt PrepFlow die Dateien per Cache-First-Strategie und aktualisiert im Hintergrund. Wenn du eine neue Version sofort sehen willst, öffne die App kurz und lade die Seite einmal neu.

---

## 🧭 Planungsmodi & Alltag im Planer

### 1. Frei planen vs. Mit Kalorienziel (`fitnessMode`)
PrepFlow passt sich an, ob du nach Kalorien/Makros oder einfach entspannt nach Alltagslaune planen möchtest:

* **🍽️ Frei planen (`fitnessMode = false`):**
  * Keine Kalorien-Fortschrittsbalken, kein Mensa-Kalorienabzug und keine Makro-Zeilen auf den Meal-Cards oder in der *Alle-7*-Ansicht (im Koch-Modal bleiben Nährwerte dezent als Info sichtbar).
  * Neue oder getauschte Mahlzeiten starten automatisch bei **`1×` Portion**.
  * Beim Verstellen einer Portion per `−` / `+` wird **kein** anderer Slot des Tages automatisch umgerechnet – stattdessen aktualisiert sich direkt die Einkaufsliste.
* **💪 Mit Kalorienziel (`fitnessMode = true`):**
  * Skaliert Portionen automatisch auf dein Tages-Kalorienziel (und optional Protein-Ziel sowie Carbs/Fett-Verteilung).
  * **Auswärts-Puffer (`🍽️ Auswärts-Puffer`):** Wenn du Mahlzeiten-Slots deaktivierst (z. B. *Mittagessen* wegen Mensa oder Kantine), zieht PrepFlow pauschal **650 kcal** pro abgewählter Hauptmahlzeit ab, damit die verbleibenden Mahlzeiten nicht unnatürlich riesig skaliert werden.
  * **Restkalorien-Verteilung:** Fixierst du eine Mahlzeit (`🔒`) oder setzt sie auf `1× Original`, behält sie ihre Portion und die verbleibenden Tageskalorien werden proportional auf die übrigen offenen Mahlzeiten desselben Tages verteilt (mindestens `0,5×` Basisportion).

### 2. Tages-Kochzeit & Meal-Cards bedienen
* **7-Tage-Leiste:** Jede Tageskachel (`Mo`–`So`) zeigt den Wochentag, das Zeit-Icon des Tages und einen kleinen Punkt für **Heute**. Ein Tipp wechselt den Tag; *Alle 7* zeigt die Wochenübersicht.
* **Tages-Kochzeit (`⏱️` neben dem Tagesnamen):** Per Tipp öffnest du die Auswahl zwischen **`<10 Min`**, **`15–25 Min`**, **`30+ Min`** und **`Auswärts`** (ganzer Tag ohne Einkauf). Mit **`🎲 Tag`** würfelst du den aktuellen Tag neu.
* **Meal-Card (aufgeräumt für Einhand-Bedienung):**
  * Tipp auf den Titel/Kartenkopf (`Rezept ›`) öffnet die **Kochansicht** (inkl. Screen Wake Lock, damit das Display beim Kochen anbleibt).
  * Rechts oben sitzt **`❤️`/`🤍`** für Favoriten.
  * Unten hast du **4 klare Elemente**:
    1. **`○` / `✅`:** Als gegessen abhaken.
    2. **`−` `1×` `+`:** Portionsgröße direkt anpassen (unter `2×` in `0,5`-Schritten, ab `2×` in ganzen Schritten bis `12×` – ideal, wenn Gäste mitessen). Im Fitness-Modus zeigt `🔒` an, wenn die Portion fixiert ist.
    3. **`🔄 Tauschen`:** Öffnet das Tausch-Modal mit passend sortierten Vorschlägen (inkl. Vorrats-Status `✅ Alle Zutaten da` / `🛒 X fehlen`), Schnell-Tausch (`<10 Min`), Zufalls-Tausch und dem Link **„📖 Alle Rezepte durchsuchen →“**.
    4. **`⋯` (Mehr):** Öffnet das Aktions-Sheet für *Auswärts / Mensa*, *Für morgen mitkochen (2×)*, *Fixieren / Lösen*, *1× Original-Portion* (im Fitness-Modus) und *Rezept nie wieder vorschlagen* (`🚫`).
* **6-Sekunden-Undo:** Bei vielen Aktionen (Tauschen, Auswärts, Portions-Schritt, Einplanen, Ausblenden, 2× Prep) erscheint unten kurz **„↩️ Rückgängig“**.

---

## 💰 Budget-Modi & intelligentes Mitkochen (+Morgen)

Unter **Profil → Einstellungen** findest du drei Budget-Planungsmodi:

| Modus | Verhalten beim Planen & Mixen | Besonderheiten |
| :--- | :--- | :--- |
| **⚖️ Normal** | Alle passenden Rezepte werden gleichberechtigt bewertet. | Volle Auswahl ohne Spar-Gewichtung. |
| **🎓 Student** | Bevorzugt günstige (`sparsam`) Rezepte, lässt aber gelegentlich (~20 % Zufallschance) auch normale Gerichte ohne Malus zu. | Gute Mischung aus günstigem Alltag und Abwechslung. |
| **💰 Schwaben** | Bevorzugt konsequent `sparsam`-Rezepte (mit Malus für teurere/normale Gerichte) und gibt Zutaten aus deinem Vorrat einen Extra-Boost. | Aktiviert beim Planen/Mixen automatisch **`🍱 +Morgen` (2× Prep)** für bis zu 2–3 geeignete Hauptgerichte der Woche. |

### Wie `🍱 +Morgen` (2× Prep) funktioniert
* Aktiviert auf einer Mahlzeit (nicht am Sonntag und nicht, wenn am Folgetag *Auswärts* steht) bedeutet: Du kochst heute die doppelte Menge und isst die Portion am Folgetag als **`♻️ Reste von gestern`** mit.
* Auf der Einkaufsliste werden die Mengen für beide Tage sauber zusammengefasst – und wenn du den Einkaufs-Zeitraum auf **`Mo–Mi`** oder **`Do–So`** stellst, wird eine `Mi → Do`-Prep-Portion an der Zeitraumgrenze korrekt berücksichtigt, statt doppelt oder gar nicht zu erscheinen.
* Fixierte (`🔒`) Slots am Folgetag werden weder durch manuelles `2× Prep` noch durch das automatische Schwaben-Prep überschrieben.

---

## 🥫 Vorratsschrank: Kühlschrank & Frisch vs. Dauervorrat

Unter **Profil → Vorrat** ist dein Vorrat in **zwei klare Bereiche** unterteilt (plus Suchfeld und Filter-Pills *Alle*, *Frisch*, *Nachkaufen*, *Da*):

1. **🧊 Kühlschrank & Frisch** (*Obst & Gemüse*, *Kühlregal*):
   * Steht oben und nutzt den 2er-Switch **`Da` | `Weg`**.
   * Ein Tipp auf **`Weg`** (oder im Koch-Modal auf **`🧊`** neben der Zutat) trägt aufgebrauchte Frischware direkt aus – **ohne** sie als „1× nachkaufen“ auf die Einkaufsliste zu setzen.
   * Ist ein Eintrag älter als **6 Tage**, erscheint das Badge **`⏳ >6 Tage`** als freundliche Erinnerung.
   * Über **`🧹 Alles Frische weg`** (2-Klick-Schutz) räumst du den Kühlschrank gesammelt auf, ohne den Dauervorrat zu berühren.
2. **🥫 Dauervorrat** (*Trockenware & Konserven*, *Nüsse, Samen & Snacks*, *Gewürze & Sonstiges*, *Tiefkühl*):
   * Nutzt den 3er-Switch **`Da` | `Knapp` | `Leer`**.
   * Einträge mit **`Knapp`** oder **`Leer`** erscheinen automatisch als **`1× nachkaufen`** auf der Einkaufsliste (sofern nicht bereits durch den Wochenplan abgedeckt).

### Bulk-Import & Smart-Matching
* Du kannst in das Eingabefeld oben **einzelne Zutaten oder ganze Listen** eingeben oder hineinkopieren (getrennt durch **Komma**, **Semikolon** oder **Zeilenumbruch**, z. B. `Leinsamen, Sojamilch, Karotten`).
* Duplikate innerhalb derselben Eingabe werden automatisch bereinigt; bestehende Einträge werden auf `Da` gesetzt, neue mit passender Abteilung angelegt.
* Das Matching ignoriert Füllwörter wie `Bio`, `Frisch` oder `REWE` und erkennt einfache Singular-/Pluralformen (`Karotten` ↔ `Karotte`), hält aber klare Unterschiede wie `Tofu` vs. `Räuchertofu` oder `Basmatireis` vs. `Reiswaffeln` auseinander.

---

## 🛒 Einkaufsliste, Einheiten & Supermarkt-Workflow

* **1 Zutat = 1 Zeile:** PrepFlow fasst Zutaten nach ihrem Basisnamen zusammen (ohne Klammerzusätze wie `(Dose)` oder `(TK)`). Kommt dieselbe Zutat in mehreren Einheiten vor, steht sie kompakt in einer Zeile (z. B. `1 Stk + 150 g`). Flüssige Löffelangaben (`EL`/`TL` bei Öl, Sojasauce, Essig, Milch/Drinks, Brühe etc.) werden für die Einkaufsliste sauber in **`ml`** normiert (`1 EL + 15 ml Öl = 30 ml`).
* **Einkaufs-Zeitraum:** Schalte oben zwischen **`Ganze Woche`**, **`Mo–Mi`** und **`Do–So`** um.
* **Abhaken & Sofort-Sync:** Tippe im Supermarkt auf einen Artikel, um ihn in **✅ Im Wagen** zu schieben. Reguläre Artikel werden dabei direkt im Vorrat auf `Da` gesetzt (und beim Abwählen wieder zurückgesetzt). Eigene Non-Food-Artikel bleiben von der Vorrats-Automatik getrennt.
* **„+ Doch kaufen“:** Unter **✅ X Zutaten bereits im Vorratsschrank (abgezogen)** kannst du jeden abgezogenen Chip antippen (`+ Zutat`), um ihn für diesen Einkauf doch mit auf die aktive Einkaufsliste zu nehmen.
* **Einkauf abschließen:** Über die schwebende Leiste oder in der **„Alles eingekauft!“**-Ansicht schließt du den Einkauf ab, übernimmst den Stand in den Vorrat und räumst die Häkchen auf. Mit **`📋 Liste kopieren`** kopierst du offene Artikel nach Abteilungen sortiert für WhatsApp & Co.

---

## 📖 Rezepte, Filter, Einheiten & eigene Gerichte

* **Datenbank & Filter (`Rezepte & KI → Datenbank`):** Suche nach Namen oder Zutaten, filtere nach Kategorie, Küche oder Kochzeit, zeige nur **❤️ Favoriten** oder aktiviere **„✅ Nur wenn alle Zutaten da sind“**. Die Trefferzahl (`X von Y Rezepten`) wird live angezeigt; bei 0 Treffern hilft **„🔄 Alle Filter zurücksetzen“**.
* **Einplanen für 1 Tag, mehrere Tage oder die ganze Woche:** Über **`📅 Einplanen`** wählst du einzelne Tage, Schnell-Presets (**`1 Tag`**, **`Mo–Fr`**, **`Sa–So`**, **`🗓️ Ganze Woche`**), den Mahlzeiten-Slot und ob die Portion automatisch oder fest (`🔒`) übernommen wird.
* **TL & EL beim Kochen (`unitMode`):** Unter **Profil → Einstellungen** kannst du zwischen **`⚖️ Gramm & ml`** und **`🥄 TL & EL (wo sinnvoll)`** wechseln. Kleine, löffelgeeignete Mengen (bis ca. `60 g/ml`, z. B. Öl, Sojasauce, Nussmuse, Pasten, Gewürze, Samen) erscheinen beim Kochen als `TL`/`EL` (mit metrischer Angabe in Klammern); die Einkaufsliste bleibt immer metrisch.
* **Allergien & Blacklist:** Unter **Profil → Einstellungen → Erweiterte Einstellungen** schließt du Allergene (*Gluten*, *Soja*, *Nüsse*, *Erdnüsse*, *Sesam*) sowie einzelne „Mag ich nicht“-Zutaten strikt aus.
* **Eigene Rezepte (`Rezepte & KI → Eigenes`):** Lege eigene Rezepte mit Makros, Zutaten (z. B. `2 rote Paprika`, `200 g Tofu`) und Schritten an. Das Löschen eigener Rezepte ist durch einen **2-Klick-Schutz** gesichert.

---

## 🤖 Optional: KI Smart-Chef & Kassenbon-Scanner

> **Wichtig:** PrepFlow funktioniert **100 % ohne API-Key und offline**. Einen Google Gemini API-Key brauchst du nur für den **KI Smart-Chef** und den **Kassenbon-Scanner**.

### 1. Kostenlosen Gemini API-Key erstellen & eintragen
1. Öffne **[aistudio.google.com/api-keys](https://aistudio.google.com/api-keys)** mit deinem Google-Konto und erstelle einen API-Schlüssel (`AIza...`). *(Ohne hinterlegte Zahlungsmethode bleibst du im kostenlosen Tarif.)*
2. Gehe in PrepFlow auf **Profil → Einstellungen → 🔧 Erweiterte Einstellungen** und füge den Key ganz unten in das **Gemini API-Key**-Feld ein. Er wird lokal im Browser gespeichert.

### 2. Funktionen & Modi
* **KI-Modus (`⚡ Turbo` / `🧠 Standard`):** *Turbo* nutzt schnelle Flash-Modelle für flotte Antworten; *Standard* priorisiert ausführlichere Modelle.
* **Vorrats-Steuerung beim Rezept-Wunsch (`🔒 Nur Vorrat` · `🥫 Viel Vorrat` · `✨ Egal`):**
  * **`🔒 Nur Vorrat`:** Nutzt nur Zutaten aus deinem Vorrat (plus Wasser, Salz, Pfeffer) – benötigt mindestens 3 verfügbare Vorratszutaten.
  * **`🥫 Viel Vorrat`:** Baut das Rezept auf deinem Vorrat auf und ergänzt maximal 2–3 einfache Supermarkt-Zutaten.
  * **`✨ Egal`:** Freie Rezept-Idee ohne Vorrats-Vorgabe (Wunschtext erforderlich).
  * *Profil-Allergien, Blacklist und verfügbare Küchengeräte werden dabei automatisch berücksichtigt.*
* **Resteverwertung & Text-Import:** Generiere Rezepte aus vorhandenen Resten oder füge Rezepttexte (z. B. von Blogs/Social Media) zum Strukturieren ein.
* **Kassenbon-Scanner (`Profil → Vorrat → 📸 Kassenbon scannen`):** Fotografiere einen Kassenbon oder Einkaufszettel – erkannte Lebensmittel lassen sich vor dem Übernehmen in den Vorrat abhaken.

---

## 💾 Backup, Reset & Datenschutz

* **100 % lokal (`localStorage`):** Es gibt keinen PrepFlow-Server und kein Tracking. Alle Daten bleiben auf deinem Gerät. Wenn du alle Website-/Browserdaten löschst, gehen ungesicherte Daten verloren.
* **Backup & Übertragen (`Profil → Profile & System`):** Exportiere dein Backup als `.json`-Datei oder kopiere es und lade es auf einem anderen Gerät wieder importiert hinein. *(Hinweis: Beim Export wird dein persönlicher `apiKey` aus Sicherheitsgründen nicht mit ausgegeben, bleibt auf deinem Gerät aber lokal erhalten.)*
* **2-Klick-Schutz beim Zurücksetzen:**
  * *Vorrat leeren* / *Wochenplan leeren* / *Werkseinstellungen* / *Profil löschen* / *Rezept löschen* erfordern einen **zweiten Tipp innerhalb von 5 Sekunden**.
  * **Werkseinstellungen** leert Profile, Pläne und Vorrat komplett auf einen sauberen Startbildschirm (API-Key & eigene Rezepte bleiben über ihre separaten Speicherbereiche geschützt).

---

## 🛠️ Für Fortgeschrittene, Selbst-Hosting & Entwickler

PrepFlow besteht aus statischen HTML-, CSS- und Vanilla-JS-Dateien ohne Build-Schritt und läuft auf **GitHub Pages** sowie jedem statischen Webserver:

* `index.html` – App-Grundgerüst, Tailwind-Konfiguration, Fehler-Banner & Skript-Einbindung.
* `data.js` – Konstanten, Slots, Presets, Allergen- und Haushaltsmaße-Regeln, Fallback-Rezepte, Standard-Vorrat, Sprüche & `APP_VERSION`.
* `logic.js` – State-Sanitizing/Migration, Makro-/Portions-/Rebalance-Engine, Haushaltsmaße, Vorrats-Matching, Einkaufsliste + Sync, PWA-Init & Integration-Tests.
* `ai.js` – Gemini-Modell-Ermittlung, Timeout/Abort-Handling, Prompt-Kontexte, Rezept-Generator & Kassenbon-Scanner.
* `ui-modals.js` – Setup-Assistent, Koch-Modal (inkl. Wake Lock & 1-Tap-Vorrat), Multi-Day-Einplan-Modal, Swap-Modal, Aktions-Sheet, Profil-Wechsler, Scanner & KI-Lade-Overlay.
* `ui-views.js` – Navigation, Planer-, Einkaufs-, Rezepte/KI- & Profil/Vorrat/System-Ansichten, 2-Klick-Schutz, Undo-Leiste & Toasts.
* `sw.js` – Service Worker (`Cache-First` + stilles Revalidate für App-Shell & Assets, ohne Caching von Gemini-API-Requests).
* `manifest.json` & `recipes.json` – PWA-Manifest und Rezeptdatenbank.

### Lokaler Hinweis & Entwickler-Tests
* Beim Öffnen über `file://` blockiert der Browser `fetch('./recipes.json')` per CORS; über einen lokalen Server (z. B. `python3 -m http.server`) oder GitHub Pages lädt `./recipes.json` normal.
* **Entwickler-Modus:** Tippe 5× kurz hintereinander auf die Versionsnummer (`PrepFlow v2.3.0`) unten im Profil-Tab, um im System-Tab JSON-Import/-Export und die integrierten **Integration-Tests** zu öffnen.

## 🔒 Datenschutz, Hinweise & Haftungsausschluss

* **Privates Beta-Projekt:** PrepFlow ist ein nicht-kommerzielles Hobby- und Beta-Projekt für den privaten Gebrauch im Freundeskreis.
* **Lokale Datenspeicherung:** Alle deine Profile, Wochenpläne, Vorräte, Einkaufslisten, eigenen Rezepte und ein optional hinterlegter Gemini API-Key werden ausschließlich lokal im `localStorage` deines Browsers gespeichert. Es gibt keinen eigenen Server und kein Tracking.
* **Hosting & externe Dienste:**
  * Die App wird statisch über **GitHub Pages** (GitHub Inc. / Microsoft) ausgeliefert; beim Aufruf werden technisch bedingt Verbindungsdaten (wie deine IP-Adresse) durch GitHub verarbeitet.
  * Für Darstellung und Schriftart lädt die App beim ersten Online-Aufruf Ressourcen von **Tailwind CSS (CDN)** und **Google Fonts** nach (danach liegen sie für den Offline-Betrieb im lokalen Browser-Cache).
  * **Optionale KI-Funktionen:** Nur wenn du aktiv deinen eigenen API-Key einträgst und eine KI-Funktion (Rezept-Generator oder Kassenbon-Scanner) nutzt, werden deine eingegebenen Texte bzw. Kassenbon-Fotos direkt von deinem Gerät an die **Google Gemini API** übertragen.
* **Keine medizinische Beratung & Allergie-Hinweis:** PrepFlow ist ein reines Planungs- und Einkaufswerkzeug und ersetzt keine medizinische oder ernährungswissenschaftliche Beratung. Kalorien-, Makro- und Mengenangaben sind Richtwerte. Insbesondere bei Allergien oder Unverträglichkeiten prüfe Zutaten und Produktverpackungen im Supermarkt immer eigenverantwortlich – die Nutzung der App sowie von KI-generierten Rezepten erfolgt auf eigene Verantwortung.
* **Markennamen:** Genannte Supermarkt-Namen (z. B. REWE, Edeka, Lidl, Aldi, Kaufland) dienen ausschließlich der persönlichen Einkaufsplanung; PrepFlow steht in keiner Verbindung zu diesen Unternehmen.
* 
