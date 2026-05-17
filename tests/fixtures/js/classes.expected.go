package main

type Database struct {}
type User struct {}
type UserService struct {
  db Database
  name string
}
type AdminService struct {
  UserService
}

func NewUserService(db Database, name string) *UserService {
  return &UserService{db: db, name: name}
}
func (s *UserService) GetUser(id string) (*User, error) {
  // [polyglotshift] ASSISTED: return s.db.Find(id)
  return nil, nil
}
func (s *UserService) validate(user User) bool {
  return false
}
func (s *AdminService) DeleteUser(id string) error {
  // [polyglotshift] ASSISTED: return s.db.Delete(id)
  return nil
}

func main() {}
