import {
  ActionIcon, Alert, Badge, Box, Button, Card, Grid, Group, ScrollArea, SegmentedControl, SimpleGrid, Skeleton, Stack, Text, TextInput, Tooltip, UnstyledButton,
} from '@mantine/core';
import {
  IconAdjustmentsHorizontal, IconAlertTriangle, IconArrowDown, IconArrowUp, IconBolt, IconBuildingBridge2, IconHomeLink, IconRoute, IconSearch, IconWorld,
} from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useBridges, useIsAdmin } from '../api';
import { Empty, StatCard } from '../components/Cards';
import { PageHeader, QueryError } from '../components/Misc';
import { MapSettings } from '../components/bridges/MapSettings';
import { buildModel, formatRate, protocolColor, type BridgeModel, type Segment } from '../components/bridges/model';
import { useBridgePrefs, type BridgeMapPrefs } from '../components/bridges/prefs';
import { WorldMap, type MapColors, type MapLook } from '../components/bridges/WorldMap';
import { ago, flag, num } from '../format';
import { useLang, useT } from '../i18n';
import { usePrefs } from '../prefs';
import { chartPalette, findTheme, mix } from '../themes';

const L = {
  ru: {
    title: 'Карта мостов', subtitle: 'Обновлено {0} · {1}', subtitle_wait: 'Куда мосты отправляют трафик и сколько идёт прямо сейчас',
    src_api: 'счётчики из API панели (точность 0,01 единицы)', src_metrics: 'точные счётчики Prometheus',
    off: 'Карта мостов выключена', off_hint: 'Включите её в настройках Remnawave: хаб начнёт читать профили нод и счётчики outbound’ов.',
    off_viewer: 'Администратор хаба может включить её в настройках Remnawave.',
    no_panel: 'Remnawave не подключён', no_panel_hint: 'Карта строится из профилей панели: сначала подключите Remnawave.',
    open_settings: 'Открыть настройки', loading: 'Первый опрос панели…', view: 'Вид карты',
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
    open_settings: 'Open settings', loading: 'Reading the panel for the first time…', view: 'Map view',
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

type T = ReturnType<typeof useT<typeof L.ru>>;
type Lang = 'ru' | 'en';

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

export default function Bridges() {
  const t = useT(L);
  const { lang } = useLang();
  const q = useBridges();
  const v = q.data;
  const isAdmin = useIsAdmin();
  const { prefs: ui } = usePrefs();
  const [bp, setBp] = useBridgePrefs();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);

  const th = findTheme(ui.theme);
  const palette = useMemo(() => chartPalette(th).series, [th]);
  const colors: MapColors = useMemo(() => ({
    body: th.body, surface: th.surface, border: th.border, text: th.text, dimmed: th.dimmed, primary: th.primary,
    land: mix(th.surface, th.border, 0.35), landHot: mix(mix(th.surface, th.border, 0.35), th.primary, th.scheme === 'dark' ? 0.22 : 0.16),
  }), [th]);
  const look: MapLook = useMemo(() => ({ labels: bp.labels, animate: bp.animate, speed: bp.speed, trail: bp.color === 'accent' ? 'white' : 'line' }),
    [bp.labels, bp.animate, bp.speed, bp.color]);

  const bpKey = JSON.stringify(bp);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const model = useMemo(() => (v?.enabled && v.nodes ? buildModel(v, lang, bp, search, palette, th.primary) : null), [v, lang, bpKey, search, palette, th.primary]);

  if (q.error && !v) return <QueryError error={q.error} onRetry={() => q.refetch()} />;
  if (!v) return <Skeleton h={600} radius="lg" />;

  const fmt = (x: number | null | undefined) => formatRate(x, lang, bp.units);
  const header = (
    <PageHeader
      title={<Group gap={10}><IconRoute size={26} stroke={1.7} />{t('title')}</Group>}
      subtitle={v.fetched && v.nodes ? t('subtitle', ago(v.fetched, lang), t(v.source === 'metrics' ? 'src_metrics' : 'src_api')) : t('subtitle_wait')}
      right={v.enabled && v.nodes ? (
        <Group gap="sm" wrap="nowrap">
          <TextInput size="sm" radius="md" w={{ base: 130, sm: 200 }} leftSection={<IconSearch size={15} />} placeholder={t('search')}
            value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
          <SegmentedControl size="sm" radius="md" visibleFrom="xs" value={bp.standby ? 'all' : 'active'} onChange={(x) => setBp({ standby: x === 'all' })}
            data={[{ value: 'all', label: t('all') }, { value: 'active', label: t('active') }]} />
          <Tooltip label={t('view')}>
            <ActionIcon variant="default" size="lg" radius="md" onClick={() => setSettings(true)} aria-label={t('view')}>
              <IconAdjustmentsHorizontal size={18} />
            </ActionIcon>
          </Tooltip>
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
      {isAdmin && <Button component={Link} to="/settings/remnawave#bridges" variant="light">{t('open_settings')}</Button>}</Empty></>;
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
      <MapSettings opened={settings} onClose={() => setSettings(false)} value={bp} onChange={setBp} />
      {v.error && <Alert color="yellow" icon={<IconAlertTriangle size={18} />} mb="md" title={t('error')} styles={{ message: { whiteSpace: 'pre-wrap' } }}>{v.error}</Alert>}
      {v.mode === 'auto' && m.bridges.length > 0 && isAdmin && (
        <Alert color="gray" variant="light" mb="md" icon={<IconBuildingBridge2 size={18} />}>
          <Group justify="space-between" gap="sm">
            <Text size="sm">{t('mode_auto')}</Text>
            <Button size="xs" variant="subtle" component={Link} to="/settings/remnawave#bridges">{t('open_settings')}</Button>
          </Group>
        </Alert>
      )}
      <SimpleGrid cols={{ base: 2, lg: 4 }} spacing={{ base: 'xs', sm: 'md' }} mb="md">
        <StatCard icon={IconBuildingBridge2} label={t('bridges')} value={num(m.bridges.length)} sub={t('bridges_sub', m.nodeCount, m.countryCount)} />
        <StatCard icon={IconRoute} color="blue" label={t('links')} value={num(m.linkCount)} sub={t('links_sub', m.activeCount)} />
        <StatCard icon={IconBolt} color="violet" label={t('now')} value={fmt(m.totalUp + m.totalDown)} sub={t('now_sub', fmt(m.totalUp), fmt(m.totalDown))} />
        <StatCard icon={IconWorld} color="cyan" label={t('reach')} value={num(m.exitCountries)} sub={t('reach_sub', m.externalCount)} />
      </SimpleGrid>

      {m.bridges.length === 0 ? (
        <Empty icon={IconBuildingBridge2} title={t('empty')}><Text c="dimmed" ta="center" maw={560}>{t('empty_hint')}</Text>
          {isAdmin && <Button component={Link} to="/settings/remnawave#bridges" variant="light">{t('open_settings')}</Button>}</Empty>
      ) : (
        <Grid gutter="md">
          <Grid.Col span={{ base: 12, lg: 8 }}>
            <Card padding={0} style={{ overflow: 'hidden', position: 'relative', background: `radial-gradient(120% 90% at 50% 0%, ${mix(th.surface, th.primary, 0.06)} 0%, ${th.body} 70%)` }}>
              <WorldMap sites={m.sites} routes={m.routes} countries={m.tinted} colors={colors} look={look} selected={selected} onSelect={setSelected} height={mapHeight} />
              <Legend colors={colors} t={t} prefs={bp} protocols={m.protocols} palette={palette} />
              <Text size="xs" c="dimmed" style={{ position: 'absolute', right: 12, top: 10, pointerEvents: 'none' }} visibleFrom="sm">{t('hint_click')}</Text>
            </Card>
          </Grid.Col>
          <Grid.Col span={{ base: 12, lg: 4 }}>
            <Card padding={0} style={{ height: '100%' }}>
              <ScrollArea.Autosize mah={mapHeight} type="auto">
                <Stack gap={0}>
                  {m.bridges.map((b) => (
                    <BridgeCard key={b.node.uuid} b={b} lang={lang} t={t} prefs={bp} selected={selected} onSelect={setSelected} primary={th.primary} palette={palette} />
                  ))}
                  {m.bridges.every((b) => b.segments.length === 0) && <Text c="dimmed" size="sm" p="md">{t('no_links')}</Text>}
                </Stack>
              </ScrollArea.Autosize>
            </Card>
          </Grid.Col>
        </Grid>
      )}
    </>
  );
}

function Legend({ colors, t, prefs, protocols, palette }: { colors: MapColors; t: T; prefs: BridgeMapPrefs; protocols: string[]; palette: string[] }) {
  const line = (w: number, dash?: boolean, c = colors.primary) => (
    <svg width={26} height={8} aria-hidden><line x1={1} y1={4} x2={25} y2={4} stroke={c} strokeWidth={w} strokeDasharray={dash ? '4 3' : undefined} strokeLinecap="round" /></svg>
  );
  return (
    <Group gap="md" px="sm" py={6} visibleFrom="sm" style={{
      position: 'absolute', left: 12, bottom: 10, right: 12, width: 'fit-content', maxWidth: 'calc(100% - 24px)', borderRadius: 10,
      background: `${colors.surface}e6`, border: `1px solid ${colors.border}`, backdropFilter: 'blur(6px)',
    }}>
      {prefs.standby && <Group gap={6}>{line(1.2, true, colors.dimmed)}<Text size="xs" c="dimmed">{t('legend_idle')}</Text></Group>}
      {prefs.color === 'protocol' ? protocols.map((p) => (
        <Group key={p} gap={6}>{line(3, false, protocolColor(p, palette))}<Text size="xs" c="dimmed">{p}</Text></Group>
      )) : (
        <>
          <Group gap={6}>{line(1.6, false, prefs.color === 'load' ? mix(colors.primary, '#ffb454', 0.1) : colors.primary)}<Text size="xs" c="dimmed">{t('legend_low')}</Text></Group>
          <Group gap={6}>{line(3.2, false, prefs.color === 'load' ? mix(colors.primary, '#ffb454', 0.5) : colors.primary)}<Text size="xs" c="dimmed">{t('legend_mid')}</Text></Group>
          <Group gap={6}>{line(5.5, false, prefs.color === 'load' ? '#ffb454' : colors.primary)}<Text size="xs" c="dimmed">{t('legend_high')}</Text></Group>
        </>
      )}
    </Group>
  );
}

function BridgeCard({ b, lang, t, prefs, selected, onSelect, primary, palette }: {
  b: BridgeModel; lang: Lang; t: T; prefs: BridgeMapPrefs; selected: string | null; onSelect: (id: string | null) => void; primary: string; palette: string[];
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
            <Text size="sm" fw={650} ff="monospace">{formatRate(b.value, lang, prefs.units)}</Text>
            <Text size="xs" c="dimmed">{b.segments.length} · {b.active}</Text>
          </Stack>
        </Group>
      </UnstyledButton>
      <Stack gap={0} pb={6}>
        {b.segments.map((s) => <SegmentRow key={s.key} s={s} lang={lang} t={t} prefs={prefs} selected={selected} onSelect={onSelect} primary={primary} palette={palette} />)}
      </Stack>
    </Box>
  );
}

function SegmentRow({ s, lang, t, prefs, selected, onSelect, primary, palette }: {
  s: Segment; lang: Lang; t: T; prefs: BridgeMapPrefs; selected: string | null; onSelect: (id: string | null) => void; primary: string; palette: string[];
}) {
  const on = !!s.route && selected === s.route;
  const fmt = (x: number | null) => `${s.partial ? '≥ ' : ''}${formatRate(x, lang, prefs.units)}`;
  const balancers = [...new Set(s.tags.flatMap((x) => x.balancers ?? []))];
  const tagLine = s.tags.map((x) => `${x.tag} · ${x.protocol}${x.port ? `:${x.port}` : ''}`).join(', ');
  const color = prefs.color === 'protocol' ? protocolColor(s.protocol, palette) : primary;
  return (
    <UnstyledButton onClick={() => s.route && onSelect(on ? null : s.route)} px="md" py={6} w="100%" display="block"
      style={{ background: on ? 'color-mix(in srgb, var(--mantine-primary-color-filled) 10%, transparent)' : undefined, cursor: s.route ? 'pointer' : 'default' }}>
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
          <Text fz={16} lh={1} style={{ flex: 'none', opacity: s.target.online || s.target.external ? 1 : 0.5 }}>{flag(s.target.country) || '🌐'}</Text>
          <Box style={{ minWidth: 0 }}>
            <Tooltip label={tagLine} openDelay={300} multiline maw={340}>
              <Text size="sm" truncate>{s.target.name}</Text>
            </Tooltip>
            <Group gap={4} wrap="nowrap">
              {s.label && <Badge size="xs" variant="dot" color="gray" styles={{ root: { ['--badge-dot-color' as string]: color } }}>{s.label}</Badge>}
              {s.target.external && <Badge size="xs" variant="outline" color="gray">{t('external')}</Badge>}
              {s.inside && <Badge size="xs" variant="light" color="gray" leftSection={<IconHomeLink size={10} />}>{t('inside')}</Badge>}
              {balancers.length > 0 && !s.active && <Tooltip label={t('balancer', balancers.join(', '))}><Badge size="xs" variant="light" color="gray">{t('standby')}</Badge></Tooltip>}
              {balancers.length > 0 && s.active && <Badge size="xs" variant="light">{balancers[0]}</Badge>}
            </Group>
          </Box>
        </Group>
        <Group gap={8} wrap="nowrap" style={{ flex: 'none' }}>
          {s.active && prefs.group === 'together' && <Box visibleFrom="sm"><Spark points={s.link.history} color={color} /></Box>}
          <Stack gap={0} align="flex-end" w={86}>
            {s.up == null ? (
              s.coarse
                ? <Tooltip label={t('coarse_hint')} multiline maw={320}><Text size="xs" c="dimmed" style={{ cursor: 'help', borderBottom: '1px dotted' }}>{t('coarse')}</Text></Tooltip>
                : <Text size="xs" c="dimmed">{t('unknown')}</Text>
            ) : !s.active ? <Text size="xs" c="dimmed">{t('idle')}</Text>
              : prefs.metric === 'total' ? (
                <>
                  <Tooltip label={s.partial ? t('partial_hint') : t('up')}><Group gap={2} wrap="nowrap"><IconArrowUp size={11} /><Text size="xs" ff="monospace">{fmt(s.up)}</Text></Group></Tooltip>
                  <Tooltip label={s.partial ? t('partial_hint') : t('down')}><Group gap={2} wrap="nowrap"><IconArrowDown size={11} /><Text size="xs" ff="monospace">{fmt(s.down)}</Text></Group></Tooltip>
                </>
              ) : (
                <Tooltip label={s.partial ? t('partial_hint') : t(prefs.metric === 'up' ? 'up' : 'down')}>
                  <Group gap={2} wrap="nowrap">{prefs.metric === 'up' ? <IconArrowUp size={11} /> : <IconArrowDown size={11} />}<Text size="xs" ff="monospace">{fmt(s.value)}</Text></Group>
                </Tooltip>
              )}
          </Stack>
        </Group>
      </Group>
    </UnstyledButton>
  );
}
