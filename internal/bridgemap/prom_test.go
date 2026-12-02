package bridgemap

import (
	"strings"
	"testing"
)

func TestParseOutboundMetrics(t *testing.T) {
	text := `# HELP remnawave_node_outbound_upload_bytes Outbound upload bytes, updated every 30 seconds
# TYPE remnawave_node_outbound_upload_bytes counter
remnawave_node_outbound_upload_bytes{node_uuid="u1",tag="EU-DE",app="remnawave"} 93290496
remnawave_node_outbound_download_bytes{node_uuid="u1",tag="EU-DE",app="remnawave"} 1.2e+08
remnawave_node_outbound_upload_bytes{app="remnawave",tag="tag with \"quote\"",node_uuid="u2"} 5 1700000000000
remnawave_node_inbound_upload_bytes{node_uuid="u1",tag="IN",app="remnawave"} 77
remnawave_node_outbound_upload_bytes{node_uuid="u3"} 9
remnawave_node_outbound_upload_bytes{node_uuid="u4",tag="X"} NaN
garbage line
`
	got, err := ParseOutboundMetrics(strings.NewReader(text))
	if err != nil {
		t.Fatal(err)
	}
	de := got[TagKey{"u1", "EU-DE"}]
	if de.Up != 93290496 || de.Down != 1.2e8 {
		t.Errorf("u1/EU-DE = %+v", de)
	}
	if q := got[TagKey{"u2", `tag with "quote"`}]; q.Up != 5 {
		t.Errorf("escaped label: %+v (all: %v)", q, got)
	}
	if len(got) != 2 {
		t.Errorf("got %d series %v; want the 2 outbound ones with node and tag", len(got), got)
	}
}

func TestParseOutboundMetricsNone(t *testing.T) {
	if _, err := ParseOutboundMetrics(strings.NewReader("<html>login</html>")); err == nil {
		t.Fatal("want an error when the page holds no outbound series")
	}
}
