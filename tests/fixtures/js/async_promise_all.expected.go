package main

import "sync"

type Order struct {}
type User struct {}

func fetchUsers() ([]User, error) {
  return []User{}, nil
}
func fetchOrders() ([]Order, error) {
  return []Order{}, nil
}
func fetchAll() ([]User, []Order, error) {
  var users []User
  var orders []Order
  var wg sync.WaitGroup
  var mu sync.Mutex
  var errs []error
  wg.Add(2)
  go func() {
    defer wg.Done()
    v, err := fetchUsers()
    mu.Lock()
    defer mu.Unlock()
    if err != nil { errs = append(errs, err); return }
    users = v
  }()
  go func() {
    defer wg.Done()
    v, err := fetchOrders()
    mu.Lock()
    defer mu.Unlock()
    if err != nil { errs = append(errs, err); return }
    orders = v
  }()
  wg.Wait()
  if len(errs) > 0 { return nil, nil, errs[0] }
  return users, orders, nil
}

func main() {}
