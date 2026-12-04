package ru.mirea.exhibition.server;

import java.io.IOException;
import java.security.Principal;
import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/manage")
class EditorialApi {
    private final JdbcTemplate db;
    private final MediaLibrary library;
    private final Clock clock;
    EditorialApi(JdbcTemplate db, MediaLibrary library, Clock clock) { this.db=db; this.library=library; this.clock=clock; }

    record NewExhibit(int exhibition,String inventory,String title) {}
    record Change(long version,int revision) {}

    @PostMapping("/exhibits")
    int create(@RequestBody NewExhibit input) {
        if (input.title()==null || input.title().isBlank() || input.inventory()==null || input.inventory().isBlank())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Укажите название и инвентарный номер");
        return db.queryForObject("insert into exhibit(exhibition_id,inventory,title) values(?,?,?) returning id",
                Integer.class,input.exhibition(),input.inventory().strip(),input.title().strip());
    }

    private void lock(int id) {
        if (db.queryForList("select id from exhibit where id=? for update",Integer.class,id).isEmpty())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Экспонат не найден");
    }

    @PostMapping("/exhibits/{id}/draft")
    @Transactional(rollbackFor=IOException.class)
    int draft(@PathVariable int id,@RequestParam String description,
              @RequestParam(required=false) List<MultipartFile> files,
              @RequestParam(defaultValue="false") boolean clearMedia,
              @RequestParam int base,@RequestParam(defaultValue="0") int revision, Principal user) throws IOException {
        if (description.isBlank() || description.length()>12000)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Описание должно содержать от 1 до 12000 символов");
        lock(id);
        var existing=db.queryForList("select id from publication where exhibit_id=? and starts is null",Integer.class,id);
        int latest=db.queryForObject("select coalesce(max(id),0) from publication where exhibit_id=?",Integer.class,id);
        if (base!=latest) throw new ResponseStatusException(HttpStatus.CONFLICT,"Карточка изменилась. Обновите страницу");
        int draft;
        if (existing.isEmpty()) {
            draft=db.queryForObject("""
                    insert into publication(exhibit_id,number,description,author)
                    select ?,coalesce(max(number),0)+1,?,? from publication where exhibit_id=? returning id
                    """,Integer.class,id,description.strip(),user.getName(),id);
            if (!clearMedia && latest>0)
                db.update("insert into media_file(version_id,name,kind,url,size_bytes) select ?,name,kind,url,size_bytes from media_file where version_id=?",draft,latest);
        } else {
            draft=existing.get(0);
            int changed=db.update("update publication set description=?,author=?,revision=revision+1 where id=? and revision=?",
                    description.strip(),user.getName(),draft,revision);
            if (changed==0) throw new ResponseStatusException(HttpStatus.CONFLICT,"Черновик был изменён. Обновите страницу");
            if (clearMedia) db.update("delete from media_file where version_id=?",draft);
        }
        if (files!=null) for (var file:files) {
            if (file.isEmpty()) continue;
            var media=library.store(file);
            db.update("insert into media_file(version_id,name,kind,url,size_bytes) values(?,?,?,?,?)",
                    draft,media.name(),media.kind(),media.url(),media.size());
        }
        return draft;
    }

    @PostMapping("/exhibits/{id}/publish")
    @Transactional
    void publish(@PathVariable int id,@RequestBody Change draft,Principal user) {
        lock(id);
        var time=LocalDateTime.now(clock);
        if (!Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from publication where id=? and exhibit_id=? and revision=? and starts is null)",Boolean.class,draft.version(),id,draft.revision())))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Черновик уже опубликован или отсутствует");
        db.update("update publication set ends=? where exhibit_id=? and starts is not null and ends is null",time,id);
        db.update("update publication set starts=?,author=? where id=?",time,user.getName(),draft.version());
    }

    @PostMapping("/exhibits/{id}/withdraw")
    @Transactional
    void withdraw(@PathVariable int id,@RequestBody Change active) {
        lock(id);
        int count=db.update("update publication set ends=? where id=? and exhibit_id=? and starts is not null and ends is null",
                LocalDateTime.now(clock),active.version(),id);
        if (count==0) throw new ResponseStatusException(HttpStatus.CONFLICT,"Активная версия изменилась");
    }

    record Assignment(boolean placed,int order) {}
    @PostMapping("/exhibits/{id}/stands/{stand}")
    @Transactional
    void place(@PathVariable int id,@PathVariable String stand,@RequestBody Assignment input) {
        lock(id);
        if (!Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from stand where id=?)",Boolean.class,stand)))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Стенд не найден");
        var current=db.queryForList("select display_order from placement where exhibit_id=? and stand_id=? and ends is null",Integer.class,id,stand);
        if (input.placed() && current.equals(List.of(input.order()))) return;
        var time=LocalDateTime.now(clock);
        db.update("update placement set ends=? where exhibit_id=? and stand_id=? and ends is null",time,id,stand);
        if (input.placed())
            db.update("insert into placement(stand_id,exhibit_id,display_order,starts) values(?,?,?,?)",stand,id,input.order(),time);
    }
}
