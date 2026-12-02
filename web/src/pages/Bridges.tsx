import {
  Alert, Badge, Box, Button, Card, Grid, Group, ScrollArea, SegmentedControl, SimpleGrid, Skeleton, Stack, Text, TextInput, Tooltip, UnstyledButton,
} from '@mantine/core';
import {
  IconAlertTriangle, IconArrowDown, IconArrowUp, IconBuildingBridge2, IconHomeLink, IconRoute, IconSearch, IconWorld, IconBolt,
} from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useBridges, useIsAdmin, type BridgeLink, type BridgeNode, type BridgeView } from '../api';
import { Empty, StatCard } from '../components/Cards';
import { PageHeader, QueryError } from '../components/Misc';
import { HUBS, centroids } from '../components/bridges/places';
import { WorldMap, worldFeatures, type MapColors, type MapRoute, type MapSite } from '../components/bridges/WorldMap';
import { ago, flag, num } from '../format';
import { useLang, useT } from '../i18n';
import { usePrefs } from '../prefs';
import { findTheme, mix } from '../themes';

const L = {
  ru: {
    title: 'Карта мостов', subtitle: 'Обновлено {0} · {1}', subtitle_wait: 'Куда мосты отправляют трафик и сколько идёт прямо сейчас',
    src_api: 'счётчики из API панели (точность 0,01 единицы)', src_metrics: 'точные счётчики Prometheus',
    off: 'Карта мостов выключена', off_hint: 'Включите её в настройках Remnawave: хаб начнёт читать профили нод и счётчики outbound’ов.',
    off_viewer: 'Администратор хаба может включить её в настройках Remnawave.',
    no_panel: 'Remnawave не подключён', no_panel_hint: 'Карта строится из профилей панели: сначала подключите Remnawave.',
    open_settings: 'Открыть настройки', loading: 'Первый опрос панели…',
    error: 'Панель ответила не полностью', empty: 'Мостов не найдено',
    empty_hint: 'Ни один outbound в профилях не ведёт на другую ноду панели. Если мост ходит на адрес, который хаб не узнаёт, задайте соответствие адреса и ноды в настройках.',
    bridges: 'Мосты', bridges_sub: '{0} нод в {1} странах', links: 'Линки', links_sub: 'с трафиком: {0}',
    now: 'Через мосты сейчас', now_sub: '↑ {0} · ↓ {1}', reach: 'Страны выхода', reach_sub: 'включая внешние адреса: {0}',
    all: 'Все', active: 'С трафиком', search: 'Нода или страна',
    standby: 'резерв', idle: 'нет трафика', unknown: 'нет данных', coarse: 'грубый счётчик',
    coarse_hint: 'Счётчик в API панели округлён до 0,01 единицы (например, 0,01 TiB ≈ 11 ГБ) и за полчаса сдвигается меньше чем на два шага: скорость по нему не определить. Точные счётчики дают metrics_url в настройках карты.',
    partial_hint: 'По части outbound’ов этого линка скорости нет: показана нижняя граница.', inside: 'внутри страны', external: 'внешний адрес',
    users: '{0} онлайн', offline: 'нет связи с панелью', balancer: 'в балансере {0}',
    legend_idle: 'без трафика', legend_low: 'до 10 Мбит/с', legend_mid: 'до 100 Мбит/с', legend_high: 'от 100 Мбит/с',
    hint_click: 'Колесо — масштаб, перетаскивание — сдвиг, клик — выделить',
    mode_auto: 'Мосты определены автоматически: ноды, у которых есть outbound на другую ноду. Отметьте нужные в настройках.',
    up: 'к выходу', down: 'обратно', no_links: 'Нет линков по фильтру',
  },
  en: {
    title: 'Bridge map', subtitle: 'Updated {0} · {1}', subtitle_wait: 'Where the bridges send traffic and how much goes right now',
    src_api: 'counters from the panel API (0.01 of a unit precise)', src_metrics: 'exact Prometheus counters',
    off: 'The bridge map is off', off_hint: 'Turn it on in Remnawave settings: the hub will read the node profiles and outbound counters.',
    off_viewer: 'A hub admin can turn it on in Remnawave settings.',
    no_panel: 'Remnawave is not connected', no_panel_hint: 'The map is drawn from the panel profiles: connect Remnawave first.',
    open_settings: 'Open settings', loading: 'Reading the panel for the first time…',
    error: 'The panel answered partly', empty: 'No bridges found',
    empty_hint: 'No outbound in the profiles leads to another node of the panel. If a bridge goes to an address the hub does not recognise, map that address to its node in settings.',
    bridges: 'Bridges', bridges_sub: '{0} nodes in {1} countries', links: 'Links', links_sub: 'with traffic: {0}',
    now: 'Through bridges now', now_sub: '↑ {0} · ↓ {1}', reach: 'Exit countries', reach_sub: 'outside addresses included: {0}',
    all: 'All', active: 'With traffic', search: 'Node or country',
    standby: 'standby', idle: 'no traffic', unknown: 'no data', coarse: 'coarse counter',
    coarse_hint: 'The panel API rounds this counter to 0.01 of its unit (0.01 TiB ≈ 11 GB) and it moved less than two steps in half an hour: no rate can be read from it. metrics_url in the map settings gives exact counters.',
    partial_hint: 'Some outbounds of this link have no rate: this is a lower bound.', inside: 'same country', external: 'outside address',
    users: '{0} online', offline: 'not connected to the panel', balancer: 'in balancer {0}',
    legend_idle: 'no traffic', legend_low: 'under 10 Mbps', legend_mid: 'under 100 Mbps', legend_high: '100 Mbps and up',
    hint_click: 'Wheel to zoom, drag to pan, click to highlight',
    mode_auto: 'Bridges are found automatically: nodes with an outbound to another node. Mark the right ones in settings.',
    up: 'to the exit', down: 'back', no_links: 'No links match the filter',
  },
};

/** bps formats bits per second. */
function bps(v: number | null | undefined, lang: 'ru' | 'en'): string {
  if (v == null || !isFinite(v)) return '—';
  const u = lang === 'ru' ? ['бит/с', 'Кбит/с', 'Мбит/с', 'Гбит/с'] : ['bps', 'Kbps', 'Mbps', 'Gbps'];
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)} ${u[3]}`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 100e6 ? 0 : 1)} ${u[2]}`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)} ${u[1]}`;
  return `${v.toFixed(0)} ${u[0]}`;
}

/** regionName names a country; '' for anything that is not a two-letter code (Intl throws on those). */
function regionName(names: Intl.DisplayNames, cc: string): string {
  if (!/^[A-Z]{2}$/.test(cc)) return '';
  try {
    return names.of(cc) ?? cc;
  } catch {
    return cc;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function Spark({ points, color }: { points?: [number, number][]; color: string }) {
  if (!points || points.length < 2) return <Box w={72} h={22} />;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const y1 = Math.max(...ys, 1);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${(((p[0] - x0) / (x1 - x0 || 1)) * 70 + 1).toFixed(1)},${(21 - (p[1] / y1) * 19).toFixed(1)}`).join('');
  return (
    <svg width={72} height={22} aria-hidden style={{ flex: 'none' }}>
      <path d={`${d}L71,21L1,21Z`} fill={color} opacity={0.14} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

interface Target { id: string; name: string; country: string; external: boolean; online: boolean }

export default function Bridges() {
  const t = useT(L);
  const { lang } = useLang();
  const q = useBridges();
  const v = q.data;
  const isAdmin = useIsAdmin();
  const { prefs } = usePrefs();
  const [filter, setFilter] = useState<'all' | 'active'>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const th = findTheme(prefs.theme);
  const colors: MapColors = useMemo(() => ({
    body: th.body, surface: th.surface, border: th.border, text: th.text, dimmed: th.dimmed, primary: th.primary,
    land: mix(th.surface, th.border, 0.35), landHot: mix(mix(th.surface, th.border, 0.35), th.primary, th.scheme === 'dark' ? 0.22 : 0.16),
  }), [th]);

  const model = useMemo(() => (v?.enabled && v.nodes ? buildModel(v, lang, filter, search) : null), [v, lang, filter, search]);

  if (q.error && !v) return <QueryError error={q.error} onRetry={() => q.refetch()} />;
  if (!v) return <Skeleton h={600} radius="lg" />;

  const header = (
    <PageHeader
      title={<Group gap={10}><IconRoute size={26} stroke={1.7} />{t('title')}</Group>}
      subtitle={v.fetched && v.nodes ? t('subtitle', ago(v.fetched, lang), t(v.source === 'metrics' ? 'src_metrics' : 'src_api')) : t('subtitle_wait')}
      right={v.enabled && v.nodes ? (
        <Group gap="sm" wrap="nowrap">
          <TextInput size="sm" radius="md" w={{ base: 150, sm: 200 }} leftSection={<IconSearch size={15} />} placeholder={t('search')}
            value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
          <SegmentedControl size="sm" radius="md" value={filter} onChange={(x) => setFilter(x as 'all' | 'active')}
            data={[{ value: 'all', label: t('all') }, { value: 'active', label: t('active') }]} />
        </Group>
      ) : undefined}
    />
  );

  if (!v.configured) {
    return <>{header}<Empty icon={IconRoute} title={t('no_panel')}><Text c="dimmed" ta="center" maw={520}>{t('no_panel_hint')}</Text>
      {isAdmin && <Button component={Link} to="/settings/remnawave" variant="light">{t('open_settings')}</Button>}</Empty></>;
  }
  if (!v.enabled) {
    return <>{header}<Empty icon={IconRoute} title={t('off')}><Text c="dimmed" ta="center" maw={520}>{isAdmin ? t('off_hint') : t('off_viewer')}</Text>
      {isAdmin && <Button component={Link} to="/settings/remnawave" variant="light">{t('open_settings')}</Button>}</Empty></>;
  }
  if (!model) {
    return <>{header}{v.error && <Alert color="red" icon={<IconAlertTriangle size={18} />} mb="md" title={t('error')}>{v.error}</Alert>}
      <Card padding="xl"><Group gap="sm"><IconWorld size={20} /><Text c="dimmed">{t('loading')}</Text></Group></Card></>;
  }

  const m = model;
  const mapHeight = 'clamp(320px, min(62vh, 100vw), 680px)';
  return (
    <>
      {header}
      {v.error && <Alert color="yellow" icon={<IconAlertTriangle size={18} />} mb="md" title={t('error')} styles={{ message: { whiteSpace: 'pre-wrap' } }}>{v.error}</Alert>}
      {v.mode === 'auto' && m.bridges.length > 0 && isAdmin && (
        <Alert color="gray" variant="light" mb="md" icon={<IconBuildingBridge2 size={18} />}>
          <Group justify="space-between" gap="sm">
            <Text size="sm">{t('mode_auto')}</Text>
            <Button size="xs" variant="subtle" component={Link} to="/settings/remnawave#bridges">{t('open_settings')}</Button>
          </Group>
        </Alert>
      )}
      <SimpleGrid cols={{ base: 2, lg: 4 }} spacing={{ base: "xs", sm: "md" }} mb="md">
        <StatCard icon={IconBuildingBridge2} label={t('bridges')} value={num(m.bridges.length)} sub={t('bridges_sub', m.nodeCount, m.countryCount)} />
        <StatCard icon={IconRoute} color="blue" label={t('links')} value={num(m.linkCount)} sub={t('links_sub', m.activeCount)} />
        <StatCard icon={IconBolt} color="violet" label={t('now')} value={bps(m.totalUp + m.totalDown, lang)} sub={t('now_sub', bps(m.totalUp, lang), bps(m.totalDown, lang))} />
        <StatCard icon={IconWorld} color="cyan" label={t('reach')} value={num(m.exitCountries)} sub={t('reach_sub', m.externalCount)} />
      </SimpleGrid>

      {m.bridges.length === 0 ? (
        <Empty icon={IconBuildingBridge2} title={t('empty')}><Text c="dimmed" ta="center" maw={560}>{t('empty_hint')}</Text>
          {isAdmin && <Button component={Link} to="/settings/remnawave#bridges" variant="light">{t('open_settings')}</Button>}</Empty>
      ) : (
        <Grid gutter="md">
          <Grid.Col span={{ base: 12, lg: 8 }}>
            <Card padding={0} className="uf-bridge-map" style={{ overflow: 'hidden', position: 'relative', background: `radial-gradient(120% 90% at 50% 0%, ${mix(th.surface, th.primary, 0.06)} 0%, ${th.body} 70%)` }}>
              <WorldMap sites={m.sites} routes={m.routes} countries={m.tinted} colors={colors} selected={selected} onSelect={setSelected} height={mapHeight} />
              <Legend colors={colors} t={t} />
              <Text size="xs" c="dimmed" style={{ position: 'absolute', right: 12, bottom: 10, pointerEvents: 'none' }} visibleFrom="sm">{t('hint_click')}</Text>
            </Card>
          </Grid.Col>
          <Grid.Col span={{ base: 12, lg: 4 }}>
            <Card padding={0} style={{ height: '100%' }}>
              <ScrollArea.Autosize mah={mapHeight} type="auto">
                <Stack gap={0}>
                  {m.bridges.map((b) => (
                    <BridgeCard key={b.node.uuid} b={b} lang={lang} t={t} selected={selected} onSelect={setSelected} primary={th.primary} />
                  ))}
                  {m.bridges.every((b) => b.links.length === 0) && <Text c="dimmed" size="sm" p="md">{t('no_links')}</Text>}
                </Stack>
              </ScrollArea.Autosize>
            </Card>
          </Grid.Col>
        </Grid>
      )}
    </>
  );
}

type T = ReturnType<typeof useT<typeof L.ru>>;

function Legend({ colors, t }: { colors: MapColors; t: T }) {
  const line = (w: number, dash?: boolean, c = colors.primary) => (
    <svg width={26} height={8} aria-hidden><line x1={1} y1={4} x2={25} y2={4} stroke={c} strokeWidth={w} strokeDasharray={dash ? '4 3' : undefined} strokeLinecap="round" /></svg>
  );
  return (
    <Group gap="md" px="sm" py={6} visibleFrom="sm" style={{
      position: 'absolute', left: 12, bottom: 10, borderRadius: 10, background: `${colors.surface}e6`, border: `1px solid ${colors.border}`, backdropFilter: 'blur(6px)',
    }}>
      <Group gap={6}>{line(1.2, true, colors.dimmed)}<Text size="xs" c="dimmed">{t('legend_idle')}</Text></Group>
      <Group gap={6}>{line(1.6)}<Text size="xs" c="dimmed">{t('legend_low')}</Text></Group>
      <Group gap={6}>{line(3.2)}<Text size="xs" c="dimmed">{t('legend_mid')}</Text></Group>
      <Group gap={6} visibleFrom="sm">{line(5.5)}<Text size="xs" c="dimmed">{t('legend_high')}</Text></Group>
    </Group>
  );
}

function BridgeCard({ b, lang, t, selected, onSelect, primary }: {
  b: BridgeModel; lang: 'ru' | 'en'; t: T; selected: string | null; onSelect: (id: string | null) => void; primary: string;
}) {
  const on = selected === b.site;
  return (
    <Box style={{ borderBottom: '1px solid var(--uf-border)' }}>
      <UnstyledButton onClick={() => onSelect(on ? null : b.site)} w="100%" px="md" py="sm" display="block"
        style={{ background: on ? 'color-mix(in srgb, var(--mantine-primary-color-filled) 10%, transparent)' : undefined }}>
        <Group justify="space-between" wrap="nowrap" gap="sm">
          <Group gap={10} wrap="nowrap" style={{ minWidth: 0 }}>
            <Text fz={22} lh={1}>{flag(b.node.country) || '🏳️'}</Text>
            <Box style={{ minWidth: 0 }}>
              <Text fw={650} size="sm" truncate>{b.node.name}</Text>
              <Text size="xs" c={b.node.online ? 'dimmed' : 'red'} truncate>{b.node.online ? t('users', num(b.node.users)) : t('offline')}</Text>
            </Box>
          </Group>
          <Stack gap={0} align="flex-end" style={{ flex: 'none' }}>
            <Text size="sm" fw={650} ff="monospace">{bps(b.total, lang)}</Text>
            <Text size="xs" c="dimmed">{b.links.length} · {b.active}</Text>
          </Stack>
        </Group>
      </UnstyledButton>
      <Stack gap={0} pb={6}>
        {b.links.map((l) => <LinkRow key={l.link.id} l={l} lang={lang} t={t} selected={selected} onSelect={onSelect} primary={primary} />)}
      </Stack>
    </Box>
  );
}

function LinkRow({ l, lang, t, selected, onSelect, primary }: {
  l: LinkModel; lang: 'ru' | 'en'; t: T; selected: string | null; onSelect: (id: string | null) => void; primary: string;
}) {
  const on = selected === l.route;
  const total = l.link.up_bps == null ? null : l.link.up_bps + (l.link.down_bps ?? 0);
  const balancers = [...new Set(l.link.tags.flatMap((x) => x.balancers ?? []))];
  const tagLine = l.link.tags.map((x) => `${x.tag} · ${x.protocol}${x.port ? `:${x.port}` : ''}`).join(', ');
  return (
    <UnstyledButton onClick={() => l.route && onSelect(on ? null : l.route)} px="md" py={6} w="100%" display="block"
      style={{ background: on ? 'color-mix(in srgb, var(--mantine-primary-color-filled) 10%, transparent)' : undefined, cursor: l.route ? 'pointer' : 'default' }}>
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
          <Text fz={16} lh={1} style={{ flex: 'none', opacity: l.target.online || l.target.external ? 1 : 0.5 }}>{flag(l.target.country) || '🌐'}</Text>
          <Box style={{ minWidth: 0 }}>
            <Tooltip label={tagLine} openDelay={300} multiline maw={340}>
              <Text size="sm" truncate>{l.target.name}</Text>
            </Tooltip>
            <Group gap={4} wrap="nowrap">
              {l.target.external && <Badge size="xs" variant="outline" color="gray">{t('external')}</Badge>}
              {l.inside && <Badge size="xs" variant="light" color="gray" leftSection={<IconHomeLink size={10} />}>{t('inside')}</Badge>}
              {balancers.length > 0 && !l.link.active && <Tooltip label={t('balancer', balancers.join(', '))}><Badge size="xs" variant="light" color="gray">{t('standby')}</Badge></Tooltip>}
              {balancers.length > 0 && l.link.active && <Badge size="xs" variant="light">{balancers[0]}</Badge>}
            </Group>
          </Box>
        </Group>
        <Group gap={8} wrap="nowrap" style={{ flex: 'none' }}>
          {l.link.active && <Box visibleFrom="sm"><Spark points={l.link.history} color={primary} /></Box>}
          <Stack gap={0} align="flex-end" w={86}>
            {total == null ? (
              l.link.tags.some((x) => x.coarse)
                ? <Tooltip label={t('coarse_hint')} multiline maw={320}><Text size="xs" c="dimmed" style={{ cursor: 'help', borderBottom: '1px dotted' }}>{t('coarse')}</Text></Tooltip>
                : <Text size="xs" c="dimmed">{t('unknown')}</Text>
            )
              : !l.link.active ? <Text size="xs" c="dimmed">{t('idle')}</Text>
                : (
                  <>
                    <Tooltip label={l.link.partial ? t('partial_hint') : t('up')}><Group gap={2} wrap="nowrap"><IconArrowUp size={11} /><Text size="xs" ff="monospace">{l.link.partial ? '≥ ' : ''}{bps(l.link.up_bps, lang)}</Text></Group></Tooltip>
                    <Tooltip label={l.link.partial ? t('partial_hint') : t('down')}><Group gap={2} wrap="nowrap"><IconArrowDown size={11} /><Text size="xs" ff="monospace">{l.link.partial ? '≥ ' : ''}{bps(l.link.down_bps, lang)}</Text></Group></Tooltip>
                  </>
                )}
          </Stack>
        </Group>
      </Group>
    </UnstyledButton>
  );
}

interface LinkModel { link: BridgeLink; target: Target; route: string | null; inside: boolean; total: number }
interface BridgeModel { node: BridgeNode; site: string; links: LinkModel[]; total: number; active: number }

const CENTER = centroids(worldFeatures);

function place(cc: string, lang: 'ru' | 'en'): { at: [number, number]; city: string } | null {
  const h = HUBS[cc];
  if (h) return { at: h.at, city: h.city[lang] };
  const c = CENTER[cc];
  if (!c) return null;
  return { at: c, city: regionName(new Intl.DisplayNames([lang], { type: 'region' }), cc) || cc };
}

function buildModel(v: BridgeView, lang: 'ru' | 'en', filter: 'all' | 'active', search: string) {
  const nodes = new Map((v.nodes ?? []).map((n) => [n.uuid, n]));
  const exts = new Map((v.externals ?? []).map((e) => [e.id, e]));
  const cc = (s?: string) => (s ?? '').toUpperCase();
  const needle = search.trim().toLowerCase();
  const names = new Intl.DisplayNames([lang], { type: 'region' });
  const region = (code: string) => regionName(names, code);
  const matches = (...xs: string[]) => !needle || xs.some((x) => x && x.toLowerCase().includes(needle));

  const target = (l: BridgeLink): Target => {
    if (l.to_kind === 'node') {
      const n = nodes.get(l.to);
      return { id: l.to, name: n?.name ?? l.to, country: cc(n?.country), external: false, online: !!n?.online };
    }
    const e = exts.get(l.to);
    return { id: l.to, name: e?.host ?? l.to.replace(/^ext:/, ''), country: cc(e?.country), external: true, online: true };
  };

  const sum = (l: BridgeLink) => (l.up_bps ?? 0) + (l.down_bps ?? 0);
  const bridges: BridgeModel[] = [];
  const routes = new Map<string, { from: string; to: string; links: { l: BridgeLink; tg: Target; from: BridgeNode }[] }>();
  const siteNodes = new Map<string, Set<string>>();
  const touch = (site: string, id: string) => { if (!siteNodes.has(site)) siteNodes.set(site, new Set()); siteNodes.get(site)!.add(id); };
  let totalUp = 0, totalDown = 0, linkCount = 0, activeCount = 0;
  const exitCountries = new Set<string>();
  let externalCount = 0;

  for (const n of nodes.values()) {
    if (!n.bridge) continue;
    const from = cc(n.country);
    const links: LinkModel[] = [];
    for (const l of v.links ?? []) {
      if (l.from !== n.uuid) continue;
      const tg = target(l);
      linkCount++;
      if (l.active) activeCount++;
      totalUp += l.up_bps ?? 0;
      totalDown += l.down_bps ?? 0;
      if (tg.country && tg.country !== from) exitCountries.add(tg.country);
      if (tg.external) externalCount++;
      if (filter === 'active' && !l.active) continue;
      if (!matches(n.name, tg.name, region(from), region(tg.country), from, tg.country)) continue;
      const route = from && tg.country && from !== tg.country ? `${from}>${tg.country}` : null;
      if (route) {
        if (!routes.has(route)) routes.set(route, { from, to: tg.country, links: [] });
        routes.get(route)!.links.push({ l, tg, from: n });
        touch(from, n.uuid);
        touch(tg.country, tg.id);
      }
      links.push({ link: l, target: tg, route, inside: !!from && tg.country === from, total: sum(l) });
    }
    links.sort((a, b) => b.total - a.total || Number(b.link.active) - Number(a.link.active) || a.target.name.localeCompare(b.target.name));
    if (links.length || matches(n.name)) {
      bridges.push({ node: n, site: from, links, total: links.reduce((s, x) => s + x.total, 0), active: links.filter((x) => x.link.active).length });
      if (from) touch(from, n.uuid);
    }
  }
  bridges.sort((a, b) => b.total - a.total || a.node.name.localeCompare(b.node.name));

  const bridgeSites = new Set(bridges.map((b) => b.site).filter(Boolean));
  const sites: MapSite[] = [];
  for (const [id, members] of siteNodes) {
    const p = place(id, lang);
    if (!p) continue;
    const members2 = [...members].map((m) => nodes.get(m)?.name ?? exts.get(m)?.host ?? m);
    sites.push({
      id, at: p.at, label: `${flag(id)} ${p.city}`, bridge: bridgeSites.has(id), nodes: members.size,
      hint: `<b>${flag(id)} ${esc(region(id) || id)}</b> · ${esc(p.city)}<br/>${members2.map(esc).join('<br/>')}`,
    });
  }
  const mapRoutes: MapRoute[] = [...routes.entries()].map(([id, r]) => {
    const known = r.links.some((x) => x.l.up_bps != null);
    const total = r.links.reduce((s, x) => s + sum(x.l), 0);
    const rows = r.links
      .sort((a, b) => sum(b.l) - sum(a.l))
      .map((x) => `${esc(x.from.name)} → ${esc(x.tg.name)}: <b>${x.l.up_bps == null ? '—' : esc(bps(sum(x.l), lang))}</b>` +
        `<br/><span style="opacity:.65">${x.l.tags.map((tg) => esc(`${tg.tag} ${tg.protocol}${tg.port ? ':' + tg.port : ''}`)).join(', ')}</span>`)
      .join('<br/>');
    const pf = place(r.from, lang), pt = place(r.to, lang);
    return {
      id, from: r.from, to: r.to, bps: known ? total : null, active: r.links.some((x) => x.l.active),
      hint: `<b>${flag(r.from)} ${esc(pf?.city ?? r.from)} → ${flag(r.to)} ${esc(pt?.city ?? r.to)}</b> · ${known ? esc(bps(total, lang)) : '—'}<br/>${rows}`,
    };
  });
  const tinted = [...new Set([...(v.nodes ?? []).map((n) => cc(n.country)), ...(v.externals ?? []).map((e) => cc(e.country))].filter(Boolean))];
  const bridgeNodes = (v.nodes ?? []).filter((n) => n.bridge);
  return {
    bridges, sites, routes: mapRoutes, tinted, totalUp, totalDown, linkCount, activeCount, externalCount,
    exitCountries: exitCountries.size, nodeCount: bridgeNodes.length, countryCount: new Set(bridgeNodes.map((n) => cc(n.country))).size,
  };
}
