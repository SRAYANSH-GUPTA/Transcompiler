package main

import (
  "fmt"
  "os"
)

func mustReadFile(path string) string {
  b, _ := os.ReadFile(path)
  return string(b)
}
func mustWriteFile(path string, data interface{}) error {
  return os.WriteFile(path, []byte(fmt.Sprint(data)), 0o644)
}

func main() {
  var filePath = "settings.json"
  _ = filePath
  var data = mustReadFile(filePath)
  _ = data
  var err = mustWriteFile(filePath, data)
  _ = err
}
