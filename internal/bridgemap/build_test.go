package bridgemap

import (
	"encoding/json"
	"testing"
	"time"
)

func testInput() Input {
	return Input{
		Nodes: []NodeInfo{
			{UUID: "msk", Name: "msk-bridge", Country: "RU", Address: "194.26.229.27", Online: true, Users: 200},
			{UUID: "de", Name: "aeza-germany-node", Country: "DE", Address: "cdn.example.link", Online: true},
			{UUID: "ee", Name: "bluevps-estonia", Country: "EE", Address: "help.example.link", IPs: []string{"45.83.180.187"}, Online: true},
			{UUID: "fi", Name: "h2-finland", Country: "FI", Address: "85.192.48.34", Online: true},
			{UUID: "off", Name: "old", Country: "DE", Address: "old.example", Disabled: true},
		},
		Profiles: []Profile{
			{UUID: "p-msk", Name: "msk-bridge", Nodes: []string{"msk"}, Config: json.RawMessage(`{
				"outbounds":[
				 {"tag":"EU-DE","protocol":"vless","settings":{"address":"cdn.example.link","port":443}},
				 {"tag":"EU-EE","protocol":"vless","settings":{"address":"help.example.link","port":443}},
				 {"tag":"EE","protocol":"vless","settings":{"address":"ee-alt.example","port":8443}},
				 {"tag":"EU-TR","protocol":"vless","settings":{"address":"turkey.example.cc","port":443}},
				 {"tag":"DIRECT","protocol":"freedom"}],
				"routing":{"balancers":[{"tag":"EU-FAILOVER","selector":["EU-"]}]}}`)},
			{UUID: "p-fi", Name: "FI-self", Nodes: []string{"fi"}, Config: json.RawMessage(`{
				"outbounds":[{"tag":"RU","protocol":"vless","settings":{"address":"194.26.229.27","port":6443}}]}`)},
			{UUID: "p-bad", Name: "broken", Nodes: []string{"de"}, Config: json.RawMessage(`"text"`)},
		},
		Resolve: func(host string) []string {
			return map[string][]string{"ee-alt.example": {"45.83.180.187"}, "turkey.example.cc": {"203.0.113.7"}}[host]
		},
		Country: func(ip string) string { return map[string]string{"203.0.113.7": "TR"}[ip] },
	}
}

func TestBuildAuto(t *testing.T) {
	m := Build(testInput(), NewRates(), t0)
	// Auto: every node with a link to another node is a bridge.
	bridges := map[string]bool{}
	for _, n := range m.Nodes {
		if n.Bridge {
			bridges[n.UUID] = true
		}
	}
	if len(bridges) != 2 || !bridges["msk"] || !bridges["fi"] {
		t.Fatalf("bridges %v; want msk and fi", bridges)
	}
	if m.Mode != "auto" {
		t.Errorf("mode %q, want auto", m.Mode)
	}
	links := map[string]Link{}
	for _, l := range m.Links {
		links[l.From+">"+l.To] = l
	}
	ee := links["msk>ee"]
	if len(ee.Tags) != 2 || ee.ToKind != "node" {
		t.Fatalf("msk>ee: %+v; want EU-EE and EE merged into one node link", ee)
	}
	if ee.Tags[0].Tag != "EU-EE" || len(ee.Tags[0].Balancers) != 1 || len(ee.Tags[1].Balancers) != 0 {
		t.Errorf("msk>ee tags %+v", ee.Tags)
	}
	tr := links["msk>ext:turkey.example.cc"]
	if tr.ToKind != "external" {
		t.Fatalf("turkey link %+v; want an external target", tr)
	}
	if len(m.Externals) != 1 || m.Externals[0].Country != "TR" || m.Externals[0].Host != "turkey.example.cc" {
		t.Errorf("externals %+v", m.Externals)
	}
	if _, ok := links["fi>msk"]; !ok {
		t.Errorf("no fi>msk link: %v", links)
	}
	if len(m.Errors) != 1 {
		t.Errorf("errors %v; want the broken profile named", m.Errors)
	}
	if len(m.Candidates) != 2 {
		t.Errorf("candidates %v; want msk and fi", m.Candidates)
	}
	if ee.Up != nil || ee.Active {
		t.Errorf("a link with no counters has a rate: %+v", ee)
	}
}

func TestBuildMarkedAndRates(t *testing.T) {
	in := testInput()
	in.Bridges = []string{"msk"}
	r := NewRates()
	for i := 0; i <= 4; i++ {
		at := t0.Add(time.Duration(i) * 30 * time.Second)
		r.Observe(at, "msk", "EU-EE", exact(float64(i)*1e6), exact(float64(i)*3e6))
		r.Observe(at, "msk", "EE", exact(float64(i)*1e6), exact(0))
		r.Observe(at, "msk", "EU-DE", exact(5e9), exact(7e9))
	}
	at := t0.Add(2 * time.Minute)
	m := Build(in, r, at)
	if m.Mode != "marked" {
		t.Errorf("mode %q", m.Mode)
	}
	var ee, de *Link
	for i, l := range m.Links {
		if l.From != "msk" {
			t.Errorf("a link from an unmarked node: %+v", l)
		}
		switch l.To {
		case "ee":
			ee = &m.Links[i]
		case "de":
			de = &m.Links[i]
		}
	}
	if ee == nil || de == nil {
		t.Fatalf("links %+v", m.Links)
	}
	// bits per second: (1 MB + 1 MB) per 30 s up, 3 MB per 30 s down.
	if ee.Up == nil || !near(*ee.Up, 2e6*8/30, 0.01) || !near(*ee.Down, 3e6*8/30, 0.01) || !ee.Active {
		t.Errorf("msk>ee rate up %v down %v active %v", ee.Up, ee.Down, ee.Active)
	}
	if de.Up == nil || *de.Up != 0 || de.Active {
		t.Errorf("idle msk>de: up %v active %v; want a known 0, standby", de.Up, de.Active)
	}
	if len(r.History("msk>ee")) != 1 {
		t.Errorf("history not recorded: %v", r.History("msk>ee"))
	}
	if len(m.Links[0].History) == 0 && len(m.Links[1].History) == 0 {
		t.Error("the map carries no history")
	}
}

// A link whose busy tag is unknown is not shown idle: unknown while the known
// tags carry nothing, partial (a lower bound) while they carry traffic.
func TestBuildPartialLink(t *testing.T) {
	in := testInput()
	in.Bridges = []string{"msk"}
	r := NewRates()
	for i := 0; i <= 4; i++ { // EU-EE idle, EE has no counter at all
		r.Observe(t0.Add(time.Duration(i)*30*time.Second), "msk", "EU-EE", exact(0), exact(0))
	}
	for _, l := range Build(in, r, t0.Add(2*time.Minute)).Links {
		if l.To == "ee" && (l.Up != nil || l.Active) {
			t.Fatalf("idle known tag + unknown tag read as %v active %v; want unknown", l.Up, l.Active)
		}
	}
	for i := 1; i <= 4; i++ {
		r.Observe(t0.Add(time.Duration(4+i)*30*time.Second), "msk", "EU-EE", exact(float64(i)*1e6), exact(0))
	}
	for _, l := range Build(in, r, t0.Add(4*time.Minute)).Links {
		if l.To == "ee" && (l.Up == nil || !l.Partial || !l.Active) {
			t.Fatalf("busy known tag + unknown tag: up %v partial %v; want a partial rate", l.Up, l.Partial)
		}
	}
}

// A private outbound is a local helper unless an alias names its node.
func TestBuildPrivateNeedsAlias(t *testing.T) {
	in := testInput()
	in.Profiles = []Profile{{UUID: "p", Nodes: []string{"msk"}, Config: json.RawMessage(`{"outbounds":[
		{"tag":"LAN","protocol":"vless","settings":{"address":"10.0.0.5","port":443}},
		{"tag":"SOCKS","protocol":"socks","settings":{"servers":[{"address":"172.17.0.1","port":1080}]}}]}`)}}
	if l := Build(in, NewRates(), t0).Links; len(l) != 0 {
		t.Fatalf("private outbounds drew links: %+v", l)
	}
	in.Aliases = map[string]string{"10.0.0.5": "de"}
	l := Build(in, NewRates(), t0).Links
	if len(l) != 1 || l[0].To != "de" {
		t.Fatalf("aliased private outbound: %+v", l)
	}
}

func TestBuildDisabledBridgeSkipped(t *testing.T) {
	in := testInput()
	in.Profiles = append(in.Profiles, Profile{UUID: "p-off", Nodes: []string{"off"},
		Config: json.RawMessage(`{"outbounds":[{"tag":"X","protocol":"vless","settings":{"address":"cdn.example.link","port":443}}]}`)})
	for _, l := range Build(in, NewRates(), t0).Links {
		if l.From == "off" {
			t.Fatalf("a disabled node draws links: %+v", l)
		}
	}
}
