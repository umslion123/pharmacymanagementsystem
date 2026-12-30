package com.fyp.pharmacy.repository;

import com.fyp.pharmacy.entity.Role;
import com.fyp.pharmacy.entity.User;
import java.util.Locale;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Database access for users. Deleted (soft-deleted) users are never returned by these methods. */
public interface UserRepository extends JpaRepository<User, Long> {

    /** Finds a user by username OR email, ignoring upper/lower case. */
    @Query("""
            select u from User u
            where u.deletedAt is null
              and (lower(u.username) = lower(:login) or lower(u.email) = lower(:login))
            """)
    Optional<User> findByLogin(@Param("login") String login);

    Optional<User> findByIdAndDeletedAtIsNull(Long id);

    boolean existsByRoleAndDeletedAtIsNull(Role role);

    boolean existsByUsernameIgnoreCaseAndDeletedAtIsNull(String username);

    boolean existsByEmailIgnoreCaseAndDeletedAtIsNull(String email);

    boolean existsByEmailIgnoreCaseAndDeletedAtIsNullAndIdNot(String email, Long id);

    long countByDeletedAtIsNull();

    long countByActiveAndDeletedAtIsNull(boolean active);

    long countByRoleAndDeletedAtIsNull(Role role);

    /**
     * The real query. It never receives null values (the "filterX" flags switch each filter on),
     * which avoids type problems with null parameters in PostgreSQL.
     */
    @Query("""
            select u from User u
            where u.deletedAt is null
              and (:filterRole = false or u.role = :role)
              and (:filterActive = false or u.active = :active)
              and (lower(u.fullName) like :pattern
                   or lower(u.username) like :pattern
                   or lower(u.email) like :pattern)
            """)
    Page<User> searchInternal(@Param("pattern") String pattern,
                              @Param("filterRole") boolean filterRole,
                              @Param("role") Role role,
                              @Param("filterActive") boolean filterActive,
                              @Param("active") boolean active,
                              Pageable pageable);

    /** Search by name, username or email text, with optional role and active filters. */
    default Page<User> search(String text, Role role, Boolean active, Pageable pageable) {
        String pattern = (text == null || text.isBlank())
                ? "%"
                : "%" + text.trim().toLowerCase(Locale.ROOT) + "%";
        return searchInternal(pattern,
                role != null, role != null ? role : Role.ADMIN,
                active != null, active != null && active,
                pageable);
    }
}
