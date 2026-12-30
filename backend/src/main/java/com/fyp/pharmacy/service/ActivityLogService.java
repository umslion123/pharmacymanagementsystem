package com.fyp.pharmacy.service;

import com.fyp.pharmacy.dto.response.ActivityLogResponse;
import com.fyp.pharmacy.dto.response.PageResponse;
import com.fyp.pharmacy.entity.ActivityAction;
import com.fyp.pharmacy.entity.ActivityLog;
import com.fyp.pharmacy.repository.ActivityLogRepository;
import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Writes and reads the activity log. Other services call log(...) inside their own
 * transaction, so the log entry is saved only if the action itself succeeds.
 */
@Service
public class ActivityLogService {

    private static final int MAX_DESCRIPTION = 255;

    private final ActivityLogRepository repository;

    public ActivityLogService(ActivityLogRepository repository) {
        this.repository = repository;
    }

    public void log(Long actorId, ActivityAction action, String entityType, Long entityId, String description) {
        String text = description.length() > MAX_DESCRIPTION
                ? description.substring(0, MAX_DESCRIPTION)
                : description;
        repository.save(new ActivityLog(actorId, action.name(), entityType, entityId, text));
    }

    @Transactional(readOnly = true)
    public List<ActivityLogResponse> recent(int limit) {
        return repository.findRecent(PageRequest.of(0, limit)).getContent();
    }

    @Transactional(readOnly = true)
    public PageResponse<ActivityLogResponse> list(int page, int size) {
        int safeSize = Math.min(Math.max(size, 1), 100);
        int safePage = Math.max(page, 0);
        return PageResponse.from(repository.findRecent(PageRequest.of(safePage, safeSize)));
    }
}
