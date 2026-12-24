/**
 * PVPC Card — tarjeta Lovelace de coste horario de la electricidad
 * (repositorio ha-pvpc).
 *
 * Muestra la gráfica de coste total por hora (energía + peajes +
 * impuestos) leyendo los atributos horarios del sensor de la integración
 * pvpc. Sin dependencias externas: HTML5 + SVG + variables de tema de
 * Home Assistant, siguiendo las prácticas oficiales de tarjetas custom.
 *
 * Configuración:
 *   type: custom:pvpc-card
 *   entity: sensor.pvpc_price      # opcional
 *   title: Coste de la luz (PVPC)  # opcional
 *   mode: price                    # price (€/kWh) | cost (€/h)
 *   consumption_kw: 0.9            # opcional, para modo cost
 *   days: [today, tomorrow]        # días mostrables en los chips
 *
 * v0.4.0:
 *   - Engranaje de configuración arriba a la derecha: abre el flujo de
 *     opciones de la integración pvpc (API HTTP oficial de options flow)
 *     en un diálogo propio, sin dependencias del frontend.
 *   - La hora actual se marca con una columna tenue (25 %) desde la base
 *     hasta encima de la flecha, en lugar del contorno de la barra.
 *   - Traducciones: castellano, inglés, catalán, gallego y euskara.
 *
 * v0.5.3:
 *   - El chip «ahora» lleva un badge redondeado con el punto del periodo
 *     y la flecha de la hora actual de la gráfica, sobre el azul tenue
 *     de la columna now.
 *   - «Más barata»/«Más cara» en dos líneas, con unidades en la tarifa.
 *   - Guarda de firma en el diálogo de opciones: ya no se repinta en
 *     cada refresco de hass y los inputs conservan el foco.
 */

const PVPC_CARD_VERSION = "0.5.3";
const DEFAULT_ENTITY = "sensor.pvpc_price";
// El mercado diario cierra a las 20:00 y e·sios publica la tarifa del
// día siguiente sobre las 20:15; la integración consulta una sola vez
// al día, a las 21:00, con la serie ya publicada y cerrada.
const PUBLISH_HOUR = 21;

const PERIOD_META = {
  P1: { key: "p1", color: "var(--error-color, #e53935)" },
  P2: { key: "p2", color: "var(--warning-color, #fb8c00)" },
  P3: { key: "p3", color: "var(--success-color, #43a047)" },
};

const DAY_KEYS = { yesterday: "day_yesterday", today: "day_today", tomorrow: "day_tomorrow" };
const DAY_ORDER = ["yesterday", "today", "tomorrow"];

// Campos del flujo de opciones de la integración (mismo orden y claves
// que PvpcOptionsFlow en custom_components/pvpc/config_flow.py).
// Agrupados según las categorías oficiales de factura de la CNMC:
// costes regulados (peajes de acceso y cargos), impuestos, término fijo
// y cargos, y estimación/refresco. La energía de mercado no se configura
// aquí: llega del mercado vía e·sios.
const OPTION_GROUPS = [
  { key: "grp_regulada", fields: ["toll_p1", "toll_p2", "toll_p3"] },
  { key: "grp_impuestos", fields: ["tax_rate", "vat_rate"] },
  { key: "grp_fijos", fields: ["fixed_daily"] },
  { key: "grp_estimacion", fields: ["consumption_kw", "update_interval"] },
];

// Claves numéricas que gestiona la mini-db de compañías (companies.json).
const COMPANY_KEYS = [
  "toll_p1",
  "toll_p2",
  "toll_p3",
  "tax_rate",
  "vat_rate",
  "fixed_daily",
];

// Mini-db de referencia: mismo contenido que
// custom_components/pvpc/companies.json (test de paridad en tests/).
const COMPANIES_DB = /* companies-json-begin */
{
  "updated": "2026-12-23",
  "source": "Categorías oficiales de factura de la CNMC (cnmc.es/gl/node/406175); valores validados contra facturas reales ene-nov 2026",
  "companies": [
    {
      "id": "gas_power",
      "name": "Gas & Power, S.A.",
      "toll_p1": 0.097553,
      "toll_p2": 0.029267,
      "toll_p3": 0.003292,
      "tax_rate": 5.11269632,
      "vat_rate": 21.0,
      "fixed_daily": 0.354,
      "note": "PVPC 2.0TD, península, 3,5 kW. Cargos fijos: potencia contratada, margen de comercialización, financiación del bono social y alquiler del contador."
    }
  ]
}
/* companies-json-end */
;

const OPTION_FIELDS = [
  { key: "toll_p1", step: 0.000001 },
  { key: "toll_p2", step: 0.000001 },
  { key: "toll_p3", step: 0.000001 },
  { key: "tax_rate", step: 0.000001 },
  { key: "vat_rate", step: 0.01 },
  { key: "fixed_daily", step: 0.001 },
  { key: "consumption_kw", step: 0.1 },
  { key: "update_interval", step: 1 },
];

// Textos de la tarjeta por lengua. Las lenguas de España cubiertas son
// castellano (es, por defecto), catalán (ca, que también cubre el
// valenciano), gallego (gl) y euskara (eu); el inglés (en) acompaña.
const I18N = {
  es: {
    default_title: "Coste de la luz (PVPC)",
    day_yesterday: "Ayer",
    day_today: "Hoy",
    day_tomorrow: "Mañana",
    p1: "P1 punta",
    p2: "P2 llano",
    p3: "P3 valle",
    energy: "Energía",
    charges: "Cargos",
    avg: "Media",
    cheapest: "Más barata",
    priciest: "Más cara",
    avg_short: "media",
    now_prefix: "ahora · ",
    entity_missing:
      "Entidad «{entity}» no encontrada. ¿Está instalada la integración PVPC?",
    no_data:
      "La entidad todavía no trae datos horarios. Los precios del día D se publican la víspera y la integración los consulta a las 21:00.",
    publish_notice:
      "El mercado eléctrico cierra a las 20h, los datos para mañana estarán disponibles a las 21h",
    no_prices_yet: "Aún no hay precios publicados para este día.",
    tooltip_energy: "Energía:",
    tooltip_charges: "Cargos:",
    tooltip_total: "Total:",
    chart_aria: "Gráfica de coste por hora",
    consumption_note: "Coste estimado con un consumo medio de {kw} kW.",
    gear_label: "Configuración de la integración",
    opt_title: "Opciones de PVPC",
    opt_loading: "Cargando opciones…",
    opt_save: "Guardar",
    opt_cancel: "Cancelar",
    opt_saving: "Guardando…",
    opt_done: "Opciones guardadas.",
    opt_forbidden:
      "Hace falta ser administrador de Home Assistant para cambiar las opciones de la integración.",
    opt_error: "No se pudo abrir el flujo de opciones.",
    opt_toll_p1: "Peaje P1 punta (€/kWh)",
    opt_toll_p2: "Peaje P2 llano (€/kWh)",
    opt_toll_p3: "Peaje P3 valle (€/kWh)",
    opt_tax_rate: "Impuesto electricidad (%)",
    opt_vat_rate: "IVA (%)",
    opt_fixed_daily: "Cargos fijos (€/día)",
    opt_consumption_kw: "Consumo medio (kW)",
    opt_update_interval: "Intervalo de actualización (min)",
    opt_company: "Comercializadora",
    opt_company_average: "Promedio (media de la tabla)",
    opt_company_custom: "Personalizado",
    opt_company_hint:
      "Al elegir una compañía se rellenan y bloquean los valores; «Personalizado» los libera.",
    grp_regulada: "Costes regulados (peajes de acceso y cargos)",
    grp_impuestos: "Impuestos",
    grp_fijos: "Término fijo y cargos",
    grp_estimacion: "Estimación y refresco",
    config_error: "pvpc-card: se requiere un objeto de configuración",
  },
  en: {
    default_title: "Electricity cost (PVPC)",
    day_yesterday: "Yesterday",
    day_today: "Today",
    day_tomorrow: "Tomorrow",
    p1: "P1 peak",
    p2: "P2 flat",
    p3: "P3 valley",
    energy: "Energy",
    charges: "Charges",
    avg: "Average",
    cheapest: "Cheapest",
    priciest: "Most expensive",
    avg_short: "average",
    now_prefix: "now · ",
    entity_missing:
      "Entity «{entity}» not found. Is the PVPC integration installed?",
    no_data:
      "The entity does not provide hourly data yet. Day D prices are published the day before and the integration fetches them at 21:00.",
    publish_notice:
      "The electricity market closes at 20:00; tomorrow's data will be available at 21:00",
    no_prices_yet: "No prices published yet for this day.",
    tooltip_energy: "Energy:",
    tooltip_charges: "Charges:",
    tooltip_total: "Total:",
    chart_aria: "Hourly cost chart",
    consumption_note: "Estimated cost with an average consumption of {kw} kW.",
    gear_label: "Integration configuration",
    opt_title: "PVPC options",
    opt_loading: "Loading options…",
    opt_save: "Save",
    opt_cancel: "Cancel",
    opt_saving: "Saving…",
    opt_done: "Options saved.",
    opt_forbidden:
      "You need to be a Home Assistant admin to change the integration options.",
    opt_error: "Could not open the options flow.",
    opt_toll_p1: "P1 peak toll (€/kWh)",
    opt_toll_p2: "P2 flat toll (€/kWh)",
    opt_toll_p3: "P3 valley toll (€/kWh)",
    opt_tax_rate: "Electricity tax (%)",
    opt_vat_rate: "VAT (%)",
    opt_fixed_daily: "Fixed charges (€/day)",
    opt_consumption_kw: "Average consumption (kW)",
    opt_update_interval: "Update interval (min)",
    opt_company: "Supplier",
    opt_company_average: "Average (mean of the table)",
    opt_company_custom: "Custom",
    opt_company_hint:
      "Choosing a company fills and locks the values; «Custom» unlocks them.",
    grp_regulada: "Regulated costs (access tolls and charges)",
    grp_impuestos: "Taxes",
    grp_fijos: "Fixed term and charges",
    grp_estimacion: "Estimation and refresh",
    config_error: "pvpc-card: a configuration object is required",
  },
  ca: {
    default_title: "Cost de la llum (PVPC)",
    day_yesterday: "Ahir",
    day_today: "Avui",
    day_tomorrow: "Demà",
    p1: "P1 punta",
    p2: "P2 plana",
    p3: "P3 vall",
    energy: "Energia",
    charges: "Càrrecs",
    avg: "Mitjana",
    cheapest: "Més barata",
    priciest: "Més cara",
    avg_short: "mitjana",
    now_prefix: "ara · ",
    entity_missing:
      "Entitat «{entity}» no trobada. Està instal·lada la integració PVPC?",
    no_data:
      "L'entitat encara no porta dades horàries. Els preus del dia D es publiquen el dia abans i la integració els consulta a les 21:00.",
    publish_notice:
      "El mercat elèctric tanca a les 20h, les dades de demà estaran disponibles a les 21h",
    no_prices_yet: "Encara no hi ha preus publicats per a aquest dia.",
    tooltip_energy: "Energia:",
    tooltip_charges: "Càrrecs:",
    tooltip_total: "Total:",
    chart_aria: "Gràfic de cost per hora",
    consumption_note: "Cost estimat amb un consum mitjà de {kw} kW.",
    gear_label: "Configuració de la integració",
    opt_title: "Opcions de PVPC",
    opt_loading: "Carregant opcions…",
    opt_save: "Desa",
    opt_cancel: "Cancel·la",
    opt_saving: "Desant…",
    opt_done: "Opcions desades.",
    opt_forbidden:
      "Cal ser administrador de Home Assistant per canviar les opcions de la integració.",
    opt_error: "No s'ha pogut obrir el flux d'opcions.",
    opt_toll_p1: "Peatge P1 punta (€/kWh)",
    opt_toll_p2: "Peatge P2 plana (€/kWh)",
    opt_toll_p3: "Peatge P3 vall (€/kWh)",
    opt_tax_rate: "Impost electricitat (%)",
    opt_vat_rate: "IVA (%)",
    opt_fixed_daily: "Càrrecs fixos (€/dia)",
    opt_consumption_kw: "Consum mitjà (kW)",
    opt_update_interval: "Interval d'actualització (min)",
    opt_company: "Comercialitzadora",
    opt_company_average: "Promig (mitjana de la taula)",
    opt_company_custom: "Personalitzat",
    opt_company_hint:
      "En triar una companyia els valors s'omplen i es bloquegen; «Personalitzat» els allibera.",
    grp_regulada: "Costos regulats (peatges d'accés i càrrecs)",
    grp_impuestos: "Impostos",
    grp_fijos: "Termes fix i càrrecs",
    grp_estimacion: "Estimació i refresc",
    config_error: "pvpc-card: cal un objecte de configuració",
  },
  gl: {
    default_title: "Custo da luz (PVPC)",
    day_yesterday: "Onte",
    day_today: "Hoxe",
    day_tomorrow: "Mañá",
    p1: "P1 punta",
    p2: "P2 llano",
    p3: "P3 val",
    energy: "Enerxía",
    charges: "Custos",
    avg: "Media",
    cheapest: "Máis barata",
    priciest: "Máis cara",
    avg_short: "media",
    now_prefix: "agora · ",
    entity_missing:
      "Entidade «{entity}» non atopada. Está instalada a integración PVPC?",
    no_data:
      "A entidade aínda non trae datos horarios. Os prezos do día D publícanse o día anterior e a integración consúltanos ás 21:00.",
    publish_notice:
      "O mercado eléctrico pecha ás 20h, os datos de mañá estarán dispoñibles ás 21h",
    no_prices_yet: "Aínda non hai prezos publicados para este día.",
    tooltip_energy: "Enerxía:",
    tooltip_charges: "Custos:",
    tooltip_total: "Total:",
    chart_aria: "Gráfica de custo por hora",
    consumption_note: "Custo estimado cun consumo medio de {kw} kW.",
    gear_label: "Configuración da integración",
    opt_title: "Opcións de PVPC",
    opt_loading: "Cargando opcións…",
    opt_save: "Gardar",
    opt_cancel: "Cancelar",
    opt_saving: "Gardando…",
    opt_done: "Opcións gardadas.",
    opt_forbidden:
      "Fai falta ser administrador de Home Assistant para cambiar as opcións da integración.",
    opt_error: "Non se puido abrir o fluxo de opcións.",
    opt_toll_p1: "Peaxe P1 punta (€/kWh)",
    opt_toll_p2: "Peaxe P2 llano (€/kWh)",
    opt_toll_p3: "Peaxe P3 val (€/kWh)",
    opt_tax_rate: "Imposto electricidade (%)",
    opt_vat_rate: "IVA (%)",
    opt_fixed_daily: "Custos fixos (€/día)",
    opt_consumption_kw: "Consumo medio (kW)",
    opt_update_interval: "Intervalo de actualización (min)",
    opt_company: "Comercializadora",
    opt_company_average: "Promedio (media da táboa)",
    opt_company_custom: "Personalizado",
    opt_company_hint:
      "Ao escoller unha compañía os valores énchense e bloquéanse; «Personalizado» liberaralos.",
    grp_regulada: "Costes regulados (peaxes de acceso e custos)",
    grp_impuestos: "Impostos",
    grp_fijos: "Termo fixo e custos",
    grp_estimacion: "Estimación e refresco",
    config_error: "pvpc-card: precísase un obxecto de configuración",
  },
  eu: {
    default_title: "Electricitatearen kostua (PVPC)",
    day_yesterday: "Atzo",
    day_today: "Gaur",
    day_tomorrow: "Bihar",
    p1: "P1 punta",
    p2: "P2 llano",
    p3: "P3 valle",
    energy: "Energia",
    charges: "Kargoak",
    avg: "Batez bestekoa",
    cheapest: "Merkeena",
    priciest: "Garestiena",
    avg_short: "batez bestekoa",
    now_prefix: "orain · ",
    entity_missing:
      "«{entity}» entitatea ez da aurkitu. PVPC integrazioa instalatuta dago?",
    no_data:
      "Entitateak oraindik ez ditu datu ordukoak. D eguneko prezak aurre egunean argitaratzen dira eta integrazioak 21:00etan kontsultatzen ditu.",
    publish_notice:
      "Merkatu elektrikoa 20etan ixten da; biharren datuak 21etan egongo dira eskuragarri",
    no_prices_yet: "Oraindik ez dago egun horretarako argitaratutako preziorik.",
    tooltip_energy: "Energia:",
    tooltip_charges: "Kargoak:",
    tooltip_total: "Guztira:",
    chart_aria: "Orduko kostuaren grafikoa",
    consumption_note: "Kostu estimatua {kw} kW batez besteko kontsumoarekin.",
    gear_label: "Integrazioaren konfigurazioa",
    opt_title: "PVPC aukerak",
    opt_loading: "Aukerak kargatzen…",
    opt_save: "Gorde",
    opt_cancel: "Utzi",
    opt_saving: "Gordetzen…",
    opt_done: "Aukerak gordeta.",
    opt_forbidden:
      "Home Assistant administratzailea izan behar da integrazioaren aukerak aldatzeko.",
    opt_error: "Ezin izan da aukeren fluxua ireki.",
    opt_toll_p1: "P1 puntako peajea (€/kWh)",
    opt_toll_p2: "P2 llanoko peajea (€/kWh)",
    opt_toll_p3: "P3 valleko peajea (€/kWh)",
    opt_tax_rate: "Electricitatearen zerga (%)",
    opt_vat_rate: "Zerga gehitua (%)",
    opt_fixed_daily: "Kostu finkoak (€/egun)",
    opt_consumption_kw: "Batez besteko kontsumoa (kW)",
    opt_update_interval: "Freskatze-tartea (min)",
    opt_company: "Hornitzailea",
    opt_company_average: "Batez bestekoa (taularrena)",
    opt_company_custom: "Pertsonalizatua",
    opt_company_hint:
      "Konpainia bat aukeratzean balioak beteta eta blokeatuta geratzen dira; «Pertsonalizatua»-k askatzen ditu.",
    grp_regulada: "Kostu arautuak (sarbide-peajeak eta karguak)",
    grp_impuestos: "Zergak",
    grp_fijos: "Geldo finkoa eta karguak",
    grp_estimacion: "Estimazioa eta freskatzea",
    config_error: "pvpc-card: konfigurazio-objektu bat behar da",
  },
};

const LOCALES = {
  es: "es-ES",
  en: "en-GB",
  ca: "ca-ES",
  gl: "gl-ES",
  eu: "eu-ES",
};

function fmtNum(value, digits = 3, locale = "es-ES") {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtEur(value, digits = 3, locale = "es-ES") {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return fmtNum(value, digits, locale) + " €";
}

/** Franja horaria de una hora: "03:00" -> "03:00-04:00". */
function hourRange(hour) {
  const start = parseInt(hour, 10);
  const end = (start + 1) % 24;
  return `${hour}-${String(end).padStart(2, "0")}:00`;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

class PvpcCard extends HTMLElement {
  constructor() {
    super();
    this._config = null;
    this._hass = null;
    this._selected = "today";
    this._opt = null;
    this._shadow = this.attachShadow({ mode: "open" });
    // Estructura estable: el cuerpo y el diálogo se repintan por separado.
    // Si el diálogo viviera dentro del HTML que se reescribe en cada
    // refresco de hass, cada input perdería el foco al momento.
    this._shadow.innerHTML =
      `<style>${STYLES}</style>` +
      `<div class="card-main"></div><div class="dialog-host"></div>`;
    this._main = this._shadow.querySelector(".card-main");
    this._dlgHost = this._shadow.querySelector(".dialog-host");
  }

  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error(this._t("config_error"));
    }
    const days = Array.isArray(config.days)
      ? config.days.filter((day) => DAY_ORDER.includes(day))
      : [];
    this._config = {
      entity: config.entity || DEFAULT_ENTITY,
      title:
        config.title != null
          ? String(config.title)
          : this._t("default_title"),
      mode: config.mode === "cost" ? "cost" : "price",
      consumption_kw:
        config.consumption_kw != null && config.consumption_kw !== ""
          ? Number(config.consumption_kw)
          : null,
      days: days.length ? days : ["today", "tomorrow"],
      show_stats: config.show_stats !== false,
    };
    if (!this._config.days.includes(this._selected)) {
      this._selected = this._config.days[0];
    }
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  connectedCallback() {
    if (this._config) this._render();
  }

  getCardSize() {
    return 4;
  }

  // ---- internacionalización ---------------------------------------------

  /** Código de lengua efectivo: val encadena con catalán. */
  _lang() {
    const raw = (this._hass && this._hass.language) || "es";
    let lang = String(raw).split(/[-_]/)[0].toLowerCase();
    if (lang === "val") lang = "ca";
    return I18N[lang] ? lang : "es";
  }

  _locale() {
    return LOCALES[this._lang()] || "es-ES";
  }

  _t(key, params) {
    const dict = I18N[this._lang()];
    let text = dict[key] != null ? dict[key] : I18N.es[key] != null ? I18N.es[key] : key;
    if (params) {
      Object.entries(params).forEach(([name, value]) => {
        text = text.replaceAll(`{${name}}`, value);
      });
    }
    return text;
  }

  _periodMeta(period) {
    const meta = PERIOD_META[period] || PERIOD_META.P2;
    return { label: this._t(meta.key), color: meta.color };
  }

  /**
   * Formulario de configuración para el editor visual de Lovelace.
   * El frontend actual (HA 2026.12) solo habilita el modo GUI si la clase
   * de la tarjeta expone getConfigForm()/getConfigElement()/getConfigEditor()
   * como método estático; el getConfig() de instancia ya no se consulta.
   * Las etiquetas del editor van en castellano: el método estático no
   * recibe el hass del usuario.
   */
  static getConfigForm() {
    return {
      schema: [
        {
          name: "entity",
          label: "Entidad de precios",
          selector: { entity: { filter: { domain: "sensor" } } },
        },
        {
          name: "title",
          label: "Título de la tarjeta",
          selector: { text: {} },
        },
        {
          name: "mode",
          label: "Modo de visualización",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                { value: "price", label: "Precio total (€/kWh)" },
                { value: "cost", label: "Coste horario (€/h)" },
              ],
            },
          },
        },
        {
          name: "consumption_kw",
          label: "Consumo medio (kW)",
          selector: {
            number: {
              min: 0,
              max: 20,
              step: 0.1,
              mode: "box",
              unit_of_measurement: "kW",
            },
          },
        },
        {
          name: "days",
          label: "Días disponibles",
          selector: {
            select: {
              multiple: true,
              options: [
                { value: "yesterday", label: "Ayer" },
                { value: "today", label: "Hoy" },
                { value: "tomorrow", label: "Mañana" },
              ],
            },
          },
        },
        {
          name: "show_stats",
          label: "Mostrar estadísticas",
          selector: { boolean: {} },
        },
      ],
    };
  }

  // ---- datos -------------------------------------------------------------

  _state() {
    if (!this._hass || !this._config) return null;
    return this._hass.states?.[this._config.entity] || null;
  }

  _barValue(row) {
    if (this._config.mode === "cost") {
      if (row.eur_per_hour != null) return Number(row.eur_per_hour);
      if (this._config.consumption_kw != null) {
        return Number(row.total_kwh) * this._config.consumption_kw;
      }
    }
    return Number(row.total_kwh);
  }

  /** Valor de la línea de energía, en las mismas unidades que las barras. */
  _lineValue(row) {
    if (this._config.mode === "cost") {
      const kw = this._effectiveConsumptionKw();
      if (kw != null) return Number(row.eur_kwh) * kw;
    }
    return Number(row.eur_kwh);
  }

  _effectiveConsumptionKw() {
    if (this._config.consumption_kw != null) {
      return this._config.consumption_kw;
    }
    const model = this._state()?.attributes?.cost_model;
    if (model && model.consumption_kw != null) {
      return Number(model.consumption_kw);
    }
    return null;
  }

  /** Hora actual en la zona horaria de HA (defecto: Europa/Madrid). */
  _nowHour() {
    const tz = this._hass?.config?.time_zone || "Europe/Madrid";
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "numeric",
        hour12: false,
      }).formatToParts(new Date());
      const hour = parts.find((part) => part.type === "hour");
      return parseInt(hour.value, 10) % 24;
    } catch (err) {
      return new Date().getHours();
    }
  }

  _unit() {
    if (this._config.mode === "cost" && this._config.consumption_kw != null) {
      return "€/h";
    }
    return "€/kWh";
  }

  _currentHourIndex(hours) {
    if (!hours) return -1;
    if (this._selected !== "today") return -1;
    const key = `${String(this._nowHour()).padStart(2, "0")}:00`;
    return hours.findIndex((row) => row.hour === key);
  }

  // ---- flujo de opciones de la integración -------------------------------

  async _openOptions() {
    if (!this._hass || this._opt) return;
    this._opt = { phase: "loading" };
    this._render();
    try {
      const entries = await this._hass.callWS({
        type: "config_entries/get",
        domain: "pvpc",
      });
      const list = Array.isArray(entries) ? entries : [];
      if (!list.length) throw new Error("no pvpc entry");
      const entry = list[0];
      const step = await this._hass.callApi(
        "POST",
        "config/config_entries/options/flow",
        { handler: entry.entry_id }
      );
      const schema = (step && step.data_schema) || [];
      // Claves que el backend declara en este paso: al guardar, solo se
      // envían estas. Así la tarjeta funciona también contra una
      // integración aún no actualizada y con flujos de varios pasos.
      const schemaKeys = this._schemaKeysOf(step);
      const values = {};
      OPTION_FIELDS.forEach((field) => {
        values[field.key] = this._schemaDefault(schema, field.key);
      });
      // Relleno con las opciones guardadas (útil con «Personalizado»):
      const saved = (entry && entry.options) || {};
      OPTION_FIELDS.forEach((field) => {
        const val = saved[field.key];
        if (val !== undefined && val !== null && values[field.key] === "") {
          values[field.key] = String(val);
        }
      });
      // Compañía activa (atributo del sensor) y valores de la mini-db:
      // al abrir, si hay compañía elegida, los campos ya llegan rellenos
      // y bloqueados.
      const attrs = this._state()?.attributes || {};
      values.company =
        this._schemaDefault(schema, "company") ||
        attrs.company ||
        (COMPANIES_DB.companies[0] && COMPANIES_DB.companies[0].id) ||
        "custom";
      const resolved = this._companyValues(values.company);
      if (resolved) {
        Object.keys(resolved).forEach((key) => {
          values[key] = String(resolved[key]);
        });
      }
      this._opt = {
        phase: "form",
        flowId: step && step.flow_id,
        step,
        values,
        formErrors: null,
        schemaKeys,
      };
    } catch (err) {
      this._opt = { phase: "error", error: this._mapApiError(err) };
    }
    this._render();
  }

  _schemaDefault(schema, key) {
    if (Array.isArray(schema)) {
      const hit = schema.find((entry) => entry && entry.name === key);
      if (hit && hit.default !== undefined) return String(hit.default);
      return "";
    }
    if (schema && typeof schema === "object") {
      const hit = schema[key];
      if (hit && typeof hit === "object" && hit.default !== undefined) {
        return String(hit.default);
      }
    }
    return "";
  }

  /** Valores de la mini-db para una compañía, el promedio, o null (custom). */
  _companyValues(companyId) {
    if (companyId === "custom") return null;
    const list = (COMPANIES_DB && COMPANIES_DB.companies) || [];
    if (!list.length) return null;
    const pool =
      companyId === "average"
        ? list
        : list.filter((c) => c.id === companyId);
    if (!pool.length) return null;
    const out = {};
    COMPANY_KEYS.forEach((key) => {
      const values = pool.map((c) => c[key]).filter((v) => typeof v === "number");
      if (values.length) {
        out[key] = values.reduce((a, b) => a + b, 0) / values.length;
      }
    });
    return out;
  }

  /** Al cambiar el desplegable: rellena y bloquea, o libera, los campos. */
  _applyCompany(companyId) {
    const opt = this._opt;
    if (!opt || !opt.values) return;
    opt.values.company = companyId;
    const resolved = this._companyValues(companyId);
    const scope = this._dlgHost || this._shadow;
    scope.querySelectorAll("input[data-opt-key]").forEach((input) => {
      const key = input.getAttribute("data-opt-key");
      if (resolved && key in resolved) {
        input.value = String(resolved[key]);
        input.disabled = true;
        opt.values[key] = String(resolved[key]);
      } else {
        input.disabled = false;
      }
    });
  }

  _mapApiError(err) {
    const code = err && (err.code || (err.data && err.data.code));
    const message = (err && (err.message || err.data?.message)) || "";
    if (code === "unauthorized" || code === "forbidden" || /40[13]/.test(String(message))) {
      return this._t("opt_forbidden");
    }
    const detail = message ? ` (${escapeHtml(message)})` : "";
    return `${this._t("opt_error")}${detail}`;
  }

  async _submitOptions() {
    const opt = this._opt;
    if (!opt || opt.phase !== "form") return;
    opt.phase = "saving";
    this._render();
    try {
      // El flujo nativo puede tener varios pasos (compañía -> valores);
      // se avanza automáticamente mientras no haya errores de formulario.
      for (let i = 0; i < 3; i++) {
        const payload = {};
        (opt.schemaKeys || Object.keys(opt.values)).forEach((key) => {
          if (key in opt.values) payload[key] = opt.values[key];
        });
        const step = await this._hass.callApi(
          "POST",
          `config/config_entries/options/flow/${opt.flowId}`,
          payload
        );
        if (step && step.type === "form" && !(step.errors || []).length) {
          opt.step = step;
          opt.formErrors = null;
          opt.schemaKeys = this._schemaKeysOf(step);
          continue;
        }
        if (step && step.type === "form") {
          opt.step = step;
          opt.formErrors = step.errors || null;
        } else {
          opt.phase = "done";
          opt.flowId = null;
        }
        break;
      }
    } catch (err) {
      opt.phase = "error";
      opt.error = this._mapApiError(err);
    }
    this._render();
  }

  /** Nombres de campo que declara un paso (o null si el backend no los envía). */
  _schemaKeysOf(step) {
    const schema = step && step.data_schema;
    if (Array.isArray(schema)) {
      return schema.filter((item) => item && item.name).map((item) => item.name);
    }
    if (schema && typeof schema === "object") return Object.keys(schema);
    return null;
  }

  async _closeOptions() {
    const opt = this._opt;
    this._opt = null;
    if (opt && opt.flowId) {
      try {
        await this._hass.callApi(
          "DELETE",
          `config/config_entries/options/flow/${opt.flowId}`
        );
      } catch (err) {
        // El flujo ya puede haber caducado: cerrar no debe fallar en silencio visible.
      }
    }
    this._render();
  }

  _optDialogHtml() {
    const opt = this._opt;
    let body = "";
    if (opt.phase === "loading" || opt.phase === "saving") {
      body = `<div class="dialog-msg">${this._t(opt.phase === "loading" ? "opt_loading" : "opt_saving")}</div>`;
    } else if (opt.phase === "done") {
      body = `<div class="dialog-msg good">${this._t("opt_done")}</div>`;
    } else if (opt.phase === "error") {
      body = `<div class="dialog-msg bad">${opt.error}</div>`;
    } else {
      const errors = opt.formErrors || {};
      const company = opt.values.company || "custom";
      const locked = company !== "custom";
      const companyOptions =
        ((COMPANIES_DB && COMPANIES_DB.companies) || [])
          .map(
            (c) =>
              `<option value="${escapeHtml(c.id)}"${
                company === c.id ? " selected" : ""
              }>${escapeHtml(c.name)}</option>`
          )
          .join("") +
        `<option value="average"${company === "average" ? " selected" : ""}>${escapeHtml(
          this._t("opt_company_average")
        )}</option>` +
        `<option value="custom"${company === "custom" ? " selected" : ""}>${escapeHtml(
          this._t("opt_company_custom")
        )}</option>`;
      body = `
        <label class="field">
          <span>${this._t("opt_company")}</span>
          <select data-opt-key="company">${companyOptions}</select>
          <span class="hint">${escapeHtml(this._t("opt_company_hint"))}</span>
        </label>`;
      OPTION_GROUPS.forEach((group) => {
        body += `<div class="opt-group">${escapeHtml(this._t(group.key))}</div>`;
        body += OPTION_FIELDS.filter((field) => group.fields.includes(field.key))
          .map(
            (field) => `
          <label class="field">
            <span>${this._t(`opt_${field.key}`)}</span>
            <input type="number" step="${field.step}" data-opt-key="${field.key}"${
              locked && COMPANY_KEYS.includes(field.key) ? " disabled" : ""
            } value="${escapeHtml(
              opt.values[field.key] != null ? opt.values[field.key] : ""
            )}">
          </label>`
          )
          .join("");
      });
      const errorList = Object.values(errors);
      if (errorList.length) {
        body += `<div class="dialog-msg bad">${escapeHtml(errorList.join(" · "))}</div>`;
      }
    }
    const save =
      opt.phase === "form"
        ? `<button class="btn primary" data-opt-save>${this._t("opt_save")}</button>`
        : "";
    return `
      <div class="overlay">
        <div class="dialog" role="dialog" aria-label="${escapeHtml(this._t("opt_title"))}">
          <div class="dialog-head"><span>${escapeHtml(this._t("opt_title"))}</span></div>
          <div class="dialog-body">${body}</div>
          <div class="dialog-foot">
            <button class="btn" data-opt-cancel>${this._t("opt_cancel")}</button>
            ${save}
          </div>
        </div>
      </div>`;
  }

  // ---- render ------------------------------------------------------------

  _render() {
    if (!this._main || !this._config) return;
    this._main.innerHTML = this._buildHtml();
    this._bind();
    this._renderDialog();
  }

  /** Repinta solo el diálogo; el cuerpo de la tarjeta no se toca. */
  _renderDialog() {
    if (!this._dlgHost) return;
    // Firma del estado del diálogo: si no cambia, no se reescribe el DOM.
    // Sin esta guarda, cada refresco de hass (cualquier entidad del hogar)
    // reconstruía el diálogo y robaba el foco de los inputs en marcha.
    const sig = this._opt
      ? JSON.stringify([
          this._opt.phase,
          this._opt.flowId,
          this._opt.step && this._opt.step.step_id,
          this._opt.formErrors,
          this._opt.error,
          this._opt.values && this._opt.values.company,
        ])
      : "";
    if (sig === this._dlgSig) return;
    this._dlgSig = sig;
    this._dlgHost.innerHTML = this._opt ? this._optDialogHtml() : "";
    this._bindDialog();
  }

  _bind() {
    const chips = this._shadow.querySelectorAll("button.chip[data-day]");
    chips.forEach((chip) => {
      chip.addEventListener("click", () => {
        this._selected = chip.getAttribute("data-day");
        this._render();
      });
    });
    const gear = this._shadow.querySelector("button.gear");
    if (gear) {
      gear.addEventListener("click", () => this._openOptions());
    }
  }

  _bindDialog() {
    const scope = this._dlgHost || this._shadow;
    const select = scope.querySelector("select[data-opt-key]");
    if (select) {
      select.addEventListener("change", () => this._applyCompany(select.value));
    }
    const inputs = scope.querySelectorAll("input[data-opt-key]");
    inputs.forEach((input) => {
      input.addEventListener("input", () => {
        if (this._opt && this._opt.values) {
          this._opt.values[input.getAttribute("data-opt-key")] = input.value;
        }
      });
    });
    const save = scope.querySelector("button[data-opt-save]");
    if (save) {
      save.addEventListener("click", () => this._submitOptions());
    }
    const cancel = scope.querySelector("button[data-opt-cancel]");
    if (cancel) {
      cancel.addEventListener("click", () => this._closeOptions());
    }
  }

  _errorHtml(message) {
    return `
      <ha-card>
        <div class="wrap error">
          <ha-icon icon="mdi:alert-circle-outline"></ha-icon>
          <span>${message}</span>
        </div>
      </ha-card>`;
  }

  dayLabelDate(dayKey) {
    const date = new Date();
    if (dayKey === "yesterday") date.setDate(date.getDate() - 1);
    if (dayKey === "tomorrow") date.setDate(date.getDate() + 1);
    if (this._lang() === "es") {
      const parts = new Intl.DateTimeFormat("es-ES", {
        weekday: "long",
        day: "numeric",
        month: "long",
      }).formatToParts(date);
      const get = (type) => (parts.find((part) => part.type === type) || {}).value || "";
      const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
      return `${cap(get("weekday"))} ${get("day")} de ${cap(get("month"))}`;
    }
    const formatted = new Intl.DateTimeFormat(this._locale(), {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }

  _buildHtml() {
    const state = this._state();
    if (!state) {
      return this._errorHtml(
        escapeHtml(this._t("entity_missing", { entity: this._config.entity }))
      );
    }
    const attrs = state.attributes || {};
    const availableDays = DAY_ORDER.filter(
      (day) => Array.isArray(attrs[day]) && attrs[day].length > 0
    );
    if (!availableDays.length) {
      return this._errorHtml(escapeHtml(this._t("no_data")));
    }
    // La selección se mantiene aunque el día esté vacío: el aviso de
    // publicación es precisamente lo que debe verse en ese caso.

    const hours = attrs[this._selected] || [];
    const currentIdx = this._currentHourIndex(hours);
    const unit = this._unit();
    const locale = this._locale();

    // Chip "ahora" con el valor de la hora en curso.
    let nowChip = "";
    const nowRow = this._selected === "today" ? hours[currentIdx] : null;
    if (nowRow) {
      const meta = this._periodMeta(nowRow.period);
      nowChip = `
        <div class="now">
          <span class="now-badge" title="${escapeHtml(meta.label)}">
            <span class="dot" style="background:${meta.color}"></span>
            <svg class="now-arrow" viewBox="0 0 9 7" aria-hidden="true"><path d="M4.5 7 L0 0 H9 Z" fill="var(--primary-color, #03a9f4)"/></svg>
          </span>
          <div>
            <div class="now-value">${fmtNum(this._barValue(nowRow), 3, locale)} ${unit}</div>
            <div class="now-label">${escapeHtml(this._t("now_prefix"))}${escapeHtml(meta.label)}</div>
          </div>
        </div>`;
    }

    const chips = this._config.days
      .map((day) => {
        const active = day === this._selected;
        return `<button class="chip${active ? " active" : ""}" data-day="${day}">${this._t(DAY_KEYS[day])}</button>`;
      })
      .join("");

    const chart = hours.length
      ? this._chartSvg(hours, currentIdx)
      : `<div class="empty">
           <ha-icon icon="mdi:clock-outline"></ha-icon>
           <span>${
             this._selected === "tomorrow" && this._nowHour() < PUBLISH_HOUR
               ? escapeHtml(this._t("publish_notice"))
               : escapeHtml(this._t("no_prices_yet"))
           }</span>
         </div>`;

    const legend =
      `<span class="legend-item"><span class="bar-swatch"></span>${this._t("energy")}</span>` +
      // Misma textura cebra a 45º que las copas de la gráfica.
      `<span class="legend-item"><svg class="bar-swatch-svg" viewBox="0 0 10 10" aria-hidden="true"><defs><pattern id="pvpc-zebra-lg" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect width="2.4" height="6" fill="var(--card-background-color, #fff)" opacity="0.5"/></pattern></defs><rect width="10" height="10" rx="2" fill="var(--secondary-text-color, #999)" opacity="0.75"/><rect width="10" height="10" rx="2" fill="url(#pvpc-zebra-lg)"/></svg>${this._t("charges")}</span>` +
      Object.entries(PERIOD_META)
        .map(([key]) => {
          const meta = this._periodMeta(key);
          return `<span class="legend-item"><span class="dot" style="background:${meta.color}"></span>${escapeHtml(meta.label)}</span>`;
        })
        .join("");

    const stats =
      this._config.show_stats && hours.length
        ? this._statsHtml(hours, unit)
        : "";

    const consumptionNote =
      this._config.mode === "cost" && this._config.consumption_kw != null
        ? `<div class="note">${escapeHtml(
            this._t("consumption_note", {
              kw: fmtNum(this._config.consumption_kw, 2, locale),
            })
          )}</div>`
        : "";

    const gear = `
      <button class="gear" title="${escapeHtml(this._t("gear_label"))}" aria-label="${escapeHtml(
        this._t("gear_label")
      )}">
        <ha-icon icon="mdi:cog"></ha-icon>
      </button>`;

    return `
      <ha-card>
        <div class="wrap">
          ${gear}
          <div class="head">
            <div class="head-left">
              <div class="title">
                <ha-icon icon="mdi:lightning-bolt"></ha-icon>
                <span>${escapeHtml(this._config.title)}</span>
              </div>
              <div class="subtitle">${escapeHtml(this.dayLabelDate(this._selected))}</div>
            </div>
            ${nowChip}
          </div>
          <div class="chips">${chips}</div>
          <div class="chart">${chart}</div>
          <div class="legend">${legend}</div>
          ${consumptionNote}
          ${stats}
        </div>
      </ha-card>`;
  }

  _chartSvg(hours, currentIdx) {
    const locale = this._locale();
    const values = hours.map((row) => this._barValue(row));
    // El techo del eje queda apenas por encima del máximo real (+0,10 €).
    // Los techos «bonitos» redondeados (p. ej. 1 €) dejaban media gráfica
    // en blanco en los días baratos.
    const axisMax = Math.max(...values) + 0.1;
    const width = 560;
    const height = 236;
    const padLeft = 44;
    const padRight = 10;
    const padTop = 18;
    const padBottom = 26;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;
    const count = hours.length;
    const slot = innerW / count;
    const barW = slot * 0.66;
    const yPos = (value) => padTop + innerH - (value / axisMax) * innerH;

    // Patrón «cebra» a 45º: rallas con el color de fondo de la tarjeta,
    // para distinguir de un vistazo la copa (cargos) de la base (energía).
    const defs = `<defs><pattern id="pvpc-zebra" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect width="2.4" height="6" fill="var(--card-background-color, #fff)" opacity="0.5"/></pattern></defs>`;

    let grid = "";
    for (let step = 0; step <= 4; step += 1) {
      const value = (axisMax * step) / 4;
      const y = yPos(value);
      const dash = step ? ' stroke-dasharray="3 4" opacity="0.55"' : "";
      grid += `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="var(--divider-color, rgba(0,0,0,0.12))" stroke-width="1"${dash}/>`;
      grid += `<text x="${padLeft - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--secondary-text-color, #777)">${fmtNum(value, 2, locale)}</text>`;
    }

    let columns = "";
    let bars = "";
    let separators = "";
    hours.forEach((row, index) => {
      const total = values[index];
      const energy = this._lineValue(row);
      const x = padLeft + index * slot + (slot - barW) / 2;
      const bottom = padTop + innerH;
      let yTotal = yPos(total);
      if (bottom - yTotal < 1.5) yTotal = bottom - 1.5;
      let yEnergy = yPos(energy);
      if (yEnergy < yTotal) yEnergy = yTotal;
      if (yEnergy > bottom - 1) yEnergy = bottom - 1;
      const meta = this._periodMeta(row.period);
      const isNow = index === currentIdx;
      const totalHeight = bottom - yTotal;
      const baseHeight = bottom - yEnergy;
      const copaHeight = yEnergy - yTotal;
      const tooltip = `<title>${row.hour} · ${escapeHtml(
        meta.label
      )}&#10;${this._t("tooltip_energy")} ${fmtEur(
        row.eur_kwh,
        3,
        locale
      )}/kWh&#10;${this._t("tooltip_charges")} ${fmtEur(
        row.total_kwh - row.eur_kwh,
        3,
        locale
      )}/kWh&#10;${this._t("tooltip_total")} ${fmtEur(
        row.total_kwh,
        3,
        locale
      )}/kWh</title>`;
      // Hora actual: columna tenue desde la base hasta encima de la flecha.
      if (isNow) {
        const colTop = padTop - 12;
        columns += `<rect x="${x.toFixed(1)}" y="${colTop.toFixed(
          1
        )}" width="${barW.toFixed(1)}" height="${(bottom - colTop).toFixed(
          1
        )}" rx="2.5" fill="var(--primary-color, #03a9f4)" opacity="0.25"/>`;
      }
      // Copa (resto de costes): opacidad reducida, con divisor respecto a la base.
      if (copaHeight >= 0.5) {
        bars += `<rect x="${x.toFixed(1)}" y="${yTotal.toFixed(1)}" width="${barW.toFixed(
          1
        )}" height="${copaHeight.toFixed(1)}" rx="2.5" fill="${
          meta.color
        }" opacity="0.75">${tooltip}</rect>`;
        // Rallas 45º encima de la copa: los cargos quedan marcados también
        // por textura, no solo por el alpha.
        bars += `<rect x="${x.toFixed(1)}" y="${yTotal.toFixed(1)}" width="${barW.toFixed(
          1
        )}" height="${copaHeight.toFixed(1)}" rx="2.5" fill="url(#pvpc-zebra)" pointer-events="none"/>`;
        separators += `<line class="seg" x1="${x.toFixed(1)}" y1="${yEnergy.toFixed(
          1
        )}" x2="${(x + barW).toFixed(1)}" y2="${yEnergy.toFixed(
          1
        )}" stroke="var(--card-background-color, #fff)" stroke-width="1"/>`;
      }
      // Base (precio de la energía): opacidad completa.
      bars += `<rect x="${x.toFixed(1)}" y="${yEnergy.toFixed(1)}" width="${barW.toFixed(
        1
      )}" height="${baseHeight.toFixed(1)}" rx="2.5" fill="${
        meta.color
      }">${tooltip}</rect>`;
      if (isNow) {
        const cx = x + barW / 2;
        bars += `<path d="M ${cx.toFixed(1)} ${padTop - 3} l 4.5 -7 h -9 z" fill="var(--primary-color, #03a9f4)"/>`;
      }
    });

    let labels = "";
    for (let index = 0; index < count; index += 3) {
      const cx = padLeft + index * slot + slot / 2;
      labels += `<text x="${cx.toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="10" fill="var(--secondary-text-color, #777)">${hours[index].hour.slice(0, 2)}</text>`;
    }

    const average = values.reduce((sum, value) => sum + value, 0) / count;
    const avgY = yPos(average);
    const avgLine = `<line x1="${padLeft}" y1="${avgY.toFixed(1)}" x2="${width - padRight}" y2="${avgY.toFixed(1)}" stroke="var(--primary-color, #03a9f4)" stroke-width="0.8" stroke-dasharray="5 4" opacity="0.7"/><text x="${width - padRight}" y="${(avgY - 5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--primary-color, #03a9f4)">${escapeHtml(
      this._t("avg_short")
    )} ${fmtNum(average, 3, locale)}</text>`;

    return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(
      this._t("chart_aria")
    )}" preserveAspectRatio="xMidYMid meet">${defs}${grid}${columns}${bars}${separators}${avgLine}${labels}</svg>`;
  }

  _statsHtml(hours, unit) {
    const locale = this._locale();
    const rows = hours.map((row) => ({ row, value: this._barValue(row) }));
    const average =
      rows.reduce((sum, item) => sum + item.value, 0) / rows.length;
    const cheapest = rows.reduce((min, item) =>
      item.value < min.value ? item : min
    );
    const mostExpensive = rows.reduce((max, item) =>
      item.value > max.value ? item : max
    );
    return `
      <div class="stats">
        <div class="stat">
          <div class="stat-label">${this._t("avg")}</div>
          <div class="stat-value">${fmtNum(average, 3, locale)} ${unit}</div>
        </div>
        <div class="stat">
          <div class="stat-label">${this._t("cheapest")}</div>
          <div class="stat-value good"><span class="stat-hours">${hourRange(cheapest.row.hour)}</span><span class="stat-price">${fmtNum(cheapest.value, 3, locale)} ${unit}</span></div>
        </div>
        <div class="stat">
          <div class="stat-label">${this._t("priciest")}</div>
          <div class="stat-value bad"><span class="stat-hours">${hourRange(mostExpensive.row.hour)}</span><span class="stat-price">${fmtNum(mostExpensive.value, 3, locale)} ${unit}</span></div>
        </div>
      </div>`;
  }
}

const STYLES = `
  :host { display: block; }
  .wrap { padding: 16px 16px 12px; box-sizing: border-box; color: var(--primary-text-color, #000); position: relative; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding-right: 30px; }
  .title { display: flex; align-items: center; gap: 8px; font-size: 1.25em; font-weight: 500; }
  .title ha-icon { --mdc-icon-size: 24px; color: var(--primary-color, #03a9f4); }
  .subtitle { margin-top: 2px; font-size: 0.8em; color: var(--secondary-text-color, #777); }
  .now { display: flex; align-items: center; gap: 8px; text-align: right; }
  .now-value { font-size: 1.05em; font-weight: 600; white-space: nowrap; }
  .now-label { font-size: 0.72em; color: var(--secondary-text-color, #777); }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; flex: 0 0 auto; }
  /* Caja redondeada del chip «ahora»: punto del periodo + flecha de la
     hora actual de la gráfica, sobre el azul tenue de la columna now. */
  .now-badge {
    position: relative; flex: 0 0 auto; width: 26px; height: 26px;
    border-radius: 9px; display: inline-flex; align-items: center; justify-content: center;
    background: var(--primary-color, #03a9f4);
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 25%, transparent);
  }
  .now-arrow { position: absolute; width: 9px; height: 7px; }
  .gear {
    position: absolute; top: 10px; right: 10px; z-index: 2;
    background: none; border: none; padding: 4px; border-radius: 6px;
    color: var(--secondary-text-color, #777); cursor: pointer;
  }
  .gear:hover { color: var(--primary-color, #03a9f4); }
  .gear ha-icon { --mdc-icon-size: 20px; }
  .chips { display: flex; gap: 6px; margin: 12px 0 10px; flex-wrap: wrap; }
  .chip {
    border: 1px solid var(--divider-color, rgba(0,0,0,0.12));
    background: transparent;
    color: var(--primary-text-color, #000);
    border-radius: 16px;
    padding: 4px 14px;
    font-size: 0.82em;
    cursor: pointer;
    font-family: inherit;
  }
  .chip.active {
    background: var(--primary-color, #03a9f4);
    border-color: var(--primary-color, #03a9f4);
    color: var(--text-primary-color, #fff);
  }
  .chart { margin: 0 -4px; }
  .chart svg { width: 100%; height: auto; display: block; font-family: inherit; }
  .empty, .error {
    display: flex; align-items: center; justify-content: center; gap: 10px;
    min-height: 120px; text-align: center;
    color: var(--secondary-text-color, #777); font-size: 0.9em; line-height: 1.5;
  }
  .error ha-icon, .empty ha-icon { --mdc-icon-size: 28px; }
  .legend { display: flex; gap: 14px; margin-top: 8px; flex-wrap: wrap; }
  .legend-item { display: inline-flex; align-items: center; gap: 6px; font-size: 0.75em; color: var(--secondary-text-color, #777); }
  .bar-swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; background: var(--secondary-text-color, #999); }
  .bar-swatch-svg { display: inline-block; width: 10px; height: 10px; }
  .note { margin-top: 8px; font-size: 0.75em; color: var(--secondary-text-color, #777); }
  .stats {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
    margin-top: 12px; padding-top: 12px;
    border-top: 1px solid var(--divider-color, rgba(0,0,0,0.12));
  }
  .stat-label { font-size: 0.72em; color: var(--secondary-text-color, #777); }
  .stat-value { font-size: 0.95em; font-weight: 600; margin-top: 2px; }
  .stat-hours { display: block; font-size: 0.82em; font-weight: 500; color: var(--secondary-text-color, #777); }
  .stat-price { display: block; }
  .stat-value.good { color: var(--success-color, #43a047); }
  .stat-value.bad { color: var(--error-color, #e53935); }
  .overlay {
    position: fixed; inset: 0; z-index: 99;
    background: rgba(0, 0, 0, 0.45);
    display: flex; align-items: center; justify-content: center;
  }
  .dialog {
    background: var(--card-background-color, #fff);
    color: var(--primary-text-color, #000);
    border-radius: 12px; padding: 16px;
    width: min(420px, 92vw); max-height: 80vh; overflow: auto;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    box-sizing: border-box;
  }
  .dialog-head { font-weight: 600; margin-bottom: 10px; }
  .dialog-body { display: flex; flex-direction: column; gap: 10px; }
  .dialog-msg { font-size: 0.9em; color: var(--secondary-text-color, #777); }
  .dialog-msg.good { color: var(--success-color, #43a047); }
  .dialog-msg.bad { color: var(--error-color, #e53935); }
  .field { display: flex; flex-direction: column; gap: 4px; font-size: 0.85em; }
  .field input, .field select {
    padding: 6px 8px; border-radius: 8px;
    border: 1px solid var(--divider-color, rgba(0,0,0,0.12));
    background: var(--secondary-background-color, #f5f5f5);
    color: inherit; font-family: inherit;
  }
  .field input:disabled { opacity: 0.55; cursor: not-allowed; }
  .field .hint { font-size: 0.85em; color: var(--secondary-text-color, #777); }
  .opt-group {
    margin: 10px 0 2px; font-size: 0.72em; font-weight: 600;
    letter-spacing: 0.4px; text-transform: uppercase;
    color: var(--secondary-text-color, #777);
    border-top: 1px solid var(--divider-color, rgba(0,0,0,0.12));
    padding-top: 8px;
  }
  .opt-group:first-of-type { border-top: none; padding-top: 0; margin-top: 4px; }
  .dialog-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
  .btn {
    border-radius: 8px; padding: 6px 14px; cursor: pointer;
    font-family: inherit; font-size: 0.85em;
    border: 1px solid var(--divider-color, rgba(0,0,0,0.12));
    background: transparent; color: inherit;
  }
  .btn.primary {
    background: var(--primary-color, #03a9f4);
    border-color: var(--primary-color, #03a9f4);
    color: var(--text-primary-color, #fff);
  }
  @media (max-width: 420px) {
    .head { flex-direction: column; }
    .now { text-align: left; }
  }
`;

customElements.define("pvpc-card", PvpcCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "pvpc-card",
  name: "PVPC cost card",
  description:
    "Gráfica del coste horario total de la electricidad (PVPC 2.0TD): energía + peajes + impuestos.",
});