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
 *   - La hora actual se marca con una columna tenue (25 %) desde la base
 *     hasta encima de la flecha, en lugar del contorno de la barra.
 *   - Traducciones: castellano, inglés, catalán, gallego y euskara.
 *
 * v0.5.3:
 *   - El chip «ahora» lleva un badge redondeado con el punto del periodo
 *     y la flecha de la hora actual de la gráfica, sobre el azul tenue
 *     de la columna now.
 *
 * v0.5.4:
 *   - La configuración vive solo en la integración: se retiran el
 *     engranaje y el diálogo de opciones de la tarjeta.
 *   - Badge «ahora» más alto: punto y flecha apilados, sin solaparse.
 *   - Estadísticas del pie: la franja horaria acompaña al título y el
 *     precio ocupa la segunda línea, igual que la media.
 *
 * v0.5.5:
 *   - Chip «ahora»: se reduce el padding vertical, se abre el hueco
 *     entre la flecha y el punto y las esquinas del fondo quedan a la
 *     mitad.
 */

const PVPC_CARD_VERSION = "0.5.5";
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
    this._shadow = this.attachShadow({ mode: "open" });
    this._shadow.innerHTML =
      `<style>${STYLES}</style>` + `<div class="card-main"></div>`;
    this._main = this._shadow.querySelector(".card-main");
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

  // ---- render ------------------------------------------------------------

  _render() {
    if (!this._main || !this._config) return;
    this._main.innerHTML = this._buildHtml();
    this._bind();
  }

  _bind() {
    const chips = this._shadow.querySelectorAll("button.chip[data-day]");
    chips.forEach((chip) => {
      chip.addEventListener("click", () => {
        this._selected = chip.getAttribute("data-day");
        this._render();
      });
    });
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
            <svg class="now-arrow" viewBox="0 0 9 7" aria-hidden="true"><path d="M4.5 7 L0 0 H9 Z" fill="var(--primary-color, #03a9f4)"/></svg>
            <span class="dot" style="background:${meta.color}"></span>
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

    return `
      <ha-card>
        <div class="wrap">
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
          <div class="stat-label">${this._t("cheapest")} <span class="stat-range">(${hourRange(cheapest.row.hour)})</span></div>
          <div class="stat-value good">${fmtNum(cheapest.value, 3, locale)} ${unit}</div>
        </div>
        <div class="stat">
          <div class="stat-label">${this._t("priciest")} <span class="stat-range">(${hourRange(mostExpensive.row.hour)})</span></div>
          <div class="stat-value bad">${fmtNum(mostExpensive.value, 3, locale)} ${unit}</div>
        </div>
      </div>`;
  }
}

const STYLES = `
  :host { display: block; }
  .wrap { padding: 16px 16px 12px; box-sizing: border-box; color: var(--primary-text-color, #000); position: relative; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .title { display: flex; align-items: center; gap: 8px; font-size: 1.25em; font-weight: 500; }
  .title ha-icon { --mdc-icon-size: 24px; color: var(--primary-color, #03a9f4); }
  .subtitle { margin-top: 2px; font-size: 0.8em; color: var(--secondary-text-color, #777); }
  .now { display: flex; align-items: center; gap: 8px; text-align: right; }
  .now-value { font-size: 1.05em; font-weight: 600; white-space: nowrap; }
  .now-label { font-size: 0.72em; color: var(--secondary-text-color, #777); }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; flex: 0 0 auto; }
  /* Caja redondeada del chip «ahora»: flecha y punto del periodo
     apilados en columna, sin solaparse, sobre el azul tenue de la
     columna now. El ancho se acerca al de las barras de la gráfica. */
  .now-badge {
    flex: 0 0 auto; width: 16px; height: 33px;
    border-radius: 4px; display: inline-flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 8px;
    background: var(--primary-color, #03a9f4);
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 25%, transparent);
  }
  .now-badge .dot { width: 9px; height: 9px; }
  .now-arrow { width: 8px; height: 6px; }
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
  .stat-range { font-weight: 500; }
  .stat-value { font-size: 0.95em; font-weight: 600; margin-top: 2px; }
  .stat-value.good { color: var(--success-color, #43a047); }
  .stat-value.bad { color: var(--error-color, #e53935); }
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