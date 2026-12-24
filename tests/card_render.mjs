/**
 * Test de render de pvpc-card.js sin navegador.
 *
 * Ejecutar desde la raíz del repositorio::
 *
 *     node tests/card_render.mjs
 *
 * Carga el script de la tarjeta con stubs mínimos de HTMLElement y
 * customElements, inyecta datos simulados y comprueba que el HTML
 * generado contiene la gráfica, las barras y los elementos esperados.
 */

import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(
  path.join(__dirname, "..", "pvpc-card.js"),
  "utf8"
);

// Stubs mínimos del DOM para evaluar el script de la tarjeta.
globalThis.window = { customCards: [] };
globalThis.customElements = { define: () => {} };
function makeStubEl() {
  return {
    innerHTML: "",
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener: () => {},
  };
}
globalThis.HTMLElement = class {
  attachShadow() {
    const main = makeStubEl();
    const dlg = makeStubEl();
    return {
      innerHTML: "",
      querySelector: (sel) =>
        sel === ".card-main" ? main : sel === ".dialog-host" ? dlg : null,
      querySelectorAll: () => [],
    };
  }
};

const PvpcCard = eval(`${source}\n;PvpcCard;`);

// ---- datos simulados ------------------------------------------------------

const TOLLS = { P1: 0.097553, P2: 0.029267, P3: 0.003292 };
const TAX = 1.0511269632;
const VAT = 1.21;

function periodOfHour(hour) {
  if (hour >= 0 && hour < 8) return "P3";
  if (hour < 10) return "P2";
  if (hour < 14) return "P1";
  if (hour < 18) return "P2";
  if (hour < 22) return "P1";
  return "P2";
}

function makeDay(seed) {
  const hours = [];
  for (let i = 0; i < 24; i += 1) {
    const period = periodOfHour(i);
    let energy =
      0.12 +
      0.09 * Math.sin(((i - 5) / 24) * 2 * Math.PI) +
      0.05 * Math.sin(i / 1.7 + seed);
    energy = Math.min(0.35, Math.max(0.03, energy));
    const total = (energy + TOLLS[period]) * TAX * VAT;
    hours.push({
      hour: `${String(i).padStart(2, "0")}:00`,
      period,
      period_name: { P1: "punta", P2: "llano", P3: "valle" }[period],
      eur_mwh: Math.round(energy * 1000 * 100) / 100,
      eur_kwh: Math.round(energy * 100000) / 100000,
      total_kwh: Math.round(total * 100000) / 100000,
      eur_per_hour: Math.round(total * 0.9 * 10000) / 10000,
    });
  }
  return hours;
}

const hass = {
  states: {
    "sensor.pvpc_price": {
      state: "0.15",
      attributes: {
        today: makeDay(0),
        tomorrow: makeDay(3),
        yesterday: makeDay(-2),
        updated_at: new Date().toISOString(),
        today_stats: {
          hours: 24,
          avg_total_kwh: 0.25,
          min: { hour: "04:00", total_kwh: 0.12 },
          max: { hour: "20:00", total_kwh: 0.4 },
        },
      },
    },
  },
};

// ---- assertions -------------------------------------------------------------

const card = new PvpcCard();

card.setConfig({});
card.hass = hass;
let html = card._main.innerHTML;

assert.ok(html.includes("<svg"), "debe generar un SVG");
// 24 horas x (base + copa + rallas de la copa) + 1 columna de la hora
// actual + 2 rects de los patrones + 2 rects del swatch cebra = 77 rects.
assert.equal(
  (html.match(/<rect/g) || []).length,
  77,
  "debe dibujar 24 barras con base, copa y rallas, más la columna de ahora y los patrones"
);
assert.ok(
  html.includes('patternTransform="rotate(45)"'),
  "los cargos deben llevar el patrón cebra a 45º"
);
assert.ok(
  html.includes('fill="url(#pvpc-zebra)"'),
  "la copa debe rellenarse con el patrón cebra"
);
assert.ok(
  html.includes('class="gear"'),
  "debe incluir el engranaje de configuración"
);
assert.ok(
  html.includes('opacity="0.25"'),
  "la hora actual debe marcarse con una columna tenue"
);
assert.ok(
  !html.includes('stroke-width="1.5"'),
  "el contorno azul de la barra actual debe estar eliminado"
);
assert.equal(
  (html.match(/class="seg"/g) || []).length,
  24,
  "cada barra dividida lleva su divisor entre base y copa"
);
assert.ok(!html.includes("<polyline"), "ya no debe dibujar la línea de energía");
assert.ok(
  html.includes('opacity="0.75"'),
  "la copa debe dibujarse con opacidad reducida"
);
assert.ok(html.includes(">Energía</span>"), "debe incluir Energía en la leyenda");
assert.ok(html.includes(">Cargos</span>"), "debe incluir Cargos en la leyenda");
assert.ok(
  /class="subtitle">[A-ZÁÉÍÓÚÜ][a-záéíóúüñ]+ \d{1,2} de [A-ZÁÉÍÓÚÜ][a-záéíóúüñ]+<\/div>/.test(
    html
  ),
  "el subtítulo debe llevar solo la fecha completa en castellano"
);
assert.ok(!html.includes("e·sios"), "no debe citarse la fuente en ningún sitio");
assert.ok(!html.includes('class="foot"'), "el pie con la fuente debe estar eliminado");
assert.ok(
  /stat-value good"><span class="stat-hours">[0-9]{2}:00-[0-9]{2}:00<\/span><span class="stat-price">[0-9.,]+ €\/kWh<\/span>/.test(
    html
  ),
  "la más barata debe mostrar franja y precio con unidades, en dos líneas"
);
assert.ok(
  /stat-value bad"><span class="stat-hours">[0-9]{2}:00-[0-9]{2}:00<\/span><span class="stat-price">[0-9.,]+ €\/kWh<\/span>/.test(
    html
  ),
  "la más cara debe mostrar franja y precio con unidades, en dos líneas"
);
assert.ok(
  html.includes('class="now-badge"') && html.includes('class="now-arrow"'),
  "el chip «ahora» debe llevar el badge con punto y flecha"
);
assert.ok(
  !html.includes(" ~ "),
  "la franja y la tarifa ya no se separan con «~»"
);
assert.ok(html.includes("Hoy"), "debe incluir el chip Hoy");
assert.ok(html.includes("Mañana"), "debe incluir el chip Mañana");
assert.ok(!html.includes("disabled"), "los chips nunca deben deshabilitarse");
assert.ok(html.includes("media"), "debe incluir la línea de media");
assert.ok(html.includes("Más barata"), "debe incluir estadísticas");
assert.ok(html.includes("P1 punta"), "debe incluir la leyenda P1");
assert.ok(html.includes("<title>"), "debe incluir tooltips");
console.log("  ok  modo price: barras base+copa, divisors, chips, media, stats y leyenda");

// Modo coste: valores en €/h.
card.setConfig({ mode: "cost", consumption_kw: 0.9 });
card.hass = hass;
html = card._main.innerHTML;
assert.ok(html.includes("€/h"), "modo cost debe usar €/h");
assert.ok(html.includes("consumo medio"), "debe avisar del consumo medio");
console.log("  ok  modo cost: unidades €/h y nota de consumo");

// Entidad inexistente: mensaje de error amable.
card.setConfig({ entity: "sensor.no_existe" });
card.hass = hass;
html = card._main.innerHTML;
assert.ok(html.includes("no encontrada"), "debe avisar de entidad ausente");
console.log("  ok  entidad ausente: mensaje de error");

// Entidad sin datos horarios.
const hassSinDatos = {
  states: {
    "sensor.pvpc_price": { state: "unavailable", attributes: {} },
  },
};
card.setConfig({});
card.hass = hassSinDatos;
html = card._main.innerHTML;
assert.ok(
  html.includes("no trae datos horarios"),
  "debe avisar de entidad sin datos"
);
console.log("  ok  sin datos: mensaje orientativo");

// Configuración inválida.
assert.throws(() => card.setConfig(null), /configuración/);
console.log("  ok  configuración nula lanza error");

// Mañana vacía antes de las 21h: aviso de publicación.
const hourMadrid = () => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Madrid",
    hour: "numeric",
    hour12: false,
  }).formatToParts(new Date());
  return parseInt(parts.find((p) => p.type === "hour").value, 10) % 24;
};
const hassMananaVacia = {
  states: {
    "sensor.pvpc_price": {
      state: "0.15",
      attributes: { today: makeDay(0), tomorrow: [], yesterday: [] },
    },
  },
};
card.setConfig({ days: ["today", "tomorrow"] });
card.hass = hassMananaVacia;
card._selected = "tomorrow";
card._render();
html = card._main.innerHTML;
if (hourMadrid() < 21) {
  assert.ok(
    html.includes(
      "El mercado eléctrico cierra a las 20h, los datos para mañana estarán disponibles a las 21h"
    ),
    "antes de las 21h debe avisar del cierre y de la publicación a las 21h"
  );
  console.log("  ok  mañana vacía antes de las 21h: aviso de cierre y 21h");
} else {
  assert.ok(
    html.includes("Aún no hay precios publicados"),
    "después de las 21h debe mostrar el aviso genérico"
  );
  console.log("  ok  mañana vacía después de las 21h: aviso genérico");
}

// Editor visual: la clase debe exponer getConfigForm() estático.
const form = PvpcCard.getConfigForm();
assert.ok(form && Array.isArray(form.schema), "getConfigForm debe devolver un schema");
assert.deepEqual(
  form.schema.map((entry) => entry.name),
  ["entity", "title", "mode", "consumption_kw", "days", "show_stats"],
  "el schema debe cubrir todas las opciones de la tarjeta"
);
assert.ok(
  form.schema.every((entry) => entry.selector && typeof entry.selector === "object"),
  "cada entrada del schema debe llevar su selector"
);
console.log("  ok  editor visual: getConfigForm() estático con 6 opciones");

// i18n: con otra lengua del perfil, los textos de la tarjeta cambian.
card._selected = "today";
const hassCa = { ...hass, language: "ca" };
card.setConfig({});
card.hass = hassCa;
html = card._main.innerHTML;
assert.ok(html.includes("Avui"), "catalán: chip Avui");
assert.ok(html.includes("P2 plana"), "catalán: periodo P2 plana");
assert.ok(html.includes("ara ·"), "catalán: etiqueta de la hora actual");
const hassVal = { ...hass, language: "val" };
card.hass = hassVal;
html = card._main.innerHTML;
assert.ok(html.includes("Avui"), "valenciano encadena con el catalán");
const hassEu = { ...hass, language: "eu" };
card.hass = hassEu;
html = card._main.innerHTML;
assert.ok(html.includes("Gaur"), "euskara: chip Gaur");
const hassGl = { ...hass, language: "gl" };
card.hass = hassGl;
html = card._main.innerHTML;
assert.ok(html.includes("Hoxe"), "galego: chip Hoxe");
console.log("  ok  i18n: ca, val, eu y gl traducen la tarjeta");

// ---- v0.5.0: diálogo estable, mini-db de compañías y categorías CNMC ----

// El cuerpo se pinta en .card-main; el diálogo vive en su propio
// contenedor, de modo que repintar la tarjeta no roba el foco.
card.setConfig({});
card.hass = hass;
card._selected = "today";
card._opt = null;
card._render();
assert.ok(
  card._main.innerHTML.includes("<svg"),
  "el cuerpo de la tarjeta se pinta en .card-main"
);
assert.ok(
  !card._main.innerHTML.includes("overlay"),
  "el diálogo no debe formar parte del HTML del cuerpo"
);
assert.equal(card._dlgHost.innerHTML, "", "sin opciones abiertas, el diálogo está vacío");

// Resolución de la mini-db embebida en la tarjeta.
assert.equal(card._companyValues("custom"), null, "«custom» no resuelve valores");
const gpValues = card._companyValues("gas_power");
assert.ok(gpValues && gpValues.toll_p1 === 0.097553, "gas_power resuelve sus peajes");
assert.deepEqual(
  card._companyValues("average"),
  gpValues,
  "con una sola compañía, el promedio coincide con sus valores"
);

// Paridad entre la mini-db embebida y companies.json del backend.
const dbMatch = source.match(
  /\/\* companies-json-begin \*\/([\s\S]*?)\/\* companies-json-end \*\//
);
assert.ok(dbMatch, "el script debe exponer la mini-db entre marcadores");
const embedded = JSON.parse(dbMatch[1]);
const backendDb = JSON.parse(
  readFileSync(
    path.join(__dirname, "..", "custom_components", "pvpc", "companies.json"),
    "utf8"
  )
);
assert.deepEqual(embedded, backendDb, "la mini-db de la tarjeta debe coincidir con companies.json");

// Diálogo con compañía elegida: desplegable, campos bloqueados y grupos CNMC.
card._opt = {
  phase: "form",
  flowId: "x",
  step: {},
  values: {
    company: "gas_power",
    toll_p1: "0.097553",
    toll_p2: "0.029267",
    toll_p3: "0.003292",
    tax_rate: "5.11269632",
    vat_rate: "21",
    fixed_daily: "0.354",
    consumption_kw: "0.9",
    update_interval: "30",
  },
  formErrors: null,
};
card._renderDialog();
let dlg = card._dlgHost.innerHTML;
assert.ok(
  dlg.includes('data-opt-key="company"'),
  "el diálogo debe traer el desplegable de compañía"
);
assert.ok(
  dlg.includes("Gas &amp; Power, S.A."),
  "el desplegable debe listar la compañía de la mini-db"
);
assert.ok(dlg.includes("Promedio"), "el desplegable debe incluir «Promedio»");
assert.ok(dlg.includes("Personalizado"), "el desplegable debe incluir «Personalizado»");
assert.equal(
  (dlg.match(/ disabled/g) || []).length,
  6,
  "con compañía elegida, los 6 campos de la mini-db se bloquean"
);
assert.ok(dlg.includes("Costes regulados"), "debe agrupar los costes regulados (CNMC)");
assert.ok(dlg.includes("Impuestos"), "debe agrupar los impuestos (CNMC)");
assert.ok(dlg.includes("Término fijo y cargos"), "debe agrupar el término fijo");
assert.ok(dlg.includes("Estimación y refresco"), "debe agrupar estimación y refresco");

// «Personalizado» libera los campos.
card._opt.values.company = "custom";
card._renderDialog();
dlg = card._dlgHost.innerHTML;
assert.ok(!dlg.includes(" disabled"), "en «Personalizado» ningún campo debe bloquearse");
console.log("  ok  v0.5.0: diálogo estable, mini-db, categorías CNMC y bloqueo por compañía");

console.log("\nRender de pvpc-card verificado sin navegador.");
