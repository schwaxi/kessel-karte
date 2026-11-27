// kessel-karte v1.0.1
// Einzeln installierbares Modul (Home Assistant Marketplace / HACS, Kategorie Dashboard).
window.customCards = window.customCards || [];
window.customCardFeatures = window.customCardFeatures || [];
// Eigener Block: Namen bleiben lokal, auch wenn mehrere Karten zusammen geladen werden.
{
// ---------------------------------------------------------------------------
// Kessel-Karte: gezeichneter Kessel mit Sichtfenster. Das Feuer zeigt den Kesselzustand
// (Heizen = Flammen, Start = kleine Flammen + Funken, Abstellen = Glut, Betriebsbereit = aus).
// Daneben Kesseltemperatur mit Sollwert und weitere Werte, unten "heute geheizt".
//
//   type: custom:kessel-karte
//   titel: Kessel
//   zustand: sensor.kessel_kesselzustand
//   temperatur: sensor.kessel_kesseltemperatur
//   soll: number.kessel_kessel_solltemperatur        # optional
//   heizen: binary_sensor.kessel_kesselzustand_heizen # optional, fuer "heute geheizt"
//   abgas / ruecklauf / sauerstoff / saugzug / leistung: sensor.x   # optional
//   min: 20, max: 95                                     # optional, Farbskala

const TYPE11 = "kessel-karte";
const KESSEL_MODUS = {
  heizen: ["heizen"],
  start: ["vorbereitung", "vorbelüften", "vorwärmen", "zünden", "anheizen", "zündung"],
  glut: ["abstellen warten", "abstellen", "stoker leeren", "rost kippen", "feuererhaltung", "ausbrand"],
  stoerung: ["störung", "fehler", "stb", "notaus"],
};

class KesselKarte extends HTMLElement {
  setConfig(config) {
    if (!config?.zustand) throw new Error("zustand (Kesselzustand) wird benoetigt");
    this._config = { titel: "Kessel", min: 20, max: 95, ...config };
    this._heute = null;
    this._heuteZeit = 0;
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
    if ((this._config?.heizen || this._config?.schnecken?.length) && Date.now() - this._heuteZeit > 300000) this._ladeHeute();
  }

  connectedCallback() {
    this._takt = setInterval(() => this._update(), 30000);
  }
  disconnectedCallback() { clearInterval(this._takt); }

  _modus(z) {
    const s = String(z || "").toLowerCase().trim();
    if (!s || s === "unavailable" || s === "unknown") return "unbekannt";
    for (const [m, liste] of Object.entries(KESSEL_MODUS)) if (liste.some((x) => s === x || s.startsWith(x))) return m;
    return "aus";
  }

  _zahl(id) {
    const s = id && this._hass?.states[id];
    const v = s ? Number(s.state) : NaN;
    return isNaN(v) ? null : v;
  }

  _fmt(v, stellen = 1) { return v == null ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: stellen }); }

  _dauer(ms) {
    const min = Math.max(0, Math.round(ms / 60000));
    return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`;
  }

  _farbe(t) {
    const c = this._config;
    const x = Math.min(1, Math.max(0, (t - c.min) / (c.max - c.min)));
    return `hsl(${Math.round(220 - 220 * x)}, 80%, 48%)`;
  }

  _info(id) {
    if (!id) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: id }, bubbles: true, composed: true }));
  }

  async _ladeHeute() {
    const id = this._config.heizen;
    const schnecken = (this._config.schnecken || []).map((s) => s.strom).filter((e) => e && this._hass?.states[e]);
    const ids = [...(id && this._hass?.states[id] ? [id] : []), ...schnecken];
    if (!this._hass?.connection || !ids.length) return;
    this._heuteZeit = Date.now();
    const start = new Date(); start.setHours(0, 0, 0, 0);
    try {
      const r = await this._hass.connection.sendMessagePromise({
        type: "history/history_during_period", start_time: start.toISOString(), entity_ids: ids,
        minimal_response: true, no_attributes: true, significant_changes_only: false,
      });
      // Laufzeit je Schnecke heute (Strom ueber Schwelle)
      this._lauf = {};
      for (const e of schnecken) {
        let ms = 0, seit = null;
        for (const z of (r && r[e]) || []) {
          const t = Math.max(start.getTime(), 1000 * (z.lc ?? z.lu));
          const an = Number(z.s) > 0.05;
          if (seit != null) ms += t - seit;
          seit = an ? t : null;
        }
        if (seit != null) ms += Date.now() - seit;
        this._lauf[e] = ms;
      }
      if (!id || !this._hass.states[id]) { this._update(); return; }
      const zeilen = (r && r[id]) || [];
      let an = 0, starts = 0, seit = null, vorher = null;
      for (const z of zeilen) {
        const t = Math.max(start.getTime(), 1000 * (z.lc ?? z.lu));
        if (vorher === "on" && seit != null) an += t - seit;
        if (z.s === "on" && vorher !== "on") { seit = t; if (t > start.getTime() + 1000) starts++; }
        if (z.s !== "on") seit = null;
        vorher = z.s;
      }
      if (vorher === "on" && seit != null) an += Date.now() - seit;
      this._heute = { an, starts };
    } catch (e) {
      this._heute = null;
    }
    this._update();
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-card { padding: 12px 16px 14px; height: 100%; box-sizing: border-box; }
        .kopf { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
        .titel { flex: 1; font-size: 15px; font-weight: 500; color: var(--primary-text-color); }
        .chip { font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: 12px; cursor: pointer;
          background: var(--secondary-background-color, rgba(127,127,127,.15)); color: var(--secondary-text-color); white-space: nowrap; }
        .chip.m-heizen { background: rgba(255,112,0,.18); color: #ff7a1a; }
        .chip.m-start { background: rgba(255,193,7,.18); color: #e0a800; }
        .chip.m-glut { background: rgba(229,57,53,.15); color: #e53935; }
        .chip.m-stoerung { background: #e53935; color: #fff; }
        .inhalt { display: flex; gap: 16px; align-items: flex-start; }
        svg.ofen { width: 104px; height: 150px; flex: none; cursor: pointer; }
        .werte { flex: 1; display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; align-content: start; min-width: 0; }
        .werte .l { font-size: 12px; color: var(--secondary-text-color); align-self: center; white-space: nowrap; }
        .werte .v { font-size: 15px; font-weight: 600; color: var(--primary-text-color); cursor: pointer; text-align: right; white-space: nowrap; }
        .temp { margin-bottom: 6px; grid-column: 1 / -1; cursor: pointer; }
        .temp .zeile { display: flex; align-items: baseline; gap: 6px; }
        .temp .gross { font-size: 26px; font-weight: 600; color: var(--primary-text-color); }
        .temp .soll { font-size: 12px; color: var(--secondary-text-color); margin-left: auto; }
        .balken { position: relative; height: 8px; border-radius: 4px; background: var(--divider-color, rgba(127,127,127,.25)); margin-top: 4px; }
        .balken .f { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; transition: width .6s, background .6s; }
        .balken .m { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--primary-text-color); opacity: .7; border-radius: 1px; }
        .fuss { margin-top: 10px; font-size: 12px; color: var(--secondary-text-color); display: flex; gap: 6px; align-items: center; }
        .fuss ha-icon { --mdc-icon-size: 16px; }
        .melde { display: none; margin: -2px 0 10px; padding: 8px 10px; border-radius: 10px; font-size: 13px; font-weight: 500;
          background: rgba(229,57,53,.14); color: #e53935; align-items: center; gap: 8px; cursor: pointer; }
        .melde.an { display: flex; }
        .melde ha-icon { --mdc-icon-size: 20px; flex: none; }
        .schnecken { display: none; margin-top: 12px; border-top: 1px solid var(--divider-color, rgba(127,127,127,.25)); padding-top: 8px; }
        .schnecken.an { display: block; }
        .schnecken .kt { font-size: 12px; color: var(--secondary-text-color); margin-bottom: 4px; display: flex; justify-content: space-between; }
        .sz { display: grid; grid-template-columns: 22px 1fr auto auto auto; gap: 2px 10px; align-items: center; }
        .sz .i { --mdc-icon-size: 18px; color: var(--disabled-text-color); display: flex; }
        .sz .i.an { color: #ff9800; }
        .sz .i.an ha-icon { animation: dreh 1.4s linear infinite; }
        .sz .n { font-size: 13px; color: var(--primary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
        .sz .n.aus { color: var(--secondary-text-color); }
        .sz .w { font-size: 13px; font-weight: 600; color: var(--primary-text-color); text-align: right; white-space: nowrap; }
        .sz .w.leise { font-weight: 400; color: var(--secondary-text-color); }
        @keyframes dreh { to { transform: rotate(360deg); } }

        /* Feuer */
        .flamme { transform-box: fill-box; transform-origin: 50% 100%; animation: flacker 1.1s ease-in-out infinite alternate; }
        .flamme.b { animation-duration: .8s; animation-delay: -.3s; }
        .flamme.c { animation-duration: 1.4s; animation-delay: -.6s; }
        .flamme.i { animation-duration: .6s; }
        @keyframes flacker {
          0% { transform: scale(1, 1) skewX(0deg); }
          35% { transform: scale(.94, 1.12) skewX(-4deg); }
          70% { transform: scale(1.04, .92) skewX(3deg); }
          100% { transform: scale(.97, 1.06) skewX(-2deg); }
        }
        .funke { opacity: 0; animation: funke 1.8s linear infinite; }
        .funke.b { animation-delay: .6s; } .funke.c { animation-delay: 1.2s; }
        @keyframes funke { 0% { transform: translateY(0); opacity: 0; } 15% { opacity: 1; } 100% { transform: translateY(-34px); opacity: 0; } }
        .glut { animation: glimm 2.4s ease-in-out infinite alternate; }
        .glut.b { animation-delay: -1s; } .glut.c { animation-delay: -1.7s; }
        @keyframes glimm { from { opacity: .45; } to { opacity: 1; } }
        .feuer, .start, .glutg { display: none; }
        svg.m-heizen .feuer { display: inline; }
        svg.m-start .feuer { display: inline; } svg.m-start .start { display: inline; }
        svg.m-start .feuer > g { transform: translate(52px, 112px) scale(.45) translate(-52px, -112px); }
        svg.m-glut .glutg { display: inline; }
        svg.m-heizen .fenster { fill: #2b1206; } svg.m-start .fenster { fill: #1d0d05; } svg.m-glut .fenster { fill: #1a0a06; }
        svg.m-heizen .schein { opacity: .55; } svg.m-start .schein { opacity: .25; } svg.m-glut .schein { opacity: .18; }
        svg.m-stoerung .warn { display: inline; }
        .warn { display: none; }
        @media (prefers-reduced-motion: reduce) { .flamme, .funke, .glut, .sz .i.an ha-icon { animation: none; } }
      </style>
      <ha-card>
        <div class="kopf"><span class="titel"></span><span class="chip"></span></div>
        <div class="melde"><ha-icon icon="mdi:alert"></ha-icon><span class="mt"></span></div>
        <div class="inhalt">
          <svg class="ofen m-aus" viewBox="0 0 104 150">
            <defs>
              <linearGradient id="kf-a" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0" stop-color="#ff3d00"/><stop offset=".55" stop-color="#ff9100"/><stop offset="1" stop-color="#ffd54f" stop-opacity=".9"/>
              </linearGradient>
              <linearGradient id="kf-i" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0" stop-color="#fff59d"/><stop offset="1" stop-color="#ffeb3b" stop-opacity=".2"/>
              </linearGradient>
              <radialGradient id="kf-s" cx=".5" cy=".85" r=".7">
                <stop offset="0" stop-color="#ff9100"/><stop offset="1" stop-color="#ff9100" stop-opacity="0"/>
              </radialGradient>
              <clipPath id="kf-c"><rect x="22" y="58" width="60" height="62" rx="6"/></clipPath>
            </defs>
            <!-- Abgasrohr -->
            <rect x="64" y="2" width="16" height="22" rx="2" fill="var(--secondary-text-color)" opacity=".45"/>
            <!-- Korpus -->
            <rect x="8" y="20" width="88" height="124" rx="10" fill="var(--secondary-background-color, #e0e0e0)" stroke="var(--divider-color, #888)" stroke-width="2"/>
            <rect x="8" y="20" width="88" height="24" rx="10" fill="var(--divider-color, #999)" opacity=".5"/>
            <circle class="lampe" cx="22" cy="32" r="4" fill="var(--disabled-text-color, #999)"/>
            <rect x="34" y="29" width="50" height="6" rx="3" fill="var(--disabled-text-color, #999)" opacity=".5"/>
            <!-- Fenster -->
            <rect class="fenster" x="22" y="58" width="60" height="62" rx="6" fill="#2a2a2a"/>
            <rect class="schein" x="22" y="58" width="60" height="62" rx="6" fill="url(#kf-s)" opacity="0"/>
            <g clip-path="url(#kf-c)">
              <g class="feuer"><g>
                <path class="flamme" d="M52 120 C30 118 30 96 40 84 C40 94 46 96 47 92 C44 80 50 68 58 62 C56 74 66 80 66 92 C70 88 70 82 69 78 C78 90 76 118 52 120 Z" fill="url(#kf-a)"/>
                <path class="flamme b" d="M36 120 C26 116 28 102 33 96 C34 104 38 104 39 100 C38 92 42 88 45 86 C44 96 50 104 48 112 C46 118 42 120 36 120 Z" fill="url(#kf-a)" opacity=".9"/>
                <path class="flamme c" d="M68 120 C60 118 58 108 62 100 C63 106 66 106 66 102 C66 96 70 92 73 90 C72 98 78 104 77 112 C76 118 72 120 68 120 Z" fill="url(#kf-a)" opacity=".9"/>
                <path class="flamme i" d="M52 120 C44 118 44 106 48 100 C49 106 52 106 52 102 C53 96 56 94 58 92 C57 100 62 106 60 113 C59 118 56 120 52 120 Z" fill="url(#kf-i)"/>
              </g></g>
              <g class="start">
                <circle class="funke" cx="44" cy="108" r="1.6" fill="#ffd54f"/>
                <circle class="funke b" cx="58" cy="110" r="1.4" fill="#ffab40"/>
                <circle class="funke c" cx="51" cy="106" r="1.2" fill="#fff176"/>
              </g>
              <g class="glutg">
                <ellipse class="glut" cx="38" cy="116" rx="10" ry="4" fill="#ff3d00"/>
                <ellipse class="glut b" cx="54" cy="117" rx="12" ry="4.5" fill="#ff6d00"/>
                <ellipse class="glut c" cx="69" cy="116" rx="9" ry="3.5" fill="#dd2c00"/>
              </g>
              <path class="warn" d="M52 74 L70 106 L34 106 Z" fill="#e53935"/>
              <rect class="warn" x="50.5" y="84" width="3" height="12" fill="#fff"/>
              <rect class="warn" x="50.5" y="99" width="3" height="3" fill="#fff"/>
            </g>
            <rect x="22" y="58" width="60" height="62" rx="6" fill="none" stroke="var(--divider-color, #888)" stroke-width="2"/>
            <!-- Rost / Aschelade -->
            <rect x="22" y="126" width="60" height="10" rx="3" fill="var(--divider-color, #999)" opacity=".6"/>
          </svg>
          <div class="werte"></div>
        </div>
        <div class="schnecken"><div class="kt"><span>Schnecken</span><span class="ks"></span></div><div class="sz"></div></div>
        <div class="fuss"><ha-icon icon="mdi:fire"></ha-icon><span class="ft"></span></div>
      </ha-card>`;
    const r = this.shadowRoot;
    r.querySelector(".titel").textContent = this._config.titel;
    r.querySelector(".chip").addEventListener("click", () => this._info(this._config.zustand));
    r.querySelector("svg.ofen").addEventListener("click", () => this._info(this._config.zustand));
    this._update();
  }

  _update() {
    if (!this._hass || !this.shadowRoot || !this._config) return;
    const c = this._config, r = this.shadowRoot, h = this._hass;
    const zs = h.states[c.zustand];
    const modus = this._modus(zs?.state);
    const svg = r.querySelector("svg.ofen");
    svg.setAttribute("class", `ofen m-${modus}`);
    const lampe = { heizen: "#ff7a1a", start: "#ffc107", glut: "#e53935", stoerung: "#e53935" }[modus];
    r.querySelector(".lampe").setAttribute("fill", lampe || "var(--disabled-text-color, #999)");

    const chip = r.querySelector(".chip");
    chip.className = `chip m-${modus}`;
    const seit = zs?.last_changed ? Date.now() - new Date(zs.last_changed).getTime() : null;
    chip.textContent = modus === "unbekannt" ? "nicht erreichbar"
      : `${zs.state}${seit != null && seit > 60000 ? ` · seit ${this._dauer(seit)}` : ""}`;

    // Werte
    const w = r.querySelector(".werte");
    w.innerHTML = "";
    const t = this._zahl(c.temperatur), soll = this._zahl(c.soll);
    if (c.temperatur) {
      const d = document.createElement("div");
      d.className = "temp";
      const einheit = h.states[c.temperatur]?.attributes?.unit_of_measurement || "°C";
      d.innerHTML = `<div class="zeile"><span class="gross"></span><span class="soll"></span></div><div class="balken"><div class="f"></div><div class="m"></div></div>`;
      d.querySelector(".gross").textContent = t != null ? `${this._fmt(t)} ${einheit}` : "–";
      d.querySelector(".soll").textContent = soll != null ? `Soll ${this._fmt(soll, 0)} ${einheit}` : "Kesseltemperatur";
      const anteil = (v) => Math.min(100, Math.max(0, ((v - c.min) / (c.max - c.min)) * 100));
      const f = d.querySelector(".f");
      f.style.width = t != null ? `${anteil(t)}%` : "0";
      f.style.background = t != null ? this._farbe(t) : "transparent";
      const m = d.querySelector(".m");
      m.style.display = soll != null ? "" : "none";
      if (soll != null) m.style.left = `calc(${anteil(soll)}% - 1px)`;
      d.addEventListener("click", () => this._info(c.temperatur));
      w.appendChild(d);
    }
    const zeilen = [["Abgas", c.abgas, 0], ["Rücklauf", c.ruecklauf, 1], ["Restsauerstoff", c.sauerstoff, 1],
      ["Saugzug", c.saugzug, 0], ["Schnecken", c.leistung, 0]];
    for (const [l, id, st] of zeilen) {
      if (!id || !h.states[id]) continue;
      const v = this._zahl(id), e = h.states[id].attributes?.unit_of_measurement || "";
      const a = document.createElement("span"); a.className = "l"; a.textContent = l;
      const b = document.createElement("span"); b.className = "v"; b.textContent = v != null ? `${this._fmt(v, st)} ${e}`.trim() : h.states[id].state;
      b.addEventListener("click", () => this._info(id));
      w.append(a, b);
    }

    // Meldungen (Fehlerspeicher / Aschebox)
    const melde = r.querySelector(".melde"), texte = [];
    const asche = c.aschebox && h.states[c.aschebox]?.state === "on";
    if (asche) texte.push("Aschebox voll – bitte entleeren");
    const mt = c.meldungen && h.states[c.meldungen]?.state;
    if (mt && !["Keine Meldung", "unknown", "unavailable", ""].includes(mt))
      for (const t of mt.split(" | ")) if (!(asche && /aschebox voll/i.test(t))) texte.push(t);
    melde.classList.toggle("an", texte.length > 0);
    r.querySelector(".mt").textContent = texte.join(" · ");
    melde.onclick = () => this._info(asche ? c.aschebox : c.meldungen);

    // Schnecken einzeln
    const box = r.querySelector(".schnecken"), sz = r.querySelector(".sz");
    const us = (Array.isArray(c.spannung) ? c.spannung : c.spannung ? [c.spannung] : []).map((e) => this._zahl(e)).filter((v) => v != null && v > 100);
    const u = us.length ? us.reduce((a, b) => a + b, 0) / us.length : 230;
    sz.innerHTML = "";
    let summe = 0, sichtbar = 0;
    for (const s of c.schnecken || []) {
      const st = h.states[s.strom];
      if (!st || st.state === "unavailable") continue;
      const a = this._zahl(s.strom) ?? 0, lauf = this._lauf?.[s.strom] ?? 0, an = a > 0.05;
      if (!an && lauf < 60000 && !s.immer) continue;
      sichtbar++;
      const w = an ? a * u : 0;
      summe += w;
      const i = document.createElement("span"); i.className = `i${an ? " an" : ""}`; i.innerHTML = `<ha-icon icon="${s.icon || "mdi:cog"}"></ha-icon>`;
      const n = document.createElement("span"); n.className = `n${an ? "" : " aus"}`; n.textContent = s.name || st.attributes.friendly_name || s.strom;
      n.title = an ? "läuft" : "steht"; n.addEventListener("click", () => this._info(s.strom));
      const sa = document.createElement("span"); sa.className = `w${an ? "" : " leise"}`; sa.textContent = an ? `${this._fmt(a, 2)} A` : "steht";
      const sw = document.createElement("span"); sw.className = `w${an ? "" : " leise"}`; sw.textContent = an ? `${Math.round(w)} W` : "";
      const sl = document.createElement("span"); sl.className = "w leise"; sl.textContent = this._lauf ? `heute ${this._dauer(lauf)}` : "";
      sz.append(i, n, sa, sw, sl);
    }
    box.classList.toggle("an", sichtbar > 0);
    r.querySelector(".ks").textContent = summe > 0 ? `zusammen ≈ ${Math.round(summe)} W` : "alle stehen";

    // Fusszeile
    const ft = r.querySelector(".ft"), fuss = r.querySelector(".fuss");
    if (c.heizen && this._heute) {
      fuss.style.display = "";
      const n = this._heute.starts;
      ft.textContent = `Heute geheizt: ${this._dauer(this._heute.an)} · ${n} ${n === 1 ? "Start" : "Starts"}`;
    } else fuss.style.display = "none";
  }

  getCardSize() { return 4; }
  getGridOptions() { return { columns: 12, rows: "auto", min_columns: 6 }; }
  static getStubConfig(hass) {
    const ids = Object.keys(hass?.states ?? {});
    const f = (re, dom = "sensor.") => ids.find((id) => id.startsWith(dom) && re.test(id));
    const cfg = { titel: "Kessel", zustand: f(/kesselzustand$/), temperatur: f(/kesseltemperatur$/),
      soll: f(/kessel_solltemperatur$/, "number."), heizen: f(/kesselzustand_heizen$/, "binary_sensor."),
      abgas: f(/abgastemperatur$/), ruecklauf: f(/r(u|ue|ü)cklauf/), sauerstoff: f(/restsauerstoff/), saugzug: f(/saugzug_ansteuerung$/),
      leistung: f(/schnecken_leistung$/), meldungen: f(/aktive_meldungen$/), aschebox: f(/aschebox_voll$/, "binary_sensor.") };
    const sn = [["Stokerschnecke", /stromaufnahme_der_stokerschnecke$/], ["Förderschnecke", /stromaufnahme_der_foerderschnecke$/],
      ["Austragschnecke", /stromaufnahme_der_austragschnecke$/], ["Rührwerk", /stromaufnahme_ruehrwerk$/]]
      .map(([name, re]) => ({ name, strom: f(re) })).filter((x) => x.strom);
    if (sn.length) cfg.schnecken = sn;
    return Object.fromEntries(Object.entries(cfg).filter(([, v]) => v));
  }
  static getConfigForm() {
    const ent = (domain) => ({ entity: { filter: { domain } } });
    const labels = { titel: "Titel", zustand: "Kesselzustand", temperatur: "Kesseltemperatur", soll: "Solltemperatur (optional)",
      heizen: "„Heizen“-Sensor für Tagesstatistik (optional)", abgas: "Abgastemperatur", ruecklauf: "Rücklauf", sauerstoff: "Restsauerstoff",
      saugzug: "Saugzug", leistung: "Schnecken-Leistung", min: "Farbskala von", max: "Farbskala bis",
      meldungen: "Aktive Meldungen (Text-Sensor)", aschebox: "Aschebox voll (binär)", spannung: "Netzspannung (für Leistung, sonst 230 V)",
      schnecken: "Schnecken einzeln" };
    return {
      schema: [
        { name: "titel", selector: { text: {} } },
        { name: "zustand", required: true, selector: ent("sensor") },
        { name: "temperatur", selector: ent("sensor") },
        { name: "soll", selector: ent(["number", "input_number", "sensor"]) },
        { name: "heizen", selector: ent("binary_sensor") },
        { type: "expandable", name: "weitere", flatten: true, title: "Weitere Werte (optional)", schema: [
          { name: "abgas", selector: ent("sensor") }, { name: "ruecklauf", selector: ent("sensor") },
          { name: "sauerstoff", selector: ent("sensor") }, { name: "saugzug", selector: ent("sensor") },
          { name: "leistung", selector: ent("sensor") },
          { name: "meldungen", selector: ent("sensor") },
          { name: "aschebox", selector: ent("binary_sensor") },
          { name: "spannung", selector: { entity: { multiple: true, filter: { domain: "sensor", device_class: "voltage" } } } },
          { name: "schnecken", selector: { object: {} } },
          { type: "grid", name: "", schema: [
            { name: "min", selector: { number: { min: -20, max: 100, mode: "box", unit_of_measurement: "°C" } } },
            { name: "max", selector: { number: { min: 0, max: 150, mode: "box", unit_of_measurement: "°C" } } },
          ] },
        ] },
      ],
      computeLabel: (s) => labels[s.name] ?? s.name,
      computeHelper: (s) => ({ zustand: "Text-Sensor mit dem Kesselzustand (Heizen, Zünden, Betriebsbereit …)",
        schnecken: "Liste, je Eintrag: name, strom (Sensor in A), optional icon und immer: true (auch zeigen, wenn sie heute nicht lief)" })[s.name],
    };
  }
}

if (!customElements.get(TYPE11)) customElements.define(TYPE11, KesselKarte);
if (!window.customCards.some((c) => c.type === TYPE11)) {
  window.customCards.push({ type: TYPE11, name: "Kessel-Karte", description: "Kessel mit Feuer je nach Zustand, Kesseltemperatur, Sollwert und Tagesstatistik", preview: true });
}
}

console.info("%c kessel-karte %c v1.0.0 ", "color:#fff;background:#03a9f4;font-weight:700", "color:#03a9f4");
