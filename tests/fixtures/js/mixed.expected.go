package main

import "os"

func main() {
  var env = os.Getenv("NODE_ENV")
  _ = env
}
