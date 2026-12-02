package app

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"sync"
	"time"

	"github.com/wh3r3ar3you/uptimeforge/internal/bridgemap"
	"github.com/wh3r3ar3you/uptimeforge/internal/hub"
	"github.com/wh3r3ar3you/uptimeforge/internal/remnawave"
)

const (
	bridgeEvery    = 30 * time.Second // the panel refreshes its counters every 30 s
	profilesEvery  = 5 * time.Minute  // profiles change rarely
	bridgeTimeout  = 20 * time.Second
	metricsMaxSize = 32 << 20
)

// Traffic sources of the bridge map.
const (
	SourceAPI     = "api"     // panel API, counters rounded to 0.01 of their unit
	SourceMetrics = "metrics" // exact counters from metrics_url
)

// BridgeView is the bridge map page.
type BridgeView struct {
	Enabled    bool      `json:"enabled"`
	Configured bool      `json:"configured"` // a panel is connected
	Fetched    time.Time `json:"fetched,omitzero"`
	Error      string    `json:"error,omitempty"`
	Source     string    `json:"source,omitempty"`
	*bridgemap.Map
}

type bridgeState struct {
	mu         sync.Mutex
	view       BridgeView
	rates      *bridgemap.Rates
	profiles   []bridgemap.Profile
	profilesAt time.Time
	profErr    error
}

// Bridges is the bridge map as last drawn. Disabled, it carries nothing.
func (a *App) Bridges() BridgeView {
	cfg := a.Hub.Config()
	on := cfg.Remnawave.BridgesOn()
	if !on {
		return BridgeView{Configured: cfg.Remnawave != nil}
	}
	a.br.mu.Lock()
	defer a.br.mu.Unlock()
	v := a.br.view
	v.Enabled, v.Configured = true, true
	return v
}

func (a *App) pollBridges(ctx context.Context) {
	t := time.NewTicker(bridgeEvery)
	defer t.Stop()
	for {
		a.refreshBridges(ctx, time.Now())
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		case <-a.bridgesKick:
		}
	}
}

// kickBridges redraws the map soon (settings changed).
func (a *App) kickBridges() {
	select {
	case a.bridgesKick <- struct{}{}:
	default:
	}
}

func (a *App) refreshBridges(ctx context.Context, now time.Time) {
	cfg := a.Hub.Config()
	if !cfg.Remnawave.BridgesOn() {
		a.br.mu.Lock()
		a.br.view, a.br.rates, a.br.profiles, a.br.profilesAt, a.br.profErr = BridgeView{}, nil, nil, time.Time{}, nil
		a.br.mu.Unlock()
		return
	}
	a.wantGeo()
	rw, bm := cfg.Remnawave, cfg.Remnawave.Bridges
	c := remnawave.New(rw.URL, rw.Token)
	c.Headers = rw.Headers
	ctx, cancel := context.WithTimeout(ctx, bridgeTimeout)
	defer cancel()

	// The Remnawave poller's node list, while it is fresh: after a failed
	// poll it is the last good one, and the map must not show old states.
	var nodes []remnawave.Node
	if p, rv := a.nodes.Load(), a.Remnawave(); p != nil && rv.Error == "" && now.Sub(rv.Fetched) < 2*bridgeEvery {
		nodes = *p
	} else {
		var err error
		if nodes, err = c.Nodes(ctx); err != nil {
			a.bridgeFail(now, "panel: "+err.Error())
			return
		}
		a.addrs.resolve(ctx, nodes)
	}

	a.br.mu.Lock()
	if a.br.rates == nil {
		a.br.rates = bridgemap.NewRates()
	}
	rates := a.br.rates
	needProfiles := a.br.profiles == nil || now.Sub(a.br.profilesAt) >= profilesEvery
	a.br.mu.Unlock()

	if needProfiles {
		ps, err := c.ConfigProfiles(ctx)
		a.br.mu.Lock()
		if err == nil {
			a.br.profiles, a.br.profErr = toProfiles(ps), nil
		} else {
			a.br.profErr = err // keep the last good ones
		}
		a.br.profilesAt = now
		a.br.mu.Unlock()
	}

	source, counterErr := a.observeCounters(ctx, c, bm, rates, now)

	a.br.mu.Lock()
	profiles, profErr := a.br.profiles, a.br.profErr
	a.br.mu.Unlock()

	var hosts []string
	for _, p := range profiles {
		for _, o := range p.Outbounds {
			hosts = append(hosts, o.Address)
		}
	}
	a.addrs.refresh(ctx, hosts)

	in := bridgemap.Input{Profiles: profiles, Bridges: bm.Nodes, Aliases: bm.Aliases, Resolve: a.addrs.cached,
		Country: func(ip string) string {
			addr, err := netip.ParseAddr(ip)
			if err != nil {
				return ""
			}
			cc, _ := a.geo.Country(ctx, addr)
			return cc
		}}
	for _, n := range nodes {
		in.Nodes = append(in.Nodes, bridgemap.NodeInfo{UUID: n.UUID, Name: n.Name, Country: n.CountryCode, Address: n.Address,
			IPs: nodeIPsOf(n), Online: n.IsConnected && !n.IsDisabled, Disabled: n.IsDisabled, Users: n.UsersOnline})
	}
	m := bridgemap.Build(in, rates, now)
	links := map[string]bool{}
	for _, l := range m.Links {
		links[l.ID] = true
	}
	rates.ForgetHistory(func(id string) bool { return links[id] })

	errs := errors.Join(profErr, counterErr)
	for _, e := range m.Errors {
		errs = errors.Join(errs, errors.New(e))
	}
	if profiles == nil && profErr != nil {
		a.bridgeFail(now, "config profiles: "+profErr.Error())
		return
	}
	a.br.mu.Lock()
	defer a.br.mu.Unlock()
	a.br.view = BridgeView{Fetched: now, Source: source, Map: &m}
	if errs != nil {
		a.br.view.Error = errs.Error()
	}
}

// bridgeFail keeps the last map and says why it is not fresh.
func (a *App) bridgeFail(now time.Time, msg string) {
	a.br.mu.Lock()
	defer a.br.mu.Unlock()
	a.br.view.Fetched, a.br.view.Error = now, msg
}

// observeCounters feeds this poll's outbound counters to rates: exact ones
// from metrics_url when set and answering, else the panel API's.
func (a *App) observeCounters(ctx context.Context, c *remnawave.Client, bm *hub.BridgeMap, rates *bridgemap.Rates, now time.Time) (string, error) {
	var metricsErr error
	if bm.MetricsURL != "" {
		exact, err := fetchOutboundMetrics(ctx, bm.MetricsURL)
		if err == nil {
			rates.UseSource(SourceMetrics)
			for k, v := range exact {
				rates.Observe(now, k.Node, k.Tag, bridgemap.Counter{Bytes: v.Up, Quantum: 1}, bridgemap.Counter{Bytes: v.Down, Quantum: 1})
			}
			rates.Forget(func(node, tag string) bool { _, ok := exact[bridgemap.TagKey{Node: node, Tag: tag}]; return ok })
			return SourceMetrics, nil
		}
		metricsErr = fmt.Errorf("metrics_url: %w; using the panel API", err)
	}
	rates.UseSource(SourceAPI)
	ms, err := c.NodesMetrics(ctx)
	if err != nil {
		return SourceAPI, errors.Join(metricsErr, fmt.Errorf("outbound counters: %w", err))
	}
	if len(ms) == 0 {
		// The panel answers an empty list when its own exporter is down:
		// rates go unknown, they do not drop to zero.
		return SourceAPI, errors.Join(metricsErr, errors.New("outbound counters: the panel has no node metrics right now"))
	}
	seen := map[bridgemap.TagKey]bool{}
	for _, n := range ms {
		for _, o := range n.OutboundsStats {
			up, err1 := bridgemap.CounterOf(o.Upload)
			down, err2 := bridgemap.CounterOf(o.Download)
			if err1 != nil || err2 != nil {
				continue
			}
			rates.Observe(now, n.NodeUUID, o.Tag, up, down)
			seen[bridgemap.TagKey{Node: n.NodeUUID, Tag: o.Tag}] = true
		}
	}
	rates.Forget(func(node, tag string) bool { return seen[bridgemap.TagKey{Node: node, Tag: tag}] })
	return SourceAPI, metricsErr
}

var metricsHTTP = &http.Client{Timeout: 15 * time.Second}

// fetchOutboundMetrics reads the exact counters. Errors never quote the URL:
// it may carry a login.
func fetchOutboundMetrics(ctx context.Context, raw string) (map[bridgemap.TagKey]bridgemap.Exact, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return nil, errors.New("bad URL")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, errors.New("bad URL")
	}
	if u.User != nil {
		p, _ := u.User.Password()
		req.SetBasicAuth(u.User.Username(), p)
	}
	req.Header.Set("Accept", "text/plain")
	req.Header.Set("User-Agent", "UptimeForge/1.0")
	resp, err := metricsHTTP.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return bridgemap.ParseOutboundMetrics(io.LimitReader(resp.Body, metricsMaxSize))
}

func toProfiles(ps []remnawave.ConfigProfileFull) []bridgemap.Profile {
	out := make([]bridgemap.Profile, 0, len(ps))
	for _, p := range ps {
		var nodes []string
		for _, n := range p.Nodes {
			nodes = append(nodes, n.UUID)
		}
		out = append(out, bridgemap.NewProfile(p.UUID, p.Name, p.Config, nodes))
	}
	return out
}
