package bridgemap

import (
	"bufio"
	"errors"
	"io"
	"math"
	"strconv"
	"strings"
)

// Exact is an exact pair of byte counters.
type Exact struct{ Up, Down float64 }

const (
	upMetric   = "remnawave_node_outbound_upload_bytes"
	downMetric = "remnawave_node_outbound_download_bytes"
)

// ParseOutboundMetrics reads the outbound byte counters of every node and tag
// from a Prometheus text exposition (the panel's metrics endpoint or a
// federating Prometheus). It is an error when there are none at all: a login
// page or a wrong path must not read as "no traffic".
func ParseOutboundMetrics(r io.Reader) (map[TagKey]Exact, error) {
	out := map[TagKey]Exact{}
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64<<10), 1<<20)
	for sc.Scan() {
		line := sc.Text()
		up := strings.HasPrefix(line, upMetric+"{")
		if !up && !strings.HasPrefix(line, downMetric+"{") {
			continue
		}
		rest := line[strings.IndexByte(line, '{')+1:]
		labels, tail, ok := parseLabels(rest)
		if !ok || labels["node_uuid"] == "" || labels["tag"] == "" {
			continue
		}
		f := strings.Fields(tail)
		if len(f) == 0 {
			continue
		}
		v, err := strconv.ParseFloat(f[0], 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
			continue
		}
		k := TagKey{labels["node_uuid"], labels["tag"]}
		e := out[k]
		if up {
			e.Up = v
		} else {
			e.Down = v
		}
		out[k] = e
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return nil, errors.New("no remnawave_node_outbound_*_bytes series in the metrics")
	}
	return out, nil
}

// parseLabels reads `a="x",b="y"}` and returns the labels and what follows "}".
func parseLabels(s string) (map[string]string, string, bool) {
	labels := map[string]string{}
	for {
		s = strings.TrimLeft(s, " ,")
		if strings.HasPrefix(s, "}") {
			return labels, s[1:], true
		}
		eq := strings.IndexByte(s, '=')
		if eq <= 0 || len(s) < eq+2 || s[eq+1] != '"' {
			return nil, "", false
		}
		name := strings.TrimSpace(s[:eq])
		s = s[eq+2:]
		var b strings.Builder
		closed := false
		for i := 0; i < len(s); i++ {
			c := s[i]
			if c == '\\' && i+1 < len(s) {
				i++
				switch s[i] {
				case 'n':
					b.WriteByte('\n')
				default:
					b.WriteByte(s[i])
				}
				continue
			}
			if c == '"' {
				s, closed = s[i+1:], true
				break
			}
			b.WriteByte(c)
		}
		if !closed {
			return nil, "", false
		}
		labels[name] = b.String()
	}
}
