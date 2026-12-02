/**
 * Where a country's nodes sit on the bridge map: the city where VPS hosting
 * in that country usually is (Frankfurt, Amsterdam, New York), else the
 * capital. Countries not listed fall back to the centre of their largest
 * polygon on the map. [longitude, latitude].
 */
export const HUBS: Record<string, { at: [number, number]; city: { ru: string; en: string } }> = {
  RU: { at: [37.62, 55.75], city: { ru: 'Москва', en: 'Moscow' } },
  DE: { at: [8.68, 50.11], city: { ru: 'Франкфурт', en: 'Frankfurt' } },
  NL: { at: [4.9, 52.37], city: { ru: 'Амстердам', en: 'Amsterdam' } },
  PL: { at: [21.01, 52.23], city: { ru: 'Варшава', en: 'Warsaw' } },
  FI: { at: [24.94, 60.17], city: { ru: 'Хельсинки', en: 'Helsinki' } },
  SE: { at: [18.07, 59.33], city: { ru: 'Стокгольм', en: 'Stockholm' } },
  NO: { at: [10.75, 59.91], city: { ru: 'Осло', en: 'Oslo' } },
  DK: { at: [12.57, 55.68], city: { ru: 'Копенгаген', en: 'Copenhagen' } },
  EE: { at: [24.75, 59.44], city: { ru: 'Таллин', en: 'Tallinn' } },
  LV: { at: [24.11, 56.95], city: { ru: 'Рига', en: 'Riga' } },
  LT: { at: [25.28, 54.69], city: { ru: 'Вильнюс', en: 'Vilnius' } },
  GB: { at: [-0.13, 51.51], city: { ru: 'Лондон', en: 'London' } },
  IE: { at: [-6.26, 53.35], city: { ru: 'Дублин', en: 'Dublin' } },
  FR: { at: [2.35, 48.86], city: { ru: 'Париж', en: 'Paris' } },
  BE: { at: [4.35, 50.85], city: { ru: 'Брюссель', en: 'Brussels' } },
  LU: { at: [6.13, 49.61], city: { ru: 'Люксембург', en: 'Luxembourg' } },
  CH: { at: [8.54, 47.38], city: { ru: 'Цюрих', en: 'Zurich' } },
  AT: { at: [16.37, 48.21], city: { ru: 'Вена', en: 'Vienna' } },
  CZ: { at: [14.42, 50.09], city: { ru: 'Прага', en: 'Prague' } },
  SK: { at: [17.11, 48.15], city: { ru: 'Братислава', en: 'Bratislava' } },
  HU: { at: [19.04, 47.5], city: { ru: 'Будапешт', en: 'Budapest' } },
  IT: { at: [9.19, 45.46], city: { ru: 'Милан', en: 'Milan' } },
  ES: { at: [-3.7, 40.42], city: { ru: 'Мадрид', en: 'Madrid' } },
  PT: { at: [-9.14, 38.72], city: { ru: 'Лиссабон', en: 'Lisbon' } },
  RO: { at: [26.1, 44.43], city: { ru: 'Бухарест', en: 'Bucharest' } },
  BG: { at: [23.32, 42.7], city: { ru: 'София', en: 'Sofia' } },
  RS: { at: [20.46, 44.79], city: { ru: 'Белград', en: 'Belgrade' } },
  HR: { at: [15.98, 45.81], city: { ru: 'Загреб', en: 'Zagreb' } },
  SI: { at: [14.51, 46.06], city: { ru: 'Любляна', en: 'Ljubljana' } },
  BA: { at: [18.41, 43.86], city: { ru: 'Сараево', en: 'Sarajevo' } },
  ME: { at: [19.26, 42.43], city: { ru: 'Подгорица', en: 'Podgorica' } },
  MK: { at: [21.43, 42.0], city: { ru: 'Скопье', en: 'Skopje' } },
  AL: { at: [19.82, 41.33], city: { ru: 'Тирана', en: 'Tirana' } },
  GR: { at: [23.73, 37.98], city: { ru: 'Афины', en: 'Athens' } },
  CY: { at: [33.04, 34.71], city: { ru: 'Лимасол', en: 'Limassol' } },
  MT: { at: [14.51, 35.9], city: { ru: 'Валлетта', en: 'Valletta' } },
  IS: { at: [-21.94, 64.15], city: { ru: 'Рейкьявик', en: 'Reykjavik' } },
  TR: { at: [28.98, 41.01], city: { ru: 'Стамбул', en: 'Istanbul' } },
  UA: { at: [30.52, 50.45], city: { ru: 'Киев', en: 'Kyiv' } },
  BY: { at: [27.56, 53.9], city: { ru: 'Минск', en: 'Minsk' } },
  MD: { at: [28.86, 47.01], city: { ru: 'Кишинёв', en: 'Chisinau' } },
  GE: { at: [44.79, 41.72], city: { ru: 'Тбилиси', en: 'Tbilisi' } },
  AM: { at: [44.51, 40.18], city: { ru: 'Ереван', en: 'Yerevan' } },
  AZ: { at: [49.87, 40.41], city: { ru: 'Баку', en: 'Baku' } },
  KZ: { at: [76.95, 43.24], city: { ru: 'Алматы', en: 'Almaty' } },
  UZ: { at: [69.24, 41.3], city: { ru: 'Ташкент', en: 'Tashkent' } },
  KG: { at: [74.59, 42.87], city: { ru: 'Бишкек', en: 'Bishkek' } },
  TJ: { at: [68.79, 38.56], city: { ru: 'Душанбе', en: 'Dushanbe' } },
  TM: { at: [58.38, 37.95], city: { ru: 'Ашхабад', en: 'Ashgabat' } },
  MN: { at: [106.92, 47.89], city: { ru: 'Улан-Батор', en: 'Ulaanbaatar' } },
  IR: { at: [51.39, 35.69], city: { ru: 'Тегеран', en: 'Tehran' } },
  IQ: { at: [44.36, 33.31], city: { ru: 'Багдад', en: 'Baghdad' } },
  IL: { at: [34.78, 32.09], city: { ru: 'Тель-Авив', en: 'Tel Aviv' } },
  AE: { at: [55.27, 25.2], city: { ru: 'Дубай', en: 'Dubai' } },
  SA: { at: [46.68, 24.71], city: { ru: 'Эр-Рияд', en: 'Riyadh' } },
  EG: { at: [31.24, 30.04], city: { ru: 'Каир', en: 'Cairo' } },
  MA: { at: [-7.59, 33.57], city: { ru: 'Касабланка', en: 'Casablanca' } },
  NG: { at: [3.38, 6.52], city: { ru: 'Лагос', en: 'Lagos' } },
  KE: { at: [36.82, -1.29], city: { ru: 'Найроби', en: 'Nairobi' } },
  ZA: { at: [28.05, -26.2], city: { ru: 'Йоханнесбург', en: 'Johannesburg' } },
  IN: { at: [72.88, 19.08], city: { ru: 'Мумбаи', en: 'Mumbai' } },
  PK: { at: [67.01, 24.86], city: { ru: 'Карачи', en: 'Karachi' } },
  CN: { at: [116.4, 39.9], city: { ru: 'Пекин', en: 'Beijing' } },
  HK: { at: [114.17, 22.32], city: { ru: 'Гонконг', en: 'Hong Kong' } },
  TW: { at: [121.56, 25.03], city: { ru: 'Тайбэй', en: 'Taipei' } },
  JP: { at: [139.69, 35.69], city: { ru: 'Токио', en: 'Tokyo' } },
  KR: { at: [126.98, 37.57], city: { ru: 'Сеул', en: 'Seoul' } },
  SG: { at: [103.82, 1.35], city: { ru: 'Сингапур', en: 'Singapore' } },
  MY: { at: [101.69, 3.14], city: { ru: 'Куала-Лумпур', en: 'Kuala Lumpur' } },
  TH: { at: [100.5, 13.76], city: { ru: 'Бангкок', en: 'Bangkok' } },
  VN: { at: [105.85, 21.03], city: { ru: 'Ханой', en: 'Hanoi' } },
  ID: { at: [106.85, -6.21], city: { ru: 'Джакарта', en: 'Jakarta' } },
  PH: { at: [120.98, 14.6], city: { ru: 'Манила', en: 'Manila' } },
  AU: { at: [151.21, -33.87], city: { ru: 'Сидней', en: 'Sydney' } },
  NZ: { at: [174.76, -36.85], city: { ru: 'Окленд', en: 'Auckland' } },
  US: { at: [-74.01, 40.71], city: { ru: 'Нью-Йорк', en: 'New York' } },
  CA: { at: [-79.38, 43.65], city: { ru: 'Торонто', en: 'Toronto' } },
  MX: { at: [-99.13, 19.43], city: { ru: 'Мехико', en: 'Mexico City' } },
  BR: { at: [-46.63, -23.55], city: { ru: 'Сан-Паулу', en: 'São Paulo' } },
  AR: { at: [-58.38, -34.6], city: { ru: 'Буэнос-Айрес', en: 'Buenos Aires' } },
  CL: { at: [-70.67, -33.45], city: { ru: 'Сантьяго', en: 'Santiago' } },
  CO: { at: [-74.07, 4.71], city: { ru: 'Богота', en: 'Bogotá' } },
  PE: { at: [-77.04, -12.05], city: { ru: 'Лима', en: 'Lima' } },
};

type Ring = number[][];
type Geometry = { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] };
export interface WorldFeature { properties: { name: string; iso: string }; geometry: Geometry }

/** centroids are the centres of each country's largest polygon (by its outer ring's area). */
export function centroids(features: WorldFeature[]): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const f of features) {
    if (!f.properties.iso) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let best: Ring | null = null;
    let bestArea = 0;
    for (const p of polys) {
      const a = Math.abs(area(p[0]));
      if (a > bestArea) { bestArea = a; best = p[0]; }
    }
    if (best) out[f.properties.iso] = center(best);
  }
  return out;
}

function area(r: Ring): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return s / 2;
}

function center(r: Ring): [number, number] {
  const a = area(r);
  if (!a) return [r[0][0], r[0][1]];
  let x = 0;
  let y = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const k = r[j][0] * r[i][1] - r[i][0] * r[j][1];
    x += (r[j][0] + r[i][0]) * k;
    y += (r[j][1] + r[i][1]) * k;
  }
  return [x / (6 * a), y / (6 * a)];
}
