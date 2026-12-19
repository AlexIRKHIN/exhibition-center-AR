package ru.mirea.exhibition.server;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import ru.mirea.exhibition.core.registration.EventRegistrationService;
import ru.mirea.exhibition.core.sync.*;

@RestController
@RequestMapping("/api/stands")
class StandApi {
    private final JdbcTemplate db;
    private final DatabaseCatalog catalog;
    private final DatabaseEvents events;
    private final Clock clock;
    StandApi(JdbcTemplate db, DatabaseCatalog catalog, DatabaseEvents events, Clock clock) {
        this.db=db; this.catalog=catalog; this.events=events; this.clock=clock;
    }

    private void requireStand(String id) {
        if (!Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from stand where id=?)",Boolean.class,id)))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Стенд не найден");
    }

    record Asset(String kind,String name,String url) {}
    record Card(int id,int number,String title,String description,List<Asset> media) {}
    record Session(long session, SyncPlan plan, List<Card> cards, List<Integer> order) {}

    private Card card(int exhibit,int version) {
        var assets=db.query("""
                select m.* from media_file m join publication p on p.id=m.version_id
                where p.exhibit_id=? and p.number=? order by m.id
                """,(r,n)->new Asset(r.getString("kind"),r.getString("name"),r.getString("url")),exhibit,version);
        return db.queryForObject("""
                select e.title,p.description from exhibit e join publication p on e.id=p.exhibit_id
                where e.id=? and p.number=?
                """,(r,n)->new Card(exhibit,version,r.getString(1),r.getString(2),assets),exhibit,version);
    }

    @GetMapping
    Object stands() { return catalog.stands(); }

    @PostMapping("/{stand}/sync")
    @Transactional(isolation=Isolation.REPEATABLE_READ)
    Session sync(@PathVariable String stand,@RequestBody Map<Integer,Integer> manifest) {
        requireStand(stand);
        if (manifest.size()>10000 || manifest.containsValue(null))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Неверный манифест");
        var snapshot=catalog.snapshot();
        var service=new ContentSyncService(snapshot);
        var now=LocalDateTime.now(clock);
        var target=service.planFor(stand,now);
        var plan=service.synchronize(target,new StandContent(manifest));
        long session=db.queryForObject("insert into sync_session(stand_id) values(?) returning id",Long.class,stand);
        var cards=new ArrayList<Card>();
        var order=snapshot.placementsOnStandAt(stand,now).stream()
                .sorted(Comparator.comparingInt(ru.mirea.exhibition.core.domain.Placement::displayOrder)
                        .thenComparingInt(ru.mirea.exhibition.core.domain.Placement::exhibitId))
                .map(p->p.exhibitId()).filter(target::contains).toList();
        for (int id : order) {
            int version=target.versionOf(id).orElseThrow();
            String action= !manifest.containsKey(id) ? "ADD" : manifest.get(id)==version ? "KEEP" : "UPDATE";
            db.update("insert into sync_item(session_id,exhibit_id,version_no,action) values(?,?,?,?)",
                    session,id,version,action);
            if (!action.equals("KEEP")) cards.add(card(id,version));
        }
        for (int id : plan.toDelete()) {
            db.update("""
                    insert into sync_item(session_id,exhibit_id,version_no,action)
                    select ?,id,?,'DELETE' from exhibit where id=?
                    """,session,manifest.get(id),id);
        }
        return new Session(session,plan,cards,order);
    }

    static Map<Integer,Integer> expected(JdbcTemplate db,long session) {
        var versions=new TreeMap<Integer,Integer>();
        db.query("select exhibit_id,version_no from sync_item where session_id=? and action<>'DELETE'",
                (org.springframework.jdbc.core.RowCallbackHandler) r->versions.put(r.getInt(1),r.getInt(2)),session);
        return versions;
    }

    @PostMapping("/{stand}/sync/{session}/applied")
    @Transactional
    void applied(@PathVariable String stand,@PathVariable long session,@RequestBody Map<Integer,Integer> manifest) {
        if (!Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from sync_session where id=? and stand_id=?)",Boolean.class,session,stand)))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Сеанс не найден");
        if (!expected(db,session).equals(manifest))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Состав кэша отличается от плана");
        db.update("update sync_session set applied=coalesce(applied,clock_timestamp() at time zone 'UTC') where id=?",session);
    }

    record Visit(String id,Integer exhibit,String kind,LocalDateTime started,Integer seconds,Integer version) {}
    record Outcome(String id,String result) {}

    @PostMapping("/{stand}/events")
    @Transactional
    List<Outcome> register(@PathVariable String stand,@RequestBody List<Visit> batch) {
        requireStand(stand);
        if (batch.size()>250) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"До 250 событий в пакете");
        var snapshot=catalog.snapshot();
        var service=EventRegistrationService.standard(snapshot,events,clock);
        // Одинаковый порядок захвата уникальных ключей при пересечении параллельных пакетов.
        var outcomes=new Outcome[batch.size()];
        var indices=new ArrayList<Integer>();
        for (int i=0;i<batch.size();i++) indices.add(i);
        indices.sort(Comparator.comparing(i->batch.get(i)==null ? "" : Objects.toString(batch.get(i).id(),"")));
        for (int i : indices) {
            var v=batch.get(i);
            String reason;
            if (v==null || v.id()==null || v.id().isBlank() || v.id().length()>160 || v.started()==null
                    || v.kind()==null || v.exhibit()==null || v.seconds()==null || v.version()==null) {
                reason="BAD_FORMAT";
            } else if (events.contains(v.id())) {
                reason="DUPLICATE";
            } else if (snapshot.publishedVersionAt(v.exhibit(),v.started())
                    .filter(p->p.number()!=v.version()).isPresent()) {
                reason="VERSION_MISMATCH";
            } else {
                String[] row={v.id(),stand,v.exhibit().toString(),v.kind(),v.started().toString(),v.seconds().toString()};
                try {
                    var registration=service.register(Collections.singletonList(row));
                    reason=registration.rejected().isEmpty() ? "ACCEPTED" : registration.rejected().get(0).reason().name();
                } catch (DatabaseEvents.Duplicate ignored) {
                    reason="DUPLICATE";
                }
            }
            outcomes[i]=new Outcome(v==null ? null : v.id(),reason);
        }
        return Arrays.asList(outcomes);
    }
}
