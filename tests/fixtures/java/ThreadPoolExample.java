import java.util.concurrent.*;

public class ThreadPoolExample {
    public Future<String> run(ExecutorService executor) {
        return executor.submit(() -> "ok");
    }
}
