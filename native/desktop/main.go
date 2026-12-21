// Ocera local desktop host. Build in a clean directory containing dist/.
// Uses the installed browser's application mode and the original library origin.
package main

import (
	"embed"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"time"
)

//go:embed dist
var site embed.FS

const addr = "127.0.0.1:4178"
const home = "http://" + addr + "/"

func launch() error {
	url := home + "?desktop=1"
	var choices []string
	switch runtime.GOOS {
	case "windows":
		for _, folder := range []string{"ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"} {
			root := os.Getenv(folder)
			if root == "" {
				continue
			}
			choices = append(choices, filepath.Join(root, "Microsoft", "Edge", "Application", "msedge.exe"), filepath.Join(root, "Google", "Chrome", "Application", "chrome.exe"))
		}
	case "darwin":
		choices = []string{"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
	default:
		choices = []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"}
	}
	for _, file := range choices {
		if exec.Command(file, "--app="+url, "--class=Ocera").Start() == nil {
			return nil
		}
	}
	switch runtime.GOOS {
	case "windows":
		return exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		return exec.Command("open", url).Start()
	default:
		return exec.Command("xdg-open", url).Start()
	}
}
func main() {
	ln, err := net.Listen("tcp4", addr)
	if err != nil {
		c := http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		r, e := c.Head(home)
		if e != nil || r.Header.Get("X-Ocera-Server") != "Ocera-local-v1" {
			log.Fatal("Ocera: port 4178 in use")
		}
		r.Body.Close()
		if err = launch(); err != nil {
			log.Print(home)
		}
		return
	}
	folder, _ := fs.Sub(site, "dist")
	files := http.FileServer(http.FS(folder))
	var last atomic.Int64
	last.Store(time.Now().Unix())
	server := &http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != addr || !(r.Method == "GET" || r.Method == "HEAD") {
			http.Error(w, "Forbidden", 403)
			return
		}
		w.Header().Set("X-Ocera-Server", "Ocera-local-v1")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.URL.Path == "/desktop-alive" {
			last.Store(time.Now().Unix())
			w.WriteHeader(204)
			return
		}
		if strings.HasSuffix(r.URL.Path, ".js") {
			w.Header().Set("Content-Type", "application/javascript")
		}
		if strings.HasSuffix(r.URL.Path, ".webmanifest") {
			w.Header().Set("Content-Type", "application/manifest+json")
		}
		if strings.HasSuffix(r.URL.Path, ".css") {
			w.Header().Set("Content-Type", "text/css")
		}
		if r.URL.Path != "/" && strings.HasSuffix(r.URL.Path, "/") {
			http.NotFound(w, r)
			return
		}
		files.ServeHTTP(w, r)
	})}
	go func() {
		if len(os.Args) < 2 || os.Args[1] != "--serve" {
			if launch() != nil {
				fmt.Println(home)
			}
		}
		for range time.Tick(time.Minute) {
			if time.Now().Unix()-last.Load() > 600 {
				server.Close()
				return
			}
		}
	}()
	fmt.Println(home)
	if err := server.Serve(ln); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
