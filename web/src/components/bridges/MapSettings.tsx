import { Button, Divider, Drawer, Group, NumberInput, SegmentedControl, Stack, Switch, Text } from '@mantine/core';
import { IconRestore } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useT } from '../../i18n';
import type { BridgeMapPrefs } from './prefs';

const L = {
  ru: {
    title: 'Вид карты мостов', hint: 'Настройки ваши: хранятся на хабе и одинаковы на всех ваших устройствах.',
    lines: 'Линии', group: 'Несколько протоколов на одну точку', together: 'Вместе', by_protocol: 'По протоколу', by_tag: 'По outbound’у',
    group_hint: '«Вместе» складывает трафик всех outbound’ов моста к одной ноде в одну линию. «По протоколу» рисует отдельную дугу на vless, hysteria и т. д., «по outbound’у» — на каждый тег.',
    color: 'Цвет линий', accent: 'Акцент', by_proto_color: 'Протокол', load: 'Нагрузка',
    metric: 'Считать', total: 'Сумма', down: 'Скачивание', up: 'Отдача',
    metric_hint: 'Скачивание — то, что выход отдаёт обратно клиентам; обычно его в 10–20 раз больше.',
    units: 'Единицы', bits: 'бит/с', bytes: 'байт/с',
    min: 'Скрывать линки слабее', min_hint: '0 — показывать все',
    map: 'Карта', detail: 'Точки на карте', by_country: 'По странам', by_node: 'По нодам',
    detail_hint: 'По нодам: каждая нода своей точкой вокруг города страны, видно, на какую именно ноду идёт трафик.',
    labels: 'Подписи', all: 'Все', bridges: 'Мосты', none: 'Нет',
    animate: 'Анимация трафика', speed: 'Скорость', calm: 'Спокойно', normal: 'Обычно', fast: 'Быстро',
    standby: 'Показывать линки без трафика', standby_hint: 'Резерв балансера и неиспользуемые outbound’ы, пунктиром',
    all_nodes: 'Показывать ноды без линков', all_nodes_hint: 'Остальные ноды панели тусклыми точками',
    list: 'Список', inside: 'Линки внутри страны', inside_hint: 'Например, московский мост → msk2 для российских сайтов. На карте их не видно.',
    sort: 'Сортировка', by_traffic: 'По трафику', by_name: 'По имени', reset: 'Сбросить',
  },
  en: {
    title: 'Bridge map view', hint: 'These are yours: kept on the hub, the same on all your devices.',
    lines: 'Lines', group: 'Several protocols to one point', together: 'Together', by_protocol: 'By protocol', by_tag: 'By outbound',
    group_hint: 'Together adds the traffic of all a bridge’s outbounds to one node into one line. By protocol draws an arc per vless, hysteria and so on; by outbound, one per tag.',
    color: 'Line colour', accent: 'Accent', by_proto_color: 'Protocol', load: 'Load',
    metric: 'Count', total: 'Total', down: 'Download', up: 'Upload',
    metric_hint: 'Download is what the exit sends back to clients; usually 10–20 times the upload.',
    units: 'Units', bits: 'bit/s', bytes: 'byte/s',
    min: 'Hide links under', min_hint: '0 shows all',
    map: 'Map', detail: 'Points on the map', by_country: 'By country', by_node: 'By node',
    detail_hint: 'By node: every node is its own point around the country’s city, so you see which node the traffic goes to.',
    labels: 'Labels', all: 'All', bridges: 'Bridges', none: 'None',
    animate: 'Traffic animation', speed: 'Speed', calm: 'Calm', normal: 'Normal', fast: 'Fast',
    standby: 'Show links without traffic', standby_hint: 'Balancer standbys and unused outbounds, dashed',
    all_nodes: 'Show nodes without links', all_nodes_hint: 'The panel’s other nodes as dim points',
    list: 'List', inside: 'Links inside one country', inside_hint: 'Such as a Moscow bridge → msk2 for Russian sites. They are not drawn on the map.',
    sort: 'Sort', by_traffic: 'By traffic', by_name: 'By name', reset: 'Reset',
  },
};

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>{label}</Text>
      {children}
      {hint && <Text size="xs" c="dimmed">{hint}</Text>}
    </Stack>
  );
}

export function MapSettings({ opened, onClose, value, onChange }: {
  opened: boolean; onClose: () => void; value: BridgeMapPrefs; onChange: (patch: Partial<BridgeMapPrefs> | null) => void;
}) {
  const t = useT(L);
  const seg = <K extends keyof BridgeMapPrefs>(key: K, opts: [BridgeMapPrefs[K] & string, string][]) => (
    <SegmentedControl fullWidth size="xs" radius="md" value={value[key] as string}
      onChange={(x) => onChange({ [key]: x } as Partial<BridgeMapPrefs>)} data={opts.map(([v, l]) => ({ value: v, label: l }))} />
  );
  return (
    <Drawer opened={opened} onClose={onClose} position="right" size={380} title={<Text fw={650}>{t('title')}</Text>}
      overlayProps={{ backgroundOpacity: 0.25, blur: 2 }}>
      <Stack gap="md">
        <Text size="xs" c="dimmed">{t('hint')}</Text>
        <Divider label={t('lines')} labelPosition="left" />
        <Row label={t('group')} hint={t('group_hint')}>
          {seg('group', [['together', t('together')], ['protocol', t('by_protocol')], ['tag', t('by_tag')]])}
        </Row>
        <Row label={t('color')}>{seg('color', [['accent', t('accent')], ['protocol', t('by_proto_color')], ['load', t('load')]])}</Row>
        <Row label={t('metric')} hint={t('metric_hint')}>{seg('metric', [['total', t('total')], ['down', t('down')], ['up', t('up')]])}</Row>
        <Row label={t('units')}>{seg('units', [['bits', t('bits')], ['bytes', t('bytes')]])}</Row>
        <NumberInput size="xs" label={t('min')} description={t('min_hint')} min={0} step={1} suffix=" Mbit/s" value={value.minMbps}
          onChange={(x) => onChange({ minMbps: typeof x === 'number' && x >= 0 ? x : 0 })} />
        <Divider label={t('map')} labelPosition="left" />
        <Row label={t('detail')} hint={t('detail_hint')}>{seg('detail', [['country', t('by_country')], ['node', t('by_node')]])}</Row>
        <Row label={t('labels')}>{seg('labels', [['all', t('all')], ['bridges', t('bridges')], ['none', t('none')]])}</Row>
        <Switch label={t('animate')} checked={value.animate} onChange={(e) => onChange({ animate: e.currentTarget.checked })} />
        {value.animate && <Row label={t('speed')}>{seg('speed', [['calm', t('calm')], ['normal', t('normal')], ['fast', t('fast')]])}</Row>}
        <Switch label={t('standby')} description={t('standby_hint')} checked={value.standby} onChange={(e) => onChange({ standby: e.currentTarget.checked })} />
        <Switch label={t('all_nodes')} description={t('all_nodes_hint')} checked={value.allNodes} onChange={(e) => onChange({ allNodes: e.currentTarget.checked })} />
        <Divider label={t('list')} labelPosition="left" />
        <Switch label={t('inside')} description={t('inside_hint')} checked={value.inside} onChange={(e) => onChange({ inside: e.currentTarget.checked })} />
        <Row label={t('sort')}>{seg('sort', [['traffic', t('by_traffic')], ['name', t('by_name')]])}</Row>
        <Group justify="flex-end">
          <Button size="xs" variant="subtle" color="gray" leftSection={<IconRestore size={14} />} onClick={() => onChange(null)}>{t('reset')}</Button>
        </Group>
      </Stack>
    </Drawer>
  );
}
