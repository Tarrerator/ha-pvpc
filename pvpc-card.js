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
 *   entity: sensor.pvpc_price   # opcional
 *   title: Coste de la luz      # opcional
 *   mode: price                 # price (€/kWh) | cost (€/h)
 *   consumption_kw: 0.9         # opcional, para modo cost
 *   days: [today, tomorrow]     # días mostrables en los chips
 */

const PVPC_CARD_VERSION = "0.3.0";
const DEFAULT_ENTITY = "sensor.pvpc_price";
// e·sios publica la tarifa del día siguiente a las 22:00 hora peninsular.
const PUBLISH_HOUR = 22;

const PERIOD_META = {
  P1: { label: "P1 punta", color: "var(--error-color, #e53935)" },
  P2: { label: "P2 llano", color: "var(--warning-color, #fb8c00)" },
  P3: { label: "P3 valle", color: "var(--success-color, #43a047)" },
};

const DAY_LABELS = { yesterday: "Ayer", today: "Hoy", tomorrow: "Mañana" };
const DAY_ORDER = ["yesterday", "today", "tomorrow"];

function fmtNum(value, digits = 3) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtEur(value, digits = 3) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return fmtNum(value, digits) + " €";
}

function dayLabelDate(dayKey) {
  const date = new Date();
  if (dayKey === "yesterday") date.setDate(date.getDate() - 1);
  if (dayKey === "tomorrow") date.setDate(date.getDate() + 1);
  const parts = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).formatToParts(date);
  const get = (type) => (parts.find((part) => part.type === type) || {}).value || "";
  const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  return `${cap(get("weekday"))} ${get("day")} de ${cap(get("month"))}`;
}

function niceCeil(value) {
  if (value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const fraction = value / 10 ** exponent;
  let nice;
  if (fraction <= 1) nice = 1;
  else if (fraction <= 2) nice = 2;
  else if (fraction <= 2.5) nice = 2.5;
  else if (fraction <= 5) nice = 5;
  else nice = 10;
  return nice * 10 ** exponent;
}

class PvpcCard extends HTMLElement {
  constructor() {
    super();
    this._config = null;
    this._hass = null;
    this._selected = "today";
    this._shadow = this.attachShadow({ mode: "open" });
  }

  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("pvpc-card: se requiere un objeto de configuración");
    }
    const days = Array.isArray(config.days)
      ? config.days.filter((day) => DAY_ORDER.includes(day))
      : [];
    this._config = {
      entity: config.entity || DEFAULT_ENTITY,
      title: config.title != null ? String(config.title) : "Coste de la luz",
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

  /**
   * Formulario de configuración para el editor visual de Lovelace.
   * El frontend actual (HA 2026.12) solo habilita el modo GUI si la clase
   * de la tarjeta expone getConfigForm()/getConfigElement()/getConfigEditor()
   * como método estático; el getConfig() de instancia ya no se consulta.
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
    if (!this._shadow || !this._config) return;
    this._shadow.innerHTML = `<style>${STYLES}</style>${this._buildHtml()}`;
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

  _buildHtml() {
    const state = this._state();
    if (!state) {
      return this._errorHtml(
        `Entidad «${this._config.entity}» no encontrada. ` +
          "¿Está instalada la integración PVPC?"
      );
    }
    const attrs = state.attributes || {};
    const availableDays = DAY_ORDER.filter(
      (day) => Array.isArray(attrs[day]) && attrs[day].length > 0
    );
    if (!availableDays.length) {
      return this._errorHtml(
        "La entidad todavía no trae datos horarios. " +
          "Los precios del día D se publican a las 22:00."
      );
    }
    // La selección se mantiene aunque el día esté vacío: el aviso de
    // publicación es precisamente lo que debe verse en ese caso.

    const hours = attrs[this._selected] || [];
    const currentIdx = this._currentHourIndex(hours);
    const unit = this._unit();

    const updated = attrs.updated_at
      ? new Date(attrs.updated_at).toLocaleTimeString("es-ES", {
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;

    // Chip "ahora" con el valor de la hora en curso.
    let nowChip = "";
    const nowRow = this._selected === "today" ? hours[currentIdx] : null;
    if (nowRow) {
      const meta = PERIOD_META[nowRow.period] || PERIOD_META.P2;
      nowChip = `
        <div class="now">
          <span class="dot" style="background:${meta.color}"></span>
          <div>
            <div class="now-value">${fmtNum(this._barValue(nowRow))} ${unit}</div>
            <div class="now-label">ahora · ${meta.label}</div>
          </div>
        </div>`;
    }

    const chips = this._config.days
      .map((day) => {
        const active = day === this._selected;
        return `<button class="chip${active ? " active" : ""}" data-day="${day}">${DAY_LABELS[day]}</button>`;
      })
      .join("");

    const chart = hours.length
      ? this._chartSvg(hours, currentIdx)
      : `<div class="empty">
           <ha-icon icon="mdi:clock-outline"></ha-icon>
           <span>${
             this._selected === "tomorrow" && this._nowHour() < PUBLISH_HOUR
               ? "La previsión para mañana estará disponible a las 22h."
               : "Aún no hay precios publicados para este día."
           }</span>
         </div>`;

    const legend =
      `<span class="legend-item"><span class="bar-swatch"></span>Energía</span>` +
      `<span class="legend-item"><span class="bar-swatch dim"></span>Cargos</span>` +
      Object.entries(PERIOD_META)
        .map(
          ([key, meta]) =>
            `<span class="legend-item"><span class="dot" style="background:${meta.color}"></span>${meta.label}</span>`
        )
        .join("");

    const stats =
      this._config.show_stats && hours.length
        ? this._statsHtml(hours, unit)
        : "";

    const consumptionNote =
      this._config.mode === "cost" && this._config.consumption_kw != null
        ? `<div class="note">Coste estimado con un consumo medio de ${fmtNum(
            this._config.consumption_kw,
            2
          )} kW.</div>`
        : "";

    const subParts = [dayLabelDate(this._selected), "Tarifa PVPC"];
    if (updated) subParts.push(`Actualizado a las ${updated}`);

    return `
      <ha-card>
        <div class="wrap">
          <div class="head">
            <div class="head-left">
              <div class="title">
                <ha-icon icon="mdi:lightning-bolt"></ha-icon>
                <span>${this._config.title}</span>
              </div>
              <div class="subtitle">${subParts.join(" · ")}</div>
            </div>
            ${nowChip}
          </div>
          <div class="chips">${chips}</div>
          <div class="chart">${chart}</div>
          <div class="legend">${legend}</div>
          ${consumptionNote}
          ${stats}
          <div class="foot">
            Datos: e·sios (REE) · pvpc-card v${PVPC_CARD_VERSION}
          </div>
        </div>
      </ha-card>`;
  }

  _chartSvg(hours, currentIdx) {
    const values = hours.map((row) => this._barValue(row));
    const maxValue = niceCeil(Math.max(...values) * 1.1);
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
    const yPos = (value) => padTop + innerH - (value / maxValue) * innerH;

    let grid = "";
    for (let step = 0; step <= 4; step += 1) {
      const value = (maxValue * step) / 4;
      const y = yPos(value);
      const dash = step ? ' stroke-dasharray="3 4" opacity="0.55"' : "";
      grid += `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="var(--divider-color, rgba(0,0,0,0.12))" stroke-width="1"${dash}/>`;
      grid += `<text x="${padLeft - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--secondary-text-color, #777)">${fmtNum(value, 2)}</text>`;
    }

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
      const meta = PERIOD_META[row.period] || PERIOD_META.P2;
      const isNow = index === currentIdx;
      const totalHeight = bottom - yTotal;
      const baseHeight = bottom - yEnergy;
      const copaHeight = yEnergy - yTotal;
      const tooltip = `<title>${row.hour} · ${meta.label}&#10;Energía: ${fmtEur(
        row.eur_kwh
      )}/kWh&#10;Cargos: ${fmtEur(row.total_kwh - row.eur_kwh)}/kWh&#10;Total: ${fmtEur(
        row.total_kwh
      )}/kWh</title>`;
      // Copa (resto de costes): opacidad reducida, con divisor respecto a la base.
      if (copaHeight >= 0.5) {
        bars += `<rect x="${x.toFixed(1)}" y="${yTotal.toFixed(1)}" width="${barW.toFixed(
          1
        )}" height="${copaHeight.toFixed(1)}" rx="2.5" fill="${
          meta.color
        }" opacity="0.75">${tooltip}</rect>`;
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
        bars += `<rect x="${x.toFixed(1)}" y="${yTotal.toFixed(1)}" width="${barW.toFixed(
          1
        )}" height="${totalHeight.toFixed(
          1
        )}" rx="2.5" fill="none" stroke="var(--primary-color, #03a9f4)" stroke-width="1.5"/>`;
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
    const avgLine = `<line x1="${padLeft}" y1="${avgY.toFixed(1)}" x2="${width - padRight}" y2="${avgY.toFixed(1)}" stroke="var(--primary-color, #03a9f4)" stroke-width="0.8" stroke-dasharray="5 4" opacity="0.7"/><text x="${width - padRight}" y="${(avgY - 5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--primary-color, #03a9f4)">media ${fmtNum(average)}</text>`;

    return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Gráfica de coste por hora" preserveAspectRatio="xMidYMid meet">${grid}${bars}${separators}${avgLine}${labels}</svg>`;
  }

  _statsHtml(hours, unit) {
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
          <div class="stat-label">Media</div>
          <div class="stat-value">${fmtNum(average)} ${unit}</div>
        </div>
        <div class="stat">
          <div class="stat-label">Más barata</div>
          <div class="stat-value good">${cheapest.row.hour} · ${fmtNum(cheapest.value)}</div>
        </div>
        <div class="stat">
          <div class="stat-label">Más cara</div>
          <div class="stat-value bad">${mostExpensive.row.hour} · ${fmtNum(mostExpensive.value)}</div>
        </div>
      </div>`;
  }
}

const STYLES = `
  :host { display: block; }
  .wrap { padding: 16px 16px 12px; box-sizing: border-box; color: var(--primary-text-color, #000); }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .title { display: flex; align-items: center; gap: 8px; font-size: 1.25em; font-weight: 500; }
  .title ha-icon { --mdc-icon-size: 24px; color: var(--primary-color, #03a9f4); }
  .subtitle { margin-top: 2px; font-size: 0.8em; color: var(--secondary-text-color, #777); }
  .now { display: flex; align-items: center; gap: 8px; text-align: right; }
  .now-value { font-size: 1.05em; font-weight: 600; white-space: nowrap; }
  .now-label { font-size: 0.72em; color: var(--secondary-text-color, #777); }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; flex: 0 0 auto; }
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
  .bar-swatch.dim { opacity: 0.75; }
  .note { margin-top: 8px; font-size: 0.75em; color: var(--secondary-text-color, #777); }
  .stats {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
    margin-top: 12px; padding-top: 12px;
    border-top: 1px solid var(--divider-color, rgba(0,0,0,0.12));
  }
  .stat-label { font-size: 0.72em; color: var(--secondary-text-color, #777); }
  .stat-value { font-size: 0.95em; font-weight: 600; margin-top: 2px; }
  .stat-value.good { color: var(--success-color, #43a047); }
  .stat-value.bad { color: var(--error-color, #e53935); }
  .foot { margin-top: 10px; font-size: 0.68em; color: var(--secondary-text-color, #777); text-align: right; }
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
