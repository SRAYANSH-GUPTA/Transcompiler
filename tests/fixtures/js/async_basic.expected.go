package main

import (
  "fmt"
  "io"
  "net/http"
)

func fetchData(url string) (string, error) {
  response, err := http.Get(url)
  if err != nil { return "", fmt.Errorf("operation failed: %w", err) }
  defer response.Body.Close()
  dataBytes, err := io.ReadAll(response.Body)
  if err != nil { return "", fmt.Errorf("operation failed: %w", err) }
  data := string(dataBytes)
  return data, nil
}

func main() {}
