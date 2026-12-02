package bridgemap

import (
	"math"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wh3r3ar3you/uptimeforge/internal/remnawave"
)

// Counter is a byte counter as read: the value and how coarse it is. The
// panel API rounds outbound counters to two decimals of their unit ("1.34
// TiB" moves in steps of 0.01 TiB); exact sources have Quantum 1.
type Counter struct {
	Bytes   float64
	Quantum float64
}

var decimalsRe = regexp.MustCompile(`^\s*[+-]?\d+(?:\.(\d+))?\s*([kmgtpezy])?(i?)b?\s*$`)

// CounterOf reads a panel size ("123456", "1.34 TiB") with its rounding step.
func CounterOf(s remnawave.Size) (Counter, error) {
	b, err := s.Bytes()
	if err != nil {
		return Counter{}, err
	}
	q := 1.0
	if m := decimalsRe.FindStringSubmatch(strings.ToLower(string(s))); m != nil && m[2] != "" {
		base := 1000.0
		if m[3] != "" {
			base = 1024
		}
		q = math.Pow(base, float64(strings.IndexByte("kmgtpezy", m[2][0])+1)) / math.Pow(10, float64(len(m[1])))
	}
	return Counter{Bytes: float64(b), Quantum: q}, nil
}

// Rate is bytes per second each way. Coarse marks a rate that is unknown
// because the counter moves in steps too big for it.
type Rate struct {
	Up     float64
	Down   float64
	Coarse bool
}

// Point is one value of a link's history. It goes out as [unix seconds,
// value rounded to a whole number]: a map can carry a hundred links.
type Point struct {
	T time.Time
	V float64
}

func (p Point) MarshalJSON() ([]byte, error) {
	return []byte("[" + strconv.FormatInt(p.T.Unix(), 10) + "," + strconv.FormatFloat(math.Round(p.V), 'f', -1, 64) + "]"), nil
}

const (
	window      = 5 * time.Minute  // the usual span of a rate
	maxWindow   = 30 * time.Minute // how far a coarse counter may stretch it
	minSpan     = time.Minute      // no rate from less than this
	minQuanta   = 5                // a change under this many steps is too coarse for the usual window
	historyLen  = time.Hour
	historyStep = 55 * time.Second
	staleAfter  = 90 * time.Second // three missed 30 s polls
)

type sample struct {
	t        time.Time
	up, down Counter
}

// Rates keeps the counter samples of every (node, tag) and the rate history
// of every link. Safe for concurrent use.
type Rates struct {
	mu      sync.Mutex
	series  map[TagKey][]sample
	history map[string][]Point
	source  string
}

// UseSource names where the counters come from. A different source starts
// every counter over: an exact counter and a rounded one of the same tag
// differ by up to half a step, which would read as a burst.
func (r *Rates) UseSource(src string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if src != r.source {
		r.source, r.series = src, map[TagKey][]sample{}
	}
}

// TagKey names one outbound counter.
type TagKey struct{ Node, Tag string }

func NewRates() *Rates {
	return &Rates{series: map[TagKey][]sample{}, history: map[string][]Point{}}
}

// Observe adds a sample. A counter that went down by more than its rounding
// step is a restarted Xray: the history before it is dropped.
func (r *Rates) Observe(at time.Time, node, tag string, up, down Counter) {
	r.mu.Lock()
	defer r.mu.Unlock()
	k := TagKey{node, tag}
	s := r.series[k]
	if n := len(s); n > 0 {
		last := s[n-1]
		if !at.After(last.t) {
			return
		}
		if dropped(last.up, up) || dropped(last.down, down) {
			s = nil
		}
	}
	s = append(s, sample{at, up, down})
	cut := 0
	for cut < len(s)-1 && at.Sub(s[cut].t) > maxWindow+time.Minute {
		cut++
	}
	r.series[k] = append(s[:0:0], s[cut:]...)
}

func dropped(prev, cur Counter) bool {
	return cur.Bytes < prev.Bytes-math.Max(prev.Quantum, cur.Quantum)
}

// Rate is the rate of a counter at the given time, false while it cannot be
// told. Each direction is taken over the usual window; a coarse counter
// (the panel API shows "2.83 TiB", moving in 0.01 TiB steps) that moved fewer
// than minQuanta steps in it is taken over up to maxWindow instead. What is
// still too coarse is unknown, never zero (Rate.Coarse says so): no step in
// the window is a zero only when even one step would be under idleBound, and
// two to four steps count only over the whole stretched window.
func (r *Rates) Rate(at time.Time, node, tag string) (Rate, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s := r.series[TagKey{node, tag}]
	if len(s) < 2 {
		return Rate{}, false
	}
	last := s[len(s)-1]
	if at.Sub(last.t) > staleAfter { // the counter stopped coming: no claim about now
		return Rate{}, false
	}
	// oldest is the oldest sample within span of the last one.
	oldest := func(span time.Duration) (sample, bool) {
		for _, x := range s[:len(s)-1] {
			if last.t.Sub(x.t) <= span {
				return x, true
			}
		}
		return sample{}, false
	}
	from, ok := oldest(window)
	if !ok || last.t.Sub(from.t) < minSpan {
		return Rate{}, false
	}
	from30, _ := oldest(maxWindow)
	var out Rate
	for _, dir := range []struct {
		get func(sample) Counter
		set func(float64)
	}{
		{func(x sample) Counter { return x.up }, func(v float64) { out.Up = v }},
		{func(x sample) Counter { return x.down }, func(v float64) { out.Down = v }},
	} {
		v, ok := direction(dir.get(last), dir.get(from), dir.get(from30), last.t.Sub(from.t), last.t.Sub(from30.t))
		if !ok {
			return Rate{Coarse: true}, false
		}
		dir.set(v)
	}
	return out, true
}

// idleBound is the rate under which a counter that did not move a step reads
// as idle: 100 kbit/s is nothing on a map of bridges.
const idleBound = 100e3 / 8

// direction is one direction's rate from the last sample and the oldest ones
// within the usual and the stretched window.
func direction(last, from, from30 Counter, dt, dt30 time.Duration) (float64, bool) {
	q := last.Quantum
	moved := math.Max(0, last.Bytes-from.Bytes)
	if q <= 1 || moved >= minQuanta*q {
		return moved / dt.Seconds(), true
	}
	moved30 := math.Max(0, last.Bytes-from30.Bytes)
	steps := moved30 / q
	switch {
	case steps >= minQuanta:
		return moved30 / dt30.Seconds(), true
	case steps < 0.5: // not a single step
		if q/dt30.Seconds() < idleBound {
			return 0, true
		}
		return 0, false
	case steps >= 1.5 && dt30 >= maxWindow-time.Minute: // two steps or more: within ±25%
		return moved30 / dt30.Seconds(), true
	}
	return 0, false
}

// Forget drops the counters keep says no to (tags and nodes gone from the panel).
func (r *Rates) Forget(keep func(node, tag string) bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for k := range r.series {
		if !keep(k.Node, k.Tag) {
			delete(r.series, k)
		}
	}
}

// Len is how many counters are kept.
func (r *Rates) Len() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.series)
}

// Record adds a point to a link's history, which keeps the last hour at one
// point a minute: a point less than historyStep after the last replaces it.
func (r *Rates) Record(at time.Time, link string, v float64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	h := r.history[link]
	if n := len(h); n >= 2 && h[n-1].T.Sub(h[n-2].T) < historyStep {
		h[n-1] = Point{at, v}
	} else {
		h = append(h, Point{at, v})
	}
	cut := 0
	for cut < len(h) && at.Sub(h[cut].T) > historyLen {
		cut++
	}
	r.history[link] = append(h[:0:0], h[cut:]...)
}

// History is a copy of a link's last hour.
func (r *Rates) History(link string) []Point {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]Point(nil), r.history[link]...)
}

// ForgetHistory drops the history of links keep says no to.
func (r *Rates) ForgetHistory(keep func(link string) bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for k := range r.history {
		if !keep(k) {
			delete(r.history, k)
		}
	}
}
