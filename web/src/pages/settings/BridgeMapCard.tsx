import { ActionIcon, Anchor, Button, Group, MultiSelect, Select, Stack, Switch, Text, TextInput } from '@mantine/core';
import { IconPlus, IconRoute, IconTrash } from '@tabler/icons-react';
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { useBridges, type BridgeMapConfig, type RemnawaveNode } from '../../api';
import { MASK, SettingsCard } from '../../components/SettingsKit';
import { flag } from '../../format';
import { useT } from '../../i18n';

const L = {
  ru: {
    title: 'Карта мостов', desc: 'Отдельная страница с картой мира: от каждого моста линии к нодам, куда он пересылает трафик, и сколько идёт по каждой прямо сейчас. Связи хаб берёт из профилей нод в панели, трафик — из счётчиков outbound’ов.',
    on: 'Показывать карту мостов', on_hint: 'Появится пункт «Карта мостов» в меню. Хаб будет раз в 5 минут читать профили и раз в 30 секунд — счётчики.',
    nodes: 'Мосты', nodes_hint: 'Ноды, от которых рисуются линии. Пусто — все ноды, у которых есть outbound на другую ноду панели.',
    nodes_auto: 'Найдены автоматически: {0}', nodes_take: 'Взять их', auto: 'авто',
    aliases: 'Адрес → нода', aliases_hint: 'Если outbound идёт на адрес, который хаб не узнаёт (другой IP той же машины, CDN-домен), укажите, какая это нода. Иначе он рисуется как внешний адрес по GeoIP.',
    alias_addr: 'Адрес из outbound', alias_node: 'Нода', alias_add: 'Добавить соответствие', alias_remove: 'Убрать',
    metrics: 'Точные счётчики (необязательно)', metrics_hint: 'Prometheus-эндпоинт панели (METRICS_PORT, по умолчанию 3001, с basic-auth METRICS_USER/METRICS_PASS) или ваш Prometheus с рядами remnawave_node_outbound_*_bytes. Без него счётчики берутся из API панели: там они округлены до 0,01 единицы, и малый трафик на больших счётчиках виден с задержкой.',
    metrics_kept: 'Логин и пароль сохранены и скрыты',
    open: 'Открыть карту',
  },
  en: {
    title: 'Bridge map', desc: 'A separate page with a world map: lines from every bridge to the nodes it forwards to, and how much goes over each right now. The hub reads the links from the node profiles in the panel and the traffic from the outbound counters.',
    on: 'Show the bridge map', on_hint: 'Adds “Bridge map” to the menu. The hub reads profiles every 5 minutes and counters every 30 seconds.',
    nodes: 'Bridges', nodes_hint: 'The nodes lines are drawn from. Empty means every node with an outbound to another node of the panel.',
    nodes_auto: 'Found automatically: {0}', nodes_take: 'Use them', auto: 'auto',
    aliases: 'Address → node', aliases_hint: 'When an outbound goes to an address the hub does not recognise (another IP of the same machine, a CDN name), say which node it is. Otherwise it is drawn as an outside address by GeoIP.',
    alias_addr: 'Outbound address', alias_node: 'Node', alias_add: 'Add a mapping', alias_remove: 'Remove',
    metrics: 'Exact counters (optional)', metrics_hint: 'The panel’s Prometheus endpoint (METRICS_PORT, 3001 by default, basic auth METRICS_USER/METRICS_PASS) or your Prometheus with remnawave_node_outbound_*_bytes series. Without it the counters come from the panel API, rounded to 0.01 of a unit, so small traffic on large counters shows late.',
    metrics_kept: 'The login is saved and hidden',
    open: 'Open the map',
  },
};

export function BridgeMapCard({ value, nodes, managed, onChange }: {
  value: BridgeMapConfig | undefined | null;
  nodes: RemnawaveNode[];
  managed: boolean;
  onChange: (fn: (b: BridgeMapConfig) => void) => void;
}) {
  const t = useT(L);
  const { hash } = useLocation();
  // The map page links here as #bridges: the card is far down the page.
  useEffect(() => {
    if (hash === '#bridges') document.getElementById('bridges')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [hash]);
  const b: BridgeMapConfig = value ?? { enabled: false };
  const live = useBridges({ live: b.enabled });
  const candidates = live.data?.candidates ?? [];
  const byId = new Map(nodes.map((n) => [n.uuid, n]));
  const nodeLabel = (id: string) => { const n = byId.get(id); return n ? `${flag(n.countryCode)} ${n.name}` : id; };
  const options = nodes
    .slice()
    .sort((x, y) => Number(candidates.includes(y.uuid)) - Number(candidates.includes(x.uuid)) || x.name.localeCompare(y.name))
    .map((n) => ({ value: n.uuid, label: `${flag(n.countryCode)} ${n.name}${candidates.includes(n.uuid) ? ` · ${t('auto')}` : ''}` }));
  for (const id of b.nodes ?? []) if (!byId.has(id)) options.push({ value: id, label: id });
  const aliases = Object.entries(b.aliases ?? {});
  const setAliases = (rows: [string, string][]) => onChange((x) => {
    const m: Record<string, string> = {};
    for (const [k, v] of rows) m[k] = v;
    x.aliases = rows.length ? m : undefined;
  });
  const metricsMasked = (b.metrics_url ?? '').includes(MASK);

  return (
    <div id="bridges">
      <SettingsCard icon={IconRoute} title={t('title')} description={t('desc')} managed={managed}
        right={b.enabled ? <Button size="xs" variant="subtle" component={Link} to="/bridges">{t('open')}</Button> : undefined}>
        <Switch label={t('on')} description={t('on_hint')} checked={b.enabled} disabled={managed}
          onChange={(e) => { const on = e.currentTarget.checked; onChange((x) => { x.enabled = on; }); }} />
        {b.enabled && (
          <>
            <Stack gap={6}>
              <MultiSelect label={t('nodes')} description={t('nodes_hint')} data={options} value={b.nodes ?? []} searchable clearable
                disabled={managed} maxDropdownHeight={320}
                onChange={(v) => onChange((x) => { x.nodes = v.length ? v : undefined; })} />
              {candidates.length > 0 && !(b.nodes ?? []).length && (
                <Group gap="xs">
                  <Text size="xs" c="dimmed">{t('nodes_auto', candidates.map(nodeLabel).join(', '))}</Text>
                  <Anchor size="xs" component="button" type="button" disabled={managed}
                    onClick={() => onChange((x) => { x.nodes = [...candidates]; })}>{t('nodes_take')}</Anchor>
                </Group>
              )}
            </Stack>
            <Stack gap={6}>
              <Text size="sm" fw={500}>{t('aliases')}</Text>
              <Text size="xs" c="dimmed">{t('aliases_hint')}</Text>
              {aliases.map(([addr, node], i) => (
                <Group key={i} gap="xs" wrap="nowrap" align="flex-end">
                  <TextInput style={{ flex: 1 }} placeholder={t('alias_addr')} aria-label={t('alias_addr')} value={addr} disabled={managed}
                    styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', fontSize: 13 } }}
                    onChange={(e) => { const v = e.currentTarget.value; setAliases(aliases.map((r, j) => (j === i ? [v, r[1]] : r))); }} />
                  <Select style={{ flex: 1 }} placeholder={t('alias_node')} aria-label={t('alias_node')} data={options} value={node || null} searchable disabled={managed}
                    onChange={(v) => setAliases(aliases.map((r, j) => (j === i ? [r[0], v ?? ''] : r)))} />
                  <ActionIcon variant="subtle" color="gray" size="lg" aria-label={t('alias_remove')} disabled={managed}
                    onClick={() => setAliases(aliases.filter((_, j) => j !== i))}><IconTrash size={16} /></ActionIcon>
                </Group>
              ))}
              <Group>
                <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} disabled={managed || aliases.some(([k]) => k === '')}
                  onClick={() => setAliases([...aliases, ['', '']])}>{t('alias_add')}</Button>
              </Group>
            </Stack>
            <TextInput label={t('metrics')} description={metricsMasked ? `${t('metrics_hint')} ${t('metrics_kept')}.` : t('metrics_hint')}
              placeholder="http://user:pass@127.0.0.1:3001/metrics" value={b.metrics_url ?? ''} disabled={managed}
              styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', fontSize: 13 } }}
              onChange={(e) => { const v = e.currentTarget.value.trim(); onChange((x) => { x.metrics_url = v || undefined; }); }} />
          </>
        )}
      </SettingsCard>
    </div>
  );
}

