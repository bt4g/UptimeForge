package bridgemap

import (
	"encoding/json"
	"strings"
	"testing"
)

const profile = `{
 "log": {"loglevel": "warning"},
 "inbounds": [{"tag": "in", "port": 443, "protocol": "vless", "settings": {"clients": []}}],
 "outbounds": [
  {"tag": "DIRECT", "protocol": "freedom"},
  {"tag": "BLOCK", "protocol": "blackhole"},
  {"snippet": "ioc-outbounds"},
  {"tag": "EU-DE", "protocol": "vless", "settings": {"vnext": [{"address": "cdn.example.link", "port": 443, "users": [{"id": "c45b572c-996b-4603-8abc-7306ed23e8b5", "flow": "xtls-rprx-vision"}]}]},
   "streamSettings": {"network": "tcp", "security": "reality", "realitySettings": {"publicKey": "SECRETPUB", "shortId": "abcd", "serverName": "x"}}},
  {"tag": "EU-PL", "protocol": "vless", "settings": {"address": "80.47.20.58", "port": 443, "id": "c45b572c-996b-4603-8abc-7306ed23e8b5"}, "streamSettings": {"network": "xhttp", "security": "reality"}},
  {"tag": "TR-HY2", "protocol": "hysteria", "settings": {"address": "turkey.example.cc", "port": 444, "version": 2},
   "streamSettings": {"network": "hysteria", "security": "tls", "hysteriaSettings": {"auth": "HYAUTHSECRET", "version": 2}}},
  {"tag": "EE-TROJAN", "protocol": "trojan", "settings": {"servers": [{"address": "ee.example.cc", "port": 8443, "password": "TROJANPASS"}]}},
  {"tag": "GEMINI", "protocol": "socks", "settings": {"servers": [{"address": "172.17.0.1", "port": 1080}]}},
  {"tag": "LOCAL", "protocol": "http", "settings": {"servers": [{"address": "localhost", "port": 3128}]}},
  {"tag": "EGYPT", "protocol": "http", "settings": {"servers": [{"address": "45.150.49.166", "port": 1941, "users": [{"user": "u", "pass": "HTTPPASS"}]}]}},
  {"tag": "WG", "protocol": "wireguard", "settings": {"secretKey": "WGKEY", "address": ["172.16.0.2/32", "2606:4700::2/128"], "peers": [{"endpoint": "[2001:db8::1]:51820", "publicKey": "p"}]}}
 ],
 "routing": {"balancers": [
   {"tag": "EU-FAILOVER", "selector": ["EU-"], "strategy": {"type": "leastLoad"}},
   {"tag": "TR", "selector": ["TR-HY2", "EE"]}
 ], "rules": [{"snippet": "ioc-rules"}]}
}`

func TestOutbounds(t *testing.T) {
	got, err := Outbounds(json.RawMessage(profile))
	if err != nil {
		t.Fatal(err)
	}
	var public []Outbound
	for _, o := range got {
		if o.Private {
			if o.Tag != "GEMINI" && o.Tag != "LOCAL" {
				t.Errorf("%s marked private", o.Tag)
			}
			continue
		}
		public = append(public, o)
	}
	got = public
	want := []Outbound{
		{Tag: "EU-DE", Protocol: "vless", Address: "cdn.example.link", Port: 443, Network: "tcp", Security: "reality", Balancers: []string{"EU-FAILOVER"}},
		{Tag: "EU-PL", Protocol: "vless", Address: "80.47.20.58", Port: 443, Network: "xhttp", Security: "reality", Balancers: []string{"EU-FAILOVER"}},
		{Tag: "TR-HY2", Protocol: "hysteria", Address: "turkey.example.cc", Port: 444, Network: "hysteria", Security: "tls", Balancers: []string{"TR"}},
		{Tag: "EE-TROJAN", Protocol: "trojan", Address: "ee.example.cc", Port: 8443, Balancers: []string{"TR"}},
		{Tag: "EGYPT", Protocol: "http", Address: "45.150.49.166", Port: 1941},
		{Tag: "WG", Protocol: "wireguard", Address: "2001:db8::1", Port: 51820},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d outbounds %+v, want %d", len(got), got, len(want))
	}
	for i := range want {
		g, w := got[i], want[i]
		if g.Tag != w.Tag || g.Protocol != w.Protocol || g.Address != w.Address || g.Port != w.Port ||
			g.Network != w.Network || g.Security != w.Security || strings.Join(g.Balancers, ",") != strings.Join(w.Balancers, ",") {
			t.Errorf("outbound %d: got %+v, want %+v", i, g, w)
		}
	}
	b, _ := json.Marshal(got)
	for _, secret := range []string{"c45b572c", "SECRETPUB", "abcd", "HYAUTHSECRET", "TROJANPASS", "HTTPPASS", "WGKEY"} {
		if strings.Contains(string(b), secret) {
			t.Errorf("secret %q leaked into %s", secret, b)
		}
	}
}

func TestOutboundsBadConfig(t *testing.T) {
	if _, err := Outbounds(json.RawMessage(`[1,2]`)); err == nil {
		t.Fatal("want an error for a config that is not an object")
	}
	got, err := Outbounds(json.RawMessage(`null`))
	if err != nil || len(got) != 0 {
		t.Fatalf("null config: got %v, %v; want nothing", got, err)
	}
	// A broken outbound is skipped, not fatal for the rest.
	got, err = Outbounds(json.RawMessage(`{"outbounds":[{"tag":"X","protocol":"vless","settings":"oops"},{"tag":"Y","protocol":"vless","settings":{"address":"y.example","port":443}}]}`))
	if err != nil || len(got) != 1 || got[0].Tag != "Y" {
		t.Fatalf("got %+v, %v; want only Y", got, err)
	}
}

func TestPublicHost(t *testing.T) {
	for host, want := range map[string]bool{
		"10.0.0.1": false, "172.17.0.1": false, "127.0.0.1": false, "::1": false, "localhost": false,
		"169.254.1.1": false, "0.0.0.0": false, "": false, "fd00::1": false,
		"1.1.1.1": true, "example.com": true, "2001:db8::1": true,
	} {
		if got := publicHost(host); got != want {
			t.Errorf("publicHost(%q) = %v, want %v", host, got, want)
		}
	}
}
