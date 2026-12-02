package bridgemap

import (
	"encoding/json"
	"fmt"
	"math"
	"testing"
	"time"

	"github.com/wh3r3ar3you/uptimeforge/internal/remnawave"
)

var t0 = time.Date(2026, 12, 2, 3, 0, 0, 0, time.UTC)

func exact(v float64) Counter { return Counter{Bytes: v, Quantum: 1} }

func near(got, want, tol float64) bool { return math.Abs(got-want) <= tol*want }

func TestRateExact(t *testing.T) {
	r := NewRates()
	for i := 0; i <= 12; i++ { // 6 minutes, 1 MB up and 4 MB down per 30 s poll
		at := t0.Add(time.Duration(i) * 30 * time.Second)
		r.Observe(at, "n", "EU-DE", exact(float64(i)*1e6), exact(float64(i)*4e6))
		if i == 1 {
			if _, ok := r.Rate(at, "n", "EU-DE"); ok {
				t.Fatal("a rate after 30 s of samples; want none before a minute")
			}
		}
	}
	got, ok := r.Rate(t0.Add(6*time.Minute), "n", "EU-DE")
	if !ok || !near(got.Up, 1e6/30, 0.01) || !near(got.Down, 4e6/30, 0.01) {
		t.Fatalf("rate %+v %v; want up %.0f down %.0f B/s", got, ok, 1e6/30, 4e6/30)
	}
}

func TestRateQuantized(t *testing.T) {
	const gib, tib = 1 << 30, 1 << 40
	for _, c := range []struct {
		name         string
		base, perSec float64
		unit         float64
		minutes      int
		lo, hi       float64 // accepted share of the true rate
	}{
		{"GiB counter, 1 MB/s: 5 min window holds", 101.43 * gib, 1e6, gib, 10, 0.9, 1.1},
		{"TiB counter, 20 MB/s: window stretches to 30 min", 1.34 * tib, 20e6, tib, 40, 0.7, 1.3},
	} {
		t.Run(c.name, func(t *testing.T) {
			r := NewRates()
			q := c.unit / 100
			var at time.Time
			for i := 0; i <= c.minutes*2; i++ {
				at = t0.Add(time.Duration(i) * 30 * time.Second)
				v := c.base + c.perSec*at.Sub(t0).Seconds()
				shown := math.Round(v/q) * q // what "1.34 TiB" says
				r.Observe(at, "n", "T", Counter{Bytes: shown, Quantum: q}, exact(0))
			}
			got, ok := r.Rate(at, "n", "T")
			if !ok || got.Up < c.lo*c.perSec || got.Up > c.hi*c.perSec {
				t.Fatalf("up %.0f B/s (ok %v); true %.0f, want within %.1f..%.1f of it", got.Up, ok, c.perSec, c.lo, c.hi)
			}
		})
	}
}

func TestRateIdle(t *testing.T) {
	r := NewRates()
	var at time.Time
	for i := 0; i <= 10; i++ {
		at = t0.Add(time.Duration(i) * 30 * time.Second)
		r.Observe(at, "n", "T", Counter{Bytes: 88.97 * (1 << 20), Quantum: (1 << 20) / 100}, exact(0))
	}
	got, ok := r.Rate(at, "n", "T")
	if !ok || got.Up != 0 || got.Down != 0 {
		t.Fatalf("idle tag: %+v %v; want a known zero", got, ok)
	}
}

func TestRateCounterReset(t *testing.T) {
	r := NewRates()
	for i := 0; i <= 10; i++ {
		r.Observe(t0.Add(time.Duration(i)*30*time.Second), "n", "T", exact(5e9+float64(i)*1e6), exact(0))
	}
	// Xray restarted: the counter starts over.
	restart := t0.Add(330 * time.Second)
	r.Observe(restart, "n", "T", exact(2e6), exact(0))
	if got, ok := r.Rate(restart, "n", "T"); ok {
		t.Fatalf("a rate %+v right after a reset; want none", got)
	}
	r.Observe(restart.Add(30*time.Second), "n", "T", exact(3e6), exact(0))
	r.Observe(restart.Add(60*time.Second), "n", "T", exact(4e6), exact(0))
	got, ok := r.Rate(restart.Add(60*time.Second), "n", "T")
	if !ok || !near(got.Up, 1e6/30, 0.01) {
		t.Fatalf("after reset: %+v %v; want %.0f B/s", got, ok, 1e6/30)
	}
}

func TestRateRoundingDipIsNotAReset(t *testing.T) {
	// "1023.99 MiB" then "1.00 GiB": same bytes within a quantum, not a restart.
	r := NewRates()
	r.Observe(t0, "n", "T", Counter{Bytes: 1023.99 * (1 << 20), Quantum: (1 << 20) / 100}, exact(0))
	r.Observe(t0.Add(30*time.Second), "n", "T", Counter{Bytes: 1.00 * (1 << 30), Quantum: (1 << 30) / 100}, exact(0))
	r.Observe(t0.Add(60*time.Second), "n", "T", Counter{Bytes: 1023.98 * (1 << 20), Quantum: (1 << 20) / 100}, exact(0))
	if _, ok := r.Rate(t0.Add(60*time.Second), "n", "T"); !ok {
		t.Fatal("a dip within a quantum reset the history")
	}
}

func TestForgetAndHistory(t *testing.T) {
	r := NewRates()
	r.Observe(t0, "n", "A", exact(1), exact(1))
	r.Observe(t0, "n", "B", exact(1), exact(1))
	r.Forget(func(node, tag string) bool { return tag == "A" })
	if r.Len() != 1 {
		t.Fatalf("%d series after Forget, want 1", r.Len())
	}
	for i := range 130 {
		r.Record(t0.Add(time.Duration(i)*time.Minute), "n>x", float64(i))
	}
	h := r.History("n>x")
	if len(h) == 0 || h[0].T.Before(t0.Add(129*time.Minute-time.Hour)) {
		t.Fatalf("history keeps %d points from %v; want only the last hour", len(h), h[0].T)
	}
}

func TestCounterOf(t *testing.T) {
	for _, c := range []struct {
		in       string
		bytes, q float64
	}{
		{"123456", 123456, 1},
		{"0", 0, 1},
		{"1.34 TiB", 1.34 * (1 << 40), (1 << 40) / 100.0},
		{"349.56 KiB", 349.56 * (1 << 10), (1 << 10) / 100.0},
		{"11.1 GiB", 11.1 * (1 << 30), (1 << 30) / 10.0},
		{"512 B", 512, 1},
	} {
		got, err := CounterOf(remnawave.Size(c.in))
		if err != nil || !near(got.Bytes, c.bytes, 1e-5) || !near(got.Quantum, c.q, 1e-9) {
			t.Errorf("CounterOf(%q) = %+v, %v; want bytes %.0f quantum %.2f", c.in, got, err, c.bytes, c.q)
		}
	}
	if _, err := CounterOf("lots"); err == nil {
		t.Error("CounterOf(lots): want an error")
	}
}

func TestRateStale(t *testing.T) {
	r := NewRates()
	r.Observe(t0, "n", "T", exact(0), exact(0))
	r.Observe(t0.Add(time.Minute), "n", "T", exact(6e6), exact(0))
	if _, ok := r.Rate(t0.Add(time.Minute+30*time.Second), "n", "T"); !ok {
		t.Fatal("one missed poll made the rate unknown")
	}
	if got, ok := r.Rate(t0.Add(4*time.Minute), "n", "T"); ok {
		t.Fatalf("a counter silent for 3 min still has a rate %+v", got)
	}
}

func TestHistoryOnePointAMinute(t *testing.T) {
	r := NewRates()
	for i := range 20 { // 10 minutes of 30 s polls
		r.Record(t0.Add(time.Duration(i)*30*time.Second), "l", float64(i))
	}
	h := r.History("l")
	if len(h) < 10 || len(h) > 11 || h[len(h)-1].V != 19 {
		t.Fatalf("%d points, last %v; want one a minute and the latest value", len(h), h[len(h)-1])
	}
	b, _ := json.Marshal(h[:1])
	if string(b) != fmt.Sprintf("[[%d,0]]", t0.Unix()) {
		t.Fatalf("json %s", b)
	}
}

// observeQ feeds a counter that grows at perSec bytes/s and is shown rounded
// to q, every 30 s for the given minutes, and returns the last time.
func observeQ(r *Rates, base, perSec, q float64, minutes int) time.Time {
	var at time.Time
	for i := 0; i <= minutes*2; i++ {
		at = t0.Add(time.Duration(i) * 30 * time.Second)
		v := base + perSec*at.Sub(t0).Seconds()
		r.Observe(at, "n", "T", exact(0), Counter{Bytes: math.Round(v/q) * q, Quantum: q})
	}
	return at
}

// A "2.83 TiB" counter carrying 30 Mbit/s does not move a 0.01 TiB step in
// half an hour: that is unknown, not "no traffic".
func TestRateCoarseIsUnknownNotZero(t *testing.T) {
	r := NewRates()
	at := observeQ(r, 2.83*(1<<40), 30e6/8, (1<<40)/100.0, 40)
	if got, ok := r.Rate(at, "n", "T"); ok || !got.Coarse {
		t.Fatalf("rate %+v ok %v; want unknown and coarse", got, ok)
	}
}

// A GiB counter at 1 Mbit/s moves 3.5 steps in 5 min: unknown until the
// stretched window is whole, then close to the truth.
func TestRateCoarseNeedsTheWholeWindow(t *testing.T) {
	q := float64(1<<30) / 100
	r := NewRates()
	at := observeQ(r, 101.43*(1<<30), 1e6/8, q, 6)
	if got, ok := r.Rate(at, "n", "T"); ok || !got.Coarse {
		t.Fatalf("after 6 min: %+v %v; want unknown", got, ok)
	}
	r = NewRates()
	at = observeQ(r, 101.43*(1<<30), 1e6/8, q, 35)
	got, ok := r.Rate(at, "n", "T")
	if !ok || got.Down < 0.8*1e6/8 || got.Down > 1.2*1e6/8 {
		t.Fatalf("after 35 min: %+v %v; want about 125 kB/s", got, ok)
	}
}

// A GiB counter that does not move for half an hour is idle: one step would
// be under 100 kbit/s. Five minutes of it are not enough to say so.
func TestRateCoarseIdle(t *testing.T) {
	q := float64(1<<30) / 100
	r := NewRates()
	at := observeQ(r, 88.97*(1<<30), 0, q, 5)
	if _, ok := r.Rate(at, "n", "T"); ok {
		t.Fatal("5 min without a 0.01 GiB step already read as idle")
	}
	r = NewRates()
	at = observeQ(r, 88.97*(1<<30), 0, q, 31)
	if got, ok := r.Rate(at, "n", "T"); !ok || got.Down != 0 {
		t.Fatalf("31 min without a step: %+v %v; want a known zero", got, ok)
	}
}

func TestUseSourceStartsOver(t *testing.T) {
	r := NewRates()
	r.UseSource("metrics")
	r.Observe(t0, "n", "T", exact(1e9), exact(0))
	r.Observe(t0.Add(time.Minute), "n", "T", exact(1e9+6e6), exact(0))
	r.UseSource("metrics")
	if _, ok := r.Rate(t0.Add(time.Minute), "n", "T"); !ok {
		t.Fatal("the same source dropped the counters")
	}
	r.UseSource("api")
	if r.Len() != 0 {
		t.Fatalf("%d counters kept across a source change", r.Len())
	}
}
