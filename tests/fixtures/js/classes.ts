class UserService {
  private db: Database;
  public readonly name: string;

  constructor(db: Database, name: string) {
    this.db = db;
    this.name = name;
  }

  async getUser(id: string): Promise<User | null> {
    return this.db.find(id);
  }

  private validate(user: User): boolean {
    return user.id.length > 0;
  }
}

class AdminService extends UserService {
  async deleteUser(id: string): Promise<void> {
    await this.db.delete(id);
  }
}
