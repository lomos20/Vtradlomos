# LomsTrade AI — Market Intelligence & Quantitative Analysis Platform (v3.0)

**LomsTrade AI** est une plateforme d'analyse quantitative multi-unités de temps, d'intelligence fondamentale et de synthèse IA destinée à accompagner un trader qui prend lui-même ses décisions.

> **RÈGLE ABSOLUE** : LomsTrade AI est une application **d'analyse uniquement**. Elle ne contient aucune fonction d'exécution d'ordre, aucun accès aux identifiants de compte, aucune ouverture/fermeture de position et aucun copy trading.

## Architecture du projet

- `server.ts` — Serveur Express + WebSocket (`/ws`) + Middleware Vite
- `server/config.ts` — Configuration centralisée des actifs (`XAUUSD`, `BTCUSD`, `EURUSD`) et unités (`M1, M5, M15, M45, H1, H4, D1, W1`)
- `server/db/database.ts` — Persistance SQLite (`data/lomstrade.db`) pour bougies, analyses, prévisions, alertes et comparaisons MT5
- `server/services/deriv_connector.ts` — Connecteur WebSocket public officiel Deriv (`wss://ws.derivws.com/websockets/v3`)
- `server/services/candle_manager.ts` — Alignement temporel strict, séparation bougie clôturée / en formation, construction **M45 (M15 × 3 complètes et clôturées)**, validation **W1 UTC**
- `server/services/indicators.ts` — Moteur quantitatif mathématique indépendant (EMA 9/21/50/200, RSI 14, ATR 14, MACD, ADX 14, Bollinger, Stochastic, VWAP conditionnel)
- `server/services/market_structure.ts` — Supports/Résistances, structure HH/HL/LH/LL, cassures, retests, retournements, divergences RSI
- `server/services/scenario_engine.ts` — Scénarios Haussier & Baissier indépendants, Stop Loss ATR+Structure, TP1 (1R), TP2 (2R) et TP3..TP7 uniquement si justifiés
- `server/services/ai_engine.ts` — Moteur d'interprétation serveur (OpenAI GPT si `OPENAI_API_KEY` configurée, sinon Gemini `@google/genai` côté serveur)
- `server/services/news_monitor.ts` — Veille officielle vérifiée (Federal Reserve, ECB, CoinDesk) + Calendrier Macro à venir
- `server/services/alert_engine.ts` — Scanner automatique dédupliqué avec alertes temps réel
- `server/services/forecast_engine.ts` — Suivi automatique des prévisions et statistiques strictement isolées par `(actif × unité)`
- `server/services/mt5_connector.ts` + `mt5_connector/mt5_bridge.py` — Connecteur optionnel lecture seule pour comparer Deriv/Flux principal avec MetaTrader 5 sous Windows
- `src/` — Interface mobile-first Android PWA + responsive desktop (`CandlestickChart` via `lightweight-charts`, `MarketOverviewCard`, `AIAnalysisCard`, `ScenariosPanel`, `AlertsView`, `NewsView`, `JournalView`)

## Démarrage rapide (Ordinateur / Serveur)

1. Installer les dépendances : `npm install`
2. Copier `.env.example` vers `.env` et renseigner `GEMINI_API_KEY` (ou `OPENAI_API_KEY`).
3. Lancer en développement : `npm run dev`
4. Lancer les tests automatisés : `npm test`
5. Build production : `npm run build && npm start`

## Android (PWA & APK natif)

1. **Installation directe (PWA Standalone)** : Ouvrir l'URL dans Chrome sur Android → menu `⋮` → *Installer l'application* (ou bouton *Android / APK* dans l'interface).
2. **Compiler un binaire `.apk` (Capacitor + Android SDK / JDK 17)** :
   ```bash
   ./scripts/build-android-apk.sh
   ```
   L'APK généré se trouve dans `android/app/build/outputs/apk/debug/app-debug.apk`.
