/* 3D Printer Card for Home Assistant
 * Dependency-free Web Component
 */

const CARD_VERSION = "0.9.0-beta.6";

// Only validated numeric colors reach SVG attributes; entity states are not CSS.
function filamentColor(value) {
  if (value == null) return "";
  if (typeof value === "object" && !Array.isArray(value)) value = [value.r, value.g, value.b];
  if (typeof value === "string") {
    const text = value.trim();
    if (/^(?:#|0x)?[0-9a-f]{6}$/i.test(text)) return `#${text.replace(/^(#|0x)/i, "").toLowerCase()}`;
    if (/^#[0-9a-f]{3}$/i.test(text)) return `#${[...text.slice(1)].map((digit) => digit + digit).join("").toLowerCase()}`;
    const tuple = text.match(/^(?:rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)|\[?\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\]?)$/i);
    if (!tuple) return "";
    value = tuple[1] == null ? tuple.slice(4, 7) : tuple.slice(1, 4);
  }
  if (!Array.isArray(value) || value.length !== 3 || value.some((part) => part == null || part === "" || !Number.isFinite(Number(part)) || Number(part) < 0 || Number(part) > 255)) return "";
  return `#${value.map((part) => Math.round(Number(part)).toString(16).padStart(2, "0")).join("")}`;
}

// Migration is independent of hass and never writes back to the dashboard.
// Both the renderer and editor consume this model.
function createWidgetConfig(source) {
  const config = JSON.parse(JSON.stringify(source || {}));
  // An explicit empty list means "no widgets", not "restore legacy widgets".
  // Preserve future/unknown widget types and settings without filtering them.
  if (Array.isArray(config.widgets)) {
    config.widgets.forEach((widget) => {
      if (widget.type !== "slider" || Number(config.schema_version || 1) > 1) return;
      const settings = widget.config ||= {};
      if (!Array.isArray(settings.sliders)) {
        settings.sliders = [Object.fromEntries(["entity", "label", "subtitle", "icon", "color"].filter((key) => Object.hasOwn(settings, key)).map((key) => [key, settings[key]]))];
      }
    });
    return config;
  }

  const enabled = (section) => config.sections?.[section] !== false;
  const pick = (keys) => Object.fromEntries(keys.filter((key) => Object.hasOwn(config, key)).map((key) => [key, config[key]]));
  const chunks = (items, count) => {
    const result = [];
    for (let index = 0; index < items.length; index += count) result.push(items.slice(index, index + count));
    return result;
  };
  const compact = config.design === "compact";
  const widgets = [];
  const add = (id, type, active, settings) => widgets.push({ id, type, enabled: active, config: settings });
  const filamentConfig = config.ace || {};
  const spoolRows = chunks(filamentConfig.spools || [], 5);
  if (!spoolRows.length && config.ace) spoolRows.push([]);

  const controlDefaults = { pause: ["Pause", "mdi:pause"], resume: ["Resume", "mdi:play"], stop: ["Stop", "mdi:stop"], light: ["Light", "mdi:lightbulb"] };
  // Keep complete legacy actions (confirmation, service data, targets, etc.).
  const controls = Array.isArray(config.small_buttons) ? config.small_buttons : Object.entries(config.actions || {}).map(([key, action]) => ({
    ...action,
    label: action.label || controlDefaults[key]?.[0],
    icon: action.icon || controlDefaults[key]?.[1],
    _legacyKey: key
  }));
  const metrics = Array.isArray(config.large_buttons) ? config.large_buttons : ["nozzle", "bed", "fan"].filter((key) => config.metrics?.[key]).map((key) => {
    const metric = config.metrics[key];
    return {
      ...metric,
      secondary_entity: metric.secondary_entity ?? metric.target_entity,
      secondary_label: metric.secondary_label ?? metric.target_label,
      secondary_unit: metric.secondary_unit ?? metric.target_unit,
      _legacyKey: key
    };
  });

  let infos = config.infos;
  if (!Array.isArray(infos)) {
    const labels = config.detail_labels || {};
    infos = [];
    // Missing labels are localized by the renderer, not baked into saved YAML.
    if (config.layer_current_entity || config.layer_total_entity) infos.push({ label: labels.layer, entity: config.layer_current_entity, secondary_entity: config.layer_total_entity, separator: " / " });
    if (config.elapsed_time_entity) infos.push({ label: labels.elapsed, entity: config.elapsed_time_entity, format: "time" });
    if (config.remaining_time_entity) infos.push({ label: labels.remaining, entity: config.remaining_time_entity, format: "time" });
    if (config.estimated_end_entity || config.total_time_entity) infos.push({ label: labels.estimated_end, entity: config.estimated_end_entity || config.total_time_entity, format: "end" });
  }

  // Compact cards attach the first filament/control group to the printer.
  // Extra groups become independent rows; no configured entries are discarded.
  const standaloneSpools = compact ? spoolRows.slice(1) : spoolRows;
  standaloneSpools.forEach((spools, index) => add(`legacy-filaments-${index + 1}`, "filaments", enabled("multi_filament"), { ...filamentConfig, spools }));
  const printer = pick([
    "printer_image", "printer_background_color", "printer_use_gradient", "printer_height",
    "model_image_entity", "model_image", "model_size", "model_position", "default_view",
    "camera_entity", "camera_rotation", "camera_zoom", "camera_mirror", "camera_controls"
  ]);
  printer.design = config.design || "normal";
  printer.show_filaments = compact && enabled("multi_filament") && Boolean(config.ace);
  printer.filaments = compact ? { ...filamentConfig, spools: spoolRows[0] || [] } : { spools: [] };
  printer.show_controls = compact && enabled("small_buttons") && controls.length > 0;
  printer.controls = compact ? controls.slice(0, 5) : [];
  add("legacy-printer", "printer", enabled("printer"), printer);
  add("legacy-progress", "progress", enabled("progress"), pick(["filename_entity", "progress_entity", "progress_color"]));
  chunks(infos, 4).forEach((items, index) => add(`legacy-infos-${index + 1}`, "infos", enabled("progress"), { layout: config.info_layout || "vertical", items }));
  chunks(metrics, 4).forEach((buttons, index) => add(`legacy-large-buttons-${index + 1}`, "buttons", enabled("large_buttons"), { style: "large", design: config.design || "normal", layout: config.large_button_layout || "vertical", buttons }));
  const standaloneControls = compact ? controls.slice(5) : controls;
  chunks(standaloneControls, 5).forEach((buttons, index) => add(`legacy-controls-${index + 1}`, "buttons", enabled("small_buttons"), { style: "small", layout: config.small_button_layout || "vertical", buttons }));

  // Keep the original fields, including extensions we do not recognize, for
  // recovery. Once widgets exists, it alone defines the row contents/order.
  return JSON.parse(JSON.stringify({ ...config, schema_version: 1, widgets }));
}

const TRANSLATIONS = {
  en: {
    general: "General", filaments: "Filaments", title: "Title", subtitle: "Subtitle", design: "Design", normal: "Normal", compact: "Compact", status_entity: "Status entity",
    multi_filament: "Filaments", title_alignment: "Title alignment", left: "Left", center: "Center", right: "Right", background_image: "Background image path", background_color: "Background color", use_gradient: "Use color gradient",
    upload_image: "Upload or choose image", spool: "Spool", remove_spool: "Remove spool", label: "Label", spool_entity: "Spool entity", static_spool_image: "Static spool image path", add_spool: "Add spool",
    printer: "3D printer", printer_image: "Printer image path", model_entity: "Model image entity", model_image: "Static model image path", model_size: "Model image size", model_position: "Vertical model position", camera: "Camera", camera_rotation: "Camera rotation (degrees)", camera_zoom: "Camera zoom", camera_mirror: "Mirror camera", mirror_none: "Do not mirror", mirror_horizontal: "Horizontal", mirror_vertical: "Vertical", camera_controls: "Camera controls", controls_native: "Native", controls_adaptive: "Adaptive", controls_disabled: "Disabled", camera_play: "Play camera", camera_pause: "Pause camera", camera_mute: "Mute camera", camera_unmute: "Unmute camera", camera_volume: "Camera volume", camera_fullscreen: "Fullscreen camera", height: "Height in pixels", compact_height_hint: "Compact mode automatically reduces this height by 30%.",
    progress: "Progress bar and information", progress_tab: "Progress", large_tab: "Large buttons", small_tab: "Small buttons", filename: "Filename", progress_entity: "Progress", progress_color: "Progress bar color", info: "Info", info_entity: "Entity", add_info: "Add info", remove_info: "Remove info",
    large_bar: "Large button bar", large_hint: "Up to four buttons. The large value is a sensor; the second entity is shown below and opens on click.", large_button: "Large button", remove_button: "Remove button", icon: "Icon", main_value: "Large value (sensor)", main_unit: "Large value unit", secondary_entity: "Small / clickable entity", secondary_label: "Small value label", secondary_unit: "Small value unit", add_button: "Add button",
    small_bar: "Small button bar", small_hint: "Button entities are pressed; switches and lights are toggled. Compact mode places them vertically over the printer image.", small_button: "Small button", action_entity: "Button, switch or light", button_layout: "Icon and label layout", icon_position: "Icon position", icon_above: "Icon above label", icon_left: "Icon left of label", hide_icon: "Hide icon",
    header: "Header", clear: "Clear", target: "Target", toggle_camera: "Toggle printer and camera view", are_you_sure: "Are you sure?"
  },
  de: {
    general: "Allgemein", filaments: "Filamente", title: "Titel", subtitle: "Untertitel", design: "Design", normal: "Normal", compact: "Kompakt", status_entity: "Status-Entität",
    multi_filament: "Filamente", title_alignment: "Titelausrichtung", left: "Links", center: "Zentriert", right: "Rechts", background_image: "Pfad zum Hintergrundbild", background_color: "Hintergrundfarbe", use_gradient: "Farbverlauf verwenden",
    upload_image: "Bild hochladen oder auswählen", spool: "Spule", remove_spool: "Spule entfernen", label: "Label", spool_entity: "Spulen-Entität", static_spool_image: "Pfad zum statischen Spulenbild", add_spool: "Spule hinzufügen",
    printer: "3D-Drucker", printer_image: "Pfad zum Druckerbild", model_entity: "Model-Entität", model_image: "Pfad zum statischen Modellbild", model_size: "Größe des Modellbildes", model_position: "Vertikale Modellposition", camera: "Kamera", camera_rotation: "Kamerabild drehen (Grad)", camera_zoom: "Kamera-Zoom", camera_mirror: "Kamerabild spiegeln", mirror_none: "Nicht spiegeln", mirror_horizontal: "Horizontal", mirror_vertical: "Vertikal", camera_controls: "Kamera-Steuerelemente", controls_native: "Nativ", controls_adaptive: "Adaptiv", controls_disabled: "Deaktiviert", camera_play: "Kamera abspielen", camera_pause: "Kamera pausieren", camera_mute: "Kamera stummschalten", camera_unmute: "Kameraton einschalten", camera_volume: "Kameralautstärke", camera_fullscreen: "Kamera im Vollbild", height: "Höhe in Pixeln", compact_height_hint: "Im Kompaktmodus wird diese Höhe automatisch um 30 % reduziert.",
    progress: "Fortschrittsbalken und Infos", progress_tab: "Fortschritt", large_tab: "Große Buttons", small_tab: "Kleine Buttons", filename: "Dateiname", progress_entity: "Fortschritt", progress_color: "Farbe des Fortschrittsbalkens", info: "Info", info_entity: "Entität", add_info: "Info hinzufügen", remove_info: "Info entfernen",
    large_bar: "Große Buttonleiste", large_hint: "Bis zu vier Buttons. Der große Wert ist ein Sensor; die zweite Entität wird klein angezeigt und öffnet sich beim Anklicken.", large_button: "Großer Button", remove_button: "Button entfernen", icon: "Icon", main_value: "Großer Wert (Sensor)", main_unit: "Einheit großer Wert", secondary_entity: "Kleine / anklickbare Entität", secondary_label: "Label kleiner Wert", secondary_unit: "Einheit kleiner Wert", add_button: "Button hinzufügen",
    small_bar: "Kleine Buttonleiste", small_hint: "Button-Entitäten werden gedrückt, Switches und Lights umgeschaltet. Im Kompaktmodus stehen sie vertikal über dem Druckerbild.", small_button: "Kleiner Button", action_entity: "Button, Switch oder Light", button_layout: "Anordnung von Icon und Label", icon_position: "Iconposition", icon_above: "Icon über Label", icon_left: "Icon links vom Label", hide_icon: "Icon ausblenden",
    header: "Kopfbereich", clear: "Leeren", target: "Ziel", toggle_camera: "Zwischen Drucker und Kamera wechseln", are_you_sure: "Bist du sicher?"
  },
  it: {
    general: "Generale", filaments: "Filamenti", title: "Titolo", subtitle: "Sottotitolo", design: "Aspetto", normal: "Normale", compact: "Compatto", status_entity: "Entità di stato",
    multi_filament: "Filamenti", title_alignment: "Allineamento del titolo", left: "Sinistra", center: "Centro", right: "Destra", background_image: "Percorso dell'immagine di sfondo", background_color: "Colore di sfondo", use_gradient: "Usa sfumatura di colore",
    upload_image: "Carica o scegli un'immagine", spool: "Bobina", remove_spool: "Rimuovi bobina", label: "Etichetta", spool_entity: "Entità della bobina", static_spool_image: "Percorso dell'immagine fissa della bobina", add_spool: "Aggiungi bobina",
    printer: "Stampante 3D", printer_image: "Percorso dell'immagine della stampante", model_entity: "Entità dell'immagine del modello", model_image: "Percorso dell'immagine fissa del modello", model_size: "Dimensione dell'immagine del modello", model_position: "Posizione verticale del modello", camera: "Telecamera", camera_rotation: "Rotazione della telecamera (gradi)", camera_zoom: "Zoom della telecamera", camera_mirror: "Specchia la telecamera", mirror_none: "Non specchiare", mirror_horizontal: "Orizzontale", mirror_vertical: "Verticale", camera_controls: "Controlli della telecamera", controls_native: "Nativo", controls_adaptive: "Adattivo", controls_disabled: "Disattivato", camera_play: "Avvia la telecamera", camera_pause: "Metti in pausa la telecamera", camera_mute: "Disattiva l'audio della telecamera", camera_unmute: "Attiva l'audio della telecamera", camera_volume: "Volume della telecamera", camera_fullscreen: "Telecamera a schermo intero", height: "Altezza in pixel", compact_height_hint: "Nell'aspetto compatto questa altezza viene ridotta automaticamente del 30%.",
    progress: "Barra di avanzamento e informazioni", progress_tab: "Avanzamento", large_tab: "Pulsanti grandi", small_tab: "Pulsanti piccoli", filename: "Nome del file", progress_entity: "Avanzamento", progress_color: "Colore della barra di avanzamento", info: "Info", info_entity: "Entità", add_info: "Aggiungi info", remove_info: "Rimuovi info",
    large_bar: "Barra dei pulsanti grande", large_hint: "Fino a quattro pulsanti. Il valore grande è un sensore; la seconda entità è mostrata sotto e si apre al clic.", large_button: "Pulsante grande", remove_button: "Rimuovi pulsante", icon: "Icona", main_value: "Valore grande (sensore)", main_unit: "Unità del valore grande", secondary_entity: "Entità piccola / cliccabile", secondary_label: "Etichetta del valore piccolo", secondary_unit: "Unità del valore piccolo", add_button: "Aggiungi pulsante",
    small_bar: "Barra dei pulsanti piccola", small_hint: "Le entità button vengono premute; switch e luci vengono accesi o spenti. Nell'aspetto compatto stanno in verticale sopra l'immagine della stampante.", small_button: "Pulsante piccolo", action_entity: "Pulsante, interruttore o luce", button_layout: "Disposizione di icona ed etichetta", icon_position: "Posizione dell'icona", icon_above: "Icona sopra l'etichetta", icon_left: "Icona a sinistra dell'etichetta", hide_icon: "Nascondi icona",
    header: "Intestazione", clear: "Cancella", target: "Obiettivo", toggle_camera: "Passa tra stampante e telecamera", are_you_sure: "Sei sicuro?"
  }
};

class ThreeDPrinterCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement("three-d-printer-card-editor");
  }

  static getStubConfig() {
    return {
      name: "3D Printer",
      design: "normal",
      model_size: 30,
      model_position: 50,
      camera_rotation: 0,
      camera_zoom: 100,
      camera_mirror: "none",
      camera_controls: "native",
      printer_use_gradient: true,
      small_button_layout: "vertical",
      large_button_layout: "vertical",
      info_layout: "vertical",
      sections: { header: true, multi_filament: true, printer: true, progress: true, large_buttons: true, small_buttons: true },
      ace: { label: "", title_alignment: "left", use_gradient: true, spools: [] },
      large_buttons: [],
      small_buttons: []
    };
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._showCamera = false;
    this._boundClick = (event) => this._onClick(event);
    this._boundInput = (event) => this._onInput(event);
  }

  setConfig(config) {
    if (!config || typeof config !== "object") throw new Error("3d-printer-card: configuration is required");
    this._config = config;
    this._widgetConfig = createWidgetConfig(config);
    this._showCamera = config.default_view === "camera" || (config.camera_entity && !this._hasPrinterView(config));
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this.shadowRoot?.querySelector("ha-card")) this._refreshDynamic();
    else this._render();
  }

  getCardSize() {
    return 8;
  }

  _t(key) {
    const language = (this._hass?.locale?.language || "en").toLowerCase().split("-")[0];
    return (TRANSLATIONS[language] || TRANSLATIONS.en)[key] || TRANSLATIONS.en[key] || key;
  }

  _section(name) {
    return this._config?.sections?.[name] !== false;
  }

  _hasPrinterView(config = this._config) {
    return [config?.printer_image, config?.model_image_entity, config?.model_image]
      .some((value) => String(value || "").trim());
  }

  _canToggleView() {
    return Boolean(this._config?.camera_entity && this._hasPrinterView());
  }

  _largeButtons() {
    if (Array.isArray(this._config?.large_buttons)) return this._config.large_buttons.slice(0, 4);
    const metrics = this._config?.metrics || {};
    return ["nozzle", "bed", "fan"].map((key) => metrics[key] ? { ...metrics[key], _legacyKey: key } : null).filter(Boolean);
  }

  _smallButtons() {
    if (Array.isArray(this._config?.small_buttons)) return this._config.small_buttons;
    const defaults = { pause: ["Pause", "mdi:pause"], resume: ["Resume", "mdi:play"], stop: ["Stop", "mdi:stop"], light: ["Light", "mdi:lightbulb"] };
    return Object.entries(this._config?.actions || {}).map(([key, value]) => ({ ...value, _legacyKey: key, label: value.label || defaults[key]?.[0], icon: value.icon || defaults[key]?.[1] }));
  }

  _modelScale() {
    const value = this._config?.model_size;
    if (value === "medium") return 65;
    if (value === "large") return 100;
    if (value === "small" || value == null || value === "") return 30;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.min(100, Math.max(1, numeric)) : 30;
  }

  _infos() {
    if (Array.isArray(this._config?.infos)) return this._config.infos.slice(0, 4).map((info) => ({
      label: info.label,
      entity: info.entity,
      icon: info.icon,
      format: info.format,
      secondary_entity: info.secondary_entity,
      line_break: info.line_break,
      separator: info.separator
    }));
    const c = this._config || {};
    const labels = c.detail_labels || {};
    const infos = [];
    if (c.layer_current_entity || c.layer_total_entity) infos.push({
      label: labels.layer || this._t("info_layer"),
      entity: c.layer_current_entity,
      secondary_entity: c.layer_total_entity,
      separator: " / "
    });
    if (c.elapsed_time_entity) infos.push({ label: labels.elapsed || this._t("info_elapsed"), entity: c.elapsed_time_entity, format: "time" });
    if (c.remaining_time_entity) infos.push({ label: labels.remaining || this._t("info_remaining"), entity: c.remaining_time_entity, format: "time" });
    if (c.estimated_end_entity || c.total_time_entity) infos.push({ label: labels.estimated_end || this._t("info_estimated_end"), entity: c.estimated_end_entity || c.total_time_entity, format: "end" });
    return infos.slice(0, 4);
  }

  _infoValue(info) {
    const primary = info.format === "time" ? this._displayTime(info.entity) : info.format === "end" ? this._displayEnd(info.entity) : this._format(info.entity);
    if (!info.secondary_entity) return primary;
    return `${primary}${this._escape(info.separator ?? " / ")}${info.line_break === true ? "<br>" : ""}${this._format(info.secondary_entity)}`;
  }

  connectedCallback() {
    this.shadowRoot.addEventListener("click", this._boundClick);
    this.shadowRoot.addEventListener("input", this._boundInput);
    this._render();
  }

  disconnectedCallback() {
    this.shadowRoot.removeEventListener("click", this._boundClick);
    this.shadowRoot.removeEventListener("input", this._boundInput);
    clearTimeout(this._cameraControlTimer);
  }

  _state(entityId) {
    return entityId && this._hass ? this._hass.states[entityId] : undefined;
  }

  _isMissing(value) {
    return value == null || value === "" || value === "unknown" || value === "unavailable";
  }

  _value(entityId, fallback = "—") {
    const state = this._state(entityId)?.state;
    return this._isMissing(state) ? fallback : state;
  }

  _entityImage(entityId) {
    const state = this._state(entityId);
    if (!state) return "";
    const picture = state.attributes?.entity_picture;
    if (picture) return this._hass?.hassUrl ? this._hass.hassUrl(picture) : picture;
    return /^https?:|^\/|^data:image/.test(state.state || "") ? state.state : "";
  }

  _image(source) {
    if (!source) return "";
    if (typeof source === "object") return this._entityImage(source.entity) || source.url || "";
    if (this._hass?.states?.[source]) return this._entityImage(source);
    return source;
  }

  _escape(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;").replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  _format(entityId, explicitUnit, fallback = "—") {
    const state = this._state(entityId);
    if (!state || this._isMissing(state.state)) return fallback;
    const configuredUnit = state.attributes?.unit_of_measurement;
    let unit = explicitUnit !== undefined ? explicitUnit : configuredUnit;
    let formattedValue = state.state;
    if (typeof this._hass?.formatEntityState === "function") {
      if (explicitUnit === undefined) {
        const formatted = this._hass.formatEntityState(state);
        if (configuredUnit && formatted.endsWith(configuredUnit)) {
          formattedValue = formatted.slice(0, -configuredUnit.length).trimEnd();
        } else {
          // Home Assistant formatted this one itself: a duration in minutes
          // comes back as "1,247m", a timestamp as a date. The configured unit
          // is already spoken for, so appending it gives "1,247m min".
          formattedValue = formatted;
          unit = "";
        }
      } else {
        const withoutUnit = { ...state, attributes: { ...state.attributes } };
        delete withoutUnit.attributes.unit_of_measurement;
        formattedValue = this._hass.formatEntityState(withoutUnit);
      }
    }
    return `${this._escape(formattedValue)}${unit ? ` <span class="unit">${this._escape(unit)}</span>` : ""}`;
  }

  _displayTime(entityId) {
    const state = this._value(entityId);
    if (state === "—") return state;
    if (/^\d+(\.\d+)?$/.test(state)) {
      const seconds = Math.max(0, Math.round(Number(state)));
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const secs = seconds % 60;
      return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}` : `${minutes}:${String(secs).padStart(2, "0")}`;
    }
    return this._escape(state);
  }

  _metric(cfg, index) {
    if (!cfg) return "";
    const value = this._format(cfg.entity, cfg.unit);
    const secondaryEntity = cfg.secondary_entity || cfg.target_entity;
    const target = secondaryEntity ? this._format(secondaryEntity, cfg.secondary_unit ?? cfg.target_unit ?? cfg.unit) : "";
    const label = String(cfg.label || "").trim();
    const icon = String(cfg.icon || "").trim();
    return `<button type="button" class="metric ${this._state(cfg.entity) ? "" : "missing"}" data-metric="${index}" ${secondaryEntity ? `data-target-entity="${this._escape(secondaryEntity)}"` : ""}>
      <div class="metric-main">${icon ? `<ha-icon class="metric-icon" icon="${this._escape(icon)}"></ha-icon>` : ""}<div class="metric-copy">${label ? `<span class="metric-label">${this._escape(label)}</span>` : ""}<div class="metric-value">${value}</div></div></div>
      ${target ? `<div class="target">${this._escape(cfg.secondary_label || cfg.target_label || this._t("target"))} ${target}</div>` : '<div class="target">&nbsp;</div>'}
    </button>`;
  }

  _spools(compact = false) {
    const ace = this._config?.ace;
    if (!ace) return "";
    const spools = (ace.spools || []).slice(0, this._config._embeddedFilaments ? 6 : 5);
    const title = String(ace.label || "").trim();
    const aceColor = ace.background_color || (ace.use_gradient !== false ? "#101113" : "transparent");
    const backgroundStyle = compact ? "" : ` style="--ace-color:${this._escape(aceColor)};${this._image(ace.image) ? `--ace-image:url('${this._escape(this._image(ace.image))}')` : ""}"`;
    const gradient = !compact && ace.use_gradient !== false ? " use-gradient" : "";
    const fiveSpools = compact && spools.length === 5 ? " five-spools" : "";
    return `<section class="ace ${compact ? "ace-compact" : ""}${gradient}${fiveSpools}"${backgroundStyle}>
      ${!compact && title ? `<div class="ace-title align-${this._escape(ace.title_alignment || "left")}">${this._escape(title)}</div>` : ""}
      <div class="spools" style="--spool-count:${Math.max(1, spools.length)}">${spools.map((spool, index) => {
        const data = this._spoolData(spool, index);
        return `<div class="spool" data-spool="${index}">${this._spoolVisual(data)}<small>${this._escape(data.label)}</small></div>`;
      }).join("")}</div>
    </section>`;
  }

  _spoolData(spool, index) {
    const separate = spool.entity_mode === "separate";
    const combined = this._state(spool.entity || spool.image_entity);
    const type = separate ? this._state(spool.type_entity) : combined;
    const colorState = separate ? this._state(spool.color_entity) : combined;
    const attributes = colorState?.attributes || {};
    const colorCandidates = separate ? [colorState?.state] : [];
    colorCandidates.push(attributes.color_hex, attributes.colors_hex, attributes.filament_color, attributes.hex_color, attributes.rgb_color, attributes.color, attributes.colour);
    const color = colorCandidates.map(filamentColor).find(Boolean) || "#747876";
    const material = [type?.attributes?.filament_type, type?.attributes?.material, type?.attributes?.filament_material, type?.attributes?.type, type?.state].find((value) => typeof value === "string" && !this._isMissing(value));
    const label = spool.label || material || `${index + 1}`;
    const image = (separate ? this._entityImage(spool.type_entity) || this._entityImage(spool.color_entity) : this._entityImage(spool.entity || spool.image_entity)) || this._image(spool.image);
    return { color, label, image };
  }

  _spoolVisual(data) {
    if (data.image) return `<img src="${this._escape(data.image)}" alt="${this._escape(data.label)}">`;
    return `<svg class="spool-disc" viewBox="0 0 48 48" role="img" aria-label="${this._escape(data.label)}"><path fill="${data.color}" fill-rule="evenodd" d="M24 2a22 22 0 1 0 0 44a22 22 0 1 0 0-44z M24 17a7 7 0 1 1 0 14a7 7 0 1 1 0-14z"/><circle cx="24" cy="24" r="22" fill="none" stroke="#8b8b8b" stroke-width="2"/><circle cx="24" cy="24" r="12" fill="none" stroke="#8b8b8b" stroke-width="1.5" opacity=".55"/><circle cx="24" cy="24" r="7" fill="none" stroke="#8b8b8b" stroke-width="2"/></svg>`;
  }

  _refreshSpool(slot, spool, index) {
    const data = this._spoolData(spool, index);
    if (data.image === slot.dataset.failedImage) data.image = "";
    const key = data.image || data.color;
    if (slot.dataset.visual !== key) {
      slot.querySelector("img,svg,span")?.remove();
      slot.insertAdjacentHTML("afterbegin", this._spoolVisual(data));
      slot.dataset.visual = key;
      const image = slot.querySelector("img");
      image?.addEventListener("error", () => { if (!image.isConnected) return; slot.dataset.failedImage = data.image; this._refreshSpool(slot, spool, index); });
    }
    const image = slot.querySelector("img");
    if (image) image.alt = data.label;
    slot.querySelector("svg")?.setAttribute("aria-label", data.label);
    slot.querySelector("small").textContent = data.label;
  }

  _visual() {
    if (this._showCamera && this._config.camera_entity) return '<div class="camera-host" data-camera-host></div>';
    const printer = this._image(this._config.printer_image);
    const model = this._entityImage(this._config.model_image_entity) || this._image(this._config.model_image);
    return `<div class="printer-scene" data-view="printer">
      ${printer ? `<img class="printer-image" src="${this._escape(printer)}" alt="">` : `<div class="image-placeholder"><ha-icon icon="mdi:printer-3d"></ha-icon></div>`}
      ${model ? `<img class="model-image" src="${this._escape(model)}" alt="">` : ""}
    </div>`;
  }

  _adaptiveCameraControls() {
    return `<div class="camera-controls" data-camera-controls>
      <button type="button" data-camera-control="play" title="${this._escape(this._t("camera_play"))}" aria-label="${this._escape(this._t("camera_play"))}"><ha-icon icon="mdi:play"></ha-icon></button>
      <button type="button" data-camera-control="mute" title="${this._escape(this._t("camera_unmute"))}" aria-label="${this._escape(this._t("camera_unmute"))}"><ha-icon icon="mdi:volume-off"></ha-icon></button>
      <input type="range" data-camera-volume min="0" max="1" step="0.05" value="1" title="${this._escape(this._t("camera_volume"))}" aria-label="${this._escape(this._t("camera_volume"))}">
      <button type="button" data-camera-control="fullscreen" title="${this._escape(this._t("camera_fullscreen"))}" aria-label="${this._escape(this._t("camera_fullscreen"))}"><ha-icon icon="mdi:fullscreen"></ha-icon></button>
    </div>`;
  }

  _button(cfg, index) {
    if (!cfg) return "";
    const state = this._state(cfg.entity);
    const label = cfg.label ?? state?.attributes?.friendly_name ?? `${this._t("small_button")} ${index + 1}`;
    const icon = cfg.icon ?? state?.attributes?.icon ?? "mdi:gesture-tap-button";
    const accessibleLabel = label || state?.attributes?.friendly_name || `${this._t("small_button")} ${index + 1}`;
    return `<button type="button" class="action" data-small-action="${index}" title="${this._escape(accessibleLabel)}" aria-label="${this._escape(accessibleLabel)}">
      ${icon ? `<ha-icon icon="${this._escape(icon)}"></ha-icon>` : ""}${label ? `<span>${this._escape(label)}</span>` : ""}
    </button>`;
  }

  _render() {
    if (!this.shadowRoot || !this._config) return;
    clearTimeout(this._cameraControlTimer);
    const c = this._config;
    const progressRaw = Number(this._value(c.progress_entity, 0));
    const progress = Number.isFinite(progressRaw) ? Math.min(100, Math.max(0, progressRaw)) : 0;
    const name = this._value(c.filename_entity, c.name || "3D Printer");
    const status = this._value(c.status_entity, "");
    const infos = this._infos();
    const largeButtons = this._largeButtons();
    const smallButtons = this._smallButtons();
    const compact = c.design === "compact";
    const printerHeight = Math.max(160, Number(c.printer_height) || 360);
    const modelScale = this._modelScale();
    const modelPosition = Math.min(100, Math.max(0, Number(c.model_position ?? 50)));
    const modelTop = (100 - modelScale) * modelPosition / 100;
    const cameraRotation = Number.isFinite(Number(c.camera_rotation)) ? Number(c.camera_rotation) : 0;
    const cameraZoom = Math.max(1, Number(c.camera_zoom) || 100) / 100;
    const cameraScaleX = cameraZoom * (c.camera_mirror === "horizontal" ? -1 : 1);
    const cameraScaleY = cameraZoom * (c.camera_mirror === "vertical" ? -1 : 1);
    const cameraControls = ["adaptive", "disabled"].includes(c.camera_controls) ? c.camera_controls : "native";
    const canToggleView = this._canToggleView();
    const visualTag = canToggleView ? "button" : "div";
    const visualToggleAttributes = canToggleView ? `data-toggle-view aria-label="${this._escape(this._t("toggle_camera"))}"` : "";
    const smallButtonLayout = ["horizontal", "text-only"].includes(c.small_button_layout) ? c.small_button_layout : "vertical";
    const largeButtonLayout = ["horizontal", "text-only"].includes(c.large_button_layout) ? c.large_button_layout : "vertical";
    const infoLayout = ["horizontal", "text-only"].includes(c.info_layout) ? c.info_layout : "vertical";
    this.shadowRoot.innerHTML = `<style>${ThreeDPrinterCard.styles}</style>
      <ha-card class="${compact ? "compact" : "normal"} ${c.printer_use_gradient !== false ? "printer-gradient" : ""} small-buttons-${smallButtonLayout} large-buttons-${largeButtonLayout} infos-${infoLayout}" style="--printer-height:${printerHeight}px;--printer-color:${this._escape(c.printer_background_color || "#101113")};--model-size:${modelScale}%;--model-top:${modelTop}%;--camera-rotation:${cameraRotation}deg;--camera-scale-x:${cameraScaleX};--camera-scale-y:${cameraScaleY};--progress-color:${this._escape(c.progress_color || "var(--accent)")}">
        ${this._section("header") ? `<header><div><h2>${this._escape(c.name || "3D Printer")}</h2>${c.subtitle ? `<p>${this._escape(c.subtitle)}</p>` : ""}</div><button type="button" class="status" data-status ${c.status_entity ? `data-more-info="${this._escape(c.status_entity)}"` : ""} ${status ? "" : "hidden"}>${this._escape(status)}</button></header>` : ""}
        ${!compact && this._section("multi_filament") ? this._spools() : ""}
        ${this._section("printer") ? `<div class="visual-wrap"><${visualTag} class="visual" data-view="${this._showCamera ? "camera" : "printer"}" ${visualToggleAttributes}>${this._visual()}</${visualTag}>${this._showCamera && cameraControls === "adaptive" ? this._adaptiveCameraControls() : ""}${compact && this._section("multi_filament") ? this._spools(true) : ""}<div class="visual-actions">${compact && this._section("small_buttons") ? smallButtons.slice(0, 5).map((button, index) => this._button(button, index)).join("") : ""}${canToggleView ? `<button class="view-hint" data-toggle-view type="button" title="${this._escape(this._t("toggle_camera"))}"><ha-icon icon="${this._showCamera ? "mdi:printer-3d" : "mdi:cctv"}"></ha-icon></button>` : ""}</div></div>` : ""}
        ${this._section("progress") ? `<section class="job">
          ${this._section("progress_bar") ? `<div class="job-line"><strong data-filename>${this._escape(name)}</strong><b data-progress-label>${Math.round(progress)}%</b></div>
          <div class="progress" data-progress role="progressbar" aria-valuenow="${progress}" aria-valuemin="0" aria-valuemax="100"><i style="width:${progress}%"></i></div>` : ""}
          ${infos.length ? `<div class="details" style="--info-count:${infos.length}">${infos.map((info, index) => { const infoIcon = String(info.icon || "").trim(); return `<button type="button" class="info-entry" ${info.entity ? `data-more-info="${this._escape(info.entity)}"` : ""}>${infoIcon ? `<ha-icon class="info-icon" icon="${this._escape(infoIcon)}"></ha-icon>` : ""}<span class="info-copy"><span>${this._escape(info.label || this._state(info.entity)?.attributes?.friendly_name || `${this._t("info")} ${index + 1}`)}</span><strong data-info="${index}">${this._infoValue(info)}</strong></span></button>`; }).join("")}</div>` : ""}
        </section>` : ""}
        ${this._section("large_buttons") && largeButtons.length ? `<section class="metrics" style="--button-count:${largeButtons.length}">${largeButtons.map((button, index) => this._metric(button, index)).join("")}</section>` : ""}
        ${!compact && this._section("small_buttons") && smallButtons.length ? `<footer style="--button-count:${smallButtons.length}">${smallButtons.map((button, index) => this._button(button, index)).join("")}</footer>` : ""}
      </ha-card>`;

    // An image entity always publishes an entity_picture, whether or not it
    // currently has anything to serve -- an integration with no job yet answers
    // that URL with a 404 or a 500. Nothing here can tell that apart from a
    // real image in advance, so the failure is caught after the fact rather
    // than leaving the browser's broken-image icon sitting in the chamber.
    const modelImage = this.shadowRoot.querySelector(".model-image");
    if (modelImage) {
      modelImage.addEventListener("error", () => modelImage.classList.add("unavailable"));
      modelImage.addEventListener("load", () => modelImage.classList.remove("unavailable"));
    }

    this._updateMedia();

    if (this._showCamera && c.camera_entity && !this.shadowRoot.querySelector(".camera-host ha-camera-stream")) {
      const host = this.shadowRoot.querySelector("[data-camera-host]");
      const camera = document.createElement("ha-camera-stream");
      camera.hass = this._hass;
      camera.stateObj = this._state(c.camera_entity);
      camera.controls = cameraControls === "native";
      camera.muted = true;
      host?.append(camera);
      if (cameraControls === "adaptive") this._setupAdaptiveCameraControls();
    }
  }

  _cameraVideo() {
    const camera = this.shadowRoot.querySelector("ha-camera-stream");
    if (!camera) return null;
    const roots = [camera];
    const visited = new Set();
    while (roots.length) {
      const current = roots.shift();
      if (!current || visited.has(current)) continue;
      visited.add(current);
      if (current.localName === "video") return current;
      const root = current.shadowRoot || current;
      const video = root.querySelector?.("video");
      if (video) return video;
      root.querySelectorAll?.("*").forEach((element) => {
        if (element.shadowRoot) roots.push(element);
      });
    }
    return null;
  }

  _syncCameraControls(video = this._cameraVideo()) {
    if (!video) return;
    const play = this.shadowRoot.querySelector('[data-camera-control="play"]');
    const mute = this.shadowRoot.querySelector('[data-camera-control="mute"]');
    const volume = this.shadowRoot.querySelector("[data-camera-volume]");
    const playing = !video.paused && !video.ended;
    if (play) {
      play.title = play.ariaLabel = this._t(playing ? "camera_pause" : "camera_play");
      play.querySelector("ha-icon")?.setAttribute("icon", playing ? "mdi:pause" : "mdi:play");
    }
    if (mute) {
      const muted = video.muted || video.volume === 0;
      mute.title = mute.ariaLabel = this._t(muted ? "camera_unmute" : "camera_mute");
      mute.querySelector("ha-icon")?.setAttribute("icon", muted ? "mdi:volume-off" : "mdi:volume-high");
    }
    if (volume && this.shadowRoot.activeElement !== volume) volume.value = String(video.volume);
  }

  _setupAdaptiveCameraControls(attempt = 0) {
    if (this._config?.camera_controls !== "adaptive" || !this._showCamera) return;
    const video = this._cameraVideo();
    if (!video) {
      if (attempt < 20) this._cameraControlTimer = setTimeout(() => this._setupAdaptiveCameraControls(attempt + 1), 150);
      return;
    }
    if (!video.dataset.threeDPrinterControls) {
      video.dataset.threeDPrinterControls = "true";
      ["play", "pause", "volumechange", "ended"].forEach((type) => video.addEventListener(type, () => this._syncCameraControls(video)));
    }
    this._syncCameraControls(video);
  }

  _refreshDynamic() {
    const c = this._config;
    if (!c || !this._hass) return;
    const setText = (selector, value) => {
      const element = this.shadowRoot.querySelector(selector);
      if (element && element.textContent !== String(value)) element.textContent = value;
    };
    const setHtml = (selector, value) => {
      const element = this.shadowRoot.querySelector(selector);
      if (element && element.innerHTML !== String(value)) element.innerHTML = value;
    };
    const status = this._value(c.status_entity, "");
    const statusElement = this.shadowRoot.querySelector("[data-status]");
    if (statusElement) {
      statusElement.hidden = !status;
      setText("[data-status]", status);
    }
    const progressRaw = Number(this._value(c.progress_entity, 0));
    const progress = Number.isFinite(progressRaw) ? Math.min(100, Math.max(0, progressRaw)) : 0;
    setText("[data-filename]", this._value(c.filename_entity, c.name || "3D Printer"));
    setText("[data-progress-label]", `${Math.round(progress)}%`);
    const progressElement = this.shadowRoot.querySelector("[data-progress]");
    if (progressElement) progressElement.setAttribute("aria-valuenow", progress);
    const progressBar = progressElement?.querySelector("i");
    if (progressBar) progressBar.style.width = `${progress}%`;
    this._infos().forEach((info, index) => setHtml(`[data-info="${index}"]`, this._infoValue(info)));
    this._largeButtons().forEach((cfg, index) => {
      const secondaryEntity = cfg.secondary_entity || cfg.target_entity;
      setHtml(`[data-metric="${index}"] .metric-value`, this._format(cfg.entity, cfg.unit));
      const target = secondaryEntity ? `${this._escape(cfg.secondary_label || cfg.target_label || this._t("target"))} ${this._format(secondaryEntity, cfg.secondary_unit ?? cfg.target_unit ?? cfg.unit)}` : "&nbsp;";
      setHtml(`[data-metric="${index}"] .target`, target);
      this.shadowRoot.querySelector(`[data-metric="${index}"]`)?.classList.toggle("missing", !this._state(cfg.entity));
    });
    this._updateMedia();
    const camera = this.shadowRoot.querySelector("ha-camera-stream");
    if (camera) {
      camera.hass = this._hass;
      camera.stateObj = this._state(c.camera_entity);
    }
  }

  _displayEnd(entityId) {
    const value = this._value(entityId);
    if (value === "—") return value;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime()) && /[-T:]/.test(value)) {
      return this._escape(new Intl.DateTimeFormat(this._hass?.locale?.language || navigator.language, {
        hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit"
      }).format(date));
    }
    return this._escape(value);
  }

  _updateMedia() {
    const c = this._config;
    const visual = this.shadowRoot.querySelector(".visual");
    if (visual) {
      const printer = visual.querySelector(".printer-image");
      const model = visual.querySelector(".model-image");
      const printerSrc = this._image(c.printer_image);
      const modelSrc = this._entityImage(c.model_image_entity) || this._image(c.model_image);
      if (printer && printerSrc && printer.getAttribute("src") !== printerSrc) printer.setAttribute("src", printerSrc);
      if (model && modelSrc && model.getAttribute("src") !== modelSrc) model.setAttribute("src", modelSrc);
    }
    const ace = this.shadowRoot.querySelector(".ace");
    if (!ace || !c.ace) return;
    const aceImage = this._image(c.ace.image);
    ace.style.setProperty("--ace-image", aceImage ? `url('${aceImage.replaceAll("'", "%27")}')` : "none");
    (c.ace.spools || []).slice(0, c._embeddedFilaments ? 6 : 5).forEach((spool, index) => {
      const slot = ace.querySelector(`[data-spool="${index}"]`);
      if (!slot) return;
      this._refreshSpool(slot, spool, index);
    });
  }

  async _onClick(event) {
    const cameraControl = event.target.closest("[data-camera-control]");
    if (cameraControl) {
      event.preventDefault();
      event.stopPropagation();
      const action = cameraControl.dataset.cameraControl;
      if (action === "fullscreen") {
        const target = this.shadowRoot.querySelector(".visual-wrap");
        if (target?.requestFullscreen) await target.requestFullscreen();
        else if (target?.webkitRequestFullscreen) target.webkitRequestFullscreen();
        return;
      }
      const video = this._cameraVideo();
      if (!video) return;
      if (action === "play") {
        if (video.paused || video.ended) await video.play().catch(() => {});
        else video.pause();
      } else if (action === "mute") {
        video.muted = !video.muted;
      }
      this._syncCameraControls(video);
      return;
    }
    const toggle = event.target.closest("[data-toggle-view]");
    if (toggle) {
      if (!this._canToggleView()) return;
      this._showCamera = !this._showCamera;
      this._render();
      return;
    }
    const moreInfo = event.target.closest("[data-more-info]");
    if (moreInfo?.dataset.moreInfo) {
      this.dispatchEvent(new CustomEvent("hass-more-info", {
        bubbles: true,
        composed: true,
        detail: { entityId: moreInfo.dataset.moreInfo }
      }));
      return;
    }
    const metric = event.target.closest("[data-target-entity]");
    if (metric) {
      this.dispatchEvent(new CustomEvent("hass-more-info", {
        bubbles: true,
        composed: true,
        detail: { entityId: metric.dataset.targetEntity }
      }));
      return;
    }
    const button = event.target.closest("[data-small-action]");
    if (!button) return;
    const config = this._smallButtons()[Number(button.dataset.smallAction)];
    if (!config) return;
    if (config._legacyKey) {
      await this._runAction(config);
      return;
    }
    const entityId = config.entity;
    const domain = entityId?.split(".")[0];
    if (domain === "button") await this._hass?.callService("button", "press", { entity_id: entityId });
    else if (domain === "switch" || domain === "light") await this._hass?.callService("homeassistant", "toggle", { entity_id: entityId });
  }

  async _runAction(config) {
    const action = config.tap_action || config;
    if (action.confirmation) {
      const text = typeof action.confirmation === "object" ? action.confirmation.text : this._t("are_you_sure");
      if (!window.confirm(text || this._t("are_you_sure"))) return;
    }
    const type = action.action || (action.service ? "call-service" : "none");
    if (type === "none") return;
    if (type === "toggle") {
      const entityId = action.entity || config.entity;
      if (entityId) await this._hass.callService("homeassistant", "toggle", { entity_id: entityId });
      return;
    }
    if (type === "more-info") {
      const entityId = action.entity || config.entity;
      if (entityId) this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId } }));
      return;
    }
    if (type === "navigate" && action.navigation_path) {
      history.pushState(null, "", action.navigation_path);
      window.dispatchEvent(new Event("location-changed"));
      return;
    }
    if (type === "url" && action.url_path) {
      window.open(action.url_path, action.new_tab === false ? "_self" : "_blank", "noopener");
      return;
    }
    if (type === "call-service" || type === "perform-action") {
      const serviceName = action.service || action.perform_action;
      if (!serviceName?.includes(".")) return;
      const [domain, service] = serviceName.split(".", 2);
      const data = { ...(action.service_data || action.data || {}) };
      const target = action.target || (action.entity ? { entity_id: action.entity } : undefined);
      await this._hass.callService(domain, service, data, target);
    }
  }

  _onInput(event) {
    const volume = event.target.closest("[data-camera-volume]");
    if (!volume) return;
    event.stopPropagation();
    const video = this._cameraVideo();
    if (!video) return;
    video.volume = Math.min(1, Math.max(0, Number(volume.value)));
    video.muted = video.volume === 0;
    this._syncCameraControls(video);
  }

  static get styles() { return `
    :host { display:block; min-width:0; width:100%; max-width:100%; box-sizing:border-box; --accent:var(--primary-color,#03a9f4); color:var(--primary-text-color,#eee); }
    * { box-sizing:border-box; }
    ha-card { overflow:hidden; padding:18px; }
    header { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; margin-bottom:14px; }
    h2 { font-size:20px; line-height:1.2; margin:0; } header p { color:var(--secondary-text-color); margin:4px 0 0; font-size:13px; }
    .status { cursor:pointer; background:color-mix(in srgb,var(--accent) 18%,transparent); color:var(--accent); border:1px solid color-mix(in srgb,var(--accent) 35%,transparent); border-radius:999px; padding:5px 10px; font:inherit; font-size:11px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; }
    .ace { position:relative; min-height:112px; margin:0 0 12px; padding:12px 16px 10px; border-radius:14px; overflow:hidden; background:var(--ace-image,none) center/cover,var(--ace-color,transparent); border:1px solid rgba(255,255,255,.08); }
    .ace.use-gradient { background:radial-gradient(circle at 50% 55%,rgba(255,255,255,.08),transparent 55%),var(--ace-image,none) center/cover,var(--ace-color,transparent); }
    .ace-title { width:100%; color:var(--secondary-text-color); font-size:11px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; } .ace-title.align-left{text-align:left}.ace-title.align-center{text-align:center}.ace-title.align-right{text-align:right}
    .spools { display:grid; grid-template-columns:repeat(var(--spool-count),minmax(0,76px)); justify-content:center; gap:10px; max-width:440px; margin:8px auto 0; }
    .spool { min-width:0; text-align:center; } .spool img,.spool>span { display:block; width:58px; height:58px; max-width:100%; margin:auto; border-radius:50%; object-fit:contain; filter:drop-shadow(0 5px 6px rgba(0,0,0,.3)); }
    .spool>span { display:grid; place-items:center; border:5px solid rgba(255,255,255,.16); color:var(--secondary-text-color); }
    .spool small { display:block; overflow:hidden; margin-top:3px; color:var(--secondary-text-color); font-size:10px; text-overflow:ellipsis; white-space:nowrap; }
    .spool>.spool-disc{display:block;width:58px;height:58px;max-width:100%;margin:auto;filter:drop-shadow(0 5px 6px rgba(0,0,0,.3))}
    .visual-wrap { position:relative; } .visual { position:relative; display:block; width:100%; height:var(--printer-height); max-height:70vh; margin:0; padding:0; overflow:hidden; cursor:pointer; color:inherit; background:var(--printer-color); border:1px solid rgba(255,255,255,.08); border-radius:16px; } .visual:not([data-toggle-view]) { cursor:default; }
    .printer-gradient .visual { background:radial-gradient(circle at 50% 55%,rgba(255,255,255,.08),transparent 55%),var(--printer-color); }
    .printer-scene,.camera-host { display:block; width:100%; height:100%; } .printer-scene { position:relative; } .camera-host{overflow:hidden}.camera-host ha-camera-stream{display:block;width:100%;height:100%;transform:rotate(var(--camera-rotation)) scale(var(--camera-scale-x),var(--camera-scale-y));transform-origin:center center}
    .camera-controls{position:absolute;z-index:4;bottom:10px;left:50%;display:flex;align-items:center;gap:5px;max-width:calc(100% - 120px);padding:5px;border:1px solid rgba(255,255,255,.1);border-radius:12px;background:rgba(0,0,0,.68);box-shadow:0 3px 12px rgba(0,0,0,.3);backdrop-filter:blur(8px);transform:translateX(-50%)}.camera-controls button{display:grid;flex:0 0 34px;width:34px;height:34px;padding:0;color:#fff;place-items:center;cursor:pointer;background:transparent;border:0;border-radius:8px}.camera-controls button:hover{background:rgba(255,255,255,.14)}.camera-controls ha-icon{width:20px;height:20px}.camera-controls input[type="range"]{width:82px;min-width:48px;height:34px;margin:0;padding:0;accent-color:var(--accent)}.visual-wrap:fullscreen{display:grid;width:100vw;height:100vh;background:#000;place-items:center}.visual-wrap:fullscreen .visual{width:100%;height:100%;max-height:none;border:0;border-radius:0}.visual-wrap:fullscreen .camera-controls{bottom:18px}
    .printer-image { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
    .model-image.unavailable { display:none; }
    .model-image { position:absolute; left:50%; top:var(--model-top); width:var(--model-size); height:var(--model-size); object-fit:contain; transform:translateX(-50%); filter:drop-shadow(0 8px 7px rgba(0,0,0,.5)); }
    .image-placeholder { display:grid; place-content:center; height:100%; gap:8px; color:var(--secondary-text-color); } .image-placeholder ha-icon { width:52px;height:52px;margin:auto; }
    .visual-actions { position:absolute; right:10px; bottom:10px; left:10px; display:flex; justify-content:flex-end; align-items:center; gap:7px; pointer-events:none; } .visual-actions>*{pointer-events:auto}.view-hint { display:grid; flex:0 0 42px; width:42px; height:42px; padding:0; color:inherit; place-items:center; cursor:pointer; border:1px solid rgba(255,255,255,.12); border-radius:12px; background:rgba(0,0,0,.62); backdrop-filter:blur(8px); }
    .job { padding:18px 2px 14px; } .job-line { display:flex; justify-content:space-between; gap:12px; margin-bottom:9px; } .job-line strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .job-line b { color:var(--accent); }
    .progress { height:8px; overflow:hidden; background:rgba(127,127,127,.16); border-radius:999px; } .progress i { display:block; height:100%; background:linear-gradient(90deg,var(--progress-color),color-mix(in srgb,var(--progress-color) 65%,white)); border-radius:inherit; transition:width .35s ease; }
    .details { display:grid; grid-template-columns:repeat(var(--info-count),minmax(0,1fr)); justify-content:center; gap:10px; max-width:calc(var(--info-count) * 25%); margin:14px auto 0; text-align:center; } .info-entry { display:flex; min-width:0; padding:0; align-items:center; justify-content:center; flex-direction:column; gap:4px; cursor:pointer; color:inherit; font:inherit; background:none; border:0; } .info-icon{width:18px;height:18px;color:var(--secondary-text-color)}.info-copy{display:block;min-width:0}.details .info-copy>span,.target { display:block; overflow:hidden; color:var(--secondary-text-color); font-size:10px; text-overflow:ellipsis; text-transform:uppercase; white-space:nowrap; } .details strong { display:block; margin-top:3px; font-size:13px; }.infos-horizontal .info-entry{flex-direction:row;gap:7px}.infos-text-only .info-icon{display:none}
    .metrics { display:grid; grid-template-columns:repeat(var(--button-count),1fr); gap:8px; padding:14px 0; border-top:1px solid rgba(255,255,255,.08); }
    .metric { min-width:0; padding:11px; text-align:center; color:inherit; font:inherit; background:rgba(127,127,127,.09); border:1px solid transparent; border-radius:12px; } .metric[data-target-entity] { cursor:pointer; } .metric[data-target-entity]:hover { background:color-mix(in srgb,var(--accent) 12%,rgba(127,127,127,.09)); border-color:color-mix(in srgb,var(--accent) 25%,transparent); } .metric-main{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:5px}.metric-icon{width:21px;height:21px;color:var(--secondary-text-color)}.metric-copy{display:block;min-width:0}.metric-label{display:block;overflow:hidden;color:var(--secondary-text-color);font-size:11px;text-overflow:ellipsis;white-space:nowrap}.metric-value { margin:3px 0; font-size:20px; font-weight:700; } .unit { font-size:.65em;color:var(--secondary-text-color); } .target { text-transform:none; } .missing { opacity:.65; }.large-buttons-horizontal .metric-main{flex-direction:row;gap:8px}.large-buttons-text-only .metric-icon{display:none}
    footer { display:grid; grid-template-columns:repeat(var(--button-count),1fr); gap:8px; padding-top:3px; } .action { display:flex; min-width:0; min-height:48px; flex-direction:column; align-items:center; justify-content:center; gap:3px; cursor:pointer; color:var(--primary-text-color); background:rgba(127,127,127,.09); border:1px solid rgba(255,255,255,.06); border-radius:12px; } .action:hover { background:color-mix(in srgb,var(--accent) 16%,rgba(255,255,255,.06)); } .action ha-icon { width:21px;height:21px; } .action span { overflow:hidden; max-width:100%; font-size:10px; text-overflow:ellipsis; } .normal.small-buttons-horizontal .action{flex-direction:row;gap:7px}.normal.small-buttons-text-only .action ha-icon{display:none}
    .compact .visual{height:calc(var(--printer-height) * .7)}.compact .ace-compact{position:absolute;z-index:2;top:50%;left:10px;width:48px;min-height:0;margin:0;padding:0;overflow:visible;transform:translateY(-50%);background:none;border:0}.compact .ace-compact .spools{display:flex;max-width:none;margin:0;flex-direction:column;gap:6px}.compact .ace-compact .spool{display:grid;width:48px;min-height:42px;padding:6px 2px 3px;place-items:center;border:1px solid rgba(255,255,255,.08);border-radius:10px;background:rgba(0,0,0,.62);backdrop-filter:blur(8px)}.compact .ace-compact .spool img,.compact .ace-compact .spool>span{width:25px;height:25px}.compact .ace-compact .spool small{max-width:43px;margin-top:1px;color:#ddd;font-size:7px}.compact .visual-actions{top:50%;right:10px;bottom:auto;left:auto;flex-direction:column;justify-content:center;gap:6px;transform:translateY(-50%)}.compact .visual-actions .action,.compact .view-hint{flex:0 0 42px;width:42px;min-width:42px;min-height:42px;height:42px;padding:0;border:1px solid rgba(255,255,255,.08);border-radius:12px;background:rgba(0,0,0,.62);backdrop-filter:blur(8px)}.compact .visual-actions .action ha-icon,.compact .view-hint ha-icon{width:21px;height:21px}.compact .visual-actions .action span{display:none}.compact .metric{padding:8px 10px}.compact .metric-value{font-size:20px}.compact .target{margin-top:4px}
    .compact .ace-compact.five-spools{width:44px}.compact .ace-compact.five-spools .spools{gap:4px}.compact .ace-compact.five-spools .spool{width:44px;min-height:36px;padding:4px 2px 2px}.compact .ace-compact.five-spools .spool img,.compact .ace-compact.five-spools .spool>span{width:21px;height:21px}.compact .ace-compact.five-spools .spool small{max-width:39px;font-size:6px}
    @media(max-width:460px){ ha-card{padding:13px}.spools{gap:5px;grid-template-columns:repeat(var(--spool-count),minmax(0,54px))}.normal .spool img,.normal .spool>span{width:48px;height:48px}.metric{padding:9px 5px}.metric-value{font-size:17px}.metrics{grid-template-columns:repeat(2,1fr)}.camera-controls{max-width:calc(100% - 76px)}.camera-controls input[type="range"]{width:58px} }
  `; }
}

class ThreeDPrinterCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._activeTab = "general";
    this._onChange = (event) => this._handleChange(event);
    this._onInput = (event) => this._handleInput(event);
    this._onValueChanged = (event) => this._handleSelector(event);
    this._onClick = (event) => this._handleClick(event);
  }

  setConfig(config) {
    const incoming = JSON.parse(JSON.stringify(config || {}));
    if (this._config && JSON.stringify(incoming) === JSON.stringify(this._config)) return;
    this._config = incoming;
    if (!Array.isArray(this._config.large_buttons) && this._config.metrics) {
      this._config.large_buttons = ["nozzle", "bed", "fan"].map((key) => this._config.metrics[key]).filter(Boolean).map((item) => ({
        label: item.label, icon: item.icon, entity: item.entity, unit: item.unit,
        secondary_entity: item.target_entity, secondary_label: item.target_label, secondary_unit: item.target_unit
      }));
    }
    if (!Array.isArray(this._config.small_buttons) && this._config.actions) {
      this._config.small_buttons = Object.values(this._config.actions).map((item) => {
        const action = item.tap_action || item;
        const targetEntity = action.entity || action.target?.entity_id;
        return { label: item.label, icon: item.icon, entity: Array.isArray(targetEntity) ? targetEntity[0] : targetEntity };
      }).filter((item) => item.entity);
    }
    if (!Array.isArray(this._config.infos)) {
      const labels = this._config.detail_labels || {};
      const infos = [];
      if (this._config.layer_current_entity) infos.push({ label: labels.layer || "Layer", entity: this._config.layer_current_entity, secondary_entity: this._config.layer_total_entity, separator: " / " });
      if (this._config.elapsed_time_entity) infos.push({ label: labels.elapsed || "Elapsed", entity: this._config.elapsed_time_entity, format: "time" });
      if (this._config.remaining_time_entity) infos.push({ label: labels.remaining || "Remaining", entity: this._config.remaining_time_entity, format: "time" });
      if (this._config.estimated_end_entity || this._config.total_time_entity) infos.push({ label: labels.estimated_end || "Estimated end", entity: this._config.estimated_end_entity || this._config.total_time_entity, format: "end" });
      if (infos.length) this._config.infos = infos.slice(0, 4);
    }
    if (Array.isArray(this._config.infos)) this._config.infos = this._config.infos.slice(0, 4).map((info) => ({ label: info.label, entity: info.entity, icon: info.icon, format: info.format, secondary_entity: info.secondary_entity, separator: info.separator }));
    this._render();
  }

  set hass(hass) {
    const oldLanguage = this._hass?.locale?.language;
    this._hass = hass;
    if (this._config && oldLanguage !== hass?.locale?.language) this._render();
    else this.shadowRoot?.querySelectorAll("ha-selector").forEach((selector) => { selector.hass = hass; });
  }

  connectedCallback() {
    this.shadowRoot.addEventListener("change", this._onChange);
    this.shadowRoot.addEventListener("input", this._onInput);
    this.shadowRoot.addEventListener("value-changed", this._onValueChanged);
    this.shadowRoot.addEventListener("click", this._onClick);
    this._render();
  }

  disconnectedCallback() {
    this.shadowRoot.removeEventListener("change", this._onChange);
    this.shadowRoot.removeEventListener("input", this._onInput);
    this.shadowRoot.removeEventListener("value-changed", this._onValueChanged);
    this.shadowRoot.removeEventListener("click", this._onClick);
  }

  _escape(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  _t(key) {
    const language = (this._hass?.locale?.language || "en").toLowerCase().split("-")[0];
    return (TRANSLATIONS[language] || TRANSLATIONS.en)[key] || TRANSLATIONS.en[key] || key;
  }

  _get(path, fallback = "") {
    let value = this._config;
    for (const key of path) value = value?.[key];
    return value ?? fallback;
  }

  _set(path, value) {
    const next = JSON.parse(JSON.stringify(this._config || {}));
    let target = next;
    path.slice(0, -1).forEach((key, index) => {
      const following = path[index + 1];
      if (target[key] == null) target[key] = typeof following === "number" ? [] : {};
      target = target[key];
    });
    if (value === "" || value == null) delete target[path.at(-1)];
    else target[path.at(-1)] = value;
    this._config = next;
    this.dispatchEvent(new CustomEvent("config-changed", { bubbles: true, composed: true, detail: { config: next } }));
  }

  _path(path) {
    return this._escape(JSON.stringify(path));
  }

  _input(label, path, type = "text", options = "") {
    const value = this._get(path);
    return `<label><span>${label}</span><input type="${type}" data-path="${this._path(path)}" value="${this._escape(value)}" ${options}></label>`;
  }

  _selector(label, path, selector) {
    const clearable = selector.entity || selector.icon;
    return `<div class="selector"><span class="field-heading"><span>${label}</span>${clearable ? `<button type="button" class="clear" data-clear-path="${this._path(path)}">${this._t("clear")}</button>` : ""}</span><ha-selector data-path="${this._path(path)}" data-selector="${this._escape(JSON.stringify(selector))}"></ha-selector></div>`;
  }

  _range(label, path, value, min = 1, max = 100) {
    return `<label class="range"><span class="field-heading"><span>${label}</span><output>${value}%</output></span><input type="range" data-path="${this._path(path)}" value="${value}" min="${min}" max="${max}" step="1"></label>`;
  }

  _colorField(label, path, fallback = "#03a9f4") {
    const value = this._get(path, "");
    const color = /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
    return `<label><span class="field-heading"><span>${label}</span>${value ? `<button type="button" class="clear" data-clear-path="${this._path(path)}">${this._t("clear")}</button>` : ""}</span><input type="color" data-path="${this._path(path)}" value="${color}"></label>`;
  }

  _layoutSelect(path) {
    const value = this._get(path, "vertical");
    return `<label><span>${this._t("icon_position")}</span><select data-path="${this._path(path)}"><option value="vertical" ${!["horizontal", "text-only"].includes(value) ? "selected" : ""}>${this._t("icon_above")}</option><option value="horizontal" ${value === "horizontal" ? "selected" : ""}>${this._t("icon_left")}</option><option value="text-only" ${value === "text-only" ? "selected" : ""}>${this._t("hide_icon")}</option></select></label>`;
  }

  _imageField(label, path) {
    return `<div class="image-field">${this._input(label, path)}${this._selector(this._t("upload_image"), path, { media: { accept: ["image/*"], clearable: true, image_upload: true, hide_content_type: true } }).replace("<ha-selector ", "<ha-selector data-image-selector=\"true\" ")}</div>`;
  }

  _toggle(name, title) {
    return this._boolean(["sections", name], title);
  }

  _boolean(path, title, defaultValue = true) {
    const enabled = this._get(path, defaultValue) !== false;
    return `<label class="toggle"><span>${title}</span><input type="checkbox" data-path="${this._path(path)}" ${enabled ? "checked" : ""}></label>`;
  }

  _spoolEditor(spool, index) {
    return `<div class="item"><div class="item-head"><b>${this._t("spool")} ${index + 1}</b><button type="button" class="remove" data-remove-spool="${index}" title="${this._t("remove_spool")}"><ha-icon icon="mdi:minus"></ha-icon></button></div><div class="grid">
      ${this._input(this._t("label"), ["ace", "spools", index, "label"])}
      ${this._selector(this._t("spool_entity"), ["ace", "spools", index, "entity"], { entity: {} })}
      ${this._imageField(this._t("static_spool_image"), ["ace", "spools", index, "image"])}
    </div></div>`;
  }

  _largeButtonEditor(button, index) {
    return `<div class="item"><div class="item-head"><b>${this._t("large_button")} ${index + 1}</b><button type="button" class="remove" data-remove-large="${index}" title="${this._t("remove_button")}"><ha-icon icon="mdi:minus"></ha-icon></button></div><div class="grid">
      ${this._input(this._t("label"), ["large_buttons", index, "label"])}
      ${this._selector(this._t("icon"), ["large_buttons", index, "icon"], { icon: {} })}
      ${this._selector(this._t("main_value"), ["large_buttons", index, "entity"], { entity: { domain: "sensor" } })}
      ${this._input(this._t("main_unit"), ["large_buttons", index, "unit"])}
      ${this._selector(this._t("secondary_entity"), ["large_buttons", index, "secondary_entity"], { entity: {} })}
      ${this._input(this._t("secondary_label"), ["large_buttons", index, "secondary_label"])}
      ${this._input(this._t("secondary_unit"), ["large_buttons", index, "secondary_unit"])}
    </div></div>`;
  }

  _smallButtonEditor(button, index) {
    return `<div class="item"><div class="item-head"><b>${this._t("small_button")} ${index + 1}</b><button type="button" class="remove" data-remove-small="${index}" title="${this._t("remove_button")}"><ha-icon icon="mdi:minus"></ha-icon></button></div><div class="grid">
      ${this._input(this._t("label"), ["small_buttons", index, "label"])}
      ${this._selector(this._t("icon"), ["small_buttons", index, "icon"], { icon: {} })}
      ${this._selector(this._t("action_entity"), ["small_buttons", index, "entity"], { entity: { domain: ["button", "switch", "light"] } })}
    </div></div>`;
  }

  _infoEditor(info, index) {
    return `<div class="item"><div class="item-head"><b>${this._t("info")} ${index + 1}</b><button type="button" class="remove" data-remove-info="${index}" title="${this._t("remove_info")}"><ha-icon icon="mdi:minus"></ha-icon></button></div><div class="grid">
      ${this._input(this._t("label"), ["infos", index, "label"])}
      ${this._selector(this._t("icon"), ["infos", index, "icon"], { icon: {} })}
      ${this._selector(this._t("info_entity"), ["infos", index, "entity"], { entity: {} })}
    </div></div>`;
  }

  _render() {
    if (!this.shadowRoot || !this._config) return;
    const scrollPositions = [];
    for (let node = this; node; ) {
      if (node.scrollTop) scrollPositions.push([node, node.scrollTop]);
      const root = node.getRootNode?.();
      node = node.parentElement || root?.host;
    }
    const ace = this._config.ace || {};
    const spools = (ace.spools || []).slice(0, 5);
    const infos = Array.isArray(this._config.infos) ? this._config.infos.slice(0, 4) : [];
    const largeButtons = Array.isArray(this._config.large_buttons) ? this._config.large_buttons.slice(0, 4) : [];
    const smallButtons = Array.isArray(this._config.small_buttons) ? this._config.small_buttons : [];
    const rawModelSize = this._get(["model_size"], 30);
    const modelScale = rawModelSize === "medium" ? 65 : rawModelSize === "large" ? 100 : rawModelSize === "small" ? 30 : Math.min(100, Math.max(1, Number(rawModelSize) || 30));
    const modelPosition = Math.min(100, Math.max(0, Number(this._get(["model_position"], 50))));
    const tabs = [
      ["general", this._t("general")], ["filaments", this._t("filaments")], ["printer", this._t("printer")],
      ["progress", this._t("progress_tab")], ["large", this._t("large_tab")], ["small", this._t("small_tab")]
    ];
    const tab = tabs.some(([key]) => key === this._activeTab) ? this._activeTab : "general";
    let content = "";
    if (tab === "general") content = `<section class="panel"><h3>${this._t("general")}</h3>${this._toggle("header", this._t("header"))}<div class="grid">${this._input(this._t("title"), ["name"])}${this._input(this._t("subtitle"), ["subtitle"])}<label><span>${this._t("design")}</span><select data-path="${this._path(["design"])}"><option value="normal" ${this._get(["design"], "normal") === "normal" ? "selected" : ""}>${this._t("normal")}</option><option value="compact" ${this._get(["design"]) === "compact" ? "selected" : ""}>${this._t("compact")}</option></select></label>${this._selector(this._t("status_entity"), ["status_entity"], { entity: {} })}</div></section>`;
    else if (tab === "filaments") content = `<section class="panel">${this._toggle("multi_filament", this._t("multi_filament"))}<div class="grid">${this._input(this._t("title"), ["ace", "label"])}<label><span>${this._t("title_alignment")}</span><select data-path="${this._path(["ace", "title_alignment"])}"><option value="left" ${ace.title_alignment !== "center" && ace.title_alignment !== "right" ? "selected" : ""}>${this._t("left")}</option><option value="center" ${ace.title_alignment === "center" ? "selected" : ""}>${this._t("center")}</option><option value="right" ${ace.title_alignment === "right" ? "selected" : ""}>${this._t("right")}</option></select></label>${this._imageField(this._t("background_image"), ["ace", "image"])}${this._colorField(this._t("background_color"), ["ace", "background_color"], "#20242a")}${this._boolean(["ace", "use_gradient"], this._t("use_gradient"))}</div>${spools.map((spool, index) => this._spoolEditor(spool, index)).join("")}${spools.length < 5 ? `<button type="button" class="add" data-add-spool><ha-icon icon="mdi:plus"></ha-icon>${this._t("add_spool")}</button>` : ""}</section>`;
    else if (tab === "printer") content = `<section class="panel">${this._toggle("printer", this._t("printer"))}<div class="grid">${this._imageField(this._t("printer_image"), ["printer_image"])}${this._colorField(this._t("background_color"), ["printer_background_color"], "#101113")}${this._boolean(["printer_use_gradient"], this._t("use_gradient"))}${this._selector(this._t("model_entity"), ["model_image_entity"], { entity: { domain: "image" } })}${this._imageField(this._t("model_image"), ["model_image"])}${this._range(this._t("model_size"), ["model_size"], modelScale)}${this._range(this._t("model_position"), ["model_position"], modelPosition, 0, 100)}${this._selector(this._t("camera"), ["camera_entity"], { entity: { domain: "camera" } })}${this._input(this._t("camera_rotation"), ["camera_rotation"], "number", 'step="1"')}${this._input(this._t("camera_zoom"), ["camera_zoom"], "number", 'min="1" max="500" step="1"')}<label><span>${this._t("camera_mirror")}</span><select data-path="${this._path(["camera_mirror"])}"><option value="none" ${!["horizontal", "vertical"].includes(this._get(["camera_mirror"])) ? "selected" : ""}>${this._t("mirror_none")}</option><option value="horizontal" ${this._get(["camera_mirror"]) === "horizontal" ? "selected" : ""}>${this._t("mirror_horizontal")}</option><option value="vertical" ${this._get(["camera_mirror"]) === "vertical" ? "selected" : ""}>${this._t("mirror_vertical")}</option></select></label><label><span>${this._t("camera_controls")}</span><select data-path="${this._path(["camera_controls"])}"><option value="native" ${!["adaptive", "disabled"].includes(this._get(["camera_controls"])) ? "selected" : ""}>${this._t("controls_native")}</option><option value="adaptive" ${this._get(["camera_controls"]) === "adaptive" ? "selected" : ""}>${this._t("controls_adaptive")}</option><option value="disabled" ${this._get(["camera_controls"]) === "disabled" ? "selected" : ""}>${this._t("controls_disabled")}</option></select></label>${this._input(this._t("height"), ["printer_height"], "number", 'min="160" max="900" step="10"')}</div><p class="hint">${this._t("compact_height_hint")}</p></section>`;
    else if (tab === "progress") content = `<section class="panel">${this._toggle("progress", this._t("progress"))}<div class="grid">${this._selector(this._t("filename"), ["filename_entity"], { entity: {} })}${this._selector(this._t("progress_entity"), ["progress_entity"], { entity: {} })}${this._colorField(this._t("progress_color"), ["progress_color"])}${this._layoutSelect(["info_layout"])}</div>${infos.map((info, index) => this._infoEditor(info, index)).join("")}${infos.length < 4 ? `<button type="button" class="add" data-add-info><ha-icon icon="mdi:plus"></ha-icon>${this._t("add_info")}</button>` : ""}</section>`;
    else if (tab === "large") content = `<section class="panel">${this._toggle("large_buttons", this._t("large_bar"))}<div class="grid">${this._layoutSelect(["large_button_layout"])}</div><p class="hint">${this._t("large_hint")}</p>${largeButtons.map((button, index) => this._largeButtonEditor(button, index)).join("")}${largeButtons.length < 4 ? `<button type="button" class="add" data-add-large><ha-icon icon="mdi:plus"></ha-icon>${this._t("add_button")}</button>` : ""}</section>`;
    else content = `<section class="panel">${this._toggle("small_buttons", this._t("small_bar"))}<div class="grid"><label><span>${this._t("button_layout")}</span><select data-path="${this._path(["small_button_layout"])}"><option value="vertical" ${!["horizontal", "text-only"].includes(this._get(["small_button_layout"])) ? "selected" : ""}>${this._t("icon_above")}</option><option value="horizontal" ${this._get(["small_button_layout"]) === "horizontal" ? "selected" : ""}>${this._t("icon_left")}</option><option value="text-only" ${this._get(["small_button_layout"]) === "text-only" ? "selected" : ""}>${this._t("hide_icon")}</option></select></label></div><p class="hint">${this._t("small_hint")}</p>${smallButtons.map((button, index) => this._smallButtonEditor(button, index)).join("")}<button type="button" class="add" data-add-small><ha-icon icon="mdi:plus"></ha-icon>${this._t("add_button")}</button></section>`;
    this.shadowRoot.innerHTML = `<style>
      :host{display:block;max-width:100%;container-type:inline-size;color:var(--primary-text-color);font-family:var(--paper-font-body1_-_font-family,inherit)}*{box-sizing:border-box;min-width:0}.editor{display:grid;max-width:100%;gap:12px;padding:4px 0 16px;overflow:hidden}.tabs{display:flex;max-width:100%;gap:3px;overflow-x:auto;border-bottom:1px solid var(--divider-color);scrollbar-width:thin}.tab{flex:0 0 auto;padding:10px 12px;color:var(--secondary-text-color);font:inherit;font-size:12px;font-weight:600;cursor:pointer;background:none;border:0;border-bottom:2px solid transparent}.tab[aria-selected="true"]{color:var(--primary-color);border-bottom-color:var(--primary-color)}.panel{max-width:100%;padding:12px;border:1px solid var(--divider-color);border-radius:12px;background:var(--card-background-color)}.panel>h3{margin:0 0 12px;font-size:16px}.toggle{display:flex;align-items:center;justify-content:space-between;font-weight:700}.toggle input{width:20px;height:20px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px}label:not(.toggle),.selector,.image-field{display:grid;max-width:100%;align-content:start;gap:6px;min-width:0}label>span{overflow:hidden;color:var(--secondary-text-color);font-size:12px;text-overflow:ellipsis;white-space:nowrap}.field-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}.field-heading>span{overflow:hidden;text-overflow:ellipsis}.clear{padding:0;color:var(--primary-color);font:inherit;font-size:11px;cursor:pointer;background:none;border:0}.range output{color:var(--primary-text-color);font-weight:700}ha-selector{display:block;width:100%;max-width:100%;min-width:0;overflow:hidden}input,select{width:100%;max-width:100%;min-height:42px;padding:8px 10px;color:var(--primary-text-color);background:transparent;border:1px solid var(--divider-color);border-radius:8px;font:inherit}input[type="range"]{padding:0;border:0}.image-field{grid-column:1/-1;padding:8px;border:1px solid var(--divider-color);border-radius:8px}.item{max-width:100%;margin-top:12px;padding:10px;overflow:hidden;border:1px solid var(--divider-color);border-radius:10px}.item-head{display:flex;align-items:center;justify-content:space-between}.remove,.add{display:inline-grid;place-items:center;min-width:36px;height:36px;padding:0 10px;color:var(--primary-text-color);cursor:pointer;background:var(--secondary-background-color);border:0;border-radius:8px}.add{display:flex;gap:6px;margin-top:12px}.remove ha-icon,.add ha-icon{width:20px;height:20px}.hint{margin:8px 0 0;color:var(--secondary-text-color);font-size:12px;line-height:1.4}@container(max-width:560px){.grid{grid-template-columns:1fr}}@media(max-width:700px){.grid{grid-template-columns:1fr}}
    </style><div class="editor"><nav class="tabs" role="tablist">${tabs.map(([key, label]) => `<button type="button" class="tab" role="tab" data-editor-tab="${key}" aria-selected="${tab === key}">${label}</button>`).join("")}</nav>${content}</div>`;
    this.shadowRoot.querySelectorAll("ha-selector").forEach((element) => {
      const path = JSON.parse(element.dataset.path);
      element.hass = this._hass;
      element.selector = JSON.parse(element.dataset.selector);
      element.value = element.hasAttribute("data-image-selector") ? undefined : this._get(path, undefined);
    });
    const restoreScroll = () => scrollPositions.forEach(([node, top]) => { node.scrollTop = top; });
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(restoreScroll);
    else restoreScroll();
  }

  _handleChange(event) {
    const field = event.target.closest("[data-path]");
    if (!field || field.localName === "ha-selector") return;
    if (field.type === "range") return;
    const path = JSON.parse(field.dataset.path);
    const value = field.type === "checkbox" ? field.checked : field.type === "number" ? (field.value === "" ? "" : Number(field.value)) : field.value;
    this._set(path, value);
  }

  _handleInput(event) {
    const field = event.target.closest('input[type="range"][data-path]');
    if (!field) return;
    field.closest("label")?.querySelector("output")?.replaceChildren(`${field.value}%`);
    this._set(JSON.parse(field.dataset.path), Number(field.value));
  }

  _handleSelector(event) {
    const field = event.target.closest("ha-selector[data-path]");
    if (!field) return;
    event.stopPropagation();
    const path = JSON.parse(field.dataset.path);
    if (field.hasAttribute("data-image-selector")) {
      const value = event.detail?.value;
      const mediaId = value?.media_content_id || "";
      let imagePath = value?.metadata?.thumbnail || mediaId;
      const uploadPrefix = "media-source://image_upload/";
      if (mediaId.startsWith(uploadPrefix)) imagePath = `/api/image/serve/${mediaId.slice(uploadPrefix.length)}/original`;
      this._set(path, imagePath);
      const pathKey = JSON.stringify(path);
      const textField = [...this.shadowRoot.querySelectorAll("input[data-path]")].find((input) => input.dataset.path === pathKey);
      if (textField) textField.value = imagePath || "";
      return;
    }
    const value = event.detail?.value;
    const iconPath = path.length === 3 && ["large_buttons", "infos"].includes(path[0]) && path[2] === "entity"
      ? [path[0], path[1], "icon"]
      : null;
    const shouldPrefillIcon = iconPath && !this._get(iconPath, "");
    this._set(path, value);
    const entityIcon = shouldPrefillIcon && value ? this._hass?.states?.[value]?.attributes?.icon : "";
    if (entityIcon) {
      this._set(iconPath, entityIcon);
      this._render();
    }
  }

  _handleClick(event) {
    const action = event.target.closest("button");
    if (!action) return;
    if (action.dataset.editorTab) {
      this._activeTab = action.dataset.editorTab;
      this._render();
      return;
    }
    if (action.dataset.clearPath) {
      this._set(JSON.parse(action.dataset.clearPath), "");
      this._render();
      return;
    }
    const next = JSON.parse(JSON.stringify(this._config || {}));
    if (action.hasAttribute("data-add-spool")) {
      next.ace ||= {}; next.ace.spools ||= []; if (next.ace.spools.length < 5) next.ace.spools.push({});
    } else if (action.dataset.removeSpool !== undefined) next.ace.spools.splice(Number(action.dataset.removeSpool), 1);
    else if (action.hasAttribute("data-add-info")) { next.infos ||= []; if (next.infos.length < 4) next.infos.push({}); }
    else if (action.dataset.removeInfo !== undefined) next.infos.splice(Number(action.dataset.removeInfo), 1);
    else if (action.hasAttribute("data-add-large")) { next.large_buttons ||= []; if (next.large_buttons.length < 4) next.large_buttons.push({}); }
    else if (action.dataset.removeLarge !== undefined) next.large_buttons.splice(Number(action.dataset.removeLarge), 1);
    else if (action.hasAttribute("data-add-small")) { next.small_buttons ||= []; next.small_buttons.push({ icon: "mdi:gesture-tap-button" }); }
    else if (action.dataset.removeSmall !== undefined) next.small_buttons.splice(Number(action.dataset.removeSmall), 1);
    else return;
    this._config = next;
    this.dispatchEvent(new CustomEvent("config-changed", { bubbles: true, composed: true, detail: { config: next } }));
    this._render();
  }
}

Object.assign(TRANSLATIONS.en, {
  separate_entities: "Separate entities", single_entity: "Single entity", filament_color: "Filament color", filament_type: "Filament type",
  add_slider: "Add slider", remove_slider: "Remove slider", slider_color: "Slider color", slider_subtitle: "Subtitle", slider_subtitle_hint: "Use {value} for the live value, or leave empty to hide the subtitle.", unknown_value: "Unknown", slider_position: "Slider position", slider_bottom: "Bottom", slider_right: "Right", slider_right_hint: "Right-hand sliders support one slider per row. Remove additional sliders to select this layout.", line_break: "Use line break",
  add_widget: "Add Widget", widget: "Widget", buttons: "Buttons", infos: "Information", enabled: "Enabled", move_up: "Move up", move_down: "Move down", drag: "Drag to reorder", remove_widget: "Remove widget", duplicate: "Duplicate widget",
  show_filaments: "Show Filaments", show_controls: "Show Controls", use_effect: "Use effect", effect_entity: "Model progress entity (%)", effect_hint: "Reveals the model from bottom to top. Missing progress shows the full model.",
  slider: "Slider", slider_entity: "Controllable entity", slider_hint: "Select a number or input_number entity. Range and step follow its attributes.", format: "Value format", format_default: "Home Assistant default", format_time: "Duration (h:mm:ss)", format_end: "Date and time", secondary_info: "Second entity (optional)", separator: "Separator", start_view: "Start view", view_printer: "Printer / model", view_camera: "Live camera", style: "Button style", no_widgets: "No widgets yet. Add your first widget above.", unknown_widget: "Unsupported widget type", service_error: "Could not set the value. Please try again.", entity_unavailable: "Entity unavailable", editor_note: "Each widget fills one row. Expand to configure; drag the handle to reorder.", optional: "Optional", legacy_action: "Custom YAML action preserved. Selecting an entity replaces it.",
  info_layer: "Layer", info_elapsed: "Elapsed", info_remaining: "Remaining", info_estimated_end: "Estimated end",
});
Object.assign(TRANSLATIONS.de, {
  separate_entities: "Separate Entitäten", single_entity: "Einzelne Entität", filament_color: "Filament-Farbe", filament_type: "Filament-Typ",
  add_slider: "Slider hinzufügen", remove_slider: "Slider entfernen", slider_color: "Slider-Farbe", slider_subtitle: "Untertitel", slider_subtitle_hint: "Mit {value} den aktuellen Wert anzeigen; leer lassen zum Ausblenden.", unknown_value: "Unbekannt", slider_position: "Slider-Position", slider_bottom: "Unten", slider_right: "Rechts", slider_right_hint: "Bei Position Rechts ist ein Slider pro Reihe möglich. Entferne weitere Slider, um diese Ansicht auszuwählen.", line_break: "Zeilensprung verwenden",
  add_widget: "Widget hinzufügen", widget: "Widget", buttons: "Buttons", infos: "Infos", enabled: "Aktiviert", move_up: "Nach oben", move_down: "Nach unten", drag: "Zum Sortieren ziehen", remove_widget: "Widget entfernen", duplicate: "Widget duplizieren",
  show_filaments: "Filamente anzeigen", show_controls: "Controls anzeigen", use_effect: "Effekt verwenden", effect_entity: "Modell-Fortschrittsentität (%)", effect_hint: "Deckt das Modell von unten nach oben auf. Ohne verfügbaren Fortschritt bleibt das Modell vollständig sichtbar.",
  slider: "Slider", slider_entity: "Steuerbare Entität", slider_hint: "Wähle eine number- oder input_number-Entität. Grenzen und Schrittweite werden aus der Entität übernommen.", format: "Wertformat", format_default: "Home-Assistant-Standard", format_time: "Dauer (h:mm:ss)", format_end: "Datum und Uhrzeit", secondary_info: "Zweite Entität (optional)", separator: "Trennzeichen", start_view: "Startansicht", view_printer: "Drucker / Modell", view_camera: "Live-Kamera", style: "Button-Stil", no_widgets: "Noch keine Widgets. Füge oben dein erstes Widget hinzu.", unknown_widget: "Unbekannter Widget-Typ", service_error: "Wert konnte nicht gesetzt werden. Bitte erneut versuchen.", entity_unavailable: "Entität nicht verfügbar", editor_note: "Jedes Widget belegt eine Reihe. Zum Konfigurieren aufklappen; am Griff die Reihenfolge ändern.", optional: "Optional", legacy_action: "Eigene YAML-Aktion erhalten. Die Auswahl einer Entität ersetzt sie.",
  info_layer: "Schicht", info_elapsed: "Vergangen", info_remaining: "Verbleibend", info_estimated_end: "Ende",
});
Object.assign(TRANSLATIONS.it, {
  separate_entities: "Entità separate", single_entity: "Entità unica", filament_color: "Colore del filamento", filament_type: "Tipo di filamento",
  add_slider: "Aggiungi cursore", remove_slider: "Rimuovi cursore", slider_color: "Colore del cursore", slider_subtitle: "Sottotitolo", slider_subtitle_hint: "Usa {value} per il valore attuale, o lascia vuoto per nascondere il sottotitolo.", unknown_value: "Sconosciuto", slider_position: "Posizione del cursore", slider_bottom: "In basso", slider_right: "A destra", slider_right_hint: "Con la posizione a destra è possibile un solo cursore per riga. Rimuovi gli altri cursori per scegliere questa disposizione.", line_break: "A capo",
  add_widget: "Aggiungi widget", widget: "Widget", buttons: "Pulsanti", infos: "Informazioni", enabled: "Attivo", move_up: "Sposta su", move_down: "Sposta giù", drag: "Trascina per riordinare", remove_widget: "Rimuovi widget", duplicate: "Duplica widget",
  show_filaments: "Mostra filamenti", show_controls: "Mostra controlli", use_effect: "Usa effetto", effect_entity: "Entità di avanzamento del modello (%)", effect_hint: "Mostra il modello dal basso verso l'alto. Senza avanzamento il modello resta visibile per intero.",
  slider: "Cursore", slider_entity: "Entità da controllare", slider_hint: "Scegli un'entità number o input_number. Intervallo e passo seguono i suoi attributi.", format: "Formato del valore", format_default: "Predefinito di Home Assistant", format_time: "Durata (h:mm:ss)", format_end: "Data e ora", secondary_info: "Seconda entità (facoltativa)", separator: "Separatore", start_view: "Vista iniziale", view_printer: "Stampante / modello", view_camera: "Telecamera dal vivo", style: "Stile dei pulsanti", no_widgets: "Ancora nessun widget. Aggiungi il primo qui sopra.", unknown_widget: "Tipo di widget non supportato", service_error: "Impossibile impostare il valore. Riprova.", entity_unavailable: "Entità non disponibile", editor_note: "Ogni widget occupa una riga. Espandilo per configurarlo; trascina la maniglia per cambiare l'ordine.", optional: "Facoltativo", legacy_action: "Azione YAML personalizzata mantenuta. Scegliere un'entità la sostituisce.",
  info_layer: "Strato", info_elapsed: "Trascorso", info_remaining: "Rimanente", info_estimated_end: "Fine prevista",
});

const WIDGET_TYPES = ["filaments", "printer", "progress", "infos", "buttons", "slider"];
const WIDGET_LABELS = { filaments: "filaments", printer: "printer", progress: "progress_tab", infos: "infos", buttons: "buttons", slider: "slider" };

// Translate one widget to the proven row renderer. Each instance owns its
// shadow DOM, camera state and event handlers; repeated types never share IDs.
function widgetRowConfig(widget) {
  const c = widget.config || {};
  const sections = { header: false, multi_filament: false, printer: false, progress: false, large_buttons: false, small_buttons: false };
  const row = { ...c, _row: true, sections, large_buttons: [], small_buttons: [], infos: [] };
  if (widget.type === "filaments") { sections.multi_filament = true; row.ace = c; row.design = "normal"; }
  if (widget.type === "printer") {
    sections.printer = true;
    sections.multi_filament = c.show_filaments === true;
    sections.small_buttons = c.show_controls === true;
    row.ace = c.filaments || { spools: [] };
    row._embeddedFilaments = true;
    row.small_buttons = (c.controls || []).slice(0, 5);
    row.design = "compact"; // overlays are independent of the height setting
    row._heightCompact = c.design === "compact";
  }
  if (widget.type === "progress") { sections.progress = true; }
  if (widget.type === "infos") { sections.progress = true; sections.progress_bar = false; row.infos = c.items || []; row.info_layout = c.layout; }
  if (widget.type === "buttons") {
    if (c.style === "large") { sections.large_buttons = true; row.large_buttons = c.buttons || []; row.large_button_layout = c.layout; }
    else { sections.small_buttons = true; row.small_buttons = c.buttons || []; row.small_button_layout = c.layout; row.design = "normal"; }
  }
  if (widget.type === "slider") row._slider = true;
  return row;
}

class ThreeDPrinterWidgetRow extends ThreeDPrinterCard {
  set hass(hass) {
    this._hass = hass;
    if (this.shadowRoot.querySelector("ha-card, [data-slider-grid]")) this._refreshDynamic();
    else this._render();
  }

  setConfig(config) {
    if (JSON.stringify(config) === JSON.stringify(this._config)) return;
    const previous = this._config;
    this._config = config;
    if (previous?.entity !== config.entity) { this._sliderRequested = null; clearTimeout(this._sliderSyncTimer); }
    if (!previous || previous.camera_entity !== config.camera_entity || previous.default_view !== config.default_view) {
      this._showCamera = config.default_view === "camera";
    }
    if (config.camera_entity && !this._hasPrinterView(config)) this._showCamera = true;
    if (!config.camera_entity) this._showCamera = false;
    this._render();
  }

  _render() {
    if (!this._config) return;
    if (this._config._slider) { this._renderSlider(); return; }
    super._render();
    const count = (this._section("small_buttons") ? this._smallButtons().slice(0, 5).length : 0) + (this._canToggleView() ? 1 : 0);
    const requestedHeight = Math.max(160, Number(this._config.printer_height) || 360) * (this._config._heightCompact ? .7 : 1);
    const spoolCount = Math.min(6, this._config.ace?.spools?.length || 0);
    const height = Math.max(requestedHeight, this._section("multi_filament") ? Math.max(170, spoolCount * 32 + Math.max(0, spoolCount - 1) * 4 + 12) : 0, count ? count * 24 + Math.max(0, count - 1) * 6 + 20 : 0);
    const controlSize = Math.max(20, Math.min(42, (height - 28 - Math.max(0, count - 1) * 6) / Math.max(1, count)));
    const style = document.createElement("style");
    style.textContent = `ha-card{border:0;border-radius:0;box-shadow:none;padding:0;background:transparent}.ace{margin:0}.job{padding:10px 2px}.details{margin:0 auto}.compact .visual{height:${height}px}.compact .visual-actions .action,.compact .visual-actions .view-hint{flex-basis:${controlSize}px;width:${controlSize}px;min-width:${controlSize}px;height:${controlSize}px;min-height:${controlSize}px}.model-image{transition:clip-path .5s ease}.metrics{padding:10px 0}.compact .visual-wrap:fullscreen .visual{height:100%}.compact .ace-compact .spools{max-height:${height - 12}px;gap:4px}.compact .ace-compact .spool{min-height:0;height:${Math.min(48, (height - 28) / 5)}px;padding:5px 2px 3px}.compact .ace-compact .spool img{height:${Math.min(25, (height - 28) / 5 - 17)}px;width:auto}.compact .visual-wrap{container-type:inline-size}@media(prefers-reduced-motion:reduce){.model-image{transition:none}}`;
    this.shadowRoot.append(style);
    style.textContent += `.compact .ace-compact .spool>.spool-disc,.compact .ace-compact.five-spools .spool>.spool-disc{width:${Math.min(25, (height - 12 - Math.max(0, spoolCount - 1) * 4) / Math.max(1, spoolCount) - 18)}px;height:${Math.min(25, (height - 12 - Math.max(0, spoolCount - 1) * 4) / Math.max(1, spoolCount) - 18)}px}`;
    style.textContent += `.compact .ace-compact .spool{height:${Math.min(48, (height - 12 - Math.max(0, spoolCount - 1) * 4) / Math.max(1, spoolCount))}px}.compact .ace-compact .spool img{height:${Math.min(25, (height - 12 - Math.max(0, spoolCount - 1) * 4) / Math.max(1, spoolCount) - 18)}px}`;
    style.textContent += ".compact .visual{max-height:none}";
    this._applyEffect();
  }

  _applyEffect() {
    const image = this.shadowRoot.querySelector(".model-image");
    if (!image) return;
    const c = this._config;
    const raw = this._state(c.model_progress_entity)?.state;
    const progress = !this._isMissing(raw) && Number.isFinite(Number(raw)) ? Math.min(100, Math.max(0, Number(raw))) : 100;
    image.style.clipPath = c.model_use_effect === true ? `inset(${100 - progress}% 0 0 0)` : "none";
  }

  _refreshDynamic() {
    if (this._config?._slider) { this._refreshSlider(); return; }
    super._refreshDynamic();
    this._applyEffect();
    if (this._showCamera && this._config.camera_controls === "adaptive" && this._cameraVideo()) this._setupAdaptiveCameraControls();
    this._smallButtons().forEach((config, index) => {
      const button = this.shadowRoot.querySelector(`[data-small-action="${index}"]`);
      if (!button) return;
      const state = this._state(config.entity);
      const label = config.label ?? state?.attributes.friendly_name ?? `${this._t("small_button")} ${index + 1}`;
      const icon = config.icon ?? state?.attributes.icon ?? "mdi:gesture-tap-button";
      button.title = button.ariaLabel = label || state?.attributes.friendly_name || `${this._t("small_button")} ${index + 1}`;
      if (button.querySelector("span")) button.querySelector("span").textContent = label;
      if (button.querySelector("ha-icon")) button.querySelector("ha-icon").setAttribute("icon", icon);
    });
  }

  _updateMedia() {
    super._updateMedia();
    // The element must exist before an initially unavailable image becomes ready.
    const scene = this.shadowRoot.querySelector(".printer-scene");
    if (scene && !scene.querySelector(".model-image")) {
      const src = this._entityImage(this._config.model_image_entity) || this._image(this._config.model_image);
      if (src) {
        const image = document.createElement("img");
        image.className = "model-image";
        image.alt = "";
        image.addEventListener("error", () => image.classList.add("unavailable"));
        image.addEventListener("load", () => image.classList.remove("unavailable"));
        image.src = src;
        scene.append(image);
      }
    }
  }

  _renderSlider() {
    const settings = Array.isArray(this._config.sliders) ? this._config.sliders : [this._config];
    let grid = this.shadowRoot.querySelector("[data-slider-grid]");
    if (!grid) {
      this.shadowRoot.innerHTML = `<style>:host{display:block;min-width:0;width:100%;max-width:100%}.slider-grid{display:grid;grid-template-columns:repeat(var(--slider-count),minmax(0,1fr));gap:8px;min-width:0}.slider-grid>*{min-width:0;max-width:100%}</style><div class="slider-grid" data-slider-grid></div>`;
      grid = this.shadowRoot.querySelector("[data-slider-grid]");
    }
    grid.style.setProperty("--slider-count", this._config.position === "right" ? 1 : Math.max(1, Math.min(3, settings.length)));
    settings.forEach((config, index) => {
      let tile = grid.children[index];
      if (!tile) { tile = document.createElement("three-d-printer-value-slider"); grid.append(tile); }
      tile.setConfig({ ...config, position: this._config.position || "bottom" });
      if (this._hass) tile.hass = this._hass;
    });
    while (grid.children.length > settings.length) grid.lastElementChild.remove();
  }

  _refreshSlider() {
    this.shadowRoot.querySelectorAll("three-d-printer-value-slider").forEach((tile) => { tile.hass = this._hass; });
  }
}

class ThreeDPrinterValueSlider extends ThreeDPrinterCard {
  setConfig(config) {
    if (JSON.stringify(config) === JSON.stringify(this._config)) return;
    if (this._config?.entity !== config.entity) { this._sliderRequested = null; clearTimeout(this._sliderSyncTimer); }
    this._config = config;
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._bootstrapCard) this._bootstrapCard.hass = hass;
    if (this.shadowRoot.querySelector("[data-entity-slider]")) this._refreshSlider();
    else this._render();
    this._ensureTileSlider();
  }

  async _ensureTileSlider() {
    if (customElements.get("ha-control-slider") || this._sliderLoading) return;
    if (!["number", "input_number"].includes(this._config?.entity?.split(".")[0]) || !this._state(this._config.entity)) return;
    this._sliderLoading = true;
    try {
      // Loading a built-in tile also loads its numeric-input feature and the
      // exact control used by HA. No external dependency or CDN is involved.
      const helpers = await window.loadCardHelpers?.();
      if (helpers) {
        const bootstrap = document.createElement("div"); bootstrap.hidden = true;
        this._bootstrapCard = helpers.createCardElement({ type: "tile", entity: this._config.entity || "input_number.placeholder", features: [{ type: "numeric-input", style: "slider" }] });
        if (this._hass) this._bootstrapCard.hass = this._hass;
        bootstrap.append(this._bootstrapCard);
        this.shadowRoot.append(bootstrap);
      }
      await customElements.whenDefined("ha-control-slider");
      this._bootstrapCard = null;
      if (this.isConnected) {
        if (this._sliderDragging) this._upgradePending = true;
        else this._render();
      }
    } catch { /* The styled native fallback stays fully functional. */ }
    finally { this._sliderLoading = false; }
  }

  _render() {
    if (!this._config) return;
    const native = Boolean(customElements.get("ha-control-slider"));
    this._upgradePending = false;
    this.shadowRoot.innerHTML = `<style>
      :host{display:block;min-width:0;width:100%;max-width:100%;box-sizing:border-box;color:var(--primary-text-color);--tile-color:var(--primary-color,#03a9f4)}*{box-sizing:border-box;min-width:0}.slider-tile{padding:10px;border:1px solid var(--ha-card-border-color,var(--divider-color,rgba(127,127,127,.2)));border-radius:var(--ha-card-border-radius,12px);background:var(--ha-card-background,var(--card-background-color));overflow:hidden}.tile-header{display:flex;align-items:center;gap:8px;min-height:36px;margin-bottom:10px}.tile-icon{display:grid;place-items:center;flex:0 0 36px;width:36px;height:36px;border-radius:50%;background:color-mix(in srgb,var(--tile-color) 20%,transparent);color:var(--tile-color)}ha-icon{width:22px;height:22px}.tile-copy{flex:1;min-width:0}.label{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:600;line-height:20px}.value{display:block;font-size:12px;line-height:16px;color:var(--secondary-text-color);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}ha-control-slider{--control-slider-color:var(--tile-color);--control-slider-background:var(--tile-color);--control-slider-background-opacity:.2;--control-slider-thickness:42px;--control-slider-border-radius:12px;width:100%;height:42px}.fallback-track{position:relative;height:42px;border-radius:12px;overflow:hidden;background:color-mix(in srgb,var(--tile-color) 20%,transparent)}.fallback-fill{position:absolute;inset:0 auto 0 0;width:calc(12px + (100% - 24px) * var(--ratio,0));border-radius:12px;background:var(--tile-color);pointer-events:none}.fallback-track input{position:absolute;left:10px;top:0;width:calc(100% - 20px);height:42px;margin:0;padding:0;appearance:none;-webkit-appearance:none;background:transparent;cursor:pointer}.fallback-track input::-webkit-slider-runnable-track{height:42px;background:transparent}.fallback-track input::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;margin-top:11px;width:4px;height:20px;border-radius:2px;border:0;background:#fff;box-shadow:none}.fallback-track input::-moz-range-track{height:42px;background:transparent}.fallback-track input::-moz-range-thumb{width:4px;height:20px;border:0;border-radius:2px;background:#fff}.fallback-track input:focus-visible{outline:2px solid var(--tile-color);outline-offset:-2px}.slider-tile.unavailable ha-control-slider,.slider-tile.unavailable .fallback-track{opacity:.4;pointer-events:none}.error{color:var(--error-color);font-size:12px;line-height:1.4;margin-top:6px;overflow-wrap:anywhere}[hidden]{display:none!important}
    </style><section class="slider-tile"><div class="tile-header"><div class="tile-icon" data-slider-icon-wrap><ha-icon data-slider-icon></ha-icon></div><div class="tile-copy"><span class="label" data-slider-label></span><span class="value" data-slider-value></span></div></div>${native ? '<ha-control-slider data-entity-slider show-handle></ha-control-slider>' : '<div class="fallback-track"><div class="fallback-fill"></div><input type="range" data-entity-slider></div>'}<div class="error" role="alert" data-slider-error hidden></div></section>`;
    const slider = this.shadowRoot.querySelector("[data-entity-slider]");
    const layout = document.createElement("style");
    layout.textContent = `.slider-tile.right{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;gap:16px}.right .tile-header{margin:0}.right .fallback-track,.right ha-control-slider{min-width:0;width:100%}.right .error{grid-column:1/-1}`;
    this.shadowRoot.append(layout);
    this.shadowRoot.querySelector(".slider-tile").classList.toggle("right", this._config.position === "right");
    slider.addEventListener("pointerdown", () => { this._sliderDragging = true; });
    slider.addEventListener("keydown", () => { this._sliderDragging = true; });
    slider.addEventListener("pointercancel", () => { this._sliderDragging = false; this._refreshSlider(); });
    slider.addEventListener("blur", () => { this._sliderDragging = false; this._refreshSlider(); });
    const preview = (raw) => {
      if (raw == null || !Number.isFinite(Number(raw))) return;
      this._sliderDragging = true;
      const state = this._state(this._config.entity);
      this._setSubtitle(`${Number(raw)} ${state?.attributes.unit_of_measurement || ""}`.trim());
      this._paintSlider(Number(raw));
    };
    slider.addEventListener(native ? "slider-moved" : "input", (event) => preview(native ? event.detail?.value : slider.value));
    slider.addEventListener(native ? "value-changed" : "change", (event) => {
      event.stopPropagation();
      this._setSliderValue(native ? event.detail?.value : slider.value);
    });
    this._refreshSlider();
    this._ensureTileSlider();
  }

  _paintSlider(value) {
    const state = this._state(this._config.entity);
    const min = Number(state?.attributes.min ?? 0), max = Number(state?.attributes.max ?? 100);
    const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
    this.shadowRoot.querySelector(".fallback-track")?.style.setProperty("--ratio", ratio);
  }

  _sliderState() {
    const state = this._state(this._config.entity);
    const min = Number(state?.attributes.min ?? 0), max = Number(state?.attributes.max ?? 100);
    const step = Number(state?.attributes.step ?? 1);
    // Write-only number entities may legitimately report "unknown" until set.
    // They must remain controllable; "unavailable" still means offline.
    const writable = ["number", "input_number"].includes(this._config.entity?.split(".")[0]) && Boolean(state) && state.state !== "unavailable" && Number.isFinite(min) && Number.isFinite(max) && max > min;
    const value = state && !this._isMissing(state.state) && Number.isFinite(Number(state.state)) ? Number(state.state) : null;
    return { state, min, max, step: Number.isFinite(step) && step > 0 ? step : 1, writable, value };
  }

  _setSubtitle(value) {
    const field = this.shadowRoot.querySelector("[data-slider-value]");
    const template = this._config.subtitle ?? "{value}";
    field.textContent = String(template).replaceAll("{value}", value);
    field.hidden = template === "";
  }

  _refreshSlider() {
    const slider = this.shadowRoot.querySelector("[data-entity-slider]");
    if (!slider) return;
    const c = this._config, { state, min, max, step, writable, value } = this._sliderState();
    const unavailable = !writable;
    if (this._sliderRequested != null && value === this._sliderRequested) this._sliderRequested = null;
    slider.disabled = unavailable || this._sliderPending === true;
    slider.min = min;
    slider.max = max;
    slider.step = step;
    if (!this._sliderDragging && !this._sliderPending) slider.value = this._sliderRequested ?? value ?? min;
    slider.showHandle = true;
    slider.locale = this._hass?.locale;
    slider.unit = state?.attributes.unit_of_measurement;
    slider.label = c.label || state?.attributes.friendly_name || this._t("slider");
    this.shadowRoot.querySelector(".slider-tile").classList.toggle("unavailable", unavailable);
    this.style.setProperty("--tile-color", /^#[0-9a-f]{6}$/i.test(c.color || "") ? c.color : "var(--primary-color,#03a9f4)");
    this.shadowRoot.querySelector("[data-slider-label]").textContent = c.label || state?.attributes.friendly_name || this._t("slider");
    slider.setAttribute("aria-label", c.label || state?.attributes.friendly_name || this._t("slider"));
    const icon = this.shadowRoot.querySelector("[data-slider-icon]");
    icon.setAttribute("icon", c.icon ?? state?.attributes.icon ?? "mdi:tune");
    this.shadowRoot.querySelector("[data-slider-icon-wrap]").hidden = c.icon === "";
    if (!this._sliderDragging) this._setSubtitle(state ? (this._hass?.formatEntityState?.(state) ?? state.state) : this._t("unknown_value"));
    if (!this._sliderDragging) this._paintSlider(Number(slider.value));
  }

  async _setSliderValue(raw) {
    this._sliderDragging = false;
    const c = this._config, { min, max, step, writable } = this._sliderState();
    if (this._sliderPending || !writable || raw == null || raw === "" || !Number.isFinite(Number(raw))) return;
    const value = Number(Math.min(max, Math.max(min, min + Math.round((Number(raw) - min) / (step > 0 ? step : 1)) * (step > 0 ? step : 1))).toFixed(8));
    const error = this.shadowRoot.querySelector("[data-slider-error]");
    error.hidden = true;
    this._sliderPending = true;
    this._sliderRequested = value;
    this._refreshSlider();
    try { await this._hass.callService(c.entity.split(".")[0], "set_value", { entity_id: c.entity, value }); }
    catch { this._sliderRequested = null; error.hidden = false; error.textContent = this._t("service_error"); }
    finally {
      this._sliderPending = false;
      this._refreshSlider();
      clearTimeout(this._sliderSyncTimer);
      this._sliderSyncTimer = setTimeout(() => { this._sliderRequested = null; if (this.isConnected) this._refreshSlider(); }, 3000);
      if (this._upgradePending && this.isConnected) this._render();
    }
  }

  disconnectedCallback() { super.disconnectedCallback(); clearTimeout(this._sliderSyncTimer); }
}

class ThreeDPrinterWidgetEditor extends ThreeDPrinterCardEditor {
  constructor() {
    super();
    this._openRows = new Set(["general"]);
    this._pointerDown = (event) => this._startDrag(event);
    this._pointerMove = (event) => this._dragMove(event);
    this._pointerUp = () => this._finishDrag();
  }

  setConfig(config) {
    const next = createWidgetConfig(config);
    if (JSON.stringify(next) === JSON.stringify(this._config)) return;
    this._config = next;
    this._render();
  }

  connectedCallback() {
    super.connectedCallback();
    this.shadowRoot.addEventListener("pointerdown", this._pointerDown);
    this.shadowRoot.addEventListener("pointermove", this._pointerMove);
    this.shadowRoot.addEventListener("pointerup", this._pointerUp);
    this.shadowRoot.addEventListener("pointercancel", this._pointerUp);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.shadowRoot.removeEventListener("pointerdown", this._pointerDown);
    this.shadowRoot.removeEventListener("pointermove", this._pointerMove);
    this.shadowRoot.removeEventListener("pointerup", this._pointerUp);
    this.shadowRoot.removeEventListener("pointercancel", this._pointerUp);
    this._drag = null;
  }

  _commit(next, render = false) {
    this._config = next;
    this.dispatchEvent(new CustomEvent("config-changed", { bubbles: true, composed: true, detail: { config: next } }));
    if (render) this._render();
  }

  _set(path, value) {
    const next = JSON.parse(JSON.stringify(this._config));
    let target = next;
    path.slice(0, -1).forEach((key, index) => {
      if (target[key] == null) target[key] = typeof path[index + 1] === "number" ? [] : {};
      target = target[key];
    });
    // Explicit empty icons, labels and entities must survive editing and YAML.
    target[path.at(-1)] = value ?? "";
    if (path.at(-1) === "entity" && (path.includes("buttons") || path.includes("controls"))) {
      for (const key of ["_legacyKey", "tap_action", "action", "service", "perform_action", "navigation_path", "url_path"]) delete target[key];
    }
    this._commit(next);
  }

  _select(label, path, options, fallback) {
    const value = this._get(path, fallback ?? options[0][0]);
    return `<label><span>${this._escape(label)}</span><select data-path="${this._path(path)}">${options.map(([key, title]) => `<option value="${this._escape(key)}" ${value === key ? "selected" : ""}>${this._escape(title)}</option>`).join("")}</select></label>`;
  }

  _colorField(label, path, fallback = "#03a9f4") {
    return super._colorField(label, path, fallback).replace(/<\/span><input type="color"/, `${this._get(path, "") ? "" : `<button type="button" class="clear" data-clear-path="${this._path(path)}">${this._t("clear")}</button>`}</span><input type="color"`);
  }

  _list(path, kind, limit) {
    if (kind === "spool" && path.includes("filaments")) limit = 6;
    const items = this._get(path, []);
    const title = kind === "spool" ? this._t("spool") : kind === "info" ? this._t("info") : kind === "slider" ? this._t("slider") : kind === "large" ? this._t("large_button") : this._t("small_button");
    return `<div class="list">${items.map((item, index) => {
      const p = [...path, index];
      const removeLabel = this._t(kind === "spool" ? "remove_spool" : kind === "info" ? "remove_info" : kind === "slider" ? "remove_slider" : "remove_button");
      let fields = this._input(this._t("label"), [...p, "label"]);
      if (kind === "spool") {
        const separate = item.entity_mode === "separate";
        const toggle = `<button type="button" class="clear" data-command="toggle-spool-mode" data-item-path="${this._path(p)}">${this._t(separate ? "single_entity" : "separate_entities")}</button>`;
        fields += separate ? `<div class="spool-mode"><span class="field-heading"><span>${this._t("spool_entity")}</span>${toggle}</span></div>${this._selector(this._t("filament_color"), [...p, "color_entity"], { entity: {} })}${this._selector(this._t("filament_type"), [...p, "type_entity"], { entity: {} })}` : this._selector(this._t("spool_entity"), [...p, "entity"], { entity: {} }).replace('<button type="button" class="clear"', `${toggle}<button type="button" class="clear"`);
        fields += this._imageField(this._t("static_spool_image"), [...p, "image"]);
      }
      else if (kind === "slider") {
        fields += `<label><span>${this._t("slider_subtitle")}</span><input type="text" data-path="${this._path([...p, "subtitle"])}" value="${this._escape(item.subtitle ?? "{value}")}"><small class="hint">${this._t("slider_subtitle_hint")}</small></label>`;
        fields += this._selector(this._t("slider_entity"), [...p, "entity"], { entity: { domain: ["number", "input_number"] } }) + this._selector(this._t("icon"), [...p, "icon"], { icon: {} }) + this._colorField(this._t("slider_color"), [...p, "color"]);
      } else {
        fields += this._selector(this._t("icon"), [...p, "icon"], { icon: {} });
        fields += this._selector(kind === "large" ? this._t("main_value") : kind === "info" ? this._t("info_entity") : this._t("action_entity"), [...p, "entity"], { entity: kind === "small" ? { domain: ["button", "switch", "light"] } : kind === "large" ? { domain: "sensor" } : {} });
        if (kind === "large") fields += this._input(this._t("main_unit"), [...p, "unit"]) + this._selector(this._t("secondary_entity"), [...p, "secondary_entity"], { entity: {} }) + this._input(this._t("secondary_label"), [...p, "secondary_label"]) + this._input(this._t("secondary_unit"), [...p, "secondary_unit"]);
        if (kind === "info") fields += this._select(this._t("format"), [...p, "format"], [["", this._t("format_default")], ["time", this._t("format_time")], ["end", this._t("format_end")]]) + this._selector(this._t("secondary_info"), [...p, "secondary_entity"], { entity: {} }) + this._input(this._t("separator"), [...p, "separator"]) + (item.secondary_entity ? this._boolean([...p, "line_break"], this._t("line_break"), false) : "");
      }
      return `<div class="item"><div class="item-head"><b>${title} ${index + 1}</b><button type="button" class="icon-button" data-command="remove-item" data-list="${this._path(path)}" data-index="${index}" aria-label="${removeLabel}"><ha-icon icon="mdi:minus"></ha-icon></button></div>${item._legacyKey ? `<p class="hint">${this._t("legacy_action")}</p>` : ""}<div class="grid">${fields}</div></div>`;
    }).join("")}${items.length < limit ? `<button type="button" class="add" data-command="add-item" data-kind="${kind}" data-list="${this._path(path)}" data-limit="${limit}"><ha-icon icon="mdi:plus"></ha-icon>${kind === "spool" ? this._t("add_spool") : kind === "info" ? this._t("add_info") : kind === "slider" ? this._t("add_slider") : this._t("add_button")}</button>` : ""}</div>`;
  }

  _widgetFields(widget, index) {
    const c = widget.config || {}, p = ["widgets", index, "config"];
    if (widget.type === "filaments") return `<div class="grid">${this._input(this._t("title"), [...p, "label"])}${this._select(this._t("title_alignment"), [...p, "title_alignment"], [["left", this._t("left")], ["center", this._t("center")], ["right", this._t("right")]])}${this._imageField(this._t("background_image"), [...p, "image"])}${this._colorField(this._t("background_color"), [...p, "background_color"], "#20242a")}${this._boolean([...p, "use_gradient"], this._t("use_gradient"))}</div>${this._list([...p, "spools"], "spool", 5)}`;
    if (widget.type === "printer") {
      const scale = c.model_size === "small" ? 30 : c.model_size === "medium" ? 65 : c.model_size === "large" ? 100 : Number(c.model_size ?? 30);
      return `<div class="grid">${this._select(this._t("design"), [...p, "design"], [["normal", this._t("normal")], ["compact", this._t("compact")]])}${this._input(this._t("height"), [...p, "printer_height"], "number", 'min="160" max="900" step="10"')}${this._imageField(this._t("printer_image"), [...p, "printer_image"])}${this._colorField(this._t("background_color"), [...p, "printer_background_color"], "#101113")}${this._boolean([...p, "printer_use_gradient"], this._t("use_gradient"))}${this._selector(this._t("model_entity"), [...p, "model_image_entity"], { entity: { domain: "image" } })}${this._imageField(this._t("model_image"), [...p, "model_image"])}${this._range(this._t("model_size"), [...p, "model_size"], scale)}${this._range(this._t("model_position"), [...p, "model_position"], Number(c.model_position ?? 50), 0, 100)}${this._boolean([...p, "model_use_effect"], this._t("use_effect"), false)}${this._selector(this._t("effect_entity"), [...p, "model_progress_entity"], { entity: { domain: "sensor" } })}</div><p class="hint">${this._t("effect_hint")}</p><div class="grid">${this._selector(this._t("camera"), [...p, "camera_entity"], { entity: { domain: "camera" } })}${this._select(this._t("start_view"), [...p, "default_view"], [["printer", this._t("view_printer")], ["camera", this._t("view_camera")]])}${this._input(this._t("camera_rotation"), [...p, "camera_rotation"], "number", 'step="1"')}${this._input(this._t("camera_zoom"), [...p, "camera_zoom"], "number", 'min="1" max="500" step="1"')}${this._select(this._t("camera_mirror"), [...p, "camera_mirror"], [["none", this._t("mirror_none")], ["horizontal", this._t("mirror_horizontal")], ["vertical", this._t("mirror_vertical")]])}${this._select(this._t("camera_controls"), [...p, "camera_controls"], [["native", this._t("controls_native")], ["adaptive", this._t("controls_adaptive")], ["disabled", this._t("controls_disabled")]])}</div><div class="embedded">${this._boolean([...p, "show_filaments"], this._t("show_filaments"), false)}${c.show_filaments === true ? this._list([...p, "filaments", "spools"], "spool", 5) : ""}</div><div class="embedded">${this._boolean([...p, "show_controls"], this._t("show_controls"), false)}${c.show_controls === true ? this._list([...p, "controls"], "small", 5) : ""}</div>`;
    }
    if (widget.type === "progress") return `<div class="grid">${this._selector(this._t("filename"), [...p, "filename_entity"], { entity: {} })}${this._selector(this._t("progress_entity"), [...p, "progress_entity"], { entity: {} })}${this._colorField(this._t("progress_color"), [...p, "progress_color"])}</div>`;
    if (widget.type === "infos") return `<div class="grid">${this._layoutSelect([...p, "layout"])}</div>${this._list([...p, "items"], "info", 4)}`;
    if (widget.type === "buttons") return `<div class="grid">${this._select(this._t("style"), [...p, "style"], [["small", this._t("small_bar")], ["large", this._t("large_bar")]])}${this._layoutSelect([...p, "layout"])}</div>${this._list([...p, "buttons"], c.style === "large" ? "large" : "small", c.style === "large" ? 4 : 5)}`;
    if (widget.type === "slider") {
      const items = c.sliders || [], right = c.position === "right";
      const position = this._select(this._t("slider_position"), [...p, "position"], [["bottom", this._t("slider_bottom")], ["right", this._t("slider_right")]], "bottom");
      return `<div class="grid">${items.length > 1 && !right ? position.replace('<option value="right"', '<option disabled value="right"') : position}</div><p class="hint">${this._t("slider_hint")}</p>${items.length > 1 || right ? `<p class="hint">${this._t("slider_right_hint")}</p>` : ""}${this._list([...p, "sliders"], "slider", right ? 1 : 3)}`;
    }
    return `<p>${this._t("unknown_widget")}: ${this._escape(widget.type)}</p>`;
  }

  _render() {
    if (!this._config || !this.shadowRoot) return;
    const previous = this.shadowRoot.querySelectorAll("details[data-open-key]");
    previous.forEach((element) => { if (element.open) this._openRows.add(element.dataset.openKey); else this._openRows.delete(element.dataset.openKey); });
    if (this._forceOpen) { this._openRows.add(this._forceOpen); this._forceOpen = null; }
    const scrollPositions = [];
    for (let element = this; element; element = element.parentElement || element.getRootNode?.().host) if (element.scrollTop) scrollPositions.push([element, element.scrollTop]);
    const toolbar = (command, icon, title, extra = "") => `<button type="button" class="icon-button" data-command="${command}" title="${this._escape(title)}" aria-label="${this._escape(title)}" ${extra}><ha-icon icon="${icon}"></ha-icon></button>`;
    this.shadowRoot.innerHTML = `<style>
      :host{display:block;max-width:100%;color:var(--primary-text-color);font-family:inherit;container-type:inline-size}*{box-sizing:border-box;min-width:0}.editor{display:grid;gap:12px;padding:4px 0 16px}details{border:1px solid var(--divider-color);border-radius:12px;background:var(--card-background-color);overflow:clip}summary{display:flex;align-items:center;gap:8px;min-height:56px;padding:8px 10px;cursor:pointer;list-style:none;font-weight:600}summary::-webkit-details-marker{display:none}summary::after{content:'⌄';margin-left:2px;color:var(--secondary-text-color)}details[open]>summary::after{transform:rotate(180deg)}.row-title{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.row-body{padding:0 12px 14px}.tools{display:flex;gap:0}.icon-button{display:grid;place-items:center;width:32px;height:36px;min-width:32px;padding:0;color:var(--secondary-text-color);background:none;border:0;border-radius:6px;cursor:pointer}.icon-button:disabled{opacity:.25;cursor:default}.icon-button:hover{background:var(--secondary-background-color)}ha-icon{width:20px;height:20px}.drag-handle{touch-action:none;cursor:grab}.drag-target{outline:2px solid var(--primary-color);outline-offset:2px}.dragging{opacity:.5}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px}.selector,label:not(.toggle),.image-field{display:grid;gap:6px;max-width:100%;min-width:0;align-content:start}label>span,.field-heading{font-size:12px;color:var(--secondary-text-color)}.field-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}.clear{color:var(--primary-color);background:none;border:0;font:inherit;font-size:11px;padding:0;cursor:pointer}input,select{width:100%;min-height:42px;border:1px solid var(--divider-color);border-radius:8px;padding:8px 10px;background:transparent;color:var(--primary-text-color);font:inherit}input[type=range]{padding:0;border:0}input[type=checkbox]{width:20px;min-height:20px;flex:0 0 20px}.toggle{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:6px 0}.toggle>span{font-size:14px;color:var(--primary-text-color)}.enabled-toggle{width:20px;margin:0;cursor:pointer}ha-selector{display:block;width:100%;max-width:100%;overflow:hidden}.image-field{grid-column:1/-1;border:1px solid var(--divider-color);border-radius:8px;padding:8px}.item{border:1px solid var(--divider-color);border-radius:10px;padding:10px;margin-top:12px}.item-head{display:flex;align-items:center;justify-content:space-between}.embedded{border-top:1px solid var(--divider-color);margin-top:16px;padding-top:8px}.hint{font-size:12px;line-height:1.5;color:var(--secondary-text-color);margin:8px 0}.add{display:flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:10px;padding:10px 14px;min-height:44px;font:inherit;color:var(--primary-text-color);background:var(--secondary-background-color);cursor:pointer;margin-top:12px}.add-widget{width:100%;background:var(--primary-color);color:var(--text-primary-color,#fff);font-weight:600;font-size:15px;margin:0}.widget-menu{display:grid;grid-template-columns:1fr 1fr;gap:8px}.widget-menu button{margin:0}.range output{font-weight:600}.off>.row-title{opacity:.5}@container(max-width:560px){.grid{grid-template-columns:1fr}.tools .duplicate-tool{display:none}summary{gap:4px;padding:8px 6px}.icon-button{width:28px;min-width:28px}}:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
      /* Native Safari menus ignore height until native menu appearance is removed. */
      input:not([type=checkbox]):not([type=range]),select{height:56px;min-height:56px;line-height:normal}
      select{appearance:none;-webkit-appearance:none;padding-right:32px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='m2 2 4 4 4-4' fill='none' stroke='%23888' stroke-width='2'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 12px center;background-size:12px 8px}
      input[type=color]{appearance:none;-webkit-appearance:none;padding:10px;cursor:pointer}
      input[type=color]::-webkit-color-swatch-wrapper{padding:0}input[type=color]::-webkit-color-swatch{border:0;border-radius:4px}input[type=color]::-moz-color-swatch{border:0;border-radius:4px}
      ha-selector{min-height:56px}input[type=checkbox]{height:20px}
      details[data-widget-index]{background:color-mix(in srgb,var(--primary-background-color,color-mix(in srgb,var(--card-background-color) 90%,var(--primary-text-color))) 65%,var(--card-background-color));border-color:var(--divider-color)}
      .item{background:var(--card-background-color)}.spool-mode{grid-column:1/-1}.selector .field-heading>span:first-child{flex:1}.field-heading{flex-wrap:wrap}
    </style><div class="editor"><details data-open-key="general" ${this._openRows.has("general") ? "open" : ""}><summary>${this._t("general")}</summary><div class="row-body">${this._toggle("header", this._t("header"))}<div class="grid">${this._input(this._t("title"), ["name"])}${this._input(this._t("subtitle"), ["subtitle"])}${this._selector(this._t("status_entity"), ["status_entity"], { entity: {} })}</div></div></details>
    <button type="button" class="add add-widget" data-command="widget-menu"><ha-icon icon="mdi:plus"></ha-icon>${this._t("add_widget")}</button>${this._menuOpen ? `<div class="widget-menu">${WIDGET_TYPES.map((type) => `<button type="button" class="add" data-command="add-widget" data-type="${type}">${this._t(WIDGET_LABELS[type])}</button>`).join("")}</div>` : ""}<p class="hint">${this._t("editor_note")}</p>
    ${this._config.widgets.map((widget, index) => `<details data-widget-index="${index}" data-open-key="${this._escape(widget.id)}" ${this._openRows.has(widget.id) ? "open" : ""}><summary class="${widget.enabled === false ? "off" : ""}">${toolbar("drag", "mdi:drag", this._t("drag"), 'class="drag-handle"')}<span class="row-title">${index + 1}. ${this._escape(this._t(WIDGET_LABELS[widget.type] || "widget"))}${widget.type === "buttons" && widget.config?.style === "large" ? ` · ${this._t("large_tab")}` : ""}</span><input class="enabled-toggle" type="checkbox" aria-label="${this._t("enabled")}" data-path="${this._path(["widgets", index, "enabled"])}" ${widget.enabled !== false ? "checked" : ""}><span class="tools">${toolbar("up", "mdi:arrow-up", this._t("move_up"), index === 0 ? "disabled" : "")}${toolbar("down", "mdi:arrow-down", this._t("move_down"), index === this._config.widgets.length - 1 ? "disabled" : "")}${toolbar("duplicate", "mdi:content-copy", this._t("duplicate"))}${toolbar("remove-widget", "mdi:delete-outline", this._t("remove_widget"))}</span></summary><div class="row-body">${this._widgetFields(widget, index)}</div></details>`).join("") || `<p class="hint">${this._t("no_widgets")}</p>`}</div>`;
    // Prevent the summary toggle for controls, while leaving its title clickable.
    this.shadowRoot.querySelectorAll("summary input").forEach((input) => input.addEventListener("click", (event) => event.stopPropagation()));
    this.shadowRoot.querySelectorAll('[data-command="drag"]').forEach((handle) => handle.classList.add("drag-handle"));
    this.shadowRoot.querySelectorAll("ha-selector").forEach((element) => {
      element.hass = this._hass;
      element.selector = JSON.parse(element.dataset.selector);
      const value = this._get(JSON.parse(element.dataset.path), "");
      element.value = element.hasAttribute("data-image-selector") || value === "" ? undefined : value;
    });
    requestAnimationFrame(() => scrollPositions.forEach(([element, top]) => { element.scrollTop = top; }));
  }

  _handleChange(event) {
    super._handleChange(event);
    const field = event.target.closest("[data-path]");
    if (field && (field.type === "checkbox" || ["style", "position"].includes(JSON.parse(field.dataset.path).at(-1)))) this._render();
  }

  _handleSelector(event) {
    const field = event.target.closest("ha-selector[data-path]");
    if (!field) return;
    if (field.hasAttribute("data-image-selector")) { super._handleSelector(event); return; }
    event.stopPropagation();
    const path = JSON.parse(field.dataset.path), value = event.detail?.value ?? "";
    this._set(path, value);
    const iconPath = [...path.slice(0, -1), "icon"];
    if (path.at(-1) === "entity" && !path.includes("spools") && !Object.hasOwn(this._get(path.slice(0, -1), {}), "icon")) {
      const icon = this._hass?.states[value]?.attributes.icon;
      if (icon) {
        this._set(iconPath, icon);
        const selector = [...this.shadowRoot.querySelectorAll("ha-selector")].find((element) => element.dataset.path === JSON.stringify(iconPath));
        if (selector) selector.value = icon;
      }
    }
    if (path.at(-1) === "secondary_entity") this._render();
  }

  _move(from, to) {
    if (from === to || from < 0 || to < 0 || to >= this._config.widgets.length) return;
    const next = JSON.parse(JSON.stringify(this._config));
    const [widget] = next.widgets.splice(from, 1);
    next.widgets.splice(to, 0, widget);
    this._commit(next, true);
  }

  _newId() { return `widget-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`; }

  _handleClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.closest("summary")) event.preventDefault();
    if (button.dataset.command === "toggle-spool-mode") {
      event.preventDefault();
      const path = JSON.parse(button.dataset.itemPath);
      this._set([...path, "entity_mode"], this._get([...path, "entity_mode"]) === "separate" ? "single" : "separate");
      this._render();
      return;
    }
    if (button.dataset.clearPath) {
      event.preventDefault();
      this._set(JSON.parse(button.dataset.clearPath), "");
      // HA selectors can retain their selected item internally when only their
      // value property is set to undefined. Recreate them from the cleared
      // configuration, preserving the editor's open rows and scroll position.
      this._render();
      return;
    }
    const command = button.dataset.command;
    if (command === "drag") return;
    if (command === "widget-menu") { this._menuOpen = !this._menuOpen; this._render(); return; }
    const index = Number(button.closest("[data-widget-index]")?.dataset.widgetIndex);
    if (command === "up" || command === "down") { this._move(index, index + (command === "up" ? -1 : 1)); return; }
    const next = JSON.parse(JSON.stringify(this._config));
    if (command === "add-widget") {
      const type = button.dataset.type;
      const defaults = { filaments: { spools: [], use_gradient: true }, printer: { design: "normal", model_size: 30, model_position: 50, show_filaments: false, show_controls: false }, progress: {}, infos: { items: [], layout: "vertical" }, buttons: { style: "small", buttons: [], layout: "vertical" }, slider: { sliders: [{}] } };
      if (!WIDGET_TYPES.includes(type)) return;
      const widget = { id: this._newId(), type, enabled: true, config: defaults[type] };
      next.widgets.push(widget);
      this._forceOpen = widget.id;
      this._menuOpen = false;
    } else if (command === "duplicate") {
      const widget = JSON.parse(JSON.stringify(next.widgets[index]));
      widget.id = this._newId();
      next.widgets.splice(index + 1, 0, widget);
      this._forceOpen = widget.id;
    } else if (command === "remove-widget") next.widgets.splice(index, 1);
    else if (command === "add-item" || command === "remove-item") {
      const path = JSON.parse(button.dataset.list);
      let target = next;
      path.forEach((key, position) => { target[key] ??= position === path.length - 1 ? [] : {}; target = target[key]; });
      if (command === "add-item" && target.length < Number(button.dataset.limit)) target.push({});
      if (command === "remove-item") target.splice(Number(button.dataset.index), 1);
    } else return;
    this._commit(next, true);
  }

  _startDrag(event) {
    const handle = event.target.closest('[data-command="drag"]');
    if (!handle || event.button !== 0) return;
    event.preventDefault();
    const row = handle.closest("[data-widget-index]");
    this._drag = { from: Number(row.dataset.widgetIndex), to: Number(row.dataset.widgetIndex), y: event.clientY, moved: false, handle };
    handle.setPointerCapture(event.pointerId);
  }

  _dragMove(event) {
    if (!this._drag) return;
    if (Math.abs(event.clientY - this._drag.y) < 6 && !this._drag.moved) return;
    this._drag.moved = true;
    this.shadowRoot.querySelectorAll(".drag-target").forEach((element) => element.classList.remove("drag-target"));
    const row = this.shadowRoot.elementFromPoint(event.clientX, event.clientY)?.closest("[data-widget-index]");
    if (row) { this._drag.to = Number(row.dataset.widgetIndex); row.classList.add("drag-target"); }
    // Scroll the actual HA editor container while dragging near its edges.
    for (let node = this; node; node = node.parentElement || node.getRootNode?.().host) {
      if (node.scrollHeight > node.clientHeight + 4 && ["auto", "scroll"].includes(getComputedStyle(node).overflowY)) {
        const bounds = node.getBoundingClientRect();
        if (event.clientY < bounds.top + 50) node.scrollTop -= 12;
        if (event.clientY > bounds.bottom - 50) node.scrollTop += 12;
        break;
      }
    }
  }

  _finishDrag() {
    const drag = this._drag;
    this._drag = null;
    this.shadowRoot.querySelectorAll(".drag-target").forEach((element) => element.classList.remove("drag-target"));
    if (drag?.moved) this._move(drag.from, drag.to);
  }
}

class ThreeDPrinterDashboard extends ThreeDPrinterCard {
  static getStubConfig() {
    return { type: "custom:three-d-printer-card", name: "3D Printer", schema_version: 1, widgets: [
      { id: "printer-1", type: "printer", enabled: true, config: { design: "normal", model_size: 30, model_position: 50, show_filaments: false, show_controls: false } },
      { id: "progress-1", type: "progress", enabled: true, config: {} }
    ] };
  }

  setConfig(config) {
    if (!config || typeof config !== "object") throw new Error("Card configuration is required");
    this._config = createWidgetConfig(config);
    // IDs also anchor the editor's expansion state and the row DOM.
    const ids = this._config.widgets.map((widget) => widget.id);
    if (ids.some((id) => typeof id !== "string" || !id) || new Set(ids).size !== ids.length) throw new Error("Each widget needs a unique non-empty id");
    this._render();
  }

  _render() {
    if (!this._config || !this.shadowRoot) return;
    let card = this.shadowRoot.querySelector("ha-card");
    if (!card) {
      this.shadowRoot.innerHTML = `<style>${ThreeDPrinterCard.styles}
        ha-card{width:100%;min-width:0;max-width:100%}
        .widget-stack{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:12px}
        .widget-stack>three-d-printer-widget-row{display:block;min-width:0;width:100%;max-width:100%}
        header>div{min-width:0;flex:1}h2{overflow-wrap:anywhere}.status{flex-shrink:0;max-width:45%;overflow:hidden;text-overflow:ellipsis}
        header:empty{display:none}header[hidden]{display:none!important}.unsupported{color:var(--error-color);padding:10px}
      </style><ha-card><header></header><div class="widget-stack"></div></ha-card>`;
      card = this.shadowRoot.querySelector("ha-card");
    }
    const header = card.querySelector("header"), c = this._config;
    header.hidden = c.sections?.header === false;
    header.innerHTML = `<div><h2>${this._escape(c.name || "3D Printer")}</h2>${c.subtitle ? `<p>${this._escape(c.subtitle)}</p>` : ""}</div>${c.status_entity ? `<button type="button" class="status" data-more-info="${this._escape(c.status_entity)}">${this._escape(this._value(c.status_entity, ""))}</button>` : ""}`;
    const stack = card.querySelector(".widget-stack");
    const existing = new Map([...stack.children].map((element) => [element.dataset.widgetId, element]));
    const active = this._config.widgets.filter((widget) => widget.enabled !== false);
    active.forEach((widget, index) => {
      let row = existing.get(widget.id);
      if (!row) { row = document.createElement("three-d-printer-widget-row"); row.dataset.widgetId = widget.id; }
      if (stack.children[index] !== row) {
        if (row.parentElement === stack && stack.moveBefore) stack.moveBefore(row, stack.children[index] || null);
        else stack.insertBefore(row, stack.children[index] || null);
      }
      existing.delete(widget.id);
      if (WIDGET_TYPES.includes(widget.type)) {
        if (this._hass) row.hass = this._hass;
        const config = widgetRowConfig(widget);
        if (widget.type === "progress") config.name = c.name;
        row.setConfig(config);
      }
      else { row._config = null; row.shadowRoot.innerHTML = `<p>${this._escape(this._t("unknown_widget"))}: ${this._escape(widget.type)}</p>`; }
    });
    existing.forEach((row) => row.remove());
  }

  _refreshDynamic() {
    const status = this.shadowRoot.querySelector(".status");
    if (status) { status.textContent = this._value(this._config.status_entity, ""); status.hidden = !status.textContent; }
    this.shadowRoot.querySelectorAll("three-d-printer-widget-row").forEach((row) => { if (row._config) row.hass = this._hass; });
  }

  getCardSize() { return Math.max(1, this._config?.widgets.filter((widget) => widget.enabled !== false).length || 1) * 2; }
  _onClick(event) {
    const info = event.target.closest("[data-more-info]");
    if (info?.dataset.moreInfo) this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: info.dataset.moreInfo } }));
  }
}

// Custom element names must begin with an ASCII letter. `3d-printer-card`
// would make customElements.define() throw "The string contains invalid characters".
if (!customElements.get("three-d-printer-value-slider")) customElements.define("three-d-printer-value-slider", ThreeDPrinterValueSlider);
if (!customElements.get("three-d-printer-widget-row")) customElements.define("three-d-printer-widget-row", ThreeDPrinterWidgetRow);
if (!customElements.get("three-d-printer-card")) customElements.define("three-d-printer-card", ThreeDPrinterDashboard);
if (!customElements.get("three-d-printer-card-editor")) customElements.define("three-d-printer-card-editor", ThreeDPrinterWidgetEditor);
window.customCards = window.customCards || [];
window.customCards.push({ type: "three-d-printer-card", name: "Universal 3D Printer Card", description: "Universal 3D printer dashboard with camera, filaments and controls", preview: true });
console.info(`%c 3D-PRINTER-CARD %c v${CARD_VERSION} `, "color:white;background:#03a9f4;font-weight:bold", "color:#03a9f4;background:#222");
