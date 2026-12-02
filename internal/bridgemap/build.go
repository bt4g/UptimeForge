package bridgemap

import (
	"cmp"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
)

// NodeInfo is a panel node as the map shows it.
type NodeInfo struct {
	UUID     string   `json:"uuid"`
	Name     string   `json:"name"`
	Country  string   `json:"country"`
	Address  string   `json:"address"`
	IPs      []string `json:"-"` // resolved and panel-listed addresses, for matching only
	Online   bool     `json:"online"`
	Disabled bool     `json:"disabled,omitempty"`
	Users    int      `json:"users"`
	Bridge   bool     `json:"bridge"`
}

// Profile is a config profile and the nodes running it. Config is read
// when Outbounds is nil; NewProfile keeps only the outbounds, so the keys
// and user ids of a config need not stay in memory.
type Profile struct {
	UUID      string
	Name      string
	Config    json.RawMessage
	Outbounds []Outbound
	Err       error
	Nodes     []string
}

// NewProfile reads the outbounds of a config and drops the rest of it.
func NewProfile(uuid, name string, config json.RawMessage, nodes []string) Profile {
	obs, err := Outbounds(config)
	if obs == nil {
		obs = []Outbound{}
	}
	return Profile{UUID: uuid, Name: name, Outbounds: obs, Err: err, Nodes: nodes}
}

func (p Profile) outbounds() ([]Outbound, error) {
	if p.Err != nil || p.Outbounds != nil {
		return p.Outbounds, p.Err
	}
	return Outbounds(p.Config)
}

// Input is everything Build needs. Resolve answers from a cache (no lookups
// inside Build); Country is a GeoIP lookup of a literal address.
type Input struct {
	Nodes    []NodeInfo
	Profiles []Profile
	Bridges  []string          // node UUIDs marked as bridges; empty = auto
	Aliases  map[string]string // outbound host → node UUID
	Resolve  func(host string) []string
	Country  func(ip string) string
}

// External is a link target that is no node of the panel.
type External struct {
	ID      string `json:"id"` // "ext:" + host
	Host    string `json:"host"`
	Country string `json:"country,omitempty"`
}

// LinkTag is one outbound of a link. Rates are bits per second, nil when
// unknown.
type LinkTag struct {
	Outbound
	Up   *float64 `json:"up_bps"`
	Down *float64 `json:"down_bps"`
	// Coarse: the rate is unknown because the panel's rounded counter moves
	// in steps too big for it; exact counters (metrics_url) would tell.
	Coarse bool `json:"coarse,omitempty"`
}

// Link is a bridge → target edge: every outbound of the bridge that leads
// to the same target.
type Link struct {
	ID      string    `json:"id"` // from + ">" + to
	From    string    `json:"from"`
	To      string    `json:"to"`
	ToKind  string    `json:"to_kind"` // node, external
	Tags    []LinkTag `json:"tags"`
	Up      *float64  `json:"up_bps"`
	Down    *float64  `json:"down_bps"`
	Active  bool      `json:"active"`
	Partial bool      `json:"partial,omitempty"` // some tags have no rate; Up and Down sum the known ones
	History []Point   `json:"history,omitempty"` // total bits per second, last hour
}

// Map is the bridge map.
type Map struct {
	Mode       string     `json:"mode"` // auto, marked
	Nodes      []NodeInfo `json:"nodes"`
	Externals  []External `json:"externals"`
	Links      []Link     `json:"links"`
	Candidates []string   `json:"candidates"` // nodes with a link to another node
	Errors     []string   `json:"errors,omitempty"`
}

// Build draws the map at the given time and records one history point per
// link with a known rate: call it once per poll.
func Build(in Input, rates *Rates, at time.Time) Map {
	m := Map{Mode: "auto", Nodes: slices.Clone(in.Nodes), Externals: []External{}, Links: []Link{}, Candidates: []string{}}
	if len(in.Bridges) > 0 {
		m.Mode = "marked"
	}
	matchNodes := make([]Node, 0, len(in.Nodes))
	byID := map[string]*NodeInfo{}
	for i := range m.Nodes {
		n := &m.Nodes[i]
		byID[n.UUID] = n
		matchNodes = append(matchNodes, Node{UUID: n.UUID, Name: n.Name, Address: n.Address, IPs: n.IPs})
	}
	resolve := in.Resolve
	if resolve == nil {
		resolve = func(string) []string { return nil }
	}
	aliases := map[string]string{}
	for k, v := range in.Aliases {
		aliases[normHost(k)] = v
	}

	// Every node's links, bridge or not: the candidates come from all of them.
	all := map[string][]Link{}
	exts := map[string]External{}
	for _, p := range in.Profiles {
		obs, err := p.outbounds()
		if err != nil {
			m.Errors = append(m.Errors, fmt.Sprintf("profile %q: %v", p.Name, err))
			continue
		}
		for _, nodeID := range p.Nodes {
			n := byID[nodeID]
			if n == nil || n.Disabled {
				continue
			}
			for _, ob := range obs {
				if _, aliased := aliases[normHost(ob.Address)]; ob.Private && !aliased {
					continue // a local helper, unless an alias says which node it is
				}
				ips := resolve(ob.Address)
				to, kind := MatchFrom(nodeID, ob.Address, ips, matchNodes, aliases), "node"
				if to == "" {
					host := normHost(ob.Address)
					if Match(ob.Address, ips, matchNodes, aliases) == nodeID {
						continue // back to itself
					}
					to, kind = "ext:"+host, "external"
					if _, ok := exts[to]; !ok {
						e := External{ID: to, Host: host}
						if in.Country != nil {
							for _, ip := range append([]string{host}, ips...) {
								if c := in.Country(ip); c != "" {
									e.Country = strings.ToUpper(c)
									break
								}
							}
						}
						exts[to] = e
					}
				}
				all[nodeID] = addTag(all[nodeID], nodeID, to, kind, ob)
			}
		}
	}

	marked := map[string]bool{}
	for _, id := range in.Bridges {
		marked[id] = true
	}
	for id, links := range all {
		if slices.ContainsFunc(links, func(l Link) bool { return l.ToKind == "node" }) {
			m.Candidates = append(m.Candidates, id)
		}
	}
	slices.Sort(m.Candidates)
	isBridge := func(id string) bool {
		if m.Mode == "marked" {
			return marked[id]
		}
		return slices.Contains(m.Candidates, id)
	}
	usedExt := map[string]bool{}
	for id, links := range all {
		if !isBridge(id) {
			continue
		}
		byID[id].Bridge = true
		for _, l := range links {
			fillRates(&l, rates, at)
			if l.Up != nil {
				rates.Record(at, l.ID, *l.Up+*l.Down)
			}
			if l.Active {
				l.History = rates.History(l.ID) // an idle link's history is zeros
			}
			if l.ToKind == "external" {
				usedExt[l.To] = true
			}
			m.Links = append(m.Links, l)
		}
	}
	for id, e := range exts {
		if usedExt[id] {
			m.Externals = append(m.Externals, e)
		}
	}
	slices.SortFunc(m.Externals, func(a, b External) int { return cmp.Compare(a.ID, b.ID) })
	slices.SortFunc(m.Links, func(a, b Link) int { return cmp.Compare(a.ID, b.ID) })
	return m
}

func addTag(links []Link, from, to, kind string, ob Outbound) []Link {
	for i := range links {
		if links[i].To == to {
			links[i].Tags = append(links[i].Tags, LinkTag{Outbound: ob})
			return links
		}
	}
	return append(links, Link{ID: from + ">" + to, From: from, To: to, ToKind: kind, Tags: []LinkTag{{Outbound: ob}}})
}

// fillRates sums the tag rates into the link, in bits per second. A link
// with an unknown tag is partial when the known ones carry traffic, and
// unknown when they do not: the unknown tag may be the busy one.
func fillRates(l *Link, rates *Rates, at time.Time) {
	var up, down float64
	known, unknown := false, false
	for i := range l.Tags {
		t := &l.Tags[i]
		r, ok := rates.Rate(at, l.From, t.Tag)
		if !ok {
			unknown, t.Coarse = true, r.Coarse
			continue
		}
		u, d := r.Up*8, r.Down*8
		t.Up, t.Down = &u, &d
		up, down, known = up+u, down+d, true
	}
	if !known || (unknown && up+down == 0) {
		return
	}
	l.Up, l.Down = &up, &down
	l.Active = up+down > 0
	l.Partial = unknown
}
