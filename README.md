# 🥗 PrepFlow – Dein smarter Essens- & Einkaufsplaner

👉 **App direkt öffnen:** `https://osm1um.github.io/Prepflow/`

## ⚡ Kurz & knapp (für Lesefaule)

1. **Installieren:** Link oben im Browser öffnen → über das Menü (**Teilen `⬆️`** auf iPhone / **`⋮`** auf Android) **„Zum Home-/Startbildschirm“** wählen.
2. **Loslegen:** Erst kurz mit den Beispieldaten testen – oder unter **Profil → System** alles auf **Werkseinstellungen** setzen, eigene Vorlage wählen und in 20 Sekunden starten.
3. **Alltag:** Im Supermarkt einhändig abhaken, Mensa/Auswärts mit 1 Tipp ausblenden, wichtige Gerichte per 🔒 fixieren.
4. **Kein Haken:** Kostenlos, ohne Account, 100 % offline auf deinem Handy. *(Kassenbon-Scan & KI-Rezepte sind komplett optional.)*

---

## ✨ Was kann PrepFlow?

**PrepFlow** ist eine schlanke, kostenlose Web-App für das Smartphone, mit der du in unter 30 Sekunden deine Woche planst und im Supermarkt einhändig abhakst – **ohne Account, ohne Abo und 100 % offline nutzbar**.

* **In 20 Sekunden geplant:** Fertige Profil-Vorlagen (Alltag, Sport/Aufbau, Leicht) oder eigene Kalorien-, Protein- und Supermarkt-Ziele.
* **48+ alltagstaugliche Rezepte:** Von 5-Minuten-Gerichten über High-Protein bis Meal-Prep – alle Zutaten gibt es im normalen Supermarkt (z. B. REWE).
* **Perfekt für Uni, WG & Alltag:**
  * Frei wählbare Mahlzeiten-Slots (z. B. Mittagessen deaktivieren, wenn du in die Mensa/Kantine gehst).
  * **1-Tap „Auswärts“** für einzelne Mahlzeiten oder ganze Tage.
  * **🔒 Fixieren:** Wichtige oder schon eingekaufte Gerichte sperren, damit sie beim Neu-Mixen erhalten bleiben.
  * **Einkaufs-Zeitraum** umschalten (`Ganze Woche`, `Mo–Mi`, `Do–So`) & Liste mit einem Klick für WhatsApp kopieren.
* **Sicher vor Fehlklicks:** Wichtige Resets und „Woche neu mixen“ sind durch eine 2-Klick-Bestätigung geschützt.

---

## 📱 Installation auf dem Handy (in 10 Sekunden)

PrepFlow läuft als Progressive Web App (PWA) direkt über den Browser – ganz ohne App Store.

### 🍎 iPhone (Safari)
1. Öffne den **App-Link in Safari** *(wichtig: nicht in Chrome oder im Instagram-/WhatsApp-Browser öffnen)*.
2. Tippe unten in der Mitte auf das **Teilen-Symbol** (Quadrat mit Pfeil nach oben `⬆️`).
3. Scrolle etwas nach unten und tippe auf **„Zum Home-Bildschirm“**.
4. Tippe oben rechts auf **„Hinzufügen“** – fertig!

### 🤖 Android (Chrome)
1. Öffne den **App-Link in Chrome**.
2. Tippe oben rechts auf das **Drei-Punkte-Menü (`⋮`)**.
3. Tippe auf **„App installieren“** (oder **„Zum Startbildschirm hinzufügen“**).
4. Mit **„Installieren“** bestätigen – fertig!

### 🦊 Android (Firefox)
1. Öffne den **App-Link in Firefox**.
2. Tippe auf das **Drei-Punkte-Menü (`⋮`)** in der Adressleiste.
3. Tippe auf **„Installieren“** (oder **„Zum Startbildschirm hinzufügen“**).
4. Bestätigen – das PrepFlow-Icon erscheint direkt auf deinem Startbildschirm.

---

## 🚀 Erster Start: Ausprobieren oder direkt frisch loslegen?

Beim ersten Öffnen lädt PrepFlow ein fertiges Beispiel-Setup, damit du nicht vor einer leeren Seite stehst. Du kannst selbst entscheiden, wie du startest:

* **Option 1 – Erstmal unverbindlich ausprobieren:** Klick dich direkt durch den Wochenplan, tausche Gerichte, teste das Abhaken auf der Einkaufsliste und schau dir in Ruhe alle Funktionen an. Du kannst nichts kaputtmachen.
* **Option 2 – Direkt sauber bei Null starten:** Wenn du sofort dein eigenes Setup nutzen willst, gehe unten rechts auf **Profil → Profile & System** und tippe zweimal auf **„Werkseinstellungen“** *(oder leere dort gezielt nur den Vorrat und Wochenplan)*. Wähle danach einfach deine passende Profil-Vorlage (Alltag, Sport oder Leicht), passe deine Mahlzeiten-Slots sowie Allergien an und starte direkt mit deiner echten Woche.

---

## 🤖 Optional: KI-Funktionen aktivieren (Kassenbon-Scan & KI-Rezepte)

> **Wichtig:** PrepFlow funktioniert **zu 100 % ohne API-Key und komplett offline**.  
> Den Google-Schlüssel brauchst du **nur**, wenn du Kassenbons abfotografieren oder eigene KI-Rezepte generieren möchtest.

### 1. Kostenlosen Google Gemini API-Key holen (mit Google-Konto)
1. Öffne im Browser **[aistudio.google.com/api-keys](https://aistudio.google.com/api-keys)** und melde dich mit deinem normalen Google-Konto an.
2. Tippe auf **„API-Schlüssel erstellen“** (*Create API key*).
3. Vergib einen Namen (z. B. `PrepFlow`) und lass bei *Projekt auswählen* einfach **`Default Gemini Project`** stehen.
4. Bestätige und **kopiere den generierten Schlüssel** (beginnt mit `AIza...`).

### 2. Schlüssel in PrepFlow einpflegen
1. Öffne **PrepFlow** und gehe unten rechts auf **Profil → Einstellungen / KI**.
2. Füge deinen kopierten Schlüssel (`AIza...`) in das API-Key-Feld ein und tippe auf **Speichern**.
3. Fertig – Kassenbon-Scan und KI-Rezeptgenerator sind sofort einsatzbereit.

### 🛡️ Gut zu wissen (Kosten & Sicherheit)
* **Keine Kostenfalle:** Solange du im Google AI Studio **keine Kreditkarte / Abrechnung** hinterlegst, bleibst du automatisch im kostenlosen Tarif. Falls ein Tageslimit erreicht ist, pausiert die KI-Funktion einfach bis zum nächsten Tag – es entstehen keine Kosten.
* **Bleibt auf deinem Handy:** Dein API-Key wird ausschließlich lokal im Browser deines Geräts (`localStorage`) gespeichert und direkt zwischen deinem Handy und Google verwendet.
* **Geheim halten:** Gib deinen persönlichen Schlüssel niemals an andere weiter und poste ihn nicht öffentlich.

---

## 🔒 Datenschutz & Offline-Speicherung

* **Kein Server, kein Tracking:** Alle deine Profile, Wochenpläne, Vorräte und Einkaufslisten bleiben zu 100 % lokal auf deinem Gerät (`localStorage`).
* **Hinweis:** Wenn du in deinem Browser alle Website-Daten/Cookies löschst, werden auch deine lokal gespeicherten Pläne zurückgesetzt.2. Füge deinen kopierten Schlüssel (`AIza...`) in das API-Key-Feld ein und tippe auf **Speichern**.
3. Fertig – Kassenbon-Scan und KI-Rezeptgenerator sind sofort einsatzbereit.

### 🛡️ Gut zu wissen (Kosten & Sicherheit)
* **Keine Kostenfalle:** Solange du im Google AI Studio **keine Kreditkarte / Abrechnung** hinterlegst, bleibst du automatisch im kostenlosen Tarif. Falls ein Tageslimit erreicht ist, pausiert die KI-Funktion einfach bis zum nächsten Tag – es entstehen keine Kosten.
* **Bleibt auf deinem Handy:** Dein API-Key wird ausschließlich lokal im Browser deines Geräts (`localStorage`) gespeichert und direkt zwischen deinem Handy und Google verwendet.
* **Geheim halten:** Gib deinen persönlichen Schlüssel niemals an andere weiter und poste ihn nicht öffentlich.

---

## 🔒 Datenschutz & Offline-Speicherung

* **Kein Server, kein Tracking:** Alle deine Profile, Wochenpläne, Vorräte und Einkaufslisten bleiben zu 100 % lokal auf deinem Gerät (`localStorage`).
* **Hinweis:** Wenn du in deinem Browser alle Website-Daten/Cookies löschst, werden auch deine lokal gespeicherten Pläne zurückgesetzt.
