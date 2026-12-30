package com.fyp.pharmacy.realtime;

import com.fyp.pharmacy.exception.BusinessRuleException;
import java.io.IOException;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.stream.Collectors;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Keeps the list of browsers that are listening for live stock updates (Server-Sent Events) and
 * sends them a small message whenever stock changes. The message only says WHAT changed
 * ({"reason":"SALE","medicineIds":[3,7]}); the browser then asks the normal API for fresh numbers.
 *
 * A connection is closed after 30 minutes (the browser reconnects, which also re-checks its login).
 * A short "keep-alive" comment is sent every 25 seconds so dead connections are noticed and
 * proxies do not close idle ones.
 */
@Component
public class StockEventHub {

    private static final long TIMEOUT_MILLIS = 30 * 60 * 1000L;
    private static final int MAX_LISTENERS = 200;

    private final Set<SseEmitter> emitters = new CopyOnWriteArraySet<>();

    /** A browser starts listening. */
    public SseEmitter subscribe() {
        if (emitters.size() >= MAX_LISTENERS) {
            throw new BusinessRuleException("Too many live connections right now. Try again in a moment.");
        }
        SseEmitter emitter = new SseEmitter(TIMEOUT_MILLIS);
        emitters.add(emitter);
        emitter.onCompletion(() -> emitters.remove(emitter));
        emitter.onTimeout(() -> emitters.remove(emitter));
        emitter.onError(error -> emitters.remove(emitter));
        send(emitter, "connected", "{}", null);
        return emitter;
    }

    /** Called by Spring after a transaction that published a StockChangedEvent has been committed. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onStockChanged(StockChangedEvent event) {
        String ids = new TreeSet<>(event.medicineIds()).stream()
                .map(String::valueOf)
                .collect(Collectors.joining(","));
        String json = "{\"reason\":\"" + event.reason().name() + "\",\"medicineIds\":[" + ids + "]}";
        for (SseEmitter emitter : emitters) {
            send(emitter, "stock-changed", json, null);
        }
    }

    @Scheduled(fixedRate = 25_000)
    public void keepAlive() {
        for (SseEmitter emitter : emitters) {
            send(emitter, null, null, "keep-alive");
        }
    }

    public int listenerCount() {
        return emitters.size();
    }

    /** Sends one event (a named message, or a comment). A browser that cannot be reached is dropped. */
    private void send(SseEmitter emitter, String name, String data, String comment) {
        try {
            // An event builder can be used only once, so a new one is made for every browser.
            SseEmitter.SseEventBuilder event = SseEmitter.event();
            if (comment != null) {
                event.comment(comment);
            } else {
                event.name(name).data(data);
            }
            synchronized (emitter) { // two threads must not write to the same connection at once
                emitter.send(event);
            }
        } catch (IOException | IllegalStateException ex) {
            emitters.remove(emitter);
        }
    }
}
