# Gamelist

Gemeinsame Spieleliste für Aurora und Vivica, das Gegenstück zu Movielist. Läuft auf GitHub Pages, die Suche kommt von [RAWG](https://rawg.io).

## Einrichten
1. **GitHub Pages:** Repo → Settings → Pages → „Deploy from a branch“, Branch `main`, Ordner `/ (root)`. Adresse: `https://auroravorwerk.github.io/gamelist/`
2. **Spielesuche:** kostenlosen Schlüssel auf [rawg.io/apidocs](https://rawg.io/apidocs) holen und bei der ersten Suche in der App eintragen. Er gilt dann für beide.

Datenbank: dieselbe Firebase-Datenbank wie Movielist, eigener Bereich `movielist/gamelist`. Die Regeln von Movielist gelten schon dafür. Eigene vierstellige PIN, einmal pro Gerät.

## Listen (jede hat ihre eigenen)
- **Play-List:** will ich spielen, auch Empfehlungen der anderen (mit Hinweis, ablehnbar).
- **Played-List:** gespielt und bewertet (1–10).
- **Replayable / 100%playable:** gespielte Titel mit diesem Haken.

Steam, Epic, GOG, Xbox, PlayStation, Nintendo und itch.io kommen aus den Shop-Angaben von RAWG. Rockstar, EA, Battle.net, Ubisoft und Riot erkennt die App am Hersteller (nur PC). Beides lässt sich pro Spiel ändern.
