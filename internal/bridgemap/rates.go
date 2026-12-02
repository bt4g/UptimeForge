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

// Rate is bytes per second each way.
type Rate struct {
	Up   float64 `json:"up"`
	Down float64 `json:"down"`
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

// Rate is the rate of a counter at the given time, false until a minute of
// samples is there. Over the usual window; when the counter moved less than
// minQuanta steps in it, over the oldest sample up to maxWindow back, so a
// counter that only shows 0.01 TiB steps does not read as idle between them.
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
	pick := func(span time.Duration) (sample, bool) {
		var best sample
		found := false
		for _, x := range s[:len(s)-1] {
			if last.t.Sub(x.t) <= span {
				return x, true
			}
			best, found = x, true
		}
		return best, found && last.t.Sub(best.t) <= span
	}
	from, ok := pick(window)
	if !ok || last.t.Sub(from.t) < minSpan {
		return Rate{}, false
	}
	q := math.Max(last.up.Quantum, last.down.Quantum)
	moved := math.Max(last.up.Bytes-from.up.Bytes, last.down.Bytes-from.down.Bytes)
	if q > 1 && moved < minQuanta*q {
		if older, ok := pick(maxWindow); ok {
			from = older
		}
	}
	dt := last.t.Sub(from.t).Seconds()
	return Rate{
		Up:   math.Max(0, last.up.Bytes-from.up.Bytes) / dt,
		Down: math.Max(0, last.down.Bytes-from.down.Bytes) / dt,
	}, true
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
