package com.fyp.pharmacy.repository;

import com.fyp.pharmacy.dto.response.ActivityLogResponse;
import com.fyp.pharmacy.entity.ActivityLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface ActivityLogRepository extends JpaRepository<ActivityLog, Long> {

    /** Newest first, with the name of the user who did it. Pass an unsorted Pageable. */
    @Query(value = """
            select new com.fyp.pharmacy.dto.response.ActivityLogResponse(
                a.id, a.userId, u.fullName, a.action, a.entityType, a.entityId, a.description, a.createdAt)
            from ActivityLog a
            left join User u on u.id = a.userId
            order by a.createdAt desc, a.id desc
            """,
            countQuery = "select count(a) from ActivityLog a")
    Page<ActivityLogResponse> findRecent(Pageable pageable);
}
