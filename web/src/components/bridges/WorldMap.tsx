import { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts/core';
import { EffectScatterChart, LinesChart, MapChart, ScatterChart } from 'echarts/charts';
import { GeoComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import world from './world-110m.json';
import type { WorldFeature } from './places';

echarts.use([GeoComponent, TooltipComponent, MapChart, LinesChart, EffectScatterChart, ScatterChart, CanvasRenderer]);
echarts.registerMap('uf-world', world as unknown as Parameters<typeof echarts.registerMap>[1]);

export const worldFeatures = (world as { features: WorldFeature[] }).features;

/** A point on the map: every node (and outside target) of one country. */
export interface MapSite {
  id: string; // country code, or "?" + host for a target with no country
  at: [number, number];
  label: string; // flag + city
  bridge: boolean;
  nodes: number;
  dim: boolean; // a node with no link, shown for context
  hint: string; // tooltip body, HTML
}

/** A drawn line: every link between two sites, summed. */
export interface MapRoute {
  id: string; // from site > to site
  from: string;
  to: string;
  bps: number | null; // by the chosen metric, bits per second
  active: boolean;
  color: string;
  curveness: number; // lines between the same two points fan out
  hint: string; // tooltip body, HTML
}

export interface MapLook {
  labels: 'all' | 'bridges' | 'none';
  animate: boolean;
  speed: 'calm' | 'normal' | 'fast';
  trail: 'white' | 'line'; // the moving dot: white on accent lines, the line's own colour otherwise
}

export interface MapColors {
  body: string; surface: string; border: string; text: string; dimmed: string; primary: string; land: string; landHot: string;
}

const FLAG_FONT = '"Twemoji Country Flags"';

/** tier sorts a rate into one of three animation speeds (ECharts animates per series). */
function tier(bps: number): 0 | 1 | 2 {
  if (bps >= 100e6) return 2;
  if (bps >= 10e6) return 1;
  return 0;
}

const width = (bps: number) => Math.min(7, 1.4 + 1.5 * Math.log10(1 + bps / 1e6));

/**
 * fitPoints are what the first view frames: the bridges and the sites near
 * them. A far exit (New York from Moscow) stays off the edge with its line
 * pointing at it, rather than shrinking Europe to a few pixels.
 */
function fitPoints(sites: MapSite[]): [number, number][] {
  const bridges = sites.filter((s) => s.bridge).map((s) => s.at);
  if (!bridges.length) return sites.map((s) => s.at);
  return sites.filter((s) => !s.dim).filter((s) => s.bridge || bridges.some((b) => Math.abs(b[0] - s.at[0]) <= 50 && Math.abs(b[1] - s.at[1]) <= 32)).map((s) => s.at);
}

const ASPECT = 0.78; // geo aspectScale: a degree of latitude is drawn this much shorter than one of longitude

/**
 * view fits the map to the points in a box of w×h pixels, padded, never
 * closer than a region. Zoom 1 is the whole map (360° × ~180° drawn) fitted
 * into the box.
 */
function view(points: [number, number][], w: number, h: number): { center: [number, number]; zoom: number } {
  if (!points.length) return { center: [30, 45], zoom: 1.6 };
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const spanX = Math.max(30, x1 - x0 + 16);
  const spanY = Math.max(18, y1 - y0 + 12);
  const whole = Math.min(w / 360, h / (180 / ASPECT));
  const want = Math.min(w / spanX, h / (spanY / ASPECT));
  return { center: [(x0 + x1) / 2, (y0 + y1) / 2 + 1], zoom: Math.max(1, Math.min(10, (want / whole) * 0.95)) };
}

export function WorldMap({ sites, routes, countries, colors, look, selected, onSelect, height }: {
  sites: MapSite[];
  routes: MapRoute[];
  countries: string[]; // ISO codes to tint: they host nodes
  colors: MapColors;
  look: MapLook;
  selected: string | null; // a site or route id
  onSelect: (id: string | null) => void;
  height: number | string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  // The view is fitted once per set of sites, not on every refresh: a user
  // who zoomed in keeps the zoom when the numbers update.
  const fitKey = sites.filter((s) => !s.dim).map((s) => s.id).sort().join(',');
  const fitted = useRef('');

  useEffect(() => {
    if (!ref.current) return;
    const c = echarts.init(ref.current, undefined, { renderer: 'canvas' });
    chart.current = c;
    c.on('click', (p) => {
      const d = p.data as { id?: string } | undefined;
      select.current(d?.id ?? null);
    });
    c.getZr().on('click', (e) => {
      if (!e.target) select.current(null);
    });
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(ref.current);
    return () => { ro.disconnect(); c.dispose(); chart.current = null; };
  }, []);

  const byId = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const focus = (ids: string[]) => !selected || ids.includes(selected);
    const routeOn = (r: MapRoute) => focus([r.id, r.from, r.to]);
    const glow = colors.primary;
    const placed = (rs: MapRoute[]) => rs.filter((r) => byId.has(r.from) && byId.has(r.to));
    const lines = (rs: MapRoute[], extra: object) => rs.map((r) => ({
      id: r.id,
      coords: [byId.get(r.from)!.at, byId.get(r.to)!.at],
      hint: r.hint,
      lineStyle: { opacity: routeOn(r) ? undefined : 0.08, curveness: r.curveness, ...extra },
    }));
    const idle = placed(routes).filter((r) => !r.active);
    const live = placed(routes).filter((r) => r.active);
    const tiers = [0, 1, 2].map((t) => live.filter((r) => tier(r.bps ?? 0) === t));
    const speeds = [7, 4, 2.2].map((x) => x * { calm: 1.8, normal: 1, fast: 0.55 }[look.speed]);
    const sizes = [3.5, 4.5, 6];

    const series: object[] = [
      {
        type: 'lines', name: 'idle', coordinateSystem: 'geo', zlevel: 1, polyline: false, silent: false,
        lineStyle: { color: colors.dimmed, width: 1, type: [4, 4], opacity: 0.45, curveness: 0.22 },
        emphasis: { lineStyle: { width: 2, opacity: 0.9 } },
        data: lines(idle, {}),
      },
      ...tiers.map((rs, t) => ({
        type: 'lines', name: `live${t}`, coordinateSystem: 'geo', zlevel: 2,
        effect: { show: look.animate, period: speeds[t], trailLength: 0.42, symbol: 'circle', symbolSize: sizes[t], ...(look.trail === 'white' ? { color: '#ffffff' } : {}) },
        lineStyle: { opacity: 0.75, curveness: 0.22, shadowBlur: 10 },
        emphasis: { lineStyle: { opacity: 1 } },
        data: lines(rs, {}).map((d, i) => ({ ...d, lineStyle: { ...d.lineStyle, width: width(rs[i].bps ?? 0), color: rs[i].color, shadowColor: rs[i].color } })),
      })),
      {
        type: 'effectScatter', name: 'bridges', coordinateSystem: 'geo', zlevel: 4,
        labelLayout: { hideOverlap: true },
        rippleEffect: { brushType: 'stroke', scale: look.animate ? 3.2 : 1, period: 4 },
        itemStyle: { color: glow, shadowBlur: 14, shadowColor: glow },
        label: {
          show: look.labels !== 'none', position: 'right', distance: 8, formatter: (p: { data: { text: string } }) => p.data.text,
          color: colors.text, fontSize: 13, fontWeight: 600,
          fontFamily: `${FLAG_FONT}, ${getComputedStyle(document.body).fontFamily}`,
          backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 8, padding: [4, 8],
        },
        data: sites.filter((s) => s.bridge).map((s) => ({
          id: s.id, name: s.label, value: s.at, text: s.label, hint: s.hint,
          symbolSize: 9 + Math.min(8, s.nodes * 1.5),
          itemStyle: { opacity: focus([s.id]) || routes.some((r) => r.id === selected && (r.from === s.id || r.to === s.id)) ? 1 : 0.25 },
        })),
      },
      {
        type: 'scatter', name: 'sites', coordinateSystem: 'geo', zlevel: 3,
        labelLayout: { hideOverlap: true },
        itemStyle: { color: colors.surface, borderColor: glow, borderWidth: 2 },
        label: {
          show: look.labels === 'all', position: 'right', distance: 6, formatter: (p: { data: { text: string } }) => p.data.text,
          color: colors.text, fontSize: 12,
          fontFamily: `${FLAG_FONT}, ${getComputedStyle(document.body).fontFamily}`,
          textBorderColor: colors.body, textBorderWidth: 3,
        },
        emphasis: { scale: 1.6, label: { show: true } },
        data: sites.filter((s) => !s.bridge).map((s) => {
          const on = focus([s.id]) || routes.some((r) => r.id === selected && (r.from === s.id || r.to === s.id));
          return {
            id: s.id, name: s.label, value: s.at, text: s.label, hint: s.hint, symbolSize: s.dim ? 6 : 8 + Math.min(6, s.nodes),
            itemStyle: s.dim ? { opacity: on ? 0.7 : 0.2, color: colors.dimmed, borderColor: colors.dimmed, borderWidth: 0 } : { opacity: on ? 1 : 0.25 },
            label: s.dim ? { show: false } : undefined,
          };
        }),
      },
    ];

    const opt = {
      backgroundColor: 'transparent',
      animationDurationUpdate: 400,
      tooltip: {
        trigger: 'item', confine: true, enterable: false, borderWidth: 1, padding: [8, 12],
        backgroundColor: colors.surface, borderColor: colors.border,
        textStyle: { color: colors.text, fontSize: 12, fontFamily: `${FLAG_FONT}, ${getComputedStyle(document.body).fontFamily}` },
        extraCssText: 'border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.35);max-width:360px;white-space:normal;',
        formatter: (p: { data?: { hint?: string }; componentType: string }) => (p.componentType === 'geo' ? '' : p.data?.hint ?? ''),
      },
      geo: {
        map: 'uf-world', roam: true, silent: true, aspectScale: ASPECT, scaleLimit: { min: 1, max: 12 },
        ...(fitted.current !== fitKey ? view(fitPoints(sites), ref.current?.clientWidth || 800, ref.current?.clientHeight || 500) : {}),
        itemStyle: { areaColor: colors.land, borderColor: colors.border, borderWidth: 0.6 },
        regions: countries.map((cc) => ({ name: cc, itemStyle: { areaColor: colors.landHot, borderColor: colors.border } })),
        label: { show: false },
      },
      series,
    };
    c.setOption(opt, { replaceMerge: ['series'], lazyUpdate: true });
    fitted.current = fitKey;
    // Canvas text uses the flag font only once it is loaded: draw again then.
    if (document.fonts && !document.fonts.check(`12px ${FLAG_FONT}`, '\u{1F1F7}\u{1F1FA}')) {
      document.fonts.load(`12px ${FLAG_FONT}`, '\u{1F1F7}\u{1F1FA}').then(() => chart.current?.setOption(opt, { replaceMerge: ['series'] })).catch(() => {});
    }
  }, [sites, routes, countries, colors, look, selected, byId, fitKey]);

  return <div ref={ref} style={{ width: '100%', height }} />;
}
