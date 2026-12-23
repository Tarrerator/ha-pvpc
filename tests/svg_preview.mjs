/**
 * Render visual rápido: extrae el SVG de la tarjeta y lo guarda con los
 * variables de tema sustituidas por sus fallbacks (cairosvg no resuelve var()).
 *
 *     node tests/svg_preview.mjs > /tmp/pvpc_preview.svg
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(__dirname, "..", "pvpc-card.js"), "utf8");

globalThis.window = { customCards: [] };
globalThis.customElements = { define: () => {} };
globalThis.HTMLElement = class {
  attachShadow() {
    const main = { innerHTML: "", querySelectorAll: () => [], querySelector: () => null };
    const dlg = { innerHTML: "", querySelectorAll: () => [], querySelector: () => null };
    return {
      innerHTML: "",
      querySelector: (sel) =>
        sel === ".card-main" ? main : sel === ".dialog-host" ? dlg : null,
      querySelectorAll: () => [],
    };
  }
};

const PvpcCard = eval(`${source}\n;PvpcCard;`);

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
  config: { time_zone: "Europe/Madrid" },
  states: {
    "sensor.pvpc_price": {
      state: "0.15",
      attributes: {
        today: makeDay(0),
        tomorrow: makeDay(3),
        yesterday: makeDay(-2),
        updated_at: new Date().toISOString(),
      },
    },
  },
};

const card = new PvpcCard();
card.setConfig({});
card.hass = hass;
const html = card._main.innerHTML;

const svgMatch = html.match(/<svg[\s\S]*?<\/svg>/);
if (!svgMatch) {
  console.error("no SVG en el render");
  process.exit(1);
}
// Sustituir var(--x, fallback) por el fallback y var(--x) por un gris neutro.
const svg = svgMatch[0]
  .replace(/var\(--[a-z-]+,\s*([^)]+)\)/g, "$1")
  .replace(/var\(--[a-z-]+\)/g, "#888888");
// Fondo blanco explícito para que la vista PNG se lea bien.
const withBg = svg.replace(
  "<svg ",
  '<svg style="background:#ffffff" '
);
process.stdout.write(withBg);