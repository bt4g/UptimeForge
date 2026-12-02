// Package bridgemap turns Remnawave config profiles and outbound traffic
// counters into a map of bridges: which node forwards to which, and how much
// goes over each link right now.
package bridgemap

import (
	"encoding/json"
	"errors"
	"net"
	"net/netip"
	"strconv"
	"strings"
)

// Outbound is a proxy outbound of an Xray config with everything secret left
// out: no ids, keys, passwords or auth ever leave Outbounds.
type Outbound struct {
	Tag       string   `json:"tag"`
	Protocol  string   `json:"protocol"`
	Address   string   `json:"address"`
	Port      int      `json:"port,omitempty"`
	Network   string   `json:"network,omitempty"`
	Security  string   `json:"security,omitempty"`
	Balancers []string `json:"balancers,omitempty"` // balancers whose selector takes this tag
	// Private: the address is private or loopback (a local helper, or a
	// node over a private network). Such an outbound is a link only when an
	// alias names its node.
	Private bool `json:"-"`
}

// proxyProtocols are the outbounds that carry traffic to another server.
var proxyProtocols = map[string]bool{
	"vless": true, "vmess": true, "trojan": true, "shadowsocks": true, "hysteria": true, "hysteria2": true,
	"socks": true, "http": true, "wireguard": true,
}

type rawConfig struct {
	Outbounds []json.RawMessage `json:"outbounds"`
	Routing   struct {
		Balancers []struct {
			Tag      string   `json:"tag"`
			Selector []string `json:"selector"`
		} `json:"balancers"`
	} `json:"routing"`
}

type rawOutbound struct {
	Tag            string `json:"tag"`
	Protocol       string `json:"protocol"`
	Settings       json.RawMessage
	StreamSettings struct {
		Network  string `json:"network"`
		Security string `json:"security"`
	} `json:"streamSettings"`
}

type server struct {
	Address string      `json:"address"`
	Port    json.Number `json:"port"`
}

// rawSettings reads where an outbound connects. The flat address is raw:
// WireGuard keeps a list of its own interface addresses there.
type rawSettings struct {
	Address json.RawMessage `json:"address"`
	Port    json.Number     `json:"port"`
	Vnext   []server        `json:"vnext"`
	Servers []server        `json:"servers"`
	Peers   []struct {
		Endpoint string `json:"endpoint"`
	} `json:"peers"`
}

// Outbounds lists the proxy outbounds of a profile's config in config order.
// Snippet references and outbounds that cannot be read are skipped; ones to
// a private address (a local socks on 172.17.0.1) are marked Private.
func Outbounds(config json.RawMessage) ([]Outbound, error) {
	var c *rawConfig
	if err := json.Unmarshal(config, &c); err != nil {
		return nil, errors.New("config is not an Xray config object")
	}
	if c == nil {
		return nil, nil
	}
	var out []Outbound
	for _, raw := range c.Outbounds {
		var o rawOutbound
		if json.Unmarshal(raw, &o) != nil || o.Tag == "" || !proxyProtocols[strings.ToLower(o.Protocol)] {
			continue
		}
		proto := strings.ToLower(o.Protocol)
		host, port, ok := target(proto, o.Settings)
		if !ok {
			continue
		}
		ob := Outbound{Tag: o.Tag, Protocol: proto, Address: host, Port: port,
			Network: o.StreamSettings.Network, Security: o.StreamSettings.Security, Private: !publicHost(host)}
		for _, b := range c.Routing.Balancers {
			for _, sel := range b.Selector {
				if sel != "" && strings.HasPrefix(o.Tag, sel) { // Xray matches selectors by prefix
					ob.Balancers = append(ob.Balancers, b.Tag)
					break
				}
			}
		}
		out = append(out, ob)
	}
	return out, nil
}

// target is where an outbound connects: the flat settings.address (new
// Xray), the first vnext or servers entry, or a WireGuard peer's endpoint.
func target(proto string, settings json.RawMessage) (string, int, bool) {
	var s rawSettings
	if json.Unmarshal(settings, &s) != nil {
		return "", 0, false
	}
	var flat string
	if proto != "wireguard" {
		_ = json.Unmarshal(s.Address, &flat) // a string, or nothing
	}
	pick := func(sv server) (string, int, bool) {
		p, _ := strconv.Atoi(sv.Port.String())
		h := strings.TrimSuffix(strings.TrimSpace(sv.Address), ".")
		return h, p, h != ""
	}
	switch {
	case flat != "":
		return pick(server{Address: flat, Port: s.Port})
	case len(s.Vnext) > 0:
		return pick(s.Vnext[0])
	case len(s.Servers) > 0:
		return pick(s.Servers[0])
	case len(s.Peers) > 0:
		h, p, err := net.SplitHostPort(s.Peers[0].Endpoint)
		if err != nil {
			return "", 0, false
		}
		n, _ := strconv.Atoi(p)
		return h, n, h != ""
	}
	return "", 0, false
}

// publicHost: a host name, or an address that is not private, loopback,
// link-local or unspecified.
func publicHost(h string) bool {
	if h == "" || strings.EqualFold(h, "localhost") {
		return false
	}
	ip, err := netip.ParseAddr(h)
	if err != nil {
		return true
	}
	return !(ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() || ip.IsMulticast())
}
