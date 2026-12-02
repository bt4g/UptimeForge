package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wh3r3ar3you/uptimeforge/internal/hub"
	"github.com/wh3r3ar3you/uptimeforge/internal/store/pgtest"
)

// bridgePanel is a panel with a Moscow bridge forwarding to a German node.
type bridgePanel struct {
	*httptest.Server
	mu      sync.Mutex
	up      float64 // the EU-DE upload counter, bytes
	metrics bool    // whether /api/system/nodes/metrics answers
}

func newBridgePanel(t *testing.T) *bridgePanel {
	p := &bridgePanel{metrics: true}
	p.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p.mu.Lock()
		defer p.mu.Unlock()
		switch r.URL.Path {
		case "/api/nodes/":
			fmt.Fprint(w, `{"response":[
				{"uuid":"msk","name":"msk-bridge","address":"194.26.229.27","countryCode":"RU","isConnected":true,"usersOnline":200,"ips":[],"configProfile":{"activeInbounds":[]},"createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z"},
				{"uuid":"de","name":"aeza-germany","address":"198.51.100.7","countryCode":"DE","isConnected":true,"usersOnline":50,"ips":[],"configProfile":{"activeInbounds":[]},"createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z"}]}`)
		case "/api/config-profiles":
			fmt.Fprint(w, `{"response":{"total":1,"configProfiles":[{"uuid":"p","name":"msk-bridge","config":{
				"outbounds":[{"tag":"EU-DE","protocol":"vless","settings":{"vnext":[{"address":"198.51.100.7","port":443,"users":[{"id":"bridge-user-secret"}]}]},
				  "streamSettings":{"security":"reality","realitySettings":{"privateKey":"reality-secret"}}}]},
				"nodes":[{"uuid":"msk","name":"msk-bridge","countryCode":"RU"}]}]}}`)
		case "/api/system/nodes/metrics":
			if !p.metrics {
				fmt.Fprint(w, `{"response":{"nodes":[]}}`)
				return
			}
			fmt.Fprintf(w, `{"response":{"nodes":[{"nodeUuid":"msk","nodeName":"msk-bridge","countryEmoji":"","providerName":"","usersOnline":200,
				"inboundsStats":[],"outboundsStats":[{"tag":"EU-DE","upload":"%.0f","download":"0"}]}]}}`, p.up)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(p.Close)
	return p
}

func TestBridgeMap(t *testing.T) {
	p := newBridgePanel(t)
	a := newApp(t, Options{DatabaseURL: pgtest.URL(t), DataDir: t.TempDir()})
	t.Cleanup(func() { a.Store.Close() })
	ctx := context.Background()
	if err := a.SaveSettings(ctx, hub.Config{Remnawave: &hub.Remnawave{URL: p.URL, Token: "t"}}); err != nil {
		t.Fatal(err)
	}
	a.refreshBridges(ctx, time.Now())
	if v := a.Bridges(); v.Enabled || v.Map != nil || !v.Configured {
		t.Fatalf("disabled map: %+v", v)
	}

	if err := a.SaveSettings(ctx, hub.Config{Remnawave: &hub.Remnawave{URL: p.URL, Token: "t", Bridges: &hub.BridgeMap{Enabled: true}}}); err != nil {
		t.Fatal(err)
	}
	t0 := time.Now()
	for i := 0; i <= 4; i++ {
		p.mu.Lock()
		p.up = float64(i) * 3e6 // 3 MB per 30 s: 800 kbit/s
		p.mu.Unlock()
		a.refreshBridges(ctx, t0.Add(time.Duration(i)*30*time.Second))
	}
	v := a.Bridges()
	if !v.Enabled || v.Map == nil || v.Source != SourceAPI || v.Error != "" {
		t.Fatalf("view %+v", v)
	}
	if len(v.Links) != 1 || v.Links[0].From != "msk" || v.Links[0].To != "de" {
		t.Fatalf("links %+v", v.Links)
	}
	l := v.Links[0]
	if l.Up == nil || *l.Up < 790e3 || *l.Up > 810e3 || !l.Active {
		t.Fatalf("msk>de up %v active %v; want 800 kbit/s", l.Up, l.Active)
	}
	b, _ := json.Marshal(v)
	for _, s := range []string{"bridge-user-secret", "reality-secret"} {
		if strings.Contains(string(b), s) {
			t.Errorf("the view leaks %q", s)
		}
	}

	// The panel's exporter goes quiet: the rate goes unknown, not zero.
	p.mu.Lock()
	p.metrics = false
	p.mu.Unlock()
	a.refreshBridges(ctx, t0.Add(4*time.Minute))
	v = a.Bridges()
	if v.Error == "" || len(v.Links) != 1 || v.Links[0].Up != nil {
		t.Fatalf("no counters: error %q links %+v", v.Error, v.Links)
	}
}

// The exact counters of metrics_url win over the API; when it fails, the
// API is used and the error says so without quoting the login.
func TestBridgeMapMetricsURL(t *testing.T) {
	p := newBridgePanel(t)
	var fail bool
	var mu sync.Mutex
	prom := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if u, pw, ok := r.BasicAuth(); !ok || u != "m" || pw != "metrics-pass" || fail {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		fmt.Fprint(w, "remnawave_node_outbound_upload_bytes{node_uuid=\"msk\",tag=\"EU-DE\"} 1000\n")
	}))
	t.Cleanup(prom.Close)
	a := newApp(t, Options{DatabaseURL: pgtest.URL(t), DataDir: t.TempDir()})
	t.Cleanup(func() { a.Store.Close() })
	ctx := context.Background()
	murl := strings.Replace(prom.URL, "http://", "http://m:metrics-pass@", 1) + "/metrics"
	if err := a.SaveSettings(ctx, hub.Config{Remnawave: &hub.Remnawave{URL: p.URL, Token: "t", Bridges: &hub.BridgeMap{Enabled: true, MetricsURL: murl}}}); err != nil {
		t.Fatal(err)
	}
	a.refreshBridges(ctx, time.Now())
	if v := a.Bridges(); v.Source != SourceMetrics || v.Error != "" {
		t.Fatalf("source %q error %q", v.Source, v.Error)
	}
	mu.Lock()
	fail = true
	mu.Unlock()
	a.refreshBridges(ctx, time.Now().Add(30*time.Second))
	v := a.Bridges()
	if v.Source != SourceAPI || !strings.Contains(v.Error, "metrics_url") || strings.Contains(v.Error, "metrics-pass") {
		t.Fatalf("fallback: source %q error %q", v.Source, v.Error)
	}
}
