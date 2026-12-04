package ru.mirea.exhibition.server;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import ru.mirea.exhibition.core.stats.StatisticsService;
import ru.mirea.exhibition.core.sync.*;

@RestController
@RequestMapping("/api/staff")
class StaffApi {
    private final JdbcTemplate db;
    private final DatabaseCatalog catalog;
    private final DatabaseEvents events;
    private final Clock clock;
    StaffApi(JdbcTemplate db,DatabaseCatalog catalog,DatabaseEvents events,Clock clock) {
        this.db=db; this.catalog=catalog; this.events=events; this.clock=clock;
    }

    @GetMapping("/session")
    Object session(Authentication user,CsrfToken csrf) {
        return Map.of("login",user.getName(),"canEdit",user.getAuthorities().stream()
                .anyMatch(a->a.getAuthority().equals("ROLE_CURATOR")),"csrf",csrf.getToken());
    }

    @GetMapping("/catalog")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Object catalog() {
        return Map.of("exhibitions",catalog.exhibitions(),"stands",catalog.stands(),
                "exhibits",db.queryForList("select * from exhibit order by id"),
                "placements",db.queryForList("select * from placement where ends is null order by display_order,id"),
                "versions",db.queryForList("select * from publication order by exhibit_id,number desc"),
                "media",db.queryForList("select * from media_file order by id"));
    }

    @GetMapping("/monitor")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Object monitor() {
        var service=new ContentSyncService(catalog.snapshot());
        var result=new ArrayList<Map<String,Object>>();
        for(var stand:catalog.stands()) {
            var sessions=db.queryForList("select id,applied from sync_session where stand_id=? and applied is not null order by id desc limit 1",stand.id());
            var target=service.planFor(stand.id(),LocalDateTime.now(clock));
            Map<String,Object> row=new LinkedHashMap<>();
            row.put("stand",stand);
            if (sessions.isEmpty()) {
                row.put("state","UNKNOWN");
            } else {
                long id=((Number)sessions.get(0).get("id")).longValue();
                var manifest=StandApi.expected(db,id);
                row.put("manifest",manifest);
                row.put("session",sessions.get(0));
                row.put("state",service.synchronize(target,new StandContent(manifest)).isUpToDate() ? "CURRENT" : "STALE");
            }
            result.add(row);
        }
        return result;
    }

    @GetMapping("/statistics")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Object statistics() {
        var snapshot=catalog.snapshot();
        var report=new StatisticsService(snapshot).report(events.findAll(),LocalDateTime.now(clock));
        var ranking=report.ranking().stream().map(s->Map.of("id",s.exhibitId(),"title",snapshot.titleOf(s.exhibitId()),
                "count",s.count(),"total",s.totalSec(),"average",s.averageSec())).toList();
        return Map.of("ranking",ranking,"unrequested",report.unrequested().stream()
                .map(id->Map.of("id",id,"title",snapshot.titleOf(id))).toList(),
                "recent",db.queryForList("""
                select i.id,e.title,p.number version,l.stand_id,i.kind,i.started,i.duration_sec
                from interaction i join exhibit e on e.id=i.exhibit_id join publication p on p.id=i.version_id
                join placement l on l.id=i.placement_id order by i.received desc,i.id limit 30
                """));
    }
}

@RestControllerAdvice
class DatabaseErrors {
    @ExceptionHandler(DataIntegrityViolationException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    Map<String,String> conflict() {
        return Map.of("message","Данные конфликтуют с существующей записью. Проверьте номер и связи.");
    }
}
