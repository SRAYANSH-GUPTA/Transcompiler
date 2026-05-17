package main

func run() (string, error) {
  resultCh := make(chan string, 1)
  errCh := make(chan error, 1)
  go func() {
    // [polyglotshift] ASSISTED: replace stub — call the actual work and send result to resultCh, or send error to errCh
    resultCh <- ""
  }()

  select {
  case result := <-resultCh:
    return result, nil
  case err := <-errCh:
    return "", err
  }
}

func main() {}
