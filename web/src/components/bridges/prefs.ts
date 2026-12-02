import { usePrefs } from '../../prefs';

/** How a viewer likes the bridge map drawn; kept in their prefs on the hub. */
export interface BridgeMapPrefs {
  /** Outbounds of one bridge to the same point: one line, a line per protocol, or a line per outbound tag. */
  group: 'together' | 'protocol' | 'tag';
  /** Map points: one per country (nodes of a country share it) or one per node. */
  detail: 'country' | 'node';
  /** What a link's number and width are. */
  metric: 'total' | 'down' | 'up';
  units: 'bits' | 'bytes';
  /** Line colour: the theme accent, one per protocol, or by how loaded the link is. */
  color: 'accent' | 'protocol' | 'load';
  labels: 'all' | 'bridges' | 'none';
  /** Links without traffic (balancer standbys). */
  standby: boolean;
  /** Panel nodes with no link, as dim points. */
  allNodes: boolean;
  /** Links inside one country in the list (they are never drawn). */
  inside: boolean;
  animate: boolean;
  speed: 'calm' | 'normal' | 'fast';
  /** Hide links under this many Mbit/s (by the chosen metric); 0 shows all. */
  minMbps: number;
  sort: 'traffic' | 'name';
}

export const BRIDGE_DEFAULTS: BridgeMapPrefs = {
  group: 'together', detail: 'country', metric: 'total', units: 'bits', color: 'accent', labels: 'all',
  standby: true, allNodes: false, inside: true, animate: true, speed: 'normal', minMbps: 0, sort: 'traffic',
};

/** useBridgePrefs: the stored prefs over the defaults (a newer field missing from old prefs takes its default). */
export function useBridgePrefs(): [BridgeMapPrefs, (patch: Partial<BridgeMapPrefs> | null) => void] {
  const { prefs, setPrefs } = usePrefs();
  const cur = { ...BRIDGE_DEFAULTS, ...(prefs.bridges ?? {}) };
  return [cur, (patch) => setPrefs({ bridges: patch === null ? undefined : { ...(prefs.bridges ?? {}), ...patch } })];
}
