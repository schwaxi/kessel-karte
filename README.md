# Kessel-Karte

Kessel mit Feuer je nach Zustand, Kesseltemperatur, Sollwert und Tagesstatistik

![Kessel-Karte](images/kessel-karte.png)

## Installation

### Über den Marketplace (Home Assistant 2026.11 und neuer)

1. **Einstellungen** → **Marketplace** → **Aus Link hinzufügen**.
2. Die Adresse dieses Repositorys eintragen, Kategorie **Dashboard**.
3. **Kessel-Karte** installieren. Die Ressource wird dabei automatisch eingetragen.

### Über HACS (ältere Versionen)

**HACS** → ⋮ → **Benutzerdefinierte Repositories** → Adresse dieses Repositorys, Typ **Dashboard** → installieren.

### Manuell

`kessel-karte.js` nach `/config/www/` kopieren und unter **Einstellungen** → **Dashboards** → ⋮ → **Ressourcen**
als JavaScript-Modul `/local/kessel-karte.js` eintragen.

## Verwendung

```yaml
type: custom:kessel-karte
```

## Konfiguration

```
Kessel-Karte: gezeichneter Kessel mit Sichtfenster. Das Feuer zeigt den Kesselzustand
(Heizen = Flammen, Start = kleine Flammen + Funken, Abstellen = Glut, Betriebsbereit = aus).
Daneben Kesseltemperatur mit Sollwert und weitere Werte, unten "heute geheizt".

  type: custom:kessel-karte
  titel: Kessel
  zustand: sensor.kessel_kesselzustand
  temperatur: sensor.kessel_kesseltemperatur
  soll: number.kessel_kessel_solltemperatur        # optional
  heizen: binary_sensor.kessel_kesselzustand_heizen # optional, fuer "heute geheizt"
  abgas / ruecklauf / sauerstoff / saugzug / leistung: sensor.x   # optional
  min: 20, max: 95                                     # optional, Farbskala
```

## Lizenz

MIT
