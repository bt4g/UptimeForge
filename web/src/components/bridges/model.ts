import type { BridgeLink, BridgeNode, BridgeTag, BridgeView } from '../../api';
import { flag } from '../../format';
import { mix } from '../../themes';
import { HUBS, centroids } from './places';
import type { BridgeMapPrefs } from './prefs';
import { worldFeatures, type MapRoute, type MapSite } from './WorldMap';

type Lang = 'ru' | 'en';

/** The order protocols take colours in: a protocol keeps its colour whatever else is on the map. */
export const PROTOCOLS = ['vless', 'hysteria', 'trojan', 'shadowsocks', 'vmess', 'wireguard', 'socks', 'http'];

export function protocolColor(p: string, palette: string[]): string {
  const i = PROTOCOLS.indexOf(p === 'hysteria2' ? 'hysteria' : p);
  return palette[(i < 0 ? PROTOCOLS.length : i) % palette.length];
}

/** loadColor goes from the accent (quiet) to a warm tone (100 Mbit/s and up). */
export function loadColor(bps: number, accent: string): string {
  const t = Math.max(0, Math.min(1, Math.log10(1 + bps / 1e6) / 2)); // 0 at 0, 1 at 100 Mbit/s
  return mix(accent, '#ffb454', t);
}

/** formatRate formats bits per second as bits or bytes. */
export function formatRate(bitsPerSec: number | null | undefined, lang: Lang, units: 'bits' | 'bytes'): string {
  if (bitsPerSec == null || !isFinite(bitsPerSec)) return '—';
  const bytes = units === 'bytes';
  const v = bytes ? bitsPerSec / 8 : bitsPerSec;
  const u = bytes
    ? (lang === 'ru' ? ['Б/с', 'КБ/с', 'МБ/с', 'ГБ/с'] : ['B/s', 'kB/s', 'MB/s', 'GB/s'])
    : (lang === 'ru' ? ['бит/с', 'Кбит/с', 'Мбит/с', 'Гбит/с'] : ['bps', 'Kbps', 'Mbps', 'Gbps']);
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)} ${u[3]}`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 100e6 ? 0 : 1)} ${u[2]}`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)} ${u[1]}`;
  return `${v.toFixed(0)} ${u[0]}`;
}

/** regionName names a country; '' for anything that is not a two-letter code (Intl throws on those). */
export function regionName(names: Intl.DisplayNames, cc: string): string {
  if (!/^[A-Z]{2}$/.test(cc)) return '';
  try {
    return names.of(cc) ?? cc;
  } catch {
    return cc;
  }
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface Target { id: string; name: string; country: string; external: boolean; online: boolean }

/** A segment is what one list row and one line show: a whole link, or its outbounds of one protocol or tag. */
export interface Segment {
  key: string; // link id, plus the protocol or tag when split
  link: BridgeLink;
  target: Target;
  label: string; // "" for a whole link, else the protocol or tag
  protocol: string; // the first tag's protocol
  tags: BridgeTag[];
  up: number | null;
  down: number | null;
  value: number | null; // by the chosen metric
  partial: boolean;
  coarse: boolean;
  active: boolean;
  inside: boolean;
  route: string | null; // the map line it is part of
}

export interface BridgeModel { node: BridgeNode; site: string; segments: Segment[]; value: number; active: number }

const CENTER = centroids(worldFeatures);

/** place is where a country's nodes sit: the hub city, else the middle of its largest polygon. */
export function place(cc: string, lang: Lang, names: Intl.DisplayNames): { at: [number, number]; city: string } | null {
  const h = HUBS[cc];
  if (h) return { at: h.at, city: h.city[lang] };
  const c = CENTER[cc];
  if (!c) return null;
  return { at: c, city: regionName(names, cc) || cc };
}

/** rate sums tags: unknown while an unknown tag might be the busy one, partial when the known ones carry traffic. */
function rate(tags: BridgeTag[]) {
  let up = 0, down = 0, known = false, unknown = false, coarse = false;
  for (const t of tags) {
    if (t.up_bps == null || t.down_bps == null) { unknown = true; coarse ||= !!t.coarse; continue; }
    up += t.up_bps; down += t.down_bps; known = true;
  }
  if (!known || (unknown && up + down === 0)) return { up: null, down: null, partial: false, coarse };
  return { up, down, partial: unknown, coarse };
}

function metricOf(up: number | null, down: number | null, m: BridgeMapPrefs['metric']): number | null {
  if (up == null || down == null) return null;
  return m === 'up' ? up : m === 'down' ? down : up + down;
}

/** split cuts a link into segments by the grouping. */
function split(l: BridgeLink, group: BridgeMapPrefs['group']): { key: string; label: string; tags: BridgeTag[] }[] {
  if (group === 'together') return [{ key: l.id, label: '', tags: l.tags }];
  const by = new Map<string, BridgeTag[]>();
  for (const t of l.tags) {
    const k = group === 'tag' ? t.tag : t.protocol;
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(t);
  }
  return [...by.entries()].map(([k, tags]) => ({ key: `${l.id}|${k}`, label: k, tags }));
}

export function buildModel(v: BridgeView, lang: Lang, p: BridgeMapPrefs, search: string, palette: string[], accent: string) {
  const nodes = new Map((v.nodes ?? []).map((n) => [n.uuid, n]));
  const exts = new Map((v.externals ?? []).map((e) => [e.id, e]));
  const cc = (s?: string) => (s ?? '').toUpperCase();
  const names = new Intl.DisplayNames([lang], { type: 'region' });
  const region = (code: string) => regionName(names, code);
  const needle = search.trim().toLowerCase();
  const matches = (...xs: string[]) => !needle || xs.some((x) => x && x.toLowerCase().includes(needle));
  const fmt = (x: number | null) => formatRate(x, lang, p.units);

  const target = (l: BridgeLink): Target => {
    if (l.to_kind === 'node') {
      const n = nodes.get(l.to);
      return { id: l.to, name: n?.name ?? l.to, country: cc(n?.country), external: false, online: !!n?.online };
    }
    const e = exts.get(l.to);
    return { id: l.to, name: e?.host ?? l.to.replace(/^ext:/, ''), country: cc(e?.country), external: true, online: true };
  };

  // Map points: by country, or by node spread around its country's point.
  const siteOf = (id: string, country: string) => (p.detail === 'country' ? country : id);
  const sitePos = new Map<string, { at: [number, number]; label: string; country: string }>();
  const spread = (members: { id: string; name: string }[], country: string) => {
    const base = place(country, lang, names);
    if (!base) return;
    const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name));
    const r = sorted.length > 1 ? 1.8 + 0.45 * sorted.length : 0;
    sorted.forEach((m, k) => {
      const a = (2 * Math.PI * k) / sorted.length - Math.PI / 2;
      sitePos.set(m.id, { at: [base.at[0] + r * Math.cos(a), base.at[1] - r * 0.75 * Math.sin(a)], label: `${flag(country)} ${m.name}`, country });
    });
  };
  if (p.detail === 'node') {
    const byCountry = new Map<string, { id: string; name: string }[]>();
    for (const n of nodes.values()) {
      const c = cc(n.country);
      if (!byCountry.has(c)) byCountry.set(c, []);
      byCountry.get(c)!.push({ id: n.uuid, name: n.name });
    }
    for (const e of exts.values()) {
      const c = cc(e.country);
      if (!byCountry.has(c)) byCountry.set(c, []);
      byCountry.get(c)!.push({ id: e.id, name: e.host });
    }
    for (const [c, ms] of byCountry) spread(ms, c);
  }
  const position = (site: string) => {
    if (p.detail === 'node') return sitePos.get(site) ?? null;
    const pl = place(site, lang, names);
    return pl ? { at: pl.at, label: `${flag(site)} ${pl.city}`, country: site } : null;
  };

  const bridges: BridgeModel[] = [];
  const routes = new Map<string, { from: string; to: string; label: string; protocol: string; segs: { s: Segment; from: BridgeNode }[] }>();
  const siteMembers = new Map<string, Set<string>>();
  const touch = (site: string, id: string) => { if (!siteMembers.has(site)) siteMembers.set(site, new Set()); siteMembers.get(site)!.add(id); };
  let totalUp = 0, totalDown = 0, linkCount = 0, activeCount = 0, externalCount = 0;
  const exitCountries = new Set<string>();

  for (const n of nodes.values()) {
    if (!n.bridge) continue;
    const from = cc(n.country);
    const fromSite = siteOf(n.uuid, from);
    const segments: Segment[] = [];
    for (const l of v.links ?? []) {
      if (l.from !== n.uuid) continue;
      const tg = target(l);
      linkCount++;
      if (l.active) activeCount++;
      totalUp += l.up_bps ?? 0;
      totalDown += l.down_bps ?? 0;
      if (tg.country && tg.country !== from) exitCountries.add(tg.country);
      if (tg.external) externalCount++;
      const inside = !!from && tg.country === from;
      if (inside && !p.inside) continue;
      if (!matches(n.name, tg.name, region(from), region(tg.country), from, tg.country)) continue;
      const toSite = siteOf(tg.id, tg.country);
      for (const part of split(l, p.group)) {
        const r = p.group === 'together' ? { up: l.up_bps, down: l.down_bps, partial: !!l.partial, coarse: l.tags.some((x) => x.coarse) } : rate(part.tags);
        const value = metricOf(r.up, r.down, p.metric);
        const active = (r.up ?? 0) + (r.down ?? 0) > 0;
        if (!active && !p.standby) continue;
        if (p.minMbps > 0 && value != null && value < p.minMbps * 1e6) continue;
        const drawn = !inside && !!from && !!tg.country && (p.detail === 'node' ? fromSite !== toSite : true);
        const variant = p.group === 'together' ? '' : `>${part.label}`;
        const route = drawn ? `${fromSite}>${toSite}${variant}` : null;
        const seg: Segment = {
          key: part.key, link: l, target: tg, label: part.label, protocol: part.tags[0]?.protocol ?? '', tags: part.tags,
          up: r.up, down: r.down, value, partial: r.partial, coarse: r.coarse && r.up == null, active, inside, route,
        };
        if (route) {
          if (!routes.has(route)) routes.set(route, { from: fromSite, to: toSite, label: part.label, protocol: seg.protocol, segs: [] });
          routes.get(route)!.segs.push({ s: seg, from: n });
          touch(fromSite, n.uuid);
          touch(toSite, tg.id);
        }
        segments.push(seg);
      }
    }
    if (p.sort === 'name') segments.sort((a, b) => a.target.name.localeCompare(b.target.name) || a.label.localeCompare(b.label));
    else segments.sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || Number(b.active) - Number(a.active) || a.target.name.localeCompare(b.target.name));
    if (segments.length || matches(n.name)) {
      bridges.push({ node: n, site: fromSite, segments, value: segments.reduce((s, x) => s + (x.value ?? 0), 0), active: segments.filter((x) => x.active).length });
      if (from) touch(fromSite, n.uuid);
    }
  }
  if (p.sort === 'name') bridges.sort((a, b) => a.node.name.localeCompare(b.node.name));
  else bridges.sort((a, b) => b.value - a.value || a.node.name.localeCompare(b.node.name));

  const bridgeSites = new Set(bridges.map((b) => b.site).filter(Boolean));
  const memberName = (m: string) => nodes.get(m)?.name ?? exts.get(m)?.host ?? m;
  const sites: MapSite[] = [];
  for (const [id, members] of siteMembers) {
    const pos = position(id);
    if (!pos) continue;
    sites.push({
      id, at: pos.at, label: pos.label, bridge: bridgeSites.has(id), nodes: members.size, dim: false,
      hint: `<b>${esc(pos.label)}</b>${p.detail === 'country' ? ` · ${esc(region(id))}` : ''}<br/>${[...members].map((m) => esc(memberName(m))).join('<br/>')}`,
    });
  }
  if (p.allNodes) {
    const shown = new Set(sites.map((s) => s.id));
    const rest = new Map<string, string[]>();
    for (const n of nodes.values()) {
      const site = siteOf(n.uuid, cc(n.country));
      if (shown.has(site) || !n.country) continue;
      if (!rest.has(site)) rest.set(site, []);
      rest.get(site)!.push(n.name);
    }
    for (const [id, ns] of rest) {
      const pos = position(id);
      if (pos) sites.push({ id, at: pos.at, label: pos.label, bridge: false, nodes: ns.length, dim: true, hint: `<b>${esc(pos.label)}</b><br/>${ns.map(esc).join('<br/>')}` });
    }
  }

  // Lines between the same two points fan out, so a line per protocol stays visible.
  const pairIndex = new Map<string, number>();
  const mapRoutes: MapRoute[] = [...routes.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, r]) => {
    const pair = `${r.from}>${r.to}`;
    const i = pairIndex.get(pair) ?? 0;
    pairIndex.set(pair, i + 1);
    const known = r.segs.some((x) => x.s.value != null);
    const value = r.segs.reduce((s, x) => s + (x.s.value ?? 0), 0);
    const active = r.segs.some((x) => x.s.active);
    const color = p.color === 'protocol' ? protocolColor(r.protocol, palette) : p.color === 'load' ? loadColor(value, accent) : accent;
    const rows = [...r.segs]
      .sort((a, b) => (b.s.value ?? -1) - (a.s.value ?? -1))
      .map((x) => `${esc(x.from.name)} → ${esc(x.s.target.name)}: <b>${x.s.value == null ? '—' : esc((x.s.partial ? '≥ ' : '') + fmt(x.s.value))}</b>` +
        `<br/><span style="opacity:.65">${x.s.tags.map((tg) => esc(`${tg.tag} ${tg.protocol}${tg.port ? ':' + tg.port : ''}`)).join(', ')}</span>`)
      .join('<br/>');
    const pf = position(r.from), pt = position(r.to);
    const head = `${esc(pf?.label ?? r.from)} → ${esc(pt?.label ?? r.to)}${r.label ? ` · ${esc(r.label)}` : ''}`;
    return {
      id, from: r.from, to: r.to, bps: known ? value : null, active, color, curveness: 0.2 + 0.14 * i,
      hint: `<b>${head}</b> · ${known ? esc(fmt(value)) : '—'}<br/>${rows}`,
    };
  });
  const tinted = [...new Set([...(v.nodes ?? []).map((n) => cc(n.country)), ...(v.externals ?? []).map((e) => cc(e.country))].filter(Boolean))];
  const bridgeNodes = (v.nodes ?? []).filter((n) => n.bridge);
  const protocols = [...new Set(mapRoutes.map((r) => routes.get(r.id)!.protocol))].filter(Boolean)
    .sort((a, b) => PROTOCOLS.indexOf(a) - PROTOCOLS.indexOf(b));
  return {
    bridges, sites, routes: mapRoutes, tinted, protocols, totalUp, totalDown, linkCount, activeCount, externalCount,
    exitCountries: exitCountries.size, nodeCount: bridgeNodes.length, countryCount: new Set(bridgeNodes.map((n) => cc(n.country))).size,
  };
}
