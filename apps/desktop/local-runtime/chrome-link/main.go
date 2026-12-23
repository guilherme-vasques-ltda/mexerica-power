// Command chrome-link joins the Mexerica extension in Chrome to the app on the same computer.
// Chrome starts it for the extension named in its manifest and speaks over stdin and stdout. It
// passes the bytes on to the app, untouched and unread: it keeps nothing and prints nothing.
package main

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
)

// extensionID is the published extension. Chrome checks it against the manifest before this
// program starts; it is checked again here, so another manifest pointing here gets nothing.
var extensionID = "pnljfiofbejipilpehifomcblmafddlf"

// appFolder is the app's own folder in the person's settings directory.
var appFolder = "Mexerica"

func main() {
	if err := run(os.Args); err != nil {
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) < 2 || args[1] != "chrome-extension://"+extensionID+"/" {
		return errors.New("not our extension")
	}
	path, err := endpoint()
	if err != nil {
		return err
	}
	app, err := dial(path)
	if err != nil {
		return err
	}
	defer app.Close()

	ended := make(chan error, 2)
	go func() { _, err := io.Copy(app, os.Stdin); ended <- err }()
	go func() { _, err := io.Copy(os.Stdout, app); ended <- err }()

	return <-ended
}

// endpoint is where the running app listens, as it wrote it in its own folder.
func endpoint() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	raw, err := os.ReadFile(filepath.Join(base, appFolder, "chrome-link", "endpoint.json"))
	if err != nil {
		return "", err
	}
	var found struct {
		Path string `json:"path"`
	}
	if err := json.Unmarshal(raw, &found); err != nil {
		return "", err
	}
	if found.Path == "" {
		return "", errors.New("no endpoint")
	}

	return found.Path, nil
}
