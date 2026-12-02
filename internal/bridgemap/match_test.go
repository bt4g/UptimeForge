package bridgemap

import "testing"

func TestMatch(t *testing.T) {
	nodes := []Node{
		{UUID: "de", Name: "aeza-germany-node", Address: "cdn.example.link", IPs: []string{"5.5.5.5"}},
		{UUID: "pl", Name: "hostes-pl", Address: "80.47.19.12", IPs: []string{"80.47.19.12"}},
		{UUID: "ee", Name: "bluevps-estonia", Address: "help.example.link", IPs: []string{"45.83.180.187", "45.83.180.94"}},
		{UUID: "msk", Name: "msk-bridge", Address: "194.26.229.27", IPs: []string{"194.26.229.27"}},
	}
	aliases := map[string]string{"80.47.20.58": "pl", "gone.example": "nope"}
	cases := []struct {
		name, addr string
		resolved   []string
		want       string
	}{
		{"alias wins", "80.47.20.58", nil, "pl"},
		{"alias to an unknown node is ignored", "gone.example", nil, ""},
		{"same host name, any case", "CDN.example.link", nil, "de"},
		{"same host name with trailing dot", "cdn.example.link.", nil, "de"},
		{"literal IP of a node", "194.26.229.27", nil, "msk"},
		{"resolved IP is a panel-listed IP", "ee2.example.cc", []string{"45.83.180.94"}, "ee"},
		{"nothing in common", "turkey.example.cc", []string{"9.9.9.9"}, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := Match(c.addr, c.resolved, nodes, aliases); got != c.want {
				t.Errorf("Match(%q) = %q, want %q", c.addr, got, c.want)
			}
		})
	}
}

func TestMatchSkipsSelf(t *testing.T) {
	nodes := []Node{{UUID: "a", Address: "a.example"}, {UUID: "b", Address: "b.example"}}
	if got := MatchFrom("a", "a.example", nil, nodes, nil); got != "" {
		t.Errorf("an outbound back to its own node matched %q", got)
	}
	if got := MatchFrom("a", "b.example", nil, nodes, nil); got != "b" {
		t.Errorf("got %q, want b", got)
	}
	// Two nodes on one server: an outbound to a's own name is not a link to b.
	shared := []Node{{UUID: "a", Address: "a.example", IPs: []string{"1.2.3.4"}}, {UUID: "b", Address: "b.example", IPs: []string{"1.2.3.4"}}}
	if got := MatchFrom("a", "a.example", []string{"1.2.3.4"}, shared, nil); got != "" {
		t.Errorf("own name on a shared IP matched %q", got)
	}
}
