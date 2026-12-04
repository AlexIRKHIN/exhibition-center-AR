package ru.mirea.exhibition.server;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import ru.mirea.exhibition.core.catalog.ExhibitionCatalog;
import ru.mirea.exhibition.core.data.ExhibitionRepository;
import ru.mirea.exhibition.core.domain.*;

@Repository
class DatabaseCatalog implements ExhibitionRepository {
    private final JdbcTemplate db;

    DatabaseCatalog(JdbcTemplate db) { this.db = db; }

    ExhibitionCatalog snapshot() { return new ExhibitionCatalog(this); }

    static Period period(ResultSet row, String start, String end) throws SQLException {
        var from = row.getObject(start, LocalDateTime.class);
        return from == null ? null : new Period(from, row.getObject(end, LocalDateTime.class));
    }

    public List<Exhibition> exhibitions() {
        return db.query("select * from exhibition", (r,n) -> new Exhibition(r.getInt("id"),
                r.getString("title"),r.getObject("opens",LocalDate.class),r.getObject("closes",LocalDate.class)));
    }
    public List<Exhibit> exhibits() {
        return db.query("select * from exhibit order by id", (r,n) -> new Exhibit(r.getInt("id"),r.getInt("exhibition_id"),r.getString("title")));
    }
    public List<Stand> stands() {
        return db.query("select * from stand order by id", (r,n) -> new Stand(r.getString("id"),r.getString("name"),r.getString("hall"),r.getString("kind")));
    }
    public List<PublicationVersion> versions() {
        return db.query("select * from publication", (r,n) -> new PublicationVersion(r.getInt("id"),
                r.getInt("exhibit_id"),r.getInt("number"),period(r,"starts","ends")));
    }
    public List<Placement> placements() {
        return db.query("select * from placement", (r,n) -> new Placement(r.getInt("id"),r.getString("stand_id"),
                r.getInt("exhibit_id"),r.getInt("display_order"),period(r,"starts","ends")));
    }
}
