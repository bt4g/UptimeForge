package api

import "net/http"

// bridges is the bridge map. Nothing in it is secret: node addresses are on
// the Remnawave page for viewers too, and outbound credentials never leave
// the parser.
func (s *Server) bridges(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.app.Bridges())
}
