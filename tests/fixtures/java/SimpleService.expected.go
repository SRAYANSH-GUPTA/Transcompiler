package main

type SimpleService struct {}

func (s *SimpleService) Ping() string {
  return "pong"
}

func main() {}
