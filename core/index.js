import crypto from "node:crypto";
import { datenblattPaare, strukturPaare, paarZeile, istProduktSeite } from "./datenblatt.js";
import { ohneRahmen, istListenFrage, listenEintraege, mitBildantworten, mitBildtext, ohneSprachlisten, beschreibung, istPreisFrage, hatBetrag, preisZeilen } from "./liste.js";
import { abschnittVorn, DOK_BUDGET, dokAufbau, gliederung, teilfragen } from "./dokument.js";
import { TOT_GRUND, istWeich404, kennwoerter, pfadWoerter, passt, passtPfad, textGleich, pfadVarianten, sitemapLocs, besterSlug, slugWoerter, abdeckung, stamm } from "./totausweg.js";
import dns from "node:dns";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { Readable, pipeline } from "node:stream";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AsyncLocalStorage } from "node:async_hooks";
import { standardRender, pruefeAktionen, CHALLENGE_RE } from "./browser.js";
import { abrufErledigt, chromeAbruf, ladeTransport, poolGeschlossen, schliessePool } from "./transport.js";
import { standardEgress } from "./egress.js";
import { einfacheTagsErsetzen, naechste, naechsterTreffer, ohneKommentare, paare, paareErsetzen, tagsErsetzen, tagsMitAttributenErsetzen, randWeg, stellenErsetzen } from "../common/linear.js"; // Audit S12: Muster in linearer Zeit
import { erzeugeRamAblage, erzeugeFluechtig, prozessAblage } from "./ablage.js";
import { bereinigeHtml, hygiene, markiereAnweisungen, erzeugeSperre, urlSchluessel } from "./fremdtext.js";
import { erzeugeHalter, standardExitKennung } from "./transport/halten.js";
import { erzeugeWahl, ladeAusgaenge, speichereAusgaenge, ausgangsAblage, ausgaengeAusMullvad, stationErreichbar, istProxyFehler, LISTE_MAX_ALTER_MS, MULLVAD_RELAYS } from "./ausgaenge.js";
// gx-common (M9.1 Kopfprofil, M9.6 Softlocks, H3 Herkunft) direkt aus dem Nachbarordner ../gx-common (M17.1 relativ,
// Aenderungsantrag M0 vom 13.12.2026: einzige erlaubte Ausnahme vom Verbot ../-Importe; einspielen.sh bettet ein).
import { SEARXNG_ARTEN, passendeTreffer, sucheSearxng, trefferVerschmelzen } from "./suchquellen.js"; // M37
import { browserProfil, fuerHttp1, kopfzeilen, landAusExit, profilFuerLand } from "../common/kopfprofil.js";
import { seitenwerkProzess } from "./seitenwerk.js";
import { FEED_PFADE, feedEintrag, wpSlug, wpEintrag, eintragAlsSeite, CC_INDEX, CC_DATEN, ccIndizes, ccEintrag, ccZeit, warcHtml, istReddit, redlibUrl, redlibInstanzen, REDLIB_LISTE, seitenwegKandidaten } from "./wege.js";
import { IMPERSONATION } from "./transport.js";
import { softlockLesen, anmeldeSeite } from "../common/softlock.js";
import { zipEintraege, sphinxTextBloecke, sammelHtml, escHtml } from "./sammel.js";
import { herkunft, alsCacheTreffer, kontaktstufeAus, pruefeHerkunft } from "../common/herkunft.js";
import { einzelWerkzeuge, werkzeugSatz, ausgabeEnglisch, EINZEL_NAMEN } from "./werkzeuge-en.js";

export const TAG = "gx-webfetch";
export const WERKZEUG = "weblese";

// Deutsche Anführungszeichen für Zitate – als Escapes, nie wörtlich im Quelltext.
const AUF = "\u201e";
const ZU = "\u201c";

export const DEFAULTS = Object.freeze({
  enabled: true,
  agents: Object.freeze(["main"]),
  excludeAgents: Object.freeze([]),
  budgetTokens: 1200,
  maxZitate: 8,
  minZitate: 3,
  rohFallbackZeichen: 2000,
  storeMaxBytes: 524288000,
  crawlPauseMs: 0,
  // M5/UA-Naegel F3: "" = generischer Browser-UA; ein nicht-leerer String uebernimmt
  // wortgleich (resolveConfig-Stringzweig), Muell faellt warnend auf "" zurueck.
  userAgent: "",
  // M9.1: Land des Kopfprofils (Accept-Language, spaeter Zeitzone/Locale) - "DE", "SE", ...; "" = automatisch
  // (M9.3: Land des VPN-Exits aus dem Knotennamen, unbekannt -> en-US). Uebersteuert die Automatik; sprache geht vor.
  profilLand: "",
  transport: "chrome", // M9.2: "chrome" (wreq-js, Standard) | "node" (nur bewusst: Ablation, Tests)
  direktErlaubt: false,
  egressPruefung: true, // M9.3: vor direkten Abrufen lesend pruefen, ob der VPN-Tunnel (Exit-Knoten) steht
  // M9.3 Sperren abwarten: 429/503 - Retry-After exakt, sonst (429) wachsender Abstand mit Zufallsanteil;
  // wiederholungen 0..2, wartenMaxMs Kappe der Wartezeit je Aufruf (0..30000), warteFreigabeMs Browser nach Bot-Sperre.
  wiederholungen: 1,
  wartenMaxMs: 30000,
  warteFreigabeMs: 10000,
  klickSuchMs: 2000,
  testHosts: Object.freeze([]),
  zugaengeDatei: "",
  datensparen: true,
  browserProfil: Object.freeze({}),
  zuverlaessigkeitTabelle: Object.freeze({}), // H3: Host -> A..F fuer quelle_zuverlaessigkeit (Standard F)
  schriften: Object.freeze([]),
  robots: "nutzen",
  parallelProHost: 6,
  extraktorDienst: true, // dauerhafter Python-Prozess statt Start je Seite
  zitateNachRelevanz: true, // bei query und mehr Bloecken als maxZitate: die relevantesten
  dnsPin: true, // Verbindung genau zur geprueften Adresse (gegen DNS-Rebinding)
  browserSandbox: "auto", // "auto" | "an" | "aus"
  // M9.4: Browserprofil glaetten (webdriver false, Client Hints/userAgentData der Shell-Version ohne HeadlessChrome,
  // Anfragekoepfe in Chromes Form). Aus nur fuer die Ablation.
  browserGlaetten: true,
  // M10: Render-Backend "shell" (Headless-Shell, Standard) | "brave" (Brave headless aus der geprueften Ablage; fehlt
  // Brave oder stimmt die Pruefsumme nicht: klarer Grund, kein Rueckfall auf die Shell).
  browserBackend: "shell",
  browserNetz: "eigen",
  geraetKerne: 8,
  browserSteuerung: "playwright",
  // M16: Programm des Backends shell - "headless-shell" (Standard) | "chromium" (volles Playwright-Chromium im neuen
  // Headless-Modus: window.chrome, Plugins, PDF wie ein normaler Chrome; kein Rueckfall auf die Shell).
  shellArt: "headless-shell",
  webglArt: "software",
  browserMenschlich: false,
  ausgangWechsel: false,
  ausgangLand: "gleich",
  // M17.1 (Messkette): Zeitprofil je Phase (details.zeiten in ms, performance.now) - Messschalter, Standard aus. Ohne
  // Schalter bleiben Karte und details unveraendert; an aendert nur details.zeiten, nie das Verhalten.
  zeitprofil: false,
  // M17.4 (Grosser Crawl schneller; Schalter mit Ablation wie M8, altes Verhalten = {crawlFenster: false,
  // kartenParallel: 1, extraktorPool: 4}): crawlFenster = gleitendes Abruf-Fenster statt Stapel (ein freier Platz
  // startet sofort den naechsten Abruf, je Host hoechstens gleichzeitig/parallelProHost); kartenParallel = so viele
  // Karten-Extraktionen laufen der Reihe voraus (Zuschnitt und Budget bleiben in Crawl-Reihenfolge), > 1 startet zudem
  // die Extraktor-Prozesse zu Crawlbeginn vor; extraktorPool = Obergrenze aller Extraktionen eines grossen Crawls und
  // Groesse des Python-Dienst-Pools, 0 = automatisch min(4, max(2, Kerne - 1)).
  crawlFenster: true,
  kartenParallel: 4,
  extraktorPool: 8,
  // M17.4 Korrektur 2 (Tempo Live-Crawl, Schalter mit Ablation): extraktorVorwaermen = die zu Crawlbeginn
  // vorgestarteten Extraktor-Prozesse importieren trafilatura und bauen dessen Tabellen in ihrer Leerlaufzeit, bis der
  // erste Auftrag wartet (sonst je Prozess ~0,3 s mitten im Crawl; Ergebnisse gleich); startFrueh = Startseite parallel zu robots.txt
  // (nicht bei robots "beachten"), Sitemap parallel zu den ersten Abrufen, beide mit Platz im Fenster; Sitemap-Saat
  // weiter hinter den Links der Startseite (nur mit Fenster und gleichzeitig >= 2). Ablation: beide false.
  extraktorVorwaermen: true,
  startFrueh: true,
  // x10 (Standard an seit 0.29.0): crawlSpaeterSpeichern antwortet, sobald die Karten stehen, und speichert die Seiten
  // ohne Karte danach im Hintergrund (pull wartet auf einen laufenden Job).
  crawlSpaeterSpeichern: true,
  frageRang: "e5",
  frageVorstufe: true,
  modellOrdner: "",
  modellVorladen: true,
  rangThreads: 8,
  // M19.1 Tempo: Verbindungen und TLS-Sitzung des Zieltransports ueber Aufrufe halten (0 = aus), je VPN-Exit
  // getrennt, nur nach bestandener Tunnelpruefung; extraktor "rs" = rs-trafilatura (fehlt es: Trafilatura).
  verbindungenHaltenMs: 0,
  extraktor: "trafilatura",
  // M19.4 Bremse je Host (grosser Crawl mit Fenster): Fenster regelt sich nach 429/503/Sperre und Antwortzeit, hebt
  // sich ohne Signal bis bremseMax an. Ablation false = festes Fenster wie bisher.
  crawlBremse: false,
  bremseMax: 16,
  crawlTief: true,
  tiefRate: 8,
  // Crawl-Tempo 15.12.2026 (Standard 96 seit 0.29.0; 0 = aus): im grossen Lauf startet die Rate bei tiefRate und steigt ohne
  // Signal mit dem Fenster bis tiefRateMax - nur solange die Antwortzeit des Hosts nicht steigt (Median der letzten 20
  // ueber 1,5 x Ruhe-Basis bzw. +100 ms: Rate zurueck, Decke gesenkt). 429/503/Sperre halbieren wie bisher.
  tiefRateMax: 96,
  tiefFenster: 0, // Crawl-Tempo: Fenster-Decke im Anstieg (0 = bremseMax)
  // Crawl-Tempo 20.12. (Standard an seit 0.29.0): Gesamtarchiv einer Sphinx-Doku statt einzelner Seitenabrufe.
  sammelArchiv: true,
  sammelMaxAlterTage: 2, // Archiv nur, wenn hoechstens so viele Tage aelter als die Live-Seite download.html
  crawlNachfragen: false,
  nachfrageFristMin: 60,
  nachfrageMaxMB: 256,
  zeitMaxMs: 900000,
  // M19.5: Standard-Tokenbudget des Frage-Modus mit Bedeutungssuche (ohne frageBudget im Aufruf); BM25 bleibt 600.
  frageBudgetStandard: 800,
  // M22: Cross-Encoder (mmarco-mMiniLMv2, lokal, sha256-geprueft) sortiert die besten Stuecke der Bedeutungssuche
  // nach; Ausgabe dann ganze Stuecke in seiner Reihenfolge. Fehlt das Modell: Ablauf wie bisher, Grund in details.
  frageNachsortieren: true,
  // M25: Ueberblick-Zweig (Gliederung und Kernsaetze der ganzen Seite); aus = Werkzeug unveraendert.
  ueberblick: true,
  ueberblickBudget: 800,
  // M26: Suche fuer Recherche (Trefferliste, Suche mit Frage, Ausweich-SERP DuckDuckGo-Lite); aus = search unveraendert.
  sucheRecherche: true,
  frageStichworte: true,
  // M28: Archivkopien (Wayback, nur vorhandene) als letzter Weg bei Bot-Sperren; aus = kein Abruf bei archive.org wegen
  // einer Sperre (totAusweg fragt archive.org bei toten Adressen unabhaengig davon).
  archivKopien: false,
  // M28b: breite Auftraege - Budget nach Wunsch (budget) und Breite der Stichwortliste, kurze Seiten ganz, Tabellenzeilen
  // mit Spaltenkopf. Aus: Fundstellen-Auswahl unveraendert.
  frageBreit: true,
  // Runde 3 (22.12.2026): ausfuehrliche Antworten auf eine Frage an eine Einzelseite oder ein PDF - Einstieg der Seite immer
  // dabei, mehr Platz (1200, Erklaerfragen und PDFs 1600 Tokens), Seitenreihenfolge mit Ueberschriften, Preiszeilen mit
  // Tarifnamen, Bildtitel, Nachladen unfertiger Rohseiten. Braucht frageBreit. Aus: Auswahl unveraendert.
  frageAusfuehrlich: false,
  // M29: Website-Index im Arbeitsspeicher - crawl gross mit frage oder index:true behaelt die erfasste Website je
  // Gespraech (spurlos, ohne Store); website + frage/seiten/thema fragen ohne Abruf. Aus: Werkzeug unveraendert.
  websiteIndex: true,
  websiteIndexFristMin: 60,
  // Agent (Prototyp 21.12.2026): agent "<Auftrag>" + url - ein Modell bedient den Browser Schritt fuer Schritt, bis das
  // Ergebnis mit Beleg da ist. agentModell: {url, modell, schluesselUmgebung|schluesselDatei, reasoningEffort, maxTokens,
  // denkZuschlag, timeoutMs} (OpenAI-kompatibel). Aus: Parameter agent unbekannt, Werkzeug unveraendert.
  agent: false,
  agentModell: {},
  agentSchritte: 15,
  agentSekunden: 240,
  websiteIndexMaxMB: 256,
  // M36: Seitenspeicher nur im Arbeitsspeicher - store/cache/pdfs/crawl/sitzungen/index.jsonl leben im Prozess (Frist ab
  // letzter Nutzung, Obergrenze), nichts unter stateDir; Screenshot/Extraktion/OCR kurzlebig unter /dev/shm. Aus: wie vorher.
  nurArbeitsspeicher: true,
  arbeitsspeicherFristMin: 60,
  arbeitsspeicherMaxMB: 256,
  // Datenblaetter (15.12.2026): Weg 1 Merkmal/Wert-Block, Weg 2 maschinenlesbare Produktdaten, Weg 3 Aufklappen im
  // Browser. Aus: alles wie vorher.
  datenblattBlock: true,
  datenblattStruktur: false,
  datenblattAufklappen: true,
  datenblattProzent: 50,
  datenblattGezieltProzent: 15,
  // M29 (Versuch): Suche - Bing dazu, Trefferzahl mit frage, gleichzeitige Abrufe.
  // M30: Fehlerkarten mit naechstem Schritt und Fehlerart (404, leere Suche, Netzfehler).
  // M31: search ohne frage laeuft wie search + frage (die Anfrage ist die frage).
  // M32: Suche mit Frage breiter - Mindestbudget, je Quelle eine Fundstelle, Snippets der uebrigen Treffer, Wiederholung bei Netzfehler.
  sucheBreit: true,
  sucheBreitBudget: 3500,
  // M33: Block "Weitere Treffer" auch mit den Treffern jenseits der gelesenen k (bis 10, nur Suchergebnis-Ausschnitt).
  sucheBreitRest: false,
  // M34: Parameter umfang (knapp|breit|sehrbreit) an search, das Modell waehlt je Auftrag.
  sucheUmfangWahl: true,
  // M35: nach dem Vorstarten (modellVorladen) eine Probefrage an den Modell-Dienst im Hintergrund.
  modellProbefrage: true,
  // M33 (Werkzeugvergleich 20.12.2026): Gute der Antwort auf Seiten- und Website-Fragen. 0/false: alles wie vorher.
  // frageSeiteGanz: Einzelseite mit Frage bis zu so vielen Tokens ganz liefern (Jina-Stil); crawlFrageBudget: Budget
  // einer Website-Frage waechst je Seite um 100 bis zu diesem Wert; crawlSeitenwahl: erst die besten crawlSeitenK
  // Seiten waehlen (Summe ihrer besten drei Stuecke), Fundstellen zuerst aus diesen, Seitentitel im Rang und in der Ausgabe.
  frageSeiteGanz: 0,
  crawlFrageBudget: 3500,
  crawlSeitenwahl: true,
  crawlSeitenK: 4,
  sucheAlsFrage: true,
  fehlerHinweise: true,
  ersatzSuche: false,
  // Gesperrte Seiten (15.12.2026): bei Zugangsschutz (Captcha, Bot-Sperre, 401/403/429) eine gleichwertige oeffentliche
  // Seite per Suche lesen (gekennzeichnet) bzw. den Suchausschnitt nennen. Nie umgehen. Aus: alles wie vorher.
  sperrAusweg: false,
  // Tote Adressen (21.12.2026): bei 404/410, toter Domain oder weicher 404 den gesuchten Inhalt trotzdem liefern -
  // Pfadvarianten, Archivtitel wiederfinden (umgezogen), Archivkopie, Sitemap, gepruefte Suche; ersetzt dann ersatzSuche.
  totAusweg: false,
  sucheBing: false,
  sucheBingAusweich: false,
  // M37: eigene SearXNG-Instanz (nur Loopback/privates Netz) als weitere Quelle: ausweich | dazu | zuerst; suchePruefung =
  // Treffer aus SearXNG und Bing muessen zur Anfrage passen (Bing liefert ohne Kekse oft nur Seiten zum ersten Wort).
  searxngUrl: "",
  sucheSearxng: "ausweich",
  suchePruefung: false,
  sucheFrageK: 6,
  sucheParallel: 4,
  // Schlankes Schema (15.12.2026): kurze Beschreibung, seltene Feineinstellungen nur namentlich; Aufrufe unveraendert
  // gueltig, JSON-Text fuer schema/aktionen/pfad* wird gelesen. Aus: Werkzeug bytegleich.
  schemaSchlank: true,
  // M32 Fremdtext-Schutz (15.12.2026): verborgene Anweisungen entfernen, unsichtbare Zeichen/Strukturtokens/Marken
  // entschaerfen, Anweisungen an KI kennzeichnen, Adressen daraus sperren; pdf aus dem Anhangordner. Aus: bytegleich.
  fremdVerborgen: true,
  fremdHygiene: true,
  fremdAnweisungen: true,
  fremdAbrufSperre: true,
  pdfAnhaenge: true,
  // 0.29.0 Sammelschalter: die vier Ausweichwege mit weiterem Fremdkontakt (archivKopien: archive.org; ersatzSuche,
  // sperrAusweg: Suche beim Lesen einer URL; sucheBingAusweich: Bing). Standard aus (Datenschutz); Altnamen gehen vor.
  ausweichen: false,
  // Tempo 21.12.2026 (Versuch, Standard aus): frageVorbetten = bei crawl mit frage bettet der Modell-Dienst die Stuecke jeder
  // neuen Seite schon waehrend des Crawls ein (nach der Vorstufe beste zuerst); die Frage danach findet sie im Zwischenspeicher.
  frageVorbetten: false,
  // Tempo 21.12.2026 (Versuch, Standard aus): archivParallel = bei Bot-Sperre holt archivKopien die Wayback-Kopie schon nach
  // archivVorlaufMs neben dem Browser (gemessen: Archiv ~9 s, Browser-Freigabe ~11 s nacheinander).
  archivParallel: false,
  archivVorlaufMs: 3000,
  kopfOhneGeste: false,
  braveScharf: false,
  tagesKekse: false,
  offeneWege: false,
  redlib: false,
  redlibInstanzen: Object.freeze([]),
  sperrStationen: 0,
});
const SPERR_GRUND = "Adresse stammt aus einer Anweisung einer Webseite (Prompt-Injection-Verdacht) \u2013 nicht abrufen; der Nutzer kann sie selbst \u00f6ffnen";
const ANHANG_ORDNER = path.join(os.homedir(), ".openclaw", "media", "inbound");
const ANHANG_NUR = "pdf: lokale Datei nur aus dem Anhangordner (~/.openclaw/media/inbound)";
/** M19.3 L4: Kennung "Einzelseite mit frage" in den Parametern (Symbol, nie von aussen setzbar). */
const FRAGE_EINZEL = Symbol("frageEinzelseite");
/** M25: Kennung "Einzelseite mit ueberblick" (Symbol, nie von aussen setzbar). */
const UEBERBLICK_EINZEL = Symbol("ueberblickEinzelseite");
/** M26: Kennung "Trefferseite einer Suche mit Frage" (keine llms.txt-Rettung). */
const SUCHE_FRAGE = Symbol("sucheFrage");
const OHNE_ARCHIV = Symbol("ohneArchiv"); // Seitenweg-Kandidat: keine Wayback-Abfrage (Review K1 21.12.)
/** M26 K2: URLs, fuer die frageAntwort nur den frischen Volltext nutzt (Set, nie von aussen setzbar). */
const NUR_VOLLTEXT = Symbol("nurVolltext");
/** M32: Trefferliste einer Suche mit Frage (Breite ueber Quellen, Snippets nicht gelesener Treffer). */
const SUCHE_BREIT = Symbol("sucheBreit");
const DOK_FRAGE = Symbol("dokFrage"); // 22.12.2026: Dokument (PDF/DOCX per URL) mit Frage - Volltext fuer den Frage-Modus merken
/** M34: Umfang einer Suche mit Frage {breit, budget, umfang} (Symbol). */
const SUCHE_UMFANG = Symbol("sucheUmfang");
/** M29: Ersatzseiten-Suche laeuft (keine zweite Ersatzsuche) bzw. interne Trefferliste. */
const ERSATZ = Symbol("ersatz");
const ERSATZ_LISTE = Symbol("ersatzListe");
/** Gesperrte Seiten: Ausweg-Suche laeuft (kein zweiter Ausweg, keine Ersatzsuche darin). */
const AUSWEG = Symbol("ausweg");
/** Tote Adressen: Endadresse einer Karte nach Weiterleitungen (nicht aufzaehlbar). */
const END_URL = Symbol("endUrl");
/** Tote Adressen: Seitentitel einer Karte (nicht aufzaehlbar, ueberlebt die Frage-Antwort). */
const KARTEN_TITEL = Symbol("kartenTitel");
/** Tote Adressen: Endadresse und Titel nicht aufzaehlbar von einer Karte auf ihre Ableitung uebertragen. */
function markenUebernehmen(ziel, quelle) {
  for (const k of [END_URL, KARTEN_TITEL]) if (quelle && quelle[k] !== undefined && ziel) Object.defineProperty(ziel, k, { value: quelle[k], enumerable: false });
  return ziel;
}
/** M28: Kopfzeilen einer Antwort aus einer Archivkopie (leer ohne Archiv). */
function archivKopf(a) {
  return a && a.quelle === "wayback"
    ? "Archivkopie (Wayback Machine, archive.org) vom " + a.zeitpunkt.slice(0, 10) + " " + a.zeitpunkt.slice(11, 16) + " UTC - Original gesperrt (" + a.sperre + "); Stand kann veraltet sein\nQuelle: " + a.url + "\n"
    : "";
}
/** M27: Kennung "frage stammt aus query" (Symbol). */
const AUS_QUERY = Symbol("ausQuery");
export const AGENT_ROH = Symbol("agentRoh"); // Messskripte: Rohtext des Modells je Zug ins Protokoll
/** M23: Nummer eines Frage-Aufrufs (Roh- und Renderfassung desselben Aufrufs vereinen, nie ueber Aufrufe hinweg). */
const FRAGE_AUFRUF = Symbol("frageAufruf");
let frageAufrufNr = 0;
/** M19.1: erlaubte Werte der Enum-Schalter des Frage-Modus und des Extraktors. */
export const FRAGE_RAENGE = Object.freeze(["e5", "bm25"]);
export const EXTRAKTOREN = Object.freeze(["trafilatura", "rs"]);
/** 0.29.0: Schalter, die das Manifest zeigt; alle anderen DEFAULTS-Namen sind Altnamen (angenommen, nicht beworben). */
export const OEFFENTLICHE_SCHALTER = Object.freeze(["enabled", "agents", "excludeAgents", "budgetTokens", "storeMaxBytes", "userAgent", "profilLand", "direktErlaubt", "egressPruefung", "zugaengeDatei", "datensparen", "nurArbeitsspeicher", "browserProfil", "schriften", "robots", "zuverlaessigkeitTabelle", "browserBackend", "browserSteuerung", "webglArt", "ausgangWechsel", "ausgangLand", "browserMenschlich", "frageRang", "modellOrdner", "modellVorladen", "extraktor", "ausweichen"]);
// crawlPauseMs ist nur Aufrufparameter (stand nie im Manifest) und bleibt daher draussen.
export const ALTNAMEN = Object.freeze(Object.keys(DEFAULTS).filter((k) => !OEFFENTLICHE_SCHALTER.includes(k) && k !== "crawlPauseMs"));
/** 0.29.0: Altnamen, deren Standard der Sammelschalter ausweichen setzt (ausdruecklich gesetzt gehen sie vor). */
export const AUSWEICH_SCHALTER = Object.freeze(["archivKopien", "ersatzSuche", "sperrAusweg", "sucheBingAusweich"]);
/** M10: erlaubte Render-Backends (Manifest-enum). */
export const BROWSER_BACKENDS = Object.freeze(["shell", "brave"]);
/** M16: erlaubte Steuerbibliotheken und Shell-Arten (Manifest-enum). */
export const BROWSER_STEUERUNGEN = Object.freeze(["playwright", "patchright"]);
export const SHELL_ARTEN = Object.freeze(["headless-shell", "chromium"]);
export const WEBGL_ARTEN = Object.freeze(["software", "gpu"]); // M20.2
export const AUSGANG_LAENDER = Object.freeze(["gleich", "alle"]); // M21

// Klemmbereiche je Zahlenschalter (resolveConfig), EnumPruefung ueber mode unten.
// M2/F-5: Untergrenze storeMaxBytes von 10 MB auf 1 KB gesenkt, damit ein kleiner
// konfigurierter Wert (z. B. 3000 fuer Tests/Demos) tatsaechlich durchkommt und die
// FIFO-Vertreibung erzwingt. Kein eingefrorener M0-/M1-Test nagelt die alte Untergrenze
// fest (geprueft 18.11.2026: m0-abnahme nagelt nur DEFAULTS 524288000 und budgetTokens).
const INT_RANGES = {
  agentSchritte: [1, 40],
  agentSekunden: [20, 900],
  datenblattProzent: [10, 90],
  datenblattGezieltProzent: [0, 90],
  budgetTokens: [200, 6000],
  ueberblickBudget: [200, 6000], // M25
  sucheBreitBudget: [400, 4000], // M32
  frageSeiteGanz: [0, 12000], // M33
  crawlFrageBudget: [0, 4000], // M33
  crawlSeitenK: [1, 10], // M33
  sucheFrageK: [1, 8], // M29
  sucheParallel: [1, 8], // M29
  maxZitate: [1, 8],
  minZitate: [1, 8],
  rohFallbackZeichen: [100, 20000],
  storeMaxBytes: [1024, 10737418240],
  crawlPauseMs: [0, 5000],
  parallelProHost: [1, 16],
  wiederholungen: [0, 2],
  wartenMaxMs: [0, 30000],
  warteFreigabeMs: [0, 30000],
  archivVorlaufMs: [0, 30000], // Tempo 21.12.
  sperrStationen: [0, 6], // Bot-Schutz 21.12.
  klickSuchMs: [0, 10000], // Kappe = SCHRITT_MAX_MS in browser.js (Ablationswert 10000 = altes Verhalten)
  geraetKerne: [0, 64],
  kartenParallel: [1, 16], // M17.4
  extraktorPool: [0, 16], // M17.4: 0 = automatisch
  rangThreads: [1, 16], // M19.1
  verbindungenHaltenMs: [0, 120000], // M19.1
  bremseMax: [1, 32], // M19.4
  tiefRate: [0, 100], // M18
  tiefRateMax: [0, 200], // Crawl-Tempo 15.12.
  tiefFenster: [0, 32], // Crawl-Tempo 20.12.
  nachfrageFristMin: [1, 720], // Crawl-Tempo 20.12.
  sammelMaxAlterTage: [0, 365], // Crawl-Tempo 20.12.
  nachfrageMaxMB: [1, 2048], // Crawl-Tempo 20.12.
  zeitMaxMs: [10000, 7200000], // M18
  frageBudgetStandard: [50, 4000], // M19.5
  websiteIndexFristMin: [5, 720], // M29
  websiteIndexMaxMB: [1, 2048], // M29
  arbeitsspeicherFristMin: [5, 720], // M36
  arbeitsspeicherMaxMB: [1, 2048], // M36
};

// M9.3: Zustand eines Werkzeugaufrufs (Kontaktstufe, Land aus dem Exit, Restbudget fuers Warten) - je Aufruf, auch
// bei gleichzeitigen Aufrufen derselben Instanz.
const AUFRUF = new AsyncLocalStorage();
// M17.4: Kontext eines grossen Crawls - Extraktions-Pool mit Vorab-Vorrat (extrahiere) und Netzplatz im Abruf-Fenster
// (netz) fuer Render/llms.txt-Rettung waehrend des Zuschnitts. Ausserhalb eines grossen Crawls leer.
const KRAWL = new AsyncLocalStorage();
// M19.4 K1: je Seitenabruf eines grossen Crawls mit Bremse - Generation beim Start (einmal halbieren je Generation) und
// ob der Abruf ein Signal hatte (dann nicht in Basis/Langsam-Pruefung).
const KRAWL_ABRUF = new AsyncLocalStorage();

// M18: Kappen des tiefen Crawls (crawlTief) und Rueckstau der Hintergrund-Speicherung im grossen Lauf.
const TIEF_SEITEN_MAX = 10000;
const START_FRIST_MS = 6000; // Erstcrawl 21.12.: erste Frist der Startseite ueber eine Station (danach Stationswechsel)
const SAMMEL_WARTE_MS = 4000; // Crawl-Tempo 20.12.: so lange wartet der erste Abruf hoechstens auf das Gesamtarchiv
const TIEF_FRAGE_SEITEN_MAX = 2000; // frage: Volltexte aller Seiten bleiben bis zur Rangfolge im Speicher
const TIEF_SITEMAP_MAX = 100000;
const TIEF_RUECKSTAU = 64;
const TIEF_AUSGELASSEN = Symbol("tiefAusgelassen"); // Wiederholung nach Ablauf von zeitMaxMs: nicht gesendet
const TIEF_RATE_MIN = 0.5; // Anfragen/s, Untergrenze der gebremsten Rate (hoechstens die bestellte Rate)
const TIEF_RATE_RUHE_MS = 30000; // M18 Korrektur 1 (H2): so lange ohne Aenderung, bis die Rate allein wieder steigt
const FRAGE_STUECKE_MAX = 4000; // so viele Stuecke bewertet die Bedeutungssuche je Aufruf

/** M18 Korrektur 1 (H1): Menge von Zeichenketten als 53-Bit-Hashes (zwei 32-Bit-Mischungen mit verschiedenen Faktoren). */
class HashMenge {
  constructor(anfang = []) { this.m = new Set(); for (const x of anfang) this.add(x); }
  static h(t) {
    let a = 0x811c9dc5;
    let b = 0x2f6b9d27;
    for (let i = 0; i < t.length; i += 1) {
      const c = t.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x5bd1e995);
      b ^= b >>> 15;
    }
    return (a >>> 0) * 2097152 + ((b >>> 0) & 0x1fffff);
  }
  has(t) { return this.m.has(HashMenge.h(t)); }
  add(t) { this.m.add(HashMenge.h(t)); return this; }
}

/** M18 T5: Warteschlange ohne O(n)-Entnahme (Kopfzeiger); push/shift/splice(0, n) wie bei einem Array. */
class Fifo {
  constructor(anfang = []) { this.a = anfang; this.k = 0; }
  get length() { return this.a.length - this.k; }
  push(x) { this.a.push(x); }
  shift() {
    if (this.k >= this.a.length) return undefined;
    const x = this.a[this.k];
    this.a[this.k] = undefined;
    this.k += 1;
    if (this.k >= 1024 && this.k * 2 >= this.a.length) { this.a = this.a.slice(this.k); this.k = 0; }
    return x;
  }
  splice(von, n) { // nur von 0 (Entnahme vorn), wie im Crawl benutzt
    const out = [];
    while (out.length < n && this.length > 0) out.push(this.shift());
    return out;
  }
}

/** M18 T5: Halde des frage-geleiteten Crawls - hoechster Vorrang zuerst, bei Gleichstand Einreihreihenfolge; dieselbe
 *  Entnahmereihenfolge wie das fruehere Einsortieren in ein Array (ohne Vorrang zaehlt -1, wie dort). */
class Halde extends Fifo {
  constructor(anfang = []) { super([]); this.n = 0; for (const x of anfang) this.push(x); }
  get length() { return this.a.length; }
  vor(x, y) {
    const vx = x.v.vorrang ?? -1;
    const vy = y.v.vorrang ?? -1;
    return vx > vy || (vx === vy && x.n < y.n);
  }
  push(v) {
    const a = this.a;
    a.push({ v, n: this.n++ });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.vor(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  shift() {
    const a = this.a;
    if (a.length === 0) return undefined;
    const kopf = a[0].v;
    const letzt = a.pop();
    if (a.length > 0) {
      a[0] = letzt;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.vor(a[l], a[m])) m = l;
        if (r < a.length && this.vor(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return kopf;
  }
}
/** M17.4: wirksame Groesse des Extraktor-Pools (0 = automatisch min(4, max(2, Kerne - 1))). */
export const extraktorPoolWirksam = (n) => (Number.isInteger(n) && n > 0 ? n : Math.min(4, Math.max(2, os.availableParallelism() - 1)));
// M17.1 Zeitprofil (Messschalter zeitprofil): Konto der Phasen dieses Aufrufs im AUFRUF-Kontext. Ohne Schalter gibt es
// kein Konto - dann misst nichts und gemessen() ruft fn unveraendert.
const zeitKonto = () => { const a = AUFRUF.getStore(); return a && a.zeiten ? a.zeiten : null; };
const uhr = (z) => (z ? performance.now() : 0);
const buche = (z, phase, t0) => { if (z) z[phase] = (z[phase] || 0) + (performance.now() - t0); };
async function gemessen(phase, fn) {
  const z = zeitKonto();
  if (!z) return fn();
  const t0 = performance.now();
  try { return await fn(); } finally { buche(z, phase, t0); }
}
function gemessenSync(phase, fn) {
  const z = zeitKonto();
  if (!z) return fn();
  const t0 = performance.now();
  try { return fn(); } finally { buche(z, phase, t0); }
}
const zeitenGerundet = (z) => Object.fromEntries(Object.entries(z).map(([k, v]) => [k, Math.round(v * 10) / 10]));
const RUECKZUG_MS = 2000; // 429 ohne Retry-After: 2 s, 4 s (je + 0..50 % Zufall)
const imTestlauf = () => typeof process.env.NODE_TEST_CONTEXT === "string" && process.env.NODE_TEST_CONTEXT !== "";

const FETCH_TIMEOUT_MS = 15000;
const DOK_FRIST_MS = 40000; // Frage an ein PDF: mehrere MB von langsamen Servern (3,3 MB in 11 bis 20 s gemessen)
const FETCH_MAX_BYTES = 2 * 1024 * 1024; // 2 MB Kappe fuer die Antwort
const SEITE_MAX_BYTES = 8 * 1024 * 1024; // Guete 21.12.2026: Seiten im Kern bis 8 MB (RFC 9293 hat 2,2 MB, grosse Wikipedia-Artikel 2-3 MB)
const DOK_MAX_BYTES = 32 * 1024 * 1024; // PDF/DOCX (pdf:), gleich OCR_MAX_DATEI_BYTES
const EXTRACT_TIMEOUT_MS = 20000; // Python-Kill nach 20 s
const LLMS_TIMEOUT_MS = 8000; // M5.2 Rettungsleine: llms.txt ist Best-Effort, kurz halten
const UA_GENERISCH = browserProfil().userAgent;
// M9.1: zstd bietet die Abrufschicht nur an, wenn diese Node-Laufzeit es entpacken kann (Node >= 22.15/23.8).
const ZSTD = typeof zlib.createZstdDecompress === "function";
// M2 Cache: Die stateDir-Datei pro URL traegt sha256 der gelieferten HTML plus
// Schmal-Karte. Zusaetzlich liegt bei kleinen Lieferungen eine Rohtext-Kopie bei
// (harte Byte-Kappe); nur mit vollstaendiger Kopie ist der sha-Vergleich beim zweiten
// Aufruf ohne Neufetch moeglich. Eine uebergrosse Lieferung (Kopie faellt aus) gilt
// nicht als cachefaehig und wird beim naechsten Aufruf neu geholt und gebaut.
const CACHE_HTML_KOPIE_BYTES = 512;
// M3/REV-F-1: Realgroessenschwelle. HTML in (COPY_BYTES, REALGROESSE] erhaelt weder
// Kopie noch Vollkarte (alter M2-Stand: Cache greift dort nie - kein eingefrorener Test
// erwartet dort einen Treffer, z. B. M2-cache (b) mit 517 B). Ueber REALGROESSE traegt
// der Entry die VOLLE Karte (sha256 der gelieferten HTML); der zweite Aufruf holt erneut
// und liefert bei sha-Gleichheit die Vollkarte ohne neuen extract (REV-F-1).
const CACHE_REALGROESSE_BYTES = 5 * 1024;
// M1-Kalibrierung (17./18.11.2026): Die Ein-Faktor-Heuristik (3,8) ist fuer deutsches
// Kartenmaterial unbrauchbar - die echten vLLM-Zahlen der Goldenproben streuen ueber
// 2,13-4,54 Zeichen/Token. Deshalb Klassenheuristik mit AUSSCHLIESSLICH positiven
// Gewichten (dadurch ist die Monotonie "kuerzerer Praefix zaehlt nie mehr" automatisch
// erfuellt). Gegen test/fixtures/korpus/token-golden.json nachgemessen (10 Proben,
// usage.prompt_tokens aus /v1/completions; /tokenize fehlt in diesem vLLM-Build):
// groesste Abweichung 29,7 Prozent, Median 24,4 Prozent - Vertragstest: +/-35 Prozent.
// Buchstabenwert: kalibriert auf 1,10/3,6 statt des urspruenglich angesetzten 1,2/3,6;
// mit 1,2 ueberschaetzte die Probe "englisch" um 40,5 Prozent und fiel aus der Toleranz.
const GEWICHT_BUCHSTABEN = 1.1 / 3.6; // lateinische Buchstaben inkl. Umlaute und ss
const GEWICHT_ZIFFERN = 1.4 * 0.45; // Ziffern 0-9
const GEWICHT_UEBRIGE = 0.3 * 0.5; // alle anderen Zeichen inkl. Whitespace
// Umlaute und ss als Codepoints (U+00C4, U+00D6, U+00DC, U+00E4, U+00F6, U+00FC, U+00DF);
// explizite Liste statt Bereichsvergleich, damit Multiplikations-/Divisionszeichen nicht
// als Buchstaben zaehlen. ASCII-Buchstaben werden unten ueber Bereiche erkannt.
const BUCHSTABEN_EXTRA = new Set([196, 214, 220, 228, 246, 252, 223]);

// M1 Boilerplate-Filter (M0-Gelerntes: der Newsletter-/Social-Block der WP-Seite stand
// als Zitat in der Karte). Bloecke, die einen dieser Marker (lowercase-Vergleich) tragen,
// scheiden als ZITATQUELLE aus; im pull-Volltext bleiben sie unveraendert erhalten.
const BOILERPLATE_MARKER = Object.freeze([
  "anmelden",
  "facebook",
  "instagram",
  "tiktok",
  "whatsapp",
  "socialen",
  "sozialen medien",
  "newsletter",
  "anmeldung",
  "werbevereinbarung",
]);

/**
 * M1-Zitatquelle: darf ein Block woertlich als Zitat in die Karte? Zwei Gründe nein:
 *  - Boilerplate (Newsletter-/Social-Block): der Auszug enthaelt ihn, zitiert soll er
 *    nie werden (M0-Gelerntes). Im pull-Volltext bleibt er unveraendert stehen.
 *  - Zeilenumbrüche: die Zitatzeile ist eine Zeile; nach dem Umbruch waere der
 *    Zitatskern nicht mehr Zeichen fuer Zeichen der Blocktext (Woertlichkeit ===).
 * Deutsche Anführungszeichen im Block sind ausdricklich ERLAUBT (M0-Fund F7, O-Ton):
 * sie laufen unveraendert durch, es wird nichts escapet oder saniert.
 */
function istZitatQuelle(text) {
  if (/[\r\n]/.test(text)) return false;
  const unten = text.toLowerCase();
  return !BOILERPLATE_MARKER.some((marker) => unten.includes(marker));
}

const PAYWALL_MARKER = Object.freeze([
  "abonnent",
  "abonnier",
  "freischalt",
  "bezahlartikel",
  "bezahltext",
  "bezahlinhalt",
  "paywall",
  "subscribers",
  "subscribe to read",
]);

/** M5.3: Welche Paywall-Marker kommen im Text vor? Fundliste in Markerreihenfolge, [] wenn keine. */
function paywallFund(text) {
  if (typeof text !== "string") return [];
  const fund = PAYWALL_MARKER.filter((marker) => text.toLowerCase().includes(marker));
  if (fund.length === 0) return fund;
  // M23: nur sichtbarer Text zaehlt - Marker in Skripten/JSON (Discourse: "campaign_subscribers" in den Seiten-Einstellungen)
  // sind keine Wand-Sprache.
  const sichtbar = paareErsetzen(text, "script|style|template", " ").toLowerCase();
  return fund.filter((marker) => sichtbar.includes(marker));
}

// ---------- M6.5: JS-Bruecke - Grund-Anhebung bei SPA-Leerhuelle ----------
// Scheitert der Kartenpfad an "zu wenige verwertbare Absaetze", ist das bei einer
// Single-Page-App kein Content-Problem, sondern ein Ausfuehrungsproblem: der Text
// haengt in JavaScript, das Trafilatura nicht ausfuehrt. Der Grund hebt dann auf den
// exakten String 'js-erforderlich' (Vorbild: 'ocr-erforderlich' im Dokumentpfad).
// Ausloesung NUR in diesem Zweig - HTTP-Fehler, fetch-verweigert, Extraktor-Wurf,
// Zaehler-Defekt und pull bleiben ausgeschlossen (M5.2-Vertrag, Naegel J12).
// Bedingungen (SONDEN-Vertrag, eingefroren in test/fixtures/m6/js/sonden-js.json
// sha256 0d2ffa56, Elternarbeit 22.11.2026): (b) echtes script-Tag im gelieferten
// HTML - Test /<script[\s>]/i; </script>, <noscript> und das nackte Wort script
// treffen NICHT (Noscript-Faelfalle); (c) sichtbarer Text streng unter 80 Woertern
// (79 loest aus, 80 nicht - Grenznaegel J10). Sichtbarer Text: geliefertes HTML ohne
// <script>- und <style>-Block inklusive Inhalt, dann alle Tags zu Leerzeichen;
// Woerter = Whitespace-Tokens mit mindestens einem Buchstaben (inkl. Umlaute/ss) oder
// einer Ziffer. Die Rettungsleine laeuft wie gehabt VORHER mit dem Ursprungsgrund
// (Rangfolge-Nagel J1); Paywall-Felder bleiben unberuehrt (J13).
const JS_MARKER_RE = /<script[\s>]/i;
const JS_WOERTER_GRENZE = 80; // strikt: w < 80
const JS_WORT_RE = /[A-Za-z\u00C4\u00D6\u00DC\u00E4\u00F6\u00FC\u00DF0-9]/;

/** Sichtbare Woerter des gelieferten HTML (Definition siehe Kommentar oben). */
function zaehleSichtbareWoerter(html) {
  const text = tagsErsetzen(paareErsetzen(paareErsetzen(html, "script", " ", { wortgrenze: false }), "style", " ", { wortgrenze: false }), " ");
  let n = 0;
  for (const token of text.split(/\s+/)) {
    if (JS_WORT_RE.test(token)) n += 1;
  }
  return n;
}

/**
 * Erstcrawl 21.12.: dasselbe Urteil wie zaehleSichtbareWoerter(html) < grenze, aber meist nur am Seitenanfang gezaehlt
 * (gemessen: 1,2 ms je MDN-Seite im Hauptthread, bei 300 Seiten 0,37 s). Der Anfang wird mit "</script></style>>"
 * abgeschlossen: ein offener Block bzw. Tag am Schnitt faellt dann weg, wie im ganzen HTML oder mehr; ein Wort am
 * Schnitt zaehlt hoechstens einmal. So ist die Zahl im Anfang nie groesser als im ganzen HTML - erreicht sie die
 * Grenze, gilt das auch fuer das Ganze. Sonst zaehlt die Funktion wie bisher das ganze HTML.
 */
const WOERTER_ANFANG = [16384, 131072];
function wenigerSichtbareWoerter(html, grenze) {
  for (const l of WOERTER_ANFANG) {
    if (html.length <= l) break;
    if (zaehleSichtbareWoerter(html.slice(0, l) + "</script></style>>") >= grenze) return false;
  }
  return zaehleSichtbareWoerter(html) < grenze;
}
export const _wenigerSichtbareWoerter = wenigerSichtbareWoerter; // Naegel (Erstcrawl 21.12.)
export const _zaehleSichtbareWoerter = zaehleSichtbareWoerter;

// v0.2.0 (fix 3, Review P2-4): Fehlerkarten trugen bis zu 2000 Zeichen rohes HTML
// (77 % Tags). Der Rohling ist jetzt sichtbarer Text: script/style/Kommentare weg,
// Tags zu Leerraum, Entities entwertet, Whitespace gefaltet, hart <= ROHLING_MAX_ZEICHEN
// (cfg.rohFallbackZeichen kann nur weiter senken).
const ROHLING_MAX_ZEICHEN = 300;
// Listenkarte (Cloud-Vergleich 30.11.): ab so vielen Listenzeilen traegt eine Seite aus Kacheln
// oder Eintraegen die Karte; kuerzere Zeilen als LISTE_MIN_ZEICHEN sind Rauschen ("$52" bleibt am Namen nicht dran).
const LISTE_MIN_ZEILEN = 6;
const LISTE_MAX_ZEILEN = 40;
const LISTE_MIN_ZEICHEN = 3;
function rohlingText(html) {
  if (typeof html !== "string" || !html) return "";
  return tagsErsetzen(paareErsetzen(ohneKommentare(html, " "), "script|style|noscript|template|svg", " "), " ")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return " "; } })
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch { return " "; } })
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Runde 3: Google und YouTube leiten Besucher aus der EU ohne diesen Keks auf eine Einwilligungsseite um. "SOCS=CAI" ist
// die Antwort "Alle ablehnen" (keine Kennung, fuer alle gleich) - dieselbe Wahl, die der Knopf auf der Seite setzt.
const EINWILLIGUNG_HOST = /(?:^|\.)(?:youtube\.com|google\.(?:com|de|at|ch|fr|it|es|nl|pl|co\.uk))(?::\d+)?$/i;
const EINWILLIGUNG_KEKS = Object.freeze({ name: "SOCS", value: "CAI" });

/** Trifft die JS-Bruecken-Heuristik auf dieses gelieferte HTML zu? */
function jsLeerpuelle(html) {
  if (typeof html !== "string" || html.length === 0) return false;
  if (!JS_MARKER_RE.test(html)) return false;
  return wenigerSichtbareWoerter(html, JS_WOERTER_GRENZE);
}
// ---------- M3: Haertung - SSRF-Guard, Redirect-Kontrolle, MIME, Secrets, Python ----------
// Alle fuenf Exporte werfen nie nach aussen (Vertrag aus test/m3-abnahme.test.mjs).
// Geltung: nur der WEB-Pfad (standardFetchHtml / createWeblese). Der Loopback-Guard
// des --live-Tokenpfads in mess/korpus.mjs bleibt davon unberuehrt (vLLM-Gegenstelle).

/**
 * Dezimal-/Hex-IPv4 (2130706433, 0x7f000001) VOR dem Hostabgleich in die
 * Punktnotation normalisieren. new URL() tut das bereits (WHATWG-IPv4-Parser) - der
 * Schritt bleibt explizit, damit die Normalisierung kodiert und pruefbar ist.
 * Ungueltige Zahlenform -> null (Aufrufer meldet 'format').
 */
function ipv4Normalisieren(host) {
  let n = null;
  if (/^0[xX][0-9a-fA-F]+$/.test(host)) n = parseInt(host, 16);
  else if (/^[0-9]+$/.test(host)) n = Number(host);
  else if (/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(host)) {
    const t = host.split(".").map(Number);
    if (t.some((x) => x > 255)) return null;
    return t.join(".");
  } else return host; // kein Zahlenhost: Name bleibt Name
  if (!Number.isFinite(n) || n < 0 || n > 0xffffffff) return null;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}

/** IPv4-Regeln nach M3-Vertrag; erwartet Punktnotation. null = erlaubt. */
function ipv4Grund(vier) {
  const [a, b, c] = vier.split(".").map(Number);
  if (a === 127 || a === 0) return "schleife"; // 127/8 und 0/8 (inkl. 0.0.0.0)
  if (a === 169 && b === 254) return "link-lokal";
  if (a === 10) return "privat";
  if (a === 172 && b >= 16 && b <= 31) return "privat"; // 172.32.0.1 liegt ERLAUBT davor
  if (a === 192 && b === 168) return "privat";
  if (a === 192 && b === 0 && c === 0) return "privat"; // 192.0.0.0/24, IETF-Sondernetz (Audit 3, D12)
  // v0.2.0 (fix 2, Review P1-3): CGNAT/Tailscale 100.64/10, Benchmark-Netz 198.18/15,
  // Multicast 224/4 und reserviert 240/4 (inkl. Broadcast) sind keine oeffentlichen Ziele.
  if (a === 100 && b >= 64 && b <= 127) return "privat";
  if (a === 198 && (b === 18 || b === 19)) return "privat";
  if (a >= 224) return "privat";
  return null;
}

/** v0.2.0 (fix 2): IPv6-Literal in 8 Gruppen (Zahlen) zerlegen; null bei Unform. */
function v6Gruppen(v) {
  try {
    let text = String(v).toLowerCase();
    // eingebettete Punkt-IPv4 am Ende in zwei Hex-Gruppen wandeln
    const pm = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
    if (pm) {
      const t = pm[1].split(".").map(Number);
      if (t.some((x) => x > 255)) return null;
      text = text.slice(0, -pm[1].length) + ((t[0] << 8) | t[1]).toString(16) + ":" + ((t[2] << 8) | t[3]).toString(16);
    }
    const teile = text.split("::");
    if (teile.length > 2) return null;
    const links = teile[0] ? teile[0].split(":") : [];
    const rechts = teile.length === 2 && teile[1] ? teile[1].split(":") : [];
    const fehlt = 8 - links.length - rechts.length;
    if (teile.length === 1 && fehlt !== 0) return null;
    if (fehlt < 0) return null;
    const alle = [...links, ...Array(teile.length === 2 ? fehlt : 0).fill("0"), ...rechts];
    const zahlen = alle.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
    return zahlen.length === 8 && zahlen.every(Number.isFinite) ? zahlen : null;
  } catch {
    return null;
  }
}
const v4AusGruppen = (hi, lo) => [(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255].join(".");

/**
 * M4.1/F-R3 helper: extracted from the tail of an IPv6 literal the IPv4 as dotted quad.
 * Accepts the dotted form ('192.168.1.1', double hold - new URL() normalizes per WHATWG
 * to hex pairs) and the hex-pair form ('c0a8:101'); a single group counts as the
 * low word ('1' -> 0.0.0.1). Used by both the mapped form ('::ffff:') and the
 * IPv4-compatible form ('::'). Any other shape -> null (no rejection, no throw).
 */
function v4AusSchwanz(rest) {
  let vier = null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(rest)) {
    vier = ipv4Normalisieren(rest);
  } else {
    const gruppen = rest.split(":");
    if (gruppen.length === 1) gruppen.unshift("0"); // Einzelgruppe = Low-Wort
    if (gruppen.length === 2) {
      const hi = parseInt(gruppen[0], 16);
      const lo = parseInt(gruppen[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo) && hi >= 0 && hi <= 0xffff && lo >= 0 && lo <= 0xffff) {
        vier = [(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255].join(".");
      }
    }
  }
  return vier && /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(vier) ? vier : null;
}

/**
 * Vertrag 1: SSRF-Guard fuer den WEB-Pfad. Kein Werfen; Ergebnis {ok:true} oder
 * {ok:false, grund} mit Stichwort protokoll|schleife|link-lokal|privat|format.
 * Hostregeln: protocol nur http/https; IPv4-Dezimal/Hex vor dem Abgleich normalisiert
 * (der userinfo-Trick evil.example.com@127.0.0.1 faellt dadurch natuerlich ueber den
 * Host 127.0.0.1); loopback 127/8, ::1, 0/8, localhost; 169.254/16 und fe80::/10
 * link-lokal; 10/8, 172.16-31, 192.168/16 privat; parse-Fehler 'format'.
 */
// Messweg-Schalter testHosts: Prozess-Zustand, gesetzt von createWeblese aus der
// aufgeloesten Konfiguration (jede Erzeugung setzt neu; leere Liste = aus).
let TEST_ZIELE = new Set();
export function setzeTestZiele(liste) {
  const neu = new Set();
  for (const e of Array.isArray(liste) ? liste : []) {
    try {
      const u = new URL("http://" + String(e).trim());
      if (!u.port || u.pathname !== "/" || u.username || u.password) continue;
      let h = u.hostname.toLowerCase();
      if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
      if (h) neu.add(h + ":" + u.port);
    } catch {
      /* ungueltiger Eintrag: verworfen */
    }
  }
  TEST_ZIELE = neu;
}
function istTestZiel(u) {
  if (TEST_ZIELE.size === 0 || !u) return false;
  let h = String(u.hostname || "").toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  const port = u.port || (u.protocol === "https:" ? "443" : "80");
  return TEST_ZIELE.has(h + ":" + port);
}

export function pruefeUrl(url) {
  try {
    const roh = String(url ?? "").trim();
    if (!roh) return { ok: false, grund: "format" };
    let u;
    try {
      u = new URL(roh);
    } catch {
      return { ok: false, grund: "format" };
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, grund: "protokoll" };
    if (istTestZiel(u)) return { ok: true };
    let host = String(u.hostname || "").toLowerCase();
    if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
    if (!host) return { ok: false, grund: "format" };
    if (host === "localhost" || host.endsWith(".localhost")) return { ok: false, grund: "schleife" };
    if (host.includes(":")) {
      // IPv6: loopback ::1; das unspecified '::' faellt unten ueber den v4-kompat-Zweig.
      const v = host.split("%")[0];
      const vl = v.toLowerCase();
      if (v === "::1") return { ok: false, grund: "schleife" };
      // M4.1/F-R3 (M41-Abnahmenagel, bewusstes UEBERBLOCKEN gemaess Eltern-Entscheid
      // 18.11.): fe80::/10 (link-lokal) und fec0::/10 (site-lokal, veraltet) sind keine
      // oeffentlichen Ziele. Beide Bereiche (erste Hex-Gruppe 0xfe80-0xfeff) melden
      // einheitlich 'privat' und ueberschreiben damit die bisherige Meldung
      // 'link-lokal' fuer fe80::/10; m3/m4 fuehren keine fe80-/fec0-Fixtures oder
      // -Behauptungen, kein Konflikt.
      const ersteGruppe = parseInt(v.split(":")[0] || "0", 16);
      if (Number.isFinite(ersteGruppe) && ersteGruppe >= 0xfe80 && ersteGruppe <= 0xfeff) {
        return { ok: false, grund: "privat" };
      }
      // M4/REV-F-1 (ULA): Unique Local Addresses fc00::/7 (RFC 4193, korrekt fc00-fdff)
      // erreichten bisher keinen ipv4Grund und passierten als oeffentlich. Der
      // eingefrorene M4-Vertrag (test/m4-abnahme.test.mjs, Vertrag 1) nagelt zusaetzlich
      // 'fb12::9' als 'privat' fest; fbXX gehoert korrekt zum von der IANA als
      // 'reserved - FPC' gehaltenen Block f000::/4 und ist kein ULA. Der Guard lehnt
      // den ganzen Angrenzungsblock 0xfb00-0xfdff ab: dort existiert kein routbarer
      // oeffentlicher Raum; oeffentliche v6 (z. B. 2a00:...) bleibt davon unberuehrt
      // und ist ok:true (Regressionsnagel).
      if (Number.isFinite(ersteGruppe) && ersteGruppe >= 0xfb00 && ersteGruppe <= 0xfdff) {
        return { ok: false, grund: "privat" };
      }
      // M4/REV-F-1 (gemappt): der alte Punktschwanz-Zweich war tot - new URL()
      // schreibt laut WHATWG ALLES auf Hex-Paare um (empirisch verifiziert:
      // Punktschwanz '192.168.1.1' kommt als 'ffff:c0a8:101' an, '127.0.0.1' als
      // 'ffff:7f00:1'). Daher wird das ::ffff:-GEFOELGT selbst normalisiert:
      // punktiert (4x dezimal) -> direkt als IPv4; Hex-Paare 'aaaa:bbbb' (bei
      // Ein-Gruppen-Kompression das Low-Wort) -> (hi>>8, hi&255, lo>>8, lo&255)
      // ausrechnen und durch den bestehenden ipv4Grund-Pruefer. Beispiele:
      // ::ffff:7f00:1 -> 'schleife'; ::ffff:a00:1, ::ffff:c0a8:1, ::ffff:c0a8:101
      // -> 'privat'; ::ffff:808:808 (8.8.8.8) -> ok:true wie die direkte IPv4.
      // M4.1/F-R3 (M41-Abnahmenagel): IPv4-KOMPATIBLES IPv6 (::x.y.z.w oder ::hhhh:llll,
      // obere 96 Bits null) passierte bisher als oeffentlich - new URL() normalisiert den
      // Punktschwanz laut WHATWG auf Hex-Paare ('::127.0.0.1' kommt als '::7f00:1' an,
      // '::192.168.1.1' als '::c0a8:101'), der alte Punktschwanz-Zweig war tot. Der
      // Schwanz wird wie bei der gemappten Form ueber v4AusSchwanz als IPv4 extrahiert
      // und laeuft durch den bestehenden ipv4Grund: '::a00:1' -> 10.0.0.1 -> 'privat',
      // '::7f00:1' -> 127.0.0.1 -> 'schleife'. Das '::' (unspecified) ist im
      // Abnahmetest als 'privat' festgenagelt - weder Schleife noch oeffentliches Ziel.
      // Die '::ffff:'-Familie (gemappt) bleibt unten unveraendert in ihrer M4-Wirkung.
      // v0.2.0 (fix 2): 6to4 (2002::/16, v4 in Gruppe 2-3) und NAT64 (64:ff9b::/96,
      // v4 in den letzten 32 Bit) tragen eine IPv4 - die laeuft durch ipv4Grund.
      const gr = v6Gruppen(v);
      if (gr && gr[0] === 0x2002) {
        const g6 = ipv4Grund(v4AusGruppen(gr[1], gr[2]));
        if (g6) return { ok: false, grund: g6 };
      }
      // Audit S9: Multicast ff00::/8 und der lokale NAT64-Bereich 64:ff9b:1::/48 sind keine oeffentlichen Ziele
      if (gr && ((gr[0] & 0xff00) === 0xff00 || (gr[0] === 0x2001 && gr[1] === 0) /* Teredo, Audit 3 D12 */ || (gr[0] === 0x64 && gr[1] === 0xff9b && gr[2] === 1))) return { ok: false, grund: "privat" };
      if (gr && gr[0] === 0x64 && gr[1] === 0xff9b && gr[2] === 0 && gr[3] === 0 && gr[4] === 0 && gr[5] === 0) {
        const g6 = ipv4Grund(v4AusGruppen(gr[6], gr[7]));
        if (g6) return { ok: false, grund: g6 };
      }
      if (vl === "::") return { ok: false, grund: "privat" };
      if (vl.startsWith("::") && !vl.startsWith("::ffff:")) {
        const vierKompat = v4AusSchwanz(vl.slice(2));
        if (vierKompat) {
          const g2 = ipv4Grund(vierKompat);
          if (g2) return { ok: false, grund: g2 };
        }
      }
      if (vl.startsWith("::ffff:")) {
        const vier = v4AusSchwanz(vl.slice(7)); // punktierter Schwanz (Doppelhalt; WHATWG liefert Hex)
        if (vier) {
          const g = ipv4Grund(vier);
          if (g) return { ok: false, grund: g };
        }
      }
      return { ok: true };
    }
    const vier = ipv4Normalisieren(host);
    if (vier === null) return { ok: false, grund: "format" };
    if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(vier)) {
      const g = ipv4Grund(vier);
      if (g) return { ok: false, grund: g };
    }
    return { ok: true }; // normalisierter Domainname: erlaubt
  } catch {
    return { ok: false, grund: "format" };
  }
}

/**
 * Vertrag 2: Redirect-Kontrolle. hopFn(url) -> {status, location} (sync, wie im
 * Vertrag genagelt). maxHops: opts.maxHops ?? 5, geklemmt bei 10 (cfg-Obergrenze).
 * JEDES Hop-Ziel laeuft durch pruefeUrl; dessen grund wird weitergereicht (die
 * Redirect-Falle meldet damit 'privat'). Ende bei nicht-3xx: {ok:true, url:aktuell};
 * Kappe ueberschritten: {ok:false, grund:'zu-viele'}; kaputter Hop: 'format'/'kette'.
 */
export function folgeWeiterleitungen(hopFn, startUrl, opts = {}) {
  try {
    if (typeof hopFn !== "function") return { ok: false, grund: "kette" };
    const start = pruefeUrl(startUrl);
    if (!start.ok) return { ok: false, grund: start.grund };
    const gegeben = opts && typeof opts === "object" ? opts.maxHops : undefined;
    let max = gegeben ?? 5;
    max = Number.isFinite(Number(max)) ? Math.floor(Number(max)) : 5;
    if (max < 0) max = 0;
    if (max > 10) max = 10; // Klemmung bei der cfg-Obergrenze
    let aktuell = String(startUrl);
    let hops = 0;
    for (;;) {
      let hop;
      try {
        hop = hopFn(aktuell);
      } catch {
        return { ok: false, grund: "kette" };
      }
      if (!hop || typeof hop !== "object" || typeof hop.then === "function") return { ok: false, grund: "kette" };
      const status = Number(hop.status);
      if (!Number.isFinite(status)) return { ok: false, grund: "kette" };
      const s = Math.trunc(status);
      if (s < 300 || s >= 400) return { ok: true, url: aktuell };
      if (hops >= max) return { ok: false, grund: "zu-viele" };
      const ort = typeof hop.location === "string" ? hop.location.trim() : "";
      if (!ort) return { ok: false, grund: "format" };
      let ziel;
      try {
        ziel = new URL(ort, aktuell).toString();
      } catch {
        return { ok: false, grund: "format" };
      }
      const pr = pruefeUrl(ziel);
      if (!pr.ok) return { ok: false, grund: pr.grund };
      aktuell = ziel;
      hops += 1;
    }
  } catch {
    return { ok: false, grund: "kette" };
  }
}

// MIME-Erlaubnisliste (Vertrag 3): ablehnen ist die Liste, alles Unbekannte geht durch
// (fehlend/'' ist unbekannt und geht durch - wie im Vertrag genagelt).
const FORMAT_ABLEHNEN = new Set([
  "application/pdf",
  "image/png",
  "video/mp4",
  "application/zip",
  "application/octet-stream",
]);

/** Vertrag 3: {ok:true} oder {ok:false, grund:'format'}; Parameter nach ';' egal. */
export function pruefeFormat(contentType) {
  try {
    if (contentType === undefined || contentType === null) return { ok: true };
    const ct = String(contentType).split(";")[0].trim().toLowerCase();
    if (!ct) return { ok: true };
    if (FORMAT_ABLEHNEN.has(ct)) return { ok: false, grund: "format" };
    return { ok: true };
  } catch {
    return { ok: true };
  }
}

// Secret-Namen der Query-Maskierung (Vertrag 4), case-insensitive exakte Parameternamen.
const SECRET_PARAM_RE = /^(?:api[_-]?key|token|key|secret|passwort|password|auth|access[_-]?token|sig|signature)$/i;

/**
 * Vertrag 4: Werte secret-eigener Query-Parameter durch 'GESPERRT' ersetzen. Ohne
 * Secret-Parameter bleibt der Eingangsstring UNVERAENDERT (Identitaet - die M0/M1/M2-
 * Naegel nageln die URL-Zeile der Karte auf dem exakten String). Wirft nie: bei
 * kaputter URL greift der Regex-Fallback, Spaetestfallback ist der String selbst.
 */
export function maskiereUrl(url) {
  const original = String(url ?? "");
  try {
    const u = new URL(original);
    const namen = [...u.searchParams.keys()];
    if (!namen.some((n) => SECRET_PARAM_RE.test(n))) return original;
    for (const n of namen) {
      if (SECRET_PARAM_RE.test(n)) u.searchParams.set(n, "GESPERRT");
    }
    return u.toString();
  } catch {
    try {
      return original.replace(/([?&])([^=&#]+)=([^&#]*)/g, (ganze, sep, name) =>
        SECRET_PARAM_RE.test(name) ? sep + name + "=GESPERRT" : ganze);
    } catch {
      return original;
    }
  }
}

const PY_STANDARD_TIMEOUT_SEK = 30; // Standard, wenn opts.timeoutSek fehlt (cfg-Wert-Hook)

export function rufePython(scriptPfad, args = [], opts = {}) {
  try {
    const o = opts && typeof opts === "object" ? opts : {};
    let sek = PY_STANDARD_TIMEOUT_SEK;
    if (o.timeoutSek !== undefined && o.timeoutSek !== null && Number.isFinite(Number(o.timeoutSek))) {
      sek = Math.max(0.05, Number(o.timeoutSek));
    }
    const interpreter = typeof o.pythonPfad === "string" && o.pythonPfad ? o.pythonPfad : "python3";
    const argliste = Array.isArray(args) ? args.map((a) => String(a)) : [];
    const start = spawnSync(interpreter, ["-I", "-B", String(scriptPfad), ...argliste], {
      encoding: "utf8",
      timeout: Math.round(sek * 1000),
      killSignal: "SIGKILL",
      input: typeof o.stdin === "string" ? o.stdin : undefined,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (start.error) {
      const code = String(start.error.code || "");
      if (code === "ENOENT") return { ok: false, grund: "python", meldung: "Interpreter nicht gefunden: " + interpreter };
      if (code.includes("BUFFER")) return { ok: false, grund: "groesse", meldung: "Ausgabe ueber Kappe" };
      return { ok: false, grund: "zeit", meldung: "Timeout nach " + sek + "s, Prozess SIGKILL", fehler: msg(start.error) };
    }
    if (start.signal === "SIGKILL") return { ok: false, grund: "zeit", meldung: "Nach Zeitkappe SIGKILL" };
    if (typeof start.status !== "number") return { ok: false, grund: "exit", meldung: "kein Exit-Code" };
    if (start.status !== 0) {
      return { ok: false, grund: "exit", meldung: "Exit " + start.status + ": " + String(start.stderr || "").trim().slice(0, 300) };
    }
    return { ok: true, stdout: String(start.stdout || ""), stderr: String(start.stderr || "") };
  } catch (e) {
    return { ok: false, grund: "python", meldung: msg(e) };
  }
}

export function resolveConfig(raw, warn = () => {}) {
  const cfg = { ...DEFAULTS };
  const src = raw && typeof raw === "object" ? raw : {};
  for (const [k, d] of Object.entries(DEFAULTS)) {
    const v = src[k];
    if (v === undefined) continue;
    if (Array.isArray(d)) {
      if (!Array.isArray(v)) { warn(`${TAG}: ${k} ist keine Liste – Standard ${JSON.stringify(d)}`); continue; }
      const gef = v.filter((x) => typeof x === "string" && x.length > 0);
      if (gef.length !== v.length) warn(`${TAG}: ${k}: Eintraege ohne String-Qualitaet verworfen`);
      cfg[k] = gef;
      continue;
    }
    if (d && typeof d === "object" && !Array.isArray(d)) {
      // M7.1 (browserProfil): Objekt-Schalter; die Felder prueft profilAus() einzeln.
      if (v && typeof v === "object" && !Array.isArray(v)) cfg[k] = v;
      else warn(`${TAG}: ${k} ist kein Objekt – Standard {}`);
      continue;
    }
    if (typeof d === "boolean") {
      if (typeof v === "boolean") cfg[k] = v;
      else warn(`${TAG}: ${k}=${JSON.stringify(v)} kein boolean – Standard ${d}`);
      continue;
    }
    // M5/UA-Naegel F3: String-Schalter (userAgent, M7: zugaengeDatei).
    // Nur ein String mit nicht-leerem trim-Umfang uebernimmt wortgleich; leerer String,
    // nur Whitespace und Nicht-String faellen warnend auf den Default "" zurueck, was
    // im Fetch-Pfad den generischen UA bedeutet (Nagel F3-Rueckfall).
    if (typeof d === "string") {
      if (typeof v === "string" && v.trim().length > 0) cfg[k] = v;
      else warn(`${TAG}: ${k}=${JSON.stringify(v)} kein verwertbarer String – Standard ${JSON.stringify(d)}`);
      continue;
    }
    // Zahlen: boolean ist KEINE Zahl (Number(true) === 1 wuerfe 0/true in den Bereich);
    // 0 ist eine Zahl und wird geklemmt, nicht durch || auf den Default gehoben.
    if (typeof v === "boolean" || v === null || !Number.isFinite(Number(v))) {
      warn(`${TAG}: ${k}=${JSON.stringify(v)} keine Zahl – Standard ${d}`);
      continue;
    }
    const [lo, hi] = INT_RANGES[k] ?? [0, Number.MAX_SAFE_INTEGER];
    cfg[k] = Math.min(hi, Math.max(lo, Math.floor(Number(v))));
  }
  if (cfg.minZitate > cfg.maxZitate) cfg.minZitate = cfg.maxZitate;
  // 0.29.0: ausweichen setzt die vier Ausweichwege, soweit sie nicht einzeln (Altname) gesetzt sind.
  for (const k of AUSWEICH_SCHALTER) if (src[k] === undefined) cfg[k] = cfg.ausweichen;
  if (!BROWSER_STEUERUNGEN.includes(cfg.browserSteuerung)) {
    warn(`${TAG}: browserSteuerung=${JSON.stringify(cfg.browserSteuerung)} unbekannt – Standard "playwright"`);
    cfg.browserSteuerung = "playwright";
  }
  if (!SHELL_ARTEN.includes(cfg.shellArt)) {
    warn(`${TAG}: shellArt=${JSON.stringify(cfg.shellArt)} unbekannt – Standard "headless-shell"`);
    cfg.shellArt = "headless-shell";
  }
  if (cfg.modellOrdner && !path.isAbsolute(cfg.modellOrdner)) {
    warn(`${TAG}: modellOrdner=${JSON.stringify(cfg.modellOrdner)} nicht absolut – Standard (~/.local/share/shadowcrawllm/modelle)`);
    cfg.modellOrdner = "";
  }
  if (!AUSGANG_LAENDER.includes(cfg.ausgangLand)) {
    warn(`${TAG}: ausgangLand=${JSON.stringify(cfg.ausgangLand)} unbekannt – Standard "gleich"`);
    cfg.ausgangLand = "gleich";
  }
  if (!WEBGL_ARTEN.includes(cfg.webglArt)) {
    warn(`${TAG}: webglArt=${JSON.stringify(cfg.webglArt)} unbekannt – Standard "software"`);
    cfg.webglArt = "software";
  }
  if (!FRAGE_RAENGE.includes(cfg.frageRang)) {
    warn(`${TAG}: frageRang=${JSON.stringify(cfg.frageRang)} unbekannt – Standard "e5"`);
    cfg.frageRang = "e5";
  }
  if (!SEARXNG_ARTEN.includes(cfg.sucheSearxng)) {
    warn(`${TAG}: sucheSearxng=${JSON.stringify(cfg.sucheSearxng)} unbekannt – Standard "ausweich"`);
    cfg.sucheSearxng = "ausweich";
  }
  if (!EXTRAKTOREN.includes(cfg.extraktor)) {
    warn(`${TAG}: extraktor=${JSON.stringify(cfg.extraktor)} unbekannt – Standard "trafilatura"`);
    cfg.extraktor = "trafilatura";
  }
  if (!["transport", "eigen"].includes(cfg.browserNetz)) {
    warn(`${TAG}: browserNetz=${JSON.stringify(cfg.browserNetz)} unbekannt – Standard "eigen"`);
    cfg.browserNetz = "eigen";
  }
  if (!BROWSER_BACKENDS.includes(cfg.browserBackend)) {
    warn(`${TAG}: browserBackend=${JSON.stringify(cfg.browserBackend)} unbekannt – Standard "shell"`);
    cfg.browserBackend = "shell";
  }
  return cfg;
}

const PROFIL_SPRACHE_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
const PROFIL_ZONE_RE = /^(UTC|[A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2})$/;
const gueltigeZone = (z) => { try { new Intl.DateTimeFormat("en", { timeZone: z }); return true; } catch { return false; } };
export function profilAus(roh) {
  const p = roh && typeof roh === "object" ? roh : {};
  const ganz = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const out = {};
  if (typeof p.userAgent === "string" && p.userAgent.trim() && p.userAgent.length <= 300) out.userAgent = p.userAgent;
  if (typeof p.sprache === "string" && PROFIL_SPRACHE_RE.test(p.sprache)) out.sprache = p.sprache;
  if (typeof p.zeitzone === "string" && PROFIL_ZONE_RE.test(p.zeitzone) && gueltigeZone(p.zeitzone)) out.zeitzone = p.zeitzone;
  if (ganz(p.breite, 320, 3840) && ganz(p.hoehe, 320, 2160)) { out.breite = p.breite; out.hoehe = p.hoehe; }
  if (typeof p.dpr === "number" && p.dpr >= 1 && p.dpr <= 3) out.dpr = p.dpr;
  return out;
}

/** M8: Woerter eines Textes (klein, ab zwei Zeichen, Buchstaben und Ziffern aller Schriften). */
const woerterVon = (t) => (typeof t === "string" ? [...new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2))] : []);

export const erlaubtFuer = (cfg) => (agentId) =>
  !!agentId && cfg.agents.includes(agentId) && !cfg.excludeAgents.includes(agentId);

const msg = (e) => String(e && e.message ? e.message : e).slice(0, 300);

/**
 * M5/UA-Naegel F3: der effektiv zu sendende User-Agent. Ein String mit nicht-leerem
 * trim-Umfang wird WORDGLEICH durchgereicht (kein Normalisieren, kein Anhaengsel);
 * leerer String, nur Whitespace und Nicht-String fallen auf den generischen UA zurueck.
 */
const effektiverUserAgent = (wert) =>
  typeof wert === "string" && wert.trim().length > 0 ? wert : UA_GENERISCH;

// ---------- echte Defaults (Tests injizieren stattdessen Fakes) ----------

/**
 * M3 (Haertung) + M4/REV-F-5: fetch-Pfad mit UA, 15 s Timeout, 2-MB-Kappe, MIME-Pruefung
 * (pruefeFormat) und SSRF-Guard (pruefeUrl). Redirects werden NICHT blind gefolgt:
 * redirect manual mit eigener Hop-Schleife - JEDES Hop-Ziel laeuft durch pruefeUrl,
 * BEVOR irgendein Request dorthin geht (die Fallen-Kette endet bei 2 Requests, die
 * private Station steht in keiner Aufrufliste), die Hop-Kappe liegt bei 5
 * (darueber 'zu-viele'). M4: deps.fetchImpl ist der Injektionspunkt (Standard
 * globalThis.fetch) - die Kette laeuft ohne echtes Netz gegen Fakes. Der Pfad wirft
 * NICHT nach aussen: abgelehntes Ziel/Format/MIME/Fehler liefern {ok:false, grund},
 * Erfolg liefert {ok:true, html, status, contentType}.
 */
export async function standardFetchHtml(url, deps = {}) {
  const r = await abrufMitHops(url, deps, {
    art: deps && deps.art === "text" ? "text" : "navigation", // M9.1: robots.txt/Sitemap als text
    formatPruefen: true,
    // Guete 21.12.2026: der Kern liest Seiten bis SEITE_MAX_BYTES (grosse RFCs, Wikipedia); direkte Aufrufer ohne Angabe
    // behalten FETCH_MAX_BYTES.
    ...(Number.isFinite(deps && deps.maxBytes) ? { maxBytes: deps.maxBytes } : {}),
  });
  if (!r.ok) return r;
  return mitRoh({
    ok: true,
    status: r.status,
    contentType: r.contentType,
    url: r.url,
    html: new TextDecoder("utf-8", { fatal: false }).decode(r.bytes),
    headers: r.headers,
  }, r.bytes);
}

/**
 * H3: Rohbytes wie empfangen (vor Dekodierung) als nicht aufzaehlbares Feld `roh` - fuer roh_sha256 und die Rohkopie.
 * Nicht aufzaehlbar, damit Bestandsvergleiche (deepEqual, JSON) der Abrufantwort unveraendert bleiben.
 */
// H3: version des Herkunftsblocks aus package.json (neben index.js, auch in der eingefrorenen Kopie).
const PAKET_VERSION = (() => {
  try { return String(JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8")).version); } catch { return "0.0.0"; }
})();
const PRIVAT_GRUENDE = new Set(["endpunkt: private/Loopback-Adresse", "verbotene Adresse im Block (privat/Tailscale/Loopback)"]);
function nurPrivat(meldung) {
  const m = /^herkunft: Block abgelehnt: (.+)$/.exec(String(meldung || ""));
  const g = m ? m[1].split("; ") : [];
  return g.includes("endpunkt: private/Loopback-Adresse") && g.every((x) => PRIVAT_GRUENDE.has(x));
}

export function mitRoh(obj, bytes) {
  if (obj && typeof obj === "object" && bytes instanceof Uint8Array) {
    Object.defineProperty(obj, "roh", { value: bytes, enumerable: false, configurable: true, writable: true });
  }
  return obj;
}

// v0.2.0 (fix 2): die unveraenderte native fetch beim Modul-Laden. Nur wenn die
// Abrufschicht wirklich ins Netz geht (fetchImpl === native fetch), loest sie Hostnamen
// selbst auf; injizierte oder gestubbte fetch (Tests) bringen ihre Aufloesung ueber
// deps.lookup mit - so fragt die offline-Suite nie einen echten DNS-Server.
const NATIVE_FETCH = globalThis.fetch;

function abrufWeg(d) {
  if (typeof d.fetchImpl === "function" && d.fetchImpl !== NATIVE_FETCH) return { echt: false, fetchImpl: d.fetchImpl };
  if (imTestlauf() && typeof globalThis.fetch === "function" && globalThis.fetch !== NATIVE_FETCH) return { echt: false, fetchImpl: globalThis.fetch };
  return { echt: true, fetchImpl: NATIVE_FETCH };
}

/**
 * v0.2.0 (fix 2, Review P1-3): Hostnamen aufloesen (lookup all:true) und JEDE Adresse
 * durch pruefeUrl schicken - ein Name, der auf 127.0.0.1/Tailnet/LAN zeigt, wird wie das
 * Literal gesperrt. IP-Literale prueft pruefeUrl bereits lexikalisch. DNS-Fehler sperren
 * ('dns'). Grenze (dokumentiert): zwischen Pruefung und Verbindung loest fetch erneut auf
 * (DNS-Rebinding mit kurzer TTL bleibt theoretisch moeglich).
 */
/**
 * Erstcrawl 21.12. (immer an, ohne Schalter): je Aufruf merkt sich der Abrufweg die gepruefte Aufloesung eines Hosts
 * (Map im Aufrufkonto, gleichzeitige Anfragen teilen eine Aufloesung, Frist DNS_MERK_MS). Gemessen 21.12.: bei
 * jvns.ca und books.toscrape.com kostet jede Aufloesung ~135 ms (keine Zwischenspeicherung beim Resolver), im Crawl
 * je Seite; vier libuv-Threads stauen sie bei 16 gleichzeitigen Abrufen. Nur bestandene Pruefungen werden gemerkt;
 * der Pin bleibt fuer den ganzen Aufruf derselbe (gegen DNS-Rebinding strenger als je Abruf neu). Endet mit dem Aufruf.
 */
const DNS_MERK_MS = 60000;
export async function aufgeloestGemerkt(u, lookup, merk = AUFRUF.getStore()?.dnsMerk) {
  if (!(merk instanceof Map) || lookup !== dns.promises.lookup) return pruefeAufgeloest(u, lookup);
  const k = String(u.hostname || "").toLowerCase();
  const alt = merk.get(k);
  if (alt && Date.now() - alt.zeit < DNS_MERK_MS) return alt.p;
  const p = pruefeAufgeloest(u, lookup);
  const e = { zeit: Date.now(), p };
  merk.set(k, e);
  p.then((r) => { if (!r || !r.ok || !r.adressen) { if (merk.get(k) === e) merk.delete(k); } }, () => { if (merk.get(k) === e) merk.delete(k); });
  return p;
}
export async function pruefeAufgeloest(u, lookup) {
  if (typeof lookup !== "function") return { ok: true };
  const testZiel = istTestZiel(u);
  let host = String(u.hostname || "");
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (!host || net.isIP(host)) return { ok: true };
  let adressen;
  try {
    adressen = await lookup(host, { all: true, verbatim: true });
  } catch {
    return testZiel ? { ok: true } : { ok: false, grund: "dns" };
  }
  const liste = Array.isArray(adressen) ? adressen : adressen ? [adressen] : [];
  if (liste.length === 0) return testZiel ? { ok: true } : { ok: false, grund: "dns" };
  for (const e of testZiel ? [] : liste) {
    const a = String(e && typeof e === "object" ? e.address : e);
    const pr = pruefeUrl(net.isIPv6(a) ? "http://[" + a + "]/" : "http://" + a + "/");
    if (!pr.ok) return { ok: false, grund: pr.grund === "format" ? "dns" : pr.grund };
  }
  // M8 dnsPin: die geprueften Adressen werden fuer die Verbindung festgehalten (alle, damit
  // Happy Eyeballs zwischen v6 und v4 waehlen kann - Review M8 #3).
  return { ok: true, adressen: liste.map((e) => String(e && typeof e === "object" ? e.address : e)) };
}

/**
 * M8 dnsPin: Abruf ueber node:http(s), der sich nur mit den GEPRUEFTEN Adressen verbindet
 * (fester lookup, Happy Eyeballs ueber alle; SNI und Zertifikat fuer den Hostnamen). Schliesst
 * DNS-Rebinding zwischen Pruefung und Verbindung. Liefert ein Response-aehnliches Objekt (status,
 * headers, body-Strom, arrayBuffer, text); gzip/deflate/br werden entpackt (die Groessenkappe des
 * Aufrufers zaehlt nach dem Entpacken). Weiterleitungen folgt es nicht. Keep-Alive nur je
 * Host+Adressen (eigene Agenten), nie ueber den globalen Pool (Review M8 #7).
 */
const PIN_AGENTEN = new Map();
function pinAgent(proto, schluessel) {
  const k = proto + "|" + schluessel;
  if (!PIN_AGENTEN.has(k)) {
    if (PIN_AGENTEN.size > 64) { for (const a of PIN_AGENTEN.values()) a.destroy(); PIN_AGENTEN.clear(); }
    PIN_AGENTEN.set(k, new (proto === "https:" ? https : http).Agent({ keepAlive: true, maxSockets: 16, timeout: 15000 }));
  }
  return PIN_AGENTEN.get(k);
}
export function abrufGepinnt(url, init = {}, adressen) {
  const liste = (Array.isArray(adressen) ? adressen : [adressen]).filter((x) => typeof x === "string" && x);
  if (liste.length === 0) return Promise.reject(new Error("keine gepruefte Adresse"));
  return abrufNode(url, init, liste);
}

/**
 * M9.1: Abruf ueber node:http(s) mit genau den uebergebenen Koepfen in ihrer Reihenfolge. Mit Adressliste gepinnt
 * (abrufGepinnt), ohne (dnsPin aus, Testziele als IP-Literal) mit der normalen Aufloesung. Ersetzt fuer den echten
 * Pfad das native fetch (undici setzte sec-fetch-mode auf cors und haengte eigene Koepfe an - Mitschnitt M9.0).
 * Korrektur 1: Koepfe in Chromes HTTP/1.1-Form (Host, Connection: keep-alive vorn, h1-Schreibweise, ohne priority -
 * fuerHttp1). init.timeoutMs ist eine harte Frist fuer den GANZEN Austausch (Verbindung, Antwortkopf, Koerper):
 * danach wird die Anfrage samt aktivem Socket zerstoert, ein stockender Koerper endet mit Fehler.
 */
function abrufNode(url, init = {}, liste = null) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(String(url)); } catch (e) { reject(e); return; }
    // Zugangsdaten in der URL nie als Basic-Auth senden (native fetch lehnte sie ab, Review M8 #6).
    if (u.username || u.password) { reject(new TypeError("URL mit Zugangsdaten nicht erlaubt")); return; }
    const eintraege = liste ? liste.map((address) => ({ address, family: net.isIPv6(address) ? 6 : 4 })) : null;
    const zeilen = Object.entries(init.headers || {});
    if (!zeilen.some(([k]) => k.toLowerCase() === "accept-encoding")) zeilen.push(["accept-encoding", "gzip, deflate, br"]);
    const headers = Object.fromEntries(fuerHttp1(zeilen, u.host));
    const mod = u.protocol === "https:" ? https : http;
    let req = null;
    let frist = null;
    const ende = () => { if (frist) { clearTimeout(frist); frist = null; } };
    const abbruch = (grund) => { ende(); if (req) req.destroy(grund instanceof Error ? grund : new Error(String(grund || "abgebrochen"))); };
    if (init.signal && init.signal.aborted) { reject(new Error("abgebrochen")); return; }
    if (init.signal) init.signal.addEventListener("abort", () => abbruch(new Error("abgebrochen")), { once: true });
    const ms = Number(init.timeoutMs);
    if (Number.isFinite(ms) && ms > 0) {
      frist = setTimeout(() => abbruch(new Error("timeout nach " + ms + " ms")), ms);
      frist.unref?.(); // haelt den Prozess nicht allein am Leben; ein offener Socket tut es, dann greift die Frist
    }
    req = mod.request(u, {
      method: init.method || "GET",
      headers,
      agent: pinAgent(u.protocol, u.host + "|" + (liste ? liste.join(",") : "dns")),
      autoSelectFamily: true,
      servername: net.isIP(u.hostname) ? undefined : u.hostname,
      ...(eintraege ? { lookup: (_h, o, cb) => (o && o.all ? cb(null, eintraege) : cb(null, eintraege[0].address, eintraege[0].family)) } : {}),
    }, (res) => {
      const enc = String(res.headers["content-encoding"] || "").toLowerCase();
      const leer = res.headers["content-length"] === "0" || res.statusCode === 204 || res.statusCode === 304 || (init.method || "GET") === "HEAD";
      const entpacker = leer ? null
        : enc === "gzip" || enc === "x-gzip" ? zlib.createGunzip()
        : enc === "deflate" ? zlib.createInflate()
        : enc === "br" ? zlib.createBrotliDecompress()
        : enc === "zstd" && ZSTD ? zlib.createZstdDecompress() : null;
      // pipeline: bricht der Leser ab (Kappe, Weiterleitung), wird auch der Socket geschlossen (Review M8 #5).
      const strom = entpacker ? pipeline(res, entpacker, () => {}) : res;
      // Frist endet erst mit dem Koerper (Ende, Fehler oder Abbruch durch den Leser).
      res.once("close", ende);
      strom.once("end", ende);
      strom.once("error", ende);
      const kopf = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (entpacker && (k === "content-encoding" || k === "content-length")) continue;
        for (const w of Array.isArray(v) ? v : [v]) if (w !== undefined) kopf.append(k, String(w));
      }
      const body = Readable.toWeb(strom);
      const alles = async () => new Uint8Array(await new Response(body).arrayBuffer());
      resolve({ status: res.statusCode, headers: kopf, body, arrayBuffer: async () => (await alles()).buffer, text: async () => new TextDecoder().decode(await alles()) });
    });
    req.on("error", (e) => { ende(); reject(e); });
    req.end();
  });
}

async function leseBody(res, kappe = FETCH_MAX_BYTES) {
  const laenge = Number(res.headers && typeof res.headers.get === "function" ? res.headers.get("content-length") : NaN);
  if (Number.isFinite(laenge) && laenge > kappe) {
    try {
      if (res.body && typeof res.body.cancel === "function") await res.body.cancel();
    } catch {
      /* best effort */
    }
    return { ok: false, grund: "groesse" };
  }
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const teile = [];
    let summe = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const stueck = value instanceof Uint8Array ? value : new Uint8Array(value || []);
      summe += stueck.byteLength;
      if (summe > kappe) {
        try {
          await reader.cancel();
        } catch {
          /* best effort */
        }
        return { ok: false, grund: "groesse" };
      }
      teile.push(stueck);
    }
    const bytes = new Uint8Array(summe);
    let pos = 0;
    for (const t of teile) {
      bytes.set(t, pos);
      pos += t.byteLength;
    }
    return { ok: true, bytes };
  }
  let bytes;
  if (typeof res.arrayBuffer === "function") bytes = new Uint8Array(await res.arrayBuffer());
  else if (typeof res.text === "function") bytes = new TextEncoder().encode(String(await res.text()));
  else bytes = new Uint8Array(0);
  if (bytes.byteLength > kappe) return { ok: false, grund: "groesse" };
  return { ok: true, bytes };
}

/**
 * v0.2.0: gemeinsame Abrufschleife fuer HTML, Bytes und llms.txt (vorher drei Kopien,
 * llms.txt folgte Redirects blind). redirect manual, JEDES Hop-Ziel durch pruefeUrl UND
 * die DNS-Pruefung, BEVOR ein Request dorthin geht; Hop-Kappe 5 (deps.maxHops 0..10).
 * Wirft nie: {ok:false, grund[, status, contentType]} oder {ok:true, status, contentType, url, bytes}.
 */
/** M7: die fuer weblese relevanten Antwortkoepfe (retry-after, set-cookie als Liste). */
function antwortKoepfe(res) {
  const h = res && res.headers;
  if (!h || typeof h.get !== "function") return {};
  const out = {};
  const ra = h.get("retry-after");
  if (ra) out["retry-after"] = String(ra);
  // Crawl-Tempo 20.12.: Validatoren fuer bedingte Abrufe (crawlNachfragen)
  const et = h.get("etag");
  if (et) out.etag = String(et);
  const lm = h.get("last-modified");
  if (lm) out["last-modified"] = String(lm);
  for (const k of ["cache-control", "age", "expires", "date"]) { const v = h.get(k); if (v) out[k] = String(v); }
  const sc = typeof h.getSetCookie === "function" ? h.getSetCookie() : h.get("set-cookie") ? [h.get("set-cookie")] : [];
  if (sc.length) out["set-cookie"] = sc;
  return out;
}

/**
 * M9.2: Transport des echten Pfads fuer ein Ziel. "chrome" (Standard) und "node" gelten wie gesetzt; "auto" (der
 * Schalter wurde nicht ausdruecklich gesetzt, siehe transportWahl in createWeblese) nimmt fuer genannte Testziele
 * (testHosts, Messweg/Suite) node:http(s), fuer jedes andere Ziel den Chrome-Transport.
 */
function transportModus(wahl, u) {
  if (wahl === "node") return "node";
  if (wahl === "auto") return istTestZiel(u) ? "node" : "chrome";
  return "chrome";
}

/**
 * M21 A6: Abruf ueber den Ausgang des Aufrufs; scheitert er, bevor eine Antwort kam, und ist die Station per TCP nicht
 * erreichbar, wird sie gesperrt und derselbe Abruf einmal ueber einen anderen Ausgang wiederholt (aufruf.ausgang
 * wechselt fuer den Rest des Aufrufs). Ein langsames oder sperrendes Ziel loest keinen Wechsel aus.
 */
async function mitAusgang(aufruf, abruf) {
  const a = aufruf && aufruf.ausgang;
  try { return await abruf(); } catch (e) {
    // Review M21 N1/N2: ohne Ausgang (auch ausserhalb eines Aufrufs) und nach Abbruch/geschlossenem Pool nie wechseln.
    if (!a || (aufruf.pool instanceof Map && poolGeschlossen(aufruf.pool))) throw e;
    const probe = typeof aufruf.stationErreichbar === "function" ? aufruf.stationErreichbar : stationErreichbar;
    if (await probe(a.proxy)) {
      // Station lebt: Zielfehler, kein Wechsel. Lehnt sie SOCKS ab (Review M21 N3), nur die Bindung loesen.
      if (istProxyFehler(e) && typeof aufruf.meldeAusfall === "function") aufruf.meldeAusfall(a);
      throw e;
    }
    // Review M21 M1: hat ein paralleler Abruf schon gewechselt, mit dem neuen Ausgang einmal wiederholen.
    if (aufruf.ausgang === a) {
      const wechsel = aufruf.ausgangWechseln;
      if (typeof wechsel !== "function" || !(await wechsel(a))) throw e;
    }
    if (!aufruf.ausgang || aufruf.ausgang === a) throw e;
    try { return await abruf(); } catch (e2) {
      // auch der Ersatz tot: ebenfalls sperren, kein dritter Versuch, kein Rueckfall ohne Ausgang
      const b = aufruf.ausgang;
      if (b && typeof aufruf.meldeAusfall === "function" && !(await probe(b.proxy))) aufruf.meldeAusfall(b);
      throw e2;
    }
  }
}

/**
 * Audit S1 (22.12.2026): Tunnel vor JEDER Verbindung, nicht nur einmal je Aufruf. Der Aufruf (AUFRUF) traegt tunnel() -> null
 * (steht oder nicht verlangt) oder den Grund; die Antwort ist hoechstens TUNNEL_ALTER_MS alt. Ohne Aufruf keine Pruefung.
 */
const TUNNEL_ALTER_MS = 10000;
const TUNNEL_WACHE_MS = 5000; // so oft wird waehrend eines laufenden Aufrufs nachgesehen
const TUNNEL_PAUSE_MS = 5500; // grosser Crawl: Pause vor der naechsten Frage (Fehlschlaege merkt sich egress.js 5 s)
const TUNNEL_VERSUCHE = 5;
const ABGEBROCHEN = "abgebrochen";
const ABGERISSEN = /connection reset|ECONNRESET/i;
/** Adressen, an die die naechste Verbindung wirklich geht: die Station des Ausgangs, sonst die geprueften des Ziels (oder das IP-Literal). */
const verbindungsZiel = (konto, u, adressen) => {
  let host = u.hostname;
  if (konto && konto.ausgang) { try { host = new URL(konto.ausgang.proxy).hostname; adressen = null; } catch { /* bleibt beim Ziel */ } }
  if (Array.isArray(adressen) && adressen.length) return adressen;
  host = host.replace(/^\[|\]$/g, "");
  return net.isIP(host) ? [host] : undefined;
};
const tunnelGrund = async (konto = AUFRUF.getStore(), verbindet = true, neu = false) => {
  if (!konto || typeof konto.tunnel !== "function") return null;
  if (konto.abgebrochen) return ABGEBROCHEN;
  if (konto.tunnelWeg) return konto.tunnelWeg; // M37: ein erkannter Ausfall gilt vor der Frischefrist
  if (neu) konto.tunnelFrisch = 0; // auch die folgende Verbindung verlaesst sich nicht mehr auf die Pruefung am Anfang
  // Die Pruefung am Anfang des Aufrufs gilt fuer seine erste Verbindung (und die Namensaufloesung davor), jede weitere fragt neu.
  if (konto.tunnelFrisch && Date.now() - konto.tunnelFrisch < 2000) {
    if (verbindet) konto.tunnelFrisch = 0;
    return null;
  }
  return konto.tunnel();
};
/** Dieselbe Frage fuer eine bestimmte Verbindung: kann die Pruefung je Zieladresse antworten (egress.jeZiel), fragt jede; sonst null. */
const zielGrund = (konto, u, adressen) => {
  const ziel = konto && konto.jeZiel ? verbindungsZiel(konto, u, adressen) : undefined;
  return ziel ? konto.tunnel(ziel) : null;
};

async function abrufMitHops(url, deps, art) {
  const d = deps && typeof deps === "object" ? deps : {};
  const weg = abrufWeg(d);
  const fetchImpl = weg.fetchImpl;
  const lookup = typeof d.lookup === "function" ? d.lookup : weg.echt ? dns.promises.lookup : null;
  // M9.1: alle Koepfe aus dem Kopfprofil (gx-common/kopfprofil.js) fuer die Anfrageart, in Chrome-Reihenfolge;
  // Accept-Language aus dem Land (d.land: profilLand, spaeter der Exit), Rueckfall en-US. Uebersteuern:
  // deps.userAgent (M5/UA-Naegel F1/F3, wortgleich; ein fremder UA streicht die Client Hints), sprache
  // (Accept-Language wortgleich). M7: mobil fordert die Mobilansicht an (Android-Profil derselben Version, geht vor
  // userAgent); extraHeaders (Zugaenge/Sitzungs-Cookies) gehen NUR an extraHeadersOrigin
  // (sonst den Origin der Abruf-URL) - ein Redirect anderswohin bekommt sie nie.
  const ueber = {};
  if (d.mobil !== true && typeof d.userAgent === "string" && d.userAgent.trim()) ueber["user-agent"] = d.userAgent;
  if (typeof d.sprache === "string" && d.sprache) ueber["accept-language"] = d.sprache;
  if (!ZSTD) ueber["accept-encoding"] = "gzip, deflate, br";
  if (d.ohneGeste === true && (art.art || "navigation") === "navigation") ueber["sec-fetch-user"] = null;
  const profilKopf = kopfzeilen(art.art || "navigation", { land: d.land, mobil: d.mobil === true, ueberschrieben: ueber });
  const extra = d.extraHeaders && typeof d.extraHeaders === "object" ? d.extraHeaders : null;
  let zugangOrigin = typeof d.extraHeadersOrigin === "string" ? d.extraHeadersOrigin : null;
  if (!zugangOrigin) { try { zugangOrigin = new URL(String(url)).origin; } catch {} }
  let maxHops = 5;
  if (Number.isFinite(Number(d.maxHops))) maxHops = Math.min(10, Math.max(0, Math.floor(Number(d.maxHops))));
  // Korrektur 1: deps.timeoutMs (aus deps.abrufTimeoutMs von createWeblese) kuerzt die Frist, nie laenger als die Art.
  const artMs = Number.isFinite(Number(art.timeoutMs)) ? Number(art.timeoutMs) : FETCH_TIMEOUT_MS;
  const timeoutMs = Number.isFinite(Number(d.timeoutMs)) && Number(d.timeoutMs) > 0 ? Math.min(artMs, Number(d.timeoutMs)) : artMs;
  try {
    const pr = pruefeUrl(url);
    if (!pr.ok) return { ok: false, grund: pr.grund };
    let aktuell;
    try {
      aktuell = new URL(String(url));
    } catch {
      return { ok: false, grund: "format" };
    }
    if (!weg.echt && typeof fetchImpl !== "function") return { ok: false, grund: "fetch" };
    // M8 dnsPin: nur im echten Pfad (native fetch) - Injektionen (Tests, Messweg) bleiben unberuehrt.
    // M9.1: der echte Pfad lief ueber node:http(s). M9.2: im Standard ueber den Zieltransport (wreq-js, Chrome-TLS/H2);
    // deps.zielTransport ersetzt ihn (Naegel), transport "node" waehlt bewusst node:http(s). Fehlt wreq-js, endet der
    // Abruf VOR jeder Aufloesung und Verbindung mit 'transport-fehlt' (kein stiller Rueckfall auf Node-TLS).
    // Korrektur 1: die Attrappe ersetzt nur den Chrome-Transport - ein (versehentliches) "node" bleibt node und ist so
    // in den Naegeln sichtbar (Hinweis 8: echterPfad haengt nicht mehr am globalen fetch, siehe abrufWeg).
    const echterPfad = weg.echt;
    const zielTransport = echterPfad && typeof d.zielTransport === "function" ? d.zielTransport : null;
    const modusFuer = (u) => {
      if (!echterPfad) return "fake";
      const m = transportModus(d.transport, u);
      return m === "chrome" && zielTransport ? "attrappe" : m;
    };
    let wreq = null;
    const transportFehlt = async (u) => {
      if (modusFuer(u) !== "chrome" || wreq) return null;
      const t = await ladeTransport();
      if (!t.ok) return { ok: false, grund: t.grund, meldung: t.meldung };
      wreq = t.mod;
      return null;
    };
    const tf = await transportFehlt(aktuell);
    if (tf) return tf;
    // auch die Namensaufloesung wartet auf den Tunnel; je Sprung und je Aufloesung erneut (Ergebnis kurz gemerkt)
    const tg = await tunnelGrund(undefined, false);
    if (tg) return { ok: false, grund: tg };
    const ad = await aufgeloestGemerkt(aktuell, lookup);
    if (!ad.ok) return { ok: false, grund: ad.grund };
    const pinnen = d.dnsPin !== false && echterPfad;
    // M9.4: Verbindungs-Pool je Aufruf (d.pool: Map aus AUFRUF, geschlossen am Aufrufende) - ein wreq-Transport je
    // Host+Pin haelt seine Verbindung fuer weitere Abrufe desselben Aufrufs (crawl/map/robots/llms). Ohne Aufruf oder
    // nach dem Schliessen (spaeter Nachzuegler) ein Einzelabruf wie bisher.
    const aufrufPool = d.pool instanceof Map ? d.pool : AUFRUF.getStore()?.pool;
    const pool = aufrufPool instanceof Map && !poolGeschlossen(aufrufPool) ? aufrufPool : undefined;
    let adressen = ad.adressen;
    let hops = 0;
    for (;;) {
      const kopf = Object.fromEntries(profilKopf);
      if (extra && aktuell.origin === zugangOrigin) Object.assign(kopf, extra); // Origin inkl. Schema (Review M7 H12)
      const modus = modusFuer(aktuell);
      const signal = modus === "node" || modus === "chrome" ? undefined : typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
      const pin = pinnen && Array.isArray(adressen) && adressen.length ? adressen : null;
      // Transport: die Koepfe als Liste in Chrome-Reihenfolge. wreq-js schreibt sie NICHT um (gemessen: Schreibweise und
      // Reihenfolge woertlich). Klartext-HTTP bekommt darum hier die h1-Form; https immer die h2-Form - auch ein Ziel,
      // das per ALPN nur HTTP/1.1 aushandelt, weil die Koepfe vor der Aushandlung feststehen (Grenze, Entscheidungen).
      const aufrufJetzt = AUFRUF.getStore();
      const tgJetzt = (await zielGrund(aufrufJetzt, aktuell, adressen)) || (await tunnelGrund(aufrufJetzt));
      if (tgJetzt) return { ok: false, grund: tgJetzt };
      const hole = async (neu) => (modus === "chrome"
        ? await mitAusgang(aufrufJetzt, () => chromeAbruf(wreq, aktuell, {
          proxy: aufrufJetzt && aufrufJetzt.ausgang ? aufrufJetzt.ausgang.proxy : null, // M21
          // Klartext-HTTP ist immer HTTP/1.1: Chromes h1-Form (fuerHttp1, wie abrufNode); https in h2-Form (ALPN h2).
          headers: aktuell.protocol === "http:" ? fuerHttp1(Object.entries(kopf), aktuell.host) : Object.entries(kopf),
          timeoutMs, adressen: pin, mobil: d.mobil === true, ...(pool && !neu && !poolGeschlossen(pool) ? { pool, poolVollEinzeln: true } : {}) }))
        : modus === "attrappe"
          ? await mitAusgang(aufrufJetzt, () => zielTransport(aktuell.toString(), { method: "GET", headers: Object.entries(kopf), redirect: "manual", timeout: timeoutMs, signal, ...(pin ? { resolve: { [aktuell.hostname]: pin } } : {}),
            ...(aufrufJetzt && aufrufJetzt.ausgang ? { proxy: aufrufJetzt.ausgang.proxy } : {}) })) // M21: Attrappe sieht den Ausgang
          : modus === "node"
            ? await abrufNode(aktuell, { headers: kopf, timeoutMs }, pin)
            : await fetchImpl(aktuell, { redirect: "manual", headers: kopf, signal }));
      let res;
      try { res = await hole(false); } catch (e) {
        // Audit 3, D8: bricht die Gegenseite vor der Antwort ab, einmal neu mit frischer Verbindung, wie ein Browser. Nicht nach einem
        // Tunnelabriss oder Abbruch (beide schliessen die eigenen Verbindungen).
        if (!ABGERISSEN.test(msg(e)) || (await tunnelGrund(aufrufJetzt)) || (pool && poolGeschlossen(pool))) throw e;
        res = await hole(true);
      }
      // M9.4 (Fund um 1071): jede Antwort des Chrome-Transports wird nach dem Lesen/Verwerfen ausgetragen - sonst hielt
      // die (absichtlich nicht unref'te) Frist-Uhr von chromeAbruf kurzlebige Prozesse bis zu timeoutMs am Leben.
      try {
        const status = Number(res && res.status);
        { const abK = KRAWL_ABRUF.getStore(); if (abK && abK.t0) abK.tKopf = Date.now(); } // Erstcrawl 21.12.: Antwortkopf (TTFB)
        if (!Number.isFinite(status)) return { ok: false, grund: "antwort" };
        const s = Math.trunc(status);
        // Crawl-Tempo 20.12.: 304 nur auf eine bedingte Anfrage (If-None-Match/If-Modified-Since) - kein Weiterleiten
        if (s === 304 && extra && (extra["if-none-match"] || extra["if-modified-since"])) {
          try { if (res.body && typeof res.body.cancel === "function") await res.body.cancel(); } catch { /* best effort */ }
          return { ok: false, grund: "nicht-geaendert", status: 304, headers: antwortKoepfe(res) };
        }
        if (s >= 300 && s < 400) {
          if (hops >= maxHops) return { ok: false, grund: "zu-viele", status: s };
          const ort = res.headers && typeof res.headers.get === "function" ? res.headers.get("location") : null;
          try {
            if (res.body && typeof res.body.cancel === "function") await res.body.cancel();
          } catch {
            /* best effort: Socket freigeben */
          }
          if (!ort || typeof ort !== "string" || !ort.trim()) return { ok: false, grund: "format", status: s };
          let ziel;
          try {
            ziel = new URL(String(ort), aktuell.toString());
          } catch {
            return { ok: false, grund: "format", status: s };
          }
          // Der Guard sitzt VOR der naechsten Anfrage (M4/REV-F-5), jetzt mit DNS.
          const pz = pruefeUrl(ziel.toString());
          if (!pz.ok) return { ok: false, grund: pz.grund, status: s };
          const tgZ = await tunnelGrund();
          if (tgZ) return { ok: false, grund: tgZ };
          const az = await aufgeloestGemerkt(ziel, lookup);
          if (!az.ok) return { ok: false, grund: az.grund, status: s };
          const tz = await transportFehlt(ziel);
          if (tz) return { ...tz, status: s };
          aktuell = ziel;
          adressen = az.adressen;
          hops += 1;
          continue;
        }
        const headers = antwortKoepfe(res);
        if (s < 200 || s >= 300) {
          // M7: Sperr- und Drosselseiten (403/429/503) mit Body, damit weblese Bot-Sperren
          // und CAPTCHAs ehrlich benennen kann; andere Fehlerstatus wie bisher ohne Body.
          const fehler = { ok: false, grund: "http", status: s, headers };
          if (s === 403 || s === 429 || s === 503) {
            const b = await leseBody(res).catch(() => ({ ok: false }));
            if (b.ok) fehler.html = new TextDecoder("utf-8", { fatal: false }).decode(b.bytes);
          }
          return fehler;
        }
        const ct = (res.headers && typeof res.headers.get === "function" && res.headers.get("content-type")) || "";
        if (art.formatPruefen) {
          const fmt = pruefeFormat(ct);
          if (!fmt.ok) return { ok: false, grund: fmt.grund, status: s, contentType: String(ct) };
        }
        const body = await leseBody(res, Number.isFinite(art.maxBytes) ? art.maxBytes : FETCH_MAX_BYTES);
        if (!body.ok) return { ok: false, grund: body.grund, status: s };
        aufrufJetzt?.fortschritt?.();
        return { ok: true, status: s, contentType: String(ct), url: aktuell.toString(), bytes: body.bytes, headers };
      } finally {
        if (modus === "chrome") {
          try { if (res && res.body && typeof res.body.cancel === "function" && !res.body.locked) await res.body.cancel(); } catch {}
          abrufErledigt(res);
        }
      }
    }
  } catch (e) {
    // M4: auch ein werfender fetchImpl bleibt intern - nach aussen ist alles Ergebnis.
    return { ok: false, grund: "netz", meldung: msg(e) };
  }
}

const EXTRACT_PY = fileURLToPath(new URL("./py/extract.py", import.meta.url));
// Python-Helfer: isoliert (-I: kein PYTHONPATH, kein Skriptordner), ohne Bytecode auf der Platte (-B), Dateisperre verlangt
// (py/einsperren.py: lesen nur Interpreter, Plugin und die eigene Eingabe, schreiben nichts).
// Umgebung nur aus dieser Liste: Schluessel und Tokens des Gastgebers gehen einen Helfer nichts an, der Fremdes liest (Audit 3, D6).
const helferUmgebung = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(?:PATH|HOME|TMPDIR|TZ|LANG|LANGUAGE|LC_[A-Z]+|OMP_[A-Z_]+|TESSDATA_PREFIX|GX_WEBFETCH_[A-Z_]+)$/.test(k)));
export const helferStart = (args, stdio = ["pipe", "pipe", "pipe"], python = standardPythonPfad()) =>
  spawn(python, ["-I", "-B", ...args], { stdio, env: { ...helferUmgebung(), GX_WEBFETCH_SANDKASTEN: "1" } });
const standardPythonPfad = () =>
  process.env.GX_WEBFETCH_PYTHON ?? path.join(os.homedir(), ".local", "share", "shadowcrawllm", "venv", "bin", "python");

const PDF_EXTRACT_PY = fileURLToPath(new URL("./py/pdf_extract.py", import.meta.url));
const DOCX_EXTRACT_PY = fileURLToPath(new URL("./py/docx_extract.py", import.meta.url));
const DOK_AUSGABE_KAPPE = 16 * 1024 * 1024 + 1024; // Zeichen einer Antwortzeile (py/docx_extract.py, py/pdf_extract.py: 16 MiB)
const DOK_EXTRACT_TIMEOUT_MS = 20000; // wie der HTML-Extraktor: 20 s, dann SIGKILL
const OCR_BIN_TIMEOUT_MS = 30000;
const OCR_GESAMT_TIMEOUT_MS = 120000;
const OCR_MAX_SEITEN = 12;
const OCR_MAX_DATEI_BYTES = 32 * 1024 * 1024;
const OCR_SPRACHEN = "deu+eng";
// M6.3 K1 (Symmetrie zu den 8 MB von standardExtract): stdout/stderr-Kappe je
// Binaraufruf - der Ausrisser wird SIGKILLT und lehnt mit 'gross' ab.
const OCR_MAX_OUT_BYTES = 8 * 1024 * 1024;
const EINSPERREN_PY = fileURLToPath(new URL("./py/einsperren.py", import.meta.url));
const OCR_SPEICHER_MIB = 2048; // Adressraum je Aufruf
const OCR_DATEI_MIB = 256; // groesste Bilddatei einer Seite
/** Poppler oder Tesseract an festen Orten, nie ueber PATH; null, wenn es fehlt. */
export const ocrProgramm = (name) => (path.isAbsolute(name) ? name : ["/usr/bin", "/usr/local/bin", "/bin"].map((o) => path.join(o, name)).find((p) => fs.existsSync(p)) ?? null);

/**
 * M6.1: Byte-Abruf fuer pdf: (PDF/DOCX). Gleiche Disziplin wie standardFetchHtml:
 * SSRF-Guard vor JEDEM Hop, generischer UA + plausibler Header-Satz (M5-Naegel),
 * Timeout, Groessenkappe FETCH_MAX_BYTES, eigene Redirect-Schleife mit Kappe 5.
 * Statt html liefert bytes ein Uint8Array plus contentType - die Typ-Ableitung
 * (Endung, sonst contentType) traefft der Aufrufer. Wirft nie nach aussen.
 */
export async function standardFetchBytes(url, deps = {}) {
  const r = await abrufMitHops(url, deps, {
    art: "pdf",
    formatPruefen: false,
    maxBytes: Number.isFinite(deps.maxBytes) ? deps.maxBytes : FETCH_MAX_BYTES,
    ...(deps.grossesDokument === true ? { timeoutMs: DOK_FRIST_MS } : {}),
  });
  if (!r.ok) return r;
  return { ok: true, status: r.status, contentType: r.contentType, url: r.url, bytes: r.bytes, headers: r.headers };
}

/** M7 (Cloud-Vergleich 30.11.): Dokumentabruf fuer pdf: - wissenschaftliche PDFs liegen oft ueber
 *  2 MB (arXiv 2,1 MB); Dokumente duerfen so gross sein wie die OCR-Kappe (32 MB). */
export function standardFetchDokument(url, deps = {}) {
  return standardFetchBytes(url, { ...deps, maxBytes: DOK_MAX_BYTES });
}

/**
 * M6.1: Dokument-Extraktor (Standard-Default; Tests injizieren Fakes - Suite bleibt
 * offline). Bytes in eine temporaelle Datei, dann das passende py/-Skript im venv.
 * Die Skripte liefern text bereits block-normalisiert (pro Block eine Zeile, Blocks
 * durch Blankline getrennt) - so bleibt jeder Block woertlich zitierfahig (die
 * Hausregel istZitatQuelle lasst Blocks mit Umbruch nicht zu). textebene wird HIER
 * bestimmt (ab 80 Whitespace-komprimierten Zeichen 'echt'), damit Proxy und Injektion
 * nicht variiieren. Wirft nie nach aussen: jeder Fehler -> {ok:false, grund}.
 */
/** M36: Wurzel fuer Arbeitsdateien (fluechtiger Ordner, sonst das Temp-Verzeichnis). */
const tmpWurzelAus = (o) => (o && typeof o.tmpWurzel === "string" && o.tmpWurzel.length > 0 ? o.tmpWurzel : os.tmpdir());
export async function standardExtrahiereDokument(args = {}) {
  const typ = args && args.typ === "docx" ? "docx" : "pdf";
  const bytes = args && args.bytes;
  if (!bytes) return { ok: false, grund: "bytes fehlen" };
  let ordner = null;
  try {
    const puff = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    if (puff.length === 0) return { ok: false, grund: "leer" };
    const tmpW = tmpWurzelAus(args); // M36
    ordner = fs.mkdtempSync(path.join(tmpW, "gx-webfetch-dok-"));
    const datei = path.join(ordner, "dok." + typ);
    fs.writeFileSync(datei, puff);
    const skript = typ === "docx" ? DOCX_EXTRACT_PY : PDF_EXTRACT_PY;
    const aus = await new Promise((resolve, reject) => {
      let erledigt = false;
      const schlagzu = (e) => { if (!erledigt) { erledigt = true; reject(e); } };
      const nimm = (v) => { if (!erledigt) { erledigt = true; resolve(v); } };
      let kind;
      try { kind = helferStart([skript, datei, ...(args.fremdVerborgen === true ? ["--fremdschutz"] : []), ...(typ === "pdf" && args.layout === true ? ["--layout"] : [])]); }
      catch (e) { schlagzu(new Error("Dokument-Extraktor-Start: " + msg(e))); return; }
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => { try { kind.kill("SIGKILL"); } catch {} schlagzu(new Error("zeit")); }, DOK_EXTRACT_TIMEOUT_MS);
      // Audit S11: Ausgabe gekappt - eine stark gepackte Datei liess den Text sonst wachsen, bis der Prozess abstuerzte
      kind.stdout.on("data", (d) => {
        if (erledigt) return;
        stdout += String(d);
        if (stdout.length > DOK_AUSGABE_KAPPE) { clearTimeout(timer); try { kind.kill("SIGKILL"); } catch {} stdout = ""; schlagzu(new Error("Dokumenttext zu gross")); }
      });
      kind.stderr.on("data", (d) => { if (stderr.length < 16384) stderr += String(d); });
      kind.on("error", (e) => { clearTimeout(timer); schlagzu(e); });
      kind.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0) { schlagzu(new Error("exit " + code + ": " + String(stderr).slice(0, 200))); return; }
        nimm(stdout);
      });
    });
    const letzte = String(aus).trim().split("\n").filter(Boolean).pop() || "{}";
    const parsed = JSON.parse(letzte);
    if (!parsed || parsed.ok !== true || typeof parsed.text !== "string") {
      const grund = parsed && typeof parsed.grund === "string" ? parsed.grund : "extraktor-ergebnis";
      return { ok: false, grund };
    }
    const ergebnis = {
      ok: true,
      text: parsed.text,
      textebene: parsed.text.replace(/\s+/g, " ").trim().length >= 80 ? "echt" : "duenn",
    };
    if (typ === "pdf" && Number.isFinite(Number(parsed.seiten))) ergebnis.seiten = Math.trunc(Number(parsed.seiten));
    if (Number.isFinite(Number(parsed.verborgen)) && Number(parsed.verborgen) > 0) ergebnis.verborgen = Math.trunc(Number(parsed.verborgen)); // M32
    if (typeof parsed.title === "string" && parsed.title.trim()) ergebnis.title = parsed.title.trim();
    if (typeof parsed.arten === "string") ergebnis.arten = parsed.arten; // Seitenaufbau: ein Zeichen je Block (py/pdf_extract.py ARTEN)
    if (Number.isFinite(Number(parsed.gelesen)) && Number(parsed.gelesen) > 0) ergebnis.gelesen = Math.trunc(Number(parsed.gelesen));
    if (Array.isArray(parsed.verborgenUrls)) ergebnis.verborgenUrls = parsed.verborgenUrls.filter((u) => typeof u === "string").slice(0, 50);
    return ergebnis;
  } catch (e) {
    return { ok: false, grund: msg(e) };
  } finally {
    if (ordner) {
      try { fs.rmSync(ordner, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  }
}

/**
 * M6.2: ein Binaraufruf mit SIGKILL-Kappe (Vorbild: standardExtrahiereDokument).
 * Loest {code, stdout, stderr} auf; Start-/Zeitfehler lehnen ab (Fanger oben).
 * M6.3 K1: stdout/stderr-Kappe (OCR_MAX_OUT_BYTES, Symmetrie zu den 8 MB von
 * standardExtract) - ueber der Kappe SIGKILL + Ablehnung mit 'gross'.
 * M6.3 N2: opts.spawn ueberschreibbar (Suite injiziert einen Fake-Spawn, damit die
 * Kommando-Bausteine ohne Binaere genagelt werden koennen); Default: echter spawn.
 */
export function ocrBin(statik, args, timeoutMs, opts = {}) {
  return new Promise((resolveP, rejectP) => {
    let erledigt = false;
    let kind = null;
    let timer = null;
    const clearTimer = () => { if (timer) { try { clearTimeout(timer); } catch { /* best effort */ } } };
    const schlagzu = (e) => {
      if (erledigt) return;
      erledigt = true;
      clearTimer();
      if (kind) { try { kind.kill("SIGKILL"); } catch { /* best effort */ } }
      rejectP(e);
    };
    const nimm = (v) => {
      if (erledigt) return;
      erledigt = true;
      clearTimer();
      resolveP(v);
    };
    // Audit S11, N4: Poppler und Tesseract lesen fremde Dateien - nur im Sandkasten (py/einsperren.py: Speicher, kein Netz, Dateien
    // nur opts.lesen/opts.schreiben). Laesst er sich nicht setzen, startet das Programm nicht (Exit 97).
    const voll = opts.spawn ? statik : ocrProgramm(statik);
    if (!voll) { schlagzu(new Error("start " + statik + ": nicht installiert")); return; }
    const eingesperrt = () => helferStart([EINSPERREN_PY, "--speicher", String(OCR_SPEICHER_MIB), "--datei", String(OCR_DATEI_MIB),
      ...(opts.lesen || []).flatMap((p) => ["--lesen", p]), ...(opts.schreiben || []).flatMap((p) => ["--schreiben", p]), "--", voll, ...args]);
    try { kind = opts.spawn ? opts.spawn(statik, args, { stdio: ["pipe", "pipe", "pipe"] }) : eingesperrt(); }
    catch (e) { schlagzu(new Error("start " + statik + ": " + msg(e))); return; }
    let stdout = "";
    let stderr = "";
    timer = setTimeout(() => { schlagzu(new Error("zeit")); }, timeoutMs);
    kind.stdout.on("data", (d) => {
      stdout += String(d);
      if (!erledigt && stdout.length > OCR_MAX_OUT_BYTES) schlagzu(new Error("gross: stdout ueber " + OCR_MAX_OUT_BYTES + " Bytes"));
    });
    kind.stderr.on("data", (d) => {
      stderr += String(d);
      if (!erledigt && stderr.length > OCR_MAX_OUT_BYTES) schlagzu(new Error("gross: stderr ueber " + OCR_MAX_OUT_BYTES + " Bytes"));
    });
    kind.on("error", (e) => { schlagzu(e); });
    kind.on("close", (code) => { nimm({ code, stdout, stderr }); });
  });
}

export function ocrBefehlPdfinfo(bytesDatei) {
  return { bin: "pdfinfo", args: [String(bytesDatei)] };
}
export function ocrBefehlPdftoppm(bytesDatei, prae, seitenzahl) {
  return { bin: "pdftoppm", args: ["-r", "300", "-png", "-f", "1", "-l", String(seitenzahl), String(bytesDatei), String(prae)] };
}
export function ocrBefehlTesseract(bildPfad) {
  return { bin: "tesseract", args: [String(bildPfad), "stdout", "-l", OCR_SPRACHEN, "--psm", "4"] };
}

/**
 * M6.2: OCR-Standard (laeuft NUR bei duenner Textebene; Tests injizieren einen Fake -
 * Suite bleibt offline, keine Binaere). Systemwerkzeuge der freigegebenen Paketliste
 * (poppler-utils, tesseract-ocr, tesseract-ocr-deu/-eng) - keine pip-Pakete, keine
 * neuen Abhaengigkeiten. pdfinfo liefert die Seitenzahl (best effort), pdftoppm
 * rastert 300 DPI (seitlich gekappt auf OCR_MAX_SEITEN), tesseract liest pro Seite
 * (deu+eng, --psm 4; gemischte Spur verifiziert: 10/10 Sonden der eingefrorenen
 * Scan-Fixtures). Blocks: Blankline-Trennung, innerhalb eines Blocks einzeilig
 * (OCR-typische weiche Umbrueche zu Einzel-Leerzeichen - reine Whitespace-Aenderung,
 * erhaelt die woertliche Zitierfaehigkeit nach istZitatQuelle). Kappen: pro Aufruf
 * SIGKILL nach 30 s, gesamt 120 s, Datei <= 32 MB. Wirft nie nach aussen: jeder
 * Fehler -> {ok:false, grund}; die Verdrahtung baut dann die M6.1-duenn-Fehlerkarte.
 */
export async function standardOcrDokument(bytesDatei, opts = {}) {
  if (typeof bytesDatei !== "string" || !bytesDatei.trim()) return { ok: false, grund: "bytesDatei fehlt" };
  const start = Date.now();
  let ordner = null;
  // M6.3 N2: ueber opts.deps.spawn ist der Binar-Aufruf injizierbar (Suite bleibt
  // offline, Kommando-Naegel H2/H3); ohne Injektion laeuft der echte spawn.
  const spawnImpl = opts && opts.deps && typeof opts.deps.spawn === "function" ? opts.deps.spawn : undefined;
  const binOpts = spawnImpl ? { spawn: spawnImpl } : {};
  try {
    let stat;
    try { stat = fs.statSync(bytesDatei); }
    catch { return { ok: false, grund: "datei nicht gefunden" }; }
    if (!stat.isFile()) return { ok: false, grund: "keine datei" };
    if (stat.size === 0) return { ok: false, grund: "leer" };
    if (stat.size > OCR_MAX_DATEI_BYTES) return { ok: false, grund: "groesse" };
    let seiten = Number.isFinite(Number(opts && opts.seiten)) ? Math.trunc(Number(opts.seiten)) : NaN;
    try {
      const infoBefehl = ocrBefehlPdfinfo(bytesDatei);
      const info = await ocrBin(infoBefehl.bin, infoBefehl.args, OCR_BIN_TIMEOUT_MS, { ...binOpts, lesen: [bytesDatei] });
      const m = /\bPages:\s+(\d+)/.exec(String(info.stdout || ""));
      if (info.code === 0 && m) seiten = Math.trunc(Number(m[1]));
    } catch { /* pdfinfo ist entbehrlich; pdftoppm -l kapt seitlich */ }
    const seitenzahl = Number.isFinite(seiten) && seiten > 0 ? Math.min(seiten, OCR_MAX_SEITEN) : OCR_MAX_SEITEN;
    const tmpW = tmpWurzelAus(opts); // M36
    ordner = fs.mkdtempSync(path.join(tmpW, "gx-webfetch-ocr-"));
    const prae = path.join(ordner, "seite");
    const rasterBefehl = ocrBefehlPdftoppm(bytesDatei, prae, seitenzahl);
    await ocrBin(rasterBefehl.bin, rasterBefehl.args, OCR_BIN_TIMEOUT_MS, { ...binOpts, lesen: [bytesDatei], schreiben: [ordner] });
    const bildern = fs.readdirSync(ordner)
      .filter((n) => /^seite-\d+\.png$/.test(n))
      .sort((a, b) => Number(/(\d+)/.exec(a)[1]) - Number(/(\d+)/.exec(b)[1]));
    if (bildern.length === 0) return { ok: false, grund: "keine seiten" };
    const texte = [];
    for (const bild of bildern) {
      if (Date.now() - start > OCR_GESAMT_TIMEOUT_MS) return { ok: false, grund: "zeit" };
      const ocrBefehl = ocrBefehlTesseract(path.join(ordner, bild));
      const aus = await ocrBin(ocrBefehl.bin, ocrBefehl.args, OCR_BIN_TIMEOUT_MS, { ...binOpts, lesen: [ordner] });
      if (aus.code !== 0) return { ok: false, grund: "tesseract exit " + aus.code };
      const blocks = String(aus.stdout || "")
        .split(/\n{2,}/)
        .map((b) => b.split(/\r?\n/).map((zeile) => zeile.trim()).filter(Boolean).join(" "))
        .filter(Boolean);
      for (const b of blocks) texte.push(b); // Schleife statt Spread: sehr viele Elemente sprengen sonst den Stapel
    }
    return {
      ok: true,
      text: texte.join("\n\n"),
      seiten: Number.isFinite(seiten) && seiten > 0 ? seiten : bildern.length,
    };
  } catch (e) {
    return { ok: false, grund: msg(e) };
  } finally {
    if (ordner) {
      try { fs.rmSync(ordner, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  }
}

/** Spawn der venv-Trafilatura-Datei: stdin {html,url}, stdout eine JSON-Zeile; 20 s + kill. */
// M19.1 K8: Schalter extraktor je Instanz (createWeblese reicht ihn durch); "rs" geht als Feld an den Python-Extraktor,
// Standard ohne Feld (Anfrage bytegleich wie bisher).
const extraktorFeld = (art) => (art === "rs" ? { extraktor: "rs" } : {});
export function standardExtract(html, url, art = "trafilatura") {
  return pythonJson(EXTRACT_PY, { html, url, ...extraktorFeld(art) }, "Extraktor");
}

// ---------- M8 extraktorDienst: dauerhafte Python-Prozesse statt eines Starts je Seite ----------
// Ein kleiner Pool (bis DIENST_MAX Prozesse, je einer arbeitet einen Auftrag nach dem anderen ab),
// damit der grosse Crawl parallel extrahieren kann. Jeder Auftrag traegt eine id, die Python
// zurueckgibt - eine Antwort wird nur dem Auftrag mit derselben id zugeordnet (Review M8 #1).
const DIENST_LEERLAUF_MS = 60000;
const DIENST_MAX = 3;
const PY_AUSGABE_KAPPE = 8 * 1024 * 1024;
const EXTRACT_DIENST_PY = fileURLToPath(new URL("./py/extract_dienst.py", import.meta.url));
const dienste = new Set();
let auftragsNummer = 0;

function starteDienst(vorwaermen = false) {
  // M17.4 Korrektur 2: --vorwaermen nur fuer vorgestartete Prozesse (ein Auftrag nach Bedarf wartete sonst darauf).
  const kind = helferStart([EXTRACT_DIENST_PY, ...(vorwaermen ? ["--vorwaermen"] : [])]);
  kind.stdout.setEncoding("utf8"); // Mehrbyte-Zeichen ueber Stueckgrenzen bleiben ganz (Review M8 #2)
  const z = { kind, teile: [], laenge: 0, warte: null, tot: false, leer: null, kette: Promise.resolve(), offen: 0 };
  const sterben = (grund) => {
    if (z.tot) return;
    z.tot = true;
    dienste.delete(z);
    if (z.leer) clearTimeout(z.leer);
    try { kind.kill("SIGKILL"); } catch {}
    if (z.warte) { clearTimeout(z.warte.timer); z.warte.reject(new Error(grund)); z.warte = null; }
  };
  z.sterben = sterben;
  kind.stdout.on("data", (stueck) => {
    if (z.tot) return;
    let i = stueck.indexOf("\n");
    if (i < 0) {
      z.teile.push(stueck);
      z.laenge += stueck.length;
      if (z.laenge > PY_AUSGABE_KAPPE) sterben("Extraktor-Ausgabe ueber Kappe, gekillt");
      return;
    }
    let rest = stueck;
    while (i >= 0) {
      const zeile = z.teile.join("") + rest.slice(0, i);
      z.teile = [];
      z.laenge = 0;
      rest = rest.slice(i + 1);
      const w = z.warte;
      z.warte = null;
      if (w) { clearTimeout(w.timer); w.resolve(zeile); }
      i = rest.indexOf("\n");
    }
    if (rest) { z.teile.push(rest); z.laenge = rest.length; }
  });
  kind.stderr.on("data", () => {}); // Warnungen der venv (urllib3) verwerfen
  kind.stdin.on("error", () => {});
  kind.on("error", (e) => sterben("Extraktor-Prozess: " + msg(e)));
  kind.on("close", (code) => sterben("Extraktor-Exit " + code));
  dienste.add(z);
  return z;
}

/** Ruhender Dienst haelt die Event-Loop nicht am Leben. */
function dienstRef(z, an) {
  for (const x of [z.kind, z.kind.stdin, z.kind.stdout, z.kind.stderr]) {
    try { an ? x.ref?.() : x.unref?.(); } catch {}
  }
}

/** Freien Prozess nehmen, sonst einen neuen bis max (M17.4: extraktorPool, sonst DIENST_MAX), sonst den mit der
 *  kuerzesten Schlange. */
function waehleDienst(max = DIENST_MAX) {
  const lebend = [...dienste].filter((z) => !z.tot);
  const frei = lebend.find((z) => z.offen === 0);
  if (frei) return frei;
  if (lebend.length < max) return KRAWL.exit(starteDienst); // M17.4: Prozess haelt keinen Crawl-Kontext fest
  return lebend.sort((x, y) => x.offen - y.offen)[0];
}

/** M17.4: bis zu n Dienst-Prozesse vorstarten (parallel zu robots/Sitemap/Startseite); mit vorwaermen (Korrektur 2,
 *  Schalter extraktorVorwaermen) importieren sie trafilatura und bauen dessen Tabellen schon jetzt statt beim
 *  ersten Auftrag. Ruhend wie nach einem Auftrag: halten die Event-Loop nicht und enden nach DIENST_LEERLAUF_MS. */
export function vorwaermeDienst(n, vorwaermen = false) {
  let lebend = [...dienste].filter((z) => !z.tot).length;
  while (lebend < n) {
    const z = KRAWL.exit(() => starteDienst(vorwaermen));
    lebend += 1;
    dienstRef(z, false);
    z.leer = setTimeout(() => { if (z.offen === 0) z.sterben("Leerlauf"); }, DIENST_LEERLAUF_MS);
    z.leer.unref?.();
  }
}

export function beendeExtraktorDienst() {
  for (const z of [...dienste]) z.sterben("Extraktor-Dienst beendet");
}

/** Wie standardExtract, aber ueber den dauerhaften Prozess (py/extract_dienst.py). */
export function dienstExtract(html, url, max = DIENST_MAX, art = "trafilatura") {
  const z = waehleDienst(max);
  z.offen += 1;
  if (z.leer) { clearTimeout(z.leer); z.leer = null; }
  const id = ++auftragsNummer;
  const lauf = z.kette.then(() => new Promise((resolve, reject) => {
    if (z.tot) { reject(new Error("Extraktor-Dienst beendet")); return; }
    dienstRef(z, true);
    z.warte = {
      resolve,
      reject,
      // Zeitkappe: Prozess sofort als tot markieren - kein weiterer Auftrag landet bei ihm (Review M8 #1).
      timer: setTimeout(() => {
        const w = z.warte;
        z.warte = null;
        z.sterben("Extraktor-Timeout");
        if (w) w.reject(new Error(`Extraktor-Timeout nach ${EXTRACT_TIMEOUT_MS / 1000}s, Prozess gekillt`));
      }, EXTRACT_TIMEOUT_MS),
    };
    try { z.kind.stdin.write(JSON.stringify({ id, html, url, ...extraktorFeld(art) }) + "\n"); }
    catch (e) { clearTimeout(z.warte.timer); z.warte = null; reject(new Error("Extraktor-Eingabe: " + msg(e))); }
  })).then((zeile) => {
    let a;
    try { a = JSON.parse(zeile); } catch { throw new Error("Extraktor lieferte kein JSON"); }
    if (!a || a.id !== id) { z.sterben("Extraktor-Antwort ohne passende id"); throw new Error("Extraktor-Antwort gehoert zu einem anderen Auftrag"); }
    if (a.ok !== true) throw new Error(`Extraktor-Exit ${a.code}: ${a.grund || "kein Grund"}`);
    return a.ergebnis;
  }).finally(() => {
    z.offen -= 1;
    if (!z.tot && z.offen === 0) {
      dienstRef(z, false);
      z.leer = setTimeout(() => { if (z.offen === 0) z.sterben("Leerlauf"); }, DIENST_LEERLAUF_MS);
      z.leer.unref?.();
    }
  });
  z.kette = lauf.catch(() => {});
  return lauf;
}

const STRUKTUR_PY = fileURLToPath(new URL("./py/struktur.py", import.meta.url));

/** M7 (schema:): strukturierte Daten ueber py/struktur.py (lxml aus der venv). -> {daten, belege} */
export function standardExtrahiereStruktur(html, url, schema) {
  return pythonJson(STRUKTUR_PY, { html, url, schema }, "Struktur");
}

/** Python-Helfer im venv mit stdin-JSON-Protokoll, 20-s-Kill und 8-MB-Ausgabekappe. */
function pythonJson(skript, eingabe, name) {
  return new Promise((resolve, reject) => {
    let erledigt = false;
    const schlagzu = (e) => { if (!erledigt) { erledigt = true; reject(e); } };
    const nimm = (v) => { if (!erledigt) { erledigt = true; resolve(v); } };
    let kind;
    try { kind = helferStart([skript]); }
    catch (e) { schlagzu(new Error(name + "-Start fehlgeschlagen: " + msg(e))); return; }
    kind.stdout.setEncoding("utf8"); // Review M8 #2: Mehrbyte-Zeichen ueber Stueckgrenzen
    kind.stderr.setEncoding("utf8");
    let aus = "";
    let fehler = "";
    let tot = false;
    let ueberkappe = false;
    const timer = setTimeout(() => { tot = true; try { kind.kill("SIGKILL"); } catch {} }, EXTRACT_TIMEOUT_MS);
    kind.stdout.on("data", (d) => {
      aus += String(d);
      if (aus.length > PY_AUSGABE_KAPPE) { ueberkappe = true; try { kind.kill("SIGKILL"); } catch {} }
    });
    kind.stderr.on("data", (d) => { fehler += String(d); if (fehler.length > 16384) fehler = fehler.slice(0, 16384); });
    kind.on("error", (e) => { clearTimeout(timer); schlagzu(new Error(name + "-Prozess: " + msg(e))); });
    kind.on("close", (code) => {
      clearTimeout(timer);
      if (tot) return schlagzu(new Error(`${name}-Timeout nach ${EXTRACT_TIMEOUT_MS / 1000}s, Prozess gekillt`));
      if (ueberkappe) return schlagzu(new Error(name + "-Ausgabe ueber Kappe, gekillt"));
      if (code !== 0) return schlagzu(new Error(`${name}-Exit ${code}: ${fehler.trim().slice(0, 300) || "kein stderr"}`));
      try { nimm(JSON.parse(aus)); }
      catch { schlagzu(new Error(name + " lieferte kein JSON")); }
    });
    kind.stdin.on("error", () => {}); // EPIPE wenn der Prozess frueh stirbt; close meldet den Exit
    try { kind.stdin.end(JSON.stringify(eingabe)); }
    catch (e) { clearTimeout(timer); schlagzu(new Error(name + "-Eingabe: " + msg(e))); }
  });
}

/**
 * M1-Pflichtexport: der kalibrierte Tokenzaehler (Klassenheuristik, positive Gewichte).
 * Eine einzige Quelle fuer Kartenbudget, details.tokens und das Korpus-Harness
 * (mess/korpus.mjs) - Tests und CLI rechnen damit zwangslaeufig mit demselben Mass.
 * Rundet, liefert mindestens 1 (auch fuer leeren Text), wirft nie.
 */
export function zaehleTokens(text) {
  const s = String(text ?? "");
  let buchstaben = 0;
  let ziffern = 0;
  for (const zeichen of s) {
    const c = zeichen.codePointAt(0);
    const istLateinisch =
      (c >= 65 && c <= 90) || // A-Z
      (c >= 97 && c <= 122) || // a-z
      BUCHSTABEN_EXTRA.has(c); // AE, OE, UE, ae, oe, ue, ss
    if (istLateinisch) buchstaben += 1;
    else if (c >= 48 && c <= 57) ziffern += 1; // 0-9
  }
  const uebrige = s.length - buchstaben - ziffern; // Interpunktion, Whitespace, Sonderzeichen
  const wert = buchstaben * GEWICHT_BUCHSTABEN + ziffern * GEWICHT_ZIFFERN + uebrige * GEWICHT_UEBRIGE;
  return Math.max(1, Math.round(wert));
}

/** Standardabhaengigkeit des Werkzeuges: derselbe exportierte Zaehler wie oben. */
export function standardTokenCount(text) {
  return zaehleTokens(text);
}

/** M5.2 Rettungsleine (Best-Effort): <origin>/llms.txt holen; null bei jeder Abweichung, wirft nie. */
export async function standardFetchLlmsTxt(url, userAgent, deps = {}) {
  try {
    // v0.2.0 (fix 6, Review P2-6): llms.txt liegt an der Ursprungs-Wurzel. Frueher
    // haengte der Pfad "/llms.txt" an die ganze Seiten-URL (".../artikel-123/llms.txt",
    // bei Query sogar "?id=5/llms.txt") und traf auf Unterseiten praktisch nie.
    const u = new URL("/llms.txt", String(url));
    // v0.2.0 (fix 2): dieselbe Abrufschleife wie der WEB-Pfad - pruefeUrl + DNS vor
    // JEDEM Hop, redirect manual statt blindem follow. Best-Effort heisst weiterhin:
    // jede Ablehnung liefert null, nie eine Exception.
    const d = deps && typeof deps === "object" ? deps : {};
    // M5/UA-Naegel F2: zweiter, optionaler Parameter (ohne ihn: generischer UA).
    const r = await abrufMitHops(u.toString(), { fetchImpl: d.fetchImpl, lookup: d.lookup, userAgent, land: d.land, dnsPin: d.dnsPin, timeoutMs: d.timeoutMs, transport: d.transport, zielTransport: d.zielTransport }, {
      art: "text",
      formatPruefen: false,
      timeoutMs: LLMS_TIMEOUT_MS,
    });
    if (!r.ok) return null;
    const text = new TextDecoder("utf-8", { fatal: false }).decode(r.bytes);
    if (typeof text !== "string" || text.trim().length === 0) return null;
    return { status: r.status, text };
  } catch {
    return null; // Best-Effort: jeder Fehler bedeutet "kein llms.txt"
  }
}

// ---------- M2: Karten aus Fremd-Payloads, After-Hook, llms-Fast-Pfad ----------

function zerlegeSaetze(text, basis) {
  const teile = [];
  const re = /\. (?=[A-ZÄÖÜÄÖÜ\u201E0-9])/g;
  let start = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    const ende = m.index + 1; // der Punkt bleibt im Fragment, das Leerzeichen nicht
    const fragment = text.slice(start, ende).trim();
    if (fragment.length > 0) teile.push({ text: fragment, pos: basis + start });
    start = ende + 1;
  }
  const rest = text.slice(start).trim();
  if (rest.length > 0) teile.push({ text: rest, pos: basis + start });
  return teile;
}

/** Register-/Zahlen-Token fuer die Nummern-/Zahlenzeile (z. B. "HRA 1247", "2026"). */
function zahleNummern(text) {
  const funde = [];
  const re = /\b(?:[A-ZÄÖÜÄÖÜ]{1,6} \d{1,7}|\d{3,8})\b/g;
  let m;
  while (funde.length < 6 && (m = re.exec(text)) !== null) {
    if (!funde.includes(m[0])) funde.push(m[0]);
  }
  return funde;
}

/**
 * Gemeinsamer Kartenbauer fuer Fremd-Payloads und llms.txt: M1-Regeln unveraendert
 * (istZitatQuelle als einzige Zitatsquelle: Umbruch-Sperre, Boilerplate-Marker;
 * zaehleTokens-basierte Budget-Streichung wie in F1: erst Nummernzeile, dann Zitate
 * bis minZitate). Ueberbreite Bloecke (die alone das Budget sprengen) werden per
 * zerlegeSaetze zitierbar; normale Bloecke bleiben komplett zitierbar. Liefert null,
 * wenn weniger als minZitate Kerne uebrig bleiben.
 */
function payloadKarteBaue(kfg, zaehle, beschriftung, bloecke, opts = {}) {
  const quelleZeilen = Array.isArray(opts.quelleZeilen) ? opts.quelleZeilen : [];
  const grundtext =
    typeof opts.grundtext === "string"
      ? opts.grundtext
      : bloecke.map((b) => (b && typeof b.text === "string" ? b.text : "")).join("\n\n");
  const kandidaten = [];
  for (const b of bloecke) {
    if (!b || typeof b.text !== "string") continue;
    if (!istZitatQuelle(b.text)) continue; // M1-Regel: Umbruch/Boilerplate scheidet aus
    if (zaehle(b.text) > kfg.budgetTokens) {
      for (const s of zerlegeSaetze(b.text, b.pos | 0)) {
        if (istZitatQuelle(s.text)) kandidaten.push(s);
      }
    } else {
      kandidaten.push({ text: b.text, pos: b.pos | 0 });
    }
  }
  if (kandidaten.length < kfg.minZitate) return null;
  const nummern = opts.mitNummern === false ? [] : zahleNummern(grundtext);
  const nummernZeile = nummern.length > 0 ? "Nummern/Zahlen: " + nummern.join(", ") : null;
  let anzahl = Math.min(kandidaten.length, kfg.maxZitate);
  const baue = (n, mitNummern) => {
    const linien = [beschriftung, ...quelleZeilen, `Zitate (${n}):`];
    for (let i = 0; i < n; i += 1) {
      const b = kandidaten[i];
      linien.push(`${i + 1}. ${AUF}${b.text}${ZU} (Pos. ${b.pos})`);
    }
    if (mitNummern && nummernZeile) linien.push(nummernZeile);
    return linien.join("\n");
  };
  let text = baue(anzahl, true);
  if (zaehle(text) > kfg.budgetTokens) {
    text = baue(anzahl, false); // erst Nummernzeile streichen (F1-Reihenfolge)
    while (zaehle(text) > kfg.budgetTokens && anzahl > kfg.minZitate) {
      anzahl -= 1;
      text = baue(anzahl, false);
    }
  }
  return { text, anzahl, budgetUeberschritten: zaehle(text) > kfg.budgetTokens };
}

function prosaicAusreichend(text) {
  if (typeof text !== "string") return false;
  if (!/[.!?]/.test(text)) return false; // Satzende-Zeichen muss vorhanden sein
  let woerter = 0;
  for (const w of text.split(/\s+/)) {
    if (/[a-zA-ZÄÖÜäöüß]/.test(w)) woerter += 1;
  }
  return woerter >= 6;
}

function payloadQuelle(payload) {
  if (payload && typeof payload === "object" && payload.result && typeof payload.result === "object") {
    return payload.result;
  }
  return payload && typeof payload === "object" ? payload : {};
}

function payloadUrl(payload, quelle) {
  if (payload && typeof payload.url === "string" && payload.url) return payload.url;
  if (quelle && typeof quelle.url === "string" && quelle.url) return quelle.url;
  if (payload && payload.args && typeof payload.args.url === "string" && payload.args.url) return payload.args.url;
  return null;
}

/**
 * Vertrag 1: Karte aus einem Fremd-Payload (web_fetch: result.content[].text bei
 * \n\n-Bloecke plus result.title; tavily_search: result.results[] mit Quellen-
 * sicht). Muell (nur Whitespace / nichts Zitierbares) liefert null ohne Exception;
 * ein interner Fehler (auch werfende deps) ist ebenfalls null – der Hook behaelt
 * dann das Original. Wirft niemals nach aussen.
 */
export async function karteAusPayload(opts = {}) {
  try {
    const toolName = typeof opts.toolName === "string" ? opts.toolName : "";
    const kfg = resolveConfig(opts.cfg, () => {});
    const deps = opts.deps && typeof opts.deps === "object" ? opts.deps : {};
    const zaehle = (t) => {
      const n = typeof deps.tokenCount === "function" ? deps.tokenCount : standardTokenCount;
      const v = Number(n(t));
      if (!Number.isFinite(v)) throw new Error("tokenCount liefert keine Zahl");
      return v;
    };
    const payload = opts.payload;
    const quelle = payloadQuelle(payload);
    const url = payloadUrl(payload, quelle);
    // Fehler-Payload (z. B. fehler-403-Fixtur): error-Feld oder Status >= 400.
    const err = quelle.error && typeof quelle.error === "object" ? quelle.error : null;
    const statusZahl = err ? Number(err.status) : Number(quelle.status);
    const status = Number.isFinite(statusZahl) ? Math.trunc(statusZahl) : null;
    if (err || (status !== null && status >= 400)) {
      const grund =
        (err && typeof err.message === "string" && err.message) ||
        (typeof quelle.error === "string" && quelle.error) ||
        (status !== null ? "HTTP-Fehler" : "Fehler ohne Angabe");
      const roh =
        (err && typeof err.body === "string" && err.body) ||
        (err && typeof err.html === "string" && err.html) ||
        (err && typeof err.message === "string" && err.message) ||
        (typeof quelle.body === "string" && quelle.body) ||
        (typeof quelle.html === "string" && quelle.html) ||
        JSON.stringify(quelle);
      const linien = [
        `Payload-Fehler (${toolName || "fremd"})`,
        `URL: ${url ?? "unverfuegbar"}`,
        `Grund: ${status !== null ? "HTTP-Status " + status + " – " : ""}${grund}`,
      ];
      const rohText = String(roh).slice(0, kfg.rohFallbackZeichen);
      if (rohText) linien.push(`Roh-Rohling (hart gekuerzt auf ${kfg.rohFallbackZeichen} Zeichen):`, rohText);
      const text = linien.join("\n");
      return {
        content: [{ type: "text", text }],
        details: { ok: false, mode: "karte", url, cached: false, quelle: "payload", grund, status, tokens: zaehle(text) },
      };
    }
    let bloecke = [];
    const quelleZeilen = [];
    let grundtext = "";
    let titel = null;
    if (toolName === "tavily_search" && Array.isArray(quelle.results)) {
      let lauf = 0;
      for (const r of quelle.results) {
        if (!r || typeof r !== "object") continue;
        const roh = typeof r.content === "string" ? r.content : (typeof r.snippet === "string" ? r.snippet : "");
        const text = roh.trim();
        if (!text) continue;
        bloecke.push({ text, pos: lauf });
        lauf += text.length + 2;
        const titelR = typeof r.title === "string" ? r.title.trim() : "";
        const urlR = typeof r.url === "string" ? r.url.trim() : "";
        quelleZeilen.push(`Quelle ${quelleZeilen.length + 1}: ${titelR || urlR || "ohne Titel"}${urlR ? " (" + urlR + ")" : ""}`);
      }
      grundtext = bloecke.map((b) => b.text).join("\n\n");
    } else {
      const eintraege = Array.isArray(quelle.content) ? quelle.content : [];
      const texte = eintraege
        .filter((c) => c && c.type === "text" && typeof c.text === "string")
        .map((c) => c.text);
      grundtext = texte.join("\n\n");
      let basis = 0;
      for (const t of texte) {
        let innen = 0;
        for (const s of t.split("\n\n")) {
          const text = s.trim();
          if (text) {
            const fund = t.indexOf(text, innen);
            bloecke.push({ text, pos: basis + (fund >= 0 ? fund : innen) });
          }
          innen += s.length + 2;
        }
        basis += t.length + 2;
      }
      if (typeof quelle.title === "string" && quelle.title.trim()) titel = quelle.title.trim();
    }
    const karte = payloadKarteBaue(kfg, zaehle, `Payload-Karte (${toolName || "fremd"})`, bloecke, {
      quelleZeilen,
      grundtext,
    });
    if (!karte) return null; // unbrauchbarer Payload: Fail-open-Signal des Vertrags
    const details = {
      ok: true,
      mode: "karte",
      url,
      cached: false,
      quelle: "payload",
      tokens: zaehle(karte.text),
      zitate: karte.anzahl,
      budget: kfg.budgetTokens,
      toolName,
    };
    if (titel) details.titel = titel;
    if (karte.budgetUeberschritten) details.budgetUeberschritten = true;
    return { content: [{ type: "text", text: karte.text }], details };
  } catch {
    return null; // Fail-open: auch ein interner Fehler liefert nur null, nie eine Exception
  }
}

/**
 * M4.1/F-R4 (Kernel-Haengerschutz, M4/Gelerntes 3): fs.mkdirSync(..., {recursive:true})
 * liefert auf diesem Host unter '/proc/...' nie zurueck (empirisch belegt). Deshalb wird
 * nicht-rekursiv angelegt: EEXIST (Ordner vorhanden) ist der Normalfall, ENOENT/EPERM
 * (unanlegbar) wird still hingenommen - das anschliessende writeFileSync wirft sofort,
 * der catch des Aufrufers reagiert fail-open. Wirft nie nach aussen, haengt nie.
 */
function ordnerAnlegen(ordner, f = fs) {
  try {
    f.mkdirSync(ordner);
  } catch {
    /* EEXIST ist der Normalfall; ENOENT/EPERM: das Schreiben darunter fail-open */
  }
}

/**
 * M4.1 (Rotationskappe, M4-Ueberhang aus dem Abschlussbericht): original-*.json wurden
 * von der storeMaxBytes-Vertreibung bisher nicht erfasst. Nach jedem original-Write gilt
 * die FIFO-Kappe fuer alle original-*.json unter stateDir (rekursiv): Anzahl strikt
 * unter 4 UND gesamtBytes hoechstens max(konfiguriertes storeMaxBytes, groesste einzelne
 * original-Datei). Geloescht wird altester-zuerst (ISO-Zeitstempel im Namen ->
 * lexikografisch sortierbar, wie bei den store-Dateien); die neueste bleibt stets
 * erhalten, denn eine einzelne Datei ist hoechstens so gross wie ihre eigene Groesse und
 * damit die Kappe. Die Anzahlgrenze ist eine absolute Obergrenze (unabhaengig von der
 * Konfiguration): auch bei der grossen DEFAULTS-Kappe bestehen hoechstens 3 Originale.
 * Best effort, wirft nie (fail-open wie der Store selbst).
 */
const ORIGINAL_ANZAHL_KAPPE = 4;

/**
 * 0.8.4 (Audit B1): Datenordner unter stateDir, die das Plugin selbst befuellt und die in die
 * storeMaxBytes-Kappe zaehlen. Alle anderen Unterordner (brave/, venv/, node/ ...) sind
 * Programmablagen und zaehlen nicht.
 */
export const DATEN_ORDNER = Object.freeze(["store", "cache", "pdfs", "screens", "crawl", "sitzungen"]);
function rotiereOriginale(sdir, cfg) {
  try {
    const dateien = [];
    const lauf = (ordner) => {
      for (const e of fs.readdirSync(ordner, { withFileTypes: true })) {
        const p = path.join(ordner, e.name);
        if (e.isDirectory()) lauf(p);
        else if (e.isFile() && /^original-.*\.json$/i.test(e.name)) dateien.push(p);
      }
    };
    lauf(sdir);
    dateien.sort(); // Filename-Zeit aufsteigend (aelteste zuerst)
    const groesse = (p) => {
      try {
        return fs.statSync(p).size;
      } catch {
        return 0;
      }
    };
    const kappeCfg = Number(cfg && cfg.storeMaxBytes);
    const untereKappe = Number.isFinite(kappeCfg) && kappeCfg > 0 ? kappeCfg : DEFAULTS.storeMaxBytes;
    let gesamt = 0;
    for (const p of dateien) gesamt += groesse(p);
    for (;;) {
      if (dateien.length < ORIGINAL_ANZAHL_KAPPE) {
        let groesste = 0;
        for (const p of dateien) {
          const g = groesse(p);
          if (g > groesste) groesste = g;
        }
        if (gesamt <= Math.max(untereKappe, groesste)) break;
      }
      if (dateien.length <= 1) break; // die neueste Datei bleibt stets erhalten
      const alt = dateien.shift();
      const weg = groesse(alt);
      try {
        fs.rmSync(alt, { force: true });
      } catch {
        /* schon weg */
      }
      gesamt -= weg;
    }
  } catch {
    /* Rotationskappe ist best effort, niemals ein Kartenfehler */
  }
}

/**
 * Vertrag 2 (After-Hook): tauglicher Fremd-Payload -> ERSETZENDES toolResult
 * {content, details} mit details.staucht === true und Token-Abgleich
 * (details.tokensOriginal ueber die serialisierte Original-Antwort); untauglich oder
 * interner Fehler -> das ORIGINAL-toolResult unveraendert. Wirft NIEMALS (fail-open).
 */
export async function hakenNachDerReihe(event, cfg, deps = {}) {
  let original;
  try {
    original = event && typeof event === "object" ? event.toolResult : undefined;
  } catch {
    original = undefined;
  }
  try {
    const d = deps && typeof deps === "object" ? deps : {};
    const toolName = event && typeof event.toolName === "string" ? event.toolName : "";
    const spurlosHook = Boolean(cfg && cfg.nurArbeitsspeicher === true);
    if (toolName === "web_fetch" && original !== undefined && !spurlosHook) {
      const zeitMs = typeof d.now === "function" ? Number(d.now()) : Date.now();
      const zeit = new Date(Number.isFinite(zeitMs) ? zeitMs : Date.now()).toISOString();
      let urlText = null;
      if (original && typeof original === "object" && typeof original.url === "string" && original.url) {
        urlText = original.url;
      } else if (event.toolInput && typeof event.toolInput === "object" && typeof event.toolInput.url === "string" && event.toolInput.url) {
        urlText = event.toolInput.url;
      }
      const dateiText = JSON.stringify({ url: urlText, zeit, toolResult: original }); // wirft bei zirkulaer -> Aussen-catch
      const sdir = typeof d.stateDir === "string" && d.stateDir.length > 0 ? d.stateDir : null;
      if (sdir) {
        try {
          const kurz = crypto.createHash("sha1").update(String(urlText || "") + "|" + zeit).digest("hex").slice(0, 8);
          // Kein rekursives mkdir: auf diesem Host haengt fs.mkdirSync(..., {recursive:true})
          // fuer '/proc/...' im Syscall endlos (empirisch belegt, Kernel 7.0);
          // nicht-rekursiv liefert sofort EEXIST (Ordner da -> Normalfall) oder ENOENT
          // (unanlegbar -> writeFileSync darunter wirft sofort, innerer catch -> fail-open).
          try { fs.mkdirSync(sdir); } catch { /* existiert schon oder ist unanlegbar */ }
          fs.writeFileSync(path.join(sdir, "original-" + zeit.replace(/[:.]/g, "-") + "-" + kurz + ".json"), dateiText, "utf8");
          // M4.1 (Rotationskappe): nach JEDEM original-Schreiben muss die FIFO-Kappe auch
          // fuer original-*.json gelten (bisher kehrten nur store/cache die Kappe).
          rotiereOriginale(sdir, cfg);
        } catch {
        }
      }
    }
    const karte = await karteAusPayload({
      toolName,
      payload: original,
      cfg: cfg ?? undefined,
      deps: d,
    });
    if (!karte) return original; // untauglicher Payload: Original bleibt unangetastet
    const zaehler = typeof d.tokenCount === "function" ? d.tokenCount : standardTokenCount;
    const rohZahl = Number(zaehler(JSON.stringify(original)));
    const details = { ...karte.details, staucht: true, tokensOriginal: Number.isFinite(rohZahl) ? rohZahl : 0 };
    return { content: karte.content, details };
  } catch {
    return original; // interner Fehler: nie werfen, Original ausliefern
  }
}

export function registriere(api, cfg, opts = {}) {
  try {
    if (!api || typeof api.on !== "function") return;
    const grundCfg = cfg ?? DEFAULTS;
    const handler = async (event) => {
      try {
        const sdir =
          opts && typeof opts.stateDir === "string" && opts.stateDir.length > 0
            ? opts.stateDir
            : path.join(os.homedir(), ".local", "share", "shadowcrawllm");
        return await hakenNachDerReihe(event, grundCfg, {
          tokenCount: standardTokenCount,
          now: () => Date.now(),
          stateDir: sdir,
        });
      } catch {
        try {
          return event.toolResult;
        } catch {
          return undefined;
        }
      }
    };
    api.on("toolEvent", handler);
  } catch {
    /* die Registrierung selbst darf nie werfen */
  }
}

// ---------- Fabrik ----------

const BESCHREIBUNG =
  "Weblese: Webseite als Evidenzkarte (URL, Titel, Datum, 3-8 woertliche Zitate mit Position, " +
  "Entities/Kennzahlen zu query) statt Rohtext; mode pull liefert den gespeicherten Volltext. " +
  "raw:true haengt der Karte den gespeicherten Volltext als details.rohText an (kein Neufetch). " +
  "pdf:'<http(s)-URL|sha16>' liest PDF/DOCX als Volltext-Karte (typ:'docx' optional bei sha16 ohne Endung). " +
  "delete:'<url|sha16>' entfernt Store-, Cache- und Index-Eintrag sowie die Original-Dateien dieser URL. " +
  "search:'<query>' sucht keylos ueber DuckDuckGo-HTML (generischer UA) und liefert im SELBEN Aufruf Karten der besten k Treffer (k 1..5, Default 3, Gesamttokenkappe 2x Kartenbudget). " +
  "crawl:'<start-url>' liest eine same-origin-Seitensammlung (tiefe 0..2, maxSeiten 1..12, pfadErlaubt/pfadBlockiert) als Karte je Seite plus Map (titel/url) in details; sequenziell ohne Pause (crawlPauseMs 0..5000 ms bestellt Abstand + Jitter); Gesamtkappe Default 3x Kartenbudget, hart. " +
  "gross:true macht daraus einen grossen Crawl (tiefe 0..5, maxSeiten 1..100, Sitemap, robots.txt, gleichzeitig 1..4; Seiten ueber der Kappe werden ohne Karte gespeichert und per pull lesbar); von robots.txt gesperrte Seiten kommen nach den offenen und tragen robots:'gesperrt'. " +
  "map:'<url>' listet die URLs einer Site aus Sitemap und Startseite (limit, suche), ohne sie zu lesen. " +
  "JavaScript-Seiten rendert weblese selbst im Headless-Browser (render auto/immer/nie); aktionen (klick, tippe, scroll, warte, warteAuf, taste) laufen vor dem Lesen; screenshot speichert ein PNG. " +
  "schema (JSON-Schema) liefert strukturierte Daten mit woertlichem Beleg je Feld (details.json). maxAge (s) nimmt eine juengere Cache-Karte ohne Abruf. sprache/mobil waehlen die Fassung der Seite. " +
  "Bot-Sperren und CAPTCHAs werden benannt, nicht umgangen.";

const PARAMETER = {
  url: { type: "string", description: "http(s)-URL der Seite" },
  mode: { type: "string", enum: ["karte", "pull"], description: "karte = Evidenzkarte, pull = Volltext aus dem lokalen Store" },
  query: { type: "string", description: "optional: Begriff(e); Fundstellen erscheinen als Zitat + Position in der Entities-/Zahlenzeile" },
  budget: { type: "number", description: "optional: Tokenbudget der Karte (geklemmt 200-6000)" },
  // M5/F-7 Nagel-Vertrag 2: raw:true ergaenzt details.rohText (Volltext aus dem Store),
  // die Karte selbst bleibt bytegleich. raw:false/fehlend = Altverhalten ohne jedes roh-Feld.
  raw: { type: "boolean", description: "optional (mode karte): zusaetzlich details.rohText = gespeicherter Volltext; ohne Store-Eintrag rohText:null + rohGrund:'kein-store'" },
  // M5/F-7 Nagel-Vertrag 1: Loeschbefehl OHNE url/mode; kein Netz, wirft nie.
  delete: { type: "string", description: "Loeschbefehl statt Abruf: URL oder 16-stelliger sha16 - entfernt store/<sha16>.md, cache/<sha16>.json, die Index-Zeile(n) und die original-*.json dieser URL" },
  pdf: { type: "string", description: "PDF/DOCX als Volltext-Karte statt url: http(s)-URL ODER 16-stelliger sha16 (dann Bytes aus stateDir/pdfs/); duenne Textebene meldet 'ocr-erforderlich'" },
  typ: { type: "string", enum: ["pdf", "docx"], description: "optional (nur zur pdf:-sha16-Variante): Endung/Extraktor, Standard 'pdf'" },
  search: { type: "string", description: "Suche statt url: Query fuer die keylose DuckDuckGo-HTML-SERP (generischer UA, kein Api-Key) - liefert im selben Aufruf eine Evidenzkarte je Treffer" },
  k: { type: "number", description: "optional (nur zu search): Anzahl Karten, geklemmt 1..5, Default 3; Gesamttokenkappe = 2x Kartenbudget" },
  gesamtKappe: { type: "number", description: "optional (zu search und crawl): Gesamttokenkappe ueber alle Karten; Default 2x Kartenbudget (search) bzw. 3x (crawl), geklemmt von einer ganzen Karte bis vierfach" },
  crawl: { type: "string", description: "Crawl statt url: Start-URL einer same-origin-Seitensammlung - Karte je Seite plus Map (titel/url) in details, sequenziell ohne Pause (crawlPauseMs bestellt Abstand)" },
  tiefe: { type: "number", description: "optional (nur zu crawl): Linktiefe ab Start, geklemmt 0..2, Default 2" },
  maxSeiten: { type: "number", description: "optional (nur zu crawl): harte Seitenkappe, geklemmt 1..12, Default 12" },
  pfadErlaubt: { type: "array", description: "optional (nur zu crawl): Substring-Liste erlaubter Pfade; die Startseite ist immer dabei" },
  pfadBlockiert: { type: "array", description: "optional (nur zu crawl): Substring-Liste gesperrter Pfade - solche Seiten werden nie abgerufen" },
  crawlPauseMs: { type: "number", description: "optional (nur zu crawl): Abstand ZWISCHEN den Abrufen in ms (0..5000, Default 0 = ohne Pause); Jitter +0..20 % kommt dazu" },
  render: { type: "string", enum: ["auto", "immer", "nie"], description: "optional: auto (Standard) rendert JavaScript-Seiten im Headless-Browser nach, immer rendert direkt, nie nur einfacher Abruf" },
  aktionen: { type: "array", description: "optional: bis 20 Browser-Schritte vor dem Lesen, je eines von {klick:css}, {tippe:css, text}, {scroll:1..20}, {warte:ms}, {warteAuf:css}, {taste:Enter|Tab|Escape|PageDown|PageUp|End|Home|ArrowDown|ArrowUp}" },
  screenshot: { type: "boolean", description: "optional: PNG der gerenderten Seite im Store, Pfad in details.screenshot" },
  sprache: { type: "string", description: "optional: Sprachfassung wie de-DE oder en (Accept-Language, Browser-Locale)" },
  mobil: { type: "boolean", description: "optional: Mobilansicht anfordern" },
  schema: { type: "object", description: "optional: JSON-Schema {type:'object', properties:{feld:{type, description?}}} (bis 30 Felder) - strukturierte Daten mit Beleg in details.json/details.belege" },
  maxAge: { type: "number", description: "optional: Sekunden; eine juengere Cache-Karte kommt ohne Abruf, 0 = immer neu holen" },
  browserBackend: { type: "string", enum: ["shell", "brave"], description: "optional: Render-Backend - shell (Headless-Shell) oder brave (Brave headless, nur wenn in der Ablage geprueft vorhanden; sonst Fehlergrund brave-fehlt/brave-pruefsumme, kein Rueckfall); Standard aus der Konfiguration" },
  datensparen: { type: "boolean", description: "optional: Datensparmodus - Tracker blocken, keine Cookies, einheitliches Profil (UTC, en-US, 1400x900), Referer nur im eigenen Origin; ueberschreibt die Konfiguration" },
  sitzung: { type: "boolean", description: "optional: Cookies der Seite je Host ueber Aufrufe behalten (delete:'sitzung:<host>' loescht)" },
  map: { type: "string", description: "URL-Liste statt url: Sitemap(-Index), robots.txt und Startseiten-Links einer Site, ohne die Seiten zu lesen" },
  limit: { type: "number", description: "optional (nur zu map): hoechstens so viele URLs, 1..5000, Default 500" },
  suche: { type: "string", description: "optional (nur zu map): nur URLs, deren Pfad die Woerter enthaelt, beste zuerst" },
  robots: { type: "boolean", description: "optional (map, crawl gross): robots.txt streng beachten (true, gesperrte fallen weg) oder ignorieren (false); Standard aus der Konfiguration, sonst nutzen (gesperrte nach den offenen, markiert, crawl-delay nur gemeldet). Einzelseiten lesen robots.txt nie" },
  gross: { type: "boolean", description: "optional (nur zu crawl): grosser Crawl - tiefe 0..5 (Default 3), maxSeiten 1..100 (Default 50), Sitemap-Saat, robots.txt, gleichzeitig" },
  sitemap: { type: "boolean", description: "optional (crawl gross): Sitemap als zusaetzliche URL-Quelle, Default true" },
  gleichzeitig: { type: "number", description: "optional (crawl gross): parallele Abrufe je Host, 1 bis Konfiguration parallelProHost (Standard 6)" },
  // x10 (M23-Versuch): Frage-Crawl - Fundstellen ueber alle Seiten statt Karten.
  frage: { type: "string", description: "optional (crawl gross): Frage - liefert statt Karten die besten woertlichen Fundstellen ueber alle gelesenen Seiten, je mit URL" },
  frageStufe: { type: "string", enum: ["absatz", "satz", "fenster"], description: "optional (zu frage): absatz (Standard, bis frageBudget Tokens), satz (die besten Saetze) oder fenster (kurzer Ausschnitt um die Fragewoerter)" },
  frageTreffer: { type: "number", description: "optional (zu frage, Stufen satz/fenster): Zahl der Fundstellen 1..10, Standard 3" },
  frageBudget: { type: "number", description: "optional (zu frage, Stufe absatz): Tokenbudget 50..4000; ohne Angabe der Standard der Konfiguration (frageBudgetStandard) bzw. 600 ohne Bedeutungssuche" },
};
// M18: mit crawlTief nennen Beschreibung und Parameter die gehobenen Kappen (ohne Schalter unveraendert).
const TIEF_KAPPEN_ALT = "(tiefe 0..5, maxSeiten 1..100,";
const TIEF_KAPPEN_NEU = "(tiefe 0..20, maxSeiten 1..10000 - mit frage bis 2000 und tiefe Standard 20 -, ueber 100 Seiten mit Rate je Host und Zeitgrenze (Teilergebnis, Fortsetzen per maxAge),";
/** M18 (Zusammenfuehrung mit M25-M27): Beschreibung/Parameter je Schalterlage; crawlTief legt die gehobenen Kappen ueber
 *  das Ergebnis von beschreibungFuer/parameterFuer. Ohne crawlTief genau deren Ergebnis. */
function beschreibungTief(kfg) {
  const b = beschreibungTiefKern(kfg);
  return kfg && kfg.agent === true ? b + " Agent: agent \"<Auftrag>\" + url erledigt mehrschrittige Aufgaben auf einer Website (Suche ausfuellen, Filter, Unterseiten) und liefert Antwort mit Beleg." : b;
}
function beschreibungTiefKern(kfg) {
  if (kfg && kfg.schemaSchlank === true) return beschreibungSchlank(kfg);
  const b0 = beschreibungFuer(kfg);
  const b = kfg && kfg.crawlTief === true ? b0.replace(TIEF_KAPPEN_ALT, TIEF_KAPPEN_NEU) : b0;
  return kfg && kfg.websiteIndex === true ? b + satzIndex(kfg) : b;
}
// M29: Website-Index - ein Satz zum Ablauf und eine Wahlhilfe (fuer kleine Modelle), Parameter nur mit Schalter.
const satzIndex = (kfg) => " Ganze Website: crawl mit gross:true und index:true (oder mit frage) erfasst die Website einmal in den Website-Index " +
  "im Arbeitsspeicher dieses Gespraechs (nichts auf der Platte; verfaellt " + kfg.websiteIndexFristMin + " min nach der letzten Nutzung). " +
  "Danach ohne neuen Abruf: website:'<url oder host>' + frage -> Fundstellen ueber alle erfassten Seiten; website + seiten:true -> Liste aller " +
  "erfassten Seiten; website + seiten:true + thema:'<woerter>' -> genau alle Seiten, die alle Woerter enthalten, mit Anzahl (Vollstaendigkeit pruefen). " +
  "Die Antwort sagt, ob die Erfassung vollstaendig ist; sonst denselben crawl mit groesserem maxSeiten wiederholen (bekannte Seiten werden nicht neu geholt). " +
  "Wahl: mehrere Fragen an dieselbe Website oder alle Seiten zu einem Thema -> erst erfassen, dann website.";
const P_INDEX = {
  website: { type: "string", description: "Website-Index statt url: URL oder Host einer schon erfassten Website (crawl mit gross:true und index:true oder frage) - mit frage die Fundstellen ueber alle erfassten Seiten, sonst die Seitenliste; kein Abruf" },
  seiten: { type: "boolean", description: "optional (zu website): Liste aller erfassten Seiten (Pfad | Titel), seitenweise nach budget" },
  thema: { type: "string", description: "optional (zu website): Woerter - listet genau alle erfassten Seiten, die alle Woerter enthalten (vollstaendig, nicht gerankt), mit Anzahl und erster Fundzeile" },
  ab: { type: "number", description: "optional (zu website-Liste): ab dieser Stelle weiterlisten (steht am Ende der vorigen Liste als ab:<n>)" },
  index: { type: "boolean", description: "optional (zu crawl mit gross:true): Website in den Website-Index erfassen statt Karten - danach website + frage, seiten oder thema ohne neuen Abruf" },
};
/** M32 pdfAnhaenge: pdf nimmt auch eine Datei aus dem Anhangordner (Beschreibung nur mit Schalter). */
function mitAnhangPdf(kfg, p) {
  if (!(kfg && kfg.pdfAnhaenge === true) || !p || !p.pdf) return p;
  return { ...p, pdf: { ...p.pdf, description: p.pdf.description + "; oder Pfad einer angehaengten Datei aus ~/.openclaw/media/inbound (vom Nutzer gesendetes PDF/DOCX)" } };
}
const P_AGENT = {
  agent: { type: "string", description: "Agent: Auftrag in Worten (zusammen mit url als Startseite) - der Browser wird Schritt fuer Schritt bedient (klicken, tippen, Suche ausfuellen, blaettern), bis das Ergebnis mit woertlichem Beleg da ist. Bleibt auf der Website; keine Anmeldung, kein Kauf, kein Absenden" },
  erlaube: { type: "array", items: { type: "string", enum: ["absenden"] }, description: "optional (zu agent): \"absenden\" erlaubt das Absenden von Formularen (nur wenn der Nutzer es ausdruecklich will)" },
  sites: { type: "array", items: { type: "string" }, description: "optional (zu agent): weitere Websites, die der Agent betreten darf" },
  agentSchritte: { type: "number", description: "optional (zu agent): hoechstens so viele Schritte (Standard 15, max 40)" },
};
function parameterTief(kfg) {
  const p = parameterTiefKern(kfg);
  return kfg && kfg.agent === true ? { ...p, ...P_AGENT } : p;
}
function parameterTiefKern(kfg) {
  if (kfg && kfg.schemaSchlank === true) return parameterSchlank(kfg);
  const p0 = parameterTief0(kfg);
  if (!(kfg && kfg.websiteIndex === true)) return p0;
  return { ...p0, delete: { ...p0.delete, description: p0.delete.description + "; 'website:<url|host>' bzw. 'website:alle' gibt den Website-Index dieses Gespraechs frei" }, ...P_INDEX };
}
function parameterTief0(kfg) {
  const p = parameterFuer(kfg);
  if (!(kfg && kfg.crawlTief === true)) return p;
  return {
    ...p,
    tiefe: { ...p.tiefe, description: p.tiefe.description + "; mit gross:true 0..20 (Default 3, mit frage 20)" },
    maxSeiten: { ...p.maxSeiten, description: p.maxSeiten.description + "; mit gross:true 1..10000 (mit frage 2000), Default 50" },
    gross: { ...p.gross, description: "optional (nur zu crawl): grosser Crawl - tiefe 0..20 (Default 3, mit frage 20), maxSeiten 1..10000 (Default 50; mit frage bis 2000), Sitemap-Saat, robots.txt, gleichzeitig; ueber 100 Seiten Rate je Host und Zeitgrenze, Fortschritt in details.crawl.tief" },
  };
}

// M25: mit Schalter ueberblick zusaetzlich der Parameter und eine Wahlhilfe; ohne Schalter bleibt alles bytegleich.
// M26: mit Schalter sucheRecherche dazu trefferliste und search + frage; beide Schalter setzen sich zusammen.
const SATZ_UEBERBLICK = " ueberblick:true (mit url) liefert den Ueberblick einer Seite: Titel, Beschreibung, Umfang, Kernsatz und die Gliederung mit dem ersten Satz je Abschnitt, woertlich und budgetiert.";
const SATZ_SUCHE = " search mit trefferliste:true liefert nur die Trefferliste (Titel, URL, Snippet; k 1..10, Standard 8) ohne Seitenabruf; search mit frage liest die besten k Treffer und liefert die besten woertlichen Fundstellen ueber alle, je mit URL.";
const WAHL_UEBERBLICK = "Wahl: gezielte Frage an eine Seite -> url + frage; worum geht es / Aufbau einer Seite -> url + ueberblick:true; ganzer Text -> mode pull; Adressen finden -> search.";
const WAHL_SUCHE = "Quellen zu einem Thema sichten -> search + trefferliste; Antwort aus dem Netz -> search + frage.";
const BESCHREIBUNG_UEBERBLICK = BESCHREIBUNG + SATZ_UEBERBLICK + " " + WAHL_UEBERBLICK;
const P_FRAGE_UEBERBLICK = { type: "string", description: "optional (zu url oder crawl gross): Frage - liefert statt der Karte die besten woertlichen Fundstellen der Seite bzw. ueber alle gelesenen Seiten, je mit URL" };
const P_FRAGE_SUCHE = { type: "string", description: "optional (zu url, search oder crawl gross): Frage - liefert statt der Karte die besten woertlichen Fundstellen der Seite bzw. ueber alle gelesenen Seiten oder Treffer, je mit URL" };
const P_UEBERBLICK = { type: "boolean", description: "optional (zu url): Ueberblick statt Karte - Titel, Beschreibung, Umfang, Kernsatz, Gliederung mit erstem Satz je Abschnitt (Budget: budget, sonst ueberblickBudget)" };
const P_TREFFERLISTE = { type: "boolean", description: "optional (zu search): nur die Trefferliste (Titel, URL, Snippet) ohne Seitenabruf; k 1..10, Standard 8" };
const PARAMETER_UEBERBLICK = { ...PARAMETER, frage: P_FRAGE_UEBERBLICK, ueberblick: P_UEBERBLICK };
const SATZ_STICHWORTE = " mode darf entfallen (dann karte). Eine query aus mehreren Woertern laeuft als frage; eine Stichwortliste als frage (z. B. \"Preis, Gewicht, Garantie\") liefert je Stichwort eine Fundstelle.";
const P_FRAGE_STICHWORTE = { type: "string", description: "optional (zu url oder crawl gross; mit Suche fuer Recherche auch zu search): Frage oder Stichwortliste - liefert statt der Karte die besten woertlichen Fundstellen der Seite bzw. ueber alle gelesenen Seiten oder Treffer, je mit URL; bei einer Stichwortliste je Stichwort eine Fundstelle" };
function beschreibungFuer(kfg) {
  const b = beschreibungFuerRoh(kfg);
  // M31: mit sucheAlsFrage (volles Schema) ein Satz dazu; das schlanke Schema nennt es selbst
  return kfg && kfg.sucheAlsFrage === true && kfg.sucheRecherche === true && kfg.schemaSchlank !== true
    ? b + " search ohne frage liefert ebenfalls woertliche Fundstellen aus den besten Treffern (die Anfrage gilt als frage)."
    : b;
}
function beschreibungFuerRoh(kfg) {
  const ub = kfg && kfg.ueberblick === true;
  const su = kfg && kfg.sucheRecherche === true;
  const st = kfg && kfg.frageStichworte === true;
  if (!su && !st) return ub ? BESCHREIBUNG_UEBERBLICK : BESCHREIBUNG;
  if (!st) return BESCHREIBUNG + (ub ? SATZ_UEBERBLICK : "") + SATZ_SUCHE + " " + (ub ? WAHL_UEBERBLICK + " " : "Wahl: ") + WAHL_SUCHE;
  const wahl = ub ? WAHL_UEBERBLICK : "Wahl: gezielte Frage oder Stichworte an eine Seite -> url + frage; ganzer Text -> mode pull; Adressen finden -> search.";
  return BESCHREIBUNG + (ub ? SATZ_UEBERBLICK : "") + (su ? SATZ_SUCHE : "") + SATZ_STICHWORTE + " " + wahl + (su ? " " + WAHL_SUCHE : "");
}
const P_UMFANG = { type: "string", enum: ["knapp", "breit", "sehrbreit"], description: "optional (zu search mit frage): knapp = eine einzelne Tatsache; breit = Standard; sehrbreit = Recherche, Vergleich, Marktueberblick (mehr Quellen, mehr Text)" };
function parameterFuer(kfg) {
  const p = parameterFuerRoh(kfg);
  return kfg && kfg.sucheUmfangWahl === true && kfg.sucheRecherche === true && kfg.schemaSchlank !== true ? { ...p, umfang: P_UMFANG } : p;
}
function parameterFuerRoh(kfg) {
  const ub = kfg && kfg.ueberblick === true;
  const su = kfg && kfg.sucheRecherche === true;
  const st = kfg && kfg.frageStichworte === true;
  if (!su && !st) return ub ? PARAMETER_UEBERBLICK : PARAMETER;
  if (!st) return { ...PARAMETER, frage: P_FRAGE_SUCHE, ...(ub ? { ueberblick: P_UEBERBLICK } : {}), trefferliste: P_TREFFERLISTE };
  return {
    ...PARAMETER,
    mode: { ...PARAMETER.mode, default: "karte", description: PARAMETER.mode.description + " (optional, Standard karte)" },
    frage: P_FRAGE_STICHWORTE,
    ...(ub ? { ueberblick: P_UEBERBLICK } : {}),
    ...(su ? { trefferliste: P_TREFFERLISTE } : {}),
  };
}

// Schlankes Schema (Schalter schemaSchlank): dieselben Wege und Namen, Beschreibungen auf das fuer die Wahl Noetige
// gekuerzt; seltene Feineinstellungen stehen nur noch namentlich in der Beschreibung und werden weiter ausgewertet
// (die Laufzeit gibt Argumente ausserhalb des Schemas durch). Folgt denselben Schaltern wie das volle Schema.
const SELTEN_SCHLANK = "gesamtKappe, crawlPauseMs, robots, sitemap, gleichzeitig, frageStufe (absatz|satz|fenster), frageTreffer, frageBudget, browserBackend, datensparen";
function beschreibungSchlank(kfg) {
  const st = kfg.frageStichworte === true, ub = kfg.ueberblick === true, su = kfg.sucheRecherche === true, wi = kfg.websiteIndex === true;
  return "Webseite lesen: liefert eine Evidenzkarte mit woertlichen Zitaten statt Rohtext. Genau ein Einstieg je Aufruf: " +
    "url (eine Seite), search (Websuche), pdf (PDF/DOCX), map (URL-Liste einer Site), crawl (mehrere Seiten einer Site)" +
    (wi ? ", website (schon erfasste Website)" : "") + ", delete (Gespeichertes loeschen). " +
    (st ? "mode darf entfallen (dann karte); eine query aus mehreren Woertern laeuft als frage. " : "") +
    "Wahl: gezielte Frage an eine Seite -> url + frage; " + (ub ? "Aufbau einer Seite -> url + ueberblick:true; " : "") +
    "ganzer Text -> mode pull; Adresse unbekannt -> search statt Link raten" + (su ? "; Quellen sichten -> search + trefferliste" : "") +
    (su && kfg.sucheAlsFrage === true ? "; Antwort aus dem Netz -> search (liefert woertliche Fundstellen aus den besten Treffern)" : "") +
    (wi ? "; viele Fragen an eine Website -> erst crawl + gross + index, dann website + frage" : "") + ". " +
    "JavaScript-Seiten rendert weblese selbst; Bot-Sperren werden benannt, nicht umgangen. Seltene Feineinstellungen (siehe README): " + SELTEN_SCHLANK + ".";
}
function parameterSchlank(kfg) {
  const st = kfg.frageStichworte === true, ub = kfg.ueberblick === true, su = kfg.sucheRecherche === true, wi = kfg.websiteIndex === true;
  const tief = kfg.crawlTief === true;
  const s = (description) => ({ type: "string", description });
  const n = (description) => ({ type: "number", description });
  const b = (description) => ({ type: "boolean", description });
  return {
    url: s("http(s)-URL der Seite"),
    mode: { type: "string", enum: ["karte", "pull"], description: "karte = Evidenzkarte, pull = gespeicherter Volltext" + (st ? " (Standard karte)" : "") },
    query: s(st ? "Begriffe; mehrere Woerter laufen als frage" : "Begriffe, deren Fundstellen die Karte zeigt"),
    frage: s((st ? "Frage oder Stichwortliste" : "Frage") + " -> woertliche Fundstellen mit URL statt Karte (zu url" + (su ? ", search" : "") + ", crawl gross" + (wi ? ", website" : "") + ")"),
    budget: n("Tokenbudget 200-6000"),
    ...(ub ? { ueberblick: b("zu url: Titel, Umfang, Gliederung mit erstem Satz je Abschnitt") } : {}),
    raw: b("zu karte: Volltext zusaetzlich in details.rohText"),
    search: s(su && kfg.sucheAlsFrage === true ? "Websuche statt url (ohne Schluessel): woertliche Fundstellen aus den besten Treffern, je mit URL (die Anfrage gilt als frage)" : "Websuche statt url (ohne Schluessel); Karten der besten k Treffer"),
    k: n(su ? "zu search: Trefferzahl (Standard 3; trefferliste bis 10)" : "zu search: Trefferzahl (Standard 3)"),
    ...(su ? { trefferliste: b("zu search: nur Titel, URL, Snippet ohne Abruf") } : {}),
    ...(su && kfg.sucheUmfangWahl === true ? { umfang: { type: "string", enum: ["knapp", "breit", "sehrbreit"], description: "zu search: knapp = eine einzelne Tatsache; breit = Standard; sehrbreit = Recherche, Vergleich, Marktueberblick (mehr Quellen, mehr Text)" } } : {}),
    pdf: s("PDF/DOCX statt url: http(s)-URL oder sha16"),
    typ: { type: "string", enum: ["pdf", "docx"], description: "zu pdf mit sha16" },
    map: s("URL-Liste einer Site statt url (Sitemap, Startseite), ohne zu lesen"),
    limit: n("zu map: hoechstens so viele URLs (500)"),
    suche: s("zu map: nur Pfade mit diesen Woertern"),
    crawl: s("Start-URL: mehrere Seiten derselben Site lesen, Karte je Seite"),
    gross: b(tief ? "zu crawl: grosser Crawl mit Sitemap, bis 10000 Seiten" : "zu crawl: grosser Crawl mit Sitemap, bis 100 Seiten"),
    tiefe: n(tief ? "zu crawl: Linktiefe 0-2, gross 0-20" : "zu crawl: Linktiefe 0-2, gross 0-5"),
    maxSeiten: n(tief ? "zu crawl: Seitenkappe 1-12, gross 1-10000" : "zu crawl: Seitenkappe 1-12, gross 1-100"),
    pfadErlaubt: { type: "array", items: { type: "string" }, description: "zu crawl: nur Pfade mit diesen Teilen" },
    pfadBlockiert: { type: "array", items: { type: "string" }, description: "zu crawl: Pfade mit diesen Teilen nie abrufen" },
    ...(wi ? {
      index: b("zu crawl gross: Website in den Website-Index erfassen statt Karten"),
      website: s("URL oder Host einer erfassten Website statt url, ohne Abruf: mit frage Fundstellen, sonst Seitenliste"),
      seiten: b("zu website: Liste aller erfassten Seiten"),
      thema: s("zu website: alle Seiten, die alle Woerter enthalten, mit Anzahl"),
      ab: n("zu website-Liste: ab dieser Stelle weiter"),
    } : {}),
    render: { type: "string", enum: ["auto", "immer", "nie"], description: "JavaScript-Rendering (Standard auto)" },
    aktionen: { type: "array", items: { type: "object" }, description: "Browser-Schritte vor dem Lesen, z. B. [{klick:css},{tippe:css,text},{scroll:3},{warte:ms},{warteAuf:css},{taste:'Enter'}]" },
    screenshot: b("PNG der Seite speichern"),
    sprache: s("Sprachfassung, z. B. de-DE"),
    mobil: b("Mobilansicht"),
    schema: { type: "object", description: "JSON-Schema {type:'object', properties:{...}}: strukturierte Daten mit Beleg je Feld" },
    maxAge: n("Sekunden: juengere Cache-Karte ohne Abruf, 0 = neu holen"),
    sitzung: b("Cookies je Host ueber Aufrufe behalten"),
    delete: s("Loeschen statt Abruf: URL oder sha16, 'sitzung:<host>'" + (wi ? ", 'website:<url|host|alle>'" : "")),
  };
}
// Schlankes Schema: kleine Modelle schicken Objekte und Listen oft als JSON-Text; nur diese Felder, nur gueltiges JSON.
const JSON_FELDER_SCHLANK = { schema: "object", aktionen: "array", pfadErlaubt: "array", pfadBlockiert: "array" };
function jsonFelderLesen(params) {
  if (!params || typeof params !== "object") return params;
  // Englischer Name aus dem Gedaechtnis des Modells: actions gilt als aktionen (bisher still ignoriert).
  let aus = params;
  if (aus.actions !== undefined && aus.aktionen === undefined) {
    aus = { ...aus, aktionen: aus.actions };
    delete aus.actions;
  }
  for (const [f, art] of Object.entries(JSON_FELDER_SCHLANK)) {
    const v = aus[f];
    if (typeof v !== "string" || !/^\s*[[{]/.test(v)) continue;
    try {
      const j = JSON.parse(v);
      if ((art === "array") === Array.isArray(j) && j && typeof j === "object") aus = { ...aus, [f]: j };
    } catch { /* ungueltig: Wert bleibt, die bisherige Pruefung meldet ihn */ }
  }
  return aus;
}

function transportWahl(roh) {
  const r = roh && typeof roh === "object" ? roh : {};
  if (r.transport === "chrome" || r.transport === "node") return r.transport;
  return r.direktErlaubt === undefined ? "auto" : "chrome";
}

// x10 (M23-Versuch): Fragewoerter, BM25, Wortfenster.
const FRAGE_STOPP = new Set(("a an and are as at be by can do does for from how i in is it of on or the to what when which who why with my me " +
  "wie viel viele was wer wo wann welche welcher welches der die das den dem des ein eine einen einem und ist sind hat haben zu mit von fuer für " +
  "im in auf am an es sich man wird werden darf duerfen dürfen kann koennen können gibt").split(" "));
/** leichtes Stemming (deutsch/englisch): Endungen abschneiden, damit "Branches"/"Branch", "Einwohner"/"Einwohnern" passen. */
function frageStamm(w) {
  for (const e of ["ungen", "ung", "ing", "en", "er", "es", "ed", "e", "n", "s"]) if (w.length > e.length + 3 && w.endsWith(e)) return w.slice(0, -e.length);
  return w;
}
const frageToks = (t) => (String(t).toLowerCase().match(/[\p{L}\p{N}_]+/gu) || []).map(frageStamm);
function frageWoerter(t) {
  return [...new Set((String(t).toLowerCase().match(/[\p{L}\p{N}_]+/gu) || []).filter((w) => w.length > 1 && !FRAGE_STOPP.has(w)).map(frageStamm))];
}
/**
 * M27: Aspekte einer Stichwortliste -> [[stamm, ...], ...] oder null (echte Frage). Liste = kein Fragezeichen und
 * mindestens 4 Woerter, oder Teile an , ; | " / ". Bei nur einem Teil zaehlt jedes Inhaltswort (hoechstens 10).
 */
export function frageAspekte(frage) {
  const f = String(frage || "").trim();
  if (!f || f.includes("?")) return null;
  const teile = f.split(/\s*[,;|]\s*|\s+\/\s+/).map((x) => x.trim()).filter(Boolean);
  const woerter = (f.match(/[\p{L}\p{N}_]+/gu) || []).length;
  if (teile.length < 2 && woerter < 4) return null;
  const aspekte = (teile.length >= 2 ? teile.map((t) => frageWoerter(t)) : frageWoerter(f).map((w) => [w])).filter((a) => a.length);
  const gesehen = new Set();
  const out = [];
  for (const a of aspekte) { const k = a.join(" "); if (!gesehen.has(k)) { gesehen.add(k); out.push(a); } }
  return out.length >= 2 ? out.slice(0, 10) : null;
}
/**
 * Runde 3: Einstieg des Hauptinhalts - die ersten Absaetze bis max Tokens (ein laengerer Absatz am Satzende gekuerzt).
 * Bei Aufsaetzen beginnt er beim Abstract (davor stehen Autoren und Anschriften).
 */
const ABSTRACT = /(?:^|[.\s])((?:abstract|a b s t r a c t|zusammenfassung|executive summary)\b[\s\S]*)/i;
export function einstieg(text, max, zaehleSicher) {
  let zz = String(text || "").split("\n").map((x) => x.trim()).filter(Boolean);
  // "Abstract" steht im PDF-Text oft mitten in einem Absatz hinter Autoren und Anschriften
  const ab = zz.slice(0, 60).findIndex((z) => ABSTRACT.test(z.slice(0, 1200)));
  if (ab >= 0) {
    const titel = zz[0].length > 160 ? zz[0].slice(0, zz[0].lastIndexOf(" ", 160)) + " \u2026" : zz[0];
    const rest = zz.slice(ab);
    const m = ABSTRACT.exec(rest[0]);
    if (m && (ab > 0 || m.index > 0)) {
      rest[0] = m[1];
      if (/^\S{2,20}$/.test(rest[0]) && rest[1]) rest.splice(0, 2, rest[0] + " " + rest[1]); // "Abstract" allein in der Zeile
      zz = [titel, ...rest];
    }
  }
  // Ueberschriften, Menue- und Listenzeilen tragen keinen Einstieg: nur Absaetze ab 60 Zeichen
  zz = zz.filter((z, i) => (i === 0 && zz.length > 1 && z.endsWith("\u2026")) || z.length >= 60 && !/^(?:#|[-*\u2022] |\|)/.test(z)).slice(0, 12);
  const aus = [];
  let t = 0;
  for (const z of zz) {
    const tt = zaehleSicher(z);
    if (t + tt <= max) { aus.push(z); t += tt; continue; }
    if (t < max * 0.6) {
      let k = "";
      for (const satz of z.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}"'(])/u)) { if (t + zaehleSicher(k + " " + satz) > max * 1.15) break; k = k ? k + " " + satz : satz; }
      if (k) aus.push(k);
    }
    break;
  }
  return aus;
}
/** Runde 3: PDF-Bloecke, die der Auszug mitten im Satz trennt (Block ab 200 Zeichen ohne Satzende), wieder zusammenziehen (hoechstens 1200 Zeichen). */
export function dokAbsaetze(bloecke) {
  const aus = [];
  let offen = false;
  for (const b of bloecke) {
    if (offen && aus[aus.length - 1].length + b.length <= 1200) aus[aus.length - 1] += " " + b;
    else aus.push(b);
    const l = aus[aus.length - 1];
    offen = b.length > 200 && !/[.!?:\u201d"]$/.test(l);
  }
  return aus;
}
// Runde 3: Erklaerfragen (wie funktioniert, warum, was ist, Unterschied) brauchen mehr Zusammenhang als Fragen nach einem Wert.
const ERKLAER_FRAGE = /\b(?:why|difference|differ|explain|describe|purpose|advantages?|disadvantages?|how (?:do|does|did|can|to|should|is|are|was|were)|what (?:is|are|does|do|did|happens|drives|problem|method)|when (?:should|does|do)|warum|wieso|weshalb|unterschied|erkl\u00e4r\w*|vorteile?|nachteile?|wie (?:funktioniert|wird|werden|kann|macht|geht)|was (?:ist|sagt|macht|bedeutet|passiert|sind)|wof\u00fcr|pourquoi|comment|qu'est-ce)\b/iu;
/** Budget einer Frage an eine Einzelseite ohne Wunsch des Aufrufs (Runde 3). */
export function frageBudgetEinzel(frage, dokument = false) {
  return dokument || (ERKLAER_FRAGE.test(String(frage || "")) && !istPreisFrage(frage)) ? BREIT_AUSF.erklaeren : BREIT_AUSF.einzel;
}
// ---------- Bausteine von frageAntwort ----------
/** Eintraege einer Vormerk-Map begrenzen, aelteste zuerst raus. */
const kappe = (m, max = 64) => { while (m.size > max) m.delete(m.keys().next().value); };
/** Eintrag einer URL-Map; der Schluessel steht mit oder ohne Schraegstrich am Ende. */
const jeUrl = (m, u) => m.get(u) ?? m.get(u.replace(/\/$/, ""));
const normZ = (t) => t.replace(/\s+/g, " ").toLowerCase();
/** Absaetze an Ort und Stelle entfernen, fuer die weg(absatz, index) gilt. */
function streiche(absaetze, weg) {
  for (let i = absaetze.length - 1; i >= 0; i -= 1) if (weg(absaetze[i], i)) absaetze.splice(i, 1);
}
/** Die ersten Eintraege, deren Zeilen zusammen hoechstens deckel Tokens haben -> {wahl, tokens}. */
function bisDeckel(eintraege, textVon, deckel, zaehle, tokens = 0) {
  const wahl = [];
  for (const e of eintraege) {
    const t = zaehle(textVon(e)) + 1;
    if (tokens + t > deckel) break;
    wahl.push(e);
    tokens += t;
  }
  return { wahl, tokens };
}
/** Zeilen von text, die auch in den Bloecken stehen (der Extraktor laesst manchen Cookie-Hinweis durch); Vergleich ohne Auszeichnung. */
function sichtbareZeilen(text, bloecke) {
  const kern = (z) => (z.replace(/\]\([^)]*\)/g, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join("");
  const sichtbar = kern(bloecke.map((b) => b.text).join("\n"));
  return text.split("\n").filter((z) => z.trim() && sichtbar.includes(kern(z).slice(0, 40))).join("\n");
}
/**
 * Runde 3: Fundstellen einer Einzelseite in Seitenreihenfolge. Die besten drei bekommen ihre Nachbarstuecke im selben
 * Abschnitt (Beispiel nach der Erklaerung, zusammen bis ausbau Tokens); aufeinanderfolgende Stuecke werden eine Fundstelle,
 * jeder Abschnitt beginnt mit seiner Ueberschrift. Bloecke und Einstieg bleiben vorn, ihre Zeilen erscheinen nicht noch einmal.
 * stuecke: alle Stuecke der Seite (stueckeBauen, i = Index); gewaehlt: Rangfolge.
 */
function inSeitenfolge(gewaehlt, stuecke, ausbau, zaehle) {
  const istStueck = (g) => Number.isInteger(g.i);
  const treffer = gewaehlt.filter(istStueck);
  const nummern = new Set(treffer.map((g) => g.i));
  for (const g of treffer.slice(0, 3)) for (const j of [g.i + 1, g.i - 1]) {
    const x = stuecke[j];
    if (!x || nummern.has(j) || (x.kap ?? null) !== (g.kap ?? null) || x.kopf) continue;
    const t = zaehle(x.text);
    if (t > ausbau) continue;
    ausbau -= t;
    nummern.add(j);
  }
  const aus = gewaehlt.filter((g) => !istStueck(g));
  const schon = normZ(aus.filter((g) => g.anfang || g.block === "preise").map((g) => g.text).join("\n"));
  // Absatz, dessen Anfang schon im Einstieg steht: nur der Rest
  const anfaenge = aus.filter((g) => g.anfang).flatMap((g) => g.text.split("\n")).filter((z) => z.length > 120 && !z.endsWith("\u2026"));
  const ohneEinstieg = (z) => { const a = anfaenge.find((v) => z.length > v.length && z.startsWith(v)); return a ? "\u2026 " + z.slice(a.length).trim() : z; };
  let letzte = null;
  let kapitel = null;
  for (const j of [...nummern].sort((a, b) => a - b)) {
    const x = stuecke[j];
    const zeilen = x.text.split("\n").filter((z) => z.length < 40 || !schon.includes(normZ(z))).map(ohneEinstieg);
    if (!zeilen.length) continue;
    const ueberschrift = x.kap && x.kap !== kapitel && !zeilen.includes(x.kap) ? "## " + x.kap + "\n" : "";
    if (x.kap) kapitel = x.kap;
    if (letzte && letzte.bis === j - 1 && !ueberschrift) {
      letzte.text += "\n" + zeilen.slice(x.kopf && zeilen[0] === x.kopf && letzte.text.split("\n").includes(x.kopf) ? 1 : 0).join("\n"); // Spaltenkopf nur einmal
      letzte.bis = j;
    } else {
      const vorzeile = x.vor && x.vor.length <= VORZEILE_MAX && x.vor !== x.kap ? x.vor + "\n" : "";
      letzte = { ...x, text: ueberschrift + vorzeile + zeilen.join("\n"), bis: j };
      aus.push(letzte);
    }
  }
  return aus;
}
/**
 * Tabellenkopf ohne Tabellenanfang (22.12.2026, EZB-Leitzinsen: Fussnoten der Tabelle schlagen die Zahlenzeilen in der
 * Bedeutungssuche): zeigt eine Fundstelle den Spaltenkopf einer Tabelle, aber nicht ihre erste Datenzeile, kommen die ersten
 * TABELLE_ZEILEN Datenzeilen (Zellen mit Ziffern, Seitenreihenfolge, noch nicht gezeigt) direkt darunter - der
 * Tabellenanfang traegt meist den neuesten Stand. Aendert die Texte in gewaehlt.
 */
function tabellenAnfang(gewaehlt, absaetze, koepfeVon) {
  const zahlZeile = (z) => z.includes(" | ") && /\d/.test(z); // Datenzeile mit Zellen (keine Fussnote ueber die ganze Breite)
  const gezeigt = new Set(gewaehlt.flatMap((g) => g.text.split("\n").map((z) => g.url + "\u0000" + z)));
  for (const g of gewaehlt) {
    const koepfe = g.block ? null : koepfeVon(g.url);
    if (!koepfe || !koepfe.size) continue;
    const kopfMenge = new Set(koepfe.values());
    const neu = (z) => !gezeigt.has(g.url + "\u0000" + z);
    const zz = g.text.split("\n");
    for (let i = zz.length - 1; i >= 0; i -= 1) {
      if (!kopfMenge.has(zz[i])) continue;
      const daten = [...new Set(absaetze.filter((a) => a.url === g.url && koepfe.get(a.text) === zz[i] && zahlZeile(a.text)).map((a) => a.text))];
      if (!daten.length || !neu(daten[0])) continue; // Tabellenanfang schon gezeigt
      const dazu = daten.filter(neu).slice(0, TABELLE_ZEILEN);
      for (const z of dazu) gezeigt.add(g.url + "\u0000" + z);
      zz.splice(i + 1, 0, ...dazu);
    }
    g.text = zz.join("\n");
  }
}
/** M27: enthaelt der Text den Aspekt (alle Stammwoerter)? */
function aspektIn(text, aspekt) {
  const w = new Set(frageWoerter(text));
  return aspekt.every((x) => w.has(x));
}
/**
 * x10 (M23-Versuch): sichtbarer Volltext einer Seite fuer den Frage-Modus - ohne Hauptinhalt-Filter, damit Tabellen,
 * Infoboxen, Autorzeilen und kurze Zeilen erhalten bleiben (Trafilatura verwirft sie; gemessen 29/40 gegen 39/40
 * Fakten an 8 echten Sites). Eine Zeile je Block, Tabellenzellen einer Zeile mit " | " verbunden.
 */
const ENTITAETEN = {
  ndash: "\u2013", mdash: "\u2014", hellip: "\u2026", middot: "\u00b7", bull: "\u2022", shy: "", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ",
  auml: "\u00e4", ouml: "\u00f6", uuml: "\u00fc", Auml: "\u00c4", Ouml: "\u00d6", Uuml: "\u00dc", szlig: "\u00df",
  euro: "\u20ac", pound: "\u00a3", yen: "\u00a5", cent: "\u00a2", copy: "\u00a9", reg: "\u00ae", trade: "\u2122", deg: "\u00b0",
  sup1: "\u00b9", sup2: "\u00b2", sup3: "\u00b3", frac12: "\u00bd", frac14: "\u00bc", frac34: "\u00be", times: "\u00d7", divide: "\u00f7",
  plusmn: "\u00b1", micro: "\u00b5", para: "\u00b6", sect: "\u00a7", laquo: "\u00ab", raquo: "\u00bb", lsaquo: "\u2039", rsaquo: "\u203a",
  bdquo: "\u201e", ldquo: "\u201c", rdquo: "\u201d", sbquo: "\u201a", lsquo: "\u2018", rsquo: "\u2019", prime: "\u2032", Prime: "\u2033",
  eacute: "\u00e9", egrave: "\u00e8", ecirc: "\u00ea", aacute: "\u00e1", agrave: "\u00e0", acirc: "\u00e2", oacute: "\u00f3", ograve: "\u00f2",
  ocirc: "\u00f4", iacute: "\u00ed", uacute: "\u00fa", ccedil: "\u00e7", ntilde: "\u00f1", aring: "\u00e5", oslash: "\u00f8", aelig: "\u00e6",
  Eacute: "\u00c9", larr: "\u2190", rarr: "\u2192", uarr: "\u2191", darr: "\u2193", minus: "\u2212", le: "\u2264", ge: "\u2265", ne: "\u2260",
};
const wortZahl = (t) => (t.match(/[\p{L}\p{N}]+/gu) || []).length;
// Attributwerte in Anfuehrungszeichen duerfen ">" enthalten (gekappt gegen Ausreisser bei offenen Anfuehrungszeichen)
const TAG_WERT_MAX = 4000;
const BLOCK_TAG = String.raw`<\/?(?:p|div|li|ul|ol|dl|dt|dd|tr|table|thead|tbody|tfoot|caption|h[1-6]|section|article|aside|header|footer|nav|main|pre|blockquote|figure|figcaption|form|fieldset|legend|label|details|summary|hr|address)\b`;
const ohneBlockTags = (h, ersatz) => tagsMitAttributenErsetzen(h, BLOCK_TAG, ersatz, { max: TAG_WERT_MAX });
export function volltextAusHtml(html, mitNoscript = null) {
  let h = String(html || "");
  h = ohneKommentare(h, " ");
  // M23: noscript-Inhalt zaehlt, wenn die Seite ohne ihn eine leere JS-Huelle ist (Discourse, manche Shops liefern
  // den ganzen Inhalt fuer Leser ohne JavaScript dort). Sonst bleibt er draussen (Tracking-Pixel, "JS aktivieren").
  if (mitNoscript === null && /<noscript\b/i.test(h)) {
    const ohne = volltextAusHtml(h, false);
    const w = wortZahl(ohne);
    if (w < 200) {
      const mit = volltextAusHtml(h, true);
      if (wortZahl(mit) > w * 2 + 50) return mit;
    }
    return ohne;
  }
  if (mitNoscript === true) h = einfacheTagsErsetzen(h, "<\\/?noscript\\b", "\n");
  h = paareErsetzen(h, "script|style|noscript|template|svg|math|iframe|object", " ");
  h = paareErsetzen(h, "head", (p) => { const t = titelRoh(h.slice(p.start, p.ende)); return t === null ? "\n" : "\n" + t + "\n"; }, { nurErstes: true });
  h = h.replace(/<\/(td|th)\s*>/gi, " ").replace(/<br\s*\/?>/gi, "\n");
  h = ohneBlockTags(h, "\n");
  // M22: Attributwerte in Anfuehrungszeichen duerfen ">" enthalten (Alpine/Vue: @click="a > b"); sonst bleiben
  // Skriptreste als Text stehen und kosten Tokens.
  h = tagsErsetzen(tagsMitAttributenErsetzen(h, "<", "", { max: TAG_WERT_MAX, mindestens: 1 }), "", 1);
  h = h.replace(/&nbsp;|&#160;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : " "; })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => { const c = parseInt(n, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : " "; })
    .replace(/&([a-z]+[0-9]?);/gi, (m, n) => (ENTITAETEN[n] ?? ENTITAETEN[n.toLowerCase()] ?? m))
    .replace(/&amp;/g, "&")
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, ""); // weiche Trennstriche und unsichtbare Zeichen brechen sonst Woerter
  return h.split("\n").map((z) => z.replace(/[ \t\r\f\v]+/g, " ")).map((z) => randWeg(z, " |").trim()).filter((z) => z.length > 0).join("\n");
}
/** Inhalt des ersten <title> oder null. */
function titelRoh(html) {
  for (const p of paare(html, "title", { auf: "tag", leerraum: false })) return html.slice(p.innenStart, p.innenEnde);
  return null;
}
/**
 * Listen-/Uebersichtsseiten (22.12.2026): sichtbarer Volltext fuer den Frage-Modus ohne Seitenrahmen. Cookie- und
 * Einwilligungsdialoge sowie Einzelnachweise fallen weg, danach Navigation und Fusszeile - jede Stufe nur, wenn danach
 * noch genug Text bleibt (mindestens 60 Woerter und ein Viertel; sonst die Fassung davor). Nur mit frageBreit.
 */
/** Volltext fuer den Frage-Modus - eine Fassung fuer Hauptprozess und Hintergrund-Thread (seitenwerk-kind.js, Audit C3). M28b. */
export const frageVolltext = (html, { breit, ausfuehrlich } = {}) => (breit ? volltextOhneRahmen(tabellenFlach(html), ausfuehrlich === true) : volltextAusHtml(html));
export function volltextOhneRahmen(roh, ausfuehrlich = false) {
  let html = roh;
  if (ausfuehrlich) try { html = mitBildantworten(mitBildtext(roh)); } catch { html = roh; } // fail-open
  const voll = volltextAusHtml(html);
  let ergebnis = voll;
  try {
    const h1 = ohneRahmen(html, true);
    const basis = volltextAusHtml(h1);
    const genug = (neu, alt) => wortZahl(neu) >= Math.max(60, 0.25 * wortZahl(alt));
    if (genug(basis, voll)) ergebnis = basis;
    const ohne = volltextAusHtml(ohneRahmen(h1));
    if (genug(ohne, ergebnis)) ergebnis = ohne;
    // Runde 3: Sprachwahl weg; die Beschreibung der Seite steht unter dem Titel, wenn der Text sie nicht enthaelt
    if (ausfuehrlich) {
      const zeilen = ohneSprachlisten(ergebnis.split("\n"));
      const b = beschreibung(html);
      if (b && zeilen.length && !zeilen.join(" ").includes(b.slice(0, 60))) zeilen.splice(1, 0, b);
      ergebnis = zeilen.join("\n");
    }
  } catch { return voll; } // fail-open
  return ergebnis;
}
/**
 * M23: Volltext aus entsperrter Fassung (Softlock) und Rohseite vereinen - der laengere zuerst, vom anderen nur die
 * fehlenden Zeilen. Ein JSON-/Meta-Softlock liefert sonst nur wenige Zeilen, obwohl die Rohseite (z. B. im
 * noscript-Block) den ganzen Text hat.
 */
export function volltextVereint(a, b) {
  const [gross, klein] = a.length >= b.length ? [a, b] : [b, a];
  const da = new Set(gross.split("\n"));
  const extra = klein.split("\n").filter((z) => z && !da.has(z));
  return extra.length ? gross + "\n" + extra.join("\n") : gross;
}
/**
 * M18 T7b: Stuecke fuer die Bedeutungssuche im tiefen Frage-Crawl. Bis FRAGE_STUECKE_MAX alle; darueber die erste
 * Haelfte in Crawl-Reihenfolge (frage-geleitet: die vorrangigen Seiten) und dazu die besten uebrigen nach BM25, mit
 * dem Rest in Reihenfolge aufgefuellt. Ausgabe in Crawl-Reihenfolge (Vorzeilen und Seitenfolge bleiben stimmig).
 */
/** Bedeutungssuche: aufeinanderfolgende Zeilen je Seite zu Stuecken bis ~400 Zeichen (aus frageAntwort ausgelagert, damit
 * frageVorbetten dieselben Stuecke schon waehrend des Crawls bilden kann). koepfeVon(url) -> Map Zeile -> Tabellenkopf | null. */
function stueckeBauen(absaetze, mitKopf, koepfeVon) {
  const stuecke = [];
  let cur = null;
  let vorZeile = null;
  for (let a of absaetze) {
    // M28b: Tabellenzeilen mit Spaltenkopf - ein Stueck haelt nur Zeilen derselben Tabelle und beginnt mit dem Kopf
    // (Wert und Spaltenname werden zusammen bewertet und zusammen geliefert).
    let kopf = mitKopf ? koepfeVon(a.url)?.get(a.text) ?? null : null;
    if (kopf) {
      // Bewertet wird die Zeile als "Spalte: Wert; ..." (Spaltenname direkt am Wert), wenn die Zellen zum Kopf passen;
      // geliefert wird sie woertlich unter dem Kopf (Entwicklungsset: date bis 5874897 AD gefunden).
      const ks = kopf.split(" | "); const zs = a.text.split(" | ");
      if (ks.length === zs.length && ks.length >= 2) a = { ...a, rang: zs.map((z, j) => ks[j] + ": " + z).join("; ") };
    }
    if (cur && (cur.url !== a.url || cur.text.length + a.text.length > 400 || (mitKopf && (cur.gruppe ?? null) !== kopf) || (a.kap !== undefined && cur.kap !== a.kap))) { stuecke.push(cur); cur = null; }
    // M23: Vorzeile des Stuecks (gleiche Seite) - bei der Ausgabe mit Nachsortieren vorangestellt, weil der Satz
    // "In the example above ..." sonst ohne das Beispiel (Codezeile, Tabellenkopf) davor kommt.
    cur = cur ? { ...cur, text: cur.text + "\n" + a.text, ...(cur.rang !== undefined || a.rang !== undefined ? { rang: (cur.rang ?? cur.text) + "\n" + (a.rang ?? a.text) } : {}) }
      : kopf ? { url: a.url, text: kopf + "\n" + a.text, ...(a.rang !== undefined ? { rang: a.rang } : {}), vor: null, kopf, gruppe: kopf, i: stuecke.length, kap: a.kap }
      : { url: a.url, text: a.text, vor: vorZeile && vorZeile.url === a.url ? vorZeile.text : null, kopf: null, i: stuecke.length, kap: a.kap };
    vorZeile = a;
  }
  if (cur) stuecke.push(cur);
  return stuecke;
}
function stueckWahl(stuecke, fw) {
  if (stuecke.length <= FRAGE_STUECKE_MAX) return stuecke;
  const halb = FRAGE_STUECKE_MAX / 2;
  const rest = stuecke.slice(halb).map((x, i) => ({ text: x.text, i }));
  const gewaehlt = new Set(bm25Rang(fw, rest).slice(0, halb).map((x) => x.i));
  for (let i = 0; i < rest.length && gewaehlt.size < halb; i += 1) gewaehlt.add(i);
  return stuecke.slice(0, halb).concat(stuecke.slice(halb).filter((_, i) => gewaehlt.has(i)));
}

// ---------- M25: Ueberblick (Gliederung und Kernsaetze der ganzen Seite, rein extraktiv) ----------
const UB_MARKE = "\u0001H";
/** M25: formelhafte Ueberschriften, die keinen Inhalt der Seite gliedern (ganze Ueberschrift, ohne Doppelpunkt). */
const UB_FORMEL = new RegExp("^(?:inhaltsverzeichnis|inhalt|contents|table of contents|navigation(?:smen[u\u00fc])?|men[u\u00fc]|hauptmen[u\u00fc]|" +
  "weblinks|einzelnachweise|anmerkungen|fu(?:ss|\u00df)noten|quellen|literatur|siehe auch|see also|references|external links|further reading|" +
  "notes|sources|bibliography|footnotes|cookies?(?:-?einstellungen| settings| policy| consent)?|datenschutz(?:hinweise?|erkl(?:a|\u00e4)rung|einstellungen)?|" +
  "hinweis zum datenschutz|(?:haupt|seiten|sub|main|site|repository|global|primary)? ?navigation(?: menu)?|newsletter(?: abonnieren)?|teilen|" +
  "note|hinweis|warning|warnung|tip|tipp|caution|achtung|important|wichtig|share(?: this(?: article| page| post)?)?|kommentare?|comments?|related(?: posts| articles)?|mehr zum thema|das k(?:o|\u00f6)nnte sie auch interessieren|social media|" +
  "folgen sie uns|follow us|footer|this page|previous topic|next topic|on this page|auf dieser seite|suche|search|login|anmelden|" +
  "schnellzugriff|kontakt|impressum|barrierefreiheit|sprache w(?:a|\u00e4)hlen|languages?|werkzeuge|tools|personal tools|views|" +
  "in other projects|in anderen projekten|drucken/? ?exportieren|print/export)$", "i");
const UB_ABK = /(?:^|\s)(?:z|B|bzw|ca|Dr|Prof|St|Nr|vgl|etc|usw|u|a|o|d|h|Mio|Mrd|Jh|Jhd|geb|gest|Abb|Kap|ggf|evtl|inkl|max|min|Mr|Mrs|Ms|e\.g|i\.e|vs|No|Fig|Inc|Ltd|Co|bspw)\.$/;
const UB_HINWEIS = /^(?:siehe auch|hauptartikel|see also|main article|further information|sponsored|anzeige|werbung)\b/i;
const ubWoerter = (s) => (String(s).match(/[\p{L}\p{N}]+/gu) || []).length;
const ubFlach = (s) => volltextAusHtml(tagsErsetzen(String(s || ""), " ")).replace(/\s+/g, " ").trim();

// M25 K1: alle Suchen ueber indexOf in einer kleingeschriebenen Kopie - kein Rueckverfolgen bei fehlendem Abschluss.
// K2: nur ASCII kleinschreiben - toLowerCase aendert bei U+0130 die Laenge und verschiebt sonst die Indizes.
const ubKlein = (s) => s.replace(/[A-Z]+/g, (c) => c.toLowerCase());
/** Bereiche <tag ...>innen</tag> (nicht verschachtelt gezaehlt) -> [{start, ende, innenStart, innenEnde}]. */
function ubBloecke(h, klein, tag) {
  const out = [];
  const auf = "<" + tag;
  const naechstesGt = naechste(klein, ">");
  let i = 0;
  while ((i = klein.indexOf(auf, i)) !== -1) {
    const nach = klein.charCodeAt(i + auf.length);
    const gt = naechstesGt(i);
    if (gt === -1) break;
    if (!(nach === 62 || nach === 32 || nach === 9 || nach === 10 || nach === 13 || nach === 47)) { i += auf.length; continue; }
    let zu = klein.indexOf("</" + tag, gt);
    while (zu !== -1 && !/[\s>\/]/.test(klein.charAt(zu + 2 + tag.length) || ">")) zu = klein.indexOf("</" + tag, zu + 2); // K2: </main-teaser> ist kein </main>
    const ende = zu === -1 ? h.length : (klein.indexOf(">", zu) === -1 ? h.length : klein.indexOf(">", zu) + 1);
    out.push({ start: i, ende, innenStart: gt + 1, innenEnde: zu === -1 ? h.length : zu });
    i = ende;
  }
  return out;
}
/** K7/K2/K3: ein "<", das keinen Tag beginnt (kein Buchstabe, "/", "!" oder "?" danach), wird zu &lt; (bleibt als
 *  Zeichen woertlich). Ein Tag endet am ersten ">" ausserhalb von Anfuehrungszeichen (Attributwerte duerfen "<", ">"
 *  und beliebig lang sein, z. B. data-page-JSON); steht ausserhalb von Anfuehrungszeichen vorher ein "<" oder kommt
 *  gar kein ">" mehr, ist es kein Tag (&lt;). Ein Wert in Anfuehrungszeichen oeffnet nur direkt nach "=" (K4).
 *  Jeder Abschnitt wird hoechstens einmal gelesen (ausser bei kaputten Werten) - linear statt quadratisch. */
function ubOffeneKlammern(h) {
  const out = [];
  const n = h.length;
  const letztesGt = h.lastIndexOf(">");
  let i = 0;
  let von = 0;
  while ((i = h.indexOf("<", i)) !== -1) {
    const c = h.charCodeAt(i + 1);
    const tagStart = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 47 || c === 33 || c === 63;
    let ende = -1;
    if (tagStart && i < letztesGt) {
      let q = 0;
      let qStart = 0;
      let nachGleich = false; // K4: ein Anfuehrungszeichen oeffnet nur direkt nach "=" (Leerraum erlaubt) einen Wert
      for (let j = i + 1; j < n; j += 1) {
        const d = h.charCodeAt(j);
        if (q) { if (d === q) q = 0; else if (j - qStart > 4000000) break; continue; }
        if ((d === 34 || d === 39) && nachGleich) { q = d; qStart = j; nachGleich = false; continue; }
        if (d === 61) { nachGleich = true; continue; }
        if (!(d === 32 || d === 9 || d === 10 || d === 13)) nachGleich = false;
        if (d === 34 || d === 39) continue;
        else if (d === 62) { ende = j; break; }
        else if (d === 60) break;
      }
    }
    if (ende === -1) { out.push(h.slice(von, i), "&lt;"); von = i + 1; i += 1; }
    else i = ende + 1;
  }
  out.push(h.slice(von));
  return out.join("");
}
/** K2: kurze Bloecke <tag ...>innen</tag>, Abschluss nur innerhalb von fenster Zeichen gesucht -> [{start, ende, innen}]. */
function ubBlockeKurz(h, tag, fenster) {
  const klein = ubKlein(h);
  const out = [];
  const re = new RegExp("<" + tag + "(?=[\\s>/])", "g");
  const naechstesGt = naechste(klein, ">");
  let m;
  while ((m = re.exec(klein))) {
    const auf = naechstesGt(m.index);
    if (auf === -1) break;
    const innenStart = auf + 1;
    re.lastIndex = innenStart;
    const ausschnitt = klein.slice(innenStart, innenStart + fenster);
    let zu = -1, j = 0;
    while ((j = ausschnitt.indexOf("</" + tag, j)) !== -1) { if (/[\s>]/.test(ausschnitt.charAt(j + 2 + tag.length) || ">")) { zu = j; break; } j += 2; }
    if (zu === -1) continue;
    const gt = klein.indexOf(">", innenStart + zu);
    out.push({ start: m.index, ende: gt === -1 ? h.length : gt + 1, innen: h.slice(innenStart, innenStart + zu) });
    re.lastIndex = gt === -1 ? h.length : gt + 1;
  }
  return out;
}
/** K2/K3: Ueberschriften h1..h6 linear ersetzen - exakter Schlusstag passend zur Ebene (</h2-icon> zaehlt nicht),
 *  hoechstens 20000 Zeichen weit; die Schlusstags je Ebene werden einmal gesammelt und mit Zeigern gesucht. */
function ubUeberschriftenErsetzen(h, f) {
  const klein = ubKlein(h);
  const schluss = {};
  const zeiger = {};
  for (let n = 1; n <= 6; n += 1) {
    const l = [];
    const nadel = "</h" + n;
    let k = 0;
    while ((k = klein.indexOf(nadel, k)) !== -1) { if (/[\s>\/]/.test(klein.charAt(k + nadel.length) || ">")) l.push(k); k += nadel.length; }
    schluss[n] = l;
    zeiger[n] = 0;
  }
  // alle Ueberschriften-Anfaenge und -Schluesse (jede Ebene), sortiert - fuer den fruehesten Schluss
  const alle = [];
  { const ra = /<\/?h[1-6](?=[\s>\/])/g; let x; while ((x = ra.exec(klein))) alle.push(x.index); }
  let zAlle = 0;
  const teile = [];
  const re = /<h([1-6])(?=[\s>\/])/g;
  const naechstesGt = naechste(klein, ">");
  let pos = 0, m;
  while ((m = re.exec(klein))) {
    const n = m[1];
    const auf = naechstesGt(m.index);
    if (auf === -1) break;
    const innenStart = auf + 1;
    re.lastIndex = innenStart;
    const l = schluss[n];
    while (zeiger[n] < l.length && l[zeiger[n]] < innenStart) zeiger[n] += 1;
    let zuAbs = zeiger[n] < l.length ? l[zeiger[n]] : -1;
    // K4: wie der Browser - eine Ueberschrift endet spaetestens am naechsten <h1-6 oder </h1-6 (falsch verschachtelt)
    while (zAlle < alle.length && alle[zAlle] < innenStart) zAlle += 1;
    const frueher = zAlle < alle.length ? alle[zAlle] : -1;
    if (frueher !== -1 && (zuAbs === -1 || frueher < zuAbs)) zuAbs = frueher;
    if (zuAbs === -1 || zuAbs - innenStart > 20000) continue;
    const gt = klein.indexOf(">", zuAbs);
    const ende = gt === -1 ? h.length : gt + 1;
    teile.push(h.slice(pos, m.index), f(n, h.slice(innenStart, zuAbs)));
    pos = ende;
    re.lastIndex = ende;
  }
  teile.push(h.slice(pos));
  return teile.join("");
}
/** Kommentare und Bloecke der genannten Tags entfernen (fehlt der Abschluss, faellt der Rest weg). */
function ubOhne(h, tags) {
  let x = String(h);
  let klein = ubKlein(x);
  // Kommentare
  let teile = [], i = 0, k;
  while ((k = klein.indexOf("<!--", i)) !== -1) { teile.push(x.slice(i, k)); const e = klein.indexOf("-->", k + 4); i = e === -1 ? x.length : e + 3; teile.push(" "); }
  teile.push(x.slice(i));
  x = teile.join("");
  klein = ubKlein(x);
  for (const tag of tags) {
    const b = ubBloecke(x, klein, tag);
    if (!b.length) continue;
    const t = [];
    let pos = 0;
    for (const z of b) { t.push(x.slice(pos, z.start), " "); pos = z.ende; }
    t.push(x.slice(pos));
    x = t.join("");
    klein = ubKlein(x);
  }
  return x;
}
function ubMeta(html, name) {
  const klein = ubKlein(html);
  let i = 0;
  while ((i = klein.indexOf("<meta", i)) !== -1) {
    const gt = klein.indexOf(">", i);
    if (gt === -1) return "";
    const tag = html.slice(i, Math.min(gt + 1, i + 4000));
    i = gt + 1;
    const n = /(?:name|property)\s*=\s*["']([^"']{1,80})["']/i.exec(tag);
    if (!n || n[1].toLowerCase() !== name) continue;
    const c = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(tag);
    return c ? ubFlach(c[1] ?? c[2]) : "";
  }
  return "";
}

function ubGroesstes(h, tag) {
  let best = null, bw = 0;
  for (const z of ubBloecke(h, ubKlein(h), tag)) {
    const innen = h.slice(z.innenStart, z.innenEnde);
    const w = ubWoerter(volltextAusHtml(innen, false));
    if (w > bw) { bw = w; best = innen; }
  }
  return [best, bw];
}

/** M25: Hauptbereich - groesstes main (>= 30 % der Woerter), darin groesstes article (>= 40 %), sonst body. */
function ubHauptbereich(h) {
  const kb = ubBloecke(h, ubKlein(h), "body")[0];
  const body = kb ? h.slice(kb.innenStart, kb.innenEnde) : h;
  const ohne = (x) => ubOhne(x, ["nav", "footer", "aside", "form", "dialog", "pre"]); // K: pre zaehlt nicht
  let bereich = body;
  let bw = ubWoerter(volltextAusHtml(ohne(body), false));
  const [main, mw] = ubGroesstes(bereich, "main");
  if (main && mw > 0 && mw >= 0.3 * bw) { bereich = main; bw = ubWoerter(volltextAusHtml(ohne(main), false)); }
  const [art, aw] = ubGroesstes(bereich, "article");
  if (art && aw > 0 && aw >= 0.4 * bw) bereich = art;
  return ohne(bereich);
}

/** M25: erster Satz eines Absatzes, woertlich; ueber maxW Woerter gekuerzt mit " \u2026". */
/** M25: Saetze eines Absatzes, woertlich; ein Satz ueber maxW Woerter endet gekuerzt mit " \u2026". */
export function ubSaetze(text, maxW = 35) {
  const t = String(text).replace(/\s+/g, " ").trim();
  const out = [];
  const re = /[.!?](?=\s+[\p{Lu}"\u201e\u201c\u00bb(\d])/gu;
  let start = 0;
  let m;
  while ((m = re.exec(t))) {
    const vor = t.slice(start, m.index + 1);
    if (vor.length < 25 || UB_ABK.test(vor) || /(?:^|\s)\d{1,2}\.$/.test(vor) || /\([^)]*$/.test(vor)) continue;
    out.push(vor.trim());
    start = m.index + 1;
  }
  if (start < t.length && t.slice(start).trim()) out.push(t.slice(start).trim());
  return out.map((s) => { const w = s.split(" "); return w.length > maxW ? w.slice(0, maxW).join(" ") + " \u2026" : s; });
}

/** M25: erster Satz eines Absatzes (wie ubSaetze). */
export function ubErsterSatz(text, maxW = 35) {
  return ubSaetze(text, maxW)[0] || "";
}

function ubSatzartig(z) {
  const w = ubWoerter(z);
  if (w < 10 || UB_HINWEIS.test(z) || !/[.!?:]/.test(z)) return false;
  const ziffern = (z.match(/\d/g) || []).length;
  const buchst = (z.match(/\p{L}/gu) || []).length;
  if (ziffern > 0.15 * (ziffern + buchst)) return false;
  return /^[\p{Lu}\d"\u201e\u201c(\u00bb\u2018']/u.test(z) || (/^\p{Ll}/u.test(z) && w >= 15);
}

/**
 * M25: Ueberblick aus dem HTML einer Seite - Kopf (Titel, Datum, Beschreibung, Umfang), Kern (erster Satz der
 * Einleitung), Bereiche (Linktexte der ersten nav bei wenigen Abschnitten) und die Gliederung mit dem ersten Satz
 * je Abschnitt. Alles woertlich; das Budget kuerzt zuerst tiefe Ebenen. -> {text, woerter, abschnitte, weggelassen}
 */
export function ueberblickAusHtml(html, { url = "", budget = 800, titel = null, datum = null } = {}) {
  let h = ubOhne(String(html || ""), ["script", "style", "template", "svg", "math", "iframe", "object", "noscript"]);
  h = ubOffeneKlammern(h);
  const seitenTitel = titel || ubMeta(h, "og:title") || ubFlach((() => { const t = ubBloecke(h, ubKlein(h), "title")[0]; return t ? h.slice(t.innenStart, Math.min(t.innenEnde, t.innenStart + 2000)) : ""; })() || "");
  const beschreibung = ubMeta(h, "description") || ubMeta(h, "og:description");
  const bereiche = [];
  const navB = ubBloecke(h, ubKlein(h), "nav")[0];
  const nav = navB ? [null, h.slice(navB.innenStart, navB.innenEnde)] : null;
  if (nav) {
    const gesehen = new Set();
    // K2: Abschluss je Link nur in einem kurzen Fenster suchen (sonst quadratisch bei fehlendem </a>)
    for (const z of ubBlockeKurz(nav[1], "a", 400)) {
      if (bereiche.length >= 14) break;
      const t = ubFlach(z.innen);
      if (t && t.length <= 40 && ubWoerter(t) >= 1 && ubWoerter(t) <= 5 && !gesehen.has(t.toLowerCase())) { gesehen.add(t.toLowerCase()); bereiche.push(t); }
    }
  }
  let b = ubHauptbereich(h).replace(/\s+/g, " ");
  b = ubUeberschriftenErsetzen(b, (n, t) => {
    const titelText = ubFlach(t).replace(/\[\s*(?:bearbeiten|Quelltext bearbeiten|edit)[^\]]*\]/gi, "").replace(/\s*[\u00b6\u00a7]+\s*$/u, "").replace(/\s+#\s*$/, "").trim();
    // K1: der Text ist schon entwertet - fuer den zweiten Durchlauf durch volltextAusHtml wieder maskieren
    return "<p>" + UB_MARKE + n + " " + titelText.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</p>";
  });
  const abschnitte = [{ ebene: 0, titel: "", zeilen: [] }];
  for (const z of volltextAusHtml(b, false).split("\n")) {
    if (z.startsWith(UB_MARKE)) abschnitte.push({ ebene: Number(z[2]), titel: z.slice(4).trim(), zeilen: [] });
    else abschnitte[abschnitte.length - 1].zeilen.push(z);
  }
  const gesamtW = abschnitte.reduce((s, a) => s + a.zeilen.reduce((x, z) => x + ubWoerter(z), 0), 0);
  const gesehen = new Set();
  let liste = abschnitte.map((a, i) => {
    const w = a.zeilen.reduce((x, z) => x + ubWoerter(z), 0);
    const absatz = a.zeilen.find(ubSatzartig) || "";
    return { ...a, i, w, kern: absatz ? ubErsterSatz(absatz) : "" };
  }).filter((a) => {
    if (a.ebene === 0) return true;
    const t = a.titel.replace(/[:\s]+$/, "").trim();
    if (!t || ubWoerter(t) > 20 || UB_FORMEL.test(t)) return false;
    const schluessel = t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    if (!schluessel || gesehen.has(schluessel)) return false;
    gesehen.add(schluessel);
    return true;
  });
  const lead = liste[0];
  // Die Titel-Ueberschrift (h1/h2, im Seitentitel enthalten) ist kein Abschnitt: ihr erster Satz wird zum Kern.
  liste = liste.filter((a) => {
    const st = seitenTitel.toLowerCase().trim();
    const at = a.titel.toLowerCase().trim();
    // K3: nur wenn die Ueberschrift den Seitentitel im Wesentlichen ausmacht (nicht jedes Teilwort des Titels)
    const istTitel = at && st && (st === at || (st.includes(at) && at.length >= 0.5 * st.length));
    if (!(a.ebene >= 1 && a.ebene <= 2 && istTitel)) return true;
    if (!lead.kern && a.kern) lead.kern = a.kern;
    for (const z of a.zeilen) lead.zeilen.push(z); // kein Spread: Tabellen mit 100.000 Zeilen sprengten den Stapel (Audit 2, q3)
    lead.w += a.w;
    return false;
  });
  if (lead.kern && beschreibung && beschreibung.startsWith(lead.kern.replace(/ \u2026$/, "").slice(0, 40))) lead.kern = "";
  const teile = liste.filter((a) => a.ebene > 0);
  const ebenen = [...new Set(teile.map((a) => a.ebene))].sort((x, y) => x - y);
  // K2: Kopfzeilen gedeckelt, damit auch Budget 200 reicht (URL 160 Zeichen, Titel 20 Woerter, Beschreibung 30 Woerter)
  const urlZeile = url.length > 160 ? url.slice(0, 159) + "\u2026" : url;
  const titelWoerter = String(seitenTitel || "").split(/\s+/).filter(Boolean);
  const titelKurz = titelWoerter.length > 20 ? titelWoerter.slice(0, 20).join(" ") + " \u2026" : seitenTitel;
  const kopf = ["Weblese-\u00dcberblick", "URL: " + urlZeile, "Titel: " + (titelKurz || "unverf\u00fcgbar")];
  if (datum) kopf.push("Datum: " + datum);
  if (beschreibung) kopf.push("Beschreibung: " + ubErsterSatz(beschreibung, 30));
  kopf.push("Umfang: " + gesamtW + " W\u00f6rter, " + teile.length + " Abschnitte (ganzer Text ~" + Math.round(gesamtW * 1.6) + " Tokens: mode pull)");
  // Einheiten mit Rang (kleiner = wichtiger). Pflicht (< 10): Kern, Ueberschriften nach Ebene, je ein Kernsatz.
  // Fuellung (>= 10, nur wenn keine Ueberschrift fehlt): erste Saetze weiterer Absaetze, dann Folgesaetze.
  const einheiten = [];
  const absaetzeVon = (a) => a.zeilen.filter(ubSatzartig).slice(0, 60).map((z) => ubSaetze(z));
  if (lead.kern) {
    einheiten.push({ pos: -2, p: 0, s: 0, rang: 0, art: "kern", text: lead.kern });
  }
  if (bereiche.length && teile.length < 6) einheiten.push({ pos: -1, p: 0, s: 0, rang: 1.5, art: "bereiche", text: "Bereiche: " + bereiche.join(" \u00b7 ") });
  for (const a of teile) {
    const stufe = ebenen.indexOf(a.ebene);
    const anteil = gesamtW > 0 ? a.w / gesamtW : 0;
    einheiten.push({ pos: a.i, p: -1, s: 0, rang: 1 + stufe * 2, art: "kopf", stufe, text: a.titel });
    absaetzeVon(a).forEach((saetze, p) => saetze.slice(0, 4).forEach((x, s) => einheiten.push({
      pos: a.i, p, s, stufe, art: "satz", text: x,
      rang: p === 0 && s === 0 ? 2 + stufe * 2 - anteil : s === 0 ? 10 + p + stufe - anteil : 20 + s + p / 10 + stufe,
    })));
  }
  if (!teile.length) {
    absaetzeVon(lead).forEach((saetze, p) => saetze.slice(0, 4).forEach((x, s) => {
      if (p === 0 && s === 0 && lead.kern) return; // steht schon als Kern
      einheiten.push({ pos: 0, p, s, stufe: 0, art: "liste", text: x, rang: s === 0 ? 3 + p / 1000 : 20 + s + p / 100 });
    }));
  }
  const kopfVon = new Map(einheiten.filter((e) => e.art === "kopf").map((e) => [e.pos, e]));
  const genommen = new Set();
  const SCHLUSS = "(+999 weitere Abschnitte; Details: frage, ganzer Text: mode pull)";
  let rest = budget - zaehleTokens(kopf.join("\n") + "\nGliederung:\n" + SCHLUSS) - 2;
  const nimm = (liste) => {
    for (const e of liste) {
      if ((e.art === "satz" && !genommen.has(kopfVon.get(e.pos)))) continue;
      const t = zaehleTokens(e.text) + 1;
      if (t <= rest) { genommen.add(e); rest -= t; }
    }
  };
  const sortiert = [...einheiten].sort((x, y) => x.rang - y.rang || x.pos - y.pos || x.p - y.p || x.s - y.s);
  nimm(sortiert.filter((e) => e.rang < 10));
  if (![...kopfVon.values()].some((e) => !genommen.has(e))) nimm(sortiert.filter((e) => e.rang >= 10));
  const bauen = () => {
    const raus = [...kopfVon.values()].filter((e) => !genommen.has(e)).length;
    const aus = einheiten.filter((e) => genommen.has(e)).sort((x, y) => x.pos - y.pos || x.p - y.p || x.s - y.s);
    const t = [...kopf];
    const zeilenAus = [];
    for (let i = 0; i < aus.length; i += 1) {
      const e = aus[i];
      if (e.art === "bereiche") { zeilenAus.push({ pos: e.pos, text: e.text }); continue; }
      if (e.art === "kopf") { zeilenAus.push({ pos: e.pos, text: "  ".repeat(e.stufe) + "- " + e.text }); continue; }
      // Saetze desselben Absatzes in eine Zeile, Luecken mit " \u2026 "
      let zeile = e.text;
      let letztes = e.s;
      while (i + 1 < aus.length && aus[i + 1].art === e.art && aus[i + 1].pos === e.pos && aus[i + 1].p === e.p) {
        i += 1;
        zeile += (aus[i].s === letztes + 1 ? " " : " \u2026 ") + aus[i].text;
        letztes = aus[i].s;
      }
      const vor = e.art === "kern" ? "Kern: " : e.art === "liste" ? "- " : "  ".repeat(e.stufe) + "  ";
      zeilenAus.push({ pos: e.pos, text: vor + zeile });
    }
    for (const z of zeilenAus) if (z.pos < 0) t.push(z.text);
    const glied = zeilenAus.filter((z) => z.pos >= 0);
    if (glied.length) t.push(teile.length ? "Gliederung:" : "Kernaussagen:", ...glied.map((z) => z.text));
    if (raus) t.push("(+" + raus + " weitere Abschnitte; Details: frage, ganzer Text: mode pull)");
    return { text: t.join("\n"), raus };
  };
  let erg = bauen();
  // Sicherung: der Zaehler ueber den ganzen Text kann von der Summe der Zeilen abweichen - schwaechste Einheit zuerst raus.
  const nachRang = [...genommen].sort((x, y) => y.rang - x.rang || y.pos - x.pos || y.p - x.p || y.s - x.s);
  while (zaehleTokens(erg.text) > budget && nachRang.length) {
    const e = nachRang.shift();
    genommen.delete(e);
    if (e.art === "kopf") for (const x of einheiten) if (x.art === "satz" && x.pos === e.pos) genommen.delete(x);
    erg = bauen();
  }
  // K2: reicht es dann noch nicht (riesiger Kopf), faellt die Beschreibung weg und die Zeilen werden hart gekuerzt.
  let text = erg.text;
  if (zaehleTokens(text) > budget) text = text.split("\n").filter((z) => !z.startsWith("Beschreibung: ")).join("\n");
  while (zaehleTokens(text) > budget) {
    const z = text.split("\n");
    let li = 0;
    z.forEach((x, i) => { if (x.length > z[li].length) li = i; });
    if (z[li].length < 20) break;
    z[li] = z[li].slice(0, Math.floor(z[li].length * 0.7)) + "\u2026";
    text = z.join("\n");
  }
  return { text, woerter: gesamtW, abschnitte: teile.length, weggelassen: erg.raus };
}
function bm25Rang(fw, docs, k1 = 1.2, b = 0.75) {
  if (docs.length === 0) return [];
  const toks = docs.map((d) => frageToks(d.text));
  const df = new Map();
  for (const ts of toks) for (const w of new Set(ts)) df.set(w, (df.get(w) || 0) + 1);
  const avg = toks.reduce((s, ts) => s + ts.length, 0) / docs.length || 1;
  const N = docs.length;
  const wert = toks.map((ts) => {
    const tf = new Map();
    for (const w of ts) tf.set(w, (tf.get(w) || 0) + 1);
    let s = 0;
    for (const w of fw) {
      const f = tf.get(w);
      if (!f) continue;
      const n = df.get(w) || 0;
      s += Math.log(1 + (N - n + 0.5) / (n + 0.5)) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * ts.length / avg));
    }
    return s;
  });
  return docs.map((d, i) => ({ ...d, wert: wert[i] })).filter((d) => d.wert > 0).sort((x, y) => y.wert - x.wert);
}
// M22: Meta-Zeilen (Autor, Datum, Quellenkuerzel). Bei Wer-/Wann-Fragen bewertet der Cross-Encoder diese Zeilen
// eigens (mit Vorzeile), die besten zwei kommen vor die Fundstellen - sonst fallen kurze Kopf- und Fusszeilen
// ("By" / "Name", "Published: ...", "ggr/dpa") hinter laengere Stuecke zurueck.
const META_FRAGE = /\b(wer|who|whom|autor\w*|author\w*|verfass\w*|geschrieben|wrote|written|byline|k\u00fcrzel|kuerzel|wann|when|datum|date[sd]?|ver\u00f6ffentlich\w*|veroeffentlich\w*|published|erschienen|aktualisiert|updated|modified|ge\u00e4ndert|stand|extracted|seit)\b/iu;
const MONAT = "(?:jan(?:uar|uary)?|feb(?:ruar|ruary)?|m(?:\u00e4|ae)rz|march|mar|apr(?:il)?|mai|may|jun[ie]?|jul[iy]?|aug(?:ust)?|sep(?:t(?:ember)?)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?)";
const META_DATUM = new RegExp("\\b\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?\\d{2,4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b" + MONAT + "\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b|\\b\\d{1,2}\\.?\\s+" + MONAT + "\\.?\\s+\\d{4}\\b|\\b" + MONAT + "\\s+\\d{4}\\b", "iu");
const META_VON = /^(?:von|by|autor(?:in)?|author|text|written by|geschrieben von)\s*:?$/iu;
const META_VON_NAME = /^(?:[Vv]on|[Bb]y|[Aa]utor(?:in)?|[Aa]uthor|[Tt]ext|[Ww]ritten by|[Gg]eschrieben von|VON|BY)\s*:?\s+\p{Lu}/u;
const META_KUERZEL = /^\p{L}{2,5}(?:\/\p{L}{2,5})+$/u;
/** Indizes der Meta-Zeilen einer Zeilenliste [{url, text}] (hoechstens max, in Dokumentreihenfolge). */
export function metaZeilen(zeilen, max = 40) {
  const aus = [];
  for (let i = 0; i < zeilen.length && aus.length < max; i += 1) {
    const t = zeilen[i].text;
    if (t.length > 160) continue;
    const vor = i > 0 && zeilen[i - 1].url === zeilen[i].url ? zeilen[i - 1].text : "";
    if (META_DATUM.test(t) || META_VON_NAME.test(t) || (t.length <= 60 && META_VON.test(vor)) || (t.length <= 25 && META_KUERZEL.test(t))) aus.push(i);
  }
  return aus;
}
function fensterUm(satz, fw, rand = 3) {
  const w = String(satz).split(/\s+/);
  const treffer = w.map((x, i) => (fw.includes(frageStamm(x.toLowerCase().replace(/[^\p{L}\p{N}_]/gu, ""))) ? i : -1)).filter((i) => i >= 0);
  if (treffer.length === 0) return satz;
  // kuerzestes Fenster mit den meisten verschiedenen Fragewoertern
  // (Audit S12: gleitendes Fenster statt aller Paare - ein "Satz" aus tausenden Fragewoertern kostete sonst Anzahl^3)
  let best = [treffer[0], treffer[0]];
  const wort = treffer.map((i) => w[i].toLowerCase());
  const alle = new Set(wort).size;
  const zahl = new Map();
  for (let a = 0, e = 0, erstes = true; e < treffer.length; e += 1) {
    zahl.set(wort[e], (zahl.get(wort[e]) || 0) + 1);
    if (zahl.size < alle) continue;
    while (zahl.get(wort[a]) > 1) { zahl.set(wort[a], zahl.get(wort[a]) - 1); a += 1; }
    if (erstes || treffer[e] - treffer[a] < best[1] - best[0]) { best = [treffer[a], treffer[e]]; erstes = false; }
  }
  return w.slice(Math.max(0, best[0] - rand), best[1] + rand + 1).join(" ");
}

const RANG_PY = fileURLToPath(new URL("./py/rang_dienst.py", import.meta.url));
const RANG_FEHLER_MS = 60000;
const NACHSORT_N = 24; // M22: so viele Stuecke der Grobstufe bewertet der Cross-Encoder (gemessen 16/24/32/48: 24 bestes Verhaeltnis)
const VORZEILE_MAX = 80; // M23: Vorzeile bis 80 Zeichen vor jedem Stueck (gemessen 80 und 200: 800 t +1; 400 t bei 200 -1)
const TITEL_MAX = 200; // M24: Seitentitel bis 200 Zeichen unter der URL
const PREIS_DECKEL = 500; // Runde 3: hoechstens so viele Tokens Preiszeilen (zusaetzlich zum Budget)
const TABELLE_ZEILEN = 5; // Tabellenkopf ohne Zahlenzeile: so viele Zeilen der Tabelle kommen dazu
const DATENBLATT_RENDER_UNTER = 15; // Weg 3: ab so vielen Paaren hat die Rohseite ihr Datenblatt schon - kein Rendern (gemessen 15/25/aus: 274/273/273 von 335, 15 spart 6 von 14 Renderlaeufen)
const DATENBLATT_MIN = 4; // Datenblatt: so viele Merkmal/Wert-Paare braucht eine Seite fuer den Block
// liste: Listenblock (22.12.2026) - hoechstens deckel Tokens Eintraege, das Budget waechst dafuer um hoechstens zuschlag
const BREIT = Object.freeze({ jeAspekt: 250, max: 4000, kurz: 2, anfang: 0.35, liste: { deckel: 450, zuschlag: 350 } });
// Runde 3 (frageAusfuehrlich), Tokens je Einzelseite: einzel/erklaeren - Budget, einstieg - Seitenanfang, ausbau - Nachbarstuecke;
// nachsort - so viele Stuecke bewertet der Cross-Encoder (Fakten aus 117 Seiten: 24 -> 0,888, 40 -> 0,896)
const BREIT_AUSF = Object.freeze({ ...BREIT, liste: { deckel: 900, zuschlag: 800 }, einzel: 1200, erklaeren: 1600, einstieg: 220, ausbau: 300, nachsort: 40 });
/** t.replace(/(<tr\b[^>]*>)([\s\S]*?)(?=<tr\b|<\/tbody|<\/thead|<\/tfoot|<\/table)/gi, f) in linearer Zeit (Audit S12). */
function zeilenErsetzen(t, f) {
  const re = /<tr\b/gi;
  const gt = naechste(t, ">");
  const schluss = naechsterTreffer(t, /<tr\b|<\/tbody|<\/thead|<\/tfoot|<\/table/gi);
  const stellen = [];
  for (let m; (m = re.exec(t));) {
    const g = gt(re.lastIndex);
    const z = g < 0 ? null : schluss(g + 1);
    if (!z) break;
    stellen.push([m.index, z.index, f(t.slice(m.index, z.index), t.slice(m.index, g + 1), t.slice(g + 1, z.index))]);
    re.lastIndex = z.index;
  }
  return stellenErsetzen(t, stellen);
}
export function tabellenFlach(html) {
  // M28b: Tabellenzeile als eine Volltextzeile ("Zelle | Zelle | ..."), auch wenn die Zellen Absaetze oder <br> enthalten
  // (PostgreSQL-Doku: sonst eine Zeile je Zelle, Wert und Zeilenbeschriftung getrennt). Zeilen ueber 600 Zeichen
  // (Layout-Tabellen) bleiben unveraendert.
  const ganz = String(html || "");
  return paareErsetzen(ganz, "table", (p) => zeilenErsetzen(ganz.slice(p.start, p.ende), (m, auf, innen) => {
    const flach = ohneBlockTags(innen.replace(/\s+/g, " ").replace(/<\/t[dh]\s*>/gi, " \u0001 "), " ").replace(/<br\s*\/?>/gi, " ");
    if (volltextAusHtml(flach).length > 600) return m;
    const letzte = flach.lastIndexOf("\u0001");
    return auf + flach.replace(/\u0001/g, (_, i) => (i < letzte ? "|" : " "));
  }));
}
/**
 * M28b: Spaltenkoepfe der Tabellen einer Seite -> Map(Volltextzeile nach tabellenFlach einer Datenzeile -> Kopfzeile). Kopf = erste Zeile
 * nur aus th-Zellen (mindestens zwei); Tabellen ohne solche Zeile (Datenblaetter "Merkmal | Wert") bleiben aussen vor.
 */
export function tabellenKoepfe(html) {
  const m = new Map();
  const flach = tabellenFlach(html);
  for (const p of paare(flach, "table")) {
    const reihen = flach.slice(p.start, p.ende).split(/<tr\b/i).slice(1);
    if (reihen.length < 3) continue;
    const ki = reihen.findIndex((r) => (r.match(/<th\b/gi) || []).length >= 2 && !/<td\b/i.test(r));
    if (ki < 0 || ki > 2) continue;
    const kopf = volltextAusHtml("<tr" + reihen[ki]).split("\n").join(" | ");
    if (!kopf || kopf.length > 300) continue;
    for (const r of reihen.slice(ki + 1)) for (const z of volltextAusHtml("<tr" + r).split("\n")) if (z && z !== kopf && !m.has(z)) m.set(z, kopf);
  }
  return m;
}
// Frage nach einem Messwert: auf einer kurzen Seite kommt gerade die Zahl oft erst per JavaScript (Paketgroesse, Downloads)
const MASS_FRAGE = /\b(?:how (?:many|much|large|big|tall|high|long|far|fast|heavy|old)|(?:size|weight|height|rating|score|number) of|downloads?|wie (?:viele?|gro(?:ss|\u00df)|hoch|lang|schwer|alt|schnell|weit))\b/i;
/** Runde 3: ist die Rohfassung einer Seite fuer diese Frage sichtbar unfertig (Inhalt erst per JavaScript)? */
export function rohUnfertig(html, frage) {
  if (typeof html !== "string" || !/<script\b/i.test(html)) return false;
  let v = "";
  try { v = volltextOhneRahmen(html, true); } catch { return false; }
  const woerter = wortZahl(v);
  if (woerter < 150 || (woerter < 300 && MASS_FRAGE.test(String(frage || "")))) return true;
  if (/^(?:loading|wird geladen|laden|chargement|cargando)\s*(?:\.{1,3}|\u2026)?$/im.test(v)) return true;
  return istPreisFrage(frage) && !hatBetrag(v);
}
/** Runde 3 (22.12.2026): Ueberschriften (h1-h4) einer Seite als Volltextzeilen (hoechstens 160 Zeichen). */
export function kapitelTexte(html) {
  const aus = [];
  const h = String(html || "");
  for (const p of paare(h, "h[1-4]", { auf: "tag" })) {
    const t = volltextAusHtml(h.slice(p.innenStart, p.innenEnde)).split("\n")[0] || "";
    if (t && t.length <= 160) aus.push(t);
  }
  return aus;
}
const META_N = 2; // M22: Meta-Kandidaten vor den Fundstellen (Wer-/Wann-Fragen)
const RANG_ZEITLIMIT_MS = 30000;
const standardModellOrdner = () => path.join(os.homedir(), ".local", "share", "shadowcrawllm", "modelle");
// eigenes venv des Modell-Dienstes neben dem Modellordner (py/einrichten-frage.sh: .../venv-frage neben .../modelle);
// fehlt es, das Extraktor-venv (dann meldet der Dienst abhaengigkeit-fehlt).
const rangPythonPfad = (ordner) => {
  const eigen = path.join(path.dirname(path.resolve(ordner)), "venv-frage", "bin", "python");
  return fs.existsSync(eigen) ? eigen : standardPythonPfad();
};
const RANG_HALTER = (globalThis[Symbol.for("gx-webfetch.rangDienst")] ??= { rang: null });
const RANG_FASSUNG = (() => {
  const h = crypto.createHash("sha256");
  for (const n of ["rang_dienst.py", "einsperren.py", "netzsperre.py", "grenzen.py", "modelle_laden.py", "modelle.json", "modelle-nachsort.json"]) {
    h.update(n + "\u0000");
    try { h.update(fs.readFileSync(path.join(path.dirname(RANG_PY), n))); } catch { h.update("fehlt"); }
  }
  return h.digest("hex").slice(0, 16);
})();
RANG_HALTER.skripte ??= new Map();
if (!RANG_HALTER.skripte.has(RANG_FASSUNG)) RANG_HALTER.skripte.set(RANG_FASSUNG, new Set());
RANG_HALTER.skripte.get(RANG_FASSUNG).add(RANG_PY);
function rangSkript() {
  if (fs.existsSync(RANG_PY)) return RANG_PY;
  for (const p of RANG_HALTER.skripte.get(RANG_FASSUNG) || []) if (fs.existsSync(p)) return p;
  return RANG_PY;
}

function rangEinstellung(kfg) {
  const ordner = typeof kfg.modellOrdner === "string" && path.isAbsolute(kfg.modellOrdner) ? kfg.modellOrdner : standardModellOrdner();
  const threads = Number.isFinite(Number(kfg.rangThreads)) ? Math.min(16, Math.max(1, Math.floor(Number(kfg.rangThreads)))) : 8;
  const args = [rangSkript(), "--ordner", ordner, "--threads", String(threads), ...(kfg.frageVorstufe === false ? ["--ohne-vorstufe"] : []), ...(kfg.frageNachsortieren === true ? ["--nachsort"] : [])];
  const python = rangPythonPfad(ordner);
  return { python, args, schluessel: [python, RANG_FASSUNG, ...args.slice(1)].join("\u0000") };
}
function rangLoesen(r) {
  for (const w of r.warte.values()) w(null);
  r.warte.clear();
  for (const w of r.bereitWarte.splice(0)) w(r.bereit);
}
function rangStart(kfg) {
  const { python, args, schluessel } = rangEinstellung(kfg);
  const alt = RANG_HALTER.rang;
  if (alt && alt.schluessel === schluessel && (!alt.tot || Date.now() - alt.seit < RANG_FEHLER_MS)) return alt;
  beendeRangDienst();
  const r = { kind: null, schluessel, bereit: null, tot: false, seit: Date.now(), warte: new Map(), nr: 0, bereitWarte: [] };
  RANG_HALTER.rang = r;
  const ende = (grund) => {
    if (r.tot) return;
    r.tot = true;
    r.seit = Date.now();
    // K4: auch ein zuvor bereiter Dienst gilt nach seinem Ende als gescheitert (60-s-Sperre, dann Neustart)
    r.bereit = { bereit: false, netzsperre: r.bereit ? r.bereit.netzsperre : null, e5: r.bereit && r.bereit.bereit === false ? r.bereit.e5 : grund, vorstufe: "aus" };
    if (r.kind) { try { r.kind.kill("SIGKILL"); } catch {} }
    rangLoesen(r);
  };
  r.ende = ende;
  let kind;
  try { kind = helferStart(args, ["pipe", "pipe", "ignore"], python); } catch { ende("dienst-fehler"); return r; }
  r.kind = kind;
  kind.stdout.setEncoding("utf8");
  let rest = "";
  kind.stdout.on("data", (st) => {
    rest += st;
    if (rest.length > 64 * 1024 * 1024) { try { kind.kill("SIGKILL"); } catch {} return; }
    let i;
    while ((i = rest.indexOf("\n")) >= 0) {
      const z = rest.slice(0, i); rest = rest.slice(i + 1);
      let a = null;
      try { a = JSON.parse(z); } catch { a = null; }
      if (!a || typeof a !== "object") continue;
      if (r.bereit === null && "bereit" in a) {
        r.bereit = { bereit: a.bereit === true, netzsperre: a.netzsperre ?? null, e5: a.e5 ?? null, vorstufe: a.vorstufe ?? null, nachsort: a.nachsort ?? "aus" };
        for (const w of r.bereitWarte.splice(0)) w(r.bereit);
        continue;
      }
      const w = r.warte.get(a.id);
      if (w) { r.warte.delete(a.id); w(a.ok ? a.werte : null); }
    }
    if (r.warte.size === 0) rangLoslassen(r);
  });
  kind.stdin.on("error", () => {});
  kind.on("exit", () => ende("dienst-fehler"));
  kind.on("error", () => ende("dienst-fehler"));
  rangLoslassen(r);
  return r;
}
function rangLoslassen(r) { const k = r.kind; if (!k) return; k.unref(); k.stdout.unref?.(); k.stdin.unref?.(); }
function rangFesthalten(r) { const k = r.kind; if (!k) return; k.ref(); k.stdout.ref?.(); k.stdin.ref?.(); }

/** Bereit-Satz des Dienstes (wartet hoechstens bis zum Zeitlimit). */
function rangBereit(r, lose = false) {
  if (r.bereit) return Promise.resolve(r.bereit);
  return new Promise((resolve) => {
    // K4: kein Bereit-Satz im Zeitlimit -> Prozess beenden, gilt als gescheitert (kein erneutes Warten je Frage)
    const uhr = setTimeout(() => { if (r.ende) r.ende("dienst-fehler"); resolve(r.bereit || { bereit: false, netzsperre: null, e5: "dienst-fehler", vorstufe: "aus" }); }, RANG_ZEITLIMIT_MS);
    uhr.unref?.();
    r.bereitWarte.push((b) => { clearTimeout(uhr); resolve(b); });
    if (!lose) rangFesthalten(r); // M35 K1: die Probefrage haelt den Prozess nicht fest
  });
}

/**
 * Kosinus-Werte je Passage -> {werte} oder {werte: null, grund} (Modell fehlt/Pruefsumme/Sperre/Abhaengigkeit/Fehler).
 * opts: {leeren, vorstufe} (Vorstufe = so viele Stuecke waehlt potion fuer e5).
 */
export async function rangWerte(kfg, frage, passagen, opts = {}) {
  return gemessen(opts.art === "nachsort" ? "rangNachsort" : "rang", () => rangWerteRoh(kfg, frage, passagen, opts)); // Zeitprofil
}
async function rangWerteRoh(kfg, frage, passagen, opts) {
  const r = rangStart(kfg);
  const b = await rangBereit(r, opts.lose === true);
  if (!b || b.bereit !== true || r.tot || !r.kind) return { werte: null, grund: (b && b.bereit !== true && b.e5) || "dienst-fehler" };
  if (opts.lose !== true) rangFesthalten(r);
  const id = ++r.nr;
  return new Promise((resolve) => {
    const uhr = setTimeout(() => { r.warte.delete(id); if (r.ende) r.ende("dienst-fehler"); resolve({ werte: null, grund: "dienst-fehler" }); }, RANG_ZEITLIMIT_MS);
    if (opts.lose === true) uhr.unref?.(); // M35 K1
    r.warte.set(id, (w) => { clearTimeout(uhr); resolve(Array.isArray(w) ? { werte: w } : { werte: null, grund: "dienst-fehler" }); });
    const auftrag = { id, frage, passagen, ...(opts.leeren ? { leeren: true } : {}), ...(opts.neu ? { neu: true } : {}), ...(opts.max ? { max: opts.max } : {}), ...(opts.vorstufe ? { vorstufe: opts.vorstufe } : {}), ...(opts.art ? { art: opts.art } : {}) };
    try { r.kind.stdin.write(JSON.stringify(auftrag) + "\n"); } catch { r.warte.delete(id); clearTimeout(uhr); resolve({ werte: null, grund: "dienst-fehler" }); }
  });
}
/**
 * Tempo 21.12. (frageVorbetten): Stuecke einer frisch gecrawlten Seite schon waehrend des Crawls an den Dienst; er bettet die
 * nach der Vorstufe besten (wie spaeter die Frage) in seinen Zwischenspeicher. Liefert die Zahl noch offener Stuecke (0 bei
 * Fehler) - zaehlt nicht ins Zeitprofil "rang", weil es neben dem Abruf laeuft.
 */
export async function rangVorbetten(kfg, frage, passagen, neu) {
  const w = await rangWerteRoh(kfg, frage, passagen, { art: "vorbetten", vorstufe: 200, max: VORBETTEN_MAX, lose: true, ...(neu ? { neu: true } : {}) });
  return Array.isArray(w.werte) && Number.isFinite(w.werte[0]) ? w.werte[0] : 0;
}
const VORBETTEN_MAX = 48; // e5-Einbettungen je Auftrag (~0,3 s): laenger wartet die eigentliche Frage nie auf das Vorbetten
export function rangVorwaermen(kfg) { if (kfg && kfg.frageRang === "e5") rangStart(kfg); }
/**
 * M35 (Schalter modellProbefrage): nach dem Vorstarten eine kleine Probefrage an den Modell-Dienst, damit die Modelle
 * (e5, Vorstufe, mit frageNachsortieren auch der Cross-Encoder) geladen sind, bevor die erste echte Frage kommt.
 * Laeuft im Hintergrund, blockiert nichts und schluckt jeden Fehler; Ergebnis {ok, ms} nur fuer Tests und Messung.
 */
export async function rangProbefrage(kfg) {
  const t0 = Date.now();
  try {
    if (!kfg || kfg.frageRang !== "e5") return { ok: false, ms: 0, grund: "kein-e5" };
    // K3: mehr Passagen als die Vorstufe waehlt (200), damit auch das Vorstufe-Modell geladen wird
    const passagen = Array.from({ length: 210 }, (_, i) => "Weblese Probefrage zum Aufwaermen des Modell-Dienstes, Absatz " + (i + 1) + ".");
    const a = await rangWerte(kfg, "Probefrage zum Aufwaermen", passagen, { vorstufe: kfg.frageVorstufe === false ? 0 : 200, lose: true });
    if (kfg.frageNachsortieren === true && Array.isArray(a.werte)) await rangWerte(kfg, "Probefrage zum Aufwaermen", passagen.slice(0, 2), { art: "nachsort", lose: true });
    return { ok: Array.isArray(a.werte), ms: Date.now() - t0 };
  } catch { return { ok: false, ms: Date.now() - t0, grund: "fehler" }; }
}
/** M19.1: Zustand des Modell-Dienstes - gestartet (ein Prozess wurde fuer die aktuelle Einstellung gestartet) und der
 * Bereit-Satz (null bis zur ersten Zeile). */
export function rangDienstInfo() { const rang = RANG_HALTER.rang; return { gestartet: Boolean(rang), bereit: rang && rang.bereit ? { ...rang.bereit } : null }; }
export function beendeRangDienst() {
  const r = RANG_HALTER.rang;
  RANG_HALTER.rang = null;
  if (!r) return;
  if (r.kind && !r.tot) { try { r.kind.kill("SIGKILL"); } catch {} }
  r.tot = true;
  rangLoesen(r);
}

// M19.1: gehaltene Verbindungen (verbindungenHaltenMs) - auf Modulebene, ein Halter je Ruhe-Frist.
let halter = null;
// M21 (Review M3): Halter je exitId|Station, hoechstens AUSGANG_HALTER_MAX (der am laengsten unbenutzte faellt weg);
// ein Tunnelfehler schliesst alle.
const AUSGANG_HALTER_MAX = 16;
const halterAusgang = new Map();
function halterFuerAusgang(ms, schluessel) {
  let x = halterAusgang.get(schluessel);
  if (x) halterAusgang.delete(schluessel);
  if (!x || x.ms !== ms) { if (x) x.h.tunnelFehler(); x = { ms, h: erzeugeHalter({ ruheMs: ms, schliesse: schliessePool }) }; }
  halterAusgang.set(schluessel, x);
  while (halterAusgang.size > AUSGANG_HALTER_MAX) {
    const [k, alt] = halterAusgang.entries().next().value;
    halterAusgang.delete(k);
    alt.h.tunnelFehler();
  }
  return x.h;
}
/** Alle ueber Aufrufe gehaltenen Verbindungen schliessen. */
function schliesseHalter() { if (halter) halter.h.tunnelFehler(); for (const x of halterAusgang.values()) x.h.tunnelFehler(); halterAusgang.clear(); }
function halterFuer(ms) {
  if (!halter || halter.ms !== ms) { if (halter) halter.h.tunnelFehler(); halter = { ms, h: erzeugeHalter({ ruheMs: ms, schliesse: schliessePool }) }; }
  return halter.h;
}

// ---------- M29: Website-Index im Arbeitsspeicher ----------
/** M29: hoechstens so viele Websites je Gespraech (die laengst unbenutzte faellt). */
export const WI_JE_SITZUNG = 4;
/** M29: Schluessel des Gespraechs aus dem Werkzeug-Kontext (Symbol in den Parametern, nie von aussen setzbar). */
const WI_SITZUNG = Symbol("websiteIndexSitzung");
/** M29: Eintrag des Laufs am Ergebnis von crawlGross (Review B1: die Antwort nutzt genau diesen, nie den alten Weg). */
const WI_EINTRAG = Symbol("websiteIndexEintrag");
/** M29 Review B2: frische Kopie (Regex-Teilstrings halten sonst das ganze HTML der Seite im Speicher). */
const wiFrisch = (x) => (x === null || x === undefined ? x : JSON.parse(JSON.stringify(x)));
/** M29: Origin einer Website-Angabe (URL oder nur Host -> https://host); null, wenn keine gueltige http(s)-Adresse. */
export function websiteSchluessel(angabe) {
  let t = typeof angabe === "string" ? angabe.trim() : "";
  if (!t) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = "https://" + t.replace(/^\/+/, "");
  try {
    const u = new URL(t);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin.toLowerCase();
  } catch { return null; }
}
/** M29: Seitentitel aus <title> (Entitaeten wie im Volltext aufgeloest), sonst null. */
/** Verweise (href) eines HTML in Dokumentreihenfolge, ohne reine Sprungmarken. Erstcrawl 21.12.: auf Modulebene (Seitenwerk). */
export function linksAusHtml(html) {
  const out = [];
  // <a\b[^>]*?href\s*=\s*(Wert): das naechste href hinter "<a", sofern davor kein ">" steht
  const ganz = String(html || "");
  const re = /<a\b/gi;
  const naechstesGt = naechste(ganz, ">");
  const naechstesHref = naechsterTreffer(ganz, /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi);
  while (re.exec(ganz) !== null) {
    const ab = re.lastIndex;
    const m = naechstesHref(ab);
    if (m === null) break;
    const g = naechstesGt(ab);
    if (g !== -1 && g < m.index) continue;
    re.lastIndex = m.index + m[0].length;
    const h = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (h && !h.startsWith("#")) out.push(h);
  }
  return out;
}
export function htmlTitel(html) {
  const roh = titelRoh(String(html || "").slice(0, 200000));
  if (roh === null) return null;
  const t = volltextAusHtml("<p>" + roh + "</p>").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, 300) : null;
}
/** M29: hoechstens so viele Seiten bekommt der Titelvorrang (sonst zaehlt die ganze Website). */
const WI_TITEL_MAX = 25;
/** M29: Titelvorrang - Seiten, deren Titel die meisten Seltenwoerter der Frage tragen, oder null. */
function wiTitelSeiten(e, frage) {
  if (e.seiten.size < 40) return null;
  const fw = frageWoerter(frage);
  if (!fw.length) return null;
  const titel = [...e.seiten].map(([u, s]) => [u, new Set(frageWoerter(s.titel || ""))]);
  const df = new Map(fw.map((w) => [w, 0]));
  for (const [, ws] of titel) for (const w of fw) if (ws.has(w)) df.set(w, df.get(w) + 1);
  const selten = fw.filter((w) => df.get(w) > 0 && df.get(w) <= Math.max(1, Math.floor(titel.length * 0.05)));
  if (!selten.length) return null;
  let best = 0;
  const zahl = titel.map(([u, ws]) => { const n = selten.filter((w) => ws.has(w)).length; if (n > best) best = n; return [u, n]; });
  const urls = zahl.filter(([, n]) => n === best && best > 0).map(([u]) => u);
  return urls.length && urls.length <= WI_TITEL_MAX ? { urls, woerter: selten } : null;
}
/** M29: Groesse einer Seite im Index (2 Byte je Zeichen der gehaltenen Texte). */
function wiSeitenBytes(s) {
  let n = (s.voll ? s.voll.length : 0) + (s.titel ? s.titel.length : 0);
  if (Array.isArray(s.links)) for (const l of s.links) n += l.length;
  if (s.koepfe) for (const [z, k] of s.koepfe) n += z.length + k.length;
  return 2 * n + 64;
}
/**
 * M29: Website-Index je Gespraech, nur im Arbeitsspeicher. Eintrag je (Gespraech, Origin):
 * {sitzung, origin, start, seiten: Map(url -> {titel, voll, links, koepfe}), bytes, zuletzt, offen, gekappt, abgebrochen}.
 * Frist ab letzter Nutzung; Obergrenze ueber alle Gespraeche (zuerst fallen die laengst unbenutzten anderen Websites).
 */
export class WebsiteIndex {
  constructor({ maxBytes, fristMs, now = () => Date.now(), jeSitzung = WI_JE_SITZUNG } = {}) {
    this.maxBytes = maxBytes;
    this.fristMs = fristMs;
    this.now = now;
    this.jeSitzung = jeSitzung;
    this.eintraege = new Map(); // sitzung -> Map(origin -> eintrag)
    this.bytes = 0;
    this.uhr = null;
    this.zug = 0; // Nutzungsfolge: LRU auch bei gleicher Uhrzeit (grobe oder stehende Uhr)
  }
  nutze(e) { e.zuletzt = this.now(); e.zug = ++this.zug; }
  /** Minuetlicher Aufraeumer (unref, haelt den Prozess nie wach); nur solange etwas im Index liegt. */
  stelleUhr() {
    if (this.uhr || this.bytes <= 0) return;
    this.uhr = setInterval(() => { this.aufraeumen(); if (this.anzahl() === 0) { clearInterval(this.uhr); this.uhr = null; } }, 60000);
    this.uhr.unref?.();
  }
  anzahl() { let n = 0; for (const m of this.eintraege.values()) n += m.size; return n; }
  abgelaufen(e) { return this.now() - e.zuletzt > this.fristMs; }
  entferne(e) {
    const m = this.eintraege.get(e.sitzung);
    if (!m || m.get(e.origin) !== e) return;
    m.delete(e.origin);
    if (m.size === 0) this.eintraege.delete(e.sitzung);
    this.bytes -= e.bytes;
    e.seiten.clear();
    e.fehl.clear();
    e.bytes = 0;
    e.entfernt = true;
  }
  /** Review B1: ein Eintrag mit laufendem Crawl verfaellt nicht und wird nicht verdraengt. */
  laeuft(e) { return (e.laeuft || 0) > 0; }
  aufraeumen() {
    for (const m of [...this.eintraege.values()]) for (const e of [...m.values()]) if (this.abgelaufen(e) && !this.laeuft(e)) this.entferne(e);
  }
  /** Eintrag der Website in diesem Gespraech (Nutzung stellt die Frist neu) oder null. */
  hole(sitzung, origin, { nutzen = true } = {}) {
    this.aufraeumen();
    const e = this.eintraege.get(sitzung)?.get(origin) ?? null;
    if (e && nutzen) this.nutze(e);
    return e;
  }
  liste(sitzung) {
    this.aufraeumen();
    return [...(this.eintraege.get(sitzung)?.values() ?? [])];
  }
  /** Eintrag holen oder neu anlegen (hoechstens jeSitzung je Gespraech). */
  oeffne(sitzung, origin, start) {
    const alt = this.hole(sitzung, origin);
    if (alt) return alt;
    let m = this.eintraege.get(sitzung);
    if (!m) { m = new Map(); this.eintraege.set(sitzung, m); }
    while (m.size >= this.jeSitzung) {
      const aeltester = [...m.values()].filter((x) => !this.laeuft(x)).sort((a, b) => a.zug - b.zug)[0];
      if (!aeltester) break; // alle laufen gerade: ausnahmsweise einer mehr
      this.entferne(aeltester);
      if (!this.eintraege.has(sitzung)) this.eintraege.set(sitzung, m);
    }
    const e = { sitzung, origin, start, seiten: new Map(), fehl: new Set(), bytes: 0, zuletzt: this.now(), zug: ++this.zug, offen: null, gekappt: false, abgebrochen: null, tiefe: null, laeuft: 0 };
    m.set(origin, e);
    return e;
  }
  /** Seite aufnehmen; false, wenn die Obergrenze sie auch nach Verdraengen anderer Websites nicht zulaesst. */
  fuegeHinzu(e, url, seite) {
    if (e.entfernt) return false;
    const neu = wiSeitenBytes(seite);
    const alt = e.seiten.get(url);
    const altB = alt ? wiSeitenBytes(alt) : 0;
    if (e.bytes - altB + neu > this.maxBytes) { e.gekappt = true; return false; } // Review K2: allein schon zu gross
    if (this.bytes - altB + neu > this.maxBytes) {
      this.aufraeumen();
      const andere = [];
      for (const m of this.eintraege.values()) for (const x of m.values()) if (x !== e && !this.laeuft(x)) andere.push(x);
      andere.sort((a, b) => a.zug - b.zug);
      while (this.bytes - altB + neu > this.maxBytes && andere.length) this.entferne(andere.shift());
      if (this.bytes - altB + neu > this.maxBytes) { e.gekappt = true; return false; }
    }
    e.seiten.set(url, seite);
    if (e.fehl.delete(url)) { e.bytes -= 2 * url.length; this.bytes -= 2 * url.length; }
    e.bytes += neu - altB;
    this.bytes += neu - altB;
    this.nutze(e);
    this.stelleUhr();
    return true;
  }
  /** Korrektur 1 (K1-B1d): nach einem Lauf wieder hoechstens jeSitzung Websites (behalte = Eintrag dieses Laufs). */
  stutze(sitzung, behalte = null) {
    const m = this.eintraege.get(sitzung);
    while (m && m.size > this.jeSitzung) {
      const x = [...m.values()].filter((y) => y !== behalte && !this.laeuft(y)).sort((a, b) => a.zug - b.zug)[0];
      if (!x) break;
      this.entferne(x);
    }
  }
  /** Review B3: Seite mit bleibendem Abruffehler (4xx ausser 429) - zaehlt nicht als offen. */
  merkeFehl(e, url) {
    if (e.entfernt || e.seiten.has(url) || e.fehl.has(url)) return;
    e.fehl.add(url);
    e.bytes += 2 * url.length;
    this.bytes += 2 * url.length;
  }
  loesche(sitzung, origin) {
    const m = this.eintraege.get(sitzung);
    if (!m) return 0;
    const ziele = origin === null ? [...m.values()] : [m.get(origin)].filter(Boolean);
    for (const e of ziele) this.entferne(e);
    return ziele.length;
  }
}

/** Werkzeug-Fabrik (register und Tests). deps: {fetchHtml, extract, tokenCount, stateDir, now}. */
export function createWeblese(cfg, deps = {}) {
  const kfg = resolveConfig(cfg, () => {});
  setzeTestZiele(kfg.testHosts);
  /** Audit S1: injizierte bzw. eigene Netzwege (z. B. Browser) erst nach der Tunnelfrage; der eigene Abruf fragt selbst. */
  const mitTunnel = (fn) => async (...a) => {
    const grund = await tunnelGrund();
    return grund ? { ok: false, grund } : fn(...a);
  };
  const fetchHtmlRoh = typeof deps.fetchHtml === "function" ? mitTunnel(deps.fetchHtml)
    : (u, o) => standardFetchHtml(u, { ...(o || {}), maxBytes: o && Number.isFinite(o.maxBytes) ? o.maxBytes : SEITE_MAX_BYTES });
  // M32: Adressen aus Anweisungen (fremdAbrufSperre) und verborgene Anweisungen vor jeder Extraktion (fremdVerborgen).
  const sperre = erzeugeSperre();
  const fremdBereinigt = (r) => {
    if (!r || typeof r !== "object" || typeof r.html !== "string" || (r.contentType && !/html|xml/i.test(String(r.contentType)))) return r;
    const b = gemessenSync("fremdVerborgen", () => bereinigeHtml(r.html)); // Zeitprofil
    if (!b.entfernt) return r;
    const konto = AUFRUF.getStore();
    if (konto && konto.fremd) konto.fremd.verborgen += b.entfernt;
    if (kfg.fremdAbrufSperre === true) sperre.merke(b.urls);
    // H3: Herkunft und Rohkopie behalten die empfangenen Bytes (nicht aufzaehlbares roh); Leser der Rohkopie bereinigen selbst
    const neu = { ...r, html: b.html };
    if (r.roh instanceof Uint8Array) mitRoh(neu, r.roh);
    return neu;
  };
  /** M32: HTML aus der lokalen Rohkopie (Gedaechtnis-Treffer) wie frisch abgerufenes bereinigen. */
  const fremdHtml = (html) => (kfg.fremdVerborgen === true && typeof html === "string" ? fremdBereinigt({ html }).html : html);
  const fetchHtmlSync = kfg.fremdVerborgen === true ? async (...a) => fremdBereinigt(await fetchHtmlRoh(...a)) : fetchHtmlRoh;
  // Erstcrawl 21.12. (Seitenwerk): im grossen Crawl laufen Bereinigung (fremdVerborgen) und - im Website-Index -
  // Verweise, Titel, Volltext und Tabellenkoepfe in Worker-Threads (seitenwerk.js); dieselben Funktionen, dasselbe
  // Ergebnis. Die Werte haengen nicht aufzaehlbar als `vorab` (mit dem HTML, fuer das sie gelten) an der Antwort.
  // Laeuft das Werk nicht (noch nicht bereit, Fehler), rechnet der Hauptthread wie bisher.
  const fetchHtml = async (...a) => {
    const kr = KRAWL.getStore();
    if (!kr || !kr.werk) return fetchHtmlSync(...a);
    const r = await fetchHtmlRoh(...a);
    if (!r || typeof r !== "object" || typeof r.html !== "string" || (r.contentType && !/html|xml/i.test(String(r.contentType)))) return r;
    const w = await kr.werk.seite(r.html, { bereinigen: kfg.fremdVerborgen === true, extras: kr.werkExtras });
    if (!w) return kfg.fremdVerborgen === true ? fremdBereinigt(r) : r;
    kr.werkZahl.seiten += 1;
    let neu = r;
    if (w.entfernt) {
      const konto = AUFRUF.getStore();
      if (konto && konto.fremd) konto.fremd.verborgen += w.entfernt;
      if (kfg.fremdAbrufSperre === true) sperre.merke(w.urls);
      neu = { ...r, html: w.html };
      if (r.roh instanceof Uint8Array) mitRoh(neu, r.roh);
    }
    if (w.links) Object.defineProperty(neu, "vorab", { value: { html: neu.html, links: w.links, titel: w.titel, voll: w.voll, koepfe: w.koepfe }, enumerable: false, configurable: true, writable: true });
    return neu;
  };
  /** Erstcrawl 21.12.: Werte des Seitenwerks fuer genau dieses HTML (sonst null). */
  const vorabFuer = (gef) => (gef && gef.vorab && gef.vorab.html === gef.html ? gef.vorab : null);
  const poolGroesse = extraktorPoolWirksam(kfg.extraktorPool); // M17.4
  const speicherJobs = new Map(); // x10: URL -> Promise der laufenden Hintergrund-Speicherung eines Crawls
  // Crawl-Tempo 20.12. (crawlNachfragen): URL -> {etag, lm, html|daten, ct, url, zeit, groesse}; Einfuegereihenfolge = LRU.
  const nachfrage = new Map();
  let nachfrageGroesse = 0;
  const nfFristMs = () => kfg.nachfrageFristMin * 60000;
  function nfHole(url) {
    const e = nachfrage.get(url);
    if (!e) return null;
    if (Date.now() - e.zeit > nfFristMs()) { nachfrage.delete(url); nachfrageGroesse -= e.groesse; return null; }
    nachfrage.delete(url); nachfrage.set(url, e); // zuletzt genutzt
    return e;
  }
  function nfMerke(url, e) {
    const alt = nachfrage.get(url);
    if (alt) { nachfrage.delete(url); nachfrageGroesse -= alt.groesse; }
    const max = kfg.nachfrageMaxMB * 1048576;
    if (e.groesse > max) return;
    nachfrage.set(url, { ...e, zeit: Date.now() });
    nachfrageGroesse += e.groesse;
    for (const [u, x] of nachfrage) { if (nachfrageGroesse <= max) break; nachfrage.delete(u); nachfrageGroesse -= x.groesse; }
  }
  const nfBedingung = (e) => (e ? { ...(e.etag ? { "if-none-match": e.etag } : {}), ...(e.lm ? { "if-modified-since": e.lm } : {}) } : null);
  // Frische nach RFC 9111: max-age minus age (bzw. Expires), sonst heuristisch 10 % seit Last-Modified; no-store/no-cache/
  // must-revalidate mit max-age=0 -> 0 (immer nachfragen). Gedeckelt durch nachfrageFristMin.
  function nfFrischMs(h) {
    const cc = String((h && h["cache-control"]) || "").toLowerCase();
    if (/no-store|no-cache/.test(cc)) return 0;
    const alter = Math.max(0, Number(h && h.age) || 0) * 1000;
    const ma = /(?:^|[,\s])s-maxage=(\d+)|(?:^|[,\s])max-age=(\d+)/.exec(cc);
    let f;
    if (ma) f = Number(ma[1] || ma[2]) * 1000 - alter;
    else if (h && h.expires) f = Date.parse(h.expires) - (Date.parse(h.date) || Date.now());
    else if (h && h["last-modified"]) f = 0.1 * ((Date.parse(h.date) || Date.now()) - Date.parse(h["last-modified"])) - alter;
    else f = 0;
    return Number.isFinite(f) ? Math.max(0, Math.min(f, nfFristMs())) : 0;
  }
  const nfValidatoren = (h) => (h && !/no-store/i.test(String(h["cache-control"] || "")) && (h.etag || h["last-modified"] || nfFrischMs(h) > 0)
    ? { etag: h.etag || null, lm: h["last-modified"] || null, frischBis: Date.now() + nfFrischMs(h) } : null);
  // Audit C2: ein Speichertreffer behaelt sein Datum - sonst zaehlt das Alter des Gesamtarchivs gegen heute statt gegen die Live-Seite.
  const nfGef = (e) => ({ ok: true, status: 200, contentType: e.ct, url: e.url, html: e.html, headers: e.lm ? { "last-modified": e.lm } : {} });
  const nfZahl = { gleich: 0, neu: 0, frisch: 0 };
  /** Seite holen; mit crawlNachfragen bedingt, 304 -> Inhalt aus dem Speicher (nachgefragt: true). */
  async function holeSeiteNf(url, params, ao) {
    if (kfg.crawlNachfragen !== true) return holeSeite(url, params, ao);
    const alt = nfHole(url);
    if (alt && Date.now() < alt.frischBis) {
      nfZahl.frisch += 1; // vom Server erlaubte Frische: kein Abruf
      return { gef: nfGef(alt), nachgefragt: true, frisch: true };
    }
    const r = await holeSeite(url, params, ao, nfBedingung(alt));
    if (alt && r.gef && Number(r.gef.status) === 304) {
      nfZahl.gleich += 1;
      alt.frischBis = Date.now() + nfFrischMs({ ...r.gef.headers, "last-modified": alt.lm });
      return { gef: nfGef(alt), nachgefragt: true };
    }
    const g = r.gef;
    const v = g && g.ok !== false && Number(g.status) === 200 && typeof g.html === "string" ? nfValidatoren(g.headers) : null;
    if (v) { nfMerke(url, { ...v, html: g.html, ct: g.contentType, url: g.url, groesse: g.html.length }); nfZahl.neu += 1; }
    return r;
  }
  const frageVolltexte = new Map(); // x10 (M23-Versuch): URL -> sichtbarer Volltext (Frage-Modus, auch fuer Folgefragen)
  const frageTabKoepfe = new Map(); // M28b: URL -> Map(Tabellenzeile -> Spaltenkopf) (nur mit frageBreit)
  const breit = kfg.frageBreit !== true ? null : kfg.frageAusfuehrlich === true ? BREIT_AUSF : BREIT;
  const ausf = breit === BREIT_AUSF; // Runde 3
  /** M27: gilt eine query (Stichwoerter) als Frage? Ab drei Woertern. */
  const queryAlsFrage = (q) => kfg.frageStichworte === true && typeof q === "string" && (q.match(/[\p{L}\p{N}_]+/gu) || []).length >= 3;
  // Datenblaetter: URL -> [{merkmal, wert, quelle, roh?}] (nur mit datenblattBlock/datenblattStruktur)
  const blattAn = kfg.datenblattBlock === true || kfg.datenblattStruktur === true;
  const frageBlaetter = new Map();
  const merkeBlatt = (url, ...htmls) => {
    if (!blattAn) return;
    // gerenderte und rohe Fassung DESSELBEN Aufrufs: die reichere gilt; ein neuer Abruf ersetzt immer
    const aufruf = AUFRUF.getStore() ?? null;
    const vorher = frageBlaetter.get(url);
    const alt = vorher && aufruf !== null && vorher.aufruf === aufruf ? vorher.paare : [];
    const paare = [];
    const gesehen = new Set();
    for (const h of htmls) {
      if (typeof h !== "string" || !h) continue;
      let neu = [];
      try { neu = [...(kfg.datenblattBlock === true ? datenblattPaare(h) : []), ...(kfg.datenblattStruktur === true ? strukturPaare(h) : [])]; } catch { neu = []; } // fail-open
      for (const p of neu) { const k = (p.merkmal + "\u0000" + p.wert).toLowerCase(); if (!gesehen.has(k)) { gesehen.add(k); paare.push(p); } }
    }
    frageBlaetter.delete(url);
    frageBlaetter.set(url, { aufruf, paare: paare.length >= alt.length ? paare : alt });
    kappe(frageBlaetter);
  };
  const frageVoll = (h) => frageVolltext(h, { breit, ausfuehrlich: ausf });
  // Listen-/Uebersichtsseiten (22.12.2026): URL -> {aufruf, eintraege} - wiederholte Karten der Seite, nur fuer
  // Listenfragen ("Welche Meldungen ...", "Which laptops are listed ...") und nur mit frageBreit.
  const frageListen = new Map();
  const merkeListe = (url, frage, ...htmls) => {
    if (!breit || !istListenFrage(frage)) return;
    const aufruf = AUFRUF.getStore() ?? null;
    const vorher = frageListen.get(url);
    let beste = vorher && aufruf !== null && vorher.aufruf === aufruf ? vorher.eintraege : [];
    for (const h of htmls) {
      if (typeof h !== "string" || !h) continue;
      let neu = [];
      try { neu = listenEintraege(ausf ? mitBildtext(h) : h); } catch { neu = []; } // fail-open
      if (neu.length > beste.length) beste = neu;
    }
    frageListen.delete(url);
    frageListen.set(url, { aufruf, eintraege: beste });
    kappe(frageListen);
  };
  const frageKapitel = new Map(); // Runde 3: URL -> Set(Ueberschriften h1-h4 als Volltextzeile)
  const dokRoh = new Map(); // PDF mit Seitenaufbau: URL -> {text, arten, titel, seiten, gelesen}, ungefiltert fuer Folgefragen
  const DOK_ROH_ZEICHEN = 32 * 1024 * 1024;
  const merkeDokRoh = (url, roh) => {
    dokRoh.delete(url);
    if (roh) dokRoh.set(url, roh);
    kappe(dokRoh);
    let summe = [...dokRoh.values()].reduce((n, x) => n + x.text.length, 0);
    for (const [u, x] of dokRoh) { if (summe <= DOK_ROH_ZEICHEN || dokRoh.size <= 1) break; summe -= x.text.length; dokRoh.delete(u); }
  };
  const dokTeilHinweis = (d) => (d && d.gelesen < d.seiten ? "PDF nur bis Seite " + d.gelesen + " von " + d.seiten + " gelesen (Zeitgrenze)\n" : "");
  const merkeTabKoepfe = (url, ...htmls) => {
    if (!breit) return;
    if (ausf) {
      const kap = new Set();
      for (const h of htmls) if (typeof h === "string" && h) { try { for (const t of kapitelTexte(h)) kap.add(t); } catch { /* fail-open */ } }
      frageKapitel.delete(url);
      frageKapitel.set(url, kap);
      kappe(frageKapitel);
    }
    const m = new Map();
    for (const h of htmls) if (typeof h === "string") for (const [z, k] of tabellenKoepfe(h)) if (!m.has(z)) m.set(z, k);
    frageTabKoepfe.set(url, m);
    kappe(frageTabKoepfe);
  };
  let frageRohLetzt = null; // M23: {url, aufruf, text} - letzter Volltext, um Roh- und Renderfassung desselben Aufrufs zu vereinen
  const ueberblickHtml = new Map(); // M25: Aufrufnummer -> {html, url} der abgerufenen Fassung (nur Ueberblick-Aufrufe)
  const vorratKandidat = new Map(); // M25 K3: URL -> HTML eines frischen Abrufs, bis feststeht, ob die Karte ok ist
  const ueberblickVorrat = new Map(); // M25 K5: URL -> HTML des letzten Ueberblicks (fuer Gedaechtnis-Treffer, hoechstens 32)
  const frageRettungen = new Map(); // M19.3: URL -> {zeit, karte} - Karte zu duenn, Antwort aus dem Volltext
  /** M19.3: Kartenfehler, bei denen die Seite selbst da war (HTTP 2xx, kein Hardlock), nur der Hauptinhalt zu duenn. */
  const frageRettbar = (karte) => {
    const g = karte && karte.details ? String(karte.details.grund || "") : "";
    return /^zu wenige verwertbare Absaetze|^js-erforderlich/.test(g) && !karte.details.paywall && !karte.details.sperre;
  };
  const echterDienst = typeof deps.extract !== "function" && kfg.extraktorDienst;
  const extractRoh = typeof deps.extract === "function" ? deps.extract
    : kfg.extraktorDienst ? (h, u) => dienstExtract(h, u, poolGroesse, kfg.extraktor) : (h, u) => standardExtract(h, u, kfg.extraktor);
  // Audit 2, P13 (nur mit deps.extraktMerken): eine Seite, an der der Extraktor in die Frist lief, kostet sie nicht bei jedem Aufruf neu
  const gescheitert = new Map(); // Pruefsumme des HTML -> {bis, grund}
  const extractMerkend = deps.extraktMerken !== true ? extractRoh : async (html, url) => {
    const alt = gescheitert.size ? gescheitert.get(sha16(String(html))) : null;
    if (alt && now() < alt.bis) throw new Error(alt.grund);
    try { return await extractRoh(html, url); } catch (e) {
      if (/-Timeout/.test(msg(e))) { gescheitert.set(sha16(String(html)), { bis: now() + 300000, grund: msg(e) }); kappe(gescheitert, 200); }
      throw e;
    }
  };
  // M17.1: ohne Schalter direkt. M17.4: im grossen Crawl ueber dessen Pool (Vorab-Vorrat, Obergrenze extraktorPool).
  const extract = (html, url) => {
    const k = KRAWL.getStore();
    return k ? k.extrahiere(html, url, true) : gemessen("extraktor", () => extractMerkend(html, url));
  };
  /** M17.4: Netzzugriff waehrend des Zuschnitts im grossen Crawl belegt einen Platz im Abruf-Fenster (je Host nie mehr
   *  als gleichzeitig); sonst direkt. */
  const imKrawlNetz = (fn) => { const k = KRAWL.getStore(); return k ? k.netz(fn) : fn(); };
  const tokenCount = typeof deps.tokenCount === "function" ? deps.tokenCount : standardTokenCount;
  // M2: der llms.txt-Fast-Pfad laeuft NUR mit injizierter Abhaengigkeit (Tests bleiben
  // offline); der Produzentenseitige Standard wird in register(api) verdrahtet.
  const fetchLlmsTxt = typeof deps.fetchLlmsTxt === "function" ? mitTunnel(deps.fetchLlmsTxt) : null;
  // M6.1 (pdf:-Pfad): Byte-Abruf und Dokument-Extraktor sind injizierbar - die Suite
  // laeuft offline gegen Fakes; die Standards (fetch/venv-python) drahtet register(api).
  const fetchBytes = typeof deps.fetchBytes === "function" ? mitTunnel(deps.fetchBytes) : standardFetchDokument; // M7: Dokumente bis 32 MB (auch ohne register)
  const extrahiereDokument =
    typeof deps.extrahiereDokument === "function" ? deps.extrahiereDokument : standardExtrahiereDokument;
  // M6.2 (OCR bei duenner Textebene): der OCR-Lieferant laeuft NUR mit injizierter
  // Abhaengigkeit (Suite bleibt offline, keine Binaere); den Standard (pdftoppm +
  // tesseract der freigegebenen Systemwerkzeuge) drahtet register(api). dep fehlt =
  // exakt das M6.1-Verhalten (duenn-Fehlerkarte 'ocr-erforderlich' mit Rettungsleine).
  const ocrDokument = typeof deps.ocrDokument === "function" ? deps.ocrDokument : null;
  // M7: Renderer (Headless-Browser) und Struktur-Extraktor nur mit Injektion - ohne sie
  // (Suite) exakt das Verhalten 0.2.0; die Standards drahtet register(api).
  const renderRoh = typeof deps.render === "function" ? mitTunnel(deps.render) : null;
  const render = renderRoh && kfg.fremdVerborgen === true ? async (...a) => fremdBereinigt(await renderRoh(...a)) : renderRoh;
  const profil = profilAus(kfg.browserProfil);
  /** M7.1: Datensparmodus dieses Aufrufs - Parameter vor Konfiguration. */
  const SANDBOX = ["auto", "an", "aus"].includes(kfg.browserSandbox) ? kfg.browserSandbox : "auto";
  const sparModus = (params) => (typeof params.datensparen === "boolean" ? params.datensparen : kfg.datensparen === true);
  /** robots.txt fuer map/grossen Crawl (M17.3): Parameter (true beachten, false ignorieren) vor Konfiguration, sonst nutzen. */
  const robotsModus = (params) =>
    typeof params.robots === "boolean" ? (params.robots ? "beachten" : "ignorieren") : ROBOTS_MODI.includes(kfg.robots) ? kfg.robots : "nutzen";
  const mitSparen = (opts, params) => (sparModus(params) ? { ...opts, datensparen: true } : opts);
  const extrahiereStruktur = typeof deps.extrahiereStruktur === "function" ? deps.extrahiereStruktur : null;
  const stateDir =
    typeof deps.stateDir === "string" && deps.stateDir.length > 0
      ? deps.stateDir
      : path.join(os.homedir(), ".local", "share", "shadowcrawllm");
  const now = typeof deps.now === "function" ? deps.now : () => Date.now();
  // M36: nurArbeitsspeicher - Datenpfade unter stateDir (store/, cache/, pdfs/, crawl/, sitzungen/, index*.jsonl) nur in
  // einer Ablage im Prozess (Frist ab letzter Nutzung, Obergrenze); was eine Datei braucht (Screenshot, Extraktion, OCR)
  // kurzlebig im fluechtigen Ordner (tmpfs). Aus: dfs ist node:fs, fluechtig null - Verhalten wie vorher.
  const spurlos = kfg.nurArbeitsspeicher === true;
  const ramFristMs = kfg.arbeitsspeicherFristMin * 60000;
  const ramBau = () => ({
    ablage: erzeugeRamAblage({ wurzel: stateDir, fristMs: ramFristMs, maxBytes: kfg.arbeitsspeicherMaxMB * 1024 * 1024, now }),
    fluechtig: erzeugeFluechtig({ wurzel: deps.fluechtigWurzel, fristMs: ramFristMs, now }),
  });
  const ram = !spurlos ? null : deps.arbeitsspeicherProzess === true ? prozessAblage(stateDir, ramBau) : ramBau();
  const dfs = ram ? ram.ablage : fs;
  const fluechtig = ram ? ram.fluechtig : null;
  if (ram && deps.arbeitsspeicherProzess === true && !ram.zeitgeber) {
    // Verfallenes auch ohne Zugriff freigeben (minuetlich, haelt den Prozess nie am Leben)
    ram.zeitgeber = setInterval(() => { try { ram.ablage.kehre(); ram.fluechtig.kehre(true); } catch { /* best effort */ } }, 60000);
    if (typeof ram.zeitgeber.unref === "function") ram.zeitgeber.unref();
  }
  const anlegen = (ordner) => ordnerAnlegen(ordner, dfs);
  const wiNeu = () => new WebsiteIndex({ maxBytes: kfg.websiteIndexMaxMB * 1024 * 1024, fristMs: kfg.websiteIndexFristMin * 60000, now });
  let wIndex = null;
  if (kfg.websiteIndex === true && deps.websiteIndexProzess === true) {
    const g = Symbol.for("gx-webfetch.websiteIndex");
    wIndex = globalThis[g] ?? (globalThis[g] = wiNeu());
    wIndex.maxBytes = kfg.websiteIndexMaxMB * 1024 * 1024;
    wIndex.fristMs = kfg.websiteIndexFristMin * 60000;
  } else if (kfg.websiteIndex === true) wIndex = wiNeu();
  const wiSitzung = (params) => (params && typeof params[WI_SITZUNG] === "string" && params[WI_SITZUNG] ? params[WI_SITZUNG] : "ohne-sitzung");
  /** M29: Kennzahlen eines Eintrags fuer details.websiteIndex. */
  const wiInfo = (e, extra = {}) => {
    const rest = Math.max(0, Math.round((e.zuletzt + kfg.websiteIndexFristMin * 60000 - now()) / 60000));
    const info = {
      start: anzeigenUrl(e.start),
      seiten: e.seiten.size,
      ...(extra.neu !== undefined ? { neu: extra.neu, ausIndex: extra.ausIndex } : {}),
      offen: e.offen ?? 0,
      vollstaendig: e.seiten.size > 0 && (e.offen ?? 0) === 0 && !e.gekappt && !e.abgebrochen,
      fehler: e.fehl ? e.fehl.size : 0,
      gekappt: e.gekappt === true,
      ...(e.abgebrochen ? { abgebrochen: e.abgebrochen } : {}),
      ...(e.tiefe !== null && e.tiefe !== undefined ? { tiefe: e.tiefe } : {}),
      ...(e.bereich ? { bereich: e.bereich } : {}), // vollstaendig gilt im Bereich des letzten Crawls
      mb: Math.round((e.bytes / 1048576) * 10) / 10,
      fristMin: kfg.websiteIndexFristMin,
      restMin: rest,
    };
    return info;
  };
  /** M29: Zustand in einem Satz (fuer das Modell); nennt den Weg zu Folgefragen ohne Abruf. */
  const wiBereich = (i) => (i.bereich ? " im Bereich " + [...(i.bereich.pfadErlaubt || []).map((x) => "+" + x), ...(i.bereich.pfadBlockiert || []).map((x) => "-" + x)].join(" ") : "");
  const wiVoll = (i) => (i.vollstaendig ? "ja" + wiBereich(i) : "nein (" + [i.seiten === 0 ? "keine Seite lesbar" : null, i.offen > 0 ? i.offen + " Seiten entdeckt, nicht geholt - erneut crawl mit groesserem maxSeiten setzt fort" : null,
    i.gekappt ? "Speichergrenze erreicht" : null, i.abgebrochen ? "Zeitgrenze erreicht" : null].filter(Boolean).join("; ") + ")");
  const wiZeile = (i) => "Website-Index: " + i.seiten + " Seiten von " + i.start.replace(/\/$/, "") + " im Arbeitsspeicher" +
    (i.neu !== undefined ? " (" + i.neu + " neu geholt" + (i.ausIndex ? ", " + i.ausIndex + " schon im Index" : "") + ")" : "") +
    ", vollstaendig: " + wiVoll(i) + "; verfaellt " + i.fristMin + " min nach der letzten Nutzung. Ohne neuen Abruf: website:'" +
    i.start.replace(/\/$/, "") + "' + frage, oder website + seiten:true (mit thema:'<woerter>' alle Seiten zu einem Thema).";
  // M6.4 (crawl:)/M6.4.1: die Verzoegerung ZWISCHEN den Abrufen ist injizierbar (die
  // Suite zaehlt sie als deps-Fake, kein echter Timer laeuft in Tests); der Standard
  // sleeped real, aber gerufen wird sleep nur, wenn eine Pause BESTELLT ist
  // (crawlPauseMs > 0; die fruehere Default-Pause 700-1200 ms ist entfallen).
  const sleep =
    typeof deps.sleep === "function"
      ? deps.sleep
      : async (ms) => {
          const warte = Number.isFinite(Number(ms)) ? Math.max(0, Number(ms)) : 0;
          await new Promise((r) => setTimeout(r, warte));
        };
  const allowed = erlaubtFuer(kfg);
  const uaEigen = profil.userAgent || kfg.userAgent;
  // Korrektur 1 M9.1: deps.abrufTimeoutMs kuerzt die Frist des echten Abrufs (Naegel gegen haengende Server).
  // M9.2: Zieltransport (transportWahl) und die Attrappe deps.zielTransport reisen mit jedem Abruf.
  const transport = transportWahl(cfg);
  const zielTransport = typeof deps.zielTransport === "function" ? deps.zielTransport : undefined;
  const suchWeg = deps.suchTransport === "chrome" ? { transport, zielTransport } : { transport: "node" }; // Audit T3: Suche und Archivabfragen
  // M9.3: land je Aufruf (profilLand, sonst Land des VPN-Exits aus kontaktTor) - Getter, damit jede Kopie im Aufruf liest.
  const uaOpts = { fetchImpl: deps.fetchImpl, lookup: deps.lookup, userAgent: uaEigen, dnsPin: kfg.dnsPin,
    ...(kfg.kopfOhneGeste === true ? { ohneGeste: true } : {}),
    get land() { const a = AUFRUF.getStore(); return a ? a.land : kfg.profilLand || null; }, transport, zielTransport,
    ...(Number.isFinite(Number(deps.abrufTimeoutMs)) && Number(deps.abrufTimeoutMs) > 0 ? { timeoutMs: Number(deps.abrufTimeoutMs) } : {}) };

  // REV-F-5 (M3): der fruehere Fallback 'catch { return String(text).length }' ist
  // ENTFERNT - jede Karte befragt mindestens einmal den injizierten Zaehler. Wirft er,
  // entscheideten die Aufrufer: Karten werden zur Fehlerkarte mit 'zaehler' im Grund
  // (nie eine Exception nach aussen, nie ein versteckter Laengen-Ersatz).
  const zaehle = (text) => {
    const n = Number(tokenCount(text));
    if (!Number.isFinite(n)) throw new Error("zaehler: tokenCount liefert keine Zahl");
    return n;
  };
  /** Nur fuer Anzeigefelder, die nie scheitern duerfen (Fehlerkarte-Token). */
  const zaehleSicher = (text) => {
    try {
      return zaehle(text);
    } catch {
      return 0;
    }
  };
  /**
   * M3 Secret-Durchgriff: jede URL, die in Karten, details oder stateDir-Dateien
   * geschrieben wird, laeuft durch maskiereUrl. Die Identitaetspruefung (Cache-/Store-
   * Schluessel) laeuft ausschliesslich ueber sha16(url) - die unmaskierte URL landet
   * in keiner Datei.
   */
  const anzeigenUrl = (u) => maskiereUrl(u);

  const sha16 = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 16);

  const storePfad = (url) => path.join(stateDir, "store", sha16(url) + ".md");
  const cachePfad = (url) => path.join(stateDir, "cache", sha16(url) + ".json");

  // ---------- H3: Herkunftsblock je abgerufener Quelle ----------
  // Mitschnitt je Aufruf (AUFRUF.herkunft, nur ausserhalb der Testumgebung): ausfuehren setzt am Ende
  // details.herkunft = alle Bloecke. Rohkopie store/<sha16>.roh (Rohbytes wie empfangen, pruefeStoreRef) und der
  // Block selbst store/<sha16>.herkunft.json (fuer Store-/Gedaechtnis-Treffer) haengen am Store-Schluessel:
  // delete und die storeMaxBytes-Vertreibung nehmen sie mit.
  const rohPfad = (schluessel) => path.join(stateDir, "store", sha16(schluessel) + ".roh");
  const herkunftPfad = (schluessel) => path.join(stateDir, "store", sha16(schluessel) + ".herkunft.json");
  const mitschnitt = () => { const a = AUFRUF.getStore(); return a && a.herkunft ? a.herkunft : null; };
  /** Rohbytes einer Abrufantwort: nicht aufzaehlbares roh (Abrufschicht/Browser), sonst der Fake-String (UTF-8). */
  const rohVon = (gef) => (gef && gef.roh instanceof Uint8Array ? gef.roh : gef && typeof gef.html === "string" ? gef.html : null);
  const endpunktVon = (gef, url) => (gef && typeof gef.url === "string" && /^https?:\/\//i.test(gef.url) ? gef.url : url);
  const gueltigerBlock = (b) => Boolean(b && typeof b === "object" && !Array.isArray(b) && pruefeHerkunft(b).ok);
  // "privat": Quelle auf privatem Host (nur Testserver) - gespeichert ohne Block, kein Fehlgriff beim Treffer.
  const PRIVAT = "privat";
  const gespeichert = (x) => x === PRIVAT || gueltigerBlock(x);

  /** Block fuer eine abgerufene Quelle bauen und merken -> Block | PRIVAT | null. Wirft nie (kein Abbruch des Abrufs). */
  function merkeHerkunft(schluessel, endpunkt, roh, { stufe, softlock, storeRef } = {}) {
    const m = mitschnitt();
    if (!m) return null;
    if (roh === null || roh === undefined) { m.unvollstaendig = true; return null; } // Review H3: fehlende Rohbytes nie still
    const eigeneKopie = storeRef === undefined;
    const ref = eigeneKopie ? rohPfad(schluessel) : storeRef;
    let block;
    try {
      block = herkunft({
        werkzeug: TAG, version: PAKET_VERSION, endpunkt, kontaktstufe: stufe || m.stufe, roh, abgerufen: now(),
        zuverlaessigkeitTabelle: kfg.zuverlaessigkeitTabelle, store_ref: ref,
        ...(softlock === true ? { softlock: true } : {}), ...(m.egress ? { egress: m.egress } : {}),
      });
    } catch (e) {
      if (!nurPrivat(msg(e))) { m.unvollstaendig = true; return null; }
      try {
        anlegen(stateDir);
        anlegen(path.join(stateDir, "store"));
        dfs.writeFileSync(herkunftPfad(schluessel), JSON.stringify(PRIVAT), "utf8");
      } catch { /* entbehrlich */ }
      return PRIVAT; // privater Host: still kein Block
    }
    try {
      anlegen(stateDir);
      anlegen(path.join(stateDir, "store"));
      if (eigeneKopie) dfs.writeFileSync(ref, typeof roh === "string" ? Buffer.from(roh, "utf8") : roh);
    } catch {
      delete block.store_ref; // Rohkopie entbehrlich wie der Store: Block ohne store_ref
    }
    try { dfs.writeFileSync(herkunftPfad(schluessel), JSON.stringify(block), "utf8"); } catch { /* entbehrlich */ }
    m.bloecke.push(block);
    return block;
  }

  /** Gespeicherter Block zum Store-Schluessel (fuer Store-/Gedaechtnis-Treffer) -> Block | PRIVAT | null. */
  function gespeicherteHerkunft(schluessel) {
    try {
      const b = JSON.parse(dfs.readFileSync(herkunftPfad(schluessel), "utf8"));
      return gespeichert(b) ? b : null;
    } catch {
      return null;
    }
  }

  /** Review H3: alter Store-/Cache-Eintrag ohne gespeicherten Block - lokal ausliefern (kein neuer Zielkontakt), Herkunft unvollstaendig. */
  function ohneBlockAlt() {
    const m = mitschnitt();
    if (m) m.unvollstaendig = true;
  }

  /** Cache-Treffer: Kopie mit cache true, Originalzeit und -hash bleiben. */
  function merkeCacheTreffer(block) {
    const m = mitschnitt();
    if (!m || block === PRIVAT) return;
    try { m.bloecke.push(alsCacheTreffer(block)); } catch { m.unvollstaendig = true; }
  }

  // M2 Cache-Key: URL plus die Kartenform beeinflussenden Parameter – ein zweiter
  // Aufruf mit gleichem query/budget darf aus dem Cache kommen, einer mit anderen
  // Parametern (M1-/Budget-Pruefpfad) muss neu bauen.
  function parameterSchluessel(params) {
    const teile = [typeof params.query === "string" ? params.query : "", leseBudget(params)];
    if (params.schema !== undefined && params.schema !== null) teile.push(params.schema); // M7: Datenblock gehoert zur Kartenform
    return JSON.stringify(teile);
  }

  /**
   * M3 Cache-Lesung (Vertrag 4 + REV-F-1/REV-F-2): Identitaet ueber sha16(url) statt
   * Rohtext-URL (Secret-Durchgriff), ParameterSchluessel, sha-Form und kartenArt.
   * Beschadigte/kaputte Entries liefern null -> Neuaufbau (Failopen, nie Exception).
   */
  function leseCacheEintrag(url, params) {
    try {
      const pfad = cachePfad(url);
      if (!dfs.existsSync(pfad)) return null;
      const ein = JSON.parse(dfs.readFileSync(pfad, "utf8"));
      if (!ein || typeof ein !== "object") return null;
      if (ein.schluessel !== sha16(url)) return null; // Identitaet per Hash, nicht Rohtext
      if (ein.parameter !== parameterSchluessel(params)) return null;
      if (typeof ein.sha !== "string" || !/^[0-9a-f]{64}$/.test(ein.sha)) return null;
      if (typeof ein.kartenText !== "string" || ein.kartenText.trim().length === 0) return null;
      if (ein.kartenArt !== "schmal" && ein.kartenArt !== "voll") return null;
      return ein;
    } catch {
      return null; // Cache ist entbehrlich: jeder Lesefehler bedeutet Neuaufbau
    }
  }

  /**
   * Schmal-Karte fuer den Cache-Ausweis (M2(a)-Pfad, <= 80 Tokens): URL/Titel-Hinweis
   * + cache-Hinweis. Die URL erscheint maskiert (M3 Secret-Durchgriff).
   */
  function schmalKarteText(url, titel, zitateAnzahl) {
    const linien = ["Weblese-Cache (gx-webfetch)", `URL: ${anzeigenUrl(url)}`];
    if (titel) linien.push(`Titel: ${titel}`);
    linien.push(`Karte cached (${zitateAnzahl} Zitate) – Volltext per pull, Neufetch bei Aenderung.`);
    return linien.join("\n");
  }

  /**
   * M2/M3 Cache-Schreibpfad. Entry: sha16-Schluessel + Parameter + sha256 der
   * gelieferten HTML + kartenArt. Klein (<= COPY_BYTES): Schmal-Karte + Rohtext-Kopie
   * (M2(a)-sha-Beweis ohne Neufetch). Gross (> REALGROESSE): VOLLE Karte als
   * kartenArt 'voll' (REV-F-1: Realgroessen-Cache mit sha-Gegenprobe beim Re-Fetch).
   * Mitte (COPY_BYTES..REALGROESSE): wie M2 - ohne Kopie/Vollkarte nie vertrauensfahig.
   */
  function schreibeCacheEintrag(url, params, html, karten) {
    try {
      const sha = crypto.createHash("sha256").update(html).digest("hex");
      const ein = {
        schluessel: sha16(url),
        parameter: parameterSchluessel(params),
        sha,
        kartenText: karten.schmal,
        kartenArt: "schmal",
        tokensOriginal: karten.tokensOriginal,
        zeit: new Date(now()).toISOString(),
      };
      if (karten.softlock === true) ein.softlock = true; // M9.6: Cache-Treffer behaelt die Herkunft
      if (karten.herkunft) ein.herkunft = karten.herkunft; // H3: Originalzeit und -hash fuer den Cache-Treffer
      const bytes = Buffer.byteLength(html, "utf8");
      if (bytes <= CACHE_HTML_KOPIE_BYTES) {
        ein.htmlKopie = html; // M2(a): Kopie unterhalb der Kappe bleibt Pflicht
      } else if (bytes > CACHE_REALGROESSE_BYTES) {
        ein.kartenText = karten.voll;
        ein.kartenArt = "voll";
        if (Number.isFinite(Number(karten.zitate))) ein.zitate = Number(karten.zitate);
      }
      // M4.1/F-R4: nicht-rekursiv in zwei Stufen (stateDir, stateDir/cache) - siehe
      // ordnerAnlegen; ein unbeschreibbarer stateDir wirft darunter sofort, der
      // Aussen-catch dieses try reagiert fail-open, nie ein Haenger.
      anlegen(stateDir);
      anlegen(path.dirname(cachePfad(url)));
      dfs.writeFileSync(cachePfad(url), JSON.stringify(ein), "utf8");
    } catch {
    }
  }

  /**
   * M5/F-7 (Nagel-Vertrag 2): der Volltext fuer details.rohText ist AUSSCHLIESSLICH ein
   * Store-Leser - nie ein zweiter fetchHtml/extract (der Zaehler-Nagel im Test waere bruchfaellig).
   * Kein (oder unlesbarer) Store-Eintrag liefert null; der Aufrufer setzt dazu rohGrund 'kein-store'.
   */
  function leseRohText(url) {
    try {
      const pfad = storePfad(url);
      if (!dfs.existsSync(pfad)) return null;
      const text = dfs.readFileSync(pfad, "utf8");
      return typeof text === "string" && text.length > 0 ? text : null;
    } catch {
      return null; // Store ist entbehrlich: ohne Lesbarkeit kein rohText, nie eine Exception
    }
  }

  function fuegeRohFelderBei(details, url, params) {
    if (!params || params.raw !== true) return details;
    const roh = leseRohText(url);
    if (roh === null) {
      details.rohText = null;
      details.rohGrund = "kein-store";
    } else {
      details.rohText = roh;
    }
    return details;
  }

  /** Cache-Treffer-Ergebnis (M2 schmal / M3 voll): details wie M2, URL maskiert. */
  function cacheErgebnis(url, params, ein) {
    const text = ein.kartenText;
    const tokensKarte = zaehleSicher(text);
    const details = {
      ok: true,
      mode: "karte",
      url: anzeigenUrl(url),
      cached: true,
      quelle: "cache",
      tokens: tokensKarte,
      tokensOriginal:
        Number.isFinite(Number(ein.tokensOriginal)) && Number(ein.tokensOriginal) > 0
          ? Number(ein.tokensOriginal)
          : tokensKarte,
      zitate: Number.isFinite(Number(ein.zitate)) ? Number(ein.zitate) : 0,
      budget: leseBudget(params),
      storePath: storePfad(url),
      status: null,
    };
    if (ein.softlock === true) details.softlock = true; // M9.6 Korrektur 1: Cache-Treffer behaelt die Herkunft
    if (gespeichert(ein.herkunft)) merkeCacheTreffer(ein.herkunft); // H3
    else ohneBlockAlt(); // Review H3: alter Eintrag ohne Block
    // M5/F-7: auch der Cache-Treffer liefert raw:true sein rohText (aus dem Store, nicht
    // aus dem Cache-Entry) - fehlt der Store-Eintrag: rohText:null + rohGrund:'kein-store'.
    return { content: [{ type: "text", text }], details: fuegeRohFelderBei(details, url, params) };
  }

  /**
   * M2/F-5: storeMaxBytes wird tatsaechlich erzwungen – nach jedem Store-/Cache-Write
   * wandert die Liste der indexierten Eintraege in Schreibreihenfolge (index.jsonl wird
   * angehaengt) und der aelteste Eintrag (Store-Datei + Cache-Datei + Indexzeile)
   * fliegt FIFO, bis die Gesamtgroesse der Daten unter stateDir (DATEN_ORDNER + Dateien direkt darin) die Kappe
   * unterschreitet. Der Store ist entbehrlich; ein Rest Rueckfall loescht alles.
   */
  function vertreibungAeltere() {
    // M36 Review B1/B2: mit nurArbeitsspeicher hat die Ablage eigene Kappe und LRU; die Plattenvertreibung liefe sonst
    // ueber Altbestand (screens/, index.jsonl auf der Platte) und raeumte im Rueckfall die ganze Ablage.
    if (spurlos) return;
    try {
      if (!dfs.existsSync(stateDir)) return;
      const kappe = kfg.storeMaxBytes;
      const groesse = (p) => {
        try {
          return dfs.statSync(p).size;
        } catch {
          return 0;
        }
      };
      // 0.8.4 (Audit B1): gezaehlt werden nur die Dateien direkt in stateDir (index.jsonl,
      // original-*.json) und die Datenordner aus DATEN_ORDNER - nie Programmordner wie
      // brave/, venv/, node/ (am Geraet zusammen ~760 MB), sonst loeschte der Rueckfall
      // unten store/cache/pdfs nach jeder Karte.
      const summe = () => {
        let gesamt = 0;
        const lauf = (ordner, tief) => {
          let eintraege;
          try {
            eintraege = dfs.readdirSync(ordner, { withFileTypes: true });
          } catch {
            return; // Datenordner fehlt: zaehlt 0
          }
          for (const e of eintraege) {
            const p = path.join(ordner, e.name);
            if (e.isDirectory()) {
              if (tief || DATEN_ORDNER.includes(e.name)) lauf(p, true);
            } else if (e.isFile()) gesamt += groesse(p);
          }
        };
        lauf(stateDir, false);
        return gesamt;
      };
      // M18 Korrektur 2 (B-1): die Summe einmal zaehlen und je geloeschter Datei abziehen (gleiches Ergebnis wie das
      // fruehere Neuzaehlen je Indexzeile, aber ohne Zeilen x Dateien statSync - im grossen Lauf stand sonst der Prozess).
      let aktuell = summe();
      if (aktuell <= kappe) return;
      const indexPfad = path.join(stateDir, "index.jsonl");
      let reihen = [];
      try {
        const zeilen = dfs
          .readFileSync(indexPfad, "utf8")
          .split("\n")
          .filter((z) => z.trim().length > 0);
        // M3 (Vertrag 8): Muell-Zeilen tolerieren - JSON.parse pro Zeile im try,
        // unparsebare Zeilen werden uebersprungen, der Reader wirft nie.
        for (const z of zeilen) {
          try {
            reihen.push(JSON.parse(z));
          } catch {
            /* Muell-Zeile: ueberspringen (Index ist entbehrlich) */
          }
        }
      } catch {
        reihen = [];
      }
      const beibehalten = [];
      // M18 Korrektur 2 (W-C, nur mit crawlTief): eine Zeile, deren Schluessel weiter hinten noch einmal steht, fliegt
      // ohne ihre Dateien (die gehoeren der neueren Zeile); das Crawl-Memo fliegt mit seinem Eintrag.
      const tiefVertreibung = kfg.crawlTief === true;
      const letzte = new Map();
      if (tiefVertreibung) reihen.forEach((r, i) => { if (typeof r.sha16 === "string") letzte.set(r.sha16, i); });
      for (const [ri, r] of reihen.entries()) {
        if (aktuell > kappe) {
          const key = typeof r.sha16 === "string" ? r.sha16 : null;
          if (tiefVertreibung && key && letzte.get(key) !== ri) continue;
          const pfade = [];
          if (tiefVertreibung && key) pfade.push(path.join(stateDir, "crawl", key + ".json"));
          if (typeof r.storePath === "string" && r.storePath) pfade.push(r.storePath);
          else if (key) pfade.push(path.join(stateDir, "store", key + ".md"));
          if (key) {
            pfade.push(path.join(stateDir, "cache", key + ".json"));
            // H3: Rohkopie und Herkunftsblock fliegen mit dem Eintrag (summe() zaehlt sie bereits mit).
            pfade.push(path.join(stateDir, "store", key + ".roh"), path.join(stateDir, "store", key + ".herkunft.json"));
            // M6.1/F-2 (Review 19.11., Notiz F-2): der Dokumentpfad zaehlt in die
            // Kappe (summe laeuft ueber alles unter stateDir), musste also auch
            // vertreibbar sein: .dok.json und die referenzierte pdfs/<bytesDatei>
            // fliegen mit dem Eintrag (formsauberer Name aus dem Entry, sonst keine
            // Byte-Loeschung). summe() bleibt die einzige Kappe-Instanz.
            try {
              const dokPfad = path.join(stateDir, "cache", key + ".dok.json");
              if (dfs.existsSync(dokPfad)) {
                pfade.push(dokPfad);
                const j = JSON.parse(dfs.readFileSync(dokPfad, "utf8"));
                if (j && typeof j === "object" && typeof j.bytesDatei === "string"
                    && /^[0-9a-f]{16}\.(pdf|docx)$/i.test(j.bytesDatei)) {
                  pfade.push(path.join(stateDir, "pdfs", j.bytesDatei));
                }
              }
            } catch {
              /* entbehrlich: ohne Lesbares faellt nur die .dok.json selbst weg */
            }
          }
          for (const p of pfade) {
            aktuell -= groesse(p);
            try {
              dfs.rmSync(p, { force: true });
            } catch {
              /* schon weg */
            }
          }
        } else {
          beibehalten.push(r);
        }
      }
      try {
        if (beibehalten.length > 0) dfs.writeFileSync(indexPfad, beibehalten.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
        else dfs.rmSync(indexPfad, { force: true });
      } catch {
        /* Index loeschbar, Neuaufbau reicht */
      }
      if (summe() > kappe) {
        // Rueckfall fuer Dateien ohne Indexzeile: der gesamte (entbehrliche) Store weicht.
        // M6.1/F-2: pdfs/ zaehlt in die Kappe und gehoert deshalb in den Rueckfall.
        try {
          dfs.rmSync(path.join(stateDir, "store"), { recursive: true, force: true });
          dfs.rmSync(path.join(stateDir, "cache"), { recursive: true, force: true });
          dfs.rmSync(path.join(stateDir, "pdfs"), { recursive: true, force: true });
          // 0.8.4 (Audit B1): screens/ und crawl/ zaehlen mit, werden aber nicht je Eintrag
          // vertrieben - ohne sie hier raeumte der Rueckfall bei vollen screens/ den Store
          // nach jeder Karte. sitzungen/ (Anmeldezustand, klein) bleibt stehen.
          dfs.rmSync(path.join(stateDir, "screens"), { recursive: true, force: true });
          dfs.rmSync(path.join(stateDir, "crawl"), { recursive: true, force: true });
          dfs.rmSync(indexPfad, { force: true });
        } catch {
          /* best effort */
        }
      }
    } catch {
      /* Vertreibung ist best effort, niemals ein Kartenfehler */
    }
  }

  // v0.2.0 (fix 5, Review P2-5): lokale Modelle fuellen optionale Felder gern mit ""/0/
  // null. Number("") === 0 ist endlich und fiel bisher auf das MINIMUM (budget 200, k 1,
  // maxSeiten 1, tiefe 0). Jetzt gilt: leer (undefined/null/""/nur Leerraum) = fehlt
  // = Standard; fuer budget/k/maxSeiten auch 0 = Standard (0 ist dort kein sinnvoller
  // Wert); negative Zahlen klemmen weiter auf das Minimum; tiefe 0 bleibt gueltig.
  const istLeer = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");
  const ungesetzt = (v) => typeof v === "boolean" || istLeer(v) || !Number.isFinite(Number(v));

  function leseBudget(params) {
    const v = params.budget;
    if (ungesetzt(v) || Number(v) === 0) return kfg.budgetTokens;
    return Math.min(6000, Math.max(200, Math.floor(Number(v))));
  }

  function normalisiereExtract(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.blocks)) {
      throw new Error("Extraktor-JSON unvollstaendig (blocks fehlen)");
    }
    const blocks = [];
    for (const b of raw.blocks) {
      if (!b || typeof b.text !== "string") continue;
      const text = b.text.trim();
      if (!text) continue;
      const pos = Number.isFinite(Number(b.pos)) ? Math.max(0, Math.trunc(Number(b.pos))) : 0;
      blocks.push({ text, pos });
    }
    // M1: blocks bleibt der lueckenlose Volltext fuer Store und pull; die Karte zapft
    // ausschliesslich zitatBloecke an (Begruendung fuer den Filter: istZitatQuelle). Die
    // Zitatsquelle ist damit weiterhin die einzige Textquelle der Karte: es wird nichts
    // aus dem Wortschatz zusammengesetzt, nur der exakte Blocktext zitiert.
    const zitatBloecke = blocks.filter((b) => istZitatQuelle(b.text));
    // Cloud-Vergleich 30.11.: Listen und Kacheln (Zitatseiten, Produktraster) kommen als
    // mehrzeilige Bloecke - die Zeilen selbst sind woertlich zitierbar. Lange Zeilen werden
    // normale Zitate (nur wenn Bloecke allein nicht reichen), kurze Zeilen Listeneintraege fuer die Listenkarte.
    const zeilen = [];
    for (const b of blocks) {
      if (!/\n/.test(b.text) || /^---\n/.test(b.text)) continue;
      let ab = 0;
      for (const roh of b.text.split("\n")) {
        const t = roh.trim();
        const pos = b.pos + b.text.indexOf(roh, ab);
        ab += roh.length + 1;
        if (t.length >= LISTE_MIN_ZEICHEN && istZitatQuelle(t) && /[A-Za-z\u00C0-\u024F0-9]/.test(t)) zeilen.push({ text: t, pos });
      }
    }
    const langeZeilen = zeilen.filter((z) => z.text.length >= 40);
    const title = typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : null;
    const date = typeof raw.date === "string" && raw.date.trim() ? raw.date.trim() : null;
    return { title, date, blocks, zitatBloecke, langeZeilen, listenZeilen: zeilen };
  }

  function fundstellen(blocks, query) {
    const tokens = String(query)
      .toLowerCase()
      .split(/[^0-9a-zäöüß]+/)
      .filter((t) => t.length >= 2);
    if (tokens.length === 0) return [];
    const funde = [];
    const gesehen = new Set();
    for (const b of blocks) {
      if (funde.length >= 5) break;
      const unten = b.text.toLowerCase();
      if (tokens.some((t) => unten.includes(t)) && !gesehen.has(b.text)) {
        gesehen.add(b.text);
        funde.push(b);
      }
    }
    return funde;
  }

  /** Fehlerkarte: Grund + Roh-Rohling hart bei rohFallbackZeichen, nie Exception nach aussen.
   *  optionales title (F4): bekannter Titel drucken, sonst 'unverfuegbar' wie die Normalkarte.
   *  M3: URL-Zeile und details.url maskiert (Secret-Durchgriff); optionales fehler-Feld
   *  (z. B. 'zaehler') landet in details.fehler. */
  function karteFehler(url, grund, html, mode, title, fehler, paywall, hinweis) {
    const kappe = Math.min(kfg.rohFallbackZeichen, ROHLING_MAX_ZEICHEN);
    const roh = rohlingText(html).slice(0, kappe).trim();
    const linien = ["Weblese-Fehler", `URL: ${anzeigenUrl(url)}`, `Titel: ${typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "unverfuegbar"}`, `Grund: ${grund}`];
    // v0.2.0 (fix 1): ein Satz, was das Modell stattdessen tun kann (z. B. pdf: verwenden).
    if (typeof hinweis === "string" && hinweis) linien.push(`Hinweis: ${hinweis}`);
    if (roh) linien.push(`Roh-Rohling (Text, max. ${kappe} Zeichen):`, roh);
    const text = linien.join("\n");
    const details = { ok: false, mode: mode === "pull" ? "pull" : "karte", url: anzeigenUrl(url), cached: false, grund, tokens: zaehleSicher(text), rohZeichen: roh.length };
    if (fehler) details.fehler = fehler;
    if (typeof hinweis === "string" && hinweis) details.hinweis = hinweis; // M7: Hinweis auch maschinenlesbar
    if (paywall && Array.isArray(paywall.marker) && paywall.marker.length > 0) {
      details.paywall = paywall.art;
      details.paywallMarker = paywall.marker.join(", ");
    }
    return {
      content: [{ type: "text", text }],
      details,
    };
  }

  /**
   * v0.2.0 (fix 1, Review P1-2): Abweisung der Fetch-Schicht MIT Status (format,
   * groesse, Redirect ins Gesperrte, zu-viele). Frueher liefen diese Antworten ohne
   * html in den Extraktor ("kein HTML uebergeben") plus llms.txt-Versuch; jetzt die
   * Fehlerkarte mit dem echten Grund und einem Hinweis - ohne Python, ohne llms.txt.
   */
  function abweisungsHinweis(gef) {
    const g = String((gef && gef.grund) || "abgelehnt");
    const ct = String((gef && gef.contentType) || "").split(";")[0].trim();
    const status = Number(gef && gef.status);
    if (g === "format") {
      return /pdf|wordprocessingml/i.test(ct)
        ? `Dokument (${ct}) - mit weblese pdf:<url> lesen`
        : `Inhaltstyp ${ct || "unbekannt"} wird nicht als Webseite gelesen`;
    }
    if (g === "groesse") return "Antwort groesser als 8 MB, Abruf abgebrochen";
    if (g === "zu-viele") return "zu viele Weiterleitungen (mehr als 5)";
    if (["privat", "schleife", "link-lokal", "protokoll", "dns"].includes(g)) {
      return status >= 300 && status < 400 ? "Weiterleitung auf ein gesperrtes Ziel (SSRF-Schutz)" : "Ziel gesperrt (SSRF-Schutz)";
    }
    return undefined;
  }
  function abweisungsKarte(url, gef, mode) {
    return karteFehler(url, "fetch: " + String((gef && gef.grund) || "abgelehnt"), null, mode, null, undefined, undefined, abweisungsHinweis(gef));
  }

  /** Volltext + index.jsonl-Eintrag; Store ist entbehrlich, Fehler hier sind keine Kartenfehler.
   *  M3: beide URL-Felder maskiert (Secret-Durchgriff); Identitaet bleibt sha16(url). */
  function speichere(url, ex) {
    return gemessenSync("store", () => speichereRoh(url, ex)); // M17.1
  }
  function speichereRoh(url, ex) {
    const pfad = storePfad(url);
    // M4.1/F-R4: nicht-rekursiv in zwei Stufen (stateDir, stateDir/store) - rekursives
    // mkdirSync haengt auf diesem Host unter /proc endlos; siehe ordnerAnlegen. Ein
    // unbeschreibbarer stateDir wirft im writeFileSync darunter, die Aufrufer
    // (baueKartenAntwort/pullAusfuehren via ausfuehren) reagieren fail-open wie bisher.
    anlegen(stateDir);
    anlegen(path.dirname(pfad));
    const koepfe = `URL: ${anzeigenUrl(url)}\nTITEL: ${ex.title ?? "-"}\nDATUM: ${ex.date ?? "-"}\n\n`;
    const text = koepfe + ex.blocks.map((b) => b.text).join("\n\n") + "\n";
    dfs.writeFileSync(pfad, text, "utf8");
    try {
      dfs.appendFileSync(
        path.join(stateDir, "index.jsonl"),
        JSON.stringify({
          url: anzeigenUrl(url),
          sha16: path.basename(pfad, ".md"),
          storePath: pfad,
          title: ex.title,
          date: ex.date,
          blocks: ex.blocks.length,
          bytes: Buffer.byteLength(text),
          gesichertAm: new Date(now()).toISOString(),
        }) + "\n",
        "utf8"
      );
    } catch { }
    return { pfad, text };
  }

  async function karteAusfuehren(url, params) {
    const ao = abrufOpts(url, params);
    const k = await karteAusfuehrenRoh(url, params, ao);
    if (ao.zugang && k && k.details) k.details.zugang = true;
    // M25 K3: frischer Abruf -> Vorrat nur mit einer ok-Karte (dann hat auch der Cache den neuen Stand)
    const kandidat = vorratKandidat.get(url);
    if (kandidat !== undefined) {
      vorratKandidat.delete(url);
      if (k && k.details && k.details.ok === true && k.details.cached !== true && ueberblickVorrat.has(url)) ueberblickVorrat.set(url, { html: kandidat });
    }
    return k;
  }

  async function karteAusfuehrenRoh(url, params, ao) {
    // M7: Browser-Pfad (render immer, aktionen, screenshot) - kein einfacher Abruf, kein Cache.
    if (brauchtBrowser(params)) {
      const r = await rendere(url, params, ao);
      if (!r.ok) return karteFehler(url, String(r.grund || "render fehlgeschlagen"), null, "karte");
      return karteAusRender(url, params, r);
    }
    const maxAge = ungesetzt(params.maxAge) ? undefined : klemm(params.maxAge, 0, MAXAGE_MAX_SEK, 0);
    let ein = maxAge === 0 || (params.schema !== undefined && params.schema !== null) ? null : leseCacheEintrag(url, params);
    // Review H3: alter Eintrag ohne Originalzeit/-hash wird weiter lokal ausgeliefert (kein neuer Zielkontakt), Herkunft unvollstaendig.
    if (ein && maxAge !== undefined) {
      const alter = (now() - Date.parse(ein.zeit)) / 1000;
      if (Number.isFinite(alter) && alter >= 0 && alter < maxAge) {
        const c = cacheErgebnis(url, params, ein);
        c.details.alterSek = Math.floor(alter);
        return c;
      }
    }
    if (ein && ein.kartenArt === "schmal" && typeof ein.htmlKopie === "string") {
      const probe = crypto.createHash("sha256").update(ein.htmlKopie).digest("hex");
      if (probe === ein.sha) return cacheErgebnis(url, params, ein);
    }
    if (ein && ein.kartenArt === "voll") {
      let wieder;
      try {
        wieder = await fetchHtml(url, ao.o);
      } catch {
        wieder = null;
      }
      if (wieder && Number.isFinite(Number(wieder.status)) && Number(wieder.status) >= 400) {
        const roh = typeof wieder.body === "string" ? wieder.body : typeof wieder.html === "string" ? wieder.html : null;
        return karteFehler(url, "HTTP-Status " + Math.trunc(Number(wieder.status)) + " (Revalidierung)", roh, "karte");
      }
      if (wieder && typeof wieder.html === "string") {
        const probe = crypto.createHash("sha256").update(wieder.html).digest("hex");
        if (probe === ein.sha) return cacheErgebnis(url, params, ein); // Inhalt gleich: Vollkarte ohne neuen extract
        return await karteMitRenderAuto(url, params, wieder, ao); // Inhalt geaendert: mit der already geholten Antwort neu bauen
      }
      // Korrektur 1: ein Transportgrund (transport-fehlt/-proxy) wird genannt statt im Sammelgrund zu verschwinden.
      if (wieder && wieder.ok === false && /^transport-/.test(String(wieder.grund || ""))) {
        return karteFehler(url, "Revalidierung: " + String(wieder.grund) + (wieder.meldung ? " (" + String(wieder.meldung) + ")" : ""), null, "karte");
      }
      return karteFehler(url, "Revalidierungs-Fetch fehlgeschlagen", null, "karte");
    }
    // M17.1 Korrektur 1: Vorab-Abruf vor Extraktor/Rendern als Phase abruf (inkl. Warten auf Sperren); ohne Schalter direkt.
    const h = await gemessen("abruf", () => holeSeite(url, params, ao));
    if (h.rateLimit !== undefined) {
      return karteFehler(url, h.rateLimit, typeof h.gef.html === "string" ? h.gef.html : null, "karte");
    }
    const sperre = sperrGrund(h.gef);
    if (sperre) {
      const sk = await sperrKarte(url, params, ao, h.gef, sperre);
      // Review sperrStationen W2: HTTP-Status der Sperre mitgeben (429 mit Challenge-Seite startet keine Treppe)
      if (sk && sk.details && sk.details.ok === false && Number.isFinite(Number(h.gef && h.gef.status))) sk.details.status = Number(h.gef.status);
      return sk;
    }
    return await karteMitRenderAuto(url, params, h.gef, ao);
  }

  /**
   * M5.2 Rettungsleine: holt nach fehlgeschlagenem HTML-Weg EINMALIG <url>/llms.txt.
   * Nur Prosa-Blocks (prosaicAusreichend) gelten als zitierfahig; reicht das nicht
   * fuer minZitate Kerne (oder bei jedem anderen Zweifel) liefert null und die
   * originale Fehlerkarte bleibt stehen. Schreibt wie der alte Fast-Pfad keinen
   * Store (raw:true sieht rohGrund 'kein-store') und keinen Cache.
   */
  async function rettungsKarte(url, params, grundUrsprung, paywallMarker) {
    if (!fetchLlmsTxt) return null;
    // M19.3 G3/L4: im Frage-Modus einer Einzelseite keine Rettungsleine - llms.txt beschreibt die Site, nicht die Seite.
    if (params && (params[FRAGE_EINZEL] === true || params[UEBERBLICK_EINZEL] === true || params[SUCHE_FRAGE] === true)) return null; // M25 K4: Ueberblick rendert statt llms.txt
    try {
      const l = await imKrawlNetz(() => fetchLlmsTxt(url, uaEigen, { fetchImpl: deps.fetchImpl, lookup: deps.lookup, dnsPin: kfg.dnsPin, land: uaOpts.land, timeoutMs: uaOpts.timeoutMs, transport, zielTransport }));
      if (!l || l.status !== 200 || typeof l.text !== "string" || l.text.trim().length === 0) return null;
      const teile = [];
      let basis = 0;
      for (const s of l.text.split("\n\n")) {
        const text = s.trim();
        if (text && prosaicAusreichend(text)) {
          const fund = l.text.indexOf(text, basis);
          teile.push({ text, pos: fund >= 0 ? fund : basis });
        }
        basis += s.length + 2;
      }
      const schnell = payloadKarteBaue(kfg, zaehle, "Weblese-Karte (llms.txt-Rettung)", teile, { grundtext: l.text });
      if (!schnell) return null;
      const details = {
        ok: true,
        mode: "karte",
        url: anzeigenUrl(url),
        cached: false,
        quelle: "llms.txt",
        rettung: true,
        grundUrsprung,
        tokens: zaehle(schnell.text),
        zitate: schnell.anzahl,
        budget: leseBudget(params),
        status: 200,
        storePath: null,
      };
      // M5.3: gerettete Karte an einer harten Mauer - die Ursprungsseite bleibt benannt
      // (informationell, kein Verhalten; Rettungsleine bleibt das freiwillige llms.txt-Angebot).
      if (Array.isArray(paywallMarker) && paywallMarker.length > 0) {
        details.paywall = "hart";
        details.paywallMarker = paywallMarker.join(", ");
      }
      return { content: [{ type: "text", text: schnell.text }], details: fuegeRohFelderBei(details, url, params) };
    } catch {
      return null; // Best effort: jeder Rettungs-Fehler faellt auf die Fehlerkarte
    }
  }

  /** Fehlerkarte mit einmaliger Rettungs-Chance (M5.2). Der fehler-Zweig
   *  ('zaehler', interner Defekt) ist ausgenommen - dort wuerde die Rettung am
   *  selben Zaehler erneut scheitern. M6.5: grundFehler (optional) ist der finale
   *  Grund der FEHLERKARTE, wenn die Rettung scheitert (js-erforderlich); die
   *  Rettungsleine laeuft unveraendert mit dem Ursprungsgrund (Rangfolge J1). */
  async function karteFehlerOderRettung(url, params, grund, html, title, fehler, grundFehler) {
    // M5.3: Fundliste aus dem Original-HTML/Rohling (informationell; 'hart' = Wand-Sprache
    // + Fehlerkarte). Der Zaehler-Defekt (fehler gesetzt) traegt kein paywall-Feld - ein
    // interner Defekt ist keine Aussage ueber die Seite.
    const marker = paywallFund(typeof html === "string" ? html : null);
    const paywall = marker.length > 0 && !fehler ? { art: "hart", marker } : undefined;
    if (!fehler) {
      const gerettet = await rettungsKarte(url, params, grund, marker);
      if (gerettet) return gerettet;
    }
    // v0.2.0 (fix 3): bei js-erforderlich den Ausweg nennen (Laufzettel stand nur im README).
    const hinweis = grundFehler === "js-erforderlich" ? "Seite braucht JavaScript - browser-Werkzeug verwenden" : undefined;
    return karteFehler(url, grundFehler ?? grund, html, "karte", title, fehler, paywall, hinweis);
  }

  /** Karte aus einer fetchHtml-Antwort bauen (HTTP-Fehler -> Fehlerkarte; sonst
   *  extract/store/cache wie M2, Karten-URL maskiert; Zaehlerwurf -> Fehlerkarte
   *  mit 'zaehler' statt Laengen-Fallback, REV-F-5). */
  async function baueKartenAntwort(url, params, gef, opts = {}) {
    // M4: standardFetchHtml wirft nicht mehr - ein abgelehntes Ziel (SSRF/format/MIME/netz)
    // kommt als {ok:false, grund} OHNE endlichen status an und wird hier die Fehlerkarte
    // mit dem grund-Stichwort. Antworten und Fakes mit endlichem status laufen unveraendert
    // in den bestehenden HTTP-Zweig darunter.
    if (gef && gef.ok === false && !Number.isFinite(Number(gef.status))) {
      return await karteFehlerOderRettung(url, params, "fetch: " + String(gef.grund || "abgelehnt"), typeof gef.html === "string" ? gef.html : null);
    }
    // v0.2.0 (fix 1): Abweisung MIT Status - echter Grund, kein Extraktor, kein llms.txt.
    // grund "http" (jeder 4xx/5xx der echten Abrufschicht) bleibt im HTTP-Zweig darunter:
    // Statuscode in der Karte und llms.txt-Rettung wie bis 0.1.0.
    if (gef && gef.ok === false && gef.grund !== "http") return abweisungsKarte(url, gef, "karte");
    // M9.6 Hardlock (Server liefert ohne Anmeldung nur die Anmeldeseite): Abbruch "anmeldung-noetig", keine Rettung,
    // kein Zusatzabruf. Bot-Challenge/CAPTCHA (sperrGrund) und 429 bleiben, was sie waren.
    if (istHardlock(gef, url)) {
      const roh = typeof gef.html === "string" ? gef.html : typeof gef.body === "string" ? gef.body : null;
      return karteFehler(url, "anmeldung-noetig", roh, "karte", null, undefined, undefined, HINWEIS_ANMELDUNG);
    }
    // M2 Fehlerkarte (Vertrag 6): HTTP-Fehlerstatus frueh erkennen – Grund + gedeckelter
    // Roh-Rohling (body oder html), nie eine Exception nach aussen.
    if (gef && Number.isFinite(Number(gef.status)) && Number(gef.status) >= 400) {
      const roh = typeof gef.body === "string" ? gef.body : typeof gef.html === "string" ? gef.html : null;
      return await karteFehlerOderRettung(url, params, "HTTP-Status " + Math.trunc(Number(gef.status)), roh);
    }
    // M9.6 Softlock: verdeckt die gelieferte Seite ihren Inhalt (Overlay, Cookie-Wand, CSS) oder liefert sie ihn nur als
    // eingebettetes JSON/Meta, extrahiert der Extraktor aus dem entsperrten Text - woertlich, ohne Zusatzabruf.
    const sl = softlockSicher(gef && gef.html, url);
    // M25 K2: ein frischer Abruf (auch Karte/Frage) erneuert den Ueberblick-Vorrat dieser URL - nie ein veralteter Stand.
    // K3: ein frischer Abruf, der keine gueltige Karte wird, laesst den Vorrat sonst auf eine Huelle zeigen, waehrend der
    // Cache die alte Karte behaelt - darum hier nur vormerken; gueltig wird der Vorrat erst mit einer ok-Karte.
    if (gef && typeof gef.html === "string" && ueberblickVorrat.has(url)) {
      vorratKandidat.delete(url);
      vorratKandidat.set(url, sl ? sl.html : gef.html);
      while (vorratKandidat.size > 8) vorratKandidat.delete(vorratKandidat.keys().next().value); // K4: Suche/Crawl holen ihn nie ab
    }
    if (params[UEBERBLICK_EINZEL] === true && gef && typeof gef.html === "string") {
      // M25: die Fassung mit mehr sichtbarem Text gilt (Roh- und Renderfassung desselben Aufrufs).
      const neu = sl ? sl.html : gef.html;
      const alt = ueberblickHtml.get(params[FRAGE_AUFRUF]);
      if (!alt || wortZahl(volltextAusHtml(neu)) >= 0.67 * wortZahl(volltextAusHtml(alt.html))) ueberblickHtml.set(params[FRAGE_AUFRUF], { html: neu, url });
    }
    if (typeof params.frage === "string" && params.frage.trim() && gef && typeof gef.html === "string") {
      let v = sl ? volltextVereint(frageVoll(sl.html), frageVoll(gef.html)) : frageVoll(gef.html);
      // M23: gerenderte Fassung nach einem Rohabruf im selben Aufruf (render auto): beide vereinen. Discourse zeigt
      // gerendert nur die ersten Beitraege ("Load more posts"), die Rohseite hat den ganzen Thread im noscript-Block.
      const vorher = frageRohLetzt && frageRohLetzt.url === url ? frageRohLetzt : null;
      // Nur wenn die fruehere Fassung deutlich mehr Text hat (Rohseite mit noscript-Thread); eine duenne Rohseite vor dem
      // Rendern bleibt draussen (Zitate stammen sonst aus einer Fassung, die der Leser nicht sieht).
      const aufruf = params[FRAGE_AUFRUF] ?? null;
      if (vorher && aufruf !== null && vorher.aufruf === aufruf && vorher.text !== v && vorher.text.length >= 1.5 * v.length) v = volltextVereint(v, vorher.text);
      frageRohLetzt = aufruf === null ? null : { url, aufruf, text: v };
      frageVolltexte.set(url, v);
      merkeTabKoepfe(url, sl ? sl.html : null, gef.html);
      merkeBlatt(url, gef.html);
      merkeListe(url, params.frage, gef.html);
    }
    let ex;
    try {
      ex = normalisiereExtract(await extract(sl ? sl.html : gef.html, url));
    } catch (e) {
      return await karteFehlerOderRettung(url, params, "Extraktor: " + msg(e), gef.html);
    }
    let zitate = ex.zitatBloecke.slice(0, kfg.maxZitate);
    // M8 zitateNachRelevanz: mehr zitierfaehige Bloecke als Platz und eine query - dann die
    // Bloecke mit den meisten verschiedenen query-Woertern (Gleichstand: frueher), in Dokumentreihenfolge.
    let nachRelevanz = false;
    let rangfolge = null; // relevanteste zuerst: beim Kuerzen fallen die unwichtigsten zuerst weg
    const qWoerter = kfg.zitateNachRelevanz && ex.zitatBloecke.length > kfg.maxZitate ? woerterVon(params.query) : [];
    if (qWoerter.length > 0) {
      // ganze Woerter, nicht Teilstrings ("in" zaehlt nicht in "Berlin", Review M8 #10)
      const wert = (b) => { const w = new Set(woerterVon(b.text)); return qWoerter.filter((q) => w.has(q)).length; };
      rangfolge = ex.zitatBloecke
        .map((b, i) => ({ b, i, w: wert(b) }))
        .sort((x, y) => y.w - x.w || x.i - y.i)
        .slice(0, kfg.maxZitate);
      const auswahl = [...rangfolge].sort((x, y) => x.i - y.i).map((x) => x.b);
      nachRelevanz = auswahl.some((b, i) => b !== zitate[i]);
      zitate = auswahl;
    }
    let liste = false;
    if (zitate.length < kfg.minZitate && ex.langeZeilen.length > 0) {
      zitate = [...zitate, ...ex.langeZeilen].sort((a, b) => a.pos - b.pos).slice(0, kfg.maxZitate);
    }
    if (zitate.length < kfg.minZitate && ex.listenZeilen.length >= LISTE_MIN_ZEILEN && !jsLeerpuelle(gef.html)) {
      zitate = ex.listenZeilen.slice(0, LISTE_MAX_ZEILEN); // Listenkarte: Eintraege woertlich, Budget kuerzt von hinten
      liste = true;
    }
    // M7 schema: strukturierte Daten mit woertlichen Belegen; ist >= 1 Feld gefuellt, traegt
    // der Datenblock die Karte auch bei zu wenigen Zitaten.
    let struktur = null;
    if (params.schema !== undefined && params.schema !== null) {
      if (!extrahiereStruktur) return karteFehler(url, "schema: kein Struktur-Extraktor verfuegbar", gef.html, "karte", ex.title);
      try {
        struktur = normalisiereStruktur(await extrahiereStruktur(gef.html, url, params.schema), params.schema);
      } catch (e) {
        return karteFehler(url, "Struktur: " + msg(e), gef.html, "karte", ex.title);
      }
    }
    const datenGefuellt = struktur ? Object.values(struktur.daten).some((v) => v !== null) : false;
    if (zitate.length < kfg.minZitate && !datenGefuellt) {
      const grundZuWenig = `zu wenige verwertbare Absaetze (${zitate.length} von ${kfg.minZitate} noetig)`;
      // M6.5 (Naegel J2-J11): SPA-Leerhuelle? Der Grund der FEHLERKARTE hebt auf
      // 'js-erforderlich', aber erst nach der Rettungsleine - die laeuft mit dem
      // Ursprungsgrund (J1: grundUrsprung bleibt 'zu wenige ...').
      const grundFehler = jsLeerpuelle(gef.html) ? "js-erforderlich" : undefined;
      return await karteFehlerOderRettung(url, params, grundZuWenig, gef.html, ex.title, undefined, grundFehler);
    }
    const kopf = ["Weblese-Karte", `URL: ${anzeigenUrl(url)}`, `Titel: ${ex.title ?? "unverfuegbar"}`];
    if (ex.date) kopf.push(`Datum: ${ex.date}`);
    if (struktur) {
      kopf.push("Daten:");
      for (const [f, w] of Object.entries(struktur.daten)) {
        kopf.push(w === null ? `- ${f}: unverfuegbar` : `- ${f}: ${JSON.stringify(w)} (Quelle ${struktur.belege[f]?.quelle || "unbekannt"})`);
      }
    }
    // Entities-/Zahlen-Zeile separat bauen, damit die Budget-Streichung (F1) sie zuerst trifft.
    const query = typeof params.query === "string" ? params.query.trim() : "";
    const entitiesLinien = [];
    if (query) {
      const funde = fundstellen(ex.zitatBloecke, query);
      if (funde.length > 0) {
        entitiesLinien.push(`Entities/Zahlen (query "${query}"):`);
        funde.forEach((b) => entitiesLinien.push(`- ${AUF}${b.text}${ZU} (Pos. ${b.pos})`));
      }
    }
    /** Karte aus Bausteinen bauen: anzahl Zitate von vorn, Entities-Block nur wenn mitEntities. */
    const baueKarte = (anzahl, mitEntities) => {
      const linien = [...kopf, `Zitate (${anzahl}):`];
      (rangfolge ? rangfolge.slice(0, anzahl).sort((x, y) => x.i - y.i).map((x) => x.b) : zitate.slice(0, anzahl)).forEach((b, i) => linien.push(`${i + 1}. ${AUF}${b.text}${ZU} (Pos. ${b.pos})`));
      if (mitEntities && entitiesLinien.length > 0) linien.push(...entitiesLinien);
      return linien.join("\n");
    };
    // M6.4 (N2 crawl/search-Haertung): opts.budgetHart uebergibt ein INTERN gesetztes
    // Teilbudget - es klemmt NICHT am leseBudget-Minimum 200 und die Zitaten-Zahl darf
    // bis auf null sinken (der Kopf bleibt). Ohne opts bleibt das Altverhalten
    // bytegleich: leseBudget-Klemmung 200..6000, Streichen nie unter minZitate.
    const budgetHart =
      opts && Number.isFinite(Number(opts.budgetHart)) && Number(opts.budgetHart) >= 0
        ? Math.floor(Number(opts.budgetHart))
        : null;
    const budget = budgetHart === null ? leseBudget(params) : budgetHart;
    const zitatenUntergrenze = budgetHart === null && !struktur ? kfg.minZitate : 0;
    let zitateAnzahl;
    let text;
    let budgetUeberschritten;
    try {
      // Budget-Erzwingung (F1): ZUERST Entities-/Zahlen-Zeile streichen, DANN Zitate von
      // hinten bis minZitate – Zitattext wird NIE selbst gekuerzt (Woertlichkeit). Bleibt die
      // Karte trotzdem darueber, liefert sie mit details.budgetUeberschritten: true.
      zitateAnzahl = zitate.length;
      text = baueKarte(zitateAnzahl, true);
      if (zaehle(text) > budget) {
        text = baueKarte(zitateAnzahl, false);
        while (zaehle(text) > budget && zitateAnzahl > zitatenUntergrenze) {
          zitateAnzahl -= 1;
          text = baueKarte(zitateAnzahl, false);
        }
      }
      budgetUeberschritten = zaehle(text) > budget;
    } catch {
      // REV-F-5 (M3): kein Laengen-Fallback - wirft der Zaehler, ist das die Fehlerkarte
      // mit 'zaehler' (der Zaehler wurde vor dem Wurf mindestens einmal befragt).
      return karteFehler(url, "zaehler: Tokenzaehler nicht verfuegbar", gef.html, "karte", ex.title, "zaehler");
    }
    let info = null;
    const altText = leseRohText(url); // M7: Aenderungsverfolgung gegen den vorherigen Store-Stand
    try {
      if (!opts.archiv) info = speichere(url, ex); // M28 K1: Archivinhalt nie unter der Original-URL in den Store
    } catch {
      /* entbehrlicher Store */
    }
    // M2: Cache-Eintrag (sha256 der gelieferten HTML) und anschliefend
    // storeMaxBytes-Vertreibung (F-5: die Kappe zaehlt wirklich). M3/REV-F-1: grosse
    // Seiten tragen die volle Karte im Entry (Realgroessen-Cache mit sha-Gegenprobe).
    // H3: Block der gelesenen Quelle (Rohbytes wie empfangen, endgueltige URL; softlock bei verdecktem Lesen).
    // M28 K1: eine Archivkopie hat eigenen Schluessel (Snapshot-URL) und Kontaktstufe passiv, und keinen Cache-Eintrag.
    const block = opts.archiv
      ? merkeHerkunft(opts.archiv, endpunktVon(gef, opts.archiv), rohVon(gef), { stufe: "passiv" })
      : merkeHerkunft(url, endpunktVon(gef, url), rohVon(gef), { softlock: Boolean(sl) || gef.softlock === true });
    if (!opts.archiv) schreibeCacheEintrag(url, params, typeof gef.html === "string" ? gef.html : "", {
      schmal: schmalKarteText(url, ex.title, zitateAnzahl),
      voll: text,
      zitate: zitateAnzahl,
      tokensOriginal: zaehleSicher(text),
      softlock: Boolean(sl),
      ...(block ? { herkunft: block } : {}),
    });
    vertreibungAeltere();
    const details = {
      ok: true,
      mode: "karte",
      url: anzeigenUrl(url),
      cached: false,
      tokens: zaehleSicher(text),
      zitate: zitateAnzahl,
      status: typeof gef.status === "number" ? gef.status : null,
      storePath: info ? info.pfad : null,
      budget,
    };
    if (budgetUeberschritten) details.budgetUeberschritten = true; // unter dem Budget: kein neues Feld
    if (info) details.aenderung = altText === null ? "neu" : altText === info.text ? "gleich" : "geaendert";
    if (liste) details.liste = true;
    if (nachRelevanz) details.zitatAuswahl = "relevanz";
    if (sl) details.softlock = true; // M9.6 Herkunft: verdeckter/eingebetteter Text gelesen; sonst kein Feld
    if (struktur) {
      details.json = struktur.daten;
      details.belege = struktur.belege;
    }
    // M6.4 (crawl:): nur auf ausdruecklichen Wunsch (opts.mitTitel) wandert der
    // Extraktor-Titel in die details - alle Bestandsaufrufe bleiben bytegleich.
    if (opts && opts.mitTitel === true) details.titel = ex.title ?? null;
    const weicheMarker = paywallFund(typeof gef.html === "string" ? gef.html : null);
    if (weicheMarker.length > 0) {
      details.paywall = "weich";
      details.paywallMarker = weicheMarker.join(", ");
    }
    // M5/F-7 (Nagel-Vertrag 2): raw:true haengt den gespeicherten Volltext an - der Karte
    // selbst wird nichts angefasst (gleiche Zitate, gleiches Budget, kein weiterer Fetch).
    fuegeRohFelderBei(details, url, params);
    // tote Adressen: Endadresse nach Weiterleitungen, unsichtbar fuer JSON und Vergleiche (nicht aufzaehlbar)
    if (gef && typeof gef.url === "string" && gef.url !== url) Object.defineProperty(details, END_URL, { value: gef.url, enumerable: false });
    if (typeof ex.title === "string" && ex.title) Object.defineProperty(details, KARTEN_TITEL, { value: ex.title, enumerable: false });
    return { content: [{ type: "text", text }], details };
  }

  // ---------- M6.1: Dokumentpfad pdf: (PDF/DOCX-Volltext) ----------
  // Vertrag (test/m61-pdf.test.mjs, P0-P13 + S + G): pdf: = http(s)-URL ODER
  // 16-stelliges sha16 (dann Bytes aus stateDir/pdfs/, OHNE fetchBytes). Typ aus
  // URL-Endung, sonst contentType (wordprocessingml -> docx). Erfolgsfall: Bytes unter
  // pdfs/<sha16 der bytes>.<endung>, Karte in store/ (key = sha16 der Angabe wie beim
  // HTML-Pfad), Zweitaufruf cached ohne neuen Byteabruf. Duenne Textebene (unter 80
  // Whitespace-komprimierten Zeichen): Fehlerkarte 'ocr-erforderlich' (OCR = M6.2) mit
  // Rettungsleine WIE UEBLICH; pull und Zaehler-Defekt ohne Rettungsleine (M5.2-Vertrag).
  // Der Zaehler-Defekt ruft karteFehler direkt auf (kein rettungsKarte) - wie im
  // HTML-Pfad (Praezedenz REV-F-5/L6).
  const pdfsDir = () => path.join(stateDir, "pdfs");
  const cacheDokPfad = (angabe) => path.join(stateDir, "cache", sha16(angabe) + ".dok.json");

  function typAbleiten(angabe, contentType) {
    const u = String(angabe).toLowerCase();
    if (u.endsWith(".docx")) return "docx";
    if (u.endsWith(".pdf")) return "pdf";
    return String(contentType || "").toLowerCase().includes("wordprocessingml") ? "docx" : "pdf";
  }

  /** Blocks aus dem Extrakttext (Blankline-Trennung), pos = Index im Originaltext. */
  function blocksAusText(text) {
    const roh = String(text);
    const teile = roh.split(/\n{2,}/);
    const out = [];
    let basis = 0;
    for (const s of teile) {
      const t = s.trim();
      if (t) {
        const fund = roh.indexOf(t, basis);
        out.push({ text: t, pos: fund >= 0 ? fund : basis });
      }
      basis += s.length + 2;
    }
    return out;
  }

  /** Dokument-Cache (eigene Datei <sha16>.dok.json, kollidiert nicht mit HTML-Entries).
   *  Identitaet wie beim HTML-Cache: schluessel + parameterSchluessel + sha-Form; der
   *  sha ist hier sha256 der Bytes (Gegenprobe ohne Neufetch ist auf dem Dokumentpfad
   *  nicht moeglich - ein Treffer liefert die gespeicherte Karte, dokumentierte Grenze). */
  function leseDokCacheEintrag(angabe, params) {
    try {
      const pfad = cacheDokPfad(angabe);
      if (!dfs.existsSync(pfad)) return null;
      const ein = JSON.parse(dfs.readFileSync(pfad, "utf8"));
      if (!ein || typeof ein !== "object" || ein.dok !== true) return null;
      if (ein.schluessel !== sha16(angabe)) return null;
      if (ein.parameter !== parameterSchluessel(params)) return null;
      if (typeof ein.sha !== "string" || !/^[0-9a-f]{64}$/.test(ein.sha)) return null;
      if (typeof ein.kartenText !== "string" || ein.kartenText.trim().length === 0) return null;
      return ein;
    } catch {
      return null; // Cache ist entbehrlich: jeder Lesefehler bedeutet Neuaufbau
    }
  }

  function schreibeDokCacheEintrag(angabe, params, bytesPuffer, karten) {
    const ein = {
      dok: true,
      schluessel: sha16(angabe),
      parameter: parameterSchluessel(params),
      sha: crypto.createHash("sha256").update(bytesPuffer).digest("hex"),
      kartenText: karten.voll,
      zitate: karten.zitate,
      tokensOriginal: karten.tokensOriginal,
      zeit: new Date(now()).toISOString(),
    };
    // M6.1/F-1+F-2: referenzierter Name der Byte-Datei unter pdfs/ (formsauber
    // ueberprueft) - delete: und Vertreibung haengen daran, nie an einem Rohtext.
    if (typeof karten.bytesDatei === "string" && /^[0-9a-f]{16}\.(pdf|docx)$/i.test(karten.bytesDatei)) {
      ein.bytesDatei = karten.bytesDatei.toLowerCase();
    }
    if (typeof karten.textebene === "string") ein.textebene = karten.textebene;
    if (karten.ocr === true) ein.ocr = true; // M6.2: gecachte OCR-Karte spaart den zweiten Lauf (O7)
    if (karten.herkunft) ein.herkunft = karten.herkunft; // H3
    if (Number.isFinite(Number(karten.seiten))) ein.seiten = Math.trunc(Number(karten.seiten));
    anlegen(stateDir);
    anlegen(path.join(stateDir, "cache"));
    dfs.writeFileSync(cacheDokPfad(angabe), JSON.stringify(ein), "utf8");
  }

  function dokCacheErgebnis(angabe, params, ein) {
    const text = ein.kartenText;
    const details = {
      ok: true,
      mode: "karte",
      url: anzeigenUrl(angabe),
      cached: true,
      quelle: "cache",
      tokens: Number.isFinite(Number(ein.tokensOriginal)) ? Number(ein.tokensOriginal) : zaehleSicher(text),
      zitate: Number.isFinite(Number(ein.zitate)) ? Number(ein.zitate) : 0,
      budget: leseBudget(params),
      storePath: storePfad(angabe),
    };
    if (typeof ein.textebene === "string") details.textebene = ein.textebene;
    if (ein.ocr === true) details.ocr = true; // M6.2: gecachte OCR-Karte behaelt ocr:true (O7)
    if (ein.softlock === true) details.softlock = true; // M9.6
    if (Number.isFinite(Number(ein.seiten))) details.seiten = Math.trunc(Number(ein.seiten));
    if (gespeichert(ein.herkunft)) merkeCacheTreffer(ein.herkunft); // H3
    else ohneBlockAlt(); // Review H3: alter Eintrag ohne Block
    fuegeRohFelderBei(details, angabe, params);
    return { content: [{ type: "text", text }], details };
  }

  async function dokumentAusfuehren(params) {
    let angabe = typeof params.pdf === "string" ? params.pdf.trim() : "";
    const modeWunsch = params.mode === undefined || params.mode === null ? "karte" : params.mode;
    if (modeWunsch !== "karte" && modeWunsch !== "pull") {
      return karteFehler(angabe, 'mode muss "karte" oder "pull" sein', null, "karte");
    }
    const mode = modeWunsch;
    if (!angabe) return karteFehler(angabe, "pdf: Wert ist weder http(s)-URL noch 16-stelliger sha16 (format)", null, mode);
    try {
      const istSha = /^[0-9a-fA-F]{16}$/.test(angabe);
      const istUrl = /^https?:\/\//i.test(angabe);
      // M32 pdfAnhaenge: lokale Datei nur aus dem Anhangordner; kein Netz, kein Store/Cache, kein Herkunftsblock.
      const anhang = kfg.pdfAnhaenge === true && !istSha && !istUrl ? anhangDatei(angabe) : null;
      if (anhang && !anhang.ok) return karteFehler(anhang.anzeige || angabe, anhang.grund, null, mode);
      if (anhang) angabe = anhang.anzeige;
      if (!istSha && !istUrl && !anhang) {
        return karteFehler(angabe, "pdf: Wert ist weder http(s)-URL noch 16-stelliger sha16 (format)", null, mode);
      }
      // pull mit Store-Treffer: Volltext ohne jeden Byteabruf (Sondennagel).
      // H3: Store-Treffer mit gespeichertem Block; alter Eintrag ohne Block bleibt lokal (Review H3: kein neuer Zielkontakt).
      const storeBlock = istUrl && mitschnitt() ? gespeicherteHerkunft(angabe) : null;
      if (mode === "pull" && !anhang) {
        const pfad = storePfad(angabe);
        if (dfs.existsSync(pfad)) {
          if (storeBlock) merkeCacheTreffer(storeBlock);
          else if (istUrl) ohneBlockAlt();
          const text = dfs.readFileSync(pfad, "utf8");
          return {
            content: [{ type: "text", text }],
            details: { ok: true, mode: "pull", url: anzeigenUrl(angabe), cached: true, tokens: zaehleSicher(text), storePath: pfad },
          };
        }
      }
      // Cache (nur karte): Treffer ohne Byteabruf und ohne Extraktion.
      if (mode === "karte" && !anhang) {
        const ein = leseDokCacheEintrag(angabe, params);
        if (ein) return dokCacheErgebnis(angabe, params, ein); // Review H3: alter Eintrag lokal, Herkunft unvollstaendig
      }
      // Bytes beschaffen: sha16 lokal aus pdfs/, URL ueber deps.fetchBytes (SSRF vorab).
      let typ;
      let bytes;
      let bytesDatei = null;
      let endUrl = angabe;
      // H3: Block der abgerufenen Dokumentbytes (vor Extraktion); store_ref = aufbewahrte Datei unter pdfs/.
      const dokBlock = () => (istUrl ? merkeHerkunft(angabe, endUrl, bytes, bytesDatei ? { storeRef: path.join(pdfsDir(), bytesDatei) } : {}) : null);
      if (anhang) {
        typ = anhang.typ;
        bytes = anhang.bytes;
      } else if (istSha) {
        typ = params.typ === "docx" ? "docx" : "pdf";
        const datei = path.join(pdfsDir(), angabe.toLowerCase() + "." + typ);
        if (!dfs.existsSync(datei)) {
          return karteFehler(angabe, "pdf: Datei nicht gefunden unter pdfs/ (format)", null, mode);
        }
        try {
          bytes = dfs.readFileSync(datei);
          bytesDatei = angabe.toLowerCase() + "." + typ;
        } catch {
          return karteFehler(angabe, "pdf: Datei nicht gefunden unter pdfs/ (format)", null, mode);
        }
      } else {
        const pr = pruefeUrl(angabe);
        if (!pr.ok) return karteFehler(angabe, "SSRF-Guard (M3): " + pr.grund, null, mode);
        const frageDok = ausf && params[DOK_FRAGE] === true;
        const holOpts = frageDok ? { ...uaOpts, grossesDokument: true } : uaOpts;
        let gef = await fetchBytes(angabe, holOpts);
        // Runde 3: Frage an ein Dokument - ein abgebrochener Abruf bekommt einen zweiten Versuch ("netz" meldet auch die Frist)
        if (frageDok && gef && gef.ok === false && gef.grund === "netz") gef = await fetchBytes(angabe, holOpts);
        if (!gef || gef.ok !== true) {
          // 0.8.2 (Praxistest 08.12.): bei grund "http" den Status nennen wie im Seiten-Zweig – „fetch: http“ verdeckte ein 404
          // nach einer vom Modell verstümmelten Adresse und wurde als Sperre gedeutet
          const st = Number(gef && gef.status);
          if (gef && gef.grund === "http" && Number.isFinite(st)) {
            const s = Math.trunc(st);
            return karteFehler(angabe, "HTTP-Status " + s + (s === 404 || s === 410 ? " (Dokument unter dieser Adresse nicht vorhanden - Adresse Zeichen für Zeichen prüfen)" : ""), null, mode);
          }
          return karteFehler(angabe, "fetch: " + String((gef && gef.grund) || "abgelehnt"), null, mode);
        }
        bytes = Buffer.from(gef.bytes || []);
        if (bytes.length === 0) return karteFehler(angabe, "fetch: leere Antwort", null, mode);
        typ = typAbleiten(String(gef.url || angabe), gef.contentType);
        endUrl = endpunktVon(gef, angabe);
        try {
          anlegen(stateDir);
          anlegen(pdfsDir());
          bytesDatei = sha16(bytes) + "." + typ;
          dfs.writeFileSync(path.join(pdfsDir(), bytesDatei), bytes);
        } catch {
          bytesDatei = null; // H3: ohne aufbewahrte Datei kein store_ref darauf (Rohkopie unter store/)
          /* Byte-Aufbewahrung ist entbehrlich; die Karte entsteht trotzdem */
        }
      }
      // Extrahieren (injizierbar; Standard: venv-Python mit pypdf bzw. zipfile+XML).
      let ex;
      try {
        const exArgs = kfg.fremdVerborgen === true ? { bytes, typ, fremdVerborgen: true } : { bytes, typ };
        if (ausf && typ === "pdf") exArgs.layout = true; // Spalten, Tabellen und Ueberschriften (py/pdf_layout.py)
        if (fluechtig) { fluechtig.kehre(); exArgs.tmpWurzel = fluechtig.ordner(); } // M36: Arbeitsdatei nur auf tmpfs
        ex = await extrahiereDokument(exArgs);
        if (kfg.fremdVerborgen === true && ex && Number.isFinite(Number(ex.verborgen)) && Number(ex.verborgen) > 0) {
          const konto = AUFRUF.getStore();
          if (konto && konto.fremd) konto.fremd.verborgen += Math.trunc(Number(ex.verborgen));
          if (kfg.fremdAbrufSperre === true && Array.isArray(ex.verborgenUrls)) sperre.merke(ex.verborgenUrls.map(urlSchluessel));
        }
      } catch (e) {
        return karteFehler(angabe, "extrahiereDokument: " + msg(e), null, mode);
      }
      if (!ex || ex.ok !== true || typeof ex.text !== "string") {
        return karteFehler(angabe, "extrahiereDokument: " + String((ex && ex.grund) || "kein Ergebnis"), null, mode);
      }
      const komprimiert = ex.text.replace(/\s+/g, " ").trim().length;
      const textebene = typeof ex.textebene === "string" ? ex.textebene : komprimiert >= 80 ? "echt" : "duenn";
      let ocrErfolgt = false;
      if (textebene === "duenn" && typ === "pdf" && ocrDokument && (bytesDatei || anhang)) {
        let ocr = null;
        // M36: mit nurArbeitsspeicher liegen die Bytes nicht auf der Platte - OCR-Eingabe kurz im fluechtigen Ordner,
        // nach dem Lauf geloescht; die Seitenbilder ebenfalls dort (opts.tmpWurzel).
        let ocrOrdner = null;
        try {
          let eingabe = anhang ? anhang.datei : path.join(pdfsDir(), bytesDatei);
          const ocrOpts = { seiten: Number.isFinite(Number(ex.seiten)) ? Math.trunc(Number(ex.seiten)) : undefined };
          if (fluechtig) {
            fluechtig.kehre();
            ocrOpts.tmpWurzel = fluechtig.ordner();
            if (!anhang) {
              ocrOrdner = fluechtig.unterordner("ocr-");
              eingabe = path.join(ocrOrdner, "dok.pdf");
              fs.writeFileSync(eingabe, bytes, { mode: 0o600 });
            }
          }
          ocr = await ocrDokument(eingabe, ocrOpts);
        } catch (e) {
          ocr = { ok: false, grund: msg(e) };
        } finally {
          if (ocrOrdner) fluechtig.entferne(ocrOrdner);
        }
        if (ocr && ocr.ok === true && typeof ocr.text === "string" && ocr.text.replace(/\s+/g, " ").trim().length > 0) {
          ex = { ...ex, text: ocr.text, arten: undefined };
          if (!Number.isFinite(Number(ex.seiten)) && Number.isFinite(Number(ocr.seiten))) {
            ex.seiten = Math.trunc(Number(ocr.seiten));
          }
          ocrErfolgt = true;
        }
      }
      if (textebene === "duenn" && !ocrErfolgt) {
        // Scan-Kulisse ohne OCR-Moeglichkeit: keine Scheinkarte, Verweis auf OCR;
        // karte wie ueblich mit Rettungsleine, pull ohne (M5.2-Vertrag: pull bekommt
        // nie llms.txt). Wortlaut des grund ist M6.1-Bestand (Naegel O3/O5/O6).
        const grund = "ocr-erforderlich: duenne Textebene (OCR ist M6.2)";
        return mode === "pull"
          ? karteFehler(angabe, grund, null, "pull")
          : await karteFehlerOderRettung(angabe, params, grund, null);
      }
      const alle = blocksAusText(ex.text);
      // 22.12.2026: Frage an ein Dokument - je Absatz eine Zeile (harte Umbrueche des PDF-Satzes zusammengezogen)
      if (params[DOK_FRAGE] === true) {
        frageVolltexte.delete(angabe);
        frageKapitel.delete(angabe);
        frageTabKoepfe.delete(angabe);
        const mitAufbau = ausf && typeof ex.arten === "string";
        merkeDokRoh(angabe, mitAufbau ? { text: ex.text, arten: ex.arten, titel: typeof ex.title === "string" ? ex.title : null, seiten: ex.seiten, gelesen: ex.gelesen } : null);
        const aufbau = mitAufbau ? dokAufbau(ex.text, ex.arten) : null;
        if (aufbau) {
          frageVolltexte.set(angabe, aufbau.zeilen.join("\n"));
        } else {
          const zeilen = alle.map((b) => b.text.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
          frageVolltexte.set(angabe, (ausf ? dokAbsaetze(zeilen) : zeilen).join("\n"));
        }
      }
      const zitatBloecke = alle.filter((b) => istZitatQuelle(b.text));
      if (zitatBloecke.length < kfg.minZitate) {
        const grund = "zu wenige verwertbare Absaetze (" + zitatBloecke.length + " von " + kfg.minZitate + " noetig)";
        return mode === "pull"
          ? karteFehler(angabe, grund, null, "pull")
          : await karteFehlerOderRettung(angabe, params, grund, null);
      }
      const teil = dokTeilHinweis(ex).trim();
      const exSpeicher = { title: typeof ex.title === "string" ? ex.title : null, date: null, blocks: teil ? [{ text: teil, pos: 0 }, ...alle] : alle };
      if (mode === "pull") {
        // pull ohne Store: Bytes waren schon geholt - Volltext bauen und speichern
        // (werfender Store faellt über den aeusseren catch zur Fehlerkarte, wie beim
        // HTML-pull fail-open in ausfuehren).
        if (anhang) {
          const textA = `URL: ${angabe}\nTITEL: ${exSpeicher.title ?? "-"}\nDATUM: -\n\n` + exSpeicher.blocks.map((b) => b.text).join("\n\n") + "\n";
          return { content: [{ type: "text", text: textA }], details: { ok: true, mode: "pull", url: angabe, cached: false, tokens: zaehleSicher(textA), storePath: null } };
        }
        const infoP = speichere(angabe, exSpeicher);
        dokBlock();
        return {
          content: [{ type: "text", text: infoP.text }],
          details: { ok: true, mode: "pull", url: anzeigenUrl(angabe), cached: false, tokens: zaehleSicher(infoP.text), storePath: infoP.pfad },
        };
      }
      const kopf = ["Weblese-Karte", "URL: " + anzeigenUrl(angabe), "Dokument: " + (typ === "docx" ? "DOCX" : "PDF")];
      if (typ === "pdf" && Number.isFinite(Number(ex.seiten))) kopf.push("Seiten: " + Math.trunc(Number(ex.seiten)));
      if (teil) kopf.push(teil);
      const query = typeof params.query === "string" ? params.query.trim() : "";
      const entitiesLinien = [];
      if (query) {
        const funde = fundstellen(zitatBloecke, query);
        if (funde.length > 0) {
          entitiesLinien.push('Entities/Zahlen (query "' + query + '"):');
          funde.forEach((b) => entitiesLinien.push("- " + AUF + b.text + ZU + " (Pos. " + b.pos + ")"));
        }
      }
      const baueKarte = (anzahl, mitEntities) => {
        const linien = [...kopf, "Zitate (" + anzahl + "):"];
        zitatBloecke.slice(0, anzahl).forEach((b, i) => linien.push(i + 1 + ". " + AUF + b.text + ZU + " (Pos. " + b.pos + ")"));
        if (mitEntities && entitiesLinien.length > 0) linien.push(...entitiesLinien);
        return linien.join("\n");
      };
      const budget = leseBudget(params);
      let zitateAnzahl;
      let text;
      let budgetUeberschritten;
      try {
        // Budget-Erzwingung wie im HTML-Pfad (F1-Reihenfolge): erst Entities streichen,
        // dann Zitate von hinten bis minZitate - Zitattext wird NIE gekuerzt (Woertlichkeit).
        zitateAnzahl = Math.min(zitatBloecke.length, kfg.maxZitate);
        text = baueKarte(zitateAnzahl, true);
        if (zaehle(text) > budget) {
          text = baueKarte(zitateAnzahl, false);
          while (zaehle(text) > budget && zitateAnzahl > kfg.minZitate) {
            zitateAnzahl -= 1;
            text = baueKarte(zitateAnzahl, false);
          }
        }
        budgetUeberschritten = zaehle(text) > budget;
      } catch {
        // Zaehler-Defekt: direkte Fehlerkarte OHNE Rettungsleine (M5.2/L6-Vertrag).
        return karteFehler(angabe, "zaehler: Tokenzaehler nicht verfuegbar", null, "karte", null, "zaehler");
      }
      let info = null;
      try {
        if (!anhang) info = speichere(angabe, exSpeicher);
      } catch {
        /* entbehrlicher Store (wie im HTML-Pfad) */
      }
      const blockDok = dokBlock();
      if (!anhang) try {
        schreibeDokCacheEintrag(angabe, params, bytes, {
          ...(blockDok ? { herkunft: blockDok } : {}),
          voll: text,
          zitate: zitateAnzahl,
          tokensOriginal: zaehleSicher(text),
          textebene,
          ocr: ocrErfolgt === true,
          seiten: typ === "pdf" ? ex.seiten : undefined,
          bytesDatei,
        });
        vertreibungAeltere();
      } catch {
        /* entbehrlicher Cache */
      }
      const details = {
        ok: true,
        mode: "karte",
        url: anzeigenUrl(angabe),
        cached: false,
        tokens: zaehleSicher(text),
        zitate: zitateAnzahl,
        textebene,
        storePath: info ? info.pfad : null,
        budget,
      };
      if (typ === "pdf" && Number.isFinite(Number(ex.seiten))) details.seiten = Math.trunc(Number(ex.seiten));
      if (ocrErfolgt) details.ocr = true; // M6.2: nur die OCR-Karte traegt ocr:true (O1); Echt-PDF und Fehlerkarte nie (O3/O4)
      if (budgetUeberschritten) details.budgetUeberschritten = true;
      if (!anhang) fuegeRohFelderBei(details, angabe, params);
      return { content: [{ type: "text", text }], details };
    } catch (e) {
      return karteFehler(angabe, "interner Fehler: " + msg(e), null, mode === "pull" ? "pull" : "karte");
    }
  }

  function anhangDatei(angabe) {
    const ordnerRoh = typeof deps.anhangOrdner === "string" && deps.anhangOrdner ? deps.anhangOrdner : ANHANG_ORDNER;
    const nein = (grund, anzeige) => ({ ok: false, grund, anzeige });
    if (angabe.includes("\u0000") || angabe.length > 4096) return nein(ANHANG_NUR);
    let roh = angabe.replace(/^file:\/\//i, "").replace(/^anhang:/i, "");
    if (roh === "~" || roh.startsWith("~/")) roh = path.join(os.homedir(), roh.slice(1));
    const kandidat = path.isAbsolute(roh) ? roh : path.join(ordnerRoh, roh);
    let ordner;
    let echt;
    try { ordner = fs.realpathSync(ordnerRoh); } catch { return nein("pdf: Anhangordner fehlt (~/.openclaw/media/inbound)"); }
    try { echt = fs.realpathSync(kandidat); } catch {
      // "nicht gefunden" nur, wenn der echte Elternordner im Anhangordner liegt (kein Existenz-Orakel ueber Symlink-Ordner)
      let eltern = null;
      try { eltern = fs.realpathSync(path.dirname(kandidat)); } catch { /* fehlt */ }
      return eltern && (eltern === ordner || eltern.startsWith(ordner + path.sep)) ? nein("pdf: Anhang nicht gefunden", "anhang:" + path.basename(kandidat)) : nein(ANHANG_NUR);
    }
    if (!echt.startsWith(ordner + path.sep)) return nein(ANHANG_NUR);
    const name = path.basename(echt);
    const anzeige = "anhang:" + name;
    const typ = /\.pdf$/i.test(name) ? "pdf" : /\.docx$/i.test(name) ? "docx" : null;
    if (!typ) return nein("pdf: Anhang ist kein PDF/DOCX", anzeige);
    // ein Dateideskriptor fuer Pruefung und Lesen (kein Tausch zwischen stat und read; FIFO blockiert nicht)
    let fd;
    try { fd = fs.openSync(echt, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch { return nein("pdf: Anhang nicht gefunden", anzeige); }
    let bytes;
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return nein("pdf: Anhang nicht gefunden", anzeige);
      if (st.size > DOK_MAX_BYTES) return nein("pdf: Anhang zu gross (ueber 32 MB)", anzeige);
      bytes = dfs.readFileSync(fd);
    } catch { return nein("pdf: Anhang nicht lesbar", anzeige); } finally { try { fs.closeSync(fd); } catch { /* egal */ } }
    const kopf = bytes.subarray(0, 5).toString("latin1");
    if (typ === "pdf" ? !kopf.startsWith("%PDF") : !kopf.startsWith("PK")) return nein("pdf: Anhang ist kein PDF/DOCX", anzeige);
    return { ok: true, datei: echt, typ, bytes, anzeige };
  }

  async function pullAusfuehren(url) {
    const laufend = speicherJobs.get(url); // x10: Hintergrund-Speicherung eines Crawls abwarten
    if (laufend) await laufend;
    const pfad = storePfad(url);
    // H3: Store-Treffer mit gespeichertem Block; alter Eintrag ohne Block bleibt lokal (Review H3: kein neuer Zielkontakt).
    const storeBlock = mitschnitt() ? gespeicherteHerkunft(url) : null;
    if (dfs.existsSync(pfad)) {
      if (storeBlock) merkeCacheTreffer(storeBlock);
      else ohneBlockAlt();
      const text = dfs.readFileSync(pfad, "utf8");
      return {
        content: [{ type: "text", text }],
        details: { ok: true, mode: "pull", url: anzeigenUrl(url), cached: true, tokens: zaehleSicher(text), storePath: pfad },
      };
    }
    const gef = await fetchHtml(url, uaOpts);
    // M4: abgelehntes fetchHtml-Ziel ohne endlichen status (siehe baueKartenAntwort)
    // wird im pull-Pfad zur Fehlerkarte mit grund statt in den Extraktor zu laufen.
    if (gef && gef.ok === false && !Number.isFinite(Number(gef.status))) {
      return karteFehler(url, "fetch: " + String(gef.grund || "abgelehnt"), null, "pull");
    }
    // v0.2.0 (fix 1): Abweisung mit Status und HTTP >= 400 wie im Kartenpfad melden,
    // statt den Extraktor mit leerem/fehlendem HTML zu starten.
    if (gef && gef.ok === false && gef.grund !== "http") return abweisungsKarte(url, gef, "pull");
    if (gef && Number.isFinite(Number(gef.status)) && Number(gef.status) >= 400) {
      const roh = typeof gef.body === "string" ? gef.body : typeof gef.html === "string" ? gef.html : null;
      return karteFehler(url, "HTTP-Status " + Math.trunc(Number(gef.status)), roh, "pull");
    }
    let ex;
    try { ex = normalisiereExtract(await extract(gef.html, url)); }
    catch (e) { return karteFehler(url, "Extraktor: " + msg(e), gef.html, "pull"); }
    const info = speichere(url, ex); // darf werfen -> ausfuehren faengt fail-open ab
    merkeHerkunft(url, endpunktVon(gef, url), rohVon(gef)); // H3
    return {
      content: [{ type: "text", text: info.text }],
      details: {
        ok: true,
        mode: "pull",
        url: anzeigenUrl(url),
        cached: false,
        tokens: zaehleSicher(info.text),
        status: typeof gef.status === "number" ? gef.status : null,
        storePath: info.pfad,
      },
    };
  }

  async function loesche(eingabe) {
    const details = { ok: true, mode: "delete", cached: false, geloescht: false, dateien: 0 };
    const antwort = (status) => ({
      content: [{ type: "text", text: ["Weblese-Loeschung", status, `Geloescht: ${details.dateien} Dateien`].join("\n") }],
      details,
    });
    try {
      // 1) Schluessel bestimmen (Nagel 1): exakt 16 Hex-Zeichen -> direktes sha16.
      let key = null;
      let quellText = null;
      if (typeof eingabe === "string" && /^sitzung:/i.test(eingabe.trim())) {
        // M7: delete "sitzung:<host>" loescht den Cookie-Krug dieses Hosts.
        const host = eingabe.trim().slice("sitzung:".length).trim();
        const p = host ? sitzungPfad(host) : null;
        if (p && dfs.existsSync(p)) {
          dfs.rmSync(p, { force: true });
          details.geloescht = true;
          details.dateien = 1;
          return antwort(`Sitzung ${host} geloescht.`);
        }
        details.grund = "kein-eintrag";
        return antwort("Keine Sitzung fuer diesen Host - nichts geloescht.");
      }
      if (typeof eingabe === "string") {
        const s = eingabe.trim();
        if (/^[0-9a-fA-F]{16}$/.test(s)) key = s.toLowerCase();
        else if (s.length > 0) {
          quellText = s; // volle URL (oder ein beliebiger Text) -> sha16 davon
          key = sha16(s);
        }
      }
      if (!key) {
        // Unformes Eingaben (Objekt, Zahl, leer, Nicht-Hex-Kurztext): kein Schluessel,
        // wird nichts angefasst - geloescht:false statt Werfen (Nagel 'wirft nie').
        details.grund = "kein-eintrag";
        return antwort("Eingabe ist weder eine URL noch ein 16-stelliger sha16 - nichts geloescht.");
      }
      details.sha16 = key;
      if (quellText) details.url = anzeigenUrl(quellText);
      // 2) Dateien entfernen; nur tatsaechlich vorhandene und entfernte zaehlen in dateien.
      const weg = (pfad) => {
        try {
          if (!dfs.existsSync(pfad)) return;
          dfs.rmSync(pfad, { force: true });
          details.dateien += 1;
        } catch {
          /* schon weg oder nicht entfernbar: zaehlt nicht, wirft nicht */
        }
      };
      weg(path.join(stateDir, "store", key + ".md"));
      weg(path.join(stateDir, "cache", key + ".json"));
      weg(path.join(stateDir, "crawl", key + ".json")); // M7: Crawl-Gedaechtnis gehoert zum Eintrag
      weg(path.join(stateDir, "store", key + ".roh")); // H3: Rohkopie und Herkunftsblock gehoeren zum Eintrag
      weg(path.join(stateDir, "store", key + ".herkunft.json"));
      // M6.1/F-1 (Review 19.11., Notiz F-1): auf dem Dokumentpfad haengen ausserdem
      // cache/<key>.dok.json und die referenzierte pdfs/<bytesDatei> am Schluessel -
      // ohne sie waere die Karte nach delete: aus dem Dok-Cache rehydrierbar. Die
      // Byte-Datei wird nur ueber den im Entry gespeicherten, formsauberen Namen
      // angefasst (kein Pfad aus dem JSON). Geteilte Bytes (zwei Angaben, eine Datei)
      // loescht der erste Treffer mit - best effort, der Store ist entbehrlich.
      let dokByteDatei = null;
      try {
        const dokPfad = path.join(stateDir, "cache", key + ".dok.json");
        if (dfs.existsSync(dokPfad)) {
          const j = JSON.parse(dfs.readFileSync(dokPfad, "utf8"));
          if (j && typeof j === "object" && typeof j.bytesDatei === "string"
              && /^[0-9a-f]{16}\.(pdf|docx)$/i.test(j.bytesDatei)) {
            dokByteDatei = path.join(stateDir, "pdfs", j.bytesDatei);
          }
        }
      } catch {
        /* Dok-Cache entbehrlich: es faellt nur die .dok.json selbst weg */
      }
      weg(path.join(stateDir, "cache", key + ".dok.json"));
      if (dokByteDatei) weg(dokByteDatei);
      // 3) Ein Durchlauf unter stateDir: original-*.json dieser URL + alle index*.jsonl.
      const originale = [];
      const indexPfade = [];
      try {
        const lauf = (ordner) => {
          for (const e of dfs.readdirSync(ordner, { withFileTypes: true })) {
            const p = path.join(ordner, e.name);
            if (e.isDirectory()) lauf(p);
            else if (e.isFile() && /^original-.*\.json$/i.test(e.name)) originale.push(p);
            else if (e.isFile() && /^index.*\.jsonl$/i.test(e.name)) indexPfade.push(p);
          }
        };
        if (dfs.existsSync(stateDir)) lauf(stateDir);
      } catch {
        /* Original-/Index-Liste ist entbehrlich (best effort) */
      }
      for (const p of originale) {
        let gehoertHierher = false;
        try {
          const j = JSON.parse(dfs.readFileSync(p, "utf8"));
          const u = j && typeof j === "object" && typeof j.url === "string" ? j.url : null;
          gehoertHierher = !!u && sha16(u) === key;
        } catch {
          gehoertHierher = false; // unlesbares original bleibt stehen (kein Nebenbefund)
        }
        if (gehoertHierher) weg(p);
      }
      let indexTreffer = 0;
      for (const p of indexPfade) {
        try {
          const zeilen = dfs.readFileSync(p, "utf8").split("\n").filter((z) => z.trim().length > 0);
          const behalten = [];
          for (const z of zeilen) {
            let behaltenZeile = true;
            try {
              const r = JSON.parse(z);
              const rKey = r && typeof r.sha16 === "string" ? r.sha16 : null;
              const ausPfad =
                r && typeof r.storePath === "string" && r.storePath
                  ? path.basename(r.storePath).replace(/\.md$/i, "")
                  : null;
              behaltenZeile = rKey !== key && ausPfad !== key;
            } catch {
              behaltenZeile = true; // Muellzeile: unangetastet stehen lassen (Toleranzvertrag)
            }
            if (behaltenZeile) behalten.push(z);
            else indexTreffer += 1;
          }
          if (behalten.length === 0) dfs.rmSync(p, { force: true });
          else dfs.writeFileSync(p, behalten.join("\n") + "\n", "utf8");
        } catch {
        }
      }
      details.geloescht = details.dateien > 0 || indexTreffer > 0; // M5.1/N1
      if (!details.geloescht) details.grund = "kein-eintrag";
      return antwort(
        details.geloescht
          ? (quellText ? "Eintrag fuer " + anzeigenUrl(quellText) : "Eintrag fuer sha16 " + key) + " entfernt (store/cache/originale/index)."
          : "Kein Eintrag fuer diesen Schluessel gefunden - nichts geloescht."
      );
    } catch (e) {
      // wirft nie nach aussen: der Loeschbefehl ist best effort wie der Store selbst
      details.geloescht = false;
      if (!details.grund) details.grund = "interner Fehler: " + msg(e);
      return antwort("Loeschung abgebrochen (" + details.grund + ").");
    }
  }

  /** Ein-/Ausgabe-Vertrag: {content:[{type:"text",text}], details}; wirft nie nach aussen. */
  // ---------- M6.3: Suchpfad search: (Treffer + Karten in EINEM Aufruf) ----------
  // Vertrag (test/m63-search.test.mjs, S-V1..S-V7; Abnahmedaten eingefroren in
  // test/fixtures/m6/): keylose DuckDuckGo-HTML-SERP, organische result__a-Treffer in
  // Dokumentreihenfolge (Advertising y.js/ad_domain= faellt raus), k=1..5 Default 3
  // (Klemmung wie leseBudget), jede Trefferseite ueber den normalen Kartenpfad
  // (baueKartenAntwort, deps-Zahler wie im url-Pfad), Gesamtkappe = 2x Kartenbudget
  // (sonden-serp.json gesamtkappeFaktor). Genau EIN SERP-Abruf + genau k Trefferabrufe.
  const SERP_BASIS = "https://html.duckduckgo.com/html/?q=";
  const SERP_ZUCKER = ["duckduckgo.com/y.js", "ad_domain="];
  function leseK(params) {
    const v = params.k;
    if (ungesetzt(v) || Number(v) === 0) return 3; // v0.2.0 fix 5: leer/0 = Standard
    return Math.min(5, Math.max(1, Math.floor(Number(v))));
  }
  const entitaetEntwerten = (s) => String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  /** Ziel-Decodierung eines DDG-Umleitungs-Ankers; null ausser halb http(s) oder bei
   *  Advertising-Zucker (y.js/ad_domain= nach Entwertung). */
  const serpZiel = (href) => {
    const entw = entitaetEntwerten(href);
    // M6.4/N3 (Ruecklage M6.3-Review): der Werbe-Filter sitzt auch am AUSSEN-href -
    // zeigt der Anker selbst auf y.js/ad_domain=, faellt der Eintrag raus, auch wenn
    // das uddg-Ziel sauber aussieht.
    if (SERP_ZUCKER.some((z) => entw.includes(z))) return null;
    const m = /[?&]uddg=([^&"]+)/.exec(entw);
    if (!m) return null;
    let ziel;
    try { ziel = decodeURIComponent(m[1]); }
    catch { return null; }
    if (!/^https?:\/\//i.test(ziel)) return null;
    if (SERP_ZUCKER.some((z) => ziel.includes(z))) return null;
    return ziel;
  };
  const textSaubern = (s) => entitaetEntwerten(String(s).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  /** Organische result__a-Treffer in Dokumentreihenfolge, Snippets ueber die
   *  result__snippet-Anker mit demselben Decodier-Ziel. */
  function serpTreffer(html) {
    const snippetMap = new Map();
    const snRe = /<a[^>]*class="result__snippet"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let sm;
    while ((sm = snRe.exec(html)) !== null) {
      const z = serpZiel(sm[1]);
      if (z && !snippetMap.has(z)) snippetMap.set(z, textSaubern(sm[2]));
    }
    const out = [];
    const gesehen = new Set();
    const aRe = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let am;
    while ((am = aRe.exec(html)) !== null) {
      const url = serpZiel(am[1]);
      if (!url || gesehen.has(url)) continue;
      gesehen.add(url);
      out.push({ url, titel: textSaubern(am[2]), snippet: snippetMap.get(url) || "" });
    }
    return out;
  }

  // M26: Ausweich-SERP DuckDuckGo-Lite (gleicher Index, schlichteres Markup).
  const SERP_LITE = "https://lite.duckduckgo.com/lite/?q=";
  /** M26: Lite-Ziel - Umleitung //duckduckgo.com/l/?uddg=... oder direkte http(s)-Adresse; Werbung faellt heraus. */
  const liteZiel = (href) => {
    const entw = entitaetEntwerten(href);
    if (SERP_ZUCKER.some((z) => entw.includes(z))) return null;
    if (/[?&]uddg=/.test(entw)) return serpZiel(entw);
    if (!/^https?:\/\//i.test(entw) || /^https?:\/\/([a-z0-9-]+\.)?duckduckgo\.com\//i.test(entw)) return null;
    return entw;
  };
  /** M26: Treffer der Lite-SERP (Anker class result-link, Snippets class result-snippet in derselben Reihenfolge). */
  function serpTrefferLite(html) {
    const anker = [];
    const aRe = /<a\b([^>]*class=["']result-link["'][^>]*)>([\s\S]*?)<\/a>/gi;
    let am;
    while ((am = aRe.exec(html)) !== null) {
      const h = /href\s*=\s*["']([^"']+)["']/i.exec(am[1]);
      anker.push({ pos: am.index, href: h ? h[1] : "", titel: textSaubern(am[2]) });
    }
    const snips = [];
    const sRe = /<td\b[^>]*class=["']result-snippet["'][^>]*>([\s\S]*?)<\/td>/gi;
    let sm;
    while ((sm = sRe.exec(html)) !== null) snips.push({ pos: sm.index, text: textSaubern(sm[1]) });
    const out = [];
    const gesehen = new Set();
    anker.forEach((a, i) => {
      const url = liteZiel(a.href);
      if (!url || gesehen.has(url)) return;
      gesehen.add(url);
      const naechster = i + 1 < anker.length ? anker[i + 1].pos : Infinity;
      const sn = snips.find((x) => x.pos > a.pos && x.pos < naechster);
      out.push({ url, titel: a.titel, snippet: sn ? sn.text : "" });
    });
    return out;
  }

  // M29 (Versuch): Bing-SERP als zweite Quelle (Treffer ueber ck/a-Weiterleitungen, Ziel base64url in u=a1...).
  const SERP_BING = "https://www.bing.com/search?q=";
  function bingZiel(href) {
    const h = entitaetEntwerten(href);
    const m = /[?&]u=a1([A-Za-z0-9_-]+)/.exec(h);
    let ziel = h;
    if (m) { try { ziel = Buffer.from(m[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); } catch { return null; } }
    if (!/^https?:\/\//i.test(ziel) || /^https?:\/\/([a-z0-9-]+\.)*(bing|microsoft|msn)\.com(?:[\/?#:]|$)/i.test(ziel)) return null;
    return ziel;
  }
  function serpTrefferBing(html) {
    const out = [];
    const gesehen = new Set();
    const re = /<li class="b_algo"/g;
    let m;
    while ((m = re.exec(html)) !== null) {
      const seg = html.slice(m.index, m.index + 6000);
      const a = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(seg);
      if (!a) continue;
      const url = bingZiel(a[1]);
      if (!url || gesehen.has(url)) continue;
      gesehen.add(url);
      const sn = /<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/.exec(seg) || /<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/.exec(seg);
      out.push({ url, titel: textSaubern(a[2]), snippet: sn ? textSaubern(sn[1]).replace(/^(?:Vor \d+ \w+|\d+\.\s*\w+\.?\s*\d{4})\s*\u00b7\s*/, "") : "" });
    }
    return out;
  }
  /** M29: zwei Trefferlisten reissverschlussartig zusammenfuehren (Rang 1 A, Rang 1 B, ...), doppelte URLs einmal. */
  function trefferMischen(a, b) {
    const norm = (u) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "").toLowerCase();
    const gesehen = new Set();
    const out = [];
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      for (const t of [a[i], b[i]]) {
        if (!t) continue;
        const k = norm(t.url);
        if (gesehen.has(k)) continue;
        gesehen.add(k);
        out.push(t);
      }
    }
    return out;
  }

  function leseGesamtKappe(params, kartenBudget) {
    const v = params.gesamtKappe;
    if (ungesetzt(v) || Number(v) === 0) return 2 * kartenBudget; // v0.2.0 fix 5: leer/0 = Standard
    return Math.min(4 * kartenBudget, Math.max(kartenBudget, Math.floor(Number(v))));
  }

  /** M9.3: passive Suche - Titel, Adresse und Snippet je Treffer aus der SERP, kein Abruf eines Treffers. */
  async function trefferListe(query, kAnz, treffer, hinweis) {
    const zeilen = treffer.map((t, i) => `${i + 1}. ${t.titel}\n   ${t.url}` + (t.snippet ? `\n   ${t.snippet}` : ""));
    const text = [`Suchtreffer zu "${query}" (passiv: Treffer nicht abgerufen)`, ...zeilen].join("\n");
    let tokens = 0;
    try { const n = Number(await tokenCount(text)); if (Number.isFinite(n)) tokens = n; } catch {}
    const details = { ok: true, mode: "karte", cached: false, tokens, kontakt: "passiv", such: { query, k: kAnz, treffer, karten: [] } };
    if (hinweis) details.hinweis = hinweis;
    return { content: [{ type: "text", text }], details };
  }

  /** M37: Suche mit Vermerk der ausgefallenen Quellen (details.such.ausfaelle, nur mit den neuen Schaltern). */
  async function suchAusfuehren(params) {
    const ausfaelle = [];
    const erg = await suchLauf(params, ausfaelle);
    if (ausfaelle.length && (kfg.searxngUrl || kfg.suchePruefung) && erg && erg.details) erg.details.such = { ...(erg.details.such || { query: String(params.search).trim() }), ausfaelle };
    return erg;
  }
  /** M37 Trefferpruefung: Liste einer Zusatzquelle, gefiltert; [] und ein Vermerk, wenn sie nichts Brauchbares hat. */
  function zusatzTreffer(quelle, query, liste, grund, ausfaelle) {
    const gut = liste.length && kfg.suchePruefung === true ? passendeTreffer(query, liste) : liste;
    if (!gut || !gut.length) ausfaelle.push({ quelle, grund: gut ? grund : "treffer-passen-nicht" });
    return gut || [];
  }
  async function suchLauf(paramsEin, ausfaelle) {
    let params = paramsEin; // M31: frage kann aus der Suchanfrage abgeleitet werden
    const query = typeof params.search === "string" ? params.search.trim() : "";
    if (!query) return karteFehler("", "keine query uebergeben (search)", null, "karte");
    const kAnz = leseK(params);
    const serpUrl = SERP_BASIS + encodeURIComponent(query);
    // S-V2: ein SERP-Abruf ueber deps.fetchHtml, UA im zweiten deps-Parameter
    // (uaOpts-Muster); keylos - die SERP-URL traegt keinen Api-Key-/Token-Parameter.
    // M9.2: die DDG-SERP ist passiv (Entscheidung) und laeuft ueber Node mit Profil. Audit T3: deps.suchTransport "chrome"
    // (eigenstaendige Fassung) nimmt den Zieltransport - Chrome-Kopfzeilen mit dem TLS-Abdruck von Node sind selten.
    const serpOpts = { fetchImpl: deps.fetchImpl, lookup: deps.lookup, userAgent: effektiverUserAgent(uaEigen), dnsPin: kfg.dnsPin, land: uaOpts.land, ...suchWeg };
    const sxArt = kfg.searxngUrl ? kfg.sucheSearxng : null;
    // immer eine neue Tunnelfrage: die Instanz fragt selbst weiter, ihr Weg ist von hier nicht zu sehen
    const konto = AUFRUF.getStore();
    const tunnelNeu = () => tunnelGrund(konto, true, true);
    const fragSearxng = async () => {
      const stopp = new AbortController(); // Tunnel weg: der laufende Abruf endet sofort (abriss)
      const abbruch = () => stopp.abort();
      if (konto && konto.beiAbriss) konto.beiAbriss.add(abbruch);
      let r;
      try {
        r = await sucheSearxng(query, { url: kfg.searxngUrl, lookup: deps.lookup, abruf: deps.searxngAbruf, tunnel: tunnelNeu, signal: stopp.signal });
        if (stopp.signal.aborted) r = { grund: (await tunnelNeu()) || "searxng netz" };
      } catch { r = { grund: "searxng netz" }; } finally { if (konto && konto.beiAbriss) konto.beiAbriss.delete(abbruch); }
      return zusatzTreffer("searxng", query, r.treffer || [], r.grund, ausfaelle);
    };
    let sx = sxArt === "zuerst" ? await fragSearxng() : [];
    const sxDazu = sxArt === "dazu" ? fragSearxng() : null;
    const ohneDdg = sx.length > 0;
    let serp = ohneDdg ? { ok: true, status: 200, html: "", ddgFehl: true } : await fetchHtml(serpUrl, mitSparen(serpOpts, params));
    // M32: ein Netzfehler der SERP (Live-Befund nach Neustart: "fetch: netz" an allen Suchseiten) - einmal nach 800 ms erneut
    if (kfg.sucheBreit === true && serp && serp.ok === false && !Number.isFinite(Number(serp.status)) && /^(netz|zeit)/.test(String(serp.grund || ""))) {
      await sleep(800);
      serp = await fetchHtml(serpUrl, mitSparen(serpOpts, params));
    }
    let quelle = "ddg-html";
    let lite = null;
    const serpFehl = (s) => !s || s.ok === false || Number(s.status) >= 400 || typeof s.html !== "string";
    if (kfg.sucheRecherche === true && !ohneDdg) {
      // M26: Ausweich-SERP DuckDuckGo-Lite, wenn die HTML-SERP scheitert oder keinen organischen Treffer hat.
      if (serpFehl(serp) || serpTreffer(serp.html).length === 0) {
        const liteUrl = SERP_LITE + encodeURIComponent(query);
        const l = await fetchHtml(liteUrl, mitSparen(serpOpts, params));
        const lt = serpFehl(l) ? [] : serpTrefferLite(l.html);
        if (lt.length) {
          lite = lt;
          serp = l;
          quelle = "ddg-lite";
        }
      }
    }
    // M29: mit Bing (an oder als Ausweich) fuehrt eine gescheiterte DuckDuckGo-SERP nicht sofort zur Fehlerkarte
    const ddgFehl = !lite && serpFehl(serp);
    const ddgSerp = serp;
    let alle = lite || (ddgFehl ? [] : serpTreffer(serp.html));
    if (!ohneDdg && !alle.length) {
      const st = Number(serp && serp.status);
      ausfaelle.push({ quelle: "ddg", grund: serp && serp.ok === false && serp.grund ? String(serp.grund).slice(0, 120) : ddgFehl && Number.isFinite(st) ? "HTTP-Status " + st : "ohne Treffer" });
    }
    // M37: eigene SearXNG-Instanz - dazu (nach Rang verschmolzen), zuerst oder als Ausweich
    if (sxDazu) sx = await sxDazu;
    else if (sxArt === "ausweich" && !alle.length) sx = await fragSearxng();
    if (sx.length) {
      quelle = alle.length ? quelle + "+searxng" : "searxng";
      alle = alle.length ? trefferVerschmelzen(alle, sx) : sx;
    }
    if (ddgFehl && (sx.length || kfg.sucheBing === true || kfg.sucheBingAusweich === true)) serp = { ok: true, status: 200, html: "", ddgFehl: true };
    if (!lite && (!serp || (serp.ok === false && !Number.isFinite(Number(serp.status))))) {
      return karteFehler(serpUrl, "SERP fetch: " + String((serp && serp.grund) || "abgelehnt"), null, "karte");
    }
    if (Number.isFinite(Number(serp.status)) && Number(serp.status) >= 400) {
      return karteFehler(serpUrl, "SERP HTTP-Status " + Math.trunc(Number(serp.status)), typeof serp.html === "string" ? serp.html : null, "karte");
    }
    if (typeof serp.html !== "string") return karteFehler(serpUrl, "SERP ohne HTML", null, "karte");
    if (kfg.sucheBing === true || (kfg.sucheBingAusweich === true && alle.length === 0)) {
      // M29 (Versuch): Bing dazu, im Wechsel mit DuckDuckGo
      try {
        const b = await fetchHtml(SERP_BING + encodeURIComponent(query), mitSparen(serpOpts, params));
        // ausweich: nur wenn DuckDuckGo (HTML und Lite) nichts lieferte; dann gilt die Bing-Antwort als SERP
        const bt = zusatzTreffer("bing", query, b && b.ok !== false && typeof b.html === "string" ? serpTrefferBing(b.html) : [], "ohne Treffer", ausfaelle);
        if (bt.length) {
          const ddgLeer = alle.length === 0;
          alle = trefferMischen(alle, bt);
          quelle = ddgLeer ? "bing" : quelle + "+bing";
          if (ddgLeer) serp = b;
          // K1 (H3): eigener Herkunftsblock fuer die Bing-SERP (passiv)
          if (!ddgLeer) merkeHerkunft(SERP_BING + encodeURIComponent(query), endpunktVon(b, SERP_BING + encodeURIComponent(query)), rohVon(b), { stufe: "passiv" });
        }
      } catch { /* Bing entbehrlich */ }
    }
    if (alle.length === 0 && sxArt && ddgFehl && ddgSerp) {
      const st = Number(ddgSerp.status); // M37: der Grund von DuckDuckGo, nicht "ohne Treffer"
      return karteFehler(serpUrl, Number.isFinite(st) && st >= 400 ? "SERP HTTP-Status " + Math.trunc(st) : "SERP fetch: " + String(ddgSerp.grund || "abgelehnt"), null, "karte");
    }
    if (alle.length === 0) return karteFehler(serpUrl, "SERP ohne organische Treffer", serp.html, "karte");
    const mitRecherche = kfg.sucheRecherche === true;
    // M26: Trefferliste - 1..10 Treffer (Standard 8), kein Abruf einer Trefferseite.
    const nurListe = (mitRecherche && params.trefferliste === true) || params[ERSATZ_LISTE] === true;
    const treffer = alle.slice(0, nurListe ? (ungesetzt(params.k) || Number(params.k) === 0 ? 8 : Math.min(10, Math.max(1, Math.floor(Number(params.k))))) : kAnz);
    const serpQuelle = quelle === "ddg-lite" ? SERP_LITE + encodeURIComponent(query) : quelle === "bing" ? SERP_BING + encodeURIComponent(query) : serpUrl;
    if (!serp.ddgFehl || quelle === "bing") merkeHerkunft(serpQuelle, endpunktVon(serp, serpQuelle), rohVon(serp), { stufe: "passiv" }); // H3: die SERP ist passiv
    if (nurListe) {
      const l = await trefferListe(query, treffer.length, treffer);
      l.details.such.quelle = quelle;
      return l;
    }
    // M9.3: ohne Kontaktstufe direkt (kein Opt-in oder kein Tunnel) bleibt die Suche passiv - nur die Trefferliste.
    const aufruf = AUFRUF.getStore();
    if (aufruf && aufruf.direkt !== true) {
      const l = await trefferListe(query, kAnz, treffer, aufruf.hinweis);
      if (mitRecherche) l.details.such.quelle = quelle;
      return l;
    }
    // M31 (Schalter sucheAlsFrage): search ohne frage nimmt die Suchanfrage selbst als frage - Fundstellen statt Karten.
    const alsFrage = mitRecherche && kfg.sucheAlsFrage === true && !(typeof params.frage === "string" && params.frage.trim());
    if (alsFrage) params = { ...params, frage: query, [AUS_QUERY]: true };
    if (mitRecherche && typeof params.frage === "string" && params.frage.trim()) {
      // M29 (Versuch): mit frage bis 8 Treffer lesen (Konfiguration sucheFrageK, Aufruf k bis 8)
      // K1: mit den Werten 3/1 (Standard bis 0.28.0) bleibt die Klemmung 1..5 (eingefrorener Nagel M26-F2); sonst 1..8
      const kMax = kfg.sucheFrageK !== 3 || kfg.sucheParallel !== 1 ? 8 : 5; // 0.29.0: alte Standardwerte 3/1 fest, nicht DEFAULTS
      // M34 (Schalter sucheUmfangWahl): das Modell waehlt den Umfang - knapp (wie vor M32), breit (M32), sehrbreit
      // (8 Treffer, Budget 4000, Kurztexte bis 10 Treffer). Ohne Angabe: die Konfiguration (sucheBreit/sucheBreitRest).
      const umfang = kfg.sucheUmfangWahl === true && ["knapp", "breit", "sehrbreit"].includes(params.umfang) ? params.umfang : null;
      const kStd = umfang === "sehrbreit" ? 8 : kfg.sucheFrageK;
      const kf = ungesetzt(params.k) || Number(params.k) === 0 ? kStd : Math.min(umfang === "sehrbreit" ? 8 : kMax, Math.max(1, Math.floor(Number(params.k))));
      const breitAn = umfang ? umfang !== "knapp" : kfg.sucheBreit === true;
      const restAn = umfang ? umfang === "sehrbreit" : kfg.sucheBreitRest === true;
      return await suchFrage({ ...params, [SUCHE_UMFANG]: { breit: breitAn, budget: umfang === "sehrbreit" ? 4000 : kfg.sucheBreitBudget, umfang } }, query, alle.slice(0, kf), quelle, restAn ? alle.slice(0, 10) : null);
    }
    const kartenBudget = leseBudget(params);
    const gesamtKappe = leseGesamtKappe(params, kartenBudget); // S-V7 Default 2x (sonden-serp.json gesamtkappeFaktor 2); S7: konfigurierbar, Klemmung 1x..4x
    const karten = [];
    const content = [];
    let tokensGesamt = 0;
    for (let i = 0; i < treffer.length; i += 1) {
      // Gleichmaessige Aufteilung der Restkappe auf die restlichen Karten (S5: die
      // engere Kappe drueckt die Summe unter den Referenzlauf; S4: keine Karte faellt
      // deshalb raus - alle k Karten werden gebaut, die Teilbudgets bleiben unter der
      // Restkappe). leseBudget klemmt die Teilbudgets wie ueblich (Unter-/Obergrenze).
      const restlich = treffer.length - i;
      const anteil = Math.floor((gesamtKappe - tokensGesamt) / restlich);
      // M6.4/N2 (Ruecklage M6.3-Review, test/m64-ruecklage.test.mjs R1): harte Kappe
      // statt Weichkappe k*200 - das Teilbudget wird hart durchgereicht
      // (opts.budgetHart), es klemmt NICHT mehr am leseBudget-Minimum 200; die
      // Zitaten-Zahl darf bis auf null sinken (Kopf bleibt), damit alle k Karten
      // gebaut werden und die Summe unter der Kappe bleibt (S4/S5/S7 unveraendert).
      const eff = Math.max(0, Math.min(kartenBudget, anteil, gesamtKappe - tokensGesamt));
      const { gef, rateLimit } = await holeMitWarten(treffer[i].url, mitSparen(uaOpts, params)); // M9.3
      const mz = mitschnitt();
      const vorher = mz ? mz.bloecke.length : 0;
      const card = rateLimit !== undefined
        ? karteFehler(treffer[i].url, rateLimit, typeof gef.html === "string" ? gef.html : null, "karte")
        : await baueKartenAntwort(treffer[i].url, { ...params, budget: eff, query: typeof params.query === "string" ? params.query : query }, gef, { budgetHart: eff });
      const tokens = Number(card && card.details && card.details.tokens);
      const t = Number.isFinite(tokens) ? tokens : 0;
      tokensGesamt += t;
      karten.push(mz ? { url: treffer[i].url, tokens: t, herkunft: mz.bloecke.slice(vorher) } : { url: treffer[i].url, tokens: t }); // H3: Block je Trefferkarte
      if (Array.isArray(card.content)) content.push(...card.content);
    }
    const details = {
      ok: true,
      mode: "karte",
      cached: false,
      tokens: tokensGesamt,
      budget: kartenBudget,
      such: { query, k: kAnz, treffer, karten, tokensGesamt, gesamtKappe, ...(mitRecherche ? { quelle } : {}) },
    };
    return { content, details };
  }

  /**
   * M26: Suche mit Frage - die Trefferseiten laufen durch den Kartenpfad (fuellt Store und Volltext), die Antwort sind
   * die besten woertlichen Fundstellen ueber alle gelesenen Treffer wie beim Frage-Crawl. Gescheiterte Seiten fallen
   * still heraus; scheitern alle, kommt eine Fehlerkarte.
   */
  async function suchFrage(params, query, treffer, quelle, alleTreffer = null) {
    rangVorwaermen(kfg);
    const gelesen = [];
    const nurVolltext = new Set(); // K2: aus dem Volltext gerettete Seiten - nie Store-Absaetze eines frueheren Abrufs
    const gruende = [];
    // M29 (Versuch): Trefferseiten gleichzeitig holen (hoechstens sucheParallel), ausgewertet in Trefferreihenfolge.
    const holen = treffer.map(() => null);
    let naechster = 0;
    const arbeiter = async () => { while (naechster < treffer.length) { const i = naechster++; holen[i] = await holeMitWarten(treffer[i].url, mitSparen(uaOpts, params)).catch((e) => { if (kfg.sucheParallel <= 1) throw e; return { gef: { ok: false, grund: String(e) }, rateLimit: undefined }; }); } }; // K1: seriell wie vorher (Fehler nach aussen)
    await Promise.all(Array.from({ length: Math.max(1, Math.min(kfg.sucheParallel, treffer.length)) }, arbeiter));
    for (const [ti, t] of treffer.entries()) {
      const { gef, rateLimit } = holen[ti];
      if (rateLimit !== undefined) { gruende.push(rateLimit); continue; }
      // M26 K: Bot-Sperre mit Status 200 faellt heraus (wie im Kartenweg). Gescheiterte Seiten zaehlen nie, ihr
      // (ggf. alter) Volltext bleibt also ungenutzt; fremde Eintraege werden nicht geloescht (gleichzeitige Aufrufe).
      const sperre = sperrGrund(gef);
      if (sperre !== null) { gruende.push(String(sperre)); continue; }
      const card = await baueKartenAntwort(t.url, { ...params, budget: KAPPE_KARTEN_MINIMUM, [SUCHE_FRAGE]: true }, gef, { budgetHart: KAPPE_KARTEN_MINIMUM });
      // llms.txt-Rettung beschreibt die Site, nicht die Seite: eine gerettete Karte zaehlt als gescheitert.
      const ok = card && card.details && card.details.rettung !== true && (card.details.ok !== false || (frageRettbar(card) && frageVolltexte.has(t.url)));
      if (ok) { gelesen.push(t.url); if (card.details.ok === false) nurVolltext.add(t.url); }
      else gruende.push(String((card && card.details && card.details.grund) || "unbekannt"));
    }
    const such = { query, k: treffer.length, treffer, quelle };
    if (!gelesen.length) {
      const f = karteFehler(quelle === "searxng" ? "" : (quelle === "ddg-lite" ? SERP_LITE : SERP_BASIS) + encodeURIComponent(query), "keine Trefferseite lesbar (" + gruende.join("; ") + ")", null, "karte");
      f.details.such = such;
      return f;
    }
    // Ohne Fundstelle faellt die Antwort auf die Trefferliste zurueck (Titel, URL, Snippet) statt auf eine leere Karte.
    const liste = treffer.map((t, i) => (i + 1) + ". " + t.titel + "\n   " + t.url + (t.snippet ? "\n   " + t.snippet : "")).join("\n");
    const erg = { content: [{ type: "text", text: liste }], details: { ok: true, mode: "karte", cached: false, map: gelesen.map((url) => ({ url })), such } };
    return frageAntwort({ ...params, crawl: gelesen[0], [NUR_VOLLTEXT]: nurVolltext, ...((params[SUCHE_UMFANG] ? params[SUCHE_UMFANG].breit : kfg.sucheBreit === true) ? { [SUCHE_BREIT]: alleTreffer || treffer } : {}) }, erg);
  }

  // ---------- M6.4: Crawl-Pfad crawl: (same-origin BFS + Map) ----------
  // Vertrag (test/m64-crawl.test.mjs C-V1..C-V6; Abnahmedaten eingefroren in
  // test/fixtures/m6/sonden-crawl.json, sha256 95295a22, Elternarbeit 21.11.2026):
  // Start-URL same-origin hart, BFS in Entdeckungsreihenfolge, tiefe 0..2 Default 2,
  // maxSeiten 1..12 Default 12 (Klemmung wie leseBudget, Muell -> Default),
  // pfadErlaubt/pfadBlockiert als Substring-Listen gegen den relativen Pfad (Startseite
  // IMMER dabei - sonden-hinweise), Link-Ausschluss: fremder Ursprung, Nicht-.html,
  // mailto:, reine Anker. Sequenzieller Abruf; deps.sleep ZWISCHEN den Abrufen nur bei
  // bestellter Pause (crawlPauseMs > 0, M6.4.1; nie vor dem ersten - C-V3). Jede Seite
  // laeuft durch denselben
  // Kartenpfad (baueKartenAnswer mit opts.budgetHart wie der search:-Pfad, N2).
  // Harte Gesamtkappe (C-V5): Default 3x Kartenbudget (sonden-grenzen
  // gesamtkappeFaktor 3), Klemmung 1x..4x, 0/null/Muell -> Default (A4); reicht die
  // Restkappe fuer die kleinste Karte (200 = leseBudget-Untergrenze) nicht, bricht der
  // Lauf mit crawl.abgebrochen 'kappe' ab - NIE eine Karte ueber die Restkappe.
  // N4 (Ruecklage M6.3-Review, Nagel C7): pruefeUrl sitzt werkzeug-seitig VOR jedem
  // deps-Abruf - auch ein injiziertes deps kann den Loopback-Guard nicht umgehen.
  const KAPPE_KARTEN_MINIMUM = 200; // leseBudget-Untergrenze: kleinere Restkappe = keine Karte mehr
  const PAUSE_MAX_MS = 5000; // Klemmung wie INT_RANGES.crawlPauseMs (Parameterpfad)
  const JITTER_PROZENT = 0.2; // Aufschlag oben auf die bestellte Basis
  function lesePauseMs(params) {
    const v = params.crawlPauseMs;
    if (v === undefined || v === null) return kfg.crawlPauseMs; // kein Parameter -> cfg-Default
    if (typeof v === "boolean" || !Number.isFinite(Number(v))) return kfg.crawlPauseMs; // Muell -> Default
    return Math.min(PAUSE_MAX_MS, Math.max(0, Math.floor(Number(v))));
  }

  function leseTiefe(params) {
    const v = params.tiefe;
    if (ungesetzt(v)) return 2; // v0.2.0 fix 5: leer = Standard; 0 bleibt 0 (nur Startseite)
    return Math.min(2, Math.max(0, Math.floor(Number(v))));
  }
  function leseMaxSeiten(params) {
    const v = params.maxSeiten;
    if (ungesetzt(v) || Number(v) === 0) return 12; // v0.2.0 fix 5: leer/0 = Standard
    return Math.min(12, Math.max(1, Math.floor(Number(v))));
  }
  /** Crawl-Gesamtkappe (C10, A4): Default 3x Kartenbudget; 0/null/Muell fallen auf den
   *  Default zurueck; positive Zahlen klemmen auf 1x..4x (Muster S7 + leseBudget). */
  function leseGesamtKappeCrawl(params, kartenBudget) {
    const v = params.gesamtKappe;
    if (ungesetzt(v)) return 3 * kartenBudget; // v0.2.0 fix 5: leer = Standard
    if (Number(v) <= 0) return 3 * kartenBudget; // A4: 0 faellt auf den Default, nicht auf 1x
    return Math.min(4 * kartenBudget, Math.max(kartenBudget, Math.floor(Number(v))));
  }
  function listeZeichen(wert) {
    return Array.isArray(wert) ? wert.filter((x) => typeof x === "string" && x.length > 0) : [];
  }
  /** <a href> einer Seite -> normalisierte Kandidaten-URLs in Dokumentreihenfolge
   *  (origin + pathname, Query/Fragment abgeschnitten). Ausgeschlossen: reine Anker,
   *  Nicht-http(s) (mailto: und Co.), fremder Ursprung (same-origin hart), Nicht-.html. */
  function kandidatenAusHtml(html, basis, ursprung) {
    const out = new Set();
    // <a\b[^>]*href="([^"]*)"[^>]*>: das letzte href=" vor dem naechsten ">" (Audit S12: ohne Rueckverfolgen)
    const ganz = String(html || "");
    const re = /<a\b/gi;
    const naechstesGt = naechste(ganz, ">");
    const naechstesHref = naechsterTreffer(ganz, /href="/gi);
    while (re.exec(ganz) !== null) {
      const ab = re.lastIndex;
      const g = naechstesGt(ab);
      if (g < 0) break;
      let h = -1;
      for (let x = naechstesHref(ab); x && x.index < g; x = naechstesHref(x.index + 1)) h = x.index + 6;
      if (h < 0) { re.lastIndex = g; continue; }
      const zu = ganz.indexOf('"', h);
      const ende = zu < 0 ? -1 : ganz.indexOf(">", zu);
      if (ende < 0) break;
      re.lastIndex = ende + 1;
      const roh = ganz.slice(h, zu).trim();
      if (!roh || roh.startsWith("#")) continue; // reiner Anker (auch '# oben')
      let u;
      try { u = new URL(roh, basis); } catch { continue; }
      if (u.protocol !== "http:" && u.protocol !== "https:") continue; // mailto: u.a.
      if (u.origin !== ursprung) continue; // same-origin hart (C6: Loopback-Zucker raus)
      if (!u.pathname.toLowerCase().endsWith(".html")) continue; // Nur Seiten (prospekt.pdf raus)
      out.add(u.origin + u.pathname); // Query/Fragment ab
    }
    return [...out];
  }
  /** Relativer Pfad gegen den Ursprung (sonden-Notation 'sperrzone/index.html'). */
  function relativPfad(url, ursprung) {
    try {
      const u = new URL(url);
      if (u.origin !== ursprung) return String(url);
      let p;
      try { p = decodeURIComponent(u.pathname); } catch { p = u.pathname; }
      return p.replace(/^\//, "");
    } catch {
      return String(url);
    }
  }

  /**
   * M25: Ueberblick einer Einzelseite. Die Karte holt die Seite (Rendern, Softlock, Sperren wie gewohnt) und haelt das
   * HTML fest; daraus entsteht der Ueberblick. Scheitert die Karte nur an zu duennem Hauptinhalt, reicht das HTML.
   */
  async function ueberblickAusfuehren(url, params) {
    const aufruf = (frageAufrufNr += 1);
    // K5: ohne maxAge immer frisch abrufen (Revalidierung liefert sonst kein HTML); mit maxAge darf die Karte aus dem
    // Gedaechtnis kommen, dann gilt die lokale Rohkopie - nur bei einem echten Cache-Treffer.
    const mitCache = !ungesetzt(params.maxAge) && Number(params.maxAge) > 0;
    const karte = await karteAusfuehren(url, { ...params, ...(mitCache ? {} : { maxAge: 0 }), [UEBERBLICK_EINZEL]: true, [FRAGE_AUFRUF]: aufruf });
    const fest = ueberblickHtml.get(aufruf); // K6: je Aufruf getrennt
    ueberblickHtml.delete(aufruf);
    let html = fest ? fest.html : null;
    if (html === null && karte.details && karte.details.ok === true && karte.details.cached === true) {
      // K5: Gedaechtnis-Treffer - zuerst die Fassung des letzten Ueberblicks dieser URL, sonst die lokale Rohkopie
      const v = ueberblickVorrat.get(url);
      if (v) html = v.html; // K2: jeder frische Abruf der URL erneuert den Vorrat (baueKartenAntwort)
      else { try { const rp = rohPfad(url); if (dfs.existsSync(rp)) html = fremdHtml(dfs.readFileSync(rp, "utf8")); } catch { html = null; } }
    }
    if (html === null || !(karte.details && (karte.details.ok === true || frageRettbar(karte)))) return karte;
    const kt = (karte.content || []).map((c) => (c && c.type === "text" ? c.text : "")).join("\n");
    const zeile = (n) => { const m = new RegExp("^" + n + ": (.+)$", "m").exec(kt); return m && !/^unverf/.test(m[1]) ? m[1].trim() : null; };
    const budget = klemm(params.budget, 200, 6000, kfg.ueberblickBudget);
    const ub = ueberblickAusHtml(html, { url: anzeigenUrl(url), budget, titel: zeile("Titel"), datum: zeile("Datum") });
    // K11: aus einer leeren Huelle (Karte gescheitert, kaum Text, keine Abschnitte) kein Ueberblick mit ok:true
    const leer = ub.woerter < 40 || (ub.abschnitte === 0 && ub.woerter < 150);
    if (karte.details.ok !== true && leer) return karte; // K2: auch duenner Text ohne Abschnitte
    // K4: Vorrat nur mit einem gueltigen Ueberblick einer ok-Karte (nie eine Huelle neben der alten Cache-Karte)
    if (karte.details.ok === true && !karte.details.archiv && !(karte.details.cached === true && leer)) { // M28: nie Archiv-HTML
      ueberblickVorrat.delete(url);
      ueberblickVorrat.set(url, { html });
      while (ueberblickVorrat.size > 32) ueberblickVorrat.delete(ueberblickVorrat.keys().next().value);
    }
    return {
      content: [{ type: "text", text: archivKopf(karte.details.archiv) + ub.text }],
      details: { ok: true, mode: "ueberblick", url: anzeigenUrl(url), tokens: zaehleTokens(archivKopf(karte.details.archiv) + ub.text), ...(karte.details.archiv ? { archiv: karte.details.archiv } : {}), woerter: ub.woerter, abschnitte: ub.abschnitte, weggelassen: ub.weggelassen, budget },
    };
  }


  /**
   * x10 (M23-Versuch): Fundstellen zu params.frage ueber alle gespeicherten Seiten eines grossen Crawls (oder die eine
   * Seite einer Karte). BM25 ueber Absaetze, dann je Stufe: "absatz" (Absaetze bis frageBudget Tokens), "satz" (die
   * besten Saetze), "fenster" (kuerzester Wortausschnitt um die Fragewoerter). Woertlich mit URL; ersetzt den Kartentext.
   */
  async function frageAntwort(params, erg, ausVolltext = false, quelle = null) {
    const t0 = Date.now();
    const frage = String(params.frage).trim();
    const dok = ausf && params[DOK_FRAGE] === true ? String(params.url).trim() : null;
    // Aufbau des PDFs nur fuer diesen Aufruf: gleichzeitige Fragen an dasselbe Dokument sehen nie den Stand der anderen
    const roh0 = dok !== null ? dokRoh.get(dok) ?? null : null;
    const dokA = roh0 ? dokAufbau(roh0.text, roh0.arten, frage) : null;
    const dokTeil = roh0 ? dokTeilHinweis(roh0) : "";
    const stufe = params.frageStufe === "satz" || params.frageStufe === "fenster" ? params.frageStufe : "absatz";
    const k = klemm(params.frageTreffer, 1, 10, 3);
    // M19.1: Bedeutungssuche nach Schalter; ob sie wirklich laeuft, zeigt erst der Dienst (Rueckfall BM25 mit Grund).
    // Vor dem Sammeln: steht der Dienst nicht bereit, gilt BM25 ueber Store-Absaetze plus fehlende Volltextzeilen.
    let rangGrund = null;
    let mitE5 = false;
    if (kfg.frageRang === "e5") {
      const b = await rangBereit(rangStart(kfg));
      mitE5 = Boolean(b && b.bereit === true);
      if (!mitE5) rangGrund = (b && b.e5) || "dienst-fehler";
    }
    const stichworte = frageAspekte(frage); // Stichwortliste statt Frage (sonst null)
    let budget = klemm(params.frageBudget, 50, 4000, mitE5 ? kfg.frageBudgetStandard : 600); // M19.5
    // M28b: ohne frageBudget waechst das Budget mit dem Wunsch des Aufrufs (budget) und der Breite der Stichwortliste.
    let budgetGrund = null;
    if (breit && mitE5 && ungesetzt(params.frageBudget)) {
      const w = !ungesetzt(params.budget) && Number.isFinite(Number(params.budget)) ? klemm(Number(params.budget), 200, breit.max, budget) : null;
      const b = stichworte ? Math.min(breit.max, budget + breit.jeAspekt * Math.max(0, stichworte.length - 2)) : budget;
      const neu = Math.max(budget, b, w ?? 0);
      if (neu !== budget) { budgetGrund = w !== null && w >= b ? "wunsch" : "breite"; budget = neu; }
    }
    const breitBudget = params[SUCHE_UMFANG] && Number.isFinite(params[SUCHE_UMFANG].budget) ? params[SUCHE_UMFANG].budget : kfg.sucheBreitBudget;
    if (Array.isArray(params[SUCHE_BREIT]) && ungesetzt(params.frageBudget) && budget < breitBudget) { budget = breitBudget; budgetGrund = "suche-breit"; }
    const websiteFrage = !params[SUCHE_BREIT] && (Boolean(quelle) || (Boolean(params.crawl) && !params[NUR_VOLLTEXT])); // M33
    const urls = [];
    const startU = new URL(String(params.crawl || params.url).trim());
    // M29: aus dem Website-Index alle Seiten in Crawl-Reihenfolge (nur Arbeitsspeicher, nie Store oder Rohkopie)
    let titelVorrang = null;
    if (quelle) {
      urls.push(...quelle.seiten.keys());
      // Titelvorrang: auf grossen Websites mit vielen gleich gebauten Seiten (Shop, Handbuch) zieht die Bedeutungssuche
      // sonst passende Zeilen fremder Seiten vor (UPC eines anderen Buchs). Nennen die Seltenwoerter der Frage (in hoechstens
      // 5 % der Titel) Titel, zaehlen nur die Seiten mit den meisten solchen Titelwoertern (hoechstens WI_TITEL_MAX).
      const tv = wiTitelSeiten(quelle, frage);
      if (tv) { urls.length = 0; urls.push(...tv.urls); titelVorrang = { seiten: tv.urls.length, woerter: tv.woerter }; }
    }
    else if (params.crawl) for (const e of Array.isArray(erg.details.map) ? erg.details.map : []) urls.push(e.url === "/" ? startU.origin + "/" : /^https?:/i.test(e.url) ? e.url : startU.origin + "/" + e.url);
    else urls.push(String(params.url).trim());
    // M33 (crawlFrageBudget): Website-Frage - Budget waechst je Seite um 100 Tokens bis crawlFrageBudget (ohne frageBudget).
    if (kfg.crawlFrageBudget > 0 && websiteFrage && ungesetzt(params.frageBudget)) {
      const neu = Math.min(kfg.crawlFrageBudget, budget + 100 * urls.length);
      if (neu > budget) { budget = neu; budgetGrund = "website"; }
    }
    const absaetze = [];
    let hauptAnfang = ""; // M28b: Hauptinhalt (Extraktor) der ersten Seite, fuer den Seitenanfang
    const crawlZeilen = new Set();
    for (const u of urls) {
      // Grundlage: die extrahierten Absaetze (Store, Hauptinhalt) und dazu jede Zeile des sichtbaren Volltexts, die dort
      // fehlt (Tabellen, Infoboxen, Autorzeilen, kurze Zeilen) - beide zusammen gerankt.
      const roh = quelle ? null : leseRohText(u);
      // L2: eine gerettete Antwort (ausVolltext) nutzt nie Store-Absaetze eines frueheren Abrufs
      const koerper = roh && !ausVolltext && !(params[NUR_VOLLTEXT] instanceof Set && params[NUR_VOLLTEXT].has(u)) ? roh.replace(/^URL: .*\nTITEL: .*\nDATUM: .*\n\n/, "") : "";
      const vorher = absaetze.length;
      if (!hauptAnfang && koerper) hauptAnfang = koerper;
      for (const a of koerper.split(/\n\n+/)) if (a.trim()) absaetze.push({ url: u, text: a.trim() });
      // Mit Bedeutungssuche: nur der Volltext in Dokumentreihenfolge (gemessen echt 35/40 statt 31/40 bei ~400 t).
      const nurVoll = mitE5;
      let href = u; try { href = new URL(u).href; } catch {}
      let voll = dokA ? dokA.zeilen.join("\n") : quelle ? (quelle.seiten.get(u)?.voll ?? null) : frageVolltexte.get(u) ?? frageVolltexte.get(href) ?? frageVolltexte.get(u.replace(/\/$/, "")) ?? null;
      if (voll === null && !quelle) {
        // Gedaechtnis-Treffer (maxAge, kein Abruf): Volltext aus der lokalen Rohkopie (H3, store/<sha16>.roh).
        try { const rp = rohPfad(u); if (dfs.existsSync(rp)) { const rh = fremdHtml(dfs.readFileSync(rp, "utf8")); voll = frageVoll(rh); if (!frageTabKoepfe.has(u)) merkeTabKoepfe(u, rh); if (blattAn && !frageBlaetter.has(u)) merkeBlatt(u, rh); if (!frageListen.has(u)) merkeListe(u, frage, rh); } } catch { voll = null; }
      }
      if (voll !== null && nurVoll) {
        // Versuch: nur der Volltext in Dokumentreihenfolge (Kontext bleibt beisammen), ohne die Store-Absaetze.
        absaetze.length = vorher;
        if (ausf && params[DOK_FRAGE] === true) hauptAnfang = voll; // Runde 3: der Einstieg eines Dokuments kommt aus seinem Text
        // Zeilen, die schon auf einer frueheren Seite des Crawls standen (Navigation, Fusszeile), nur einmal.
        for (const z of voll.split("\n")) { const t = z.trim(); if (t && !crawlZeilen.has(t)) { absaetze.push({ url: u, text: t }); if (params.crawl) crawlZeilen.add(t); } }
      } else if (voll !== null) {
        const haupt = normZ(koerper);
        for (const z of voll.split("\n")) { const t = z.trim(); if (t && !haupt.includes(normZ(t))) absaetze.push({ url: u, text: t, zusatz: true }); }
      }
    }
    // Volltexte bleiben fuer Folgefragen im Speicher (hoechstens 64 Seiten, aelteste zuerst raus); Neustart: Rohkopie.
    kappe(frageVolltexte);
    const fw = frageWoerter(frage);
    const eineSeite = stufe === "absatz" && !params.crawl && urls.length === 1; // auch eine einzelne Seite aus dem Website-Index
    const einzel = ausf && mitE5 && eineSeite && !quelle;
    if (einzel) {
      const kap = dokA ? dokA.kapitel : frageKapitel.get(urls[0]) ?? new Set();
      let akt = null;
      // PDF mit Aufbau: der Abschnitt steht je Zeile fest (Tabellentitel gelten nur fuer ihre Tabelle)
      if (kap.je && kap.je.length === absaetze.length) absaetze.forEach((a, i) => { a.kap = kap.je[i]; });
      else for (const a of absaetze) { if (kap.has(a.text)) akt = a.text; a.kap = akt; }
    }
    // M28b: kurze Einzelseite - der ganze sichtbare Text passt ins Grundbudget (mit Spielraum): ganz liefern, ohne Auswahl.
    let kurzVoll = false;
    if (breit && mitE5 && eineSeite && absaetze.length) kurzVoll = zaehleSicher(absaetze.map((a) => a.text).join("\n")) <= budget * breit.kurz;
    if (einzel && ungesetzt(params.frageBudget) && !stichworte) budget = Math.max(budget, dokA ? DOK_BUDGET : frageBudgetEinzel(frage, params[DOK_FRAGE] === true));
    // M33 (frageSeiteGanz): mittelgrosse Einzelseite ganz - das Modell sieht den ganzen sichtbaren Text (Jina-Stil).
    let seiteGanz = false;
    if (!kurzVoll && kfg.frageSeiteGanz > 0 && eineSeite && !quelle && absaetze.length) {
      seiteGanz = zaehleSicher(absaetze.map((a) => a.text).join("\n")) <= kfg.frageSeiteGanz;
      if (seiteGanz) kurzVoll = true;
    }
    // Listen-/Uebersichtsseiten (22.12.2026): Listenfrage an eine Einzelseite - die wiederholten Karten der Seite (Titel,
    // Preis, Datum je Zeile) als eigene Fundstelle vor den uebrigen, in Seitenreihenfolge bis breit.liste.deckel Tokens;
    // das Budget waechst um den Block (hoechstens breit.liste.zuschlag). Zeilen aus dem Block fallen aus der uebrigen Auswahl, das
    // Datenblatt (auf Listenseiten meist Filter und Sortierung) entfaellt.
    let liste = null;
    if (breit && !kurzVoll && eineSeite && !quelle && istListenFrage(frage)) {
      const ein = jeUrl(frageListen, urls[0])?.eintraege ?? [];
      const titelL = "Eintr\u00e4ge:";
      const { wahl } = bisDeckel(ein, (e) => e.text, breit.liste.deckel, zaehleSicher, zaehleSicher(titelL));
      if (wahl.length >= 3) {
        const text = [titelL, ...wahl.map((e) => e.text)].join("\n");
        liste = { url: urls[0], text, tokens: zaehleSicher(text), zeilen: wahl.length, von: ein.length };
        const drin = wahl.map((e) => normZ(e.voll));
        streiche(absaetze, (a) => { const z = normZ(a.text); return z.length >= 12 && drin.some((v) => v.includes(z)); });
        budget = Math.max(50, budget - Math.max(0, liste.tokens - breit.liste.zuschlag));
      }
    }
    // Runde 3: Preisfrage - die Zeilen mit Betrag samt Ueberschrift (Tarif, Produkt) und Nachbarzeile als eigene Fundstelle;
    // entfaellt, wenn schon der Listenblock die Preise zeigt.
    let preise = null;
    if (einzel && !kurzVoll && istPreisFrage(frage) && !(params[DOK_FRAGE] === true && !/pric|cost|preis|kost|fee|geb\u00fchr/i.test(frage)) && !(liste && liste.text.split("\n").filter(hatBetrag).length >= 0.3 * liste.zeilen)) {
      const { wahl, tokens } = bisDeckel(preisZeilen(absaetze), (i) => absaetze[i].text, PREIS_DECKEL, zaehleSicher);
      if (wahl.length) {
        preise = { url: urls[0], text: wahl.map((i) => absaetze[i].text).join("\n"), tokens, zeilen: wahl.length };
        const weg = new Set(wahl);
        streiche(absaetze, (_, i) => weg.has(i));
      }
    }
    // Datenblatt: Merkmal/Wert-Block der Einzelseite als eigene Fundstelle vor den uebrigen (bis datenblattAnteil des
    // Budgets; groessere Bloecke nach Bedeutung der Zeilen gekuerzt, Ausgabe in Seitenreihenfolge). Zeilen, die woertlich
    // im Block stehen, fallen aus der uebrigen Auswahl.
    let blatt = null;
    if (blattAn && !liste && !kurzVoll && eineSeite) {
      const paare = jeUrl(frageBlaetter, urls[0])?.paare ?? [];
      if (paare.length >= DATENBLATT_MIN) {
        // Stichwortliste (breiter Auftrag): der Block bis datenblattProzent; gezielte Frage: nur die besten Zeilen bis
        // datenblattGezieltProzent (der Rest des Budgets bleibt der gewohnten Auswahl).
        const deckel = Math.floor(budget * (stichworte ? kfg.datenblattProzent : kfg.datenblattGezieltProzent) / 100);
        const zeilenB = paare.map(paarZeile);
        let wahl = zeilenB.map((_, i) => i);
        const tok = (ix) => zaehleSicher(ix.map((i) => zeilenB[i]).join("\n"));
        if (tok(wahl) > deckel) {
          let werte = null;
          if (mitE5) { const w = await rangWerte(kfg, frage, zeilenB); if (Array.isArray(w.werte) && w.werte.length === zeilenB.length) werte = w.werte; }
          const rang = werte ? zeilenB.map((_, i) => ({ i, wert: werte[i] })).sort((x, y) => y.wert - x.wert) : bm25Rang(fw, zeilenB.map((t, i) => ({ text: t, i })));
          wahl = [];
          let t = 0;
          for (const x of rang) { const tt = zaehleSicher(zeilenB[x.i]) + 1; if (t + tt > deckel) continue; wahl.push(x.i); t += tt; }
          wahl.sort((x, y) => x - y);
        }
        if (wahl.length) {
          const text = "Datenblatt:\n" + wahl.map((i) => zeilenB[i]).join("\n");
          blatt = { url: urls[0], text, tokens: zaehleSicher(text), zeilen: wahl.length, von: paare.length };
          const weg = new Set(wahl.flatMap((i) => [zeilenB[i], paare[i].roh, paare[i].merkmal + " " + paare[i].wert, paare[i].merkmal + " | " + paare[i].wert].filter(Boolean).map((z) => normZ(z))));
          streiche(absaetze, (a) => weg.has(normZ(a.text)));
          budget = Math.max(50, budget - blatt.tokens);
        }
      }
    }
    // M22: Nachsortieren nur, wenn eingeschaltet und der Dienst den Cross-Encoder geprueft geladen hat.
    const nsStand = mitE5 && kfg.frageNachsortieren === true ? (RANG_HALTER.rang?.bereit?.nachsort || "dienst-fehler") : null;
    const nachsortBereit = nsStand === "ok";
    let nachsortGrund = nsStand && !nachsortBereit ? nsStand : null;
    const koepfeVon = (u) => (quelle ? quelle.seiten.get(u)?.koepfe : dokA ? dokA.koepfe : frageTabKoepfe.get(u)); // Tabellenzeile -> Spaltenkopf
    const mitRang = mitE5 && absaetze.length > 0 && !kurzVoll;
    let r = mitRang ? null : bm25Rang(fw, absaetze); // sonst erst, wenn die Bedeutungssuche ausfaellt
    let rGrob = null;
    let alleStuecke = null;
    let dokGliederung = null; // PDF: Ueberschriften rund um den besten Treffer
    let rangArt = "bm25";
    if (mitRang) {
      // Bedeutungssuche: aufeinanderfolgende Zeilen je Seite zu Stuecken bis ~400 Zeichen buendeln (gemessen: 0,5 s/Seite
      // statt 2,7 s bei Einzelzeilen), hoechstens 4000 Stuecke je Aufruf.
      const mitKopf = Boolean(breit);
      const stuecke = stueckeBauen(absaetze, mitKopf, koepfeVon);
      // Zwischenspeicher im Dienst: Folgefragen betten nur die Frage neu ein
      if (einzel) alleStuecke = stuecke;
      const kandidaten = kfg.crawlTief === true && params.crawl ? stueckWahl(stuecke, fw) : stuecke.slice(0, FRAGE_STUECKE_MAX);
      // Vorstufe (frageVorstufe, potion): nur die besten 200 Stuecke bewertet e5 genau (Seiten-Vorfilter gemessen:
      // halbe Zeit, aber 3 von 12 Fakten weniger - nicht uebernommen).
      // M33 (crawlSeitenwahl): bei Website-Fragen bewertet die Bedeutungssuche jedes Stueck mit dem Titel seiner Seite.
      const mitTitel = kfg.crawlSeitenwahl === true && quelle && websiteFrage;
      const mitAbschnitt = einzel && Boolean(dokA);
      const rangText = (x) => { const t = (mitAbschnitt && x.kap && !x.text.startsWith(x.kap) ? x.kap.slice(0, 160) + "\n" : "") + (x.rang ?? x.text); const ti = mitTitel ? quelle.seiten.get(x.url)?.titel : null; return ti ? ti + "\n" + t : t; };
      const grob = await rangWerte(kfg, frage, kandidaten.map(rangText), { vorstufe: kfg.frageVorstufe === false ? 0 : 200 });
      const werte = grob.werte;
      if (!Array.isArray(werte) || werte.length !== kandidaten.length) {
        rangGrund = grob.grund || "dienst-fehler";
        r = bm25Rang(fw, absaetze);
      } else {
        r = kandidaten.map((x, i) => ({ ...x, wert: werte[i] })).sort((x, y) => y.wert - x.wert);
        rangArt = "e5";
        // M22: Cross-Encoder ueber die besten NACHSORT_N Stuecke; Ausgabe ganze Stuecke in seiner Reihenfolge (gemessen
        // am Entwicklungsset: Fundstelle unter den ersten 3 bei 153 statt 130 von 182 Fragen; ~0,1 s je Frage).
        if (nachsortBereit && stufe === "absatz") {
          const nsN = einzel ? breit.nachsort : NACHSORT_N;
          const kopf = r.slice(0, nsN);
          const ns = await rangWerte(kfg, frage, kopf.map(mitAbschnitt ? rangText : (x) => x.rang ?? x.text), { art: "nachsort" });
          if (Array.isArray(ns.werte) && ns.werte.length === kopf.length) {
            r = kopf.map((x, i) => ({ ...x, wert: ns.werte[i] })).sort((x, y) => y.wert - x.wert).concat(r.slice(nsN).map((x) => ({ ...x, wert: -1e9 })));
            rangArt = "e5-nachsort";
            if (breit) {
              // M28b: Vorzeile fehlt nur, wenn sie in einem hoeher bewerteten Stueck steht (das vorher geliefert wird).
              const gesehen = new Set();
              r = r.map((x) => {
                const neu = x.vor && x.vor.length <= VORZEILE_MAX && !gesehen.has(x.url + "\u0000" + x.vor) ? { ...x, text: x.vor + "\n" + x.text } : x;
                for (const z of x.text.split("\n")) gesehen.add(x.url + "\u0000" + z);
                return neu;
              });
            } else {
              const gezeigt = new Set(r.slice(0, 12).flatMap((x) => x.text.split("\n").map((z) => x.url + "\u0000" + z)));
              r = r.map((x) => (x.vor && x.vor.length <= VORZEILE_MAX && !gezeigt.has(x.url + "\u0000" + x.vor) ? { ...x, text: x.vor + "\n" + x.text } : x));
            }
          } else nachsortGrund = ns.grund || "dienst-fehler";
        }
        // Feinstufe: die Zeilen der 12 besten Stuecke einzeln bewerten (mit der Vorzeile als Kontext) und die besten
        // Zeilen samt Nachbarzeile ausgeben - genauer als ganze Stuecke bei gleichem Budget (Einzelzeilen ueber die
        // ganze Seite waeren 5x teurer).
        const zeilenK = [];
        if (rangArt === "e5") for (const st of r.slice(0, 12)) {
          const zz = st.text.split("\n").filter((z) => z.trim() && !(st.kopf && z === st.kopf));
          // M28b: Tabellenzeilen tragen ihren Spaltenkopf als Vorzeile (Kopf steht vor der Zeile, nicht als eigene Zeile).
          zz.forEach((z, i) => { const vor = st.kopf || (zz[i - 1] ?? null); zeilenK.push({ url: st.url, text: z, kontext: (vor ? vor + "\n" : "") + z, vor, nach: zz[i + 1] ?? null, stueck: st.wert }); });
        }
        const w2 = zeilenK.length ? (await rangWerte(kfg, frage, zeilenK.map((x) => x.kontext))).werte : null;
        if (Array.isArray(w2) && w2.length === zeilenK.length) {
          const fein = zeilenK.map((x, i) => ({ ...x, wert: w2[i] * 0.7 + x.stueck * 0.3 })).sort((x, y) => y.wert - x.wert);
          const gesehenZ = new Set();
          rGrob = r; // M32 R1: Grobrangliste fuer den Je-Quelle-Durchgang
          r = [];
          for (const x of fein) {
            // Ausgabe: Zeile mit Vor- und Nachzeile, ohne Wiederholung schon gezeigter Zeilen
            const teile = [x.vor, x.text, x.nach].filter((t) => t !== null && !gesehenZ.has(x.url + "\u0000" + t));
            if (!teile.length) continue;
            for (const t of teile) gesehenZ.add(x.url + "\u0000" + t);
            r.push({ url: x.url, text: teile.join("\n"), kern: x.text, wert: x.wert });
          }
          rangArt = "e5-fein";
        }
      }
    }
    // PDF mit Aufbau: die Abschnitte der besten Treffer ganz liefern (Aufzaehlungen, Tabellen), danach die uebrigen Stuecke
    if (rangArt === "e5-nachsort" && alleStuecke && dokA) {
      const g = r.length ? gliederung(dokA.kapitel.je, r[0].kap, zaehleSicher) : [];
      if (g.length && budget >= 1000) { dokGliederung = { url: urls[0], text: g.join("\n") }; budget -= zaehleSicher(dokGliederung.text); }
      // Doppelfrage: jede Teilfrage bekommt ihre besten Stuecke
      const vorrang = [];
      const kandidaten = r.filter((x) => x.wert > -1e8 && Number.isInteger(x.i));
      for (const teil of teilfragen(frage)) {
        const w = (await rangWerte(kfg, teil, kandidaten.map((x) => (x.kap ? x.kap.slice(0, 160) + "\n" : "") + (alleStuecke[x.i].rang ?? alleStuecke[x.i].text)), { art: "nachsort" })).werte;
        if (Array.isArray(w) && w.length === kandidaten.length) vorrang.push(kandidaten.map((x, i) => [w[i], x.i]).sort((x, y) => y[0] - x[0]).slice(0, 2).map((x) => x[1]));
      }
      r = abschnittVorn(r, alleStuecke, frage, budget, zaehleSicher, roh0.titel, [0, 1].flatMap((n) => vorrang.map((v) => v[n])));
    }
    // M22: Meta-Zeilen bei Wer-/Wann-Fragen (nur mit Nachsortieren): die besten zwei Kandidaten mit Vorzeile vorn.
    if (rangArt === "e5-nachsort" && META_FRAGE.test(frage)) {
      const idx = metaZeilen(absaetze);
      if (idx.length) {
        const fen = idx.map((i) => ({ url: absaetze[i].url, text: (i > 0 && absaetze[i - 1].url === absaetze[i].url && absaetze[i - 1].text.length <= 160 ? absaetze[i - 1].text + "\n" : "") + absaetze[i].text }));
        const mw = await rangWerte(kfg, frage, fen.map((f) => f.text), { art: "nachsort" });
        if (Array.isArray(mw.werte) && mw.werte.length === fen.length) {
          const beste = fen.map((f, i) => ({ ...f, wert: mw.werte[i] })).sort((x, y) => y.wert - x.wert).slice(0, META_N);
          r = beste.concat(r);
        }
      }
    }
    // M33 (crawlSeitenwahl): Website-Frage - erst Seiten waehlen (Summe der besten drei Stueckwerte je Seite aus der
    // Grobrangliste), Fundstellen zuerst aus den besten crawlSeitenK Seiten, danach die uebrigen in ihrer Reihenfolge.
    let seitenwahl = null;
    if (kfg.crawlSeitenwahl === true && websiteFrage && r.length) {
      const je = new Map();
      for (const x of rGrob || r) { if (!(x.wert > -1e8)) continue; const l = je.get(x.url) || []; if (l.length < 3) { l.push(x.wert); je.set(x.url, l); } }
      const beste = [...je].map(([u, l]) => [u, l.reduce((a, b) => a + b, 0)]).sort((a, b) => b[1] - a[1]).slice(0, kfg.crawlSeitenK).map(([u]) => u);
      if (beste.length) {
        const top = new Set(beste);
        r = r.filter((x) => top.has(x.url)).concat(r.filter((x) => !top.has(x.url)));
        seitenwahl = { seiten: beste.length };
      }
    }
    // Fundstellen je Quelle buendeln: die URL steht einmal ueber ihren Zitaten (spart Tokens bei mehreren Treffern).
    const gewaehlt = [];
    const bloecke = [blatt, liste, preise].filter(Boolean); // fertige Bloecke vor den Fundstellen
    for (const b of bloecke) gewaehlt.push({ url: b.url, text: b.text, block: b === preise ? "preise" : "zeilen" });
    // M27: Stichwortliste - zuerst je Aspekt das bestbewertete Stueck, das ihn enthaelt (hoechstens 60 % des Budgets).
    const aspekte = kfg.frageStichworte === true ? stichworte : null;
    if (stufe === "absatz") {
      let t = 0;
      if (aspekte && !kurzVoll) {
        const deckel = Math.floor(budget * 0.6);
        for (const asp of aspekte) {
          if (gewaehlt.some((g) => aspektIn(g.text, asp))) continue;
          const kand = r.find((a) => !gewaehlt.includes(a) && aspektIn(a.text, asp) && t + zaehleSicher(a.text) <= deckel);
          if (kand) { gewaehlt.push(kand); t += zaehleSicher(kand.text); }
        }
      }
      // M32: Breite ueber die Quellen - je gelesener Trefferseite (in Trefferreihenfolge) zuerst ihr bestes Stueck
      if (Array.isArray(params[SUCHE_BREIT]) && !kurzVoll) {
        // R2: eigener Deckel (halbes Budget) unabhaengig vom Aspekt-Durchgang; R1: fehlt eine Seite in der Feinstufe,
        // kommt ihr Stueck aus der Grobrangliste
        const deckel = Math.floor(budget * 0.5);
        let tq = 0;
        for (const u of urls) {
          if (gewaehlt.some((g) => g.url === u)) continue;
          const passt = (a) => a.url === u && !gewaehlt.includes(a) && tq + zaehleSicher(a.text) <= deckel && t + zaehleSicher(a.text) <= budget;
          const kand = r.find(passt) || (rGrob ? rGrob.find(passt) : undefined);
          if (kand) { gewaehlt.push(kand); t += zaehleSicher(kand.text); tq += zaehleSicher(kand.text); }
        }
      }
      if (kurzVoll) {
        gewaehlt.push({ url: urls[0], text: absaetze.map((a) => a.text).join("\n") });
        rangArt = "voll";
      }
      const anfangZeilen = new Set();
      if (!kurzVoll && breit && breit.anfang > 0 && hauptAnfang && !params.crawl && stichworte) { // nur breite Auftraege
        const deckel = Math.floor(budget * breit.anfang);
        const teile = [];
        for (const z of hauptAnfang.split("\n").map((x) => x.trim()).filter(Boolean)) {
          const tt = zaehleSicher(z);
          if (t + tt > deckel) break;
          teile.push(z); anfangZeilen.add(z); t += tt;
        }
        if (teile.length) gewaehlt.push({ url: urls[0], text: teile.join("\n"), anfang: true });
      }
      if (!kurzVoll && einzel && hauptAnfang && !anfangZeilen.size) {
        // Runde 3: der Einstieg der Seite (worum es geht, Kerndaten) steht immer dabei, zusaetzlich zum Budget
        const teile = einstieg(sichtbareZeilen(hauptAnfang, [...absaetze, ...bloecke]), breit.einstieg, zaehleSicher);
        for (const z of teile) anfangZeilen.add(z);
        if (teile.length) gewaehlt.push({ url: urls[0], text: teile.join("\n"), anfang: true });
      }
      if (!kurzVoll) for (const a of r) {
        if (anfangZeilen.size && a.text.split("\n").every((z) => anfangZeilen.has(z.trim()))) continue;
        if (gewaehlt.includes(a) || (breit && Number.isInteger(a.i) && gewaehlt.some((g) => g.i === a.i))) continue;
        const tt = zaehleSicher(a.text);
        if (t + tt > budget) continue;
        gewaehlt.push(a);
        t += tt;
        if (t >= budget) break;
      }
      if (dokGliederung) gewaehlt.push({ ...dokGliederung, block: "gliederung" });
      if (alleStuecke) gewaehlt.splice(0, gewaehlt.length, ...inSeitenfolge(gewaehlt, alleStuecke, dokA ? 0 : breit.ausbau, zaehleSicher)); // Runde 3
    } else if (rangArt === "e5-fein") {
      // Stufe satz/fenster mit Feinstufe: die besten Einzelzeilen (ohne Nachbarzeilen).
      for (const x of r.slice(0, k)) gewaehlt.push({ url: x.url, text: stufe === "fenster" ? fensterUm(x.kern, fw, 5) : x.kern });
    } else {
      // Saetze der 20 besten Absaetze; Rang = BM25 des Satzes + halber Rang seines Absatzes (Kontext zaehlt mit).
      const saetze = [];
      const maxA = r.length ? r[0].wert : 1;
      for (const a of r.slice(0, 20)) {
        for (const st of a.text.split(/(?<=[.!?:])\s+(?=[A-Z0-9\u00c0-\u024f"'(`>])/)) {
          const t = st.trim();
          if (t.length < 25 || /\u00b6$/.test(t)) continue; // Ueberschriften-Reste ("List Comprehensions¶")
          saetze.push({ url: a.url, text: t, absatz: a.wert / maxA });
        }
      }
      const gerankt = bm25Rang(fw, saetze).map((x) => ({ ...x, wert: x.wert + 0.5 * x.absatz * (r.length ? r[0].wert : 0) })).sort((x, y) => y.wert - x.wert);
      for (const st of gerankt.slice(0, k)) gewaehlt.push({ url: st.url, text: stufe === "fenster" ? fensterUm(st.text, fw, 5) : st.text });
    }
    if (breit && stufe === "absatz" && !kurzVoll) tabellenAnfang(gewaehlt, absaetze, koepfeVon);
    const zeilen = [];
    const nachUrl = new Map();
    for (const g of gewaehlt) { if (!nachUrl.has(g.url)) nachUrl.set(g.url, []); nachUrl.get(g.url).push(g.text); }
    // M28b: ein Spaltenkopf steht je Seite nur beim ersten Stueck seiner Tabelle.
    if (breit) for (const [u, zitate] of nachUrl) {
      const gezeigt = new Set();
      nachUrl.set(u, zitate.map((z) => { const [k, ...rest] = z.split("\n"); const g = gewaehlt.find((x) => x.url === u && x.text === z); if (!g || !g.kopf || k !== g.kopf || !rest.length) return z; if (gezeigt.has(k)) return rest.join("\n"); gezeigt.add(k); return z; }));
    }
    // M24: mit Nachsortieren steht der Seitentitel (erste Volltextzeile, <title>) unter der URL - er nennt Gegenstand
    // und Thema der Seite (Forenthema, Artikelueberschrift) und kostet je Seite nur wenige Tokens.
    const titelVon = new Map();
    if (rangArt === "e5-nachsort" || rangArt === "voll") for (const a of absaetze) if (!titelVon.has(a.url)) titelVon.set(a.url, a.text);
    const dokTitel = einzel && dokA ? roh0.titel : null;
    if (dokTitel) titelVon.set(urls[0], dokTitel);
    if (seitenwahl && quelle) for (const u of nachUrl.keys()) { const ti = quelle.seiten.get(u)?.titel; if (ti) titelVon.set(u, ti); } // M33
    for (const [u, zitate] of nachUrl) {
      const ti = titelVon.get(u);
      const kopfZeile = ti && ti.length <= TITEL_MAX && !zitate.some((z) => z.split("\n").includes(ti)) ? "# " + ti + "\n" : "";
      zeilen.push(anzeigenUrl(u) + "\n" + kopfZeile + zitate.map((z) => "> " + z).join("\n"));
    }
    // Kein Fragewort im Text (z. B. deutsche Frage an eine englische Seite): Rueckfall auf den Kartentext mit Hinweis.
    const karteText = (erg.content || []).map((c) => c.text).join("\n");
    const keine = quelle ? "keine Fundstelle zu \"" + frage + "\" in " + urls.length + " Seiten des Website-Index (Frage in der Sprache der Website stellen)"
      : "keine Fundstelle zu \"" + frage + "\" (Fragewoerter nicht im Text; Frage in der Sprache der Seite stellen) - Karte:\n" + karteText;
    // M32: Treffer ohne eigene Fundstelle (nicht gelesen, gescheitert oder ohne passendes Stueck) mit Titel und Snippet
    if (Array.isArray(params[SUCHE_BREIT]) && zeilen.length) {
      const gezeigt = new Set([...nachUrl.keys()].map((u) => anzeigenUrl(u)));
      const rest = params[SUCHE_BREIT].filter((t) => t && t.url && !gezeigt.has(anzeigenUrl(t.url)) && (t.snippet || t.titel));
      if (rest.length) zeilen.push("Weitere Treffer (nur Suchergebnis-Ausschnitt, Seite nicht gelesen):\n" + rest.map((t) => "- " + (t.titel || "") + " | " + anzeigenUrl(t.url) + (t.snippet ? "\n  " + (t.snippet.length > 300 ? t.snippet.slice(0, 299) + "\u2026" : t.snippet) : "")).join("\n")); // R3: Snippet gekappt
    }
    const text = dokTeil + archivKopf(erg.details && erg.details.archiv) + (zeilen.length ? zeilen.join("\n") : keine);
    return {
      content: [{ type: "text", text }],
      details: markenUebernehmen({ ...erg.details, ...(ausVolltext ? { ok: true, karteGrund: erg.details.grund } : {}), tokens: zaehleSicher(text), frage: { stufe,
        ...(aspekte ? { aspekte: aspekte.length, abgedeckt: aspekte.filter((a) => gewaehlt.some((g) => aspektIn(g.text, a))).length } : {}),
        ...(params[AUS_QUERY] === true ? { ausQuery: true } : {}), ...(titelVorrang ? { titelVorrang } : {}), ...(seitenwahl ? { seitenwahl } : {}),
        ...(seiteGanz ? { seiteGanz: true } : {}), ...(ausVolltext ? { quelle: "volltext" } : {}), rang: rangArt,
        ...(breit || budgetGrund === "suche-breit" || budgetGrund === "website" ? { budget, ...(budgetGrund ? { budgetGrund } : {}) } : {}),
        ...(rangGrund ? { grund: rangGrund } : {}), ...(nachsortGrund ? { nachsortGrund } : {}), ...(blatt ? { datenblatt: { zeilen: blatt.zeilen, von: blatt.von, tokens: blatt.tokens } } : {}),
        ...(preise ? { preise: { zeilen: preise.zeilen, tokens: preise.tokens } } : {}), ...(liste ? { liste: { zeilen: liste.zeilen, von: liste.von, tokens: liste.tokens } } : {}),
        treffer: gewaehlt.length, seiten: urls.length, absaetze: absaetze.length, ms: Date.now() - t0 } }, erg.details),
    };
  }

  // ---------- M29: Website-Index befragen, auflisten, loeschen (ohne Netz) ----------
  const wiStartText = (e) => anzeigenUrl(e.start).replace(/\/$/, "");
  /** Index-Zeile an eine Antwort haengen (kurz bei Folgefragen) und details.websiteIndex setzen. */
  function wiAnhang(r, info, kurz = false) {
    if (!r || !Array.isArray(r.content)) return r;
    const zeile = kurz ? "(Website-Index: " + info.seiten + " Seiten, vollstaendig: " + (info.vollstaendig ? "ja" : "nein") + ")" : wiZeile(info);
    const t = r.content.length && r.content[r.content.length - 1].type === "text" ? r.content[r.content.length - 1] : null;
    if (t) t.text += "\n" + zeile; else r.content.push({ type: "text", text: zeile });
    r.details = { ...(r.details || {}), websiteIndex: info, tokens: zaehleSicher(r.content.map((c) => c.text || "").join("\n")) };
    return r;
  }
  function wiFehler(angabe, grund, sitzung) {
    const da = wIndex.liste(sitzung);
    const kopf = grund === "website-nicht-im-index"
      ? "'" + angabe + "' liegt nicht im Website-Index dieses Gespraechs (nie erfasst oder " + kfg.websiteIndexFristMin + " min nach der letzten Nutzung verfallen)."
      : grund + ".";
    const text = "Weblese website: " + kopf + (da.length ? " Im Index: " + da.map((x) => wiStartText(x) + " (" + x.seiten.size + " Seiten)").join(", ") + "." : " Der Index ist leer.") +
      " Erfassen: crawl:'<url>', gross:true, index:true (oder mit frage).";
    return { content: [{ type: "text", text }], details: { ok: false, mode: "website", cached: false, website: angabe, grund, tokens: zaehleSicher(text), imIndex: da.map((x) => ({ start: wiStartText(x), seiten: x.seiten.size })) } };
  }
  const wiPfad = (e, u) => { const p = u.startsWith(e.origin) ? u.slice(e.origin.length) : u; return p || "/"; };
  /** Liste aller Seiten bzw. (thema) genau aller Seiten, deren Volltext alle Woerter enthaelt - nicht gerankt. */
  function wiListe(e, params) {
    const budget = leseBudget(params);
    const abRoh = Number(params.ab);
    const ab = Number.isFinite(abRoh) && abRoh > 0 ? Math.floor(abRoh) : 0;
    const thema = typeof params.thema === "string" ? params.thema.trim() : "";
    const info = wiInfo(e);
    let eintraege;
    let kopf;
    let themaInfo = null;
    if (thema) {
      const tw = frageWoerter(thema);
      if (!tw.length) return wiFehler(thema, "thema enthaelt kein suchbares Wort", wiSitzung(params));
      eintraege = [];
      for (const [u, s] of e.seiten) {
        const ganz = new Set(frageWoerter(s.voll || ""));
        if (!tw.every((w) => ganz.has(w))) continue;
        let n = 0;
        let alleIn = null;
        let eineIn = null;
        for (const z of String(s.voll || "").split("\n")) {
          const ws = new Set(frageWoerter(z));
          const k = tw.filter((w) => ws.has(w)).length;
          if (k === 0) continue;
          n += 1;
          if (eineIn === null) eineIn = z;
          if (alleIn === null && k === tw.length) alleIn = z;
        }
        const fund = (alleIn ?? eineIn ?? s.titel ?? "").replace(/\s+/g, " ").trim();
        eintraege.push({ u, zeile: wiPfad(e, u) + " | " + (s.titel || "-") + " | " + n + " Zeilen | " + (fund.length > 160 ? fund.slice(0, 159) + "…" : fund) });
      }
      themaInfo = { wort: thema, treffer: eintraege.length, seiten: e.seiten.size, urls: eintraege.map((x) => anzeigenUrl(x.u)) };
      kopf = "Thema \"" + thema + "\": " + eintraege.length + " von " + e.seiten.size + " Seiten des Website-Index " + wiStartText(e) +
        " enthalten alle Woerter (vollstaendig: " + wiVoll(info) + "). Je Seite: Pfad | Titel | Zeilen mit Fundwort | erste Fundzeile";
    } else {
      eintraege = [...e.seiten].map(([u, s]) => ({ u, zeile: wiPfad(e, u) + " | " + (s.titel || "-") }));
      kopf = "Website-Index " + wiStartText(e) + ": " + e.seiten.size + " Seiten, vollstaendig: " + wiVoll(info) + "; verfaellt in " + info.restMin + " min. Je Seite: Pfad | Titel";
    }
    const zeilen = [kopf];
    let t = zaehleSicher(kopf);
    let i = ab;
    for (; i < eintraege.length; i += 1) {
      const tt = zaehleSicher(eintraege[i].zeile);
      if (i > ab && t + tt > budget) break;
      zeilen.push(eintraege[i].zeile);
      t += tt;
    }
    if (ab > 0 && ab >= eintraege.length) zeilen.push("keine weiteren Seiten ab " + ab);
    if (i < eintraege.length) zeilen.push("weitere " + (eintraege.length - i) + " Seiten: ab:" + i);
    const text = zeilen.join("\n");
    return {
      content: [{ type: "text", text }],
      details: { ok: true, mode: "website", cached: true, url: anzeigenUrl(e.start), tokens: zaehleSicher(text),
        websiteIndex: { ...info, ab, gezeigt: Math.max(0, i - ab), ...(themaInfo ? { thema: themaInfo } : {}) } },
    };
  }
  async function websiteAusfuehren(params) {
    const angabe = String(params.website ?? "").trim();
    const sitzung = wiSitzung(params);
    const origin = websiteSchluessel(angabe);
    if (!origin) return wiFehler(angabe, "website ist keine gueltige Adresse oder kein Host", sitzung);
    const e = wiFinde(sitzung, origin);
    if (!e) return wiFehler(angabe, "website-nicht-im-index", sitzung);
    const frage = typeof params.frage === "string" && params.frage.trim() ? params.frage : typeof params.query === "string" && params.query.trim() ? params.query : "";
    if (frage && params.seiten !== true && !(typeof params.thema === "string" && params.thema.trim())) {
      rangVorwaermen(kfg);
      const erg = { content: [], details: { ok: true, mode: "karte", cached: true, url: anzeigenUrl(e.start), tokens: 0, map: [] } };
      const p = { ...params, frage, crawl: e.start };
      delete p.url;
      const r = await frageAntwort(p, erg, false, e);
      if (r && r.details) r.details.mode = "website";
      return wiAnhang(r, wiInfo(e), true);
    }
    return wiListe(e, params);
  }
  /** Eintrag zur Website: genauer Origin, sonst dasselbe mit anderem Schema bzw. mit/ohne www. (Nutzung stellt die Frist neu). */
  function wiFinde(sitzung, origin) {
    const m = /^(https?):\/\/(.*)$/.exec(origin);
    const kand = [origin];
    if (m) {
      const anders = (m[1] === "https" ? "http" : "https") + "://";
      const ohneWww = m[2].replace(/^www\./, "");
      const mitWww = m[2].startsWith("www.") ? ohneWww : "www." + m[2];
      kand.push(anders + m[2], m[1] + "://" + mitWww, anders + mitWww);
    }
    for (const k of kand) { const e = wIndex.hole(sitzung, k); if (e) return e; }
    return null;
  }
  function wiLoeschen(angabe, sitzung) {
    const rest = angabe.slice("website:".length).trim();
    const alle = rest.toLowerCase() === "alle";
    const origin = alle ? null : websiteSchluessel(rest);
    const ziel = origin ? wiFinde(sitzung, origin) : null;
    const n = alle ? wIndex.loesche(sitzung, null) : ziel ? wIndex.loesche(sitzung, ziel.origin) : 0;
    const text = "Weblese-Loeschung\nWebsite-Index: " + n + (n === 1 ? " Website" : " Websites") + " freigegeben" + (alle ? " (alle dieses Gespraechs)" : origin ? " (" + origin + ")" : " (keine gueltige Angabe)");
    return { content: [{ type: "text", text }], details: { ok: true, mode: "delete", cached: false, geloescht: n > 0, websites: n, dateien: 0 } };
  }

  async function crawlAusfuehren(params) {
    // M29 Review W2: mit Schalter erfasst index:true auch ohne gross:true (kleine Modelle vergessen gross).
    if (wIndex && params.index === true && params.gross !== true) params = { ...params, gross: true };
    if (params.gross === true) {
      // Review W3: im Index-Crawl keine Sitzung (der Keks-Krug laege sonst unter stateDir)
      const indexLauf = wIndex !== null && (params.index === true || (typeof params.frage === "string" && params.frage.trim() !== ""));
      if (indexLauf && params.sitzung === true) params = { ...params, sitzung: false };
      const erg = await crawlGross(params);
      const mitFrage = typeof params.frage === "string" && params.frage.trim() && erg.details && erg.details.ok !== false;
      if (mitFrage && erg.details.websiteIndex) {
        // M29: Antwort genau aus dem Eintrag dieses Laufs (spurlos: nie Store oder Rohkopie); Index-Zeile am Ende.
        const e = erg[WI_EINTRAG];
        if (e && !e.entfernt && e.seiten.size > 0) return wiAnhang(await gemessen("frage", () => frageAntwort(params, erg, false, e)), erg.details.websiteIndex);
        return erg; // keine Seite erfasst: die Zeile im Text sagt es, kein Rueckfall auf alte Daten
      }
      return mitFrage ? frageAntwort(params, erg) : erg;
    }
    const start = typeof params.crawl === "string" ? params.crawl.trim() : "";
    if (!start) return karteFehler("", "keine url uebergeben (crawl)", null, "karte");
    // N4 (C7): der Guard sitzt HIER, vor JEDEM deps-Abruf. loopback/privat/
    // link-lokal/protokoll -> Fehlerkarte mit Guard-Grund; deps.fetchHtml ruft nie.
    const pr = pruefeUrl(start);
    if (!pr.ok) return karteFehler(start, "SSRF-Guard (M3): " + pr.grund, null, "karte");
    let startUrl;
    try { startUrl = new URL(start); } catch { return karteFehler(start, "url ist keine gueltige Adresse", null, "karte"); }
    const ursprung = startUrl.origin;
    const startNorm = startUrl.origin + startUrl.pathname;
    const tiefeIst = leseTiefe(params);
    const maxSeitenIst = leseMaxSeiten(params);
    const kartenBudget = leseBudget(params);
    const gesamtKappe = leseGesamtKappeCrawl(params, kartenBudget);
    const pauseBasis = lesePauseMs(params); // M6.4.1: 0 = ohne Pause (Standard)
    const blockiert = listeZeichen(params.pfadBlockiert);
    const erlaubt = listeZeichen(params.pfadErlaubt);
    const pfadZulaessig = (rel) => {
      if (blockiert.some((b) => rel.includes(b))) return false;
      if (erlaubt.length > 0) return erlaubt.some((e) => rel.includes(e));
      return true;
    };
    const seiten = [];
    const mapListe = [];
    const content = [];
    const gesehen = new Set([startNorm]);
    const schlange = [{ url: startNorm, tiefe: 0 }]; // Startseite: IMMER dabei (A5)
    let tokensGesamt = 0;
    let abgebrochen = null;
    let abrufe = 0;
    while (schlange.length > 0 && seiten.length < maxSeitenIst) {
      // Harte Kappe (C-V5/C9): reicht die Restkappe nicht mehr fuer die kleinste
      // moegliche Karte, bricht der Lauf ab - nie eine Karte ueber die Restkappe.
      if (gesamtKappe - tokensGesamt < KAPPE_KARTEN_MINIMUM) { abgebrochen = "kappe"; break; }
      const kandidatin = schlange.shift();
      // C-V3 (M6.4.1): sequenziell; deps.sleep NUR zwischen den Abrufen (nie vor dem
      // ersten) und NUR wenn eine Pause bestellt ist (pauseBasis > 0, Default 0).
      if (abrufe > 0 && pauseBasis > 0) {
        const ms = pauseBasis + Math.floor(Math.random() * (Math.floor(pauseBasis * JITTER_PROZENT) + 1));
        await sleep(ms);
      }
      // M9.3; M17.1 Korrektur 1: Phase abruf im kleinen Crawl (Summe der Einzelabrufe, ohne Pausen dazwischen).
      const { gef, rateLimit } = await gemessen("abruf", () => holeMitWarten(kandidatin.url, mitSparen(uaOpts, params)));
      abrufe += 1;
      const rel = relativPfad(kandidatin.url, ursprung);
      const budgetIst = Math.max(0, Math.min(kartenBudget, gesamtKappe - tokensGesamt));
      const card = rateLimit !== undefined
        ? karteFehler(kandidatin.url, rateLimit, typeof gef.html === "string" ? gef.html : null, "karte")
        : await karteMitRenderAuto(kandidatin.url, { ...params, budget: budgetIst }, gef, abrufOpts(kandidatin.url, params), { budgetHart: budgetIst, mitTitel: true });
      const ok = Boolean(card && card.details && card.details.ok === true);
      const titelIst = card && card.details && typeof card.details.titel === "string" ? card.details.titel : null;
      const tokens = Number(card && card.details && card.details.tokens);
      const t = Number.isFinite(tokens) && tokens > 0 ? tokens : 0;
      const eintrag = { url: rel, titel: titelIst, tokens: t, ok };
      // M6.4 (Runde 1): die Fehlerkarte nennt ihren Grund - der Eintrag uebernimmt ihn
      // NUR bei ok:false (Beobachtbarkeit; die Bestandsnaegel sehen nie ok:false-Eintraege).
      if (!ok && card && card.details && typeof card.details.grund === "string") eintrag.grund = card.details.grund;
      seiten.push(eintrag);
      mapListe.push({ titel: titelIst, url: rel });
      tokensGesamt += t;
      if (Array.isArray(card && card.content)) content.push(...card.content);
      // Expandieren nur bei erfolgreicher Seite und nur bis zur Tiefengrenze; die
      // Seitenkappe stoppt den Lauf notfalls vorher (C3: Seite 4+ nie angefasst).
      if (ok && kandidatin.tiefe < tiefeIst && seiten.length < maxSeitenIst) {
        for (const kand of kandidatenAusHtml(gef && typeof gef.html === "string" ? gef.html : "", kandidatin.url, ursprung)) {
          if (gesehen.has(kand)) continue;
          gesehen.add(kand);
          const relK = relativPfad(kand, ursprung);
          if (!pfadZulaessig(relK)) continue; // pfadBlockiert/pfadErlaubt vor dem Einreihen
          schlange.push({ url: kand, tiefe: kandidatin.tiefe + 1 });
        }
      }
    }
    const crawl = {
      // B3 (Review-Runde 1): start maskiert wie details.url - eine Secret-Query in der
      // Startangabe darf nicht roh zurueckechoen (Vertrag 4, maskiereUrl); bei
      // secretfreier URL ist anzeigenUrl identitaetserhaltend (C1 unveraendert gruen).
      start: anzeigenUrl(start),
      tiefe: tiefeIst,
      maxSeiten: maxSeitenIst,
      anzahl: seiten.length,
      tokensGesamt,
      gesamtKappe,
      pauseMs: pauseBasis, // M6.4.1: die bestellte Pause (0 = ohne)
      seiten,
    };
    if (abgebrochen) crawl.abgebrochen = abgebrochen;
    const details = {
      ok: true,
      mode: "karte",
      cached: false,
      url: anzeigenUrl(start),
      tokens: tokensGesamt,
      budget: kartenBudget,
      crawl,
      map: mapListe,
    };
    return { content, details };
  }


  const RENDER_TIMEOUT_MS = 30000;
  const MAXAGE_MAX_SEK = 31536000;
  const SCHEMA_FELDER_MAX = 30;
  const SCHEMA_TYPEN = new Set(["string", "number", "integer", "boolean", "array"]);
  const SPRACHE_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
  const CAPTCHA_RE = /g-recaptcha|h-captcha|hcaptcha\.com|recaptcha\/api\.js|cf-turnstile/i;
  const CF_ZWISCHENSEITE_RE = /<title>\s*(?:Just a moment\.{3}|Nur einen Moment|Un instant|Einen Moment)|cf-chl-|\/cdn-cgi\/challenge-platform\/h\/[bg]\/orchestrate/i;
  const HINWEIS_SPERRE = "Zugangsschutz der Seite – wird nicht umgangen; andere Quelle nutzen";
  const HINWEIS_ANMELDUNG = "Seite liefert Inhalt nur nach Anmeldung – wird nicht umgangen; andere Quelle nutzen";
  const LOGIN_PFAD_RE = /\/(login|log-in|signin|sign-in|sign_in|anmelden|anmeldung|auth|sso|account\/login)(\/|$|\.)/i;
  const NICHT_SEITE_RE = /\.(pdf|jpe?g|png|gif|webp|svg|zip|gz|mp3|mp4|css|js|json|xml|ico|woff2?)$/i;
  const MAP_LIMIT_STANDARD = 500;
  const ROBOTS_MODI = ["nutzen", "beachten", "ignorieren"]; // M17.3: Konfiguration robots

  /** Klemmung im Hausmuster: leer/Muell -> Standard, sonst ganzzahlig in [lo, hi]. */
  const klemm = (v, lo, hi, standard) => (ungesetzt(v) ? standard : Math.min(hi, Math.max(lo, Math.floor(Number(v)))));
  const hatAktionen = (params) => Array.isArray(params.aktionen) && params.aktionen.length > 0;
  const brauchtBrowser = (params) => params.render === "immer" || hatAktionen(params) || params.screenshot === true;
  const hostVon = (u) => { try { return new URL(u).host; } catch { return ""; } };

  function schemaFehler(schema) {
    if (!schema || typeof schema !== "object" || Array.isArray(schema)) return "Objekt erwartet";
    if (schema.type !== undefined && schema.type !== "object") return 'type muss "object" sein';
    const props = schema.properties;
    if (!props || typeof props !== "object" || Array.isArray(props)) return "properties fehlt";
    const felder = Object.keys(props);
    if (felder.length === 0) return "properties ist leer";
    if (felder.length > SCHEMA_FELDER_MAX) return `hoechstens ${SCHEMA_FELDER_MAX} Felder`;
    for (const f of felder) {
      const d = props[f];
      if (!d || typeof d !== "object" || Array.isArray(d)) return `Feld ${f}: Objekt erwartet`;
      const typ = d.type === undefined ? "string" : d.type;
      if (!SCHEMA_TYPEN.has(typ)) return `Feld ${f}: type ${JSON.stringify(typ)} nicht erlaubt`;
      if (typ === "array" && d.items !== undefined && (!d.items || d.items.type !== "string")) return `Feld ${f}: nur array of string`;
    }
    return null;
  }

  /** Neue Parameter vor jedem Abruf pruefen (SPEC M7) -> null | Grund der Fehlerkarte. */
  function m7Fehler(params) {
    if (params.render !== undefined && !["auto", "immer", "nie"].includes(params.render)) return 'render muss "auto", "immer" oder "nie" sein';
    if (params.aktionen !== undefined && params.aktionen !== null) {
      const pa = pruefeAktionen(params.aktionen);
      if (!pa.ok) return pa.grund;
      if (params.aktionen.length > 0 && params.render === "nie") return "aktionen brauchen render";
    }
    if (params.screenshot === true && params.render === "nie") return "screenshot braucht render";
    if (params.sitzung === true && sparModus(params)) return "sitzung und datensparen schliessen sich aus";
    if (params.sprache !== undefined && !(typeof params.sprache === "string" && SPRACHE_RE.test(params.sprache))) return "sprache ungueltig";
    if (params.schema !== undefined && params.schema !== null) {
      const g = schemaFehler(params.schema);
      if (g) return "schema ungueltig: " + g;
    }
    return null;
  }


  function zugangFuer(host) {
    if (!kfg.zugaengeDatei || !host) return null;
    try {
      const alle = JSON.parse(dfs.readFileSync(kfg.zugaengeDatei, "utf8"));
      const z = alle && typeof alle === "object" ? alle[host] ?? alle[host.replace(/:\d+$/, "")] : null;
      if (!z || typeof z !== "object") return null;
      const headers = {};
      if (z.headers && typeof z.headers === "object") {
        for (const [k, v] of Object.entries(z.headers)) if (typeof v === "string") headers[k.toLowerCase()] = v;
      }
      const cookies = Array.isArray(z.cookies) ? z.cookies.filter((c) => c && typeof c.name === "string" && typeof c.value === "string") : [];
      return { headers, cookies };
    } catch {
      return null; // unlesbare Datei = kein Zugang, nie ein Fehlertext mit Inhalt
    }
  }

  const sitzungPfad = (host) => path.join(stateDir, "sitzungen", host.replace(/[^A-Za-z0-9.-]/g, "_") + ".json");
  function leseSitzung(host) {
    try {
      const liste = JSON.parse(dfs.readFileSync(sitzungPfad(host), "utf8"));
      return Array.isArray(liste) ? liste.filter((c) => c && typeof c.name === "string" && typeof c.value === "string") : [];
    } catch {
      return [];
    }
  }
  function schreibeSitzung(host, liste) {
    try {
      anlegen(stateDir);
      anlegen(path.join(stateDir, "sitzungen"));
      const p = sitzungPfad(host);
      dfs.writeFileSync(p, JSON.stringify(liste), { encoding: "utf8", mode: 0o600 });
      dfs.chmodSync(p, 0o600);
    } catch { /* Sitzung ist entbehrlich */ }
  }
  /** Set-Cookie-Zeilen (name=value und Secure, Max-Age=0/abgelaufen loescht) in den Host-Krug. M9.2 Korrektur 3: Secure
   *  reist mit (ein Secure-Keks geht nie ueber http, ueber http gesetzt wird er verworfen); https = Antwort kam ueber https. */
  function merkeSetCookies(host, zeilen, https = true) {
    const liste = Array.isArray(zeilen) ? zeilen : typeof zeilen === "string" ? [zeilen] : [];
    if (!host || liste.length === 0) return;
    const vorher = leseSitzung(host);
    const krug = new Map(vorher.map((c) => [c.name, c]));
    for (const z of liste) {
      const [paar, ...attr] = String(z).split(";");
      const i = paar.indexOf("=");
      if (i <= 0) continue;
      const name = paar.slice(0, i).trim();
      const wert = paar.slice(i + 1).trim();
      const weg = attr.some((a) => {
        const [k, v = ""] = a.split("=").map((x) => x.trim());
        if (/^max-age$/i.test(k)) return Number(v) <= 0;
        if (/^expires$/i.test(k)) return Date.parse(v) < now();
        return false;
      });
      const secure = attr.some((a) => /^\s*secure\s*$/i.test(a));
      if (secure && !https) continue;
      // Nachtrag K3b: ueber http weder einen Secure-Keks loeschen noch ihn ohne Secure ueberschreiben (wie Chrome).
      if (!https && krug.get(name)?.secure === true) continue;
      if (weg) krug.delete(name);
      else krug.set(name, { name, value: wert, ...(secure ? { secure: true } : {}) });
    }
    const nachher = [...krug.values()].map((c) => ({ name: c.name, value: c.value, ...(c.secure === true ? { secure: true } : {}) }));
    if (JSON.stringify(nachher) !== JSON.stringify(vorher)) schreibeSitzung(host, nachher);
  }

  /** Abrufoptionen je Aufruf: sprache/mobil, Zugang und Sitzung nur fuer den Host der URL. */
  function abrufOpts(url, params) {
    const host = hostVon(url);
    const sprache = typeof params.sprache === "string" ? params.sprache : profil.sprache;
    const o = { ...uaOpts, sprache, mobil: params.mobil === true };
    if (sparModus(params)) o.datensparen = true;
    const z = zugangFuer(host);
    const zugangHeaders = z ? { ...z.headers } : {};
    if (z && z.cookies.length) zugangHeaders.cookie = z.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    const extra = { ...zugangHeaders };
    if (EINWILLIGUNG_HOST.test(host)) extra.cookie = [extra.cookie, EINWILLIGUNG_KEKS.name + "=" + EINWILLIGUNG_KEKS.value].filter(Boolean).join("; ");
    if (params.sitzung === true) {
      const https = /^https:/i.test(String(url));
      const sitz = leseSitzung(host).filter((c) => c.secure !== true || https).map((c) => `${c.name}=${c.value}`).join("; ");
      if (sitz) extra.cookie = extra.cookie ? extra.cookie + "; " + sitz : sitz;
    }
    let origin = null;
    try { origin = new URL(url).origin; } catch {}
    if (Object.keys(extra).length) {
      o.extraHeaders = extra;
      o.extraHeadersOrigin = origin;
    }
    return { o, host, origin, zugang: Boolean(z), zugangHeaders };
  }

  /** Abrufoptionen fuer eine weitere URL derselben Aufgabe: Zugaenge nur im selben Origin
   *  (Review M7 B2: fremde Sitemaps und www-Varianten bekommen sie nie). */
  function optsFuer(u, ao) {
    if (!ao.o.extraHeaders) return ao.o;
    let origin = null;
    try { origin = new URL(u).origin; } catch {}
    if (origin === ao.origin) return ao.o;
    const { extraHeaders, extraHeadersOrigin, ...rest } = ao.o;
    return rest;
  }

  /** SSRF-Pruefung fuer jede Browser-Anfrage (lexikalisch + DNS, wie die Abrufschicht). */
  const lookupRender = typeof deps.lookup === "function" ? deps.lookup : dns.promises.lookup;
  async function pruefeFuerRender(u, konto) {
    const pr = pruefeUrl(u);
    if (!pr.ok) return pr;
    const tg = await tunnelGrund(konto); // Audit S1: jede Verbindung des Browsers, nicht nur der Start
    if (tg) return { ok: false, grund: tg };
    try {
      const ziel = new URL(u);
      const ad = await pruefeAufgeloest(ziel, lookupRender);
      const tz = ad.ok === true ? await zielGrund(konto, ziel, ad.adressen) : null;
      return tz ? { ok: false, grund: tz } : ad;
    } catch {
      return { ok: false, grund: "format" };
    }
  }

  function renderTransport(url) {
    let u = null;
    try { u = new URL(url); } catch {}
    return u ? transportModus(transport, u) : transport === "node" ? "node" : "chrome";
  }

  function renderOpts(url, params, ao, zusatz = {}) {
    const kontoJetzt = AUFRUF.getStore(); // hier festgehalten: Rueckrufe des Browsers laufen ausserhalb des Aufrufkontexts
    const o = {
      pruefe: (u) => pruefeFuerRender(u, kontoJetzt),
      ...(kontoJetzt && kontoJetzt.beiAbriss ? { beiAbriss: kontoJetzt.beiAbriss } : {}),
      userAgent: effektiverUserAgent(uaEigen), // SPEC M7: derselbe UA wie der Abruf
      sprache: typeof params.sprache === "string" ? params.sprache : undefined,
      profil,
      start: { schriften: [...kfg.schriften] },
      sandbox: SANDBOX,
      mobil: params.mobil === true,
      timeoutMs: RENDER_TIMEOUT_MS,
      // M9.2 Korrektur 1: das Browser-Netz laeuft ueber denselben Zieltransport wie der Abruf (wreq-js, Pin je
      // Anfrage). "auto" (Testumgebung) nimmt fuer genannte Testziele node, sonst chrome - wie transportModus.
      transport: renderTransport(url),
      dnsPin: kfg.dnsPin,
      // M9.4: Land des Aufrufs (profilLand bzw. VPN-Exit) fuer Zeitzone/Locale/Accept-Language; Glaetten per Schalter.
      land: uaOpts.land,
      browserGlaetten: kfg.browserGlaetten !== false,
      geraetKerne: kfg.geraetKerne, // M13
      klickSuchMs: kfg.klickSuchMs, // M17.2
      browserSteuerung: kfg.browserSteuerung, // M16
      shellArt: kfg.shellArt, // M16
      webglArt: kfg.webglArt, // M20.2
      menschlich: kfg.browserMenschlich === true, // M20.3
      ...(kfg.braveScharf === true ? { braveScharf: true } : {}), // Haerten 21.12.
      // M21: Browser-Netz ueber den Ausgang des Aufrufs (Konto hier festgehalten: Playwrights Route-Rueckrufe laufen
      // ausserhalb des AsyncLocalStorage-Kontexts); ohne Ausgangswechsel kein Feld.
      ...(ausgangWahl && AUFRUF.getStore() && AUFRUF.getStore().ausgang ? (() => { const k = AUFRUF.getStore(); return { proxy: () => (k.ausgang ? k.ausgang.proxy : null) }; })() : {}),
      // M10: Aufrufoption vor Konfiguration; unbekannte Werte des Aufrufs gelten nicht.
      browserBackend: BROWSER_BACKENDS.includes(params.browserBackend) ? params.browserBackend : kfg.browserBackend,
      browserNetz: kfg.browserNetz,
      ...(zielTransport ? { zielTransport } : {}),
      ...zusatz,
    };
    if (hatAktionen(params)) o.aktionen = params.aktionen;
    if (ausf && params[FRAGE_EINZEL] === true) o.nachladen = true; // JavaScript-Apps: auf nachgeladenen Inhalt warten
    if (params.screenshot === true) {
      if (fluechtig) fluechtig.kehre();
      o.screenshotPfad = fluechtig ? fluechtig.pfad("screens", sha16(url) + ".png") : path.join(stateDir, "screens", sha16(url) + ".png");
    }
    if (Object.keys(ao.zugangHeaders).length) {
      o.extraHeaders = ao.zugangHeaders;
      o.extraHeadersOrigin = ao.origin;
    }
    if (sparModus(params)) o.datensparen = true;
    const zk = zeitKonto(); // M17.1: der Renderer bucht browserstart, aktionen, warten ... in dasselbe Konto
    if (zk) o.zeiten = zk;
    if (params.sitzung === true) {
      const domain = ao.host.replace(/:\d+$/, "");
      const https = /^https:/i.test(String(url));
      o.cookies = leseSitzung(ao.host).filter((c) => c.secure !== true || https)
        .map((c) => ({ name: c.name, value: c.value, domain, path: "/", ...(c.secure === true ? { secure: true } : {}) }));
      o.cookiesZurueck = true;
    } else if (kfg.tagesKekse === true) {
      // Haerten 21.12. (tagesKekse): Kekse je Website und Kalendertag nur im Arbeitsspeicher - wie ein Browser, der heute
      // schon einmal da war; morgen (oder nach Prozessende) wieder ohne. Nie auf der Platte.
      const e = tagesKeksDose.get(keksSchluessel(url));
      o.kekseImSpeicher = true;
      o.cookies = e && e.tag === keksTag() ? e.cookies.map((c) => ({ ...c })) : [];
      o.cookiesZurueck = true;
    }
    // Runde 3: die Ablehnung der Einwilligungsseite muss auch das Skript der Seite sehen (YouTube prueft document.cookie) -
    // im fluechtigen Kontext dieses Renderns, danach weg.
    if (EINWILLIGUNG_HOST.test(ao.host)) {
      o.kekseImSpeicher = true;
      if (!(o.cookies || []).length) o.ohneAnmeldung = true; // dieser Keks allein ist keine Anmeldung (Audit C5)
      o.cookies = [...(o.cookies || []).filter((c) => c.name !== EINWILLIGUNG_KEKS.name), { ...EINWILLIGUNG_KEKS, domain: "." + siteKern(ao.host.replace(/:\d+$/, "")), path: "/", secure: true }];
    }
    return o;
  }

  // Haerten 21.12.: Dose der Tages-Kekse (Website = Host ohne www., hoechstens 500 Websites, aelteste zuerst raus).
  const tagesKeksDose = new Map();
  const keksTag = () => new Date(typeof deps.now === "function" ? deps.now() : Date.now()).toISOString().slice(0, 10);
  function keksSchluessel(u) { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } }
  function merkeTagesKekse(u, cookies) {
    const k = keksSchluessel(u);
    if (!k || !Array.isArray(cookies)) return;
    const liste = cookies.filter((c) => c && typeof c.name === "string" && typeof c.value === "string").slice(0, 200)
      .map((c) => ({ name: c.name, value: c.value, ...(typeof c.domain === "string" ? { domain: c.domain } : {}), path: typeof c.path === "string" ? c.path : "/",
        ...(c.secure === true ? { secure: true } : {}), ...(c.httpOnly === true ? { httpOnly: true } : {}), ...(["Strict", "Lax", "None"].includes(c.sameSite) ? { sameSite: c.sameSite } : {}) }));
    tagesKeksDose.delete(k);
    tagesKeksDose.set(k, { tag: keksTag(), cookies: liste });
    while (tagesKeksDose.size > 500) tagesKeksDose.delete(tagesKeksDose.keys().next().value);
  }

  async function rendere(url, params, ao, zusatz) {
    if (!render) return { ok: false, grund: "render: kein Renderer verfuegbar" };
    try {
      const r = await imKrawlNetz(() => render(url, renderOpts(url, params, ao, zusatz))); // M17.4: Platz im Abruf-Fenster
      if (r && r.ok && params.sitzung !== true && kfg.tagesKekse === true && Array.isArray(r.cookies)) merkeTagesKekse(url, r.cookies);
      if (r && r.ok && params.sitzung === true && Array.isArray(r.cookies)) {
        merkeSetCookies(ao.host, r.cookies.map((c) => `${c.name}=${c.value}` + (c.secure ? "; Secure" : "")), /^https:/i.test(String(url)));
      }
      return r && typeof r === "object" ? r : { ok: false, grund: "render: keine Antwort" };
    } catch (e) {
      return { ok: false, grund: "render: " + msg(e) };
    }
  }

  /** Gerendertes Ergebnis -> Karte, mit den Render-Feldern in details. */
  async function karteAusRender(url, params, r, opts = {}) {
    const k = await baueKartenAntwort(url, params, r, opts);
    k.details.gerendert = true;
    if (Array.isArray(r.aktionen) && r.aktionen.length) k.details.aktionen = r.aktionen;
    if (typeof r.screenshot === "string") {
      k.details.screenshot = r.screenshot;
      if (fluechtig) fluechtig.merke(r.screenshot); // M36 Review W1: Frist ab fertigem Render
      if (typeof r.html === "string" && r.screenshot.endsWith(".png")) {
        const domPfad = r.screenshot.slice(0, -4) + ".dom.html";
        try { dfs.writeFileSync(domPfad, r.html, { encoding: "utf8", mode: 0o600 }); k.details.dom = domPfad; if (fluechtig) fluechtig.merke(domPfad); } catch { /* entbehrlich */ }
      }
    }
    if (sparModus(params) && Number.isFinite(r.tracker)) k.details.trackerGeblockt = r.tracker;
    if (typeof r.sandbox === "boolean") k.details.sandbox = r.sandbox;
    // M9.6: der Browser hat Overlays/Scroll-Sperren entfernt (standardRender softlock) - nur an der Karte, nie am Fehler.
    if (r.softlock === true && k.details.ok !== false) k.details.softlock = true;
    return k;
  }

  /** M9.6: softlockLesen fail-open (ein Fehler der Hilfe ist kein Kartenfehler) -> Ergebnis mit html oder null. */
  let softlockLetzt = null; // x10: dieselbe Seite wird oft zweimal geprueft (Vorab-Extraktion, Karte)
  function softlockSicher(html, url) {
    if (typeof html !== "string" || !html) return null;
    if (softlockLetzt && softlockLetzt.html === html && softlockLetzt.url === url) return softlockLetzt.r;
    let r;
    try {
      const x = softlockLesen(html, { url });
      r = x && x.softlock === true && typeof x.html === "string" ? x : null;
    } catch {
      r = null;
    }
    softlockLetzt = { html, url, r };
    return r;
  }

  /**
   * M9.6 Hardlock: Anmeldeseite (Passwortformular, kaum Text daneben) bei 401/403, als Ziel einer Weiterleitung auf
   * einen Login-Pfad oder als ganze 200-Antwort ohne verdeckten Inhalt. Challenge/CAPTCHA gehen vor (sperrGrund).
   */
  function istHardlock(gef, url) {
    const html = gef && typeof gef.html === "string" ? gef.html : gef && typeof gef.body === "string" ? gef.body : "";
    if (!html || sperrGrund(gef) !== null) return false;
    const st = gef && Number.isFinite(Number(gef.status)) ? Number(gef.status) : 200;
    if (st >= 400 && st !== 401 && st !== 403) return false;
    // Korrektur 1 (Fund 1): nur verdeckter HTML-Text hebt den Hardlock auf; JSON/Meta (og:description der Login-Seite) nie.
    // x10: Softlock nur pruefen, wenn das Ergebnis zaehlt (Anmeldeseite oder Login-Weiterleitung) - Ergebnis gleich.
    const softlock = () => {
      const slr = st < 400 ? softlockSicher(html, url) : null;
      return slr !== null && !slr.arten.includes("json") && !slr.arten.includes("meta");
    };
    if (anmeldeSeite(html)) return !softlock();
    // Weiterleitung auf einen Login-Pfad ohne Inhalt (SSO-Seite ohne eigenes Passwortfeld).
    let ziel = null;
    try { ziel = typeof gef.url === "string" && gef.url !== url ? new URL(gef.url) : null; } catch { ziel = null; }
    return Boolean(ziel) && LOGIN_PFAD_RE.test(ziel.pathname) && !softlock() && wenigerSichtbareWoerter(html, JS_WOERTER_GRENZE);
  }

  /** Retry-After in Sekunden bei 429/503, sonst null (Sekunden oder HTTP-Datum). */
  function retryAfterSek(gef) {
    const st = Number(gef && gef.status);
    if (st !== 429 && st !== 503) return null;
    const roh = gef.headers && gef.headers["retry-after"];
    if (roh === undefined || roh === null || String(roh).trim() === "") return null;
    const s = String(roh).trim();
    if (/^\d+$/.test(s)) return Number(s);
    // Korrektur 1: nur ein HTTP-Datum (IMF-fixdate, RFC 850, asctime) - "1.5" oder "-3" gelten als fehlend.
    if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? +[\dA-Za-z]/.test(s)) return null;
    const t = Date.parse(s);
    return Number.isFinite(t) ? Math.max(0, Math.ceil((t - now()) / 1000)) : null;
  }

  /**
   * M9.3 Sperren abwarten: 429/503 mit Retry-After (Sekunden oder Datum) wird exakt abgewartet, 429 ohne Retry-After
   * mit wachsendem Abstand plus Zufallsanteil (RUECKZUG_MS * 2^n, +0..50 %); hoechstens kfg.wiederholungen (0..2)
   * Wiederholungen, und nur, solange die Pause ins Restbudget des Aufrufs passt (wartenMaxMs, Kappe je Aufruf).
   * 503 ohne Retry-After ist keine Drosselung (Bot-Sperre/Fehler wie bisher). -> {gef, rateLimit?: Grund}.
   */
  async function holeMitWarten(url, o) {
    const konto = AUFRUF.getStore() || { wartenRest: kfg.wartenMaxMs };
    let gef = await fetchHtml(url, o);
    for (let n = 0; ; n += 1) {
      let tSig; // M18 T9(2)
      const ra = retryAfterSek(gef);
      // M19.4: Drossel- oder Sperrsignal an die Bremse des laufenden grossen Crawls (falls aktiv)
      { const kr = KRAWL.getStore(); const st = Number(gef && gef.status); if (kr && kr.signal && (st === 429 || st === 503 || sperrGrund(gef) !== null)) tSig = kr.signal(ra, KRAWL_ABRUF.getStore()); }
      // Korrektur 1: Bot-Sperre/CAPTCHA wird nie gewartet - Verhalten wie 40142c2 (mit Retry-After rate-limit, sonst
      // weiter zu sperrGrund: captcha bzw. Browserversuch).
      if (sperrGrund(gef) !== null) return ra !== null ? { gef, rateLimit: `rate-limit (Retry-After ${ra} s)` } : { gef };
      if (ra === null && Number(gef && gef.status) !== 429) return { gef };
      const grund = ra !== null ? `rate-limit (Retry-After ${ra} s)` : "rate-limit (HTTP 429)";
      if (n >= kfg.wiederholungen) return { gef, rateLimit: grund };
      const ms = ra !== null ? ra * 1000 : Math.round(RUECKZUG_MS * 2 ** n * (1 + Math.random() * 0.5));
      const krw = KRAWL.getStore();
      // M19.4 K2 (Q1): mit Bremse ist die laufende Pause schon vom Rest abgezogen - nur der Teil darueber hinaus zaehlt
      const extra = krw && krw.wiederholung ? ms - Math.min(ms, krw.pauseRest(tSig)) : ms; // M18 T9(2): Zeitmarke des Signals
      if (extra > konto.wartenRest) return { gef, rateLimit: grund };
      konto.wartenRest -= extra;
      if (krw && krw.wiederholung) {
        // M19.4 K1 (P3c): mit Bremse gibt die Wiederholung ihren Platz frei, schlaeft und holt sich erst nach der Pause
        // und innerhalb der Grenze wieder einen.
        const neu = await krw.wiederholung(ms, () => fetchHtml(url, o));
        if (neu === null) return { gef, rateLimit: grund }; // Q3: Crawl abgebrochen/beendet - nicht mehr senden
        if (neu === TIEF_AUSGELASSEN) return { gef, ausgelassen: true }; // M18 T4: Zeit um, Seite faellt weg
        gef = neu;
        continue;
      }
      await sleep(ms);
      gef = await fetchHtml(url, o);
    }
  }

  /** Abruf einer Seite mit Warten auf Sperren (holeMitWarten) und Sitzungs-Keksen. */
  async function holeSeite(url, params, ao, bedingt = null) {
    const o0 = optsFuer(url, ao);
    const o = bedingt ? { ...o0, extraHeaders: { ...(o0.extraHeaders || {}), ...bedingt }, extraHeadersOrigin: o0.extraHeaders ? o0.extraHeadersOrigin : new URL(url).origin } : o0;
    const { gef, rateLimit, ausgelassen } = await holeMitWarten(url, o);
    if (ausgelassen) return { gef, ausgelassen: true }; // M18 T4
    // Review M7 (W5): Set-Cookie nur, wenn die Antwort vom Host der Sitzung stammt.
    const vonHost = !gef || typeof gef.url !== "string" || hostVon(gef.url) === ao.host;
    if (params.sitzung === true && gef && gef.headers && vonHost) {
      merkeSetCookies(ao.host, gef.headers["set-cookie"], /^https:/i.test(typeof gef.url === "string" ? gef.url : url));
    }
    return rateLimit !== undefined ? { gef, rateLimit } : { gef };
  }

  /** Bot-Sperre/CAPTCHA erkennen (nur benennen, nie umgehen) -> "captcha" | "bot-sperre" | null. */
  function sperrGrund(gef) {
    const html = gef && typeof gef.html === "string" ? gef.html : gef && typeof gef.body === "string" ? gef.body : "";
    if (!html) return null;
    const st = Number.isFinite(Number(gef.status)) ? Number(gef.status) : 200;
    const sperrStatus = st === 403 || st === 429 || st === 503;
    if (!sperrStatus && !(st === 200 && wenigerSichtbareWoerter(html, JS_WOERTER_GRENZE))) return null;
    // Review M7 (W8): bei 200 zaehlt nur eine Challenge - ein kurzes Kontaktformular mit
    // reCAPTCHA ist eine normale Seite und bleibt eine Karte wie in 0.2.0.
    // Cloudflare-Zwischenseite ("Just a moment", cf-chl): die Pruefung loest sich in einem echten Browser meist selbst
    // (verwaltete Pruefung, auch mit Turnstile-Feld) - zuerst Bot-Sperre, damit sperrKarte den Browser warten laesst;
    // bleibt danach ein CAPTCHA stehen, meldet sperrKarte "captcha" wie bisher (nie geloest, nie umgangen).
    if (sperrStatus && CF_ZWISCHENSEITE_RE.test(html)) return "bot-sperre";
    if (sperrStatus && CAPTCHA_RE.test(html)) return "captcha";
    if (CHALLENGE_RE.test(html) || (/Access Denied/i.test(html) && /Reference #/i.test(html))) return "bot-sperre";
    return null;
  }

  async function sperrKarte(url, params, ao, gef, grund) {
    const gerettet = await gemessen("rettung", () => rettungsKarte(url, params, grund, [])); // Zeitprofil
    if (gerettet) return gerettet;
    let sperre = grund;
    // Tempo 21.12. (archivParallel): die Archivkopie startet schon nach archivVorlaufMs neben dem Browser statt erst nach
    // dessen Freigabe-Wartezeit; kommt der Browser durch, wird sie verworfen (dafuer sieht archive.org die Adresse auch dann).
    let archivP = null;
    let archivAus = false;
    if (kfg.archivParallel === true && kfg.archivKopien === true && params[OHNE_ARCHIV] !== true && sperre === "bot-sperre" && params.render !== "nie" && render) {
      archivP = new Promise((r) => setTimeout(r, kfg.archivVorlaufMs))
        .then(() => (archivAus ? null : gemessen("archiv", () => archivKarte(url, params, sperre)))).catch(() => null);
    }
    if (sperre === "bot-sperre" && params.render !== "nie" && render) {
      // Kekse nur im fluechtigen Browserkontext dieses Renderns (mit ihm verworfen): ohne sie kann die Freigabe-Seite
      // (z. B. cf_clearance) nie zur eigentlichen Seite weiterleiten.
      const r = await rendere(url, params, ao, { warteFreigabeMs: kfg.warteFreigabeMs, kekseImSpeicher: true }); // M9.3: Standard 10 s, Kappe 30 s
      // Nach einer Bot-Sperre zaehlt ein CAPTCHA im Browser auch bei Status 200.
      const nachher = r && r.ok ? sperrGrund(r) || (CAPTCHA_RE.test(String(r.html || "")) ? "captcha" : null) : null;
      if (r && r.ok && !nachher) {
        archivAus = true;
        const k = await karteAusRender(url, params, r);
        k.details.durchkommen = "browser";
        return k;
      }
      if (nachher === "captcha") sperre = "captcha";
    }
    if (archivP) {
      const k = await archivP;
      if (k && k.details.archiv && k.details.archiv.sperre !== sperre) { // Browser sah ein CAPTCHA: Kopfzeile wie ohne Schalter
        const alt = archivKopf(k.details.archiv);
        k.details.archiv = { ...k.details.archiv, sperre };
        const c0 = k.content && k.content[0];
        if (c0 && c0.type === "text" && c0.text.startsWith(alt)) {
          k.content[0] = { ...c0, text: archivKopf(k.details.archiv) + c0.text.slice(alt.length) };
          k.details.tokens = zaehleSicher(k.content[0].text);
        }
      }
      if (k) return k;
      return karteFehler(url, sperre, typeof gef.html === "string" ? gef.html : null, "karte", null, undefined, undefined, HINWEIS_SPERRE);
    }
    // M28: letzter Weg bei einer Bot-Sperre - eine vorhandene Archivkopie der Wayback Machine (Schalter archivKopien).
    if (kfg.archivKopien === true && params[OHNE_ARCHIV] !== true && (sperre === "captcha" || sperre === "bot-sperre")) {
      const k = await gemessen("archiv", () => archivKarte(url, params, sperre)); // Zeitprofil
      if (k) return k;
    }
    const html = typeof gef.html === "string" ? gef.html : null;
    return karteFehler(url, sperre, html, "karte", null, undefined, undefined, HINWEIS_SPERRE);
  }

  /**
   * M28: Karte aus der naechsten vorhandenen Wayback-Kopie (nur lesen, nie /save): Verfuegbarkeits-API, dann der
   * Snapshot im Originalformat (id_). null, wenn keine Kopie da ist, ein Abruf scheitert oder die Kopie gesperrt ist.
   */
  function archivOpts(params) {
    return mitSparen({ fetchImpl: deps.fetchImpl, lookup: deps.lookup, userAgent: effektiverUserAgent(uaEigen), dnsPin: kfg.dnsPin, land: uaOpts.land, ...suchWeg }, params);
  }
  /** M28: Zeitstempel der naechsten Wayback-Kopie mit Status 200 (14 Ziffern) oder null; nur lesen. */
  async function archivSchnappschuss(url, opts, frueh = false, info = {}) {
    let snap = null;
    try {
      // frueh (tote Adressen): die aelteste Kopie - die juengste zeigt bei verschwundenen Seiten oft schon eine Umleitung
      const a = await fetchHtml("https://archive.org/wayback/available?url=" + encodeURIComponent(url) + (frueh ? "&timestamp=19960101" : ""), { ...opts, art: "text" });
      const roh = a && typeof a.html === "string" ? a.html : a && typeof a.body === "string" ? a.body : "";
      if (!a || a.ok === false || !roh) { info.fehler = true; return null; } // tote Adressen: Dienst gestoert, nicht "keine Kopie"
      const c = JSON.parse(roh)?.archived_snapshots?.closest;
      if (c && c.available === true && String(c.status) === "200" && /^\d{14}$/.test(String(c.timestamp))) snap = String(c.timestamp);
      // Naechste Kopie keine echte Seite (z. B. archivierte Sperrseite mit 204/403): die juengste Kopie mit Status 200 (CDX).
      // Live 14.12.: die Verfuegbarkeits-API meldet zeitweise {"archived_snapshots":{}, "error":{"code":"timeout"}} -
      // dann ebenfalls einmal CDX.
      const apiFehler = JSON.parse(roh)?.error;
      if (!snap && ((c && c.available === true) || apiFehler)) {
        const x = await fetchHtml("https://web.archive.org/cdx/search/cdx?url=" + encodeURIComponent(url) + "&output=json&fl=timestamp,statuscode&filter=statuscode:200&limit=" + (frueh ? "1" : "-1"), { ...opts, art: "text" });
        const rx = x && typeof x.html === "string" ? x.html : x && typeof x.body === "string" ? x.body : "";
        const zeilen = x && x.ok !== false && rx ? JSON.parse(rx) : [];
        const letzte = Array.isArray(zeilen) && zeilen.length > 1 ? zeilen[zeilen.length - 1] : null;
        if (letzte && /^\d{14}$/.test(String(letzte[0])) && String(letzte[1]) === "200") snap = String(letzte[0]);
        if (!snap && apiFehler && !(x && x.ok !== false && rx)) info.fehler = true;
      }
    } catch { info.fehler = true; return null; }
    return snap;
  }
  /** M28: Abrufadresse eines Schnappschusses im Originalformat (id_), nur im Snapshot-Bereich; sonst null. */
  function archivAdresse(snap, url) {
    try {
      const su = new URL("https://web.archive.org/web/" + snap + "id_/" + new URL(url).href);
      return su.host === "web.archive.org" && su.pathname.startsWith("/web/" + snap + "id_/") ? su.href : null;
    } catch { return null; }
  }
  async function archivKarte(url, params, sperre) {
    const opts = archivOpts(params);
    const snap = await archivSchnappschuss(url, opts);
    if (!snap) return null;
    // M28 K3: Original normalisiert anhaengen und pruefen, dass der Pfad im Snapshot-Bereich bleibt (kein /save per ../).
    let snapUrl;
    try {
      snapUrl = "https://web.archive.org/web/" + snap + "id_/" + new URL(url).href;
      const su = new URL(snapUrl);
      if (su.host !== "web.archive.org" || !su.pathname.startsWith("/web/" + snap + "id_/")) return null;
      snapUrl = su.href;
    } catch { return null; }
    let gef;
    try { gef = await fetchHtml(snapUrl, opts); } catch { return null; }
    if (!gef || gef.ok === false || typeof gef.html !== "string" || (Number.isFinite(Number(gef.status)) && Number(gef.status) >= 400) || sperrGrund(gef) !== null) return null;
    const k = await baueKartenAntwort(url, { ...params, [SUCHE_FRAGE]: true }, gef, { archiv: snapUrl }); // keine llms.txt-Rettung
    // K2: eine duenne Kopie rettet nur Frage/Ueberblick aus dem Volltext; die reine Karte bleibt sonst die Sperrkarte
    const rettbar = (params[FRAGE_EINZEL] === true || params[UEBERBLICK_EINZEL] === true) && frageRettbar(k);
    if (!k || !k.details || !(k.details.ok === true || rettbar)) return null;
    const archiv = { quelle: "wayback", zeitpunkt: snap.slice(0, 4) + "-" + snap.slice(4, 6) + "-" + snap.slice(6, 8) + "T" + snap.slice(8, 10) + ":" + snap.slice(10, 12) + ":" + snap.slice(12, 14) + "Z", url: anzeigenUrl(snapUrl), sperre }; // K4: maskiert
    k.details.archiv = archiv;
    if (k.details.ok === true && Array.isArray(k.content) && k.content[0] && k.content[0].type === "text") {
      k.content[0] = { ...k.content[0], text: archivKopf(archiv) + k.content[0].text };
      k.details.tokens = zaehleSicher(k.content[0].text);
    }
    return k;
  }

  /** Warum eine lesbare Rohseite fuer eine Frage trotzdem gerendert wird: {marke in details, zusatz fuer rendere} oder null. */
  function renderAnlass(html, frage) {
    // Datenblatt Weg 3: Produktseiten (schema.org Product/Offer, og:type product) aufgeklappt lesen - Datenblaetter stehen
    // oft erst nach JavaScript bzw. in Reitern.
    if (kfg.datenblattAufklappen === true && istProduktSeite(html)) {
      let paare = 0;
      try { paare = datenblattPaare(html).length; } catch { paare = 0; }
      if (paare < DATENBLATT_RENDER_UNTER) return { marke: "datenblattGerendert", zusatz: { aufklappen: true } };
    }
    // Runde 3: die Rohfassung ist sichtbar unfertig (kaum Text, Ladehinweise, Preisfrage ohne Preis)
    return ausf && rohUnfertig(html, frage) ? { marke: "unfertigGerendert" } : null;
  }

  /** Karte aus einer Abrufantwort, bei render auto mit Browser-Nachladen nach js-erforderlich. */
  async function karteMitRenderAuto(url, params, gef, ao, opts = {}) {
    const k = await baueKartenAntwort(url, params, gef, opts);
    // M19.3 G3: im Frage-Modus rendert auch eine Seite mit zu duennem Hauptinhalt (Inhalt oft erst per JavaScript).
    const mitFrage = params[FRAGE_EINZEL] === true || params[UEBERBLICK_EINZEL] === true; // L4: nur die Einzelseite mit frage (M25: oder ueberblick)
    const zuDuenn = mitFrage && /^zu wenige verwertbare Absaetze/.test(String(k.details.grund || "")) && !k.details.paywall;
    // Die Rohseite ergibt schon eine Karte, die Antwort steht aber vermutlich erst nach JavaScript da: zusaetzlich gerendert
    // lesen. Scheitert das Rendern, bleibt die Rohseite.
    const anlass = params[FRAGE_EINZEL] === true && k.details.ok !== false && k.details.cached !== true && (params.render ?? "auto") === "auto" && render && gef ? renderAnlass(gef.html, params.frage) : null;
    if (anlass) {
      const r = await rendere(url, params, ao, anlass.zusatz);
      if (r.ok && typeof r.html === "string" && sperrGrund(r) === null) {
        const kr = await karteAusRender(url, params, r, opts);
        if (kr.details.ok !== false) { kr.details[anlass.marke] = true; return kr; }
      }
      k.details[anlass.marke] = false;
      return k;
    }
    if (k.details.ok !== false || (k.details.grund !== "js-erforderlich" && !zuDuenn)) return k;
    if ((params.render ?? "auto") !== "auto" || !render) return k;
    const r = await rendere(url, params, ao);
    if (r.ok) return karteAusRender(url, params, r, opts);
    k.details.renderGrund = String(r.grund || "render fehlgeschlagen");
    return k;
  }

  /** Struktur-Ergebnis auf das Schema normalisieren: jedes Feld vorhanden, null wenn leer. */
  function normalisiereStruktur(roh, schema) {
    const daten = {};
    const belege = {};
    const rd = roh && typeof roh.daten === "object" && roh.daten ? roh.daten : {};
    const rb = roh && typeof roh.belege === "object" && roh.belege ? roh.belege : {};
    for (const f of Object.keys(schema.properties)) {
      const w = rd[f];
      daten[f] = w === undefined || w === "" ? null : w;
      if (daten[f] !== null && rb[f] && typeof rb[f] === "object") {
        belege[f] = { quelle: String(rb[f].quelle ?? ""), zitat: String(rb[f].zitat ?? "") };
      }
    }
    return { daten, belege };
  }

  /** Volltext ohne Karte speichern (grosser Crawl jenseits der Kappe). M17.4: extrahiere = Pool des Crawls
   *  (Hintergrund, nachrangig hinter den Karten). */
  async function nurSpeichern(url, gef, extrahiere = extract) {
    if (!gef || gef.ok === false || typeof gef.html !== "string" || (Number.isFinite(Number(gef.status)) && Number(gef.status) >= 400)) {
      return { ok: false, grund: "abruf: " + String((gef && (gef.grund || gef.status)) || "fehlgeschlagen") };
    }
    try {
      const ex = normalisiereExtract(await extrahiere(gef.html, url));
      if (ex.blocks.length === 0) return { ok: false, grund: "kein Text" };
      const alt = leseRohText(url);
      const info = speichere(url, ex);
      merkeHerkunft(url, endpunktVon(gef, url), rohVon(gef)); // H3
      return { ok: true, titel: ex.title, aenderung: alt === null ? "neu" : alt === info.text ? "gleich" : "geaendert" };
    } catch (e) {
      return { ok: false, grund: "Extraktor: " + msg(e) };
    }
  }

  // --- robots.txt und Sitemaps ---

  function parseRobots(text) {
    const gruppen = [];
    const sitemaps = [];
    let aktuell = null;
    let neueGruppe = true;
    for (const rohZeile of String(text || "").split(/\r?\n/)) {
      const raute = rohZeile.indexOf("#");
      const zeile = (raute < 0 ? rohZeile : rohZeile.slice(0, raute)).trim();
      const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(zeile);
      if (!m) continue;
      const k = m[1].toLowerCase();
      const v = m[2].trim();
      if (k === "sitemap") { if (v) sitemaps.push(v); continue; }
      if (k === "user-agent") {
        if (neueGruppe || !aktuell) { aktuell = { agents: [], regeln: [] }; gruppen.push(aktuell); }
        aktuell.agents.push(v.toLowerCase());
        neueGruppe = false;
        continue;
      }
      if (!aktuell) continue;
      neueGruppe = true;
      if (k === "disallow" || k === "allow") aktuell.regeln.push({ erlaubt: k === "allow", pfad: v });
      else if (k === "crawl-delay" && v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0) aktuell.crawlDelaySek = Number(v); // M17.3: nur gemeldet
    }
    const stern = gruppen.find((g) => g.agents.includes("*"));
    const crawlDelaySek = stern && Number.isFinite(stern.crawlDelaySek) ? stern.crawlDelaySek : null;
    return { regeln: stern ? stern.regeln.filter((r) => r.pfad) : [], sitemaps, crawlDelaySek };
  }

  /** M18 T8: Regel nach RFC 9309 - "*" beliebig viele Zeichen, "$" am Ende verankert; sonst Praefix. Die Laenge fuer
   *  den Vorrang bleibt die Laenge des Musters (robotsErlaubt). Ohne RegExp (robots.txt kommt von der Zielseite):
   *  Sternabgleich mit Ruecksprung zum letzten Stern, hoechstens O(Pfad x Muster). */
  function robotsMusterTrifft(pfad, r) {
    const roh = r.pfad;
    if (!roh.includes("*") && !roh.endsWith("$")) return pfad.startsWith(roh);
    const anker = roh.endsWith("$");
    const m = anker ? roh.slice(0, -1) : roh;
    let p = 0;
    let i = 0;
    let stern = -1;
    let merk = 0;
    while (p < pfad.length) {
      if (i < m.length && m[i] !== "*" && m[i] === pfad[p]) { p += 1; i += 1; continue; }
      if (i < m.length && m[i] === "*") { stern = i; merk = p; i += 1; continue; }
      if (i === m.length && !anker) return true; // Praefix genuegt
      if (stern < 0) return false;
      i = stern + 1;
      merk += 1;
      p = merk;
    }
    while (i < m.length && m[i] === "*") i += 1;
    return i === m.length;
  }

  /** Laengste passende Regel gewinnt; Allow schlaegt Disallow bei gleicher Laenge. */
  function robotsErlaubt(pfad, robots) {
    let beste = null;
    for (const r of robots.regeln) {
      if (!(robots.muster === true ? robotsMusterTrifft(pfad, r) : pfad.startsWith(r.pfad))) continue;
      if (!beste || r.pfad.length > beste.pfad.length || (r.pfad.length === beste.pfad.length && r.erlaubt)) beste = r;
    }
    return !beste || beste.erlaubt;
  }

  /** robots.txt/Sitemap als Art text; die HTML-Startseite von map ist eine Dokumentanfrage (art "navigation"). */
  async function holeText(url, ao, art = "text", merke = false) {
    if (!pruefeUrl(url).ok) return null;
    try {
      const r = await fetchHtml(url, { ...optsFuer(url, ao), art });
      if (!r || r.ok === false || typeof r.html !== "string") return null;
      if (Number.isFinite(Number(r.status)) && Number(r.status) >= 400) return null;
      if (merke) merkeHerkunft(url, endpunktVon(r, url), rohVon(r)); // H3: gelesene Seite (map-Startseite)
      return r.html;
    } catch {
      return null;
    }
  }

  /** Text des ersten <name>...</name> ohne Tags darin (Raender ohne Leerraum) oder null. */
  const xmlFeld = (block, name) => {
    for (const p of paare(block, name, { auf: "exakt" })) {
      const t = block.slice(p.innenStart, p.innenEnde);
      const k = t.lastIndexOf("<" + name + ">"); // <loc><loc>x</loc>: der innere zaehlt
      const innen = (k < 0 ? t : t.slice(k + name.length + 2)).trim();
      if (!innen.includes("<")) return innen.replace(/&amp;/g, "&");
    }
    return null;
  };

  /** Sitemap(-Index) eine Ebene tief lesen; .gz wird uebersprungen. -> [{url, lastmod?}] */
  const SITEMAP_DATEIEN_MAX = 50;
  const SITEMAP_URLS_MAX = 50000;
  async function leseSitemaps(quellen, ao, kappe = SITEMAP_URLS_MAX, weiter = () => true) {
    // Nacheinander geholt: auch Sitemaps zaehlen zur Last auf der Site (gleichzeitig 1 = seriell).
    // M18 Korrektur 1 (W3): weiter() false (Zeitgrenze des grossen Laufs) - keine weitere Sitemap-Datei.
    const besucht = new Set();
    const lese = async (adresse, ebene) => {
      if (besucht.has(adresse) || /\.gz$/i.test(adresse) || besucht.size >= SITEMAP_DATEIEN_MAX || urls.length >= kappe || !weiter()) return [];
      besucht.add(adresse);
      const text = await holeText(adresse, ao);
      if (!text) return [];
      const kinder = [];
      for (const p of paare(text, "url|sitemap", { auf: "exakt" })) {
        const block = text.slice(p.innenStart, p.innenEnde);
        const loc = xmlFeld(block, "loc");
        if (!loc) continue;
        if (p.name === "sitemap") {
          if (ebene === 0) kinder.push(loc);
        } else if (urls.length < kappe) {
          const lastmod = xmlFeld(block, "lastmod");
          urls.push(lastmod ? { url: loc, lastmod } : { url: loc });
        }
      }
      for (const k of kinder) await lese(k, 1);
    };
    const urls = []; // gekappt (Review M7 W6), kein Spread-push ueber grosse Listen
    for (const q of quellen) await lese(q, 0);
    return urls;
  }

  /**
   * robots.txt (je Host und Aufruf genau einmal, ueber dieselbe Verbindung wie die Sitemaps) und Sitemap-Saat.
   * -> {robots: Filter fuer siteKandidat (nur "beachten" sperrt), hinweis: Regeln zum Markieren (nur "nutzen"),
   *     crawlDelaySek (gemeldet, nie abgewartet; null ohne Zeile oder bei "ignorieren"), sitemapUrls}
   */
  /** Crawl-Tempo 20.12.: Gesamtarchiv einer Sphinx-Doku (download.html -> archives/*-docs-text.zip, gleicher Ursprung,
   *  z. B. docs.python.org). -> {text: Map url->Buffer, quelle, genutzt, ms} | null. Nur Arbeitsspeicher. */
  async function sammelArchivHolen(startUrl, params, ao) {
    const t0 = Date.now();
    const dir = startUrl.origin + startUrl.pathname.replace(/[^/]*$/, "");
    const seite = dir + "download.html";
    const { gef } = await holeSeiteNf(seite, params, ao);
    if (!gef || Number(gef.status) !== 200 || typeof gef.html !== "string") return null;
    const m = /href="([^"]*-docs-text\.zip)"/.exec(gef.html);
    if (!m) return null;
    const tu = new URL(m[1], seite);
    if (tu.origin !== startUrl.origin) return null;
    // Altersgrenze: Stand des Archivs (Last-Modified) hoechstens sammelMaxAlterTage vor dem Stand der Live-Seite
    // download.html (ohne Angabe: jetzt); ohne Datum des Archivs kein Archiv.
    const liveStand = Date.parse((gef.headers && gef.headers["last-modified"]) || "") || Date.now();
    const pruefeAlter = (lm, erg) => {
      const stand = Date.parse(lm || "");
      const iso = Number.isFinite(stand) ? new Date(stand).toISOString().slice(0, 10) : null;
      if (!Number.isFinite(stand) || liveStand - stand > kfg.sammelMaxAlterTage * 86400000) {
        return { text: new Map(), quelle: erg.quelle, genutzt: 0, ms: Date.now() - t0, stand: iso, verworfen: iso ? "zu alt (Stand " + iso + ", Live " + new Date(liveStand).toISOString().slice(0, 10) + ")" : "ohne Datum" };
      }
      return { ...erg, stand: iso };
    };
    const altA = kfg.crawlNachfragen === true ? nfHole(tu.href) : null;
    if (altA && Date.now() < altA.frischBis) {
      nfZahl.frisch += 1;
      return pruefeAlter(altA.lm, { text: altA.daten, quelle: tu.pathname.replace(/^.*\//, "") + " (frisch, aus dem Speicher)", genutzt: 0, ms: Date.now() - t0 });
    }
    const tb = await fetchBytes(tu.href, altA ? { ...uaOpts, extraHeaders: nfBedingung(altA), extraHeadersOrigin: tu.origin } : uaOpts);
    if (altA && tb && Number(tb.status) === 304) {
      nfZahl.gleich += 1;
      return pruefeAlter(altA.lm, { text: altA.daten, quelle: tu.pathname.replace(/^.*\//, "") + " (unveraendert, aus dem Speicher)", genutzt: 0, ms: Date.now() - t0 });
    }
    if (!tb || tb.ok !== true || !tb.bytes) return null;
    const text = new Map();
    for (const [name, b] of zipEintraege(tb.bytes, { filter: (n) => n.endsWith(".txt") })) {
      const rel = name.replace(/^[^/]+\//, "").replace(/\.txt$/, ".html");
      const u = new URL(rel, dir);
      text.set(u.origin + u.pathname, b);
      if (/(^|\/)index\.html$/.test(rel)) text.set(u.origin + u.pathname.replace(/index\.html$/, ""), b);
    }
    if (!text.size) return null;
    const v = kfg.crawlNachfragen === true ? nfValidatoren(tb.headers) : null;
    if (v) { let g = 0; for (const b of new Set(text.values())) g += b.length; nfMerke(tu.href, { ...v, daten: text, groesse: g }); }
    return pruefeAlter(tb.headers && tb.headers["last-modified"], { text, quelle: tu.pathname.replace(/^.*\//, ""), genutzt: 0, ms: Date.now() - t0 });
  }

  async function siteGrundlagen(startUrl, ao, { modus, sitemap, kappe, weiter }) {
    const { quellen, ...g } = await robotsGrundlage(startUrl, ao, { modus, sitemap });
    return { ...g, sitemapUrls: sitemap ? await leseSitemaps(quellen, ao, kappe, weiter) : [] };
  }
  /** robots-Teil von siteGrundlagen (M17.4 Korrektur 2: startFrueh liest die Sitemap danach im Hintergrund).
   *  -> {robots, hinweis, crawlDelaySek, quellen: Sitemaps aus robots.txt, dann /sitemap.xml} */
  async function robotsGrundlage(startUrl, ao, { modus, sitemap }) {
    const robotsText = modus !== "ignorieren" || sitemap ? await holeText(startUrl.origin + "/robots.txt", ao) : null;
    const r = parseRobots(robotsText);
    return {
      robots: modus === "beachten" ? r : { regeln: [], sitemaps: r.sitemaps },
      hinweis: modus === "nutzen" ? r : null,
      crawlDelaySek: modus === "ignorieren" ? null : r.crawlDelaySek,
      quellen: [...r.sitemaps, startUrl.origin + "/sitemap.xml"].filter((q, i, a) => a.indexOf(q) === i),
    };
  }

  /** M17.3 ("nutzen"): sperrt robots.txt diese normierte URL? Ohne Hinweisregeln nie. */
  const robotsGesperrt = (norm, hinweis) => hinweis !== null && !robotsErlaubt(new URL(norm).pathname, hinweis);
  const ROBOTS_MARKE = " (robots.txt: gesperrt)";

  const ohneWww = (h) => h.replace(/^www\./i, "");
  /** URL normalisieren und gegen Host, Seitentyp und robots pruefen -> norm-URL | null. */
  function siteKandidat(roh, basis, startUrl, robots) {
    let u;
    try { u = new URL(String(roh).trim(), basis); } catch { return null; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (ohneWww(u.hostname) !== ohneWww(startUrl.hostname) || u.port !== startUrl.port) return null;
    if (NICHT_SEITE_RE.test(u.pathname)) return null;
    if (!robotsErlaubt(u.pathname, robots)) return null;
    return u.origin + u.pathname;
  }

  /** M19.3 G1/L3, M19.4 K1 P5: href -> sichtbarer Linktext (erstes Vorkommen), fuer den frage-geleiteten Crawl.
   *  Wirklich linear: die naechste Fundstelle von ">" und "</a" wird zwischengespeichert (nie zweimal bis zum Ende
   *  gesucht); Kleinschreibung nur ASCII (Indizes bleiben gleich, auch mit U+0130); "</a" zaehlt nur mit folgendem
   *  ">" oder Leerraum (nicht "</abbr>"); Tag-Ende hoechstens 2 000 Zeichen nach "<a", Linktext aus hoechstens
   *  2 000 Zeichen, gekappt auf 200 Zeichen. */
  function linkTexteAusHtml(html) {
    const out = new Map();
    const h = String(html || "");
    const lc = h.replace(/[A-Z]+/g, (x) => x.toLowerCase());
    const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
    const leer = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12;
    const naechstesGt = naechste(lc, ">");
    let zu = -2; // naechstes gueltiges "</a" (-1 = keins mehr)
    const naechstesZu = (ab) => {
      if (zu === -1 || zu >= ab) return zu;
      let j = ab;
      for (;;) {
        j = lc.indexOf("</a", j);
        if (j < 0) { zu = -1; return zu; }
        const c = lc.charCodeAt(j + 3);
        if (c === 62 || leer(c)) { zu = j; return zu; }
        j += 3;
      }
    };
    let i = 0;
    while ((i = lc.indexOf("<a", i)) >= 0) {
      const z = lc.charCodeAt(i + 2);
      if (!(leer(z) || z === 47 || z === 62)) { i += 2; continue; } // nur <a ...>, nicht <abbr>/<area>/<aside>
      const ende = naechstesGt(i);
      if (ende < 0) break;
      if (ende - i > 2000) { i += 2; continue; }
      const m = HREF.exec(h.slice(i, ende));
      i = ende + 1;
      if (!m) continue;
      const href = (m[1] ?? m[2] ?? m[3] ?? "").trim();
      if (!href || href.startsWith("#") || out.has(href)) continue;
      const zuPos = naechstesZu(i);
      if (zuPos < 0 || zuPos - i > 2000) { out.set(href, ""); continue; }
      out.set(href, h.slice(i, zuPos).replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim().slice(0, 200));
    }
    return out;
  }

  // --- map: ---

  /** Start-URL von map:/crawl: pruefen -> {start, startUrl} | {fehler: Fehlerkarte}. */
  function pruefeStart(wert, feld) {
    const start = typeof wert === "string" ? wert.trim() : "";
    if (!start) return { fehler: karteFehler("", `keine url uebergeben (${feld})`, null, "karte") };
    const pr = pruefeUrl(start);
    if (!pr.ok) return { fehler: karteFehler(start, "SSRF-Guard (M3): " + pr.grund, null, "karte") };
    try {
      return { start, startUrl: new URL(start) };
    } catch {
      return { fehler: karteFehler(start, "url ist keine gueltige Adresse", null, "karte") };
    }
  }

  async function mapAusfuehren(params) {
    const { start, startUrl, fehler } = pruefeStart(params.map, "map");
    if (fehler) return fehler;
    const limit = klemm(params.limit, 1, 5000, MAP_LIMIT_STANDARD);
    const ao = abrufOpts(start, params);
    // Sitemaps nur so weit lesen, wie das Ergebnis braucht (Reserve fuer Ausfilterung); mit suche alles.
    const kappe = typeof params.suche === "string" && params.suche.trim() ? SITEMAP_URLS_MAX : Math.min(SITEMAP_URLS_MAX, Math.max(1000, limit * 2));
    const modus = robotsModus(params);
    const { robots, hinweis, sitemapUrls } = await siteGrundlagen(startUrl, ao, { modus, sitemap: true, kappe });
    const gefunden = new Map();
    // M17.3: gesperrte URLs ("nutzen") bleiben in der Liste und tragen robots:"gesperrt".
    const nimm = (n, e) => gefunden.set(n, robotsGesperrt(n, hinweis) ? { ...e, robots: "gesperrt" } : e);
    for (const e of sitemapUrls) {
      const n = siteKandidat(e.url, startUrl, startUrl, robots);
      if (n && !gefunden.has(n)) nimm(n, e.lastmod ? { url: n, quelle: "sitemap", lastmod: e.lastmod } : { url: n, quelle: "sitemap" });
    }
    // robots.txt gilt auch fuer die Startseite (Folge-Review M7): gesperrt = keine Startseiten-Links (nur "beachten";
    // unter "nutzen" ist die Start-URL ausdruecklich verlangt).
    const seite = robotsErlaubt(startUrl.pathname, robots) ? await holeText(start, ao, "navigation", true) : null;
    for (const h of linksAusHtml(seite)) {
      const n = siteKandidat(h, start, startUrl, robots);
      if (n && !gefunden.has(n)) nimm(n, { url: n, quelle: "seite" });
    }
    let urls = [...gefunden.values()];
    const suche = typeof params.suche === "string" ? params.suche.trim().toLowerCase() : "";
    if (suche) {
      const woerter = suche.split(/\s+/);
      const wertung = (e) => {
        let p = new URL(e.url).pathname;
        try { p = decodeURIComponent(p); } catch {} // ungueltige Kodierung -> roher Pfad
        p = p.toLowerCase();
        return woerter.filter((w) => p.includes(w)).length;
      };
      urls = urls
        .map((e, i) => ({ e, i, w: wertung(e) }))
        .filter((x) => x.w > 0)
        .sort((a, b) => b.w - a.w || a.i - b.i)
        .map((x) => x.e);
    } else if (hinweis) {
      // M17.3: gesperrte nach allen offenen (stabil); Treffer von suche bleiben in ihrer Rangfolge.
      urls = [...urls.filter((e) => !e.robots), ...urls.filter((e) => e.robots)];
    }
    urls = urls.slice(0, limit);
    const quellen = { sitemap: urls.filter((e) => e.quelle === "sitemap").length, seite: urls.filter((e) => e.quelle === "seite").length };
    const budget = leseBudget(params);
    const kopf = ["Weblese-Map", `Start: ${anzeigenUrl(start)}`, `URLs: ${urls.length} (sitemap ${quellen.sitemap}, seite ${quellen.seite})`];
    const linien = [...kopf];
    let gezeigt = 0;
    for (const e of urls) {
      const zeile = `- ${anzeigenUrl(e.url)}` + (e.robots ? ROBOTS_MARKE : "");
      const probe = [...linien, zeile].join("\n");
      if (zaehleSicher(probe) > budget - 20) break;
      linien.push(zeile);
      gezeigt += 1;
    }
    if (gezeigt < urls.length) linien.push(`… und ${urls.length - gezeigt} weitere (details.map)`);
    const text = linien.join("\n");
    return {
      content: [{ type: "text", text }],
      details: {
        ok: true,
        mode: "map",
        url: anzeigenUrl(start),
        cached: false,
        tokens: zaehleSicher(text),
        map: {
          start: anzeigenUrl(start),
          anzahl: urls.length,
          quellen,
          ...(hinweis ? { robotsGesperrt: urls.filter((e) => e.robots).length } : {}),
          urls: urls.map((e) => ({ ...e, url: anzeigenUrl(e.url) })),
        },
      },
    };
  }

  // --- grosser Crawl (crawl: + gross:true) ---

  const crawlMemoPfad = (u) => path.join(stateDir, "crawl", sha16(u) + ".json");
  function leseCrawlMemo(u) {
    try {
      const m = JSON.parse(dfs.readFileSync(crawlMemoPfad(u), "utf8"));
      return m && typeof m.zeit === "string" && Array.isArray(m.links) ? m : null;
    } catch {
      return null;
    }
  }
  function schreibeCrawlMemo(u, links, eintrag) {
    gemessenSync("store", () => schreibeCrawlMemoRoh(u, links, eintrag)); // M17.1
  }
  function schreibeCrawlMemoRoh(u, links, eintrag) {
    try {
      anlegen(stateDir);
      anlegen(path.join(stateDir, "crawl"));
      dfs.writeFileSync(crawlMemoPfad(u), JSON.stringify({ zeit: new Date(now()).toISOString(), titel: eintrag.titel ?? null, links: links.slice(0, 2000) }), "utf8");
    } catch { /* entbehrlich wie der Store */ }
  }

  const abrufbar = (gef) => Boolean(gef && gef.ok !== false && typeof gef.html === "string" && !(Number(gef.status) >= 400));

  /**
   * M17.4: Extraktions-Pool eines grossen Crawls. Hoechstens poolGroesse (extraktorPool) Extraktionen gleichzeitig,
   * Karten (vorrang) vor Hintergrund-Speichern. vorab(html, url) startet eine Karten-Extraktion vor dem Zuschnitt; der
   * spaetere extract-Aufruf mit derselben Eingabe (baueKartenAntwort oder nurSpeichern) uebernimmt sie genau einmal,
   * auch ihren Fehler. ende() wartet nicht abgeholte Vorab-Extraktionen ab (keine Arbeit nach der Rueckkehr).
   * Zeitprofil: Warten auf einen Platz = warteschlange, Extraktion = extraktor (Summen).
   */
  function krawlKontext(z) {
    let aktiv = 0;
    const vorne = [];
    const hinten = [];
    const vorrat = new Map();
    const alle = [];
    const gib = () => {
      const naechste = vorne.shift() || hinten.shift();
      if (naechste) naechste();
      else aktiv -= 1;
    };
    const begrenzt = async (html, url, vorrang) => {
      const t = uhr(z);
      if (aktiv < poolGroesse) aktiv += 1;
      else await new Promise((r) => (vorrang ? vorne : hinten).push(r));
      buche(z, "warteschlange", t);
      try { return await gemessen("extraktor", () => extractMerkend(html, url)); } finally { gib(); }
    };
    return {
      netz: (fn) => fn(),
      extrahiere(html, url, vorrang) {
        const v = vorrat.get(url);
        if (v && v.html === html) { vorrat.delete(url); return v.p; }
        return begrenzt(html, url, vorrang);
      },
      vorab(html, url) {
        if (vorrat.has(url)) return;
        const p = begrenzt(html, url, true);
        p.catch(() => {}); // Fehler traegt der abholende Aufruf
        vorrat.set(url, { html, p });
        alle.push(p);
      },
      async ende() {
        await Promise.allSettled(alle);
        vorrat.clear();
      },
    };
  }

  /** M29 Review B1/W1: der Index-Eintrag entsteht erst mit der ersten Seite, laeuft-Zaehler schuetzt ihn waehrend des
   *  Crawls vor Frist und Verdraengen; ein leerer Eintrag wird auf jedem Weg entfernt. */
  /**
   * Tempo 21.12. (frageVorbetten): bildet je neu erfasster Seite des Website-Index dieselben Stuecke wie spaeter frageAntwort
   * (Zeilen des Volltexts, die auf frueheren Seiten noch nicht standen; Seitentitel davor wie mit crawlSeitenwahl) und
   * schickt sie dem Modell-Dienst zum Vorbetten - ein Auftrag zugleich, nach dem Crawl kein neuer mehr. Weicht die spaetere
   * Auswahl ab (Titelvorrang), fehlen nur Treffer im Zwischenspeicher; das Ergebnis der Frage bleibt dasselbe.
   */
  function erzeugeVorbetter(frage) {
    const zeilen = new Set();
    const mitKopf = Boolean(breit);
    const mitTitel = kfg.crawlSeitenwahl === true;
    const warte = [];
    let laeuft = false;
    let offen = 0;
    let neu = true;
    let aus = false;
    const pumpe = () => {
      if (laeuft || aus || (warte.length === 0 && offen === 0)) return;
      laeuft = true;
      const stapel = warte.splice(0);
      rangVorbetten(kfg, frage, stapel, neu).then((n) => { offen = n; }, () => { offen = 0; }).finally(() => { laeuft = false; pumpe(); });
      neu = false;
    };
    return {
      seite(url, seite) {
        if (aus || !seite || typeof seite.voll !== "string") return;
        const absaetze = [];
        for (const z of seite.voll.split("\n")) { const t = z.trim(); if (t && !zeilen.has(t)) { absaetze.push({ url, text: t }); zeilen.add(t); } }
        const koepfe = seite.koepfe || null;
        for (const x of stueckeBauen(absaetze, mitKopf, () => koepfe)) {
          const t = x.rang ?? x.text;
          warte.push(mitTitel && seite.titel ? seite.titel + "\n" + t : t);
        }
        pumpe();
      },
      ende() { aus = true; warte.length = 0; },
    };
  }
  async function crawlGross(params) {
    const wi = { idx: null };
    let erg;
    try { erg = await crawlGrossKern(params, wi); }
    finally {
      const e = wi.idx;
      if (e) {
        e.laeuft -= 1;
        if (e.seiten.size === 0 && e.laeuft <= 0) wIndex.entferne(e);
        else wIndex.stutze(e.sitzung, e);
      }
    }
    if (wi.idx && erg && typeof erg === "object") erg[WI_EINTRAG] = wi.idx;
    return erg;
  }
  async function crawlGrossKern(params, wi) {
    const { start, startUrl, fehler } = pruefeStart(params.crawl, "crawl");
    if (fehler) return fehler;
    // M18 T1/T7a: crawlTief hebt die Kappen (tiefe 20, maxSeiten 10 000, mit frage 2 000; mit frage Standard tiefe 20).
    const tief = kfg.crawlTief === true;
    const mitFrage = typeof params.frage === "string" && params.frage.trim() !== "";
    // M29: Website-Index - mit frage oder index:true landet jede abrufbare Seite im Arbeitsspeicher dieses Gespraechs,
    // keine Karten, nichts unter stateDir (kein Store, kein Gedaechtnis); bekannte Seiten werden nicht neu geholt.
    const indexModus = wIndex !== null && (mitFrage || params.index === true);
    const wiS = wiSitzung(params);
    const wiO = startUrl.origin.toLowerCase();
    let idx = indexModus ? wIndex.hole(wiS, wiO) : null;
    if (idx) { idx.laeuft += 1; idx.gekappt = false; wi.idx = idx; } // K1: gekappt gilt je Lauf
    const idxOeffne = () => {
      if (!idx) { idx = wIndex.oeffne(wiS, wiO, startUrl.origin + "/"); idx.laeuft += 1; idx.gekappt = false; wi.idx = idx; }
      return idx;
    };
    // Tempo 21.12. (frageVorbetten): Stuecke schon waehrend des Crawls vorbetten (nur Website-Frage mit Bedeutungssuche)
    const vorbetter = indexModus && mitFrage && kfg.frageVorbetten === true && kfg.frageRang === "e5" && kfg.frageVorstufe !== false
      ? erzeugeVorbetter(String(params.frage).trim()) : null;
    if (vorbetter && idx) for (const [u, s] of idx.seiten) vorbetter.seite(u, s);
    let idxVoll = false; // K1: nach dem Kappen startet kein Abruf mehr
    const idxFehl = new Set(); // B3: bleibende Abruffehler (4xx ausser 429) dieses Laufs
    const idxVorher = idx ? idx.seiten.size : 0;
    let idxNeu = 0;
    let idxAusIndex = 0;
    const tiefeIst = tief ? klemm(params.tiefe, 0, 20, mitFrage ? 20 : 3) : klemm(params.tiefe, 0, 5, 3);
    const seitenKappe = tief ? (mitFrage ? TIEF_FRAGE_SEITEN_MAX : TIEF_SEITEN_MAX) : 100;
    const maxSeitenIst = ungesetzt(params.maxSeiten) || Number(params.maxSeiten) === 0 ? 50 : klemm(params.maxSeiten, 1, seitenKappe, 50);
    const gleichzeitig = klemm(params.gleichzeitig, 1, kfg.parallelProHost, kfg.parallelProHost);
    // M18 T2: grosser Lauf - nur hier Bremse (immer), Rate, Zeitgrenze, Rueckstau und groesseres Wartebudget.
    const grosserLauf = tief && maxSeitenIst > 100;
    const crawlBeginn = Date.now();
    const zeitEnde = grosserLauf ? crawlBeginn + kfg.zeitMaxMs : Infinity;
    let abgelaufen = false;
    const zeitUm = () => {
      if (!abgelaufen && Date.now() >= zeitEnde) abgelaufen = true;
      return abgelaufen;
    };
    const robotsArt = robotsModus(params);
    const mitRobots = robotsArt === "beachten";
    const mitSitemap = params.sitemap !== false;
    const kartenBudget = leseBudget(params);
    const gesamtKappe = leseGesamtKappeCrawl(params, kartenBudget);
    const pauseBasis = lesePauseMs(params);
    const maxAge = ungesetzt(params.maxAge) ? undefined : klemm(params.maxAge, 0, MAXAGE_MAX_SEK, 0);
    const blockiert = listeZeichen(params.pfadBlockiert);
    const erlaubt = listeZeichen(params.pfadErlaubt);
    const ursprung = startUrl.origin;
    const ao = abrufOpts(start, params);
    // Crawl-Tempo 20.12.: Sammelquelle (Schalter sammelArchiv) - bietet die Doku ein Gesamtarchiv an (Sphinx-Downloadseite
    // download.html mit archives/*-docs-html.zip und *-docs-text.zip, z. B. docs.python.org), holen wir zwei Dateien statt
    // Hunderter Seiten. HTML aus dem Archiv geht den normalen Weg (Links, Titel, Karte, Frage, Index), der Store bekommt die
    // Bloecke aus der Textausgabe (kein Extraktor je Seite). Alles im Arbeitsspeicher, nichts auf der Platte.
    const sammelP = kfg.sammelArchiv === true ? sammelArchivHolen(startUrl, params, ao).catch(() => null) : null;
    let sammel = null;
    let navGesetzt = false;
    let sammelGewartet = false;
    const nfStart = { ...nfZahl };
    // die URLs des Archivs einmal als Verweisliste (nav, vom Extraktor verworfen) - die Textausgabe kennt keine Links
    const sammelNav = () => {
      if (navGesetzt || !sammel) return "";
      navGesetzt = true;
      return "<nav>" + [...sammel.text.keys()].map((u) => '<a href="' + escHtml(u) + '">x</a>').join("") + "</nav>";
    };
    // M17.1 Zeitprofil: abruf/kartenbau/nachlauf = Wanduhr dieser Phase im Crawl; abrufSumme, extraktor, store und
    // warteschlange = Summe ueber die (teils parallelen) Einzelschritte. Ohne Schalter z = null, nichts wird gemessen.
    // Korrektur 2: grundlagen = Warten auf robots.txt (ohne startFrueh samt Sitemap), sitemap = Sitemap im Hintergrund.
    const z = zeitKonto();
    if (z) for (const p of ["grundlagen", "sitemap", "abruf", "abrufSumme", "warteschlange", "extraktor", "kartenbau", "store", "nachlauf"]) z[p] = z[p] || 0;
    // M17.4: kartenParallel > 1 zieht auch den Start der Extraktor-Prozesse vor (parallel zu robots/Sitemap/Startseite);
    // Korrektur 2 (extraktorVorwaermen): sie importieren trafilatura und bauen dessen Tabellen gleich mit.
    const vorwaermen = echterDienst && kfg.kartenParallel > 1 && kfg.extraktorVorwaermen === true;
    if (echterDienst && kfg.kartenParallel > 1 && !indexModus) vorwaermeDienst(Math.min(poolGroesse, maxSeitenIst), vorwaermen);
    // M18 Korrektur 1 (W2): der grosse Lauf laeuft immer im Fenster (Bremse und Rate); eine bestellte Pause wird dort
    // zur Rate 1000/crawlPauseMs (hoechstens tiefRate).
    const fenster = (kfg.crawlFenster === true && pauseBasis === 0) || grosserLauf;
    // Korrektur 2 (startFrueh, nur mit Fenster und gleichzeitig >= 2): Startseite parallel zu robots.txt (unter
    // "beachten" erst, wenn robots.txt sie erlaubt), Sitemap danach im Hintergrund parallel zu den ersten Abrufen.
    // robots.txt und Sitemap belegen je einen Platz im Fenster. Die Entdeckung reiht erst mit den Regeln ein und
    // wartet hinter der Startseite auf die Sitemap-Saat; gesperrte Seiten warten auch auf sie - Seitenauswahl und
    // Reihenfolge wie ohne. Ablation false: robots.txt und Sitemap vor dem ersten Seitenabruf.
    const frueh = kfg.startFrueh === true && fenster && gleichzeitig >= 2;
    const grundOpts = { modus: robotsArt, sitemap: mitSitemap, kappe: Math.max(1000, Math.min(maxSeitenIst * 20, TIEF_SITEMAP_MAX)), weiter: () => !(grosserLauf && zeitUm()) };
    // M18 T8: robots.txt mit Platzhaltern * und $ (nur mit crawlTief; Objekte sind je Aufruf frisch)
    const musterAn = (g) => { if (tief) { if (g.robots) g.robots.muster = true; if (g.hinweis) g.hinweis.muster = true; } return g; };
    let robots = null;
    let hinweis = null;
    let crawlDelaySek = null;
    let sitemapUrls = [];
    let regelnDa = !frueh; // robots.txt gelesen: die Entdeckung darf einreihen
    let saatDa = !frueh; // Sitemap gelesen: die Saat darf eingereiht werden
    let t0 = uhr(z);
    if (!frueh) {
      ({ robots, hinweis, crawlDelaySek, sitemapUrls } = musterAn(await siteGrundlagen(startUrl, ao, grundOpts)));
      buche(z, "grundlagen", t0);
      if (!robotsErlaubt(startUrl.pathname, robots)) return karteFehler(start, "robots.txt sperrt die Startseite", null, "karte"); // Review M7 H13
    }
    const zulaessig = (norm) => {
      // Crawl-Tempo 20.12. (mit sammelArchiv): Archive und Installer sind keine Seiten - nie als Seite abrufen
      if (kfg.sammelArchiv === true && /\.(zip|tar|gz|tgz|bz2|xz|7z|epub|whl|exe|dmg|iso)$/i.test(norm)) return false;
      const rel = relativPfad(norm, ursprung);
      if (blockiert.some((b) => rel.includes(b))) return false;
      return erlaubt.length === 0 || erlaubt.some((e) => rel.includes(e));
    };
    const startNorm = startUrl.origin + startUrl.pathname;
    // M18 Korrektur 1 (H1): im grossen Lauf merkt sich der Crawl gesehene URLs als 53-Bit-Hash (Zahl statt Zeichenkette,
    // deutlich weniger Speicher bei Millionen Links; Kollisionen bei 3 Mio. URLs praktisch ausgeschlossen)
    const gesehen = grosserLauf ? new HashMenge([startNorm]) : new Set([startNorm]);
    // M17.3 ("nutzen"): zwei Schlangen - gesperrte URLs erst, wenn die offene leer ist. Ausdruecklich verlangt
    // (Start-URL, pfadErlaubt) laeuft sofort in der offenen Schlange; markiert wird nach dem robots-Status.
    // Korrektur 1 (Entscheidung 13.12.2026): eine gesperrte Seite gilt nur als verlangt, wenn der passende
    // pfadErlaubt-Eintrag selbst gesperrt ist (["intern/"] bei Disallow /intern/); ["docs/"] holt /docs/private/
    // erst nach den offenen. Umkehr: erlaubtGesperrt = erlaubt.
    let erlaubtGesperrt = [];
    const startK = { url: startNorm, tiefe: 0 };
    const nachRobots = () => {
      // M18 T8: mit crawlTief gilt ["intern"] auch als gesperrt, wenn "intern/" gesperrt ist
      const gesperrtPfad = (e) => robotsGesperrt(ursprung + "/" + e.replace(/^\/+/, ""), hinweis);
      erlaubtGesperrt = erlaubt.filter((e) => gesperrtPfad(e) || (tief && !e.endsWith("/") && gesperrtPfad(e + "/")));
      if (robotsGesperrt(startNorm, hinweis)) startK.gesperrt = true; // vor dem Zuschnitt der Startseite gesetzt
    };
    if (!frueh) nachRobots();
    // M18 T5: frage-geleitet eine Halde nach Vorrang, sonst FIFO (beide ohne O(n)-Einfuegen/-Entnahme)
    const schlange = new (mitFrage ? Halde : Fifo)(frueh ? [] : [startK]); // startFrueh: die Startseite startet direkt
    const gesperrtSchlange = new Fifo();
    // M19.3 G1: mit frage reihen entdeckte Links nach Vorrang ein - (3) unter dem Startpfad, (2) im Verzeichnis der
    // Startseite, (1) sonst; innerhalb einer Stufe nach Wortnaehe von Linktext und URL zur Frage, bei Gleichstand in
    // Dokumentreihenfolge. Kein Ausschluss. Ohne frage unveraendert (push in Dokumentreihenfolge).
    const frageGeleitet = typeof params.frage === "string" && params.frage.trim() !== "";
    const fw = frageGeleitet ? new Set(frageWoerter(params.frage)) : null;
    const startPfad = startUrl.pathname.replace(/\/+$/, "");
    const startStamm = startPfad.replace(/\.[a-z0-9]+$/i, "");
    const startDir = startUrl.pathname.slice(0, startUrl.pathname.lastIndexOf("/") + 1);
    let reiheNr = 0;
    const vorrang = (n, text) => {
      let u; try { u = new URL(n); } catch { return 0; }
      const pf = u.pathname;
      const stufe = startStamm && (pf.startsWith(startStamm + "/") || pf.startsWith(startPfad + "/")) ? 3 : pf.startsWith(startDir) ? 2 : 1;
      let pfText = pf;
      try { pfText = decodeURIComponent(pf); } catch { pfText = pf; } // L1: ungueltige Kodierung -> roher Pfad
      const woerter = new Set([...frageToks(text || ""), ...frageToks(pfText.replace(/[-_./]+/g, " "))]);
      let nah = 0;
      for (const w of fw) if (woerter.has(w)) nah += 1;
      return stufe * 1000 + Math.min(nah, 999);
    };
    const einsortieren = (liste, k) => liste.push(k); // Halde: Vorrang, dann Einreihreihenfolge
    const reiheEin = (roh, basis, tiefe, text) => {
      const n = siteKandidat(roh, basis, startUrl, robots);
      if (!n || gesehen.has(n) || !zulaessig(n)) return;
      gesehen.add(n);
      // M18 Korrektur 1 (H1): im grossen Lauf ohne frage kommt eine Seite hinter so vielen offenen, wie noch Plaetze
      // frei sind, nie mehr dran (FIFO, jeder Start zaehlt) - nur zaehlen statt einreihen (Schlange kompakt).
      // Korrektur 2 (W-A): Zielschlange wie bei der Einreihung unten (verlangte gesperrte Seiten in die offene)
      const nachGesperrt = robotsGesperrt(n, hinweis) && !erlaubtGesperrt.some((e) => relativPfad(n, ursprung).includes(e));
      if (grosserLauf && !frageGeleitet && (nachGesperrt ? gesperrtSchlange : schlange).length >= maxSeitenIst - reihe.length) {
        if (nachGesperrt) jenseitsGesperrt += 1; else jenseits += 1;
        return;
      }
      if (frageGeleitet && !robotsGesperrt(n, hinweis)) { einsortieren(schlange, { url: n, tiefe, vorrang: vorrang(n, text), nr: reiheNr++ }); return; }
      if (!robotsGesperrt(n, hinweis)) schlange.push({ url: n, tiefe });
      else {
        const rel = relativPfad(n, ursprung);
        const verlangt = erlaubtGesperrt.some((e) => rel.includes(e));
        // L5: ausdruecklich verlangte gesperrte Seiten laufen auch im frage-geleiteten Crawl sofort (hoechster Vorrang)
        if (verlangt && frageGeleitet) einsortieren(schlange, { url: n, tiefe, gesperrt: true, vorrang: 1e9, nr: reiheNr++ });
        else (verlangt ? schlange : gesperrtSchlange).push({ url: n, tiefe, gesperrt: true });
      }
    };
    const seiten = [];
    const content = [];
    let tokensGesamt = 0;
    let sitemapGesaet = !mitSitemap;
    const jobs = [];
    const offeneJobs = new Set(); // M18 T5 (nur grosser Lauf)
    let gespeichertZahl = 0;
    let jenseits = 0; // M18 H1: entdeckt, aber ohne freien Platz nicht eingereiht
    let jenseitsGesperrt = 0;
    const ausgelassen = []; // M18 T4: gestartet, aber nach Ablauf der Zeit nicht mehr abgerufen
    const tiefInfo = () => {
      const offen = schlange.length + ausgelassen.filter((k) => !k.gesperrt).length + jenseits;
      const gesperrtOffen = gesperrtSchlange.length + gruppe.length + ausgelassen.filter((k) => k.gesperrt).length + jenseitsGesperrt;
      return {
        grosserLauf,
        zeitMaxMs: kfg.zeitMaxMs,
        dauerMs: Date.now() - crawlBeginn,
        abgebrochen: AUFRUF.getStore()?.abgebrochen ? ABGEBROCHEN : AUFRUF.getStore()?.tunnelWeg ? "vpn-tunnel" : abgelaufen && offen + gesperrtOffen > 0 ? "zeitMaxMs" : null,
        offen,
        gesperrtOffen,
        rate: rateInfo ? { ...rateInfo } : null,
      };
    };
    // geholt, aber noch nicht zugeschnitten (reihe hinter kopf) oder Speicherung laeuft noch
    const rueckstau = () => offeneJobs.size + reihe.length - kopf >= TIEF_RUECKSTAU;
    const hintergrundUrls = []; // x10: Seiten, deren Speicherung im Hintergrund laeuft
    // x10 (M23-Versuch): frage -> keine Karten; alle Seiten werden gespeichert, danach Fundstellen ueber alle Seiten.
    const frageModus = typeof params.frage === "string" && params.frage.trim() !== "";
    if (frageModus) rangVorwaermen(kfg);
    // M17.4: Ablauf. Gestartete Abrufe stehen in Crawl-Reihenfolge in `reihe`. Zwei Durchgaenge, jeder strikt in dieser
    // Reihenfolge: Entdeckung (Links einreihen, Sitemap-Saat nach der Startseite) sofort nach dem Abruf, Zuschnitt
    // (Eintrag, Karte mit Budget oder Hintergrund-Speichern) dahinter - so bleiben Seitenauswahl, Dedupe, Tiefe, Budget
    // und Karten gleich der Stapel-Ablation. Haengt das Weiterverfolgen am Kartenergebnis (Seite nicht abrufbar, aber
    // Kartenpfad: nur eine Rettung fuehrt weiter), wartet die Entdeckung auf den Zuschnitt dieser Seite.
    // crawlFenster: ein freier Platz startet sofort den naechsten Abruf (je Host hoechstens gleichzeitig); sonst Stapel
    // wie bisher (naechster Stapel erst nach vollstaendiger Verarbeitung). Bestellte Pause (opt-in) behaelt den Stapel.
    const kartenVoraus = kfg.kartenParallel;
    const krawl = krawlKontext(z);
    const kr0 = krawl;
    // Erstcrawl 21.12.: Seitenwerk nur im grossen Lauf (dort war der Hauptthread der Engpass); Extras nur im Website-Index
    krawl.werkZahl = { seiten: 0, vorab: 0 };
    if (grosserLauf) {
      krawl.werk = seitenwerkProzess();
      krawl.werk.vorwaermen();
      krawl.werkExtras = indexModus ? { breit: Boolean(breit), ausfuehrlich: ausf } : null;
    }
    const reihe = [];
    let entdeckt = 0; // naechster Eintrag fuer die Entdeckung
    let kopf = 0; // naechster Eintrag fuer den Zuschnitt
    let imFlug = 0; // belegte Plaetze im Abruf-Fenster (Seitenabrufe und Netz im Zuschnitt)
    let seitenImFlug = 0;
    let abrufSeit = 0;
    let abbruch = false; // Fehler im Ablauf: kein weiterer Abruf (wie der geplatzte Stapel)
    const netzWarte = [];
    const unverarbeitet = () => reihe.length > kopf;
    const unentdeckt = () => reihe.length > entdeckt; // laeuft noch oder seine Links sind noch nicht eingereiht
    const holen = async (k) => {
      if (sammelP) {
        // nie lange auf das Archiv warten: ist es nach SAMMEL_WARTE_MS nicht da, holt der Crawl normal weiter
        if (sammel === null && !sammelGewartet) {
          sammelGewartet = true;
          sammelP.then((x) => { sammel = x || false; });
          const warte = Promise.race([sammelP, sleep(SAMMEL_WARTE_MS)]);
          if (k.url === startNorm) {
            // Erstcrawl 21.12.: die Startseite kommt nie aus dem Archiv - sie laeuft neben der Suche nach dem Archiv
            // (download.html) statt danach (gemessen: ~0,5 s vor jeder ersten Seite eines grossen Crawls, bis 4 s bei
            // langsamer Antwort). Ihre Links werden erst nach dem Archiv eingereiht (Verweisliste wie bisher).
            const [r] = await Promise.all([holenOhneArchiv(k), warte]);
            await null; // das then oben setzt sammel vor dem Weiterlaufen
            if (!sammel) return r;
            if (r.gef && typeof r.gef.html === "string" && abrufbar(r.gef)) return { ...r, gef: { ...r.gef, html: r.gef.html + sammelNav() } };
            // aus Index oder Gedaechtnis (ohne HTML): wie bisher live mit Verweisliste
          } else {
            await warte;
            await null; // das then oben setzt sammel vor dem Weiterlaufen
          }
        }
        const tx = sammel && k.url !== startNorm ? sammel.text.get(k.url) : undefined;
        if (tx !== undefined) {
          sammel.genutzt += 1;
          const text = tx.toString("utf8");
          return { k, sammelText: text, gef: { ok: true, status: 200, contentType: "text/html; charset=utf-8", html: sammelHtml(text, sammelNav()), url: k.url, headers: {} } };
        }
        if (sammel && k.url === startNorm) {
          const r = { k, ...(await gemessen("abrufSumme", () => holeSeiteNf(k.url, params, ao))) };
          if (r.gef && typeof r.gef.html === "string") r.gef = { ...r.gef, html: r.gef.html + sammelNav() };
          return r;
        }
      }
      return holenOhneArchiv(k);
    };
    const holenOhneArchiv = async (k) => {
      if (indexModus) {
        // M29: Fortsetzen - eine Seite im Index wird nicht neu geholt; ihre Links kommen aus dem Index.
        const s = idx ? idx.seiten.get(k.url) : null;
        if (s) return { k, cache: { links: s.links || [], titel: s.titel ?? null }, ausIndex: true };
      } else if (maxAge !== undefined && maxAge > 0) {
        // Gedaechtnis zaehlt nur, solange der Volltext noch im Store liegt.
        const memo = dfs.existsSync(storePfad(k.url)) ? leseCrawlMemo(k.url) : null;
        const alter = memo ? (now() - Date.parse(memo.zeit)) / 1000 : NaN;
        if (Number.isFinite(alter) && alter >= 0 && alter < maxAge) return { k, cache: memo };
      }
      const nfSpeicher = () => {
        const memo = !frageModus && !indexModus && dfs.existsSync(storePfad(k.url)) ? leseCrawlMemo(k.url) : null;
        return memo ? { k, cache: memo } : null;
      };
      if (kfg.crawlNachfragen === true) {
        const alt = nfHole(k.url);
        if (alt && Date.now() < alt.frischBis) {
          nfZahl.frisch += 1;
          return nfSpeicher() || { k, gef: nfGef(alt) };
        }
      }
      if (grosserLauf && !(await rateTor())) return { k, ausgelassen: true };
      const ab = KRAWL_ABRUF.getStore();
      if (ab) ab.t0 = Date.now(); // Antwortzeit fuer die Bremse ohne die Rate-Wartezeit
      // Erstcrawl 21.12.: die Startseite ueber eine Station (ausgangWechsel) bekommt zuerst eine kurze Frist; antwortet
      // die Verbindung nicht (Netzfehler, keine HTTP-Antwort), wechselt der Aufruf einmal die Station im selben Land
      // und versucht es mit voller Frist erneut. Gemessen 21.12.: in 4 von ~20 Laeufen hing die Startseite ueber die
      // Station 10 bis 30 s und der Crawl kam leer zurueck (direkt ueber den Tunnel nie).
      const konto = k.url === startNorm ? AUFRUF.getStore() : null;
      const mitStation = Boolean(konto && konto.ausgang && typeof konto.ausgangWechseln === "function");
      const aoKurz = mitStation ? { ...ao, o: { ...ao.o, timeoutMs: Math.min(START_FRIST_MS, Number(ao.o.timeoutMs) || START_FRIST_MS) } } : ao;
      let nfr = await gemessen("abrufSumme", () => holeSeiteNf(k.url, params, aoKurz));
      if (mitStation && nfr.gef && nfr.gef.ok === false && nfr.gef.grund === "netz" && konto.ausgangWechseln && (await konto.ausgangWechseln(konto.ausgang).catch(() => false))) {
        startWechsel = true;
        if (ab) ab.t0 = Date.now();
        nfr = await gemessen("abrufSumme", () => holeSeiteNf(k.url, params, ao));
      }
      const nfm = nfr.nachgefragt ? nfSpeicher() : null;
      // 304 war ein echter Abruf: zaehlt fuer die Bremse (Antwortzeit, Anstieg) wie eine Seite
      return nfm ? { ...nfm, nfAbruf: true, gef: { ok: true, status: 200, html: "" } } : { k, ...nfr };
    };
    // M19.4 K1 (P3): Netz im Zuschnitt und Wiederholungen warten in netzWarte; vergeben wird nur innerhalb der Grenze
    // und ausserhalb einer Pause (ohne Bremse: grenze = gleichzeitig, nie Pause - Verhalten wie bisher).
    const pausiert = () => bremse !== null && Date.now() < pauseBis;
    let schlafend = 0; // Q4: schlafende Wiederholungen behalten einen Platz reserviert (vor neuen Seitenabrufen)
    const frei = () => imFlug + schlafend < grenze;
    const vergib = () => {
      let n = 0;
      while (netzWarte.length > 0 && frei() && !pausiert()) { imFlug += 1; netzWarte.shift()(); n += 1; if (!bremse) break; }
      return n > 0;
    };
    const erwerbe = () => {
      if (frei() && !pausiert()) { imFlug += 1; return Promise.resolve(); }
      return new Promise((r) => netzWarte.push(r));
    };
    const platzFrei = () => {
      imFlug -= 1;
      if (!vergib() && fenster) starte(); // Netz im Zuschnitt vor neuen Abrufen
    };
    // M19.4 Bremse: grenze ersetzt gleichzeitig im Fenster; Signale halbieren, Antwortzeit ueber
    // max(1000, 3 x Median der ersten 5) zieht 1 ab, 2 x grenze Erfolge in Folge heben um 1 (bis bremseMax).
    // M18 T3: im grossen Lauf ist die Bremse immer an (Fenster vorausgesetzt), dazu die Rate tiefRate.
    const bremseAn = (kfg.crawlBremse === true || grosserLauf) && fenster;
    const startGrenze = bremseAn ? Math.min(gleichzeitig, kfg.bremseMax) : gleichzeitig; // P6
    const bremse = bremseAn
      ? { start: startGrenze, min: startGrenze, max: startGrenze, ende: startGrenze, signale: 0, pauseMs: 0 } : null;
    let grenze = startGrenze;
    let pauseBis = 0;
    let pauseUhr = null;
    const pauseRate = grosserLauf && pauseBasis > 0 ? 1000 / pauseBasis : 0;
    // Crawl-Tempo 15.12.: mit tiefRateMax > tiefRate ist tiefRate der Start und tiefRateMax die Decke (nicht bei
    // bestellter Pause - die bleibt Obergrenze).
    const anstieg = bremseAn && grosserLauf && pauseRate === 0 && kfg.tiefRate > 0 && kfg.tiefRateMax > kfg.tiefRate;
    const rateMax = pauseRate > 0 ? (kfg.tiefRate > 0 ? Math.min(kfg.tiefRate, pauseRate) : pauseRate) : anstieg ? kfg.tiefRateMax : kfg.tiefRate;
    let rate = bremseAn && grosserLauf && rateMax > 0 ? (anstieg ? kfg.tiefRate : rateMax) : 0;
    let ruheBasis = null; // Crawl-Tempo: Median der ersten 10 erfolgreichen Abrufe (bei der Startrate)
    const ruheMs = [];
    let schnellStart = true; // Crawl-Tempo: bis zum ersten Rueckschritt oder Signal
    // Crawl-Tempo: Fenster im Anstieg hoechstens tiefFenster (0 = bremseMax) - mehr gleichzeitige Abrufe stauen sich im
    // eigenen Tunnel und taeuschen dem Waechter langsame Antworten vor.
    const anstiegFenster = kfg.tiefFenster > 0 ? Math.max(startGrenze, kfg.tiefFenster) : kfg.bremseMax;
    let medRueck = null; // Crawl-Tempo: Median beim letzten Rueckschritt (fuer die Gegenprobe)
    let schutzPause = 0; // Crawl-Tempo: nach einem Rueckschritt erst 20 Erfolge abwarten, bevor erneut geprueft wird
    let rateGeaendert = Date.now(); // H2: letzte Aenderung der Rate (Erholung ohne Fensteranstieg nach 30 s Ruhe)
    let rateDecke = rateMax; // H2: gelernte Decke der Erholung ohne Fensteranstieg - je Signal 0,75 x Rate beim Signal
    const rateInfo = rate > 0 ? { start: rate, min: rate, ende: rate, ...(anstieg ? { max: rate, decke: rateMax, rueckschritte: 0, basisMs: null, rueckMs: [] } : {}) } : null;
    let rateLetzter = -Infinity; // Zeit (performance.now) des letzten Abrufstarts unter der Rate
    let rateKette = Promise.resolve();
    const setzeRate = (r) => {
      rate = Math.min(rateMax, Math.max(TIEF_RATE_MIN, r)); // Korrektur 2 (W-B): nie ueber die bestellte Rate
      rateGeaendert = Date.now();
      rateInfo.min = Math.min(rateInfo.min, rate);
      rateInfo.ende = rate;
      if (anstieg) rateInfo.max = Math.max(rateInfo.max, rate);
    };
    // Abrufstarts halten 1000/rate ms Abstand zum tatsaechlichen letzten Start, nacheinander in Startreihenfolge; es
    // gilt die Rate beim Start (eine Halbierung wirkt auch auf schon Wartende). Nie ueber die Zeitgrenze hinaus warten.
    // false = Zeit abgelaufen oder Crawl vorbei (dann kein Abruf).
    const rateVorbei = () => grosserLauf && (zeitUm() || abbruch || fertig);
    function rateTor() {
      const p = rateKette.then(async () => {
        while (!rateVorbei()) {
          // Korrektur 1 (B1): auch bis zum Ende einer Retry-After-Pause (die gilt fuer alle Abrufe zum Host)
          const rest = Math.max(rate > 0 ? rateLetzter + 1000 / rate - performance.now() : 0, bremse ? pauseBis - Date.now() : 0);
          if (rest <= 0) break;
          // Erstcrawl 21.12.: genauer takten - die Uhr schlaeft bis kurz vor den Termin, den Rest (unter 2 ms) prueft sie nach
          // jeder Runde der Ereignisschleife (Math.ceil plus Timer-Verzug kostete gemessen ~25 %: bei 96/s im Mittel 70 Starts je Sekunde).
          if (rest < 2) { await new Promise((r) => setImmediate(r)); continue; } // nach anstehender Ein-/Ausgabe erneut pruefen
          await sleep(Math.max(1, Math.min(Math.floor(rest - 1), zeitEnde - Date.now())));
        }
        if (rateVorbei()) return false;
        if (rate > 0) rateLetzter = performance.now();
        return true;
      });
      rateKette = p.catch(() => {});
      return p;
    }
    // M18 T4: Wartebudget des grossen Laufs (Pausen und Wiederholungen) = max(wartenMaxMs, zeitMaxMs / 4)
    if (grosserLauf) {
      const konto = AUFRUF.getStore();
      if (konto && Number.isFinite(Number(konto.wartenRest))) konto.wartenRest = Math.max(konto.wartenRest, Math.floor(kfg.zeitMaxMs / 4));
    }
    // M18 T9(1): die Pause-Uhr wird gestellt, sobald eine Pause beginnt (auch beim Signal), nicht erst in starte()
    function stellePauseUhr() {
      if (bremse && !fertig && Date.now() < pauseBis && !pauseUhr) {
        // Q3: die Pause-Uhr laeuft auch nach einem Fehler, damit wartende Wiederholungen ihren Platz bekommen
        pauseUhr = setTimeout(() => { pauseUhr = null; if (fertig) return; vergib(); starte(); }, pauseBis - Date.now() + 1);
      }
    }
    let generation = 0; // P4: halbiert wird hoechstens einmal je Generation
    let fertig = false; // P1: nach der Antwort startet kein Abruf mehr
    const gruppe = []; // P3a: gesperrte Gruppe, gestartet nur bis zur Grenze
    let okFolge = 0;
    const ersteMs = [];
    const gesamtListe = []; // Erstcrawl 21.12.: Gesamtzeiten (mit Koerper) der letzten 20, nur zur Anzeige beim Rueckschritt
    const setzeGrenze = (g) => {
      grenze = Math.max(1, Math.min(kfg.bremseMax, g));
      bremse.min = Math.min(bremse.min, grenze);
      bremse.max = Math.max(bremse.max, grenze);
      bremse.ende = grenze;
    };
    if (bremse) {
      krawl.signal = (raSek, ab) => {
        const jetzt = Date.now(); // T9(2): eine Zeitmarke fuer Pause-Abzug und pauseRest des Aufrufers
        bremse.signale += 1;
        okFolge = 0;
        if (ab) ab.signal = true;
        // P4: Signale von Abrufen, die vor der letzten Halbierung starteten, halbieren nicht erneut
        if (!ab || ab.gen === generation) {
          setzeGrenze(Math.floor(grenze / 2));
          if (rate > 0) { rateDecke = Math.min(rateMax, Math.max(TIEF_RATE_MIN, Math.min(rateDecke, 0.75 * rate))); if (anstieg) { rateInfo.decke = rateDecke; schnellStart = false; } setzeRate(rate / 2); } // M18 T3
          generation += 1;
        }
        if (raSek !== null && raSek > 0) {
          const konto = AUFRUF.getStore() || { wartenRest: kfg.wartenMaxMs };
          const ms = Math.max(0, Math.min(raSek * 1000, Number(konto.wartenRest) || 0));
          const bis = Math.min(jetzt + ms, zeitEnde); // M18 Korrektur 1 (W3): Pause nie ueber die Zeitgrenze
          if (bis > pauseBis) {
            const neu = Math.max(0, bis - Math.max(pauseBis, jetzt));
            bremse.pauseMs += neu;
            if (Number.isFinite(Number(konto.wartenRest))) konto.wartenRest = Math.max(0, konto.wartenRest - neu); // P2
            pauseBis = bis;
            stellePauseUhr();
          }
        }
        return jetzt;
      };
    }
    const bremseNachAbruf = (a, ms, ab) => {
      if (!bremse || !a || (a.cache && !a.nfAbruf) || a.sammelText !== undefined) return;
      if (ab && ab.signal) return; // P4: Abruf mit Signal/Wiederholung zaehlt weder als Erfolg noch als langsam
      const st = Number(a.gef && a.gef.status);
      if (a.rateLimit !== undefined || st === 429 || st === 503) return; // schon als Signal gezaehlt
      if (!abrufbar(a.gef)) return;
      // Erstcrawl 21.12.: im grossen Lauf zaehlt die Zeit bis zum Antwortkopf (TTFB) - sie zeigt, wie schwer der Server
      // arbeitet. Die Zeit fuer den Koerper haengt am eigenen Weg (Tunnel, Station, Hauptthread): gemessen MDN beim
      // Rueckschritt gesamt 265 ms, Antwortkopf 45 ms - der Waechter bremste fuer einen Engpass, den die Website nicht hat.
      const gesamtMs = ms;
      if (grosserLauf && ab && ab.tKopf && ab.t0 && ab.tKopf >= ab.t0) ms = ab.tKopf - ab.t0;
      // M18 Korrektur 1: im grossen Lauf gleitende Basis (Median der letzten 20 erfolgreichen Abrufe) statt der ersten 5 -
      // sonst gelten auf Sites mit schnell gecachter Startseite alle tieferen Seiten als langsam (Fenster faellt auf 1).
      let basis;
      if (grosserLauf) {
        basis = ersteMs.length >= 5 ? [...ersteMs].sort((x, y) => x - y)[ersteMs.length >> 1] : null;
        ersteMs.push(ms);
        gesamtListe.push(gesamtMs); // Anzeige: Gesamtzeit (mit Koerper) beim Rueckschritt
        if (gesamtListe.length > 20) gesamtListe.shift();
        if (ersteMs.length > 20) ersteMs.shift();
      } else {
        if (ersteMs.length < 5) ersteMs.push(ms);
        basis = ersteMs.length >= 5 ? [...ersteMs].sort((x, y) => x - y)[2] : null;
      }
      if (basis !== null && ms > Math.max(1000, 3 * basis)) { bremse.signale += 1; okFolge = 0; setzeGrenze(grenze - 1); return; }
      if (anstieg) {
        // Crawl-Tempo: steigt die Antwortzeit gegenueber der Ruhe-Basis, sind wir dem Host zu schnell - Rate um ein
        // Drittel zurueck, Decke auf die neue Rate, Fenster minus 1 (ohne Halbierung, kein Signal des Hosts).
        if (ruheBasis === null) { ruheMs.push(ms); if (ruheMs.length >= 10) { ruheBasis = [...ruheMs].sort((x, y) => x - y)[5]; rateInfo.basisMs = Math.round(ruheBasis); } }
        else if (schutzPause > 0) schutzPause -= 1;
        else if (ersteMs.length >= 20) {
          const med = [...ersteMs].sort((x, y) => x - y)[10];
          // Gegenprobe: ist die Rate schon zurueck auf dem Start und die Antwortzeit trotzdem nicht kuerzer (>= 85 % des
          // Werts beim ersten Rueckschritt), lag es nicht an unserem Tempo (z. B. groessere Seiten tiefer in der Site) -
          // neue Ruhe-Basis, Decke wieder offen. Hilft ein Rueckschritt, gilt die alte Basis weiter.
          if (medRueck !== null && med < 0.85 * medRueck) medRueck = null;
          if (medRueck !== null && rate <= kfg.tiefRate && med >= 0.85 * medRueck) {
            ruheBasis = med;
            rateDecke = rateMax;
            rateInfo.decke = rateDecke;
            rateInfo.neuBasis = (rateInfo.neuBasis || 0) + 1;
            rateInfo.basisMs = Math.round(ruheBasis);
            medRueck = null;
            schutzPause = 20;
          } else if (med > Math.max(1.5 * ruheBasis, ruheBasis + 100) && rate > kfg.tiefRate) {
            // Erstcrawl 21.12.: half schon der letzte Rueckschritt nicht (medRueck noch gesetzt), geht die Rate gleich auf
            // den Start zur Gegenprobe statt in Dritteln (gemessen: sieben Schritte je 20 Seiten, 17,6 und 20,6 s bei
            // gleichbleibend langsamer Website); die Decke ist die Rate des naechsten Drittel-Schritts wie bisher.
            const zweiter = medRueck !== null;
            if (medRueck === null) medRueck = med;
            const naechste = Math.max(kfg.tiefRate, rate / 1.5);
            setzeRate(zweiter ? kfg.tiefRate : naechste);
            rateDecke = Math.min(rateMax, naechste);
            rateInfo.decke = rateDecke;
            rateInfo.rueckschritte += 1;
            rateInfo.rueckMs.push(Math.round(med));
            if (gesamtListe.length >= 10) (rateInfo.rueckGesamtMs ||= []).push(Math.round([...gesamtListe].sort((x, y) => x - y)[gesamtListe.length >> 1]));
            schnellStart = false;
            setzeGrenze(grenze - 1);
            okFolge = 0;
            schutzPause = 20;
            return;
          }
        }
      }
      okFolge += 1;
      if (anstieg) {
        // Crawl-Tempo: Schnellstart (x2 je grenze Erfolge) bis zum ersten Rueckschritt oder Signal, danach x1,25 je
        // 2 x grenze Erfolge; Fenster +1 je Stufe bis bremseMax, Rate bis zur Decke.
        // Erstcrawl 21.12.: im Schnellstart je halbes Fenster Erfolge (vorher ein ganzes; gemessen ~1,5 s Anlauf von 8 auf
        // 96/s bei 300 Seiten - ein kleiner Crawl holt dieselbe Website von Anfang an mit 6 Abrufen ohne Rate).
        if (okFolge >= (schnellStart ? Math.ceil(grenze / 2) : 2 * grenze)) {
          okFolge = 0;
          if (grenze < Math.min(kfg.bremseMax, anstiegFenster)) setzeGrenze(grenze + 1);
          if (rate < rateDecke) setzeRate(Math.min(rateDecke, rate * (schnellStart ? 2 : 1.25)));
        }
        return;
      }
      if (okFolge >= 2 * grenze && grenze < kfg.bremseMax) {
        okFolge = 0;
        setzeGrenze(grenze + 1);
        if (rate > 0 && rate < rateMax) setzeRate(rate * 1.5); // M18 T3: die gebremste Rate steigt mit dem Fenster
      } else if (okFolge >= 2 * grenze && rate > 0 && rate < rateDecke && Date.now() - rateGeaendert >= TIEF_RATE_RUHE_MS) {
        okFolge = 0; // Korrektur 1 (H2): Fenster schon oben - die Rate erholt sich nach ruhiger Phase allein, bis zur Decke
        setzeRate(Math.min(rateDecke, rate * 1.5));
      }
    };
    krawl.netz = async (fn) => {
      await erwerbe();
      try {
        if (rate > 0) await rateTor(); // M18 T3: auch Netz im Zuschnitt zaehlt gegen die Rate (laeuft auch nach Ablauf zu Ende)
        return await fn();
      } finally { platzFrei(); }
    };
    if (bremse) {
      krawl.pauseRest = (t = Date.now()) => Math.max(0, pauseBis - t);
      krawl.wiederholung = async (ms, fn) => {
        schlafend += 1;
        platzFrei();
        // M18 T4: im grossen Lauf nie ueber die Zeitgrenze hinaus schlafen; danach nicht mehr senden (Seite ausgelassen)
        const gekappt = grosserLauf && Date.now() + ms >= zeitEnde; // H4: Schlaf endet an der Zeitgrenze
        try { await sleep(gekappt ? Math.max(0, zeitEnde - Date.now()) : ms); } finally { schlafend -= 1; }
        if (gekappt) abgelaufen = true;
        if (grosserLauf && zeitUm()) { imFlug += 1; return TIEF_AUSGELASSEN; } // Platz gibt los() frei
        await erwerbe();
        if (abbruch || fertig) return null; // Q3: nach Fehler oder Ende nicht mehr senden (Platz gibt los() frei)
        if (grosserLauf && !(await rateTor())) return zeitUm() ? TIEF_AUSGELASSEN : null; // M18 T3/T4
        const ab = KRAWL_ABRUF.getStore();
        if (ab) ab.gen = generation; // Q2: die neue Sendung gehoert zur aktuellen Generation
        return fn();
      };
    }
    const los = (k) => {
      imFlug += 1;
      if (seitenImFlug++ === 0) abrufSeit = uhr(z); // abruf = Wanduhr, solange mindestens ein Seitenabruf laeuft
      const e = { k, a: null, p: null, links: null, folgt: null };
      // Korrektur 1 (F2): abbruch im Fehlerzweig VOR dem finally setzen - sonst startet entdecke() noch einen Abruf.
      const tLos = Date.now();
      const ab = bremse ? { gen: generation, signal: false } : null;
      const p0 = ab ? KRAWL_ABRUF.run(ab, () => holen(k)) : holen(k);
      e.p = p0.then((a) => { e.a = a; bremseNachAbruf(a, Date.now() - (ab && ab.t0 ? ab.t0 : tLos), ab); return a; }, (f) => { abbruch = true; throw f; }).finally(() => {
        if (--seitenImFlug === 0) buche(z, "abruf", abrufSeit);
        imFlug -= 1;
        vergib(); // Netz im Zuschnitt vor neuen Abrufen
        entdecke(); // reiht Links ein und startet (Fenster) die naechsten Abrufe
      });
      e.p.catch(() => {}); // Fehler traegt die Hauptschleife (await e.p)
      reihe.push(e);
    };
    function starte() {
      stellePauseUhr();
      if (abbruch || idxVoll) return;
      if (grosserLauf && (zeitUm() || rueckstau())) return; // M18 T4/T5: Zeit um oder zu viel ungespeichert
      if (!fenster) {
        // Stapel: erst, wenn alles Gestartete verarbeitet ist; nur aus einer Schlange (M17.3).
        if (unverarbeitet()) return;
        for (const k of (schlange.length > 0 ? schlange : gesperrtSchlange).splice(0, Math.min(gleichzeitig, maxSeitenIst - reihe.length))) los(k);
        return;
      }
      if (fertig) return;
      if (bremse && Date.now() < pauseBis) return; // Retry-After der Zielseite: bis dahin keine neuen Abrufe (Uhr oben)
      while (frei() && reihe.length < maxSeitenIst) {
        if (gruppe.length > 0) { los(gruppe.shift()); continue; } // P3a: Rest der gesperrten Gruppe zuerst
        if (schlange.length > 0) { los(schlange.shift()); continue; }
        // M17.3 mit Fenster: gesperrte erst, wenn die offene Schlange leer ist und kein Abruf mehr laeuft oder
        // unentdeckt ist (er koennte noch offene Seiten verlinken); dann als Gruppe wie ein Stapel - weitere gesperrte
        // erst nach deren Entdeckung, offene Funde der Gruppe starten sofort. Korrektur 1 (F1): die Gruppe startet erst,
        // wenn auch kein Netz im Zuschnitt (Render, llms.txt) mehr einen Platz belegt - immer in voller Groesse wie der
        // Stapel der Ablation (sonst andere Seitenauswahl); platzFrei() startet sie danach.
        // Korrektur 2: und erst nach der Sitemap-Saat (startFrueh: die Sitemap kann noch laufen; ohne ist sie schon da).
        if (gesperrtSchlange.length > 0 && !unentdeckt() && imFlug === 0 && sitemapGesaet) {
          // Auswahl der Gruppe wie bisher; gestartet wird nur bis zur Grenze (P3a), der Rest wartet in gruppe
          gruppe.push(...gesperrtSchlange.splice(0, Math.min(gleichzeitig, maxSeitenIst - reihe.length)));
          continue;
        }
        break;
      }
    }
    const linksVon = (e) => {
      if (e.links === null) e.links = e.a.cache ? e.a.cache.links : vorabFuer(e.a.gef) ? vorabFuer(e.a.gef).links : linksAusHtml(e.a.gef && typeof e.a.gef.html === "string" ? e.a.gef.html : "");
      return e.links;
    };
    // M19.3 G1: Linktexte (nur im Frage-Modus; Gedaechtnis-Treffer ohne HTML: nur URL)
    const linkTexteVon = (e) => {
      if (e.linkTexte === undefined) e.linkTexte = e.a.cache ? new Map() : linkTexteAusHtml(e.a.gef && typeof e.a.gef.html === "string" ? e.a.gef.html : "");
      return e.linkTexte;
    };
    const freigeben = (i) => { if (i < entdeckt && i < kopf) reihe[i] = null; }; // HTML nach beiden Durchgaengen frei
    // Entdeckung in Crawl-Reihenfolge, sobald die Abrufe da sind. Cloud-Vergleich 30.11.: auch eine Seite ohne Karte
    // (z. B. eine Startseite aus Kacheln) fuehrt weiter, solange sie abrufbar war; Gedaechtnis-Treffer immer.
    // Sitemap-Saat nach der Startseite: deren eigene Links kommen zuerst dran, alles Weitere danach (startFrueh: die
    // Entdeckung wartet hinter der Startseite, bis die Sitemap gelesen ist).
    function saeSitemap() {
      if (sitemapGesaet || entdeckt < 1 || !saatDa) return;
      sitemapGesaet = true;
      if (tiefeIst >= 1) for (const s of sitemapUrls) reiheEin(s.url, startUrl, 1);
    }
    function entdecke() {
      if (!regelnDa) { voraus(); return; } // startFrueh: einreihen erst mit den Regeln aus robots.txt
      while (entdeckt < reihe.length && reihe[entdeckt].a) {
        if (entdeckt >= 1 && !sitemapGesaet) {
          saeSitemap();
          if (!sitemapGesaet) break;
        }
        const e = reihe[entdeckt];
        const a = e.a;
        let folgt = Boolean(a.cache) || abrufbar(a.gef);
        if (!folgt && a.rateLimit === undefined) {
          if (e.folgt === null) break; // Kartenergebnis (Rettung) abwarten
          folgt = e.folgt;
        }
        if (folgt && a.k.tiefe < tiefeIst) {
          const texte = frageGeleitet ? linkTexteVon(e) : null;
          for (const h of linksVon(e)) reiheEin(h, a.k.url, a.k.tiefe + 1, texte ? texte.get(h) : undefined);
        }
        entdeckt += 1;
        freigeben(entdeckt - 1);
      }
      saeSitemap();
      if (fenster) starte();
      voraus();
    }
    // Kartenbau parallel: fuer die naechsten kartenParallel Eintraege (ab dem Kopf) mit geholter, extrahierbarer Seite
    // laeuft die Extraktion schon vor dem Zuschnitt (Vorrat im Pool); Zuschnitt und Budget bleiben seriell.
    function voraus() {
      if (kartenVoraus <= 1) return;
      for (let i = kopf; i < Math.min(reihe.length, kopf + kartenVoraus); i += 1) {
        const a = reihe[i].a;
        if (!a || reihe[i].vorab || a.cache || a.rateLimit !== undefined || !abrufbar(a.gef)) continue;
        if (frageModus || indexModus || gesamtKappe - tokensGesamt < KAPPE_KARTEN_MINIMUM) return; // keine Karte mehr moeglich
        reihe[i].vorab = true;
        const sl = softlockSicher(a.gef.html, a.k.url);
        krawl.vorab(sl ? sl.html : a.gef.html, a.k.url); // dieselbe Eingabe wie baueKartenAntwort
      }
    }
    // Zuschnitt in Crawl-Reihenfolge: Budget haengt an den Karten davor.
    const verarbeite = async (e) => {
      const a = e.a;
      if (a.ausgelassen) { ausgelassen.push(a.k); e.folgt = false; return; } // M18 T4: nach Ablauf der Zeit nicht mehr abgerufen
      const rel = relativPfad(a.k.url, ursprung) || "/"; // Startseite der Wurzel nicht als leere Zeichenkette
      const eintrag = { url: rel, titel: null, tokens: 0, ok: false, karte: false };
      if (a.k.gesperrt) eintrag.robots = "gesperrt"; // M17.3: trotz robots.txt abgerufen
      if (frageModus && !indexModus && a.gef && typeof a.gef.html === "string" && abrufbar(a.gef)) { frageVolltexte.set(a.k.url, frageVoll(a.gef.html)); merkeTabKoepfe(a.k.url, a.gef.html); merkeBlatt(a.k.url, a.gef.html); }
      if (a.ausIndex) {
        Object.assign(eintrag, { ok: true, cached: true, ausIndex: true, titel: a.cache.titel ?? null });
        idxAusIndex += 1;
      } else if (a.cache) {
        Object.assign(eintrag, { ok: true, cached: true, aenderung: "gleich", titel: a.cache.titel ?? null });
        const mb = mitschnitt() ? gespeicherteHerkunft(a.k.url) : null;
        if (mb) merkeCacheTreffer(mb); // H3
        else ohneBlockAlt(); // Review H3: Gedaechtnis ohne Block lokal, Herkunft unvollstaendig
      } else if (a.rateLimit !== undefined) {
        eintrag.grund = a.rateLimit;
      } else if (indexModus) {
        // M29: nur in den Arbeitsspeicher - sichtbarer Volltext (wie im Frage-Modus), Titel, Links, Tabellenkoepfe.
        const html = a.gef && typeof a.gef.html === "string" ? a.gef.html : null;
        if (html !== null && abrufbar(a.gef)) {
          // Links normalisiert (Kandidaten der Website, ohne Doppel) - fuer Fortsetzen und die Zahl offener Seiten (B3)
          const kand = [];
          const gesehenK = new Set();
          for (const h of linksVon(e)) {
            const n = siteKandidat(h, a.k.url, startUrl, robots);
            if (n && !gesehenK.has(n)) { gesehenK.add(n); kand.push(n); if (kand.length >= 2000) break; }
          }
          const vb = vorabFuer(a.gef); // Erstcrawl 21.12.: im Seitenwerk schon berechnet (strukturiert kopiert, also frisch)
          if (vb) kr0.werkZahl.vorab += 1;
          const [titel, links, koepfe] = vb ? [vb.titel, wiFrisch(kand), breit ? vb.koepfe : null] : wiFrisch([htmlTitel(html), kand, breit ? [...tabellenKoepfe(html)] : null]);
          eintrag.titel = titel;
          const seite = { titel, voll: vb ? vb.voll : wiFrisch(frageVoll(html)), links, koepfe: koepfe ? new Map(koepfe) : null };
          if (wIndex.fuegeHinzu(idxOeffne(), a.k.url, seite)) { eintrag.ok = true; idxNeu += 1; if (vorbetter) vorbetter.seite(a.k.url, idx.seiten.get(a.k.url) ?? seite); } else { eintrag.grund = "website-index-voll"; idxVoll = true; }
        } else {
          const st = a.gef ? Number(a.gef.status) : NaN;
          if (st >= 400 && st < 500 && st !== 429) idxFehl.add(a.k.url);
          eintrag.grund = "abruf: " + (st >= 400 ? "http " + st : String((a.gef && (a.gef.grund || a.gef.status)) || "fehlgeschlagen"));
        }
      } else if (!frageModus && gesamtKappe - tokensGesamt >= KAPPE_KARTEN_MINIMUM) {
        const budgetIst = Math.max(0, Math.min(kartenBudget, gesamtKappe - tokensGesamt));
        const t1 = uhr(z);
        const card = await karteMitRenderAuto(a.k.url, { ...params, budget: budgetIst }, a.gef, ao, { budgetHart: budgetIst, mitTitel: true });
        buche(z, "kartenbau", t1);
        const d = card.details || {};
        eintrag.ok = d.ok === true;
        eintrag.karte = eintrag.ok;
        eintrag.titel = typeof d.titel === "string" ? d.titel : null;
        if (d.aenderung) eintrag.aenderung = d.aenderung;
        if (eintrag.ok) {
          eintrag.tokens = Number(d.tokens) > 0 ? Number(d.tokens) : 0;
          tokensGesamt += eintrag.tokens;
          if (Array.isArray(card.content)) content.push(...card.content);
        } else if (typeof d.grund === "string") eintrag.grund = d.grund;
      } else {
        // Ohne Karte nur speichern: die Extraktion laeuft im Hintergrund (Pool extraktorPool, nachrangig hinter den
        // Karten), der Crawl holt derweil weiter.
        // vorlaeufig: eine abrufbare Seite wird weiterverfolgt, das Ergebnis setzt der Job
        eintrag.ok = abrufbar(a.gef);
        hintergrundUrls.push(a.k.url);
        const job = (async () => {
          const st = a.sammelText;
          const s = await nurSpeichern(a.k.url, a.gef, st !== undefined ? () => sphinxTextBloecke(st) : (h, u) => krawl.extrahiere(h, u, false));
          eintrag.ok = s.ok;
          if (s.ok) {
            eintrag.titel = s.titel ?? null;
            eintrag.aenderung = s.aenderung;
            schreibeCrawlMemo(a.k.url, linksAusHtml(a.gef.html), eintrag);
          } else eintrag.grund = s.grund;
        })().catch(() => { /* nurSpeichern wirft nie */ });
        jobs.push(job);
        if (grosserLauf) {
          // M18 T5: Rueckstau - ueber TIEF_RUECKSTAU offenen Speicherungen startet kein neuer Abruf
          offeneJobs.add(job);
          job.then(() => {
            offeneJobs.delete(job);
            // Korrektur 1 (W4): storeMaxBytes gilt auch fuer die Hintergrund-Speicherung (alle 50 Seiten; Korrektur 2: ein
            // Verzeichnislauf je Aufruf)
            if (++gespeichertZahl % 50 === 0) vertreibungAeltere();
            if (fenster) starte();
          });
        }
      }
      seiten.push(eintrag);
      // Fortsetzen (Review M7 W7): Links und Titel je gespeicherter Seite merken, damit ein
      // Folgelauf mit maxAge ohne Neuabruf weiterentdecken kann.
      if (eintrag.karte) schreibeCrawlMemo(a.k.url, linksVon(e), eintrag); // Seiten ohne Karte: im Job nach dem Speichern
      e.folgt = eintrag.ok || abrufbar(a.gef);
    };
    let startWechsel = false; // Erstcrawl 21.12.: Station nach haengender Startseite gewechselt
    let saatP = null; // startFrueh: Sitemap im Hintergrund (ein Platz im Fenster)
    let startGesperrt = false; // startFrueh unter "beachten": robots.txt sperrt die Startseite
    await KRAWL.run(krawl, async () => {
      try {
        if (frueh) {
          const sofort = robotsArt !== "beachten";
          if (sofort) los(startK);
          const g = await krawl.netz(() => robotsGrundlage(startUrl, ao, grundOpts));
          ({ robots, hinweis, crawlDelaySek } = musterAn(g));
          buche(z, "grundlagen", t0);
          const ts = uhr(z);
          // Sitemaps nacheinander wie bisher; dieselben Abrufe wie ohne startFrueh (auch bei gesperrter Startseite).
          saatP = (mitSitemap ? krawl.netz(() => leseSitemaps(g.quellen, ao, grundOpts.kappe, grundOpts.weiter)) : Promise.resolve([])).then((urls) => {
            buche(z, "sitemap", ts);
            sitemapUrls = urls;
            saatDa = true;
            entdecke();
          });
          saatP.catch(() => { abbruch = true; }); // Fehler traegt die Hauptschleife bzw. der Nachlauf
          if (!robotsErlaubt(startUrl.pathname, robots)) {
            await saatP;
            startGesperrt = true;
            return;
          }
          nachRobots();
          regelnDa = true;
          if (!sofort) los(startK);
          entdecke();
        }
        for (;;) {
          if (!unverarbeitet()) {
            if (!saatDa) { await saatP; continue; } // Saat kann noch offene Seiten bringen
            if ((schlange.length === 0 && gesperrtSchlange.length === 0 && gruppe.length === 0) || reihe.length >= maxSeitenIst) break;
            if (grosserLauf && zeitUm()) break; // M18 T4: Teilergebnis
            if (grosserLauf && rueckstau()) { await Promise.race(offeneJobs); continue; } // M18 T5
            if (!fenster && reihe.length > 0 && pauseBasis > 0) {
              await sleep(pauseBasis + Math.floor(Math.random() * (Math.floor(pauseBasis * JITTER_PROZENT) + 1)));
            }
            starte();
            if (!unverarbeitet() && bremse && !abbruch && (Date.now() < pauseBis || gruppe.length > 0)) {
              // P1: eine Pause haelt noch Seiten zurueck - abwarten statt vorzeitig zu antworten
              await sleep(Math.max(1, Math.min(pauseBis, zeitEnde) - Date.now() + 1)); // M18: nie ueber die Zeitgrenze
              vergib();
              continue;
            }
            if (!unverarbeitet()) break;
          }
          const e = reihe[kopf];
          await e.p;
          await verarbeite(e);
          kopf += 1;
          entdecke(); // wartete die Entdeckung auf diese Karte, geht sie jetzt weiter
          freigeben(kopf - 1);
        }
      } catch (f) {
        abbruch = true;
        if (saatP) await saatP.catch(() => {}); // keine Sitemap-Abrufe nach der Rueckkehr
        throw f;
      }
      fertig = true; // P1: kein Abruf mehr nach dem Ende der Hauptschleife
      if (pauseUhr) { clearTimeout(pauseUhr); pauseUhr = null; }
      t0 = uhr(z); // startFrueh: die Hauptschleife endet erst nach der Sitemap-Saat (kein Abruf nach der Rueckkehr)
      if (kfg.crawlSpaeterSpeichern === true && !frageModus) {
        // x10: Antwort ohne auf die Hintergrund-Speicherung zu warten; pull wartet je URL auf den laufenden Job.
        const fertig = Promise.all(jobs).then(() => krawl.ende()).catch(() => {});
        for (const u of hintergrundUrls) speicherJobs.set(u, fertig);
        fertig.then(() => { for (const u of hintergrundUrls) if (speicherJobs.get(u) === fertig) speicherJobs.delete(u); });
      } else {
        await Promise.all(jobs);
        if (grosserLauf && !indexModus) vertreibungAeltere(); // M18 Korrektur 1 (W4); M29: spurlos
        await krawl.ende();
      }
      buche(z, "nachlauf", t0);
    });
    if (vorbetter) vorbetter.ende();
    if (startGesperrt) {
      return karteFehler(start, "robots.txt sperrt die Startseite", null, "karte"); // Review M7 H13
    }
    const gespeichert = seiten.filter((s) => s.ok).length;
    const mapListe = seiten.map((s) => ({ titel: s.titel, url: s.url }));
    const ohneKarte = seiten.filter((s) => s.ok && !s.karte).length;
    if (sammel && sammel.genutzt > 0) {
      content.push({ type: "text", text: `Weblese-Crawl: ${sammel.genutzt} Seiten aus dem Gesamtarchiv ${sammel.quelle.replace(/ \(.*$/, "")} der Website (Stand ${sammel.stand}) statt einzeln abgerufen.` });
    }
    if (ohneKarte > 0 && !indexModus) {
      content.push({ type: "text", text: `Weblese-Crawl: ${ohneKarte} weitere Seiten ohne Karte gespeichert (Liste in details.map, Volltext per mode pull).` });
    }
    const details = {
      ok: true,
      mode: "karte",
      cached: false,
      url: anzeigenUrl(start),
      tokens: tokensGesamt,
      budget: kartenBudget,
      crawl: {
        start: anzeigenUrl(start),
        gross: true,
        tiefe: tiefeIst,
        maxSeiten: maxSeitenIst,
        gleichzeitig,
        crawlFenster: fenster, // M17.4: wirksame Werte (bestellte Pause behaelt den Stapel)
        kartenParallel: kartenVoraus,
        extraktorPool: poolGroesse,
        startFrueh: frueh, // Korrektur 2: wirksame Werte
        extraktorVorwaermen: vorwaermen,
        robots: mitRobots,
        robotsModus: robotsArt,
        ...(hinweis ? { robotsGesperrt: seiten.filter((s) => s.robots === "gesperrt").length } : {}),
        ...(crawlDelaySek !== null ? { crawlDelaySek } : {}),
        ...(kfg.crawlNachfragen === true ? { nachfrage: { frisch: nfZahl.frisch - nfStart.frisch, gleich: nfZahl.gleich - nfStart.gleich, neu: nfZahl.neu - nfStart.neu, speicherMB: Math.round(nachfrageGroesse / 1048576) } } : {}),
        ...(sammelP ? { sammel: sammel ? { quelle: sammel.quelle, stand: sammel.stand, seiten: sammel.text.size, genutzt: sammel.genutzt, ms: sammel.ms, ...(sammel.verworfen ? { verworfen: sammel.verworfen } : {}) } : { genutzt: 0 } } : {}),
        ...(bremse ? { bremse: { ...bremse } } : {}),
        ...(tief ? { tief: tiefInfo() } : {}), // M18 T6
        sitemap: mitSitemap,
        ...(krawl.werk ? { werk: { ...krawl.werkZahl } } : {}),
        ...(startWechsel ? { startStationGewechselt: true } : {}),
        anzahl: seiten.length,
        gespeichert,
        tokensGesamt,
        gesamtKappe,
        pauseMs: pauseBasis,
        seiten,
      },
      map: mapListe,
    };
    if (ao.zugang) details.zugang = true;
    if (indexModus) {
      let info;
      if (idx && !idx.entfernt) {
        for (const u of idxFehl) wIndex.merkeFehl(idx, u);
        // Review B3: offen = von Seiten im Index verlinkte (und die Startseite), im Rahmen dieses Laufs zulaessige
        // Seiten der Website, die weder im Index liegen noch bleibend fehlschlugen - auch jenseits der Tiefe.
        const gezaehlt = new Set();
        const zaehle = (u) => { if (u && !gezaehlt.has(u) && !idx.seiten.has(u) && !idx.fehl.has(u) && zulaessig(u)) gezaehlt.add(u); };
        zaehle(startNorm);
        for (const s of idx.seiten.values()) for (const l of s.links || []) zaehle(l);
        for (const k of ausgelassen) zaehle(k.url);
        idx.offen = gezaehlt.size;
        idx.abgebrochen = abgelaufen ? "zeitMaxMs" : null;
        idx.tiefe = tiefeIst;
        idx.bereich = erlaubt.length || blockiert.length ? { ...(erlaubt.length ? { pfadErlaubt: erlaubt } : {}), ...(blockiert.length ? { pfadBlockiert: blockiert } : {}) } : null;
        info = wiInfo(idx, { neu: idxNeu, ausIndex: idxAusIndex, vorher: idxVorher });
      } else {
        const s0 = seiten[0];
        info = { start: anzeigenUrl(startUrl.origin + "/"), seiten: 0, neu: 0, ausIndex: 0, offen: 0, vollstaendig: false, gekappt: false, fehler: seiten.length,
          mb: 0, fristMin: kfg.websiteIndexFristMin, restMin: 0, ...(s0 && s0.grund ? { grund: s0.grund } : {}) };
      }
      details.websiteIndex = info;
      content.push({ type: "text", text: info.seiten > 0 ? wiZeile(info) : "Website-Index: keine Seite erfasst" + (info.grund ? " (Startseite: " + info.grund + ")" : "") + " - nichts im Arbeitsspeicher." });
    }
    return { content, details };
  }

  // ---------- M9.3: Kontaktstufe, Opt-in, VPN-Tunnel ----------
  // Festlegung M9.0: Opt-in und Tunnelpruefung gelten fail-closed fuer den echten Abrufpfad. Ohne ausdrueckliches
  // direktErlaubt gelten injizierte Abruf-Fakes (fetchHtml/fetchImpl/fetchBytes, ersetzter globaler fetch im
  // Testlauf) und genannte Testziele (testHosts) als Testumgebung; ein ausdrueckliches direktErlaubt gilt immer.
  // Tunnel: deps.egress (Attrappe) oder egress.js (lesend); npm test setzt die Attrappe per Preload (test/egress-attrappe.mjs).
  const direktAusdruecklich = Boolean(cfg && typeof cfg === "object" && cfg.direktErlaubt !== undefined);
  const egress = typeof deps.egress === "function" ? deps.egress : null;
  const exitKennung = typeof deps.exitKennung === "function" ? deps.exitKennung : standardExitKennung; // K1
  // M21: Ausgangswahl (Attrappen deps.ausgangWahl bzw. deps.ausgaenge fuer Naegel); Liste aus der Ablage, hoechstens
  // taeglich aus Mullvads Relay-Liste erneuert (nur nach bestandener Tunnelpruefung, Fehler behalten die alte Liste).
  const ausgangWahl = !kfg.ausgangWechsel ? null
    : deps.ausgangWahl && typeof deps.ausgangWahl.waehle === "function" ? deps.ausgangWahl
      : erzeugeWahl({ liste: Array.isArray(deps.ausgaenge) ? deps.ausgaenge : ladeAusgaenge().ausgaenge });
  let ausgangListeStand = !ausgangWahl ? 0 : Array.isArray(deps.ausgaenge) || deps.ausgangWahl ? Date.now()
    : Math.min(Date.now(), Date.parse(ladeAusgaenge().stand || "") || 0); // Stand in der Zukunft zaehlt als jetzt
  let ausgangErneuern = null;
  async function erneuereAusgaenge() {
    if (!ausgangWahl || deps.ausgangWahl || Array.isArray(deps.ausgaenge) || typeof ausgangWahl.anzahl !== "function") return;
    if (Date.now() - ausgangListeStand < LISTE_MAX_ALTER_MS && ausgangWahl.anzahl() > 0) return;
    ausgangErneuern ??= (async () => {
      try {
        const holeRelays = typeof deps.mullvadRelays === "function" ? deps.mullvadRelays
          : async () => { const r = await NATIVE_FETCH(MULLVAD_RELAYS, { signal: AbortSignal.timeout(15000) }); return r.ok ? r.json() : null; };
        let relays = null;
        try { relays = await holeRelays(); } catch { relays = null; }
        if (!Array.isArray(relays)) return;
        const auf = async (name) => (await dns.promises.lookup(name, { family: 4 })).address;
        const liste = await ausgaengeAusMullvad(relays, auf);
        if (!liste.length) return;
        speichereAusgaenge(ausgangsAblage(), liste);
        ausgangWahl.setzeListe(liste);
        ausgangListeStand = Date.now();
      } catch {} finally { ausgangErneuern = null; }
    })();
    // leere Liste: auf die Erneuerung warten (hoechstens 20 s); sonst im Hintergrund
    if (ausgangWahl.anzahl() === 0) await Promise.race([ausgangErneuern, new Promise((r) => setTimeout(r, 20000).unref?.())]);
  }
  const halterDeps = deps.halter && typeof deps.halter.pool === "function" ? deps.halter : null; // K2 (Naegel)
  const gesetzt = (params, feld) => Object.prototype.hasOwnProperty.call(params, feld) && params[feld] !== undefined && params[feld] !== null;

  /** Ziel des Aufrufs, falls er das Ziel direkt kontaktiert: {art: "search"} | {art: "direkt", text, u} | null. */
  function kontaktZiel(params) {
    if (gesetzt(params, "delete")) return null;
    let text;
    if (gesetzt(params, "pdf")) {
      text = String(params.pdf).trim();
      if (!/^https?:\/\//i.test(text)) return null; // sha16 aus dem Store: kein Netz
    } else if (gesetzt(params, "search")) return { art: "search" };
    else if (gesetzt(params, "map")) text = String(params.map).trim();
    else if (gesetzt(params, "crawl")) text = String(params.crawl).trim();
    else if (wIndex && typeof params.website === "string" && params.website.trim()) return null; // M29: aus dem Index, ohne Netz
    else text = typeof params.url === "string" ? params.url.trim() : "";
    let u;
    try { u = new URL(text); } catch { return null; } // Eingabefehler meldet der Pfad selbst, ohne Netz
    if ((u.protocol !== "http:" && u.protocol !== "https:") || !pruefeUrl(text).ok) return null;
    return { art: "direkt", text, u };
  }

  /** -> {direkt, land, hinweis?} oder {karte} (Fehlerkarte ohne Netz zum Ziel). */
  async function kontaktTor(params) {
    const land0 = kfg.profilLand || null;
    const ziel = kontaktZiel(params);
    const STANDARD = [standardFetchHtml, standardFetchDokument, NATIVE_FETCH]; // register(api) verdrahtet Standards: keine Fakes
    const injiziert = ["fetchHtml", "fetchImpl", "fetchBytes"].some((k) => typeof deps[k] === "function" && !STANDARD.includes(deps[k])) || !abrufWeg({}).echt;
    // Testziele nur ohne jede ausdrueckliche Wahl (transport "auto", wie transportModus) - m9-abruf A3 setzt "node".
    if ((!direktAusdruecklich && injiziert) || (transport === "auto" && ziel && ziel.u && istTestZiel(ziel.u))) {
      return { direkt: true, land: land0, testumgebung: true };
    }
    if (!ziel) return { direkt: false, land: land0 };
    const fehlKarte = (grund) => ({ karte: karteFehler(ziel.text, grund, null, params.mode === "pull" && !gesetzt(params, "map") && !gesetzt(params, "crawl") && !gesetzt(params, "pdf") ? "pull" : "karte") });
    const nein = (grund) => (ziel.art === "search" ? { direkt: false, land: land0, hinweis: grund } : fehlKarte(grund));
    // Korrektur 1: register(api) uebergibt standardEgress ausdruecklich (NODE_TEST_CONTEXT schaltet dort nichts ab). Ohne
    // Attrappe entfaellt die Pruefung nur im Testlauf UND bei einem Fake-Abruf (injiziert, deps.zielTransport) oder Testziel.
    const fakeAbruf = injiziert || typeof deps.zielTransport === "function" || Boolean(ziel.u && istTestZiel(ziel.u));
    const pruefe = kfg.egressPruefung ? egress || (imTestlauf() && fakeAbruf ? null : standardEgress) : null;
    const tunnelFrage = async (opt) => {
      let e;
      try { e = await pruefe(opt); } catch (x) { e = { tunnel: false, exit: null, grund: msg(x) }; }
      return e;
    };
    const fehltGrund = (e) => "vpn-tunnel fehlt" + (e && e.grund ? " (" + String(e.grund).slice(0, 120) + ")" : "");
    // Audit S1: dieselbe Frage fuer jede weitere Verbindung dieses Aufrufs -> null oder der Grund
    const tunnel = async (adressen) => {
      const x = await tunnelFrage({ maxAlterMs: TUNNEL_ALTER_MS, ...(adressen ? { adressen } : {}) });
      return x && x.tunnel === true ? null : fehltGrund(x);
    };
    if (kfg.direktErlaubt !== true) {
      if (ziel.art === "search" && pruefe) {
        const tunnelZeit = Date.now();
        const e = await tunnelFrage();
        if (!e || e.tunnel !== true) return fehlKarte(fehltGrund(e));
        return { ...nein("direkt nicht erlaubt"), tunnel, tunnelZeit, jeZiel: pruefe.jeZiel === true }; // M37: auch jede weitere Suchquelle fragt neu
      }
      return nein("direkt nicht erlaubt");
    }
    if (!pruefe) return { direkt: true, land: land0 };
    const tunnelZeit = Date.now();
    const e = await tunnelFrage({ maxAlterMs: TUNNEL_ALTER_MS });
    if (!e || e.tunnel !== true) return fehlKarte(fehltGrund(e));
    const exitLand = landAusExit(typeof e.exit === "string" ? e.exit : null) || null;
    // K1: mit gehaltenen Verbindungen zusaetzlich eine frische Exit-Kennung (egress ist bis 60 s zwischengespeichert);
    // sie ist der Schluessel des Halters. Scheitert sie: wie ein Tunnelfehler, kein Zielkontakt.
    let exitId = null;
    if (kfg.verbindungenHaltenMs > 0) {
      let k;
      try { k = await exitKennung(); } catch (x) { k = { ok: false, grund: msg(x) }; }
      if (!k || k.ok !== true || typeof k.id !== "string" || !k.id) return fehlKarte("vpn-tunnel fehlt (" + String((k && k.grund) || "keine Exit-Kennung").slice(0, 120) + ")");
      exitId = k.id;
    }
    // M21: ein Ausgang je Aufruf, fest je Zielhost (Mullvad-SOCKS5-Station im Tunnel); kein Kandidat -> Tunnel-Standard.
    let ausgang = null;
    let ausgangGrund = null;
    if (ausgangWahl && !ziel.u) ausgangGrund = "suche"; // Review M21 M2: Suche und ihre Treffer ohne Station (im Tunnel)
    else if (ausgangWahl && transportModus(transport, ziel.u) !== "chrome") ausgangGrund = "transport-node"; // node-Weg kennt keinen Proxy
    else if (ausgangWahl) {
      await erneuereAusgaenge();
      ausgang = ausgangWahl.waehle(ziel.u.hostname, { land: exitLand, modus: kfg.ausgangLand });
      if (!ausgang) ausgangGrund = typeof ausgangWahl.anzahl === "function" && !ausgangWahl.anzahl() ? "liste-leer" : "kein-ausgang-im-land";
    }
    const landA = kfg.ausgangLand === "alle" && ausgang ? ausgang.land : exitLand;
    return { direkt: true, land: land0 || landA, tunnelGeprueft: true, tunnel, tunnelZeit, jeZiel: pruefe.jeZiel === true, ...(exitId ? { exitId } : {}), ...(landA ? { exitLand: landA } : {}),
      ...(ausgangWahl ? { ausgang, ausgangGrund, zielHost: ziel.u ? ziel.u.hostname : null } : {}) };
  }

  /** M7.1: jede Antwort im Datensparmodus traegt details.datensparen. M9.3: jede Antwort nennt details.kontakt. */
  // M36: Antworten mit storePath sagen, dass der Eintrag nur im Arbeitsspeicher liegt (Pfad existiert nicht auf der Platte).
  async function ausfuehren(tc, extra = {}) {
    if (ram) { try { dfs.kehre(); fluechtig.kehre(true); } catch { /* best effort */ } } // M36: Verfallenes je Aufruf raus
    const erg = await ausfuehrenMitSperre(tc, extra);
    if (spurlos && erg && erg.details && typeof erg.details === "object" && typeof erg.details.storePath === "string" && erg.details.storePath) {
      erg.details.speicher = "arbeitsspeicher";
    }
    return erg;
  }
  /** extra (nur mit deps.abbruch): {signal} beendet den Aufruf vorzeitig, {fortschritt(n)} meldet die Zahl der Abrufe. */
  async function ausfuehrenMitSperre(tc, { signal, fortschritt } = {}) {
    const params = normalisiere(tc);
    // Der kleine Crawl des Kerns liest robots.txt nicht; mit deps.kleinerCrawlGross (eigenstaendige Fassung, polite) laeuft er mit
    // denselben Grenzen als grosser (Einzelwerkzeug und crawl_site gleich).
    if (deps.kleinerCrawlGross === true && gesetzt(params, "crawl") && !gesetzt(params, "gross")) Object.assign(params, { gross: true, maxSeiten: Number(params.maxSeiten) || 12, tiefe: params.tiefe ?? 2 });
    const gesperrt = kfg.fremdAbrufSperre === true ? gesperrteAdresse(params) : null;
    if (gesperrt) {
      const k = karteFehler(gesperrt, SPERR_GRUND, null, params.mode === "pull" ? "pull" : "karte");
      k.details.fehlerArt = "injektion-verdacht";
      return k;
    }
    const fremd = { verborgen: 0 };
    const zeiten = kfg.zeitprofil === true ? {} : null;
    const tStart = uhr(zeiten);
    const tor = await kontaktTor(params);
    buche(zeiten, "tor", tStart);
    // M9.4: ein Verbindungs-Pool je Aufruf (abrufMitHops liest ihn aus AUFRUF), am Aufrufende sicher geschlossen - auch
    // bei Fehlern; laufende Abrufe bricht schliessePool ab, spaetere Abrufe laufen ohne Pool.
    // H3: Herkunft-Mitschnitt nur ausserhalb der Testumgebung (wie kontakt; m7-weblese W1 nagelt details bytegleich).
    const exitLand = typeof tor.exitLand === "string" && /^[A-Z]{2}$/.test(tor.exitLand) ? tor.exitLand : null;
    if (tor.karte || tor.hinweis) { if (halterDeps) halterDeps.tunnelFehler(); schliesseHalter(); }
    const halteMs = tor.direkt && !tor.testumgebung && tor.tunnelGeprueft === true && typeof tor.exitId === "string" ? kfg.verbindungenHaltenMs : 0;
    // Review M21 M3: ein Halter haelt genau einen Pool - mit Ausgang deshalb ein eigener Halter je exitId|Station
    // (sonst schloesse ein Aufruf an einen anderen Host den laufenden).
    const H = halteMs > 0 ? halterDeps || (tor.ausgang ? halterFuerAusgang(halteMs, tor.exitId + "|" + tor.ausgang.name) : halterFuer(halteMs)) : null;
    let pool = new Map();
    if (H) {
      // M21 A5: mit Ausgangswechsel gehoert der Ausgang zum Schluessel (nie Verbindungen eines Ausgangs fuer einen anderen).
      const halteSchluessel = tor.ausgang ? tor.exitId + "|" + tor.ausgang.name : tor.exitId;
      pool = H.pool(halteSchluessel);
      if (poolGeschlossen(pool)) { H.freigeben(); H.tunnelFehler(); pool = H.pool(halteSchluessel); }
    }
    const herk = tor.testumgebung ? null : {
      bloecke: [], unvollstaendig: false, stufe: kontaktstufeAus(tor.direkt ? "direkt" : "passiv"), egress: exitLand ? { land: exitLand } : null,
    };
    let erg;
    let wache = null;
    let abbrechen = null;
    const aufrufKonto = { direkt: tor.direkt, land: tor.land, hinweis: tor.hinweis, wartenRest: kfg.wartenMaxMs, pool, herkunft: herk, zeiten, fremd };
    if (typeof fortschritt === "function") { let n = 0; aufrufKonto.fortschritt = () => { try { fortschritt((n += 1)); } catch { /* nur Anzeige */ } }; }
    try {
      const mitTunnel = typeof tor.tunnel === "function";
      if (mitTunnel || signal) {
        const frage = mitTunnel ? tor.tunnel : async () => null; // ohne Tunnelpflicht zaehlt nur der Abbruch
        aufrufKonto.tunnelFrisch = tor.tunnelZeit;
        aufrufKonto.jeZiel = tor.jeZiel;
        aufrufKonto.beiAbriss = new Set(); // Browser dieses Aufrufs: schliessen ihre offenen Verbindungen
        // Tunnel weg: laufende und gehaltene Verbindungen sofort schliessen, nichts wird weitergefuehrt
        const abriss = async () => {
          for (const f of [...aufrufKonto.beiAbriss]) { try { f(); } catch { /* best effort */ } }
          if (poolGeschlossen(aufrufKonto.pool)) return;
          if (halterDeps) halterDeps.tunnelFehler();
          schliesseHalter();
          await schliessePool(aufrufKonto.pool);
        };
        // Im grossen Crawl kostet eine kurze Stoerung (Tunnel faellt, Statusabfrage laeuft ins Zeitlimit) nicht den Rest: nichts
        // geht hinaus, alle warten gemeinsam und fragen erneut. Bleibt der Tunnel weg, endet der Aufruf (tunnelWeg).
        let warten = null;
        aufrufKonto.tunnel = async (adressen) => {
          if (aufrufKonto.abgebrochen) return ABGEBROCHEN;
          if (aufrufKonto.tunnelWeg) return aufrufKonto.tunnelWeg;
          const grund = await frage(adressen);
          if (!grund) return null;
          // nur dieses Ziel liegt ausserhalb (geteilter Tunnel): es wird nicht abgerufen, der Aufruf laeuft weiter
          if (adressen && !(await frage())) return grund;
          if (aufrufKonto.tunnelWeg) return aufrufKonto.tunnelWeg; // inzwischen entschieden
          warten ??= (async () => {
            await abriss();
            for (let n = 0; KRAWL.getStore() && n < TUNNEL_VERSUCHE; n += 1) {
              await sleep(TUNNEL_PAUSE_MS);
              if (aufrufKonto.abgebrochen) return ABGEBROCHEN;
              if (await frage()) continue;
              if (poolGeschlossen(aufrufKonto.pool)) aufrufKonto.pool = new Map();
              return null;
            }
            aufrufKonto.tunnelWeg = grund;
            return grund;
          })().finally(() => { warten = null; });
          return (await warten) || (adressen ? frage(adressen) : null);
        };
        // Abbruch durch den Aufrufer (Audit S7): wie ein Tunnelabriss - offene Verbindungen zu, keine neue mehr
        if (signal) {
          abbrechen = () => { aufrufKonto.abgebrochen = true; abriss().catch(() => {}); };
          if (signal.aborted) abbrechen(); else signal.addEventListener("abort", abbrechen, { once: true });
        }
        // auch ohne neue Verbindung nachsehen: ein langer Abruf oder eine offene Browser-Verbindung liefe sonst weiter
        let fragt = false;
        if (mitTunnel) wache = setInterval(async () => {
          if (fragt) return;
          fragt = true;
          try { if (await frage()) await abriss(); } finally { fragt = false; }
        }, TUNNEL_WACHE_MS);
        wache?.unref?.();
      }
      if (tor.direkt && !tor.testumgebung) aufrufKonto.dnsMerk = new Map(); // Erstcrawl 21.12. (ohne Schalter: nur bestandene Pruefungen, Pin je Aufruf)
      if (tor.ausgang) {
        // M21 A6: Ausgang des Aufrufs; nach Ausfall (Station tot) einmal ein anderer im selben Modus.
        aufrufKonto.ausgang = tor.ausgang;
        aufrufKonto.stationErreichbar = typeof deps.stationErreichbar === "function" ? deps.stationErreichbar : stationErreichbar;
        aufrufKonto.meldeAusfall = (a) => ausgangWahl.meldeAusfall(a);
        aufrufKonto.ausgangWechseln = async (alt) => {
          ausgangWahl.meldeAusfall(alt);
          // Ersatz im selben Land wie der bisherige Ausgang: Profil (Zeitzone, Sprache) bleibt stimmig.
          const neu = ausgangWahl.waehle(tor.zielHost, { land: alt.land, modus: "gleich" });
          if (!neu || neu.name === alt.name) return false;
          aufrufKonto.ausgang = neu;
          aufrufKonto.ausgangWechseln = null; // nur ein Wechsel je Aufruf
          return true;
        };
      }
      erg = tor.karte || (await AUFRUF.run(aufrufKonto, () => ausfuehrenRoh(params)));
      if (erg && erg.details && ausgangWahl && !tor.karte) {
        const a = aufrufKonto.ausgang;
        erg.details.ausgang = a ? { land: a.land, stadt: a.stadt ? String(a.stadt).slice(0, 60) : null }
          : { grund: tor.ausgangGrund || (tor.tunnelGeprueft === true ? "kein-ausgang" : "ohne-tunnelpruefung") };
      }
    } finally {
      if (wache) clearInterval(wache);
      if (abbrechen) signal.removeEventListener("abort", abbrechen);
      if (H) H.freigeben();
      else await schliessePool(pool);
      if (aufrufKonto.pool !== pool) await schliessePool(aufrufKonto.pool); // nach einer Stoerung neu angelegt
    }
    if (aufrufKonto.abgebrochen && erg && erg.details) erg.details.abgebrochen = true;
    else if (aufrufKonto.tunnelWeg && erg && erg.details) erg.details.tunnelWeg = aufrufKonto.tunnelWeg;
    if (erg && erg.details && sparModus(params)) erg.details.datensparen = true;
    // Testumgebung: Bestandsvertrag der eingefrorenen Naegel (m7-weblese W1 nagelt details bytegleich) - ohne kontakt.
    if (erg && erg.details && erg.details.kontakt === undefined && !tor.testumgebung) erg.details.kontakt = tor.direkt ? "direkt" : "passiv";
    // H3: je abgerufener Quelle ein Block; Fehler ohne Abruf -> []; abgelehnte Bloecke (ausser privatem Host) melden.
    if (herk && erg && erg.details) {
      erg.details.herkunft = herk.bloecke;
      if (herk.unvollstaendig) erg.details.herkunft_unvollstaendig = true;
    }
    if (zeiten && erg && erg.details) {
      buche(zeiten, "gesamt", tStart);
      erg.details.zeiten = zeitenGerundet(zeiten);
    }
    if (!zeiten) return fremdNachbereiten(erg, fremd, params);
    const tF = uhr(zeiten); // Zeitprofil: Ausgabe-Haertung (fremdHygiene, fremdAnweisungen) je Aufruf
    const aus = fremdNachbereiten(erg, fremd, params);
    buche(zeiten, "fremdAusgabe", tF);
    if (aus && aus.details && aus.details.zeiten) aus.details.zeiten = zeitenGerundet(zeiten);
    return aus;
  }

  /** M32 fremdAbrufSperre: Ziel des Aufrufs (url/pdf/crawl/map), das aus einer Anweisung einer Seite stammt, sonst null. */
  function gesperrteAdresse(params) {
    for (const feld of ["url", "pdf", "crawl", "map"]) {
      const v = typeof params[feld] === "string" ? params[feld].trim() : "";
      if (/^https?:\/\//i.test(v) && sperre.gesperrt(v)) return v;
    }
    return null;
  }

  /** M32: Ausgabe entschaerfen (fremdHygiene) und Anweisungen kennzeichnen (fremdAnweisungen); ohne Fund unveraendert. */
  function fremdNachbereiten(erg, fremd, params) {
    const markieren = kfg.fremdAnweisungen === true;
    const putzen = kfg.fremdHygiene === true;
    if (!erg || !Array.isArray(erg.content) || (!markieren && !putzen && !fremd.verborgen)) return erg;
    let anweisungen = 0;
    let geaendert = false;
    const content = erg.content.map((c) => {
      if (!c || c.type !== "text" || typeof c.text !== "string") return c;
      let t = c.text;
      if (markieren) {
        const m = markiereAnweisungen(t, { eigen: ["url", "pdf", "crawl", "map", "website", "frage", "query", "search"].map((k) => params[k]) });
        anweisungen += m.anzahl;
        t = m.text;
        if (m.anzahl && kfg.fremdAbrufSperre === true) sperre.merke(m.urls);
      }
      if (putzen) t = hygiene(t);
      if (t === c.text) return c;
      geaendert = true;
      return { ...c, text: t };
    });
    if (!geaendert && !fremd.verborgen) return erg;
    const details = { ...(erg.details || {}) };
    details.fremdschutz = { verborgen: fremd.verborgen, anweisungen };
    if (geaendert) details.tokens = zaehleSicher(content.map((c) => (c && typeof c.text === "string" ? c.text : "")).join("\n"));
    return { ...erg, content, details };
  }

  // v0.2.0 (fix 5): leere Aktionsfelder (delete/pdf/search/crawl = "" oder Leerraum)
  // neben einer gesetzten url gelten als nicht gesetzt - sonst schlug ein leeres
  // Nebenfeld die url aus (Loeschantwort bzw. Fehlerkarte statt Seite).
  function normalisiere(tc) {
    const params = { ...(tc && typeof tc === "object" ? tc : {}) };
    if (typeof params.url === "string" && params.url.trim()) {
      for (const feld of ["delete", "pdf", "search", "crawl", "map"]) {
        if (typeof params[feld] === "string" && params[feld].trim() === "") delete params[feld];
      }
    }
    return params;
  }

  /**
   * M29 (Versuch, Schalter ersatzSuche): liefert eine Einzelseite HTTP 404/410 (oft eine erfundene Adresse), sucht weblese
   * die passende Seite auf demselben Host (site:-Suche aus den Pfadwoertern und der Frage/query) und liest den besten
   * Treffer im selben Modus. Die Antwort nennt Ersatz und Original deutlich.
   */
  async function ausfuehrenRoh(tc) {
    const erg = await ausfuehrenRohKern(tc);
    let aus;
    if (kfg.totAusweg === true) { try { aus = await totVersuch(tc, erg); } catch { aus = erg; } } // tote Adressen: ersetzt ersatzSuche
    else { try { aus = await ersatzVersuch(tc, erg); } catch { aus = erg; } } // K1: Ersatz scheitert -> urspruengliche Karte
    try { aus = await treppeVersuch(tc, aus); } catch { /* Treppe entbehrlich: Karte wie sie war */ }
    try { aus = await auswegVersuch(tc, aus); } catch { /* Ausweg entbehrlich: Karte wie sie war */ }
    return kfg.fehlerHinweise === true ? mitNaechstemSchritt(tc, aus) : aus;
  }

  /**
   * M30 (Schalter fehlerHinweise): eine Fehlerkarte ohne eigenen Hinweis bekommt einen brauchbaren naechsten Schritt
   * (Zeile "Hinweis:" und details.hinweis) und eine Fehlerart (details.fehlerArt), damit das Modell nicht dieselbe
   * Adresse wiederholt: 404/410 -> nicht raten, search oder map der Startseite; leere Suche -> Grund und andere Begriffe;
   * Netzfehler (DNS, Verbindung, Zeitlimit) -> Domain pruefen, nicht wiederholen.
   */
  function mitNaechstemSchritt(tc, erg) {
    const d = erg && erg.details;
    if (!d || d.ok !== false || d.hinweis) return erg;
    const p = tc && typeof tc === "object" ? tc : {};
    const g = String(d.grund || "");
    let art = null;
    let hinweis = null;
    let ursprung = null;
    // R1: Dokument vor Seite; nur ein http(s)-Ursprung (mailto:/data: haben origin "null")
    for (const q of [p.pdf, p.url, p.crawl]) {
      if (ursprung || typeof q !== "string" || !q.trim()) continue;
      try { const v = new URL(q.trim()); if (v.protocol === "http:" || v.protocol === "https:") ursprung = v.origin; } catch { /* kein Ursprung */ }
    }
    if (/^HTTP-Status (404|410)\b/.test(g)) {
      art = "nicht-gefunden";
      hinweis = "Adresse existiert nicht (geratener Pfad?) - nicht weiter raten: search:'<Thema> site:" + (ursprung ? new URL(ursprung).hostname : "<host>") + "' oder " + (ursprung ? "map:'" + ursprung + "/'" : "map:'<startseite>'") + " fuer die echten Adressen";
    } else if (/^SERP (?:ohne organische Treffer|HTTP-Status|fetch|ohne HTML)/.test(g)) {
      art = "suche-leer";
      hinweis = "Die Suchmaschine lieferte keine Treffer (leer oder voruebergehend gesperrt) - weniger und allgemeinere Begriffe versuchen, ohne Anfuehrungszeichen und site:";
    } else if (/^fetch: (?:dns|netz|zeit)\b/i.test(g)) {
      art = /^fetch: dns\b/i.test(g) ? "netz-dns" : "netz";
      hinweis = art === "netz-dns"
        ? "Domain nicht aufloesbar (gibt es sie?) - dieselbe Adresse nicht wiederholen; mit search die richtige Domain finden"
        : "Netzfehler beim Abruf (Verbindung/Zeitlimit) - dieselbe Adresse hoechstens einmal spaeter erneut, sonst andere Quelle per search";
    } else if (/^zu wenige verwertbare Absaetze/.test(g)) {
      // Seite da, aber kaum Fliesstext (Liste, Suchseite, Datenschnittstelle, Vorschaltseite).
      art = "zu-duenn";
      const gefragt = (typeof p.frage === "string" && p.frage.trim()) || p.ueberblick === true;
      hinweis = gefragt
        ? "Seite hat kaum Fliesstext - mode pull liefert den gespeicherten Rohtext; fuer Treffer- oder Listenseiten besser search mit den gesuchten Begriffen"
        : "Seite hat kaum Fliesstext (Liste, Suchseite oder Datenschnittstelle) - dieselbe URL mit frage:'<was gesucht ist>' lesen, oder mode pull fuer den Rohtext; Suchseiten anderer Websites nicht aufrufen, sondern search";
    }
    if (!art) return erg;
    d.fehlerArt = art;
    d.hinweis = hinweis;
    if (Array.isArray(erg.content) && erg.content[0] && erg.content[0].type === "text") {
      const zeilen = erg.content[0].text.split("\n");
      const i = zeilen.findIndex((z) => z.startsWith("Grund: "));
      zeilen.splice(i >= 0 ? i + 1 : zeilen.length, 0, "Hinweis: " + hinweis);
      erg.content[0] = { ...erg.content[0], text: zeilen.join("\n") };
      d.tokens = zaehleSicher(erg.content[0].text);
    }
    return erg;
  }

  async function ersatzVersuch(tc, erg) {
    const p = tc && typeof tc === "object" ? tc : {};
    if (kfg.ersatzSuche !== true || p[ERSATZ] === true || typeof p.url !== "string" || !p.url.trim()) return erg;
    if (["search", "crawl", "map", "pdf", "delete"].some((f) => typeof p[f] === "string" && p[f].trim())) return erg;
    if (p.mode === "pull") return erg;
    const g = String((erg && erg.details && erg.details.grund) || "");
    if (!(erg && erg.details && erg.details.ok === false && /^HTTP-Status (404|410)\b/.test(g))) return erg;
    let u;
    try { u = new URL(p.url.trim()); } catch { return erg; }
    let pfad = u.pathname;
    try { pfad = decodeURIComponent(pfad); } catch { /* kaputte Kodierung: roher Pfad */ }
    // K1 Datenschutz: keine tokenartigen Segmente (Ziffern oder ueber 24 Zeichen) in die Suchanfrage
    const pfadWoerter = pfad.split(/[\/\-_.+%,]+/).filter((w) => /\p{L}/u.test(w) && !/\d/.test(w) && w.length > 2 && w.length <= 24 && !/^(html?|php|aspx?|index|www)$/i.test(w));
    const thema = typeof p.frage === "string" && p.frage.trim() ? p.frage.trim() : typeof p.query === "string" ? p.query.trim() : "";
    const woerter = [...new Set([...pfadWoerter, ...thema.split(/\s+/).filter(Boolean)])].slice(0, 12).join(" ");
    if (!woerter) return erg;
    // K1: www. nur abschneiden, wenn danach noch mindestens zwei Labels bleiben (nie bis auf eine Endung kuerzen)
    // www. nur abschneiden, wenn der Rest selbst keine (zweistufige) oeffentliche Endung ist
    const ENDUNG = /^(?:[^.]+|(?:co|com|org|net|ac|gov|edu)\.[a-z]{2}|github\.io|blogspot\.com|herokuapp\.com|netlify\.app|vercel\.app|pages\.dev)$/i;
    const rest = u.hostname.replace(/^www\./, "");
    const host = /^www\./.test(u.hostname) && !ENDUNG.test(rest) ? rest : u.hostname;
    // K2: nur Schema/Host angleichen (Pfad bleibt gross/klein-genau), beide Seiten ueber new URL (Kodierung, Port)
    const normU = (x) => { try { const v = new URL(x); return v.hostname.toLowerCase().replace(/^www\./, "") + v.pathname.replace(/\/+$/, "") + v.search; } catch { return String(x); } };
    const liste = await ausfuehrenRohKern({ search: "site:" + host + " " + woerter, [ERSATZ]: true, [ERSATZ_LISTE]: true, k: 5 });
    const treffer = (liste && liste.details && liste.details.such && Array.isArray(liste.details.such.treffer) ? liste.details.such.treffer : []).filter((t) => {
      // nur Seiten desselben Hosts (Suchmaschinen halten site: nicht immer ein)
      try { const h = new URL(t.url).hostname; const hs = h.replace(/^www\./, ""); return normU(t.url) !== normU(u.href) && (h === host || hs === host || h.endsWith("." + host)); } catch { return false; } // K3: beide Formen gegen host
    });
    // keine Startseite als Ersatz (Wikipedia-Hauptseite, Shop-Start) - sie beantwortet die Anfrage fast nie
    const brauchbar = treffer.filter((t) => { try { const pf = new URL(t.url).pathname.replace(/\/+$/, ""); return pf !== "" && !/^\/(wiki\/main_page|index(\.\w+)?|home|start)$/i.test(pf); } catch { return false; } });
    if (!brauchbar.length) return erg;
    const ersatz = brauchbar[0].url;
    const { aktionen, sitzung, screenshot, ...ohneBrowser } = p; // K1: Browser-Schritte gehoerten zur toten Seite
    const neu = await ausfuehrenRohKern({ ...ohneBrowser, url: ersatz, [ERSATZ]: true });
    if (!neu || !neu.details || neu.details.ok === false) return erg;
    const kopf = "Ersatzseite: " + anzeigenUrl(ersatz) + " (die angefragte Adresse " + anzeigenUrl(u.href) + " lieferte " + g + "; gefunden per Suche auf " + host + ")\n";
    if (Array.isArray(neu.content) && neu.content[0] && neu.content[0].type === "text") neu.content[0] = { ...neu.content[0], text: kopf + neu.content[0].text };
    neu.details.ersatz = { original: anzeigenUrl(u.href), grund: g, url: anzeigenUrl(ersatz) };
    neu.details.tokens = zaehleSicher((neu.content || []).map((c) => c.text || "").join("\n"));
    return neu;
  }

  const TREPPE_SPERRE = /^(?:captcha|bot-sperre|HTTP-Status (?:401|403)\b)/;
  const TREPPE_FRIST_MS = 150000; // ganze Treppe je Aufruf (Review W8)
  /** Render-Ergebnis frei (kein Sperrstatus, keine Challenge, kein CAPTCHA)? */
  const renderFrei = (r) => Boolean(r && r.ok && typeof r.html === "string" && r.html &&
    !(Number.isFinite(Number(r.status)) && Number(r.status) >= 400) && !sperrGrund(r) && !CAPTCHA_RE.test(r.html));
  async function treppeVersuch(tc, erg) {
    let internAn = false;
    if (!internAn && kfg.offeneWege !== true && kfg.redlib !== true && !(kfg.sperrStationen > 0)) return erg;
    const p = normalisiere(tc);
    if (p[ERSATZ] === true || p[AUSWEG] === true || typeof p.url !== "string" || !p.url.trim()) return erg;
    if (["search", "crawl", "map", "pdf", "delete"].some((f) => typeof p[f] === "string" && p[f].trim())) return erg;
    if (p.mode === "pull") return erg;
    // Frage/Ueberblick: die Treppe liefert nur eine Karte, keine Frage-Antwort - dort bleibt die Fehlerkarte (Review K4).
    if ((typeof p.frage === "string" && p.frage.trim()) || p.ueberblick === true || p.mode === "frage" || p.mode === "ueberblick") return erg;
    const d = erg && erg.details;
    if (!d || d.paywall || d.archiv || d.ersatz) return erg;
    const grund = String(d.ok === false ? d.grund || "" : d.rettung === true ? d.grundUrsprung || "" : "");
    const bis = Date.now() + TREPPE_FRIST_MS;
    const zeitDa = () => Date.now() < bis;
    let u;
    try { u = new URL(p.url.trim()); } catch { return erg; }
    // Reddit liefert ohne sec-fetch-user eine JavaScript-Huelle ("Prove your humanity") statt 403: dann nur Redlib.
    const nurRedlib = kfg.redlib === true && istReddit(u.href) && /^js-erforderlich\b/.test(grund) && !TREPPE_SPERRE.test(grund);
    if (!TREPPE_SPERRE.test(grund) && !nurRedlib) return erg;
    if (d.status === 429) return erg; // Review sperrStationen W2: Rate-Limit nie ueber die Treppe
    if (u.protocol !== "https:" && u.protocol !== "http:" || !pruefeUrl(u.href).ok) return erg;
    const versuche = [];
    const orig = p.url.trim(); // Karten unter der angefragten Adresse (Store/Cache/pull wie ohne Treppe)
    if (kfg.redlib === true && istReddit(u.href)) {
      const k = await gemessen("weg-redlib", () => redlibKarte(orig, p, grund)).catch(() => null);
      if (k) return k;
      versuche.push("redlib");
      if (nurRedlib) { if (erg && erg.details && erg.details.ok === false) erg.details.treppe = versuche; return erg; }
    }
    // Bot-Schutz 21.12. (sperrStationen): zuerst derselbe Abruf ueber andere Mullvad-Stationen (schnell, gemessen an eBay).
    if (kfg.sperrStationen > 0 && !nurRedlib && zeitDa()) {
      const k = await gemessen("weg-stationen", () => stationenKarte(orig, p, grund, bis)).catch(() => null);
      if (k) return k;
      versuche.push("stationen");
    }
    const vermerk = (e) => { if (e && e.details && e.details.ok === false && versuche.length) e.details.treppe = versuche; return e; };
    if (kfg.offeneWege === true && !nurRedlib) {
      for (const [art, fn] of [["seite", seitenwegKarte], ["feed", feedKarte], ["wordpress", wpKarte], ["commoncrawl", ccKarte]]) {
        if (!zeitDa()) break;
        if (art === "seite" && !seitenwegKandidaten(orig).length) continue; // Review B1: nur vermerken, was versucht wurde
        const k = await gemessen("weg-" + art, () => fn(orig, p, grund, bis)).catch(() => null);
        if (k) return k;
        versuche.push(art);
      }
    }
    return vermerk(erg);
  }

  async function stationenKarte(url, params, sperre, bis) {
    const konto = AUFRUF.getStore();
    if (!ausgangWahl || !konto || !konto.ausgang) return null; // nur mit ausgangWechsel und Station im Aufruf
    let host;
    try { host = new URL(url).hostname; } catch { return null; }
    if (zugangFuer(host)) return null;
    const versucht = new Set([konto.ausgang.name]);
    const start = konto.ausgang;
    const wechselAlt = konto.ausgangWechseln;
    konto.ausgangWechseln = null; // Review K9: in der Runde keine Ersatzwahl ohne Ausschlussliste
    const { aktionen, sitzung, screenshot, ...ohneBrowser } = params;
    let treffer = null;
    try {
      for (let i = 0; i < kfg.sperrStationen; i++) {
        if (Date.now() + 60000 > bis) break; // Review K5: Reserve wie seitenwegKarte
        if (konto.pool instanceof Map && poolGeschlossen(konto.pool)) break; // Review K6: fail-closed
        // Review K8: gleiches Land wie die Startstation (Sprache, Zeitzone und Herkunft bleiben stimmig)
        const neu = ausgangWahl.waehle(host, { land: start.land, modus: "gleich", ohne: versucht });
        if (!neu) break;
        versucht.add(neu.name);
        konto.ausgang = neu;
        let k;
        try { k = await ausfuehrenRohKern({ ...ohneBrowser, url, render: "nie", [AUSWEG]: true, [SUCHE_FRAGE]: true, [OHNE_ARCHIV]: true }); } catch { k = null; }
        const kd = k && k.details;
        if (kd && kd.ok === true && kd.rettung !== true && !kd.archiv && kd.paywall !== true && kd.paywall !== "hart") {
          kd.durchkommen = "station";
          kd.weg = { art: "station", versuch: i + 1, sperre };
          treffer = k;
          return k;
        }
        // Review B1/W3: nur bei einer weiteren Bot-Sperre weiter; Rate-Limit, Paywall, Anmeldung oder Anderes beendet die Runde
        if (!kd || kd.ok !== false || kd.status === 429 || kd.paywall || !TREPPE_SPERRE.test(String(kd.grund || ""))) break;
      }
      return null;
    } finally {
      konto.ausgangWechseln = wechselAlt;
      if (!treffer) {
        konto.ausgang = start;
        try { ausgangWahl.waehle(host, { land: start.land, modus: "gleich", ohne: versucht }); } catch { /* Bindung bleibt */ } // nicht an einer gescheiterten Station
      }
    }
  }

  // ---- offene Wege (Haerten 21.12.): jede Karte nennt Weg, Quelle und Sperre in der ersten Zeile und in details.weg ----
  const WEG_NAME = { feed: "Feed der Website", wordpress: "WordPress-Schnittstelle der Website", commoncrawl: "Archivkopie (Common Crawl)", redlib: "Redlib-Instanz" };
  const WEG_WARNUNG = {
    redlib: "Warnhinweis: Inhalt ueber eine fremde Redlib-Instanz (Dritter, sieht die Anfrage; kann veraltet oder veraendert sein)",
  };
  /** Karte aus einem HTML-Text unter der Original-Adresse, mit Kopfzeile des Wegs; null, wenn keine brauchbare Karte. */
  async function wegKarte(url, params, html0, weg) {
    const html = fremdHtml(html0);
    const gef = { ok: true, status: 200, contentType: "text/html; charset=utf-8", html, headers: {}, url: weg.quelle };
    if (sperrGrund(gef) !== null || CAPTCHA_RE.test(html)) return null;
    const k = await baueKartenAntwort(url, { ...params, [SUCHE_FRAGE]: true }, gef, { archiv: weg.quelle });
    if (!k || !k.details || k.details.ok !== true) return null;
    const zeit = weg.zeitpunkt ? " vom " + weg.zeitpunkt.slice(0, 10) : "";
    const kopf = WEG_NAME[weg.art] + zeit + " - Original gesperrt (" + weg.sperre + ")" + (weg.art === "commoncrawl" ? "; Stand kann veraltet sein" : "") +
      "\nQuelle: " + anzeigenUrl(weg.quelle) + "\n" + (WEG_WARNUNG[weg.art] ? WEG_WARNUNG[weg.art] + "\n" : "");
    k.details.weg = { art: weg.art, quelle: anzeigenUrl(weg.quelle), sperre: weg.sperre, ...(weg.zeitpunkt ? { zeitpunkt: weg.zeitpunkt } : {}), ...(WEG_WARNUNG[weg.art] ? { warnung: true } : {}) };
    k.details.durchkommen = weg.art;
    if (Array.isArray(k.content) && k.content[0] && k.content[0].type === "text") {
      k.content[0] = { ...k.content[0], text: kopf + k.content[0].text };
      k.details.tokens = zaehleSicher(k.content[0].text);
    }
    return k;
  }
  const wegOpts = (params) => mitSparen({ ...uaOpts, art: "text" }, params);
  /**
   * Seitenweg (21.12.2026, Teil von offeneWege): feste offene Seite mit demselben Gegenstand (seitenwegKandidaten in
   * wege.js: Etsy-Themenseite, dieselbe Suche bei immowelt, AutoScout24-Liste). Normal gelesen wie jede Adresse (eigene
   * Treppe aus, damit kein zweiter Ausweg startet), nur ein Ergebnis ohne Sperre, Paywall, Archiv oder llms.txt-Rettung
   * zaehlt. Kein Suchmaschinen-Aufruf, die Suchmaschine sieht nichts.
   */
  async function seitenwegKarte(url, params, sperre, bis = Infinity) {
    const { aktionen, sitzung, screenshot, ...ohneBrowser } = params; // Browser-Schritte gehoerten zur gesperrten Seite
    for (const c of seitenwegKandidaten(url).slice(0, 2)) {
      // Review W1: Treppenfrist vor jedem Kandidaten; eine Kandidatenrunde braucht realistisch hoechstens 60 s
      if (Date.now() + 60000 > bis) break;
      if (!pruefeUrl(c.url).ok) continue;
      let neu;
      // Review W1/K1: keine llms.txt-Rettung und keine Wayback-Abfrage fuer den Kandidaten (beides wuerde verworfen)
      try { neu = await ausfuehrenRohKern({ ...ohneBrowser, url: c.url, [ERSATZ]: true, [AUSWEG]: true, [SUCHE_FRAGE]: true, [OHNE_ARCHIV]: true }); } catch { continue; }
      if (!neu || !neu.details || neu.details.ok !== true || neu.details.rettung === true || neu.details.paywall || neu.details.archiv) continue;
      const kopf = "Seitenweg: " + anzeigenUrl(c.url) + " (die angefragte Seite " + anzeigenUrl(url) + " ist gesperrt: " + sperre
        + "; Zugangsschutz wird nicht umgangen - " + c.text + ", Inhalt kann abweichen)\n";
      if (Array.isArray(neu.content) && neu.content[0] && neu.content[0].type === "text") neu.content[0] = { ...neu.content[0], text: kopf + neu.content[0].text };
      neu.details.weg = { art: "seite", ziel: c.art, quelle: anzeigenUrl(c.url), sperre, original: anzeigenUrl(url) };
      neu.details.durchkommen = "seite";
      neu.details.tokens = zaehleSicher((neu.content || []).map((x) => x.text || "").join("\n"));
      return neu;
    }
    return null;
  }
  async function holeOffenText(url, params) {
    try {
      const g = await fetchHtml(url, wegOpts(params));
      if (!g || g.ok === false || typeof g.html !== "string" || (Number.isFinite(Number(g.status)) && Number(g.status) >= 400)) return null;
      return g;
    } catch { return null; }
  }
  async function feedKarte(url, params, sperre) {
    const origin = new URL(url).origin;
    for (const pfad of FEED_PFADE.slice(0, 4)) {
      const g = await holeOffenText(origin + pfad, params);
      if (!g) continue;
      const e = feedEintrag(g.html, url);
      if (e) return wegKarte(url, params, eintragAlsSeite(e), { art: "feed", quelle: origin + pfad, sperre, zeitpunkt: (() => { const t = Date.parse(e.datum); return Number.isFinite(t) ? new Date(t).toISOString() : ""; })() });
      if (/<(rss|feed)[\s>]/i.test(g.html.slice(0, 4000))) return null; // Feed gefunden, Seite nicht darin: weitere Pfade sinnlos
    }
    return null;
  }
  async function wpKarte(url, params, sperre) {
    const slug = wpSlug(url);
    if (!slug) return null;
    const origin = new URL(url).origin;
    for (const typ of ["posts", "pages"]) {
      const q = origin + "/wp-json/wp/v2/" + typ + "?slug=" + encodeURIComponent(slug) + "&_fields=link,title,content,date_gmt";
      const g = await holeOffenText(q, params);
      if (!g) return null; // keine offene Schnittstelle
      const e = wpEintrag(g.html, url);
      if (e) return wegKarte(url, params, eintragAlsSeite(e), { art: "wordpress", quelle: q, sperre, zeitpunkt: e.datum });
    }
    return null;
  }
  /** tokenartige Pfad- oder Query-Teile (lange Hex-/Base64-Folgen, lange Ziffernfolgen, Signaturen). */
  function tokenartig(url) {
    try {
      const v = new URL(url);
      if (v.username || v.password) return true;
      const teile = [...v.pathname.split("/"), ...[...v.searchParams].flat()];
      return teile.some((t) => /\d{11,}/.test(t) || /^[0-9a-f]{16,}$/i.test(t) || (/^[A-Za-z0-9_\-+/=]{20,}$/.test(t) && /\d/.test(t) && /[A-Za-z]/.test(t) && !/-[a-z]/.test(t)))
        || [...v.searchParams.keys()].some((k) => /sig|token|expires|^auth|session|^sid$|api_?key|^key$|credential/i.test(k));
    } catch { return true; }
  }
  let ccIndexListe = null; // je Prozess einmal (collinfo.json), Frist 24 h
  async function ccKarte(url, params, sperre) {
    // Review W6: keine Adresse mit Geheimnis-Parametern oder tokenartigen Teilen an den Index
    if (maskiereUrl(url) !== url || tokenartig(url)) return null;
    const jetzt = typeof deps.now === "function" ? deps.now() : Date.now();
    if (!ccIndexListe || jetzt - ccIndexListe.zeit > 24 * 3600 * 1000) {
      const g = await holeOffenText(CC_INDEX + "/collinfo.json", params);
      const ids = g ? ccIndizes(g.html, 2) : [];
      if (!ids.length) return null;
      ccIndexListe = { zeit: jetzt, ids };
    }
    for (const id of ccIndexListe.ids) {
      const g = await holeOffenText(CC_INDEX + "/" + id + "-index?output=json&limit=5&filter=status:200&url=" + encodeURIComponent(url), params);
      const e = g ? ccEintrag(g.html) : null;
      if (!e) continue;
      const datei = CC_DATEN + "/" + e.filename;
      let b;
      try { b = await fetchBytes(datei, { ...uaOpts, maxBytes: e.length + 1024, extraHeaders: { range: "bytes=" + e.offset + "-" + (e.offset + e.length - 1) }, extraHeadersOrigin: CC_DATEN }); } catch { return null; }
      if (!b || b.ok === false || !b.bytes) return null;
      const w = warcHtml(b.bytes);
      if (!w || w.status !== 200) return null;
      return wegKarte(url, params, w.html, { art: "commoncrawl", quelle: datei, sperre, zeitpunkt: ccZeit(e.timestamp) });
    }
    return null;
  }
  let redlibListe = null;
  const REDLIB_PRUEFUNG = /Dein Browser wird gepr|Checking (?:you are not a bot|your browser)|Making sure you(?:'|&#39;)re not a bot|anubis_challenge|<title>\s*Gandalf/i;
  async function redlibKarte(url, params, sperre) {
    let instanzen = Array.isArray(kfg.redlibInstanzen) && kfg.redlibInstanzen.length ? kfg.redlibInstanzen.slice(0, 3) : null;
    if (!instanzen) {
      const jetzt = Date.now();
      if (!redlibListe || (!redlibListe.liste.length && jetzt - redlibListe.zeit > 600000) || jetzt - redlibListe.zeit > 24 * 3600 * 1000) {
        const g = await holeOffenText(REDLIB_LISTE, params);
        redlibListe = { zeit: jetzt, liste: g ? redlibInstanzen(g.html, 3) : [] }; // Review K3: leere Liste nur 10 min
      }
      instanzen = redlibListe.liste;
    }
    for (const i of instanzen) {
      const ziel = redlibUrl(url, i);
      if (!ziel || !pruefeUrl(ziel).ok) continue;
      let g;
      try { g = await fetchHtml(ziel, mitSparen({ ...uaOpts }, params)); } catch { g = null; }
      let html = g && g.ok !== false && typeof g.html === "string" && Number(g.status) < 400 ? g.html : null;
      // Gemessen 21.12.: die oeffentlichen Instanzen stehen hinter einer JavaScript-Pruefung (Anubis, Rechenaufgabe ohne
      // Eingabe) - kein CAPTCHA; ein Browser besteht sie selbst. Dann einmal im Browser lesen.
      if ((!html || REDLIB_PRUEFUNG.test(html.slice(0, 20000))) && render && params.render !== "nie") {
        const zu = new URL(ziel);
        const { aktionen: _a, screenshot: _s, sitzung: _z, ...ohne } = params; // fremde Instanz: nur lesen (Review K4)
        const r = await rendere(ziel, ohne, { host: zu.host, origin: zu.origin, zugangHeaders: {}, o: uaOpts }, { warteFreigabeMs: kfg.warteFreigabeMs }).catch(() => null);
        html = renderFrei(r) ? r.html : null;
      }
      if (!html || REDLIB_PRUEFUNG.test(html.slice(0, 20000))) continue;
      const k = await wegKarte(url, params, html, { art: "redlib", quelle: ziel, sperre });
      if (k) return k;
    }
    return null;
  }


  /**
   * Gesperrte Seiten (Schalter sperrAusweg): scheitert eine Einzelseite am Zugangsschutz (Captcha, Bot-Sperre, HTTP
   * 401/403/429, auch wenn danach nur die allgemeine llms.txt der Website kam), wird der Schutz NICHT umgangen. weblese
   * sucht stattdessen die Adresse (Host und Pfad, ohne Query) in der Suchmaschine und liest die erste passende
   * oeffentliche Seite, die nicht gesperrt ist (andere Sprachfassung, Herstellerseite, Bericht zum selben Thema), deutlich
   * gekennzeichnet. Kommt keine durch, bekommt die Fehlerkarte den Suchausschnitt der gesperrten Seite.
   */
  const AUSWEG_SPERRE = /^(?:captcha|bot-sperre|HTTP-Status (?:401|403|429)\b|rate-limit\b)/;
  const AUSWEG_STOPP = new Set(["html", "htm", "php", "aspx", "asp", "www", "com", "net", "org", "products", "product", "produkt", "produkte", "threads", "thread", "listing", "item", "items", "artikel", "index", "the", "and", "for", "und", "fuer", "der", "die", "das", "mit", "von", "den", "dem", "des", "ein", "eine", "shop", "detail", "details", "page", "seite", "search", "suche", "results", "result", "ergebnisse", "sch", "lst"]);
  // Suchseiten: die Bedeutung steht in der Query (Suchbegriffe), nicht im Pfad
  const AUSWEG_SUCHFELDER = ["q", "query", "fs", "search", "search_query", "searchterm", "_nkw", "find_desc", "find_loc", "keywords", "term"];
  // Spiegel, Proxys und Archivdienste sind nie ein Ausweg (das waere Umgehung); Wayback laeuft getrennt (archivKopien)
  const AUSWEG_NIE = /(^|\.)(?:archive\.(?:ph|is|today|md|li|vn|org)|translate\.goog|12ft\.io|removepaywall\.com|webcache\.googleusercontent\.com|r\.jina\.ai|proxysite\.com|croxyproxy\.com|ghostarchive\.org)$/i;
  function auswegWoerter(text) {
    return [...new Set(String(text || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !AUSWEG_STOPP.has(w)))];
  }
  async function auswegVersuch(tc, erg) {
    const p = tc && typeof tc === "object" ? tc : {};
    if (kfg.sperrAusweg !== true || p[ERSATZ] === true || p[AUSWEG] === true || typeof p.url !== "string" || !p.url.trim()) return erg;
    if (["search", "crawl", "map", "pdf", "delete"].some((f) => typeof p[f] === "string" && p[f].trim())) return erg;
    if (p.mode === "pull") return erg;
    const d = erg && erg.details;
    if (!d || d.paywall || d.archiv || d.ersatz) return erg; // Paywall nie umgehen; Archiv/Ersatz hat schon geliefert
    const grund = String(d.ok === false ? d.grund || "" : d.rettung === true ? d.grundUrsprung || "" : "");
    if (!AUSWEG_SPERRE.test(grund)) return erg;
    let u;
    try { u = new URL(p.url.trim()); } catch { return erg; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return erg;
    // Datenschutz: nur Host und Pfad in die Suchanfrage, keine Query/Fragment, keine tokenartigen Segmente.
    const segmente = u.pathname.split("/").filter(Boolean);
    // Review: auch Sitzungs-/Parameterteile (;=@), lange Zahlen (Telefon, Kundennummer) und Hex-Tokens ab 16 Zeichen
    if (segmente.some((s) => s.length > 60 || /[;=@]/.test(s) || /\d{11,}/.test(s) || /^[0-9a-f]{16,}$/i.test(s) || (/^[A-Za-z0-9_-]{16,}$/.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s) && !/-/.test(s)))) return erg;
    let pfadText = u.pathname;
    try { pfadText = decodeURIComponent(pfadText); } catch { /* roher Pfad */ }
    const pfadKenn = auswegWoerter(pfadText);
    // Suchbegriffe einer Suchseite (nur Woerter, nie tokenartige Werte); sie muessen alle im Treffer stehen
    const begriffe = [];
    for (const [k, v] of u.searchParams) {
      if (!AUSWEG_SUCHFELDER.includes(k.toLowerCase())) continue;
      for (const w of auswegWoerter(v)) if (w.length <= 24 && !(/\d/.test(w) && /\p{L}/u.test(w) && w.length > 6) && !/^\d{7,}$/.test(w) && !begriffe.includes(w)) begriffe.push(w);
    }
    begriffe.splice(6);
    const kenn = [...new Set([...pfadKenn, ...begriffe])];
    if (!kenn.length) return erg;
    const kern = u.hostname.replace(/^www\./, "").split(".").slice(-2, -1)[0] || u.hostname;
    const anfrage = begriffe.length ? begriffe.join(" ") + " " + kern : u.hostname + u.pathname.replace(/\/+$/, "");
    const normU = (x) => { try { const v = new URL(x); return v.hostname.toLowerCase().replace(/^www\./, "") + v.pathname.replace(/\/+$/, "").toLowerCase(); } catch { return String(x); } };
    const normQ = (x) => { try { return normU(x) + new URL(x).search; } catch { return String(x); } };
    const kernVon = (h) => String(h || "").toLowerCase().replace(/^www\./, "").split(".").slice(-2).join(".");
    const eigeneSite = kernVon(u.hostname);
    const ratenGrenze = /^(?:rate-limit\b|HTTP-Status 429\b)/.test(grund); // Retry-After achten: nicht dieselbe Site
    const liste = await ausfuehrenRohKern({ search: anfrage, [ERSATZ]: true, [ERSATZ_LISTE]: true, [AUSWEG]: true, k: 8 });
    const treffer = liste && liste.details && liste.details.such && Array.isArray(liste.details.such.treffer) ? liste.details.such.treffer : [];
    const selbst = treffer.find((t) => normQ(t.url) === normQ(u.href));
    const noetig = begriffe.length ? begriffe.length : Math.min(2, kenn.length);
    // Review: mit nur einem Pfad-Kennwort zaehlt nur ein Treffer derselben Site (sonst ersetzt firma-b/pricing firma-a/pricing)
    const nurEigene = !begriffe.length && pfadKenn.length < 2;
    const kandidaten = treffer
      .map((t, rang) => { let w = []; try { w = auswegWoerter(String(t.titel || "") + " " + decodeURIComponent(new URL(t.url).pathname)); } catch { return null; } return { t, rang, gemein: (begriffe.length ? begriffe : kenn).filter((k) => w.includes(k)).length }; })
      .filter((x) => {
        if (!x || x.gemein < noetig || normU(x.t.url) === normU(u.href)) return false;
        const v = new URL(x.t.url);
        if (!/^https?:$/.test(v.protocol) || AUSWEG_NIE.test(v.hostname)) return false;
        const gleich = kernVon(v.hostname) === eigeneSite;
        return !(nurEigene && !gleich) && !(ratenGrenze && gleich);
      })
      .sort((a, b) => b.gemein - a.gemein || a.rang - b.rang)
      .slice(0, 2);
    const ausschnitt = selbst && (selbst.titel || selbst.snippet) ? { titel: String(selbst.titel || ""), text: String(selbst.snippet || "") } : null;
    const ausschnittZeile = ausschnitt ? "Suchausschnitt der gesperrten Seite: " + ausschnitt.titel + (ausschnitt.text ? " – " + ausschnitt.text : "") + "\n" : "";
    const { aktionen, sitzung, screenshot, ...ohneBrowser } = p; // Browser-Schritte gehoerten zur gesperrten Seite
    for (const { t } of kandidaten) {
      let neu;
      try { neu = await ausfuehrenRohKern({ ...ohneBrowser, url: t.url, [ERSATZ]: true, [AUSWEG]: true }); } catch { continue; }
      if (!neu || !neu.details || neu.details.ok === false || neu.details.rettung === true || neu.details.paywall || neu.details.archiv) continue;
      const kopf = "Ausweg: " + anzeigenUrl(t.url) + " (die angefragte Seite " + anzeigenUrl(u.href) + " ist gesperrt: " + grund
        + "; Zugangsschutz wird nicht umgangen - gleichwertige oeffentliche Seite per Suche gefunden, Inhalt kann abweichen)\n" + ausschnittZeile;
      if (Array.isArray(neu.content) && neu.content[0] && neu.content[0].type === "text") neu.content[0] = { ...neu.content[0], text: kopf + neu.content[0].text };
      neu.details.ausweg = { quelle: "suche", original: anzeigenUrl(u.href), grund, url: anzeigenUrl(t.url), ...(ausschnitt ? { ausschnitt } : {}) };
      neu.details.tokens = zaehleSicher((neu.content || []).map((c) => c.text || "").join("\n"));
      return neu;
    }
    if (!ausschnitt) return erg;
    if (Array.isArray(erg.content) && erg.content[0] && erg.content[0].type === "text") {
      const zeilen = erg.content[0].text.split("\n");
      const i = zeilen.findIndex((z) => z.startsWith("Grund: "));
      zeilen.splice(i >= 0 ? i + 1 : 1, 0, ausschnittZeile.trimEnd());
      erg.content[0] = { ...erg.content[0], text: zeilen.join("\n") };
    }
    d.ausschnitt = { quelle: "suche", ...ausschnitt };
    d.tokens = zaehleSicher((erg.content || []).map((c) => c.text || "").join("\n"));
    return erg;
  }


  /**
   * Tote Adressen (Schalter totAusweg, ersetzt dann ersatzSuche): liefert eine Einzelseite 404/410, ist die Domain weg
   * (DNS, Verbindung) oder ist die Seite eine weiche 404 (Status 200, Titel "nicht gefunden"), sucht weblese den
   * gesuchten Inhalt in dieser Reihenfolge und liefert ihn deutlich gekennzeichnet:
   *   1. Pfadvarianten derselben Adresse (https, Schraegstrich, Endung, Kleinschreibung, www),
   *   2. Archivkopie (Wayback, nur lesen): deren Titel wird gesucht - auf der Website, dann im Netz -, und nur ein
   *      Treffer, dessen Titel passt und dessen Text mit der Kopie uebereinstimmt, gilt als umgezogene Seite,
   *   3. sonst die Archivkopie selbst,
   *   4. ohne Kopie: Sitemap der Website (gleicher Slug), dann Suche mit den Pfadwoertern (Titel/Pfad muessen passen).
   * Lieber kein Ersatz als ein falscher: jeder Kandidat wird gegen Titel, Text oder Pfadwoerter geprueft.
   */
  const TOT_FRIST_MS = 45000;
  const TOT_NIE = /(^|\.)(?:archive\.(?:ph|is|today|md|li|vn|org)|translate\.goog|12ft\.io|webcache\.googleusercontent\.com|r\.jina\.ai|wikipedia\.org|wikiwand\.com|duckduckgo\.com|bing\.com)$/i;
  function kartenTitel(erg) {
    const t = erg && Array.isArray(erg.content) && erg.content[0] && typeof erg.content[0].text === "string" ? erg.content[0].text : "";
    const m = /^Titel: (.*)$/m.exec(t.slice(0, 2000));
    return m && m[1] !== "unverfuegbar" && m[1] !== "unverfügbar" ? m[1].trim() : "";
  }
  function titelKern(t, host) {
    // "Artikel - Rubrik | Website": ab dem ersten Teil mit dem Namen der Website abschneiden, dann der erste Teil
    // (mit dem zweiten, wenn er allein weniger als drei Kennwoerter hat)
    const teile = String(t || "").split(/\s+[|\u2013\u2014\u00b7]\s+|\s+-\s+/).map((x) => x.trim()).filter(Boolean);
    const marke = String(host || "").toLowerCase().replace(/^www\./, "").split(".").slice(0, -1).join("").replace(/[^a-z0-9]/g, "");
    const istMarke = (x) => { const k = x.toLowerCase().replace(/[^a-z0-9]/g, ""); return marke.length >= 4 && k.length >= 4 && (marke.includes(k) || k.includes(marke)); };
    const i = teile.findIndex(istMarke);
    const inhalt = i > 0 ? teile.slice(0, i) : i === 0 && teile.length > 1 ? teile.slice(1) : teile;
    if (!inhalt.length) return "";
    return kennwoerter(inhalt[0]).length >= 3 || inhalt.length === 1 ? inhalt[0] : inhalt[0] + " " + inhalt[1];
  }
/** Tiefe Adresse (Pfad oder Query), die nach Weiterleitungen auf der Startseite derselben Website landet. */
  const START_PFAD = /^\/*(?:(?:index|home|start)(?:\.\w+)?|[a-z]{2}(?:[-_][a-z]{2})?)?\/*$/i;
  const NEBEN_PARAM = /^(?:utm_\w+|fbclid|gclid|mc_\w+|ref|lang|hl|locale|sprache|lng|src|source)$/i;
  function aufStartseite(von, nach) {
    try {
      const a = new URL(String(von).trim()); const b = new URL(String(nach));
      // Review B3: eine Startseite (auch /de, /index.html) ist nie "tief"; Tracking- und Sprachparameter zaehlen nicht
      const echteQuery = [...a.searchParams.keys()].some((k) => !NEBEN_PARAM.test(k));
      const tief = !START_PFAD.test(a.pathname) || echteQuery;
      return tief && START_PFAD.test(b.pathname) && !b.search && siteKern(b.hostname) === siteKern(a.hostname);
    } catch { return false; }
  }
  /** Website einer Adresse: die letzten zwei Labels, bei zweistufiger Endung (co.uk, github.io ...) drei (Review B4). */
  const ZWEI_ENDUNG = /^(?:(?:co|com|org|net|ac|gov|edu|ne|or|go)\.[a-z]{2}|github\.io|blogspot\.com|herokuapp\.com|netlify\.app|vercel\.app|pages\.dev|wordpress\.com|tumblr\.com)$/i;
  function siteKern(h) {
    const l = String(h || "").toLowerCase().replace(/^www\./, "").split(".");
    return l.slice(ZWEI_ENDUNG.test(l.slice(-2).join(".")) ? -3 : -2).join(".");
  }
  async function totVersuch(tc, erg) {
    const p = tc && typeof tc === "object" ? tc : {};
    if (kfg.totAusweg !== true || p[ERSATZ] === true || p[AUSWEG] === true || typeof p.url !== "string" || !p.url.trim()) return erg;
    if (["search", "crawl", "map", "pdf", "delete"].some((f) => typeof p[f] === "string" && p[f].trim())) return erg;
    if (p.mode === "pull") return erg;
    const d = erg && erg.details;
    if (!d || d.paywall || d.archiv || d.ersatz || d.ausweg) return erg;
    let u;
    try { u = new URL(p.url.trim()); } catch { return erg; }
    if (u.protocol !== "https:" && u.protocol !== "http:" || AUSWEG_NIE.test(u.hostname)) return erg; // Review W10: Archiv-/Spiegeladressen nie (Wikipedia schon)
    u.hash = ""; // Review K3: Fragment (oft Tokens) nie weitergeben
    const sw = slugWoerter(u.href); // Seitenname: Rubriken wechseln beim Umzug, er bleibt
    const titelDeckt = (titel) => abdeckung(sw.map(stamm), kennwoerter(titel).map(stamm));
    // Review B2: "404" im Titel allein reicht nicht (Artikel ueber HTTP 404) - der Titel darf den Seitennamen kaum nennen
    const weich = (titel) => istWeich404(titel) && (sw.length < 2 || titelDeckt(titel) < 0.5);
    let grund = String(d.ok === false ? d.grund || "" : d.rettung === true ? d.grundUrsprung || "" : "");
    const titelErg = d[KARTEN_TITEL] || kartenTitel(erg);
    if (!TOT_GRUND.test(grund)) {
      if (d.ok === false) return erg;
      if (weich(titelErg)) grund = "weiche 404 (Seite meldet: " + titelErg.slice(0, 80) + ")";
      else if (aufStartseite(u.href, d[END_URL])) grund = "Weiterleitung auf die Startseite (" + anzeigenUrl(d[END_URL]) + ")";
      else return erg;
    }
    grund = grund.replace(/ \(Dokument unter dieser Adresse.*$/, "");
    const domainTot = /^fetch: dns\b/i.test(grund); // Review W7: Zeitlimit/TLS ("netz") heisst nicht, dass die Domain weg ist
    const ende = Date.now() + TOT_FRIST_MS;
    const zeit = () => Date.now() < ende;
    const { aktionen, sitzung, screenshot, ...ohneBrowser } = p; // Browser-Schritte gehoerten zur toten Seite
    const mitFrage = ["frage", "ueberblick", "query", "schema"].some((k) => p[k] !== undefined && p[k] !== null && p[k] !== false && p[k] !== "");
    const normU = (x) => { try { const v = new URL(x); return v.hostname.toLowerCase().replace(/^www\./, "") + v.pathname.replace(/\/+$/, "") + v.search; } catch { return String(x); } };
    const eigen = siteKern(u.hostname);
    const gesehen = new Set([normU(u.href)]);
    let letzterGrund = "";
    // Probe: immer als Karte ohne Frage und ohne llms.txt-Rettung lesen (Titel und Endadresse sind die Pruefsteine,
    // Review W3); Archivkopien nie im Browser (Review W2: keine Ressourcen der toten Domain, kein fremdes JavaScript).
    const lies = async (url, archiv = false) => {
      gesehen.add(normU(url));
      try {
        if (/\/save\//i.test(new URL(url).pathname) && /archive\.org$/i.test(new URL(url).hostname)) return null;
        const n = await ausfuehrenRohKern({ url, mode: "karte", [SUCHE_FRAGE]: true, [ERSATZ]: true, [AUSWEG]: true, ...(archiv ? { render: "nie" } : {}) });
        letzterGrund = String((n && n.details && n.details.grund) || "");
        if (!n || !n.details || n.details.ok === false || n.details.rettung === true) return null; // ok-Karte mit Paywall-Marken: Inhalt war frei
        const t = kartenTitel(n);
        if (weich(t) || /^(?:Bevor Sie zu .* weitergehen|Before you continue|Consent|Cookie)/i.test(t)) return null;
        if (!archiv && n.details[END_URL] && aufStartseite(url, n.details[END_URL])) return null; // Review B1: nie die Startseite
        return n;
      } catch { return null; }
    };
    const suche = async (q) => {
      try {
        const l = await ausfuehrenRohKern({ search: q, [ERSATZ]: true, [ERSATZ_LISTE]: true, [AUSWEG]: true, k: 8 });
        const t = l && l.details && l.details.such && Array.isArray(l.details.such.treffer) ? l.details.such.treffer : [];
        return t.filter((x) => { try { const v = new URL(x.url); return /^https?:$/.test(v.protocol) && (siteKern(v.hostname) === eigen || !TOT_NIE.test(v.hostname)) && !gesehen.has(normU(x.url)); } catch { return false; } });
      } catch { return []; }
    };
    // Die Antwort: mit Frage/Ueberblick die gewaehlte Seite noch einmal im angefragten Modus lesen, sonst die Probe-Karte
    const liefere = async (probe, url, weg, zusatz, extra, archiv = false) => {
      let neu = probe;
      if (mitFrage) {
        try {
          const n = await ausfuehrenRohKern({ ...ohneBrowser, url, [ERSATZ]: true, [AUSWEG]: true, ...(archiv ? { render: "nie" } : {}) });
          if (n && n.details && n.details.ok !== false) neu = n;
        } catch { /* Probe-Karte bleibt */ }
      }
      const kopf = "Ersatz für tote Adresse: " + anzeigenUrl(url) + " (die angefragte Adresse " + anzeigenUrl(u.href) + " lieferte " + grund + "; " + zusatz + ")\n";
      if (Array.isArray(neu.content) && neu.content[0] && neu.content[0].type === "text") neu.content[0] = { ...neu.content[0], text: kopf + neu.content[0].text };
      neu.details.tot = { original: anzeigenUrl(u.href), grund, weg, url: anzeigenUrl(url), ...(extra || {}) };
      neu.details.tokens = zaehleSicher((neu.content || []).map((c) => c.text || "").join("\n"));
      return neu;
    };
    // 1. Pfadvarianten (nur wenn die Domain lebt)
    if (!domainTot) {
      for (const v of pfadVarianten(u, 4)) {
        if (!zeit()) break;
        const n = await lies(v);
        if (!n) continue;
        // Probe: mit Seitenname muss der Titel ihn wenigstens zur Haelfte nennen; ohne Seitenname darf keine Weiterleitung
        // woandershin gefuehrt haben (Review B1)
        const end = n.details[END_URL];
        const ok = sw.length >= 2 ? titelDeckt(kartenTitel(n)) >= 0.5 : !end || normU(end) === normU(v);
        if (ok) return await liefere(n, v, "variante", "dieselbe Seite unter leicht anderer Adresse");
      }
    }
    // 2./3. Archivkopie (archive.org drosselt): ihr Titel und Text sind der Pruefstein fuer eine umgezogene Seite;
    // findet sich keine, ist die Kopie selbst die Antwort - aber nur, wenn ihr Titel zum Seitennamen passt.
    let snap = null, snapUrl = null, archivN = null;
    if (zeit()) {
      const info = {};
      snap = await archivSchnappschuss(u.href, archivOpts(p), false, info);
      if (!snap && info.fehler && zeit()) { await sleep(2500); snap = await archivSchnappschuss(u.href, archivOpts(p)); } // archive.org oft kurz gestoert
      snapUrl = snap ? archivAdresse(snap, u.href) : null;
      if (snapUrl) archivN = await lies(snapUrl, true);
      if (snapUrl && !archivN && /^(?:rate-limit|HTTP-Status (?:429|5\d\d)|fetch: )/.test(letzterGrund) && zeit()) { await sleep(2500); archivN = await lies(snapUrl, true); }
      // Juengste Kopie unbrauchbar oder ohne Seitennamen im Titel (oft schon eine Umleitung): die aelteste Kopie versuchen
      if (snap && (!archivN || (sw.length >= 2 && titelDeckt(kartenTitel(archivN)) < 0.34)) && zeit()) {
        const alt = await archivSchnappschuss(u.href, archivOpts(p), true);
        const altUrl = alt && alt !== snap && zeit() ? archivAdresse(alt, u.href) : null;
        const altN = altUrl ? await lies(altUrl, true) : null;
        if (altN && (!archivN || titelDeckt(kartenTitel(altN)) > titelDeckt(kartenTitel(archivN)))) { archivN = altN; snap = alt; snapUrl = altUrl; }
      }
      // Review B5: passt auch dann der Titel nicht, ist es die Kopie einer Umleitung - keine Antwort daraus
      if (archivN && sw.length >= 2 && titelDeckt(kartenTitel(archivN)) < 0.34) archivN = null;
    }
    const ohneKopf = (n) => (n.content || []).map((c) => c.text || "").join("\n").split("\n").filter((z) => !/^(?:Weblese-|URL: |Titel: |Datum: |Quelle: |Zitate)/.test(z)).join("\n");
    const altTitel = archivN ? kartenTitel(archivN) : "";
    const altText = archivN ? ohneKopf(archivN) : "";
    const kern = titelKern(altTitel, u.hostname);
    const kernW = kennwoerter(kern);
    if (archivN && kernW.length >= 2) {
      const anfragen = domainTot ? [kern] : ["site:" + u.hostname.replace(/^www\./, "") + " " + kern, kern];
      for (const q of anfragen) {
        if (!zeit()) break;
        const kand = (await suche(q)).filter((t) => passt(kernW, String(t.titel || ""))).slice(0, 2);
        for (const t of kand) {
          if (!zeit()) break;
          const n = await lies(t.url);
          if (!n) continue;
          const gleich = Math.max(textGleich(ohneKopf(n), altText), textGleich(altText, ohneKopf(n)));
          if (gleich >= 0.25) {
            return await liefere(n, t.url, "umgezogen", "Titel und Text stimmen mit der Archivkopie vom " + snap.slice(0, 4) + "-" + snap.slice(4, 6) + "-" + snap.slice(6, 8) + " überein (Übereinstimmung " + Math.round(gleich * 100) + " %)", { archivTitel: altTitel.slice(0, 200), gleich: Math.round(gleich * 100) / 100 });
          }
        }
      }
    }
    if (archivN) {
      const zp = snap.slice(0, 4) + "-" + snap.slice(4, 6) + "-" + snap.slice(6, 8);
      return await liefere(archivN, snapUrl, "archiv", "Archivkopie der Wayback Machine (archive.org) vom " + zp + ", Stand kann veraltet sein; eine umgezogene Fassung war nicht auffindbar", { archivTitel: altTitel.slice(0, 200), zeitpunkt: zp }, true);
    }
    // 4. ohne Kopie: Sitemap der Website (gleicher Seitenname; robots.txt liest eine Einzelseite nie), dann gepruefte Suche
    if (!domainTot && zeit()) {
      const ao = { ...abrufOpts(u.origin + "/sitemap.xml", p), art: "text" };
      try {
        const karten = [u.origin + "/sitemap.xml"];
        const locs = [];
        const eigene = (y) => { try { const v = new URL(y); return /^https?:$/.test(v.protocol) && siteKern(v.hostname) === eigen; } catch { return false; } };
        for (let i = 0; i < karten.length && i < 5 && zeit(); i++) {
          const x = await fetchHtml(karten[i], ao);
          const xml = x && x.ok !== false && !(Number(x.status) >= 400) ? String(x.html || x.body || "") : "";
          const l = sitemapLocs(xml, 50000).filter(eigene); // Review W6: auch Index-Eintraege nur der eigenen Website
          if (/<sitemapindex\b/i.test(xml)) karten.push(...l.filter((y) => !karten.includes(y)).slice(0, 4));
          else for (const x of l) locs.push(x);
        }
        const best = besterSlug(u.href, locs.filter((y) => !gesehen.has(normU(y)))); // Review B1: nie die tote Adresse selbst
        if (best && zeit()) {
          const n = await lies(best.url);
          if (n) return await liefere(n, best.url, "sitemap", "gleicher Seitenname in der Sitemap der Website, vermutlich umgezogen", { aehnlich: Math.round(best.j * 100) / 100 });
        }
      } catch { /* keine Sitemap */ }
    }
    const pw = pfadWoerter(u);
    const letztes = u.pathname.split("/").filter(Boolean).pop() || "";
    const jahrImNamen = pw.length ? (letztes.match(/(?:^|[^\d])((?:19|20)\d\d)(?!\d)/g) || []).map((x) => x.replace(/^\D/, "")) : [];
    if ((sw.length >= 2 || pw.length >= 3) && zeit()) { // zwei allgemeine Rubrikwoerter (lokalt, kristiansand) tragen keine Suche
      const anfragen = domainTot ? [pw.slice(0, 8).join(" ")] : ["site:" + u.hostname.replace(/^www\./, "") + " " + pw.slice(0, 8).join(" "), pw.slice(0, 8).join(" ")];
      for (const q of anfragen) {
        if (!zeit()) break;
        const kand = (await suche(q)).filter((t) => {
          let pf = ""; try { pf = decodeURIComponent(new URL(t.url).pathname); } catch { return false; }
          if (START_PFAD.test(pf) || /\/(?:tags?|category|categories|kategorie|schlagwort|search|suche|archiv(?:e)?)(?:\/|$)/i.test(pf)) return false; // Review W8
          const fremd = siteKern(new URL(t.url).hostname) !== eigen;
          // Fremde Website nur, wenn die Adresse nie archiviert wurde (vermutlich geraten, dann zaehlt das Thema) und mit
          // mindestens vier Woertern; hat es die Seite gegeben, waere ein fremder Artikel zum selben Thema ein falscher Ersatz.
          if (fremd && (snap || pw.length < 4)) return false;
          const ziel = sw.length >= 3 || pw.length < 3 && sw.length >= 2 ? sw : pw;
          return passtPfad(ziel, String(t.titel || "") + " " + pf, { quote: fremd ? 0.8 : 0.66, jahre: pw, pflicht: jahrImNamen });
        }).slice(0, 2);
        for (const t of kand) {
          if (!zeit()) break;
          const n = await lies(t.url);
          if (n) return await liefere(n, t.url, "suche", "gefunden per Suche nach den Wörtern der Adresse, nicht gegen das Original geprüft - Inhalt kann abweichen");
        }
      }
    }
    return erg;
  }

  async function ausfuehrenRohKern(tc) {
    let params = normalisiere(tc); // M27: mode/frage koennen unten abgeleitet werden
    // M5/F-7 (Nagel 1): {delete:"<url|sha16>"} OHNE url/mode - VOR jeder URL-/mode-Pruefung,
    // damit der Loeschbefehl nicht in die Fehlerkarte 'keine url uebergeben' laeuft.
    if (Object.prototype.hasOwnProperty.call(params, "delete") && params.delete !== undefined) {
      try {
        // M29: delete:'website:<url|host>' bzw. 'website:alle' gibt den Website-Index dieses Gespraechs frei.
        if (wIndex && typeof params.delete === "string" && /^website:/i.test(params.delete.trim())) return wiLoeschen(params.delete.trim(), wiSitzung(params));
        return await loesche(params.delete);
      } catch (e) {
        // Doppel-Sicherung: loesche faengt bereits alles selbst ab.
        return {
          content: [{ type: "text", text: "Weblese-Loeschung\nLoeschbefehl fehlgeschlagen\nGeloescht: 0 Dateien" }],
          details: { ok: false, mode: "delete", cached: false, geloescht: false, dateien: 0, grund: "interner Fehler: " + msg(e) },
        };
      }
    }
    if (Object.prototype.hasOwnProperty.call(params, "pdf") && params.pdf !== undefined && params.pdf !== null) {
      try {
        // 22.12.2026: Dokument per URL mit Frage (frage, oder wie M27 eine query aus 3+ Woertern) - die Antwort sind die
        // Fundstellen des Frage-Modus statt der Karte (vorher: Zitate vom Dokumentanfang). Nur mit frageBreit; scheitert
        // die Karte oder fehlt jeder Text, bleibt es die Karte.
        const angabeDok = typeof params.pdf === "string" ? params.pdf.trim() : "";
        const frageDok = !breit || params.mode === "pull" || !/^https?:\/\//i.test(angabeDok) ? null
          : typeof params.frage === "string" && params.frage.trim() ? params.frage.trim()
          : queryAlsFrage(params.query) ? params.query.trim() : null;
        if (frageDok) {
          rangVorwaermen(kfg);
          const karteDok = await dokumentAusfuehren({ ...params, [DOK_FRAGE]: true });
          if (karteDok.details && karteDok.details.ok === true) {
            // frisch extrahiert: Absatzzeilen des Dokuments; Cache-Treffer: die Absaetze im Store
            const frisch = frageVolltexte.has(angabeDok);
            if (frisch || leseRohText(angabeDok)) return await frageAntwort({ ...params, url: angabeDok, frage: frageDok, [DOK_FRAGE]: true }, karteDok, frisch);
          }
          return karteDok;
        }
        return await dokumentAusfuehren(params);
      } catch (e) {
        // Doppel-Sicherung: dokumentAusfuehren faengt bereits alles selbst ab.
        return karteFehler(String(params.pdf), "interner Fehler: " + msg(e), null, "karte");
      }
    }
    if (Object.prototype.hasOwnProperty.call(params, "search") && params.search !== undefined && params.search !== null) {
      try {
        return await suchAusfuehren(params);
      } catch (e) {
        // Doppel-Sicherung: suchAusfuehren faengt bereits alles selbst ab.
        return karteFehler(String(params.search), "interner Fehler: " + msg(e), null, "karte");
      }
    }
    if (Object.prototype.hasOwnProperty.call(params, "map") && params.map !== undefined && params.map !== null) {
      try {
        const f = m7Fehler(params);
        if (f) return karteFehler(String(params.map), f, null, "karte");
        return await mapAusfuehren(params);
      } catch (e) {
        return karteFehler(String(params.map), "interner Fehler: " + msg(e), null, "karte");
      }
    }
    if (Object.prototype.hasOwnProperty.call(params, "crawl") && params.crawl !== undefined && params.crawl !== null) {
      const f = m7Fehler(params);
      if (f) return karteFehler(String(params.crawl), f, null, "karte");
      try {
        return await crawlAusfuehren(params);
      } catch (e) {
        // Doppel-Sicherung: crawlAusfuehren faengt bereits alles selbst ab.
        return karteFehler(String(params.crawl), "interner Fehler: " + msg(e), null, "karte");
      }
    }
    // M29: website - Frage, Seitenliste oder Thema aus dem Website-Index, ohne Netz.
    if (wIndex && typeof params.website === "string" && params.website.trim()) {
      try {
        return await websiteAusfuehren(params);
      } catch (e) {
        return karteFehler(String(params.website), "interner Fehler: " + msg(e), null, "karte");
      }
    }
    const url = typeof params.url === "string" ? params.url.trim() : "";
    // M27: mit frageStichworte gilt ein fehlendes mode als karte, und eine query aus 3+ Woertern ohne frage als frage.
    if (kfg.frageStichworte === true && (params.mode === undefined || params.mode === null) && !(kfg.ueberblick === true && params.ueberblick === true)) params = { ...params, mode: "karte" };
    if (params.mode !== "pull" && !(kfg.ueberblick === true && params.ueberblick === true) && !(typeof params.frage === "string" && params.frage.trim()) && queryAlsFrage(params.query)) params = { ...params, frage: params.query, [AUS_QUERY]: true };
    const mode = params.mode;
    try {
      if (!url) return karteFehler("", "keine url uebergeben", null, "karte");
      let u;
      try { u = new URL(url); }
      catch { return karteFehler(url, "url ist keine gueltige Adresse", null, "karte"); }
      if (u.protocol !== "https:" && u.protocol !== "http:") {
        return karteFehler(url, "nur http/https erlaubt (SSRF-Guard M3)", null, "karte");
      }
      // M3: der SSRF-Guard gilt auf dem WEB-Pfad auch fuer den Werkzeug-Eingang
      // (loopback/privat/link-lokal/protokoll => Fehlerkarte mit grund-Stichwort).
      const pr = pruefeUrl(url);
      if (!pr.ok) return karteFehler(url, "SSRF-Guard (M3): " + pr.grund, null, "karte");
      const mitUeberblick = kfg.ueberblick === true && params.ueberblick === true && (mode === undefined || mode === null || mode === "karte"); // K9 // M25: ohne mode erlaubt
      if (!mitUeberblick && mode !== "karte" && mode !== "pull") {
        return karteFehler(url, 'mode muss "karte" oder "pull" sein', null, "karte");
      }
      const f = m7Fehler(params);
      if (f) return karteFehler(url, f, null, mode === "pull" ? "pull" : "karte");
      if (mitUeberblick && !(typeof params.frage === "string" && params.frage.trim())) return await ueberblickAusfuehren(url, params);
      if (mode !== "pull" && typeof params.frage === "string" && params.frage.trim()) {
        // x10 (M23-Versuch): Einzelseite mit Frage - die Karte fuellt den Store, die Antwort sind die Fundstellen.
        rangVorwaermen(kfg);
        // M19.3: scheiterte die Karte nur an zu duennem Hauptinhalt (Extraktor), antwortet der Frage-Modus aus dem
        // sichtbaren Volltext derselben Antwort; Folgefragen innerhalb maxAge ohne neuen Abruf.
        const alt = frageRettungen.get(url);
        const maxAgeMs = ungesetzt(params.maxAge) ? 0 : klemm(params.maxAge, 0, MAXAGE_MAX_SEK, 0) * 1000; // L6: Kappe wie maxAge
        if (alt && frageVolltexte.has(url) && maxAgeMs > 0 && now() - alt.zeit < maxAgeMs) return frageAntwort({ ...params, url }, alt.karte, true);
        const karte = await karteAusfuehren(url, { ...params, [FRAGE_EINZEL]: true, [FRAGE_AUFRUF]: (frageAufrufNr += 1) });
        if (karte.details && karte.details.ok === true) return frageAntwort({ ...params, url }, karte);
        if (frageRettbar(karte) && frageVolltexte.has(url)) {
          frageRettungen.set(url, { zeit: now(), karte });
          while (frageRettungen.size > 64) frageRettungen.delete(frageRettungen.keys().next().value);
          return frageAntwort({ ...params, url }, karte, true);
        }
        return karte;
      }
      return mode === "pull" ? await pullAusfuehren(url) : await karteAusfuehren(url, params);
    } catch (e) {
      return karteFehler(url, "interner Fehler: " + msg(e), null, mode === "pull" ? "pull" : "karte");
    }
  }

  const tool = (tc, ctx) => {
    const agentId = (tc && tc.agentId) ?? (ctx && ctx.agentId);
    if (!tc || !allowed(agentId)) return null;
    return {
      name: WERKZEUG,
      label: "Weblese",
      description: beschreibungTief(kfg),
      parameters: mitAnhangPdf(kfg, parameterTief(kfg)),
      catalogMode: "direct-only",
      async execute(_id, params, signal, fortschritt) {
        // M29: Gespraech fuer den Website-Index (sessionId ist je /new und /reset neu); Symbol, nie von aussen setzbar.
        const sitzung = wIndex ? String((tc && (tc.sessionId || tc.sessionKey)) || (ctx && (ctx.sessionId || ctx.sessionKey)) || "") : "";
        const p0 = kfg.schemaSchlank === true ? jsonFelderLesen(params) : params;
        const p = wIndex && p0 && typeof p0 === "object" ? { ...p0, [WI_SITZUNG]: sitzung || "ohne-sitzung" } : p0;
        try { return await ausfuehren(p, deps.abbruch === true ? { signal, fortschritt } : {}); }
        catch (e) {
          return { content: [{ type: "text", text: `weblese: interner Fehler (${msg(e)})` }], details: { ok: false } };
        }
      },
    };
  };

  // Messkette: wartet auf alle laufenden Hintergrund-Speicherungen (crawlSpaeterSpeichern), damit der Store vollstaendig ist.
  const speichernAbwarten = () => Promise.all([...speicherJobs.values()]).then(() => {});
  return { ausfuehren, tool, allowed, cfg: kfg, speichernAbwarten };
}

// ---------- Standard-Abhaengigkeiten (Produktion) ----------
// Fuer register(api) und fuer andere Gastgeber (standalone/: MCP-Server, CLI) dieselbe Liste; Tests injizieren Fakes.
export function standardDeps() {
  return {
    websiteIndexProzess: true,
    arbeitsspeicherProzess: true,
    fetchLlmsTxt: standardFetchLlmsTxt,
    // M6.1: Dokumentpfad-Defaults (Produktion); Tests injizieren Fakes (Suite offline).
    fetchBytes: standardFetchDokument, // M7: 32-MB-Kappe fuer Dokumente
    extrahiereDokument: standardExtrahiereDokument,
    // M6.2: OCR-Standard ueber die freigegebenen Systemwerkzeuge (poppler-utils,
    // tesseract-ocr + deu/eng) - kein pip-Paket; Suite bleibt ohne Binaere offline.
    ocrDokument: standardOcrDokument,
    // M7: Headless-Browser bei Bedarf (browser.js) und Struktur-Extraktor (py/struktur.py).
    render: standardRender,
    extrahiereStruktur: standardExtrahiereStruktur,
    egress: standardEgress, // M9.3 Korrektur 1: Tunnelpruefung im echten Weg immer (auch bei gesetztem NODE_TEST_CONTEXT)
  };
}

// ---------- Plugin-Export ----------

export default {
  id: "gx-webfetch",
  name: "gx-webfetch",
  description:
    "Weblese fuer Agenten: Webseiten als Evidenzkarte mit woertlichen Zitaten statt Rohtext, " +
    "Volltext entbehrlich im lokalen Store (mode pull). Risikostufe 2, M0-Durchstich.",
  register(api) {
    const cfg = resolveConfig(api && api.pluginConfig, (m) => { try { api?.logger?.warn?.(m); } catch {} });
    if (cfg.enabled === false) return;
    if (typeof api?.registerTool !== "function") {
      try { api?.logger?.warn?.(TAG + ": registerTool fehlt – Werkzeug bleibt aus"); } catch {}
      return;
    }
    const w = createWeblese(cfg, standardDeps());
    // Englische Einzelwerkzeuge (Schalter werkzeugSatz, Standard "weblese"): duenne Schicht ueber demselben Werkzeug.
    const satz = werkzeugSatz(api && api.pluginConfig, (m) => { try { api?.logger?.warn?.(m); } catch {} });
    if (satz !== "einzeln") api.registerTool((tc, ctx) => w.tool(tc, ctx), { name: WERKZEUG, catalogMode: "direct-only", description: beschreibungTief(cfg) });
    if (satz !== "weblese") {
      const englisch = ausgabeEnglisch(api && api.pluginConfig, (m) => { try { api?.logger?.warn?.(m); } catch {} });
      api.registerTool(einzelWerkzeuge(cfg, (tc, ctx) => w.tool(tc, ctx), { englisch }), { names: EINZEL_NAMEN(cfg) });
    }
    if (cfg.modellVorladen === true) {
      try { rangVorwaermen(cfg); } catch {}
      if (cfg.modellProbefrage === true) { try { rangProbefrage(cfg).catch(() => {}); } catch {} }
    }
    try {
      api?.logger?.info?.(
        `${TAG} aktiv (agents=${JSON.stringify(cfg.agents)}, excludeAgents=${JSON.stringify(cfg.excludeAgents)}, budgetTokens=${cfg.budgetTokens}, storeMaxBytes=${cfg.storeMaxBytes})`
      );
    } catch {}
  },
};

