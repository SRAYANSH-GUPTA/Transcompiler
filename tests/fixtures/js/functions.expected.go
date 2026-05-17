package main

import "fmt"

func add(a float64, b float64) float64 {
  return a + b
}
func greet(name string, greeting string) string {
  if greeting == "" { greeting = "Hello" }
  return fmt.Sprintf("%v, %v!", greeting, name)
}
func sum(numbers ...float64) float64 {
  acc := 0.0
  for _, n := range numbers {
    acc += n
  }
  return acc
}
func multiply(a float64, b float64) float64 {
  return a * b
}

func main() {}
