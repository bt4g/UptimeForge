package bridgemap

import (
	"net/netip"
	"slices"
	"strings"
)

// Node is a panel node as the matcher sees it. IPs holds every address the
// node is known by: its address if literal, what its host name resolves to,
// and the IPs the panel lists for it.
type Node struct {
	UUID    string
	Name    string
	Address string
	IPs     []string
}

// Match finds the node an outbound address leads to: a manual alias first,
// then a node with the same host name, then a node sharing an IP with the
// address (literal or resolved). "" when none.
func Match(addr string, resolved []string, nodes []Node, aliases map[string]string) string {
	return MatchFrom("", addr, resolved, nodes, aliases)
}

// MatchFrom is Match that never answers self: an outbound back to its own
// node is not a link.
func MatchFrom(self, addr string, resolved []string, nodes []Node, aliases map[string]string) string {
	host := normHost(addr)
	if id, ok := aliases[host]; ok {
		if id != self && slices.ContainsFunc(nodes, func(n Node) bool { return n.UUID == id }) {
			return id
		}
		return ""
	}
	for _, n := range nodes {
		if host != "" && normHost(n.Address) == host {
			if n.UUID == self {
				return "" // its own name: a local chain, not another node on a shared IP
			}
			return n.UUID
		}
	}
	ips := resolved
	if ip, err := netip.ParseAddr(host); err == nil {
		ips = append([]string{ip.String()}, resolved...)
	}
	for _, n := range nodes {
		if n.UUID == self {
			continue
		}
		for _, ip := range ips {
			if slices.ContainsFunc(n.IPs, func(x string) bool { return sameIP(x, ip) }) {
				return n.UUID
			}
		}
	}
	return ""
}

func normHost(h string) string {
	return strings.ToLower(strings.TrimSuffix(strings.TrimSpace(h), "."))
}

func sameIP(a, b string) bool {
	x, err1 := netip.ParseAddr(a)
	y, err2 := netip.ParseAddr(b)
	return err1 == nil && err2 == nil && x.Unmap() == y.Unmap()
}
