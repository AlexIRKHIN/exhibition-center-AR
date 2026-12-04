package ru.mirea.exhibition.server;

import java.time.LocalDateTime;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import ru.mirea.exhibition.core.registration.*;
import ru.mirea.exhibition.core.domain.*;

@Repository
class DatabaseEvents implements EventStore {
    private final JdbcTemplate db;
    DatabaseEvents(JdbcTemplate db) { this.db = db; }

    public boolean contains(String id) {
        return Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from interaction where id=?)",Boolean.class,id));
    }

    static final class Duplicate extends RuntimeException {}

    public void save(RegisteredEvent registered) {
        var event = registered.event();
        int inserted = db.update("""
                insert into interaction(id,exhibit_id,placement_id,version_id,kind,started,duration_sec)
                values(?,?,?,?,?,?,?) on conflict(id) do nothing
                """, event.id(),event.exhibitId(),registered.placement().id(),registered.version().id(),
                event.typeCode(),event.start(),event.durationSec());
        if (inserted == 0) throw new Duplicate();
    }

    public List<RegisteredEvent> findAll() {
        return db.query("""
                select i.*, p.stand_id,p.display_order,p.starts pstart,p.ends pend,
                       v.number,v.starts vstart,v.ends vend
                from interaction i join placement p on p.id=i.placement_id
                join publication v on v.id=i.version_id order by i.received,i.id
                """, (r,n) -> {
            int id = r.getInt("exhibit_id");
            var event = new IncomingEvent(r.getString("id"),r.getString("stand_id"),id,r.getString("kind"),
                    r.getObject("started",LocalDateTime.class),r.getInt("duration_sec"));
            var placement = new Placement(r.getInt("placement_id"),event.standId(),id,r.getInt("display_order"),
                    DatabaseCatalog.period(r,"pstart","pend"));
            var version = new PublicationVersion(r.getInt("version_id"),id,r.getInt("number"),DatabaseCatalog.period(r,"vstart","vend"));
            return new RegisteredEvent(event,EventType.valueOf(event.typeCode()),placement,version);
        });
    }
}
